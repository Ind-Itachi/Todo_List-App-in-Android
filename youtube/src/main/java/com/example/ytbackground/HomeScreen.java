package com.example.ytbackground;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.text.format.DateUtils;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.Menu;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.ArrayAdapter;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.GridView;
import android.widget.ImageButton;
import android.widget.ListView;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AlertDialog;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** The app's home screen: the user's subscribed channels, search, sign in / out. */
final class HomeScreen {

    interface Host {
        /** Show a YouTube page (channel or video) in the player. */
        void openUrl(String url);

        /** Go back to the video that is loaded in the player. */
        void showPlayer();

        void togglePlayback();

        boolean isSignedIn();

        void signIn();

        void signOut();

        /** Re-read the user's subscriptions from YouTube. */
        void syncSubscriptions();

        /** Let the user pick a Google Takeout subscriptions.csv file. */
        void importSubscriptionsFile();
    }

    private static final String LATEST_URL = "https://m.youtube.com/feed/subscriptions";

    private final Activity activity;
    private final Host host;
    private final ExecutorService io = Executors.newFixedThreadPool(4);
    private final Handler main = new Handler(Looper.getMainLooper());

    private final View pane;
    private final EditText searchBox;
    private final View latestButton;
    private final View statusRow;
    private final ProgressBar syncProgress;
    private final TextView statusText;
    private final View signInCard;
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
    private final Set<String> avatarLookups = new HashSet<>();
    private List<Channel> channels = new ArrayList<>();
    private int searchGeneration;
    private boolean syncing;
    @Nullable private String status;

    HomeScreen(Activity activity, View root, Host host) {
        this.activity = activity;
        this.host = host;
        pane = root.findViewById(R.id.homePane);
        searchBox = root.findViewById(R.id.searchBox);
        latestButton = root.findViewById(R.id.latestButton);
        statusRow = root.findViewById(R.id.statusRow);
        syncProgress = root.findViewById(R.id.syncProgress);
        statusText = root.findViewById(R.id.statusText);
        signInCard = root.findViewById(R.id.signInCard);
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
        grid.setOnItemClickListener((parent, view, position, id) ->
                host.openUrl(channels.get(position).videosUrl()));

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

        latestButton.setOnClickListener(v -> host.openUrl(LATEST_URL));
        root.findViewById(R.id.refreshButton).setOnClickListener(v -> {
            if (host.isSignedIn()) host.syncSubscriptions();
            else host.signIn();
        });
        root.findViewById(R.id.moreButton).setOnClickListener(this::showMenu);
        root.findViewById(R.id.signInButton).setOnClickListener(v -> host.signIn());
        root.findViewById(R.id.importLink).setOnClickListener(v -> showImportHelp());

        nowPlaying.setOnClickListener(v -> host.showPlayer());
        nowPlayingToggle.setOnClickListener(v -> host.togglePlayback());

        refresh();
    }

    // ------------------------------------------------------------------ visibility

    boolean isVisible() {
        return pane.getVisibility() == View.VISIBLE && pane.getAlpha() > 0.5f;
    }

    void show() {
        refresh();
        if (pane.getVisibility() == View.VISIBLE && pane.getAlpha() == 1f) return;
        pane.animate().cancel();
        pane.setVisibility(View.VISIBLE);
        pane.setAlpha(0f);
        pane.setScaleX(0.98f);
        pane.setScaleY(0.98f);
        pane.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(260)
                .setInterpolator(new DecelerateInterpolator());
        grid.scheduleLayoutAnimation();
    }

    void hide() {
        hideKeyboard();
        if (pane.getVisibility() != View.VISIBLE) return;
        pane.animate().cancel();
        pane.animate().alpha(0f).scaleX(1.02f).scaleY(1.02f).setDuration(200)
                .setInterpolator(new DecelerateInterpolator())
                .withEndAction(() -> pane.setVisibility(View.GONE));
    }

    /** @return true if the back press was handled (search results closed). */
    boolean onBack() {
        if (resultsPane.getVisibility() == View.VISIBLE) {
            closeResults();
            return true;
        }
        return false;
    }

