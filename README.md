# Career Compass — بوصلة المسار المهني

A free, private, bilingual (Arabic / English) career-guidance web app. One
self-contained HTML page: no backend, no build step required, no third-party
scripts, and no data leaves the visitor's device.

## What it does

| Section | What it gives the user |
|---|---|
| **Assessment** (`#/assessment`) | 30-question RIASEC interest inventory, five-point scale, resumable — answers are saved as you go |
| **Results** (`#/results`) | Six-dimension interest profile drawn as a radar "compass", a three-letter code, and the six best-matching careers scored by cosine similarity |
| **Careers** (`#/careers`) | 20 detailed career paths — search, filter by field, sort by match/name/demand; each opens a full profile (day-to-day work, skills, entry routes, demand, related paths) |
| **Learning plan** (`#/roadmap`) | Four ordered phases / 16 tasks generated from the chosen career's own skills, with persisted progress |
| **CV builder** (`#/cv`) | Live one-page CV preview in either language, printable to PDF via the browser's print dialog |
| **Resources** (`#/resources`) | 15 vetted external links — learning platforms, job boards, official labour statistics |
| **FAQ / Privacy / Contact** | Accordion FAQ, a plain-language privacy page with a one-click data wipe, and a contact form that composes a message locally instead of transmitting it |

## Design and accessibility

- **Bilingual throughout.** Every string, including all career and assessment
  content, exists in both languages. Switching language sets `lang`/`dir` on the
  document root and flips the entire layout to RTL; layout uses CSS logical
  properties so nothing needs mirrored overrides.
- **Typography.** The IBM Plex superfamily — Plex Serif for Latin display, Plex
  Sans for body, Plex Mono for data, and Plex Sans Arabic covering both roles in
  Arabic — so both scripts come from one coherent family. Body text is set at
  17px / 1.72 (1.95 in Arabic, which needs more leading for its ascenders and
  diacritics), and measure is capped around 62 characters.
- **Tuned for long sessions.** No surface is pure white and no text is pure
  black; the neutrals carry a faint warm-green bias. Text/background pairs land
  between 4.5:1 and 12.3:1 — comfortably above the accessibility floor but well
  short of the ~21:1 of black-on-white, which is the usual source of screen
  glare. Dark mode is a desaturated slate rather than near-black, with soft
  off-white text, so the two themes feel like the same room at different times
  of day. `docs/contrast` in the test suite asserts this band.
- **Themes.** Light and dark are both designed, and the three viewer states are
  all handled: explicit `data-theme`, `prefers-color-scheme`, and the default
  unstamped document. Every colour is a token; none is defined only inside a
  media query.
- **Responsive.** Verified with no horizontal overflow at 390 / 768 / 1440 px.
  Off-canvas navigation below 900 px.
- **Accessible.** Semantic landmarks, a skip link, visible focus rings, a
  focus-trapped modal that closes on Escape, `aria-current` on the active route,
  radiogroup semantics on the assessment, live regions for status messages, and
  full `prefers-reduced-motion` support.

## Security posture

- No backend, no cookies, no analytics, no third-party JavaScript. The only
  outbound request the page makes is to Google Fonts for the stylesheet and font
  files.
- All state (assessment answers, plan progress, CV content) lives in
  `localStorage` under the `cc.` prefix, wrapped in try/catch so blocked storage
  degrades gracefully rather than throwing.
- All user-supplied text rendered into the CV preview is HTML-escaped.
- Every external link carries `target="_blank" rel="noopener noreferrer"`.
- `vercel.json` / `netlify.toml` ship a strict Content-Security-Policy plus HSTS,
  `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy` and cross-origin isolation headers.

## Project layout

```
src/app.html    the page itself — markup, styles and application code
build.sh        wraps src/app.html in the <!doctype>/<head> shell
index.html      generated; this is what gets deployed
vercel.json     security headers for Vercel
netlify.toml    security headers + build command for Netlify
docs/           screenshots, and a PDF transcript of the build session
```

## Working on it

```bash
./build.sh                 # regenerate index.html from src/app.html
python3 -m http.server 8000  # then open http://localhost:8000
```

Edit `src/app.html`, not `index.html` — the latter is overwritten on every build.

## Deploying to your own domain

**Vercel** — import this repository, leave the framework preset as "Other", set
the build command to `./build.sh` and the output directory to `.`. Add your
domain under Settings → Domains.

**Netlify** — `netlify.toml` already declares the build command and publish
directory; connect the repo and add your domain.

**Any static host** — `index.html` is fully self-contained. Upload that one file.

## A note on the content

Career profiles, demand levels and time-to-job-ready ranges are indicative
guidance written for orientation, not verified labour-market data. Salary
figures are deliberately omitted; the Resources page links to official
statistics instead. The app is guidance, not a substitute for a professional
careers adviser.
