# CLAUDE.md

Guidance for Claude Code (and other AI assistants) working in this repository.

## What this is

**Matla — مَطْلَع** is a free, private, bilingual (Arabic / English) career-guidance
web app. It is **one self-contained HTML page**: no backend, no framework, no
package manager, no third-party JavaScript, and no data leaves the visitor's
device.

The whole application — markup, CSS and JS — lives in **`src/app.html`**
(~2,800 lines). `index.html` is a **generated artifact**; `build.sh` wraps
`src/app.html` in a `<!doctype>`/`<head>` shell.

## Repository layout

```
src/app.html    THE source of truth — markup, styles, and application code
build.sh        wraps src/app.html into a standalone index.html
index.html      GENERATED and committed; overwritten by every build — never edit
vercel.json     security headers for Vercel
netlify.toml    security headers + build command for Netlify
docs/           screenshots (light/dark, en/ar, desktop/phone) + a PDF transcript
README.md       user-facing product description
```

`.gitignore` excludes `node_modules/`, `package.json`, `package-lock.json` —
this project deliberately has **no npm dependencies**. Do not add any.

## Critical workflow rule

> **Edit `src/app.html`, never `index.html`.**
> After any change to `src/app.html`, run `./build.sh` and commit **both**
> files together. `index.html` is what actually gets deployed, so a commit that
> touches `src/app.html` without a rebuilt `index.html` ships nothing.

```bash
./build.sh                    # regenerate index.html (prints the byte count)
python3 -m http.server 8000   # then open http://localhost:8000
```

`build.sh` is a bash + inline-Python script. It concatenates a fixed `<head>`
block with `src/app.html`, then splits the result at the `<a class="skip-link"`
marker: everything before it becomes `<head>`, everything after becomes
`<body>`. **If you move or rename that skip-link anchor, `build.sh` breaks.**
Keep `<title>`, the font `<link>`s and the `<style>` blocks at the very top of
`src/app.html`, above the skip link.

There is **no test suite, no linter and no CI** in this repository. Verification
is manual: build, serve, and check the pages in both languages and both themes.

## Architecture of `src/app.html`

The file is ordered: `<title>`/font links → three `<style>` blocks → markup →
one `<script>` block. Section boundaries are marked with banner comments
(`/* ---------- name ---------- */` in CSS/JS,
`<!-- ===== NAME ===== -->` in markup) — follow that convention when adding
code, and place new code in the matching section rather than at the end.

### Routing

Hash routing over pre-rendered `<section class="view">` elements. `ROUTES` is a
whitelist; anything unrecognised falls back to `home`.

```
#/home  #/assessment  #/results  #/careers  #/roadmap  #/cv
#/resources  #/about  #/faq  #/privacy  #/contact
```

`router()` toggles `.is-active` on `#view-<route>`, sets `aria-current="page"`
on the matching `.nav__link`, closes the mobile drawer, calls that route's
render function, and scrolls to top. **Adding a route means touching all of:**
`ROUTES`, a `<section class="view" id="view-…">`, a `nav__link` (with
`data-route`), the `T.en`/`T.ar` strings, a render function, and the `router()`
dispatch.

### Internationalisation

Everything is bilingual, including all career content. There are two mechanisms:

1. **`T` (the string table)** — a flat `{en:{…}, ar:{…}}` map keyed by dotted
   names (`"nav.home"`, `"cv.hSkills"`). Read it via `t(key, vars)`, which
   falls back to English and interpolates `{name}` placeholders.
   Static markup is translated declaratively via attributes that `applyLang()`
   sweeps: `data-t` (textContent), `data-t-ph` (placeholder),
   `data-t-aria` (aria-label), `data-count` (numerals only).
2. **Per-record `en`/`ar` objects** — data arrays (`CAREERS`, `QUESTIONS`,
   `TRAITS`, `FIELDS`, `RESOURCES`, `COUNTRIES`, `STORY`, `FAQ`, `PRIVACY`,
   `PHASES`) each hold both languages inline. Read them via `L(obj)`, which
   returns `obj[LANG]` with an English fallback.

**Every string you add needs both languages.** An English-only key silently
renders English inside an Arabic page.

`applyLang()` sets `lang` and `dir` on `<html>`, persists the choice, and
re-renders everything. RTL is handled by CSS **logical properties**
(`margin-inline-start`, `inset-inline-end`, `padding-block`) rather than
mirrored rules — write new CSS the same way. The handful of genuine exceptions
use `:root[dir="rtl"]` / `:root[lang="ar"]` selectors, mostly for Arabic
typography (Plex Sans Arabic, `line-height:1.95`, no letter-spacing).

Numbers shown in Arabic use Arabic-Indic digits via `num(n)`. Use `num()` for
any user-visible integer or percentage.

### Theming

Three viewer states are all handled explicitly:

- `:root { … }` — the complete **light** palette (the default; this app chose
  light because it is read at length).
- `@media (prefers-color-scheme:dark) { :root:not([data-theme="light"]) { … } }`
- `:root[data-theme="dark"] { … }` — so the in-page toggle wins both ways.

**Never define a colour only inside a media query.** Every colour is a CSS
custom property on `:root`. The palette is deliberately low-glare: no pure
white, no pure black, neutrals with a faint warm-green bias, text/background
contrast held between roughly 4.5:1 and 12.3:1. If you introduce a colour, add
it as a token in all three blocks and keep it inside that band.

