#!/usr/bin/env python3
"""
Generate the live-quiz Excel template and a parser fixture.

1. Writes live-quiz-template.xlsx with the expected headers + example rows.
2. Reads it back with openpyxl and dumps the 2-D cell array to
   tests/fixtures/template-rows.json — a real fixture derived from an actual
   .xlsx file, used by tests/quiz-parser.test.mjs to prove the parser handles
   genuine spreadsheet output.
"""
import json
from pathlib import Path
from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from openpyxl.styles import Font

ROOT = Path(__file__).resolve().parent.parent  # repo root (this file lives in tools/)
TEMPLATE = ROOT / "live-quiz-template.xlsx"
FIXTURE_DIR = ROOT / "tests" / "fixtures"
FIXTURE = FIXTURE_DIR / "template-rows.json"

HEADERS = ["question", "A", "B", "C", "D", "answer", "explanation"]
ROWS = [
    [
        "Which drug class is first-line for essential hypertension?",
        "Thiazide diuretics", "Nitrates", "Statins", "SSRIs", "A",
        "Thiazides are recommended as initial therapy for uncomplicated hypertension.",
    ],
    [
        "The antidote for paracetamol (acetaminophen) overdose is:",
        "Naloxone", "Acetylcysteine", "Flumazenil", "Atropine", "B",
        "IV acetylcysteine replenishes glutathione and prevents hepatotoxicity.",
    ],
    [
        "Metformin is primarily used to treat:",
        "Type 1 diabetes", "Type 2 diabetes", "Hyperthyroidism", "Osteoporosis", 2,
        "Metformin reduces hepatic glucose output; first-line for type 2 diabetes.",
    ],
]


def write_template():
    wb = Workbook()
    ws = wb.active
    ws.title = "Questions"
    ws.append(HEADERS)
    for r in ROWS:
        ws.append(r)
    widths = [46, 22, 22, 22, 22, 10, 52]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for cell in ws[1]:
        cell.font = Font(bold=True)
    wb.save(TEMPLATE)
    print(f"template written: {TEMPLATE} ({TEMPLATE.stat().st_size} bytes)")


def dump_fixture():
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    wb = load_workbook(TEMPLATE, data_only=True)
    ws = wb.active
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append([("" if c is None else c) for c in row])
    FIXTURE.write_text(json.dumps(rows, ensure_ascii=False, indent=2))
    print(f"fixture written: {FIXTURE} ({len(rows)} rows, {len(rows[0])} cols)")


if __name__ == "__main__":
    write_template()
    dump_fixture()
