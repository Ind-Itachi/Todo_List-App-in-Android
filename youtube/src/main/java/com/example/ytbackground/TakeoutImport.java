package com.example.ytbackground;

import androidx.annotation.NonNull;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Reads the "subscriptions.csv" file from Google Takeout (YouTube → subscriptions).
 * Format: header line, then "Channel Id,Channel Url,Channel Title" rows.
 */
final class TakeoutImport {

    private static final Pattern CHANNEL_ID = Pattern.compile("^UC[\\w-]{22}$");

    private TakeoutImport() {
    }

    @NonNull
    static List<Channel> parse(String csv) {
        Map<String, Channel> out = new LinkedHashMap<>();
        if (csv.startsWith("﻿")) csv = csv.substring(1);
        for (String line : csv.split("\r?\n")) {
            List<String> cols = splitCsvLine(line);
            if (cols.size() < 1) continue;
            String id = cols.get(0).trim();
            if (!CHANNEL_ID.matcher(id).matches()) continue; // header or junk
            String title = cols.size() >= 3 ? cols.get(2).trim() : "";
            out.put(id, new Channel(id, title, null, null, null));
        }
        return new ArrayList<>(out.values());
    }

    /** Splits one CSV line, honouring "quoted, fields" and "" escapes. */
    static List<String> splitCsvLine(String line) {
        List<String> cols = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (quoted) {
                if (c == '"') {
                    if (i + 1 < line.length() && line.charAt(i + 1) == '"') {
                        cur.append('"');
                        i++;
                    } else {
                        quoted = false;
                    }
                } else {
                    cur.append(c);
                }
            } else if (c == '"') {
                quoted = true;
            } else if (c == ',') {
                cols.add(cur.toString());
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        cols.add(cur.toString());
        return cols;
    }
}
