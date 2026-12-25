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
    injectProviderInstallButtons();
    if (bridge && typeof bridge.onUiReady === 'function') {
      try { bridge.onUiReady(getBridgeToken()); } catch (_) {}
    }
  }

  function getBridgeToken() {
    return window.__AG_NATIVE_BRIDGE_TOKEN__ || token || '';
  }

  // 2c. On-demand 1-tap Provider CLI Installer (Codex, Claude, Gemini, OpenCode, Pi, Agy)
  // Uses quote-agnostic regexes because T3 Code renders CLI names in backticks (`codex`, `claude`)
  // and also shows "Install and manage <Provider>." -> "Not installed." in Setup -> Runtime.
  var PROVIDER_MATCHERS = [
    {
      id: 'codex',
      label: 'Install Codex CLI',
      statusRe: /could not start codex cli|codex cli[^\n]{0,30}not found/i,
      runtimeRe: /install and manage codex\.?/i
    },
    {
      id: 'claude',
      label: 'Install Claude CLI',
      statusRe: /claude agent cli[^\n]{0,30}not found|could not start claude/i,
      runtimeRe: /install and manage claude\.?/i
    },
    {
      id: 'gemini',
      label: 'Install Gemini CLI',
      statusRe: /gemini cli[^\n]{0,30}not found|could not start gemini/i,
      runtimeRe: /install and manage gemini\.?/i
    },
    {
      id: 'opencode',
      label: 'Install OpenCode CLI',
      statusRe: /opencode cli[^\n]{0,30}not found|could not start opencode/i,
      runtimeRe: /install and manage opencode\.?/i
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

  function createInstallWidget(spec) {
    var wrap = document.createElement('div');
    wrap.setAttribute('data-t3-install-provider', spec.id);
    wrap.style.cssText = 'margin-top:10px;margin-bottom:4px;display:flex;flex-direction:column;gap:6px;';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = spec.label;
    btn.style.cssText = 'padding:10px 14px;border-radius:8px;border:1px solid rgba(96,165,250,0.45);background:#2563eb;color:#ffffff;font-size:13px;font-weight:600;cursor:pointer;text-align:center;width:100%;';
    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'font-size:12px;color:#9ca3af;word-break:break-word;display:none;line-height:1.35;';
    var timer = null;

    function applyState(st) {
      if (!st) return;
      if (st.line) {
        statusEl.style.display = 'block';
        statusEl.textContent = st.line;
      }
      if (st.state === 'installing') {
        btn.disabled = true;
        btn.style.opacity = '0.75';
        btn.textContent = 'Installing ' + spec.id + '...';
        if (timer) clearTimeout(timer);
        timer = setTimeout(poll, 1200);
      } else if (st.state === 'done') {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.background = '#059669';
        btn.textContent = 'Installed \u2713 (Refreshing...)';
        statusEl.style.color = '#34d399';
        setTimeout(refreshProvidersList, 700);
      } else if (st.state === 'error') {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.background = '#dc2626';
        btn.textContent = 'Retry ' + spec.label;
        statusEl.style.color = '#f87171';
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
      btn.disabled = true;
      btn.style.opacity = '0.75';
      btn.style.background = '#2563eb';
      btn.textContent = 'Installing ' + spec.id + '...';
      statusEl.style.display = 'block';
      statusEl.style.color = '#9ca3af';
      statusEl.textContent = 'Starting npm install inside Ubuntu rootfs...';
      try {
        var res = JSON.parse(bridge.installProvider(getBridgeToken(), spec.id) || '{}');
        applyState(res);
      } catch (e) {
        btn.disabled = false;
        btn.style.opacity = '1';
        statusEl.style.color = '#f87171';
        statusEl.textContent = 'Bridge call failed: ' + (e && e.message ? e.message : e);
      }
      if (!timer) timer = setTimeout(poll, 1000);
    });

    wrap.appendChild(btn);
    wrap.appendChild(statusEl);
    return wrap;
  }

  function injectProviderInstallButtons() {
    if (!bridge || typeof bridge.installProvider !== 'function') return;
    var candidates = document.querySelectorAll('p, div, span');
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.childElementCount > 4) continue;
      if (el.closest && el.closest('[data-t3-install-provider]')) continue;
      var txt = (el.textContent || '').trim();
      if (!txt || txt.length > 360) continue;
      for (var m = 0; m < PROVIDER_MATCHERS.length; m++) {
        var pm = PROVIDER_MATCHERS[m];
        var matchedStatus = pm.statusRe.test(txt);
        var matchedRuntime = !matchedStatus && pm.runtimeRe.test(txt);
        if (!matchedStatus && !matchedRuntime) continue;
        // Skip compact provider-list summary rows at the top (which truncate with "...")
        if (matchedStatus && el.closest && el.closest('button')) continue;
        var host = el.parentElement || el;
        if (matchedRuntime) {
          var hostText = (host.textContent || '');
          if (!/not installed/i.test(hostText)) continue;
        }
        if (host.querySelector('[data-t3-install-provider="' + pm.id + '"]')) continue;
        if (host.parentElement && host.parentElement.querySelector('[data-t3-install-provider="' + pm.id + '"]')) continue;
        host.appendChild(createInstallWidget(pm));
      }
    }
  }

  // Keep bottom-pinned composer, pairing-flash guard & provider installers active across SPA route changes
  var uiObs = new MutationObserver(function () {
    checkPairingPrompt();
    pinEmptyComposerToBottom();
    injectProviderInstallButtons();
  });
  uiObs.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(function () {
    if (document.visibilityState !== 'hidden') {
      injectProviderInstallButtons();
    }
  }, 1500);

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
