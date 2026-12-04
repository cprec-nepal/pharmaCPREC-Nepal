/**
 * xlsx-rows.js — read the first sheet of an .xlsx file (or a .csv) into a 2-D
 * array of cells for quiz-parser.js (v3.54).
 *
 * Replaces the SheetJS script the live quiz used to load from cdn.sheetjs.com:
 * it unzips with the JSZip copy already in /vendor, so the page loads nothing
 * from third-party servers and the host's file never leaves their device.
 *
 * Output matches SheetJS sheet_to_json(sheet, {header:1, blankrows:false,
 * defval:''}): text cells → string, numeric cells → number, TRUE/FALSE →
 * boolean, empty cells → '', blank rows dropped, rows padded to equal width.
 *
 * Works as a browser global (XlsxRows) and in Node (globalThis.XlsxRows).
 * Old binary .xls files are not supported — save them as .xlsx first.
 */
(function () {
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function decode(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
      if (e[0] !== '#') return ENT[e.toLowerCase()];
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch (x) { return ''; }
    }).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));  // Excel's escaped control chars
  }
  function attr(tag, name) {
    const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag);
    return m ? decode(m[1]) : null;
  }
  // All <t> runs of a shared/inline string, skipping phonetic hints (<rPh>).
  function textOf(xml) {
    xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    let out = '';
    const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
    let m;
    while ((m = re.exec(xml))) out += decode(m[1] || '');
    return out;
  }
  function colIndex(ref) {
    const m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    let n = 0;
    for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function sharedStrings(xml) {
    const out = [];
    if (!xml) return out;
    const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
    let m;
    while ((m = re.exec(xml))) out.push(m[1] ? textOf(m[1]) : '');
    return out;
  }

  function sheetRows(xml, shared) {
    const dataM = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml);
    if (!dataM) return [];
    const grid = [];
    const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
    let rm, nextRow = 0;
    while ((rm = rowRe.exec(dataM[1]))) {
      const r = attr(rm[1], 'r');
      const ri = r ? parseInt(r, 10) - 1 : nextRow;
      nextRow = ri + 1;
      if (!rm[2]) continue;
      const row = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm, nextCol = 0;
      while ((cm = cellRe.exec(rm[2]))) {
        const ref = attr(cm[1], 'r');
        const ci = ref ? colIndex(ref) : nextCol;
        nextCol = ci + 1;
        const t = attr(cm[1], 't') || 'n';
        const body = cm[2] || '';
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const v = vM ? decode(vM[1]) : null;
        let val = '';
        if (t === 's') val = v === null ? '' : (shared[parseInt(v, 10)] ?? '');
        else if (t === 'inlineStr') { const isM = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body); val = isM ? textOf(isM[1]) : ''; }
        else if (t === 'str' || t === 'e') val = v === null ? '' : v;
        else if (t === 'b') val = v === null ? '' : v === '1';
        else val = v === null || v === '' ? '' : (isNaN(Number(v)) ? v : Number(v));
        row[ci] = val;
      }
      grid[ri] = row;
    }
    return finish(grid);
  }

  // Drop blank rows, fill holes with '', pad rows to the widest row.
  function finish(grid) {
    const rows = [];
    for (const row of grid) {
      if (!row) continue;
      const filled = Array.from({ length: row.length }, (_, i) => (row[i] === undefined || row[i] === null ? '' : row[i]));
      if (filled.every(c => c === '' || (typeof c === 'string' && c.trim() === ''))) continue;
      rows.push(filled);
    }
    let width = 0;
    for (const r of rows) {
      let w = r.length;
      while (w > 0 && r[w - 1] === '') w--;
      width = Math.max(width, w);
    }
    return rows.map(r => { const o = r.slice(0, width); while (o.length < width) o.push(''); return o; });
  }

  function resolveTarget(target) {
    if (!target) return null;
    if (target[0] === '/') return target.slice(1);
    const parts = ('xl/' + target).split('/');
    const out = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
    return out.join('/');
  }

  async function fromXlsx(data, JSZipLib) {
    const JZ = JSZipLib || globalThis.JSZip;
    if (!JZ) throw new Error('JSZip is not loaded');
    let zip;
    try { zip = await JZ.loadAsync(data); }
    catch (e) { throw new Error('This is not an .xlsx file (old .xls files must be saved as .xlsx first)'); }
    const read = async (path) => { const f = path && zip.file(path); return f ? f.async('string') : null; };
    let sheetPath = 'xl/worksheets/sheet1.xml';
    const wb = await read('xl/workbook.xml');
    const rels = await read('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const sheetTag = /<sheet\b[^>]*>/.exec(wb);
      const rid = sheetTag && (attr(sheetTag[0], 'r:id') || (/\b[\w]+:id="([^"]*)"/.exec(sheetTag[0]) || [])[1]);
      if (rid) {
        const relRe = /<Relationship\b[^>]*>/g;
        let m;
        while ((m = relRe.exec(rels))) {
          if (attr(m[0], 'Id') === rid) { sheetPath = resolveTarget(attr(m[0], 'Target')) || sheetPath; break; }
        }
      }
    }
    const sheetXml = await read(sheetPath);
    if (!sheetXml) throw new Error('No worksheet found in this file');
    return sheetRows(sheetXml, sharedStrings(await read('xl/sharedStrings.xml')));
  }

  // RFC 4180 CSV (quotes, "" escapes, CR/LF), BOM stripped; ';' if it is clearly the delimiter.
  function fromCsv(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
    const grid = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); grid.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); grid.push(row); }
    return finish(grid);
  }

  const api = { fromXlsx, fromCsv, sheetRows, sharedStrings, colIndex, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  globalThis.XlsxRows = api;
})();
