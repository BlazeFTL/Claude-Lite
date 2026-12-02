(function () {
  if (window.top !== window || window.__clNative || !window.claudeLiteHaptic) return;
  window.__clNative = true;

  //No grey flash on tap, no text selection or callout on buttons and menus, no bounce chaining out of the page
  var CSS = 'html,body{overscroll-behavior:none}' +
    'a,button,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox]{-webkit-tap-highlight-color:transparent}' +
    'button,[role=button],[role=tab],[role=menuitem],nav,header,summary{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}';

  function addCss() {
    try {
      var s = document.createElement('style');
      s.textContent = CSS;
      (document.head || document.documentElement).appendChild(s);
    } catch (e) {}
  }

  var TAP = 'button,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],nav a[href],aside a[href],header a[href]';
  var last = 0;

  //A light tick when a button is tapped, not when a scroll starts on top of one
  document.addEventListener('click', function (e) {
    if (!e.isTrusted || (e.pointerType && e.pointerType !== 'touch')) return;
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest(TAP);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    var now = Date.now();
    if (now - last < 80) return;
    last = now;
    try { window.claudeLiteHaptic.postMessage('1'); } catch (x) {}
  }, true);

  if (document.documentElement) addCss();
  else document.addEventListener('DOMContentLoaded', addCss);
})();
