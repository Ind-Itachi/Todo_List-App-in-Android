package com.example.ytbackground;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.widget.ImageView;

import androidx.core.graphics.drawable.RoundedBitmapDrawable;
import androidx.core.graphics.drawable.RoundedBitmapDrawableFactory;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Loads images (channel logos, video thumbnails) into ImageViews, with memory + disk cache. */
final class ImageLoader {

    private static final int MAX_SIDE_PX = 480;
    private static final ExecutorService POOL = Executors.newFixedThreadPool(3);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final LruCache<String, Bitmap> MEMORY = new LruCache<String, Bitmap>(12 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, Bitmap value) {
            return value.getByteCount();
        }
    };

    private ImageLoader() {
    }

    static void load(ImageView view, String url, boolean circular) {
        view.setTag(R.id.image_url, url);
        if (url == null || url.isEmpty()) {
            view.setImageDrawable(null);
            return;
        }
        Bitmap cached = MEMORY.get(url);
        if (cached != null) {
            show(view, cached, circular);
            return;
        }
        view.setImageDrawable(null);
        final Context app = view.getContext().getApplicationContext();
        POOL.execute(() -> {
            Bitmap bmp = get(app, url);
            if (bmp == null) return;
            MEMORY.put(url, bmp);
            MAIN.post(() -> {
                if (url.equals(view.getTag(R.id.image_url))) show(view, bmp, circular);
            });
        });
    }

    private static void show(ImageView view, Bitmap bmp, boolean circular) {
        if (circular) {
            RoundedBitmapDrawable d = RoundedBitmapDrawableFactory.create(view.getResources(), bmp);
            d.setCircular(true);
            view.setImageDrawable(d);
        } else {
            view.setImageBitmap(bmp);
        }
    }

    private static Bitmap get(Context context, String url) {
        File file = new File(context.getCacheDir(),
                "img_" + Integer.toHexString(url.hashCode()) + "_" + url.length());
        try {
            byte[] bytes;
            if (file.exists()) {
                try (InputStream in = new FileInputStream(file)) {
                    bytes = readAll(in);
                }
            } else {
                bytes = download(url);
                if (bytes == null) return null;
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(bytes);
                }
            }
            return decode(bytes);
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] download(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(15000);
        try (InputStream in = conn.getInputStream()) {
            return readAll(in);
        } finally {
            conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        int n;
        while ((n = in.read(b)) != -1) buf.write(b, 0, n);
        return buf.toByteArray();
    }

    private static Bitmap decode(byte[] bytes) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE_PX) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    }
}
