package com.example.ytbackground;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.ArrayAdapter;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** The app's home screen: the grid of allowed channels, search, add / remove channels. */
final class HomeScreen {

    interface Host {
        /** Show a YouTube page (channel or video) in the player. */
        void openUrl(String url);

        /** Go back to the video that is loaded in the player. */
        void showPlayer();

        void togglePlayback();
    }

    private final Activity activity;
    private final Host host;
    private final ExecutorService io = Executors.newFixedThreadPool(4);
    private final Handler main = new Handler(Looper.getMainLooper());

    private final View pane;
    private final EditText searchBox;
    private final TextView hint;
    private final GridView grid;
    private final View resultsPane;
    private final TextView resultsTitle;
    private final ListView resultsList;
    private final ProgressBar resultsProgress;
    private final TextView resultsEmpty;
    private final View nowPlaying;
    private final TextView nowPlayingTitle;
    private final ImageButton nowPlayingToggle;

    private final ChannelGridAdapter gridAdapter = new ChannelGridAdapter();
    private final VideoListAdapter resultsAdapter;
    private List<Channel> channels = new ArrayList<>();
    private int searchGeneration;

    HomeScreen(Activity activity, View root, Host host) {
        this.activity = activity;
        this.host = host;
        pane = root.findViewById(R.id.homePane);
        searchBox = root.findViewById(R.id.searchBox);
        hint = root.findViewById(R.id.homeHint);
        grid = root.findViewById(R.id.channelGrid);
        resultsPane = root.findViewById(R.id.resultsPane);
        resultsTitle = root.findViewById(R.id.resultsTitle);
        resultsList = root.findViewById(R.id.resultsList);
        resultsProgress = root.findViewById(R.id.resultsProgress);
        resultsEmpty = root.findViewById(R.id.resultsEmpty);
        nowPlaying = root.findViewById(R.id.nowPlaying);
        nowPlayingTitle = root.findViewById(R.id.nowPlayingTitle);
        nowPlayingToggle = root.findViewById(R.id.nowPlayingToggle);
        resultsAdapter = new VideoListAdapter(activity);

        grid.setAdapter(gridAdapter);
        grid.setOnItemClickListener((parent, view, position, id) -> {
            if (position >= channels.size()) {
                showAddDialog();
            } else {
                host.openUrl(channels.get(position).videosUrl());
            }
        });
        grid.setOnItemLongClickListener((parent, view, position, id) -> {
            if (position >= channels.size()) return false;
            confirmRemove(channels.get(position));
            return true;
        });

        searchBox.setOnEditorActionListener((v, actionId, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                    && event.getAction() == KeyEvent.ACTION_DOWN;
            if (actionId == EditorInfo.IME_ACTION_SEARCH || enter) {
                search(searchBox.getText().toString());
                return true;
            }
            return false;
        });

        resultsList.setAdapter(resultsAdapter);
        resultsList.setOnItemClickListener((parent, view, position, id) ->
                host.openUrl(resultsAdapter.getItem(position).watchUrl()));
        root.findViewById(R.id.resultsBack).setOnClickListener(v -> closeResults());

        nowPlaying.setOnClickListener(v -> host.showPlayer());
        nowPlayingToggle.setOnClickListener(v -> host.togglePlayback());

        refresh();
    }

    // ------------------------------------------------------------------ visibility

    boolean isVisible() {
        return pane.getVisibility() == View.VISIBLE;
    }

    void show() {
        refresh();
        pane.setVisibility(View.VISIBLE);
    }

    void hide() {
        hideKeyboard();
        pane.setVisibility(View.GONE);
    }

    /** @return true if the back press was handled (search results closed). */
    boolean onBack() {
        if (resultsPane.getVisibility() == View.VISIBLE) {
            closeResults();
            return true;
        }
        return false;
    }

    void refresh() {
        channels = ChannelStore.getAll(activity);
        gridAdapter.notifyDataSetChanged();
        hint.setVisibility(channels.isEmpty() ? View.VISIBLE : View.GONE);
    }

    void setNowPlaying(String title, boolean playing) {
        if (title == null || title.isEmpty()) {
            nowPlaying.setVisibility(View.GONE);
            return;
        }
        nowPlaying.setVisibility(View.VISIBLE);
        nowPlayingTitle.setText(title);
        nowPlayingToggle.setImageResource(playing ? R.drawable.ic_pause : R.drawable.ic_play);
        nowPlayingToggle.setContentDescription(activity.getString(
                playing ? R.string.action_pause : R.string.action_play));
    }

    void destroy() {
        io.shutdownNow();
    }

    // ------------------------------------------------------------------ add / remove

