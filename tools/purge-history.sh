#!/usr/bin/env bash
# Permanently remove the old public question banks and study PDFs from ALL git
# history of cprec-nepal/pharmaCPREC-Nepal, then force-push every branch.
# v3.49 — approved by the owner. IRREVERSIBLE: every existing clone/fork must
# re-clone afterwards. Run from any machine with git + python3 + push rights.
#
# Removes: mcqs.xlsx, mcqs-npc.csv, mcqs-npc.json, pdfs/
# The current files on main are unchanged (verified: identical tree).
set -euo pipefail
REPO="https://github.com/cprec-nepal/pharmaCPREC-Nepal.git"
WORK="$(mktemp -d)"
echo "Working in $WORK"
python3 -m pip install --quiet --target "$WORK/fr" git-filter-repo

git clone --mirror "$REPO" "$WORK/repo.git"
cd "$WORK/repo.git"
tar czf "$WORK/backup-before-purge.tgz" .        # local safety copy
# GitHub's read-only PR refs cannot be pushed; drop them locally.
git for-each-ref --format='%(refname)' refs/pull | xargs -r -n1 git update-ref -d

PYTHONPATH="$WORK/fr" python3 "$WORK/fr/bin/git-filter-repo" --force --invert-paths \
   --path mcqs.xlsx --path mcqs-npc.csv --path mcqs-npc.json --path pdfs/

left=$(git rev-list --all --objects | grep -cE " (mcqs\.xlsx|mcqs-npc\.(csv|json)|pdfs/)" || true)
[ "$left" = "0" ] || { echo "Purge incomplete ($left objects left) — aborting, nothing pushed"; exit 1; }
echo "Clean. Pack size now: $(git count-objects -vH | grep size-pack)"

git remote add origin "$REPO" 2>/dev/null || git remote set-url origin "$REPO"
git push --force --all origin
echo
echo "Done. Backup: $WORK/backup-before-purge.tgz"
echo "Next: ask GitHub Support (support.github.com → 'Remove sensitive data') to"
echo "garbage-collect cached views and the read-only refs/pull/* refs."
