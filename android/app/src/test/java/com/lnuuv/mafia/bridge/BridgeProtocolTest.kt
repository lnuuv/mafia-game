package com.lnuuv.mafia.bridge

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class BridgeProtocolTest {
    private fun rejects(raw: String?, code: String) {
        try {
            BridgeProtocol.parse(raw)
            fail("expected $code for $raw")
        } catch (e: BridgeProtocolException) {
            assertEquals(code, e.code)
        }
    }

    @Test
    fun `parses speech and clamps its parameters`() {
        val r = BridgeProtocol.parse("""{"id":3,"type":"tts.speak","text":"الليل","lang":"ar-SA","rate":9,"pitch":0.1,"volume":-2}""")
        assertEquals(BridgeRequest.Speak(3, "الليل", "ar", 2f, 0.5f, 0f), r)
    }

    @Test
    fun `rejects unsupported languages and oversized text`() {
        rejects("""{"id":1,"type":"tts.speak","text":"hi","lang":"fr"}""", "bad_request")
        rejects("""{"id":1,"type":"tts.speak","text":"${"x".repeat(1_001)}","lang":"en"}""", "bad_request")
    }

    @Test
    fun `rejects malformed envelopes`() {
        rejects(null, "too_large")
        rejects("x".repeat(BridgeProtocol.MAX_MESSAGE_CHARS + 1), "too_large")
        rejects("not json", "bad_json")
        rejects("""{"type":"hello"}""", "bad_id")
        rejects("""{"id":2,"type":"rm -rf"}""", "unknown_type")
    }

    @Test
    fun `validates vibration patterns like navigator vibrate`() {
        assertArrayEquals(longArrayOf(180, 90, 180), (BridgeProtocol.parse("""{"id":1,"type":"vibrate","pattern":[180,90,180]}""") as BridgeRequest.Vibrate).pattern)
        assertArrayEquals(longArrayOf(200), (BridgeProtocol.parse("""{"id":1,"type":"vibrate","pattern":200}""") as BridgeRequest.Vibrate).pattern)
        rejects("""{"id":1,"type":"vibrate","pattern":[60000]}""", "bad_request")
        rejects("""{"id":1,"type":"vibrate","pattern":[-1]}""", "bad_request")
        rejects("""{"id":1,"type":"vibrate","pattern":[${(1..17).joinToString(",")}]}""", "bad_request")
        rejects("""{"id":1,"type":"vibrate","pattern":"long"}""", "bad_request")
    }

    @Test
    fun `share accepts only web links and needs content`() {
        val r = BridgeProtocol.parse("""{"id":5,"type":"share","title":"Room","url":"https://mafia-game-bay.vercel.app/j/abc"}""")
        assertEquals(BridgeRequest.Share(5, "Room", null, "https://mafia-game-bay.vercel.app/j/abc"), r)
        val noUrl = BridgeProtocol.parse("""{"id":5,"type":"share","text":"hi","url":"javascript:alert(1)"}""") as BridgeRequest.Share
        assertNull(noUrl.url)
        rejects("""{"id":5,"type":"share","title":"only a title"}""", "bad_request")
    }

    @Test
    fun `parses the remaining requests`() {
        assertEquals(BridgeRequest.Hello(1), BridgeProtocol.parse("""{"id":1,"type":"hello"}"""))
        assertEquals(BridgeRequest.KeepAwake(2, true), BridgeProtocol.parse("""{"id":2,"type":"keepAwake","on":true}"""))
        assertEquals(BridgeRequest.ScanQr(3), BridgeProtocol.parse("""{"id":3,"type":"scanQr"}"""))
        assertEquals(BridgeRequest.BackResult(4, 9, true, true), BridgeProtocol.parse("""{"id":4,"type":"back.result","seq":9,"handled":true,"managed":true}"""))
        assertEquals(BridgeRequest.Copy(5, "K7MP2Q"), BridgeProtocol.parse("""{"id":5,"type":"copy","text":"K7MP2Q"}"""))
    }

    @Test
    fun `builds replies and events`() {
        val ok = JSONObject(BridgeProtocol.ok(7, JSONObject().put("text", "x")))
        assertEquals(7, ok.getInt("re"))
        assertTrue(ok.getBoolean("ok"))
        assertEquals("x", ok.getJSONObject("value").getString("text"))
        val err = JSONObject(BridgeProtocol.error(8, "busy"))
        assertEquals("busy", err.getString("error"))
        val ev = JSONObject(BridgeProtocol.event("back", JSONObject().put("seq", 2)))
        assertEquals("back", ev.getString("event"))
        assertEquals(2, ev.getJSONObject("data").getInt("seq"))
    }
}
