package com.lnuuv.mafia.device

import android.content.Context
import android.content.res.Configuration
import android.webkit.CookieManager
import java.util.Locale

/**
 * Language of the native screens (offline page, dialogs, QR scanner). It
 * follows the language chosen in the game (the web app's NEXT_LOCALE cookie),
 * then the phone's language, so native and web text always match.
 */
object AppLocale {
    @Volatile
    var current: Locale = defaultLocale()
        private set

    /** Re-reads the game's language cookie for [originUrl]. */
    fun refresh(originUrl: String): Locale {
        val cookies = runCatching { CookieManager.getInstance().getCookie(originUrl) }.getOrNull()
        current = fromCookieHeader(cookies) ?: defaultLocale()
        return current
    }

    /** A context whose resources (strings, layout direction) use [current]. */
    fun wrap(base: Context): Context {
        val config = Configuration(base.resources.configuration)
        config.setLocale(current)
        config.setLayoutDirection(current)
        return base.createConfigurationContext(config)
    }

    internal fun fromCookieHeader(header: String?): Locale? {
        val value = header?.split(';')
            ?.map { it.trim() }
            ?.firstOrNull { it.startsWith("NEXT_LOCALE=") }
            ?.substringAfter('=')
        return when (value) {
            "ar" -> Locale.forLanguageTag("ar")
            "en" -> Locale.forLanguageTag("en")
            else -> null
        }
    }

    /** The web app defaults to Arabic unless the phone prefers English. */
    private fun defaultLocale(): Locale =
        if (Locale.getDefault().language == "en") Locale.forLanguageTag("en") else Locale.forLanguageTag("ar")
}
