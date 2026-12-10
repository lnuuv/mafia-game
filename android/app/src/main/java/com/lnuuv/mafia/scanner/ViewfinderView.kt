package com.lnuuv.mafia.scanner

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import androidx.core.content.ContextCompat
import com.lnuuv.mafia.R

/** Dims the camera preview around a gold-framed square, like the web scanner. */
class ViewfinderView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {
    private val density = resources.displayMetrics.density
    private val scrim = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ContextCompat.getColor(context, R.color.scrim) }
    private val frame = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = ContextCompat.getColor(context, R.color.gold)
        style = Paint.Style.STROKE
        strokeWidth = 3 * density
    }
    private val window = RectF()
    private val path = Path()

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        val side = minOf(w, h) * 0.72f
        val left = (w - side) / 2f
        val top = (h - side) / 2.2f
        window.set(left, top, left + side, top + side)
        val r = 18 * density
        path.reset()
        path.fillType = Path.FillType.EVEN_ODD
        path.addRect(0f, 0f, w.toFloat(), h.toFloat(), Path.Direction.CW)
        path.addRoundRect(window, r, r, Path.Direction.CW)
    }

    override fun onDraw(canvas: Canvas) {
        val r = 18 * density
        canvas.drawPath(path, scrim)
        canvas.drawRoundRect(window, r, r, frame)
    }
}
