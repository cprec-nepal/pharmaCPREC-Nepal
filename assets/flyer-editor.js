/**
 * flyer-editor.js — admin "Flyer editor" for Aushadhi Live Quiz rooms (v3.91).
 *
 * Everything is drawn in the browser on a <canvas>: brand plate, copy, room code
 * and a QR that is generated locally with the vendored qrcode-generator (the same
 * library Settings › Authenticator app already uses — the room code never leaves
 * the page). No third-party scripts, so the page CSP (script-src 'self') holds.
 *
 * Exports: PNG (post-ready), layered SVG (import into Canva: text stays editable),
 * design JSON, and — when the owner has configured a Canva integration — a
 * "Send to Canva" button that uploads the PNG to the admin's Canva library and
 * opens the resulting design. That last call goes through /canva/design in the
 * Worker, because Canva's API refuses browser clients.
 *
 * Mounted by index.html: FlyerEditor.mount(el) inside the admin panel.
 * Identity for the Canva call comes from FlyerEditor.setIdentity({email, token}).
 */
(function () {
  'use strict';

  var LOGO = '/assets/logo-1024.png';
  var QR_SOURCES = ['/vendor/qrcode.min.js', 'https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/vendor/qrcode.min.js'];
  var SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var MONO = '"DejaVu Sans Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  var PALETTE = {
    amber:  { a: '#f59e0b', b: '#b45309', mint: '#a7f3d0' },
    lime:   { a: '#a3e635', b: '#4d7c0f', mint: '#bbf7d0' },
    sky:    { a: '#38bdf8', b: '#0369a1', mint: '#bae6fd' },
    rose:   { a: '#fb7185', b: '#9f1239', mint: '#fecdd3' },
    white:  { a: '#ffffff', b: '#e2e8f0', mint: '#d1fae5' }
  };
  var SIZES = {
    feed:   { w: 1080, h: 1350, label: 'Instagram / Facebook post (4:5)' },
    story:  { w: 1080, h: 1920, label: 'Story / Status (9:16)' },
    square: { w: 1080, h: 1080, label: 'Square (1:1)' },
    a4:     { w: 2480, h: 3508, label: 'A4 poster print (300 dpi)' }
  };
  var KEY = 'alh-flyer-draft-v1';

  var state = {
    size: 'feed', accent: 'amber', qr: true, pill: true, logo: true, motifs: true,
    kicker: 'CPREC NEPAL · Aushadhi License Hub',
    line1: 'MODEL SET 1',
    line2: 'LIVE QUIZ',
    support: 'Live buzzer round · Nepal Pharmacy Council exam pattern',
    support2: '150 verified MCQs · 7 pharmacy domains',
    chips: 'Live leaderboard, Instant explanations, Answers lock at time-up',
    code: '',
    when: '',
    host: 'aushadhi.cprecnepal.org.np',
    steps: '1 Open the link · 2 Enter the code · 3 Answer before the timer ends',
    footer: 'Join with your Aushadhi License Hub account'
  };
  var identity = { email: '', token: '' };
  var canva = { enabled: false, connected: false, probed: false, checking: false };
  var els = {}, canvas = null, measure = null, logoImg = null, scene = null, dirty = false;

  // ── small utils ────────────────────────────────────────────────────────
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function joinUrl() {
    var host = (state.host || 'aushadhi.cprecnepal.org.np').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    var code = (state.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    return 'https://' + host + '/live' + (code ? '?join=' + code : '');
  }
  function on(el, ev, fn) { el.addEventListener(ev, fn); }
  function mk(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function qrLib() {
    if (window.qrcode) return Promise.resolve();
    var i = 0;
    // A <script> that neither loads nor errors (stalled connection) must not stop the first
    // paint forever, so each attempt is given a deadline and then treated as failed.
    var attempt = function (src) {
      return new Promise(function (res) {
        var done = false, t = setTimeout(function () { if (!done) { done = true; res(false); } }, 4000);
        loadScript(src).then(function () { if (!done) { done = true; clearTimeout(t); res(true); } },
                             function () { if (!done) { done = true; clearTimeout(t); res(false); } });
      });
    };
    return new Promise(function (res, rej) {
      (function next() {
        if (window.qrcode) return res();
        if (i >= QR_SOURCES.length) return rej(new Error('QR generator unavailable'));
        attempt(QR_SOURCES[i++]).then(function () { next(); });
      })();
    });
  }
  function modulesFor(text) {
    var qr = window.qrcode(0, 'M');            // auto version, ECC M
    qr.addData(text); qr.make();
    var n = qr.getModuleCount(), rows = [];
    for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(qr.isDark(r, c) ? 1 : 0); rows.push(row); }
    return rows;
  }

  // ── measuring / text helpers ───────────────────────────────────────────
  function tw(s, px, weight, mono, ls) {
    measure.font = (weight || 400) + ' ' + px + 'px ' + (mono ? MONO : SANS);
    var w = measure.measureText(s).width;
    // Mono advances are 0.55 em (Consolas) to 0.602 em (DejaVu Sans Mono, Menlo, ui-monospace).
    // Trust the browser measurement but never go below the widest common face, so the join URL
    // cannot slide under the QR panel on a machine we cannot measure here.
    if (mono) w = Math.max(w, s.length * px * 0.62);
    return w + (ls || 0) * px * Math.max(0, s.length - 1);
  }
  function fit(s, px, maxw, weight, mono, ls) {
    while (px > 12 && tw(s, px, weight, mono, ls) > maxw) px -= 1;
    return px;
  }
  function wrap(s, px, maxw, weight, mono) {
    var words = String(s).split(/\s+/), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var t = cur ? cur + ' ' + words[i] : words[i];
      if (tw(t, px, weight, mono, 0) > maxw && cur) { lines.push(cur); cur = words[i]; }
      else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // ── the layout: one pass produces primitives for canvas AND svg ────────
  function layout() {
    var S = SIZES[state.size], W = S.w, H = S.h;
    var P = PALETTE[state.accent] || PALETTE.amber;
    var s = W / 1080;
    // type scale: width ratio (s) already handles resolution; k adjusts the type
    // to the aspect, so a 1:1 square does not push the join card off the canvas.
    var k = (state.size === 'story' ? 1.1 : 1) * Math.min(1.15, Math.max(0.72, H / (W * 1.25)));
    var out = [], m = Math.round(64 * s), y = Math.round(58 * s);
    var code = (state.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

    out.push({ t: 'grad', a: '#03302a', b: '#047857', c: '#079b73' });
    if (state.motifs) {
      out.push({ t: 'glow', x: W * 0.16, y: H * 0.09, r: W * 0.42, c: '#0fae82', a: 0.34 });
      out.push({ t: 'scrim', h: H * 0.62, c: '#02281f', a: 0.62 });
      out.push({ t: 'hex', x: W * 0.72, y: H * 0.34, r: 46 * s, a: 0.16, c: '#d7ffef' });
      out.push({ t: 'hex', x: W * 0.05, y: H * 0.62, r: 40 * s, a: 0.14, c: '#c9f7e6' });
      out.push({ t: 'arc', cx: W * 1.02, cy: H * 0.40, r: W * 0.44, a: 0.55, c: P.a, sw: 3 * s });
      out.push({ t: 'arc', cx: W * -0.03, cy: H * 0.80, r: W * 0.40, a: 0.45, c: P.a, sw: 3 * s });
      out.push({ t: 'dots', x: W * 0.86, y: H * 0.16, cols: 9, rows: 11, gap: 17 * s, r: 2.1 * s, a: 0.3, c: '#ffffff' });
      out.push({ t: 'caps', y: H * 0.94, x: W * 0.06, n: 5, s: s, a: P.a });
    } else {
      out.push({ t: 'scrim', h: H * 0.62, c: '#02281f', a: 0.55 });
    }

    // brand lock-up
    if (state.logo) {
      var ls = Math.round(74 * s);
      out.push({ t: 'rect', x: m, y: y, w: ls + Math.round(14 * s), h: ls + Math.round(14 * s), r: 14 * s, fill: '#ffffff', a: 0.95 });
      out.push({ t: 'img', src: LOGO, x: m + Math.round(7 * s), y: y + Math.round(7 * s), w: ls, h: ls });
      var tx = m + ls + Math.round(22 * s);
      var kp = fit(state.kicker, Math.round(30 * s * k), W - tx - m, 700, false, 0.06);
      out.push({ t: 'text', x: tx, y: y + Math.round(8 * s), s: state.kicker, px: kp, w: 700, fill: '#ffffff', ls: 0.06 });
      out.push({ t: 'text', x: tx, y: y + Math.round(46 * s * k), s: 'Pharmacist Licensure Prep · ' + (state.when || 'join any time the room is open'),
        px: Math.round(21 * s * k), w: 400, fill: '#a7f3d0' });
    }
    y += Math.round(118 * s * k);

    if (state.pill) {
      var ptw = tw('LIVE', Math.round(24 * s * k), 700, false, 0) + Math.round(52 * s);
      out.push({ t: 'rect', x: m, y: y, w: ptw, h: Math.round(46 * s * k), r: Math.round(23 * s * k), fill: P.a, a: 1 });
      out.push({ t: 'circle', cx: m + Math.round(24 * s), cy: y + Math.round(23 * s * k), r: Math.round(6 * s), fill: '#ffffff' });
      out.push({ t: 'text', x: m + Math.round(42 * s), y: y + Math.round(10 * s * k), s: 'LIVE', px: Math.round(24 * s * k), w: 700, fill: '#06231f' });
      y += Math.round(72 * s * k);
    }

    // headline
    var h1 = fit(state.line1 || '', Math.round(96 * s * k), W - 2 * m, 700, false, 0.005);
    var h2 = fit(state.line2 || '', Math.round(96 * s * k), W - 2 * m, 700, false, 0.005);
    out.push({ t: 'text', x: m, y: y, s: state.line1 || ' ', px: h1, w: 700, fill: '#ffffff', ls: 0.005 });
    y += Math.round(h1 * 1.12);
    out.push({ t: 'text', x: m, y: y, s: state.line2 || ' ', px: h2, w: 700, fill: P.a, ls: 0.005 });
    y += Math.round(h2 * 1.16);

    if (state.support) { var p1 = fit(state.support, Math.round(29 * s * k), W - 2 * m, 400); out.push({ t: 'text', x: m, y: y, s: state.support, px: p1, w: 400, fill: '#e9f6f0' }); y += Math.round(p1 * 1.5); }
    if (state.support2) { var p2 = fit(state.support2, Math.round(27 * s * k), W - 2 * m, 400); out.push({ t: 'text', x: m, y: y, s: state.support2, px: p2, w: 400, fill: '#a7f3d0' }); y += Math.round(p2 * 1.6); }

    // chips
    var chips = String(state.chips || '').split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 4);
    if (chips.length) {
      var cpx = Math.round(23 * s * k), cx = m, cy = y + Math.round(22 * s);
      for (var i = 0; i < chips.length; i++) {
        var cw = tw(chips[i], cpx, 700, false, 0) + Math.round(44 * s);
        if (cx + cw > W - m) { cx = m; cy += Math.round(58 * s); }
        out.push({ t: 'rect', x: cx, y: cy, w: cw, h: Math.round(44 * s * k), r: Math.round(22 * s * k), fill: '#033c30', a: 0.82, stroke: '#a7f3d0', sw: Math.max(1, 2 * s), sa: 0.55 });
        out.push({ t: 'text', x: cx + Math.round(22 * s), y: cy + Math.round(9 * s * k), s: chips[i], px: cpx, w: 700, fill: '#a7f3d0' });
        cx += cw + Math.round(16 * s);
      }
      y = cy + Math.round(64 * s * k);
    }

    // join card
    var wantQr = state.qr && !!window.qrcode;      // a missing generator must not break the render
    var qz = Math.round(Math.min((state.size === 'story' ? 300 : 262) * s, (W - 2 * m) - 360 * s));
    var ch = Math.max(Math.round(246 * s * k), qz + Math.round(64 * s));
    var top = y + Math.round(64 * s);
    if (top + ch > H - Math.round(120 * s)) top = Math.max(y, H - ch - Math.round(150 * s));
    var card = { x: m, y: top, w: W - 2 * m, h: ch };
    out.push({ t: 'rect', x: card.x, y: card.y, w: card.w, h: card.h, r: Math.round(28 * s), fill: '#03372b', a: 0.82, stroke: P.a, sw: Math.max(2, 3 * s), sa: 0.9 });
    var ix = card.x + Math.round(34 * s);
    var qxx = card.x + card.w - qz - Math.round(30 * s);
    var avail = qxx - ix - Math.round(40 * s);   // 40 = 16 panel padding + 24 gutter
    var ty = card.y + Math.max(Math.round(24 * s), Math.round((ch - 236 * s * k) / 2));
    out.push({ t: 'label', x: ix, y: ty, s: code ? 'ROOM CODE' : 'JOIN LINK', px: Math.round(23 * s), fill: '#a7f3d0', ls: 0.16 });
    if (code) out.push({ t: 'text', x: ix, y: ty + Math.round(34 * s), s: code, px: Math.round(76 * s * k), w: 700, mono: true, fill: '#ffffff', ls: 0.04 });
    else out.push({ t: 'text', x: ix, y: ty + Math.round(34 * s), s: '(enter the 6-letter code)', px: Math.round(40 * s * k), w: 400, mono: true, fill: '#7fbfa8' });
    out.push({ t: 'text', x: ix, y: ty + Math.round(142 * s * k), s: wantQr ? 'or scan the code →' : 'open this link:', px: Math.round(24 * s), w: 400, fill: '#d7ece2' });
    var up = joinUrl(), u2 = up.replace(/^https:\/\//, '');
    out.push({ t: 'text', x: ix, y: ty + Math.round(184 * s * k), s: u2, px: fit(u2, Math.round(25 * s), avail, 700, true, 0.02), w: 700, mono: true, fill: P.a, ls: 0.02 });
    if (wantQr) {
      var qy = card.y + Math.round((ch - (qz + 32 * s)) / 2);
      out.push({ t: 'rect', x: qxx - Math.round(16 * s), y: qy, w: qz + Math.round(32 * s), h: qz + Math.round(32 * s), r: Math.round(18 * s), fill: '#ffffff', a: 1 });
      out.push({ t: 'qr', x: qxx, y: qy + Math.round(16 * s), size: qz, text: up, quiet: 4, dark: '#06231f' });
    }

    // how-to strip
    var by = Math.min(Math.round(H * 0.90), Math.max(Math.round(H * 0.80), card.y + card.h + Math.round(58 * s * k)));
    out.push({ t: 'band', y: by - Math.round(36 * s), h: Math.round(150 * s), c: '#021e18', a: 0.72 });
    out.push({ t: 'text', x: m, y: by, s: state.steps, px: fit(state.steps, Math.round(25 * s), W - 2 * m, 400), w: 400, fill: '#e0f0e8' });
    out.push({ t: 'text', x: m, y: by + Math.round(40 * s), s: state.footer, px: fit(state.footer, Math.round(22 * s), W - 2 * m, 400), w: 400, fill: '#a7f3d0' });

    return { W: W, H: H, shapes: out, accent: P, card: card, url: up, code: code };
  }

  // ── canvas renderer ────────────────────────────────────────────────────
  function drawScene(g, sc) {
    var W = sc.W, H = sc.H, i, sh;
    for (i = 0; i < sc.shapes.length; i++) {
      sh = sc.shapes[i];
      switch (sh.t) {
        case 'grad': {
          var lg = g.createLinearGradient(0, 0, W * 0.85, H);
          lg.addColorStop(0, sh.b); lg.addColorStop(0.55, sh.c); lg.addColorStop(1, sh.a);
          g.fillStyle = lg; g.fillRect(0, 0, W, H);
          break; }
        case 'glow': {
          var rg = g.createRadialGradient(sh.x, sh.y, 0, sh.x, sh.y, sh.r);
          rg.addColorStop(0, rgba(sh.c, sh.a)); rg.addColorStop(1, rgba(sh.c, 0));
          g.fillStyle = rg; g.fillRect(sh.x - sh.r, sh.y - sh.r, sh.r * 2, sh.r * 2);
          break; }
        case 'scrim': {
          var sg = g.createLinearGradient(0, 0, 0, sh.h);
          sg.addColorStop(0, rgba(sh.c, sh.a)); sg.addColorStop(1, rgba(sh.c, 0));
          g.fillStyle = sg; g.fillRect(0, 0, W, sh.h);
          break; }
        case 'band': g.fillStyle = rgba(sh.c, sh.a); g.fillRect(0, sh.y, W, sh.h); break;
        case 'rect': roundRect(g, sh.x, sh.y, sh.w, sh.h, sh.r); g.fillStyle = rgba(sh.fill, sh.a == null ? 1 : sh.a); g.fill();
          if (sh.stroke) { g.strokeStyle = rgba(sh.stroke, sh.sa == null ? 1 : sh.sa); g.lineWidth = sh.sw || 2; g.stroke(); } break;
        case 'circle': g.beginPath(); g.arc(sh.cx, sh.cy, sh.r, 0, 7); g.fillStyle = sh.fill; g.fill(); break;
        case 'hex': hexGrid(g, sh); break;
        case 'arc': g.beginPath(); g.arc(sh.cx, sh.cy, sh.r, 0, 7); g.strokeStyle = rgba(sh.c, sh.a); g.lineWidth = sh.sw; g.stroke(); break;
        case 'dots': dotGrid(g, sh); break;
        case 'caps': capsules(g, sh, sc.accent.a); break;
        case 'img': if (logoImg) g.drawImage(logoImg, sh.x, sh.y, sh.w, sh.h); break;
        case 'qr': drawQr(g, sh); break;
        case 'label': case 'text':
          g.font = (sh.w || 400) + ' ' + sh.px + 'px ' + (sh.mono ? MONO : SANS);
          g.fillStyle = sh.fill; g.textBaseline = 'top';
          if (sh.ls) { var x = sh.x; for (var c = 0; c < sh.s.length; c++) { g.fillText(sh.s[c], x, sh.y); x += g.measureText(sh.s[c]).width + sh.ls * sh.px; } }
          else g.fillText(sh.s, sh.x, sh.y);
          break;
      }
    }
  }
  function rgba(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (a == null ? 1 : a) + ')';
  }
  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function hexGrid(g, sh) {
    g.strokeStyle = rgba(sh.c, sh.a); g.lineWidth = 1.6;
    var r = sh.r, dx = r * 1.732, dy = r * 1.5;
    for (var row = 0; row < 4; row++) for (var col = 0; col < 4; col++) {
      var cx = sh.x + col * dx + (row % 2 ? dx / 2 : 0), cy = sh.y + row * dy, p = [];
      for (var a = 0; a < 6; a++) { var ang = Math.PI / 180 * (60 * a - 30); p.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]); }
      g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (var i = 1; i < 6; i++) g.lineTo(p[i][0], p[i][1]); g.closePath(); g.stroke();
    }
  }
  function dotGrid(g, sh) {
    g.fillStyle = rgba(sh.c, sh.a);
    for (var r = 0; r < sh.rows; r++) for (var c = 0; c < sh.cols; c++) {
      g.beginPath(); g.arc(sh.x + c * sh.gap, sh.y + r * sh.gap, sh.r, 0, 7); g.fill();
    }
  }
  function capsules(g, sh, accent) {
    for (var i = 0; i < sh.n; i++) {
      var x = sh.x + i * 150 * sh.s, y = sh.y + (i % 2) * 26 * sh.s, w = 46 * sh.s, h = 20 * sh.s;
      g.save(); g.translate(x, y); g.rotate(-0.5 + i * 0.18);
      roundRect(g, 0, 0, w, h, h / 2); g.fillStyle = i % 2 ? rgba(accent, 0.85) : rgba('#e6fff6', 0.55); g.fill();
      g.restore();
    }
  }
  var qrCache = {};
  function drawQr(g, sh) {
    var mods = sh._m || (sh._m = qrCache[sh.text] || (qrCache[sh.text] = modulesFor(sh.text)));
    var n = mods.length, quiet = sh.quiet, total = n + quiet * 2;
    var step = Math.floor(sh.size / total) || 1, side = total * step;
    g.fillStyle = '#ffffff'; g.fillRect(sh.x, sh.y, side, side);
    g.fillStyle = sh.dark;
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (mods[r][c]) g.fillRect(sh.x + (c + quiet) * step, sh.y + (r + quiet) * step, step, step);
    sh._side = side;
  }

  // ── svg export (layers stay editable in Canva) ────────────────────────
  function svgOf(sc) {
    var o = ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + sc.W + '" height="' + sc.H + '" viewBox="0 0 ' + sc.W + ' ' + sc.H + '">',
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="#047857"/><stop offset="0.55" stop-color="#079b73"/><stop offset="1" stop-color="#03302a"/></linearGradient>',
      '<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#02281f" stop-opacity="0.62"/><stop offset="1" stop-color="#02281f" stop-opacity="0"/></linearGradient></defs>',
      '<rect width="100%" height="100%" fill="url(#bg)"/>'];
    var seenScrim = false;
    sc.shapes.forEach(function (sh) {
      switch (sh.t) {
        case 'grad': break;
        case 'glow': break;
        case 'scrim': if (!seenScrim) { o.push('<rect width="' + sc.W + '" height="' + Math.round(sh.h) + '" fill="url(#scrim)"/>'); seenScrim = true; } break;
        case 'band': o.push('<rect y="' + Math.round(sh.y) + '" width="' + sc.W + '" height="' + Math.round(sh.h) + '" fill="' + sh.c + '" fill-opacity="' + sh.a + '"/>'); break;
        case 'rect': o.push('<rect x="' + Math.round(sh.x) + '" y="' + Math.round(sh.y) + '" width="' + Math.round(sh.w) + '" height="' + Math.round(sh.h) + '" rx="' + Math.round(sh.r) + '" fill="' + sh.fill + '" fill-opacity="' + (sh.a == null ? 1 : sh.a) + '"' +
          (sh.stroke ? ' stroke="' + sh.stroke + '" stroke-opacity="' + (sh.sa == null ? 1 : sh.sa) + '" stroke-width="' + (sh.sw || 2) + '"' : '') + '/>'); break;
        case 'circle': o.push('<circle cx="' + Math.round(sh.cx) + '" cy="' + Math.round(sh.cy) + '" r="' + Math.round(sh.r) + '" fill="' + sh.fill + '"/>'); break;
        case 'arc': o.push('<circle cx="' + Math.round(sh.cx) + '" cy="' + Math.round(sh.cy) + '" r="' + Math.round(sh.r) + '" fill="none" stroke="' + sh.c + '" stroke-opacity="' + sh.a + '" stroke-width="' + Math.round(sh.sw) + '"/>'); break;
        case 'hex': o.push('<g stroke="' + sh.c + '" stroke-opacity="' + sh.a + '" fill="none" stroke-width="1.6">' + hexPaths(sh) + '</g>'); break;
        case 'dots': o.push('<g fill="' + sh.c + '" fill-opacity="' + sh.a + '">' + dotCircles(sh) + '</g>'); break;
        case 'caps': o.push('<g>' + capsulePaths(sh, sc.accent.a) + '</g>'); break;
        case 'img': o.push('<image x="' + Math.round(sh.x) + '" y="' + Math.round(sh.y) + '" width="' + Math.round(sh.w) + '" height="' + Math.round(sh.h) + '" href="' + esc(sh.src) + '" xlink:href="' + esc(sh.src) + '"/>'); break;
        case 'qr': o.push('<g>' + qrRects(sh) + '</g>'); break;
        default:
          o.push('<text x="' + Math.round(sh.x) + '" y="' + Math.round(sh.y + sh.px * 0.92) + '" font-family="Inter, Helvetica, Arial, sans-serif" font-size="' + Math.round(sh.px) + '" font-weight="' + (sh.w || 400) + '" fill="' + sh.fill + '"' +
            (sh.mono ? ' font-family="DejaVu Sans Mono, Courier New, monospace"' : '') +
            (sh.ls ? ' letter-spacing="' + (sh.ls * sh.px).toFixed(1) + '"' : '') + '>' + esc(sh.s) + '</text>');
      }
    });
    o.push('</svg>');
    return o.join('');
  }
  function hexPaths(sh) {
    var r = sh.r, dx = r * 1.732, dy = r * 1.5, out = [];
    for (var row = 0; row < 4; row++) for (var col = 0; col < 4; col++) {
      var cx = sh.x + col * dx + (row % 2 ? dx / 2 : 0), cy = sh.y + row * dy, pts = [];
      for (var a = 0; a < 6; a++) { var ang = Math.PI / 180 * (60 * a - 30); pts.push((cx + r * Math.cos(ang)).toFixed(1) + ',' + (cy + r * Math.sin(ang)).toFixed(1)); }
      out.push('<polygon points="' + pts.join(' ') + '"/>');
    }
    return out.join('');
  }
  function dotCircles(sh) {
    var out = [];
    for (var r = 0; r < sh.rows; r++) for (var c = 0; c < sh.cols; c++) out.push('<circle cx="' + Math.round(sh.x + c * sh.gap) + '" cy="' + Math.round(sh.y + r * sh.gap) + '" r="' + sh.r.toFixed(1) + '"/>');
    return out.join('');
  }
  function capsulePaths(sh, accent) {
    var out = [];
    for (var i = 0; i < sh.n; i++) {
      var x = sh.x + i * 150 * sh.s, y = sh.y + (i % 2) * 26 * sh.s, w = 46 * sh.s, h = 20 * sh.s;
      out.push('<rect x="' + Math.round(x) + '" y="' + Math.round(y) + '" width="' + Math.round(w) + '" height="' + Math.round(h) + '" rx="' + Math.round(h / 2) + '" fill="' + (i % 2 ? accent : '#e6fff6') + '" fill-opacity="0.7" transform="rotate(' + (-28 + i * 10) + ' ' + Math.round(x) + ' ' + Math.round(y) + ')"/>');
    }
    return out.join('');
  }
  function qrRects(sh) {
    var mods = sh._m || (sh._m = qrCache[sh.text] || modulesFor(sh.text));
    var n = mods.length, quiet = sh.quiet, step = Math.floor(sh.size / (n + quiet * 2)) || 1, out = ['<rect x="' + sh.x + '" y="' + sh.y + '" width="' + (n + quiet * 2) * step + '" height="' + (n + quiet * 2) * step + '" fill="#ffffff"/>'];
    var runStart = null;
    for (var r = 0; r < n; r++) {
      for (var c = 0; c <= n; c++) {
        var dark = c < n && mods[r][c];
        if (dark && runStart === null) runStart = c;
        if (!dark && runStart !== null) { out.push('<rect x="' + (sh.x + (runStart + quiet) * step) + '" y="' + (sh.y + (r + quiet) * step) + '" width="' + (c - runStart) * step + '" height="' + step + '" fill="' + sh.dark + '"/>'); runStart = null; }
      }
    }
    return out.join('');
  }

  // ── render pipeline ────────────────────────────────────────────────────
  function paint() {
    if (!canvas) return;
    var sc = layout();
    scene = sc;
    canvas.width = sc.W; canvas.height = sc.H;
    var g = canvas.getContext('2d');
    g.clearRect(0, 0, sc.W, sc.H);
    drawScene(g, sc);
    var out = els.meta;
    if (out) out.textContent = sc.W + '×' + sc.H + ' · ' + (sc.code ? 'room ' + sc.code : 'no code yet') + ' · ' + sc.url;
  }
  var queued = false;
  function render() {
    if (queued) return;
    queued = true;
    (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(function () { queued = false; paint(); });
  }

  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function load() { try { var d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d) Object.assign(state, d); } catch (e) {} }

  function download(name, blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function pngBlob(scale) {
    return new Promise(function (res) {
      var src = canvas;
      if (!scale || scale === 1) return src.toBlob(res, 'image/png');
      var c = document.createElement('canvas');
      c.width = src.width * scale; c.height = src.height * scale;
      var g = c.getContext('2d'); g.drawImage(src, 0, 0, c.width, c.height);
      c.toBlob(res, 'image/png');
    });
  }
  function status(msg, bad) {
    if (els.status) { els.status.textContent = msg || ''; els.status.style.color = bad ? '#f43f5e' : ''; }
  }

  // ── controls ───────────────────────────────────────────────────────────
  function field(label, key, type, opts, hint) {
    var w = mk('label', 'block');
    w.appendChild(mk('span', 'block text-xs font-semibold mb-1 text-[var(--fg-muted)]', esc(label)));
    var e;
    if (opts) {
      e = mk('select', 'input');
      e.innerHTML = opts.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('');
    } else {
      e = mk('input', 'input');
      e.type = type || 'text';
      if (type === 'checkbox') e.className = '';
      if (type !== 'checkbox') e.value = state[key] || '';
      else e.checked = !!state[key];
    }
    if (opts) e.value = state[key];
    if (type === 'color') e.value = state[key];
    on(e, 'input', function () {
      state[key] = type === 'checkbox' ? e.checked : e.value;
      if (key === 'code') { e.value = state.code = state.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
      if (key === 'when' && !state.when) e.value = state.when;
      save(); qrCache = {}; render();
    });
    w.appendChild(e);
    if (hint) w.appendChild(mk('span', 'block text-[11px] text-[var(--fg-muted)] mt-1', hint));
    return w;
  }
  function btn(label, cls, fn) {
    var b = mk('button', 'btn ' + (cls || 'btn-primary'), esc(label));
    b.type = 'button'; b.style.fontSize = '13px'; b.style.padding = '7px 12px';
    on(b, 'click', fn);
    return b;
  }

  function probeCanva() {
    if (canva.checking) return;
    canva.checking = true;
    fetch('/canva/status', { credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (o) {
        canva.enabled = !!(o.j && o.j.enabled);
        canva.connected = !!(o.j && o.j.connected);
      })
      .catch(function () { canva.enabled = false; })
      .then(function () { canva.checking = false; canva.probed = true; if (els.canvaBox) paintCanvaBox(); });
  }
  function paintCanvaBox() {
    var box = els.canvaBox; if (!box) return;
    box.innerHTML = '';
    if (!canva.enabled) {
      box.appendChild(mk('p', 'text-xs text-[var(--fg-muted)]',
        'Canva hand-off is not switched on for this deployment. Until the owner adds the Canva app credentials to the Worker, use <b>Download SVG</b> — Canva imports it with the text kept as separate elements (Uploads → Upload files → drag onto a design).'));
      return;
    }
    if (!canva.connected) {
      box.appendChild(mk('p', 'text-xs text-[var(--fg-muted)] mb-2', 'Connect the Canva account that should own the design. Canva will ask once for permission to add images and designs to that account.'));
      box.appendChild(btn('Connect Canva', 'btn-primary', function () { location.href = '/canva/auth'; }));
      return;
    }
    box.appendChild(mk('p', 'text-xs text-[var(--fg-muted)] mb-2', 'Canva connected. Sending uploads this PNG to your Canva library and opens it as a design of the same size.'));
    box.appendChild(btn('Send to Canva', 'btn-primary', function () { sendToCanva(); }));
    box.appendChild(btn('Disconnect', '', function () { fetch('/canva/logout', { credentials: 'same-origin' }).then(probeCanva); }));
  }
  function sendToCanva() {
    if (!identity.email || !identity.token) return status('Sign in again so the request can be authorised.', true);
    status('Rendering PNG…');
    pngBlob(1).then(function (blob) {
      return new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { res(fr.result); };
        fr.readAsDataURL(blob);
      });
    }).then(function (dataUrl) {
      status('Uploading to Canva… (a few seconds)');
      return fetch('/canva/design', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: identity.email, token: identity.token, title: (state.line2 || 'Live quiz') + ' ' + (state.code || ''), width: scene.W, height: scene.H, image: dataUrl })
      }).then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); });
    }).then(function (o) {
      if (o.j && o.j.editUrl) { status('Design created — opening Canva…'); window.open(o.j.editUrl, '_blank', 'noopener'); return; }
      if (o.j && o.j.needAuth) { canva.connected = false; paintCanvaBox(); return status('Canva authorisation expired — connect again.', true); }
      status((o.j && o.j.error) || ('Canva error ' + o.s), true);
    }).catch(function (e) { status('Could not reach Canva: ' + (e && e.message || e), true); });
  }
  function fillFromRooms() {
    status('Reading live rooms…');
    fetch('/live/ws/upcoming', { headers: { accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var q = (j && (j.quizzes || j.items)) || [];
        if (!q.length) return status('No listed live rooms right now — type the code the host panel shows.');
        var pick = q[0];
        state.code = String(pick.code || '').toUpperCase();
        if (pick.title) state.line1 = String(pick.title).toUpperCase();
        els.form.querySelectorAll('input').forEach(function (i) { if (state[i.dataset.k] != null) i.value = state[i.dataset.k]; });
        save(); qrCache = {}; render();
        status('Loaded ' + q.length + ' room(s); using ' + state.code + (q.length > 1 ? ' — pick another below' : ''));
        if (q.length > 1) {
          var sel = mk('select', 'input'); sel.style.marginTop = '6px';
          sel.innerHTML = q.map(function (x, i) { return '<option value="' + i + '">' + esc(x.code + ' — ' + (x.title || 'untitled')) + '</option>'; }).join('');
          on(sel, 'change', function () { state.code = q[sel.value].code.toUpperCase(); qrCache = {}; render(); save(); });
          els.form.appendChild(sel);
        }
      })
      .catch(function () { status('Could not read the room list — type the code instead.', true); });
  }

  // ── mount ──────────────────────────────────────────────────────────────
  function mount(root) {
    if (!root || root.dataset.flyerMounted) { if (canvas) render(); return; }
    root.dataset.flyerMounted = '1';
    while (root.firstChild) root.removeChild(root.firstChild);   // drop the "loading" fallback paragraph
    load();
    measure = document.createElement('canvas').getContext('2d');

    var grid = mk('div', 'grid gap-4');
    grid.style.gridTemplateColumns = 'minmax(0,1fr)';
    var form = mk('div', 'flex flex-col gap-3');
    els.form = form;

    function bind(key, label, type, opts, hint) {
      var f = field(label, key, type, opts, hint);
      var e = f.querySelector('input,select'); if (e) e.dataset.k = key;
      form.appendChild(f);
      return f;
    }
    bind('size', 'Format', 'select', Object.keys(SIZES).map(function (k) { return [k, SIZES[k].label]; }));
    bind('accent', 'Accent colour', 'select', Object.keys(PALETTE).map(function (k) { return [k, k]; }));
    var codeRow = mk('div', 'flex gap-2 items-end');
    codeRow.appendChild((function () { var f = field('Room code (6 letters)', 'code', 'text'); f.style.flex = '1'; return f; })());
    codeRow.appendChild(btn('From live rooms', '', fillFromRooms));
    form.appendChild(codeRow);
    bind('host', 'Site host', 'text');
    bind('kicker', 'Brand / kicker line');
    bind('line1', 'Headline line 1');
    bind('line2', 'Headline line 2 (accent colour)');
    bind('support', 'Support line');
    bind('support2', 'Second support line');
    bind('chips', 'Feature chips (comma separated)');
    bind('when', 'When (optional, e.g. Sat 6 pm NPT)');
    bind('steps', 'How-to line');
    bind('footer', 'Footer line');
    var toggles = mk('div', 'flex flex-wrap gap-4 text-sm');
    ['qr', 'logo', 'pill', 'motifs'].forEach(function (k) {
      var l = mk('label', 'flex items-center gap-2');
      var i = mk('input'); i.type = 'checkbox'; i.checked = !!state[k]; i.dataset.k = k;
      on(i, 'change', function () { state[k] = i.checked; save(); render(); });
      l.appendChild(i); l.appendChild(mk('span', '', k === 'qr' ? 'QR code' : k === 'logo' ? 'Logo' : k === 'pill' ? 'LIVE badge' : 'Decorative motifs'));
      toggles.appendChild(l);
    });
    form.appendChild(toggles);
    form.appendChild(btn('Reset to Model Set 1', '', function () {
      var d = { size: 'feed', accent: 'amber', qr: true, pill: true, logo: true, motifs: true, kicker: 'CPREC NEPAL · Aushadhi License Hub', line1: 'MODEL SET 1', line2: 'LIVE QUIZ', support: 'Live buzzer round · Nepal Pharmacy Council exam pattern', support2: '150 verified MCQs · 7 pharmacy domains', chips: 'Live leaderboard, Instant explanations, Answers lock at time-up', code: state.code, host: 'aushadhi.cprecnepal.org.np', when: '', steps: '1 Open the link · 2 Enter the code · 3 Answer before the timer ends', footer: 'Join with your Aushadhi License Hub account' };
      Object.assign(state, d); save(); mount.rerender();
    }));

    var right = mk('div', 'flex flex-col gap-3');
    canvas = document.createElement('canvas');
    canvas.style.width = '100%'; canvas.style.height = 'auto'; canvas.style.borderRadius = '14px';
    canvas.style.border = '1px solid var(--card-border)'; canvas.style.background = '#047857';
    canvas.setAttribute('aria-label', 'Flyer preview');
    right.appendChild(canvas);
    els.meta = mk('p', 'text-[11px] text-[var(--fg-muted)]'); right.appendChild(els.meta);

    var actions = mk('div', 'flex flex-wrap gap-2');
    actions.appendChild(btn('Download PNG', 'btn-primary', function () {
      status('Rendering PNG…');
      pngBlob(1).then(function (b) { download('aushadhi-live-quiz-' + (state.code || 'room') + '-' + state.size + '.png', b); status('PNG saved. It is print-ready at this size.'); });
    }));
    actions.appendChild(btn('Download SVG (Canva)', '', function () {
      download('aushadhi-live-quiz-' + (state.code || 'room') + '.svg', new Blob([svgOf(scene)], { type: 'image/svg+xml' }));
      status('SVG saved — upload it in Canva to keep the text editable.');
    }));
    actions.appendChild(btn('Copy join link', '', function () {
      var u = joinUrl();
      (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { status('Link copied: ' + u); }, function () { status(u); });
    }));
    actions.appendChild(btn('Download JSON spec', '', function () {
      download('aushadhi-live-quiz-' + (state.code || 'room') + '.json', new Blob([JSON.stringify({ v: 1, state: state, scene: scene.shapes, url: joinUrl() }, null, 1)], { type: 'application/json' }));
    }));
    right.appendChild(actions);
    els.status = mk('p', 'text-xs text-[var(--fg-muted)]'); right.appendChild(els.status);
    els.canvaBox = mk('div', 'mt-1 p-3 rounded-xl border'); els.canvaBox.style.borderColor = 'var(--card-border)';
    right.appendChild(els.canvaBox);

    grid.appendChild(mk('div', '', '<h4 class="font-semibold text-sm">Flyer settings</h4>'));
    grid.appendChild(form);
    grid.appendChild(right);
    root.appendChild(grid);
    if (window.innerWidth < 900) grid.style.gridTemplateColumns = 'minmax(0,1fr)';
    else grid.style.gridTemplateColumns = 'minmax(260px,340px) minmax(0,1fr)';

    logoImg = new Image();
    logoImg.onload = function () { render(); };
    logoImg.src = LOGO;

    mount.rerender = function () { form.querySelectorAll('input,select').forEach(function (i) { if (i.type === 'checkbox') i.checked = !!state[i.dataset.k]; else i.value = state[i.dataset.k] != null ? state[i.dataset.k] : ''; }); qrCache = {}; render(); };

    if (window.qrcode) { render(); }
    else qrLib().then(render, function () { status('The QR generator (/vendor/qrcode.min.js) could not load; the PNG still renders without the QR if you untick it.', true); render(); });
    probeCanva();
    var q = new URLSearchParams(location.search);
    if (q.get('canva') === 'connected') status('Canva connected — your designs will be saved to that account.');
    if (q.get('canva') === 'denied') status('Canva authorisation was declined.', true);
    if (q.get('canva') === 'badstate') status('Canva sign-in check failed — try again.', true);
  }

  window.FlyerEditor = {
    mount: mount,
    sizes: SIZES,
    setIdentity: function (id) { identity = Object.assign({}, identity, id || {}); },
    setDefaults: function (d) { Object.assign(state, d || {}); if (els.form) mount.rerender && mount.rerender(); },
    scene: function () { return scene; },
    joinUrl: joinUrl,
    svg: function () { return scene ? svgOf(scene) : ''; }
  };
})();
