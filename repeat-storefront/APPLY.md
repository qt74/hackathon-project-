# repeat storefront — missing pages, written by hand

These are the route files the Lovable build never created, written against the project's own
conventions (TanStack Start file-based routing, the existing `@/i18n`, `@/lib/catalog`,
`@/lib/cart`, `@/lib/seo` and `@/components/store/ui` APIs).

Lovable project: `2ea7dc0a-037a-4cec-9cac-185094ed4572`

## What this adds

17 route files plus one shared component and a rewritten `BrandLogo`:

| Path | Route |
| --- | --- |
| `src/routes/index.tsx` | `/` → redirects to `/en` |
| `src/routes/$locale.tsx` | locale layout: validates locale, sets `lang`/`dir`, mounts `CartProvider`, skip link, banner, header, footer, cart drawer |
| `src/routes/$locale/index.tsx` | homepage, every section driven by `homepage_content` |
| `src/routes/$locale/shop/index.tsx` | catalogue |
| `src/routes/$locale/shop/$categorySlug.tsx` | category |
| `src/routes/$locale/collections.tsx` | collections index |
| `src/routes/$locale/product/$slug.tsx` | product detail |
| `src/routes/$locale/cart.tsx` | cart page |
| `src/routes/$locale/checkout.tsx` | checkout, payment explicitly unconfigured |
| `src/routes/$locale/search.tsx` | search |
| `src/routes/$locale/{about,contact,faq,delivery,returns,privacy,terms}.tsx` | content + policy pages |
| `src/components/store/shop.tsx` | shared catalogue view (filters, sort, states) |
| `src/components/brand/BrandLogo.tsx` | **rewritten** to use the real logo |

## How to apply

1. **Add the logo asset.** Copy `repeat-logo.png` (included here) to
   `src/assets/brand/repeat-logo.png`, and delete the placeholder `src/assets/brand/repeat-logo.svg`.

2. **Copy the files** in `src/` over the project's `src/`, replacing `src/routes/index.tsx` and
   `src/components/brand/BrandLogo.tsx`.

3. **One required one-line edit** in `src/components/store/chrome.tsx`. The footer still passes a
   colour variant, and the new `BrandLogo` no longer takes one (the badge is a fixed-colour asset
   and must never be recoloured):

   ```diff
   - <BrandLogo size="lg" variant="white" />
   + <BrandLogo size="lg" />
   ```

   The footer sits on black; the badge's off-white disc reads correctly against it.

4. **Optional — favicon and social image.** `BrandLogo.tsx` exports `brandLogoUrl`. In
   `src/routes/__root.tsx` you can point the icon link and `og:image` at it instead of
   `/favicon.ico`.

5. `routeTree.gen.ts` is generated — do not hand-edit it. It regenerates on the next dev/build run.

No changes to `src/i18n/en.ts` or `ar.ts` are needed: all 92 translation keys these files use
already exist in the dictionary (verified key-by-key).

## What was verified, and what was not

**Verified**
- Every file parses cleanly (esbuild, TSX).
- Every translation key used exists in `en.ts` — checked by extracting all 92 keys and diffing
  against the dictionary. A missing key would be a TypeScript error, since `TKey` is a union.
- Component, hook and query APIs match the real signatures, read from the project source:
  `useCart`, `stockFor`, `productQuery`, `productsQuery`, `categoriesQuery`, `homepageQuery`,
  `pick`, `pageHead`, `PolicyPage`, `ProductGrid`, `GridSkeleton`, `ErrorState`, `EmptyState`,
  `PageHeader`, `Pending`, `PreviewBanner`, `QtyStepper`, `CartLines`, `INSTAGRAM_URL`.
- Only utility classes that exist in `styles.css` are used (`container-x`, `section-y`, `type-*`,
  `skeleton`, `pending-block`, `no-scrollbar`, `safe-*`, `fade-up`).

**NOT verified — this code has never been compiled or run.** It was written from outside the
project, with no access to its `node_modules`. Expect to fix small type errors on first build,
most likely around TanStack Router's generated link types. Nothing here has been seen in a browser,
so no claim is made about how it looks or behaves.

## Design decisions worth knowing

- **Category is in the URL; sort and availability are local state.** Categories stay shareable and
  indexable, without the complexity of validated search params on two routes.
- **Variant limitation.** `product_variants` stores one `option_name`/`option_value` pair per row,
  so it cannot express combinations (Size x Colour). The product page groups rows by option name
  for display and selects a single row. A product with two real option groups needs a
  variant-combination table before it can be modelled correctly. This is flagged in a comment in
  `$slug.tsx`.
- **Checkout validates and stops.** It never creates an order, never shows success, never simulates
  payment. The submit button is disabled and a notice states that no provider is configured.
- **Discount input is disabled**, with a note, rather than accepting a code it cannot validate.
- **Contact shows Instagram only.** No phone, email or WhatsApp — none has been supplied.
- **Hero collapses** when no headline and no image exist, so no slogan is ever invented.
- **Policy bodies** all render the "Content pending approval — not legally binding" block.
