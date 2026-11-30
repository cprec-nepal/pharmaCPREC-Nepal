/* CPREC Nepal — Study Materials registry.
   The built-in (repo-hosted) PDF library was REMOVED at the owner's request
   (v3.23): all 11 entries and the pdfs/ folder were deleted. The Study
   Materials panel now lists ONLY admin-uploaded PDFs (stored in the backend
   spreadsheet — see SOP-26; upload via Admin Panel → Study Library Uploads).
   To re-add a repo resource later: drop the PDF in /pdfs/ and append an entry
   { id, title, category, file, url, desc, pages } to STUDY_RESOURCES below,
   then run tools/inline-assets.py and redeploy. */
window.PDF_BASE = "pdfs/";
window.PDF_REMOTE_BASE = "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main/pdfs/";
window.STUDY_RESOURCES = [];
