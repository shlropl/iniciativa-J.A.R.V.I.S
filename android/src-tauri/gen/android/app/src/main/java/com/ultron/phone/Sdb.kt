package com.ultron.phone

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Samsung's developer link to a TV (port 26101): the same packets as Android's adb. It sends one file and runs one command.
 * The TV only answers in developer mode, and only to the address written there. No Android classes here, so tests can run it.
 */
class Sdb(host: String, port: Int = PORT) : Closeable {
    private val socket = Socket()
    private val input: DataInputStream
    private var limit = 4096
    private var next = 1

    private class Packet(val command: String, val a: Int, val b: Int, val data: ByteArray)

    init {
        try {
            socket.connect(InetSocketAddress(host, port), 5_000)
            socket.soTimeout = 120_000 // an install is silent for long
            input = DataInputStream(socket.getInputStream().buffered())
            send("CNXN", 0x01000000, limit, "host::\u0000".toByteArray())
            val hello = read()
            if (hello.command != "CNXN") throw IOException("a TV pediu ${hello.command}")
            limit = hello.b.coerceIn(256, 4096)
        } catch (e: IOException) {
            socket.close()
            throw e
        }
    }

    private fun send(command: String, a: Int, b: Int, data: ByteArray = ByteArray(0)) {
        val word = ByteBuffer.wrap(command.toByteArray()).order(ByteOrder.LITTLE_ENDIAN).int
        socket.getOutputStream().write(ByteBuffer.allocate(24 + data.size).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(word).putInt(a).putInt(b).putInt(data.size).putInt(data.sumOf { it.toInt() and 255 }).putInt(word.inv()).put(data).array())
    }

    private fun read(): Packet {
        val head = ByteArray(24).also(input::readFully)
        val h = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN)
        val size = h.getInt(12)
        if (size !in 0..1_000_000) throw IOException("resposta estranha da TV")
        return Packet(String(head, 0, 4), h.getInt(4), h.getInt(8), ByteArray(size).also(input::readFully))
    }

    /** One service from start to end: sends [parts], each once the last was taken, and gives back all the TV wrote until [done]. */
    private fun service(name: String, parts: List<ByteArray> = emptyList(), done: (ByteArray) -> Boolean = { false }): ByteArray {
        val me = next++
        val out = ByteArrayOutputStream()
        val left = ArrayDeque(parts.flatMap { p -> p.asList().chunked(limit).map { it.toByteArray() } })
        send("OPEN", me, 0, "$name\u0000".toByteArray())
        while (true) {
            val p = read()
            if (p.b != me) continue // the end of the one before
            when (p.command) {
                "OKAY" -> left.removeFirstOrNull()?.let { send("WRTE", me, p.a, it) }
                "WRTE" -> {
                    out.write(p.data)
                    send("OKAY", me, p.a)
                    if (out.size() > 1_000_000) throw IOException("resposta grande demais da TV")
                    if (done(out.toByteArray())) { send("CLSE", me, p.a); return out.toByteArray() }
                }
                "CLSE" -> return out.toByteArray()
            }
        }
    }

    /** "6.5" and the like, or null when the TV won't say. */
    fun version(): String? = Regex("platform_version:([\\d.]+)").find(String(service("capability:")))?.groupValues?.get(1)

    fun run(command: String, done: (String) -> Boolean): String = String(service("shell:0 $command") { done(String(it)) })

    fun push(path: String, data: ByteArray) {
        fun part(tag: String, n: Int, body: ByteArray = ByteArray(0)) = ByteBuffer.allocate(8 + body.size).order(ByteOrder.LITTLE_ENDIAN).put(tag.toByteArray()).putInt(n).put(body).array()
        val to = "$path,${0x81A4}".toByteArray() // an ordinary file, 0644
        val all = ByteArrayOutputStream()
        all.write(part("SEND", to.size, to))
        for (i in data.indices step 32_768) data.copyOfRange(i, minOf(i + 32_768, data.size)).let { all.write(part("DATA", it.size, it)) }
        all.write(part("DONE", (System.currentTimeMillis() / 1000).toInt()))
        val answer = String(service("sync:", listOf(all.toByteArray())) { it.size >= 8 }, Charsets.ISO_8859_1)
        if (answer.startsWith("FAIL")) throw IOException("a TV recusou o arquivo: ${answer.drop(8)}")
        if (!answer.startsWith("OKAY")) throw EOFException("a TV não confirmou o arquivo")
    }

    override fun close() = socket.close()

    companion object { const val PORT = 26101 }
}
