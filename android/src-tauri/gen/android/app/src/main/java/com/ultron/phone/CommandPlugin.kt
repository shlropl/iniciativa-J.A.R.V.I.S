package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.display.DisplayManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.URL
import java.util.Calendar
import android.os.Build
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.roundToInt
import org.json.JSONObject

@InvokeArg
class CommandArgs {
    var action: String = ""
    var text: String = ""
    var number: Int = -1
    var hour: Int = -1
    var minute: Int = -1
    var extra: String = ""
    var subject: String = ""
    var begin: Long = 0
    var end: Long = 0
}

@InvokeArg
class PageArgs {
    var url: String = ""
}

@InvokeArg
class BackgroundArgs {
    var on: Boolean = false
    var awake: Boolean = false // the screen stays on, without lying down
}

@InvokeArg
class TvScreenArgs {
    var on: Boolean = false
    var page: String = ""
}

@InvokeArg
class TvShowArgs {
    var state: String = "{}"
}

@InvokeArg
class ShowArgs {
    var id: String = ""
    var title: String = ""
    var html: String = ""
}

/** A small window over Jarvis's own page, in pixels of the screen. No html: close it. */
@InvokeArg
class PeekArgs {
    var id: String = ""
    var html: String = ""
    var move: Boolean = false // the page is there already: only its place changes
    var x: Int = 0
    var y: Int = 0
    var w: Int = 0
    var h: Int = 0
}

@InvokeArg
class GalleryArgs {
    var png: String = ""
}

@InvokeArg
class LookupArgs {
    var kind: String = ""
    var query: String = ""
}

/**
 * The instant commands (frontend/src/lib/commands.ts), with what every app may do: no permission is
 * asked for. Media keys and volume are adapted from Vikas Kashyap's Ultron phone app (Player.kt).
 */
