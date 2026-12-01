package com.example.ytbackground;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import org.json.JSONException;
import org.json.JSONObject;

/** A YouTube channel the user has allowed. */
final class Channel {
    /** Channel ID, e.g. "UCxxxxxxxxxxxxxxxxxxxxxx". */
    @NonNull final String id;
    @NonNull final String name;
    @NonNull final String avatarUrl;
    /** "@handle" if known, otherwise "". */
    @NonNull final String handle;
    /** Extra line shown in search results (subscribers / video count); not saved. */
    @NonNull final String subtitle;

    Channel(@NonNull String id, @Nullable String name, @Nullable String avatarUrl,
            @Nullable String handle, @Nullable String subtitle) {
        this.id = id;
        this.name = name == null || name.isEmpty() ? id : name;
        this.avatarUrl = avatarUrl == null ? "" : avatarUrl;
        this.handle = handle == null ? "" : handle;
        this.subtitle = subtitle == null ? "" : subtitle;
    }

    JSONObject toJson() throws JSONException {
        return new JSONObject()
                .put("id", id)
                .put("name", name)
                .put("avatar", avatarUrl)
                .put("handle", handle);
    }

    @Nullable
    static Channel fromJson(JSONObject o) {
        String id = o.optString("id", "");
        if (id.isEmpty()) return null;
        return new Channel(id, o.optString("name"), o.optString("avatar"), o.optString("handle"), null);
    }

    /** Mobile YouTube page listing this channel's videos. */
    String videosUrl() {
        return "https://m.youtube.com/channel/" + id + "/videos";
    }
}
