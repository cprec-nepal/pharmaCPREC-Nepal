// AI tutor videos (tools/ai-tutor-video.mjs) — lesson building, scripts,
// durations, captions, scene HTML and ffmpeg args. No network, no Chrome;
// the ffmpeg integration test skips itself when ffmpeg is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as at from '../tools/ai-tutor-video.mjs';
import { order, loadPool, questionAt } from '../tools/daily-post.mjs';

const MCQ = {
  q: 'Drug of choice for anaphylactic shock is',
  options: ['Adrenaline', 'Atropine', 'Hydrocortisone', 'Diphenhydramine'],
  answer: 'A',
  explanation: 'Adrenaline is first line in anaphylaxis. Antihistamines and steroids are only add-ons.',
  subject: 'Pharmacology',
};

test('mcq lesson: hook (question + options) → why → answer reveal → tip → CTA', () => {
  const l = at.buildMcqLesson(MCQ, { index: 3 });
  assert.equal(l.source, 'mcq');
  const types = l.scenes.map(s => s.type);
  assert.equal(types[0], 'hook');
  assert.deepEqual(l.scenes[0].options, MCQ.options);
  assert.match(l.scenes[0].say, /comment your answer/i);
  const ans = l.scenes.find(s => s.type === 'answer');
  assert.equal(ans.answer, 'A) Adrenaline');
  assert.ok(l.scenes.some(s => s.type === 'concept' && /first line/i.test(s.body)));
  assert.ok(!l.scenes.some(s => s.type === 'concept' && s.heading && s.body.startsWith(s.heading)), 'concept heading must not duplicate the body');
  assert.equal(types.at(-1), 'cta');
  assert.ok(l.scenes.some(s => s.type === 'tip'));
  // spoken text is voice-clean: no markdown, no subscript glyphs
  for (const s of l.scenes) assert.doesNotMatch(s.say, /\*\*|[₅₀₁₂×]/);
  // the hook must not give the answer away before the reveal scene spoken text?
  // (it necessarily lists the options; the reveal line itself comes later)
  const revealAt = l.scenes.findIndex(s => s.type === 'answer');
  assert.ok(l.scenes.slice(0, revealAt).every(s => !/the answer is/i.test(s.say)));
  assert.match(l.scenes[revealAt].say, /the answer is a/i);
});

test('mcq lesson with no explanation still teaches the answer line', () => {
  const l = at.buildMcqLesson({ ...MCQ, explanation: '' }, { index: 0 });
  assert.ok(l.scenes.some(s => s.type === 'concept'));
  assert.match(l.scenes.find(s => s.type === 'answer').say, /adrenaline/i);
});

test('note lesson: every study point becomes a scene, then recap + CTA', () => {
  const note = { title: 'Potency and efficacy', points: ['Potency is about EC50.', 'Efficacy is Emax.', 'Antagonists shift curves.'] };
  const l = at.buildNoteLesson(note, 2);
  assert.equal(l.id, 'note-2');
  assert.equal(l.scenes.filter(s => s.type === 'concept').length, 3);
  assert.match(l.scenes[1].body, /Potency/);
  assert.equal(l.scenes.at(-1).type, 'cta');
});

test('custom lessons: seed file validates; say defaults to heading+body; CTA appended', () => {
  const lessons = at.loadCustomLessons();
  assert.ok(lessons.length >= 3, `seed lessons ${lessons.length}`);
  for (const l of lessons) {
    for (const s of l.scenes) assert.ok(at.wordCount(s.say) > 0, `${l.id} scene has spoken text`);
    assert.equal(l.scenes.at(-1).type, 'cta');
  }
  const one = at.buildCustomLesson({ id: 'x1', title: 'T', scenes: [{ heading: 'Hello', body: '**Bold** fact' }] });
  assert.equal(one.scenes[0].say, 'Hello. Bold fact');
  assert.throws(() => at.buildCustomLesson({ id: '', title: '', scenes: [] }), /Invalid AI-tutor lesson/);
  assert.throws(() => at.buildCustomLesson({ id: 'y', title: 'T', scenes: [{ heading: 'H', options: ['a', 'b'] }] }), /exactly 4/);
});

