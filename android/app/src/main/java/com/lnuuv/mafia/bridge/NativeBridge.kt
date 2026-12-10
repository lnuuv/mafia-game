package com.lnuuv.mafia.bridge

import android.annotation.SuppressLint
import android.net.Uri
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.lnuuv.mafia.BuildConfig
import com.lnuuv.mafia.web.WebOrigin
import org.json.JSONObject

/**
 * Connects bridge.js in the page to the app.
 *
 * Security: the MafiaNativeBridge object and the bridge script are injected
 * only into documents of the trusted origin (WebView origin rules), and
 * messages from sub-frames are ignored. No @JavascriptInterface is used.
 */
class NativeBridge(
    private val webView: WebView,
    private val origin: WebOrigin,
    private val host: Host,
) {
    /** Device features the bridge exposes. Implemented by MainActivity. */
    interface Host {
        fun capabilities(): JSONObject
        fun speak(request: BridgeRequest.Speak, done: (Boolean, String?) -> Unit)
        fun stopSpeaking()
        fun installVoice()
        fun vibrate(pattern: LongArray): Boolean
        fun share(title: String?, text: String?, url: String?)
        fun copy(text: String)
        fun keepAwake(on: Boolean)
        fun scanQr(done: (Result<String?>) -> Unit)
        fun exitApp()
        fun onBackResult(seq: Int, handled: Boolean, managed: Boolean)
    }

    private var reply: JavaScriptReplyProxy? = null
    private var installed = false

    /** True once the current page has said hello (bridge.js is running). */
    var connected = false
        private set

    /** Installs the listener and the document-start script. Returns false on very old WebViews. */
    @SuppressLint("RequiresFeature")
    fun install(script: String): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        ) {
            Log.w(TAG, "WebView too old for the native bridge; running as a plain web app")
            return false
        }
        val rules = setOf(origin.value)
        WebViewCompat.addWebMessageListener(webView, OBJECT_NAME, rules) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            onMessage(message, sourceOrigin, isMainFrame, replyProxy)
        }
        WebViewCompat.addDocumentStartJavaScript(webView, script, rules)
        installed = true
        return true
    }

    @SuppressLint("RequiresFeature")
    fun emit(event: String, data: Any? = null) {
        if (!installed) return
        val proxy = reply ?: return
        runCatching { proxy.postMessage(BridgeProtocol.event(event, data)) }
            .onFailure { Log.w(TAG, "emit $event failed", it) }
    }

    @SuppressLint("RequiresFeature")
    private fun onMessage(message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, proxy: JavaScriptReplyProxy) {
        if (!isMainFrame || !origin.isTrusted(sourceOrigin.toString())) {
            Log.w(TAG, "Ignored bridge message from ${if (isMainFrame) sourceOrigin else "a sub-frame"}")
            return
        }
        reply = proxy
        val request = try {
            BridgeProtocol.parse(message.data)
        } catch (e: BridgeProtocolException) {
            e.id?.let { send(proxy, BridgeProtocol.error(it, e.code)) }
            if (BuildConfig.DEBUG) Log.w(TAG, "Rejected bridge message: ${e.code}")
            return
        }
        dispatch(request, proxy)
    }

    private fun dispatch(request: BridgeRequest, proxy: JavaScriptReplyProxy) {
        val id = request.id
        fun ok(value: Any? = null) = send(proxy, BridgeProtocol.ok(id, value))
        fun fail(code: String) = send(proxy, BridgeProtocol.error(id, code))

        when (request) {
            is BridgeRequest.Hello -> {
                connected = true
                ok(
                    JSONObject()
                        .put("bridgeVersion", BridgeProtocol.VERSION)
                        .put("appVersion", BuildConfig.VERSION_NAME)
                        .put("capabilities", host.capabilities()),
                )
            }
            is BridgeRequest.Speak -> host.speak(request) { spoken, error -> if (spoken) ok() else fail(error ?: "synthesis-failed") }
            is BridgeRequest.StopSpeaking -> { host.stopSpeaking(); ok() }
            is BridgeRequest.InstallVoice -> { host.installVoice(); ok() }
            is BridgeRequest.Vibrate -> ok(host.vibrate(request.pattern))
            is BridgeRequest.Share -> { host.share(request.title, request.text, request.url); ok() }
            is BridgeRequest.Copy -> { host.copy(request.text); ok() }
            is BridgeRequest.KeepAwake -> { host.keepAwake(request.on); ok() }
            is BridgeRequest.ScanQr -> host.scanQr { result ->
                result.fold(
                    onSuccess = { text -> ok(JSONObject().put("text", text ?: JSONObject.NULL)) },
                    onFailure = { fail(it.message ?: "scan_failed") },
                )
            }
            is BridgeRequest.Exit -> { ok(); host.exitApp() }
            is BridgeRequest.BackResult -> { host.onBackResult(request.seq, request.handled, request.managed); ok() }
        }
    }

    @SuppressLint("RequiresFeature")
    private fun send(proxy: JavaScriptReplyProxy, json: String) {
        runCatching { proxy.postMessage(json) }.onFailure { Log.w(TAG, "reply failed", it) }
    }

    companion object {
        private const val TAG = "MafiaBridge"
        const val OBJECT_NAME = "MafiaNativeBridge"

        /** bridge.js with its configuration inlined. */
        fun script(template: String, capabilities: JSONObject): String {
            val config = JSONObject()
                .put("bridgeVersion", BridgeProtocol.VERSION)
                .put("appVersion", BuildConfig.VERSION_NAME)
                .put("capabilities", capabilities)
            return template.replace("__MAFIA_CONFIG__", config.toString())
        }
    }
}
