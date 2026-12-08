package com.lnuuv.mafia.scanner

import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Decodes QR codes from camera frames (luminance plane only, no colour
 * conversion). Tries the normal image, then the inverted one, so light-on-dark
 * codes work too. Reports the first result once.
 */
class QrAnalyzer(private val onResult: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val reader = QRCodeReader()
    private val hints = mapOf(
        DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
        DecodeHintType.TRY_HARDER to true,
    )
    private val done = AtomicBoolean(false)
    private var buffer = ByteArray(0)

    override fun analyze(image: ImageProxy) {
        try {
            if (done.get()) return
            val text = decode(image) ?: return
            if (done.compareAndSet(false, true)) onResult(text)
        } finally {
            image.close()
        }
    }

    private fun decode(image: ImageProxy): String? {
        val plane = image.planes[0]
        val width = image.width
        val height = image.height
        val rowStride = plane.rowStride
        val data = plane.buffer
        data.rewind()
        if (buffer.size != width * height) buffer = ByteArray(width * height)
        if (rowStride == width && plane.pixelStride == 1) {
            data.get(buffer, 0, width * height)
        } else {
            for (row in 0 until height) {
                data.position(row * rowStride)
                data.get(buffer, row * width, width)
            }
        }
        val source = PlanarYUVLuminanceSource(buffer, width, height, 0, 0, width, height, false)
        return decode(source) ?: decode(source.invert())
    }

    private fun decode(source: LuminanceSource): String? = try {
        reader.decode(BinaryBitmap(HybridBinarizer(source)), hints).text
    } catch (_: NotFoundException) {
        null
    } catch (_: ReaderException) {
        null
    } finally {
        reader.reset()
    }
}
