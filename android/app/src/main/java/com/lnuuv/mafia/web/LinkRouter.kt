package com.lnuuv.mafia.web

import java.net.URLEncoder
import java.util.Locale

/**
 * Maps an incoming link (App Link, QR value, saved state) to a page of the
 * trusted origin. Only the pages a link can legitimately point to are
 * accepted, with the same formats the web app validates
 * (src/lib/scan.ts and src/lib/schemas.ts):
 *   /j/<invite token>   invitation link
 *   /room/<CODE>        room page
 *   /f/<FRIEND ID>      add-friend link
 *   /join?code=<CODE>   join form prefilled with a code
 *   /                   home
 * Anything else is ignored, so a crafted link cannot steer the app elsewhere.
 */
class LinkRouter(private val origin: WebOrigin, linkHost: String) {
    private val linkHost = linkHost.lowercase(Locale.ROOT)

    /** The URL to load for [link], or null if the link is not one of ours. */
    fun route(link: String?): String? {
        val uri = WebOrigin.parse(link) ?: return null
        val host = uri.host?.lowercase(Locale.ROOT)
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        val fromPublicSite = scheme == "https" && host == linkHost && (uri.port == -1 || uri.port == 443)
        if (!fromPublicSite && !origin.isTrusted(link)) return null

        val path = uri.rawPath.orEmpty().ifEmpty { "/" }
        INVITE.matchEntire(path)?.let { return "${origin.value}/j/${it.groupValues[1]}" }
        ROOM.matchEntire(path)?.let { return "${origin.value}/room/${it.groupValues[1].uppercase(Locale.ROOT)}" }
        FRIEND.matchEntire(path)?.let { return "${origin.value}/f/${it.groupValues[1].uppercase(Locale.ROOT)}" }
        if (path == "/join" || path == "/join/") {
            val code = queryParam(uri.rawQuery, "code")?.trim()?.uppercase(Locale.ROOT)
            return if (code != null && CODE.matches(code)) {
                "${origin.value}/join?code=${URLEncoder.encode(code, "UTF-8")}"
            } else {
                "${origin.value}/join"
            }
        }
        if (path == "/") return origin.homeUrl
        return null
    }

    /** True for a URL that is safe to restore after the process was killed. */
    fun isRestorable(url: String?): Boolean = origin.isTrusted(url)

    private fun queryParam(rawQuery: String?, name: String): String? =
        rawQuery?.split('&')
            ?.map { it.split('=', limit = 2) }
            ?.firstOrNull { it.firstOrNull() == name }
            ?.getOrNull(1)
            ?.let { java.net.URLDecoder.decode(it, "UTF-8") }

    companion object {
        /** Room codes: 6 characters from the unambiguous alphabet (A–Z, 2–9). */
        private val CODE = Regex("^[A-Z2-9]{6}$")
        private val INVITE = Regex("^/j/([A-Za-z0-9_-]{16,64})/?$")
        private val ROOM = Regex("^/room/([A-Za-z2-9]{6})/?$")
        /** Friend IDs: 8 characters from the same alphabet. */
        private val FRIEND = Regex("^/f/([A-Za-z2-9]{8})/?$")
    }
}
