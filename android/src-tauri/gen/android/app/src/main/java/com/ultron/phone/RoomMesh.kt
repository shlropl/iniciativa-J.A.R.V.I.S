package com.ultron.phone

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Triangles: three numbers for each point, three points for each triangle, and when each point was first seen. */
class Mesh(val points: FloatArray, val faces: IntArray, val born: FloatArray)

/**
 * The room as it is measured. Each depth picture says how far things are; a grid of 8 cm cells keeps the average
 * distance to the nearest surface (above zero on the open side), and the triangles run where that crosses zero.
 * Pure math, one thread at a time.
 */
class RoomMesh(private val nx: Int = 160, private val ny: Int = 60, private val nz: Int = 160, private val cell: Float = 0.08f) {
    private val dist = FloatArray(nx * ny * nz)
    private val seen = ByteArray(nx * ny * nz)
    private val first = FloatArray(nx * ny * nz)
    private val vertex = IntArray(nx * ny * nz)
    private val step = intArrayOf(1, nx, nx * ny)
    private val band = cell * 2.5f

    /**
     * [depth] in millimeters and [sure] (0 to 255), row by row. [pose] takes the camera to the room, as ARCore gives
     * it: columns first, y up, looking down -z. The room's middle is where the scan began.
     */
    fun add(depth: ShortArray, sure: ByteArray, w: Int, h: Int, fx: Float, fy: Float, cx: Float, cy: Float, pose: FloatArray, at: Float) {
        val ox = pose[12]
        val oy = pose[13]
        val oz = pose[14]
        for (v in 0 until h) for (u in 0 until w) {
            val i = v * w + u
            val z = (depth[i].toInt() and 0xffff) / 1000f
            if (z < 0.25f || z > FAR || (sure[i].toInt() and 0xff) < SURE) continue
            val a = (u + 0.5f - cx) / fx
            val b = (cy - v - 0.5f) / fy
            val rx = pose[0] * a + pose[4] * b - pose[8]
            val ry = pose[1] * a + pose[5] * b - pose[9]
            val rz = pose[2] * a + pose[6] * b - pose[10]
            val long = sqrt(rx * rx + ry * ry + rz * rz)
            // What stood here and is gone: the camera now sees through it.
            if (u % 3 == 0 && v % 3 == 0) {
                var s = 0.25f
                while (s < z - band / long) {
                    val c = index(ox + rx * s, oy + ry * s, oz + rz * s)
                    if (c >= 0 && seen[c] > 0) dist[c] += (1f - dist[c]) / (seen[c] + 1)
                    s += cell / long
                }
            }
            var s = z - band / long
            var last = -1
            while (s <= z + band / long) {
                val c = index(ox + rx * s, oy + ry * s, oz + rz * s)
                s += cell * 0.6f / long
                if (c < 0 || c == last) continue
                last = c
                // From the middle of the cell to the surface, along the look.
                val mx = ((c % nx) + 0.5f - nx / 2f) * cell
                val my = ((c / nx % ny) + 0.5f - ny / 2f) * cell
                val mz = ((c / (nx * ny)) + 0.5f - nz / 2f) * cell
                val d = ((ox + rx * z - mx) * rx + (oy + ry * z - my) * ry + (oz + rz * z - mz) * rz) / long / band
                val n = seen[c].toInt()
                if (n == 0) first[c] = at
                dist[c] += (d.coerceIn(-1f, 1f) - dist[c]) / (n + 1)
                if (n < MEMORY) seen[c] = (n + 1).toByte()
            }
        }
    }

    private fun index(x: Float, y: Float, z: Float): Int {
        val i = floor(x / cell + nx / 2f).toInt()
        val j = floor(y / cell + ny / 2f).toInt()
        val k = floor(z / cell + nz / 2f).toInt()
        return if (i in 0 until nx && j in 0 until ny && k in 0 until nz) i + nx * (j + ny * k) else -1
    }

    /** Surface nets: one point inside each cell the surface crosses, joined to its neighbours. Faces look at the open side. */
    fun mesh(): Mesh {
        vertex.fill(-1)
        val points = Floats()
        val born = Floats()
        val faces = Ints()
        for (k in 0 until nz - 1) for (j in 0 until ny - 1) for (i in 0 until nx - 1) {
            val c = i + nx * (j + ny * k)
            if (seen[c] < STEADY) continue
            var below = 0
            var known = true
            for (q in 1 until 8) if (seen[c + corner(q)] < STEADY) { known = false; break }
            if (!known) continue
            var newest = 0f
            for (q in 0 until 8) {
                if (dist[c + corner(q)] < 0) below++
                newest = max(newest, first[c + corner(q)])
            }
            if (below == 0 || below == 8) continue
            var x = 0f; var y = 0f; var z = 0f; var n = 0
            for (q in 0 until 8) for (axis in 0..2) {
                if (q and (1 shl axis) != 0) continue
                val a = dist[c + corner(q)]
                val b = dist[c + corner(q or (1 shl axis))]
                if ((a < 0) == (b < 0)) continue
                val t = a / (a - b)
                x += (q and 1) + if (axis == 0) t else 0f
                y += (q shr 1 and 1) + if (axis == 1) t else 0f
                z += (q shr 2 and 1) + if (axis == 2) t else 0f
                n++
            }
            vertex[c] = born.size
            points.add((i + 0.5f + x / n - nx / 2f) * cell)
            points.add((j + 0.5f + y / n - ny / 2f) * cell)
            points.add((k + 0.5f + z / n - nz / 2f) * cell)
            born.add(newest)
        }
        for (k in 1 until nz - 1) for (j in 1 until ny - 1) for (i in 1 until nx - 1) {
            val c = i + nx * (j + ny * k)
            if (seen[c] < STEADY) continue
            for (axis in 0..2) {
                val o = c + step[axis]
                if (seen[o] < STEADY || (dist[c] < 0) == (dist[o] < 0)) continue
                val s = step[(axis + 1) % 3]
                val t = step[(axis + 2) % 3]
                val a = vertex[c - s - t]
                val b = vertex[c - t]
                val d = vertex[c]
                val e = vertex[c - s]
                if (a < 0 || b < 0 || d < 0 || e < 0) continue
                val out = dist[o] >= 0
                // The shorter way across makes the better pair of triangles.
                if (gap(points, a, d) <= gap(points, b, e)) { faces.tri(a, b, d, out); faces.tri(a, d, e, out) } else { faces.tri(b, d, e, out); faces.tri(b, e, a, out) }
            }
        }
        return Mesh(points.array(), faces.array(), born.array())
    }

