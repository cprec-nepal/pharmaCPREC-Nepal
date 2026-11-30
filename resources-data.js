/* CPREC Nepal — Study Materials registry (source of truth: GitHub)
   To add a resource: drop the PDF in /pdfs/, then append one entry here.
   Fields: id (unique), title, category, file (under pdfs/), desc, pages (optional)
   Optional: quiz (set name) links a model set to its quiz bank. */
window.PDF_BASE = "pdfs/";
window.PDF_REMOTE_BASE = "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/";
window.STUDY_RESOURCES = [
  {
    id: "npc-mcqs-100",
    title: "NPC License Exam MCQs (100 with explanations)",
    category: "Model Sets",
    file: "npc-mcqs-100.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/npc-mcqs-100.pdf",
    desc: "Nepal Pharmacy Council license exam question collection — 100 MCQs with detailed answers. Also playable as a quiz: Set NPC.",
    pages: 16,
    quiz: "NPC"
  },
  {
    id: "model-questions-pharmacists",
    title: "Model Questions (MCQs) — Pharmacists",
    category: "Model Sets",
    file: "model-questions-pharmacists.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/model-questions-pharmacists.pdf",
    desc: "275 model questions for Pharmacists (by Nabin Bista, corrected edition). Playable as a quiz: Set Model Questions.",
    pages: 31,
    quiz: "Model Questions"
  },
  {
    id: "final-hour-revision",
    title: "Final Hour Revision — Past Exam Questions (B.Pharm)",
    category: "Model Sets",
    file: "final-hour-revision-bpharm.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/final-hour-revision-bpharm.pdf",
    desc: "204 past-exam revision questions across pharmaceutics, pharmacology, analysis, law & practice. Playable as a quiz: Set Final Hour Revision.",
    pages: 45,
    quiz: "Final Hour Revision"
  },
  {
    id: "social-pharmacy-mcqs",
    title: "Social Pharmacy MCQs (with answer keys)",
    category: "Model Sets",
    file: "social-pharmacy-mcqs.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/social-pharmacy-mcqs.pdf",
    desc: "52 Social Pharmacy MCQs with explicit answer keys from the source. Playable as a quiz: Set Social Pharmacy.",
    pages: 9,
    quiz: "Social Pharmacy"
  },
  {
    id: "mcq-uv-spectroscopy",
    title: "UV Spectroscopy MCQs",
    category: "Model Sets",
    file: "mcq-uv-spectroscopy.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/mcq-uv-spectroscopy.pdf",
    desc: "15 MCQs on UV spectroscopy (Pharma Solution Nepal). Playable as a quiz: Set UV Spectroscopy.",
    pages: 3,
    quiz: "UV Spectroscopy"
  },
  {
    id: "b-pharm-syllabus",
    title: "B.Pharm Syllabus",
    category: "Syllabus",
    file: "b-pharm-syllabus.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/b-pharm-syllabus.pdf",
    desc: "Pharmaceutical analysis & instrumentation and related subject outlines for the B.Pharm license exam.",
    pages: 9
  },
  {
    id: "pharmacy-final-touch",
    title: "Pharmacy License Exam Preparation — Final Touch (B.Pharm)",
    category: "Notes",
    file: "pharmacy-final-touch-b-pharmacy.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/pharmacy-final-touch-b-pharmacy.pdf",
    desc: "Full preparation book by Nabin Bista (Pharma Info Nepal). Chapter 1 (59 MCQs) is playable as a quiz: Set Final Touch; more chapters coming.",
    pages: 156,
    quiz: "Final Touch"
  },
  {
    id: "last-minute-pharmacist",
    title: "Last Minute Pharmacist (Revision Notes)",
    category: "Notes",
    file: "last-minute-pharmacist.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/last-minute-pharmacist.pdf",
    desc: "Rapid-revision reference tables and notes for pharmacists (milling, formulations, and more).",
    pages: 32
  },
  {
    id: "one-liners-note-1",
    title: "One Liners Note 1 — Rapid Revision Facts",
    category: "Notes",
    file: "one-liners-note-1.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/one-liners-note-1.pdf",
    desc: "High-yield one-liner revision facts: acids/bases, dosage-form numbers, Nepal health system (DDA/MOHP/NHRC), drug–ADR pairs, national immunization schedule, stability zones, mixing equipment and more.",
    pages: 30
  },
  {
    id: "npc-act-details",
    title: "Nepal Pharmacy Council Act, 2057 (2000) — Full Text",
    category: "Law & Policy",
    file: "npc-act-details.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/npc-act-details.pdf",
    desc: "The NPC Act with 36 sections and 7 chapters — council establishment, registration, and professional regulation.",
    pages: 20
  },
  {
    id: "consumer-protection-act-2075",
    title: "Consumer Protection Act, 2075 — Class Notes",
    category: "Law & Policy",
    file: "consumer-protection-act-2075.pdf",
    url: "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/consumer-protection-act-2075.pdf",
    desc: "Consumer Protection Act 2075 key provisions (Pharma Info Nepal class notes) — chapters, sections, and penalties.",
    pages: 5
  }
];