    private void showAddDialog() {
        EditText input = new EditText(activity);
        input.setHint(R.string.add_channel_input_hint);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        FrameLayout box = new FrameLayout(activity);
        int pad = dp(20);
        box.setPadding(pad, dp(8), pad, 0);
        box.addView(input);

        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.add_channel)
                .setMessage(R.string.add_channel_help)
                .setView(box)
                .setPositiveButton(R.string.add, (d, w) -> lookUp(input.getText().toString()))
                .setNegativeButton(android.R.string.cancel, null)
                .create();
        dialog.setOnShowListener(d -> {
            input.requestFocus();
            InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
            input.postDelayed(() -> imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT), 150);
        });
        dialog.show();
    }

    private void lookUp(String text) {
        String query = text.trim();
        if (query.isEmpty()) return;
        AlertDialog progress = progressDialog(R.string.looking_up);
        io.execute(() -> {
            try {
                if (YouTubeScraper.toPageUrl(query) != null) {
                    Channel c = YouTubeScraper.resolveChannel(query);
                    main.post(() -> {
                        progress.dismiss();
                        if (c == null) toast(R.string.channel_not_found);
                        else addChannel(c);
                    });
                } else {
                    List<Channel> found = YouTubeScraper.searchChannels(query);
                    main.post(() -> {
                        progress.dismiss();
                        if (found.isEmpty()) toast(R.string.channel_not_found);
                        else chooseChannel(found);
                    });
                }
            } catch (IOException e) {
                main.post(() -> {
                    progress.dismiss();
                    toast(R.string.network_error);
                });
            }
        });
    }

    /** Adds a channel by ID (from the "Add this channel" button on the block screen). */
    void addChannelById(String channelId, Runnable onAdded) {
        if (ChannelStore.contains(activity, channelId)) {
            onAdded.run();
            return;
        }
        io.execute(() -> {
            Channel c;
            try {
                c = YouTubeScraper.channelById(channelId);
            } catch (IOException e) {
                c = null;
            }
            // Even if the page can't be read, the ID alone is enough to allow the channel.
            final Channel channel = c != null ? c : new Channel(channelId, null, null, null, null);
            main.post(() -> {
                addChannel(channel);
                onAdded.run();
            });
        });
    }

    private void chooseChannel(List<Channel> found) {
        ArrayAdapter<Channel> adapter = new ArrayAdapter<Channel>(activity, R.layout.item_channel_choice, found) {
            @NonNull
            @Override
            public View getView(int position, View convertView, @NonNull ViewGroup parent) {
                View v = convertView != null ? convertView
                        : LayoutInflater.from(getContext()).inflate(R.layout.item_channel_choice, parent, false);
                Channel c = getItem(position);
                ((TextView) v.findViewById(R.id.name)).setText(c.name);
                TextView sub = v.findViewById(R.id.subtitle);
                sub.setText(c.subtitle);
                sub.setVisibility(c.subtitle.isEmpty() ? View.GONE : View.VISIBLE);
                ImageLoader.load(v.findViewById(R.id.avatar), c.avatarUrl, true);
                return v;
            }
        };
        new AlertDialog.Builder(activity)
                .setTitle(R.string.choose_channel)
                .setAdapter(adapter, (d, which) -> addChannel(found.get(which)))
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    private void addChannel(Channel c) {
        if (ChannelStore.add(activity, c)) {
            toast(activity.getString(R.string.channel_added, c.name));
        } else {
            toast(activity.getString(R.string.channel_already_added, c.name));
        }
        refresh();
    }

    private void confirmRemove(Channel c) {
        new AlertDialog.Builder(activity)
                .setTitle(activity.getString(R.string.remove_channel_title, c.name))
                .setMessage(R.string.remove_channel_message)
                .setPositiveButton(R.string.remove, (d, w) -> {
                    ChannelStore.remove(activity, c.id);
                    toast(activity.getString(R.string.channel_removed, c.name));
                    refresh();
                })
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    // ------------------------------------------------------------------ search

    /** Searches every allowed channel for {@code text} and lists the videos found. */
    void search(String text) {
        String query = text.trim();
        if (query.isEmpty()) return;
        hideKeyboard();
        searchBox.setText(query);
        searchBox.setSelection(query.length());

        resultsPane.setVisibility(View.VISIBLE);
        resultsTitle.setText(activity.getString(R.string.search_results_title, query));
        resultsAdapter.clear();
        resultsEmpty.setVisibility(View.GONE);

        List<Channel> chs = ChannelStore.getAll(activity);
        if (chs.isEmpty()) {
            resultsProgress.setVisibility(View.GONE);
            showEmpty(activity.getString(R.string.search_need_channels));
            return;
        }
        resultsProgress.setVisibility(View.VISIBLE);

        final int generation = ++searchGeneration;
        final List<List<YouTubeScraper.Video>> perChannel =
                new ArrayList<>(Collections.nCopies(chs.size(), Collections.emptyList()));
        final AtomicInteger remaining = new AtomicInteger(chs.size());
        final AtomicBoolean failed = new AtomicBoolean(false);
        for (int i = 0; i < chs.size(); i++) {
            final int index = i;
            final Channel channel = chs.get(i);
            io.execute(() -> {
                List<YouTubeScraper.Video> videos;
                try {
                    videos = YouTubeScraper.searchInChannel(channel, query);
                } catch (IOException e) {
                    videos = Collections.emptyList();
                    failed.set(true);
                }
                synchronized (perChannel) {
                    perChannel.set(index, videos);
                }
                if (remaining.decrementAndGet() == 0) {
                    List<YouTubeScraper.Video> merged;
                    synchronized (perChannel) {
                        merged = interleave(perChannel);
                    }
                    main.post(() -> showResults(generation, query, merged, failed.get()));
                }
            });
        }
    }

    /** Mixes results so every channel's best matches come first. */
    private static List<YouTubeScraper.Video> interleave(List<List<YouTubeScraper.Video>> lists) {
        List<YouTubeScraper.Video> out = new ArrayList<>();
        for (int round = 0; ; round++) {
            boolean any = false;
            for (List<YouTubeScraper.Video> l : lists) {
                if (round < l.size()) {
                    out.add(l.get(round));
                    any = true;
                }
            }
            if (!any) return out;
        }
    }

    private void showResults(int generation, String query, List<YouTubeScraper.Video> videos, boolean failed) {
        if (generation != searchGeneration || resultsPane.getVisibility() != View.VISIBLE) return;
        resultsProgress.setVisibility(View.GONE);
        resultsAdapter.clear();
        resultsAdapter.addAll(videos);
        if (videos.isEmpty()) {
            showEmpty(activity.getString(failed ? R.string.network_error : R.string.search_no_results, query));
        } else if (failed) {
            toast(R.string.search_partial_error);
        }
    }

    private void showEmpty(String message) {
        resultsEmpty.setText(message);
        resultsEmpty.setVisibility(View.VISIBLE);
    }

    private void closeResults() {
        searchGeneration++;
        resultsPane.setVisibility(View.GONE);
        searchBox.setText("");
        hideKeyboard();
    }

    // ------------------------------------------------------------------ helpers

    private AlertDialog progressDialog(int messageRes) {
        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(dp(24), dp(20), dp(24), dp(20));
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        ProgressBar bar = new ProgressBar(activity);
        row.addView(bar, new LinearLayout.LayoutParams(dp(36), dp(36)));
        TextView text = new TextView(activity);
        text.setText(messageRes);
        text.setPadding(dp(20), 0, 0, 0);
        text.setTextSize(16);
        row.addView(text);
        AlertDialog d = new AlertDialog.Builder(activity).setView(row).setCancelable(false).create();
        d.show();
        return d;
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
        imm.hideSoftInputFromWindow(searchBox.getWindowToken(), 0);
        searchBox.clearFocus();
    }

    private void toast(int res) {
        Toast.makeText(activity, res, Toast.LENGTH_LONG).show();
    }

    private void toast(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_SHORT).show();
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    // ------------------------------------------------------------------ adapters

    private final class ChannelGridAdapter extends BaseAdapter {
        @Override
        public int getCount() {
            return channels.size() + 1; // + "Add channel" tile
        }

        @Override
        public Object getItem(int position) {
            return position < channels.size() ? channels.get(position) : null;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            View v = convertView != null ? convertView
                    : LayoutInflater.from(activity).inflate(R.layout.item_channel, parent, false);
            ImageView avatar = v.findViewById(R.id.avatar);
            TextView name = v.findViewById(R.id.name);
            if (position < channels.size()) {
                Channel c = channels.get(position);
                name.setText(c.name);
                avatar.setScaleType(ImageView.ScaleType.CENTER_CROP);
                ImageLoader.load(avatar, c.avatarUrl, true);
            } else {
                name.setText(R.string.add_channel);
                avatar.setTag(R.id.image_url, null);
                avatar.setScaleType(ImageView.ScaleType.CENTER);
                avatar.setImageResource(R.drawable.ic_add);
            }
            return v;
        }
    }

    private static final class VideoListAdapter extends ArrayAdapter<YouTubeScraper.Video> {
        VideoListAdapter(Context context) {
            super(context, R.layout.item_video);
        }

        @NonNull
        @Override
        public View getView(int position, View convertView, @NonNull ViewGroup parent) {
            View v = convertView != null ? convertView
                    : LayoutInflater.from(getContext()).inflate(R.layout.item_video, parent, false);
            YouTubeScraper.Video video = getItem(position);
            ((TextView) v.findViewById(R.id.title)).setText(video.title);
            String sub = video.info.isEmpty() ? video.channelName : video.channelName + " · " + video.info;
            ((TextView) v.findViewById(R.id.subtitle)).setText(sub);
            ImageLoader.load(v.findViewById(R.id.thumb), video.thumbnailUrl(), false);
            return v;
        }
    }
}
