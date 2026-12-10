package com.lnuuv.mafia.bridge

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Wire format between bridge.js and the app (JSON strings over a
 * WebMessageListener channel).
 *
 *   page → app   {"id": 7, "type": "tts.speak", ...payload}
 *   app → page   {"re": 7, "ok": true, "value": ...} | {"re": 7, "ok": false, "error": "code"}
 *   app → page   {"event": "capabilities", "data": {...}}
 *
 * Every request is validated here, before any device API is touched.
 */
sealed interface BridgeRequest {
    val id: Int

    data class Hello(override val id: Int) : BridgeRequest
    data class Speak(
        override val id: Int,
        val text: String,
        val lang: String,
        val rate: Float,
        val pitch: Float,
        val volume: Float,
    ) : BridgeRequest
    data class StopSpeaking(override val id: Int) : BridgeRequest
    data class InstallVoice(override val id: Int) : BridgeRequest
    data class Vibrate(override val id: Int, val pattern: LongArray) : BridgeRequest {
        override fun equals(other: Any?) = other is Vibrate && other.id == id && other.pattern.contentEquals(pattern)
        override fun hashCode() = 31 * id + pattern.contentHashCode()
    }
    data class Share(override val id: Int, val title: String?, val text: String?, val url: String?) : BridgeRequest
    data class Copy(override val id: Int, val text: String) : BridgeRequest
    data class KeepAwake(override val id: Int, val on: Boolean) : BridgeRequest
    data class ScanQr(override val id: Int) : BridgeRequest
    data class BackResult(override val id: Int, val seq: Int, val handled: Boolean, val managed: Boolean) : BridgeRequest
    data class Exit(override val id: Int) : BridgeRequest
}

class BridgeProtocolException(val code: String, val id: Int?) : Exception(code)

object BridgeProtocol {
    const val VERSION = 1
    const val MAX_MESSAGE_CHARS = 16 * 1024
    const val MAX_SPEECH_CHARS = 1_000
    const val MAX_SHARE_CHARS = 2_000
    const val MAX_VIBRATION_STEPS = 16
    const val MAX_VIBRATION_MS = 5_000L

    /** Parses and validates one message from the page. */
    fun parse(raw: String?): BridgeRequest {
        if (raw == null || raw.length > MAX_MESSAGE_CHARS) throw BridgeProtocolException("too_large", null)
        val json = try {
            JSONObject(raw)
        } catch (_: JSONException) {
            throw BridgeProtocolException("bad_json", null)
        }
        val id = json.optInt("id", -1)
        if (id < 0) throw BridgeProtocolException("bad_id", null)
        fun bad(): Nothing = throw BridgeProtocolException("bad_request", id)

        return when (json.optString("type")) {
            "hello" -> BridgeRequest.Hello(id)
            "tts.speak" -> {
                val text = json.optString("text").takeIf { it.length <= MAX_SPEECH_CHARS } ?: bad()
                val lang = json.optString("lang").lowercase().take(2).takeIf { it == "ar" || it == "en" } ?: bad()
                BridgeRequest.Speak(
                    id,
                    text,
                    lang,
                    rate = clamp(json.optDouble("rate", 1.0), 0.5, 2.0),
                    pitch = clamp(json.optDouble("pitch", 1.0), 0.5, 2.0),
                    volume = clamp(json.optDouble("volume", 1.0), 0.0, 1.0),
                )
            }
            "tts.stop" -> BridgeRequest.StopSpeaking(id)
            "tts.installVoice" -> BridgeRequest.InstallVoice(id)
            "vibrate" -> BridgeRequest.Vibrate(id, vibrationPattern(json.opt("pattern")) ?: bad())
            "share" -> {
                val title = optText(json, "title")
                val text = optText(json, "text")
                val url = optText(json, "url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                if (text == null && url == null) bad()
                BridgeRequest.Share(id, title, text, url)
            }
            "copy" -> BridgeRequest.Copy(id, optText(json, "text") ?: bad())
            "keepAwake" -> BridgeRequest.KeepAwake(id, json.optBoolean("on", false))
            "scanQr" -> BridgeRequest.ScanQr(id)
            "back.result" -> BridgeRequest.BackResult(
                id,
                seq = json.optInt("seq", -1),
                handled = json.optBoolean("handled", false),
                managed = json.optBoolean("managed", false),
            )
            "exit" -> BridgeRequest.Exit(id)
            else -> throw BridgeProtocolException("unknown_type", id)
        }
    }

    /** Accepts a number (ms) or an array of on/off durations, like navigator.vibrate. */
    fun vibrationPattern(value: Any?): LongArray? {
        val steps: List<Long> = when (value) {
            is Number -> listOf(value.toLong())
            is JSONArray -> (0 until value.length()).map { value.optLong(it, -1) }
            else -> return null
        }
        if (steps.isEmpty() || steps.size > MAX_VIBRATION_STEPS) return null
        if (steps.any { it < 0 || it > MAX_VIBRATION_MS }) return null
        return steps.toLongArray()
    }

    fun ok(re: Int, value: Any? = null): String =
        JSONObject().put("re", re).put("ok", true).put("value", value ?: JSONObject.NULL).toString()

    fun error(re: Int, code: String): String =
        JSONObject().put("re", re).put("ok", false).put("error", code).toString()

    fun event(name: String, data: Any? = null): String =
        JSONObject().put("event", name).put("data", data ?: JSONObject.NULL).toString()

    private fun optText(json: JSONObject, key: String): String? {
        if (!json.has(key) || json.isNull(key)) return null
        val value = json.optString(key)
        if (value.isEmpty() || value.length > MAX_SHARE_CHARS) return null
        return value
    }

    private fun clamp(v: Double, min: Double, max: Double): Float =
        (if (v.isNaN()) 1.0 else v.coerceIn(min, max)).toFloat()
}
