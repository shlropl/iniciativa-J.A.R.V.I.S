package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/** A made-up room, 4 by 3 m and 2.6 high with a table, looked at by a made-up depth camera. */
class RoomMeshTest {
    private class Box(val low: FloatArray, val high: FloatArray, val inside: Boolean)
    private val room = Box(floatArrayOf(-2f, -1.4f, -1.5f), floatArrayOf(2f, 1.2f, 1.5f), true)
    private val table = Box(floatArrayOf(0.5f, -1.4f, -1.2f), floatArrayOf(1.6f, -0.6f, -0.4f), false)

    private fun hit(b: Box, o: FloatArray, d: FloatArray): Float {
        var near = -1e9f
        var far = 1e9f
        for (q in 0..2) {
            val s = 1 / d[q]
            val a = (b.low[q] - o[q]) * s
            val c = (b.high[q] - o[q]) * s
            near = maxOf(near, min(a, c)); far = min(far, maxOf(a, c))
        }
        return if (near > far || far < 0) 1e9f else if (b.inside) far else if (near > 0) near else 1e9f
    }

    private fun scan(r: RoomMesh, things: List<Box>, looks: Int = 72) {
        val dice = Random(4)
        val (w, h) = 160 to 90
        val f = 115f
        for (n in 0 until looks) {
            val yaw = n * 6.2832f / 24
            val pitch = floatArrayOf(-0.6f, 0f, 0.6f)[n / 24 % 3]
            val eye = floatArrayOf(0.2f * cos(yaw), 0f, 0.2f * sin(yaw))
            val (cy, sy) = cos(yaw) to sin(yaw)
            val (cp, sp) = cos(pitch) to sin(pitch)
            val pose = floatArrayOf(cy, 0f, -sy, 0f, sy * sp, cp, cy * sp, 0f, sy * cp, -sp, cy * cp, 0f, eye[0], eye[1], eye[2], 1f)
            val depth = ShortArray(w * h)
            for (v in 0 until h) for (u in 0 until w) {
                val a = (u + 0.5f - w / 2f) / f
                val b = (h / 2f - v - 0.5f) / f
                val d = FloatArray(3) { pose[it] * a + pose[4 + it] * b - pose[8 + it] + 1e-7f }
                val z = things.minOf { hit(it, eye, d) } + dice.nextGaussian().toFloat() * 0.02f
                depth[v * w + u] = (z * 1000).toInt().coerceIn(0, 65535).toShort()
            }
            r.add(depth, ByteArray(w * h) { -1 }, w, h, f, f, w / 2f, h / 2f, pose, n.toFloat())
        }
    }

    @Test fun trianglesLieOnTheWallsAndLookIntoTheRoom() {
        val r = RoomMesh()
        scan(r, listOf(room, table))
        val start = System.nanoTime()
        val m = r.mesh()
        println("malha ${m.faces.size / 3} triangulos em ${(System.nanoTime() - start) / 1_000_000} ms")
        assertTrue(m.faces.size / 3 > 4000)
        var bad = 0
        for (i in m.born.indices) if (abs(away(m.points, i)) > 0.06f) bad++
        assertTrue("$bad of ${m.born.size} points off", bad < m.born.size / 50)
        // The floor's triangles look up, the ceiling's down.
        var wrong = 0
        for (f in m.faces.indices step 3) {
            val p = Array(3) { q -> FloatArray(3) { m.points[m.faces[f + q] * 3 + it] } }
            val up = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2])
            if (p.all { it[1] < -1.35f } && up < -1e-5f || p.all { it[1] > 1.15f } && up > 1e-5f) wrong++
        }
        assertTrue("$wrong turned", wrong < 5)

        val light = RoomMesh.light(m, 1800)
        assertTrue(light.faces.size / 3 in 600..1800)
        val out = RoomMesh.json(light)
        val size = out.getJSONArray("size")
        for ((q, real) in listOf(400, 260, 300).withIndex()) assertEquals(real.toDouble(), size.getInt(q).toDouble(), 12.0)
        assertEquals(light.points.size, out.getJSONArray("points").length())
        System.getenv("ROOM_OUT")?.let { java.io.File(it).writeText(out.toString()); java.io.File("$it.full").writeText(org.json.JSONObject().put("points", org.json.JSONArray(m.points.toList())).put("faces", org.json.JSONArray(m.faces.toList())).toString()) }
    }

    private fun away(p: FloatArray, i: Int): Float {
        val q = FloatArray(3) { p[i * 3 + it] }
        val walls = (0..2).minOf { min(abs(q[it] - room.low[it]), abs(q[it] - room.high[it])) }
        val outside = (0..2).maxOf { maxOf(table.low[it] - q[it], q[it] - table.high[it]) }
        return min(walls, abs(outside))
    }

    @Test fun somethingTakenAwayLeavesTheModel() {
        val r = RoomMesh()
        scan(r, listOf(room, table))
        scan(r, listOf(room), 288)
        val m = r.mesh()
        val top = (0 until m.born.size).count { m.points[it * 3 + 1] in -0.8f..-0.5f && m.points[it * 3] in 0.7f..1.4f && m.points[it * 3 + 2] in -1.1f..-0.6f }
        assertTrue("$top points left", top < 10)
    }

    @Test fun nothingMeasuredGivesNothing() = assertEquals(0, RoomMesh().mesh().faces.size)
}
