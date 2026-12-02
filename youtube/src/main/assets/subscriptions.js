/*
 * Reads the signed-in user's YouTube subscriptions (all pages) using YouTube's
 * own web API, from inside a youtube.com page so the user's login cookies are
 * used. Results go to the app via YTBridge.onSubscriptions(json) or
 * YTBridge.onSubscriptionsError(reason).
 *
 * Called by the app: window.__ytSubs.sync()
 */
(function () {
  if (window.__ytSubs) return;

  var UC = /^UC[\w-]{22}$/;
  var MAX_PAGES = 80;

  function parse(text) { return (window.__ytRawParse || JSON.parse)(text); }

  // YouTube's page settings (ytcfg). Pages without them (the app's Shorts player)
  // use the copy saved from the last YouTube page.
  var CTX_KEYS = ['INNERTUBE_CONTEXT', 'INNERTUBE_API_KEY', 'INNERTUBE_CONTEXT_CLIENT_NAME',
    'INNERTUBE_CONTEXT_CLIENT_VERSION', 'LOGGED_IN'];
  function liveCfg(key) {
    try {
      if (window.ytcfg && typeof ytcfg.get === 'function') return ytcfg.get(key);
      if (window.ytcfg && ytcfg.data_) return ytcfg.data_[key];
    } catch (e) {}
    return undefined;
  }
  function cfg(key) {
    var v = liveCfg(key);
    if (v !== undefined) return v;
    try { return (JSON.parse(localStorage.getItem('__ytCtx') || '{}'))[key]; } catch (e) { return undefined; }
  }
  function saveCfg() {
    if (!liveCfg('INNERTUBE_CONTEXT')) return;
    var o = {};
    CTX_KEYS.forEach(function (k) { o[k] = liveCfg(k); });
    try { localStorage.setItem('__ytCtx', JSON.stringify(o)); } catch (e) {}
  }

  function cookie(name) {
    var parts = document.cookie.split(/;\s*/);
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq > 0 && parts[i].substring(0, eq) === name) return parts[i].substring(eq + 1);
    }
    return null;
  }

  function sapisid() { return cookie('SAPISID') || cookie('__Secure-3PAPISID'); }

  async function sha1Hex(s) {
    var buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.prototype.map.call(new Uint8Array(buf), function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  async function headers() {
    var h = { 'Content-Type': 'application/json', 'X-Goog-AuthUser': '0', 'X-Origin': location.origin };
    var name = cfg('INNERTUBE_CONTEXT_CLIENT_NAME'), version = cfg('INNERTUBE_CONTEXT_CLIENT_VERSION');
    if (name) h['X-Youtube-Client-Name'] = String(name);
    if (version) h['X-Youtube-Client-Version'] = String(version);
    var sid = sapisid();
    if (sid) {
      var ts = Math.floor(Date.now() / 1000);
      h['Authorization'] = 'SAPISIDHASH ' + ts + '_' + (await sha1Hex(ts + ' ' + sid + ' ' + location.origin));
    }
    return h;
  }

  async function call(endpoint, body) {
    var key = cfg('INNERTUBE_API_KEY');
    var url = '/youtubei/v1/' + endpoint + '?prettyPrint=false' + (key ? '&key=' + encodeURIComponent(key) : '');
    body.context = cfg('INNERTUBE_CONTEXT') || { client: { clientName: 'MWEB', clientVersion: '2.20251201.01.00', hl: 'en' } };
    var res = await fetch(url, {
      method: 'POST', credentials: 'include', headers: await headers(), body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parse(await res.text());
  }

  function text(t) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    if (t.simpleText) return t.simpleText;
    if (t.content) return t.content;
    if (t.runs) return t.runs.map(function (r) { return r.text || ''; }).join('');
    return '';
  }

  function thumb(o) {
    var list = o && o.thumbnail && o.thumbnail.thumbnails;
    if (!list || !list.length) return '';
    var url = list[list.length - 1].url || '';
    return url.indexOf('//') === 0 ? 'https:' + url : url;
  }

  // "@handle" of a channel entry, if YouTube gives it.
  function handleOf(o) {
    var be = o.navigationEndpoint && o.navigationEndpoint.browseEndpoint;
    var base = o.canonicalBaseUrl || (be && be.canonicalBaseUrl) || '';
    if (/^\/@/.test(base)) return base.substring(1);
    var sub = text(o.subscriberCountText);
    return /^@\S+$/.test(sub) ? sub : '';
  }

  // Channel entries on the "All subscriptions" page: objects with channelId + title.
  function collect(o, found, tokens, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) collect(o[i], found, tokens, depth + 1);
      return;
    }
    if (typeof o.channelId === 'string' && UC.test(o.channelId) && o.title && !found[o.channelId]) {
      found[o.channelId] = { id: o.channelId, name: text(o.title), avatar: thumb(o), handle: handleOf(o) };
    }
    if (o.continuationCommand && o.continuationCommand.token) tokens.push(o.continuationCommand.token);
    if (o.nextContinuationData && o.nextContinuationData.continuation) tokens.push(o.nextContinuationData.continuation);
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        collect(o[k], found, tokens, depth + 1);
      }
    }
  }

  // Fallback: the subscriptions section of YouTube's side menu ("guide").
  function collectGuide(o, found, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) collectGuide(o[i], found, depth + 1);
      return;
    }
    var g = o.guideEntryRenderer;
    if (g) {
      var be = g.navigationEndpoint && g.navigationEndpoint.browseEndpoint;
      if (be && UC.test(be.browseId || '') && !found[be.browseId]) {
        found[be.browseId] = { id: be.browseId, name: text(g.formattedTitle) || text(g.title), avatar: thumb(g),
          handle: /^\/@/.test(be.canonicalBaseUrl || '') ? be.canonicalBaseUrl.substring(1) : '' };
      }
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') {
        collectGuide(o[k], found, depth + 1);
      }
    }
  }

  var running = false;
  async function sync() {
    if (running) return;
    running = true;
    try {
      if (cfg('LOGGED_IN') === false || !sapisid()) {
        YTBridge.onSubscriptionsError('signed_out');
        return;
      }
      var found = {}, tokens = [], seen = {};
      collect(await call('browse', { browseId: 'FEchannels' }), found, tokens, 0);
      for (var page = 0; tokens.length && page < MAX_PAGES; page++) {
        var token = tokens.shift();
        if (seen[token]) continue;
        seen[token] = true;
        collect(await call('browse', { continuation: token }), found, tokens, 0);
      }
      if (!Object.keys(found).length) collectGuide(await call('guide', {}), found, 0);
      var list = Object.keys(found).map(function (id) { return found[id]; });
      YTBridge.onSubscriptions(JSON.stringify(list));
    } catch (e) {
      YTBridge.onSubscriptionsError(String((e && e.message) || e));
    } finally {
      running = false;
    }
  }

  // ---- Subscriptions feed: recent Shorts + recent videos -------------------
  // Shorts go to channel_filter.js (window.__ytShorts); videos are cached in
  // localStorage so the Home feed can mix them in (channel_filter.js).
  var VIDEO_KEYS = ['videoWithContextRenderer', 'videoRenderer', 'compactVideoRenderer', 'gridVideoRenderer'];

  function walkFeed(o, shorts, videos, tokens, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) walkFeed(o[i], shorts, videos, tokens, depth + 1);
      return;
    }
    if (o.reelWatchEndpoint && typeof o.reelWatchEndpoint.videoId === 'string') shorts.push(o.reelWatchEndpoint.videoId);
    if (o.continuationCommand && o.continuationCommand.token) tokens.push(o.continuationCommand.token);
    if (o.richItemRenderer && o.richItemRenderer.content) {
      var c = o.richItemRenderer.content;
      for (var v = 0; v < VIDEO_KEYS.length; v++) {
        if (c[VIDEO_KEYS[v]] && c[VIDEO_KEYS[v]].videoId) { videos.push(o); break; }
      }
      if (c.lockupViewModel && c.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') videos.push(o);
    }
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') walkFeed(o[k], shorts, videos, tokens, depth + 1);
    }
  }

  var FEED_AT = '__ytSubShortsAt';
  async function loadFeed(force) {
    try {
      if (!sapisid() || cfg('LOGGED_IN') === false) return;
      var last = Number(sessionStorage.getItem(FEED_AT) || 0);
      if (!force && Date.now() - last < 10 * 60 * 1000) return;
      sessionStorage.setItem(FEED_AT, String(Date.now()));
      var shorts = [], videos = [], tokens = [];
      walkFeed(await call('browse', { browseId: 'FEsubscriptions' }), shorts, videos, tokens, 0);
      for (var page = 0; page < 2 && tokens.length; page++) {
        var token = tokens[0];
        tokens = [];
        walkFeed(await call('browse', { continuation: token }), shorts, videos, tokens, 0);
      }
      if (window.__ytShorts) window.__ytShorts.add(shorts);
      if (videos.length) {
        var json = JSON.stringify({ at: Date.now(), items: videos.slice(0, 60) });
        if (json.length < 1500000) {
          var hadFeed = !!localStorage.getItem('__ytSubFeed');
          localStorage.setItem('__ytSubFeed', json);
          // First run: the Home feed was drawn without these; redraw it once.
          if (!hadFeed && location.pathname === '/' && !sessionStorage.getItem('__ytHomeRedrawn')) {
            sessionStorage.setItem('__ytHomeRedrawn', '1');
            location.reload();
          }
        }
      }
    } catch (e) {}
  }

  // ---- Shorts for the app's Shorts player (shorts.html) ---------------------
  function textOf(t) { return text(t); }

  /** Shorts found in some data: [{id, title}] (newest first, as YouTube lists them). */
  function shortsIn(o) {
    var out = [], seen = {};
    (function walk(x, d) {
      if (!x || typeof x !== 'object' || d > 80) return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i], d + 1); return; }
      var id = null, title = '';
      if (x.shortsLockupViewModel) {
        var s = x.shortsLockupViewModel;
        var ep = s.onTap && s.onTap.innertubeCommand && s.onTap.innertubeCommand.reelWatchEndpoint;
        id = ep && ep.videoId;
        title = (s.overlayMetadata && s.overlayMetadata.primaryText && s.overlayMetadata.primaryText.content) || s.accessibilityText || '';
      } else if (x.reelItemRenderer) {
        id = x.reelItemRenderer.videoId;
        title = textOf(x.reelItemRenderer.headline);
      }
      if (id && !seen[id]) { seen[id] = 1; out.push({ id: id, title: title }); return; }
      for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k) && x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    return out;
  }

  // "Shorts" tab of a channel page.
  var SHORTS_TAB_PARAMS = 'EgZzaG9ydHPyBgUKA5oBAA==';
  async function channelShorts(channelId) {
    try { return shortsIn(await call('browse', { browseId: channelId, params: SHORTS_TAB_PARAMS })); }
    catch (e) { return []; }
  }
  async function subscriptionShorts() {
    try { return shortsIn(await call('browse', { browseId: 'FEsubscriptions' })); }
    catch (e) { return []; }
  }

  // ---- Search, likes (used by the app's Search and Shorts screens) ------------
  function firstChannelId(o) {
    var found = null;
    (function walk(x, d) {
      if (found || !x || typeof x !== 'object' || d > 25) return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length && !found; i++) walk(x[i], d + 1); return; }
      for (var k in x) {
        if (found) return;
        var v = x[k];
        if (typeof v === 'string') { if ((k === 'browseId' || k === 'channelId') && UC.test(v)) found = v; }
        else if (v && typeof v === 'object') walk(v, d + 1);
      }
    })(o, 0);
    return found;
  }
  function deepText(o, key) {
    var out = null;
    (function walk(x, d) {
      if (out || !x || typeof x !== 'object' || d > 25) return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length && !out; i++) walk(x[i], d + 1); return; }
      if (x[key] !== undefined) { out = typeof x[key] === 'string' ? x[key] : text(x[key]); return; }
      for (var k in x) if (x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    return out || '';
  }
  function deepObj(o, key) {
    var out = null;
    (function walk(x, d) {
      if (out || !x || typeof x !== 'object' || d > 40) return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length && !out; i++) walk(x[i], d + 1); return; }
      if (x[key] && typeof x[key] === 'object') { out = x[key]; return; }
      for (var k in x) if (x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    return out;
  }
    function bestThumb(o) {
    var list = null;
    (function walk(x, d) {
      if (list || !x || typeof x !== 'object' || d > 12) return;
      if (Array.isArray(x.thumbnails) && x.thumbnails.length) { list = x.thumbnails; return; }
      if (Array.isArray(x.sources) && x.sources.length && x.sources[0].url) { list = x.sources; return; }
      for (var k in x) if (x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    if (!list) return '';
    var u = list[list.length - 1].url || '';
    return u.indexOf('//') === 0 ? 'https:' + u : u;
  }

  /** Videos and Shorts in some YouTube data: [{id, title, channelId, channelName, length, meta, short}]. */
  function videosIn(o) {
    var out = [], seen = {};
    (function walk(x, d) {
      if (!x || typeof x !== 'object' || d > 80) return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i], d + 1); return; }
      var r = x.videoRenderer || x.videoWithContextRenderer || x.compactVideoRenderer || x.gridVideoRenderer;
      if (r && r.videoId) {
        if (!seen[r.videoId]) {
          seen[r.videoId] = 1;
          var by = r.ownerText || r.shortBylineText || r.longBylineText;
          out.push({ id: r.videoId, title: text(r.title) || text(r.headline), channelId: firstChannelId(by) || firstChannelId(r.channelThumbnail),
            channelName: text(by), length: text(r.lengthText) || deepText(r.thumbnailOverlays, 'text'),
            meta: [text(r.shortViewCountText) || text(r.viewCountText), text(r.publishedTimeText)].filter(Boolean).join(' • '),
            thumb: bestThumb(r.thumbnail), short: false });
        }
        return;
      }
      var l = x.lockupViewModel;
      if (l && l.contentId && /VIDEO/.test(l.contentType || 'VIDEO')) {
        if (!seen[l.contentId]) {
          seen[l.contentId] = 1;
          var md = l.metadata && l.metadata.lockupMetadataViewModel;
          var rows = [];
          try {
            md.metadata.contentMetadataViewModel.metadataRows.forEach(function (row) {
              rows.push((row.metadataParts || []).map(function (p) { return p.text && p.text.content; }).filter(Boolean).join(' • '));
            });
          } catch (e) {}
          out.push({ id: l.contentId, title: (md && md.title && md.title.content) || '', channelId: firstChannelId(l),
            channelName: rows[0] || '', length: deepText(l.contentImage, 'text'), meta: rows.slice(1).join(' • '),
            thumb: bestThumb(l.contentImage), short: false });
        }
        return;
      }
      var sl = x.shortsLockupViewModel, ri = x.reelItemRenderer;
      if (sl || ri) {
        var id = ri ? ri.videoId : (sl.onTap && sl.onTap.innertubeCommand && sl.onTap.innertubeCommand.reelWatchEndpoint
          && sl.onTap.innertubeCommand.reelWatchEndpoint.videoId);
        if (id && !seen[id]) {
          seen[id] = 1;
          out.push({ id: id, title: ri ? text(ri.headline) : ((sl.overlayMetadata && sl.overlayMetadata.primaryText && sl.overlayMetadata.primaryText.content) || ''),
            channelId: firstChannelId(ri || sl), channelName: '', length: '', meta: '', thumb: '', short: true });
        }
        return;
      }
      for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k) && x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    return out;
  }
  function continuationOf(o) {
    var t = null;
    (function walk(x, d) {
      if (t || !x || typeof x !== 'object' || d > 60) return;
      if (x.continuationCommand && x.continuationCommand.token) { t = x.continuationCommand.token; return; }
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i], d + 1); return; }
      for (var k in x) if (x[k] && typeof x[k] === 'object') walk(x[k], d + 1);
    })(o, 0);
    return t;
  }

  /** YouTube search: up to `pages` pages of results (videos and Shorts). */
  async function search(query, pages) {
    var data = await call('search', { query: query });
    var all = videosIn(data), token = continuationOf(data);
    for (var p = 1; p < (pages || 1) && token; p++) {
      try {
        var more = await call('search', { continuation: token });
        all = all.concat(videosIn(more));
        token = continuationOf(more);
      } catch (e) { break; }
    }
    return all;
  }
  // The "Search" tab of a channel page.
  var CHANNEL_SEARCH_PARAMS = 'EgZzZWFyY2g=';
  async function channelSearch(channelId, query) {
    try { return videosIn(await call('browse', { browseId: channelId, params: CHANNEL_SEARCH_PARAMS, query: query })); }
    catch (e) { return []; }
  }
  /** Whether the signed-in user has liked a video ('LIKE' / 'DISLIKE' / 'INDIFFERENT'), and its channel. */
  async function videoInfo(videoId) {
    var d = await call('next', { videoId: videoId });
    var owner = deepObj(d, 'videoOwnerRenderer') || deepObj(d, 'reelPlayerHeaderRenderer') || deepObj(d, 'slimOwnerRenderer');
    return { likeStatus: deepText(d, 'likeStatus') || '', channelId: owner ? firstChannelId(owner) : null };
  }
  async function like(videoId, on) {
    await call(on ? 'like/like' : 'like/removelike', { target: { videoId: videoId } });
    return true;
  }

  function whenReady(fn) {
    var tries = 0;
    (function wait() {
      if (cfg('INNERTUBE_CONTEXT') || tries++ > 40) fn();
      else setTimeout(wait, 250);
    })();
  }
  if (location.pathname !== '/satsang-shorts') whenReady(function () { saveCfg(); loadFeed(false); });

  window.__ytSubs = {
    sync: function () { sync(); loadFeed(true); return true; },
    loadFeed: loadFeed,
    channelShorts: channelShorts,
    subscriptionShorts: subscriptionShorts,
    signedIn: function () { return !!sapisid(); },
    search: search,
    channelSearch: channelSearch,
    videosIn: videosIn,
    videoInfo: videoInfo,
    like: like
  };
})();
