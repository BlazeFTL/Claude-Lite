(function () {
  if (window.__claudeLiteTheme || !window.claudeLiteTheme) return;
  window.__claudeLiteTheme = true;
  var last = "";
  function bg(el) {
    try {
      var c = getComputedStyle(el).backgroundColor;
      return c && c !== "transparent" && c !== "rgba(0, 0, 0, 0)" ? c : "";
    } catch (e) {
      return "";
    }
  }
  function send() {
    var c = (document.body && bg(document.body)) || bg(document.documentElement);
    if (c && c !== last) {
      last = c;
      try { window.claudeLiteTheme.postMessage(c); } catch (e) {}
    }
  }
  function changed() {
    send();
    setTimeout(send, 400);
  }
  function start() {
    send();
    var o = { attributes: true, attributeFilter: ["class", "style", "data-mode", "data-theme"] };
    try { new MutationObserver(changed).observe(document.documentElement, o); } catch (e) {}
    try { new MutationObserver(changed).observe(document.body, o); } catch (e) {}
    try {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", changed);
    } catch (e) {}
    document.addEventListener("visibilitychange", send);
    setTimeout(send, 800);
    setTimeout(send, 2500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
