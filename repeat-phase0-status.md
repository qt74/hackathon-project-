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

## 3. Logo — SUPPLIED (see section 7 for current state)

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

---

## 7. Build status update — 2026-10-11, later

### Logo: received and prepared, not yet wired in
The owner supplied the logo. It is the lowercase wordmark **"rep" stacked over "eat" in black inside an
off-white circular badge**.

What was supplied was a **1017x962 JPEG screenshot** (EXIF `description=Screenshot`), with the badge sitting on dark
screenshot chrome — not an original master file.

What I did, and deliberately did not do:
- **Did not** recreate, redraw, vectorise, recolour or restyle the mark. That would breach the "preserve the original
  logo exactly" rule.
- **Did** remove only the dark screenshot backdrop. The circular badge was measured at 849x850px (a true circle) and
  cropped out, with a circular alpha mask applied 2px inside the edge to drop the dark fringe. **Every pixel inside the
  circle is untouched.**
- Produced `repeat-logo.png` (849x850, transparent outside the circle), a 512px version, a 180px apple-touch-icon, and a
  64px favicon composited onto the badge's own off-white so it stays visible on dark browser tabs.
- Kept the untouched original as `repeat-logo-ORIGINAL-as-supplied.jpg`.
- All files are in `repeat-brand-assets/`.

Verified by rendering on white and on black: the mark reads correctly on both. On white backgrounds the off-white disc
edge is nearly invisible and the wordmark carries on its own — that is expected, not a defect.

**Still worth supplying:** the original vector (SVG/AI/EPS) or a high-resolution transparent PNG master. The current
asset is a JPEG screenshot, so it carries JPEG compression artefacts around the black letterforms and cannot be scaled
up cleanly. Good enough for header, favicon and social; not ideal for print or very large display.

**Also please confirm:** is the off-white circle part of the official logo, or just the Instagram avatar container with
the true logo being the wordmark alone? This changes how the header should render it.

### Lovable build: PARTIAL — stopped by credit exhaustion
The workspace ran out of Lovable credits. The logo swap message was composed and the asset uploaded successfully,
but the message **could not be sent**. No further build work is possible until credits are added at
https://lovable.dev/settings/billing

**What was actually built and verified by reading the code:**
- Postgres schema with all five catalogue tables. RLS enabled on every table; public roles hold `SELECT` only, gated on
  `is_active` / `is_visible`; writes are restricted to `service_role`. No permissive policy anywhere. *(Verified)*
- Seed data with `is_sample = true` throughout and placeholder names/prices, deliberately including edge cases: an
  out-of-stock item, an item with a NULL Arabic name to exercise the English fallback, and a zero-stock variant.
  Homepage content rows were inserted with NULL headlines, so no slogan is invented. *(Verified)*
- Typed i18n layer (`src/i18n/en.ts`, `ar.ts`, `index.ts`), cart state with QAR formatting, catalogue and SEO helpers.
- Header, mobile drawer, cart drawer, cart lines, quantity stepper and footer — using logical properties
  (`ms-`/`me-`/`end-`), 44px touch targets, aria labels, RTL `dir` on portals, and the official Instagram link.
- `BrandLogo` component exists as the single logo reference point, still pointing at the placeholder SVG.

**What was NOT built:**
- **The page routes do not exist.** `src/routes/` contains only `__root.tsx` and an `index.tsx` that is still Lovable's
  blank-app placeholder. Shop, product detail, cart page, checkout, search, about, contact and all five policy pages
  were never created. The header and footer link to routes that are not there.
- Admin dashboard, authentication, orders, discounts, delivery fees — none of Phase 3 or Phase 4 started.

**Therefore: the preview URL does not yet show a working storefront.** The foundation beneath it is real and sound; the
pages that sit on it are missing. Nothing here should be read as a completed storefront.

### Next step
Add Lovable credits. The immediate queue is: (1) swap in the real logo (message and asset ready), (2) build the page
routes so the storefront actually renders, (3) admin dashboard with role-based access, (4) checkout and orders.

---

## 8. SCOPE CHANGE — 2026-10-11: repeat is a food business

The owner clarified that **repeat is a food business and the site is a menu**. The logo reads as the
pun it is: **rep | eat**.

Two decisions were taken:
- **Browse only.** No cart, no checkout, no payment, no online ordering, no order records.
- **Four service modes**, presented as information rather than transactional flows:
  delivery, pickup/collection, dine-in (QR table menu), and catering/pre-order.

### What this cancels
These earlier blockers and decisions are now **moot**:
- **The Qatar payment provider problem disappears entirely.** No gateway, no merchant credentials,
  no PCI considerations, no Stripe-in-Qatar question. This was the single largest launch risk.
- Delivery *fees* and zones are no longer checkout logic — just information to display.
- Returns, refunds, exchanges and cancellation policies no longer apply in a commerce sense.
- Order status workflow, order management, customer records and inventory tracking are all dropped.
- Clothing-style variants (S/M/L) and stock quantities are the wrong model and are gone.

### What this adds
- **Menu sections and dishes** replace categories and products.
- **Dietary tags and an allergen key** — vegetarian, vegan, gluten-free, contains-nuts, spicy.
  Treated as a safety matter: nothing is ever asserted about a dish unless the owner confirms it.
- **Sticky section navigation** — the main way to move through a long menu on a phone.
- **Dine-in QR** makes mobile load speed and one-handed use the top priorities.

### Design note
Strict black-and-white is an unusual choice for food, because appetite appeal is the strongest
conversion lever a food site has. The approach taken keeps the **UI monochrome and lets the food
photography be the only colour on the page** — faithful to the brand direction while letting the
food sell itself. Flagged for the owner; easy to loosen if they prefer.

### Effect on work already done
- **Preview artifact: rebuilt** as a bilingual menu and re-verified. This is current.
- **Lovable project: now partly wrong.** The Postgres schema models products, variants and stock;
  the hand-written routes include product detail, cart and checkout. The schema needs replacing
  with sections/dishes/dietary tags, and the commerce routes need deleting. The design system,
  i18n layer, RTL handling, logo component and page chrome all still apply unchanged.

### Revised list of what is still needed from the owner
1. **The real menu** — sections, dish names, descriptions, prices in QAR, in English and Arabic.
2. **Dish photography** (or a decision to launch without it).
3. **Dietary and allergen data**, confirmed per dish. Nothing will be asserted without it.
4. **Location and opening hours** for the Visit page.
5. **Service details** — delivery areas and any fees, pickup address, catering lead time.
6. **Contact details** — business phone, email, WhatsApp Business number.
7. **Brand story** for the About page.
8. **Privacy and Terms** wording, if analytics or cookies will be used.
9. **Logo master** — the supplied file is a screenshot; a vector or high-resolution transparent
   original is still worth having.
10. Production domain and deployment approval.

**No longer needed:** payment provider, merchant credentials, supported payment methods, cash on
delivery, refund handling, test-payment approval, returns and cancellation policies, order status
workflow.
