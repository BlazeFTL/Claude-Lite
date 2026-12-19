(function () {
  if (window.top !== window || window.__clAccounts || !window.claudeLiteAccounts) return;
  window.__clAccounts = true;

  var bridge = window.claudeLiteAccounts;
  var NS = 'http://www.w3.org/2000/svg';
  var LOGIN = /^\/(login|logout|magic-link|sso-callback|oauth|onboarding|setup-)/i;
  var CHAT = /^\/(chat|share)\/[^/]/i;
  var state = { active: '', accounts: [], supported: true };

  var ICONS = {
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    trash: ['M5 7h14', 'M10 7V5h4v2', 'M7 7l1 12h8l1-12', 'M10.5 11v5', 'M13.5 11v5'],
    plus: ['M12 6v12', 'M6 12h12'],
    x: ['M6 6l12 12', 'M18 6L6 18']
  };

  var SHEET_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
    'button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:pointer;touch-action:manipulation}',
    'svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;display:block;flex:none;pointer-events:none}',
    '.backdrop{position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .2s}',
    '.backdrop.on{opacity:1;pointer-events:auto}',
    '.sheet{position:fixed;left:0;right:0;bottom:0;max-height:75vh;display:flex;flex-direction:column;background:var(--cds-surface-popover,#fff);color:var(--cds-text-primary,#1a1a1c);border-radius:24px 24px 0 0;transform:translateY(105%);visibility:hidden;transition:transform .25s ease,visibility 0s .25s;padding-bottom:env(safe-area-inset-bottom,0px);box-shadow:0 -4px 24px rgba(0,0,0,.18);font:15px/1.3 var(--cds-font-sans,system-ui,-apple-system,Roboto,sans-serif)}',
    '.sheet.on{transform:none;visibility:visible;transition:transform .25s ease}',
    '.handle{width:44px;height:4px;border-radius:2px;background:rgba(128,128,128,.5);margin:12px auto 4px;flex:none}',
    '.head{display:flex;align-items:center;justify-content:space-between;height:48px;padding:0 8px 0 20px;flex:none}',
    '.title{font-size:18px;font-weight:600}',
    '.x{width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:50%}',
    '.list{display:flex;flex-direction:column;gap:6px;padding:4px 12px;overflow:auto;min-height:0;overscroll-behavior:contain}',
    '.row{display:flex;align-items:center;border-radius:16px;background:rgba(128,128,128,.1)}',
    '.row.on{background:rgba(128,128,128,.2)}',
    '.main{flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:10px 12px;text-align:left}',
    '.av{width:40px;height:40px;flex:none;border-radius:50%;background:rgba(128,128,128,.3);display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:600}',
    '.txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.nm{font-size:16px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.em{font-size:13px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.ck{color:var(--cds-fill-accent,#2563eb)}',
    '.del{min-width:44px;height:44px;margin-right:4px;flex:none;border-radius:22px;display:flex;align-items:center;justify-content:center;opacity:.7}',
    '.del.arm{padding:0 12px;color:#dc2626;font-size:13px;font-weight:600;opacity:1;background:rgba(220,38,38,.12)}',
    '.foot{flex:none;padding:12px 16px 16px}',
    '.add{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:50px;border-radius:14px;background:var(--cds-text-primary,#1a1a1c);color:var(--cds-surface-popover,#fff);font-size:16px;font-weight:600}',
    '.add[disabled]{opacity:.35}',
    '.note{margin-top:10px;text-align:center;font-size:13px;opacity:.65}'
  ].join('\n');

  var PILL_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
    'button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:pointer;touch-action:manipulation}',
    '.pill{display:flex;align-items:center;gap:6px;height:var(--hs,32px);max-width:var(--pw,132px);min-width:0;padding:0 10px 0 4px;border-radius:999px;background:rgba(128,128,128,.14);color:var(--cds-text-secondary,#6b7280);font:500 13px/1 var(--cds-font-sans,system-ui,-apple-system,Roboto,sans-serif)}',
    '.pill:active{background:rgba(128,128,128,.28)}',
    '.av{width:24px;height:24px;flex:none;border-radius:50%;background:var(--cds-text-secondary,#6b7280);color:var(--cds-surface-1,#fff);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600}',
    '.tx{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    ':host([data-c]) .pill{width:var(--hs,32px);padding:0 4px;justify-content:center}',
    ':host([data-c]) .tx{display:none}'
  ].join('\n');

  var PILL_HOST = 'all:initial;display:inline-flex;flex:none;align-items:center;margin:0 2px;';

  var pillHost, pillAv, pillTx, sheetHost, backdrop, sheet, listEl, addBtn, noteEl;
  var mode = '';
  var size = 0;
  var seen = Date.now();
  var floatCss = '';
  var delTimer = 0;
  var tries = 0;
  var lastTry = 0;
  var busy = false;
  var identOk = false;
  var wasLogin = false;
  var sentKey = '';
  var ticks = 0;

  function send(o) {
    try { bridge.postMessage(JSON.stringify(o)); } catch (e) {}
  }

  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function icon(name, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    if (cls) s.setAttribute('class', cls);
    ICONS[name].forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }

  function btn(cls, name, label) {
    var b = mk('button', cls);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    if (name) b.appendChild(icon(name));
    return b;
  }

  function css(root, text) {
    try {
      var s = new CSSStyleSheet();
      s.replaceSync(text);
      root.adoptedStyleSheets = [s];
    } catch (e) {
      root.appendChild(mk('style', '', text));
    }
  }

  function localPart(mail) {
    var i = (mail || '').indexOf('@');
    return i > 0 ? mail.slice(0, i) : '';
  }

  function activeAcct() {
    for (var i = 0; i < state.accounts.length; i++) {
      if (state.accounts[i].id === state.active) return state.accounts[i];
    }
    return null;
  }

  function nameOf(a) {
    return (a && (a.name || localPart(a.email))) || '';
  }

  function initial(text) {
    var m = /[0-9A-Za-z\u00c0-\uffff]/.exec(text || '');
    return m ? m[0].toUpperCase() : '?';
  }

  function onLogin() {
    return LOGIN.test(location.pathname);
  }

  //The account button shows everywhere except inside a chat
  function showHere() {
    return !CHAT.test(location.pathname);
  }

  function refreshVisibility() {
    if (!pillHost) return;
    var off = pillHost.style.getPropertyPriority('display') === 'important';
    var hide = !showHere() && mode !== 'sb';
    if (hide && !off) pillHost.style.setProperty('display', 'none', 'important');
    else if (!hide && off) pillHost.style.setProperty('display', 'inline-flex');
  }

  function watchRoute() {
    ['pushState', 'replaceState'].forEach(function (name) {
      var orig = history[name];
      if (typeof orig !== 'function') return;
      history[name] = function () {
        var r = orig.apply(this, arguments);
        refreshVisibility();
        return r;
      };
    });
    window.addEventListener('popstate', refreshVisibility);
  }

  function pillText() {
    if (onLogin()) return 'Sign in';
    return nameOf(activeAcct()) || 'Account';
  }

  function updatePill() {
    if (!pillTx) return;
    var t = pillText();
    if (pillTx.textContent !== t) {
      pillTx.textContent = t;
      pillAv.textContent = initial(t);
    }
  }

  function renderList() {
    listEl.textContent = '';
    state.accounts.forEach(function (a) {
      var on = a.id === state.active;
      var name = nameOf(a) || 'Not signed in';
      var row = mk('div', on ? 'row on' : 'row');
      var main = mk('button', 'main');
      main.type = 'button';
      main.appendChild(mk('span', 'av', nameOf(a) ? initial(name) : '?'));
      var txt = mk('span', 'txt');
      txt.appendChild(mk('span', 'nm', name));
      if (a.email && a.email !== name) txt.appendChild(mk('span', 'em', a.email));
      main.appendChild(txt);
      if (on) main.appendChild(icon('check', 'ck'));
      main.addEventListener('click', function () {
        closeSheet();
        if (!on) send({ t: 'switch', id: a.id });
      });
      row.appendChild(main);
      if (!on) {
        var del = btn('del', 'trash', 'Remove account');
        del.addEventListener('click', function () {
          if (del.classList.contains('arm')) {
            clearTimeout(delTimer);
            send({ t: 'remove', id: a.id });
            return;
          }
          del.classList.add('arm');
          del.textContent = 'Remove?';
          clearTimeout(delTimer);
          delTimer = setTimeout(renderList, 2500);
        });
        row.appendChild(del);
      }
      listEl.appendChild(row);
    });
    addBtn.disabled = !state.supported;
    noteEl.textContent = state.supported
      ? 'Each account keeps its own sign-in and data.'
      : 'Multiple accounts need Android System WebView 110 or newer.';
  }

  function openSheet() {
    send({ t: 'list' });
    renderList();
    backdrop.classList.add('on');
    sheet.classList.add('on');
  }

  function closeSheet() {
    clearTimeout(delTimer);
    backdrop.classList.remove('on');
    sheet.classList.remove('on');
  }

  bridge.onmessage = function (ev) {
    var d;
    try { d = JSON.parse(ev.data); } catch (e) { return; }
    if (!d || !Array.isArray(d.accounts)) return;
    state = d;
    updatePill();
    if (sheet && sheet.classList.contains('on')) renderList();
  };

  function fromJson(j) {
    if (!j || typeof j !== 'object') return null;
    var c = [j.account, j.current_account, j];
    for (var i = 0; i < c.length; i++) {
      var o = c[i];
      if (!o || typeof o !== 'object') continue;
      var name = o.full_name || o.display_name || '';
      var mail = o.email_address || '';
      if (typeof name === 'string' && typeof mail === 'string' && (name || mail)) return { name: name, email: mail };
    }
    return null;
  }

  function getJson(url) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    return fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) { clearTimeout(timer); return j; });
  }

  function domName() {
    var e = document.querySelector('.df-footer-name');
    return e ? (e.textContent || '').trim() : '';
  }

  function report(r) {
    var key = r.name + '\n' + r.email;
    identOk = true;
    if (key === sentKey) return;
    sentKey = key;
    send({ t: 'identity', name: r.name, email: r.email });
  }

  function detect() {
    busy = true;
    getJson('/api/account')
      .then(function (j) { return fromJson(j) || getJson('/api/bootstrap').then(fromJson); })
      .then(function (r) {
        var d = domName();
        if (d) {
          r = r || { name: '', email: '' };
          r.name = d;
        }
        if (r && (r.name || r.email)) report(r);
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }

  function maybeDetect() {
    var login = onLogin();
    if (wasLogin && !login) {
      tries = 0;
      lastTry = 0;
      identOk = false;
    }
    wasLogin = login;
    if (login || busy) return;
    var now = Date.now();
    var gap = identOk ? 300000 : Math.min(60000, 1500 + tries * 3000);
    if (now - lastTry < gap) return;
    lastTry = now;
    tries++;
    detect();
  }

  var SLOT_ID = 'dframe-header-actions-slot';
  var SLOT_SEL = '[id="' + SLOT_ID + '"],[data-header-place]';  //chat pages have no actions slot: their header has an empty box left of Files and Share

  function isSlot(e) {
    return !!e && (e.id === SLOT_ID || (!!e.hasAttribute && e.hasAttribute('data-header-place')));
  }
  var NAV_BOX = 'ftl-nav-dock';
  var NAV_SUB = 'ftl-nav-sub';
  var BOX_IN = 'all:initial;display:flex;flex:0 1 128px;align-items:center;gap:4px;min-width:80px;margin-right:-12px;overflow:hidden;contain:inline-size;';  //contain: the page row shrinks the box instead of running past the screen
  var BOX_SUB = 'all:initial;display:flex;flex:none;align-items:center;gap:4px;';
  var FLOAT_MS = 2500;  //how long without any header before the button floats over the page

  //A slot counts once it is drawn on screen, even at zero width: a new slot is empty until a button docks in it.
  //The page hides an empty slot (display:none or visibility:hidden) and shows it again once a button is in it, so only the row around it has to be on screen.
  function usable(e) {
    if (!e || !e.isConnected) return false;
    var r = null;
    var rs = e.getClientRects();
    if (rs.length) {
      r = rs[0];
    } else if (e.parentElement && (getComputedStyle(e).display === 'contents' || (isSlot(e) && !hasContent(e)))) {
      var pr = e.parentElement.getClientRects();
      if (pr.length) r = pr[0];
    }
    if (!r) return false;
    if (r.right < 0 || r.left > window.innerWidth || r.bottom < 0 || r.top > window.innerHeight) return false;
    if (isSlot(e) && !hasContent(e)) return !!e.parentElement && seeable(e.parentElement);
    return getComputedStyle(e).visibility !== 'hidden';
  }

  //True when something other than the two header buttons is in the slot
  function hasContent(e) {
    for (var c = e.firstElementChild; c; c = c.nextElementSibling) {
      if (c.id !== 'ftl-blocker-hdr' && c.id !== 'ftl-accounts-hdr') return true;
    }
    return !!e.textContent.trim();
  }

  //Goes where the element blocker button is, then stays where it is, then takes the topmost slot
  function findSlot() {
    var l = document.querySelectorAll(SLOT_SEL);
    var a = document.getElementById('ftl-blocker-hdr');
    var near = a && a.parentNode && isSlot(a.parentNode) ? a.parentNode : null;
    var cur = pillHost ? pillHost.parentNode : null;
    var hit = null;
    var keep = null;
    var best = null;
    var bestScore = 1e9;
    for (var i = 0; i < l.length; i++) {
      var e = l[i];
      if (!usable(e)) continue;
      if (e === near) hit = e;
      if (e === cur) keep = e;
      var r = e.getBoundingClientRect();
      var score = r.top + (r.width > 0 ? 0 : 100000) + (e.id === SLOT_ID ? 0 : 1000);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return hit || keep || best;
  }

  //Sign-in pages have no header slot: the nav row has Contact sales, Try Claude and the menu button instead
  function navGroup() {
    var nav = document.querySelector('[data-signin-nav] nav');
    if (!nav) return null;
    var t = nav.querySelector('[data-signin-mobile-toggle],[data-signin-try]');
    var g = t && t.parentElement ? t.parentElement.parentElement : null;
    return g && g !== nav && nav.contains(g) && usable(g) ? g : null;
  }

  function slotSize(slot) {
    var b = slot.querySelector('button');
    if (!b && slot.id !== SLOT_ID && slot.parentElement) b = slot.parentElement.querySelector('[data-action="files"],[data-action="share"]');
    var h = b ? b.getBoundingClientRect().height : slot.getBoundingClientRect().height;
    return Math.max(28, Math.min(40, Math.round(h || 32)));
  }

  function num(v) {
    return parseFloat(v) || 0;
  }

  //Space left in the sign-in nav row once the dock box is taken out of it
  function navRoom(group, box) {
    var row = group.parentElement;
    var logo = group.previousElementSibling;
    var own = box.parentNode === group ? box.getBoundingClientRect().width + num(getComputedStyle(group).columnGap) + num(box.style.marginRight) : 0;
    var others = group.getBoundingClientRect().width - own;
    var lead = logo ? logo.getBoundingClientRect().width + num(getComputedStyle(row).columnGap) : 0;
    return row.clientWidth - lead - others;
  }

  function dropEmpty(id) {
    var e = document.getElementById(id);
    if (e && !e.firstChild) e.remove();
  }

  function tidyNav() {
    dropEmpty(NAV_BOX);
    dropEmpty(NAV_SUB);
  }

  //Both header buttons share one box. It sits in the nav row left of Contact sales when there is room, else in a second row under the nav.
  function navDock(group, host) {
    var row = group.parentElement;
    var nav = group.closest('nav');
    var box = document.getElementById(NAV_BOX);
    if (!box || !box.isConnected) {
      box = document.createElement('div');
      box.id = NAV_BOX;
    }
    if (host.parentNode !== box) box.appendChild(host);
    var room = navRoom(group, box);
    var inline = box.parentNode === group ? room >= 92 : room >= 100;
    var v = inline ? 'in' : 'sub';
    if (inline) {
      if (box.parentNode !== group || group.firstElementChild !== box) group.insertBefore(box, group.firstChild);
      dropEmpty(NAV_SUB);
    } else {
      var sub = document.getElementById(NAV_SUB);
      if (!sub || !sub.isConnected) {
        sub = document.createElement('div');
        sub.id = NAV_SUB;
      }
      if (sub.parentNode !== nav) nav.appendChild(sub);
      var w = Math.round(row.getBoundingClientRect().width) + 'px';
      if (sub.getAttribute('data-w') !== w) {
        sub.setAttribute('data-w', w);
        sub.style.cssText = 'all:initial;display:flex;justify-content:flex-end;box-sizing:border-box;margin:0 auto;padding:0 0 6px;width:' + w + ';';
      }
      if (box.parentNode !== sub) sub.appendChild(box);
    }
    if (box.getAttribute('data-v') !== v) {
      box.setAttribute('data-v', v);
      box.style.cssText = inline ? BOX_IN : BOX_SUB;
    }
  }

  var SB_ID = 'ftl-sb-dock';
  var SB_BOX = 'all:initial;display:flex;flex:none;align-items:center;gap:4px;margin-left:auto;margin-right:10px;';

  //Top row of the phone sidebar (close button, logo). Null while the sidebar is closed or off screen.
  //A closed sidebar rests just off the left edge, so it only counts once part of it is on screen and drawn
  function seeable(e) {
    for (var n = e; n && n !== document.documentElement; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  }

  function sbRow() {
    var c = document.querySelector('[data-phone-sheet-close]');
    if (!c) return null;
    var h = c.closest('.df-phone-sheet-header');
    var row = h && h.firstElementChild ? h.firstElementChild : (c.parentElement && c.parentElement.parentElement);
    if (!row) return null;
    var r = row.getBoundingClientRect();
    if (r.width < 100 || r.height < 10 || r.right < 40 || r.left > window.innerWidth - 40) return null;
    return seeable(row) ? row : null;
  }

  function dockSb(row) {
    var box = document.getElementById(SB_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = SB_ID;
      box.style.cssText = SB_BOX;
    }
    if (box.parentNode !== row) row.appendChild(box);
    var anchor = document.getElementById('ftl-blocker-hdr');  //the element blocker button stays first
    var after = anchor && anchor.parentNode === box;
    if (pillHost.parentNode !== box || (after && pillHost.previousSibling !== anchor)) {
      box.insertBefore(pillHost, after ? anchor.nextSibling : box.firstChild);
    }
    if (mode !== 'sb') {
      mode = 'sb';
      size = 32;
      pillHost.style.cssText = PILL_HOST + '--hs:32px;';
    }
    compact(false);
    tidyNav();
    refreshVisibility();
  }

  function dock(slot) {
    var anchor = document.getElementById('ftl-blocker-hdr');  //the element blocker button stays first
    var after = anchor && anchor.parentNode === slot;
    if (pillHost.parentNode !== slot || (after && pillHost.previousSibling !== anchor)) {
      slot.insertBefore(pillHost, after ? anchor.nextSibling : slot.firstChild);
    }
    var s = slotSize(slot);
    if (mode !== 'dock' || size !== s) {
      mode = 'dock';
      size = s;
      pillHost.style.cssText = PILL_HOST + '--hs:' + s + 'px;';
    }
    compact(false);
    tidyNav();
    refreshVisibility();
  }

  function dockNav(group) {
    navDock(group, pillHost);
    if (mode !== 'nav') {
      mode = 'nav';
      size = 32;
      pillHost.style.cssText = PILL_HOST + '--hs:32px;flex:0 1 auto;min-width:0;order:1;';
    }
    compact(false);
    refreshVisibility();
  }

  var FLOAT_TOP = 6;
  var FLOAT_ROW2 = 56;
  var FLOAT_GAP = 6;

  function tappable(el) {
    for (var n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      var t = n.tagName;
      if (t === 'BUTTON' || t === 'A' || t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA') return n;
      var role = n.getAttribute ? n.getAttribute('role') : '';
      if (role === 'button' || role === 'link' || role === 'tab' || role === 'menuitem' || role === 'switch' || role === 'checkbox') return n;
    }
    return null;
  }

  //Page buttons in the top row, found by position so an open sheet or menu covering the page cannot hide them (the incognito ghost sits at the right end)
  function clearPageButtons(edge, need) {
    var els = document.querySelectorAll('header a, header button, [role="toolbar"] a, [role="toolbar"] button');
    for (var guard = 0; guard < 8; guard++) {
      var moved = false;
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || r.top > 72 || r.bottom < 0) continue;
        if (r.right > edge - need && r.left < edge && r.left > 0) {
          edge = r.left - FLOAT_GAP;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return edge;
  }

  //A menu or sheet is open: the page header is covered, so the buttons stay put instead of floating over it
  function overlayOpen() {
    return !!document.querySelector('[data-presentation="sheet"],[role="menu"]');
  }

  //x of the right end of the free space in the top row, left of the page's buttons. Our own buttons are looked through.
  function freeEdge(need) {
    var mine = [pillHost, document.getElementById('ftl-blocker-hdr')];
    mine.forEach(function (m) { if (m) m.style.setProperty('pointer-events', 'none', 'important'); });
    var edge = window.innerWidth - 8;
    try {
      for (var guard = 0; guard < 8; guard++) {
        var hit = null;
        for (var x = edge; x > edge - need && x > 0 && !hit; x -= 6) hit = tappable(document.elementFromPoint(x, 24));
        if (!hit) break;
        var left = hit.getBoundingClientRect().left;
        if (!(left < edge)) break;
        edge = left - FLOAT_GAP;
      }
      edge = clearPageButtons(edge, need);
    } catch (e) {
    } finally {
      mine.forEach(function (m) { if (m) m.style.removeProperty('pointer-events'); });
    }
    return edge;
  }

  //Floats left of the element blocker button when that one floats too, else left of the page's own buttons
  function floating() {
    if (pillHost.parentNode !== document.documentElement) document.documentElement.appendChild(pillHost);
    var b = document.getElementById('ftl-blocker-hdr');
    var top;
    var right;
    if (b && b.parentNode === document.documentElement) {
      var br = b.getBoundingClientRect();
      top = Math.round(br.top);
      right = Math.max(8, Math.round(window.innerWidth - br.left + FLOAT_GAP));
    } else {
      var edge = freeEdge(140);
      var row2 = edge - 140 < 56;
      top = row2 ? FLOAT_ROW2 : FLOAT_TOP;
      right = row2 ? 8 : Math.max(8, Math.round(window.innerWidth - edge));
    }
    var css = PILL_HOST + 'position:fixed;top:' + top + 'px;right:' + right + 'px;z-index:2147483646;--hs:40px;';
    if (mode !== 'float' || floatCss !== css) {
      mode = 'float';
      size = 0;
      floatCss = css;
      pillHost.style.cssText = css;
    }
    compact(false);
    refreshVisibility();
  }

  //A full-screen sheet with its own header (Settings) covers the page header. Both buttons then sit in the sheet's header, left of its close button.
  //Claude draws it as [data-cds-mobile-sheet] / role=dialog with a .cds-band header and a .cds-btn-back close button. How to find it again: open Settings, pick the X with the blocker and read its classes.
  var SHEET_SEL = '[data-cds-mobile-sheet],[role="dialog"]';

  function sheetBand() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var sheet = null;
    var l = document.querySelectorAll(SHEET_SEL);
    for (var i = 0; i < l.length && !sheet; i++) {
      var r = l[i].getBoundingClientRect();
      if (r.width < vw * 0.6 || r.height < vh * 0.4 || r.top > 160 || r.bottom < vh * 0.5) continue;
      if (l[i].querySelector('[data-phone-sheet-close]') || !seeable(l[i])) continue;  //the phone sidebar has its own docking
      sheet = l[i];
    }
    if (!sheet) return null;
    var top = Math.max(0, sheet.getBoundingClientRect().top);
    var zone = top + 80;
    var close = null;
    var bs = sheet.querySelectorAll('.cds-btn-back,button,[role="button"],a[href]');
    for (var j = 0; j < bs.length; j++) {
      var b = bs[j].getBoundingClientRect();
      if (b.width < 16 || b.height < 16 || b.width > 96 || b.top < top - 4 || b.bottom > zone || b.left < vw * 0.5) continue;
      if (!close || b.right > close.right) close = b;
    }
    //Right end of the title, so the pill can shrink to what is left of the row
    var title = 0;
    var w = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
    var n;
    for (var steps = 0; steps < 120 && (n = w.nextNode()); steps++) {
      if (!n.nodeValue.trim() || !n.parentElement || n.parentElement.closest('button,[role="button"],a')) continue;
      var rg = document.createRange();
      rg.selectNodeContents(n);
      var tr = rg.getBoundingClientRect();
      if (tr.width < 1 || tr.top < top - 4 || tr.bottom > zone) continue;
      title = Math.max(title, tr.right);
    }
    return { cy: close ? close.top + close.height / 2 : top + 28, edge: close ? close.left - 6 : vw - 12, title: title };
  }

  function compact(on) {
    if (!pillHost || pillHost.hasAttribute('data-c') === on) return;
    if (on) pillHost.setAttribute('data-c', '');
    else pillHost.removeAttribute('data-c');
  }

  //Left of the element blocker button (32px and a 4px gap). The pill gives up its name before it runs into the title.
  function floatSheet(b) {
    if (pillHost.parentNode !== document.documentElement) document.documentElement.appendChild(pillHost);
    var avail = b.edge - 36 - b.title - 8;
    var narrow = avail < 72;
    var pw = narrow ? 32 : Math.min(132, Math.round(avail));
    var css = PILL_HOST + 'position:fixed;top:' + Math.round(b.cy - 16) + 'px;right:' + Math.max(8, Math.round(window.innerWidth - b.edge + 36)) + 'px;z-index:2147483646;--hs:32px;--pw:' + pw + 'px;';
    if (mode !== 'sheet' || floatCss !== css) {
      mode = 'sheet';
      size = 0;
      floatCss = css;
      pillHost.style.cssText = css;
    }
    compact(narrow);
    refreshVisibility();
  }

  //The page's dialogs read anything outside them as an outside tap, a focus escape or a scroll to block. Our own UI keeps these events to itself.
  function isolate(el) {
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'wheel', 'focusin', 'focusout', 'click'].forEach(function (t) {
      el.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true });
    });
  }

  //Header slot first, then the sign-in nav. Returns false when the page has neither yet.
  function place() {
    var band = sheetBand();
    if (band) {
      seen = Date.now();
      floatSheet(band);
      return true;
    }
    var row = sbRow();
    if (row) {
      seen = Date.now();
      dockSb(row);
      return true;
    }
    var slot = findSlot();
    if (slot) {
      seen = Date.now();
      dock(slot);
      return true;
    }
    var g = navGroup();
    if (g) {
      seen = Date.now();
      dockNav(g);
      return true;
    }
    return false;
  }

  //Cheap check on every DOM change: is the button still where it was put
  function inPlace() {
    var p = pillHost.parentNode;
    if (!p || !p.isConnected) return false;
    if (mode === 'sb') return p.id === SB_ID && (!document.getElementById('ftl-blocker-hdr') || document.getElementById('ftl-blocker-hdr').parentNode !== p || pillHost.previousSibling === document.getElementById('ftl-blocker-hdr'));
    if (mode === 'dock') {
      var anchor = document.getElementById('ftl-blocker-hdr');
      var after = anchor && anchor.parentNode === p;
      return isSlot(p) && (!after || pillHost.previousSibling === anchor);
    }
    if (mode === 'nav') return p.id === NAV_BOX && !!p.parentNode && (p.parentNode.id === NAV_SUB || p.parentNode.firstElementChild === p);
    return false;
  }

  //The slot or nav the button sits in is still on screen. Checked every tick, the full search only when it is not
  function stillShown() {
    var p = pillHost.parentNode;
    if (mode === 'dock') return usable(p);
    if (mode === 'nav') return usable(p.parentNode);
    return false;
  }

  function sync() {
    if (document.hidden || !pillHost) return;
    ticks++;
    if (sheetHost && !sheetHost.isConnected && document.documentElement) document.documentElement.appendChild(sheetHost);
    if (mode !== 'nav' && mode !== 'sb' && mode !== 'sheet' && !sheetBand() && !sbRow() && inPlace() && stillShown() && ticks % 10) {
      seen = Date.now();
    } else if (!place()) {
      if (overlayOpen()) seen = Date.now();
      else if (Date.now() - seen > FLOAT_MS) floating();
    }
    updatePill();
    refreshVisibility();
    maybeDetect();
  }

  //Docks in the same frame the page draws its header, so the button is there with the header and not up to half a second later
  var fastQueued = false;
  function fastDock() {
    if (!pillHost) return;
    refreshVisibility();
    if (fastQueued || mode === 'sheet' || inPlace()) return;
    fastQueued = true;
    requestAnimationFrame(function () {
      fastQueued = false;
      place();
    });
  }

  function build() {
    pillHost = document.createElement('div');
    pillHost.id = 'ftl-accounts-hdr';
    pillHost.style.cssText = PILL_HOST + '--hs:32px;';
    var ps = pillHost.attachShadow({ mode: 'closed' });
    css(ps, PILL_CSS);
    var pill = mk('button', 'pill');
    pill.type = 'button';
    pill.setAttribute('aria-label', 'Switch account');
    pillAv = mk('span', 'av', '?');
    pillTx = mk('span', 'tx', 'Account');
    pill.appendChild(pillAv);
    pill.appendChild(pillTx);
    pill.addEventListener('click', openSheet);
    ps.appendChild(pill);

    sheetHost = document.createElement('div');
    sheetHost.id = 'ftl-accounts-host';
    sheetHost.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;';
    var ss = sheetHost.attachShadow({ mode: 'closed' });
    css(ss, SHEET_CSS);
    backdrop = mk('div', 'backdrop');
    backdrop.addEventListener('click', closeSheet);
    sheet = mk('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Accounts');
    sheet.appendChild(mk('div', 'handle'));
    var head = mk('div', 'head');
    head.appendChild(mk('div', 'title', 'Accounts'));
    var close = btn('x', 'x', 'Close');
    close.addEventListener('click', closeSheet);
    head.appendChild(close);
    sheet.appendChild(head);
    listEl = mk('div', 'list');
    sheet.appendChild(listEl);
    var foot = mk('div', 'foot');
    addBtn = mk('button', 'add');
    addBtn.type = 'button';
    addBtn.appendChild(icon('plus'));
    addBtn.appendChild(document.createTextNode('Add account'));
    addBtn.addEventListener('click', function () {
      if (addBtn.disabled) return;
      closeSheet();
      send({ t: 'add' });
    });
    noteEl = mk('div', 'note');
    foot.appendChild(addBtn);
    foot.appendChild(noteEl);
    sheet.appendChild(foot);
    ss.appendChild(backdrop);
    ss.appendChild(sheet);
    document.documentElement.appendChild(sheetHost);
    isolate(pillHost);
    isolate(sheetHost);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sheet.classList.contains('on')) closeSheet();
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !identOk) lastTry = 0;
    });
    renderList();
    send({ t: 'list' });
    (window.__clBackHooks = window.__clBackHooks || []).push(function () {
      if (!sheet.classList.contains('on')) return false;
      closeSheet();
      return true;
    });
    try { new MutationObserver(fastDock).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    setInterval(sync, 500);
    //Opening or closing the sidebar: move the button while it slides, not on the next tick
    var burstT = [];
    var burst = function () {
      burstT.forEach(clearTimeout);
      burstT = [0, 70, 160, 280, 420].map(function (ms) {
        return setTimeout(function () { try { place(); } catch (e) {} }, ms);
      });
    };
    document.addEventListener('click', burst, true);
    document.addEventListener('touchend', burst, true);
    sync();
  }

  watchRoute();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
