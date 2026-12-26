#!/usr/bin/env node
/* Aushadhi License Hub — AI tutor lessons as short videos (TikTok + Facebook), free
 *
 * Turns one pharmacy lesson into a narrated vertical video (1080x1920, 9:16 —
 * TikTok and Facebook Reels) plus an optional square copy (1080x1080) for the
 * Facebook feed:
 *
 *   scene cards (HTML → Chrome PNG, like tools/daily-post.mjs)
 *   + a free neural voice-over per scene (Microsoft Edge TTS via edge-tts —
 *     no API key, no cost) with offline `espeak-ng` and silent-captioned
 *     fallbacks
 *   + ffmpeg stitching (fade between scenes, loudness-normalised voice)
 *
 * Lessons come from three free, already-public sources:
 *   --source mcq     (default) an NPC question explained: hook with the 4
 *                    options → why → answer reveal → exam tip → practice CTA.
 *                    Rotation is independent of the Question of the Day chain
 *                    and skips the two questions posted that day.
 *   --source note    a short study note (social/study-notes.json), one point
 *                    per scene.
 *   --source custom  your own lessons from social/ai-tutor-lessons.json
 *                    (see docs/AI-TUTOR-VIDEOS.md for the format).
 *
 *   node tools/ai-tutor-video.mjs --plan-only            # lesson + script + captions, no rendering
 *   node tools/ai-tutor-video.mjs                        # today’s lesson, full video in ai-tutor-post/
 *   node tools/ai-tutor-video.mjs --source note --index 1 --square
 *   node tools/ai-tutor-video.mjs --voice ne-NP-HemkalaNeural   # Nepali voice instead
 *   node tools/ai-tutor-video.mjs --post                 # Facebook video + TikTok (inbox/direct)
 *   node tools/ai-tutor-video.mjs --post-facebook        # …only Facebook
 *   node tools/ai-tutor-video.mjs --post-tiktok          # …only TikTok
 *
 * Publishing reuses the existing GitHub secrets — nothing new, nothing paid:
 *   Facebook  FB_PAGE_ID / FB_PAGE_TOKEN (+ pages_manage_posts), video upload
 *             to POST /{page-id}/videos. See tools/daily-post.mjs.
 *   TikTok    TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET (+ the saved encrypted
 *             login tiktok-state.enc), via tools/tiktok-post.mjs sendVideo().
 *             TIKTOK_MODE=inbox (default) lands a draft in the TikTok app;
 *             TIKTOK_MODE=direct posts publicly once the app is audited.
 * A ledger (ai-tutor-state.json) records each (date, lesson) so a lesson is
 * never posted twice (--force overrides). Without --post the video and
 * captions are still written for posting by hand.
 *
 * Voice (all free): edge-tts (`pip install edge-tts`, default voice below,
 * override with --voice or the AI_TUTOR_VOICE variable), then espeak-ng,
 * then a silent track (add music/sound in the TikTok app when posting by
 * hand — the words are burned into the pictures either way).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { SITE, EMAIL, loadPool, order, nepalToday, dayNumber, questionAt, fbCreds, pageToken } from './daily-post.mjs';
import { refresh as ttRefresh, sendVideo as ttSendVideo, sealState, openState, ttCreds, ttCaption } from './tiktok-post.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_VOICE = 'en-IN-NeerjaNeural'; // free Edge neural voice, clear for Nepali learners
export const SIZES = {
  vertical: { w: 1080, h: 1920 },
  square: { w: 1080, h: 1080 },
};
const PAD = 0.7;            // seconds a scene lingers after its voice line ends
const MIN_SCENE = 3.0;      // shortest scene, even for a short line
const MAX_WORDS = 190;      // keep a lesson ≈ 45–70 seconds spoken

const TIPS = [
  'Exam tip: eliminate two wrong options first, then choose between the last two.',
  'Link the drug to its one famous use — that single link answers most MCQs.',
  'Find the strongest keyword in the question. The correct option always matches it.',
  'Revise tonight: say the question, the answer and one reason out loud, three times.',
  'Confused between two options? Pick the more specific, complete answer.',
];

// ---------- small text helpers ----------
// Sentences for scripts/scenes. Keeps decimals/abbreviations together enough
// for pharmacy one-liners, and never returns empty fragments.
export function splitSentences(text) {
  // Protect decimals (0.5 mg) so a dose never splits into two sentences.
  const t = String(text || '').replace(/\s+/g, ' ').trim().replace(/(\d)\.(\d)/g, '$1<SENTDOT>$2');
  if (!t) return [];
  const parts = t.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [t];
  return parts.map(s => s.trim().replace(/<SENTDOT>/g, '.')).filter(Boolean);
}
export function wordCount(text) { return String(text || '').trim().split(/\s+/).filter(Boolean).length; }
// Text as a voice should read it: no markdown, no odd symbols, dosages spelled plainly.
export function cleanSay(text) {
  return String(text || '')
    .replace(/\*\*|__/g, '')
    .replace(/[₅₀₁₂]/g, c => ({ '₅': '5', '₀': '0', '₁': '1', '₂': '2' }[c] || ''))
    .replace(/×/g, ' x ').replace(/→|->/g, ', then ')
    .replace(/—/g, ', ').replace(/…+/g, '. ')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1 out of $2')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ').trim();
}
const shortSay = (text, maxWords = 8) => {
  const w = cleanSay(text).split(/\s+/).filter(Boolean);
  return w.length > maxWords ? w.slice(0, maxWords).join(' ') : w.join(' ');
};
const shortHead = (text, max = 90) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
};
// Group sentences into scene-sized chunks (~45 spoken words each).
export function chunkSentences(sentences, maxWords = 45) {
  const chunks = []; let cur = [];
  for (const s of sentences) {
    if (cur.length && wordCount(cur.join(' ')) + wordCount(s) > maxWords) { chunks.push(cur.join(' ')); cur = []; }
    cur.push(s);
  }
  if (cur.length) chunks.push(cur.join(' '));
  return chunks.length ? chunks : [''];
}
const capWords = (text, max) => {
  const w = String(text || '').split(/\s+/).filter(Boolean);
  return w.length <= max ? String(text || '') : w.slice(0, max).join(' ');
};

// ---------- lesson builders ----------
export function buildMcqLesson(q, { index = 0 } = {}) {
  const L = 'ABCD', ai = L.indexOf(String(q.answer || '').trim().toUpperCase());
  const correct = q.options[ai] || '';
  const explanation = String(q.explanation || '').trim();
  const sentences = splitSentences(explanation);
  const subject = String(q.subject || 'Pharmacy');
  const scenes = [];

  scenes.push({
    type: 'hook', kicker: `AI PHARMACY TUTOR · ${subject.toUpperCase()}`,
    heading: q.q, options: q.options.slice(), body: 'Pause, think, and comment A, B, C or D — then I will reveal the answer!',
    say: `Welcome to your AI pharmacy tutor! ${cleanSay(q.q)} Pause and think. ` +
      q.options.map((o, i) => `${L[i]}: ${shortSay(o)}.`).join(' ') + ' Comment your answer before I reveal it!',
  });

  const why = sentences.length ? chunkSentences(sentences.slice(), 50) : [];
  const WHY_HEADS = ['Why does that happen?', 'Here is the reason', 'The key idea', 'Think step by step'];
  // Keep the whole lesson inside MAX_WORDS spoken words.
  let budget = MAX_WORDS - wordCount(scenes[0].say) - 40;
  why.forEach((chunk, ci) => {
    if (budget <= 8) return;
    const body = capWords(chunk, budget);
    budget -= wordCount(body);
    scenes.push({
      type: 'concept', kicker: 'LET’S BREAK IT DOWN', heading: WHY_HEADS[ci % WHY_HEADS.length],
      body, say: cleanSay(body),
    });
  });
  if (!scenes.some(s => s.type === 'concept')) {
    scenes.push({
      type: 'concept', kicker: 'LET’S BREAK IT DOWN', heading: 'One fact to remember',
      body: `The correct answer is ${L[ai]}: ${correct}. Remember this fact for the exam.`,
      say: `The correct answer is ${L[ai]}: ${cleanSay(correct)}. Remember this fact for the exam.`,
    });
  }

  const memory = sentences[0] ? shortHead(sentences[0], 130) : `${correct} — lock this pairing in memory.`;
  scenes.push({
    type: 'answer', kicker: 'THE ANSWER', heading: `${L[ai]}) ${correct}`, answer: `${L[ai]}) ${correct}`,
    body: memory,
    say: `The answer is ${L[ai]}: ${cleanSay(correct)}. ${cleanSay(memory)}`,
  });

  const tip = TIPS[Math.abs(index) % TIPS.length];
  scenes.push({ type: 'tip', kicker: 'EXAM TIP', heading: 'Use this trick', body: tip, say: tip });
  scenes.push(ctaScene());

  return {
    id: `mcq-${index}`, source: 'mcq', index,
    title: shortHead(q.q, 80), subject,
    question: { q: q.q, options: q.options.slice(), answer: L[ai], explanation },
    scenes,
  };
}

export function ctaScene() {
  return {
    type: 'cta', kicker: 'KEEP PRACTISING — FREE', heading: 'You can master this topic',
    body: 'More MCQs, mock tests and notes on Aushadhi License Hub. Link in bio!',
    say: 'You can master this topic. Practise more pharmacy MCQs, free, on Aushadhi License Hub. Link in bio. See you in the next lesson!',
  };
}

export function buildNoteLesson(note, index = 0) {
  const points = (note.points || []).map(p => String(p).trim()).filter(Boolean);
  const scenes = [{
    type: 'hook', kicker: 'AI PHARMACY TUTOR · STUDY NOTE',
    heading: note.title, body: 'One concept, in under a minute. Let’s go!',
    say: `Welcome back to your AI pharmacy tutor. Today’s concept: ${cleanSay(note.title)}. One concept, in under a minute. Let’s go!`,
  }];
  points.forEach((p, i) => {
    // Heading only when the opening clause is a short label for the point —
    // otherwise the body itself is the text (never duplicate it).
    const clause = p.split(/[:—-]\s/)[0].trim();
    const head = clause.length < p.length * 0.6 ? shortHead(clause, 70) : '';
    scenes.push({
      type: 'concept', kicker: `KEY POINT ${i + 1}`, heading: head,
      body: p, say: cleanSay(p),
    });
  });
  scenes.push({
    type: 'recap', kicker: 'REMEMBER', heading: 'Say it back to yourself',
    body: points.length ? shortHead(points[0], 170) : note.title,
    say: `Remember: ${cleanSay(points[0] || note.title)}`,
  });
  scenes.push(ctaScene());
  return { id: `note-${index}`, source: 'note', index, title: note.title, subject: 'Pharmacy study note', scenes };
}

// Custom lessons: social/ai-tutor-lessons.json —
// { id, title, subject?, scenes: [{ type?, kicker?, heading, body?, say?, options? }] }
// `say` defaults to heading + body. Types: hook | concept | answer | tip | recap | cta.
export function validateLesson(raw) {
  const errs = [];
  if (!raw || typeof raw !== 'object') return ['lesson is not an object'];
  if (!raw.id || !String(raw.id).trim()) errs.push('missing "id"');
  if (!raw.title || !String(raw.title).trim()) errs.push('missing "title"');
  if (!Array.isArray(raw.scenes) || !raw.scenes.length) errs.push('missing "scenes" (at least one)');
  for (const [i, s] of (raw.scenes || []).entries()) {
    if (!s || !String(s.heading || s.body || '').trim()) errs.push(`scenes[${i}] needs heading or body`);
    if (s.options !== undefined && (!Array.isArray(s.options) || s.options.length !== 4)) errs.push(`scenes[${i}].options must have exactly 4 items`);
    if (wordCount(s.say || s.body || s.heading) > 90) errs.push(`scenes[${i}] spoken text over 90 words — split it into two scenes`);
  }
  return errs;
}
export function buildCustomLesson(raw) {
  const errs = validateLesson(raw);
  if (errs.length) throw new Error(`Invalid AI-tutor lesson ${raw && raw.id}: ${errs.join('; ')}`);
  const scenes = raw.scenes.map((s, i) => ({
    type: s.type || (i === 0 ? 'hook' : 'concept'),
    kicker: s.kicker || (i === 0 ? 'AI PHARMACY TUTOR' : ''),
    heading: String(s.heading || '').trim(),
    body: String(s.body || '').trim(),
    say: cleanSay(s.say || [s.heading, s.body].filter(Boolean).join('. ')),
    ...(Array.isArray(s.options) ? { options: s.options.map(String) } : {}),
    ...(s.type === 'answer' || s.answer ? { answer: String(s.answer || s.heading) } : {}),
  }));
  if (!scenes.some(s => s.type === 'cta')) scenes.push(ctaScene());
  return { id: String(raw.id), source: 'custom', index: raw.index ?? 0, title: String(raw.title), subject: String(raw.subject || 'Pharmacy'), scenes };
}
export function loadCustomLessons(root = ROOT) {
  const f = path.join(root, 'social', 'ai-tutor-lessons.json');
  if (!fs.existsSync(f)) return [];
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!Array.isArray(data)) throw new Error('social/ai-tutor-lessons.json must be a JSON array of lessons');
  return data.map(buildCustomLesson);
}

// Resolve the lesson for a date/source. MCQ rotation: one lesson per day from
// the QOTD pool order, skipping that day’s two QOTD questions so the tutor
// video never just repeats the morning/evening post word for word.
export function pickLesson({ date = nepalToday(), source = 'mcq', index = null, lessonId = '', root = ROOT } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dayNumber(date))) throw new Error(`Invalid date: ${date}`);
  const n = Math.max(0, dayNumber(date) - 1);
  if (source === 'note') {
    const notes = JSON.parse(fs.readFileSync(path.join(root, 'social', 'study-notes.json'), 'utf8'));
    if (!notes.length) throw new Error('No study notes in social/study-notes.json');
    const i = index === null ? n % notes.length : ((index % notes.length) + notes.length) % notes.length;
    return buildNoteLesson(notes[i], i);
  }
  if (source === 'custom') {
    const lessons = loadCustomLessons(root);
    if (!lessons.length) throw new Error('No custom lessons — add social/ai-tutor-lessons.json (see docs/AI-TUTOR-VIDEOS.md)');
    const hit = lessonId ? lessons.find(l => l.id === lessonId) : null;
    if (lessonId && !hit) throw new Error(`No custom lesson with id "${lessonId}" (have: ${lessons.map(l => l.id).join(', ')})`);
    const i = hit ? lessons.indexOf(hit) : (index === null ? n % lessons.length : ((index % lessons.length) + lessons.length) % lessons.length);
    return { ...lessons[i], index: i };
  }
  if (source !== 'mcq' && source !== 'auto') throw new Error(`Unknown --source "${source}" (use mcq, note or custom)`);
  const list = order(loadPool(root));
  const todays = new Set([questionAt(list, 2 * n), questionAt(list, 2 * n + 1)].map(q => q.q));
  let k = index === null ? n : index;
  let guard = 0;
  while (todays.has(list[((k % list.length) + list.length) % list.length].q) && guard++ < list.length) k++;
  const q = list[((k % list.length) + list.length) % list.length];
  return buildMcqLesson(q, { index: ((k % list.length) + list.length) % list.length });
}

// ---------- durations ----------
export function estimateSeconds(text, { min = MIN_SCENE } = {}) {
  return Math.min(16, Math.max(min, wordCount(text) / 2.4 + 0.5));
}
export function sceneSeconds(scene, audioSeconds = null) {
  let s = audioSeconds === null ? estimateSeconds(scene.say || scene.body || scene.heading) : audioSeconds + PAD;
  if (scene.type === 'hook' && scene.options) s = Math.max(s, 5);
  return Math.max(MIN_SCENE, Math.round(s * 10) / 10);
}
export function parseDuration(stderr) {
  const m = String(stderr || '').match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
export function probeDuration(file, env = process.env) {
  const ffprobe = env.FFPROBE_PATH || 'ffprobe';
  try {
    const out = execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
    const v = Number(String(out).trim());
    if (Number.isFinite(v) && v > 0) return v;
  } catch (e) { /* fall through to ffmpeg -i */ }
  try {
    execFileSync(env.FFMPEG_PATH || 'ffmpeg', ['-i', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { return parseDuration(e.stderr); }
  return null;
}

// ---------- captions & script ----------
const HASHTAGS = '#AushadhiLicenseHub #CPRECNepal #AIpharmacyTutor #NPC #PharmacyLicenseExam #Pharmacy #Nepal #MCQ';
export function fbCaption(lesson, date = '') {
  const lines = [`🎓 AI Pharmacy Tutor — ${lesson.title}`, ''];
  for (const s of lesson.scenes) {
    if (s.type === 'answer') lines.push(`✅ ${s.answer || s.heading}`);
    else if (s.type === 'concept' && s.body) lines.push(`• ${s.body}`);
    else if (s.type === 'tip') lines.push(`💡 ${s.body}`);
  }
  lines.push('',
    `📚 Practise more Pharmacy / NPC license exam MCQs, mock tests and notes: https://${SITE}`,
    `📧 ${EMAIL}`, '', HASHTAGS);
  return lines.join('\n');
}
export function scriptText(lesson) {
  const head = [`AI Pharmacy Tutor — ${lesson.title} (${lesson.source}, id ${lesson.id})`, ''];
  lesson.scenes.forEach((s, i) => head.push(`Scene ${i + 1} [${s.type}] ${s.kicker || ''}\n  Say: ${s.say || ''}`));
  return head.join('\n') + '\n';
}

// ---------- scene pictures (1080×1920 / 1080×1080 HTML → PNG via Chrome) ----------
const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="#079669" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Friendly robot-tutor mascot (inline SVG, brand colours) — no image service needed.
const MASCOT = `<svg viewBox="0 0 140 140" aria-hidden="true">
<line x1="70" y1="8" x2="70" y2="30" stroke="#079669" stroke-width="6" stroke-linecap="round"/><circle cx="70" cy="8" r="8" fill="#f59e0b"/>
<rect x="22" y="30" width="96" height="78" rx="26" fill="#1557a5"/>
<rect x="36" y="46" width="68" height="46" rx="18" fill="#dbeafe"/>
<circle cx="57" cy="66" r="6" fill="#0f172a"/><circle cx="83" cy="66" r="6" fill="#0f172a"/>
<path d="M58 80 Q70 90 82 80" fill="none" stroke="#0f172a" stroke-width="4" stroke-linecap="round"/>
<rect x="14" y="58" width="10" height="28" rx="5" fill="#079669"/><rect x="116" y="58" width="10" height="28" rx="5" fill="#079669"/>
<circle cx="112" cy="104" r="17" fill="#079669"/><path d="M112 95 v18 M103 104 h18" stroke="#fff" stroke-width="6" stroke-linecap="round"/></svg>`;

export function sceneHtml(lesson, scene, i, total, sizeKey = 'vertical', root = ROOT) {
  const { w, h } = SIZES[sizeKey] || SIZES.vertical;
  const sq = sizeKey === 'square';
  const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'assets', 'logo-512.png')).toString('base64');
  const dots = Array.from({ length: total }, (_, d) =>
    `<span class="${d === i ? 'on' : ''}"></span>`).join('');
  let inner = '';
  if (scene.type === 'hook' && scene.options) {
    inner = `<div class="opts">${scene.options.map((o, oi) =>
      `<div class="opt fit"><b>${'ABCD'[oi]}</b><span>${esc(o)}</span></div>`).join('')}</div>`;
  } else if (scene.type === 'answer') {
    inner = `<div class="answer fit">${esc(scene.answer || scene.heading)}</div>`;
  }
  const hSize = scene.heading && scene.heading.length > 90 ? 40 : scene.heading && scene.heading.length > 55 ? 48 : 56;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Space+Grotesk:wght@600;700&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${w}px;height:${h}px}
