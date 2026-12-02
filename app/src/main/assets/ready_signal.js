(function () {
  if (window.top !== window || window.__clReady || !window.claudeLiteReady) return;
  window.__clReady = true;

  var SLOT = 'dframe-header-actions-slot';
  var LOGIN = /^\/(login|logout|magic-link|sso-callback|oauth|onboarding|setup-)/i;
  var COMPOSER = /^\/($|new|chat\/|project\/)/i;
  var shell = false;
  var sent = false;
  var armed = false;
  var queued = false;
  var timer = 0;

  function shown(e) {
    if (!e) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  //The page hides an empty slot until a button is in it, so an empty slot in a drawn row counts as the header being there
  function slotShown() {
    var l = document.querySelectorAll('[id="' + SLOT + '"]');
    for (var i = 0; i < l.length; i++) {
      if (shown(l[i])) return true;
      if (!l[i].firstElementChild && shown(l[i].parentElement)) return true;
    }
    return false;
  }

  //The real prompt box, not the static placeholder the page ships before it has started
  function editorShown() {
    var l = document.querySelectorAll('[data-testid="chat-input"],[contenteditable="true"],textarea');
    for (var i = 0; i < l.length; i++) {
      var e = l[i];
      if (e.id === 'static-composer-input' || (e.closest && e.closest('#static-composer-input'))) continue;
      if (shown(e)) return true;
    }
    return false;
  }

  //The page ships a static prompt box and greeting before it has started, so it can be shown and used early
  function staticShown() {
    return shown(document.getElementById('static-composer-input'));
  }

  function shellReady() {
    if (!COMPOSER.test(location.pathname)) return slotShown();
    return staticShown() || slotShown();
  }

  function ready() {
    if (LOGIN.test(location.pathname)) return true;
    if (!slotShown()) return false;
    return COMPOSER.test(location.pathname) ? editorShown() : true;
  }

  function send() {
    if (sent) return;
    sent = true;
    clearInterval(timer);
    try { window.claudeLiteReady.postMessage('1'); } catch (e) {}
  }

  function sendShell() {
    if (shell || sent) return;
    shell = true;
    try { window.claudeLiteReady.postMessage('2'); } catch (e) {}
  }

  function check() {
    queued = false;
    if (!shell && !sent && shellReady()) sendShell();
    if (sent || armed || !ready()) return;
    armed = true;
    //Let the header buttons dock and the frame paint, then reveal
    requestAnimationFrame(function () { requestAnimationFrame(send); });
    setTimeout(send, 250);
  }

  function schedule() {
    if (queued || sent) return;
    queued = true;
    requestAnimationFrame(check);
  }

  function start() {
    try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    timer = setInterval(check, 150);
    check();
  }

  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
