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

  var CSS = [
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
    if (!document.querySelector('[data-cl-menu]')) return;
    var items = document.querySelectorAll('[data-cl-menu] [role^="menuitem"]:not([data-cl-item])');
    for (var j = 0; j < items.length; j++) items[j].setAttribute('data-cl-item', '');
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

  function start() {
    addStyle('cl-add-style', CSS);
    try {
      new MutationObserver(function () {
        try { scan(); } catch (e) {}
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
    scan();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
