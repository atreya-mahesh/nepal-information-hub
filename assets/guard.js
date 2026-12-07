/* Nepal Information Hub: keeps the browser's developer tools closed on the dashboard.
   Blocks the right-click menu (except in text boxes), the developer-tools / view-source / save shortcuts, and, if the
   tools are opened anyway, covers the page until they are closed. It stops casual copying, not a determined expert:
   the data the website sends is also protected on the server (middleware.js: same-site requests only, no scrapers).
   Turned off once the administrator has signed in (nihGuardOff, called by app.js). */
(function () {
  'use strict';
  /* the admin computer (localhost) keeps the developer tools, so problems there can be looked into */
  var on = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && location.protocol !== 'file:', shown = false, cover = null, timer = null;
  var isText = function (el) { return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); };
  document.addEventListener('contextmenu', function (e) { if (on && !isText(e.target)) e.preventDefault(); }, true);
  document.addEventListener('keydown', function (e) {
    if (!on) return;
    var k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (k === 'f12' || (mod && e.shiftKey && 'ijck'.indexOf(k) >= 0) || (e.metaKey && e.altKey && 'ijcu'.indexOf(k) >= 0) || (mod && !e.shiftKey && (k === 'u' || k === 's'))) {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);
  function show(v) {
    if (v === shown) return; shown = v;
    if (!cover) {
      cover = document.createElement('div');
      cover.setAttribute('role', 'alertdialog');
      cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:none;align-items:center;justify-content:center;background:#0f172a;color:#fff;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px';
      cover.innerHTML = '<div><div style="font-size:42px">🔒</div><h2 style="margin:8px 0">Developer tools are not allowed on this dashboard</h2><p style="opacity:.8">Close the developer tools to continue.<br>विकासकर्ता उपकरण (Developer tools) बन्द गर्नुहोस्।</p></div>';
      (document.body || document.documentElement).appendChild(cover);
    }
    cover.style.display = v ? 'flex' : 'none';
    var app = document.querySelector('.wrap, main, #app'); if (app) app.style.visibility = v ? 'hidden' : '';
  }
  /* an open developer-tools window stops at a debugger statement; a closed one does not */
  function check() {
    if (!on) return;
    var t = performance.now();
    (function () {}).constructor('debugger')();
    show(performance.now() - t > 120);
  }
  if (on) timer = setInterval(check, 1000);
  window.nihGuardOff = function () { on = false; clearInterval(timer); show(false); };
})();
