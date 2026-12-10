package com.lnuuv.mafia.device

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/** Vibration for "it's your turn" alerts, matching navigator.vibrate semantics. */
class Haptics(context: Context) {
    private val vibrator: Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Vibrator::class.java)
        }

    val available: Boolean get() = vibrator?.hasVibrator() == true

    /** [pattern]: alternating on/off durations in ms, starting with "on" (like the web API). */
    fun vibrate(pattern: LongArray): Boolean {
        val v = vibrator ?: return false
        if (!v.hasVibrator()) return false
        if (pattern.all { it == 0L }) {
            v.cancel()
            return true
        }
        val effect = if (pattern.size == 1) {
            VibrationEffect.createOneShot(pattern[0], VibrationEffect.DEFAULT_AMPLITUDE)
        } else {
            // Android waveforms start with an "off" delay.
            VibrationEffect.createWaveform(longArrayOf(0L) + pattern, -1)
        }
        v.vibrate(effect)
        return true
    }

    /** A short confirmation tap (e.g. a QR code was read). */
    fun tick() {
        val v = vibrator?.takeIf { it.hasVibrator() } ?: return
        val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
        } else {
            VibrationEffect.createOneShot(20L, VibrationEffect.DEFAULT_AMPLITUDE)
        }
        v.vibrate(effect)
    }
}
