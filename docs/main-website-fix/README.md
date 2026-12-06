# Fix for the `cprec-nepal/Main-website` 404

**This folder is a handoff.** It doesn't change anything in pharmaCPREC-Nepal. The file `static.yml` here belongs in the **Main-website** repo at `.github/workflows/static.yml`.

## Why https://cprec-nepal.github.io/Main-website/ shows 404

- Main-website contains only source files: `build.py`, `content/` and `src/`. The site has to be built by `python3 build.py` into `public/` before it can be published.
- The current `static.yml` there is GitHub's starter workflow. It publishes the repo as-is without building it, so there's no `index.html`.
- Its last run failed with *"No artifacts named github-pages were found"*. The cause: the starter workflow pairs `upload-pages-artifact@v3` with `deploy-pages@v5`, and those two versions don't work together.
- **Settings → Pages → Source** is already set to **GitHub Actions**, so that setting doesn't need to change.

## How to apply it (about 1 minute)

1. On GitHub, open `Main-website` → `.github/workflows/static.yml` → pencil (edit) icon.
2. Replace everything with the contents of [`static.yml`](static.yml) and click **Commit changes**.
3. Open the **Actions** tab. When *Deploy static content to Pages* shows a green tick, the site is live at https://cprec-nepal.github.io/Main-website/.

## What the workflow does

| Step | Detail |
|---|---|
| Refresh certificates | `node tools/build-certificates.mjs` reads `secrets.CERTS_CSV_URL`, or `certificates_csv` in `site.json` if the secret isn't set. If the refresh fails, the committed `certificates.json` is left unchanged and the build continues with a warning. |
| Build | `python3 build.py`, with `BASE_PATH` taken automatically from `configure-pages`. That gives `/Main-website` now, and nothing once `www.cprecnepal.org.np` is connected as the custom domain. |
| Link check | `python3 tools/check_links.py` fails the run if any internal link is broken. |
| Deploy | `upload-pages-artifact@v4` → `deploy-pages@v4`, which are versions that work together. |
| Triggers | Every push to `main`, manual **Run workflow**, and a daily run at 06:00 Nepal time (00:15 UTC) to refresh certificates. |

## Verified (2026-12-06)

These checks were run against Main-website at commit `cb983e1`:

- `BASE_PATH=/Main-website python3 build.py` built 50 HTML files (14 stories, 28 redirects).
- `BASE_PATH=/Main-website python3 tools/check_links.py` reported `Link check: OK`.
- A certificate refresh pointed at an address that doesn't exist exited with an error, and `certificates.json` was unchanged (same SHA-1).
- The workflow YAML loads without errors.

Once the fix has been applied to Main-website, this folder can be deleted.
