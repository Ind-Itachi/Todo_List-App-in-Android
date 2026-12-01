package com.example.ytbackground;

import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads public YouTube pages to look up channels and search inside a channel.
 * All methods do network I/O: call them from a background thread.
 */
final class YouTubeScraper {

    /** A video found by {@link #searchInChannel}. */
    static final class Video {
        @NonNull final String videoId;
        @NonNull final String title;
        @NonNull final String channelName;
        @NonNull final String info; // e.g. "12:34 · 2 weeks ago"

        Video(@NonNull String videoId, @NonNull String title, @NonNull String channelName, @NonNull String info) {
            this.videoId = videoId;
            this.title = title;
            this.channelName = channelName;
            this.info = info;
        }

        String watchUrl() {
            return "https://m.youtube.com/watch?v=" + videoId;
        }

        String thumbnailUrl() {
            return "https://i.ytimg.com/vi/" + videoId + "/mqdefault.jpg";
        }
    }

    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/131.0.0.0 Safari/537.36";
    // Skips the cookie-consent page shown in some countries.
    private static final String CONSENT_COOKIE = "CONSENT=YES+cb.20210328-17-p0.en+FX+700; SOCS=CAI";

    private static final Pattern CHANNEL_ID = Pattern.compile("^UC[\\w-]{22}$");
    private static final Pattern EXTERNAL_ID = Pattern.compile("\"externalId\":\"(UC[\\w-]{22})\"");
    private static final Pattern IDENTIFIER_META =
            Pattern.compile("<meta itemprop=\"(?:identifier|channelId)\" content=\"(UC[\\w-]{22})\"");
    private static final Pattern CANONICAL_CHANNEL =
            Pattern.compile("<link rel=\"canonical\" href=\"https://www\\.youtube\\.com/channel/(UC[\\w-]{22})\"");
    private static final Pattern ANY_CHANNEL_ID = Pattern.compile("\"channelId\":\"(UC[\\w-]{22})\"");
    private static final Pattern OG_TITLE = Pattern.compile("<meta property=\"og:title\" content=\"([^\"]*)\"");
    private static final Pattern OG_IMAGE = Pattern.compile("<meta property=\"og:image\" content=\"([^\"]*)\"");
    private static final Pattern VANITY =
            Pattern.compile("\"vanityChannelUrl\":\"https?://www\\.youtube\\.com/(@[^\"]+)\"");
    private static final Pattern INITIAL_DATA = Pattern.compile("ytInitialData\"?\\]?\\s*=\\s*\\{");
    private static final Pattern AVATAR_SIZE = Pattern.compile("=s\\d+-");

    private YouTubeScraper() {
    }

    // ------------------------------------------------------------------ input parsing

    /**
     * Turns what the user typed into a YouTube page URL, or null if it looks like
     * a plain name that should be searched for instead.
     */
    @Nullable
    static String toPageUrl(String input) {
        String s = input.trim();
        if (s.isEmpty()) return null;
        if (CHANNEL_ID.matcher(s).matches()) return "https://www.youtube.com/channel/" + s;
        if (s.startsWith("@") && !s.contains(" ")) return "https://www.youtube.com/" + s;

        Matcher m = Pattern.compile("(https?://\\S+|(?:www\\.|m\\.)?(?:youtube\\.com|youtu\\.be)/\\S*)",
                Pattern.CASE_INSENSITIVE).matcher(s);
        if (!m.find()) return null;
        String url = m.group(1);
        if (!url.toLowerCase(Locale.ROOT).startsWith("http")) url = "https://" + url;
        Uri uri = Uri.parse(url);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (host.equals("youtu.be")) {
            return "https://www.youtube.com/watch?v=" + uri.getLastPathSegment();
        }
        if (!host.equals("youtube.com") && !host.endsWith(".youtube.com")) return null;
        // Use the desktop site: it has the richest page data.
        return url.replaceFirst("(?i)://(m\\.|music\\.)?(www\\.)?youtube\\.com", "://www.youtube.com");
    }

    private static boolean isVideoUrl(String url) {
        return url.contains("/watch") || url.contains("/shorts/") || url.contains("/live/")
                || url.contains("/embed/");
    }

    // ------------------------------------------------------------------ channel lookup

    /** Looks up a channel from a channel link, @handle, channel ID or any video link. */
    @Nullable
    static Channel resolveChannel(String input) throws IOException {
        String url = toPageUrl(input);
        if (url == null) return null;
        if (isVideoUrl(url)) {
            String html = fetch(url);
            String id = first(html, ANY_CHANNEL_ID);
            if (id == null) return null;
            url = "https://www.youtube.com/channel/" + id;
        }
        return parseChannelPage(fetch(url));
    }

    /** Looks up a channel from its ID (used by "Add this channel" on the block screen). */
    @Nullable
    static Channel channelById(String channelId) throws IOException {
        if (!CHANNEL_ID.matcher(channelId).matches()) return null;
        return parseChannelPage(fetch("https://www.youtube.com/channel/" + channelId));
    }

