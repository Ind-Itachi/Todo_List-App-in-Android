package com.example.ytbackground;

import android.content.Context;
import android.graphics.Rect;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.ViewConfiguration;
import android.widget.FrameLayout;

import androidx.annotation.Nullable;

/**
 * Holds the YouTube page that plays the video.
 *
 * Full size: a downward drag that starts on the video is taken over and reported
 * to {@link Listener} (to shrink the player into the mini player); every other
 * touch goes to the page as usual.
 *
 * Mini player: only the small video area reacts (tap = open, drag up = open);
 * touches anywhere else pass through to the views underneath, so the rest of
 * the app can be used.
 */
public class PlayerHost extends FrameLayout {

    public interface Listener {
        /** Video area on screen (in this view's pixels) while full size, or null if no video. */
        @Nullable
        RectF videoArea();

        void onDragStart();

        /** dy: how far the finger moved down since the drag began (pixels). */
        void onDrag(float dy);

        /** velocityY in pixels / second (positive = downwards). */
        void onDragEnd(float dy, float velocityY);

        void onMiniTap();
    }

    @Nullable private Listener listener;
    @Nullable private Rect miniRect; // non-null while minimised
    private final int touchSlop;
    private float downX, downY;
    private boolean tracking, dragging;
    @Nullable private VelocityTracker velocity;

    public PlayerHost(Context context) {
        this(context, null);
    }

    public PlayerHost(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
    }

    public void setListener(@Nullable Listener l) {
        listener = l;
    }

    /** The small video area while minimised, or null when full size. */
    public void setMiniRect(@Nullable Rect rect) {
        miniRect = rect;
    }

    public boolean isMini() {
        return miniRect != null;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (miniRect != null) {
            // Minimised: only the little video is ours; anything else goes to the app below.
            if (ev.getActionMasked() == MotionEvent.ACTION_DOWN
                    && !miniRect.contains((int) ev.getX(), (int) ev.getY())) {
                return false;
            }
            handleMiniTouch(ev);
            return true;
        }
        return super.dispatchTouchEvent(ev);
    }

    private float miniDownY;
    private boolean miniMoved;

    private void handleMiniTouch(MotionEvent ev) {
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                miniDownY = ev.getY();
                miniMoved = false;
                break;
            case MotionEvent.ACTION_MOVE:
                if (Math.abs(ev.getY() - miniDownY) > touchSlop) miniMoved = true;
                break;
            case MotionEvent.ACTION_UP:
                // A tap, or a swipe up, opens the player again.
                if ((!miniMoved || ev.getY() < miniDownY - touchSlop) && listener != null) listener.onMiniTap();
                break;
            default:
                break;
        }
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent ev) {
        if (listener == null) return false;
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                RectF area = listener.videoArea();
                tracking = area != null && area.contains(ev.getX(), ev.getY());
                dragging = false;
                downX = ev.getX();
                downY = ev.getY();
                if (tracking) {
                    if (velocity != null) velocity.recycle();
                    velocity = VelocityTracker.obtain();
                    velocity.addMovement(ev);
                }
                return false;
            }
            case MotionEvent.ACTION_MOVE: {
                if (!tracking) return false;
                if (velocity != null) velocity.addMovement(ev);
                float dx = ev.getX() - downX, dy = ev.getY() - downY;
                // A clear downward drag on the video (not a tap, seek or sideways swipe).
                if (dy > touchSlop * 2 && dy > Math.abs(dx) * 1.6f) {
                    dragging = true;
                    downY = ev.getY() - touchSlop; // start smoothly from here
                    listener.onDragStart();
                    return true;
                }
                if (Math.abs(dx) > touchSlop * 2 || dy < -touchSlop * 2) tracking = false;
                return false;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                tracking = false;
                return false;
            default:
                return false;
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent ev) {
        if (!dragging || listener == null) return super.onTouchEvent(ev);
        if (velocity != null) velocity.addMovement(ev);
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_MOVE:
                listener.onDrag(Math.max(0, ev.getY() - downY));
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                float vy = 0;
                if (velocity != null) {
                    velocity.computeCurrentVelocity(1000);
                    vy = velocity.getYVelocity();
                    velocity.recycle();
                    velocity = null;
                }
                dragging = false;
                tracking = false;
                listener.onDragEnd(Math.max(0, ev.getY() - downY), vy);
                return true;
            }
            default:
                return true;
        }
    }
}