    /** Re-reads the saved channel list and updates every part of the screen. */
    void refresh() {
        channels = ChannelStore.getAll(activity);
        gridAdapter.notifyDataSetChanged();
        boolean signedIn = host.isSignedIn();
        boolean hasChannels = !channels.isEmpty();

        signInCard.setVisibility(!hasChannels && !signedIn && !syncing ? View.VISIBLE : View.GONE);
        grid.setVisibility(hasChannels ? View.VISIBLE : View.GONE);
        searchBox.setVisibility(hasChannels ? View.VISIBLE : View.GONE);
        latestButton.setVisibility(hasChannels && signedIn ? View.VISIBLE : View.GONE);

        String text = status;
        if (text == null && hasChannels) {
            long last = ChannelStore.lastSync(activity);
            String when = last == 0 ? "" : DateUtils.getRelativeTimeSpanString(last,
                    System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString();
            text = signedIn
                    ? activity.getString(R.string.sync_done, channels.size(), when)
                    : activity.getString(R.string.sync_imported, channels.size());
        }
        statusText.setText(text == null ? "" : text);
        syncProgress.setVisibility(syncing ? View.VISIBLE : View.GONE);
        statusRow.setVisibility(syncing || (text != null && !text.isEmpty()) ? View.VISIBLE : View.GONE);

        fillMissingAvatars();
    }

    /** Shows "Reading your subscriptions…" while a sync runs. */
    void setSyncing(boolean value) {
        syncing = value;
        if (value) status = activity.getString(R.string.syncing);
        refresh();
    }

    /** A message under the search box, or null for the usual "N channels · updated …". */
    void setStatus(@Nullable String message) {
        status = message;
        refresh();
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

    // ------------------------------------------------------------------ menu / dialogs

    private void showMenu(View anchor) {
        PopupMenu menu = new PopupMenu(activity, anchor);
        Menu m = menu.getMenu();
        boolean signedIn = host.isSignedIn();
        m.add(0, 1, 0, R.string.refresh_subscriptions);
        m.add(0, 2, 0, R.string.import_subscriptions);
        m.add(0, 3, 0, signedIn ? R.string.sign_out : R.string.sign_in);
        menu.setOnMenuItemClickListener(item -> {
            switch (item.getItemId()) {
                case 1:
                    if (host.isSignedIn()) host.syncSubscriptions();
                    else host.signIn();
                    return true;
                case 2:
                    showImportHelp();
                    return true;
                case 3:
                    if (host.isSignedIn()) confirmSignOut();
                    else host.signIn();
                    return true;
                default:
                    return false;
            }
        });
        menu.show();
    }

    private void confirmSignOut() {
        new AlertDialog.Builder(activity)
                .setTitle(R.string.sign_out_title)
                .setMessage(R.string.sign_out_message)
                .setPositiveButton(R.string.sign_out, (d, w) -> host.signOut())
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    private void showImportHelp() {
        new AlertDialog.Builder(activity)
                .setTitle(R.string.import_help_title)
                .setMessage(R.string.import_help)
                .setPositiveButton(R.string.choose_file, (d, w) -> host.importSubscriptionsFile())
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    /** Looks up logos for channels that don't have one yet (e.g. imported from a file). */
    private void fillMissingAvatars() {
        for (Channel c : channels) {
            if (!c.avatarUrl.isEmpty() || avatarLookups.contains(c.id)) continue;
            avatarLookups.add(c.id);
            io.execute(() -> {
                Channel full;
                try {
                    full = YouTubeScraper.channelById(c.id);
                } catch (IOException e) {
                    full = null;
                }
                if (full == null || full.avatarUrl.isEmpty()) return;
                // Keep the name from the subscription list; take the logo from the page.
                Channel updated = new Channel(c.id, c.name.equals(c.id) ? full.name : c.name,
                        full.avatarUrl, full.handle, null);
                ChannelStore.update(activity, updated);
                main.post(() -> {
                    channels = ChannelStore.getAll(activity);
                    gridAdapter.notifyDataSetChanged();
                });
            });
        }
    }

    // ------------------------------------------------------------------ search

    /** Searches every subscribed channel for {@code text} and lists the videos found. */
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
                if (generation != searchGeneration) {
                    finishOne(remaining, perChannel, generation, query, failed);
                    return;
                }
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
                finishOne(remaining, perChannel, generation, query, failed);
            });
        }
    }

    private void finishOne(AtomicInteger remaining, List<List<YouTubeScraper.Video>> perChannel,
                           int generation, String query, AtomicBoolean failed) {
        if (remaining.decrementAndGet() != 0) return;
        List<YouTubeScraper.Video> merged;
        synchronized (perChannel) {
            merged = interleave(perChannel);
        }
        main.post(() -> showResults(generation, query, merged, failed.get()));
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
        resultsList.scheduleLayoutAnimation();
        if (videos.isEmpty()) {
            showEmpty(failed ? activity.getString(R.string.network_error)
                    : activity.getString(R.string.search_no_results, query));
        } else if (failed) {
            Toast.makeText(activity, R.string.search_partial_error, Toast.LENGTH_LONG).show();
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

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
        imm.hideSoftInputFromWindow(searchBox.getWindowToken(), 0);
        searchBox.clearFocus();
    }

    // ------------------------------------------------------------------ adapters

    private final class ChannelGridAdapter extends BaseAdapter {
        @Override
        public int getCount() {
            return channels.size();
        }

        @Override
        public Object getItem(int position) {
            return channels.get(position);
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            View v = convertView != null ? convertView
                    : LayoutInflater.from(activity).inflate(R.layout.item_channel, parent, false);
            Channel c = channels.get(position);
            ((TextView) v.findViewById(R.id.name)).setText(c.name);
            ImageLoader.load(v.findViewById(R.id.avatar), c.avatarUrl, true);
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
