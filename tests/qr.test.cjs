// v3.53: the authenticator QR drawn in Settings must decode back to the exact
// otpauth:// link. Renders with the vendored generator (same drawing rules as
// index.html › drawQr) and decodes with an independent reader (jsQR).
// Loaded like the browser does (plain <script> → global \`qrcode\`).
const vm = require('vm'), fs = require('fs');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../vendor/qrcode.min.js', 'utf8'), ctx);
const qrcode = ctx.qrcode;
const jsQR = require('jsqr');
let n = 0, f = 0; const ok = (name, c) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name); } };
const render = (text) => {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const m = qr.getModuleCount(), quiet = 4, total = m + quiet * 2, scale = Math.max(4, Math.floor(232 / total)), W = total * scale;
  const px = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) if (qr.isDark(r, c))
    for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) { const i = (((r + quiet) * scale + y) * W + (c + quiet) * scale + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  return { px, W, modules: m };
};
const cases = [
  'otpauth://totp/Aushadhi%20License%20Hub:admin%40cprecnepal.org.np?secret=OCYAYD3P6KCAMBBP6Q3CSJQLPMQO4R2K&issuer=Aushadhi%20License%20Hub',
  'otpauth://totp/Aushadhi%20License%20Hub:manish.pharma0512%40gmail.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Aushadhi%20License%20Hub&algorithm=SHA1&digits=6&period=30'
];
for (const uri of cases) {
  const { px, W, modules } = render(uri);
  const d = jsQR(px, W, W);
  ok(`QR (${modules}×${modules}) decodes to the exact link`, d && d.data === uri);
}
console.log(`\n${n} passed, ${f} failed`);
process.exit(f ? 1 : 0);