test('pickLesson mcq: deterministic per date, in-pool, and not that day’s QOTD questions', () => {
  const a = at.pickLesson({ date: '2027-02-11', source: 'mcq' });
  const b = at.pickLesson({ date: '2027-02-11', source: 'mcq' });
  assert.equal(a.question.q, b.question.q);
  const list = order(loadPool());
  const n = 1000; // far-future day number is fine; compare against pool membership instead
  assert.ok(list.some(q => q.q === a.question.q));
  const day = Math.round((Date.parse('2027-02-11T00:00:00Z') - Date.parse('2026-11-27T00:00:00Z')) / 86400000);
  const todays = new Set([questionAt(list, 2 * day).q, questionAt(list, 2 * day + 1).q]);
  assert.ok(!todays.has(a.question.q), 'tutor lesson differs from both QOTD posts that day');
  assert.equal(at.pickLesson({ date: '2027-02-11', source: 'note', index: 1 }).id, 'note-1');
  assert.throws(() => at.pickLesson({ date: '11-02-2027', source: 'mcq' }), /Invalid date/);
});

test('splitSentences / chunkSentences / cleanSay', () => {
  assert.deepEqual(at.splitSentences('One dose. Two doses! 0.5 mg works? Yes.'), ['One dose.', 'Two doses!', '0.5 mg works?', 'Yes.']);
  assert.ok(at.chunkSentences(at.splitSentences('A sentence here. Another one follows. And a third.'), 5).length >= 2);
  assert.match(at.cleanSay('Emax × EC₅₀ — see **note**'), /Emax x EC50, see note/);
});

test('durations: spoken words → seconds, hook scene gets reading time, audio wins', () => {
  assert.ok(at.estimateSeconds('word '.repeat(50)) > 15);
  assert.equal(at.sceneSeconds({ type: 'concept', say: 'short' }, 4.2), 4.9);
  assert.ok(at.sceneSeconds({ type: 'hook', say: 'short', options: ['a', 'b', 'c', 'd'] }, 2) >= 5);
  assert.equal(at.parseDuration('  Duration: 00:00:37.44, start: 0'), 37.44);
  assert.equal(at.parseDuration('no duration here'), null);
});

test('captions and script: site, email, hashtags, answer reveal; nothing private', () => {
  const l = at.buildMcqLesson(MCQ, { index: 1 });
  const cap = at.fbCaption(l, '2027-01-05');
  assert.ok(cap.includes('https://aushadhi.cprecnepal.org.np'));
  assert.ok(cap.includes('support@aushadhi.cprecnepal.org.np'));
  assert.match(cap, /#CPRECNepal/);
  assert.ok(cap.includes('✅ A) Adrenaline'));
  const s = at.scriptText(l);
  assert.match(s, /Scene 1 \[hook\]/);
  assert.ok(s.includes('Adrenaline'));
  assert.doesNotMatch(cap + s, /lec(ture)?\s*(pdf|note)s?\s*(file|source)|\.pdf/i);
});

test('scene HTML: 9:16 and square, escaped, logo embedded, progress + site shown', () => {
  const l = at.buildMcqLesson({ ...MCQ, q: '<script>alert(1)</script> dose?' }, { index: 0 });
  for (const size of ['vertical', 'square']) {
    const h = at.sceneHtml(l, l.scenes[0], 0, l.scenes.length, size);
    assert.ok(!h.includes('<script>alert(1)</script>'));
    assert.ok(h.includes('&lt;script&gt;'));
    assert.match(h, /src="data:image\/png;base64,/);
    assert.ok(h.includes('aushadhi.cprecnepal.org.np'));
    assert.ok(h.includes('AI TUTOR LESSON'));
    assert.match(h, size === 'square' ? /width:1080px;height:1080px/ : /width:1080px;height:1920px/);
  }
  const ans = at.sceneHtml(l, l.scenes.find(s => s.type === 'answer'), 2, l.scenes.length, 'vertical');
  assert.match(ans, /A\) Adrenaline/);
});

test('ffmpeg segment args: size, fades, loudness-ready audio map', () => {
  const args = at.segmentArgs('in.png', 'voice.mp3', 5, 'out.mp4', 'vertical', {});
  const joined = args.join(' ');
  assert.match(joined, /scale=1080:1920/);
  assert.match(joined, /fade=t=in/);
  assert.match(joined, /fade=t=out:st=4\.65/);
  assert.match(joined, /apad/);
  assert.match(joined, /libx264/);
  const silent = at.segmentArgs('in.png', null, 4, 'out.mp4', 'square', {});
  assert.match(silent.join(' '), /anullsrc/);
  assert.match(silent.join(' '), /scale=1080:1080/);
});

test('ledger key + state round-trip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'at-'));
  const f = path.join(dir, 'state.json');
  const st = {}; st[at.lessonKey('2027-01-01', { id: 'mcq-3' })] = { fbId: '1_2' };
  at.saveState(f, st);
  assert.equal(at.loadState(f)['2027-01-01:mcq-3'].fbId, '1_2');
  assert.deepEqual(at.loadState(path.join(dir, 'missing.json')), {});
});

