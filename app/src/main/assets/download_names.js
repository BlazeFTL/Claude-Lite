(function () {
  if (window.top !== window || window.__clDlNames) return;
  var names = window.__clDlNames = {};

  function note(a) {
    try {
      var name = a.download;
      var href = a.href;
      if (name && href && href.indexOf('blob:') === 0) names[href] = name;
    } catch (e) {}
  }

  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    note(this);
    return click.apply(this, arguments);
  };

  var dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (e) {
    if (e && e.type === 'click' && this instanceof HTMLAnchorElement) note(this);
    return dispatch.apply(this, arguments);
  };

  document.addEventListener('click', function (e) {
    var t = e.target;
    var a = t && t.closest ? t.closest('a[download]') : null;
    if (a) note(a);
  }, true);
})();
