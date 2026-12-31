package com.ultron.phone

import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import org.junit.Assert.*
import org.junit.Test

class TvScreenTest {
    private val here = InetAddress.getByName("127.0.0.1")
    private fun get(url: String) = (URL(url).openConnection() as HttpURLConnection).run { responseCode to (if (responseCode == 200) inputStream.reader().readText().replace(Regex("\"nasc\":\\d{13},"), "") else "") }

    @Test fun showsThePageAndWhatChanges() = TvScreen(here, here, "<p>Olá</p>", 0).use { s ->
        assertEquals(200 to "<p>Olá</p>", get("http://${s.address}/"))
        assertFalse(s.waitForTv(0)) // the page alone is not yet proof that it runs
        s.show("""{"text":"é"}""")
        assertEquals(200 to """{"v":1,"voz":0,"now":{"text":"é"}}""", get("http://${s.address}/s?v=0&som=0"))
        assertTrue(s.waitForTv(0))
        val start = System.nanoTime()
        Thread { Thread.sleep(300); s.show("""{"text":"b"}""") }.start()
        assertEquals(200 to """{"v":2,"voz":0,"now":{"text":"b"}}""", get("http://${s.address}/s?v=1&som=0"))
        assertTrue(System.nanoTime() - start in 200_000_000..5_000_000_000)
    }
    private val wav = ByteArray(44 + 16_000).also { it[28] = 0x80.toByte(); it[29] = 0x3e } // one second at 16000 bytes each
    private fun later(what: () -> Unit) = Thread { Thread.sleep(200); what() }.start()

    @Test fun tellsOncePerPageThatTheTvOpenedIt() = TvScreen(here, here, "x", 0).use { s ->
        var times = 0
        s.onPage = { times++ }
        repeat(2) {
            URL("http://${s.address}/").readText()
            s.show("{}")
            URL("http://${s.address}/s?v=0&som=0").readText()
            s.show("{}")
            URL("http://${s.address}/s?v=0&som=0").readText()
        }
        assertEquals(2, times)
    }

