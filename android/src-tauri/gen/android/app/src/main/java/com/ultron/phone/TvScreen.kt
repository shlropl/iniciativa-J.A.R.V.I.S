package com.ultron.phone

import java.io.Closeable
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Jarvis's screen for the TV's own browser: one page and what it shows now, at an address short enough to type with the
 * remote, and Jarvis's voice. Only the TV is answered, and all it can tell is whether its sound works, that OK was pressed, which music button, where you left the widgets, and what you did on the board. No Android classes here, so tests can run it.
 */
class TvScreen(phone: InetAddress, private val tv: InetAddress, private val page: String, port: Int = 8080) : Closeable {
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(phone, port), 8) }
    private val workers = Executors.newCachedThreadPool()
    private val asked = CountDownLatch(1)
    private val lock = Object()
    private var state = "{}"
    private var version = 0
    private val born = System.currentTimeMillis() // a page of an older screen loads the new one
    val address = "${phone.hostAddress}:${server.localPort}"
    /** The TV fetched the page, whether or not it runs. */
    @Volatile var fetched = false
        private set
    /** The page is on screen and may make sound. */
    @Volatile var sound = false
        private set
    /** The TV has just opened the page. */
    @Volatile var onPage: (() -> Unit)? = null
    /** The page is in front, waiting for the phone's pointer. */
    @Volatile var here = false
        private set
    private val files = HashMap<String, ByteArray>()
    private var frame: ByteArray? = null
    private var frames = 0
    private val waiting = ArrayDeque<Pair<Int, String>>()
    private var orders = 0
    private var turns = 0
    @Volatile private var fresh = false
    private var saying = 0 // the sentence the TV should be saying, 0 for silence
    private var clip: ByteArray? = null
    private var taken = false
    private var said: Boolean? = null

    init {
        workers.execute {
            while (!server.isClosed) {
                val s = try { server.accept() } catch (_: IOException) { break }
                if (s.inetAddress != tv) s.close() else workers.execute { try { s.use(::answer) } catch (_: IOException) {} catch (_: InterruptedException) {} }
            }
        }
    }

    fun show(json: String) = synchronized(lock) { state = json; version++; lock.notifyAll() }

    /** Says one recorded sentence (WAV) on the TV and waits for its end. False when the TV did not: then the phone says it. */
    fun voice(wav: ByteArray): Boolean = synchronized(lock) {
        val turn = ++turns
        clip = wav; taken = false; said = null
        tell(turn)
        wait(4_000) { taken || saying != turn }
        if (taken) wait(millis(wav) + 6_000) { said != null || saying != turn }
        if (saying != turn) return true // cut off on purpose
        val ok = said == true
        if (!ok) sound = false // until its page asks again
        clip = null
        tell(0)
        ok
    }

    /** A project's page, which the TV's page runs in a locked frame. */
    fun file(id: String, html: String) = synchronized(lock) {
        require(Regex("a\\d{1,16}").matches(id))
        files[id] = html.toByteArray()
    }

    /** One picture of the phone's camera, for whoever is watching. Null: the camera closed. */
    fun picture(jpeg: ByteArray?) = synchronized(lock) { frame = jpeg; frames++; lock.notifyAll() }

    /** A move of the pointer or a button pressed on the phone (JSON), for the page to do at once. */
    fun control(json: String) = synchronized(lock) {
        waiting.addLast(++orders to json)
        while (waiting.size > 64) waiting.removeFirst()
        lock.notifyAll()
    }

    fun silence() = synchronized(lock) { if (saying != 0) tell(0) }

    private fun tell(turn: Int) { saying = turn; version++; lock.notifyAll() }

    private fun wait(ms: Long, done: () -> Boolean) {
        val end = System.nanoTime() + ms * 1_000_000
        while (!done() && !server.isClosed) {
            val left = (end - System.nanoTime()) / 1_000_000
            if (left <= 0) return
            lock.wait(left)
        }
    }

    /** True once the TV really shows the page: it then asks what to show. */
    fun waitForTv(seconds: Long) = asked.await(seconds, TimeUnit.SECONDS)

    private fun answer(s: Socket) {
        s.soTimeout = 5_000
        val lines = s.getInputStream().bufferedReader(Charsets.ISO_8859_1).lineSequence().takeWhile { it.isNotEmpty() }.take(100).toList()
        val line = lines.firstOrNull() ?: return
        // Another site open on the TV can't pass its own name off as this address.
        if (lines.none { it.replace(" ", "").equals("host:$address", ignoreCase = true) }) return
        val path = Regex("GET (\\S+) HTTP/1\\.[01]").matchEntire(line)?.groupValues?.get(1) ?: return
        val now = Regex("/s\\?v=(\\d{1,9})&som=([01])").matchEntire(path)?.groupValues
        val media = Regex("/m\\?a=(previous|next|toggle|here|stop|board|close)").matchEntire(path)?.groupValues?.get(1)
        val layout = Regex("/w\\?l=((?:[a-z]{3}:\\d{1,3},\\d{1,3};){1,8})").matchEntire(path)?.groupValues?.get(1)
        val order = Regex("/c\\?n=(-[12]|\\d{1,9})").matchEntire(path)?.groupValues?.get(1)?.toInt()
        val project = Regex("/h\\?n=(a\\d{1,16})").matchEntire(path)?.groupValues?.get(1)
        val board = Regex("/l\\?d=([\\w%.~!*'()-]{2,12000})").matchEntire(path)?.groupValues?.get(1)
        val file = Regex("/f\\?n=(\\d{1,9})").matchEntire(path)?.groupValues?.get(1)?.toInt()
        val end = Regex("/fim\\?n=(\\d{1,9})&ok=([01])").matchEntire(path)?.groupValues
        when {
            path == "/" -> { fetched = true; fresh = true; send(s, "text/html; charset=utf-8", page.toByteArray()) }
            now != null -> {
                asked.countDown()
                sound = now[2] == "1"
                if (fresh) { fresh = false; onPage?.invoke() }
                val answer = synchronized(lock) {
                    // Answered at once when something changed, else after a while with the same.
                    wait(20_000) { version != now[1].toInt() }
                    """{"v":$version,"voz":$saying,"nasc":$born,"now":$state}"""
                }
                send(s, "application/json; charset=utf-8", answer.toByteArray())
            }
            path == "/ok" -> {
                // Only our own page can send this header: another site on the TV can't make the phone listen.
                if (lines.none { it.replace(" ", "").equals("x-jarvis:1", ignoreCase = true) }) return
                onOk?.invoke()
                send(s, "text/plain", ByteArray(0))
            }
            media != null -> {
                if (lines.none { it.replace(" ", "").equals("x-jarvis:1", ignoreCase = true) }) return
                onMedia?.invoke(media)
                send(s, "text/plain", ByteArray(0))
            }
            layout != null -> {
                if (lines.none { it.replace(" ", "").equals("x-jarvis:1", ignoreCase = true) }) return
                onLayout?.invoke(layout)
                send(s, "text/plain", ByteArray(0))
            }
            board != null -> {
                if (lines.none { it.replace(" ", "").equals("x-jarvis:1", ignoreCase = true) }) return
                // Read and written again here, so only plain data goes on to Jarvis.
                val op = try { org.json.JSONObject(java.net.URLDecoder.decode(board, "UTF-8")).toString() } catch (_: org.json.JSONException) { return } catch (_: IllegalArgumentException) { return }
                onBoard?.invoke(op)
                send(s, "text/plain", ByteArray(0))
            }
            project != null -> {
                val html = synchronized(lock) { files[project] } ?: return s.getOutputStream().write(NOTHING)
                send(s, "text/html; charset=utf-8", html, "Content-Security-Policy: sandbox allow-scripts\r\n")
            }
            path.startsWith("/v?") -> film(s)
            order != null -> {
                here = order != -2 // it says so when another app covers it
                val answer = synchronized(lock) {
                    if (order >= 0) wait(20_000) { orders > order }
                    """{"n":$orders,"c":[${if (order < 0) "" else waiting.filter { it.first > order }.joinToString(",") { it.second }}]}"""
                }
                send(s, "application/json; charset=utf-8", answer.toByteArray())
            }
            file != null -> {
                val wav = synchronized(lock) { clip?.takeIf { file == saying }?.also { taken = true; lock.notifyAll() } } ?: return
                send(s, "audio/wav", wav)
            }
            end != null -> {
                synchronized(lock) { if (end[1].toInt() == saying) { said = end[2] == "1"; lock.notifyAll() } }
                send(s, "text/plain", ByteArray(0))
            }
            else -> s.getOutputStream().write(NOTHING)
        }
    }

    /** The camera as a row of pictures (MJPEG), always the newest: a slow Wi-Fi skips some instead of falling behind. */
    private fun film(s: Socket) {
        val out = s.getOutputStream()
        out.write("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=q\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray())
        var seen = 0
        while (!server.isClosed) {
            val now = synchronized(lock) { wait(10_000) { frames != seen }; seen = frames; frame } ?: return
            out.write("--q\r\nContent-Type: image/jpeg\r\nContent-Length: ${now.size}\r\n\r\n".toByteArray())
            out.write(now)
            out.write("\r\n".toByteArray())
            out.flush()
        }
    }

    private fun send(s: Socket, type: String, body: ByteArray, more: String = "") {
        s.getOutputStream().apply {
            write("HTTP/1.1 200 OK\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n${more}Connection: close\r\n\r\n".toByteArray())
            write(body)
            flush()
        }
    }

    override fun close() {
        server.close()
        synchronized(lock) { lock.notifyAll() }
        workers.shutdownNow()
    }

    companion object {
        /** The screen that is up now: the voice goes there too. */
        @Volatile var up: TvScreen? = null
        /** OK on the TV's remote: MainActivity tells the page. */
        @Volatile var onOk: (() -> Unit)? = null

        /** What you did on the board, as JSON. */
        @Volatile var onBoard: ((String) -> Unit)? = null
        private val NOTHING = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()

        /** Where you left the widgets: "mus:69,9;" and so on, in percent. */
        @Volatile var onLayout: ((String) -> Unit)? = null

        /** A music button on the TV. */
        @Volatile var onMedia: ((String) -> Unit)? = null

        /** How long a WAV lasts, by the bytes per second in its header. */
        internal fun millis(wav: ByteArray): Long {
            if (wav.size < 44) return 0
            val perSecond = (0..3).sumOf { (wav[28 + it].toLong() and 255) shl (8 * it) }
            return if (perSecond == 0L) 0 else ((wav.size - 44) * 1000L / perSecond).coerceAtMost(300_000)
        }
    }
}
