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
      '  /* Native two-level mobile Settings UI (replaces cramped left icon rail) */',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-rail="1"] { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] [data-t3-settings-main="1"] { width: 100% !important; max-width: 100% !important; flex: 1 1 100% !important; min-width: 0 !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-main="1"] { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] {',
      '    width: 100% !important; max-width: 100% !important; min-width: 100% !important;',
      '    flex: 1 1 100% !important; border-right: none !important;',
      '    padding: 0 0 24px 0 !important; overflow-y: auto !important;',
      '    display: flex !important; flex-direction: column !important; align-items: stretch !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] button,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] [role="tab"],',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] a {',
      '    width: 100% !important; min-height: 52px !important; height: auto !important;',
      '    padding: 12px 18px !important; margin: 0 !important; border-radius: 0 !important;',
      '    display: flex !important; flex-direction: row !important; align-items: center !important;',
      '    justify-content: flex-start !important; gap: 14px !important;',
      '    border-bottom: 1px solid rgba(255,255,255,0.06) !important; text-align: left !important;',
      '    box-sizing: border-box !important;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] [data-t3-settings-rail="1"] .sr-only { display: none !important; }',
      '  .t3-mob-settings-menu-hdr {',
      '    position: sticky; top: 0; z-index: 10; display: flex; align-items: center;',
      '    justify-content: space-between; padding: 14px 18px;',
      '    background: #0a0a0a; border-bottom: 1px solid rgba(255,255,255,0.09);',
      '    font-size: 18px; font-weight: 600; color: #f9fafb;',
      '  }',
      '  .t3-mob-settings-close {',
      '    width: 36px !important; min-height: 36px !important; height: 36px !important;',
      '    padding: 0 !important; border: none !important; background: transparent !important;',
      '    color: #9ca3af !important; font-size: 20px !important; line-height: 1 !important;',
      '    display: inline-flex !important; align-items: center !important; justify-content: center !important;',
      '    cursor: pointer !important;',
      '  }',
      '  .t3-mob-settings-label { flex: 1 1 auto; font-size: 15px; font-weight: 500; color: #f3f4f6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '  .t3-mob-settings-chev { color: #6b7280; font-size: 18px; line-height: 1; margin-left: auto; }',
      '  .t3-mob-settings-back {',
      '    display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px 4px 4px;',
      '    margin-right: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12);',
      '    background: rgba(255,255,255,0.06); color: #f3f4f6; font-size: 13px; font-weight: 500;',
      '    cursor: pointer; min-height: 32px !important; flex-shrink: 0;',
      '  }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="menu"] .t3-mob-settings-back { display: none !important; }',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-menu-hdr,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-label,',
      '  [data-t3-settings-shell="1"][data-t3-settings-view="detail"] .t3-mob-settings-chev { display: none !important; }',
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
    revampMobileSettings();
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
      statusRe: /(?:could not start|was not found|not found|failed to start)[^\n]{0,80}\bcodex\b|\bcodex\b[^\n]{0,80}(?:was not found|not found|could not start)/i,
      runtimeRe: /install and manage codex\.?/i
    },
    {
      id: 'claude',
      label: 'Install Claude CLI',
      statusRe: /(?:could not start|was not found|not found|failed to start)[^\n]{0,80}\bclaude\b|\bclaude\b[^\n]{0,80}(?:was not found|not found|could not start)/i,
      runtimeRe: /install and manage claude\.?/i
    },
    {
      id: 'opencode',
      label: 'Install OpenCode CLI',
      statusRe: /(?:could not start|was not found|not found|failed to start)[^\n]{0,80}\bopencode\b|\bopencode\b[^\n]{0,80}(?:was not found|not found|could not start)/i,
      runtimeRe: /install and manage opencode\.?/i
    },
    {
      id: 'gemini',
      label: 'Install Gemini CLI',
      statusRe: /(?:could not start|was not found|not found|failed to start)[^\n]{0,80}\bgemini\b|\bgemini\b[^\n]{0,80}(?:was not found|not found|could not start)/i,
      runtimeRe: /install and manage gemini\.?/i
    },
    {
      id: 'pi',
      label: 'Install Pi CLI',
      statusRe: /(?:could not start|was not found|not found|failed to start)[^\n]{0,80}\bpi\b|\bpi\b[^\n]{0,80}(?:was not found|not found|could not start)/i,
      runtimeRe: /install and manage pi\.?/i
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

    // Prune any orphaned widget whose container no longer indicates a missing CLI
    var existing = document.querySelectorAll('[data-t3-install-provider]');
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
      }
    }

    var candidates = document.querySelectorAll('p, div, span');
    for (var m = 0; m < PROVIDER_MATCHERS.length; m++) {
      var pm = PROVIDER_MATCHERS[m];
      // Hard global singleton: at most ONE install button per provider on the entire page
      if (document.querySelector('[data-t3-install-provider="' + pm.id + '"]')) continue;

      var runtimeHost = null;
      var statusHost = null;

      for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        if (el.closest && el.closest('[data-t3-install-provider]')) continue;
        if (el.closest && el.closest('button')) continue;
        var txt = (el.textContent || '').trim();
        if (!txt || txt.length > 260) continue;

        // Priority 1: Exact leaf "Install and manage <Provider>." inside Runtime card with "Not installed."
        if (!runtimeHost && el.childElementCount === 0 && pm.runtimeRe.test(txt)) {
          var box = el.parentElement;
          for (var depth = 0; box && depth < 3; depth++) {
            var bt = (box.textContent || '');
            if (/not installed/i.test(bt) && bt.length < 400) {
              runtimeHost = box;
              break;
            }
            box = box.parentElement;
          }
        }

        // Priority 2: Deepest leaf Status error in detail pane (supports <code> + bullet spans)
        if (!statusHost && el.childElementCount <= 3 && pm.statusRe.test(txt)) {
          // Skip truncated summary rows and top Providers toggle list cards
          if (txt.slice(-3) === '...' || txt.slice(-1) === '\u2026') continue;
          if (el.closest && el.closest('[role="button"], [role="switch"], label')) continue;
          var card = el.parentElement;
          var inToggleRow = false;
          for (var td = 0; card && td < 4; td++) {
            if (card.querySelector && card.querySelector('[role="switch"], input[type="checkbox"]') && (card.textContent || '').length < 320) {
              inToggleRow = true;
              break;
            }
            card = card.parentElement;
          }
          if (inToggleRow) continue;
          statusHost = el.parentElement || el;
        }
      }

      var chosenHost = runtimeHost || statusHost;
      if (chosenHost && !document.querySelector('[data-t3-install-provider="' + pm.id + '"]')) {
        chosenHost.appendChild(createInstallWidget(pm));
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

    // Locate the Settings breadcrumb/header bar ("Settings / <Section>")
    var headerEl = null;
    var allEls = document.querySelectorAll('header, div');
    for (var i = 0; i < allEls.length; i++) {
      var el = allEls[i];
      if (el.childElementCount > 6) continue;
      var t = (el.textContent || '').trim().replace(/\s+/g, ' ');
      if (!t || t.length > 80) continue;
      if (/^Settings\s*\/\s*.+/.test(t)) {
        var r = el.getBoundingClientRect();
        if (r.top < 120 && r.height >= 32 && r.height <= 90 && r.width > 160) {
          headerEl = el;
          break;
        }
      }
    }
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
      // Open Settings directly into the clean full-width Settings menu list
      shell.setAttribute('data-t3-settings-view', 'menu');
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
      closeBtn.textContent = '\u2715';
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

    // Enhance every rail button into a native-style full-width list row (icon + label + chevron)
    var items = rail.querySelectorAll('button, [role="tab"], a');
    for (var b = 0; b < items.length; b++) {
      var item = items[b];
      if (item.classList.contains('t3-mob-settings-close')) continue;
      if (item.getAttribute('data-t3-mob-row') === '1') continue;
      item.setAttribute('data-t3-mob-row', '1');
      var label = extractSettingsItemLabel(item, b);
      var lblSpan = document.createElement('span');
      lblSpan.className = 't3-mob-settings-label';
      lblSpan.textContent = label;
      var chevSpan = document.createElement('span');
      chevSpan.className = 't3-mob-settings-chev';
      chevSpan.textContent = '\u203A';
      item.appendChild(lblSpan);
      item.appendChild(chevSpan);
      item.addEventListener('click', function () {
        shell.setAttribute('data-t3-settings-view', 'detail');
      });
    }

    // Inject "< Settings" back button in the detail header bar
    if (!headerEl.querySelector('.t3-mob-settings-back')) {
      var backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 't3-mob-settings-back';
      backBtn.textContent = '\u2039 Settings';
      backBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        shell.setAttribute('data-t3-settings-view', 'menu');
      });
      headerEl.insertBefore(backBtn, headerEl.firstChild);
    }
  }

  // Keep bottom-pinned composer, pairing-flash guard & provider installers active across SPA route changes
  var uiObs = new MutationObserver(function () {
    checkPairingPrompt();
    pinEmptyComposerToBottom();
    injectProviderInstallButtons();
    revampMobileSettings();
  });
  uiObs.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(function () {
    if (document.visibilityState !== 'hidden') {
      injectProviderInstallButtons();
      revampMobileSettings();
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
