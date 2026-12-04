/**
 * quiz-parser.js — pure Excel/CSV → question-object parser for the live quiz.
 *
 * Single source of truth: loaded by live-quiz.html in the browser AND imported
 * by tests/quiz-parser.test.mjs in Node. Works as a browser global (QuizParser)
 * and under Node ESM (sets globalThis.QuizParser when executed).
 *
 * No DOM, no SheetJS dependency inside this file — callers pass it a 2-D array
 * of cells (rows), which SheetJS produces in the browser and the xlsx package
 * produces in Node. Keeping this dependency-free makes it trivially testable.
 */
(function () {
  // Acceptable header names (case-insensitive, spaces ignored) for each field.
  const COL_ALIASES = {
    question: ['question', 'q', 'prompt', 'stem', 'questiontext'],
    A: ['a', 'optiona', 'opt_a', 'option a', 'choicea', 'choice1', 'option1', '1'],
    B: ['b', 'optionb', 'opt_b', 'option b', 'choiceb', 'choice2', 'option2', '2'],
    C: ['c', 'optionc', 'opt_c', 'option c', 'choicec', 'choice3', 'option3', '3'],
    D: ['d', 'optiond', 'opt_d', 'option d', 'choiced', 'choice4', 'option4', '4'],
    answer: ['answer', 'correct', 'correctanswer', 'key', 'ans', 'rightanswer', 'right'],
    explanation: ['explanation', 'reason', 'rationale', 'exp', 'why', 'explanationtext'],
  };

  function findColIdx(headers, aliases) {
    const norm = headers.map(h => String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, ''));
    for (const a of aliases) {
      const i = norm.indexOf(a);
      if (i >= 0) return i;
    }
    return -1;
  }

  // Normalise the answer cell to a 0-based option index.
  // Accepts: 'A'/'a' .. 'D'/'d' ; 1-4 (one-based) ; 0-3 (zero-based) ;
  // or the exact text of one of the options (case-insensitive).
  function normaliseAnswer(raw, options) {
    if (raw === null || raw === undefined || raw === '') return -1;
    const s = String(raw).trim();
    if (!s) return -1;
    const up = s.toUpperCase();
    if (/^[A-D]$/.test(up)) return up.charCodeAt(0) - 65;        // A→0 … D→3
    const n = Number(s);
    if (!isNaN(n)) {
      if (n >= 1 && n <= 4) return n - 1;                         // 1-4 → 0-3
      if (n >= 0 && n <= 3) return n;                             // 0-3 → as-is
    }
    const idx = options.findIndex(o => String(o).trim().toLowerCase() === s.toLowerCase());
    return idx;
  }

  // Parse a 2-D array of cells (row 0 = headers) into validated question objects.
  // Returns { questions: [{question, options[4], answer(0-3), explanation|null}], errors: [] }.
  function parseQuestionsFromRows(rows) {
    const errors = [];
    const questions = [];
    if (!rows || !rows.length) return { questions, errors: ['The sheet is empty.'] };

    const headers = rows[0];
    const iQ = findColIdx(headers, COL_ALIASES.question);
    const iA = findColIdx(headers, COL_ALIASES.A);
    const iB = findColIdx(headers, COL_ALIASES.B);
    const iC = findColIdx(headers, COL_ALIASES.C);
    const iD = findColIdx(headers, COL_ALIASES.D);
    const iAns = findColIdx(headers, COL_ALIASES.answer);
    const iExp = findColIdx(headers, COL_ALIASES.explanation);

    const missing = [];
    if (iQ < 0) missing.push('question');
    if (iA < 0 || iB < 0 || iC < 0 || iD < 0) missing.push('options A/B/C/D');
    if (iAns < 0) missing.push('answer');
    if (missing.length) {
      return { questions, errors: ['Missing required column(s): ' + missing.join(', ') +
        '. Expected headers: question, A, B, C, D, answer, explanation (see the template).'] };
    }

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every(c => c === null || c === undefined || String(c).trim() === '')) continue; // skip blank rows
      const question = String(row[iQ] == null ? '' : row[iQ]).trim();
      const options = [iA, iB, iC, iD].map(i => String(row[i] == null ? '' : row[i]).trim());
      const answer = normaliseAnswer(row[iAns], options);
      const explanation = iExp >= 0 ? String(row[iExp] == null ? '' : row[iExp]).trim() : '';
      const rowNum = r + 1; // 1-based spreadsheet row (header is row 1)
      if (!question) { errors.push('Row ' + rowNum + ': empty question.'); continue; }
      if (options.some(o => !o)) { errors.push('Row ' + rowNum + ': one or more options are empty.'); continue; }
      if (answer < 0 || answer > 3) { errors.push('Row ' + rowNum + ': answer "' + row[iAns] + '" is not A-D / 1-4 / 0-3 or matching option text.'); continue; }
      questions.push({ question, options, answer, explanation: explanation || null });
    }
    return { questions, errors };
  }

  const api = { COL_ALIASES, findColIdx, normaliseAnswer, parseQuestionsFromRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; // CommonJS fallback
  globalThis.QuizParser = api;
})();
