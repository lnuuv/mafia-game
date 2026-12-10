package com.lnuuv.mafia.device

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import java.util.Locale

/**
 * The narrator's device voice: Android TextToSpeech behind the page's
 * speechSynthesis polyfill. Utterances are queued in order; each completion
 * callback runs on the main thread exactly once. Takes transient audio focus
 * (other apps duck) while speaking.
 */
class Narrator(context: Context, private val onAvailabilityChanged: (Map<String, Boolean>) -> Unit) {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val audioManager = appContext.getSystemService(AudioManager::class.java)
    private val focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(ATTRIBUTES)
        .build()

    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private val voices = mutableMapOf<String, Voice?>()
    private var availability: Map<String, Boolean> = mapOf("ar" to false, "en" to false)
    private val callbacks = mutableMapOf<String, (Boolean, String?) -> Unit>()
    private val waiting = ArrayDeque<() -> Unit>()
    private var counter = 0

    init {
        tts = TextToSpeech(appContext) { status -> main.post { onInit(status) } }
    }

    fun availability(): Map<String, Boolean> = availability

    private fun onInit(status: Int) {
        val engine = tts ?: return
        if (status != TextToSpeech.SUCCESS) {
            Log.w(TAG, "TextToSpeech init failed: $status")
            failed = true
            drainWaiting()
            return
        }
        ready = true
        engine.setAudioAttributes(ATTRIBUTES)
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String) = Unit
            override fun onDone(utteranceId: String) = finish(utteranceId, true, null)
            override fun onStop(utteranceId: String, interrupted: Boolean) = finish(utteranceId, false, "interrupted")
            // Still called by older TTS engines; the two-argument overload replaces it.
            @Suppress("OVERRIDE_DEPRECATION")
            override fun onError(utteranceId: String) = finish(utteranceId, false, "synthesis-failed")
            override fun onError(utteranceId: String, errorCode: Int) = finish(utteranceId, false, "synthesis-failed")
        })
        refreshVoices()
        drainWaiting()
    }

    /** Re-reads installed voices (e.g. after the player downloads Arabic voice data). */
    fun refreshVoices() {
        val engine = tts ?: return
        if (!ready) return
        val installed = try {
            engine.voices.orEmpty()
        } catch (e: Exception) {
            Log.w(TAG, "Could not list voices", e)
            emptySet()
        }
        val next = mutableMapOf<String, Boolean>()
        for (lang in LANGUAGES) {
            val voice = installed
                .filter { it.locale.language == lang && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }
                .sortedWith(compareBy<Voice>({ it.isNetworkConnectionRequired }, { -it.quality }, { it.latency }))
                .firstOrNull()
            voices[lang] = voice
            val languageOk = engine.isLanguageAvailable(Locale.forLanguageTag(lang)) >= TextToSpeech.LANG_AVAILABLE
            next[lang] = voice != null || languageOk
        }
        if (next != availability) {
            availability = next
            onAvailabilityChanged(next)
        }
    }

    /** Speaks [text]; [done] receives (spoken, errorCode). */
    fun speak(text: String, lang: String, rate: Float, pitch: Float, volume: Float, done: (Boolean, String?) -> Unit) {
        if (failed) return done(false, "tts-unavailable")
        if (!ready) {
            waiting.addLast { speak(text, lang, rate, pitch, volume, done) }
            return
        }
        val engine = tts ?: return done(false, "tts-unavailable")
        if (availability[lang] != true) return done(false, "language-unavailable")
        val voice = voices[lang]
        val result = if (voice != null) engine.setVoice(voice) else engine.setLanguage(Locale.forLanguageTag(lang))
        if (result == TextToSpeech.ERROR || result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
            return done(false, "language-unavailable")
        }
        engine.setSpeechRate(rate)
        engine.setPitch(pitch)
        val id = "u${++counter}"
        callbacks[id] = done
        if (callbacks.size == 1) audioManager.requestAudioFocus(focusRequest)
        val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume) }
        if (engine.speak(text, TextToSpeech.QUEUE_ADD, params, id) != TextToSpeech.SUCCESS) {
            finish(id, false, "synthesis-failed")
        }
    }

    /** Stops speaking and fails every queued utterance as interrupted. */
    fun stop() {
        waiting.clear()
        if (ready) tts?.stop()
        val pendingIds = callbacks.keys.toList()
        pendingIds.forEach { finish(it, false, "interrupted") }
    }

    fun shutdown() {
        stop()
        tts?.shutdown()
        tts = null
        ready = false
    }

    private fun finish(id: String, ok: Boolean, error: String?) {
        main.post {
            val cb = callbacks.remove(id) ?: return@post
            if (callbacks.isEmpty()) audioManager.abandonAudioFocusRequest(focusRequest)
            cb(ok, error)
        }
    }

    private fun drainWaiting() {
        while (waiting.isNotEmpty()) waiting.removeFirst().invoke()
    }

    companion object {
        private const val TAG = "MafiaNarrator"
        private val LANGUAGES = listOf("ar", "en")
        private val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
    }
}