test('facebook video post: hits /videos with the file as source (mocked)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atv-'));
  const mp4 = path.join(dir, 'ai-tutor.mp4');
  fs.writeFileSync(mp4, Buffer.alloc(2048, 1));
  const calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push({ url, body: opt.body });
    return { ok: true, status: 200, json: async () => ({ id: 'page_99' }) };
  };
  const r = await at.postVideoToFacebook(mp4, 'caption here', { FB_PAGE_ID: '123', FB_PAGE_TOKEN: 'tok' }, fetchImpl);
  assert.equal(r.id, 'page_99');
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/123/videos');
  assert.equal(calls[0].body.get('description'), 'caption here');
  assert.equal(calls[0].body.get('published'), 'true');
  const got = calls[0].body.get('source');
  assert.equal(got.name, 'ai-tutor.mp4');
  assert.equal(got.type, 'video/mp4');
  await assert.rejects(at.postVideoToFacebook(mp4, 'x', { FB_PAGE_ID: '1', FB_PAGE_TOKEN: 't' },
    async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'bad token', code: 190 } }) })), /refused the video post: bad token \(code 190\)/);
});

function ffmpegPath() {
  const p = process.env.FFMPEG_PATH || 'ffmpeg';
  try { execFileSync(p, ['-version'], { stdio: 'ignore' }); return p; } catch (e) { return ''; }
}
test('assemble: PNGs + voice mp3 → 1080x1920 h264/aac mp4 (skipped without ffmpeg)', { skip: !ffmpegPath() && 'ffmpeg not installed' }, () => {
  const ff = ffmpegPath();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atasm-'));
  const pngs = [], audios = [], seconds = [];
  for (let i = 0; i < 2; i++) {
    const png = path.join(dir, `s${i}.png`);
    execFileSync(ff, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0xeef6ff:s=1080x1920`, '-frames:v', '1', png]);
    const mp3 = path.join(dir, `a${i}.mp3`);
    execFileSync(ff, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${440 + i * 110}:duration=1.2`, mp3]);
    pngs.push(png); audios.push(mp3); seconds.push(2.2);
  }
  const out = path.join(dir, 'out.mp4');
  at.assembleVideo({ pngs, audios, seconds, out, sizeKey: 'vertical', env: { FFMPEG_PATH: ff }, log: () => {} });
  let info = '';
  try { execFileSync(ff, ['-i', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { info = String(e.stderr); }
  assert.match(info, /Video: h264.*1080x1920/);
  assert.match(info, /Audio: aac/);
  assert.ok(at.probeDuration(out, { FFMPEG_PATH: ff, FFPROBE_PATH: path.join(path.dirname(ff), 'ffprobe') }) > 3);
});
