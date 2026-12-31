package com.ultron.phone

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test

/** A pretend TV in developer mode: it takes a file, checks each packet, and answers an install. */
class SdbTest {
    private val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    private val got = ByteArrayOutputStream()
    private val services = mutableListOf<String>()
    private var answer = "install completed"

    private fun serve() = Thread {
        server.accept().use { s ->
            val input = DataInputStream(s.getInputStream())
            fun send(c: String, a: Int, b: Int, d: ByteArray = ByteArray(0)) {
                val w = ByteBuffer.wrap(c.toByteArray()).order(ByteOrder.LITTLE_ENDIAN).int
                val all = ByteBuffer.allocate(24 + d.size).order(ByteOrder.LITTLE_ENDIAN).putInt(w).putInt(a).putInt(b).putInt(d.size).putInt(d.sumOf { it.toInt() and 255 }).putInt(w.inv()).put(d).array()
                all.asList().chunked(11).forEach { s.getOutputStream().write(it.toByteArray()) } // in crumbs
            }
            var waiting = false
            while (true) {
                val h = ByteArray(24).also { try { input.readFully(it) } catch (_: Exception) { return@Thread } }
                val b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN)
                val data = ByteArray(b.getInt(12)).also(input::readFully)
                check(data.size <= 1024 || String(h, 0, 4) == "CNXN"); check(b.getInt(16) == data.sumOf { it.toInt() and 255 }); check(b.getInt(20) == b.getInt(0).inv())
                val from = b.getInt(4)
                when (String(h, 0, 4)) {
                    "CNXN" -> send("CNXN", 0x01000000, 1024, "device::".toByteArray())
                    "OPEN" -> {
                        val name = String(data).trimEnd('\u0000'); services.add(name)
                        send("OKAY", 50, from)
                        if (name == "capability:") { send("WRTE", 50, from, "profile_name:tv\nplatform_version:6.5\n".toByteArray()); waiting = true }
                        if (name.startsWith("shell:")) { send("WRTE", 50, from, "app_id[x] install start\n".toByteArray()); send("WRTE", 50, from, "app_id[x] $answer\n".toByteArray()) }
                    }
                    "WRTE" -> {
                        got.write(data); send("OKAY", 50, from)
                        val n = got.size()
                        if (n >= 8 && String(got.toByteArray(), n - 8, 4) == "DONE") send("WRTE", 50, from, "OKAY\u0000\u0000\u0000\u0000".toByteArray())
                    }
                    "OKAY" -> if (waiting) { waiting = false; send("CLSE", 50, from) }
                }
            }
        }
    }.start()

    /** The file, out of the DATA parts. */
    private fun file(): ByteArray {
        val b = ByteBuffer.wrap(got.toByteArray()).order(ByteOrder.LITTLE_ENDIAN); val out = ByteArrayOutputStream()
        while (b.remaining() >= 8) {
            val tag = ByteArray(4).also(b::get).let(::String); val n = b.int
            if (tag == "DONE") break
            val body = ByteArray(n).also(b::get)
            if (tag == "SEND") assertEquals("/x/jarvis.wgt,33188", String(body)) else out.write(body)
        }
        return out.toByteArray()
    }

    @Test fun sendsAFileAndInstallsIt() {
        serve()
        val wgt = ByteArray(70_000) { (it * 7).toByte() }
        Sdb("127.0.0.1", server.localPort).use { s ->
            assertEquals("6.5", s.version())
            s.push("/x/jarvis.wgt", wgt)
            assertTrue(s.run("vd_appinstall a.b /x/jarvis.wgt") { it.contains("completed") }.contains("install completed"))
        }
        assertArrayEquals(wgt, file())
        assertEquals(listOf("capability:", "sync:", "shell:0 vd_appinstall a.b /x/jarvis.wgt"), services)
    }

    @Test fun tellsWhatIsMissingOrWhatTheTvSaid() {
        val memory = object : TvMemory { val m = HashMap<String, String?>(); override fun get(key: String) = m[key]; override fun set(key: String, value: String?) { m[key] = value } }
        var mode = "0"; var ip = ""
        val rest = okhttp3.mockwebserver.MockWebServer().apply {
            dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
                override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest) = okhttp3.mockwebserver.MockResponse().setBody("""{"device":{"type":"Samsung SmartTV","id":"u","name":"TV","developerMode":"$mode","developerIP":"$ip"}}""")
            }
            start(InetAddress.getByName("127.0.0.1"), 0)
        }
        val tv = Tv(memory, rest.port, 1, 2, server.localPort, nets = { listOf(Net(InetAddress.getByName("127.0.0.1"), 24, true)) }) { listOf(Found("127.0.0.1", true)) }
        fun problem() = assertThrows(TvProblem::class.java) { tv.install(ByteArray(9)) }.message!!
        assertTrue(problem().contains("está desligado")); mode = "1"; ip = "1.2.3.4"
        assertTrue(problem().contains("só aceita apps do IP 1.2.3.4")); ip = "127.0.0.1"
        answer = "install failed[118, -12], reason: Check certificate error"; serve()
        problem().let { assertTrue(it, it.contains("Tizen 6.5") && it.contains("118, -12")) }
        rest.shutdown()
    }
}
