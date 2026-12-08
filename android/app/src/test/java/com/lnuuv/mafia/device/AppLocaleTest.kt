package com.lnuuv.mafia.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AppLocaleTest {
    @Test
    fun `reads the game's language cookie`() {
        assertEquals("ar", AppLocale.fromCookieHeader("mf_K7MP2Q=abc; NEXT_LOCALE=ar")?.language)
        assertEquals("en", AppLocale.fromCookieHeader("NEXT_LOCALE=en")?.language)
        assertNull(AppLocale.fromCookieHeader("NEXT_LOCALE=fr"))
        assertNull(AppLocale.fromCookieHeader(null))
    }
}
