/*
 * "Cinematic dark saffron" theme for YouTube's pages.
 *
 * Four colours:
 *   Night ink     #0C0907  backgrounds
 *   Smoked umber  #1E1610  bars, cards, menus
 *   Deep saffron  #FF9933  accents: active tab, progress bar, buttons, chips
 *   Temple ivory  #F4E8D4  text and icons (lighter shades = ivory with transparency)
 *
 * Forces YouTube's dark mode and overrides its colour variables.
 */
(function () {
  if (window.__ytTheme) return;
  window.__ytTheme = true;

  var INK = '#0C0907', UMBER = '#1E1610', SAFFRON = '#FF9933', IVORY = '#F4E8D4';
  function ivory(a) { return 'rgba(244,232,212,' + a + ')'; }
  function saffron(a) { return 'rgba(255,153,51,' + a + ')'; }

  var vars = {
    '--yt-spec-base-background': INK,
    '--yt-spec-raised-background': UMBER,
    '--yt-spec-menu-background': UMBER,
    '--yt-spec-inverted-background': IVORY,
    '--yt-spec-additive-background': ivory(0.08),
    '--yt-spec-general-background-a': INK,
    '--yt-spec-general-background-b': INK,
    '--yt-spec-general-background-c': UMBER,
    '--yt-spec-brand-background-solid': INK,
    '--yt-spec-brand-background-primary': 'rgba(12,9,7,0.97)',
    '--yt-spec-brand-background-secondary': 'rgba(30,22,16,0.95)',
    '--yt-spec-snackbar-background': UMBER,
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
    '--yt-spec-outline': ivory(0.16),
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

  var css = [
    'html, html[dark], html[darker-dark-theme], ytm-app, ytd-app {' + decl + 'color-scheme: dark !important;}',
    'html, body, ytm-app, ytm-browse, ytm-single-column-browse-results-renderer,',
    'ytm-single-column-watch-next-results-renderer, .page-container { background-color: ' + INK + ' !important; }',

    // Cinematic top bar and tab bar: soft umber gradient with a saffron hairline.
    'ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar {',
    '  background: linear-gradient(180deg, ' + UMBER + ' 0%, ' + INK + ' 100%) !important;',
    '  box-shadow: 0 1px 0 ' + saffron(0.18) + ' !important; }',
    'ytm-pivot-bar-renderer {',
    '  background: linear-gradient(0deg, ' + UMBER + ' 0%, ' + INK + ' 100%) !important;',
    '  border-top: 1px solid ' + saffron(0.18) + ' !important; }',
    'ytm-pivot-bar-item-renderer [aria-selected="true"], ytm-pivot-bar-item-renderer [aria-selected="true"] *,',
    '.pivot-bar-item-tab[aria-selected="true"], .pivot-bar-item-tab[aria-selected="true"] * {',
    '  color: ' + SAFFRON + ' !important; fill: ' + SAFFRON + ' !important; }',

    // Feed filter chips (All, Music, ...).
    'ytm-chip-cloud-chip-renderer .chip-container, yt-chip-cloud-chip-renderer #chip-container {',
    '  background: ' + ivory(0.10) + ' !important; color: ' + IVORY + ' !important; }',
    'ytm-chip-cloud-chip-renderer[selected] .chip-container, ytm-chip-cloud-chip-renderer .chip-container[aria-selected="true"],',
    'yt-chip-cloud-chip-renderer[selected] #chip-container {',
    '  background: ' + SAFFRON + ' !important; color: ' + INK + ' !important; }',

    // Rounded, filmic thumbnails.
    'ytm-thumbnail-cover, .media-item-thumbnail-container, .video-thumbnail-container-large,',
    '.video-thumbnail-container-compact, yt-thumbnail-view-model, .shortsLockupViewModelHostThumbnailContainer {',
    '  border-radius: 14px !important; overflow: hidden !important; }',
    'img.video-thumbnail-img, ytm-thumbnail-cover img, yt-thumbnail-view-model img {',
    '  filter: saturate(1.08) contrast(1.05) !important; }',

    // Video progress bars and scrubber in saffron.
    '.ytp-play-progress, .ytp-swatch-background-color, .ytm-progress-bar-played, .progress-bar-played,',
    '.ytProgressBarLineProgressBarPlayed, .ytProgressBarLineProgressBarPlayedRefresh,',
    '.YtProgressBarLineProgressBarPlayed, .YtProgressBarLineProgressBarPlayedRefresh,',
    '.ytm-thumbnail-overlay-resume-playback-progress-renderer, .thumbnail-overlay-resume-playback-progress,',
    '.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment {',
    '  background: ' + SAFFRON + ' !important; background-color: ' + SAFFRON + ' !important; }',
    '.ytp-scrubber-button, .ytProgressBarPlayheadProgressBarPlayheadDot, .YtProgressBarPlayheadProgressBarPlayheadDot {',
    '  background: ' + SAFFRON + ' !important; }',

    // Primary buttons (Subscribe etc.).
    '.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--call-to-action,',
    '.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--mono {',
    '  background: ' + SAFFRON + ' !important; color: ' + INK + ' !important; }',

    // Live badges and other red accents.
    '.badge-style-type-live-now, .ytm-badge-style-type-live-now, ytm-thumbnail-overlay-time-status-renderer[data-style="LIVE"] {',
    '  background: ' + SAFFRON + ' !important; color: ' + INK + ' !important; }',

    '::selection { background: ' + saffron(0.35) + '; }'
  ].join('\n');

  function forceDark() {
    var root = document.documentElement;
    if (!root) return;
    if (!root.hasAttribute('dark')) root.setAttribute('dark', '');
  }

  function addStyle() {
    var parent = document.head || document.documentElement;
    if (!parent) { setTimeout(addStyle, 10); return; }
    forceDark();
    if (document.getElementById('__ytThemeStyle')) return;
    var s = document.createElement('style');
    s.id = '__ytThemeStyle';
    s.textContent = css;
    parent.appendChild(s);
  }

  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);
  // YouTube may rewrite the <html> attributes when it starts; keep dark mode on.
  try {
    new MutationObserver(forceDark).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
  } catch (e) {}
})();
