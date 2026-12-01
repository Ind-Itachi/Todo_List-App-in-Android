package com.example.ytbackground;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The allowed channels (the user's YouTube subscriptions), saved on the phone.
 * Safe to call from any thread.
 */
final class ChannelStore {

    private static final String PREFS = "channels";
    private static final String KEY = "list";
    private static final String KEY_LAST_SYNC = "last_sync";

    private static List<Channel> cache;

    private ChannelStore() {
    }

    @NonNull
    static synchronized List<Channel> getAll(Context context) {
        if (cache == null) {
            List<Channel> list = new ArrayList<>();
            String json = prefs(context).getString(KEY, "[]");
            try {
                JSONArray arr = new JSONArray(json);
                for (int i = 0; i < arr.length(); i++) {
                    Channel c = Channel.fromJson(arr.getJSONObject(i));
                    if (c != null) list.add(c);
                }
            } catch (JSONException ignored) {
            }
            cache = list;
        }
        return Collections.unmodifiableList(new ArrayList<>(cache));
    }

    /** Replaces the whole list (after reading the user's subscriptions), sorted by name. */
    static synchronized void setAll(Context context, List<Channel> channels) {
        // Keep logos we already know if the new data has none.
        Map<String, Channel> old = new HashMap<>();
        for (Channel c : getAll(context)) old.put(c.id, c);
        Map<String, Channel> unique = new LinkedHashMap<>();
        for (Channel c : channels) {
            Channel prev = old.get(c.id);
            if (c.avatarUrl.isEmpty() && prev != null && !prev.avatarUrl.isEmpty()) {
                c = new Channel(c.id, c.name, prev.avatarUrl, c.handle, null);
            }
            unique.put(c.id, c);
        }
        List<Channel> list = new ArrayList<>(unique.values());
        Collections.sort(list, (a, b) -> a.name.compareToIgnoreCase(b.name));
        save(context, list);
        prefs(context).edit().putLong(KEY_LAST_SYNC, System.currentTimeMillis()).apply();
    }

    /** Updates one channel's details (e.g. its logo, looked up later). */
    static synchronized void update(Context context, Channel channel) {
        List<Channel> list = new ArrayList<>(getAll(context));
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).id.equals(channel.id)) {
                list.set(i, channel);
                save(context, list);
                return;
            }
        }
    }

    static synchronized void clear(Context context) {
        save(context, new ArrayList<>());
        prefs(context).edit().remove(KEY_LAST_SYNC).apply();
    }

    /** When the subscriptions were last read, or 0 if never. */
    static long lastSync(Context context) {
        return prefs(context).getLong(KEY_LAST_SYNC, 0);
    }

    static synchronized boolean contains(Context context, String channelId) {
        for (Channel c : getAll(context)) {
            if (c.id.equals(channelId)) return true;
        }
        return false;
    }

    /** JSON array of allowed channel IDs, for the page script. */
    static synchronized String allowedIdsJson(Context context) {
        JSONArray arr = new JSONArray();
        for (Channel c : getAll(context)) arr.put(c.id);
        return arr.toString();
    }

    private static void save(Context context, List<Channel> list) {
        JSONArray arr = new JSONArray();
        for (Channel c : list) {
            try {
                arr.put(c.toJson());
            } catch (JSONException ignored) {
            }
        }
        prefs(context).edit().putString(KEY, arr.toString()).apply();
        cache = list;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
