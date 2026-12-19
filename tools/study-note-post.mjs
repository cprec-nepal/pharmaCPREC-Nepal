#!/usr/bin/env node
// Separate study-note post. Its release ledger is independent of the MCQ chain.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nepalToday, dayNumber, render, postToFacebook, pageToken, fbCreds, SITE } from './daily-post.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
export function pickNote(notes, date) {
  if (!notes.length) throw new Error('No study notes available');
  const i = dayNumber(date) - 1;
  return notes[((i % notes.length) + notes.length) % notes.length];
}
// The lecture PDFs a note is adapted from are PRIVATE source material (kept in
// the private master, never in this public repo — see .gitignore). They must
// never be named, linked or otherwise published: the caption and image carry
// only the note itself and the public site link.
export function noteCaption(note) {
  return `📚 Pharmacy Study Note: ${note.title}\n\n${note.points.map(p => '• ' + p).join('\n')}\n\nMore practice: https://${SITE}\n\n#Pharmacy #PharmacyNotes #CPRECNepal #NPC`;
}
export function noteHtml(note) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;width:1080px;height:1350px;background:#edf7f4;color:#102c45;font-family:Arial,sans-serif;padding:75px;display:flex;flex-direction:column}
  header{font-size:36px;font-weight:bold;color:#1557a5}header span{color:#079669} .tag{margin-top:80px;color:#079669;font-size:30px;font-weight:bold;letter-spacing:2px}
  h1{font-size:60px;line-height:1.15;margin:30px 0 50px}.card{background:white;border-radius:35px;padding:40px 50px;box-shadow:0 15px 40px #163f5120;flex:1}
  li{font-size:38px;line-height:1.35;margin:28px 0}footer{text-align:center;font-size:28px;color:#1557a5;font-weight:bold;margin-top:55px}
  </style></head><body><header>Aushadhi <span>License Hub</span> · CPREC Nepal</header><div class="tag">PHARMACY STUDY NOTE</div><h1>${escape(note.title)}</h1><div class="card"><ul>${note.points.map(p => `<li>${escape(p)}</li>`).join('')}</ul></div><footer>${SITE}</footer></body></html>`;
}
async function main() {
  const args = process.argv.slice(2), get = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i+1]; };
  const date = get('--date') || nepalToday(), out = path.resolve(get('--out') || 'study-note-post');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dayNumber(date))) throw new Error('Invalid date');
  const notes = JSON.parse(fs.readFileSync(path.join(ROOT, 'social/study-notes.json'), 'utf8'));
  const note = pickNote(notes, date), prev = get('--prev');
  let state = {};
  if (prev && fs.existsSync(prev)) state = JSON.parse(fs.readFileSync(prev, 'utf8'));
  fs.mkdirSync(out, { recursive: true });
  const image = path.join(out, 'study-note.png'), cap = noteCaption(note);
  await render(noteHtml(note), image);
  fs.writeFileSync(path.join(out, 'study-note-caption.txt'), cap + '\n');
  if (args.includes('--post') && !state[date]) {
    const creds = fbCreds(process.env);
    if (!creds.id || !creds.token) throw new Error('Facebook Page credentials are not configured');
    const token = await pageToken(process.env);
    const result = await postToFacebook(image, cap, { ...process.env, FB_PAGE_ID: creds.id, FB_PAGE_TOKEN: token });
    state[date] = { id: result.id, title: note.title, postedAt: new Date().toISOString() };
    console.log('Posted study note: ' + result.id);
  } else if (state[date]) console.log('Study note already posted for ' + date);
  fs.writeFileSync(path.join(out, 'study-note-state.json'), JSON.stringify(state, null, 2) + '\n');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error('::error::' + e.message); process.exitCode = 1; });
