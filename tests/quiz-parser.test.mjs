/**
 * quiz-parser.test.mjs — tests for the Excel→questions parser.
 *
 * Loads the pure parser from quiz-parser.js (the same file the browser loads),
 * feeds it a real 2-D cell array derived from live-quiz-template.xlsx (see
 * tools/make_template.py), and exercises edge cases: answer formats (A/B/C/D,
 * 1-4, 0-3, option text), header aliases, blank-row skipping, missing columns,
 * and row-level validation errors.
 *
 *   node tests/quiz-parser.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// quiz-parser.js is a plain script that attaches QuizParser to globalThis.
// Under Node ESM we execute it by importing it (its top-level IIFE runs).
import '../quiz-parser.js';
const { parseQuestionsFromRows, normaliseAnswer, findColIdx, COL_ALIASES } = globalThis.QuizParser;

// Real fixture: rows read back from live-quiz-template.xlsx by openpyxl.
const fixtureRows = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'template-rows.json'), 'utf8')
);

// ── End-to-end: real .xlsx → rows → parser ────────────────────────────────
test('parses the template .xlsx fixture into 3 valid questions', () => {
  const { questions, errors } = parseQuestionsFromRows(fixtureRows);
  assert.equal(errors.length, 0, 'no errors: ' + JSON.stringify(errors));
  assert.equal(questions.length, 3);
  assert.equal(questions[0].question, 'Which drug class is first-line for essential hypertension?');
  assert.deepEqual(questions[0].options, ['Thiazide diuretics', 'Nitrates', 'Statins', 'SSRIs']);
  assert.equal(questions[0].answer, 0);            // 'A' → 0
  assert.equal(questions[0].explanation.includes('Thiazides'), true);
  assert.equal(questions[1].answer, 1);            // 'B' → 1
  assert.equal(questions[2].answer, 1);            // 2 (one-based) → 1
});

// ── Answer normalisation ──────────────────────────────────────────────────
test('normaliseAnswer: letter A-D', () => {
  assert.equal(normaliseAnswer('A', ['a','b','c','d']), 0);
  assert.equal(normaliseAnswer('b', ['a','b','c','d']), 1);
  assert.equal(normaliseAnswer('D', ['a','b','c','d']), 3);
});
test('normaliseAnswer: one-based 1-4', () => {
  assert.equal(normaliseAnswer(1, ['a','b','c','d']), 0);
  assert.equal(normaliseAnswer('3', ['a','b','c','d']), 2);
  assert.equal(normaliseAnswer(4, ['a','b','c','d']), 3);
});
test('normaliseAnswer: bare numbers 1-4 are one-based (Excel convention), 0 is zero-based', () => {
  // 1-4 mean "the 1st / 2nd / 3rd / 4th option" → indices 0-3
  assert.equal(normaliseAnswer(1, ['a','b','c','d']), 0);
  assert.equal(normaliseAnswer('2', ['a','b','c','d']), 1);
  assert.equal(normaliseAnswer(3, ['a','b','c','d']), 2);
  assert.equal(normaliseAnswer(4, ['a','b','c','d']), 3);
  // 0 is the only unambiguous zero-based value (a bare 1,2,3 collides with one-based)
  assert.equal(normaliseAnswer(0, ['a','b','c','d']), 0);
});
test('normaliseAnswer: option text match (case-insensitive)', () => {
  assert.equal(normaliseAnswer('Acetylcysteine', ['Naloxone','Acetylcysteine','Flumazenil','Atropine']), 1);
  assert.equal(normaliseAnswer('acetylcysteine', ['Naloxone','Acetylcysteine','Flumazenil','Atropine']), 1);
});
test('normaliseAnswer: invalid → -1', () => {
  assert.equal(normaliseAnswer('', ['a','b','c','d']), -1);
  assert.equal(normaliseAnswer(null, ['a','b','c','d']), -1);
  assert.equal(normaliseAnswer('E', ['a','b','c','d']), -1);
  assert.equal(normaliseAnswer(5, ['a','b','c','d']), -1);
  assert.equal(normaliseAnswer('not-an-option', ['a','b','c','d']), -1);
});

// ── Header alias tolerance ────────────────────────────────────────────────
test('accepts alternative header names (optionA, optionB, … + correct + rationale)', () => {
  const rows = [
    ['Question', 'optionA', 'optionB', 'optionC', 'optionD', 'correct', 'rationale'],
    ['Q1?', 'a', 'b', 'c', 'd', 'C', 'because'],
  ];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions.length, 1);
  assert.equal(questions[0].answer, 2);
  assert.equal(questions[0].explanation, 'because');
});
test('header case and spacing are ignored', () => {
  const rows = [
    ['  Question  ', ' a ', ' B ', ' c ', ' D ', ' Answer ', ' Explanation '],
    ['Q?', '1', '2', '3', '4', 'd', 'why'],
  ];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions[0].answer, 3);
});

// ── Blank-row skipping ────────────────────────────────────────────────────
test('blank rows in the middle are skipped, not counted as errors', () => {
  const rows = [
    ['question', 'A', 'B', 'C', 'D', 'answer', 'explanation'],
    ['Q1', 'a', 'b', 'c', 'd', 'A', ''],
    ['', '', '', '', '', '', ''],          // blank
    [null, null, null, null, null, null, null], // blank
    ['Q2', 'a', 'b', 'c', 'd', 'B', ''],
  ];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions.length, 2);
});

// ── Missing required columns ─────────────────────────────────────────────
test('missing question column is reported', () => {
  const { questions, errors } = parseQuestionsFromRows([['A','B','C','D','answer'], ['a','b','c','d','A']]);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('question'));
});
test('missing an option column is reported', () => {
  const { questions, errors } = parseQuestionsFromRows([['question','A','B','C','answer'], ['q','a','b','c','A']]);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('options A/B/C/D'));
});
test('missing answer column is reported', () => {
  const { questions, errors } = parseQuestionsFromRows([['question','A','B','C','D'], ['q','a','b','c','d']]);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('answer'));
});
test('empty sheet is reported', () => {
  const { questions, errors } = parseQuestionsFromRows([]);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('empty'));
});

// ── Row-level validation ─────────────────────────────────────────────────
test('empty question text is skipped with a row error', () => {
  const rows = [['question','A','B','C','D','answer','explanation'], ['', 'a','b','c','d','A','']];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(questions.length, 0);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('Row 2'));
});
test('empty option is skipped with a row error', () => {
  const rows = [['question','A','B','C','D','answer','explanation'], ['q','a','','c','d','A','']];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('Row 2'));
});
test('invalid answer is skipped with a row error', () => {
  const rows = [['question','A','B','C','D','answer','explanation'], ['q','a','b','c','d','E','']];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(questions.length, 0);
  assert.ok(errors[0].includes('Row 2') && errors[0].includes('answer'));
});

// ── Optional explanation ─────────────────────────────────────────────────
test('explanation column is optional', () => {
  const rows = [['question','A','B','C','D','answer'], ['q','a','b','c','d','A']];
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions[0].explanation, null);
});
test('empty explanation becomes null, not empty string', () => {
  const rows = [['question','A','B','C','D','answer','explanation'], ['q','a','b','c','d','A','']];
  const { questions } = parseQuestionsFromRows(rows);
  assert.equal(questions[0].explanation, null);
});

// ── Larger synthetic batch ───────────────────────────────────────────────
test('a 20-question batch parses with correct answers', () => {
  const rows = [['question','A','B','C','D','answer','explanation']];
  for (let i = 0; i < 20; i++) {
    rows.push([`Q${i+1}`, 'a','b','c','d', ['A','B','C','D'][i % 4], `exp ${i+1}`]);
  }
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions.length, 20);
  for (let i = 0; i < 20; i++) assert.equal(questions[i].answer, i % 4);
});

console.log('Running quiz-parser test suite (Excel → questions)…');