    @Nullable
    static Channel parseChannelPage(String html) {
        String id = first(html, EXTERNAL_ID, IDENTIFIER_META, CANONICAL_CHANNEL);
        if (id == null) return null;
        String name = unescape(first(html, OG_TITLE));
        String avatar = unescape(first(html, OG_IMAGE));
        String handle = first(html, VANITY);
        if (name == null || avatar == null) {
            try {
                JSONObject data = extractInitialData(html);
                JSONObject md = data == null ? null
                        : data.optJSONObject("metadata") == null ? null
                        : data.optJSONObject("metadata").optJSONObject("channelMetadataRenderer");
                if (md != null) {
                    if (name == null) name = md.optString("title", null);
                    if (avatar == null) avatar = lastThumbnail(md.optJSONObject("avatar"));
                }
            } catch (JSONException ignored) {
            }
        }
        return new Channel(id, name, smallAvatar(avatar), handle, null);
    }

    /** Searches YouTube for channels by name. */
    @NonNull
    static List<Channel> searchChannels(String query) throws IOException {
        // sp=EgIQAg%3D%3D = "Type: Channel" filter.
        return parseChannelSearch(fetch("https://www.youtube.com/results?search_query=" + encode(query)
                + "&sp=EgIQAg%253D%253D"));
    }

    @NonNull
    static List<Channel> parseChannelSearch(String html) {
        List<Channel> out = new ArrayList<>();
        try {
            JSONObject data = extractInitialData(html);
            if (data == null) return out;
            List<JSONObject> renderers = new ArrayList<>();
            findAll(data, "channelRenderer", renderers, 0);
            Map<String, Channel> unique = new LinkedHashMap<>();
            for (JSONObject r : renderers) {
                String id = r.optString("channelId", "");
                if (!CHANNEL_ID.matcher(id).matches() || unique.containsKey(id)) continue;
                String name = text(r.optJSONObject("title"));
                String avatar = lastThumbnail(r.optJSONObject("thumbnail"));
                String sub = text(r.optJSONObject("subscriberCountText"));
                String handle = sub.startsWith("@") ? sub : "";
                String videos = text(r.optJSONObject("videoCountText"));
                String subtitle = join(" · ", sub, videos);
                unique.put(id, new Channel(id, name, smallAvatar(avatar), handle, subtitle));
                if (unique.size() >= 12) break;
            }
            out.addAll(unique.values());
        } catch (JSONException ignored) {
        }
        return out;
    }

    // ------------------------------------------------------------------ search in a channel

    /** Searches one channel's videos, using the channel's own search page. */
    @NonNull
    static List<Video> searchInChannel(Channel channel, String query) throws IOException {
        return parseVideos(fetch("https://www.youtube.com/channel/" + channel.id + "/search?query=" + encode(query)),
                channel);
    }

    @NonNull
    static List<Video> parseVideos(String html, Channel channel) {
        List<Video> out = new ArrayList<>();
        try {
            JSONObject data = extractInitialData(html);
            if (data == null) return out;
            Map<String, Video> unique = new LinkedHashMap<>();

            List<JSONObject> classic = new ArrayList<>();
            findAll(data, "videoRenderer", classic, 0);
            for (JSONObject r : classic) {
                String id = r.optString("videoId", "");
                if (id.isEmpty() || unique.containsKey(id)) continue;
                String title = text(r.optJSONObject("title"));
                String info = join(" · ", text(r.optJSONObject("lengthText")),
                        text(r.optJSONObject("publishedTimeText")));
                unique.put(id, new Video(id, title, channel.name, info));
            }

            // Newer page format.
            List<JSONObject> lockups = new ArrayList<>();
            findAll(data, "lockupViewModel", lockups, 0);
            for (JSONObject r : lockups) {
                String id = r.optString("contentId", "");
                if (id.isEmpty() || unique.containsKey(id)
                        || !"LOCKUP_CONTENT_TYPE_VIDEO".equals(r.optString("contentType", "LOCKUP_CONTENT_TYPE_VIDEO"))) {
                    continue;
                }
                JSONObject meta = r.optJSONObject("metadata");
                JSONObject lmv = meta == null ? null : meta.optJSONObject("lockupMetadataViewModel");
                JSONObject t = lmv == null ? null : lmv.optJSONObject("title");
                String title = t == null ? "" : t.optString("content", "");
                if (title.isEmpty()) continue;
                unique.put(id, new Video(id, title, channel.name, ""));
            }

            for (Video v : unique.values()) {
                out.add(v);
                if (out.size() >= 25) break;
            }
        } catch (JSONException ignored) {
        }
        return out;
    }

    // ------------------------------------------------------------------ helpers

