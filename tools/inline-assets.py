#!/usr/bin/env python3
"""Re-inlines standalone assets into index.html so the app works as ONE
self-contained file on static hosting AND Google Apps Script HtmlService.

Run after editing any of: tailwind.css, logo.png, mcqs-npc-data.js,
study-sets-data.js (→ StudySets.gs), resources-data.js.

Usage: python3 tools/inline-assets.py
"""
import base64, re, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "index.html")

def read(p, mode="r"):
    with open(os.path.join(ROOT, p), mode, encoding=None if "b" in mode else "utf-8") as f:
        return f.read()

def replace_block(html, marker, new_block):
    # Consumes the old block AND its closing marker(s) — earlier versions left
    # the closing marker behind on every run, so they piled up.
    pat = re.compile(r"<!-- INLINE-ASSETS:%s[^\n]*-->.*?(?:<!-- /INLINE-ASSETS:%s -->)+" % (marker, marker), re.S)
    if not pat.search(html):
        sys.exit(f"marker not found: {marker}")
    return pat.sub(lambda m: new_block, html)

h = read("index.html")

# Tailwind
css = read("tailwind.css").strip()
h = replace_block(h, "TAILWIND",
    f"<!-- INLINE-ASSETS:TAILWIND (from tailwind.css; rebuild via tools/inline-assets.py) -->\n  <style>\n{css}\n  </style>\n  <!-- /INLINE-ASSETS:TAILWIND -->")

# Logo data URI
uri = "data:image/png;base64," + base64.b64encode(read("logo.png", "rb")).decode()
h = h.replace('href="logo.png"', f'href="{uri}"').replace('src="logo.png"', f'src="{uri}"')

# Data scripts
for fname, marker in [("mcqs-npc-data.js", "NPC"), ("resources-data.js", "RESOURCES")]:
    content = read(fname)
    h = replace_block(h, marker,
        f"<!-- INLINE-ASSETS:{marker} (from {fname}; rebuild via tools/inline-assets.py) -->\n  <script>\n{content}  </script>\n  <!-- /INLINE-ASSETS:{marker} -->")

# Study sets (v3.51): NOT inlined any more — served by getMCQs to signed-in
# users from StudySets.gs (Apps Script), regenerated here from study-sets-data.js.
study = read("study-sets-data.js")
# The source is also used by a browser, but Apps Script has no window object.
# Emit a native server-side variable so no browser global is required at startup.
if study.count("window.STUDY_SETS =") != 1:
    sys.exit("Unexpected study-set declaration")
study = study.replace("window.STUDY_SETS =", "var STUDY_SETS_DATA_ =", 1).replace("window.STUDY_SETS.push(", "STUDY_SETS_DATA_.push(")
if "window.STUDY_SETS" in study:
    sys.exit("Unexpected browser reference in study sets")
with open(os.path.join(ROOT, "StudySets.gs"), "w", encoding="utf-8") as f:
    f.write("/* Aushadhi License Hub — bundled study sets, SERVER SIDE (v3.51).\n"
            " * Generated from study-sets-data.js by tools/inline-assets.py — do not edit by hand.\n"
            " * Add this file to the Apps Script project next to Code.gs (File → New → Script,\n"
            " * name it StudySets). getMCQs serves these to signed-in users only, so the\n"
            " * questions are no longer inside the public page. */\n"
            + study)

with open(INDEX, "w", encoding="utf-8") as f:
    f.write(h)

print("index.html updated:", os.path.getsize(INDEX), "bytes")
print("external script tags:", re.findall(r'<script src="([^"]+)"', h) or "none")
print("local stylesheet links:", re.findall(r'<link rel="stylesheet" href="(?!https?)[^"]+"', h) or "none")
