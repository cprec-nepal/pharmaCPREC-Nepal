# NPC Model Set

The Pharmacy set displayed as **NPC Model Set** retains the internal set name
`Model Questions`, so existing premium settings continue to apply. It contains
126 questions from the main sequence of the supplied PDF, not the complete
paper. The restarted sequence and the unnumbered question are not included.

Answers and explanations come from the user-supplied, independently checked
study key; the key is **not an official NPC answer key**. This selection keeps
only unflagged answers whose answer text exactly matched one existing option
(after case, punctuation and accent normalization). It uses the matching
option text rather than the key's letter. Six further items were held back for
review. Questions with uncertain, ambiguous, outdated or unmatched answers are
excluded rather than scored as wrong. Some extraction artifacts were removed.
This is a conservative selection, not a guarantee of accuracy; further source
and subject-expert review is needed before adding the remaining questions.

Old cached versions of the set are hidden by the frontend until marked data
from the updated backend is received. Deploy the updated `StudySets.gs` to the
existing Apps Script project and redeploy the web app as well as the website.
The quiz's existing score calculation is unchanged because the selection has
only single-keyed questions; it should not be used for unanswered items without
first implementing neutral scoring.