    @Test fun theTvSaysASentence() = TvScreen(here, here, "x", 0).use { s ->
        val at = "http://${s.address}"
        assertEquals(1000L, TvScreen.millis(wav))
        assertFalse(s.sound)
        s.show("{}")
        get("$at/s?v=0&som=1"); assertTrue(s.sound)
        later { assertTrue(get("$at/s?v=1&som=1").second.contains("\"voz\":1")); assertEquals(200, get("$at/f?n=1").first); get("$at/fim?n=1&ok=1") }
        assertTrue(s.voice(wav)); assertTrue(s.sound)
        later { get("$at/f?n=2"); get("$at/fim?n=2&ok=0") } // it could not play it
        assertFalse(s.voice(wav)); assertFalse(s.sound)
    }
    @Test fun musicButtonsOnlyFromItsOwnPage() = TvScreen(here, here, "x", 0).use { s ->
        val got = mutableListOf<String>()
        TvScreen.onMedia = { got += it }
        fun press(path: String, own: Boolean) = runCatching { (URL("http://${s.address}/$path").openConnection() as java.net.HttpURLConnection).run { if (own) setRequestProperty("X-Jarvis", "1"); responseCode } }.getOrDefault(0)
        try {
            assertEquals(200, press("m?a=next", true))
            press("m?a=next", false)
            assertEquals(404, press("m?a=');alert(1)", true))
            assertEquals(listOf("next"), got)
        } finally { TvScreen.onMedia = null }
    }
    @Test fun thePhonesPointerReachesThePageAtOnce() = TvScreen(here, here, "x", 0).use { s ->
        val at = "http://${s.address}"
        s.control("""{"a":"old"}""")
        assertFalse(s.here)
        assertEquals("""{"n":1,"c":[]}""", get("$at/c?n=-1").second) // a new page does not repeat old moves
        assertTrue(s.here)
        later { s.control("""{"m":[1,2]}"""); s.control("""{"a":"click"}""") }
        val start = System.nanoTime()
        var n = 1
        var got = ""
        while (n < 3) get("$at/c?n=$n").second.let { got += it; n = Regex("\"n\":(\\d+)").find(it)!!.groupValues[1].toInt() }
        assertTrue(got.contains("""{"m":[1,2]}""") && got.contains("""{"a":"click"}""") && System.nanoTime() - start < 2_000_000_000)
        get("$at/c?n=-2"); assertFalse(s.here)
    }
    @Test fun theBoardOnlyPassesPlainData() = TvScreen(here, here, "x", 0).use { s ->
        val got = mutableListOf<String>()
        TvScreen.onBoard = { got += it }
        fun put(d: String, own: Boolean = true) = runCatching { (URL("http://${s.address}/l?d=" + java.net.URLEncoder.encode(d, "UTF-8").replace("+", "%20")).openConnection() as HttpURLConnection).run { if (own) setRequestProperty("X-Jarvis", "1"); responseCode } }.getOrDefault(0)
        try {
            assertEquals(200, put("""{"o":"del","id":"é '); x"}"""))
            put("alert(1)"); put("""{"o":"del"}""", own = false)
            assertEquals(1, got.size)
            assertEquals("é '); x", org.json.JSONObject(got[0]).getString("id"))
        } finally { TvScreen.onBoard = null }
    }
    @Test fun aProjectRunsLockedAndTheCameraIsAlwaysTheNewest() = TvScreen(here, here, "x", 0).use { s ->
        s.file("a12", "<b>oi</b>")
        (URL("http://${s.address}/h?n=a12").openConnection() as HttpURLConnection).run {
            assertEquals("sandbox allow-scripts", getHeaderField("Content-Security-Policy"))
            assertEquals("<b>oi</b>", inputStream.reader().readText())
        }
        assertEquals(404, get("http://${s.address}/h?n=a13").first)
        assertThrows(IllegalArgumentException::class.java) { s.file("../x", "") }
        s.picture("um".toByteArray()); s.picture("dois".toByteArray())
        later { s.picture("três".toByteArray()); Thread.sleep(100); s.picture(null) }
        val film = URL("http://${s.address}/v?n=1").readText()
        assertTrue(film, !film.contains("um\r") && film.contains("dois\r") && film.contains("três\r"))
    }
    @Test fun keepsWhereYouLeftTheWidgetsAndNothingElse() = TvScreen(here, here, "x", 0).use { s ->
        val got = mutableListOf<String>()
        TvScreen.onLayout = { got += it }
        fun put(l: String, own: Boolean) = runCatching { (URL("http://${s.address}/w?l=$l").openConnection() as HttpURLConnection).run { if (own) setRequestProperty("X-Jarvis", "1"); responseCode } }.getOrDefault(0)
        try {
            assertEquals(200, put("mus:69,9;rel:4,26;", true))
            put("mus:1,1;", false)
            assertEquals(404, put("mus:1,1;');alert(1)//", true))
            assertEquals(listOf("mus:69,9;rel:4,26;"), got)
        } finally { TvScreen.onLayout = null }
    }
    @Test fun aSilentTvIsLeftForThePhone() = TvScreen(here, here, "x", 0).use { s ->
        val start = System.nanoTime()
        assertFalse(s.voice(wav))
        assertTrue(System.nanoTime() - start < 6_000_000_000)
    }
    @Test fun okOnTheRemoteOnlyFromItsOwnPage() = TvScreen(here, here, "x", 0).use { s ->
        var pressed = 0
        TvScreen.onOk = { pressed++ }
        assertThrows(IOException::class.java) { get("http://${s.address}/ok") }
        assertEquals(0, pressed)
        assertEquals(200, (URL("http://${s.address}/ok").openConnection() as HttpURLConnection).run { setRequestProperty("X-Jarvis", "1"); responseCode })
        assertEquals(1, pressed)
        TvScreen.onOk = null
    }
    @Test fun stopsWhenCutOff() = TvScreen(here, here, "x", 0).use { s ->
        later { s.silence() }
        val start = System.nanoTime()
        assertTrue(s.voice(wav))
        assertTrue(System.nanoTime() - start < 2_000_000_000)
    }
    @Test fun refusesOtherPathsAndOtherNames() = TvScreen(here, here, "x", 0).use { s ->
        assertEquals(404, get("http://${s.address}/abc").first)
        assertThrows(IOException::class.java) { get("http://localhost:${s.address.substringAfter(':')}/") }
        assertFalse(s.fetched)
    }
    @Test fun answersOnlyTheTv() = TvScreen(here, InetAddress.getByName("192.168.43.9"), "x", 0).use { s ->
        assertThrows(IOException::class.java) { get("http://${s.address}/") }
        Unit
    }
}
