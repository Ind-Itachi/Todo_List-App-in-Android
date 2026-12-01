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

  function cfg(key) {
    try {
      if (window.ytcfg && typeof ytcfg.get === 'function') return ytcfg.get(key);
      if (window.ytcfg && ytcfg.data_) return ytcfg.data_[key];
    } catch (e) {}
    return undefined;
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
    body.context = cfg('INNERTUBE_CONTEXT') || { client: { clientName: 'MWEB', clientVersion: '2.20241120.01.00', hl: 'en' } };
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

  // Channel entries on the "All subscriptions" page: objects with channelId + title.
  function collect(o, found, tokens, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) collect(o[i], found, tokens, depth + 1);
      return;
    }
    if (typeof o.channelId === 'string' && UC.test(o.channelId) && o.title && !found[o.channelId]) {
      found[o.channelId] = { id: o.channelId, name: text(o.title), avatar: thumb(o) };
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
        found[be.browseId] = { id: be.browseId, name: text(g.formattedTitle) || text(g.title), avatar: thumb(g) };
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

  // ---- Shorts from subscribed channels --------------------------------------
  // Reads the Subscriptions feed (which YouTube limits to subscribed channels) and
  // records its Shorts, so the Shorts tab can play only those (channel_filter.js).
  function shortIds(o, out, tokens, depth) {
    if (!o || typeof o !== 'object' || depth > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) shortIds(o[i], out, tokens, depth + 1);
      return;
    }
    if (o.reelWatchEndpoint && typeof o.reelWatchEndpoint.videoId === 'string') out.push(o.reelWatchEndpoint.videoId);
    if (o.continuationCommand && o.continuationCommand.token) tokens.push(o.continuationCommand.token);
    for (var k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k) && o[k] && typeof o[k] === 'object') shortIds(o[k], out, tokens, depth + 1);
    }
  }

  var SHORTS_AT = '__ytSubShortsAt';
  async function loadShorts(force) {
    try {
      if (!window.__ytShorts || !sapisid() || cfg('LOGGED_IN') === false) return;
      var last = Number(sessionStorage.getItem(SHORTS_AT) || 0);
      if (!force && Date.now() - last < 10 * 60 * 1000) return;
      sessionStorage.setItem(SHORTS_AT, String(Date.now()));
      var ids = [], tokens = [];
      shortIds(await call('browse', { browseId: 'FEsubscriptions' }), ids, tokens, 0);
      for (var page = 0; page < 2 && tokens.length; page++) {
        var token = tokens[0];
        tokens = [];
        shortIds(await call('browse', { continuation: token }), ids, tokens, 0);
      }
      window.__ytShorts.add(ids);
    } catch (e) {}
  }

  function whenReady(fn) {
    var tries = 0;
    (function wait() {
      if (cfg('INNERTUBE_CONTEXT') || tries++ > 40) fn();
      else setTimeout(wait, 250);
    })();
  }
  whenReady(function () { loadShorts(false); });

  window.__ytSubs = {
    sync: function () { sync(); loadShorts(true); return true; },
    loadShorts: loadShorts
  };
})();
