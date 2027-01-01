(function () {
  if (window.__T3_MOBILE_BRIDGE__) return;
  window.__T3_MOBILE_BRIDGE__ = true;

  var bridge = window.Android || window.AndroidBridge;
  if (bridge && !window.AndroidBridge) {
    window.AndroidBridge = bridge;
  }
  var token = window.__AG_NATIVE_BRIDGE_TOKEN__ || '';

  // 1. Mobile CSS polish (IME inset var, bottom-docked composer, 4/8px spacing rhythm)
  if (!document.getElementById('t3-mobile-polish')) {
    var style = document.createElement('style');
    style.id = 't3-mobile-polish';
    style.textContent = [
      ':root { --android-ime-height: 0px; }',
      'html, body { overscroll-behavior: none; overflow-x: hidden; -webkit-tap-highlight-color: transparent; }',
      'time, [data-slot="badge"], .tabular-nums { font-variant-numeric: tabular-nums lining-nums; }',
      '@media (max-width: 767px) {',
      '  /* Consistent 16px (2x8px) mobile horizontal gutter across header, timeline & composer */',
      '  :root {',
      '    --workspace-gutter: 1rem;',
      '    --workspace-titlebar-control-gap: 0.5rem;',
      '  }',
      '  .chat-composer-lane {',
      '    padding-inline-start: calc(env(safe-area-inset-left, 0px) + 1rem + var(--chat-lane-inset-start, 0px)) !important;',
      '    padding-inline-end: calc(env(safe-area-inset-right, 0px) + 1rem + var(--chat-lane-inset-end, 0px)) !important;',
      '    padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)) !important;',
      '  }',
      '  [data-chat-canvas] .messages-timeline-scroll {',
      '    padding-inline-start: calc(1rem + var(--chat-lane-inset-start, 0px) - var(--chat-timeline-gutter, 0px)) !important;',
      '    padding-inline-end: calc(1rem + var(--chat-lane-inset-end, 0px) - var(--chat-timeline-gutter, 0px)) !important;',
      '  }',
      '  /* Bottom-dock the empty-thread / main-screen composer (removes T3 Code ::before 50% vertical spacer) */',
      '  [data-chat-composer-overlay="true"] {',
      '    justify-content: flex-end !important;',
      '  }',
      '  [data-chat-composer-overlay="true"]::before {',
      '    display: none !important;',
      '    content: none !important;',
      '    flex-basis: 0px !important;',
      '    height: 0px !important;',
      '  }',
      '  /* Keep draft hero headline cleanly spaced above bottom composer; hide when keyboard opens */',
      '  [data-chat-composer-stack="true"] > .bottom-full > div {',
      '    padding-bottom: 16px !important;',
      '  }',
      '  html[data-t3-ime-open="1"] [data-chat-composer-stack="true"] > .bottom-full,',
      '  html[data-t3-terminal-open="1"] [data-chat-composer-stack="true"] > .bottom-full,',
      '  [data-chat-composer-overlay="true"][data-t3-compact-chat="1"] [data-chat-composer-stack="true"] > .bottom-full {',
      '    display: none !important;',
      '  }',
      '  [data-chat-composer-overlay="true"] {',
      '    overflow: hidden !important;',
      '  }',
      '  /* Honor user font-size setting (12-16px+) inside composer while keeping comfortable line-height */',
      '  .composer-tiptap.ProseMirror {',
      '    line-height: 1.45 !important;',
      '  }',
      '  /* Keep inline follow-up suggestion + [->] arrow on one clean line at all font sizes */',
      '  [data-t3-suggestion-row="1"] {',
      '    display: flex !important;',
      '    flex-wrap: nowrap !important;',
      '    align-items: center !important;',
      '    gap: 8px !important;',
      '    width: 100% !important;',
      '    max-width: 100% !important;',
      '    min-width: 0 !important;',
      '  }',
      '  [data-t3-suggestion-row="1"] > :not(button) {',
      '    flex: 1 1 auto !important;',
      '    min-width: 0 !important;',
      '    overflow: hidden !important;',
      '    text-overflow: ellipsis !important;',
      '    white-space: nowrap !important;',
      '  }',
      '  button[aria-label="Use suggested prompt"] {',
      '    flex: 0 0 auto !important;',
      '    margin-inline-start: 0 !important;',
      '    top: 0 !important;',
      '    display: inline-flex !important;',
      '    align-items: center !important;',
      '  }',
      '  /* Keep composer model picker anchored left beside attach button (no left<->right jump) */',
      '  [data-chat-composer-controls="footer"] {',
      '    justify-content: flex-start !important;',
      '    gap: 4px !important;',
      '  }',
      '  [data-chat-composer-footer="true"] {',
      '    align-items: center !important;',
      '  }',
      '  [data-chat-composer-transition-actions="true"] {',
      '    align-items: center !important;',
      '    gap: 8px !important;',
      '  }',
      '  [data-chat-composer-resting-controls="true"] {',
      '    align-items: center !important;',
      '    min-height: 32px !important;',
      '  }',
      '  /* Match inactive/collapsed in-conversation prompt box to active/home/reference layout */',
      '  [data-chat-composer-mobile-collapsed="true"] button[data-chat-composer-transition-actions="true"] {',
      '    position: absolute !important;',
      '    right: 12px !important;',
      '    bottom: 8px !important;',
      '    z-index: 2 !important;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="true"][data-t3-empty-composer="1"] button[data-chat-composer-transition-actions="true"] {',
      '    background: var(--secondary, rgba(128,128,128,0.16)) !important;',
      '    color: var(--muted-foreground, #71717a) !important;',
      '    opacity: 1 !important;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="true"] [data-chat-composer-transition-prompt="true"] {',
      '    padding-inline-end: 0 !important;',
      '  }',
      '  .t3-mob-collapsed-attach, .t3-mob-collapsed-mic {',
      '    display: inline-flex; align-items: center; justify-content: center;',
      '    width: 32px; height: 32px; padding: 0; border: none; border-radius: 9999px;',
      '    background: transparent; color: var(--muted-foreground, #71717a);',
      '    cursor: pointer; flex: 0 0 auto;',
      '    transition: transform 120ms ease-out, background-color 140ms ease;',
      '  }',
      '  .t3-mob-collapsed-attach {',
      '    margin-inline-start: -7px !important;',
      '  }',
      '  .t3-mob-collapsed-attach:active, .t3-mob-collapsed-mic:active {',
      '    transform: scale(0.94); background: var(--muted, rgba(128,128,128,0.14));',
      '  }',
      '  .t3-mob-collapsed-mic {',
      '    position: absolute; right: 50px; bottom: 8px; z-index: 2;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="true"] [data-chat-composer-transition-prompt="true"] {',
      '    padding-bottom: 6px !important;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="true"] > .h-8 {',
      '    height: 36px !important;',
      '    min-height: 36px !important;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="true"] [data-chat-composer-resting-controls="true"] {',
      '    padding-inline-end: 84px !important;',
      '    gap: 2px !important;',
      '  }',
      '  [data-chat-composer-mobile-collapsed="false"] .t3-mob-collapsed-attach,',
      '  [data-chat-composer-mobile-collapsed="false"] .t3-mob-collapsed-mic {',
      '    display: none !important;',
      '  }',
      '  /* Preserve compact switch geometry & crisp icon alignment everywhere */',
      '  [role="switch"] { min-height: 0 !important; flex-shrink: 0; }',
      '  /* Native two-level mobile Settings UI (replaces cramped left icon rail) */',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-rail="1"] { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] {',
      '    width: 100% !important; max-width: 100% !important;',
      '    flex: 1 1 100% !important; min-width: 0 !important;',
      '    overflow-x: hidden !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-main="1"] { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] {',
      '    width: 100% !important; max-width: 100% !important; min-width: 100% !important;',
      '    flex: 1 1 100% !important; border-right: none !important;',
      '    padding: 0 0 calc(24px + env(safe-area-inset-bottom, 0px)) 0 !important;',
      '    background: var(--muted, rgba(128,128,128,0.06)) !important;',
      '    overflow-y: auto !important; overflow-x: hidden !important;',
      '    display: flex !important; flex-direction: column !important; align-items: stretch !important;',
      '    gap: 0 !important; scrollbar-width: thin;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-row="1"] {',
      '    width: calc(100% - 32px) !important; min-height: 52px !important; height: auto !important;',
      '    padding: 12px 16px !important; margin: 0 16px !important; border-radius: 0 !important;',
      '    display: flex !important; flex-direction: row !important; align-items: center !important;',
      '    justify-content: flex-start !important; gap: 12px !important;',
      '    background: var(--card, var(--background, #ffffff)) !important;',
      '    border: none !important;',
      '    border-bottom: 1px solid var(--border, rgba(128,128,128,0.14)) !important; text-align: left !important;',
      '    box-sizing: border-box !important; transition: transform 120ms ease-out, background-color 140ms ease !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-row="1"]:active {',
      '    transform: scale(0.985) !important;',
      '    background: var(--accent, rgba(128,128,128,0.14)) !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-row="1"][aria-selected="true"],',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-row="1"][data-state="active"] {',
      '    background: var(--accent, rgba(128,128,128,0.12)) !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] .t3-mob-row-first {',
      '    margin-top: 12px !important; border-top-left-radius: 12px !important; border-top-right-radius: 12px !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] .t3-mob-row-last {',
      '    border-bottom-left-radius: 12px !important; border-bottom-right-radius: 12px !important; border-bottom: none !important;',
      '  }',
      '  /* Clean Settings search trigger & active search input bar (never stretches clear button) */',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-search="1"] {',
      '    width: calc(100% - 32px) !important; min-height: 44px !important; height: auto !important;',
      '    margin: 12px 16px 0 16px !important; padding: 8px 12px !important;',
      '    border-radius: 12px !important; border: none !important;',
      '    background: var(--card, var(--background, #ffffff)) !important;',
      '    display: flex !important; flex-direction: row !important; align-items: center !important;',
      '    justify-content: flex-start !important; gap: 8px !important;',
      '    box-sizing: border-box !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-search-wrap="1"] {',
      '    width: calc(100% - 32px) !important; min-height: 44px !important;',
      '    margin: 12px 16px 4px 16px !important; padding: 4px 8px 4px 12px !important;',
      '    border-radius: 12px !important;',
      '    background: var(--card, var(--background, #ffffff)) !important;',
      '    display: flex !important; flex-direction: row !important; align-items: center !important;',
      '    gap: 8px !important; box-sizing: border-box !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] input {',
      '    flex: 1 1 auto !important; min-width: 0 !important; width: auto !important;',
      '    min-height: 36px !important; height: auto !important;',
      '    background: transparent !important; color: var(--foreground, currentColor) !important;',
      '    border: none !important; outline: none !important; box-shadow: none !important;',
      '    padding: 4px 0 !important; margin: 0 !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [data-t3-mob-search-wrap="1"] button {',
      '    flex: 0 0 auto !important; width: 36px !important; min-width: 36px !important;',
      '    height: 36px !important; min-height: 36px !important; margin: 0 0 0 auto !important;',
      '    padding: 0 !important; border: none !important; border-radius: 8px !important;',
      '    background: transparent !important; color: var(--muted-foreground, #71717a) !important;',
      '    display: inline-flex !important; align-items: center !important; justify-content: center !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] svg {',
      '    width: 18px !important; height: 18px !important; flex-shrink: 0 !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] .sr-only { display: none !important; }',
      '  .t3-mob-settings-menu-hdr {',
      '    position: sticky; top: 0; z-index: 10; display: flex; align-items: center;',
      '    justify-content: space-between; min-height: 56px; padding: 12px 16px;',
      '    background: color-mix(in srgb, var(--background, #101010) 88%, transparent);',
      '    -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);',
      '    border-bottom: 1px solid var(--border, rgba(128,128,128,0.18));',
      '    font-size: 18px; font-weight: 600; letter-spacing: -0.015em; color: var(--foreground, currentColor);',
      '    box-sizing: border-box;',
      '  }',
      '  .t3-mob-settings-close {',
      '    width: 44px !important; min-height: 44px !important; height: 44px !important;',
      '    padding: 0 !important; border: none !important; border-radius: 12px !important;',
      '    background: transparent !important; color: var(--muted-foreground, #71717a) !important;',
      '    display: inline-flex !important; align-items: center !important; justify-content: center !important;',
      '    cursor: pointer !important; transition: transform 120ms ease-out, background-color 140ms ease !important;',
      '  }',
      '  .t3-mob-settings-close:active { transform: scale(0.95) !important; background: var(--muted, rgba(128,128,128,0.14)) !important; }',
      '  .t3-mob-settings-label { flex: 1 1 auto; font-size: 15px; font-weight: 500; color: var(--foreground, currentColor); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '  .t3-mob-settings-chev { color: var(--muted-foreground, #71717a); display: inline-flex; align-items: center; margin-left: auto; flex-shrink: 0; opacity: 0.7; }',
      '  .t3-mob-settings-back {',
      '    display: inline-flex; align-items: center; gap: 4px; padding: 8px 12px 8px 8px;',
      '    margin-right: 12px; border-radius: 12px; border: none;',
      '    background: var(--muted, rgba(128,128,128,0.14)); color: var(--foreground, currentColor);',
      '    font-size: 13px; font-weight: 500; line-height: 1.2;',
      '    cursor: pointer; min-height: 44px !important; flex-shrink: 0;',
      '    transition: transform 120ms ease-out, background-color 140ms ease;',
      '  }',
      '  .t3-mob-settings-back:active { transform: scale(0.97); }',
      '  /* Slim scrollbars and isolated code scrolling */',
      '  [data-chat-canvas] .messages-timeline-scroll, [data-t3-settings-main="1"] { scrollbar-width: thin; }',
      '  [data-chat-canvas] pre { overflow-x: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }',
      '  .t3-mob-install-btn { transition: transform 120ms ease-out, opacity 140ms ease, background-color 140ms ease; }',
      '  .t3-mob-install-btn:active { transform: scale(0.97); }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] .t3-mob-settings-back { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-menu-hdr,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-label,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-chev,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-mob-dup-crumb="1"] { display: none !important; }',
      '  /* Settings detail spacing polish: prevent desktop right-aligned button indents & cramped padding */',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] input,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] select,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] textarea {',
      '    max-width: 100% !important; box-sizing: border-box !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] [data-t3-mob-full-btn="1"] {',
      '    width: 100% !important; margin-left: 0 !important; margin-right: 0 !important;',
      '  }',
      '  .t3-mob-scroll-bottom {',
      '    position: fixed; right: 16px; bottom: calc(104px + env(safe-area-inset-bottom, 0px));',
      '    z-index: 40; width: 44px; height: 44px; border-radius: 9999px;',
      '    border: 1px solid var(--border, rgba(128,128,128,0.28));',
      '    background: var(--background, #101010); color: var(--foreground, currentColor);',
      '    box-shadow: 0 4px 12px rgba(0,0,0,0.25), 0 1px 3px rgba(0,0,0,0.18);',
      '    display: inline-flex; align-items: center; justify-content: center;',
      '    font-size: 18px; line-height: 1; cursor: pointer;',
      '    opacity: 0; pointer-events: none; transform: translateY(8px);',
      '    transition: opacity 150ms ease-out, transform 150ms ease-out;',
      '  }',
      '  .t3-mob-scroll-bottom.is-visible { opacity: 1; pointer-events: auto; transform: translateY(0); }',
      '  .t3-mob-scroll-bottom:active { transform: scale(0.95); }',
      '  html[data-t3-ime-open="1"] .t3-mob-scroll-bottom { opacity: 0 !important; pointer-events: none !important; }',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  // Keep conversation timeline scrolled to bottom when soft keyboard opens or typing near bottom
  function getTimelineScroller() {
    return document.querySelector('[data-chat-canvas] .messages-timeline-scroll, [data-chat-canvas]');
  }

  function scrollTimelineToBottom(onlyIfNearBottom) {
    if (window.innerWidth > 767) return;
    var scroller = getTimelineScroller();
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return;
    if (onlyIfNearBottom) {
      var distFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      if (distFromBottom > 240) return;
    }
    scroller.scrollTop = scroller.scrollHeight;
  }

  function scheduleScrollTimelineToBottom() {
    if (window.innerWidth > 767) return;
    scrollTimelineToBottom(false);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { scrollTimelineToBottom(false); });
    }
    setTimeout(function () { scrollTimelineToBottom(false); }, 120);
    setTimeout(function () { scrollTimelineToBottom(false); }, 280);
  }

  // Sync visualViewport resize (soft keyboard) to --android-ime-height & data-t3-ime-open
  var prevImeOpen = false;
  if (window.visualViewport) {
    var syncViewport = function () {
      var ime = Math.max(0, window.innerHeight - window.visualViewport.height);
      document.documentElement.style.setProperty('--android-ime-height', ime + 'px');
      var imeOpen = ime > 80;
      document.documentElement.setAttribute('data-t3-ime-open', imeOpen ? '1' : '0');
      var inComposer = Boolean(
        document.activeElement && document.activeElement.closest
        && document.activeElement.closest('.composer-tiptap.ProseMirror')
      );
      if (imeOpen && inComposer) {
        if (!prevImeOpen) {
          scheduleScrollTimelineToBottom();
        } else {
          scrollTimelineToBottom(true);
        }
        try {
          document.activeElement.scrollIntoView({ block: 'nearest' });
        } catch (_) {}
      }
      prevImeOpen = imeOpen;
    };
    window.visualViewport.addEventListener('resize', syncViewport);
    syncViewport();
  }

  document.addEventListener('focusin', function (e) {
    if (window.innerWidth > 767) return;
    if (e.target && e.target.closest && e.target.closest('.composer-tiptap.ProseMirror')) {
      scheduleScrollTimelineToBottom();
    }
  }, true);

  document.addEventListener('input', function (e) {
    if (window.innerWidth > 767) return;
    if (e.target && e.target.closest && e.target.closest('.composer-tiptap.ProseMirror')) {
      scrollTimelineToBottom(true);
    }
  }, true);

  // Route & state helpers for low-overhead DOM passes
  var pairingSettled = false;
  var lastFallbackEditor = null;
  var lastFallbackRoute = '';
  var cachedSettingsHeader = null;

  function getCurrentRoute() {
    var loc = window.location;
    if (!loc) return '';
    return (loc.pathname || '') + (loc.search || '') + (loc.hash || '');
  }

  function isPairingRoute() {
    var p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    return p.indexOf('/pair') !== -1;
  }

  function isSettingsOrSetupRoute() {
    var p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    return p.indexOf('settings') !== -1 || p.indexOf('setup') !== -1 ||
      p.indexOf('runtime') !== -1 || p.indexOf('provider') !== -1;
  }

  function matchesSettingsHeader(el) {
    if (!el || el.childElementCount > 6) return false;
    var t = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (!t || t.length > 80 || !/^Settings\s*\/\s*.+/.test(t)) return false;
    var r = el.getBoundingClientRect();
    return r.top < 120 && r.height >= 32 && r.height <= 90 && r.width > 160;
  }

  function findSettingsHeader() {
    if (cachedSettingsHeader && cachedSettingsHeader.isConnected && matchesSettingsHeader(cachedSettingsHeader)) {
      return cachedSettingsHeader;
    }
    cachedSettingsHeader = null;

    var headers = document.querySelectorAll('header');
    for (var h = 0; h < headers.length; h++) {
      if (matchesSettingsHeader(headers[h])) {
        cachedSettingsHeader = headers[h];
        return cachedSettingsHeader;
      }
    }

    var scope = document.querySelector('[role="dialog"], [aria-modal="true"], [data-t3-settings-shell="1"]');
    if (!scope && !isSettingsOrSetupRoute()) return null;

    var rootScope = scope || document;
    var allEls = rootScope.querySelectorAll('header, div');
    for (var i = 0; i < allEls.length; i++) {
      if (matchesSettingsHeader(allEls[i])) {
        cachedSettingsHeader = allEls[i];
        return cachedSettingsHeader;
      }
    }
    return null;
  }

  // 2. Stale-cookie recovery: hide pairing screen and auto-redirect once to #token=
  function checkPairingPrompt() {
    var body = document.body;
    if (!body) return;
    var onPairRoute = isPairingRoute();
    var bodyHidden = body.style.opacity === '0';
    if (pairingSettled && !onPairRoute && !bodyHidden) return;

    // Fast path: if main workspace UI is mounted outside /pair, pairing is already complete
    if (!onPairRoute && !bodyHidden &&
        document.querySelector('[data-chat-canvas], [data-chat-composer-overlay="true"], .composer-tiptap')) {
      pairingSettled = true;
      return;
    }

    // Use textContent (no forced layout flush) on the smallest relevant container
    var target = document.getElementById('root') || body;
    var text = target.textContent || '';
    if (text && text.indexOf('Pair with this environment') !== -1) {
      pairingSettled = false;
      body.style.opacity = '0';
      if (bridge && typeof bridge.getPairingUrl === 'function'
          && sessionStorage.getItem('t3_auto_paired') !== '1') {
        var pairingUrl = bridge.getPairingUrl(token);
        if (pairingUrl && pairingUrl.indexOf('#token=') !== -1) {
          sessionStorage.setItem('t3_auto_paired', '1');
          window.location.replace(pairingUrl);
        }
      }
    } else {
      if (bodyHidden) body.style.opacity = '1';
      if (!onPairRoute && document.querySelector('[data-chat-canvas], [data-chat-composer-overlay="true"], .composer-tiptap, header, nav')) {
        pairingSettled = true;
      }
    }
  }

  // 2b. Mobile UX (UI-03): Pin the empty-thread / main-screen composer to the bottom of the screen
  function pinEmptyComposerToBottom() {
    if (window.innerWidth > 767) return;

    // Primary path: T3 Code ChatView uses [data-chat-composer-overlay="true"] with a ::before 50% spacer
    var overlays = document.querySelectorAll('[data-chat-composer-overlay="true"]');
    if (overlays.length > 0) {
      for (var o = 0; o < overlays.length; o++) {
        var ov = overlays[o];
        if (ov.getAttribute('data-t3-composer-pinned') !== '1') {
          ov.setAttribute('data-t3-composer-pinned', '1');
          ov.style.setProperty('justify-content', 'flex-end', 'important');
        }
      }
      return;
    }

    // Skip fallback layout walk when we already inspected this editor on this route
    var curRoute = getCurrentRoute();
    if (lastFallbackEditor && lastFallbackEditor.isConnected && lastFallbackRoute === curRoute) return;

    // Fallback path for alternative/older builds without data-chat-composer-overlay
    var editor = document.querySelector('.composer-tiptap.ProseMirror, [data-chat-composer-form], form textarea');
    if (!editor) return;
    lastFallbackEditor = editor;
    lastFallbackRoute = curRoute;

    var rect = editor.getBoundingClientRect();
    // Only adjust if composer is floating in the upper/middle portion of the viewport
    if (rect.height === 0 || rect.bottom > window.innerHeight * 0.78) return;
    var node = editor.parentElement;
    for (var depth = 0; node && depth < 10; depth++) {
      var cs = window.getComputedStyle(node);
      var cls = typeof node.className === 'string' ? node.className : '';
      if (cls.indexOf('my-auto') !== -1 || (cs.marginTop === 'auto' && cs.marginBottom === 'auto')) {
        node.style.setProperty('margin-top', 'auto', 'important');
        node.style.setProperty('margin-bottom', '0px', 'important');
      }
      if (cs.display === 'flex' && cs.flexDirection === 'column'
          && (cs.justifyContent === 'center' || cls.indexOf('justify-center') !== -1)) {
        node.style.setProperty('justify-content', 'flex-end', 'important');
        node.style.setProperty('padding-bottom', 'calc(12px + env(safe-area-inset-bottom, 0px))', 'important');
      }
      node = node.parentElement;
    }
  }

  // 3. Signal UI ready to dismiss native splash once React mounts
  function signalReady() {
    checkPairingPrompt();
    pinEmptyComposerToBottom();
    syncCompactChatOverlayState();
    syncCollapsedComposerEmptyState();
    alignSuggestedPromptButton();
    injectProviderInstallButtons();
    revampMobileSettings();
    if (bridge && typeof bridge.onUiReady === 'function') {
      try { bridge.onUiReady(getBridgeToken()); } catch (_) {}
    }
  }

  function getBridgeToken() {
    return window.__AG_NATIVE_BRIDGE_TOKEN__ || token || '';
  }

  // 2c. On-demand 1-tap Provider CLI Installer (Codex, Claude, OpenCode, Muse Code, Pi, Kiro, fx, Gemini)
  // Uses quote-agnostic regexes because T3 Code renders CLI names in backticks (`codex`, `claude`, `opencode`, `muse`, ...)
  // and emits "is not installed or not on PATH", "was not found", "Could not start", and "Install and manage <Provider>."
  function makeProviderStatusRe(namePattern) {
    var phrase = '(?:could not start|was not found|not found|is not installed|not installed|not on path|failed to start|failed to execute|failed to run)';
    return new RegExp(
      phrase + '[^\\n]{0,100}\\b(?:' + namePattern + ')\\b|\\b(?:' + namePattern + ')\\b[^\\n]{0,100}' + phrase,
      'i'
    );
  }

  var PROVIDER_MATCHERS = [
    {
      id: 'codex',
      displayName: 'Codex',
      label: 'Install Codex CLI',
      statusRe: makeProviderStatusRe('codex'),
      runtimeRe: /install and manage codex\.?/i
    },
    {
      id: 'claude',
      displayName: 'Claude',
      label: 'Install Claude CLI',
      statusRe: makeProviderStatusRe('claude(?:-code)?|claude agent'),
      runtimeRe: /install and manage claude\.?/i
    },
    {
      id: 'opencode',
      displayName: 'OpenCode',
      label: 'Install OpenCode CLI',
      statusRe: makeProviderStatusRe('opencode'),
      runtimeRe: /install and manage opencode\.?/i
    },
    {
      id: 'muse',
      displayName: 'Muse Code',
      label: 'Install Muse Code CLI',
      statusRe: makeProviderStatusRe('muse(?:-code)?|muse code'),
      runtimeRe: /install and manage muse(?:\s+code)?\.?/i
    },
    {
      id: 'pi',
      displayName: 'Pi',
      label: 'Install Pi CLI',
      statusRe: makeProviderStatusRe('pi'),
      runtimeRe: /install and manage pi\.?/i
    },
    {
      id: 'kiro',
      displayName: 'Kiro',
      label: 'Install Kiro CLI',
      statusRe: makeProviderStatusRe('kiro-cli|kiro'),
      runtimeRe: /install and manage kiro\.?/i
    },
    {
      id: 'fx',
      displayName: 'fx',
      label: 'Install fx CLI',
      statusRe: makeProviderStatusRe('fx'),
      runtimeRe: /install and manage fx\.?/i
    },
    {
      id: 'gemini',
      displayName: 'Gemini',
      label: 'Install Gemini CLI',
      statusRe: makeProviderStatusRe('gemini'),
      runtimeRe: /install and manage gemini\.?/i
    }
  ];

  function refreshProvidersList() {
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var aria = (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').toLowerCase();
      if (aria.indexOf('refresh') !== -1) {
        try { b.click(); } catch (_) {}
        return;
      }
    }
    try { window.location.reload(); } catch (_) {}
  }

  function isDarkSurface() {
    if (document.documentElement.classList.contains('dark')) return true;
    if (window.__AG_RESOLVED_THEME__ === 'dark') return true;
    if (window.__AG_RESOLVED_THEME__ === 'light') return false;
    try {
      var bg = window.getComputedStyle(document.body).backgroundColor || '';
      var m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        var lum = (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
        return lum < 0.5;
      }
    } catch (_) {}
    return true;
  }

  function createInstallWidget(spec) {
    var wrap = document.createElement('div');
    wrap.setAttribute('data-t3-install-provider', spec.id);
    wrap.style.cssText = 'margin-top:12px;margin-bottom:4px;display:flex;flex-direction:column;gap:8px;width:100%;';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 't3-mob-install-btn';
    btn.textContent = spec.label;
    btn.style.cssText = 'min-height:44px;padding:12px 16px;border-radius:8px;border:none;background:#2563eb;color:#ffffff;font-size:14px;font-weight:600;cursor:pointer;text-align:center;width:100%;';
    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'font-size:12px;color:var(--muted-foreground,#71717a);word-break:break-word;display:none;line-height:1.45;';
    var timer = null;
    var refreshed = false;

    function applyState(st) {
      if (!st) return;
      var dark = isDarkSurface();
      if (st.line) {
        statusEl.style.display = 'block';
        statusEl.textContent = st.line;
      }
      if (st.state === 'installing') {
        btn.disabled = true;
        btn.style.opacity = '0.75';
        btn.textContent = 'Installing ' + (spec.displayName || spec.id) + '\u2026';
        if (timer) clearTimeout(timer);
        timer = setTimeout(poll, 1200);
      } else if (st.state === 'done') {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.background = '#059669';
        btn.textContent = 'Installed \u2713 (Refreshing\u2026)';
        statusEl.style.color = dark ? '#34d399' : '#047857';
        if (!refreshed) {
          refreshed = true;
          setTimeout(refreshProvidersList, 700);
        }
      } else if (st.state === 'error') {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.background = '#dc2626';
        btn.textContent = 'Retry ' + spec.label;
        statusEl.style.color = dark ? '#f87171' : '#b91c1c';
      }
    }

    function poll() {
      try {
        var raw = bridge.getProviderInstallStatus(getBridgeToken(), spec.id);
        applyState(JSON.parse(raw || '{}'));
      } catch (_) {}
    }

    // Hydrate active install state if user navigated away and came back
    try {
      var cur = JSON.parse(bridge.getProviderInstallStatus(getBridgeToken(), spec.id) || '{}');
      if (cur.state === 'installing' || cur.state === 'error') {
        applyState(cur);
      }
    } catch (_) {}

    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (timer) clearTimeout(timer);
      var dark = isDarkSurface();
      btn.disabled = true;
      btn.style.opacity = '0.75';
      btn.style.background = '#2563eb';
      btn.textContent = 'Installing ' + (spec.displayName || spec.id) + '\u2026';
      statusEl.style.display = 'block';
      statusEl.style.color = 'var(--muted-foreground,#71717a)';
      statusEl.textContent = 'Installing\u2026';
      try {
        var res = JSON.parse(bridge.installProvider(getBridgeToken(), spec.id) || '{}');
        applyState(res);
      } catch (e) {
        btn.disabled = false;
        btn.style.opacity = '1';
        statusEl.style.color = dark ? '#f87171' : '#b91c1c';
        statusEl.textContent = 'Install failed: ' + (e && e.message ? e.message : e);
      }
      if (!timer) timer = setTimeout(poll, 1000);
    });

    wrap.appendChild(btn);
    wrap.appendChild(statusEl);
    return wrap;
  }

  function injectProviderInstallButtons() {
    if (!bridge || typeof bridge.installProvider !== 'function') return;

    // Gate: bail out immediately when not on a Settings/Setup route and no Settings shell/dialog/header exists
    var existing = document.querySelectorAll('[data-t3-install-provider]');
    var scope = document.querySelector('[data-t3-settings-shell="1"], [role="dialog"], [aria-modal="true"]');
    var hasSettingsContext = isSettingsOrSetupRoute() || Boolean(scope) || Boolean(findSettingsHeader());
    if (!hasSettingsContext && existing.length === 0) return;

    // Prune any orphaned widget whose container no longer indicates a missing CLI
    var presentIds = {};
    for (var k = 0; k < existing.length; k++) {
      var w = existing[k];
      var parent = w.parentElement;
      if (!parent) { w.remove(); continue; }
      var pid = w.getAttribute('data-t3-install-provider');
      var spec = null;
      for (var sm = 0; sm < PROVIDER_MATCHERS.length; sm++) {
        if (PROVIDER_MATCHERS[sm].id === pid) { spec = PROVIDER_MATCHERS[sm]; break; }
      }
      if (!spec) { w.remove(); continue; }
      var parentText = (parent.textContent || '');
      if (!spec.statusRe.test(parentText) && !(spec.runtimeRe.test(parentText) && /not installed/i.test(parentText))) {
        w.remove();
      } else {
        presentIds[pid] = true;
      }
    }

    if (!hasSettingsContext) return;

    // Collect only providers that do not already have a singleton widget on the page
    var pendingMatchers = [];
    for (var m = 0; m < PROVIDER_MATCHERS.length; m++) {
      var candMatcher = PROVIDER_MATCHERS[m];
      if (!presentIds[candMatcher.id]) {
        pendingMatchers.push(candMatcher);
      }
    }
    if (pendingMatchers.length === 0) return;

    // Single-pass scan over candidate nodes (inverted from 5 × N)
    var scanRoot = scope || document;
    var candidates = scanRoot.querySelectorAll('p, div, span');
    var runtimeHosts = {};
    var statusHosts = {};
    var runtimeMatched = 0;

    for (var i = 0; i < candidates.length; i++) {
      if (runtimeMatched >= pendingMatchers.length) break;
      var el = candidates[i];
      // Cheap guards before reading textContent, closest(), or running regexes
      if (el.childElementCount > 3) continue;
      if (el.getAttribute && el.getAttribute('data-t3-install-provider')) continue;

      var txt = (el.textContent || '').trim();
      if (!txt || txt.length > 340) continue;

      var lower = txt.toLowerCase();
      var hasRuntimeHint = el.childElementCount === 0 && lower.indexOf('install and manage') !== -1;
      var hasStatusHint = lower.indexOf('not found') !== -1 ||
        lower.indexOf('not installed') !== -1 ||
        lower.indexOf('not on path') !== -1 ||
        lower.indexOf('could not start') !== -1 ||
        lower.indexOf('failed to start') !== -1 ||
        lower.indexOf('failed to execute') !== -1 ||
        lower.indexOf('failed to run') !== -1;
      if (!hasRuntimeHint && !hasStatusHint) continue;

      if (el.closest && el.closest('[data-t3-install-provider], button')) continue;

      for (var pmIdx = 0; pmIdx < pendingMatchers.length; pmIdx++) {
        var pm = pendingMatchers[pmIdx];
        var id = pm.id;

        // Priority 1: Exact leaf "Install and manage <Provider>." inside Runtime card with "Not installed."
        if (hasRuntimeHint && !runtimeHosts[id] && pm.runtimeRe.test(txt)) {
          var box = el.parentElement;
          for (var depth = 0; box && depth < 3; depth++) {
            var bt = (box.textContent || '');
            if (/not installed/i.test(bt) && bt.length < 400) {
              runtimeHosts[id] = box;
              runtimeMatched++;
              break;
            }
            box = box.parentElement;
          }
          if (runtimeHosts[id]) break;
        }

        // Priority 2: Deepest leaf Status error in detail pane (supports <code> + bullet spans)
        if (hasStatusHint && !statusHosts[id] && pm.statusRe.test(txt)) {
          // Skip truncated summary rows and top Providers toggle list cards
          if (txt.slice(-3) === '...' || txt.slice(-1) === '\u2026') break;
          if (el.closest && el.closest('[role="button"], [role="switch"], label')) break;
          var card = el.parentElement;
          var inToggleRow = false;
          for (var td = 0; card && td < 3; td++) {
            var cardText = (card.textContent || '');
            // Detail Status cards live near "Display name" / "Usage access" toggles — never treat them as toggle rows.
            if (/display name|usage access/i.test(cardText)) break;
            if (card.querySelector && card.querySelector('[role="switch"], input[type="checkbox"]') && cardText.length < 320) {
              inToggleRow = true;
              break;
            }
            card = card.parentElement;
          }
          if (inToggleRow) break;
          statusHosts[id] = el.parentElement || el;
          break;
        }
      }
    }

    for (var j = 0; j < pendingMatchers.length; j++) {
      var specM = pendingMatchers[j];
      var chosenHost = runtimeHosts[specM.id] || statusHosts[specM.id];
      if (chosenHost && !document.querySelector('[data-t3-install-provider="' + specM.id + '"]')) {
        chosenHost.appendChild(createInstallWidget(specM));
      }
    }
  }

  // 2d. Native-style two-level mobile Settings UI (list view <-> full-width detail view, no left icon rail)
  function extractSettingsItemLabel(btn, idx) {
    var aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.getAttribute('data-tooltip') || '').trim();
    if (aria) return aria;
    var sr = btn.querySelector('.sr-only');
    if (sr && sr.textContent && sr.textContent.trim()) return sr.textContent.trim();
    var clone = btn.cloneNode(true);
    var injected = clone.querySelectorAll('.t3-mob-settings-label, .t3-mob-settings-chev');
    for (var i = 0; i < injected.length; i++) injected[i].remove();
    var txt = (clone.textContent || '').trim().replace(/\s+/g, ' ');
    if (txt) return txt;
    return 'Settings ' + (idx + 1);
  }

  function revampMobileSettings() {
    if (window.innerWidth > 767) return;

    // Locate the Settings breadcrumb/header bar ("Settings / <Section>") without scanning chat DOM
    var headerEl = findSettingsHeader();
    if (!headerEl) return;

    // Walk up from header to find the flex/grid shell that holds [leftRail, mainPane]
    var mainPane = headerEl;
    var shell = null;
    var rail = null;
    for (var d = 0; mainPane && d < 6; d++) {
      var p = mainPane.parentElement;
      if (!p) break;
      var kids = p.children;
      if (kids.length >= 2) {
        for (var k = 0; k < kids.length; k++) {
          var sib = kids[k];
          if (sib === mainPane) continue;
          var btns = sib.querySelectorAll('button, [role="tab"], a');
          if (btns.length >= 5) {
            var sr = sib.getBoundingClientRect();
            if (sr.height >= window.innerHeight * 0.4 && (sr.width <= 110 || sib.getAttribute('data-t3-settings-rail') === '1')) {
              shell = p;
              rail = sib;
              break;
            }
          }
        }
      }
      if (shell) break;
      mainPane = p;
    }
    if (!shell || !rail || !mainPane) return;

    var isNewShell = shell.getAttribute('data-t3-settings-shell') !== '1';
    shell.setAttribute('data-t3-settings-shell', '1');
    rail.setAttribute('data-t3-settings-rail', '1');
    mainPane.setAttribute('data-t3-settings-main', '1');
    if (isNewShell) {
      // If arriving from a Settings search result click, open straight into Detail view
      if (window.__t3OpenSettingsDetailUntil && Date.now() < window.__t3OpenSettingsDetailUntil) {
        shell.setAttribute('data-t3-settings-view', 'detail');
      } else {
        shell.setAttribute('data-t3-settings-view', 'menu');
      }
    }

    // Track Settings route transitions triggered by search results so we switch straight to Detail
    if (!window.__t3SettingsSearchClickHooked) {
      window.__t3SettingsSearchClickHooked = true;
      document.addEventListener('click', function (ev) {
        if (window.innerWidth > 767 || !ev.target || !ev.target.closest) return;
        var sShell = document.querySelector('[data-t3-settings-shell="1"]');
        if (!sShell) return;
        var inSearchList = ev.target.closest(
          '[role="option"], [role="listbox"] button, [role="listbox"] a, [data-t3-settings-rail="1"] [data-t3-mob-search-wrap="1"] ~ * button, [data-t3-settings-rail="1"] [data-t3-mob-search-wrap="1"] ~ * a'
        );
        if (inSearchList) {
          window.__t3OpenSettingsDetailUntil = Date.now() + 1500;
          sShell.setAttribute('data-t3-settings-view', 'detail');
        }
      }, true);
    }

    // Inject sticky "Settings" header + close button at top of menu list
    if (!rail.querySelector('.t3-mob-settings-menu-hdr')) {
      var mHdr = document.createElement('div');
      mHdr.className = 't3-mob-settings-menu-hdr';
      var titleSpan = document.createElement('span');
      titleSpan.textContent = 'Settings';
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 't3-mob-settings-close';
      closeBtn.setAttribute('aria-label', 'Close settings');
      closeBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      closeBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var hdrBtns = headerEl.querySelectorAll('button');
        var realClose = hdrBtns.length ? hdrBtns[hdrBtns.length - 1] : null;
        if (realClose) {
          try { realClose.click(); } catch (_) {}
        } else {
          try { window.history.back(); } catch (_) {}
        }
      });
      mHdr.appendChild(titleSpan);
      mHdr.appendChild(closeBtn);
      rail.insertBefore(mHdr, rail.firstChild);
    }

    // Tag any active search input wrapper so its clear (x) button stays compact on the right
    var railInputs = rail.querySelectorAll('input');
    for (var ii = 0; ii < railInputs.length; ii++) {
      var inpParent = railInputs[ii].parentElement;
      if (inpParent && inpParent !== rail && inpParent.getAttribute('data-t3-mob-search-wrap') !== '1') {
        inpParent.setAttribute('data-t3-mob-search-wrap', '1');
      }
    }

    // Enhance only real Settings navigation rows (skip close button, search trigger, and search input controls)
    var items = rail.querySelectorAll('button, [role="tab"], a');
    var rowItems = [];
    for (var b = 0; b < items.length; b++) {
      var item = items[b];
      if (item.classList.contains('t3-mob-settings-close')) continue;
      if (item.closest && item.closest('[data-t3-mob-search-wrap="1"]')) continue;
      var rawLbl = extractSettingsItemLabel(item, b);
      var lblLower = rawLbl.toLowerCase();
      if (/^search\b/.test(lblLower)) {
        item.setAttribute('data-t3-mob-search', '1');
        item.removeAttribute('data-t3-mob-row');
        var staleChev = item.querySelector('.t3-mob-settings-chev');
        if (staleChev) staleChev.remove();
        if (!item.querySelector('.t3-mob-settings-label')) {
          var sLbl = document.createElement('span');
          sLbl.className = 't3-mob-settings-label';
          sLbl.textContent = rawLbl;
          item.appendChild(sLbl);
        }
        continue;
      }
      if (/^(clear|close)\b/.test(lblLower)) continue;
      rowItems.push(item);
      // Re-inject label & chevron if React reconciliation wiped children while preserving data-t3-mob-row
      var hasLbl = Boolean(item.querySelector('.t3-mob-settings-label'));
      var hasChev = Boolean(item.querySelector('.t3-mob-settings-chev'));
      if (item.getAttribute('data-t3-mob-row') === '1' && hasLbl && hasChev) continue;
      var firstBind = item.getAttribute('data-t3-mob-row') !== '1';
      item.setAttribute('data-t3-mob-row', '1');
      if (!hasLbl) {
        var lblSpan = document.createElement('span');
        lblSpan.className = 't3-mob-settings-label';
        lblSpan.textContent = rawLbl;
        item.appendChild(lblSpan);
      }
      if (!hasChev) {
        var chevSpan = document.createElement('span');
        chevSpan.className = 't3-mob-settings-chev';
        chevSpan.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
        item.appendChild(chevSpan);
      }
      if (firstBind) {
        item.addEventListener('click', function () {
          shell.setAttribute('data-t3-settings-view', 'detail');
        });
      }
    }

    // Apply rounded corners to the first & last row of EACH group (parent / separator boundary)
    function isGroupBreakBetween(a, b) {
      if (!a || !b) return true;
      if (a.parentElement !== b.parentElement) return true;
      var cur = a.nextElementSibling;
      while (cur && cur !== b) {
        if (cur.tagName === 'HR' || cur.getAttribute('role') === 'separator' || cur.getAttribute('data-t3-mob-row') !== '1') {
          return true;
        }
        cur = cur.nextElementSibling;
      }
      return false;
    }
    for (var ri = 0; ri < rowItems.length; ri++) {
      var prevRow = ri > 0 ? rowItems[ri - 1] : null;
      var nextRow = ri < rowItems.length - 1 ? rowItems[ri + 1] : null;
      rowItems[ri].classList.toggle('t3-mob-row-first', isGroupBreakBetween(prevRow, rowItems[ri]));
      rowItems[ri].classList.toggle('t3-mob-row-last', isGroupBreakBetween(rowItems[ri], nextRow));
    }

    // Hide redundant "Settings /" breadcrumb prefix in detail header so only "< Settings" + section name remain
    var hdrKids = headerEl.querySelectorAll('span, a, div');
    for (var hi = 0; hi < hdrKids.length; hi++) {
      var hk = hdrKids[hi];
      if (hk.classList.contains('t3-mob-settings-back') || hk.closest('.t3-mob-settings-back')) continue;
      if (hk.childElementCount > 0) continue;
      var ht = (hk.textContent || '').trim();
      if (ht === 'Settings' || ht === '/') {
        hk.setAttribute('data-t3-mob-dup-crumb', '1');
      }
    }

    // Inject SVG back button in the detail header bar
    if (!headerEl.querySelector('.t3-mob-settings-back')) {
      var backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 't3-mob-settings-back';
      backBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg><span>Settings</span>';
      backBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        shell.setAttribute('data-t3-settings-view', 'menu');
      });
      headerEl.insertBefore(backBtn, headerEl.firstChild);
    }

    // Normalize awkwardly left-indented full-width action buttons inside Settings detail pane
    var detailBtns = mainPane.querySelectorAll('button');
    for (var db = 0; db < detailBtns.length; db++) {
      var dBtn = detailBtns[db];
      if (dBtn.getAttribute('data-t3-mob-full-btn') === '1') continue;
      var dTxt = (dBtn.textContent || '').trim();
      if (/^(Install |Retry installation)/i.test(dTxt)) {
        var br = dBtn.getBoundingClientRect();
        var mr = mainPane.getBoundingClientRect();
        if (br.width > 120 && br.left - mr.left > 48) {
          dBtn.setAttribute('data-t3-mob-full-btn', '1');
        }
      }
    }
  }

  function isRootHomeRoute() {
    var loc = window.location;
    if (!loc) return true;
    var p = loc.pathname || '/';
    var s = loc.search || '';
    var h = loc.hash || '';
    return (p === '/' || p === '') && s === '' && (h === '' || h.indexOf('#token=') === 0);
  }

  function findOpenOverlay() {
    var selectors = '[role="dialog"], [aria-modal="true"], [data-state="open"][role="menu"], [data-state="open"][role="listbox"]';
    var list = document.querySelectorAll(selectors);
    for (var i = list.length - 1; i >= 0; i--) {
      var el = list[i];
      if (!el || !el.isConnected) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.getAttribute('data-state') === 'closed') continue;
      var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none')) continue;
      var r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      // Ignore keepMounted offscreen mobile drawers/sidebars
      if (r.right <= 2 || r.left >= window.innerWidth - 2) continue;
      return el;
    }
    return null;
  }

  function isSidebarOpen() {
    var mob = document.querySelector('[data-slot="sidebar"][data-mobile="true"], [data-sidebar="sidebar"][data-mobile="true"]');
    if (mob) {
      if (mob.getAttribute('data-state') === 'open') return true;
      var mr = mob.getBoundingClientRect();
      if (mob.getAttribute('aria-hidden') !== 'true' && mr.width > 0 && mr.right > 16 && mr.left < window.innerWidth - 16) {
        return true;
      }
      return false;
    }
    var wrap = document.querySelector('[data-slot="sidebar-wrapper"][data-sidebar-state="expanded"]');
    return Boolean(wrap && window.innerWidth <= 767);
  }

  function isEmptyComposerScreen() {
    if (isRootHomeRoute()) return true;
    return Boolean(document.querySelector('[data-chat-composer-overlay="true"]'))
      && !document.querySelector('[data-chat-canvas] .messages-timeline-scroll');
  }

  function alignSuggestedPromptButton() {
    var btns = document.querySelectorAll('button[aria-label="Use suggested prompt"]');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      var parent = btn.parentElement;
      if (parent && parent.getAttribute('data-t3-suggestion-row') !== '1') {
        parent.setAttribute('data-t3-suggestion-row', '1');
      }
    }
  }

  function syncCompactChatOverlayState() {
    var hasTerminal = Boolean(document.querySelector('[data-terminal], .xterm, .ghostty-terminal'));
    document.documentElement.setAttribute('data-t3-terminal-open', hasTerminal ? '1' : '0');
    var overlays = document.querySelectorAll('[data-chat-composer-overlay="true"]');
    for (var i = 0; i < overlays.length; i++) {
      var ov = overlays[i];
      var r = ov.getBoundingClientRect();
      var stack = ov.querySelector('[data-chat-composer-stack="true"]');
      var stackH = stack ? stack.getBoundingClientRect().height : 0;
      var compact = r.height > 0 && (r.height < 280 || (r.height - stackH) < 96);
      if (compact) {
        ov.setAttribute('data-t3-compact-chat', '1');
      } else {
        ov.removeAttribute('data-t3-compact-chat');
      }
    }
  }

  function expandCollapsedComposerAndClick(surf, selector) {
    if (!surf) return;
    // Focus/tap the collapsed prompt surface so React mounts the real expanded footer
    var promptBtn = surf.querySelector('[data-chat-composer-transition-prompt="true"], .composer-tiptap.ProseMirror');
    if (promptBtn) {
      try { promptBtn.click(); } catch (_) {}
    }
    // Wait a couple ticks for the real footer button to mount, then trigger it
    var tries = 0;
    var tryClick = function () {
      var target = document.querySelector(selector);
      if (target) {
        try { target.click(); } catch (_) {}
        return;
      }
      tries++;
      if (tries < 6) setTimeout(tryClick, 60);
    };
    setTimeout(tryClick, 80);
  }

  function syncCollapsedComposerEmptyState() {
    var surfaces = document.querySelectorAll('[data-chat-composer-mobile-collapsed="true"]');
    for (var i = 0; i < surfaces.length; i++) {
      var surf = surfaces[i];
      var promptEl = surf.querySelector('[data-chat-composer-transition-prompt="true"]');
      var editorEl = surf.querySelector('.composer-tiptap.ProseMirror');
      var txt = '';
      if (editorEl) {
        txt = (editorEl.textContent || '').trim();
      } else if (promptEl) {
        txt = (promptEl.textContent || '').trim();
      }
      var isPlaceholder = !txt || txt === 'Ask anything...' || txt === 'Enable a provider in Settings';
      if (isPlaceholder) {
        surf.setAttribute('data-t3-empty-composer', '1');
      } else {
        surf.removeAttribute('data-t3-empty-composer');
      }

      // Inject Attach (paperclip) into resting controls left side so collapsed matches active/home
      var resting = surf.querySelector('[data-chat-composer-resting-controls="true"]');
      if (resting && !resting.querySelector('.t3-mob-collapsed-attach')) {
        var attachBtn = document.createElement('button');
        attachBtn.type = 'button';
        attachBtn.className = 't3-mob-collapsed-attach';
        attachBtn.setAttribute('aria-label', 'Attach files');
        attachBtn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
        attachBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          hapticTick();
          expandCollapsedComposerAndClick(
            surf,
            '[data-chat-composer-footer="true"] button[aria-label*="attach" i], [data-chat-composer-footer="true"] button[aria-label*="file" i], [data-chat-composer-footer="true"] button[aria-label*="add" i], [data-chat-composer-form="true"] input[type="file"]'
          );
        });
        resting.insertBefore(attachBtn, resting.firstChild);
      }

      // Inject Mic button beside collapsed Send (no live voice waveform button)
      if (!surf.querySelector('.t3-mob-collapsed-mic')) {
        var micBtn = document.createElement('button');
        micBtn.type = 'button';
        micBtn.className = 't3-mob-collapsed-mic';
        micBtn.setAttribute('aria-label', 'Voice input');
        micBtn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';
        micBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          hapticTick();
          expandCollapsedComposerAndClick(
            surf,
            '[data-chat-composer-footer="true"] button[aria-label*="voice" i], [data-chat-composer-footer="true"] button[aria-label*="dictat" i], [data-chat-composer-footer="true"] button[aria-label*="mic" i], [data-chat-composer-footer="true"] button[aria-label*="speech" i], [data-chat-composer-footer="true"] button[aria-label*="record" i]'
          );
        });
        surf.appendChild(micBtn);
      }
    }

    // Clean up proxy buttons once composer expands
    var expanded = document.querySelectorAll('[data-chat-composer-mobile-collapsed="false"]');
    for (var j = 0; j < expanded.length; j++) {
      var stale = expanded[j].querySelectorAll('.t3-mob-collapsed-attach, .t3-mob-collapsed-mic');
      for (var k = 0; k < stale.length; k++) stale[k].remove();
    }
  }

  function navigateToHomeScreen() {
    // 1. Prefer T3 Code's own router buttons ("New thread" / Home link)
    var homeCandidates = document.querySelectorAll(
      'button[aria-label^="New thread" i], button[aria-label*="new chat" i], a[href="/"]'
    );
    for (var i = 0; i < homeCandidates.length; i++) {
      var el = homeCandidates[i];
      if (!el || !el.isConnected) continue;
      if (el.closest && el.closest('[data-slot="sidebar"], [data-sidebar="sidebar"]')) continue;
      var r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        try { el.click(); return true; } catch (_) {}
      }
    }
    // 2. Fallback: look for any visible "New thread" action inside the sidebar/page
    var anyHome = document.querySelector(
      'a[href="/"], button[aria-label^="New thread" i], button[aria-label*="new thread" i]'
    );
    if (anyHome) {
      try { anyHome.click(); return true; } catch (_) {}
    }
    // 3. Last resort: pushState to root
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        window.history.pushState({}, '', '/');
        window.dispatchEvent(new PopStateEvent('popstate'));
        return true;
      } catch (_) {}
    }
    return false;
  }

  // Android back-button hook: Settings -> overlays/drawers -> sidebar -> SPA history / Home (never trapped in conversation)
  var spaDepth = 0;
  window.__t3HandleBack = function () {
    // 1. Two-level mobile Settings (Detail -> Menu -> Close)
    if (window.innerWidth <= 767) {
      var shell = document.querySelector('[data-t3-settings-shell="1"]');
      if (shell) {
        var view = shell.getAttribute('data-t3-settings-view');
        if (view === 'detail') {
          shell.setAttribute('data-t3-settings-view', 'menu');
          return true;
        }
        if (view === 'menu') {
          var closeBtn = shell.querySelector('.t3-mob-settings-close');
          if (closeBtn) {
            closeBtn.click();
            return true;
          }
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
          return true;
        }
      }
    }

    // 2. If mobile sidebar drawer is open, close it cleanly first
    if (isSidebarOpen()) {
      var trig = findSidebarTrigger();
      if (trig) {
        try { trig.click(); return true; } catch (_) {}
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }

    // 3. Dismiss open dialogs, drawers, sheets, or menus before navigating away
    var overlay = findOpenOverlay();
    if (overlay) {
      overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }

    // 4. Inside a conversation or non-home sub-route: always escape to previous route or Home
    if (!isEmptyComposerScreen() && !isPairingRoute()) {
      var routeBefore = getCurrentRoute();
      if (spaDepth > 0 && window.history && typeof window.history.back === 'function') {
        spaDepth = Math.max(0, spaDepth - 1);
        window.history.back();
        setTimeout(function () {
          // If history.back bounced to /pair or didn't leave this conversation, jump straight Home
          if (isPairingRoute() || getCurrentRoute() === routeBefore) {
            navigateToHomeScreen();
          }
        }, 180);
        return true;
      }
      return navigateToHomeScreen();
    }

    // 5. Fallback for any remaining SPA history when not on empty home
    if (!isRootHomeRoute() && !isPairingRoute()) {
      return navigateToHomeScreen();
    }

    return false;
  };

  // Keep bottom-pinned composer, pairing-flash guard & provider installers active across SPA route changes
  var uiRafId = 0;
  var uiTimerId = 0;
  var uiScheduled = false;

  function runUiPass() {
    uiScheduled = false;
    if (uiRafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(uiRafId);
      uiRafId = 0;
    }
    if (uiTimerId) {
      clearTimeout(uiTimerId);
      uiTimerId = 0;
    }
    checkPairingPrompt();
    pinEmptyComposerToBottom();
    syncCompactChatOverlayState();
    syncCollapsedComposerEmptyState();
    alignSuggestedPromptButton();
    injectProviderInstallButtons();
    revampMobileSettings();
  }

  function scheduleUiPass(fallbackMs) {
    if (uiScheduled) return;
    uiScheduled = true;
    if (typeof requestAnimationFrame === 'function') {
      uiRafId = requestAnimationFrame(function () {
        uiRafId = 0;
        runUiPass();
      });
    }
    uiTimerId = setTimeout(function () {
      uiTimerId = 0;
      runUiPass();
    }, typeof fallbackMs === 'number' ? fallbackMs : 120);
  }

  var lastObservedRoute = getCurrentRoute();
  function onRouteChange() {
    var nextRoute = getCurrentRoute();
    if (nextRoute !== lastObservedRoute) {
      lastObservedRoute = nextRoute;
      lastFallbackEditor = null;
      cachedSettingsHeader = null;
      if (isPairingRoute()) pairingSettled = false;
    }
    scheduleUiPass(80);
  }

  if (window.history) {
    if (typeof window.history.pushState === 'function') {
      var origPushState = window.history.pushState;
      window.history.pushState = function () {
        var prevRoute = getCurrentRoute();
        var res = origPushState.apply(this, arguments);
        var nextRoute = getCurrentRoute();
        if (nextRoute !== prevRoute && !isPairingRoute()) {
          spaDepth++;
        }
        onRouteChange();
        return res;
      };
    }
    if (typeof window.history.replaceState === 'function') {
      var origReplaceState = window.history.replaceState;
      window.history.replaceState = function () {
        var res = origReplaceState.apply(this, arguments);
        onRouteChange();
        return res;
      };
    }
  }
  window.addEventListener('popstate', function () {
    if (spaDepth > 0) spaDepth = Math.max(0, spaDepth - 1);
    onRouteChange();
  });
  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('resize', function () {
    lastFallbackEditor = null;
    scheduleUiPass(120);
  });

  var uiObs = new MutationObserver(function () {
    scheduleUiPass(120);
  });
  uiObs.observe(document.documentElement, { childList: true, subtree: true });

  var root = document.getElementById('root');
  if (root && root.childElementCount > 0) {
    requestAnimationFrame(signalReady);
  } else {
    var obs = new MutationObserver(function () {
      var r = document.getElementById('root');
      if (r && r.childElementCount > 0) {
        obs.disconnect();
        requestAnimationFrame(signalReady);
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(signalReady, 2500);
  }

  // 4. Extra-Keys bar gating for Ghostty / terminal focus
  function isTerminalEl(el) {
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest('[data-terminal], .xterm, .ghostty-terminal, [class*="terminal"]') ||
      (el.tagName === 'CANVAS' && el.closest('[class*="Terminal"], [class*="terminal"]'))
    );
  }

  var lastTerminalActive = false;
  function updateTerminalActive(active) {
    if (active === lastTerminalActive) return;
    lastTerminalActive = active;
    if (bridge && typeof bridge.setTerminalActive === 'function') {
      try { bridge.setTerminalActive(active); } catch (_) {}
    }
  }

  document.addEventListener('focusin', function (e) {
    updateTerminalActive(isTerminalEl(e.target));
  }, true);

  document.addEventListener('pointerdown', function (e) {
    updateTerminalActive(isTerminalEl(e.target));
  }, true);

  // 5. Gboard / native clipboard image paste into TipTap (.ProseMirror)
  function hapticTick() {
    try {
      if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(8);
    } catch (_) {}
  }

  window.__t3PasteBlob = function (base64, mimeType, fileName) {
    try {
      var bin = atob(base64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var file = new File([bytes], fileName || 'image.png', { type: mimeType || 'image/png' });
      var dt = new DataTransfer();
      dt.items.add(file);
      var target = document.querySelector('.ProseMirror') || document.activeElement || document.body;
      var evt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      target.dispatchEvent(evt);
    } catch (_) {}
  };
  // Alias expected by AgyWebView / ClipboardImageReader
  window.__agDeliverPastedImage = window.__t3PasteBlob;

  // 5b. Android Share Sheet payload bridge into TipTap composer
  window.__agDeliverSharedPayload = function (payload) {
    if (!payload) return;
    var parts = [];
    if (payload.subject && String(payload.subject).trim()) {
      parts.push(String(payload.subject).trim());
    }
    if (payload.text && String(payload.text).trim()) {
      parts.push(String(payload.text).trim());
    }
    if (Array.isArray(payload.files) && payload.files.length > 0) {
      for (var i = 0; i < payload.files.length; i++) {
        var f = payload.files[i];
        if (f && f.path) parts.push(String(f.path));
        else if (f && f.name) parts.push(String(f.name));
      }
    }
    var combined = parts.join('\n').trim();
    if (!combined) return;
    var target = document.querySelector('.composer-tiptap.ProseMirror, .ProseMirror');
    if (!target) {
      window.__AG_PENDING_SHARED_PAYLOAD__ = payload;
      setTimeout(function () {
        if (window.__AG_PENDING_SHARED_PAYLOAD__ === payload) {
          window.__AG_PENDING_SHARED_PAYLOAD__ = null;
          window.__agDeliverSharedPayload(payload);
        }
      }, 400);
      return;
    }
    try {
      target.focus();
      var dt = new DataTransfer();
      dt.setData('text/plain', combined);
      var pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      var handled = !target.dispatchEvent(pasteEvt);
      if (!handled && typeof document.execCommand === 'function') {
        document.execCommand('insertText', false, combined);
      }
    } catch (_) {}
  };
  if (window.__AG_PENDING_SHARED_PAYLOAD__) {
    var pendingShare = window.__AG_PENDING_SHARED_PAYLOAD__;
    window.__AG_PENDING_SHARED_PAYLOAD__ = null;
    setTimeout(function () { window.__agDeliverSharedPayload(pendingShare); }, 250);
  }

  // 5c. Floating "Jump to bottom" pill inside long conversations
  var scrollBottomBtn = null;
  var boundTimelineScroller = null;
  var scrollRafPending = false;

  function ensureScrollBottomBtn() {
    if (scrollBottomBtn && scrollBottomBtn.isConnected) return scrollBottomBtn;
    scrollBottomBtn = document.createElement('button');
    scrollBottomBtn.type = 'button';
    scrollBottomBtn.className = 't3-mob-scroll-bottom';
    scrollBottomBtn.setAttribute('aria-label', 'Jump to bottom');
    scrollBottomBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>';
    scrollBottomBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hapticTick();
      scrollTimelineToBottom(false);
    });
    (document.body || document.documentElement).appendChild(scrollBottomBtn);
    return scrollBottomBtn;
  }

  function updateScrollBottomBtn() {
    scrollRafPending = false;
    // Defer to T3 Code's built-in scroll-to-end button when present
    if (window.innerWidth > 767 || isPairingRoute() || findOpenOverlay()
        || document.querySelector('[data-scroll-to-end]')) {
      if (scrollBottomBtn) scrollBottomBtn.classList.remove('is-visible');
      return;
    }
    var scroller = getTimelineScroller();
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 80) {
      if (scrollBottomBtn) scrollBottomBtn.classList.remove('is-visible');
      return;
    }
    var btn = ensureScrollBottomBtn();
    var dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (dist > 300) {
      btn.classList.add('is-visible');
    } else {
      btn.classList.remove('is-visible');
    }
  }

  var boundTimelineResizeObs = null;
  function attachScrollBottomObserver() {
    if (window.innerWidth > 767) return;
    var scroller = getTimelineScroller();
    if (scroller === boundTimelineScroller) return;
    if (boundTimelineScroller) {
      try { boundTimelineScroller.removeEventListener('scroll', onTimelineScroll); } catch (_) {}
    }
    if (boundTimelineResizeObs) {
      try { boundTimelineResizeObs.disconnect(); } catch (_) {}
      boundTimelineResizeObs = null;
    }
    boundTimelineScroller = scroller;
    if (boundTimelineScroller) {
      boundTimelineScroller.addEventListener('scroll', onTimelineScroll, { passive: true });
      if (typeof MutationObserver === 'function') {
        boundTimelineResizeObs = new MutationObserver(onTimelineScroll);
        boundTimelineResizeObs.observe(boundTimelineScroller, { childList: true, subtree: true, characterData: true });
      }
    }
    updateScrollBottomBtn();
  }

  // Polyfill prefers-color-scheme matchMedia from Android OS night mode (targetSdk 28 WebView reports light)
  var systemDarkListeners = [];
  var origMatchMedia = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;

  function getAndroidSystemDark() {
    if (bridge && typeof bridge.isSystemDark === 'function') {
      try {
        var live = Boolean(bridge.isSystemDark());
        window.__AG_SYSTEM_DARK__ = live;
        return live;
      } catch (_) {}
    }
    if (typeof window.__AG_SYSTEM_DARK__ === 'boolean') return window.__AG_SYSTEM_DARK__;
    if (origMatchMedia) {
      try { return Boolean(origMatchMedia('(prefers-color-scheme: dark)').matches); } catch (_) {}
    }
    return false;
  }

  function makeColorSchemeMql(query, wantsDark) {
    var listeners = [];
    var mql = {
      media: query,
      get matches() {
        var sysDark = getAndroidSystemDark();
        return wantsDark ? sysDark : !sysDark;
      },
      onchange: null,
      addListener: function (cb) { if (typeof cb === 'function') listeners.push(cb); },
      removeListener: function (cb) { listeners = listeners.filter(function (fn) { return fn !== cb; }); },
      addEventListener: function (type, cb) { if (type === 'change' && typeof cb === 'function') listeners.push(cb); },
      removeEventListener: function (type, cb) { if (type === 'change') listeners = listeners.filter(function (fn) { return fn !== cb; }); },
      dispatchEvent: function () { return true; }
    };
    systemDarkListeners.push({
      wantsDark: wantsDark,
      mql: mql,
      notify: function (sysDark) {
        var ev = { matches: wantsDark ? sysDark : !sysDark, media: query };
        if (typeof mql.onchange === 'function') {
          try { mql.onchange(ev); } catch (_) {}
        }
        for (var i = 0; i < listeners.length; i++) {
          try { listeners[i](ev); } catch (_) {}
        }
      }
    });
    return mql;
  }

  if (origMatchMedia && !window.__T3_MATCH_MEDIA_PATCHED__) {
    window.__T3_MATCH_MEDIA_PATCHED__ = true;
    window.matchMedia = function (query) {
      if (typeof query === 'string') {
        var q = query.toLowerCase().replace(/\s+/g, '');
        if (q === '(prefers-color-scheme:dark)') return makeColorSchemeMql(query, true);
        if (q === '(prefers-color-scheme:light)') return makeColorSchemeMql(query, false);
      }
      return origMatchMedia(query);
    };
  }

  window.__agOnSystemThemeChanged = function (isDark) {
    var sysDark = typeof isDark === 'boolean' ? isDark : getAndroidSystemDark();
    window.__AG_SYSTEM_DARK__ = sysDark;
    for (var i = 0; i < systemDarkListeners.length; i++) {
      try { systemDarkListeners[i].notify(sysDark); } catch (_) {}
    }
    setTimeout(syncVisualThemeToNative, 60);
  };

  // Live theme sync: push T3 Web UI light/dark changes to Android status/nav bars & ExtraKeysBar
  var lastReportedVisualTheme = '';
  function detectPaintedTheme() {
    var html = document.documentElement;
    if (html) {
      if (html.classList.contains('dark') || html.getAttribute('data-theme') === 'dark') return 'dark';
      if (html.classList.contains('light') || html.getAttribute('data-theme') === 'light') return 'light';
    }
    try {
      var bodyBg = window.getComputedStyle(document.body).backgroundColor || '';
      var m = bodyBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
      if (m && (m[4] === undefined || parseFloat(m[4]) > 0.1)) {
        var lum = (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
        return lum < 0.5 ? 'dark' : 'light';
      }
    } catch (_) {}
    return '';
  }
  function syncVisualThemeToNative() {
    if (!bridge || typeof bridge.onVisualThemeChanged !== 'function') return;
    var visual = detectPaintedTheme();
    if (!visual || visual === lastReportedVisualTheme) return;
    lastReportedVisualTheme = visual;
    window.__AG_RESOLVED_THEME__ = visual;
    try { bridge.onVisualThemeChanged(visual); } catch (_) {}
  }
  var themeObs = new MutationObserver(function () {
    setTimeout(syncVisualThemeToNative, 40);
  });
  if (document.documentElement) {
    themeObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']
    });
  }
  setTimeout(syncVisualThemeToNative, 200);

  function onTimelineScroll() {
    if (scrollRafPending) return;
    scrollRafPending = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(updateScrollBottomBtn);
    } else {
      updateScrollBottomBtn();
    }
  }

  var origRunUiPass = runUiPass;
  runUiPass = function () {
    origRunUiPass();
    attachScrollBottomObserver();
    updateScrollBottomBtn();
  };
  setTimeout(attachScrollBottomObserver, 300);

  // Subtle haptic feedback on Settings row & install button taps
  document.addEventListener('click', function (e) {
    if (window.innerWidth > 767 || !e.target || !e.target.closest) return;
    if (e.target.closest('[data-t3-mob-row="1"], .t3-mob-install-btn')) {
      hapticTick();
    }
  }, true);

  // 6. Swipe gestures:
  //    - Settings Detail: swipe right -> back to Settings Menu
  //    - Home / empty composer screen: swipe right -> open sidebar; swipe down -> dismiss keyboard
  //    - Conversation left half (28px..55% width): swipe right -> open sidebar
  function findSidebarTrigger() {
    // 1. Exact T3 Code sidebar trigger OUTSIDE any keepMounted sidebar drawer
    var triggers = document.querySelectorAll('button[data-sidebar="trigger"], button[data-slot="sidebar-trigger"]');
    for (var t = 0; t < triggers.length; t++) {
      var btn = triggers[t];
      if (btn.closest && btn.closest('[data-slot="sidebar"], [data-sidebar="sidebar"]')) continue;
      var br = btn.getBoundingClientRect();
      if (br.width > 0 && br.height > 0) return btn;
    }
    // 2. Fallback accessible label outside sidebar
    var labeled = document.querySelectorAll(
      'button[aria-label*="sidebar" i], button[aria-label*="Toggle Sidebar" i], button[aria-label*="thread" i], button[aria-label*="history" i], button[aria-label*="menu" i]'
    );
    for (var j = 0; j < labeled.length; j++) {
      var lb = labeled[j];
      if (lb.closest && lb.closest('[data-slot="sidebar"], [data-sidebar="sidebar"]')) continue;
      var lr = lb.getBoundingClientRect();
      if (lr.width > 0 && lr.height > 0) return lb;
    }
    // 3. Fallback top-left header button
    var hdrs = document.querySelectorAll('header');
    for (var h = 0; h < hdrs.length; h++) {
      var btns = hdrs[h].querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].closest && btns[i].closest('[data-slot="sidebar"], [data-sidebar="sidebar"]')) continue;
        var r = btns[i].getBoundingClientRect();
        if (r.width > 0 && r.width <= 60 && r.left < 80 && r.top < 100) {
          return btns[i];
        }
      }
    }
    return null;
  }

  function hasHorizontalScrollAncestor(el) {
    var node = el;
    for (var d = 0; node && d < 6; d++) {
      if (node.scrollWidth > node.clientWidth + 4) {
        var ox = window.getComputedStyle ? window.getComputedStyle(node).overflowX : '';
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      node = node.parentElement;
    }
    return false;
  }

  var swipeStartX = 0;
  var swipeStartY = 0;
  var swipeStartTime = 0;
  var swipeMode = ''; // 'settings' | 'home' | 'convo-edge' | ''
  var SWIPE_EDGE_GUARD_PX = 28;
  var SWIPE_MIN_DIST_PX = 48;
  var SWIPE_MAX_DURATION_MS = 700;
  var SWIPE_IGNORE_SELECTOR =
    '.composer-tiptap, .ProseMirror, [data-chat-composer-form], [data-chat-composer-stack], ' +
    'textarea, input, select, button, a, [role="button"], [role="slider"], [role="dialog"], ' +
    '[aria-modal="true"], pre, code, [data-terminal], .xterm';

  document.addEventListener('touchstart', function (e) {
    swipeMode = '';
    if (window.innerWidth > 767 || !e.touches || e.touches.length !== 1) return;
    if (isPairingRoute()) return;
    var target = e.target;
    if (target && target.closest && target.closest(SWIPE_IGNORE_SELECTOR)) return;
    var t = e.touches[0];
    if (t.clientX < SWIPE_EDGE_GUARD_PX || t.clientX > window.innerWidth - SWIPE_EDGE_GUARD_PX) return;

    var settingsShell = document.querySelector('[data-t3-settings-shell="1"][data-t3-settings-view="detail"]');
    if (settingsShell) {
      swipeMode = 'settings';
    } else if (findOpenOverlay() || isSidebarOpen()) {
      return;
    } else if (hasHorizontalScrollAncestor(target)) {
      return;
    } else if (isEmptyComposerScreen()) {
      swipeMode = 'home';
    } else if (t.clientX <= window.innerWidth * 0.55) {
      swipeMode = 'convo-edge';
    } else {
      return;
    }

    swipeStartX = t.clientX;
    swipeStartY = t.clientY;
    swipeStartTime = Date.now();
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (!swipeMode) return;
    var mode = swipeMode;
    swipeMode = '';
    if (!e.changedTouches || e.changedTouches.length === 0) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - swipeStartX;
    var dy = t.clientY - swipeStartY;
    var dt = Date.now() - swipeStartTime;
    if (dt > SWIPE_MAX_DURATION_MS) return;

    // Swipe down on home empty area -> dismiss keyboard
    if (mode === 'home' && dy >= SWIPE_MIN_DIST_PX && Math.abs(dx) <= Math.abs(dy) * 0.55) {
      var ae = document.activeElement;
      if (ae && typeof ae.blur === 'function') {
        hapticTick();
        try { ae.blur(); } catch (_) {}
      }
      return;
    }

    // Horizontal swipe right
    if (dx < SWIPE_MIN_DIST_PX || Math.abs(dy) > Math.abs(dx) * 0.55) return;

    if (mode === 'settings') {
      var shell = document.querySelector('[data-t3-settings-shell="1"][data-t3-settings-view="detail"]');
      if (shell) {
        hapticTick();
        shell.setAttribute('data-t3-settings-view', 'menu');
      }
      return;
    }

    var trigger = findSidebarTrigger();
    if (trigger) {
      hapticTick();
      try { trigger.click(); } catch (_) {}
    }
  }, { passive: true });

  document.addEventListener('touchcancel', function () {
    swipeMode = '';
  }, { passive: true });

  // Native Android WebView replacement for T3's desktop headless Chromium Browser tab
  function normalizeBrowserUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return 'https://www.google.com';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(s)) return 'http://' + s;
    if (s.indexOf(' ') === -1 && s.indexOf('.') !== -1) return 'https://' + s;
    return 'https://www.google.com/search?q=' + encodeURIComponent(s);
  }

  function openInNativeBrowser(rawUrl) {
    var url = normalizeBrowserUrl(rawUrl);
    if (bridge && typeof bridge.openBrowser === 'function') {
      try {
        if (bridge.openBrowser(token, url)) return true;
      } catch (_) {}
    }
    if (bridge && typeof bridge.openLocalPreview === 'function' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url)) {
      try { return Boolean(bridge.openLocalPreview(token, url)); } catch (_) {}
    }
    return false;
  }

  function getBrowserTabUrlInput() {
    return document.querySelector('input[placeholder="Search or enter URL"], input[aria-label="Search or enter URL"]');
  }

  function patchBrowserHostSetup() {
    if (document.querySelector('[data-t3-android-browser-card="1"]')) return;
    var hostErr = null;
    var candidates = document.querySelectorAll('div, p');
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.children.length > 6 || el.getAttribute('data-t3-android-browser-patched') === '1') continue;
      var txt = (el.textContent || '');
      if (
        (txt.indexOf('missing libraries its browser needs') !== -1 ||
          txt.indexOf('blocks the sandbox its browser runs in') !== -1) &&
        txt.indexOf('t3 browser setup') !== -1
      ) {
        hostErr = el;
      }
    }
    if (!hostErr) return;
    hostErr.setAttribute('data-t3-android-browser-patched', '1');
    for (var j = 0; j < hostErr.children.length; j++) {
      hostErr.children[j].style.display = 'none';
    }
    var card = document.createElement('div');
    card.setAttribute('data-t3-android-browser-card', '1');
    card.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:12px;max-width:300px;padding:16px;text-align:center;';

    var title = document.createElement('div');
    title.textContent = 'Native Android Browser';
    title.style.cssText = 'font-size:14px;font-weight:600;color:var(--foreground,inherit);';

    var desc = document.createElement('div');
    desc.textContent = 'Linux Chromium is not bundled on Android. Open URLs or localhost previews in the native Android WebView instead.';
    desc.style.cssText = 'font-size:12px;line-height:1.45;opacity:0.75;color:var(--foreground,inherit);';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Open Browser';
    btn.style.cssText = 'min-height:40px;padding:0 18px;border-radius:10px;border:1px solid var(--border,rgba(128,128,128,0.35));background:var(--primary,#18181b);color:var(--primary-foreground,#ffffff);font-size:13px;font-weight:600;cursor:pointer;';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var input = getBrowserTabUrlInput();
      openInNativeBrowser(input ? input.value : '');
    });

    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(btn);
    hostErr.appendChild(card);
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var t = e.target;
    if (!t || t.tagName !== 'INPUT') return;
    var ph = (t.getAttribute('placeholder') || '') + ' ' + (t.getAttribute('aria-label') || '');
    if (ph.indexOf('Search or enter URL') === -1) return;
    var val = (t.value || '').trim();
    if (!val) return;
    if (openInNativeBrowser(val)) {
      e.preventDefault();
      e.stopPropagation();
      try { t.blur(); } catch (_) {}
    }
  }, true);

  var origRunUiPassWithBrowser = runUiPass;
  runUiPass = function () {
    origRunUiPassWithBrowser();
    patchBrowserHostSetup();
  };
  setTimeout(patchBrowserHostSetup, 300);
})();
