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
    signedIn: function () { return !!sapisid(); }
  };
})();
