# Logo Script — Aushadhi License Hub (built for Canva)

A complete, follow-along recipe to design the logo in **Canva** (free plan works).
Everything is tuned to match the brand already live in the app, the emails, and
`assets/mail-signature-banner.png` — same emerald, same tone.

---

## 1. Brand constants (copy these exactly)

### Colors
| Role | Hex | Use |
|---|---|---|
| Emerald 900 | `#065f46` | Gradient top (dark) |
| Emerald 600 | `#059669` | Primary brand / solid background |
| Emerald 400 | `#34d399` | Gradient bottom (bright), accents on dark |
| Emerald 100 | `#d1fae5` | Sub-lines on dark, soft chips |
| White | `#ffffff` | Title text, icon |
| Slate 900 | `#111827` | Title text on white backgrounds |
| Slate 500 | `#6b7280` | Secondary text on white |
| Amber 500 | `#f59e0b` | Security accent only — keep out of the logo |

**Gradient recipe (top → bottom):** `#065f46` → `#059669` → `#10b981`. Dark at top, bright at bottom — same direction as the mail banner.

### Fonts (all free in Canva)
| Role | Font | Weight |
|---|---|---|
| Title | **Poppins** | Bold / SemiBold |
| Sub-line / tagline | **Inter** (or Open Sans) | Regular |
| Monogram / code-like accents | **Space Grotesk** or Poppins SemiBold | SemiBold |

Rule: **flat only** — no drop shadows, no outlines, no bevels.

---

## 2. Make three files (one design, three pages)

In Canva: **Create a design → Custom size**. Build all three as pages of one design so colors/fonts stay shared.

| # | File | Size | Purpose |
|---|---|---|---|
| 1 | App icon | **512 × 512 px** | Favicon, app icon, browser tab |
| 2 | Horizontal lockup | **1200 × 260 px** | Mail banner (same ratio as current banner), docs |
| 3 | Circular profile | **800 × 800 px** | Gmail/Workspace profile pic, social |

---

## 3. Page 1 — App icon 512×512 (step by step)

1. **Background:** fill `#059669`. For the gradient (Pro): Background → gradient → set `#065f46` (top) and `#10b981` (bottom). *Free-plan trick:* Elements → search **"green gradient"** → pick a vertical one → stretch over the canvas → lock it.
2. **Icon:** Elements → search **"mortar and pestle"** → choose a flat **white silhouette** (single colour, no background box). Resize to **200 × 200 px**, center it at **x 50%, y 40%**.
   - Alternatives that read well tiny: **"capsule pill icon"**, **"medicine book icon"**, **"pharmacy cross minimal"**.
3. **Divider:** Elements → Lines → 200 px wide, white, 40% transparency, at **y 58%**.
4. **Title:** Text → add heading → `Aushadhi` → Poppins Bold, **72 px**, white, letter-spacing **2**, centered at **y 66%**.
5. **Sub-line:** `LICENSE HUB` → Poppins SemiBold, **26 px**, `#d1fae5`, letter-spacing **8** (all caps), centered at **y 78%**.
6. **Legibility check:** zoom out to 32×32 px — if the icon blurs, thicken it or drop the divider.

Layout map (percent of canvas): icon center `50% / 40%` · divider `58%` · title `66%` · sub `78%`. Keep everything ≥ 40 px from edges.

---

## 4. Page 2 — Horizontal lockup 1200×260 (matches the mail banner)

Two accepted variants:

**Variant A — centered (recreates `assets/mail-signature-banner.png` exactly):**
- Background: same gradient as Page 1.
- `Aushadhi License Hub` — Poppins Bold **64 px**, white, centered, y ≈ 46.
- `B.Pharmacy License Exam Preparation · CPREC Nepal` — Inter Regular **27 px**, `#d1fae5`, centered, y ≈ 136.
- Divider line — 64% canvas width, white 35%, y ≈ 186.
- `aushadhi.cprecnepal.org.np    ·    support@aushadhi.cprecnepal.org.np` — Inter Regular **23 px**, `#e6fff6`, centered, y ≈ 202.

**Variant B — left lockup (good for site header / letterhead):**
- White background.
- Icon (mortar-and-pestle, emerald `#059669`) **80 × 80 px** at left margin 60, vertically centered.
- `Aushadhi License Hub` — Poppins Bold **44 px**, `#111827`, left-aligned next to icon; underneath `CPREC Nepal` — Inter Regular **20 px**, `#6b7280`, letter-spacing 4.

---

## 5. Page 3 — Circular profile 800×800

1. Elements → **Frames** → pick the **circle frame** → stretch to 640 × 640 px, centered.
2. Drop the Page-1 export (or the gradient + icon group) inside the frame.
3. Inside the circle: icon `50% / 38%` (≈ 240 px), `A` monogram or `Aushadhi` Poppins Bold 96 px at `50% / 68%`. Keep text inside the **safe circle** (imagine 15% padding from the circle edge).

---

## 6. Option B — Canva Magic Media (AI) prompts

Generate the **icon only** with AI, then add text manually (AI garbles lettering):

> Minimal flat vector icon of a mortar and pestle, pure white silhouette, centered on a deep emerald green gradient background (#065f46 to #10b981), soft subtle glow, no text, app icon style, clean, high contrast, geometric simplicity

> Simple line-art capsule pill crossed with an open book, emerald green (#059669) on transparent background, flat vector, minimal pharmacy logo mark, no text, no shadows

Then: select result → **Edit image → Background Remover** (Pro) or place over the gradient square → continue from Page 1 step 4.

---

## 7. Export & install

| Asset | Export | Where it goes |
|---|---|---|
| App icon | PNG, 512×512 | `assets/logo-512.png` (repo) → favicon/app icon in `index.html` |
| Mail banner | PNG, 1200×260 | Replace `assets/mail-signature-banner.png` — **keep the same filename** and the Gmail signature updates automatically |
| Profile | PNG, 800×800 (circle) | Google Workspace / Gmail profile picture |
| Master | SVG/PDF (Canva Pro) or PNG ×3 | Keep in Brand Kit / this repo |

Canva **Brand Kit** (Pro): save the three colors + Poppins/Inter there so future materials stay consistent. On free plan, keep this doc as the reference.

## 8. Consistency do's & don'ts

- ✅ Emerald gradient top-dark → bottom-bright, white type, flat shapes, generous spacing.
- ✅ On white backgrounds: flip to emerald icon + slate text.
- ❌ No amber in the logo (reserved for security notes), no gradients on text, no more than two typefaces, no clip-art 3D icons.
