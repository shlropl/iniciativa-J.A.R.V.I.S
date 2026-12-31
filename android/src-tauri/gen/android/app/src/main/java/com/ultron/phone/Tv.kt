package com.ultron.phone

import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

/** What is remembered about the TV: host, mac, token and cert. */
interface TvMemory {
    operator fun get(key: String): String?
    operator fun set(key: String, value: String?)
}

/** Something to tell the user, in words. */
open class TvProblem(message: String) : IOException(message)
/** No TV of yours answers in any network the phone is in. */
class TvMissing : TvProblem(Tv.MISSING)

/** A network the phone is in. [mine]: made by the phone itself, its hotspot or Smart View's direct link. */
class Net(val address: InetAddress, val prefix: Int, val mine: Boolean) {
    val number = address.address.fold(0) { n, b -> (n shl 8) or (b.toInt() and 255) }
    fun holds(host: String) = (Net(InetAddress.getByName(host), prefix, mine).number xor number) ushr (32 - prefix) == 0
}
class Found(val host: String, val mine: Boolean)

/**
 * A Samsung TV in any network of the phone: the Wi-Fi, or its own hotspot. Apps open over its REST port; remote-control keys go through its
 * encrypted channel, after you allow Jarvis on the TV once. No Android classes here, so tests can run it.
 */