@TauriPlugin
class CommandPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()
    private val reading = Executors.newSingleThreadExecutor()
    private val audio get() = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private val tv = Tv(object : TvMemory {
        private val kept = activity.getSharedPreferences("tv", Context.MODE_PRIVATE)
        override fun get(key: String): String? = kept.getString(key, null)
        override fun set(key: String, value: String?) = kept.edit().putString(key, value).apply()
    }, nets = ::nets)
    private var tvScreen by TvScreen.Companion::up
    private val peek = Peek(activity)

    override fun load(webView: WebView) {
        super.load(webView)
        peek.under = webView
    }

    /** The Wi-Fi the phone is in, and the ones it makes itself: the hotspot, and Smart View's direct link. */
    private fun nets(): List<Net> {
        val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val shared = HashSet<String>()
        val mobile = HashSet<String>()
        @Suppress("DEPRECATION")
        for (n in cm.allNetworks) {
            val can = cm.getNetworkCapabilities(n) ?: continue
            if (!can.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) continue
            val name = cm.getLinkProperties(n)?.interfaceName ?: continue
            val wifi = can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || can.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            (if (wifi && !can.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) shared else mobile).add(name)
        }
        return NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback && !it.isPointToPoint && it.name !in mobile && !MOBILE.containsMatchIn(it.name) }
            .flatMap { i -> i.interfaceAddresses.filter { it.address is Inet4Address && it.address.isSiteLocalAddress && it.networkPrefixLength in 8..30 }.map { Net(it.address, it.networkPrefixLength.toInt(), i.name !in shared) } }
    }

    private val mirrored get() = (activity.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).displays.size > 1

    /** Shows Jarvis on the TV, in his own app or its browser. Resolves with shown=false when that can't be: then Smart View does it. */
    @Command
    fun tvscreen(invoke: Invoke) {
        val a = invoke.parseArgs(TvScreenArgs::class.java)
        val answer = { shown: Boolean, why: String -> invoke.resolve(JSObject().apply { put("shown", shown); put("why", why); put("address", tvScreen?.address ?: "") }) }
        work.execute {
            tvScreen?.close()
            tvScreen = null
            if (!a.on || mirrored) return@execute answer(a.on, "")
            askLocalNetwork()?.let { return@execute answer(false, it) }
            try {
                val own = tv.showScreen { host ->
                    val net = nets().firstOrNull { it.holds(host) } ?: throw TvMissing()
                    TvScreen(net.address, InetAddress.getByName(host), a.page).also { tvScreen = it; it.onPage = { Thread { allowSound(it) }.start() } }.address
                }
                if (tvScreen!!.waitForTv(if (own) 25 else 15)) return@execute answer(true, "")
                // The TV let us in but did not open the page: it stays there, for you to type its address.
                val opened = tvScreen!!.fetched
                if (!opened && !own) tv.openBrowser()
                return@execute answer(false, if (opened) "A TV abriu a página, mas ela não rodou." else "A TV não abriu a página sozinha.")
            } catch (_: TvMissing) {
                tvScreen?.close(); tvScreen = null
                val where = nets().joinToString(" e ") { "${if (it.mine) "no roteador do celular" else "no Wi-Fi"} (${it.address.hostAddress})" }
                answer(false, if (where.isEmpty()) "O celular não está em nenhuma rede com a TV." else "Não achei a TV. Procurei $where, e ${tv.answered} aparelho(s) responderam.")
            } catch (e: TvProblem) { tvScreen?.close(); tvScreen = null; answer(false, e.message!!) } catch (e: IOException) { tvScreen?.close(); tvScreen = null; answer(false, "A conexão com a TV falhou (${e.javaClass.simpleName}).") }
        }
    }

    /** A browser only makes sound after a key press, so the phone presses OK for you. It stops once there is sound. */
    private fun allowSound(screen: TvScreen) {
        repeat(3) {
            Thread.sleep(2_500)
            if (screen.sound || tvScreen !== screen) return
            try { tv.key("ok", 1) } catch (_: IOException) { return } // then the page still asks you
        }
    }

    /** Waits for the address to be typed on the TV. */
    @Command
    fun tvwait(invoke: Invoke) {
        val screen = tvScreen ?: return invoke.reject("A tela da TV foi fechada.")
        Thread { invoke.resolve(JSObject().apply { put("shown", screen.waitForTv(300)) }) }.start()
    }

    /** Lies the screen down, or lets the phone decide again. */
    @Command
    fun lie(invoke: Invoke) {
        val on = invoke.parseArgs(BackgroundArgs::class.java).on
        activity.runOnUiThread {
            activity.requestedOrientation = if (on) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            invoke.resolve()
        }
    }

    /** What the TV's page shows now. */
    @Command
    fun tvshow(invoke: Invoke) {
        tvScreen?.show(JSONObject(invoke.parseArgs(TvShowArgs::class.java).state).toString())
        invoke.resolve()
    }

    private val air by lazy { Air(activity) { x, y -> tvScreen?.control("{\"m\":[$x,$y]}") } }

    /** Aim the phone at the TV to move the pointer. ok=false: this phone has no gyroscope. */
    @Command
    fun tvaim(invoke: Invoke) {
        val on = invoke.parseArgs(BackgroundArgs::class.java).on
        if (!on) air.stop()
        invoke.resolve(JSObject().apply { put("ok", !on || air.start()) })
    }

    /** A project for the TV to run, or with an id and no page, nothing. */
    @Command
    fun tvfile(invoke: Invoke) {
        val a = invoke.parseArgs(ShowArgs::class.java)
        tvScreen?.file(a.id, a.html)
        invoke.resolve()
    }

    /** The room measured live: its triangles, {unable} when this phone cannot measure, or {} when you left. */
    private var field: Field? = null

    /** The Radar's senses on or off: magnetic field, tilt and light, none of which needs a permission. */
    @Command
    fun radar(invoke: Invoke) {
        val on = invoke.parseArgs(BackgroundArgs::class.java).on
        activity.runOnUiThread {
            field?.stop()
            field = null
            if (!on) return@runOnUiThread invoke.resolve(JSObject().apply { put("on", false) })
            val f = Field(activity)
            if (!f.start()) return@runOnUiThread invoke.reject("Este celular não tem bússola.")
            field = f
            invoke.resolve(JSObject().apply { put("on", true) })
        }
    }

    @Command
    fun roomscan(invoke: Invoke) {
        activity.runOnUiThread {
            RoomScanActivity.open(activity) { how ->
                when (how) {
                    is Scanned.Room -> invoke.resolve(JSObject().apply { put("room", how.json) })
                    is Scanned.Unable -> invoke.resolve(JSObject().apply { put("unable", true) })
                    is Scanned.Left -> invoke.resolve(JSObject())
                    is Scanned.Failed -> invoke.reject(how.why)
                }
            }
        }
    }

    /** The camera's picture now (JPEG in base64), "" when it closes. */
    @Command
    fun tvframe(invoke: Invoke) {
        val jpeg = invoke.parseArgs(GalleryArgs::class.java).png
        tvScreen?.picture(if (jpeg.isEmpty()) null else Base64.decode(jpeg, Base64.DEFAULT))
        invoke.resolve()
    }

    /** The phone as the TV's mouse, inside Jarvis's page. here=false: another app is on the TV, so only its keys work. */
    @Command
    fun tvpoint(invoke: Invoke) {
        tvScreen?.control(JSONObject(invoke.parseArgs(TvShowArgs::class.java).state).toString())
        invoke.resolve(JSObject().apply { put("here", tvScreen?.here == true) })
    }

    /** What YouTube finds, for the player in Jarvis's page on the TV. */
    @Command
    fun tvmusic(invoke: Invoke) {
        val wanted = invoke.parseArgs(CommandArgs::class.java).text
        reading.execute {
            try {
                val songs = JSArray()
                tv.songs(wanted).take(20).forEach { songs.put(JSObject().apply { put("id", it.id); put("title", it.title) }) }
                invoke.resolve(JSObject().apply { put("songs", songs) })
            } catch (e: TvProblem) { invoke.reject(e.message) }
        }
    }

    override fun onDestroy() {
        air.stop()
        tvScreen?.close()
        super.onDestroy()
    }

    /** Android 17 asks before an app may talk to things on your Wi-Fi. What to tell the user, or null when allowed. */
    private fun askLocalNetwork(): String? {
        if (Build.VERSION.SDK_INT < 37 || activity.checkSelfPermission(LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED) return null
        activity.runOnUiThread { activity.requestPermissions(arrayOf(LOCAL_NETWORK), 37) }
        return "Permita o acesso à rede local e me peça de novo."
    }

    private fun onTv(a: CommandArgs): String {
        askLocalNetwork()?.let { return it }
        return try {
            when (a.action) { "tvopen" -> tv.open(a.text); "tvkey" -> tv.key(a.text, a.number); "tvpress" -> tv.tap(a.text); "tvchannel" -> tv.channel(a.number); "tvhdmi" -> tv.hdmi(a.number); "tvwrite" -> tv.write(a.text); "tvvideo" -> tv.video(a.text); "tvon" -> tv.on(); "tvuse" -> tv.use(a.text); "tvinstall" -> tv.install(activity.assets.open("jarvis.wgt").use { it.readBytes() }); else -> tv.off() }
        } catch (_: TvMissing) {
            // Mirrored by Smart View, the TV shows and plays what the phone does.
            val here = if (!mirrored) null else when (a.action) { "tvopen" -> "open"; "tvkey" -> a.text.takeIf { it in setOf("louder", "quieter", "pause", "play") }; else -> null }
            try { here?.let { act(CommandArgs().apply { action = it; text = a.text }) }?.let { "$it No celular, que a TV está espelhando." } ?: Tv.MISSING } catch (_: InBackground) { Tv.MISSING } catch (_: ActivityNotFoundException) { Tv.MISSING }
        } catch (e: TvProblem) { e.message!! } catch (_: IOException) { Tv.MISSING }
    }

    @Command
    fun run(invoke: Invoke) {
        val a = invoke.parseArgs(CommandArgs::class.java)
        if (a.action.startsWith("tv")) return work.execute { invoke.resolve(JSObject().apply { put("said", onTv(a)) }) }
        val said = try { act(a) } catch (_: ActivityNotFoundException) { if (a.action in CLOCK) "O app de relógio não me deixa fazer isso. Ajuste por lá, por favor." else null }
            catch (_: InBackground) { "Com outro app na frente, o Android não me deixa abrir telas. Abra o Jarvis e me peça de novo, ou ligue o Pilot." }
            catch (_: SecurityException) { "O celular não permitiu isso." }
        val answer = { text: String? -> invoke.resolve(JSObject().apply { if (text != null) put("said", text) }) }
        val sound = when (a.action) { "play", "next", "previous" -> true; "pause" -> false; else -> null }
        if (said == null || sound == null || said == SILENT) return answer(said)
        // A music app may ignore the key, or none may be open: say what really happened.
        Handler(Looper.getMainLooper()).postDelayed({ answer(if (audio.isMusicActive == sound) said else if (sound) "Nada começou a tocar. Abra o app de música primeiro." else "Ainda está tocando. Pause direto no app, por favor.") }, 1500)
    }

    /** Keeps the conversation going while another app is in front (BackgroundService.kt). */
    @Command
    fun background(invoke: Invoke) {
        val on = invoke.parseArgs(BackgroundArgs::class.java).on
        activity.runOnUiThread {
            try {
                BackgroundService.set(activity, on)
                invoke.resolve()
            } catch (e: RuntimeException) { // not on the screen any more
                invoke.reject("${e.message}")
            }
        }
    }

    /** Modo TV: the screen lies down, fills and stays on. */
    @Command
    fun tvmode(invoke: Invoke) {
        val a = invoke.parseArgs(BackgroundArgs::class.java)
        val on = a.on
        activity.runOnUiThread {
            val window = activity.window
            activity.requestedOrientation = if (on) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            if (on || a.awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            WindowInsetsControllerCompat(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (on) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
            }
            invoke.resolve()
        }
    }

    /** Opens the Smart View window, unless a TV shows the phone already. */
    @Command
    fun smartview(invoke: Invoke) {
        activity.runOnUiThread {
            if (mirrored) return@runOnUiThread invoke.resolve()
            // Android would ask to switch the hotspot off, and the TV would lose its internet: that is for the user to decide.
            if (nets().any { it.mine }) return@runOnUiThread invoke.reject("O Smart View pode pedir para desligar o roteador do celular, então não abri. Se quiser usar, abra pelos atalhos, deslizando de cima para baixo.")
            try {
                activity.startActivity(Intent().setClassName("com.samsung.android.smartmirroring", "com.samsung.android.smartmirroring.CastingActivity"))
                invoke.resolve()
            } catch (_: Exception) {
                invoke.reject("Abra o Smart View pelos atalhos do celular, deslizando de cima para baixo.")
            }
        }
    }

    /** Asked when you switch the background on: its notice is how you see and stop it. */
    @Command
    fun notices(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 33) activity.runOnUiThread { activity.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 33) }
        invoke.resolve()
    }

    /** One public web page, for the AI to read (frontend/src/lib/agent.ts). Never an address inside your own network. */
    @Command
    fun page(invoke: Invoke) {
        val asked = invoke.parseArgs(PageArgs::class.java).url
        reading.execute {
            var c: HttpURLConnection? = null
            try {
                var url = URL(asked)
                for (hop in 0..4) {
                    if (url.protocol != "https" || url.port !in setOf(-1, 443)) throw IOException("endereço não permitido")
                    if (InetAddress.getAllByName(url.host).any { !isPublic(it) }) throw IOException("endereço não permitido")
                    c = (url.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 6_000
                        readTimeout = 8_000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")
                    }
                    if (c!!.responseCode !in 300..399) break
                    url = URL(url, c!!.getHeaderField("Location") ?: throw IOException("sem destino"))
                    c!!.disconnect()
                }
                val conn = c!!
                if (conn.responseCode != 200) throw IOException("o site respondeu ${conn.responseCode}")
                if (conn.contentType?.startsWith("text/") != true) throw IOException("não é uma página de texto")
                val charset = Regex("charset=\"?([\\w-]+)").find(conn.contentType)?.let { runCatching { charset(it.groupValues[1]) }.getOrNull() } ?: Charsets.UTF_8
                val text = conn.inputStream.reader(charset).use { r ->
                    val out = StringBuilder()
                    val part = CharArray(8192)
                    while (out.length < 1_500_000) { val n = r.read(part); if (n < 0) break; out.append(part, 0, n) }
                    out.toString()
                }
                invoke.resolve(JSObject().apply { put("page", text) })
            } catch (e: Exception) {
                invoke.reject("não consegui ler a página: ${e.message}")
            } finally {
                c?.disconnect()
            }
        }
    }

    /** Opens an app or panel the AI made (Atelie.kt). */
    @Command
    fun show(invoke: Invoke) {
        val a = invoke.parseArgs(ShowArgs::class.java)
        activity.runOnUiThread {
            showCreation(activity, a.id, a.title, a.html)
            invoke.resolve()
        }
    }

    /** Runs a creation inside a square of Jarvis's page. Resolves with a small picture of it, or "" when there is none. */
    @Command
    fun peek(invoke: Invoke) {
        val a = invoke.parseArgs(PeekArgs::class.java)
        activity.runOnUiThread { peek.show(a) { invoke.resolve(JSObject().apply { put("thumb", it) }) } }
    }

    /** Puts a drawing in the gallery. */
    @Command
    fun gallery(invoke: Invoke) {
        val png = Base64.decode(invoke.parseArgs(GalleryArgs::class.java).png, Base64.DEFAULT)
        if (Build.VERSION.SDK_INT < 29) return invoke.reject("Este Android não me deixa salvar. Tire um print.")
        work.execute {
            val pictures = activity.contentResolver
            var file: Uri? = null
            try {
                file = pictures.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, "Jarvis-${System.currentTimeMillis()}.png")
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Jarvis")
                })!!
                pictures.openOutputStream(file)!!.use { it.write(png) }
                invoke.resolve()
            } catch (e: Exception) {
                file?.let { pictures.delete(it, null, null) }
                invoke.reject("Não consegui salvar: ${e.message}")
            }
        }
    }

    /** A search page or news feed for frontend/src/lib/skills.ts. Only these two addresses, and no redirects: a web page can't send Ultron anywhere. */
    @Command
    fun lookup(invoke: Invoke) {
        val a = invoke.parseArgs(LookupArgs::class.java)
        val base = LOOKUPS[a.kind] ?: return invoke.reject("Unknown lookup")
        val india = Locale.getDefault().country == "IN"
        val brazil = Locale.getDefault().language == "pt"
        val where = if (a.kind == "web") (if (brazil) "&kl=br-pt" else "") else if (a.kind == "news") (if (brazil) "&hl=pt-BR&gl=BR&ceid=BR:pt-419" else if (india) "&hl=en-IN&gl=IN&ceid=IN:en" else "&hl=en-US&gl=US&ceid=US:en") else ""
        val url = if (a.kind == "news" && a.query.isBlank()) "https://news.google.com/rss?${where.drop(1)}" else base + Uri.encode(a.query.take(200)) + where
        work.execute {
            var c: HttpURLConnection? = null
            try {
                c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = false
                c.connectTimeout = 6_000
                c.readTimeout = 8_000
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")
                if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
                val page = c.inputStream.reader().use { r ->
                    val out = StringBuilder()
                    val part = CharArray(8192)
                    while (out.length < 400_000) { val n = r.read(part); if (n < 0) break; out.append(part, 0, n) }
                    out.toString()
                }
                invoke.resolve(JSObject().apply { put("page", page) })
            } catch (e: Exception) {
                invoke.reject("lookup failed: ${e.message}")
            } finally {
                c?.disconnect()
            }
        }
    }

    /** What Ultron says, or null when this phone can't: the sentence then goes to the AI. */
    private fun act(a: CommandArgs): String? = when (a.action) {
        "open" -> open(a.text)
        "settings" -> PAGES[a.text]?.let { go(Intent(it)); "Abrindo as configurações." }
        "alarm" -> if (a.hour !in 0..23 || a.minute !in 0..59) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(60)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            "Alarme marcado para ${clock(a.hour, a.minute)}."
        }
        "timer" -> if (a.number !in 1..86400) null else {
            countdown(a.number, "")?.let { "O app de relógio não aceita timer meu, então marquei um alarme para $it." } ?: "Timer iniciado: ${span(a.number)}."
        }
        "remindat" -> if (a.hour !in 0..23 || a.minute !in 0..59 || a.text.isBlank()) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(100)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            "Vou te lembrar às ${clock(a.hour, a.minute)}: ${a.text}. Está no app de relógio."
        }
        "remindin" -> if (a.number !in 1..86400 || a.text.isBlank()) null else {
            val at = countdown(a.number, a.text.take(100))
            "Vou te lembrar ${if (at == null) "em ${span(a.number)}" else "às $at"}: ${a.text}. Está no app de relógio."
        }
        "pause" -> if (!audio.isMusicActive) SILENT else { key(KeyEvent.KEYCODE_MEDIA_PAUSE); "Pausado." }
        "play" -> { key(KeyEvent.KEYCODE_MEDIA_PLAY); "Tocando." }
        "next" -> { key(KeyEvent.KEYCODE_MEDIA_NEXT); "Próxima." }
        "previous" -> { key(KeyEvent.KEYCODE_MEDIA_PREVIOUS); "A anterior." }
        "louder" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); "Aumentei." }
        "quieter" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); "Abaixei." }
        "volume" -> if (a.number !in 0..100) null else volume(a.number)
        "torch" -> torch(a.number == 1)
        "battery" -> battery()
        // The dialer opens with the number: you press call.
        "call" -> if (!Regex("""\+?\d{3,15}""").matches(a.text)) null else { go(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", a.text, null))); "É só tocar em ligar." }
        "playthis" -> play(a.text.take(100))
        "site" -> if (Uri.parse(a.text).scheme != "https") null else { go(Intent(Intent.ACTION_VIEW, Uri.parse(a.text))); "Abri o site." }
        "map" -> { go(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(a.text)}"))); "Abri o mapa." }
        "event" -> {
            go(Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).putExtra(CalendarContract.Events.TITLE, a.text).putExtra(CalendarContract.Events.EVENT_LOCATION, a.extra)
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, a.begin).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, a.end))
            "O evento está pronto na agenda. Falta o usuário salvar."
        }
        "email" -> {
            val to = if ("@" in a.text) a.text else ""
            go(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${Uri.encode(to, "@")}?subject=${Uri.encode(a.subject)}&body=${Uri.encode(a.extra)}")))
            "O e-mail está pronto. Falta o usuário ${if (to.isEmpty()) "pôr o endereço e " else ""}enviar."
        }
        "callname" -> toNumber(a.text) { go(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", it, null))); "O telefone está aberto. Falta o usuário tocar em ligar." }
        "sms" -> toNumber(a.text) { go(Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", it, null)).putExtra("sms_body", a.extra)); READY }
        "whatsapp" -> if (a.text.isBlank()) whatsapp("", a.extra) else toNumber(a.text) { whatsapp(it, a.extra) }
        else -> null
    }

    /** Starts a timer. Samsung's clock takes none from other apps: then it sets an alarm, and gives its time. */
    private fun countdown(seconds: Int, label: String): String? {
        try {
            go(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds).putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return null
        } catch (e: ActivityNotFoundException) {
            val (hour, minute) = alarmFor(Calendar.getInstance(), seconds) ?: throw e
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return clock(hour, minute)
        }
    }

    private class InBackground : Exception()

    /** From the background Android drops this without a word, unless Pilot (an accessibility service) is on. */
    private fun go(intent: Intent) {
        if (!MainActivity.onScreen && PilotService.on == null) throw InBackground()
        activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Only an app whose name is that, or starts with it: "open the door" is not for us. */
    private fun open(name: String): String? {
        val pm = activity.packageManager
        val want = name.trim().lowercase()
        if (want.length < 2) return null
        val apps = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.loadLabel(pm).toString() to it.activityInfo.packageName }
        val (label, id) = apps.firstOrNull { it.first.lowercase() == want } ?: apps.filter { it.first.lowercase().startsWith("$want ") }.minByOrNull { it.first.length } ?: return null
        go(pm.getLaunchIntentForPackage(id) ?: return null)
        return "Abrindo $label."
    }

    private fun whatsapp(number: String, text: String): String {
        // WhatsApp wants the country: a Brazilian number without one gets 55.
        val digits = number.filter(Char::isDigit).trimStart('0')
        val whole = if (digits.isEmpty() || number.startsWith("+") || digits.length !in 10..11) digits else "55$digits"
        go(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$whole?text=${Uri.encode(text)}")))
        return if (number.isEmpty()) "O WhatsApp está aberto com a mensagem. Falta o usuário escolher a pessoa e enviar." else READY
    }

    /** Does [then] with the number of a contact, or with the number itself. The AI never gets a number from here. */
    private fun toNumber(who: String, then: (String) -> String): String {
        val typed = who.filterNot { it in " ()-." }
        if (Regex("""\+?\d{3,15}""").matches(typed)) return then(typed)
        if (activity.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            activity.runOnUiThread { activity.requestPermissions(arrayOf(Manifest.permission.READ_CONTACTS), 38) }
            return "O usuário precisa permitir os contatos na tela e pedir de novo."
        }
        val found = LinkedHashMap<String, String>() // name to its first number
        val find = Uri.withAppendedPath(Phone.CONTENT_FILTER_URI, Uri.encode(who.trim()))
        activity.contentResolver.query(find, arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER), null, null, "${Phone.IS_SUPER_PRIMARY} DESC")?.use { c ->
            while (c.moveToNext()) { val name = c.getString(0) ?: continue; val number = c.getString(1) ?: continue; if (name !in found) found[name] = number }
        }
        val one = found.entries.singleOrNull() ?: found.entries.singleOrNull { it.key.equals(who.trim(), ignoreCase = true) }
        if (one == null) return if (found.isEmpty()) "Não achei esse contato." else "Achei ${found.size} contatos com esse nome. Peça o nome completo."
        return then(one.value.filter { it.isDigit() || it == '+' })
    }

    private fun key(code: Int) {
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    private fun volume(percent: Int): String {
        val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (percent * most / 100.0).roundToInt().coerceAtLeast(if (percent > 0) 1 else 0), AudioManager.FLAG_SHOW_UI)
        return if (percent == 0) "Sem som." else "Volume em $percent por cento."
    }

    private fun torch(on: Boolean): String {
        val cameras = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val none = "Este celular não tem lanterna."
        return try {
            val id = cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: return none
            cameras.setTorchMode(id, on)
            if (on) "Lanterna ligada." else "Lanterna desligada."
        } catch (_: Exception) {
            "A câmera está em uso, então não consigo mexer na lanterna."
        }
    }

    private fun battery(): String {
        val b = activity.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        return "A bateria está em ${b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)} por cento${if (b.isCharging) ", carregando" else ""}."
    }

    /** Your music app plays it; without one that takes a search, YouTube shows it. */
    private fun play(what: String): String? {
        if (what.isBlank()) return null
        val ask = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(SearchManager.QUERY, what).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
        return try {
            // With several music apps and no favourite, Android asks which one.
            val asks = activity.packageManager.resolveActivity(ask, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == "android"
            go(ask)
            if (asks) "Escolha o app para tocar $what." else "Tocando $what."
        } catch (_: ActivityNotFoundException) {
            go(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(what)}")))
            "Aqui está $what no YouTube."
        }
    }

    companion object {
        private val LOOKUPS = mapOf("web" to "https://html.duckduckgo.com/html/?q=", "news" to "https://news.google.com/rss/search?q=")
        private val MOBILE = Regex("^(rmnet|ccmni|pdp|v4-|clat|tun|ppp|dummy)")
        private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
        private const val READY = "A mensagem está pronta na tela. Falta o usuário enviar."
        private const val SILENT = "Não tem nada tocando."
        private val PAGES = mapOf(
            "main" to Settings.ACTION_SETTINGS, "wifi" to Settings.ACTION_WIFI_SETTINGS, "bluetooth" to Settings.ACTION_BLUETOOTH_SETTINGS,
            "display" to Settings.ACTION_DISPLAY_SETTINGS, "sound" to Settings.ACTION_SOUND_SETTINGS, "battery" to Intent.ACTION_POWER_USAGE_SUMMARY,
            "storage" to Settings.ACTION_INTERNAL_STORAGE_SETTINGS, "apps" to Settings.ACTION_APPLICATION_SETTINGS,
            "location" to Settings.ACTION_LOCATION_SOURCE_SETTINGS, "notifications" to "android.settings.ALL_APPS_NOTIFICATION_SETTINGS",
        )

        fun clock(h: Int, m: Int) = "%d:%02d".format(h, m)

        fun span(s: Int): String = listOf(s / 3600 to "hora", s / 60 % 60 to "minuto", s % 60 to "segundo")
            .filter { it.first > 0 }.joinToString(" ") { "${it.first} ${it.second}${if (it.first == 1) "" else "s"}" }
    }
}

/** On the internet, not in your home or on this phone. */
internal fun isPublic(a: InetAddress): Boolean {
    val b = a.address
    return !(a.isLoopbackAddress || a.isAnyLocalAddress || a.isLinkLocalAddress || a.isSiteLocalAddress || a.isMulticastAddress ||
        (a is Inet6Address && b[0].toInt() and 0xfe == 0xfc) || (b.size == 4 && b[0].toInt() == 100 && b[1].toInt() and 0xc0 == 64))
}

private val CLOCK = setOf("alarm", "timer", "remindat", "remindin")

/** The alarm that stands in for a timer: whole minutes, never early. Null when an alarm can't: under a minute, or a day away. */
internal fun alarmFor(now: Calendar, seconds: Int): Pair<Int, Int>? {
    if (seconds !in 60..86_000) return null
    val at = (now.clone() as Calendar).apply { add(Calendar.SECOND, seconds + 59) }
    return at.get(Calendar.HOUR_OF_DAY) to at.get(Calendar.MINUTE)
}
