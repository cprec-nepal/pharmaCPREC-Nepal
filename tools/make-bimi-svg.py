#!/usr/bin/env python3
"""Rebuild the SVG Tiny PS (BIMI) logos from the master artwork.

Usage (from the repo root):
    pip install pillow numpy potracer
    python3 tools/make-bimi-svg.py
Outputs assets/logo-bimi.svg (full lockup) and assets/logo-mark-bimi.svg (cross + leaf).
The cross is drawn as exact rectangles; leaf, vein and lettering are traced with potrace.
"""
import sys, math
from PIL import Image; import numpy as np, potrace
SRC="AUSHADHI LOGO.png"
a = np.asarray(Image.open(SRC).convert("RGB")).astype(int)
r,g,b = a[...,0],a[...,1],a[...,2]
H,W = r.shape
ink = r < 138                       # any coloured pixel (both brand colours have low red)
isgreen = ink & (g > b)
isblue  = ink & (b >= g)
BLUE, GREEN = "#1558a6", "#079b73"
# geometric cross (pixel-edge coordinates in the 2000px master)
VBAR = (893, 361, 214, 814); HBAR = (582, 661, 836, 214)
cross = np.zeros_like(ink)
cross[361:1175, 893:1107] = True; cross[661:875, 582:1418] = True

def band(mask, y0, y1):
    m = np.zeros_like(mask); m[y0:y1] = mask[y0:y1]; return m

def trace(mask, dx, dy, k):
    bm = potrace.Bitmap(~mask)   # potracer fills the False pixels
    path = bm.trace(turdsize=8, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY,
                    alphamax=1.0, opticurve=True, opttolerance=0.2)
    f = lambda p: f"{round((p.x+dx)*k,1):g} {round((p.y+dy)*k,1):g}"
    out = []
    for c in path:
        d = [f"M{f(c.start_point)}"]
        for s in c:
            if s.is_corner: d.append(f"L{f(s.c)}L{f(s.end_point)}")
            else: d.append(f"C{f(s.c1)} {f(s.c2)} {f(s.end_point)}")
        d.append("Z"); out.append("".join(d))
    return "".join(out)

def rect(x, y, w, h, dx, dy, k, fill):
    return f'<rect x="{round((x+dx)*k,1):g}" y="{round((y+dy)*k,1):g}" width="{round(w*k,1):g}" height="{round(h*k,1):g}" fill="{fill}"/>'

def build(kind, out):
    if kind == "full":
        ys, xs = np.where(ink)
    else:
        ys, xs = np.where(ink[:1200])
    x0,x1,y0,y1 = xs.min(), xs.max()+1, ys.min(), ys.max()+1
    cx, cy = (x0+x1)/2, (y0+y1)/2
    # circle-safe: farthest inked pixel from centre + 8% breathing room
    rmax = math.sqrt(((xs+0.5-cx)**2 + (ys+0.5-cy)**2).max())
    R = rmax * 1.08
    S = 2*R; k = 512 / S              # normalise to a 512-unit square viewBox
    dx, dy = R - cx, R - cy
    parts = [f'<rect width="512" height="512" fill="#ffffff"/>']
    parts.append(rect(*VBAR, dx, dy, k, BLUE)); parts.append(rect(*HBAR, dx, dy, k, BLUE))
    # white areas inside the cross footprint (leaf vein / leaf edge over the bar)
    # extend 4px above the bar so the patch overlaps the bar's top edge (no AA hairline)
    ext = cross.copy(); ext[357:361, 893:1107] = True
    white_on_cross = ext & ~ink
    parts.append(f'<path fill="#ffffff" d="{trace(white_on_cross, dx, dy, k)}"/>')
    parts.append(f'<path fill="{GREEN}" d="{trace(band(isgreen, 0, 1200), dx, dy, k)}"/>')
    if kind == "full":
        parts.append(f'<path fill="{BLUE}" d="{trace(band(isblue, 1200, 1600), dx, dy, k)}"/>')
        parts.append(f'<path fill="{GREEN}" d="{trace(band(isgreen, 1600, H), dx, dy, k)}"/>')
    title = "Aushadhi License Hub — CPREC Nepal"
    svg = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<svg version="1.2" baseProfile="tiny-ps" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n'
           f'<title>{title}</title>\n' + "\n".join(parts) + "\n</svg>\n")
    open(out, "w", encoding="utf-8").write(svg)
    print(out, len(svg.encode()), "bytes", "R/rmax", round(R), round(rmax))

build("mark", "assets/logo-mark-bimi.svg")
build("full", "assets/logo-bimi.svg")
