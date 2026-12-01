/*
 * "Subscriptions only" filter, injected into every YouTube page.
 *
 * - Removes videos, Shorts, playlists, mixes and channels that don't belong to
 *   one of the user's subscribed channels from YouTube's data: the Home feed,
 *   search results, related / up-next videos, end screens. Pages of a
 *   subscribed channel and the Subscriptions feed are left as they are.
 * - Shorts: keeps a list of Shorts known to be from subscribed channels, limits
 *   the Shorts swipe sequence to those, and skips any other Short.
 * - Blocks playback of videos from other channels and blocks other channels'
 *   pages, showing a "Not in your subscriptions" screen instead.
 * - When the app is in "native home" mode (not signed in), sends YouTube's
 *   home page and search box to the app's own screens.
 *
 * The allowed channel IDs (the user's subscriptions) come from the app
 * (YTBridge.allowedChannelIds()). Relies on window.__ytDataHooks (adblock.js).
 */
(function () {
  if (window.__ytChannelFilter) return;
  window.__ytChannelFilter = true;

  var UC = /^UC[\w-]{22}$/;
  var VIDEO_ID = /^[\w-]{11}$/;

  // ---- Allowed channels ---------------------------------------------------
  var allowedCache = null, allowedAt = 0;
  function allowed() {
    var now = Date.now();
    if (!allowedCache || now - allowedAt > 1500) {
      try { allowedCache = new Set(JSON.parse(YTBridge.allowedChannelIds())); }
      catch (e) { allowedCache = allowedCache || new Set(); }
      allowedAt = now;
    }
    return allowedCache;
  }
  function isAllowed(id) { return !!id && allowed().has(id); }

  function nativeHome() {
    try { return !!YTBridge.useNativeHome(); } catch (e) { return false; }
  }

  // ---- Shorts known to be from subscribed channels ------------------------
  var SHORTS_KEY = '__ytSubShorts';
  var knownShorts = [];
  try { knownShorts = JSON.parse(sessionStorage.getItem(SHORTS_KEY) || '[]'); } catch (e) {}
  var knownSet = new Set(knownShorts);

  function addShorts(ids) {
    var added = false;
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (VIDEO_ID.test(id) && !knownSet.has(id)) {
        knownSet.add(id);
        knownShorts.push(id);
        added = true;
      }
    }
    if (added) {
      if (knownShorts.length > 400) knownShorts = knownShorts.slice(-400);
      try { sessionStorage.setItem(SHORTS_KEY, JSON.stringify(knownShorts)); } catch (e) {}
    }
  }

  window.__ytShorts = {
    add: addShorts,
    has: function (id) { return knownSet.has(id); },
    list: function () { return knownShorts.slice(); }
  };

  // Video IDs of Shorts inside some data (reelWatchEndpoint.videoId, reelItemRenderer.videoId).
  function collectShortIds(o, depth, out) {
    if (!o || typeof o !== 'object' || depth > 40) return out;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) collectShortIds(o[i], depth + 1, out);
      return out;
    }
    if (o.reelWatchEndpoint && typeof o.reelWatchEndpoint.videoId === 'string') out.push(o.reelWatchEndpoint.videoId);
    if (o.reelItemRenderer && typeof o.reelItemRenderer.videoId === 'string') out.push(o.reelItemRenderer.videoId);
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        collectShortIds(o[k], depth + 1, out);
      }
    }
    return out;
  }

  // ---- Which channel / feed does some data belong to? ----------------------
  var pathChannel = {};      // '/@handle' -> 'UC...'
  var blockedVideos = {};    // videoId -> channelId

  function channelPathKey(pathname) {
    var m = pathname.match(/^\/channel\/(UC[\w-]{22})/);
    if (m) return '/channel/' + m[1];
    m = pathname.match(/^\/(@[^\/?#]+|c\/[^\/?#]+|user\/[^\/?#]+)/i);
    if (!m) return null;
    try { return '/' + decodeURIComponent(m[1]).toLowerCase(); } catch (e) { return '/' + m[1].toLowerCase(); }
  }

  function channelOfPath(pathname) {
    var key = channelPathKey(pathname);
    if (!key) return null;
    if (key.indexOf('/channel/') === 0) return key.substring(9);
    return pathChannel[key] || null;
  }

  function collectIds(o, depth, out) {
    if (!o || typeof o !== 'object' || depth > 20 || out.length > 8) return out;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) collectIds(o[i], depth + 1, out);
      return out;
    }
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var v = o[k];
      if (typeof v === 'string') {
        if ((k === 'browseId' || k === 'channelId' || k === 'externalChannelId') && UC.test(v)) out.push(v);
      } else if (v && typeof v === 'object') {
        collectIds(v, depth + 1, out);
      }
    }
    return out;
  }

  // Learns '/@handle' -> channel id from channel page data; returns the page's channel.
  function contextChannel(o) {
    var md = o.metadata && o.metadata.channelMetadataRenderer;
    if (md && md.externalId) {
      [md.vanityChannelUrl, md.channelUrl].forEach(function (u) {
        if (!u) return;
        try {
          var k = channelPathKey(new URL(u).pathname);
          if (k) pathChannel[k] = md.externalId;
        } catch (e) {}
      });
      return md.externalId;
    }
    // Playlist pages: the owner is in the header.
    if (o.header) {
      var ids = collectIds(o.header, 0, []);
      if (ids.length) return ids[0];
    }
    return null;
  }

  // The selected tab's browseId of a page response, e.g. 'FEsubscriptions', 'FEwhat_to_watch'.
  function selectedBrowseId(o, depth) {
    if (!o || typeof o !== 'object' || depth > 8) return null;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) {
        var r = selectedBrowseId(o[i], depth + 1);
        if (r) return r;
      }
      return null;
    }
    var t = o.tabRenderer;
    if (t && t.selected && t.endpoint && t.endpoint.browseEndpoint) return t.endpoint.browseEndpoint.browseId;
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        var found = selectedBrowseId(o[k], depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  // ---- Filtering lists of videos ------------------------------------------
  var ITEM_KEYS = [
    'videoRenderer', 'compactVideoRenderer', 'gridVideoRenderer', 'videoWithContextRenderer',
    'playlistVideoRenderer', 'playlistPanelVideoRenderer', 'reelItemRenderer',
    'shortsLockupViewModel', 'lockupViewModel', 'playlistRenderer', 'compactPlaylistRenderer',
    'gridPlaylistRenderer', 'radioRenderer', 'compactRadioRenderer', 'channelRenderer',
    'gridChannelRenderer', 'movieRenderer', 'compactMovieRenderer', 'backstagePostThreadRenderer',
    'postRenderer', 'endscreenElementRenderer', 'cardRenderer', 'compactStationRenderer'
  ];

  function itemBody(el) {
    if (!el || typeof el !== 'object' || Array.isArray(el)) return null;
    var c = el.richItemRenderer ? el.richItemRenderer.content : el;
    if (!c || typeof c !== 'object') return null;
    for (var i = 0; i < ITEM_KEYS.length; i++) {
      if (Object.prototype.hasOwnProperty.call(c, ITEM_KEYS[i])) return c[ITEM_KEYS[i]] || {};
    }
    return null;
  }

  /**
   * lenient = data YouTube already limits to subscriptions (Subscriptions feed):
   * items without channel info are kept there.
   */
  function keepItem(body, lenient) {
    var ids = collectIds(body, 0, []);
    if (ids.length) {
      for (var i = 0; i < ids.length; i++) if (isAllowed(ids[i])) return true;
      return false; // another channel
    }
    if (lenient) return true;
    // No channel info (Shorts shelves, mixes): keep only Shorts known to be subscribed.
    var shorts = collectShortIds(body, 0, []);
    for (var j = 0; j < shorts.length; j++) if (knownSet.has(shorts[j])) return true;
    return false;
  }

  function filterLists(o, depth, lenient) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = o.length - 1; i >= 0; i--) {
        var body = itemBody(o[i]);
        if (body) {
          if (!keepItem(body, lenient)) o.splice(i, 1);
        } else {
          filterLists(o[i], depth + 1, lenient);
        }
      }
      return;
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k)) filterLists(o[k], depth + 1, lenient);
    }
  }

  // ---- Shorts swipe sequence ----------------------------------------------
  function entryVideoId(e) {
    var ep = e && e.command && e.command.reelWatchEndpoint;
    return ep && ep.videoId;
  }

  /** Keeps only subscribed Shorts in a reel sequence and tops it up with known ones. */
  function filterReelSequence(o) {
    if (!Array.isArray(o.entries) || !o.entries.length || !entryVideoId(o.entries[0])) return false;
    var template = JSON.stringify(o.entries[0]);
    var current = currentVideoId();
    var present = new Set();
    o.entries = o.entries.filter(function (e) {
      var id = entryVideoId(e);
      var keep = id && knownSet.has(id) && id !== current;
      if (keep) present.add(id);
      return keep;
    });
    var seen = watchedShorts();
    for (var i = 0; i < knownShorts.length && o.entries.length < 30; i++) {
      var id = knownShorts[i];
      if (present.has(id) || id === current || seen.has(id)) continue;
      try {
        var entry = JSON.parse(template);
        entry.command.reelWatchEndpoint.videoId = id;
        delete entry.command.reelWatchEndpoint.playerParams;
        o.entries.push(entry);
        present.add(id);
      } catch (e) {}
    }
    return true;
  }

  // ---- Blocking videos from other channels --------------------------------
  function checkPlayerResponses(o, depth) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 4) return;
    var vd = o.videoDetails;
    if (vd && vd.videoId && (o.playabilityStatus || o.streamingData)) {
      if (isAllowed(vd.channelId)) {
        delete blockedVideos[vd.videoId];
        if (location.pathname.indexOf('/shorts') === 0 || vd.isShortsEligible) addShorts([vd.videoId]);
      } else {
        blockedVideos[vd.videoId] = vd.channelId || '';
        delete o.streamingData; // makes the video unplayable
      }
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        checkPlayerResponses(o[k], depth + 1);
      }
    }
  }

  function onData(o) {
    if (!o || typeof o !== 'object') return;
    checkPlayerResponses(o, 0);
    if (filterReelSequence(o)) return;

    var ctx = contextChannel(o);
    if (ctx) {
      if (isAllowed(ctx)) {
        // A subscribed channel's own page: keep everything, remember its Shorts.
        addShorts(collectShortIds(o, 0, []));
        return;
      }
      filterLists(o, 0, false);
      return;
    }

    var feed = o.contents ? selectedBrowseId(o.contents, 0)
      : (location.pathname === '/feed/subscriptions' ? 'FEsubscriptions' : null);
    if (feed === 'FEsubscriptions') {
      // YouTube's Subscriptions feed already holds only subscribed channels.
      filterLists(o, 0, true);
      addShorts(collectShortIds(o, 0, []));
      return;
    }

    // A continuation (more items while scrolling) on a subscribed channel's page.
    if (!o.contents) {
      var cur = channelOfPath(location.pathname);
      if (isAllowed(cur)) {
        addShorts(collectShortIds(o, 0, []));
        return;
      }
    }
    filterLists(o, 0, false);
  }

  (window.__ytDataHooks = window.__ytDataHooks || []).push(onData);
  window.__ytChannelFilterData = onData; // for tests

  // ---- Block screen, Shorts skipping, redirects ---------------------------
  function currentVideoId() {
    try {
      var u = new URL(location.href);
      var v = u.searchParams.get('v');
      if (v) return v;
      var m = u.pathname.match(/^\/shorts\/([\w-]+)/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  var WATCHED_KEY = '__ytWatchedShorts';
  function watchedShorts() {
    try { return new Set(JSON.parse(sessionStorage.getItem(WATCHED_KEY) || '[]')); } catch (e) { return new Set(); }
  }
  function markWatched(id) {
    var s = watchedShorts();
    s.add(id);
    try { sessionStorage.setItem(WATCHED_KEY, JSON.stringify(Array.from(s).slice(-400))); } catch (e) {}
  }

  /** The next subscribed Short to show instead of a blocked one, or null. */
  function nextShort(skip) {
    var seen = watchedShorts();
    for (var i = 0; i < knownShorts.length; i++) {
      var id = knownShorts[i];
      if (id !== skip && !seen.has(id) && !blockedVideos.hasOwnProperty(id)) return id;
    }
    // Everything watched: start again from the top.
    for (var j = 0; j < knownShorts.length; j++) {
      if (knownShorts[j] !== skip && !blockedVideos.hasOwnProperty(knownShorts[j])) return knownShorts[j];
    }
    return null;
  }

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  var shownFor = null;
  function showBlocked(title, message) {
    var key = location.href + '|' + title;
    var existing = document.getElementById('__ytBlocked');
    if (existing && shownFor === key) return;
    if (existing) existing.remove();
    shownFor = key;

    var box = el('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;' +
      'background:radial-gradient(120% 70% at 50% 0%,#2a1d12 0%,#0C0907 60%);' +
      'color:#F4E8D4;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'text-align:center;padding:24px;box-sizing:border-box;font-family:Roboto,Arial,sans-serif');
    box.id = '__ytBlocked';
    box.appendChild(el('div', 'width:72px;height:72px;border-radius:36px;background:rgba(255,153,51,.14);' +
      'display:flex;align-items:center;justify-content:center;font-size:34px', '🔒'));
    box.appendChild(el('div', 'font-size:20px;font-weight:500;margin:18px 0 8px', title));
    box.appendChild(el('div', 'font-size:15px;color:rgba(244,232,212,.66);margin-bottom:28px;max-width:320px', message));
    var home = el('button', 'font-size:16px;font-weight:500;padding:12px 28px;border-radius:24px;border:0;' +
      'min-width:200px;background:#FF9933;color:#0C0907', 'Go to Home');
    home.addEventListener('click', function () { try { YTBridge.goHome(); } catch (e) {} });
    box.appendChild(home);
    document.documentElement.appendChild(box);
  }

  function hideBlocked() {
    var existing = document.getElementById('__ytBlocked');
    if (existing) existing.remove();
    shownFor = null;
  }

  function pauseVideo() {
    var v = document.querySelector('video');
    if (v && !v.paused) {
      if (window.__ytbg) window.__ytbg.wantPlay = false;
      v.pause();
    }
  }

  var homeSent = false, lastSearch = null, skippingTo = null;
  function tick() {
    var path = location.pathname;
    var native = nativeHome();
    document.documentElement.classList.toggle('__ytNativeHome', native);

    if (native) {
      // Not signed in: YouTube's home feed and search -> the app's own screens.
      if (path === '/' || path === '/feed/trending' || path === '/feed/explore') {
        if (!homeSent) { homeSent = true; try { YTBridge.goHome(); } catch (e) {} }
      } else {
        homeSent = false;
      }
      if (path === '/results') {
        var q = null;
        try { q = new URL(location.href).searchParams.get('search_query'); } catch (e) {}
        if (q && q !== lastSearch) { lastSearch = q; try { YTBridge.searchMyChannels(q); } catch (e) {} }
      } else {
        lastSearch = null;
      }
    }

    var vid = currentVideoId();
    var isShort = path.indexOf('/shorts/') === 0;
    if (isShort && vid && !blockedVideos.hasOwnProperty(vid)) markWatched(vid);

    var ch = channelOfPath(path);
    var blocked = false;
    if (vid && blockedVideos.hasOwnProperty(vid)) {
      blocked = !isAllowed(blockedVideos[vid]); // may have been subscribed since
    } else if (ch && !isAllowed(ch)) {
      blocked = true;
    }

    if (blocked && isShort) {
      // A Short from another channel: jump straight to a subscribed one.
      pauseVideo();
      var next = nextShort(vid);
      if (next) {
        if (skippingTo !== next) {
          skippingTo = next;
          location.replace('/shorts/' + next);
        }
        showBlocked('Finding Shorts from your subscriptions…', '');
      } else {
        showBlocked('No more Shorts', 'There are no more Shorts from your subscribed channels right now.');
      }
    } else if (blocked) {
      showBlocked('Not in your subscriptions', 'Satsang Youtube only shows videos from channels you are subscribed to.');
      pauseVideo();
    } else {
      hideBlocked();
    }
  }
  setInterval(tick, 300);

  // ---- In native-home mode, hide YouTube's own tab bar ---------------------
  function addStyle() {
    var parent = document.head || document.documentElement;
    if (!parent) { setTimeout(addStyle, 10); return; }
    if (document.getElementById('__ytChannelFilterStyle')) return;
    var s = document.createElement('style');
    s.id = '__ytChannelFilterStyle';
    s.textContent =
      'html.__ytNativeHome ytm-pivot-bar-renderer, html.__ytNativeHome ytm-pivot-bar-item-renderer' +
      ' { display: none !important; }';
    parent.appendChild(s);
  }
  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);
})();
