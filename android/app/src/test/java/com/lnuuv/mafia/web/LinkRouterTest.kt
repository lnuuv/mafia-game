package com.lnuuv.mafia.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LinkRouterTest {
    private val prod = LinkRouter(WebOrigin("https://mafia-game-bay.vercel.app"), "mafia-game-bay.vercel.app")
    private val dev = LinkRouter(WebOrigin("http://localhost:3000"), "mafia-game-bay.vercel.app")

    @Test
    fun `routes invitation links`() {
        assertEquals(
            "https://mafia-game-bay.vercel.app/j/AbCdEfGhIjKlMnOpQrStUv",
            prod.route("https://mafia-game-bay.vercel.app/j/AbCdEfGhIjKlMnOpQrStUv"),
        )
        assertNull(prod.route("https://mafia-game-bay.vercel.app/j/short"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/j/has spaces in it here"))
    }

    @Test
    fun `routes room links and normalises the code`() {
        assertEquals("https://mafia-game-bay.vercel.app/room/K7MP2Q", prod.route("https://mafia-game-bay.vercel.app/room/k7mp2q"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/room/K7MP2"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/room/K7MP2Q/admin"))
    }

    @Test
    fun `routes add-friend links and normalises the ID`() {
        assertEquals("https://mafia-game-bay.vercel.app/f/ABCD2345", prod.route("https://mafia-game-bay.vercel.app/f/abcd2345"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/f/ABCD234"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/f/ABCD2345/x"))
        assertNull(prod.route("https://example.com/f/ABCD2345"))
    }

    @Test
    fun `routes the join form with a valid code only`() {
        assertEquals("https://mafia-game-bay.vercel.app/join?code=K7MP2Q", prod.route("https://mafia-game-bay.vercel.app/join?code=k7mp2q"))
        assertEquals("https://mafia-game-bay.vercel.app/join", prod.route("https://mafia-game-bay.vercel.app/join?code=%3Cscript%3E"))
        assertEquals("https://mafia-game-bay.vercel.app/", prod.route("https://mafia-game-bay.vercel.app/"))
    }

    @Test
    fun `ignores other hosts, schemes and pages`() {
        assertNull(prod.route("https://evil.example/j/AbCdEfGhIjKlMnOpQrStUv"))
        assertNull(prod.route("http://mafia-game-bay.vercel.app/room/K7MP2Q"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/api/rooms/K7MP2Q/state"))
        assertNull(prod.route("https://mafia-game-bay.vercel.app/settings"))
        assertNull(prod.route("mafia://room/K7MP2Q"))
        assertNull(prod.route(null))
    }

    @Test
    fun `a development build maps public links onto its own origin`() {
        assertEquals("http://localhost:3000/room/K7MP2Q", dev.route("https://mafia-game-bay.vercel.app/room/K7MP2Q"))
        assertEquals("http://localhost:3000/room/K7MP2Q", dev.route("http://localhost:3000/room/K7MP2Q"))
    }
}
