/*
 * Injected into every YouTube page.
 *
 * 1. Makes the page believe it is always visible / focused, so YouTube never
 *    pauses the video when the app is minimised or the screen is locked.
 * 2. Watches the <video> element and reports play / pause / title to the app
 *    (YTBridge), which drives the media notification and lock-screen controls.
 * 3. Plays with sound: unmutes videos / Shorts that YouTube starts muted
 *    (unless the user muted on purpose).
 * 4. Exposes window.__ytbg so the app can play / pause / seek from the
 *    notification. If the video gets paused right as the app goes to the
 *    background, it is resumed (but never during a phone call, and never
 *    later on, so pauses caused by calls or other music apps are respected).
 */
(function () {
  if (window.__ytbg) return;

  var st = (window.__ytbg = {
    background: false,  // app is minimised / screen locked
    bgSince: 0,         // when the app went to the background
    wantPlay: false,    // the user wants the video to be playing
    resumes: []         // timestamps of automatic resumes (loop guard)
  });

  // ---- 1. Always visible -------------------------------------------------
  function define(obj, prop, value) {
    try {
      Object.defineProperty(obj, prop, {
        configurable: true,
        get: function () { return value; }
      });
    } catch (e) {}
  }
  define(Document.prototype, 'hidden', false);
  define(Document.prototype, 'webkitHidden', false);
  define(Document.prototype, 'visibilityState', 'visible');
  define(Document.prototype, 'webkitVisibilityState', 'visible');
  try { Document.prototype.hasFocus = function () { return true; }; } catch (e) {}

  ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze', 'blur'].forEach(function (type) {
    var block = function (e) {
      // Only swallow page-level events; element blur (e.g. search box) still works.
      if (e.target === window || e.target === document) e.stopImmediatePropagation();
    };
    window.addEventListener(type, block, true);
    document.addEventListener(type, block, true);
  });

  // ---- 2. Report state to the app ---------------------------------------
  function isWatchPage() {
    return /^\/(watch|shorts|live|embed)/.test(location.pathname);
  }

  function videoId() {
    try {
      var u = new URL(location.href);
      var v = u.searchParams.get('v');
      if (v) return v;
      var m = u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{6,})/);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }

  function title() {
    return (document.title || '').replace(/\s*-\s*YouTube$/, '').trim();
  }

  // Muted auto-previews in the home feed are not "real" playback.
  function isPreview(v) {
    return v.muted && !isWatchPage();
  }

  function mainVideo() {
    return document.querySelector('#movie_player video') ||
           document.querySelector('video.html5-main-video') ||
           document.querySelector('video');
  }

  function report(v) {
    if (!v || isPreview(v)) return;
    try {
      YTBridge.onState(
        !v.paused && !v.ended,
        v.currentTime || 0,
        isFinite(v.duration) ? v.duration : 0,
        title(),
        videoId()
      );
    } catch (e) {}
  }

  function tryResume(v) {
    var now = Date.now();
    st.resumes = st.resumes.filter(function (t) { return now - t < 10000; });
    if (st.resumes.length >= 3) { st.wantPlay = false; report(v); return; } // give up, avoid loops
    st.resumes.push(now);
    setTimeout(function () {
      var allowed = true;
      try { allowed = YTBridge.canAutoResume(); } catch (e) {}
      if (!allowed) { st.wantPlay = false; report(v); return; }
      if (v.paused && st.wantPlay) {
        var p = v.play();
        if (p && p.catch) p.catch(function () {});
      }
    }, 300);
  }

  function hook(v) {
    if (v.__ytbgHooked) return;
    v.__ytbgHooked = true;

    v.addEventListener('play', function () {
      if (!isPreview(v)) st.wantPlay = true;
      report(v);
    });
    v.addEventListener('playing', function () { report(v); });
    v.addEventListener('pause', function () {
      if (st.background && st.wantPlay && !v.ended && !isPreview(v) &&
          Date.now() - st.bgSince < 3000) {
        // Paused by the system / page just because we went to the background.
        tryResume(v);
        return;
      }
      if (!isPreview(v)) st.wantPlay = false;
      report(v);
    });
    ['ended', 'seeked', 'loadedmetadata', 'durationchange', 'ratechange'].forEach(function (t) {
      v.addEventListener(t, function () { report(v); });
    });
  }

  var lastKey = '';
  setInterval(function () {
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) hook(vids[i]);
    var v = mainVideo();
    var key = title() + '|' + videoId();
    if (v && key !== lastKey) { lastKey = key; report(v); }
  }, 1000);

  // ---- Sound on by default ------------------------------------------------
  // YouTube's mobile site starts videos and every new Short muted. In this app
  // autoplay with sound is allowed, so unmute automatically, unless the user
  // muted on purpose with the mute button (remembered until they unmute).
  var MUTE_KEY = '__ytUserMuted';
  function userMuted() {
    try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; }
  }
  function setUserMuted(m) {
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) {}
  }

  // YouTube's own saved volume: start unmuted at full volume.
  if (!userMuted()) {
    try {
      var now = Date.now();
      localStorage.setItem('yt-player-volume', JSON.stringify({
        data: JSON.stringify({ volume: 100, muted: false }),
        expiration: now + 30 * 24 * 3600 * 1000, creation: now
      }));
    } catch (e) {}
  }

  function playerOf(v) {
    return v && v.closest ? v.closest('.html5-video-player, #movie_player') : null;
  }

  function isAd(v) {
    var p = playerOf(v);
    return !!p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));
  }

  function soundPage() {
    return /^\/(watch|shorts|live|embed)/.test(location.pathname);
  }

  var unmutes = new WeakMap(); // video -> [src, count] (stop if YouTube keeps re-muting)
  var soundControlTappedAt = 0;
  function ensureSound(v) {
    if (!v || userMuted() || !soundPage() || isAd(v)) return;
    if (Date.now() - soundControlTappedAt < 1000) return; // the user is using the mute button
    if (!v.muted && v.volume > 0) return;
    var rec = unmutes.get(v);
    var src = v.currentSrc || v.src || '';
    if (!rec || rec[0] !== src) rec = [src, 0];
    if (rec[1] >= 4) return;
    rec[1]++;
    unmutes.set(v, rec);
    var p = playerOf(v);
    try { if (p && typeof p.unMute === 'function') p.unMute(); } catch (e) {}
    try { if (p && typeof p.setVolume === 'function' && v.volume === 0) p.setVolume(100); } catch (e) {}
    v.muted = false;
    if (v.volume === 0) v.volume = 1;
  }

  // Taps on a mute / unmute / volume control record what the user wants.
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest(
      '[aria-label], .ytp-mute-button, .ytp-unmute, [class*="mute"], [class*="volume"]') : null;
    if (!t) return;
    var label = ((t.getAttribute && (t.getAttribute('aria-label') || '')) + ' ' + (t.className || '')).toLowerCase();
    if (!/mute|sound|volume/.test(label)) return;
    soundControlTappedAt = Date.now();
    setTimeout(function () {
      var v = mainVideo();
      if (v && !isAd(v)) setUserMuted(v.muted || v.volume === 0);
      soundControlTappedAt = 0; // choice recorded
    }, 300);
  }, true);

  ['play', 'playing', 'loadeddata', 'volumechange'].forEach(function (type) {
    document.addEventListener(type, function (e) {
      if (e.target && e.target.tagName === 'VIDEO') setTimeout(function () { ensureSound(e.target); }, 50);
    }, true);
  });
  setInterval(function () {
    var v = mainVideo();
    if (v && !v.paused) ensureSound(v);
  }, 500);

  // ---- Share / copy link -----------------------------------------------------
  // The WebView has no Web Share API, so YouTube's Share button had nothing to call.
  // Provide it, backed by Android's share sheet; copy-link falls back to the app too.
  try {
    if (!navigator.share && window.YTBridge && YTBridge.share) {
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true,
        value: function (data) {
          data = data || {};
          return new Promise(function (resolve, reject) {
            try { YTBridge.share(String(data.title || ''), String(data.text || ''), String(data.url || location.href)); resolve(); }
            catch (e) { reject(e); }
          });
        }
      });
      Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: function () { return true; } });
    }
  } catch (e) {}
  try {
    if (window.YTBridge && YTBridge.copyText) {
      var clip = navigator.clipboard;
      var nativeWrite = clip && clip.writeText ? clip.writeText.bind(clip) : null;
      var viaApp = function (text) { YTBridge.copyText(String(text)); return Promise.resolve(); };
      var writeText = function (text) { return nativeWrite ? nativeWrite(text).catch(function () { return viaApp(text); }) : viaApp(text); };
      if (clip) Object.defineProperty(clip, 'writeText', { configurable: true, value: writeText });
      else Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: function () { return { writeText: writeText }; } });
    }
  } catch (e) {}

  // ---- 3. Controls used by the app --------------------------------------
  st.setBackground = function (b) {
    b = !!b;
    if (b && !st.background) st.bgSince = Date.now();
    st.background = b;
  };
  st.play = function () {
    var v = mainVideo();
    if (!v) return;
    st.wantPlay = true;
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  };
  st.pause = function () {
    var v = mainVideo();
    st.wantPlay = false;
    if (v) v.pause();
  };
  st.seekBy = function (sec) {
    var v = mainVideo();
    if (!v) return;
    var t = (v.currentTime || 0) + sec;
    if (isFinite(v.duration)) t = Math.min(t, v.duration - 0.5);
    v.currentTime = Math.max(0, t);
  };
  st.seekTo = function (sec) {
    var v = mainVideo();
    if (v) v.currentTime = Math.max(0, sec);
  };
})();
