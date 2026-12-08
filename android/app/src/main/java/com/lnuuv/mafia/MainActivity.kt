package com.lnuuv.mafia

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.util.Log
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import com.lnuuv.mafia.bridge.BridgeRequest
import com.lnuuv.mafia.bridge.NativeBridge
import com.lnuuv.mafia.device.AppLocale
import com.lnuuv.mafia.device.Connectivity
import com.lnuuv.mafia.device.Haptics
import com.lnuuv.mafia.device.Narrator
import com.lnuuv.mafia.scanner.ScannerActivity
import com.lnuuv.mafia.web.LinkRouter
import com.lnuuv.mafia.web.WebOrigin
import org.json.JSONObject
import kotlin.math.max

/**
 * Hosts the Mafia web app (same pages, API and session cookies as the
 * website) and gives it Android capabilities through [NativeBridge].
 */
class MainActivity : ComponentActivity(), NativeBridge.Host {
    private val origin = WebOrigin(BuildConfig.MAFIA_ORIGIN)
    private val router = LinkRouter(origin, BuildConfig.MAFIA_LINK_HOST)
    private val main = Handler(Looper.getMainLooper())
    private val createdAt = SystemClock.elapsedRealtime()

    private lateinit var root: FrameLayout
    private lateinit var webContainer: FrameLayout
    private lateinit var progress: ProgressBar
    private lateinit var errorOverlay: View
    private lateinit var errorTitle: TextView
    private lateinit var errorBody: TextView
    private lateinit var errorRetry: Button
    private lateinit var offlineBanner: TextView

    private lateinit var narrator: Narrator
    private lateinit var haptics: Haptics
    private lateinit var connectivity: Connectivity
    private lateinit var bridgeTemplate: String

    private var webView: WebView? = null
    private var bridge: NativeBridge? = null
    private var contentShown = false
    private var mainFrameFailed = false
    private var failedUrl: String? = null
    private var backSeq = 0
    private var pendingBack: Int? = null
    private var pendingFileChooser: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermission: PermissionRequest? = null
    private var pendingScan: ((Result<String?>) -> Unit)? = null

