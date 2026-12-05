/* v3.74: the live quiz lives inside the dashboard (/live), like every other page.
 * Framed by our own app → "embed" mode (no own header/footer; links open in the
 * app window). Opened on its own on our domain → go to /live in the app.
 * ?standalone keeps the old full page; other hosts are left alone. */
(function () {
  var framed = false;
  try { framed = window.top !== window.self && window.top.location.hostname === location.hostname; } catch (e) {}
  if (framed) {
    document.documentElement.classList.add('embed');
    document.addEventListener('DOMContentLoaded', function () {
      Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (a) { if (!a.hasAttribute('download')) a.target = '_top'; });
    });
  } else if (/^(aushadhi\.cprecnepal\.org\.np|localhost|127\.0\.0\.1)$/.test(location.hostname) && !/[?&]standalone\b/.test(location.search)) {
    var j = /[?&]join=([A-Za-z0-9]{6})\b/.exec(location.search);   // v3.79: keep a share link's room code
    location.replace('/live' + (j ? '?join=' + j[1].toUpperCase() : '') + location.hash);
  }
})();
