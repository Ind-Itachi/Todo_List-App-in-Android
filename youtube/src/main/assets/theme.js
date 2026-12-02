/*
 * "Liquid glass" cinematic dark saffron theme for YouTube's pages.
 *
 * Four colours:
 *   Night ink     #0C0907  backgrounds
 *   Smoked umber  #1E1610  glass tint for bars, cards, menus
 *   Deep saffron  #FF9933  accents: active tab, progress bar, buttons, chips, light
 *   Temple ivory  #F4E8D4  text and icons (lighter shades = ivory with transparency)
 *
 * - Forces YouTube's dark mode and overrides its colour variables.
 * - A slowly drifting saffron "liquid light" behind the pages; frosted-glass
 *   top bar, tab bar, chips and menus (the top bar firms up as you scroll).
 * - Feed items rise in as they appear and react to scrolling; anything touched
 *   presses in, and a saffron ripple follows the finger.
 * Everything animates on the GPU (transform / opacity) to keep scrolling smooth.
 */
(function () {
  if (window.__ytTheme) return;
  window.__ytTheme = true;

  var INK = '#0C0907', UMBER = '#1E1610', SAFFRON = '#FF9933', IVORY = '#F4E8D4';
  function ivory(a) { return 'rgba(244,232,212,' + a + ')'; }
  function saffron(a) { return 'rgba(255,153,51,' + a + ')'; }
  function umber(a) { return 'rgba(30,22,16,' + a + ')'; }
  var EASE = 'cubic-bezier(.2,.8,.2,1)';
  var GLASS = 'backdrop-filter: blur(20px) saturate(170%) !important; -webkit-backdrop-filter: blur(20px) saturate(170%) !important;';

  var vars = {
    // Kept solid: YouTube draws icon details (the door in Home, the play mark in Shorts)
    // in this colour. Page areas are made see-through further down instead, so the
    // liquid light still shows; panels are glass.
    '--yt-spec-base-background': INK,
    '--yt-spec-general-background-a': 'transparent',
    '--yt-spec-general-background-b': 'transparent',
    '--yt-spec-general-background-c': umber(0.55),
    '--yt-spec-raised-background': umber(0.78),
    '--yt-spec-menu-background': umber(0.86),
    '--yt-spec-inverted-background': IVORY,
    '--yt-spec-additive-background': ivory(0.08),
    '--yt-spec-brand-background-solid': INK,
    '--yt-spec-brand-background-primary': umber(0.55),
    '--yt-spec-brand-background-secondary': umber(0.7),
    '--yt-spec-snackbar-background': umber(0.92),
    '--yt-spec-text-primary': IVORY,
    '--yt-spec-text-primary-inverse': INK,
    '--yt-spec-text-secondary': ivory(0.66),
    '--yt-spec-text-disabled': ivory(0.38),
    '--yt-spec-call-to-action': SAFFRON,
    '--yt-spec-call-to-action-inverse': SAFFRON,
    '--yt-spec-themed-blue': SAFFRON,
    '--yt-spec-static-brand-red': SAFFRON,
    '--yt-spec-brand-button-background': SAFFRON,
    '--yt-spec-brand-icon-active': SAFFRON,
    '--yt-spec-brand-icon-inactive': ivory(0.66),
    '--yt-spec-icon-active-other': IVORY,
    '--yt-spec-icon-inactive': ivory(0.66),
    '--yt-spec-icon-disabled': ivory(0.38),
    '--yt-spec-10-percent-layer': ivory(0.10),
    '--yt-spec-badge-chip-background': ivory(0.10),
    '--yt-spec-button-chip-background-hover': ivory(0.18),
    '--yt-spec-outline': ivory(0.14),
    '--yt-spec-touch-response': saffron(0.6),
    '--yt-spec-mono-filled': IVORY,
    '--yt-spec-mono-filled-hover': '#E8DAC2',
    '--yt-spec-mono-tonal': ivory(0.10),
    '--yt-spec-mono-tonal-hover': ivory(0.18),
    '--yt-spec-suggested-action': saffron(0.15),
    '--yt-spec-wordmark-text': IVORY,
    '--yt-spec-static-overlay-background-brand': SAFFRON,
    '--yt-spec-dark-red': SAFFRON,
    '--yt-spec-red-indicator': SAFFRON,
    '--yt-spec-error-indicator': SAFFRON
  };
  var decl = Object.keys(vars).map(function (k) { return k + ':' + vars[k] + ' !important;'; }).join('');

  var ITEMS = 'ytm-rich-item-renderer, ytm-video-with-context-renderer, ytm-compact-video-renderer, ' +
    'ytm-reel-item-renderer, ytm-shorts-lockup-view-model, ytm-compact-playlist-renderer, ' +
    'ytm-compact-channel-renderer, ytm-channel-list-item-renderer, ytm-playlist-video-renderer';
  var PLAYER_BUTTONS = 'button.player-control-play-pause-icon, .player-controls-middle button, .player-middle-controls button, ' +
    '.player-controls-top button, .player-controls-top .icon-button, .player-controls-bottom .icon-button, ' +
    'ytm-custom-control .icon-button, .fullscreen-icon, .ytm-autonav-toggle-button-container';
  var THUMBS = 'ytm-thumbnail-cover, .media-item-thumbnail-container, .video-thumbnail-container-large, ' +
    '.video-thumbnail-container-compact, yt-thumbnail-view-model, .shortsLockupViewModelHostThumbnailContainer, ' +
    '.reel-item-thumbnail, ytm-shorts-lockup-view-model .shortsLockupViewModelHostThumbnail';

  var css = [
    'html, html[dark], html[darker-dark-theme], ytm-app, ytd-app {' + decl + 'color-scheme: dark !important;}',
    'html { background: ' + INK + ' !important; --sg-scroll: 0; }',
    'body, ytm-app, ytm-browse, ytm-single-column-browse-results-renderer, ytm-single-column-watch-next-results-renderer,',
    '.page-container, ytm-rich-grid-renderer, ytm-section-list-renderer, .tab-content { background: transparent !important; }',

    // Liquid light behind everything.
    '#__sgLiquid { position: fixed; inset: -30vmax; z-index: -1; pointer-events: none; will-change: transform;',
    '  background: radial-gradient(38vmax 38vmax at 22% 18%, ' + saffron(0.16) + ', transparent 62%),',
    '    radial-gradient(46vmax 46vmax at 82% 32%, rgba(140,70,20,.26), transparent 62%),',
    '    radial-gradient(52vmax 52vmax at 50% 88%, ' + saffron(0.09) + ', transparent 62%), ' + INK + ';',
    '  animation: sgDrift 28s ease-in-out infinite alternate; }',
    '@keyframes sgDrift { 0% { transform: translate3d(0,0,0) rotate(0); } 50% { transform: translate3d(4vmax,-3vmax,0) rotate(8deg); }',
    '  100% { transform: translate3d(-3vmax,4vmax,0) rotate(-6deg); } }',

    // Glass top bar (firms up as you scroll) and tab bar.
    // The frosted blur sits on a ::before layer, never on the bar itself: a blur on an
    // element changes where pop-ups inside it are placed (search box, menus).
    'ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar {',
    '  background: rgba(18,13,10, calc(.30 + .50 * var(--sg-scroll))) !important; isolation: isolate;',
    '  border-bottom: 1px solid ' + ivory(0.07) + ' !important; box-shadow: 0 8px 24px -16px rgba(0,0,0, calc(.9 * var(--sg-scroll))) !important;',
    '  transition: background .25s ease, box-shadow .25s ease; }',
    'ytm-pivot-bar-renderer { background: ' + umber(0.55) + ' !important; isolation: isolate;',
    '  border-top: 1px solid ' + ivory(0.08) + ' !important; box-shadow: 0 -10px 30px -18px ' + saffron(0.35) + ' !important; }',
    'ytm-mobile-topbar-renderer::before, header.mobile-topbar-header::before, ytm-pivot-bar-renderer::before {',
    '  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; ' + GLASS + ' }',
    // Tabs: icons stay crisp. Only the icon / label colour changes (never every inner
    // shape, which turned filled icons into solid blobs); the selected tab sits on a
    // small saffron-tinted glass capsule.
    'ytm-pivot-bar-item-renderer { transition: transform .25s ' + EASE + '; }',
    'ytm-pivot-bar-item-renderer:active { transform: scale(.88); }',
    '.pivot-bar-item-tab { color: ' + ivory(0.70) + ' !important; position: relative; isolation: isolate; }',
    '.pivot-bar-item-tab svg { fill: currentColor; }',
    '.pivot-bar-item-tab[aria-selected="true"] { color: #FFD3A1 !important; }',
    '.pivot-bar-item-tab[aria-selected="true"] .pivot-bar-item-title { color: #FFB866 !important; font-weight: 600; }',
    '.pivot-bar-item-tab[aria-selected="true"]::before { content: ""; position: absolute; z-index: -1; left: 50%; top: 4px;',
    '  width: 58px; height: 32px; margin-left: -29px; border-radius: 16px;',
    '  background: ' + saffron(0.16) + '; border: 1px solid ' + saffron(0.38) + ';',
    '  box-shadow: inset 0 1px 0 ' + ivory(0.10) + ', 0 4px 16px -6px ' + saffron(0.45) + ';',
    '  animation: sgCapsule .35s ' + EASE + ' both; }',
    '@keyframes sgCapsule { from { transform: scale(.6); opacity: 0; } to { transform: none; opacity: 1; } }',

    // Glass chips; the selected one is a saffron gradient.
    'ytm-chip-cloud-chip-renderer .chip-container, yt-chip-cloud-chip-renderer #chip-container {',
    '  background: ' + ivory(0.08) + ' !important; color: ' + IVORY + ' !important; border: 1px solid ' + ivory(0.10) + ' !important;',
    '  ' + GLASS + ' transition: transform .2s ' + EASE + ', background .2s ease; }',
    'ytm-chip-cloud-chip-renderer .chip-container:active { transform: scale(.92); }',
    'ytm-chip-cloud-chip-renderer[selected] .chip-container, ytm-chip-cloud-chip-renderer .chip-container[aria-selected="true"],',
    'yt-chip-cloud-chip-renderer[selected] #chip-container {',
    '  background: linear-gradient(135deg, #FFC27A, ' + SAFFRON + ' 55%, #E07A12) !important; color: ' + INK + ' !important; border-color: transparent !important; }',

    // Menus, sheets (player settings, share) and dialogs: warm glass tint only.
    // No blur or layout changes here, so YouTube can position and open them normally.
    'ytm-menu-popup-renderer, .bottom-sheet-layout, .bottom-sheet-media-menu-item, ytm-bottom-sheet-renderer .bottom-sheet-layout,',
    'tp-yt-paper-dialog, ytm-dialog .dialog-body, .dialog-container .dialog {',
    '  background-color: ' + umber(0.96) + ' !important; }',

    // Feed items: rise in; press in when touched.
    ITEMS + ' { animation: sgRise .55s ' + EASE + ' backwards; transition: transform .18s ' + EASE + '; transform-origin: 50% 40%; }',
    '@keyframes sgRise { from { opacity: 0; transform: translate3d(0,22px,0) scale(.97); } to { opacity: 1; transform: none; } }',
    ITEMS.split(', ').map(function (s) { return s + ':active'; }).join(', ') + ' { transform: scale(.965); }',

    // Thumbnails: rounded, filmic, softly lifted; scale in as they scroll into view.
    THUMBS + ' { border-radius: 18px !important; overflow: hidden !important;',
    '  box-shadow: 0 14px 30px -18px rgba(0,0,0,.9), 0 0 0 1px ' + ivory(0.06) + ' !important; }',
    'img.video-thumbnail-img, ytm-thumbnail-cover img, yt-thumbnail-view-model img { filter: saturate(1.08) contrast(1.05) !important; }',
    '@supports (animation-timeline: view()) {',
    '  ' + THUMBS + ' { animation: sgView linear both; animation-timeline: view(); animation-range: entry 0% cover 28%; }',
    '  @keyframes sgView { from { transform: scale(.92); opacity: .55; } to { transform: none; opacity: 1; } } }',

    // Buttons: glass, saffron for the main action, press animation.
    '.yt-spec-button-shape-next { transition: transform .18s ' + EASE + ' !important; }',
    '.yt-spec-button-shape-next:active { transform: scale(.92) !important; }',
    '.yt-spec-button-shape-next--tonal, .yt-spec-button-shape-next--outline { background: ' + ivory(0.10) + ' !important; ' + GLASS + ' }',
    '.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--call-to-action,',
    '.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--mono {',
    '  background: linear-gradient(135deg, #FFC27A, ' + SAFFRON + ' 55%, #E07A12) !important; color: ' + INK + ' !important;',
    '  box-shadow: 0 6px 18px -8px ' + saffron(0.8) + ' !important; }',

    // Video progress bars and scrubber.
    '.ytp-play-progress, .ytp-swatch-background-color, .ytm-progress-bar-played, .progress-bar-played,',
    '.ytProgressBarLineProgressBarPlayed, .ytProgressBarLineProgressBarPlayedRefresh,',
    '.YtProgressBarLineProgressBarPlayed, .YtProgressBarLineProgressBarPlayedRefresh,',
    '.ytm-thumbnail-overlay-resume-playback-progress-renderer, .thumbnail-overlay-resume-playback-progress,',
    '.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment {',
    '  background: linear-gradient(90deg, #E07A12, ' + SAFFRON + ' 60%, #FFC27A) !important; box-shadow: 0 0 10px ' + saffron(0.6) + '; }',
    '.ytp-scrubber-button, .ytProgressBarPlayheadProgressBarPlayheadDot, .YtProgressBarPlayheadProgressBarPlayheadDot {',
    '  background: ' + SAFFRON + ' !important; box-shadow: 0 0 0 4px ' + saffron(0.25) + ' !important; }',

    // Video player controls as liquid glass: round frosted buttons, glass time pill,
    // softer dim layer, saffron progress (above).
    '.player-controls-background, .ytp-gradient-top, .ytp-gradient-bottom {',
    '  background: radial-gradient(120% 90% at 50% 50%, rgba(12,9,7,.10), rgba(12,9,7,.55)) !important; }',
    PLAYER_BUTTONS + ' {',
    '  background: ' + umber(0.42) + ' !important; ' + GLASS + ' border: 1px solid ' + ivory(0.16) + ' !important;',
    '  border-radius: 999px !important; color: ' + IVORY + ' !important;',
    '  box-shadow: inset 0 1px 0 ' + ivory(0.10) + ', 0 10px 26px -12px rgba(0,0,0,.75) !important;',
    '  transition: transform .18s ' + EASE + ', background .2s ease !important; }',
    PLAYER_BUTTONS.split(', ').map(function (s) { return s + ':active'; }).join(', ') + ' {',
    '  transform: scale(.88) !important; background: ' + saffron(0.30) + ' !important; }',
    'button.player-control-play-pause-icon, .player-middle-controls .player-control-play-pause-icon {',
    '  box-shadow: 0 0 0 1px ' + saffron(0.35) + ', 0 0 26px -6px ' + saffron(0.55) + ', inset 0 1px 0 ' + ivory(0.12) + ' !important; }',
    '.player-controls-bottom .ytm-time-display, .ytm-time-display, .ytp-time-display {',
    '  background: ' + umber(0.45) + ' !important; ' + GLASS + ' border: 1px solid ' + ivory(0.12) + ' !important;',
    '  border-radius: 12px !important; padding: 2px 10px !important; }',
    '.ytm-progress-bar, .progress-bar-background, .ytProgressBarLineProgressBarLine, .YtProgressBarLineProgressBarLine,',
    '.ytp-progress-list { background: ' + ivory(0.18) + ' !important; border-radius: 3px; }',
    '.progress-bar-loaded, .ytp-load-progress, .ytProgressBarLineProgressBarLoaded, .YtProgressBarLineProgressBarLoaded {',
    '  background: ' + ivory(0.30) + ' !important; }',
    // Like / share / save row under the video: glass pills.
    'ytm-slim-video-action-bar-renderer .yt-spec-button-shape-next, ytm-segmented-like-dislike-button-renderer .yt-spec-button-shape-next {',
    '  background: ' + ivory(0.09) + ' !important; ' + GLASS + ' border: 1px solid ' + ivory(0.10) + ' !important; }',

    // Live badges and other red accents.
    '.badge-style-type-live-now, .ytm-badge-style-type-live-now, ytm-thumbnail-overlay-time-status-renderer[data-style="LIVE"] {',
    '  background: ' + SAFFRON + ' !important; color: ' + INK + ' !important; }',

    // Touch ripple.
    '.__sgRipple { position: fixed; z-index: 2147483646; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%;',
    '  pointer-events: none; background: radial-gradient(circle, ' + saffron(0.42) + ', ' + saffron(0) + ' 70%);',
    '  animation: sgRipple .6s ' + EASE + ' forwards; }',
    '@keyframes sgRipple { from { transform: scale(.4); opacity: 1; } to { transform: scale(7); opacity: 0; } }',

    '::selection { background: ' + saffron(0.35) + '; }',
    '@media (prefers-reduced-motion: reduce) { #__sgLiquid, ' + ITEMS + ' { animation: none !important; } }'
  ].join('\n');

  // The YouTube players inside the app's Shorts screen (embeds with controls=0):
  // the app draws its own controls, so hide every overlay YouTube would show there
  // (big play button, pause/play flash, title, logo, end screens, "more videos").
  if (location.pathname.indexOf('/embed/') === 0 && /[?&]controls=0/.test(location.search)) {
    // Everything inside the player except the picture (YouTube's mobile player has its
    // own play / pause button, top and bottom bars), plus the desktop-style overlays.
    css += '\n.html5-video-player > :not(.html5-video-container):not(video),' +
      ' #player-control-overlay, ytm-custom-control, .player-controls-background, .player-controls-content,' +
      ' .player-controls-middle, .player-middle-controls, .player-control-play-pause-icon, .player-controls-top,' +
      ' .player-controls-bottom, .ytm-autonav-bar, [class*="CuedOverlay"], [class*="cued-overlay"],' +
      ' [class*="LargePlayButton"], [class*="large-play"], .ytmCuedOverlayHost' +
      ' { display: none !important; opacity: 0 !important; pointer-events: none !important; }';
    css += '\n.ytp-large-play-button, .ytp-bezel, .ytp-bezel-text-wrapper, .ytp-bezel-text-hide, .ytp-pause-overlay,' +
      ' .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom, .ytp-watermark, .ytp-title,' +
      ' .ytp-show-cards-title, .ytp-impression-link, .ytp-youtube-button, .ytp-ce-element, .ytp-cards-teaser,' +
      ' .ytp-paid-content-overlay, .ytp-spinner, .ytp-contextmenu, .ytp-endscreen-content, .ytp-autonav-endscreen,' +
      ' .ytp-cued-thumbnail-overlay, .ytp-overflow-button, .ytp-share-button, .ytp-watch-later-button' +
      ' { display: none !important; opacity: 0 !important; }';
  }

  function forceDark() {
    var root = document.documentElement;
    if (root && !root.hasAttribute('dark')) root.setAttribute('dark', '');
  }

  function addLiquid() {
    if (!document.body || document.getElementById('__sgLiquid')) return;
    var d = document.createElement('div');
    d.id = '__sgLiquid';
    document.body.insertBefore(d, document.body.firstChild);
  }

  function addStyle() {
    var parent = document.head || document.documentElement;
    if (!parent) { setTimeout(addStyle, 10); return; }
    forceDark();
    if (!document.getElementById('__ytThemeStyle')) {
      var s = document.createElement('style');
      s.id = '__ytThemeStyle';
      s.textContent = css;
      parent.appendChild(s);
    }
    addLiquid();
  }

  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);
  try {
    new MutationObserver(forceDark).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
  } catch (e) {}

  // :active styles need a touch listener on mobile.
  document.addEventListener('touchstart', function () {}, { passive: true });

  // Saffron ripple where the screen is touched (not over the playing video).
  document.addEventListener('pointerdown', function (e) {
    if (!document.body || (e.target && e.target.closest && e.target.closest('.html5-video-player, video'))) return;
    var r = document.createElement('div');
    r.className = '__sgRipple';
    r.style.left = e.clientX + 'px';
    r.style.top = e.clientY + 'px';
    document.body.appendChild(r);
    setTimeout(function () { r.remove(); }, 650);
  }, { passive: true, capture: true });

  // Top bar glass firms up as the page scrolls.
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var f = Math.min(1, (window.scrollY || 0) / 160);
      document.documentElement.style.setProperty('--sg-scroll', f.toFixed(2));
    });
  }, { passive: true });
})();