    private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        pendingFileChooser?.onReceiveValue(uri?.let { arrayOf(it) })
        pendingFileChooser = null
    }

    /** Camera permission for the web page's own scanner (getUserMedia), if it uses it. */
    private val cameraForWeb = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val request = pendingWebPermission ?: return@registerForActivityResult
        pendingWebPermission = null
        if (granted) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
    }

    private val scanner = registerForActivityResult(ScannerActivity.Contract()) { outcome ->
        val done = pendingScan ?: return@registerForActivityResult
        pendingScan = null
        when {
            outcome.text != null -> done(Result.success(outcome.text))
            outcome.reason == ScannerActivity.REASON_CANCELLED -> done(Result.success(null))
            else -> done(Result.failure(IllegalStateException(outcome.reason)))
        }
    }

    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() = onBack()
    }

    // ------------------------------------------------------------------
    // Lifecycle
    // ------------------------------------------------------------------

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        splash.setKeepOnScreenCondition { !contentShown && SystemClock.elapsedRealtime() - createdAt < SPLASH_MAX_MS }

        root = findViewById(R.id.root)
        webContainer = findViewById(R.id.web_container)
        progress = findViewById(R.id.progress)
        errorOverlay = findViewById(R.id.error_overlay)
        errorTitle = findViewById(R.id.error_title)
        errorBody = findViewById(R.id.error_body)
        errorRetry = findViewById(R.id.error_retry)
        offlineBanner = findViewById(R.id.offline_banner)
        errorRetry.setOnClickListener { retry() }

        // Edge-to-edge: draw behind the system bars, keep content inside the
        // safe area and above the keyboard. The WebView then sees no insets.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(safe.left, safe.top, safe.right, max(safe.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        haptics = Haptics(this)
        narrator = Narrator(this) { bridge?.emit("capabilities", capabilities()) }
        connectivity = Connectivity(this) { online -> onConnectivityChanged(online) }
        bridgeTemplate = assets.open("bridge.js").bufferedReader().use { it.readText() }
        AppLocale.refresh(origin.value)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        if (!createWebView()) return
        val restored = savedInstanceState?.getString(STATE_URL)?.takeIf(router::isRestorable)
        load(restored ?: router.route(intent?.dataString) ?: origin.homeUrl)
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        router.route(intent.dataString)?.let { load(it) }
    }

    override fun onStart() {
        super.onStart()
        webView?.resumeTimers()
        connectivity.start()
        updateOfflineBanner()
        narrator.refreshVoices()
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
        // The page refetches its authoritative state (src/client/native.ts).
        bridge?.emit("resume")
    }

    override fun onPause() {
        // Session cookies must survive the process being killed in the background.
        CookieManager.getInstance().flush()
        bridge?.emit("pause")
        webView?.onPause()
        super.onPause()
    }

    override fun onStop() {
        narrator.stop()
        webView?.pauseTimers()
        connectivity.stop()
        super.onStop()
    }

    override fun onDestroy() {
        narrator.shutdown()
        pendingFileChooser?.onReceiveValue(null)
        pendingWebPermission?.deny()
        destroyWebView()
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView?.url?.takeIf(router::isRestorable)?.let { outState.putString(STATE_URL, it) }
    }

    // ------------------------------------------------------------------
    // WebView
    // ------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): Boolean {
        val wv = try {
            WebView(this)
        } catch (e: Exception) {
            // Android System WebView missing, disabled or updating.
            Log.e(TAG, "WebView unavailable", e)
            showError(offline = false)
            return false
        }
        wv.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        wv.setBackgroundColor(ContextCompat.getColor(this, R.color.night))
        wv.overScrollMode = View.OVER_SCROLL_NEVER
        with(wv.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true // preferences and recent rooms (localStorage)
            mediaPlaybackRequiresUserGesture = false // narrator clips play without a tap
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            userAgentString = "$userAgentString MafiaAndroid/${BuildConfig.VERSION_NAME}"
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) {
            WebSettingsCompat.setSafeBrowsingEnabled(wv.settings, true)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            // The game is already dark; never let WebView recolour it.
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(wv.settings, false)
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(wv, false)
        }
        wv.webViewClient = Client()
        wv.webChromeClient = Chrome()
        bridge = NativeBridge(wv, origin, this).also { it.install(NativeBridge.script(bridgeTemplate, capabilities())) }
        webContainer.addView(wv)
        webView = wv
        return true
    }

    private fun destroyWebView() {
        val wv = webView ?: return
        webView = null
        bridge = null
        webContainer.removeView(wv)
        wv.stopLoading()
        wv.destroy()
    }

    private fun load(url: String) {
        mainFrameFailed = false
        webView?.loadUrl(url)
    }

    private fun retry() {
        val wv = webView
        if (wv == null) {
            if (createWebView()) load(origin.homeUrl)
            return
        }
        progress.isVisible = true
        load(failedUrl?.takeIf(router::isRestorable) ?: wv.url?.takeIf(router::isRestorable) ?: origin.homeUrl)
    }

    private fun markContentShown() {
        contentShown = true
    }

    private fun showError(offline: Boolean) {
        AppLocale.refresh(origin.value)
        val ctx = AppLocale.wrap(this)
        errorOverlay.layoutDirection = if (AppLocale.current.language == "ar") View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        errorTitle.text = ctx.getString(if (offline) R.string.offline_title else R.string.error_title)
        errorBody.text = ctx.getString(if (offline) R.string.offline_body else R.string.error_body)
        errorRetry.text = ctx.getString(R.string.retry)
        errorOverlay.isVisible = true
        progress.isVisible = false
        updateOfflineBanner()
        markContentShown()
    }

    private fun hideError() {
        errorOverlay.isVisible = false
        failedUrl = null
        updateOfflineBanner()
    }

    private fun onConnectivityChanged(online: Boolean) {
        webView?.setNetworkAvailable(online) // fires the page's online/offline events
        bridge?.emit("network", JSONObject().put("online", online))
        updateOfflineBanner()
        if (online && errorOverlay.isVisible) retry()
    }

    private fun updateOfflineBanner() {
        val show = !connectivity.online && !errorOverlay.isVisible
        if (show) offlineBanner.text = AppLocale.wrap(this).getString(R.string.offline_banner)
        offlineBanner.isVisible = show
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, AppLocale.wrap(this).getString(R.string.no_app_for_link), Toast.LENGTH_SHORT).show()
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (!request.isForMainFrame) return !origin.isTrusted(url)
            return when (origin.classify(url)) {
                WebOrigin.Navigation.LOAD_IN_APP -> false
                WebOrigin.Navigation.OPEN_EXTERNAL -> {
                    openExternal(request.url)
                    true
                }
                WebOrigin.Navigation.BLOCK -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            progress.isVisible = true
            // A new document: the old page's keep-awake request and narration no longer apply.
            keepAwake(false)
            narrator.stop()
        }

        override fun onPageCommitVisible(view: WebView, url: String?) = markContentShown()

        override fun onPageFinished(view: WebView, url: String?) {
            progress.isVisible = false
            if (!mainFrameFailed) hideError()
            markContentShown()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            Log.w(TAG, "Main frame error ${error.errorCode}: ${error.description}")
            mainFrameFailed = true
            failedUrl = request.url.toString()
            showError(offline = !connectivity.online || error.errorCode in OFFLINE_ERRORS)
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (!request.isForMainFrame || response.statusCode < 500) return
            Log.w(TAG, "Main frame HTTP ${response.statusCode}")
            mainFrameFailed = true
            failedUrl = request.url.toString()
            showError(offline = false)
        }

        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            // Never proceed past a certificate error.
            handler.cancel()
            Log.w(TAG, "TLS error ${error.primaryError} for ${error.url}")
            if (origin.isTrusted(error.url)) {
                mainFrameFailed = true
                failedUrl = error.url
                showError(offline = false)
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // Rebuild the WebView instead of crashing; the game state is on the server.
            Log.e(TAG, "WebView renderer gone (crashed=${detail.didCrash()})")
            val url = view.url?.takeIf(router::isRestorable) ?: origin.homeUrl
            if (webView === view) {
                destroyWebView()
                if (createWebView()) load(url)
            }
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            progress.progress = newProgress
            if (newProgress >= 100) progress.isVisible = false
        }

        /** `<input type="file">` (narrator clip upload in the lobby). */
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingFileChooser?.onReceiveValue(null)
            pendingFileChooser = callback
            val types = params.acceptTypes
                .flatMap { it.split(',') }
                .map { it.trim() }
                .filter { it.contains('/') }
                .ifEmpty { listOf("*/*") }
            return try {
                openDocument.launch(types.toTypedArray())
                true
            } catch (_: ActivityNotFoundException) {
                pendingFileChooser = null
                callback.onReceiveValue(null)
                true
            }
        }

        /** Camera for the trusted page only (its own QR scanner); everything else is denied. */
        override fun onPermissionRequest(request: PermissionRequest) {
            val trusted = origin.isTrusted(request.origin.toString())
            if (!trusted || PermissionRequest.RESOURCE_VIDEO_CAPTURE !in request.resources) {
                request.deny()
                return
            }
            if (hasCameraPermission()) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            } else {
                pendingWebPermission?.deny()
                pendingWebPermission = request
                cameraForWeb.launch(Manifest.permission.CAMERA)
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingWebPermission == request) pendingWebPermission = null
        }

        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            if (BuildConfig.DEBUG) {
                Log.d("MafiaWeb", "${message.messageLevel()} ${message.message()} (${message.sourceId()}:${message.lineNumber()})")
            }
            return true
        }
    }

    private fun hasCameraPermission() =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    // ------------------------------------------------------------------
    // Back button
    // ------------------------------------------------------------------

    /**
     * The page decides first (close a dialog, confirm leaving a running game).
     * If it does not handle the press, or does not answer in time: a room goes
     * back to home, home sends the app to the background, other pages go back.
     */
    private fun onBack() {
        val wv = webView ?: return exitApp()
        if (errorOverlay.isVisible) {
            if (wv.canGoBack()) {
                hideError()
                wv.goBack()
            } else {
                exitApp()
            }
            return
        }
        if (pendingBack != null) return
        val b = bridge
        if (b == null || !b.connected) return fallbackBack(managed = false)
        val seq = ++backSeq
        pendingBack = seq
        b.emit("back", JSONObject().put("seq", seq))
        main.postDelayed({
            if (pendingBack == seq) {
                pendingBack = null
                fallbackBack(managed = false)
            }
        }, BACK_TIMEOUT_MS)
    }

    override fun onBackResult(seq: Int, handled: Boolean, managed: Boolean) {
        if (pendingBack != seq) return
        pendingBack = null
        if (!handled) fallbackBack(managed)
    }

    private fun fallbackBack(managed: Boolean) {
        val wv = webView ?: return
        val path = origin.pathOf(wv.url) ?: "/"
        val inRoom = path.startsWith("/room/") || path.startsWith("/j/")
        when {
            path == "/" -> exitApp()
            // Older web versions do not guard a running game themselves.
            inRoom && !managed -> confirmLeave { load(origin.homeUrl) }
            inRoom -> load(origin.homeUrl)
            wv.canGoBack() -> wv.goBack()
            else -> load(origin.homeUrl)
        }
    }

    private fun confirmLeave(onLeave: () -> Unit) {
        AppLocale.refresh(origin.value)
        val ctx = ContextThemeWrapper(AppLocale.wrap(this), R.style.Theme_Mafia_Dialog)
        AlertDialog.Builder(ctx)
            .setTitle(ctx.getString(R.string.leave_title))
            .setMessage(ctx.getString(R.string.leave_body))
            .setNegativeButton(ctx.getString(R.string.stay), null)
            .setPositiveButton(ctx.getString(R.string.leave)) { _, _ -> onLeave() }
            .show()
    }

    // ------------------------------------------------------------------
    // NativeBridge.Host
    // ------------------------------------------------------------------

    override fun capabilities(): JSONObject = JSONObject()
        .put("tts", JSONObject(narrator.availability()))
        .put("scanner", packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY))
        .put("vibrate", haptics.available)
        .put("share", true)
        .put("keepAwake", true)
        .put("installVoice", true)

    override fun speak(request: BridgeRequest.Speak, done: (Boolean, String?) -> Unit) =
        narrator.speak(request.text, request.lang, request.rate, request.pitch, request.volume, done)

    override fun stopSpeaking() = narrator.stop()

    override fun installVoice() {
        try {
            startActivity(Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA))
        } catch (_: ActivityNotFoundException) {
            try {
                startActivity(Intent("com.android.settings.TTS_SETTINGS"))
            } catch (_: ActivityNotFoundException) {
                startActivity(Intent(Settings.ACTION_SETTINGS))
            }
        }
    }

    override fun vibrate(pattern: LongArray): Boolean = haptics.vibrate(pattern)

    override fun share(title: String?, text: String?, url: String?) {
        val body = listOfNotNull(text, url).joinToString("\n")
        val send = Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, body)
            .apply { title?.let { putExtra(Intent.EXTRA_TITLE, it) } }
        startActivity(Intent.createChooser(send, AppLocale.wrap(this).getString(R.string.share_invite)))
    }

    override fun copy(text: String) {
        getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText(getString(R.string.app_name), text))
    }

    override fun keepAwake(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun scanQr(done: (Result<String?>) -> Unit) {
        if (pendingScan != null) return done(Result.failure(IllegalStateException("busy")))
        AppLocale.refresh(origin.value)
        pendingScan = done
        scanner.launch(Unit)
    }

    override fun exitApp() {
        moveTaskToBack(true)
    }

    companion object {
        private const val TAG = "MafiaApp"
        private const val STATE_URL = "url"
        private const val SPLASH_MAX_MS = 4_000L
        private const val BACK_TIMEOUT_MS = 600L
        private val OFFLINE_ERRORS = setOf(
            WebViewClient.ERROR_HOST_LOOKUP,
            WebViewClient.ERROR_CONNECT,
            WebViewClient.ERROR_TIMEOUT,
            WebViewClient.ERROR_IO,
        )
    }
}
