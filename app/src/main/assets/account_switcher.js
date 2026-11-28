(function () {
  if (window.top !== window || window.__clAccounts || !window.claudeLiteAccounts) return;
  window.__clAccounts = true;

  var bridge = window.claudeLiteAccounts;
  var NS = 'http://www.w3.org/2000/svg';
  var LOGIN = /^\/(login|logout|magic-link|sso-callback|oauth|onboarding|setup-)/i;
  var HOME = /^\/(new\/?)?$/i;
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
    '.pill{display:flex;align-items:center;gap:6px;height:var(--hs,32px);max-width:132px;padding:0 10px 0 4px;border-radius:999px;background:rgba(128,128,128,.14);color:var(--cds-text-secondary,#6b7280);font:500 13px/1 var(--cds-font-sans,system-ui,-apple-system,Roboto,sans-serif)}',
    '.pill:active{background:rgba(128,128,128,.28)}',
    '.av{width:24px;height:24px;flex:none;border-radius:50%;background:var(--cds-text-secondary,#6b7280);color:var(--cds-surface-1,#fff);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600}',
    '.tx{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  ].join('\n');

  var PILL_HOST = 'all:initial;display:inline-flex;flex:none;align-items:center;margin:0 2px;';

  var pillHost, pillAv, pillTx, sheetHost, backdrop, sheet, listEl, addBtn, noteEl;
  var mode = '';
  var size = 0;
  var seen = Date.now();
  var delTimer = 0;
  var tries = 0;
  var lastTry = 0;
  var busy = false;
  var identOk = false;
  var wasLogin = false;
  var sentKey = '';
  var slotEl = null;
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

  //The account button only belongs on the home screen (and the sign-in pages), not inside a chat
  function showHere() {
    return HOME.test(location.pathname) || onLogin();
  }

  function refreshVisibility() {
    if (!pillHost) return;
    var off = pillHost.style.getPropertyPriority('display') === 'important';
    var hide = !showHere();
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

  function findSlot() {
    var l = document.querySelectorAll('[id="dframe-header-actions-slot"]');
    for (var i = 0; i < l.length; i++) {
      var r = l[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return l[i];
    }
    return null;
  }

  function slotSize(slot) {
    var b = slot.querySelector('button');
    var h = b ? b.getBoundingClientRect().height : slot.getBoundingClientRect().height;
    return Math.max(28, Math.min(40, Math.round(h || 32)));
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
    refreshVisibility();
  }

  function floating() {
    if (pillHost.parentNode !== document.documentElement) document.documentElement.appendChild(pillHost);
    if (mode !== 'float') {
      mode = 'float';
      size = 0;
      pillHost.style.cssText = PILL_HOST + 'position:fixed;top:8px;right:56px;z-index:2147483646;--hs:40px;';
    }
    refreshVisibility();
  }

  function placed(slot) {
    var anchor = document.getElementById('ftl-blocker-hdr');
    var after = anchor && anchor.parentNode === slot;
    return pillHost.parentNode === slot && (!after || pillHost.previousSibling === anchor);
  }

  //Layout reads only happen when the button was lost or every few seconds, so the timer stays cheap
  function sync() {
    if (document.hidden || !pillHost) return;
    ticks++;
    if (sheetHost && !sheetHost.isConnected && document.documentElement) document.documentElement.appendChild(sheetHost);
    if (!(slotEl && slotEl.isConnected && placed(slotEl) && ticks % 10)) {
      if (!slotEl || !slotEl.isConnected || ticks % 10 === 0) slotEl = findSlot();
      if (slotEl) {
        seen = Date.now();
        dock(slotEl);
      } else if (Date.now() - seen > 6000) {
        floating();
      }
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
    if (fastQueued) return;
    var p = pillHost.parentNode;
    if (mode === 'dock' && p && p.isConnected && p.id === 'dframe-header-actions-slot' && placed(p)) return;
    fastQueued = true;
    requestAnimationFrame(function () {
      fastQueued = false;
      var s = findSlot();
      if (s) {
        slotEl = s;
        seen = Date.now();
        dock(s);
      }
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
    sync();
  }

  watchRoute();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
