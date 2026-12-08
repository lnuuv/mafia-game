package com.lnuuv.mafia.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WebOriginTest {
    private val origin = WebOrigin("https://mafia-game-bay.vercel.app")

    @Test
    fun `normalises the origin`() {
        assertEquals("https://mafia-game-bay.vercel.app", WebOrigin("https://Mafia-Game-Bay.vercel.app/").value)
        assertEquals("https://mafia-game-bay.vercel.app/", origin.homeUrl)
        assertEquals("http://localhost:3000", WebOrigin("http://localhost:3000").value)
    }

    @Test
    fun `trusts only the exact origin`() {
        assertTrue(origin.isTrusted("https://mafia-game-bay.vercel.app/room/K7MP2Q"))
        assertTrue(origin.isTrusted("https://mafia-game-bay.vercel.app:443/"))
        assertFalse(origin.isTrusted("http://mafia-game-bay.vercel.app/"))
        assertFalse(origin.isTrusted("https://mafia-game-bay.vercel.app:8443/"))
        assertFalse(origin.isTrusted("https://evil.mafia-game-bay.vercel.app/"))
        assertFalse(origin.isTrusted("https://mafia-game-bay.vercel.app.evil.com/"))
        assertFalse(origin.isTrusted("https://evil.com/?https://mafia-game-bay.vercel.app"))
        assertFalse(origin.isTrusted("https://mafia-game-bay.vercel.app@evil.com/"))
        assertFalse(origin.isTrusted("javascript:alert(1)"))
        assertFalse(origin.isTrusted(null))
        assertFalse(origin.isTrusted("not a url"))
    }

    @Test
    fun `classifies navigations`() {
        assertEquals(WebOrigin.Navigation.LOAD_IN_APP, origin.classify("https://mafia-game-bay.vercel.app/guide"))
        assertEquals(WebOrigin.Navigation.OPEN_EXTERNAL, origin.classify("https://example.com/"))
        assertEquals(WebOrigin.Navigation.OPEN_EXTERNAL, origin.classify("mailto:a@b.c"))
        assertEquals(WebOrigin.Navigation.BLOCK, origin.classify("javascript:alert(1)"))
        assertEquals(WebOrigin.Navigation.BLOCK, origin.classify("file:///data/data/x"))
        assertEquals(WebOrigin.Navigation.BLOCK, origin.classify("intent://scan/#Intent;scheme=zxing;end"))
        assertEquals(WebOrigin.Navigation.BLOCK, origin.classify("content://com.android.contacts/"))
        assertEquals(WebOrigin.Navigation.BLOCK, origin.classify(""))
    }

    @Test
    fun `reads paths of trusted urls only`() {
        assertEquals("/", origin.pathOf("https://mafia-game-bay.vercel.app"))
        assertEquals("/room/K7MP2Q", origin.pathOf("https://mafia-game-bay.vercel.app/room/K7MP2Q?x=1"))
        assertNull(origin.pathOf("https://example.com/room/K7MP2Q"))
    }
}
