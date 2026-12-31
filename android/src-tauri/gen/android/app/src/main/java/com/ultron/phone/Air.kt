package com.ultron.phone

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * The phone as a pointer: aim its top edge at the TV and turn it, like a game controller.
 * [gyro] in rad/s and [up] (gravity), both in the phone's own axes. Gives how fast the pointer goes right and down, in rad/s,
 * however the phone is rolled in the hand.
 */
internal fun aim(gyro: FloatArray, up: FloatArray): Pair<Float, Float> {
    val size = sqrt(up[0] * up[0] + up[1] * up[1] + up[2] * up[2])
    if (size < 1f) return 0f to 0f // falling, or no reading yet
    val flat = sqrt(up[0] * up[0] + up[2] * up[2])
    val turn = (gyro[0] * up[0] + gyro[1] * up[1] + gyro[2] * up[2]) / size
    // The level line across the phone. Held upright there is none in front of it: then its own width.
    val lift = if (flat < 1.5f) gyro[0] else (gyro[0] * up[2] - gyro[2] * up[0]) / flat
    return calm(-turn) to calm(-lift)
}

/** A hand is never still: slow shaking counts less, and the slowest not at all. */
private fun calm(v: Float): Float = abs(v).let { if (it < .015f) 0f else if (it < .25f) v * (.35f + .65f * it / .25f) else v }

/** Tells [move] how far to go, as parts of the TV's width, about 60 times a second. */
class Air(context: Context, private val move: (Float, Float) -> Unit) : SensorEventListener {
    private val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val up = FloatArray(3)
    private var last = 0L
    private var x = 0f
    private var y = 0f
    private var sent = 0L

    /** False when the phone has no gyroscope. */
    fun start(): Boolean {
        stop()
        val gyro = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE) ?: return false
        val gravity = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY) ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return false
        last = 0
        sensors.registerListener(this, gravity, SensorManager.SENSOR_DELAY_GAME)
        return sensors.registerListener(this, gyro, SensorManager.SENSOR_DELAY_GAME)
    }

    fun stop() = sensors.unregisterListener(this)

    override fun onSensorChanged(e: SensorEvent) {
        if (e.sensor.type != Sensor.TYPE_GYROSCOPE) return e.values.copyInto(up, 0, 0, 3).let { }
        val seconds = if (last == 0L) 0f else ((e.timestamp - last) / 1e9f).coerceIn(0f, .1f)
        last = e.timestamp
        val (dx, dy) = aim(e.values, up)
        x += dx * seconds * REACH
        y += dy * seconds * REACH
        if (e.timestamp - sent < 15_000_000 || (abs(x) < .0004f && abs(y) < .0004f)) return
        move(x, y)
        x = 0f; y = 0f; sent = e.timestamp
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

    private companion object { const val REACH = 1.5f } // about 38 degrees cross the whole TV
}
