package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FieldTest {
    @Test fun strengthIsTheLengthOfTheField() {
        assertEquals(5f, strength(floatArrayOf(3f, 4f, 0f)), 1e-4f)
        assertEquals(0f, strength(floatArrayOf(0f, 0f, 0f)), 1e-4f)
    }

    @Test fun facingIsNorthWhenTheFieldRunsUpTheTopEdge() {
        // Flat on a table, face up; magnetic north along the phone's +y (its top edge).
        val north = facing(floatArrayOf(0f, 0f, 9.8f), floatArrayOf(0f, 40f, -20f))!!
        assertTrue("north was $north", north < 3f || north > 357f)
        // Turned so north now runs to the right: the top edge points west, about 270 degrees.
        val west = facing(floatArrayOf(0f, 0f, 9.8f), floatArrayOf(40f, 0f, -20f))!!
        assertEquals(270f, west, 3f)
    }

    @Test fun facingIsNullWhenDownAndFieldLineUp() = assertNull(facing(floatArrayOf(0f, 0f, 9.8f), floatArrayOf(0f, 0f, 40f)))

    @Test fun levelIsFlatFaceUpAndUprightAtNinety() {
        val (flat, bx, by) = level(floatArrayOf(0f, 0f, 9.8f))
        assertEquals(0f, flat, 0.5f)
        assertEquals(0f, bx, 0.01f)
        assertEquals(0f, by, 0.01f)
        assertEquals(90f, level(floatArrayOf(0f, 9.8f, 0f)).first, 0.5f)
        assertEquals(1f, level(floatArrayOf(0f, 9.8f, 0f)).third, 0.01f) // bubble runs towards the top edge
    }
}
