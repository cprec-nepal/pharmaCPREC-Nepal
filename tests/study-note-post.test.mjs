import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickNote, noteCaption, noteHtml } from '../tools/study-note-post.mjs';

const notes = JSON.parse(fs.readFileSync(new URL('../social/study-notes.json', import.meta.url)));
test('study notes rotate daily with references and inclusive branding', () => {
  assert.equal(notes.length, 7);
  assert.notEqual(pickNote(notes, '2026-12-16').title, pickNote(notes, '2026-12-17').title);
  assert.equal(pickNote(notes, '2026-12-16').title, pickNote(notes, '2026-12-23').title);
  for (const note of notes) {
    assert.equal(note.points.length, 3);
    assert.match(noteCaption(note), /github\.com\/cprec-nepal\/pharmaCPREC-Nepal\/blob\/main\//);
    assert.match(noteHtml(note), /PHARMACY STUDY NOTE/);
    assert.doesNotMatch(noteCaption(note) + noteHtml(note), /B\.?\s*Pharm/i);
  }
  assert.match(noteHtml({ title: '<script>', points: ['a & b'] }), /&lt;script&gt;/);
});
