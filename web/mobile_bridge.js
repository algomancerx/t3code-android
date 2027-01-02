(function () {
  if (window.__T3_MOBILE_BRIDGE__) return;
  window.__T3_MOBILE_BRIDGE__ = true;

  var bridge = window.Android || window.AndroidBridge;
  if (bridge && !window.AndroidBridge) {
    window.AndroidBridge = bridge;
  }
  var initialToken = window.__AG_NATIVE_BRIDGE_TOKEN__ || '';

  function getBridgeToken() {
    return window.__AG_NATIVE_BRIDGE_TOKEN__ || initialToken || '';
  }

  // Expose minimal Android capability helper for the React client seam.
  window.__t3Android = {
    isAvailable: function () {
      return Boolean(bridge);
    },
    getToken: getBridgeToken,
    installProvider: function (providerId) {
      if (!bridge || typeof bridge.installProvider !== 'function') {
        return { state: 'error', line: 'Android provider installer unavailable.' };
      }
      try {
        return JSON.parse(bridge.installProvider(getBridgeToken(), providerId) || '{}');
      } catch (e) {
        return { state: 'error', line: 'Install failed: ' + (e && e.message ? e.message : e) };
      }
    },
    getProviderInstallStatus: function (providerId) {
      if (!bridge || typeof bridge.getProviderInstallStatus !== 'function') {
        return { state: 'idle' };
      }
      try {
        return JSON.parse(bridge.getProviderInstallStatus(getBridgeToken(), providerId) || '{}');
      } catch (_) {
        return { state: 'idle' };
      }
    },
    openBrowser: function (url) {
      return openInNativeBrowser(url);
    }
  };

  // 1. Minimal viewport / IME / terminal state sync (layout lives in React now).
  function syncViewport() {
    if (!window.visualViewport) return;
    var ime = Math.max(0, window.innerHeight - window.visualViewport.height);
    document.documentElement.style.setProperty('--android-ime-height', ime + 'px');
    document.documentElement.setAttribute('data-t3-ime-open', ime > 80 ? '1' : '0');
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    syncViewport();
  }

  function isTerminalEl(el) {
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest('[data-terminal], .xterm, .ghostty-terminal, [class*="terminal"]') ||
      (el.tagName === 'CANVAS' && el.closest('[class*="Terminal"], [class*="terminal"]'))
    );
  }

  var lastTerminalActive = false;
  function updateTerminalActive(active) {
    document.documentElement.setAttribute('data-t3-terminal-open', active ? '1' : '0');
    if (active === lastTerminalActive) return;
    lastTerminalActive = active;
    if (bridge && typeof bridge.setTerminalActive === 'function') {
      try { bridge.setTerminalActive(active); } catch (_) {}
    }
  }
  document.addEventListener('focusin', function (e) { updateTerminalActive(isTerminalEl(e.target)); }, true);
  document.addEventListener('pointerdown', function (e) { updateTerminalActive(isTerminalEl(e.target)); }, true);

  // 2. Stale-cookie auto-pairing redirect (avoids flashing pairing screen).
  var pairingSettled = false;
  function isPairingRoute() {
    var p = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    var h = (window.location && window.location.hash) ? window.location.hash.toLowerCase() : '';
    return p.indexOf('/pair') !== -1 || h.indexOf('#token=') === 0;
  }

  function checkPairingPrompt() {
    var body = document.body;
    if (!body) return;
    var onPairRoute = isPairingRoute();
    var bodyHidden = body.style.opacity === '0';
    if (pairingSettled && !onPairRoute && !bodyHidden) return;

    if (!onPairRoute && !bodyHidden &&
        document.querySelector('[data-chat-canvas], [data-chat-composer-overlay="true"], .composer-tiptap')) {
      pairingSettled = true;
      return;
    }

    var target = document.getElementById('root') || body;
    var text = target.textContent || '';
    if (text && text.indexOf('Pair with this environment') !== -1) {
      pairingSettled = false;
      if (bridge && typeof bridge.getPairingUrl === 'function'
          && sessionStorage.getItem('t3_auto_paired') !== '1') {
        var pairingUrl = bridge.getPairingUrl(getBridgeToken());
        if (pairingUrl && pairingUrl.indexOf('#token=') !== -1) {
          body.style.opacity = '0';
          sessionStorage.setItem('t3_auto_paired', '1');
          window.location.replace(pairingUrl);
          return;
        }
      }
      if (bodyHidden) body.style.opacity = '1';
    } else if (bodyHidden) {
      body.style.opacity = '1';
    }
  }

  // 3. Splash ready handshake once React mounts.
  var readySignaled = false;
  var readyFallbackTimer = null;
  function signalReady() {
    checkPairingPrompt();
    syncTerminalFlag();
    if (bridge && typeof bridge.onUiReady === 'function') {
      try { bridge.onUiReady(getBridgeToken()); } catch (_) {}
    }
  }

  function syncTerminalFlag() {
    var hasTerminal = Boolean(document.querySelector('[data-terminal], .xterm, .ghostty-terminal'));
    document.documentElement.setAttribute('data-t3-terminal-open', hasTerminal ? '1' : '0');
  }

  function trySignalReadyOnce() {
    if (readySignaled) return;
    var r = document.getElementById('root');
    if (r && r.childElementCount > 0) {
      readySignaled = true;
      if (readyFallbackTimer) {
        clearTimeout(readyFallbackTimer);
        readyFallbackTimer = null;
      }
      requestAnimationFrame(signalReady);
    }
  }

  var obs = new MutationObserver(function () {
    trySignalReadyOnce();
    checkPairingPrompt();
    syncTerminalFlag();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });

  var root = document.getElementById('root');
  if (root && root.childElementCount > 0) {
    readySignaled = true;
    requestAnimationFrame(signalReady);
  } else {
    readyFallbackTimer = setTimeout(function () {
      readyFallbackTimer = null;
      if (!readySignaled) {
        readySignaled = true;
        signalReady();
      }
    }, 2500);
  }

  // 4. Android OS dark/light theme sync + matchMedia polyfill (targetSdk 28 WebView).
  var systemDarkListeners = [];
  var origMatchMedia = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;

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
      removeEventListener: function (type, cb) { listeners = listeners.filter(function (fn) { return fn !== cb; }); },
      dispatchEvent: function () { return true; }
    };
    systemDarkListeners.push({
      notify: function (sysDark) {
        var ev = { matches: wantsDark ? sysDark : !sysDark, media: query };
        if (typeof mql.onchange === 'function') { try { mql.onchange(ev); } catch (_) {} }
        for (var i = 0; i < listeners.length; i++) { try { listeners[i](ev); } catch (_) {} }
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

  var lastReportedVisualTheme = '';
  var themeSyncTimer = null;
  function syncVisualThemeToNative() {
    themeSyncTimer = null;
    if (!bridge || typeof bridge.onVisualThemeChanged !== 'function') return;
    var visual = detectPaintedTheme();
    if (!visual || visual === lastReportedVisualTheme) return;
    lastReportedVisualTheme = visual;
    window.__AG_RESOLVED_THEME__ = visual;
    try { bridge.onVisualThemeChanged(visual); } catch (_) {}
  }

  window.__agOnSystemThemeChanged = function (isDark) {
    var sysDark = typeof isDark === 'boolean' ? isDark : getAndroidSystemDark();
    window.__AG_SYSTEM_DARK__ = sysDark;
    for (var i = 0; i < systemDarkListeners.length; i++) {
      try { systemDarkListeners[i].notify(sysDark); } catch (_) {}
    }
    setTimeout(syncVisualThemeToNative, 60);
  };

  if (document.documentElement) {
    new MutationObserver(function () {
      if (themeSyncTimer) clearTimeout(themeSyncTimer);
      themeSyncTimer = setTimeout(syncVisualThemeToNative, 40);
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']
    });
  }
  setTimeout(syncVisualThemeToNative, 200);

  // 5. Back button delegation: React handlers first, then Escape/Home fallback.
  window.__t3HandleBack = function () {
    var handlers = window.__T3_ANDROID_BACK_HANDLERS__;
    if (Array.isArray(handlers)) {
      for (var i = 0; i < handlers.length; i++) {
        try {
          if (handlers[i] && handlers[i].handle && handlers[i].handle()) return true;
        } catch (_) {}
      }
    }
    var overlay = document.querySelector('[role="dialog"]:not([aria-hidden="true"]):not([data-state="closed"]), [aria-modal="true"]:not([aria-hidden="true"])');
    if (overlay) {
      var r = overlay.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > 2 && r.left < window.innerWidth - 2) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        return true;
      }
    }
    var p = (window.location && window.location.pathname) ? window.location.pathname : '/';
    if (p !== '/' && p !== '' && !isPairingRoute() && window.history && typeof window.history.back === 'function') {
      window.history.back();
      return true;
    }
    return false;
  };

  // 6. Native Android clipboard image, share sheet & voice dictation delivery.
  window.__agDeliverPastedImage = function (base64, mimeType, fileName) {
    try {
      var bin = atob(base64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var file = new File([bytes], fileName || 'image.png', { type: mimeType || 'image/png' });
      var dt = new DataTransfer();
      dt.items.add(file);
      var target = document.querySelector('.ProseMirror') || document.activeElement || document.body;
      target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    } catch (_) {}
  };

  function insertTextIntoComposer(text) {
    var target = document.querySelector('.composer-tiptap.ProseMirror, .ProseMirror');
    if (!target) return false;
    try {
      target.focus();
      var dt = new DataTransfer();
      dt.setData('text/plain', text);
      var handled = !target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      if (!handled && typeof document.execCommand === 'function') {
        document.execCommand('insertText', false, text);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  window.__agDeliverVoiceText = function (text) {
    var handlers = window.__T3_ANDROID_VOICE_HANDLERS__;
    if (Array.isArray(handlers) && handlers.length > 0) {
      try {
        handlers[handlers.length - 1](String(text || ''));
        return;
      } catch (_) {}
    }
    if (text) insertTextIntoComposer(String(text));
  };

  var MAX_SHARE_RETRIES = 12;
  window.__agDeliverSharedPayload = function (payload, attempt) {
    if (!payload) return;
    var tries = typeof attempt === 'number' ? attempt : 0;
    var parts = [];
    if (payload.subject && String(payload.subject).trim()) parts.push(String(payload.subject).trim());
    if (payload.text && String(payload.text).trim()) parts.push(String(payload.text).trim());
    if (Array.isArray(payload.files)) {
      for (var i = 0; i < payload.files.length; i++) {
        var f = payload.files[i];
        if (f && f.path) parts.push(String(f.path));
        else if (f && f.name) parts.push(String(f.name));
      }
    }
    var combined = parts.join('\n').trim();
    if (!combined) return;
    if (!insertTextIntoComposer(combined)) {
      if (tries >= MAX_SHARE_RETRIES) return;
      window.__AG_PENDING_SHARED_PAYLOAD__ = payload;
      setTimeout(function () {
        if (window.__AG_PENDING_SHARED_PAYLOAD__ === payload) {
          window.__AG_PENDING_SHARED_PAYLOAD__ = null;
          window.__agDeliverSharedPayload(payload, tries + 1);
        }
      }, 400);
    }
  };
  if (window.__AG_PENDING_SHARED_PAYLOAD__) {
    var pendingShare = window.__AG_PENDING_SHARED_PAYLOAD__;
    window.__AG_PENDING_SHARED_PAYLOAD__ = null;
    setTimeout(function () { window.__agDeliverSharedPayload(pendingShare); }, 250);
  }

  // 7. Native Android WebView browser hand-off for URL bar Enter presses.
  function normalizeBrowserUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return 'https://www.google.com';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(s)) return 'http://' + s;
    if (s.indexOf(' ') === -1 && s.indexOf('.') !== -1) return 'https://' + s;
    return 'https://www.google.com/search?q=' + encodeURIComponent(s);
  }

  function openInNativeBrowser(rawUrl) {
    if (bridge && typeof bridge.openBrowser === 'function') {
      try { return Boolean(bridge.openBrowser(getBridgeToken(), normalizeBrowserUrl(rawUrl))); } catch (_) {}
    }
    return false;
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
})();
