package com.lnuuv.mafia.scanner

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.util.Size
import android.view.View
import android.widget.Button
import android.widget.ImageButton
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.TorchState
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.lnuuv.mafia.R
import com.lnuuv.mafia.device.AppLocale
import com.lnuuv.mafia.device.Haptics
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Full-screen QR scanner (CameraX + ZXing, on device, no Google Play services).
 * Asks for the camera only now, when the player chose to scan. Returns the
 * raw text; the web page validates it (src/lib/scan.ts).
 */
class ScannerActivity : ComponentActivity() {
    private lateinit var preview: PreviewView
    private lateinit var hint: TextView
    private lateinit var permissionPanel: View
    private lateinit var permissionText: TextView
    private lateinit var permissionButton: Button
    private lateinit var torch: ImageButton
    private var camera: Camera? = null
    private var starting = false
    private var analysisExecutor: ExecutorService? = null
    private var asked = false

    private val requestCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else showPermissionHelp()
    }

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(android.graphics.Color.TRANSPARENT), SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_scanner)
        preview = findViewById(R.id.preview)
        hint = findViewById(R.id.scan_hint)
        permissionPanel = findViewById(R.id.permission_panel)
        permissionText = findViewById(R.id.permission_text)
        permissionButton = findViewById(R.id.permission_button)
        torch = findViewById(R.id.torch)
        asked = savedInstanceState?.getBoolean(STATE_ASKED) ?: false

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.scanner_chrome)) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }
        findViewById<ImageButton>(R.id.close).setOnClickListener { finishWith(RESULT_CANCELED, null, REASON_CANCELLED) }
        torch.setOnClickListener {
            val cam = camera ?: return@setOnClickListener
            val on = cam.cameraInfo.torchState.value != TorchState.ON
            cam.cameraControl.enableTorch(on)
            torch.isSelected = on
        }
    }

    override fun onResume() {
        super.onResume()
        // Also covers coming back from the Settings screen.
        when {
            hasCamera() -> startCamera()
            !asked -> {
                asked = true
                requestCamera.launch(Manifest.permission.CAMERA)
            }
            else -> showPermissionHelp()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STATE_ASKED, asked)
    }

    override fun onDestroy() {
        analysisExecutor?.shutdown()
        super.onDestroy()
    }

    private fun hasCamera() =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun showPermissionHelp() {
        permissionPanel.visibility = View.VISIBLE
        hint.visibility = View.GONE
        if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
            permissionText.setText(R.string.camera_needed)
            permissionButton.setText(R.string.camera_allow)
            permissionButton.setOnClickListener { requestCamera.launch(Manifest.permission.CAMERA) }
        } else {
            // Denied permanently ("Don't ask again") or blocked by policy: only Settings can change it.
            permissionText.setText(R.string.camera_blocked)
            permissionButton.setText(R.string.open_settings)
            permissionButton.setOnClickListener {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
            }
        }
    }

    private fun startCamera() {
        if (starting || camera != null) return
        starting = true
        permissionPanel.visibility = View.GONE
        hint.visibility = View.VISIBLE
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            try {
                val provider = future.get()
                val selector = when {
                    provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) -> CameraSelector.DEFAULT_BACK_CAMERA
                    provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) -> CameraSelector.DEFAULT_FRONT_CAMERA
                    else -> return@addListener finishWith(RESULT_CANCELED, null, REASON_NO_CAMERA)
                }
                val previewUseCase = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
                val executor = Executors.newSingleThreadExecutor().also { analysisExecutor = it }
                val analysis = ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                            .build(),
                    )
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also { it.setAnalyzer(executor, QrAnalyzer { text -> runOnUiThread { onScanned(text) } }) }
                provider.unbindAll()
                camera = provider.bindToLifecycle(this, selector, previewUseCase, analysis)
                torch.visibility = if (camera?.cameraInfo?.hasFlashUnit() == true) View.VISIBLE else View.GONE
            } catch (e: Exception) {
                Log.e(TAG, "Camera start failed", e)
                starting = false
                permissionPanel.visibility = View.VISIBLE
                permissionText.setText(R.string.camera_unavailable)
                permissionButton.setText(R.string.scan_close)
                permissionButton.setOnClickListener { finishWith(RESULT_CANCELED, null, REASON_NO_CAMERA) }
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun onScanned(text: String) {
        if (isFinishing) return
        Haptics(this).tick()
        finishWith(RESULT_OK, text, null)
    }

    private fun finishWith(code: Int, text: String?, reason: String?) {
        if (reason == REASON_CANCELLED && !hasCamera() && asked) {
            setResult(RESULT_CANCELED, Intent().putExtra(EXTRA_REASON, REASON_DENIED))
        } else {
            setResult(code, Intent().putExtra(EXTRA_TEXT, text).putExtra(EXTRA_REASON, reason))
        }
        finish()
    }

    /** Result of a scan: the text, or null with a reason (cancelled, permission_denied, no_camera). */
    data class Outcome(val text: String?, val reason: String?)

    class Contract : ActivityResultContract<Unit, Outcome>() {
        override fun createIntent(context: Context, input: Unit) = Intent(context, ScannerActivity::class.java)
        override fun parseResult(resultCode: Int, intent: Intent?): Outcome {
            val text = intent?.getStringExtra(EXTRA_TEXT)
            return if (resultCode == RESULT_OK && text != null) {
                Outcome(text, null)
            } else {
                Outcome(null, intent?.getStringExtra(EXTRA_REASON) ?: REASON_CANCELLED)
            }
        }
    }

    companion object {
        private const val TAG = "MafiaScanner"
        private const val STATE_ASKED = "asked"
        private const val EXTRA_TEXT = "text"
        private const val EXTRA_REASON = "reason"
        const val REASON_CANCELLED = "cancelled"
        const val REASON_DENIED = "permission_denied"
        const val REASON_NO_CAMERA = "no_camera"
    }
}
