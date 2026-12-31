package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AirTest {
    private val g = 9.8f
    private fun aimed(gyro: List<Float>, up: List<Float>) = aim(gyro.toFloatArray(), up.toFloatArray())

    @Test fun flatInTheHand() {
        // Lying flat, screen up: turning left is a positive turn around the screen's axis.
        assertEquals(1f, aimed(listOf(0f, 0f, -1f), listOf(0f, 0f, g)).first, .01f)
        assertEquals(-1f, aimed(listOf(1f, 0f, 0f), listOf(0f, 0f, g)).second, .01f) // the top edge rises: up
        assertEquals(0f, aimed(listOf(0f, 1f, 0f), listOf(0f, 0f, g)).let { it.first + it.second }, .01f) // rolling the wrist: nothing
    }
    @Test fun rolledOnItsSideItStillGoesTheSameWay() {
        // On its left edge: gravity's opposite points out of the right side.
        assertEquals(1f, aimed(listOf(-1f, 0f, 0f), listOf(g, 0f, 0f)).first, .01f)
        assertEquals(-1f, aimed(listOf(0f, 0f, -1f), listOf(g, 0f, 0f)).second, .01f)
    }
    @Test fun aStillHandDoesNotMoveIt() {
        assertEquals(0f to 0f, aimed(listOf(.01f, .01f, .01f), listOf(0f, 0f, g)).let { (a, b) -> a + 0f to b + 0f })
        assertTrue(aimed(listOf(0f, 0f, -.1f), listOf(0f, 0f, g)).first in .03f..0.08f)
        assertEquals(0f to 0f, aimed(listOf(1f, 1f, 1f), listOf(0f, 0f, 0f)))
    }
}
