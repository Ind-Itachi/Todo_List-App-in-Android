package com.example.ytbackground;

/**
 * Geometry of the player shrinking into the mini player (no Android views, so it
 * can be tested on its own).
 *
 * The page is scaled and moved so the video goes from its place on the page
 * ({@code from}) to the mini player's video slot ({@code to}); everything outside
 * a clip rectangle that closes in on the video is hidden.
 */
final class MiniGeometry {

    /** Scale of the page, its translation, and the visible clip rectangle (left, top, right, bottom). */
    final float scale, translateX, translateY;
    final int clipLeft, clipTop, clipRight, clipBottom;

    private MiniGeometry(float scale, float tx, float ty, int l, int t, int r, int b) {
        this.scale = scale;
        this.translateX = tx;
        this.translateY = ty;
        this.clipLeft = l;
        this.clipTop = t;
        this.clipRight = r;
        this.clipBottom = b;
    }

    private static float lerp(float a, float b, float t) {
        return a + (b - a) * t;
    }

    /**
     * @param from video on the page: left, top, width, height (pixels)
     * @param to   mini player video slot: left, top, width, height (pixels)
     * @param p    0 = full size … 1 = mini player
     * @param w    width of the whole area
     * @param h    height of the whole area
     */
    static MiniGeometry at(float[] from, float[] to, float p, int w, int h) {
        p = Math.max(0f, Math.min(1f, p));
        float left = lerp(from[0], to[0], p), top = lerp(from[1], to[1], p);
        float width = lerp(from[2], to[2], p);
        float scale = width / from[2];
        float tx = left - scale * from[0];
        float ty = top - scale * from[1];
        float boxH = Math.min(from[3] * scale, lerp(from[3], to[3], p));
        return new MiniGeometry(scale, tx, ty,
                Math.round(lerp(0, left, p)), Math.round(lerp(0, top, p)),
                Math.round(lerp(w, left + width, p)), Math.round(lerp(h, top + boxH, p)));
    }
}