class Tv(
    private val memory: TvMemory,
    private val port: Int = 8001,
    private val securePort: Int = 8002,
    private val allowSeconds: Long = 30,
    private val sdbPort: Int = Sdb.PORT,
    private val youtube: String = "https://www.youtube.com",
    private val dialPort: Int = 8080,
    private val nets: () -> List<Net> = { emptyList() },
    private val search: () -> List<Found> = { searchNetworks(nets()) },
) {
    private val http = OkHttpClient.Builder().connectTimeout(2, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS).followRedirects(false).build()

    fun open(name: String): String {
        val app = APPS.entries.firstOrNull { name.lowercase() in it.value.names } ?: throw TvProblem("Ainda não sei abrir $name na TV.")
        val host = find() ?: throw TvMissing()
        for (id in app.value.ids) {
            val url = "http://$host:$port/api/v2/applications/$id"
            // The TV says which app that number is: never open another one by mistake.
            val real = request(Request.Builder().url(url).build())?.optString("name") ?: continue
            if (!real.lowercase().contains(app.key)) continue
            if (request(Request.Builder().url(url).post(ByteArray(0).toRequestBody()).build()) != null) return "Abrindo $real na TV."
        }
        throw TvProblem("Não achei $name instalado na TV.")
    }

    fun key(name: String, times: Int): String {
        val (code, said) = KEYS[name] ?: throw TvProblem("Não conheço esse botão da TV.")
        press(find() ?: throw TvMissing(), code, times.coerceIn(1, 10))
        return said
    }

    private var kept: Pair<String, WebSocket>? = null
    @Volatile private var used = 0L
    private val idle by lazy { java.util.Timer(true) }

    /** One key from the phone's remote: the connection stays for a minute, so the next one is quick. */
    fun tap(name: String): String {
        val (code, said) = KEYS[name] ?: throw TvProblem("Não conheço esse botão da TV.")
        used = System.nanoTime()
        if (synchronized(this) { kept }?.let { it.first == memory["host"] && it.second.send(click(code)) } != true)
            send(find() ?: throw TvMissing(), listOf(click(code)), keep = true)
        return said
    }

    private fun drop(socket: WebSocket) = synchronized(this) { if (kept?.second === socket) kept = null }
    private fun keepOpen(host: String, socket: WebSocket) {
        synchronized(this) { kept?.second?.close(1000, null); kept = host to socket }
        idle.schedule(object : java.util.TimerTask() {
            override fun run() { if (System.nanoTime() - used > 60_000_000_000) { cancel(); drop(socket); socket.close(1000, null) } }
        }, 20_000, 20_000)
    }

    fun channel(number: Int): String {
        if (number !in 1..9999) throw TvProblem("Esse canal não existe.")
        send(find() ?: throw TvMissing(), number.toString().map { click("KEY_$it") } + click("KEY_ENTER"))
        return "Canal $number na TV."
    }

    fun hdmi(number: Int): String {
        if (number !in 1..4) throw TvProblem("A TV tem as entradas HDMI 1 a 4.")
        press(find() ?: throw TvMissing(), "KEY_HDMI$number", 1)
        return "Pedi a HDMI $number. Se a TV não mudar, diga: abre as entradas da TV."
    }

    /** Fills the text box that is open on the TV. Only Samsung's own keyboard takes it. */
    fun write(text: String): String {
        val coded = Base64.getEncoder().encodeToString(text.toByteArray())
        fun remote(vararg p: Pair<String, String>) = JSONObject().put("method", "ms.remote.control").put("params", JSONObject(p.toMap())).toString()
        send(find() ?: throw TvMissing(), listOf(remote("Cmd" to coded, "DataOfCmd" to "base64", "TypeOfRemote" to "SendInputString"), remote("TypeOfRemote" to "SendInputEnd")))
        return "Mandei o texto. Ele só aparece se o teclado da Samsung estiver aberto na TV."
    }

    class Song(val id: String, val title: String)

    /** The videos YouTube finds, in its order. */
    fun songs(wanted: String): List<Song> {
        val page = try {
            http.newCall(Request.Builder().url("$youtube/results?search_query=${URLEncoder.encode(wanted, "UTF-8")}").header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36").header("Accept-Language", "pt-BR").build())
                .execute().use { if (it.isSuccessful) it.body!!.string() else throw TvProblem("O YouTube não respondeu à busca (${it.code}).") }
        } catch (e: TvProblem) { throw e } catch (_: IOException) { throw TvProblem("Não consegui procurar no YouTube. Veja a internet do celular.") }
        return page.split("\"videoRenderer\":{\"videoId\":\"").drop(1).mapNotNull { part ->
            val id = part.take(11).takeIf { it.matches(Regex("[\\w-]{11}")) } ?: return@mapNotNull null
            val title = Regex("\"title\":\\{\"runs\":\\[\\{\"text\":(\"(?:[^\"\\\\]|\\\\.)*\")").find(part)?.let { JSONObject("{\"t\":${it.groupValues[1]}}").getString("t") }
            Song(id, title ?: wanted)
        }.distinctBy { it.id }.ifEmpty { throw TvProblem("Não achei vídeo de $wanted no YouTube.") }
    }

    /** Plays the first video YouTube finds, in the TV's YouTube app (DIAL, the way casting starts it). */
    fun video(wanted: String): String {
        val host = find() ?: throw TvMissing()
        val id = songs(wanted)[0].id
        val code = try {
            http.newCall(Request.Builder().url("http://$host:$dialPort/ws/apps/YouTube").post("v=$id".toRequestBody()).build()).execute().use { it.code }
        } catch (e: IOException) { throw TvProblem("A TV não atendeu ao pedido do vídeo (${e.message}).") }
        if (code !in 200..299) throw TvProblem("A TV não abriu o vídeo (resposta $code).")
        return "Colocando $wanted no YouTube da TV."
    }

    fun off(): String {
        val host = find() ?: throw TvMissing()
        if (power(host) == "standby") return "A TV já está desligada."
        press(host, "KEY_POWER", 1)
        return "Desligando a TV."
    }

    fun on(): String {
        val host = find()
        if (host != null) {
            if (power(host) != "standby") return "A TV já está ligada."
            press(host, "KEY_POWER", 1)
            return "Ligando a TV."
        }
        val mac = memory["mac"] ?: throw TvProblem("Ainda não conheço a sua TV. Ligue ela uma vez e me peça para abrir um app nela.")
        wake(mac, nets())
        return "Mandei o sinal para a TV ligar."
    }

    /** Only ever your TV: the one you use already, or the only one in the phone's own hotspot. In a shared Wi-Fi it could be a neighbour's, so you say which. */
    private fun find(): String? {
        val known = memory["id"]
        memory["host"]?.let { if (known != null && look(it)?.id == known) return it }
        val all = tvs()
        all.firstOrNull { known != null && it.id == known }?.let { return keep(it) }
        all.filter { it.mine }.let { if (it.size == 1) return keep(it[0]) }
        if (all.isEmpty()) return null
        throw TvProblem("Achei ${all.joinToString(" e ") { "a TV “${it.name}”" }} no Wi-Fi. Se for a sua, diga: usar a TV ${all[0].name}.")
    }

    /** "Usar a TV da sala": from now on, that one. */
    fun use(name: String): String {
        val all = tvs()
        if (all.isEmpty()) throw TvMissing()
        val want = plain(name)
        val one = all.filter { want.isEmpty() || plain(it.name).contains(want) || want.contains(plain(it.name)) }.singleOrNull()
            ?: throw TvProblem("Achei ${all.joinToString(" e ") { "“${it.name}”" }}. Diga usar a TV e o nome dela.")
        keep(one)
        return "Certo, a sua TV é a ${one.name}."
    }

    /** Opens Jarvis's screen: in his own app on the TV when it is there (true), else in the browser. */
    fun showScreen(address: (tv: String) -> String): Boolean {
        val host = find() ?: throw TvMissing()
        val at = address(host)
        val app = "http://$host:$port/api/v2/applications/$APP"
        val own = request(Request.Builder().url(app).build())?.has("name") == true
        // In the phone's own hotspot the app finds the phone by itself; elsewhere it has to be told where it is.
        if (own && nets().any { it.mine && it.holds(host) }) request(Request.Builder().url(app).post(ByteArray(0).toRequestBody()).build())
        else {
            val launch = JSONObject().put("method", "ms.channel.emit").put("params", JSONObject().put("event", "ed.apps.launch").put("to", "host")
                .put("data", JSONObject().put("action_type", if (own) "DEEP_LINK" else "NATIVE_LAUNCH").put("appId", if (own) APP else "org.tizen.browser").put("metaTag", if (own) at else "http://$at/")))
            send(host, listOf(launch.toString()))
        }
        return own
    }

    /** Puts Jarvis's own app on the TV, through its developer mode. */
    fun install(wgt: ByteArray): String {
        val host = find() ?: throw TvMissing()
        val phone = nets().firstOrNull { it.holds(host) }?.address?.hostAddress ?: throw TvMissing()
        val steps = "Na TV: abra Apps, digite 12345 com o controle, ligue o modo desenvolvedor, coloque o IP $phone e reinicie a TV segurando o botão de ligar. Depois me peça de novo."
        val device = info(host)
        if (device?.optString("developerMode") == "0") throw TvProblem("O modo desenvolvedor da TV está desligado. $steps")
        val allowed = device?.optString("developerIP").orEmpty()
        if (allowed.isNotEmpty() && allowed != phone) throw TvProblem("A TV só aceita apps do IP $allowed, e o deste celular é $phone. $steps")
        val sdb = try { Sdb(host, sdbPort) } catch (e: IOException) { throw TvProblem("A TV não aceitou a conexão de instalação (${e.message}). $steps") }
        sdb.use {
            val version = it.version() ?: "desconhecida"
            val file = "/home/owner/share/tmp/sdk_tools/jarvis.wgt"
            try {
                it.push(file, wgt)
                val said = it.run("vd_appinstall $APP $file") { s -> s.contains("install completed") || Regex("install failed.*\n").containsMatchIn(s) }
                if (said.contains("install completed")) return "Pronto, o Jarvis está instalado na TV. Agora toque no ícone de TV."
                val why = said.lines().firstOrNull { l -> l.contains("fail", true) } ?: said.lines().lastOrNull { l -> l.isNotBlank() } ?: "sem resposta"
                throw TvProblem("A TV (Tizen $version) recusou o app. Ela disse: ${why.trim().take(300)}")
            } catch (e: TvProblem) { throw e } catch (e: IOException) { throw TvProblem("A instalação parou no meio (Tizen $version): ${e.message ?: e.javaClass.simpleName}.") }
        }
    }

    /** Opens the TV's browser as it is, for you to type an address. */
    fun openBrowser() {
        val host = memory["host"] ?: return
        request(Request.Builder().url("http://$host:$port/api/v2/applications/org.tizen.browser").post(ByteArray(0).toRequestBody()).build())
    }

    private class Seen(val host: String, val id: String, val name: String, val mac: String?, val mine: Boolean)
    /** How many things answered the last search, TV or not: tells an empty network from one with a silent TV. */
    @Volatile var answered = 0
        private set
    private fun tvs(): List<Seen> = search().also { answered = it.size }.mapNotNull { f -> look(f.host, f.mine) }.distinctBy { it.id }
    private fun keep(tv: Seen): String {
        if (memory["id"] != tv.id) { memory["token"] = null; memory["cert"] = null }
        memory["id"] = tv.id
        memory["host"] = tv.host
        memory["mac"] = tv.mac
        return tv.host
    }
    private fun plain(s: String) = s.lowercase().replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()

    private fun info(host: String): JSONObject? = request(Request.Builder().url("http://$host:$port/api/v2/").build())?.optJSONObject("device")
    private fun power(host: String) = info(host)?.optString("PowerState")
    private fun look(host: String, mine: Boolean = false): Seen? {
        val device = info(host) ?: return null
        if (!device.optString("type").contains("Samsung")) return null
        val mac = device.optString("wifiMac").takeIf { MAC.matches(it) }
        val id = device.optString("id").ifEmpty { mac ?: return null }
        return Seen(host, id, device.optString("name").replace("[TV]", "").trim().ifEmpty { "Samsung" }, mac, mine)
    }

    /** The answer, or null when the TV is away or says no. */
    private fun request(r: Request): JSONObject? = try {
        http.newCall(r).execute().use { a -> if (a.isSuccessful) JSONObject(a.body!!.string().ifBlank { "{}" }) else null }
    } catch (_: IOException) { null } catch (_: org.json.JSONException) { JSONObject() }

    private fun press(host: String, code: String, times: Int) =
        send(host, List(times) { click(code) })

    private fun click(code: String) = """{"method":"ms.remote.control","params":{"Cmd":"Click","DataOfCmd":"$code","Option":"false","TypeOfRemote":"SendRemoteKey"}}"""

    private fun send(host: String, messages: List<String>, keep: Boolean = false) {
        val done = CompletableFuture<Unit>()
        var seen: String? = null
        // The TV signs its own certificate, so no authority can vouch for it: the first one seen is kept, and only that one is accepted later.
        val trust = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) = throw CertificateException()
            override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) {
                val print = MessageDigest.getInstance("SHA-256").digest(chain[0].encoded).joinToString("") { "%02x".format(it) }
                if ((memory["cert"] ?: print) != print) throw CertificateException(CHANGED)
                seen = print
            }
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), SecureRandom()) }
        val secure = http.newBuilder().sslSocketFactory(tls.socketFactory, trust).hostnameVerifier { h, _ -> h == host }.readTimeout(0, TimeUnit.SECONDS).build()
        val name = URLEncoder.encode(Base64.getEncoder().encodeToString("Jarvis".toByteArray()), "UTF-8")
        val token = memory["token"]?.let { "&token=$it" } ?: ""
        val socket = secure.newWebSocket(
            Request.Builder().url("wss://$host:$securePort/api/v2/channels/samsung.remote.control?name=$name$token").build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    val m = JSONObject(text)
                    when (m.optString("event")) {
                        "ms.channel.connect" -> {
                            memory["cert"] = seen
                            m.optJSONObject("data")?.optString("token")?.takeIf { it.matches(Regex("\\w+")) }?.let { memory["token"] = it }
                            done.complete(Unit)
                        }
                        "ms.channel.unauthorized" -> done.completeExceptionally(TvProblem(REFUSED))
                    }
                }
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    drop(webSocket)
                    val changed = generateSequence(t) { it.cause }.any { it.message == CHANGED }
                    done.completeExceptionally(TvProblem(if (changed) CHANGED else "A TV não aceitou a conexão."))
                }
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { drop(webSocket); webSocket.close(1000, null); done.completeExceptionally(TvProblem(REFUSED)) }
            },
        )
        try {
            done.get(allowSeconds, TimeUnit.SECONDS)
            for (m in messages) {
                socket.send(m)
                if (!keep) Thread.sleep(200)
            }
            if (keep) keepOpen(host, socket) else socket.close(1000, null)
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        } catch (_: TimeoutException) {
            throw TvProblem("Olhe para a TV e escolha Permitir para o Jarvis. Depois me peça de novo.")
        } finally {
            if (!done.isDone || done.isCompletedExceptionally) socket.cancel()
        }
    }

    private class App(val names: Set<String>, val ids: List<String>)

    companion object {
        /** Jarvis's own app on the TV (tv-app/). */
        const val APP = "JarvisTv01.Jarvis"
        const val MISSING = "Não achei a TV em nenhuma rede do celular. Veja se ela está ligada e conectada, ou diga: modo TV."
        private const val REFUSED = "A TV não me autorizou. Nela, abra Configurações, Gerenciador de conexão de dispositivo, e permita o Jarvis."
        private const val CHANGED = "Essa TV não é a mesma de antes, então não mandei nada."
        private val MAC = Regex("(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}")
        // By the word in the name the TV gives. Older and newer TVs use different numbers.
        private val APPS = mapOf(
            "youtube" to App(setOf("youtube"), listOf("111299001912", "9Ur5IzDKqV.TizenYouTube")),
            "netflix" to App(setOf("netflix"), listOf("3201907018807", "11101200001")),
            "prime" to App(setOf("prime video", "prime", "amazon prime"), listOf("3201910019365", "3201512006785")),
            "disney" to App(setOf("disney", "disney+", "disney plus"), listOf("3201901017640")),
            "spotify" to App(setOf("spotify"), listOf("3201606009684")),
            "max" to App(setOf("max", "hbo", "hbo max"), listOf("3202301029760", "3201601007230")),
            "apple tv" to App(setOf("apple tv", "apple"), listOf("3201807016597")),
            "paramount" to App(setOf("paramount", "paramount+"), listOf("3201710014981")),
            "internet" to App(setOf("internet", "navegador"), listOf("org.tizen.browser")),
            "globoplay" to App(setOf("globoplay", "globo play"), listOf("3201908019022")),
        )
        private val KEYS = (0..9).associate { "$it" to ("KEY_$it" to "$it") } + mapOf(
            "louder" to ("KEY_VOLUP" to "Aumentei a TV."), "quieter" to ("KEY_VOLDOWN" to "Abaixei a TV."), "mute" to ("KEY_MUTE" to "Pronto, mexi no mudo da TV."),
            "pause" to ("KEY_PAUSE" to "Pausei a TV."), "play" to ("KEY_PLAY" to "Continuando na TV."), "home" to ("KEY_HOME" to "Tela inicial da TV."), "back" to ("KEY_RETURN" to "Voltei na TV."),
            "up" to ("KEY_UP" to "Para cima na TV."), "down" to ("KEY_DOWN" to "Para baixo na TV."), "left" to ("KEY_LEFT" to "Para a esquerda na TV."), "right" to ("KEY_RIGHT" to "Para a direita na TV."),
            "ok" to ("KEY_ENTER" to "Apertei OK na TV."), "channelup" to ("KEY_CHUP" to "Próximo canal."), "channeldown" to ("KEY_CHDOWN" to "Canal anterior."), "source" to ("KEY_SOURCE" to "Abri as entradas da TV."),
            "menu" to ("KEY_MENU" to "Abri o menu da TV."), "tools" to ("KEY_TOOLS" to "Abri as ferramentas da TV."), "info" to ("KEY_INFO" to "Mostrei as informações."), "guide" to ("KEY_GUIDE" to "Abri o guia de canais."), "exit" to ("KEY_EXIT" to "Saí na TV."),
            "rewind" to ("KEY_REWIND" to "Voltando na TV."), "forward" to ("KEY_FF" to "Avançando na TV."), "stop" to ("KEY_STOP" to "Parei na TV."), "lastchannel" to ("KEY_PRECH" to "Canal de antes."), "channels" to ("KEY_CH_LIST" to "Abri a lista de canais."), "caption" to ("KEY_CAPTION" to "Mexi na legenda."),
            "red" to ("KEY_RED" to "Vermelho."), "green" to ("KEY_GREEN" to "Verde."), "yellow" to ("KEY_YELLOW" to "Amarelo."), "blue" to ("KEY_CYAN" to "Azul."), "power" to ("KEY_POWER" to "Apertei o botão de ligar da TV."),
        )

        /** Every TV-like answer from every network the phone is in, all at the same time. */
        fun searchNetworks(nets: List<Net>, port: Int = 8001): List<Found> {
            val pool = Executors.newCachedThreadPool()
            try {
                val asks = nets.map { n -> pool.submit<List<Found>> { runCatching { ssdp(n) }.getOrDefault(emptyList()).map { Found(it, n.mine) } } } +
                    nets.filter { it.mine }.map { n -> pool.submit<List<Found>> { knock(n, port).map { Found(it, true) } } }
                return asks.flatMap { it.get() }.sortedByDescending { it.mine }.distinctBy { it.host }
            } finally {
                pool.shutdownNow()
            }
        }

        /** Asks one network who is a TV (SSDP), for two seconds. */
        private fun ssdp(net: Net): List<String> = MulticastSocket(InetSocketAddress(net.address, 0)).use { s ->
            s.networkInterface = NetworkInterface.getByInetAddress(net.address)
            for (what in listOf("urn:samsung.com:device:RemoteControlReceiver:1", "urn:dial-multiscreen-org:service:dial:1")) {
                val ask = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: $what\r\n\r\n".toByteArray()
                repeat(2) { s.send(DatagramPacket(ask, ask.size, InetAddress.getByName("239.255.255.250"), 1900)) }
            }
            val found = LinkedHashSet<String>()
            val end = System.nanoTime() + 2_000_000_000
            while (true) {
                val left = (end - System.nanoTime()) / 1_000_000
                if (left <= 0) break
                s.soTimeout = left.toInt().coerceAtLeast(1)
                val p = DatagramPacket(ByteArray(2048), 2048)
                try { s.receive(p) } catch (_: SocketTimeoutException) { break }
                p.address.hostAddress?.let(found::add)
            }
            found.toList()
        }

        /** Tries each address of your own hotspot: some phones don't pass the question above on. Never done in a shared network. */
        internal fun knock(net: Net, port: Int): List<String> {
            val own = net.number
            val size = 1 shl (32 - net.prefix.coerceIn(24, 30))
            val first = own and (size - 1).inv()
            val pool = Executors.newFixedThreadPool(64)
            try {
                return (1 until size - 1).map { first + it }.filter { it != own }.map { n ->
                    val host = "${n ushr 24 and 255}.${n ushr 16 and 255}.${n ushr 8 and 255}.${n and 255}"
                    pool.submit<String?> { try { Socket().use { it.connect(InetSocketAddress(host, port), 500) }; host } catch (_: IOException) { null } }
                }.mapNotNull { it.get() }
            } finally {
                pool.shutdownNow()
            }
        }

        /** Wake-on-LAN: six FF and the TV's address 16 times. */
        fun wakePacket(mac: String): ByteArray = ByteArray(6) { -1 } + mac.split(":").map { it.toInt(16).toByte() }.toByteArray().let { a -> ByteArray(96) { a[it % 6] } }
        private fun wake(mac: String, nets: List<Net>) = nets.forEach { n ->
            runCatching {
                DatagramSocket(0, n.address).use { s ->
                    s.broadcast = true
                    val p = wakePacket(mac)
                    val all = n.number or ((1L shl (32 - n.prefix)) - 1).toInt()
                    val to = InetAddress.getByAddress(ByteArray(4) { (all ushr (24 - 8 * it)).toByte() })
                    repeat(3) { s.send(DatagramPacket(p, p.size, to, 9)) }
                }
            }
        }
    }
}