body{font-family:Inter,'Segoe UI','DejaVu Sans','Liberation Sans',Arial,sans-serif;color:#0f172a;
  background:linear-gradient(160deg,#eef6ff 0%,#f4fbf7 55%,#e9f7f0 100%);position:relative;overflow:hidden}
.bar{position:absolute;left:0;right:0;height:18px;background:linear-gradient(90deg,#1557a5,#079669)}
.top{top:0}.bot{bottom:0}
.blob{position:absolute;border-radius:50%;opacity:.10}
.b1{width:520px;height:520px;background:#1557a5;top:-170px;right:-190px}
.b2{width:460px;height:460px;background:#079669;bottom:-180px;left:-170px}
.wrap{position:absolute;inset:18px 0;padding:${sq ? '34px 52px 0' : '44px 60px 0'};display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:20px}
header img.logo{width:${sq ? 92 : 112}px;height:${sq ? 92 : 112}px;border-radius:26px;background:#fff;box-shadow:0 8px 24px rgba(21,87,165,.15)}
.brand b{display:block;font:700 ${sq ? 36 : 40}px/1.05 'Space Grotesk',Inter,sans-serif;color:#1557a5;white-space:nowrap}
.brand b span{color:#079669}
.brand i{display:block;font-style:normal;font-size:${sq ? 20 : 22}px;color:#475569;margin-top:6px}
.mascot{margin-left:auto;width:${sq ? 104 : 132}px;height:${sq ? 104 : 132}px;flex:0 0 auto}
.pill{display:inline-block;background:#079669;color:#fff;font-weight:800;font-size:${sq ? 19 : 21}px;letter-spacing:.5px;padding:10px 20px;border-radius:999px}
.card{margin-top:${sq ? 26 : 36}px;background:#fff;border-radius:36px;padding:${sq ? '32px 40px 28px' : '42px 48px 36px'};
  box-shadow:0 18px 50px rgba(15,23,42,.10);border:2px solid #e2e8f0;flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.kicker{color:#079669;font-weight:800;font-size:${sq ? 22 : 25}px;letter-spacing:1.5px}
.h{margin-top:14px;font-weight:700;font-size:${sq ? Math.round(hSize * 0.82) : hSize}px;line-height:1.22;color:#0f172a}
.body{margin-top:${sq ? 18 : 26}px;font-size:${sq ? 33 : 39}px;line-height:1.38;color:#1e3a5f;font-weight:500}
.opts{margin-top:28px;display:flex;flex-direction:column;gap:16px}
.opt{display:flex;align-items:center;gap:20px;padding:18px 24px;border:3px solid #e2e8f0;border-radius:24px;font-size:${sq ? 32 : 37}px;font-weight:600;line-height:1.2;background:#f8fafc}
.opt b{flex:0 0 60px;height:60px;border-radius:16px;background:#1557a5;color:#fff;display:flex;align-items:center;justify-content:center;font:700 33px 'Space Grotesk',Inter,sans-serif}
.answer{margin-top:26px;background:#ecfdf5;border:4px solid #079669;color:#065f46;border-radius:28px;padding:26px 28px;
  font-weight:800;font-size:${sq ? 42 : 50}px;line-height:1.25;text-align:center}
.cta{margin-top:auto;padding-top:26px;text-align:center;font-weight:800;font-size:${sq ? 32 : 37}px;color:#079669}
.cta span{color:#1557a5}
footer{display:flex;flex-direction:column;align-items:center;gap:12px;padding:${sq ? '18px 0 22px' : '24px 0 30px'}}
.prog{display:flex;gap:10px;align-items:center}
.prog span{width:14px;height:14px;border-radius:50%;background:#cbd5e1}
.prog span.on{background:#079669;width:34px;border-radius:8px}
.site{display:flex;align-items:center;gap:14px;background:#fff;border:2px solid #cfe9dd;border-radius:999px;padding:12px 30px;font-weight:700;font-size:27px;color:#065f46;white-space:nowrap}
.site svg{width:29px;height:29px;flex:0 0 29px}
</style></head><body>
<div class="bar top"></div><div class="bar bot"></div><div class="blob b1"></div><div class="blob b2"></div>
<div class="wrap">
  <header><img class="logo" src="${logo}" alt="">
    <div class="brand"><b>Aushadhi <span>License Hub</span></b><i>AI Pharmacy Tutor · by CPREC Nepal</i></div>
    <div class="mascot">${MASCOT}</div></header>
  <div style="margin-top:22px"><span class="pill">${esc(scene.type === 'cta' ? 'FREE PRACTICE' : 'AI TUTOR LESSON')}</span></div>
  <div class="card" ${['answer', 'tip', 'recap'].includes(scene.type) ? 'style="justify-content:center"' : ''}>
    ${scene.kicker ? `<div class="kicker">${esc(scene.kicker)}</div>` : ''}
    ${scene.heading && scene.type !== 'answer' ? `<div class="h fit">${esc(scene.heading)}</div>` : ''}
    ${inner}
    ${scene.body && scene.type !== 'hook' ? `<div class="body fit">${esc(scene.body)}</div>` : ''}
    ${scene.type === 'hook' ? `<div class="cta">${esc(scene.body || '')}</div>` : ''}
    ${scene.type === 'cta' ? `<div class="cta">Start free at <span>${SITE}</span></div>` : ''}
  </div>
  <footer><div class="prog">${dots}</div><div class="site">${GLOBE}<span>${SITE}</span></div></footer>
</div></body></html>`;
}

function findChrome() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  return c.find(p => p && fs.existsSync(p));
}
export async function renderHtml(page, outFile, w = 1080, h = 1920) {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer-core');
  let executablePath = findChrome(), args = ['--no-sandbox', '--font-render-hinting=none'], headless = true;
  if (!executablePath) {
    const chromium = require('@sparticuz/chromium').default;
    executablePath = await chromium.executablePath();
    args = chromium.args.filter(a => !/single-process|no-zygote/.test(a)); headless = 'shell';
  }
  const browser = await puppeteer.launch({ executablePath, args, headless, defaultViewport: { width: w, height: h, deviceScaleFactor: 1 } });
  try {
    const p = await browser.newPage();
    await p.setContent(page, { waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {});
    await p.evaluate(() => document.fonts && document.fonts.ready);
    await p.evaluate(() => {
      const card = document.querySelector('.card');
      for (let k = 0; k < 16 && card && card.scrollHeight > card.clientHeight + 2; k++) {
        document.querySelectorAll('.fit,.body').forEach(el => { el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * 0.94) + 'px'; });
      }
    });
    await p.screenshot({ path: outFile, type: 'png' });
  } finally { await browser.close(); }
}
export async function renderScenes(lesson, dir, sizeKey = 'vertical', root = ROOT) {
  fs.mkdirSync(dir, { recursive: true });
  const { w, h } = SIZES[sizeKey];
  const files = [];
  for (let i = 0; i < lesson.scenes.length; i++) {
    const out = path.join(dir, `scene-${String(i + 1).padStart(2, '0')}.png`);
    await renderHtml(sceneHtml(lesson, lesson.scenes[i], i, lesson.scenes.length, sizeKey, root), out, w, h);
    files.push(out);
  }
  return files;
}

// ---------- free voice-over ----------
function hasBinary(name, env = process.env) {
  try { execFileSync(name, ['--version'], { stdio: 'ignore', env }); return true; } catch (e) { return false; }
}
export function ttsCommand(textFile, outFile, { voice = DEFAULT_VOICE, rate = '+5%', env = process.env } = {}) {
  // Returns [cmd, args] for the best available free engine, or null.
  const py = env.AI_TUTOR_PYTHON || 'python3';
  return { cmd: py, args: ['-m', 'edge_tts', '--voice', voice, `--rate=${rate}`, '--file', textFile, '--write-media', outFile], engine: 'edge-tts' };
}
export function speakScene(text, outFile, opts = {}) {
  const { voice = DEFAULT_VOICE, rate = '+5%', env = process.env, log = console.log } = opts;
  const sayText = cleanSay(text);
  if (!sayText) return null;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const txt = outFile + '.txt';
  fs.writeFileSync(txt, sayText);
  const attempts = [];
  const py = env.AI_TUTOR_PYTHON || 'python3';
  attempts.push([py, ['-m', 'edge_tts', '--voice', voice, `--rate=${rate}`, '--file', txt, '--write-media', outFile], 'edge-tts (' + voice + ')']);
  for (const bin of ['espeak-ng', 'espeak']) {
    attempts.push([bin, ['-v', 'en', '-s', '165', '-w', outFile.replace(/\.(mp3|m4a|ogg)$/i, '.wav'), '-f', txt],
      'offline ' + bin + ' (robotic fallback)']);
  }
  for (const [cmd, args, label] of attempts) {
    try {
      execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, env });
      const produced = outFile.replace(/\.(mp3|m4a|ogg)$/i, '.wav');
      const file = fs.existsSync(outFile) && fs.statSync(outFile).size > 0 ? outFile : produced;
      if (fs.existsSync(file) && fs.statSync(file).size > 0) {
        if (file !== outFile) fs.renameSync(file, outFile);
        log(`Voice: ${label}`);
        return outFile;
      }
    } catch (e) { /* try the next engine */ }
  }
  log('::warning::No free TTS engine worked (install: pip install edge-tts) — this scene will be silent; its words are on screen.');
  return null;
}

// ---------- ffmpeg assembly ----------
export function segmentArgs(png, audioFile, seconds, out, sizeKey = 'vertical', env = process.env) {
  const { w, h } = SIZES[sizeKey] || SIZES.vertical;
  const dur = Number(seconds).toFixed(2);
  const fadeOut = Math.max(0, Number(seconds) - 0.35).toFixed(2);
  const args = ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-t', dur, '-i', png];
  if (audioFile) args.push('-i', audioFile);
  else args.push('-f', 'lavfi', '-t', dur, '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  const aFilter = audioFile ? '[1:a]aresample=44100,apad[a]' : '[1:a]aresample=44100[a]';
  args.push('-filter_complex',
    `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=30,` +
    `fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOut}:d=0.35,format=yuv420p[v];${aFilter}`,
    '-map', '[v]', '-map', '[a]', '-t', dur,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-tune', 'stillimage', '-r', '30',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out);
  return args;
}
export function assembleVideo({ pngs, audios, seconds, out, sizeKey = 'vertical', env = process.env, tmpDir = null, log = console.log }) {
  const ffmpeg = env.FFMPEG_PATH || 'ffmpeg';
  const work = tmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'ai-tutor-'));
  fs.mkdirSync(work, { recursive: true });
  const segments = [];
  pngs.forEach((png, i) => {
    const seg = path.join(work, `seg-${String(i + 1).padStart(2, '0')}.mp4`);
    execFileSync(ffmpeg, segmentArgs(png, audios && audios[i], seconds[i], seg, sizeKey, env), { stdio: ['ignore', 'inherit', 'inherit'] });
    segments.push(seg);
  });
  const listFile = path.join(work, 'concat.txt');
  fs.writeFileSync(listFile, segments.map(s => `file '${s.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
  const joined = path.join(work, 'joined.mp4');
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c', 'copy', '-movflags', '+faststart', joined], { stdio: ['ignore', 'inherit', 'inherit'] });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (audios && audios.some(Boolean)) {
    // One loudness pass so the voice sits at a consistent level on both apps.
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', joined,
      '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart', out], { stdio: ['ignore', 'inherit', 'inherit'] });
  } else {
    fs.copyFileSync(joined, out);
  }
  const size = fs.statSync(out).size;
  log(`Video: ${out} (${Math.round(size / 1024)} KB, ${sizeKey} ${SIZES[sizeKey].w}×${SIZES[sizeKey].h})`);
  return size;
}

// ---------- Facebook video ----------
function fbErrorMsg(j, r) {
  const e = (j && j.error) || {};
  return (e.message || ('HTTP ' + r.status)) + (e.code ? ` (code ${e.code}${e.error_subcode ? '/' + e.error_subcode : ''}${e.type ? ', ' + e.type : ''})` : '');
}
export async function postVideoToFacebook(file, message, env = process.env, fetchImpl = fetch) {
  const { id, token } = fbCreds(env);
  if (!id || !token) return { skipped: true, reason: 'FB_PAGE_ID / FB_PAGE_TOKEN not set — video made for posting by hand.' };
  const form = new FormData();
  form.append('source', new Blob([fs.readFileSync(file)], { type: 'video/mp4' }), path.basename(file));
  form.append('description', message);
  form.append('published', 'true');
  form.append('access_token', token);
  const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(id)}/videos`, { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    throw new Error('Facebook refused the video post: ' + fbErrorMsg(j, r) +
      ' — the Page token needs pages_manage_posts (docs/FACEBOOK-AUTOPOST.md, Part 5).');
  }
  return { id: j.id };
}

// ---------- ledger ----------
export const lessonKey = (date, lesson) => `${date}:${lesson.id}`;
export function loadState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; }
}
export function saveState(file, state) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n');
}

// ---------- orchestration ----------
export async function generate({ lesson, date = nepalToday(), outDir, voice = null, rate = '+5%', noVoice = false,
  square = false, env = process.env, log = console.log }) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'ai-tutor-lesson.json'), JSON.stringify({ date, ...lesson }, null, 2) + '\n');
  const script = scriptText(lesson);
  fs.writeFileSync(path.join(outDir, 'ai-tutor-script.txt'), script);
  const cap = fbCaption(lesson, date);
  fs.writeFileSync(path.join(outDir, 'ai-tutor-caption.txt'), cap + '\n');
  fs.writeFileSync(path.join(outDir, 'ai-tutor-tiktok-caption.txt'), ttCaption(cap) + '\n');

  const audios = [], seconds = [];
  let anyVoice = false;
  if (!noVoice) {
    const audioDir = path.join(outDir, 'audio');
    lesson.scenes.forEach((scene, i) => {
      const mp3 = path.join(audioDir, `scene-${String(i + 1).padStart(2, '0')}.mp3`);
      const spoken = speakScene(scene.say || scene.body || scene.heading, mp3, { voice: voice || env.AI_TUTOR_VOICE || DEFAULT_VOICE, rate, env, log });
      audios.push(spoken);
      anyVoice = anyVoice || !!spoken;
      const secs = spoken ? probeDuration(spoken, env) : null;
      seconds.push(sceneSeconds(scene, secs));
    });
    log(anyVoice ? `Voice-over ready (${lesson.scenes.length} scenes).` : 'No voice-over (silent version) — words are on screen; add a sound when posting.');
  } else {
    lesson.scenes.forEach(scene => { audios.push(null); seconds.push(sceneSeconds(scene)); });
  }
  const total = seconds.reduce((a, b) => a + b, 0);
  if (total > 90) log(`::warning::Lesson is ${Math.round(total)}s long — TikTok/Reels do best under 60–90s. Shorten the lesson text.`);

  const verticalPngs = await renderScenes(lesson, path.join(outDir, 'scenes-vertical'), 'vertical');
  const video = path.join(outDir, 'ai-tutor.mp4');
  assembleVideo({ pngs: verticalPngs, audios, seconds, out: video, sizeKey: 'vertical', env, log });
  fs.copyFileSync(verticalPngs[0], path.join(outDir, 'ai-tutor-poster.png'));

  let squareVideo = null;
  if (square) {
    const squarePngs = await renderScenes(lesson, path.join(outDir, 'scenes-square'), 'square');
    squareVideo = path.join(outDir, 'ai-tutor-square.mp4');
    assembleVideo({ pngs: squarePngs, audios, seconds, out: squareVideo, sizeKey: 'square', env, log });
  }
  return { lesson, seconds, totalSeconds: Math.round(total), video, squareVideo, caption: cap, script };
}

export async function publish({ files, lesson, date, state, stateFile, postFacebook = false, postTiktok = false,
  force = false, env = process.env, fetchImpl = fetch, log = console.log, ttState = null, onTtState = null }) {
  const key = lessonKey(date, lesson);
  const rec = { ...(state[key] || {}), title: lesson.title, source: lesson.source };
  state[key] = rec;
  const save = () => { if (stateFile) saveState(stateFile, state); };

  if (postFacebook) {
    if (rec.fbId && !force) log(`Facebook: already posted (${rec.fbId}) — not posting twice.`);
    else {
      const { id, token } = fbCreds(env);
      if (!id || !token) log('Facebook not configured (FB_PAGE_ID / FB_PAGE_TOKEN) — download the video + caption and post by hand.');
      else {
        const token2 = await pageToken(env, fetchImpl, log);
        const r = await postVideoToFacebook(files.squareVideo || files.video, files.caption, { ...env, FB_PAGE_ID: id, FB_PAGE_TOKEN: token2 }, fetchImpl);
        rec.fbId = r.id; rec.fbAt = new Date().toISOString(); save();
        log(`Facebook video posted: ${r.id}`);
      }
    }
  }
  if (postTiktok) {
    const { key: ttKey, secret } = ttCreds(env);
    if (!ttKey || !secret) log('TikTok not connected (TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET) — download ai-tutor.mp4 + caption and post by hand.');
    else if (rec.tiktokPublishId && !force) log(`TikTok: already sent (${rec.tiktokPublishId}) — not sending twice.`);
    else {
      const tok = await ttRefresh(ttState, env, fetchImpl, log);
      const cleanState = { ...tok, accessToken: undefined, accessExpires: undefined };
      if (onTtState) onTtState(cleanState); // persist renewed login before uploading
      const mode = String(env.TIKTOK_MODE || 'inbox').trim().toLowerCase() === 'direct' ? 'direct' : 'inbox';
      const r = await ttSendVideo({ token: tok.accessToken, file: files.video, mode, caption: files.caption,
        privacy: String(env.TIKTOK_PRIVACY || '').trim().toUpperCase(), fetchImpl, log });
      rec.tiktokMode = mode; rec.tiktokPublishId = r.publishId; rec.tiktokStatus = r.status;
      if (r.postId) rec.tiktokPostId = r.postId;
      rec.tiktokAt = new Date().toISOString(); save();
      log(mode === 'inbox'
        ? `TikTok: sent to inbox (${r.publishId}). Open TikTok → notification → add a sound, paste the caption → Post.`
        : `TikTok: posted (${r.publishId}${r.postId ? ', post ' + r.postId : ''}).`);
    }
  }
  save();
  return rec;
}

// ---------- CLI ----------
async function main() {
  const argv = process.argv.slice(2), get = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : ''; };
  const has = k => argv.includes(k);
  const date = get('--date') || nepalToday();
  const source = get('--source') || 'mcq';
  const index = get('--index') !== '' ? Number(get('--index')) : null;
  if (index !== null && !Number.isInteger(index)) throw new Error('--index must be a whole number');
  const outDir = path.resolve(get('--out') || 'ai-tutor-post');
  const lesson = pickLesson({ date, source, index, lessonId: get('--lesson-id') });
  console.log(`AI tutor lesson (${date}, ${lesson.source}, ${lesson.id}): ${lesson.title}`);
  console.log(lesson.scenes.map((s, i) => `  ${i + 1}. [${s.type}] ${s.heading || s.body}`).join('\n'));

  if (has('--plan-only')) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'ai-tutor-lesson.json'), JSON.stringify({ date, ...lesson }, null, 2) + '\n');
    fs.writeFileSync(path.join(outDir, 'ai-tutor-script.txt'), scriptText(lesson));
    const cap = fbCaption(lesson, date);
    fs.writeFileSync(path.join(outDir, 'ai-tutor-caption.txt'), cap + '\n');
    fs.writeFileSync(path.join(outDir, 'ai-tutor-tiktok-caption.txt'), ttCaption(cap) + '\n');
    console.log(`Plan written to ${outDir} (script + captions). Spoken words: ${lesson.scenes.reduce((a, s) => a + wordCount(s.say || ''), 0)}`);
    return;
  }

  const files = await generate({ lesson, date, outDir, voice: get('--voice') || null, noVoice: has('--no-voice'), square: has('--square') });
  console.log(`Lesson video ready: ${files.video} (~${files.totalSeconds}s)`);
  console.log(`Download/post by hand: ${files.video}${files.squareVideo ? ' + ' + files.squareVideo : ''} with ai-tutor-caption.txt`);

  const postFb = has('--post') || has('--post-facebook');
  const postTt = has('--post') || has('--post-tiktok');
  if (postFb || postTt) {
    const stateFile = get('--state-out') || path.join(outDir, 'ai-tutor-state.json');
    const stateIn = get('--state-in');
    const state = stateIn && fs.existsSync(stateIn) ? loadState(stateIn) : loadState(stateFile);
    let ttState = null;
    const ttIn = get('--tiktok-state-in') || 'tt/tiktok-state.enc';
    const { secret } = ttCreds(process.env);
    if (secret && fs.existsSync(ttIn)) ttState = openState(fs.readFileSync(ttIn, 'utf8'), secret);
    const ttOut = get('--tiktok-state-out') || '';
    const onTtState = ttOut ? (s) => { fs.writeFileSync(ttOut, sealState(s, secret) + '\n'); } : null;
    await publish({ files, lesson, date, state, stateFile, postFacebook: postFb, postTiktok: postTt,
      force: has('--force'), ttState, onTtState });
    console.log(`Ledger: ${stateFile}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => { console.error('::error::' + String(e.message || e).replace(/\r?\n/g, ' ')); process.exit(1); });
}
