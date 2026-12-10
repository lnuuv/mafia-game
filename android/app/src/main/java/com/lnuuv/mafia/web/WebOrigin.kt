package com.lnuuv.mafia.web

import java.net.URI
import java.util.Locale

/**
 * The single web origin the app hosts and trusts (scheme + host + port).
 * Pure Kotlin (java.net.URI) so the navigation policy is unit-testable.
 */
class WebOrigin(origin: String) {
    val scheme: String
    val host: String
    val port: Int

    init {
        val uri = URI(origin.trimEnd('/'))
        scheme = requireNotNull(uri.scheme) { "origin needs a scheme" }.lowercase(Locale.ROOT)
        host = requireNotNull(uri.host) { "origin needs a host" }.lowercase(Locale.ROOT)
        port = effectivePort(scheme, uri.port)
        require(scheme == "https" || scheme == "http") { "unsupported scheme: $scheme" }
    }

    /** "https://host" or "http://host:port", the form WebView origin rules expect. */
    val value: String = buildString {
        append(scheme).append("://").append(host)
        if (port != defaultPort(scheme)) append(':').append(port)
    }

    val homeUrl: String get() = "$value/"

    /** True when [url] is on exactly this origin. */
    fun isTrusted(url: String?): Boolean {
        val uri = parse(url) ?: return false
        val s = uri.scheme?.lowercase(Locale.ROOT) ?: return false
        val h = uri.host?.lowercase(Locale.ROOT) ?: return false
        return s == scheme && h == host && effectivePort(s, uri.port) == port
    }

    /** Path of a trusted URL ("/" when empty), or null for any other URL. */
    fun pathOf(url: String?): String? {
        if (!isTrusted(url)) return null
        val path = parse(url)?.rawPath
        return if (path.isNullOrEmpty()) "/" else path
    }

    /** What the WebView should do with a top-level navigation. */
    fun classify(url: String?): Navigation {
        if (isTrusted(url)) return Navigation.LOAD_IN_APP
        val scheme = parse(url)?.scheme?.lowercase(Locale.ROOT) ?: return Navigation.BLOCK
        return when (scheme) {
            "https", "http", "mailto", "tel", "sms" -> Navigation.OPEN_EXTERNAL
            // javascript:, file:, content:, data:, intent: and custom schemes never run.
            else -> Navigation.BLOCK
        }
    }

    enum class Navigation { LOAD_IN_APP, OPEN_EXTERNAL, BLOCK }

    companion object {
        private fun defaultPort(scheme: String) = if (scheme == "http") 80 else 443
        private fun effectivePort(scheme: String, port: Int) = if (port == -1) defaultPort(scheme) else port

        internal fun parse(url: String?): URI? =
            if (url.isNullOrBlank()) null else try {
                URI(url.trim())
            } catch (_: Exception) {
                null
            }
    }
}
