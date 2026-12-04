/**
 * xlsx-rows.test.mjs — the in-house .xlsx/.csv reader that replaced SheetJS (v3.54).
 *
 * Uses the same vendor/jszip.min.js the browser loads. Checks:
 *  - live-quiz-template.xlsx reads back exactly as openpyxl reads it
 *    (tests/fixtures/template-rows.json), and parses into 3 questions;
 *  - an Excel-style workbook (shared strings, rich text + phonetic runs,
 *    formula cached values, booleans, errors, escaped CR, the first tab living
 *    at a non-default path) and an openpyxl workbook (inline strings, Nepali
 *    text, blank rows, gaps) both come out right;
 *  - CSV quoting, BOM, CRLF and ';' delimiters.
 *
 *   node --test tests/xlsx-rows.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../xlsx-rows.js';
import '../quiz-parser.js';

const { fromXlsx, fromCsv, colIndex } = globalThis.XlsxRows;
const { parseQuestionsFromRows } = globalThis.QuizParser;
const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root));

// The vendored JSZip is a UMD script; load it as CommonJS from a temp copy.
const tmp = join(tmpdir(), 'jszip-test-' + process.pid + '.cjs');
writeFileSync(tmp, read('vendor/jszip.min.js'));
const JSZip = createRequire(import.meta.url)(tmp);
rmSync(tmp);

test('template .xlsx reads exactly like openpyxl and parses into 3 questions', async () => {
  const rows = await fromXlsx(read('live-quiz-template.xlsx'), JSZip);
  assert.deepEqual(rows, JSON.parse(read('tests/fixtures/template-rows.json')));
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(errors.length, 0);
  assert.equal(questions.length, 3);
  assert.deepEqual(questions.map(q => q.answer), [0, 1, 1]);
});

test('Excel-style workbook: shared strings, rich text, formulas, booleans, first tab at a custom path', async () => {
  const rows = await fromXlsx(read('tests/fixtures/excel-style.xlsx'), JSZip);
  assert.deepEqual(rows[0], ['question', 'A', 'B', 'C', 'D', 'answer', 'explanation']);
  assert.deepEqual(rows[1], ['Drug of choice for anaphylaxis?', 'Adrenaline & fluids', 'Hydrocortisone', 'Antihistamine', 42.5, 1, 'Line one\r\nline two']);
  assert.equal(rows.length, 3, 'row 3 (only empty cells) dropped');
  assert.deepEqual(rows[2], [true, '', '#N/A', '', '', '', '']);
  assert.ok(!JSON.stringify(rows).includes('PHONETIC'), 'phonetic hints skipped');
  assert.ok(!JSON.stringify(rows).includes('WRONG SHEET'), 'takes the first tab, not sheet1.xml');
});

test('openpyxl workbook: inline strings, Nepali text, blank rows, gaps', async () => {
  const rows = await fromXlsx(read('tests/fixtures/tricky.xlsx'), JSZip);
  assert.equal(rows[1][0], 'Which is NOT an NSAID?');
  assert.equal(rows[1][6], 'Paracetamol & NSAIDs < differ > in "anti-inflammatory" effect.');
  assert.deepEqual(rows[2], ['औषधि ऐन कहिले जारी भयो?', '२०३५', '२०४५', '२०५५', '२०६५', 1, '']);
  assert.deepEqual(rows[3], ['Gap row with only some cells', '', 'x', '', '', 0.5, '']);
  assert.equal(rows.length, 5, 'blank rows dropped');
  const { questions, errors } = parseQuestionsFromRows(rows);
  assert.equal(questions.length, 3);
  assert.equal(questions[0].answer, 2);
  assert.equal(questions[1].options[0], '२०३५');
  assert.equal(questions[2].answer, 3, "'d' → 3");
  assert.equal(errors.length, 1, 'gap row reported, not crashed: ' + errors.join(' | '));
});

test('non-xlsx data gives a clear error', async () => {
  await assert.rejects(fromXlsx(new TextEncoder().encode('question,A,B'), JSZip), /not an \.xlsx file/);
});

test('CSV: quotes, escaped quotes, newlines in cells, BOM, CRLF, semicolons', () => {
  const rows = fromCsv('\uFEFFquestion,A,B,C,D,answer\r\n"Say ""hi"", then\nwave",1,2,3,4,A\r\n\r\n,,,,,\r\nx,a,b,c,d,2');
  assert.deepEqual(rows, [
    ['question', 'A', 'B', 'C', 'D', 'answer'],
    ['Say "hi", then\nwave', '1', '2', '3', '4', 'A'],
    ['x', 'a', 'b', 'c', 'd', '2'],
  ]);
  assert.deepEqual(fromCsv('question;A;B\nq;1,5;2'), [['question', 'A', 'B'], ['q', '1,5', '2']]);
});

test('column letters', () => {
  assert.equal(colIndex('A1'), 0);
  assert.equal(colIndex('Z9'), 25);
  assert.equal(colIndex('AA10'), 26);
  assert.equal(colIndex('XFD1'), 16383);
});