    static String fetch(String url) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(20000);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
        conn.setRequestProperty("Cookie", CONSENT_COOKIE);
        try {
            int code = conn.getResponseCode();
            if (code >= 400) throw new IOException("HTTP " + code + " for " + url);
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[16384];
                int n;
                while ((n = in.read(b)) != -1) {
                    buf.write(b, 0, n);
                    if (buf.size() > 8 * 1024 * 1024) break;
                }
                return buf.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            conn.disconnect();
        }
    }

    /** Extracts the big "ytInitialData = {...}" JSON object embedded in a YouTube page. */
    @Nullable
    static JSONObject extractInitialData(String html) throws JSONException {
        Matcher m = INITIAL_DATA.matcher(html);
        if (!m.find()) return null;
        int start = m.end() - 1;
        int end = matchingBrace(html, start);
        if (end < 0) return null;
        return new JSONObject(html.substring(start, end + 1));
    }

    /** Index of the brace closing the one at {@code start}, skipping braces inside strings. */
    static int matchingBrace(String s, int start) {
        int depth = 0;
        boolean inString = false;
        for (int i = start; i < s.length(); i++) {
            char c = s.charAt(i);
            if (inString) {
                if (c == '\\') i++;
                else if (c == '"') inString = false;
            } else if (c == '"') {
                inString = true;
            } else if (c == '{') {
                depth++;
            } else if (c == '}') {
                depth--;
                if (depth == 0) return i;
            }
        }
        return -1;
    }

    /** Collects every object stored under {@code key}, anywhere in the tree. */
    static void findAll(Object node, String key, List<JSONObject> out, int depth) {
        if (depth > 120) return;
        if (node instanceof JSONObject) {
            JSONObject o = (JSONObject) node;
            JSONArray names = o.names();
            if (names == null) return;
            for (int i = 0; i < names.length(); i++) {
                String k = names.optString(i);
                Object v = o.opt(k);
                if (k.equals(key) && v instanceof JSONObject) out.add((JSONObject) v);
                else findAll(v, key, out, depth + 1);
            }
        } else if (node instanceof JSONArray) {
            JSONArray a = (JSONArray) node;
            for (int i = 0; i < a.length(); i++) findAll(a.opt(i), key, out, depth + 1);
        }
    }

    /** Text of a YouTube text object: {"simpleText": "..."} or {"runs": [{"text": "..."}]}. */
    @NonNull
    static String text(@Nullable JSONObject t) {
        if (t == null) return "";
        String simple = t.optString("simpleText", "");
        if (!simple.isEmpty()) return simple;
        JSONArray runs = t.optJSONArray("runs");
        if (runs == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < runs.length(); i++) {
            JSONObject r = runs.optJSONObject(i);
            if (r != null) sb.append(r.optString("text", ""));
        }
        return sb.toString();
    }

    @Nullable
    private static String lastThumbnail(@Nullable JSONObject thumbnailHolder) {
        if (thumbnailHolder == null) return null;
        JSONArray thumbs = thumbnailHolder.optJSONArray("thumbnails");
        if (thumbs == null || thumbs.length() == 0) return null;
        JSONObject last = thumbs.optJSONObject(thumbs.length() - 1);
        String url = last == null ? null : last.optString("url", null);
        if (url != null && url.startsWith("//")) url = "https:" + url;
        return url;
    }

    /** Asks for a 240px avatar instead of the 900px one. */
    @Nullable
    private static String smallAvatar(@Nullable String url) {
        if (url == null) return null;
        Matcher m = AVATAR_SIZE.matcher(url);
        return m.find() ? m.replaceFirst("=s240-") : url;
    }

    @Nullable
    private static String first(String html, Pattern... patterns) {
        for (Pattern p : patterns) {
            Matcher m = p.matcher(html);
            if (m.find()) return m.group(1);
        }
        return null;
    }

    private static final Pattern ENTITY = Pattern.compile("&(#x[0-9a-fA-F]+|#\\d+|amp|quot|apos|lt|gt|nbsp);");

    /** Decodes the HTML entities used in meta tags (&amp;amp; &amp;#39; ...). */
    @Nullable
    static String unescape(@Nullable String s) {
        if (s == null || s.indexOf('&') < 0) return s;
        Matcher m = ENTITY.matcher(s);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String e = m.group(1);
            String r;
            switch (e) {
                case "amp": r = "&"; break;
                case "quot": r = "\""; break;
                case "apos": r = "'"; break;
                case "lt": r = "<"; break;
                case "gt": r = ">"; break;
                case "nbsp": r = " "; break;
                default:
                    try {
                        int cp = e.startsWith("#x") ? Integer.parseInt(e.substring(2), 16)
                                : Integer.parseInt(e.substring(1));
                        r = new String(Character.toChars(cp));
                    } catch (IllegalArgumentException ex) {
                        r = m.group(0);
                    }
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(r));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static String join(String sep, String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p == null || p.isEmpty()) continue;
            if (sb.length() > 0) sb.append(sep);
            sb.append(p);
        }
        return sb.toString();
    }

    private static String encode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (java.io.UnsupportedEncodingException e) {
            return s;
        }
    }
}
