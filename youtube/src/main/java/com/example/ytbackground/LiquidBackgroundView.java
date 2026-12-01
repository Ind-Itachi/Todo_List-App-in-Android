package com.example.ytbackground;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

/**
 * Slowly drifting "liquid light": soft saffron and umber glows moving over night ink.
 * Animates only while visible, at a gentle frame rate, so it costs very little.
 */
public class LiquidBackgroundView extends View {

    private static final long FRAME_MS = 33; // ~30 fps is plenty for slow motion

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix matrix = new Matrix();
    private final Blob[] blobs = new Blob[3];
    private final int ink;
    private long lastFrame;

    private static final class Blob {
        final float x, y, r, speed, phase;
        final RadialGradient shader;

        Blob(float x, float y, float r, int color, float speed, float phase) {
            this.x = x;
            this.y = y;
            this.r = r;
            this.speed = speed;
            this.phase = phase;
            // Unit-size gradient, scaled and moved with a matrix every frame.
            shader = new RadialGradient(0, 0, 1f, new int[]{color, Color.TRANSPARENT}, new float[]{0f, 1f},
                    Shader.TileMode.CLAMP);
        }
    }

    public LiquidBackgroundView(Context context) {
        this(context, null);
    }

    public LiquidBackgroundView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        ink = ContextCompat.getColor(context, R.color.night_ink);
        int saffron = ContextCompat.getColor(context, R.color.deep_saffron);
        blobs[0] = new Blob(0.22f, 0.18f, 0.75f, withAlpha(saffron, 0x40), 0.00011f, 0f);
        blobs[1] = new Blob(0.80f, 0.36f, 0.85f, Color.argb(0x4D, 0x8C, 0x46, 0x14), 0.00008f, 2.1f);
        blobs[2] = new Blob(0.50f, 0.90f, 0.95f, withAlpha(saffron, 0x1F), 0.00006f, 4.2f);
    }

    private static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | (alpha << 24);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        int w = getWidth(), h = getHeight();
        canvas.drawColor(ink);
        if (w == 0 || h == 0) return;
        float size = Math.max(w, h);
        long t = SystemClock.uptimeMillis();
        for (Blob b : blobs) {
            double a = t * b.speed + b.phase;
            float cx = (float) (b.x * w + Math.cos(a) * size * 0.08);
            float cy = (float) (b.y * h + Math.sin(a * 1.3) * size * 0.06);
            float r = (float) (b.r * size * (0.92 + 0.08 * Math.sin(a * 0.7)));
            matrix.setScale(r, r);
            matrix.postTranslate(cx, cy);
            b.shader.setLocalMatrix(matrix);
            paint.setShader(b.shader);
            canvas.drawCircle(cx, cy, r, paint);
        }
        if (isShown()) {
            long delay = Math.max(0, FRAME_MS - (t - lastFrame));
            lastFrame = t;
            postInvalidateDelayed(delay);
        }
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        super.onVisibilityChanged(changedView, visibility);
        if (isShown()) invalidate();
    }
}
