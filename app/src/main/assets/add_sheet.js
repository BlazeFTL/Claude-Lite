(function () {
  if (window.top !== window || window.__clAddSheet) return;
  window.__clAddSheet = true;

  var chooser = window.claudeLiteChooser || null;
  var NS = 'http://www.w3.org/2000/svg';
  var UPLOAD = /^upload or add files$/i;
  var CHOOSE = /^choose (files|photos)/i;
  var ARM_MS = 6000;
  var armedUntil = 0;
  var armedAt = 0;
  var pressed = 0;
  var pressedAt = 0;
  var scanTimer = 0;
  var lastUpload = null;

  var BOOT_CSS = '[class*="boot-fade"]{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;pointer-events:auto!important}';

  var SHEET_CSS = [
    '.cl-tiles{display:none}',
    '@media (max-width:700px){',
    '[data-cl-hide]{display:none!important}',
    '[data-cl-item]{min-height:54px!important;padding:8px 14px!important;gap:14px!important;border-radius:14px!important}',
    '[data-cl-item] .truncate{font-size:17px!important;line-height:1.3!important}',
    '[data-cl-item]>svg:first-child{width:36px!important;height:36px!important;padding:8px!important;border-radius:50%!important;background:rgba(128,128,128,.16)!important;box-sizing:border-box!important;flex:none!important}',
    '[data-cl-item]>:first-child:not(svg):not(.truncate):not(.flex-1){display:inline-flex!important;align-items:center!important;justify-content:center!important;width:36px!important;height:36px!important;border-radius:50%!important;background:rgba(128,128,128,.16)!important;flex:none!important}',
    '[data-cl-item]>:first-child:not(svg):not(.truncate):not(.flex-1) svg{width:20px!important;height:20px!important}',
    '[data-cl-item]>svg:last-child:not(:first-child){width:20px!important;height:20px!important}',
    '.cl-tiles{display:flex;gap:10px;width:100%;padding:6px 10px 12px;box-sizing:border-box}',
    '.cl-tile{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 6px 12px;border:0;border-radius:18px;background:rgba(128,128,128,.12);color:inherit;font:inherit;font-size:16px;line-height:1.2;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
    '.cl-tile:active{background:rgba(128,128,128,.26)}',
    '.cl-tile i{display:flex;align-items:center;justify-content:center;width:46px;height:46px;border-radius:50%;background:rgba(128,128,128,.18)}',
    '.cl-tile svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '}'
  ].join('\n');

  var TILES = [
    { kind: 'camera', label: 'Camera', paths: ['M4 8a2 2 0 0 1 2-2h1.5l1.2-1.8A1 1 0 0 1 9.5 4h5a1 1 0 0 1 .8.4L16.5 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M12 15.7a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z'] },
    { kind: 'photos', label: 'Photos', paths: ['M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M9 10.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z', 'M4 17l5-5 4 4 2.5-2.5L20 17'] },
    { kind: 'files', label: 'Files', paths: ['M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8z', 'M14 3v5h5'] }
  ];

  function addStyle(id, text) {
    var s = document.createElement('style');
    s.id = id;
    s.textContent = text;
    (document.head || document.documentElement).appendChild(s);
  }

  function whenRoot(fn) {
    if (document.documentElement) return fn();
    var mo = new MutationObserver(function () {
      if (!document.documentElement) return;
      mo.disconnect();
      fn();
    });
    mo.observe(document, { childList: true });
  }

  function norm(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  }

  function shown(e) {
    return !!(e && (e.offsetParent || (e.getClientRects && e.getClientRects().length)));
  }

  function svg(paths) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }

  function findUpload(root) {
    var items = root.querySelectorAll('[role^="menuitem"],[id^="base-ui-"]');
    for (var i = 0; i < items.length; i++) {
      if (UPLOAD.test(norm(items[i].textContent))) return items[i];
    }
    return null;
  }

  function guessUpload(menu) {
    if (!menu.querySelector('[role="menuitemcheckbox"]')) return null;
    return menu.querySelector('[role="menuitem"]:not([aria-haspopup])');
  }

  function findChoose() {
    var bs = document.querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) {
      if (CHOOSE.test(norm(bs[i].textContent)) && shown(bs[i])) return bs[i];
    }
    var f = document.querySelector('#portal-root .sticky.bottom-0 button.cds-btn-press-primary');
    return shown(f) ? f : null;
  }

  //The composer's own hidden file input, outside the menu. Clicking it opens the picker without the Add files sheet.
  function findInput() {
    var list = document.querySelectorAll('input[type="file"]');
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.disabled || el.closest('[role="menu"],[role="dialog"],[data-cl-menu]')) continue;
      var score = el.getAttribute('data-testid') === 'file-upload' ? 3 : 0;
      if (!score) {
        var p = el.parentElement;
        for (var d = 0; p && d < 8; d++, p = p.parentElement) {
          if (p.querySelector('[contenteditable="true"],textarea,.ProseMirror')) {
            score = 2;
            break;
          }
        }
      }
      if (score > bestScore) {
        best = el;
        bestScore = score;
      }
    }
    return best;
  }

  function press(el) {
    var r = el.getBoundingClientRect();
    var o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, detail: 1 };
    var P = window.PointerEvent;
    var po = { pointerId: 1, pointerType: 'touch', isPrimary: true };
    function mouse(type, buttons) {
      var m = {};
      for (var k in o) m[k] = o[k];
      m.buttons = buttons;
      el.dispatchEvent(new MouseEvent(type, m));
    }
    function pointer(type, buttons) {
      if (!P) return;
      var m = {};
      for (var k in o) m[k] = o[k];
      for (var j in po) m[j] = po[j];
      m.buttons = buttons;
      el.dispatchEvent(new P(type, m));
    }
    pointer('pointerdown', 1);
    mouse('mousedown', 1);
    pointer('pointerup', 0);
    mouse('mouseup', 0);
    mouse('click', 0);
  }

  function esc() {
    var t = document.activeElement || document.body;
    ['keydown', 'keyup'].forEach(function (type) {
      t.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
    });
  }


  //---- Back button: the app asks the page to close its own layers first
  var hooks = window.__clBackHooks = window.__clBackHooks || [];
  var sbAt = 0;
  var layerEl = null;
  var layerAt = 0;
  var panelEl = null;
  var panelAt = 0;

  function vis(e) {
    if (!e || !e.isConnected) return false;
    var r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.right <= 2 || r.left >= window.innerWidth - 2 || r.bottom <= 2 || r.top >= window.innerHeight - 2) return false;
    var cs = getComputedStyle(e);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  }

  function hiddenTree(e) {
    return !!(e.closest && e.closest('[inert],[aria-hidden="true"]'));
  }

  function editorLike(root) {
    return !!root.querySelector('[data-testid="chat-input"],div.ProseMirror[contenteditable="true"]');
  }

  //The full width sidebar panel on narrow screens, or null while it is closed
  function sidebarPanel() {
    if (window.innerWidth > 800) return null;
    var probes = document.querySelectorAll('a[href="/projects"],a[href="/recents"],a[href="/artifacts"],a[href="/new"],a[href^="/chat/"]');
    for (var i = 0; i < probes.length; i++) {
      var pr = probes[i];
      if (!vis(pr) || hiddenTree(pr)) continue;
      var best = null;
      for (var p = pr; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (editorLike(p)) break;
        var r = p.getBoundingClientRect();
        if (r.width >= window.innerWidth * 0.6 && r.height >= window.innerHeight * 0.6) {
          best = p;
          break;
        }
      }
      if (best && vis(best)) return best;
    }
    return null;
  }

  function closeSidebar(panel) {
    var btns = panel.querySelectorAll('button,[role="button"]');
    var pick = null;
    var bestScore = 1e9;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!vis(b)) continue;
      var r = b.getBoundingClientRect();
      if (r.top > 140 || r.left > 140) continue;
      var label = (b.getAttribute('aria-label') || '') + ' ' + norm(b.textContent);
      var score = r.top + r.left - (/close|collapse|hide|sidebar/i.test(label) ? 1000 : 0);
      if (score < bestScore) {
        bestScore = score;
        pick = b;
      }
    }
    if (!pick) {
      var t = document.querySelector('button[aria-label*="sidebar" i]');
      if (t && shown(t)) pick = t;
    }
    if (pick) press(pick);
    else esc();
  }

  //Every ancestor is drawn: not display:none, not hidden, not faded out
  function drawn(e) {
    for (var n = e; n && n !== document.documentElement; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  }

  //The sidebar's own close button while the sidebar is on screen, else null. The page marks this button itself,
  //so it does not depend on how the sidebar is laid out. A closed sidebar rests off the left edge.
  function sheetClose() {
    var list = document.querySelectorAll('[data-phone-sheet-close]');
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var r = c.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (r.right < 8 || r.left > window.innerWidth - 8 || r.bottom < 8 || r.top > window.innerHeight - 8) continue;
      if (drawn(c)) return c;
    }
    return null;
  }

  //A menu, popover or dialog of the page that is open right now, apart from the sidebar
  function openLayer() {
    var list = document.querySelectorAll('[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]');
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!vis(e) || hiddenTree(e)) continue;
      if (e.querySelector('a[href="/projects"],a[href="/recents"]')) continue;
      return e;
    }
    return null;
  }

  function isFull(e) {
    var r = e.getBoundingClientRect();
    return r.width >= window.innerWidth * 0.95 && r.height >= window.innerHeight * 0.8;
  }

  function closeBtnIn(panel) {
    var btns = panel.querySelectorAll('button,[role="button"]');
    var labelled = null;
    var right = null;
    var rightEdge = -1;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!vis(b) || hiddenTree(b)) continue;
      var r = b.getBoundingClientRect();
      if (r.top > 120 || r.width > 300) continue;
      if (!labelled && r.width <= 72 && /close|dismiss/i.test(b.getAttribute('aria-label') || '')) labelled = b;
      if (r.right > rightEdge) {
        rightEdge = r.right;
        right = b;
      }
    }
    if (labelled) return labelled;
    if (right && rightEdge >= window.innerWidth - 100 && !norm(right.textContent) && right.querySelector('svg')) return right;
    return null;
  }

  function panelClose() {
    if (!/^\/(chat|project|artifacts)\b/.test(location.pathname)) return null;
    var btns = document.querySelectorAll('button,[role="button"]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!vis(b) || hiddenTree(b)) continue;
      var r = b.getBoundingClientRect();
      if (r.top > 120 || r.width > 72 || r.right < window.innerWidth - 100) continue;
      var panel = null;
      for (var p = b.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (isFull(p)) {
          panel = p;
          break;
        }
      }
      if (!panel || editorLike(panel) || panel.querySelector('a[href="/projects"],a[href="/recents"]')) continue;
      var x = closeBtnIn(panel);
      if (x) return x;
    }
    return null;
  }

  //Returns 1 when something was closed, 0 when the app should go back or exit
  window.__clBack = function () {
    for (var i = 0; i < hooks.length; i++) {
      try { if (hooks[i]()) return 1; } catch (e) {}
    }
    var layer = openLayer();
    if (layer && !(layer === layerEl && Date.now() - layerAt < 1500)) {  //a layer that ignores Escape must not trap the button
      layerEl = layer;
      layerAt = Date.now();
      var lx = isFull(layer) && !editorLike(layer) ? closeBtnIn(layer) : null;
      if (lx) press(lx);
      else esc();
      return 1;
    }
    var panel = sidebarPanel();
    if (panel && Date.now() - sbAt > 700) {  //a second press right after means the sidebar did not close, so leave
      sbAt = Date.now();
      closeSidebar(panel);
      return 1;
    }
    var px = panelClose();
    if (px && !(px === panelEl && Date.now() - panelAt < 1500)) {
      panelEl = px;
      panelAt = Date.now();
      press(px);
      return 1;
    }
    return 0;
  };

  //The app is back on screen: closes the sidebar when it is open. Returns 1 when it was.
  window.__clHome = function () {
    var panel = sidebarPanel();
    if (panel) {
      sbAt = Date.now();
      closeSidebar(panel);
      return 1;
    }
    var x = sheetClose();
    if (!x) return 0;
    sbAt = Date.now();
    press(x);
    return 1;
  };

  //1 only while the page shows the plain home screen: no sidebar, sheet, menu or dialog on top of it.
  //The app keeps a picture of the home screen for the next launch, and only a clean one may become that picture.
  window.__clClean = function () {
    if (sheetClose() || sidebarPanel() || openLayer()) return 0;
    var ed = document.querySelector('div.ProseMirror[contenteditable="true"],[data-testid="chat-input"],#static-composer-input');
    if (ed && hiddenTree(ed)) return 0;  //a dialog marks the page behind it inert
    if (document.body && document.body.style.pointerEvents === 'none') return 0;
    return 1;
  };

  //---- Add sheet gap: the page's hidden Close row must keep its 1px size, then one cheap check once the sheet rests
  var TIGHT = 14;
  var CAN_SHIFT = !!(window.CSS && typeof window.CSS.supports === 'function' && window.CSS.supports('translate', '0 1px'));

  function lastRow(menu) {
    var items = menu.querySelectorAll('[role^="menuitem"]:not([data-cds-sheet-control])');
    for (var i = items.length - 1; i >= 0; i--) {
      if (shown(items[i])) return items[i];
    }
    return null;
  }

  function sheetRoot(menu) {
    for (var p = menu; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (getComputedStyle(p).position === 'fixed') return p;
    }
    return null;
  }

  //The sheet: the outermost ancestor of the menu that is not the full screen layer
  function sheetPanel(menu) {
    var best = null;
    for (var p = menu; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var r = p.getBoundingClientRect();
      if (r.height > window.innerHeight * 0.92) {
        if (best) break;
        continue;
      }
      if (r.height > 0 && r.width >= window.innerWidth * 0.8) best = p;
    }
    if (best) return best;
    var root = sheetRoot(menu);
    return root && root.getBoundingClientRect().height <= window.innerHeight * 0.92 ? root : null;
  }

  //Runs a few times at most, never per frame. Moves the sheet down only by space that is still left under the last row.
  function fit(menu, n) {
    if (!menu.isConnected || !CAN_SHIFT) return;
    var panel = sheetPanel(menu);
    var last = lastRow(menu);
    if (!panel || !last) return;
    var top = Math.round(panel.getBoundingClientRect().top);
    if (menu.__clTop !== top) {  //still sliding in or growing, look again
      menu.__clTop = top;
      if (n < 8) setTimeout(fit, 100, menu, n + 1);
      return;
    }
    var extra = window.innerHeight - last.getBoundingClientRect().bottom - TIGHT;
    if (extra <= 8) return;
    var off = (panel.__clOff || 0) + extra;
    panel.__clOff = off;
    panel.style.setProperty('translate', '0px ' + Math.min(off, window.innerHeight * 0.4) + 'px', 'important');
  }

  function arm() {
    armedAt = Date.now();
    armedUntil = armedAt + ARM_MS;
    pressed = 0;
    schedule();
  }

  //The page asks for the picker through the input's accept and capture attributes, which the app reads
  function openInput(input, kind) {
    var keep = ['accept', 'capture'].map(function (n) { return [n, input.getAttribute(n)]; });
    if (kind === 'camera') {
      input.setAttribute('accept', 'image/*');
      input.setAttribute('capture', 'environment');
    } else {
      input.removeAttribute('capture');
      if (kind === 'photos') input.setAttribute('accept', 'image/*');
    }
    try {
      input.click();
    } finally {
      keep.forEach(function (a) {
        if (a[1] === null) input.removeAttribute(a[0]);
        else input.setAttribute(a[0], a[1]);
      });
    }
    setTimeout(esc, 0);  //close the Add sheet
  }

  function choose(kind) {
    var input = findInput();
    if (input) {
      openInput(input, kind);
      return;
    }
    var item = lastUpload && lastUpload.isConnected ? lastUpload : findUpload(document);
    if (!item) return;
    if (chooser) {
      try { chooser.postMessage(kind); } catch (e) {}
    }
    arm();
    setTimeout(function () { item.click(); }, 80);
  }

  function insertTiles(item) {
    var parent = item.parentNode;
    if (!parent) return false;
    var row = document.createElement('div');
    row.className = 'cl-tiles';
    row.setAttribute('data-cl-tiles', '');
    TILES.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cl-tile';
      b.setAttribute('data-kind', t.kind);
      var i = document.createElement('i');
      i.appendChild(svg(t.paths));
      var l = document.createElement('span');
      l.textContent = t.label;
      b.appendChild(i);
      b.appendChild(l);
      row.appendChild(b);
    });
    row.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.cl-tile') : null;
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      choose(b.getAttribute('data-kind'));
    });
    parent.insertBefore(row, item);
    return true;
  }

  function handleUpload(item) {
    if (item.hasAttribute('data-cl-hide')) return;
    var menu = item.closest('[role="menu"]') || item.parentElement;
    if (menu) menu.setAttribute('data-cl-menu', '');
    lastUpload = item;
    if (insertTiles(item)) item.setAttribute('data-cl-hide', '');
  }

  //Runs right after the page adds the menu, before it is painted, so the sheet opens in its final layout
  function decorate() {
    var menus = document.querySelectorAll('[role="menu"]:not([data-cl-menu])');
    for (var i = 0; i < menus.length; i++) {
      var up = findUpload(menus[i]) || guessUpload(menus[i]);
      if (up) handleUpload(up);
    }
    var live = document.querySelectorAll('[data-cl-menu]');
    if (!live.length) return;
    //The hidden Close row stays untouched: a taller one stretches the sheet and leaves the gap under Memory
    var items = document.querySelectorAll('[data-cl-menu] [role^="menuitem"]:not([data-cl-item]):not([data-cds-sheet-control])');
    for (var j = 0; j < items.length; j++) items[j].setAttribute('data-cl-item', '');
    for (var k = 0; k < live.length; k++) {
      var m = live[k];
      if (m.__clFit || !lastRow(m)) continue;
      m.__clFit = true;
      setTimeout(fit, 380, m, 0);
    }
  }

  //Fallback when there is no hidden input: tap Choose files or photos on the sheet
  function autoChoose() {
    var now = Date.now();
    if (armedUntil <= now) return;
    var b = findChoose();
    if (b) {
      var opened = window.__clChooserAt && window.__clChooserAt >= armedAt;
      if (opened) {
        armedUntil = 0;
        return;
      }
      if (!pressed) {
        pressed = 1;
        pressedAt = now;
        press(b);
      } else if (pressed === 1 && now - pressedAt > 900) {
        pressed = 2;
        b.click();
      }
    }
    schedule();
  }

  function scan() {
    decorate();
    autoChoose();
  }

  function schedule() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = 0;
      try { autoChoose(); } catch (e) {}
    }, 40);
  }

  window.__clChooserCancelled = function () {
    setTimeout(function () { if (findChoose()) esc(); }, 300);
  };

  document.addEventListener('click', function (e) {
    var t = e.target;
    var it = t && t.closest ? t.closest('[role^="menuitem"]') : null;
    if (it && UPLOAD.test(norm(it.textContent))) arm();
  }, true);

  whenRoot(function () { addStyle('cl-boot-style', BOOT_CSS); });

  //Most page changes have nothing to do with menus: skip the document scans for them
  function relevant(recs) {
    if (armedUntil > Date.now()) return true;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      var t = r.target;
      if (t && t.nodeType === 1 && t.closest && t.closest('[role="menu"]')) return true;
      var a = r.addedNodes;
      for (var j = 0; j < a.length; j++) {
        var n = a[j];
        if (n.nodeType !== 1) continue;
        if (n.getAttribute('role') === 'menu' || (n.querySelector && n.querySelector('[role="menu"]'))) return true;
      }
    }
    return false;
  }

  //The sidebar must not be open when the app starts. The page can restore it after it has started, so this keeps watching
  //for a while instead of closing once. It stays out of sight while it closes, and stops at the first touch.
  var HOLD_ATTR = 'data-cl-sb-hold';
  var WATCH_MS = 15000;

  function closeStartupSidebar() {
    var t0 = Date.now();
    var touched = false;
    var presses = 0;
    var lastPress = 0;
    var held = null;
    var heldAt = 0;
    var noHold = false;
    var EVENTS = ['touchstart', 'pointerdown', 'mousedown', 'keydown'];

    function stop(e) {
      if (e.isTrusted) touched = true;
    }
    EVENTS.forEach(function (n) { window.addEventListener(n, stop, true); });
    whenRoot(function () { addStyle('cl-hold-style', '[' + HOLD_ATTR + ']{clip-path:inset(100%)!important}'); });

    //The full width panel around the close button, found by size
    function panelOf(c) {
      for (var p = c.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (editorLike(p)) return null;
        var r = p.getBoundingClientRect();
        if (r.width >= window.innerWidth * 0.6 && r.height >= window.innerHeight * 0.6) return p;
      }
      return null;
    }

    function hold(c) {
      if (held || noHold) return;
      var p = panelOf(c);
      if (!p) return;
      p.setAttribute(HOLD_ATTR, '');
      held = p;
      heldAt = Date.now();
    }

    function release() {
      if (!held) return;
      held.removeAttribute(HOLD_ATTR);
      held = null;
    }

    function finish() {
      release();
      EVENTS.forEach(function (n) { window.removeEventListener(n, stop, true); });
    }

    function frame() {
      var now = Date.now();
      if (touched || now - t0 > WATCH_MS) {
        finish();
        return;
      }
      try {
        var c = sheetClose();
        if (!c) {
          if (held && now - heldAt > 250) release();  //shut: show the page again
        } else {
          hold(c);
          if (held && now - heldAt > 1800) {  //it does not close: stop hiding it, the person must see what is going on
            noHold = true;
            release();
          }
          if (now - lastPress > 700 && presses < 8) {  //the page may not be listening yet, so press again until it closes
            lastPress = now;
            presses++;
            press(c);
          }
        }
      } catch (e) {
        release();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function start() {
    closeStartupSidebar();
    addStyle('cl-add-style', SHEET_CSS);
    try {
      new MutationObserver(function (recs) {
        if (!relevant(recs)) return;
        try { scan(); } catch (e) {}
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
    scan();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
