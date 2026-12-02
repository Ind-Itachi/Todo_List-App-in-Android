/*
 * Video player helpers for YouTube's watch page.
 *
 * 1. Full screen inside the page. The WebView's own full-screen mode shows only
 *    the element YouTube makes full screen, so YouTube's menus (settings, speed,
 *    quality, captions), which open elsewhere on the page, never appeared.
 *    Instead the player is enlarged to fill the screen within the page and the
 *    app hides the system bars and turns the screen; everything stays visible.
 * 2. A liquid-glass settings panel for the player's settings button: playback
 *    speed, captions, quality, loop, and "More YouTube settings" (YouTube's own).
 * 3. The captions (CC) button switches captions on / off directly.
 *
 * Talks to the app through YTBridge.enterFullscreen(orientation) /
 * exitFullscreen() / lockOrientation(orientation).
 */
(function () {
  if (window.__sgPlayer) return;
  var path = location.pathname;
  if (!/youtube\.com$/.test(location.hostname) || /^\/(embed\/|satsang-)/.test(path)) { window.__sgPlayer = {}; return; }

  function bridge(name, arg) {
    try { if (window.YTBridge && YTBridge[name]) { if (arg === undefined) YTBridge[name](); else YTBridge[name](arg); } } catch (e) {}
  }

  // ---- 1. Full screen inside the page --------------------------------------------
  var fsEl = null, fromRotation = false, neutralised = [];
  var TRAP_PROPS = ['transform', 'filter', 'backdrop-filter', '-webkit-backdrop-filter', 'contain', 'will-change', 'perspective'];

  function fire() {
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
      try { document.dispatchEvent(new Event(t, { bubbles: true })); } catch (e) {}
    });
    [60, 300, 700].forEach(function (ms) { setTimeout(function () { window.dispatchEvent(new Event('resize')); }, ms); });
  }

  function videoIn(el) { return (el && el.querySelector && el.querySelector('video')) || document.querySelector('video'); }
  function isPortraitVideo(el) { var v = videoIn(el); return !!v && v.videoHeight > v.videoWidth; }

  // A fixed element is trapped inside any ancestor with a transform / filter etc.;
  // switch those off while full screen and put them back afterwards.
  function freeFromAncestors(el) {
    for (var a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      var cs = getComputedStyle(a);
      var traps = cs.transform !== 'none' || cs.filter !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none') ||
        (cs.contain && cs.contain !== 'none') || /transform|filter/.test(cs.willChange || '') || cs.perspective !== 'none';
      if (!traps) continue;
      var before = {};
      TRAP_PROPS.forEach(function (p) { before[p] = [a.style.getPropertyValue(p), a.style.getPropertyPriority(p)]; });
      neutralised.push([a, before]);
      a.style.setProperty('transform', 'none', 'important');
      a.style.setProperty('filter', 'none', 'important');
      a.style.setProperty('backdrop-filter', 'none', 'important');
      a.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
      a.style.setProperty('contain', 'none', 'important');
      a.style.setProperty('will-change', 'auto', 'important');
      a.style.setProperty('perspective', 'none', 'important');
    }
  }
  function restoreAncestors() {
    neutralised.forEach(function (entry) {
      var a = entry[0], before = entry[1];
      TRAP_PROPS.forEach(function (p) {
        if (before[p][0]) a.style.setProperty(p, before[p][0], before[p][1]);
        else a.style.removeProperty(p);
      });
    });
    neutralised = [];
  }

  function enter(el, how) {
    if (!el || !el.setAttribute) return Promise.reject(new TypeError('No element'));
    if (fsEl === el) return Promise.resolve();
    if (fsEl) leave(true);
    fsEl = el;
    fromRotation = how === 'auto';
    el.setAttribute('data-sg-fs', '');
    document.documentElement.classList.add('__sgFs');
    freeFromAncestors(el);
    bridge('enterFullscreen', how || (isPortraitVideo(el) ? 'portrait' : 'landscape'));
    fire();
    return Promise.resolve();
  }

  function leave(silent) {
    if (!fsEl) return Promise.resolve();
    closeSheet();
    fsEl.removeAttribute('data-sg-fs');
    fsEl = null;
    fromRotation = false;
    document.documentElement.classList.remove('__sgFs');
    restoreAncestors();
    if (!silent) bridge('exitFullscreen');
    fire();
    return Promise.resolve();
  }

  function define(proto, name, value) {
    try { Object.defineProperty(proto, name, { configurable: true, writable: true, value: value }); } catch (e) {}
  }
  function getter(proto, name, fn) {
    try { Object.defineProperty(proto, name, { configurable: true, get: fn }); } catch (e) {}
  }
  ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen'].forEach(function (n) {
    define(Element.prototype, n, function () { return enter(this); });
  });
  ['exitFullscreen', 'webkitExitFullscreen', 'webkitCancelFullScreen'].forEach(function (n) {
    define(Document.prototype, n, function () { return leave(false); });
  });
  ['fullscreenElement', 'webkitFullscreenElement', 'webkitCurrentFullScreenElement'].forEach(function (n) {
    getter(Document.prototype, n, function () { return fsEl; });
  });
  ['webkitIsFullScreen', 'fullscreen'].forEach(function (n) { getter(Document.prototype, n, function () { return !!fsEl; }); });
  ['fullscreenEnabled', 'webkitFullscreenEnabled'].forEach(function (n) { getter(Document.prototype, n, function () { return true; }); });
  try {
    if (screen.orientation) {
      define(Object.getPrototypeOf(screen.orientation), 'lock', function (o) { bridge('lockOrientation', String(o || 'any')); return Promise.resolve(); });
      define(Object.getPrototypeOf(screen.orientation), 'unlock', function () { bridge('lockOrientation', 'any'); });
    }
  } catch (e) {}

  function playerBox() {
    return document.querySelector('#player-container-id, .player-container, ytm-player, #movie_player, .html5-video-player');
  }

  // ---- 2. Glass settings panel --------------------------------------------------
  function playerApi() {
    var p = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    return p || null;
  }
  function has(p, fn) { return p && typeof p[fn] === 'function'; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  var QUALITY = { highres: '4320p', hd2880: '2880p', hd2160: '2160p', hd1440: '1440p', hd1080: '1080p', hd720: '720p',
    large: '480p', medium: '360p', small: '240p', tiny: '144p', auto: 'Auto' };

  var sheet = null, scrim = null;
  function closeSheet() {
    if (!sheet) return;
    var s = sheet, sc = scrim;
    sheet = scrim = null;
    s.classList.remove('on');
    sc.classList.remove('on');
    setTimeout(function () { s.remove(); sc.remove(); }, 300);
  }

  function chipRow(box, title, options, isOn, pick) {
    var row = el('div', 'sg-row');
    row.appendChild(el('div', 'sg-label', title));
    var chips = el('div', 'sg-chips');
    options.forEach(function (o) {
      var c = el('div', 'sg-chip' + (isOn(o.value) ? ' on' : ''), o.label);
      c.addEventListener('click', function (e) {
        e.stopPropagation();
        pick(o.value);
        Array.prototype.forEach.call(chips.children, function (x) { x.classList.remove('on'); });
        c.classList.add('on');
      });
      chips.appendChild(c);
    });
    row.appendChild(chips);
    box.appendChild(row);
    return chips;
  }

  function captionTracks(p) {
    try { return (has(p, 'getOption') && p.getOption('captions', 'tracklist')) || []; } catch (e) { return []; }
  }
  function currentTrack(p) {
    try { return (has(p, 'getOption') && p.getOption('captions', 'track')) || {}; } catch (e) { return {}; }
  }
  function captionsOff(p) {
    try { if (has(p, 'setOption')) p.setOption('captions', 'track', {}); } catch (e) {}
    try { if (has(p, 'unloadModule')) p.unloadModule('captions'); } catch (e) {}
  }
  function captionsOn(p, track) {
    try { if (has(p, 'loadModule')) p.loadModule('captions'); } catch (e) {}
    try { if (has(p, 'setOption') && track) p.setOption('captions', 'track', track); } catch (e) {}
  }

  var lastGear = null, bypass = false;
  function openSheet(gear) {
    closeSheet();
    lastGear = gear || null;
    var p = playerApi(), v = videoIn(fsEl || p);
    scrim = el('div', 'sg-scrim');
    sheet = el('div', 'sg-sheet');
    sheet.appendChild(el('div', 'sg-grab'));

    // Playback speed
    var rates = (has(p, 'getAvailablePlaybackRates') && p.getAvailablePlaybackRates()) || [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    var rate = (has(p, 'getPlaybackRate') && p.getPlaybackRate()) || (v && v.playbackRate) || 1;
    chipRow(sheet, 'Playback speed', rates.map(function (r) { return { value: r, label: r === 1 ? 'Normal' : r + '×' }; }),
      function (r) { return r === rate; },
      function (r) { if (has(p, 'setPlaybackRate')) p.setPlaybackRate(r); else if (v) v.playbackRate = r; toast('Speed ' + (r === 1 ? 'normal' : r + '×')); });

    // Captions (its own slot, so it stays second even when the list arrives later)
    var capSlot = el('div');
    sheet.appendChild(capSlot);
    var tracks = captionTracks(p);
    var buildCaptions = function (known) {
      tracks = known || captionTracks(p);
      var cur = currentTrack(p);
      var opts = [{ value: null, label: 'Off' }].concat(tracks.map(function (t) {
        return { value: t, label: t.displayName || t.languageName || t.languageCode || 'Captions' };
      }));
      chipRow(capSlot, 'Captions', opts,
        function (t) { return t === null ? !cur.languageCode : !!(t && cur.languageCode && t.languageCode === cur.languageCode && t.kind === cur.kind); },
        function (t) { if (t) { captionsOn(p, t); toast('Captions: ' + (t.displayName || t.languageCode)); } else { captionsOff(p); toast('Captions off'); } });
    };
    if (!tracks.length && has(p, 'loadModule')) {
      // The caption list is only filled once the captions module is loaded.
      var wasOn = !!currentTrack(p).languageCode;
      try { p.loadModule('captions'); } catch (e) {}
      setTimeout(function () {
        var list = captionTracks(p); // read before switching captions back off
        if (!wasOn) captionsOff(p);
        if (sheet) { buildCaptions(list); reorder(); }
      }, 350);
    } else {
      buildCaptions();
    }

    // Quality
    var levels = (has(p, 'getAvailableQualityLevels') && p.getAvailableQualityLevels()) || [];
    if (levels.length) {
      var curQ = (has(p, 'getPlaybackQuality') && p.getPlaybackQuality()) || 'auto';
      if (levels.indexOf('auto') < 0) levels = levels.concat(['auto']);
      chipRow(sheet, 'Quality', levels.map(function (q) { return { value: q, label: QUALITY[q] || q }; }),
        function (q) { return q === curQ; },
        function (q) {
          try { if (has(p, 'setPlaybackQualityRange')) p.setPlaybackQualityRange(q, q); } catch (e) {}
          try { if (has(p, 'setPlaybackQuality')) p.setPlaybackQuality(q); } catch (e) {}
          toast('Quality ' + (QUALITY[q] || q));
        });
    }

    // Loop + YouTube's own settings
    chipRow(sheet, 'Loop video', [{ value: false, label: 'Off' }, { value: true, label: 'On' }],
      function (on) { return !!(v && v.loop) === on; },
      function (on) { if (v) v.loop = on; try { if (has(p, 'setLoop')) p.setLoop(on); } catch (e) {} });
    if (lastGear) {
      var more = el('div', 'sg-more', 'More YouTube settings');
      more.addEventListener('click', function (e) {
        e.stopPropagation();
        var g = lastGear;
        closeSheet();
        bypass = true;
        try { g.click(); } finally { setTimeout(function () { bypass = false; }, 0); }
      });
      sheet.appendChild(more);
    }

    function reorder() {
      // keep "More YouTube settings" last
      var m = sheet.querySelector('.sg-more');
      if (m) sheet.appendChild(m);
    }
    reorder();
    scrim.addEventListener('click', closeSheet);
    var host = document.body || document.documentElement;
    host.appendChild(scrim);
    host.appendChild(sheet);
    requestAnimationFrame(function () { scrim.classList.add('on'); sheet.classList.add('on'); });
  }

  var toastEl = null, toastTimer = null;
  function toast(msg) {
    if (!toastEl) { toastEl = el('div', 'sg-toast'); (document.body || document.documentElement).appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 1600);
  }

  // ---- 3. Intercept the player's settings / speed / captions buttons ---------------
  function labelOf(b) {
    return ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.className && b.className.baseVal === undefined ? b.className : '')).toLowerCase();
  }
  document.addEventListener('click', function (e) {
    if (bypass) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.sg-sheet')) return;
    var b = t.closest('button, [role="button"], .icon-button');
    if (!b || !b.closest('.html5-video-player, #movie_player, #player-control-overlay, ytm-custom-control, .player-controls-top, ' +
        '.player-controls-content, [data-sg-fs]')) return;
    var label = labelOf(b);
    var p = playerApi();
    if (/setting|speed|quality/.test(label)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSheet(/setting/.test(label) ? b : null);
    } else if (/caption|subtitle|\bcc\b/.test(label) && has(p, 'loadModule') && has(p, 'setOption')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      var cur = currentTrack(p);
      if (cur.languageCode) { captionsOff(p); toast('Captions off'); }
      else {
        captionsOn(p, null);
        setTimeout(function () {
          var tracks = captionTracks(p);
          var lang = (navigator.language || 'en').slice(0, 2);
          var pick = tracks.filter(function (x) { return x.languageCode && x.languageCode.indexOf(lang) === 0; })[0] || tracks[0];
          if (pick) { captionsOn(p, pick); toast('Captions: ' + (pick.displayName || pick.languageCode)); }
          else { captionsOff(p); toast('No captions for this video'); }
        }, 300);
      }
    }
  }, true);

  // ---- Styles ---------------------------------------------------------------------
  var css = [
    '[data-sg-fs] { position: fixed !important; inset: 0 !important; left: 0 !important; top: 0 !important; width: 100vw !important;',
    '  height: 100vh !important; max-width: none !important; max-height: none !important; margin: 0 !important;',
    '  z-index: 2147483000 !important; background: #000 !important; }',
    '[data-sg-fs] .html5-video-player, [data-sg-fs]#movie_player, [data-sg-fs] #movie_player, [data-sg-fs] .html5-video-container,',
    '[data-sg-fs] .player-size, [data-sg-fs] .player-container { width: 100% !important; height: 100% !important; max-height: none !important; }',
    '[data-sg-fs] video { width: 100% !important; height: 100% !important; left: 0 !important; top: 0 !important; object-fit: contain !important; }',
    'html.__sgFs, html.__sgFs body { overflow: hidden !important; }',
    'html.__sgFs bottom-sheet-container, html.__sgFs .bottom-sheet-container, html.__sgFs ytm-bottom-sheet-renderer,',
    'html.__sgFs tp-yt-iron-dropdown, html.__sgFs ytm-menu-popup-renderer, html.__sgFs .dialog-container, html.__sgFs ytm-dialog,',
    'html.__sgFs .ytm-popup-container, html.__sgFs .menu-container { z-index: 2147483500 !important; }',

    '.sg-scrim { position: fixed; inset: 0; z-index: 2147483600; background: rgba(12,9,7,.45); opacity: 0; transition: opacity .25s; }',
    '.sg-scrim.on { opacity: 1; }',
    '.sg-sheet { position: fixed; z-index: 2147483601; left: 50%; bottom: 10px; width: min(560px, calc(100vw - 20px)); max-height: 80vh;',
    '  overflow-y: auto; transform: translate(-50%, 115%); transition: transform .35s cubic-bezier(.2,.8,.2,1);',
    '  padding: 10px 18px 16px; border-radius: 26px; color: #F4E8D4; font-family: Roboto, Arial, sans-serif;',
    '  background: rgba(30,22,16,.74); -webkit-backdrop-filter: blur(22px) saturate(170%); backdrop-filter: blur(22px) saturate(170%);',
    '  border: 1px solid rgba(244,232,212,.14); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 20px 50px -18px rgba(0,0,0,.8); }',
    '.sg-sheet.on { transform: translate(-50%, 0); }',
    '.sg-grab { width: 40px; height: 4px; border-radius: 2px; background: rgba(244,232,212,.3); margin: 0 auto 8px; }',
    '.sg-row { padding: 10px 0; border-top: 1px solid rgba(244,232,212,.08); }',
    '.sg-grab + .sg-row { border-top: 0; }',
    '.sg-label { font-size: 13px; color: rgba(244,232,212,.66); margin-bottom: 8px; }',
    '.sg-chips { display: flex; flex-wrap: wrap; gap: 8px; }',
    '.sg-chip { padding: 8px 14px; border-radius: 18px; font-size: 14px; background: rgba(244,232,212,.08);',
    '  border: 1px solid rgba(244,232,212,.12); transition: transform .15s cubic-bezier(.2,.8,.2,1), background .2s; cursor: pointer; }',
    '.sg-chip:active { transform: scale(.92); }',
    '.sg-chip.on { background: linear-gradient(135deg, #FFC27A, #FF9933 55%, #E07A12); color: #0C0907; border-color: transparent; font-weight: 600; }',
    '.sg-more { margin-top: 6px; padding: 12px 4px 2px; font-size: 14px; color: #FFB866; border-top: 1px solid rgba(244,232,212,.08); cursor: pointer; }',
    '.sg-toast { position: fixed; z-index: 2147483602; left: 50%; top: 18px; transform: translate(-50%, -20px); opacity: 0;',
    '  padding: 9px 16px; border-radius: 18px; font: 14px Roboto, Arial, sans-serif; color: #F4E8D4; pointer-events: none;',
    '  background: rgba(30,22,16,.72); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);',
    '  border: 1px solid rgba(244,232,212,.14); transition: all .3s cubic-bezier(.2,.8,.2,1); }',
    '.sg-toast.on { opacity: 1; transform: translate(-50%, 0); }'
  ].join('\n');
  function addStyle() {
    var parent = document.head || document.documentElement;
    if (!parent) { setTimeout(addStyle, 10); return; }
    if (document.getElementById('__sgPlayerStyle')) return;
    var s = document.createElement('style');
    s.id = '__sgPlayerStyle';
    s.textContent = css;
    parent.appendChild(s);
  }
  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);

  // ---- Mini player support -------------------------------------------------------------
  // Tell the app where the video is on the page (so a drag on it can shrink it into
  // the mini player). Sent only when it changes.
  var lastRect = '';
  function reportRect() {
    var r = null;
    if (/^\/(watch|live\/)/.test(location.pathname) && !fsEl) {
      var box = document.querySelector('#player-container-id, .player-container, #movie_player, .html5-video-player');
      if (box) {
        var b = box.getBoundingClientRect();
        if (b.width > 0 && b.height > 0 && b.bottom > 0) r = b;
      }
    }
    var key = r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '0';
    if (key === lastRect) return;
    lastRect = key;
    try {
      if (r) YTBridge.onPlayerRect(r.left, r.top, r.width, r.height);
      else YTBridge.onPlayerRect(0, 0, 0, 0);
    } catch (e) {}
  }
  setInterval(reportRect, 400);
  var rectQueued = false;
  window.addEventListener('scroll', function () {
    if (rectQueued) return;
    rectQueued = true;
    requestAnimationFrame(function () { rectQueued = false; reportRect(); });
  }, { passive: true });

  // In the browsing view (under the mini player), a tapped video plays in the player.
  var browseView = false;
  try { browseView = !!(window.YTBridge && YTBridge.isBrowseView && YTBridge.isBrowseView()); } catch (e) {}
  if (browseView) {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href*="/watch?"], a[href^="/live/"]') : null;
      if (!a) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try { YTBridge.playVideo(new URL(a.getAttribute('href'), location.href).href); } catch (err) {}
    }, true);
  }

  // ---- Called by the app --------------------------------------------------------------
  window.__sgPlayer = {
    // Phone turned sideways while a video plays: go full screen, follow the sensor.
    enterFromRotation: function () {
      if (fsEl || !/^\/(watch|live)/.test(location.pathname)) return false;
      var v = document.querySelector('video');
      if (!v || v.paused) return false;
      var box = playerBox();
      if (!box) return false;
      enter(box, 'auto');
      return true;
    },
    exitIfFromRotation: function () { if (fsEl && fromRotation) leave(false); },
    exit: function () { return leave(false); },
    isFullscreen: function () { return !!fsEl; },
    openSettings: function () { openSheet(null); }
  };
})();
