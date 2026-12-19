import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickNote, noteCaption, noteHtml } from '../tools/study-note-post.mjs';

const notes = JSON.parse(fs.readFileSync(new URL('../social/study-notes.json', import.meta.url)));
test('study notes rotate daily with inclusive branding', () => {
  assert.equal(notes.length, 7);
  assert.notEqual(pickNote(notes, '2026-12-16').title, pickNote(notes, '2026-12-17').title);
  assert.equal(pickNote(notes, '2026-12-16').title, pickNote(notes, '2026-12-23').title);
  for (const note of notes) {
    assert.equal(note.points.length, 3);
    assert.match(noteHtml(note), /PHARMACY STUDY NOTE/);
    assert.doesNotMatch(noteCaption(note) + noteHtml(note), /B\.?\s*Pharm/i);
  }
  assert.match(noteHtml({ title: '<script>', points: ['a & b'] }), /&lt;script&gt;/);
});

// The lecture PDFs behind the notes are private source material. Neither the
// Facebook caption nor the rendered image may name, link or otherwise reveal
// them — not even if a note object still carries source/page fields.
test('study-note posts never publish the private source', () => {
  for (const note of notes) {
    assert.equal(note.source, undefined, 'public notes file must not carry source references');
    assert.equal(note.page, undefined, 'public notes file must not carry source references');
  }
  const leaky = { title: 'T', points: ['p'], source: '01_Private_Lecture.pdf', page: 3 };
  for (const note of [...notes, leaky]) {
    const published = noteCaption(note) + noteHtml(note);
    assert.doesNotMatch(published, /Source:/i);
    assert.doesNotMatch(published, /github\.com/i);
    assert.doesNotMatch(published, /\.pdf/i);
    assert.doesNotMatch(published, /#page=/i);
    assert.doesNotMatch(published, /Private_Lecture/);
  }
  assert.match(noteCaption(notes[0]), new RegExp(`More practice: https://`));
});
