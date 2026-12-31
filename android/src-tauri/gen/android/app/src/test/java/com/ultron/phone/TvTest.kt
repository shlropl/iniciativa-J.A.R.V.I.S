package com.ultron.phone

import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

/** A pretend Samsung TV: the same addresses and messages, on this computer. */
class TvTest {
    private val kept = HashMap<String, String?>()
    private val memory = object : TvMemory {
        override fun get(key: String) = kept[key]
        override fun set(key: String, value: String?) { kept[key] = value }
    }
    private val rest = MockWebServer()
    private lateinit var remote: MockWebServer
    private val asked = LinkedBlockingQueue<String>()
    private val keys = LinkedBlockingQueue<String>()
    private var apps = mapOf("111299001912" to "YouTube")
    private var power = "on"
    private var id = "uuid:1"
    private var answer: String? = """{"event":"ms.channel.connect","data":{"token":"12345678"}}"""

    private fun remoteServer() = MockWebServer().apply {
        val own = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
        useHttps(HandshakeCertificates.Builder().heldCertificate(own).build().sslSocketFactory(), false)
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                asked.add(request.path!!)
                return MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) { answer?.let { webSocket.send(it) } }
                    override fun onMessage(webSocket: WebSocket, text: String) { JSONObject(text).getJSONObject("params").let { keys.add(it.optString("DataOfCmd").ifEmpty { it.optJSONObject("data")?.getString("metaTag") ?: it.getString("TypeOfRemote") }) } }
                    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null) }
                })
            }
        }
        start()
    }

    @Before fun start() {
        rest.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path!!
                if (path == "/api/v2/") return MockResponse().setBody("""{"device":{"type":"Samsung SmartTV","id":"$id","name":"[TV] Samsung QN90 50","PowerState":"$power","wifiMac":"aa:bb:cc:00:11:22"}}""")
                val name = apps[path.substringAfterLast('/')] ?: return MockResponse().setResponseCode(404)
                if (request.method == "POST") asked.add("POST $name")
                return MockResponse().setBody(if (request.method == "POST") "true" else """{"name":"$name"}""")
            }
        }
        rest.start()
        remote = remoteServer()
    }
    @After fun stop() { rest.shutdown(); remote.shutdown() }

    private fun tv(found: List<String> = listOf("localhost"), mine: Boolean = true) = Tv(memory, rest.port, remote.port, 2) { found.map { Found(it, mine) } }
    private fun problem(what: () -> Unit) = assertThrows(TvProblem::class.java, what).message!!

    @Test fun opensAnApp() {
        assertEquals("Abrindo YouTube na TV.", tv().open("youtube"))
        assertEquals("POST YouTube", asked.poll(1, TimeUnit.SECONDS))
        assertEquals("localhost", kept["host"])
    }
    @Test fun neverOpensAnotherApp() {
        apps = mapOf("3201908019022" to "Outra Coisa")
        assertTrue(problem { tv().open("globoplay") }.startsWith("Não achei globoplay"))
        assertNull(asked.poll())
    }
    @Test fun saysWhenThereIsNoTv() = assertEquals(Tv.MISSING, problem { tv(emptyList()).open("youtube") })
    @Test fun neverTouchesANeighboursTv() {
        assertTrue(problem { tv(mine = false).open("youtube") }.contains("diga: usar a TV Samsung QN90 50"))
        assertNull(asked.poll()); assertNull(kept["host"])
        assertEquals("Certo, a sua TV é a Samsung QN90 50.", tv(mine = false).use("samsung qn90"))
        assertEquals("Abrindo YouTube na TV.", tv(mine = false).open("youtube"))
        asked.clear(); id = "uuid:2" // another TV got that address
        assertTrue(problem { tv(mine = false).open("youtube") }.contains("Se for a sua"))
        assertNull(asked.poll())
    }
    @Test fun changesChannelInputAndText() {
        fun sent(n: Int) = List(n) { keys.poll(1, TimeUnit.SECONDS) }
        tv().channel(12); assertEquals(listOf("KEY_1", "KEY_2", "KEY_ENTER"), sent(3))
        tv().hdmi(2); assertEquals(listOf("KEY_HDMI2"), sent(1))
        tv().key("down", 3); assertEquals(listOf("KEY_DOWN", "KEY_DOWN", "KEY_DOWN"), sent(3))
        assertTrue(problem { tv().hdmi(9) }.contains("1 a 4"))
    }

    @Test fun findsAVideoAndPlaysItOnTheTv() {
        val web = MockWebServer().apply {
            enqueue(MockResponse().setBody("""{"adSlot":{"videoId":"ANUNCIO0000"}},{"videoRenderer":{"videoId":"abc-DEF_123","x":1}}""")); enqueue(MockResponse().setResponseCode(201)); start()
        }
        val tv = Tv(memory, rest.port, remote.port, 2, youtube = web.url("").toString().trimEnd('/'), dialPort = web.port) { listOf(Found("localhost", true)) }
        assertEquals("Colocando racionais mc's no YouTube da TV.", tv.video("racionais mc's"))
        assertEquals("/results?search_query=racionais+mc%27s", web.takeRequest().path)
        web.takeRequest().let { assertEquals("/ws/apps/YouTube", it.path); assertEquals("v=abc-DEF_123", it.body.readUtf8()) }
        web.shutdown()
    }

    @Test fun listsSongsWithTheirNames() {
        val web = MockWebServer().apply {
            enqueue(MockResponse().setBody("""{"videoRenderer":{"videoId":"abc-DEF_123","thumbnail":{},"title":{"runs":[{"text":"Di\u00e1rio \"ao vivo\""}]}}},{"videoRenderer":{"videoId":"abc-DEF_123"}},{"videoRenderer":{"videoId":"zzzzzzzzzzz","title":{"runs":[{"text":"B"}]}}}""")); enqueue(MockResponse().setBody("nada")); start()
        }
        val tv = Tv(memory, rest.port, remote.port, 2, youtube = web.url("").toString().trimEnd('/')) { emptyList() }
        assertEquals(listOf("abc-DEF_123 Diário \"ao vivo\"", "zzzzzzzzzzz B"), tv.songs("x").map { "${it.id} ${it.title}" })
        assertEquals("Não achei vídeo de x no YouTube.", problem { tv.songs("x"); "" })
        web.shutdown()
    }
    @Test fun opensAPageInItsBrowser() {
        assertFalse(tv().showScreen { "10.0.0.1:8080" })
        assertEquals("http://10.0.0.1:8080/", keys.poll(1, TimeUnit.SECONDS))
    }
    @Test fun knocksInItsOwnHotspot() {
        val hotspot = Net(java.net.InetAddress.getByName("127.0.0.2"), 29, true)
        java.net.ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.5")).use { assertEquals(listOf("127.0.0.5"), Tv.knock(hotspot, it.localPort)) }
        assertTrue(hotspot.holds("127.0.0.6")); assertFalse(hotspot.holds("127.0.0.9"))
    }
    @Test fun pressesKeysAndKeepsThePermission() {
        assertEquals("Aumentei a TV.", tv().key("louder", 3))
        repeat(3) { assertEquals("KEY_VOLUP", keys.poll(1, TimeUnit.SECONDS)) }
        assertFalse(asked.poll()!!.contains("token"))
        assertEquals("12345678", kept["token"])
        tv().key("mute", 1)
        assertTrue(asked.poll()!!.endsWith("token=12345678"))
    }
    @Test fun saysWhenTheTvRefuses() {
        answer = """{"event":"ms.channel.unauthorized"}"""
        assertTrue(problem { tv().key("mute", 1) }.startsWith("A TV não me autorizou"))
    }
    @Test fun asksYouToAllowIt() {
        answer = null
        assertTrue(problem { tv().key("mute", 1) }.contains("Permitir"))
        assertNull(keys.poll())
    }
    @Test fun sendsNothingToAnotherTv() {
        tv().key("mute", 1)
        remote.shutdown(); remote = remoteServer(); keys.clear(); asked.clear()
        assertTrue(problem { tv().key("mute", 1) }.contains("não é a mesma"))
        assertNull(asked.poll())
    }
    @Test fun powerKeyOnlyWhenNeeded() {
        assertEquals("A TV já está ligada.", tv().on())
        power = "standby"
        assertEquals("A TV já está desligada.", tv().off())
        assertNull(keys.poll())
        assertEquals("Ligando a TV.", tv().on())
        assertEquals("KEY_POWER", keys.poll(1, TimeUnit.SECONDS))
    }
    @Test fun wakePacketHasTheAddress16Times() {
        val p = Tv.wakePacket("aa:bb:cc:00:11:22")
        assertEquals(102, p.size)
        assertEquals(0xaa.toByte(), p[6]); assertEquals(0x22.toByte(), p[101])
    }
}
