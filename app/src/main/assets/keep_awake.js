(function () {
  if (window.top !== window || window.__clAwake || !window.claudeLiteAwake) return;
  window.__clAwake = true;

  var STOP = '[aria-label="Stop response"],[data-testid="stop-button"],button[aria-label^="Stop" i]';
  var HOLD_MS = 2500;   //a reply pauses between tool calls, so wait before letting the screen sleep
  var BEAT_MS = 60000;  //the app drops the hold when this stops arriving
  var on = false;
  var offTimer = 0;
  var beat = 0;
  var queued = false;

  function post(v) {
    try { window.claudeLiteAwake.postMessage(v); } catch (e) {}
  }

  function shown(e) {
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function streaming() {
    var l = document.querySelectorAll(STOP);
    for (var i = 0; i < l.length; i++) {
      if (shown(l[i])) return true;
    }
    return false;
  }

  function set(v) {
    if (v) {
      clearTimeout(offTimer);
      offTimer = 0;
      if (!on) {
        on = true;
        post('1');
        beat = setInterval(function () { post('1'); }, BEAT_MS);
      }
    } else if (on && !offTimer) {
      offTimer = setTimeout(function () {
        offTimer = 0;
        on = false;
        clearInterval(beat);
        post('0');
      }, HOLD_MS);
    }
  }

  function check() {
    queued = false;
    set(streaming());
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(check);
  }

  function start() {
    try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-testid', 'disabled'] }); } catch (e) {}
    window.addEventListener('pagehide', function () { if (on) { on = false; clearInterval(beat); post('0'); } });
    check();
  }

  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
