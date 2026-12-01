/*
 * "Only my channels" filter, injected into every YouTube page.
 *
 * - Removes videos, Shorts, playlists, mixes and channels that don't belong to
 *   one of the allowed channels from YouTube's data (feeds, search results,
 *   related / up-next videos, end screens). Pages of an allowed channel are
 *   left untouched.
 * - Blocks playback of videos from other channels and blocks other channels'
 *   pages, showing a "not in your list" screen instead.
 * - Sends YouTube's own home page and search to the app's home screen.
 *
 * The allowed channel IDs come from the app (YTBridge.allowedChannelIds()).
 * Relies on window.__ytDataHooks set up by adblock.js.
 */
(function () {
  if (window.__ytChannelFilter) return;
  window.__ytChannelFilter = true;

  var UC = /^UC[\w-]{22}$/;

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

  // ---- Which channel does a page belong to? -------------------------------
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

  function keepItem(body) {
    var ids = collectIds(body, 0, []);
    for (var i = 0; i < ids.length; i++) if (isAllowed(ids[i])) return true;
    return false; // other channel, or channel unknown (mixes, anonymous Shorts)
  }

  function filterLists(o, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = o.length - 1; i >= 0; i--) {
        var body = itemBody(o[i]);
        if (body) {
          if (!keepItem(body)) o.splice(i, 1);
        } else {
          filterLists(o[i], depth + 1);
        }
      }
      return;
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k)) filterLists(o[k], depth + 1);
    }
  }

  // ---- Blocking videos from other channels --------------------------------
  function checkPlayerResponses(o, depth) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 4) return;
    var vd = o.videoDetails;
    if (vd && vd.videoId && (o.playabilityStatus || o.streamingData)) {
      if (isAllowed(vd.channelId)) {
        delete blockedVideos[vd.videoId];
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

    var ctx = contextChannel(o);
    if (ctx) {
      if (isAllowed(ctx)) return;           // an allowed channel's own page: keep everything
      filterLists(o, 0);
      return;
    }
    // A continuation (more items while scrolling) on an allowed channel's page.
    if (!o.contents) {
      var cur = channelOfPath(location.pathname);
      if (isAllowed(cur)) return;
    }
    filterLists(o, 0);
  }

  (window.__ytDataHooks = window.__ytDataHooks || []).push(onData);
  window.__ytChannelFilterData = onData; // for tests

  // ---- Block screen, home and search redirects ----------------------------
  function currentVideoId() {
    try {
      var u = new URL(location.href);
      var v = u.searchParams.get('v');
      if (v) return v;
      var m = u.pathname.match(/^\/shorts\/([\w-]+)/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  var shownFor = null;
  function showBlocked(channelId) {
    var key = location.href;
    var existing = document.getElementById('__ytBlocked');
    if (existing && shownFor === key) return;
    if (existing) existing.remove();
    shownFor = key;

    var box = el('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:#0f0f0f;' +
      'color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'text-align:center;padding:24px;box-sizing:border-box;font-family:Roboto,Arial,sans-serif');
    box.id = '__ytBlocked';
    box.appendChild(el('div', 'font-size:56px;line-height:1', '🔒'));
    box.appendChild(el('div', 'font-size:20px;font-weight:500;margin:16px 0 8px', "This channel isn't in your list"));
    box.appendChild(el('div', 'font-size:15px;opacity:.7;margin-bottom:28px;max-width:320px',
      'Satsang Youtube only shows videos from the channels you have chosen.'));
    var btnCss = 'font-size:16px;padding:12px 24px;border-radius:24px;border:0;margin:6px;min-width:220px;';
    var home = el('button', btnCss + 'background:#fff;color:#0f0f0f', 'Go to my channels');
    home.addEventListener('click', function () { try { YTBridge.goHome(); } catch (e) {} });
    box.appendChild(home);
    if (channelId) {
      var add = el('button', btnCss + 'background:#272727;color:#fff', 'Add this channel to my list');
      add.addEventListener('click', function () {
        add.textContent = 'Adding…';
        add.disabled = true;
        try { YTBridge.addChannel(channelId); } catch (e) {}
      });
      box.appendChild(add);
    }
    document.documentElement.appendChild(box);
  }

  function hideBlocked() {
    var existing = document.getElementById('__ytBlocked');
    if (existing) existing.remove();
    shownFor = null;
  }

  var homeSent = false, lastSearch = null;
  setInterval(function () {
    var path = location.pathname;

    // YouTube's own home feed -> the app's channel list.
    if (path === '/' || path === '/feed/trending' || path === '/feed/explore') {
      if (!homeSent) { homeSent = true; try { YTBridge.goHome(); } catch (e) {} }
    } else {
      homeSent = false;
    }

    // YouTube's search box -> the app's "search my channels".
    if (path === '/results') {
      var q = null;
      try { q = new URL(location.href).searchParams.get('search_query'); } catch (e) {}
      if (q && q !== lastSearch) { lastSearch = q; try { YTBridge.searchMyChannels(q); } catch (e) {} }
    } else {
      lastSearch = null;
    }

    var vid = currentVideoId();
    var ch = channelOfPath(path);
    var blockedChannel = null, blocked = false;
    if (vid && Object.prototype.hasOwnProperty.call(blockedVideos, vid)) {
      blocked = true;
      blockedChannel = blockedVideos[vid];
    } else if (ch && !isAllowed(ch)) {
      blocked = true;
      blockedChannel = ch;
    }
    if (blocked && isAllowed(blockedChannel)) blocked = false; // channel was just added
    if (blocked) {
      showBlocked(blockedChannel);
      var v = document.querySelector('video');
      if (v && !v.paused) {
        if (window.__ytbg) window.__ytbg.wantPlay = false;
        v.pause();
      }
    } else {
      hideBlocked();
    }
  }, 300);

  // ---- Hide YouTube's own navigation ---------------------------------------
  function addStyle() {
    var parent = document.head || document.documentElement;
    if (!parent) { setTimeout(addStyle, 10); return; }
    if (document.getElementById('__ytChannelFilterStyle')) return;
    var s = document.createElement('style');
    s.id = '__ytChannelFilterStyle';
    s.textContent =
      'ytm-pivot-bar-renderer, ytm-pivot-bar-item-renderer, ytd-mini-guide-renderer,' +
      'ytm-feed-filter-chip-bar-renderer, ytm-chip-cloud-renderer.feed-chip-cloud' +
      ' { display: none !important; }';
    parent.appendChild(s);
  }
  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);
})();
