package com.ultron.phone

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** How strong the magnetic field is, in microtesla, from its three axes. Earth's is 25–65; metal and magnets push it far past. */
internal fun strength(b: FloatArray): Float = sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2])

/**
 * Which way the phone's top edge points, in degrees from magnetic north (0 = N, 90 = E). Null when gravity and the
 * field line up, so the compass cannot be made. The same math Android's getRotationMatrix/getOrientation use, by hand
 * so it can be tested: north is where the horizontal part of the field points.
 */
internal fun facing(gravity: FloatArray, mag: FloatArray): Float? {
    // H = field across gravity (points to magnetic north along the ground), then M = gravity across H.
    val hx = mag[1] * gravity[2] - mag[2] * gravity[1]
    val hy = mag[2] * gravity[0] - mag[0] * gravity[2]
    val hz = mag[0] * gravity[1] - mag[1] * gravity[0]
    val normH = sqrt(hx * hx + hy * hy + hz * hz)
    if (normH < 0.1f) return null
    val a = strength(gravity)
    if (a < 1f) return null
    val my = (gravity[2] * hx - gravity[0] * hz) / a // H already cancels its own length in the ratio below
    val deg = atan2(hy / normH, my / normH) * 180f / PI.toFloat()
    return (deg + 360f) % 360f
}

/** How far the phone is from lying flat, in degrees, and where a level's bubble would sit, each part −1..1. */
internal fun level(g: FloatArray): Triple<Float, Float, Float> {
    val size = strength(g)
    if (size < 1f) return Triple(0f, 0f, 0f)
    val off = (acos((g[2] / size).coerceIn(-1f, 1f)) * 180f / PI.toFloat())
    return Triple(off, (g[0] / size).coerceIn(-1f, 1f), (g[1] / size).coerceIn(-1f, 1f))
}

/**
 * The phone's senses for the Radar: the magnetic field (bússola and metal), how it is tilted, and the light.
 * None of these needs a permission. Sends a small reading to the HUD about sixteen times a second.
 */
class Field(context: Context) : SensorEventListener {
    private val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val grav = FloatArray(3)
    private val mag = FloatArray(3)
    private var haveG = false
    private var haveM = false
    private var lux = -1f
    private var sent = 0L

    /** False when the phone has no compass. */
    fun start(): Boolean {
        stop()
        val compass = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) ?: return false
        val down = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY) ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        sent = 0
        sensors.registerListener(this, compass, SensorManager.SENSOR_DELAY_UI)
        down?.let { sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_UI) }
        sensors.getDefaultSensor(Sensor.TYPE_LIGHT)?.let { sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_UI) }
        return true
    }

    fun stop() = sensors.unregisterListener(this)

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_MAGNETIC_FIELD -> { e.values.copyInto(mag, 0, 0, 3); haveM = true }
            Sensor.TYPE_LIGHT -> lux = e.values[0]
            else -> { e.values.copyInto(grav, 0, 0, 3); haveG = true }
        }
        if (!haveM || e.timestamp - sent < 60_000_000) return
        sent = e.timestamp
        val deg = if (haveG) facing(grav, mag) else null
        val (tilt, bx, by) = if (haveG) level(grav) else Triple(0f, 0f, 0f)
        val json = JSONObject()
            .put("uT", (strength(mag) * 10).roundToInt() / 10.0)
            .put("deg", if (deg == null) JSONObject.NULL else deg.roundToInt())
            .put("tilt", tilt.roundToInt())
            .put("bx", (bx * 100).roundToInt() / 100.0)
            .put("by", (by * 100).roundToInt() / 100.0)
            .put("lux", if (lux < 0) JSONObject.NULL else lux.roundToInt())
        onRead?.invoke(json.toString())
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

    companion object {
        /** MainActivity points this at the HUD; the reading is our own JSON, re-quoted on the way. */
        @Volatile var onRead: ((String) -> Unit)? = null
    }
}