JS reads tokens through `cssVar(name)` — the canvas charts pick up theme
colours that way, which is why `applyTheme()` triggers a redraw.

### State (localStorage)

All state is local, namespaced with the **`cc.`** prefix, and accessed only
through `store(k, v)` / `storeJSON(k, v)`, both wrapped in try/catch so blocked
storage degrades instead of throwing. **Never call `localStorage` directly.**

| Key | Contents |
|---|---|
| `cc.lang` | `"en"` \| `"ar"` |
| `cc.theme` | `"light"` \| `"dark"` |
| `cc.answers` | `{questionIndex: 1..5}` |
| `cc.cv` | `{cvName, cvRole, …}` (the `CV_FIELDS` ids) |
| `cc.career` | selected career id for the learning plan |
| `cc.country` | selected country code |
| `cc.plan.<careerId>` | `{"phase.task": 1}` completed tasks |

`wipe()` clears every `cc.` key **except** `cc.lang` and `cc.theme` — a data
wipe should not also throw away the visitor's display preferences. Any new key
that holds personal data must fall inside `cc.` so the wipe reaches it.

### Domain model and scoring

- `TRAITS` — the six RIASEC dimensions (`R I A S E C`).
- `QUESTIONS` — 30 items, each tagged with one trait `t`, five-point `SCALE`.
- `scores()` returns `null` until all 30 are answered; otherwise per-trait
  means normalised to 0–100. `topCode()` gives the three-letter code.
- `CAREERS` — **20 records**, each `{id, f (field), code (3-letter RIASEC),
  demand 1–3, time, rel[], en:{t,s,d,sk[],e}, ar:{…}}`.
- `matchPct(scores, code)` scores a career by cosine similarity between the
  visitor's normalised trait vector and a synthetic career vector
  (`WEIGHT = [1, 0.72, 0.48]` on the code's three letters, 0.12 baseline
  elsewhere), then rescales the cosine into a 38–99 % band so the display never
  shows a demoralising near-zero.
- `PHASES` — four learning-plan phases × four tasks; task text contains `{s1}`
  … `{s5}` placeholders substituted with the chosen career's own `sk[]` skills.

Keep `CAREERS[].sk` at **five entries** — the roadmap substitution and the
career modal both assume that shape. `rel[]` entries must be valid career ids.

### The offline assistant

The chat popup (`#chatFab`) is a **retrieval assistant over this app's own
data** — there is no model and no network call. `chatAnswer()` scores the
question against `CAREERS` (via `ALIASES`, Arabic + English keyword lists),
`FIELDS`, `COUNTRIES` and a small `INTENTS` table, then answers from whichever
wins. `norm()` strips Arabic diacritics and normalises alef/ya/ta-marbuta
variants; `stem()` strips the Arabic definite article and matches on a
four-character prefix so "التمريض" hits "ممرض" and "nursing" hits "nurse".

When you add a career, add its `ALIASES` entry in both languages, or the
assistant cannot find it.

## Conventions

- **ES5-style JavaScript.** `var`, `function`, no arrow functions, no `let`/
  `const`, no template literals, no classes, no build step, everything inside
  one IIFE with `"use strict"`. Match it; do not modernise the file piecemeal.
- **No dependencies, no network.** The only outbound request the page makes is
  to Google Fonts. Do not add a CDN script, an analytics tag, a fetch call, or
  a cookie. The shipped CSP (`default-src 'none'; connect-src 'none'`) would
  block it anyway.
- **Escape everything.** Any user-supplied text built into an `innerHTML`
  string must go through `esc()` — see `renderCV()` for the pattern. Prefer
  `el(tag, cls, txt)` (which uses `textContent`) when building nodes.
- **External links** always carry `target="_blank" rel="noopener noreferrer"`.
- **Accessibility is a requirement, not a polish pass.** Semantic landmarks, a
  skip link, visible focus rings, the focus-trapped career modal that closes on
  Escape, `role="radiogroup"` on the assessment scale, live regions for status
  messages, `aria-current` on the active route, and full
  `prefers-reduced-motion` support. Keep these intact when editing markup.
- **Responsive** with no horizontal overflow at 390 / 768 / 1440 px. Navigation
  moves off-canvas below 1100 px.
- Copy is plain, calm and non-salesy in both languages; career content is
  framed as orientation, not verified labour-market data. Salary figures are
  deliberately omitted — do not add them.

## Security posture

`vercel.json` and `netlify.toml` ship a strict CSP plus HSTS,
`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
`Permissions-Policy` and cross-origin isolation headers. **Keep the two files in
sync** — if you change a header in one, change it in the other. Any new external
origin (a font host, an image host) needs a matching CSP directive in both, and
should be justified against the "no third-party code" promise on the privacy
page.

## Verifying a change

There is no automated check, so before committing:

1. `./build.sh` — confirm it succeeds and `git status` shows `index.html` changed.
2. Serve the page and exercise the routes you touched.
3. Toggle **language** (both directions) and **theme** (both directions) on
   those routes — the majority of regressions in this codebase are RTL layout
   or a colour that only exists in one theme block.
4. Check a narrow viewport (~390 px) for the drawer and for horizontal overflow.
5. If the change is visual and lasting, refresh the relevant `docs/*.png`.

## Git

- Default branch: `main`. Commit messages are short, sentence-case, imperative
  ("Add the assistant popup and the story page").
- Commit `src/app.html` and the rebuilt `index.html` in the same commit.
