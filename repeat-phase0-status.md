# repeat — Phase 0 status: verified inputs, gaps, and decisions required

**Date:** 2026-10-11
**Lovable project:** Repeat Foundations (`2ea7dc0a-037a-4cec-9cac-185094ed4572`)
**Editor:** https://lovable.dev/projects/2ea7dc0a-037a-4cec-9cac-185094ed4572
**Private preview:** https://id-preview--2ea7dc0a-037a-4cec-9cac-185094ed4572.lovable.app
**Published:** No. Not deployed, no domain connected. Will not be without explicit approval.

---

## 1. Verified information

Only these facts are confirmed. Everything else in the build is a labelled placeholder.

| Item | Value | Source |
|---|---|---|
| Brand name | `repeat` (lowercase) | Your brief |
| Market | Qatar | Your brief |
| Currency | QAR | Your brief |
| Instagram handle | https://www.instagram.com/repeat.qa | Your brief |
| Starting palette | #000000, #FFFFFF, #F8F8F6, #262626, #8A8A8A | Your brief (marked "suggested") |
| Visual direction | Minimalist, premium, modern, black & white, strong type, generous spacing, restrained animation | Your brief |
| Quality reference | blndr.qa — reference only, never copied | Your brief |

## 2. Reference analysis — NOT completed, and why

Per your rule "Do not claim Instagram or website analysis if access is unavailable," I am stating plainly that
**no reference analysis was performed.**

- `instagram.com/repeat.qa` — the build environment's network policy refused the connection (HTTP 403 at the egress proxy). No bio, post, product, or contact data was retrieved.
- `blndr.qa` — same refusal (HTTP 403). No layout, navigation, or UX observation was retrieved.
- A public web search for "repeat.qa" returned nothing about the brand.

Consequently the UX decisions in this build come from general e-commerce best practice and your written brief, **not** from
observing either site. If you want BLNDR studied as a usability benchmark, either add `blndr.qa` and `instagram.com` to the
environment's allowed domains, or paste screenshots / describe what you like about it.

## 3. Logo — BLOCKING for the "original logo" requirement

**No logo file was supplied.** The uploads directory for this session is empty; nothing was attached to the conversation.

I did not invent, redesign, or approximate a logo mark — that would breach a non-negotiable rule. Instead the build has a
single swap point:

- `src/assets/brand/repeat-logo.svg` — a plain lowercase "repeat" wordmark, clearly commented as a placeholder.
- `src/components/brand/BrandLogo.tsx` — the **only** component that references the logo. Header, footer, favicon and
  social-sharing image all draw from it.

When you supply the original file, it is a one-file replacement and every surface updates. Please also confirm:
whether a transparent version exists, and whether there is a horizontal (header) and a square (favicon / social) variant.

## 4. Payment — a real constraint worth knowing early

Lovable's built-in payment connectors are **Stripe, Paddle and Shopify**. There is no native connector for the
Qatar-focused gateways (Dibsy, SkipCash, MyFatoorah, Tap Payments, QPay/QNB).

Two implications:
1. Stripe's support for **Qatar-registered merchants** needs confirming with Stripe directly before you plan around it.
   I did not find authoritative confirmation and will not assert it.
2. A Qatar-native gateway is entirely feasible, but as a **custom server-side integration** (hosted checkout or redirect),
   not a one-click connector. That is additional scoped work once you pick a provider.

Until a provider is chosen and credentials supplied, checkout is built to collect and validate everything and create a
**pending** order, with payment in an explicit, clearly-labelled unconfigured state. No fabricated success screen.

## 5. Decisions required from you

### Blocking Priority 1 (the current release)
1. **The original logo file** — highest resolution, transparent if available.
2. **Product content** — names, descriptions, QAR prices, images, categories, which products have variants and what the
   variant names/values are, stock quantities, and whether out-of-stock items can still be ordered.
3. **Typography approval** — proposed: **Inter Tight** (English) + **IBM Plex Sans Arabic** (Arabic). Both are free,
   load fast, and pair cleanly. Say the word if you'd rather something else.
4. **Arabic content** — approved translations, or authorisation for professional translation. UI strings I can translate;
   product copy, policies and brand story need your approved wording.

### Blocking launch, not blocking the build
5. **Payment provider** choice + merchant credentials (via a secure channel, never pasted in chat), supported methods, and
   whether cash on delivery applies.
6. **Delivery rules** — zones within Qatar, fees, any free-delivery threshold, estimated times.
7. **Contact details** — business email, phone, and the WhatsApp Business number. WhatsApp will not be displayed at all
   until a valid number is supplied.
8. **Policy content** — Privacy, Terms, Delivery, Returns & Exchanges, Cancellation, FAQ, customer service hours.
   Structures are built; the wording must be yours and approved.
9. **Slogan** — none invented. The hero headline is an editable field that collapses when empty. I can propose options
   for your approval if you want one.
10. **Analytics & consent** — which provider, and your cookie-consent requirement.
11. **Account ownership** — who owns hosting, database, payment, analytics and the domain.
12. **Production domain** + explicit deployment approval.

## 6. What is being built now

Phase 1–2 foundation: design tokens, bilingual EN/AR with structural RTL under `/en` and `/ar` URL prefixes, full page
and route structure, header/nav, content-driven homepage sections, catalog with filter/sort/search, product detail with
conditional variants, cart with persistence, and the Postgres schema with restrictive row-level security.

Then: admin dashboard with secure role-based access, checkout and order records, bilingual completion, SEO and
accessibility, and a tested status report.

---

**Nothing here is a completion claim.** Each phase will be reported against what was actually implemented and actually
tested, with pending integrations named separately.
