(function () {
  if (window.__T3_MOBILE_BRIDGE__) return;
  window.__T3_MOBILE_BRIDGE__ = true;

  var bridge = window.Android || window.AndroidBridge;
  if (bridge && !window.AndroidBridge) {
    window.AndroidBridge = bridge;
  }
  var token = window.__AG_NATIVE_BRIDGE_TOKEN__ || '';

  // 1. Mobile CSS polish (IME inset var, narrow-viewport ergonomics, touch targets)
  if (!document.getElementById('t3-mobile-polish')) {
    var style = document.createElement('style');
    style.id = 't3-mobile-polish';
    style.textContent = [
      ':root { --android-ime-height: 0px; }',
      'html, body { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }',
      '@media (max-width: 767px) {',
      '  button, [role="button"], a { min-height: 36px; }',
      '  input, textarea, [contenteditable="true"] { font-size: 16px !important; }',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  // Sync visualViewport resize (soft keyboard) to --android-ime-height
  if (window.visualViewport) {
    var syncViewport = function () {
      var ime = Math.max(0, window.innerHeight - window.visualViewport.height);
      document.documentElement.style.setProperty('--android-ime-height', ime + 'px');
    };
    window.visualViewport.addEventListener('resize', syncViewport);
    syncViewport();
  }

  // 2. Stale-cookie recovery: hide pairing screen and auto-redirect once to #token=
  function checkPairingPrompt() {
    var text = document.body ? document.body.innerText : '';
    if (text && text.indexOf('Pair with this environment') !== -1) {
      if (document.body) document.body.style.opacity = '0';
      if (bridge && typeof bridge.getPairingUrl === 'function'
          && sessionStorage.getItem('t3_auto_paired') !== '1') {
        var pairingUrl = bridge.getPairingUrl(token);
        if (pairingUrl && pairingUrl.indexOf('#token=') !== -1) {
          sessionStorage.setItem('t3_auto_paired', '1');
          window.location.replace(pairingUrl);
        }
      }
    } else if (document.body && document.body.style.opacity === '0') {
      document.body.style.opacity = '1';
    }
  }

  // 2b. Mobile UX (UI-03): Pin the empty-thread chat input box to the bottom of the screen
  function pinEmptyComposerToBottom() {
    if (window.innerWidth > 767) return;
    var headings = document.querySelectorAll('h1, h2, h3, div, p');
    var promptHeading = null;
    for (var i = 0; i < headings.length; i++) {
      var el = headings[i];
      if (el.childElementCount === 0 && el.textContent && el.textContent.trim() === 'What should we work on?') {
        promptHeading = el;
        break;
      }
    }
    if (!promptHeading) return;
    // Walk up ancestors and anchor any centering pattern (flex-col, flex-row, grid, or my-auto) to bottom
    var node = promptHeading.parentElement;
    for (var depth = 0; node && depth < 8; depth++) {
      var cs = window.getComputedStyle(node);
      var cls = typeof node.className === 'string' ? node.className : '';
      if (cls.indexOf('my-auto') !== -1 || (cs.marginTop === 'auto' && cs.marginBottom === 'auto')) {
        node.style.setProperty('margin-top', 'auto', 'important');
        node.style.setProperty('margin-bottom', '0px', 'important');
      }
      if (cs.display === 'flex' && cs.flexDirection === 'column'
          && (cs.justifyContent === 'center' || cls.indexOf('justify-center') !== -1)) {
        node.style.setProperty('justify-content', 'flex-end', 'important');
        node.style.setProperty('padding-bottom', 'calc(16px + env(safe-area-inset-bottom, 0px))', 'important');
      } else if (cs.display === 'flex' && cs.flexDirection === 'row'
          && (cs.alignItems === 'center' || cls.indexOf('items-center') !== -1)
          && node.getBoundingClientRect().height > window.innerHeight * 0.5) {
        node.style.setProperty('align-items', 'flex-end', 'important');
        node.style.setProperty('padding-bottom', 'calc(16px + env(safe-area-inset-bottom, 0px))', 'important');
      } else if (cs.display === 'grid'
          && (cs.alignItems === 'center' || cs.alignContent === 'center' || cls.indexOf('place-items-center') !== -1)) {
        node.style.setProperty('align-items', 'end', 'important');
        node.style.setProperty('align-content', 'end', 'important');
        node.style.setProperty('padding-bottom', 'calc(16px + env(safe-area-inset-bottom, 0px))', 'important');
      }
      node = node.parentElement;
    }
  }

  // 3. Signal UI ready to dismiss native splash once React mounts
  function signalReady() {
    checkPairingPrompt();
    pinEmptyComposerToBottom();
    if (bridge && typeof bridge.onUiReady === 'function') {
      try { bridge.onUiReady(token); } catch (_) {}
    }
  }

  // Keep bottom-pinned composer & pairing-flash guard active across SPA route changes
  var uiObs = new MutationObserver(function () {
    checkPairingPrompt();
    pinEmptyComposerToBottom();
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
})();
