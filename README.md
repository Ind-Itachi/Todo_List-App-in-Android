# Todo_List-App-in-Android

---

# Satsang Youtube (module `youtube`)

A second app in this project that opens **YouTube as a web page** and keeps the
video playing when the app is minimised or the phone is locked.

## How to run
1. Open the project in Android Studio.
2. In the run-configuration dropdown pick **youtube** (the To-Do app is **app**).
3. Run it on a phone (Android 7.0+). Allow notifications when asked.

## Features
- **Only your channels**: the home screen is a grid of the channels you chose. Videos, Shorts,
  playlists and recommendations from any other channel are removed everywhere (feeds, search,
  "up next", end screens). Opening another channel's video or page shows a
  "This channel isn't in your list" screen, with a button to add that channel.
- **Add a channel**: tap **+ Add channel** and paste a channel link, @handle or any video link
  from the channel, or type the channel's name and pick it from the list. Long-press a tile to remove it.
- **Search my channels**: the search box searches inside each of your channels only.
- Channel pages and videos use the YouTube mobile site (`m.youtube.com`) inside the app.
- **Background playback**: press Home or lock the screen and the video keeps playing.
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
| `HomeScreen`, `ChannelStore`, `YouTubeScraper` | The channel grid, saved channel list, channel lookup and per-channel search. |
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
