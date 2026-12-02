/*
 * "Subscriptions only" filter, injected into every YouTube page.
 *
 * - Removes videos, Shorts, playlists, mixes and channels that don't belong to
 *   one of the user's subscribed channels from YouTube's data: the Home feed,
 *   search results, related / up-next videos, end screens. Pages of a
 *   subscribed channel and the Subscriptions feed are left as they are.
 * - Removes community posts, surveys and prompts, and shelves left empty, so the
 *   Home feed is videos; mixes in the latest videos from the Subscriptions feed.
 * - Shorts open in the app's own Shorts player (shorts.html), which plays only
 *   Shorts from subscribed channels. A list of known subscription Shorts is kept.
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

  var nativeCache = false, nativeAt = 0;
  function nativeHome() {
    var now = Date.now();
    if (now - nativeAt > 3000) {
      try { nativeCache = !!YTBridge.useNativeHome(); } catch (e) { nativeCache = false; }
      nativeAt = now;
    }
    return nativeCache;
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

  // Static, non-video items removed from feeds (kept on a subscribed channel's own page).
  var POST_KEYS = { backstagePostThreadRenderer: 1, postRenderer: 1, sharedPostRenderer: 1 };
  var NOISE_KEYS = [
    'inlineSurveyRenderer', 'feedNudgeRenderer', 'emergencyOneboxRenderer', 'clarificationRenderer',
    'merchandiseShelfRenderer', 'ticketShelfRenderer', 'statementBannerRenderer', 'mealbarPromoRenderer',
    'horizontalCardListRenderer', 'infoPanelContainerRenderer', 'feedTabbedHeaderRenderer'
  ];
  // Shelves: removed when nothing is left in them after filtering.
  var SHELF_KEYS = ['richSectionRenderer', 'shelfRenderer', 'reelShelfRenderer', 'richShelfRenderer', 'gridRenderer'];

  var lastItemKey = null;
  function itemBody(el) {
    lastItemKey = null;
    if (!el || typeof el !== 'object' || Array.isArray(el)) return null;
    var c = el.richItemRenderer ? el.richItemRenderer.content : el;
    if (!c || typeof c !== 'object') return null;
    for (var i = 0; i < ITEM_KEYS.length; i++) {
      if (Object.prototype.hasOwnProperty.call(c, ITEM_KEYS[i])) {
        lastItemKey = ITEM_KEYS[i];
        return c[ITEM_KEYS[i]] || {};
      }
    }
    return null;
  }

  // Community posts come in many formats (text, photo, carousel, poll, shared post):
  // anything whose renderer name mentions post / backstage / community.
  var POST_NAME = /post|backstage|community/i;
  function topKeys(o) {
    return o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : [];
  }
  function isPostLike(el) {
    if (!el || typeof el !== 'object' || Array.isArray(el)) return false;
    var layers = [el, el.richItemRenderer && el.richItemRenderer.content, el.richSectionRenderer && el.richSectionRenderer.content];
    for (var i = 0; i < layers.length; i++) {
      var keys = topKeys(layers[i]);
      for (var k = 0; k < keys.length; k++) {
        if (/Renderer$|ViewModel$/.test(keys[k]) && POST_NAME.test(keys[k])) return true;
      }
    }
    return false;
  }

  function isNoise(el) {
    if (!el || typeof el !== 'object' || Array.isArray(el)) return false;
    var c = el.richSectionRenderer ? el.richSectionRenderer.content : el;
    if (!c || typeof c !== 'object') return false;
    for (var i = 0; i < NOISE_KEYS.length; i++) {
      if (Object.prototype.hasOwnProperty.call(c, NOISE_KEYS[i]) || Object.prototype.hasOwnProperty.call(el, NOISE_KEYS[i])) return true;
    }
    return false;
  }

  // Does this shelf still hold anything worth showing?
  function hasContent(o, depth) {
    if (!o || typeof o !== 'object' || depth > 30) return false;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) if (hasContent(o[i], depth + 1)) return true;
      return false;
    }
    for (var k = 0; k < ITEM_KEYS.length; k++) if (Object.prototype.hasOwnProperty.call(o, ITEM_KEYS[k])) return true;
    if (o.continuationItemRenderer) return true;
    for (var key in o) {
      if (Object.prototype.hasOwnProperty.call(o, key) && o[key] && typeof o[key] === 'object' && hasContent(o[key], depth + 1)) return true;
    }
    return false;
  }

  function isShelf(el) {
    if (!el || typeof el !== 'object' || Array.isArray(el)) return false;
    for (var i = 0; i < SHELF_KEYS.length; i++) if (Object.prototype.hasOwnProperty.call(el, SHELF_KEYS[i])) return true;
    return false;
  }

  /**
   * lenient = data YouTube already limits to subscriptions (Subscriptions feed):
   * items without channel info are kept there.
   */
  var stripPosts = true; // off only on a subscribed channel's own page (its Posts tab)

  function keepItem(body, lenient) {
    if (POST_KEYS[lastItemKey] || (lastItemKey && POST_NAME.test(lastItemKey))) return false; // posts: not videos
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
        if (isNoise(o[i]) || (stripPosts && isPostLike(o[i]))) { o.splice(i, 1); continue; }
        var body = itemBody(o[i]);
        if (body) {
          if (!keepItem(body, lenient)) o.splice(i, 1);
        } else {
          filterLists(o[i], depth + 1, lenient);
          if (isShelf(o[i]) && !hasContent(o[i], 0)) o.splice(i, 1);
        }
      }
      return;
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k)) filterLists(o[k], depth + 1, lenient);
    }
  }

  // ---- Home feed: mix in the latest videos from subscriptions ---------------
  // subscriptions.js keeps recent Subscriptions-feed items in localStorage.
  var subFeed = null, subFeedUsed = new Set();
  function subscriptionItems() {
    if (subFeed === null) {
      try { subFeed = (JSON.parse(localStorage.getItem('__ytSubFeed') || '{}').items) || []; } catch (e) { subFeed = []; }
    }
    return subFeed;
  }
  function itemVideoId(el) {
    var ids = [];
    (function walk(o, d) {
      if (!o || typeof o !== 'object' || d > 12 || ids.length) return;
      if (typeof o.videoId === 'string') { ids.push(o.videoId); return; }
      if (typeof o.contentId === 'string' && VIDEO_ID.test(o.contentId)) { ids.push(o.contentId); return; }
      for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) walk(o[k], d + 1);
    })(el, 0);
    return ids[0] || null;
  }
  /** The array of feed items in a Home response (first load or "load more"). */
  function feedArray(o, depth) {
    if (!o || typeof o !== 'object' || depth > 14) return null;
    if (o.richGridRenderer && Array.isArray(o.richGridRenderer.contents)) return o.richGridRenderer.contents;
    if (o.appendContinuationItemsAction && Array.isArray(o.appendContinuationItemsAction.continuationItems)) {
      return o.appendContinuationItemsAction.continuationItems;
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        var r = feedArray(o[k], depth + 1);
        if (r) return r;
      }
    }
    return null;
  }
  function enrichHome(o, firstPage) {
    var list = feedArray(o, 0);
    var pool = subscriptionItems();
    if (!list || !pool.length) return;
    var present = new Set();
    list.forEach(function (el) { var id = itemVideoId(el); if (id) present.add(id); });
    var extra = [];
    var want = firstPage ? 10 : 4;
    for (var i = 0; i < pool.length && extra.length < want; i++) {
      var id = itemVideoId(pool[i]);
      if (!id || present.has(id) || subFeedUsed.has(id)) continue;
      subFeedUsed.add(id);
      extra.push(JSON.parse(JSON.stringify(pool[i])));
    }
    if (!extra.length) return;
    // Interleave: one subscription video after every two suggestions; keep "load more" last.
    var tail = list.length && list[list.length - 1] && list[list.length - 1].continuationItemRenderer ? list.pop() : null;
    var out = [], j = 0;
    for (var n = 0; n < list.length; n++) {
      out.push(list[n]);
      if (n % 2 === 1 && j < extra.length) out.push(extra[j++]);
    }
    while (j < extra.length) out.push(extra[j++]);
    if (tail) out.push(tail);
    list.length = 0;
    Array.prototype.push.apply(list, out);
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

    var ctx = contextChannel(o);
    stripPosts = true;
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
    if (feed === 'FEwhat_to_watch' || (!o.contents && location.pathname === '/' && o.onResponseReceivedActions)) {
      enrichHome(o, !!o.contents);
    }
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

  // ---- Shorts open in the app's own player -----------------------------------
  var shortsOpenedFor = null;
  function openShorts(id, fromShortsPage) {
    var key = (id || '') + '|' + location.href;
    if (shortsOpenedFor === key) return;
    shortsOpenedFor = key;
    try { YTBridge.openShorts(id || '', !!fromShortsPage); } catch (e) {}
  }

  // Taps on a Short (feed shelf, channel Shorts tab) or the Shorts tab.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var link = t.closest('a[href*="/shorts/"]');
    var tab = !link && t.closest('ytm-pivot-bar-item-renderer');
    var isShortsTab = tab && (/shorts/i.test(tab.textContent || '') || !!tab.querySelector('[class*="shorts" i]'));
    if (!link && !isShortsTab) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var id = null;
    if (link) {
      var m = (link.getAttribute('href') || '').match(/\/shorts\/([\w-]{11})/);
      id = m ? m[1] : null;
      if (id) addShorts([id]);
    }
    openShorts(id, false);
  }, true);

  var homeSent = false, lastSearch = null;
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

    // Signed in: YouTube's search -> the app's Search screen (searches every subscribed channel).
    if (!native && path === '/results') {
      var sq = null;
      try { sq = new URL(location.href).searchParams.get('search_query'); } catch (e) {}
      if (sq && sq !== lastSearch) { lastSearch = sq; try { YTBridge.openSearch(sq, true); } catch (e) {} }
      return;
    } else if (!native) {
      lastSearch = null;
    }

    // YouTube's own Shorts page (shared link, back button): use the app's player instead.
    if (path.indexOf('/shorts') === 0) {
      pauseVideo();
      openShorts(currentVideoId(), true);
      hideBlocked();
      return;
    }
    shortsOpenedFor = null;

    var vid = currentVideoId();
    var ch = channelOfPath(path);
    var blocked = false;
    if (vid && blockedVideos.hasOwnProperty(vid)) {
      blocked = !isAllowed(blockedVideos[vid]); // may have been subscribed since
    } else if (ch && !isAllowed(ch)) {
      blocked = true;
    }
    if (blocked) {
      showBlocked('Not in your subscriptions', 'Satsang Youtube only shows videos from channels you are subscribed to.');
      pauseVideo();
    } else {
      hideBlocked();
    }
  }
  setInterval(tick, 300);

  // ---- Safety net on the screen itself ------------------------------------------
  // Hides any feed item that is a community post (text / photo / carousel / poll)
  // or that links to a channel the user isn't subscribed to, in case YouTube
  // sends it in a format the data filter above doesn't know yet.
  var handlesCache = null, handlesAt = 0;
  function allowedHandles() {
    var now = Date.now();
    if (!handlesCache || now - handlesAt > 3000) {
      try { handlesCache = new Set(JSON.parse(YTBridge.allowedHandles()).map(function (h) { return String(h).toLowerCase(); })); }
      catch (e) { handlesCache = handlesCache || new Set(); }
      handlesAt = now;
    }
    return handlesCache;
  }

  var FEED_ITEMS = 'ytm-rich-item-renderer, ytm-rich-section-renderer, ytm-item-section-renderer > *,' +
    ' ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-shelf-renderer, ytm-horizontal-card-list-renderer,' +
    ' ytm-reel-shelf-renderer, ytd-rich-item-renderer, ytd-rich-section-renderer';
  // A YouTube element whose name has the word post / backstage / community in it
  // (ytm-backstage-post-thread-renderer, ytm-post-multi-image-renderer, ...).
  var POST_TAG = /<(ytm|ytd|yt)-([a-z0-9]+-)*(post|backstage|community)(-[a-z0-9]+)*[\s>]/i;

  /**
   * 'allowed' | 'other' | 'unknown' for the channel links inside an element.
   * 'other' only with clear proof (a channel ID, or an @handle known to belong to a
   * channel ID, that isn't subscribed). An @handle we simply don't know is 'unknown':
   * the app doesn't know every subscribed channel's @handle, and the data filter has
   * already removed other channels' videos.
   */
  function channelVerdict(el) {
    var links = el.querySelectorAll('a[href^="/channel/UC"], a[href^="/@"], a[href*="youtube.com/channel/UC"], a[href*="youtube.com/@"]');
    if (!links.length) return 'unknown';
    var handles = allowedHandles(), other = false;
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href') || '';
      var m = href.match(/\/channel\/(UC[\w-]{22})/);
      if (m) {
        if (isAllowed(m[1])) return 'allowed';
        other = true;
        continue;
      }
      var h = href.match(/\/(@[^\/?#]+)/);
      if (h) {
        var handle;
        try { handle = decodeURIComponent(h[1]).toLowerCase(); } catch (e) { handle = h[1].toLowerCase(); }
        if (handles.has(handle)) return 'allowed';
        var id = pathChannel['/' + handle];
        if (id) {
          if (isAllowed(id)) return 'allowed';
          other = true;
        }
      }
    }
    return other ? 'other' : 'unknown';
  }

  function sweep() {
    var path = location.pathname;
    if (path === '/satsang-shorts') return;
    var pageChannel = channelOfPath(path);
    if (pageChannel && isAllowed(pageChannel)) return; // a subscribed channel's own page: show all of it
    var els = document.querySelectorAll(FEED_ITEMS);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.__sgChecked && el.__sgChecked === el.childElementCount) continue;
      el.__sgChecked = el.childElementCount;
      var html = el.innerHTML;
      var hide = POST_TAG.test(html.length > 6000 ? html.slice(0, 6000) : html);
      // Channel check only for video / Short items (never comments or the player).
      if (!hide && path !== '/feed/subscriptions' && !el.closest('.html5-video-player')
          && el.querySelector('a[href*="/watch"], a[href^="/shorts/"]')
          && !el.querySelector('ytm-comment-thread-renderer, ytm-comment-renderer, ytm-comments-entry-point-header-renderer')) {
        hide = channelVerdict(el) === 'other';
      }
      if (hide) {
        el.style.setProperty('display', 'none', 'important');
        el.setAttribute('data-sg-hidden', '1');
      }
    }
  }

  var sweepQueued = false;
  function queueSweep() {
    if (sweepQueued) return;
    sweepQueued = true;
    setTimeout(function () { sweepQueued = false; try { sweep(); } catch (e) {} }, 120);
  }
  function startSweeping() {
    if (!document.body) { setTimeout(startSweeping, 50); return; }
    new MutationObserver(queueSweep).observe(document.body, { childList: true, subtree: true });
    queueSweep();
  }
  startSweeping();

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
