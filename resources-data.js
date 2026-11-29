/* CPREC Nepal — Study Materials registry (source of truth: GitHub)
   To add a resource: drop the PDF in /pdfs/, then append one entry here.
   Fields: id (unique), title, category, file (under pdfs/), desc, pages (optional)
   Optional: url (absolute) overrides pdfs/<file>; quiz (set name) links a model set to its quiz bank. */
window.PDF_BASE = "pdfs/";
window.STUDY_RESOURCES = [
  {
    id: "npc-mcqs-100",
    title: "NPC License Exam MCQs (100 with explanations)",
    category: "Model Sets",
    file: "npc-mcqs-100.pdf",
    desc: "Nepal Pharmacy Council license exam question collection — 100 MCQs with detailed answers. Also playable as a quiz: Faculty Pharmacy, Set NPC.",
    pages: 16,
    quiz: "NPC"
  }
];
