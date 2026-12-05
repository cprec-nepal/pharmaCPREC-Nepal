/* v3.73: clean addresses — /live-quiz, /privacy, /terms instead of …html.
 * GitHub Pages serves both; this only tidies the address bar (no reload),
 * and only on our own domain (other hosts need the file name). */
(function () {
  if (!/^(aushadhi\.cprecnepal\.org\.np|localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  var p = location.pathname, c = p.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  if (c !== p) try { history.replaceState(history.state, '', c + location.search + location.hash); } catch (e) {}
})();
