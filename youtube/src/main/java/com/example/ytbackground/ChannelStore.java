package com.example.ytbackground;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** The list of allowed channels, saved on the phone. Safe to call from any thread. */
final class ChannelStore {

    private static final String PREFS = "channels";
    private static final String KEY = "list";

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

    /** @return false if the channel was already in the list. */
    static synchronized boolean add(Context context, Channel channel) {
        List<Channel> list = new ArrayList<>(getAll(context));
        for (Channel c : list) {
            if (c.id.equals(channel.id)) return false;
        }
        list.add(channel);
        save(context, list);
        return true;
    }

    static synchronized void remove(Context context, String channelId) {
        List<Channel> list = new ArrayList<>(getAll(context));
        for (int i = list.size() - 1; i >= 0; i--) {
            if (list.get(i).id.equals(channelId)) list.remove(i);
        }
        save(context, list);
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