    private fun corner(q: Int) = (q and 1) + (q shr 1 and 1) * nx + (q shr 2 and 1) * nx * ny

    private fun gap(p: Floats, a: Int, b: Int): Float {
        val x = p[a * 3] - p[b * 3]
        val y = p[a * 3 + 1] - p[b * 3 + 1]
        val z = p[a * 3 + 2] - p[b * 3 + 2]
        return x * x + y * y + z * z
    }

    companion object {
        private const val FAR = 5f // meters: beyond this the phone only guesses
        private const val SURE = 100
        private const val STEADY = 3
        private const val MEMORY = 60
        private const val SPECK = 24

        /** The model to keep: loose specks out, and points joined until it is light enough to turn smoothly. */
        fun light(m: Mesh, most: Int): Mesh {
            val whole = withoutSpecks(m)
            var size = 0.1f
            while (true) {
                val r = joined(whole, size)
                if (r.faces.size / 3 <= most) return r
                size *= 1.15f
            }
        }

        private fun withoutSpecks(m: Mesh): Mesh {
            val boss = IntArray(m.born.size) { it }
            fun top(i: Int): Int {
                var a = i
                while (boss[a] != a) { boss[a] = boss[boss[a]]; a = boss[a] }
                return a
            }
            for (f in m.faces.indices step 3) { boss[top(m.faces[f + 1])] = top(m.faces[f]); boss[top(m.faces[f + 2])] = top(m.faces[f]) }
            val count = IntArray(m.born.size)
            for (f in m.faces.indices step 3) count[top(m.faces[f])]++
            val faces = Ints()
            for (f in m.faces.indices step 3) if (count[top(m.faces[f])] >= SPECK) for (q in 0..2) faces.add(m.faces[f + q])
            return Mesh(m.points, faces.array(), m.born)
        }

        private fun joined(m: Mesh, size: Float): Mesh {
            val groups = HashMap<Long, Int>()
            val sum = Floats()
            val n = Ints()
            val to = IntArray(m.born.size) { -1 }
            for (i in m.faces) {
                if (to[i] >= 0) continue
                var key = 0L
                for (q in 0..2) key = key * 4096 + floor(m.points[i * 3 + q] / size).toLong() + 2048
                val g = groups.getOrPut(key) { n.add(0); repeat(3) { sum.add(0f) }; n.size - 1 }
                to[i] = g
                for (q in 0..2) sum[g * 3 + q] += m.points[i * 3 + q]
                n[g]++
            }
            val faces = Ints()
            val had = HashSet<Triple<Int, Int, Int>>()
            for (f in m.faces.indices step 3) {
                val a = to[m.faces[f]]
                val b = to[m.faces[f + 1]]
                val c = to[m.faces[f + 2]]
                if (a == b || b == c || a == c) continue
                val low = min(a, min(b, c))
                val turned = if (low == a) Triple(a, b, c) else if (low == b) Triple(b, c, a) else Triple(c, a, b)
                if (had.add(turned)) { faces.add(a); faces.add(b); faces.add(c) }
            }
            return Mesh(FloatArray(sum.size) { sum[it] / n[it / 3] }, faces.array(), FloatArray(n.size))
        }

        /** For the page: whole centimeters, the middle of the room at zero and the floor at y 0. */
        fun json(m: Mesh): JSONObject {
            val low = FloatArray(3) { Float.MAX_VALUE }
            val high = FloatArray(3) { -Float.MAX_VALUE }
            for (i in m.points.indices) { low[i % 3] = min(low[i % 3], m.points[i]); high[i % 3] = max(high[i % 3], m.points[i]) }
            val zero = floatArrayOf((low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2)
            return JSONObject()
                .put("size", JSONArray(List(3) { Math.round((high[it] - low[it]) * 100) }))
                .put("points", JSONArray(m.points.mapIndexed { i, p -> Math.round((p - zero[i % 3]) * 100) }))
                .put("faces", JSONArray(m.faces.toList()))
        }
    }
}

/** Growing lists of plain numbers: no boxing, thousands of times a second. */
private class Floats {
    private var a = FloatArray(4096)
    var size = 0
        private set
    fun add(v: Float) { if (size == a.size) a = a.copyOf(size * 2); a[size++] = v }
    operator fun get(i: Int) = a[i]
    operator fun set(i: Int, v: Float) { a[i] = v }
    fun array(): FloatArray = a.copyOf(size)
}
private class Ints {
    private var a = IntArray(4096)
    var size = 0
        private set
    fun add(v: Int) { if (size == a.size) a = a.copyOf(size * 2); a[size++] = v }
    operator fun get(i: Int) = a[i]
    operator fun set(i: Int, v: Int) { a[i] = v }
    fun tri(x: Int, y: Int, z: Int, out: Boolean) { add(x); add(if (out) y else z); add(if (out) z else y) }
    fun array(): IntArray = a.copyOf(size)
}
