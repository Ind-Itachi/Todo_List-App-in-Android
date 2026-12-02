package com.example.ytbackground;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.graphics.RectF;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebBackForwardList;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.TextView;
import android.widget.ProgressBar;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends AppCompatActivity implements PlayerController, HomeScreen.Host {

    private static final Pattern URL_PATTERN = Pattern.compile("https?://\\S+");
    /** Ad / ad-tracking servers. Requests to these (and their subdomains) are refused. */
    private static final String[] AD_HOSTS = {
            "doubleclick.net", "googlesyndication.com", "googleadservices.com",
            "googletagservices.com", "googletagmanager.com", "google-analytics.com",
            "imasdk.googleapis.com", "adservice.google.com", "pagead2.googlesyndication.com"
    };
    /** Ad endpoints on youtube.com itself. */
    private static final String[] AD_PATHS = {
            "/pagead/", "/api/stats/ads", "/ptracking", "/get_midroll_info",
            "/youtubei/v1/player/ad_break", "/pcs/activeview", "/ad_data_204", "/generate_204?ad"
    };

    /** Google sign-in for YouTube; afterwards lands on the subscriptions list page. */
    private static final String SIGN_IN_URL = "https://accounts.google.com/ServiceLogin?service=youtube"
            + "&uilel=3&passive=true&hl=en&continue="
            + Uri.encode("https://www.youtube.com/signin?action_handle_signin=true&app=m&hl=en&next="
            + Uri.encode("https://m.youtube.com/feed/channels"));
    /** YouTube's own Home tab: the app's main screen when signed in. */
    private static final String YOUTUBE_HOME = "https://m.youtube.com/";
    /** Address the Shorts player page runs at (so it can use the YouTube login). */
    private static final String SHORTS_URL = "https://m.youtube.com/satsang-shorts";
    private static final String SEARCH_URL = "https://m.youtube.com/satsang-search";
    /** A light YouTube page to run the subscription reader in. */
    private static final String SYNC_PAGE_URL = "https://m.youtube.com/feed/channels";
    private static final long AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000L;
    private static final long SYNC_TIMEOUT_MS = 60 * 1000L;

    private static final String[] INTERNAL_DOMAINS = {
            "youtube.com", "youtu.be", "youtube-nocookie.com",
            "google.com", "googleusercontent.com", "gstatic.com", "ggpht.com"
    };

    private BackgroundWebView webView;
    /** The app's Shorts player (shorts.html), shown over YouTube's pages. */
    private BackgroundWebView shortsWebView;
    private View shortsPane;
    /** The panel (shortsWebView) is showing; panelKind says which screen is in it. */
    private boolean shortsOpen;
    private String panelKind = "";
    private SwipeRefreshLayout refresh;
    private View loadingOverlay;
    private ObjectAnimator logoPulse;
    private ProgressBar progressBar;
    private FrameLayout fullscreenContainer;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private String injectScript = "";
    private boolean documentStartScriptInstalled;
    private HomeScreen home;
    /** Clear the WebView's back history once the next page has loaded (fresh start from home). */
    private boolean clearHistoryOnLoad;
    private String nowTitle = "";
    private boolean nowPlaying;
    private boolean signInInProgress;
    /** YouTube's player fills the screen inside the page (see player.js). */
    private boolean pageFullscreen;

    // ---- Mini player: webView (the playing video) shrinks; browseWebView is used meanwhile.
    private static final int KIND_MAIN = 0, KIND_PANEL = 1, KIND_BROWSE = 2;
    private static final int MODE_FULL = 0, MODE_MINI = 1, MODE_CLOSED = 2;
    private int playerMode = MODE_FULL;
    private PlayerHost playerHost;
    private BackgroundWebView browseWebView;
    private SwipeRefreshLayout browseRefresh;
    private View miniBar;
    private TextView miniTitle;
    private ImageButton miniPlay;
    /** The video's area in the page (CSS pixels), reported by player.js; empty if none. */
    private final RectF playerRectCss = new RectF();
    /** The video's area (screen pixels) when the shrinking started. */
    @Nullable private RectF miniFrom;
    private float miniProgress;
    @Nullable private ValueAnimator miniAnim;
    /** The last URL the app asked the WebView to load. */
    @Nullable private String requestedUrl;
    /** Run the subscription reader once the current YouTube page has loaded. */
    private boolean pendingSync;
    private boolean syncRunning;
    private int syncGeneration;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private final ActivityResultLauncher<String[]> importLauncher =
            registerForActivityResult(new ActivityResultContracts.OpenDocument(), this::importFrom);

    private final ActivityResultLauncher<String> notificationPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> { });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webView);
        shortsWebView = findViewById(R.id.shortsWebView);
        shortsPane = findViewById(R.id.shortsPane);
        refresh = findViewById(R.id.refresh);
        loadingOverlay = findViewById(R.id.loadingOverlay);
        startLoadingAnimation();
        progressBar = findViewById(R.id.progress);
        fullscreenContainer = findViewById(R.id.fullscreenContainer);

        applySystemBarInsets();
        // Ad blocker first (it sets up the data hooks the channel filter uses),
        // so everything is in place before YouTube's own scripts run.
        injectScript = readAsset("theme.js") + "\n" + readAsset("adblock.js")
                + "\n" + readAsset("channel_filter.js") + "\n" + readAsset("background_play.js")
                + "\n" + readAsset("player.js")
                + "\n" + readAsset("subscriptions.js");
        playerHost = findViewById(R.id.playerHost);
        browseWebView = findViewById(R.id.browseWebView);
        browseRefresh = findViewById(R.id.browseRefresh);
        miniBar = findViewById(R.id.miniBar);
        miniTitle = findViewById(R.id.miniTitle);
        miniPlay = findViewById(R.id.miniPlay);
        setupWebView(webView, KIND_MAIN);
        setupWebView(shortsWebView, KIND_PANEL);
        setupWebView(browseWebView, KIND_BROWSE);
        setupPullToRefresh();
        setupMiniPlayer();
        PlaybackService.setController(this);

        home = new HomeScreen(this, findViewById(R.id.root), this);
        findViewById(R.id.homeButton).setOnClickListener(v -> showHome());
        findViewById(R.id.homeLabel).setOnClickListener(v -> showHome());

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (customView != null) {
                    exitFullscreen();
                } else if (pageFullscreen) {
                    webView.evaluateJavascript("window.__sgPlayer && __sgPlayer.exit && __sgPlayer.exit()", null);
                    leavePageFullscreen();
                } else if (shortsOpen) {
                    closeShorts();
                } else if (home.isVisible()) {
                    // Keep the app (and any video) alive instead of closing it.
                    if (!home.onBack()) moveTaskToBack(true);
                } else if (playerMode == MODE_FULL && isWatchUrl(webView.getUrl()) && minimizePlayer()) {
                    // Back on a video: shrink it into the mini player, like the YouTube app.
                } else if (playerMode != MODE_FULL) {
                    if (browseWebView.canGoBack()) browseWebView.goBack();
                    else moveTaskToBack(true);
                } else if (webView.canGoBack()) {
                    webView.goBack();
                } else if (isSignedIn()) {
                    // On YouTube's Home tab: leave the app running (and any video playing).
                    moveTaskToBack(true);
                } else {
                    showHome();
                }
            }
        });

        askForNotificationPermission();

        String url = urlFromIntent(getIntent());
        if (url != null) openUrl(url);
        else showHome();
        updateChrome();
        // The app's own home screen is ready at once; YouTube's pages hide the
        // loading screen when they are mostly drawn (or after a few seconds).
        if (url == null && !isSignedIn()) dismissLoading();
        else mainHandler.postDelayed(this::dismissLoading, 8000);

        // Pick up channels subscribed to since last time.
        if (isSignedIn()) syncSubscriptions();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = urlFromIntent(intent);
        if (url != null) openUrl(url);
    }

    // ------------------------------------------------------------------ home <-> player

    /**
     * Signed in: YouTube's own Home tab (filtered to subscriptions).
     * Not signed in: the app's screen (sign-in card / imported channel grid).
     */
    private void showHome() {
        if (customView != null) exitFullscreen();
        updateChrome();
        if (isSignedIn() && playerMode != MODE_FULL) {
            // A video is in the mini player: go home in the browsing view, keep the video.
            browseWebView.loadUrl(YOUTUBE_HOME);
            return;
        }
        if (isSignedIn()) {
            home.hide();
            String current = webView.getUrl();
            if (current == null || !current.split("[?#]")[0].matches("https://(m|www)\\.youtube\\.com/?")) {
                PlaybackService.stop();
                clearHistoryOnLoad = true;
                requestedUrl = YOUTUBE_HOME;
                webView.loadUrl(YOUTUBE_HOME);
            }
        } else {
            home.show();
            dismissLoading();
        }
    }

    // ------------------------------------------------------------------ loading screen

    private void startLoadingAnimation() {
        View logo = findViewById(R.id.loadingLogo);
        logoPulse = ObjectAnimator.ofPropertyValuesHolder(logo,
                android.animation.PropertyValuesHolder.ofFloat(View.SCALE_X, 0.94f, 1.06f),
                android.animation.PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.94f, 1.06f),
                android.animation.PropertyValuesHolder.ofFloat(View.ALPHA, 0.8f, 1f));
        logoPulse.setDuration(900);
        logoPulse.setRepeatMode(ValueAnimator.REVERSE);
        logoPulse.setRepeatCount(ValueAnimator.INFINITE);
        logoPulse.start();
    }

    private void dismissLoading() {
        if (loadingOverlay == null || loadingOverlay.getVisibility() != View.VISIBLE
                || loadingOverlay.getTag() != null) return;
        loadingOverlay.setTag("closing");
        loadingOverlay.animate().alpha(0f).scaleX(1.04f).scaleY(1.04f).setDuration(380)
                .setInterpolator(new DecelerateInterpolator())
                .setListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        loadingOverlay.setVisibility(View.GONE);
                        if (logoPulse != null) logoPulse.cancel();
                    }
                });
    }

    // ------------------------------------------------------------------ pull to refresh

    private void setupPullToRefresh() {
        setupPullToRefresh(refresh, webView);
        setupPullToRefresh(browseRefresh, browseWebView);
    }

    private void setupPullToRefresh(SwipeRefreshLayout layout, WebView view) {
        layout.setColorSchemeResources(R.color.deep_saffron);
        layout.setProgressBackgroundColorSchemeResource(R.color.smoked_umber);
        layout.setOnRefreshListener(() -> {
            view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            view.reload();
            mainHandler.postDelayed(() -> layout.setRefreshing(false), 6000);
        });
        layout.setEnabled(false);
    }

    /** Pull-to-refresh only on feed-like pages (not while watching, where it would get in the way). */
    private void updatePullToRefresh(@Nullable String url) {
        updatePullToRefresh(refresh, url);
    }

    private void updatePullToRefresh(SwipeRefreshLayout layout, @Nullable String url) {
        boolean on = false;
        if (url != null && isYouTubeUrl(url)) {
            String path = Uri.parse(url).getPath();
            if (path == null) path = "";
            on = path.isEmpty() || path.equals("/") || path.startsWith("/feed") || path.startsWith("/@")
                    || path.startsWith("/channel/") || path.startsWith("/c/") || path.startsWith("/user/")
                    || path.startsWith("/results") || path.startsWith("/playlist");
        }
        layout.setEnabled(on && !pageFullscreen);
    }

    // ------------------------------------------------------------------ Shorts player

    /** Opens the app's Shorts player, starting at {@code startId} (or the newest Shorts). */
    private void openShorts(@Nullable String startId, boolean fromYouTubeShortsPage) {
        openShorts(startId, fromYouTubeShortsPage, webView);
    }

    private void openShorts(@Nullable String startId, boolean fromYouTubeShortsPage, WebView from) {
        if (fromYouTubeShortsPage) {
            // Leave YouTube's own Shorts page behind.
            if (from.canGoBack()) from.goBack();
            else if (from == webView) showHome();
        } else if (nowPlaying && !shortsOpen) {
            pause();
        }
        String id = startId != null && startId.matches("[\\w-]{11}") ? startId : null;
        String html = readAsset("shorts.html")
                .replace("/*__SUBSCRIPTIONS_JS__*/", readAsset("subscriptions.js"))
                .replace("/*__START_ID__*/null", id == null ? "null" : JSONObject.quote(id));
        showPanel("shorts", SHORTS_URL, html);
    }

    /** Opens the app's Search screen (searches every subscribed channel). */
    private void openSearch(@Nullable String query, boolean fromYouTubeResultsPage, WebView from) {
        if (fromYouTubeResultsPage && from.canGoBack()) from.goBack(); // leave YouTube's results page
        String q = query == null ? "" : query.trim();
        String html = readAsset("search.html")
                .replace("/*__SUBSCRIPTIONS_JS__*/", readAsset("subscriptions.js"))
                .replace("/*__QUERY__*/''", JSONObject.quote(q));
        showPanel("search", SEARCH_URL, html);
    }

    /** Shows a screen (Shorts player / Search) in the panel that slides up over YouTube. */
    private void showPanel(String kind, String baseUrl, String html) {
        panelKind = kind;
        shortsWebView.loadDataWithBaseURL(baseUrl, html, "text/html", "utf-8", null);
        if (!shortsOpen) {
            shortsOpen = true;
            shortsPane.setVisibility(View.VISIBLE);
            shortsPane.setAlpha(0f);
            shortsPane.setTranslationY(shortsPane.getHeight() > 0 ? shortsPane.getHeight() * 0.25f : 300f);
            shortsPane.animate().alpha(1f).translationY(0f).setDuration(320)
                    .setInterpolator(new DecelerateInterpolator(2f)).setListener(null);
        }
    }

    private void closeShorts() {
        if (!shortsOpen) return;
        shortsOpen = false;
        if ("shorts".equals(panelKind)) {
            PlaybackService.stop();
            nowTitle = "";
            nowPlaying = false;
        }
        panelKind = "";
        shortsPane.animate().alpha(0f).translationY(shortsPane.getHeight() * 0.25f).setDuration(260)
                .setInterpolator(new DecelerateInterpolator())
                .setListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        if (shortsOpen) return;
                        shortsPane.setVisibility(View.GONE);
                        shortsWebView.loadUrl("about:blank"); // stops the Short
                    }
                });
    }

    /** The app's own top bar is only needed when not using YouTube's interface. */
    private void updateChrome() {
        findViewById(R.id.topBar).setVisibility(isSignedIn() ? View.GONE : View.VISIBLE);
    }

    private void showBrowser() {
        home.hide();
    }

    @Override
    public void openUrl(String url) {
        // A new page replaces whatever video was loaded.
        PlaybackService.stop();
        nowTitle = "";
        nowPlaying = false;
        home.setNowPlaying("", false);
        clearHistoryOnLoad = true;
        requestedUrl = url;
        webView.loadUrl(url);
        showBrowser();
    }

    @Override
    public void showPlayer() {
        showBrowser();
    }

    @Override
    public void togglePlayback() {
        if (nowPlaying) pause();
        else play();
    }

    // ------------------------------------------------------------------ YouTube account / subscriptions

    @Override
    public boolean isSignedIn() {
        String cookies = CookieManager.getInstance().getCookie("https://www.youtube.com");
        return cookies != null && (cookies.contains("SAPISID=") || cookies.contains("__Secure-3PAPISID="));
    }

    @Override
    public void signIn() {
        signInInProgress = true;
        openUrl(SIGN_IN_URL);
    }

    /** Called as sign-in pages load: once YouTube has its login cookies, go home and sync. */
    private void checkSignInFinished(@Nullable String url) {
        if (!signInInProgress || url == null || !isYouTubeUrl(url) || !isSignedIn()) return;
        signInInProgress = false;
        showHome(); // YouTube's Home tab
        syncSubscriptions();
    }

    @Override
    public void syncSubscriptions() {
        if (!isSignedIn()) {
            home.setStatus(getString(R.string.sync_signed_out));
            return;
        }
        if (syncRunning) return;
        syncRunning = true;
        final int generation = ++syncGeneration;
        home.setSyncing(true);
        mainHandler.postDelayed(() -> {
            if (syncRunning && generation == syncGeneration) finishSync(getString(R.string.sync_failed));
        }, SYNC_TIMEOUT_MS);

        String current = webView.getUrl();
        if (current != null && isYouTubeUrl(current) && webView.getProgress() == 100) {
            // Run in the page that is already open (e.g. while a video plays).
            runSyncScript();
        } else if ((current != null && isYouTubeUrl(current))
                || (requestedUrl != null && isYouTubeUrl(requestedUrl))) {
            // A YouTube page is loading: run when it has finished.
            pendingSync = true;
        } else {
            pendingSync = true;
            requestedUrl = SYNC_PAGE_URL;
            webView.loadUrl(SYNC_PAGE_URL);
        }
    }

    private void runSyncScript() {
        webView.evaluateJavascript(
                "(window.__ytSubs && __ytSubs.sync()) || YTBridge.onSubscriptionsError('not_ready')", null);
    }

    /** Ends a sync; {@code error} null means success. */
    private void finishSync(@Nullable String error) {
        syncRunning = false;
        pendingSync = false;
        home.setSyncing(false);
        home.setStatus(error);
        if (error != null && !home.isVisible() && ChannelStore.getAll(this).isEmpty()) {
            Toast.makeText(this, error, Toast.LENGTH_LONG).show();
        }
    }

    private void onSubscriptionsLoaded(String json) {
        List<Channel> list = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                list.add(new Channel(o.getString("id"), o.optString("name"), o.optString("avatar"),
                        o.optString("handle"), null));
            }
        } catch (JSONException e) {
            finishSync(getString(R.string.sync_failed));
            return;
        }
        String before = ChannelStore.allowedIdsJson(this);
        ChannelStore.setAll(this, list);
        finishSync(list.isEmpty() ? getString(R.string.no_subscriptions) : null);
        // New or changed subscriptions: redraw the feed so it is filtered with the new list
        // (but never interrupt a video that is playing).
        String current = webView.getUrl();
        // Only after the first sign-in (when nothing was allowed yet), so browsing isn't interrupted.
        if (before.equals("[]") && !before.equals(ChannelStore.allowedIdsJson(this)) && current != null && isYouTubeUrl(current)
                && !current.contains("/watch") && !current.contains("/shorts/") && !nowPlaying) {
            webView.reload();
        }
    }

    @Override
    public void signOut() {
        PlaybackService.stop();
        CookieManager.getInstance().removeAllCookies(removed -> {
            CookieManager.getInstance().flush();
            home.refresh();
        });
        WebStorage.getInstance().deleteAllData();
        webView.clearCache(true);
        requestedUrl = null;
        webView.loadUrl("about:blank");
        ChannelStore.clear(this);
        nowTitle = "";
        home.setNowPlaying("", false);
        home.setStatus(null);
        updateChrome();
        home.show();
    }

    @Override
    public void importSubscriptionsFile() {
        try {
            importLauncher.launch(new String[]{"text/csv", "text/comma-separated-values", "text/plain",
                    "application/csv", "application/vnd.ms-excel", "application/octet-stream"});
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show();
        }
    }

    private void importFrom(@Nullable Uri uri) {
        if (uri == null) return;
        List<Channel> channels = Collections.emptyList();
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in != null) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[16384];
                int n;
                while ((n = in.read(b)) != -1 && buf.size() < 5 * 1024 * 1024) buf.write(b, 0, n);
                channels = TakeoutImport.parse(buf.toString(StandardCharsets.UTF_8.name()));
            }
        } catch (IOException | SecurityException e) {
            channels = Collections.emptyList();
        }
        if (channels.isEmpty()) {
            Toast.makeText(this, R.string.import_failed, Toast.LENGTH_LONG).show();
            return;
        }
        ChannelStore.setAll(this, channels);
        home.setStatus(null);
        Toast.makeText(this, getString(R.string.imported, channels.size()), Toast.LENGTH_SHORT).show();
    }

    private static boolean isYouTubeUrl(String url) {
        String host = Uri.parse(url).getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        return host.equals("youtube.com") || host.endsWith(".youtube.com");
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
        webView.resumeTimers();
        shortsWebView.onResume();
        browseWebView.onResume();
        setPageBackground(false);
        if (home != null && isSignedIn() && !signInInProgress
                && System.currentTimeMillis() - ChannelStore.lastSync(this) > AUTO_SYNC_INTERVAL_MS) {
            syncSubscriptions();
        }
    }

    @Override
    protected void onPause() {
        // Deliberately NOT calling webView.onPause() / pauseTimers():
        // those would stop the video when the app is minimised.
        setPageBackground(true);
        super.onPause();
    }

    @Override
    protected void onStop() {
        // A full-screen video view may be suspended by the system; drop back to
        // the normal player so playback carries on in the background.
        if (customView != null) exitFullscreen();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        PlaybackService.setController(null);
        PlaybackService.stop();
        if (home != null) home.destroy();
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        if (shortsWebView != null) {
            shortsWebView.stopLoading();
            shortsWebView.destroy();
        }
        if (browseWebView != null) {
            browseWebView.stopLoading();
            browseWebView.destroy();
        }
        super.onDestroy();
    }

    // ------------------------------------------------------------------ WebView setup

    @SuppressLint("SetJavaScriptEnabled")
    private void setupWebView(WebView webView, int kind) {
        boolean shorts = kind == KIND_PANEL;
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setSupportMultipleWindows(false);
        // Draw the page ahead of scrolling for smoother scrolling.
        s.setOffscreenPreRaster(!shorts);
        // Look like a normal mobile browser, not an embedded WebView.
        s.setUserAgentString(s.getUserAgentString()
                .replace("; wv)", ")")
                .replace("Version/4.0 ", ""));

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        // Don't tell websites (including Google sign-in) that this is an app's WebView.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, Collections.emptySet());
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Keep the renderer at high priority even when the app is not visible.
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        webView.setBackgroundColor(ContextCompat.getColor(this, R.color.night_ink));
        webView.addJavascriptInterface(new JsBridge(kind, webView), "YTBridge");

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, injectScript,
                    new HashSet<>(Arrays.asList("https://*.youtube.com", "https://youtube.com")));
            documentStartScriptInstalled = true;
        }

        if (shorts) {
            setupShortsClients(webView);
            return;
        }
        if (kind == KIND_BROWSE) {
            setupBrowseClients(webView);
            return;
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (isAdRequest(request.getUrl())) {
                    return new WebResourceResponse("text/plain", "utf-8",
                            new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (!documentStartScriptInstalled) injectScript();
                leavePageFullscreen(); // a new page: the old player is gone
                playerRectCss.setEmpty();
                updatePullToRefresh(refresh, url);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload);
                updatePullToRefresh(refresh, url); // also YouTube's in-page navigations
                if (!isWatchUrl(url)) playerRectCss.setEmpty();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (clearHistoryOnLoad && url != null && url.startsWith("http")) {
                    // Back from this page returns to the home screen, not to older pages.
                    view.clearHistory();
                    clearHistoryOnLoad = false;
                }
                injectScript(); // no-op if already injected
                CookieManager.getInstance().flush();
                refresh.setRefreshing(false);
                checkSignInFinished(url);
                if (pendingSync && url != null && isYouTubeUrl(url)) {
                    pendingSync = false;
                    runSyncScript();
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Don't crash the app if the web renderer dies; just reload.
                recreate();
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress, true);
                progressBar.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
                if (newProgress >= 75) dismissLoading();
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                enterFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }

            @Nullable
            @Override
            public Bitmap getDefaultVideoPoster() {
                // Avoid the grey "play" placeholder WebView shows before a video loads.
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
    }

    /** The view used for browsing while a video plays in the mini player. */
    private void setupBrowseClients(WebView view) {
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isWatchUrl(uri.toString())) {
                    playInPlayer(uri.toString());
                    return true;
                }
                return handleNavigation(uri);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                if (isAdRequest(request.getUrl())) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(v, request);
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean isReload) {
                super.doUpdateVisitedHistory(v, url, isReload);
                updatePullToRefresh(browseRefresh, url);
                if (isWatchUrl(url)) {
                    // A video opened while browsing: play it in the player instead.
                    if (v.canGoBack()) v.goBack();
                    playInPlayer(url);
                }
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                super.onPageFinished(v, url);
                if (url != null && url.startsWith("https")) v.evaluateJavascript(injectScript, null);
                browseRefresh.setRefreshing(false);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Nullable
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
    }

    // ------------------------------------------------------------------ mini player

    private static boolean isWatchUrl(@Nullable String url) {
        if (url == null || !isYouTubeUrl(url)) return false;
        String path = Uri.parse(url).getPath();
        return path != null && (path.startsWith("/watch") || path.startsWith("/live/"));
    }

    private void setupMiniPlayer() {
        playerHost.setListener(new PlayerHost.Listener() {
            @Nullable
            @Override
            public RectF videoArea() {
                return playerMode == MODE_FULL && canMinimize() ? videoAreaPx() : null;
            }

            @Override
            public void onDragStart() {
                beginMinimize();
            }

            @Override
            public void onDrag(float dy) {
                if (miniFrom == null) return;
                applyMini(Math.min(1f, dy / (playerHost.getHeight() * 0.55f)));
            }

            @Override
            public void onDragEnd(float dy, float velocityY) {
                if (miniFrom == null) return;
                if (miniProgress > 0.3f || velocityY > 1500) finishMinimize();
                else animateMini(0f, () -> {
                    browseRefresh.setVisibility(View.INVISIBLE);
                    playerMode = MODE_FULL;
                });
            }

            @Override
            public void onMiniTap() {
                expandPlayer();
            }
        });
        miniBar.setOnClickListener(v -> expandPlayer());
        miniPlay.setOnClickListener(v -> togglePlayback());
        findViewById(R.id.miniClose).setOnClickListener(v -> closeMiniPlayer());
        playerHost.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (playerMode == MODE_MINI && (r - l != or - ol || b - t != ob - ot)) {
                v.post(() -> { applyMini(1f); playerHost.setMiniRect(miniVideoRect()); });
            }
        });
    }

    private boolean canMinimize() {
        return isSignedIn() && isWatchUrl(webView.getUrl()) && !pageFullscreen && customView == null
                && !shortsOpen && !playerRectCss.isEmpty();
    }

    /** The video's area on screen, in playerHost pixels. */
    @Nullable
    private RectF videoAreaPx() {
        if (playerRectCss.isEmpty()) return null;
        float d = getResources().getDisplayMetrics().density;
        return new RectF(playerRectCss.left * d, playerRectCss.top * d, playerRectCss.right * d, playerRectCss.bottom * d);
    }

    /** Where the small video sits in the mini player (playerHost pixels). */
    private Rect miniVideoRect() {
        int h = getResources().getDimensionPixelSize(R.dimen.mini_height);
        int w = getResources().getDimensionPixelSize(R.dimen.mini_video_width);
        int m = getResources().getDimensionPixelSize(R.dimen.mini_margin);
        int b = getResources().getDimensionPixelSize(R.dimen.mini_bottom);
        int top = playerHost.getHeight() - b - h;
        return new Rect(m, top, m + w, top + h);
    }

    /** 0 = full size, 1 = mini player; anything between while dragging / animating. */
    private void applyMini(float p) {
        miniProgress = p;
        RectF from = miniFrom;
        if (from == null || from.width() <= 0) return;
        Rect to = miniVideoRect();
        MiniGeometry g = MiniGeometry.at(new float[]{from.left, from.top, from.width(), from.height()},
                new float[]{to.left, to.top, to.width(), to.height()}, p, playerHost.getWidth(), playerHost.getHeight());
        refresh.setPivotX(0f);
        refresh.setPivotY(0f);
        refresh.setScaleX(g.scale);
        refresh.setScaleY(g.scale);
        refresh.setTranslationX(g.translateX);
        refresh.setTranslationY(g.translateY);
        playerHost.setClipBounds(p <= 0f ? null : new Rect(g.clipLeft, g.clipTop, g.clipRight, g.clipBottom));
        browseRefresh.setVisibility(View.VISIBLE);
        browseRefresh.setAlpha(Math.min(1f, p * 1.5f));
        miniBar.setVisibility(p > 0.05f ? View.VISIBLE : View.GONE);
        miniBar.setAlpha(Math.max(0f, (p - 0.55f) / 0.45f));
        if (p > 0f) progressBar.setVisibility(View.GONE);
    }

    private void animateMini(float to, @Nullable Runnable end) {
        if (miniAnim != null) miniAnim.cancel();
        miniAnim = ValueAnimator.ofFloat(miniProgress, to);
        miniAnim.setDuration((long) (120 + 260 * Math.abs(to - miniProgress)));
        miniAnim.setInterpolator(new DecelerateInterpolator(1.6f));
        miniAnim.addUpdateListener(a -> applyMini((float) a.getAnimatedValue()));
        miniAnim.addListener(new AnimatorListenerAdapter() {
            private boolean cancelled;

            @Override
            public void onAnimationCancel(Animator animation) {
                cancelled = true;
            }

            @Override
            public void onAnimationEnd(Animator animation) {
                if (!cancelled && end != null) end.run();
            }
        });
        miniAnim.start();
    }

    /** Get the browsing view ready (the page before the video) as the player starts to shrink. */
    private void beginMinimize() {
        miniFrom = videoAreaPx();
        playerHost.setMiniRect(null);
        String current = browseWebView.getUrl();
        if (current == null || current.equals("about:blank")) {
            String back = previousPageUrl();
            browseWebView.loadUrl(back != null ? back : YOUTUBE_HOME);
        }
        updateMiniBar();
        browseRefresh.setVisibility(View.VISIBLE);
        browseRefresh.setAlpha(0f);
    }

    private void finishMinimize() {
        playerMode = MODE_MINI;
        animateMini(1f, () -> playerHost.setMiniRect(miniVideoRect()));
    }

    /** @return false if there is no video to minimise. */
    private boolean minimizePlayer() {
        if (!canMinimize()) return false;
        beginMinimize();
        if (miniFrom == null) return false;
        finishMinimize();
        return true;
    }

    private void expandPlayer() {
        if (playerMode != MODE_MINI) return;
        playerHost.setMiniRect(null);
        playerMode = MODE_FULL;
        animateMini(0f, () -> {
            browseRefresh.setVisibility(View.INVISIBLE);
            miniBar.setVisibility(View.GONE);
        });
    }

    /** ✕ on the mini player: stop the video, keep browsing. */
    private void closeMiniPlayer() {
        if (playerMode != MODE_MINI) return;
        control("pause()");
        PlaybackService.stop();
        nowPlaying = false;
        playerHost.setMiniRect(null);
        playerMode = MODE_CLOSED;
        miniBar.animate().alpha(0f).translationY(miniBar.getHeight() * 0.5f).setDuration(200)
                .withEndAction(() -> { miniBar.setVisibility(View.GONE); miniBar.setTranslationY(0f); });
        playerHost.animate().alpha(0f).setDuration(200).withEndAction(() -> {
            playerHost.setVisibility(View.INVISIBLE);
            playerHost.setAlpha(1f);
        });
    }

    /** A video chosen while browsing (or on the Search screen): play it in the player, full size. */
    private void playInPlayer(String url) {
        if (shortsOpen) closeShorts();
        PlaybackService.stop();
        nowTitle = "";
        webView.loadUrl(url);
        playerRectCss.setEmpty();
        if (playerMode == MODE_MINI) {
            expandPlayer();
        } else if (playerMode == MODE_CLOSED) {
            miniProgress = 0f;
            refresh.setScaleX(1f);
            refresh.setScaleY(1f);
            refresh.setTranslationX(0f);
            refresh.setTranslationY(0f);
            playerHost.setClipBounds(null);
            playerHost.setVisibility(View.VISIBLE);
            playerHost.setAlpha(0f);
            playerHost.setTranslationY(playerHost.getHeight() * 0.15f);
            playerHost.animate().alpha(1f).translationY(0f).setDuration(260)
                    .setInterpolator(new DecelerateInterpolator(2f))
                    .withEndAction(() -> browseRefresh.setVisibility(View.INVISIBLE));
            playerMode = MODE_FULL;
        }
    }

    /** The YouTube page the user was on before the video (for browsing under the mini player). */
    @Nullable
    private String previousPageUrl() {
        WebBackForwardList list = webView.copyBackForwardList();
        for (int i = list.getCurrentIndex() - 1; i >= 0; i--) {
            String u = list.getItemAtIndex(i).getUrl();
            if (u != null && isYouTubeUrl(u) && !isWatchUrl(u) && !u.contains("/satsang-")) return u;
        }
        return null;
    }

    private void updateMiniBar() {
        miniTitle.setText(nowTitle);
        miniPlay.setImageResource(nowPlaying ? R.drawable.ic_pause : R.drawable.ic_play);
        miniPlay.setContentDescription(getString(nowPlaying ? R.string.action_pause : R.string.action_play));
    }

    /** The view used for YouTube's pages right now (the browsing view under the mini player). */
    private WebView browserView() {
        return playerMode == MODE_FULL ? webView : browseWebView;
    }

    /** The Shorts player page: stays on its own page; links go to the main view. */
    private void setupShortsClients(WebView view) {
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isInternalHost(uri.getHost())) {
                    closeShorts();
                    webView.loadUrl(uri.toString());
                } else {
                    openExternally(uri);
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                if (isAdRequest(request.getUrl())) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(v, request);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                super.onPageFinished(v, url);
                if (url != null && url.startsWith("https")) v.evaluateJavascript(injectScript, null);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                closeShorts();
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Nullable
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
    }

    private void injectScript() {
        webView.evaluateJavascript(injectScript, null);
    }

    private void setPageBackground(boolean background) {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.__ytbg && __ytbg.setBackground(" + background + ")", null);
        }
    }

    /** @return true if the WebView should NOT load the URL itself. */
    private boolean handleNavigation(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (scheme.equals("http") || scheme.equals("https")) {
            if (isYouTubeHome(uri) && !isSignedIn()) {
                // YouTube's own recommendations page -> the app's channel list.
                showHome();
                checkSignInFinished(uri.toString());
                return true;
            }
            if (isInternalHost(uri.getHost())) return false;
            openExternally(uri);
            return true;
        }
        if (scheme.equals("intent")) {
            try {
                Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                String fallback = intent.getStringExtra("browser_fallback_url");
                String pkg = intent.getPackage();
                if (pkg != null && pkg.startsWith("com.google.android.youtube")) {
                    // YouTube tries to hand the video off to its own app: stay here instead.
                    if (fallback != null && isInternalHost(Uri.parse(fallback).getHost())) webView.loadUrl(fallback);
                    return true;
                }
                // Share-to-app links (WhatsApp, Telegram, ...): open that app, safely.
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    if (fallback != null) openExternally(Uri.parse(fallback));
                    else Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show();
                }
            } catch (Exception ignored) {
            }
            return true;
        }
        if (scheme.equals("vnd.youtube")) return true;
        openExternally(uri); // mailto:, tel:, market:, ...
        return true;
    }

    static boolean isAdRequest(Uri uri) {
        String host = uri.getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        for (String d : AD_HOSTS) {
            if (host.equals(d) || host.endsWith("." + d)) return true;
        }
        if (host.equals("youtube.com") || host.endsWith(".youtube.com")) {
            String path = uri.getEncodedPath() == null ? "" : uri.getEncodedPath();
            String query = uri.getEncodedQuery();
            String full = query == null ? path : path + "?" + query;
            for (String p : AD_PATHS) {
                if (full.startsWith(p)) return true;
            }
        }
        return false;
    }

    private static boolean isYouTubeHome(Uri uri) {
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        String path = uri.getPath() == null ? "" : uri.getPath();
        return (host.equals("youtube.com") || host.endsWith(".youtube.com"))
                && (path.isEmpty() || path.equals("/") || path.equals("/feed/trending")
                || path.equals("/feed/explore"));
    }

    private static boolean isInternalHost(@Nullable String host) {
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        for (String d : INTERNAL_DOMAINS) {
            if (host.equals(d) || host.endsWith("." + d)) return true;
        }
        // Regional Google domains used during sign-in (google.co.in, google.de, ...).
        return host.matches("^(.+\\.)?google\\.[a-z.]+$");
    }

    private void openExternally(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show();
        }
    }

    @Nullable
    private static String urlFromIntent(@Nullable Intent intent) {
        if (intent == null) return null;
        String candidate = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            candidate = intent.getData().toString();
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null) {
                Matcher m = URL_PATTERN.matcher(text);
                if (m.find()) candidate = m.group();
            }
        }
        if (candidate == null || !isInternalHost(Uri.parse(candidate).getHost())) return null;
        return candidate;
    }

    // ------------------------------------------------------------------ full screen

    private void enterFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        if (customView != null) {
            callback.onCustomViewHidden();
            return;
        }
        customView = view;
        customViewCallback = callback;
        fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        fullscreenContainer.setVisibility(View.VISIBLE);

        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
    }

    // ------------------------------------------------------------------ full screen inside the page

    /** player.js enlarged YouTube's player to fill the page: hide the bars, turn the screen. */
    private void enterPageFullscreen(String orientation) {
        pageFullscreen = true;
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        findViewById(R.id.topBar).setVisibility(View.GONE);
        refresh.setEnabled(false);
        applyOrientation(orientation);
    }

    private void leavePageFullscreen() {
        if (!pageFullscreen) return;
        pageFullscreen = false;
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
                .show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        updateChrome();
        updatePullToRefresh(webView.getUrl());
    }

    private void applyOrientation(String orientation) {
        String o = orientation == null ? "" : orientation.toLowerCase(Locale.ROOT);
        if (o.startsWith("portrait")) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
        else if (o.startsWith("landscape")) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        else setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); // "auto" / "any": follow the phone
    }

    @Override
    public void onConfigurationChanged(@NonNull android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (shortsOpen || customView != null || playerMode != MODE_FULL) return;
        if (newConfig.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE && !pageFullscreen) {
            // Phone turned sideways while a video plays: full screen, like the YouTube app.
            webView.evaluateJavascript("window.__sgPlayer && __sgPlayer.enterFromRotation && __sgPlayer.enterFromRotation()", null);
        } else if (newConfig.orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT && pageFullscreen) {
            webView.evaluateJavascript("window.__sgPlayer && __sgPlayer.exitIfFromRotation && __sgPlayer.exitIfFromRotation()", null);
        }
    }

    private void exitFullscreen() {
        if (customView == null) return;
        fullscreenContainer.removeView(customView);
        fullscreenContainer.setVisibility(View.GONE);
        customView = null;
        if (customViewCallback != null) customViewCallback.onCustomViewHidden();
        customViewCallback = null;

        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
                .show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    }

    // ------------------------------------------------------------------ misc

    private void applySystemBarInsets() {
        View content = findViewById(R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setAppearanceLightStatusBars(false);
        c.setAppearanceLightNavigationBars(false);
    }

    private void askForNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
        }
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (IOException e) {
            throw new IllegalStateException("Missing asset " + name, e);
        }
    }

    // ------------------------------------------------------------------ PlayerController

    /** Sends a control to whichever player is in front: the Shorts player or YouTube's page. */
    private void control(String call) {
        if (shortsOpen && "shorts".equals(panelKind) && shortsWebView != null) {
            shortsWebView.evaluateJavascript("window.__shorts && __shorts." + call, null);
        } else if (webView != null) {
            webView.evaluateJavascript("window.__ytbg && __ytbg." + call, null);
        }
    }

    @Override
    public void play() {
        control("play()");
    }

    @Override
    public void pause() {
        control("pause()");
    }

    @Override
    public void seekBy(int seconds) {
        control("seekBy(" + seconds + ")");
    }

    @Override
    public void seekTo(long positionMs) {
        control("seekTo(" + (positionMs / 1000.0) + ")");
    }

    /** Receives playback updates from background_play.js (called on a background thread). */
    private class JsBridge {
        /** True for the bridge in the panel (Shorts player / Search screen). */
        private final boolean fromShorts;
        /** True for the browsing view under the mini player. */
        private final boolean fromBrowse;
        private final WebView owner;

        JsBridge(int kind, WebView owner) {
            this.fromShorts = kind == KIND_PANEL;
            this.fromBrowse = kind == KIND_BROWSE;
            this.owner = owner;
        }

        /** player.js: is this the browsing view (videos go to the player)? */
        @JavascriptInterface
        public boolean isBrowseView() {
            return fromBrowse;
        }

        /** A video tapped in the browsing view. */
        @JavascriptInterface
        public void playVideo(String url) {
            if (url == null) return;
            runOnUiThread(() -> playInPlayer(url));
        }

        /** player.js: where the video is on the page (CSS pixels), or 0s when there is none. */
        @JavascriptInterface
        public void onPlayerRect(float left, float top, float width, float height) {
            if (fromShorts || fromBrowse) return;
            runOnUiThread(() -> {
                if (width <= 0 || height <= 0) {
                    if (playerMode == MODE_FULL) playerRectCss.setEmpty();
                    return;
                }
                playerRectCss.set(left, top, left + width, top + height);
                if (playerMode == MODE_MINI && miniAnim != null && !miniAnim.isRunning()) {
                    miniFrom = videoAreaPx();
                    applyMini(1f);
                }
            });
        }

        @JavascriptInterface
        public void onState(boolean playing, double positionSec, double durationSec,
                            String title, String videoId) {
            // Ignore the page behind the Shorts player (and Shorts once closed) and the browsing view.
            if (fromBrowse || fromShorts != shortsOpen) return;
            final long pos = (long) (positionSec * 1000);
            final long dur = (long) (durationSec * 1000);
            final String t = title == null ? "" : title;
            runOnUiThread(() -> {
                PlaybackService.onPlayerState(getApplicationContext(), playing, pos, dur,
                        t, videoId == null ? "" : videoId);
                nowTitle = t;
                nowPlaying = playing;
                home.setNowPlaying(nowTitle, nowPlaying);
                if (!fromShorts) updateMiniBar();
            });
        }

        /** IDs of the channels the user allows, as a JSON array (read by channel_filter.js). */
        @JavascriptInterface
        public String allowedChannelIds() {
            return ChannelStore.allowedIdsJson(getApplicationContext());
        }

        /** The block screen's "Go to Home" button, or YouTube's home page when not signed in. */
        @JavascriptInterface
        public void goHome() {
            runOnUiThread(() -> {
                if (fromBrowse) browseWebView.loadUrl(YOUTUBE_HOME);
                else showHome();
            });
        }

        /** "@handles" of the allowed channels (read by channel_filter.js's on-screen check). */
        @JavascriptInterface
        public String allowedHandles() {
            return ChannelStore.allowedHandlesJson(getApplicationContext());
        }

        /** player.js: the player now fills the page; orientation = landscape / portrait / auto. */
        @JavascriptInterface
        public void enterFullscreen(String orientation) {
            if (fromShorts || fromBrowse) return;
            runOnUiThread(() -> enterPageFullscreen(orientation));
        }

        @JavascriptInterface
        public void exitFullscreen() {
            if (fromShorts || fromBrowse) return;
            runOnUiThread(MainActivity.this::leavePageFullscreen);
        }

        /** YouTube asked to lock the screen orientation (screen.orientation.lock). */
        @JavascriptInterface
        public void lockOrientation(String orientation) {
            if (fromShorts || fromBrowse) return;
            runOnUiThread(() -> { if (pageFullscreen) applyOrientation(orientation); });
        }

        /** True when not signed in: YouTube's home / search are replaced by the app's screens. */
        @JavascriptInterface
        public boolean useNativeHome() {
            return !isSignedIn();
        }

        /** Searches typed into YouTube's own search box go to "search my channels". */
        @JavascriptInterface
        public void searchMyChannels(String query) {
            if (query == null) return;
            runOnUiThread(() -> {
                showHome();
                home.search(query);
            });
        }

        /** The user's subscriptions, read by subscriptions.js. */
        @JavascriptInterface
        public void onSubscriptions(String json) {
            runOnUiThread(() -> onSubscriptionsLoaded(json == null ? "[]" : json));
        }

        @JavascriptInterface
        public void onSubscriptionsError(String reason) {
            runOnUiThread(() -> finishSync(getString("signed_out".equals(reason)
                    ? R.string.sync_signed_out : R.string.sync_failed)));
        }

        /** A Short was tapped (or YouTube's Shorts page opened): play it in the app's Shorts player. */
        @JavascriptInterface
        public void openShorts(String startId, boolean fromYouTubeShortsPage) {
            if (fromShorts) return;
            runOnUiThread(() -> MainActivity.this.openShorts(startId, fromYouTubeShortsPage, owner));
        }

        @JavascriptInterface
        public void closeShorts() {
            runOnUiThread(MainActivity.this::closeShorts);
        }

        @JavascriptInterface
        public void closePanel() {
            runOnUiThread(MainActivity.this::closeShorts);
        }

        /** YouTube's search box (signed in), or the app's Search screen. */
        @JavascriptInterface
        public void openSearch(String query, boolean fromYouTubeResultsPage) {
            runOnUiThread(() -> MainActivity.this.openSearch(query, fromYouTubeResultsPage && !fromShorts, owner));
        }

        /** A video picked on the Search screen: play it in YouTube's page. */
        @JavascriptInterface
        public void openVideo(String videoId) {
            if (videoId == null || !videoId.matches("[\\w-]{11}")) return;
            runOnUiThread(() -> {
                MainActivity.this.closeShorts();
                showBrowser();
                playInPlayer("https://m.youtube.com/watch?v=" + videoId);
            });
        }

        /** A Short picked on the Search screen: play it in the Shorts player. */
        @JavascriptInterface
        public void openShortFromSearch(String videoId) {
            runOnUiThread(() -> MainActivity.this.openShorts(videoId, false));
        }

        /** Share (YouTube's Share button, the Shorts player): Android's share sheet. */
        @JavascriptInterface
        public void share(String title, String text, String url) {
            runOnUiThread(() -> {
                String body = (text == null || text.isEmpty() ? "" : text + "\n") + (url == null ? "" : url);
                Intent send = new Intent(Intent.ACTION_SEND)
                        .setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, body.trim());
                if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
                try {
                    startActivity(Intent.createChooser(send, title == null || title.isEmpty() ? null : title));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show();
                }
            });
        }

        /** "Copy link" when the page can't use the clipboard itself. */
        @JavascriptInterface
        public void copyText(String text) {
            if (text == null) return;
            runOnUiThread(() -> {
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm == null) return;
                cm.setPrimaryClip(android.content.ClipData.newPlainText("link", text));
                if (Build.VERSION.SDK_INT < 33) {
                    Toast.makeText(MainActivity.this, R.string.copied, Toast.LENGTH_SHORT).show();
                }
            });
        }

        /** The channel button in the Shorts player. */
        @JavascriptInterface
        public void openChannel(String channelId) {
            if (channelId == null || !channelId.matches("UC[\\w-]{22}")) return;
            runOnUiThread(() -> {
                MainActivity.this.closeShorts();
                browserView().loadUrl("https://m.youtube.com/channel/" + channelId);
            });
        }

        /** Subscribed channels for the Shorts player: [{id, name, avatar}]. */
        @JavascriptInterface
        public String channelsJson() {
            JSONArray arr = new JSONArray();
            for (Channel c : ChannelStore.getAll(getApplicationContext())) {
                try {
                    arr.put(new JSONObject().put("id", c.id).put("name", c.name).put("avatar", c.avatarUrl));
                } catch (JSONException ignored) {
                }
            }
            return arr.toString();
        }

        /** A light tick for swipes and taps. */
        @JavascriptInterface
        public void haptic() {
            runOnUiThread(() -> (shortsOpen ? shortsWebView : webView)
                    .performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP));
        }

        /** False while a phone/VoIP call is ringing or active, so we never resume over a call. */
        @JavascriptInterface
        public boolean canAutoResume() {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            return am == null || am.getMode() == AudioManager.MODE_NORMAL;
        }
    }
}
