# Todo_List-App-in-Android

---

# Satsang Youtube (module `youtube`)

A second app in this project that opens **YouTube as a web page** and keeps the
video playing when the app is minimised or the phone is locked.

## Updates
Every GitHub build is signed with the same key (kept in GitHub's build cache) and gets a higher
version number, so a new APK installs **over** the old app as an update: no uninstall, and you stay
signed in. If the build cache is ever cleared (GitHub removes caches unused for 7 days), the next
build gets a new key and that one time you'd need to uninstall first.

## How to run
1. Open the project in Android Studio.
2. In the run-configuration dropdown pick **youtube** (the To-Do app is **app**).
3. Run it on a phone (Android 7.0+). Allow notifications when asked.

## Features
- **YouTube's own interface, subscriptions only**: once signed in, the app opens YouTube's Home,
  Subscriptions and You tabs, filtered to channels you are subscribed to: nothing else. Home keeps
  only suggestions from your subscriptions, drops community posts, surveys and empty shelves, and
  mixes in the latest videos from your Subscriptions feed so it stays full of videos.
- **Satsang Shorts player**: Shorts open in the app's own full-screen player with only Shorts from
  your subscriptions (newest first, then recent ones from each channel, mixed). The next Short is
  pre-loaded so swipes start instantly; the video moves with your finger; tap to pause, drag the
  progress bar to seek, mute, open the channel; Shorts that can't play are dropped automatically.
- **Search your subscriptions**: YouTube's search box opens the app's Search screen, which combines
  YouTube's own ranking (subscribed channels only) with a search inside every subscribed channel,
  shows results as they arrive, highlights your words, lists matching channels and recent searches.
- **Like / Share / Settings**: Share on YouTube's pages and in Shorts opens Android's share sheet
  (share-to-app links work too); the Shorts player has Like (synced with your account), Share and
  Settings (speed, replay or play next, sound).
- **Full-screen player**: full screen now happens inside the page, so YouTube's menus still show; the
  settings button opens a glass panel (speed, captions, quality, loop, More YouTube settings), the CC
  button switches captions directly, and turning the phone sideways while a video plays goes full screen.
- **Mini player**: drag a playing video down (or press Back) and it shrinks into a glass mini player
  above the tabs while it keeps playing; browse, scroll, search and open Shorts meanwhile. Tap it (or
  swipe it up) to open it again; ✕ stops it. A video tapped while browsing opens in the player.
- **Liquid glass, cinematic dark saffron**: four colours (night ink `#0C0907`, smoked umber `#1E1610`,
  deep saffron `#FF9933`, temple ivory `#F4E8D4`); a slowly drifting saffron light behind frosted-glass
  bars, chips, menus and cards; feed items rise in and react to scrolling; everything presses in when
  touched with a saffron ripple; pull down to refresh; animated loading screen.
- **Can't sign in?** Google sometimes blocks sign-in inside apps. Use *Import your subscriptions file*:
  export *YouTube → subscriptions* from takeout.google.com, unzip it and pick `subscriptions.csv`.
- **Search my channels**: the search box searches inside each of your channels only.
- Channel pages and videos use the YouTube mobile site (`m.youtube.com`) inside the app.
- **Background playback**: press Home or lock the screen and the video keeps playing.
- **Sound on**: videos and Shorts play with sound (YouTube's mobile site starts them muted). If you
  mute on purpose with the mute button, the app remembers until you unmute.
- **Ad blocking**: video ads are removed before they are scheduled; any that slip through are muted and skipped instantly. Ad banners and promoted feed items are hidden.
- Media notification + lock-screen controls: play/pause, back 10 s, forward 10 s, seek bar, close.
- Video thumbnail and title on the lock screen.
- Pauses for phone calls and resumes after; pauses when another app starts playing music.
- Full-screen video (rotates to landscape).
- Back button goes back in YouTube; on the first page it minimises the app instead of closing it.
- Share a YouTube link to the app (or open one with it) to play it directly.

## How background playback works
| Piece | What it does |
|---|---|
| `BackgroundWebView` | Always reports itself as visible, so Chromium never suspends the page. |
| `MainActivity` | Never calls `webView.onPause()` / `pauseTimers()`; keeps the renderer at high priority. |
| `assets/background_play.js` | Makes `document.hidden` always `false`, blocks `visibilitychange`, and resumes the video if something pauses it while the app is in the background. Reports state to the app. |
| `HomeScreen`, `ChannelStore`, `YouTubeScraper`, `TakeoutImport` | The channel grid, saved subscription list, per-channel search and the Takeout file import. |
| `assets/subscriptions.js` | Reads the signed-in user's subscriptions (and recent subscription Shorts) with YouTube's own web API. |
| `assets/theme.js` | Liquid glass, cinematic dark saffron look and touch / scroll animations for YouTube's pages. |
| `assets/shorts.html` | The app's Shorts player (subscriptions only, pre-loading, like / share / settings, glass controls). |
| `PlayerHost`, `MiniGeometry` | Drag-to-minimise gesture, touch pass-through around the mini player, the shrink geometry. |
| `assets/player.js` | Full screen inside the page, glass player settings (speed / captions / quality / loop), CC button. |
| `assets/search.html` | The app's Search screen (YouTube search + search inside every subscribed channel). |
| `assets/channel_filter.js` | Removes other channels' videos from YouTube's data and blocks their pages / videos. |
| `assets/adblock.js` + `isAdRequest()` | Strip ad data from YouTube's responses, skip leftover ads, hide ad elements, and block ad servers. |
| `PlaybackService` | Foreground service (`mediaPlayback`) with a wake lock + Wi-Fi lock, media session, notification and audio focus. |

## Tips
- Swiping the app away from Recents, or pressing **Close** in the notification, stops playback.
- Some phones (Xiaomi, Oppo, Vivo, Samsung…) kill background apps aggressively. If playback
  stops after a while, set the app's battery usage to **Unrestricted** in *App info → Battery*.
- Google sign-in may be blocked in some WebView versions; the app works fine without signing in.
- Background playback of YouTube outside YouTube Premium is against YouTube's Terms of Service —
  this is intended for personal use.
