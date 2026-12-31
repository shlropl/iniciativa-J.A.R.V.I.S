package com.ultron.phone

import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Test

class PublicAddressTest {
    @Test fun onlyTheInternet() {
        for (a in listOf("127.0.0.1", "192.168.0.10", "10.0.0.1", "172.16.3.4", "169.254.1.1", "100.100.1.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:192.168.0.1"))
            assertEquals(a, false, isPublic(InetAddress.getByName(a)))
        for (a in listOf("8.8.8.8", "100.20.1.1", "2606:4700::1111")) assertEquals(a, true, isPublic(InetAddress.getByName(a)))
    }
}
