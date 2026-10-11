# Brownie photography

`originals/` holds the files as supplied (2000px WebP). Note: the owner sent five files,
but two were byte-identical (`1.webp` and `3.webp`, same MD5), so only four are distinct.
`2.webp` is a **layout mockup**, not a photograph — it carries headline copy that is not
repeat's approved wording and has deliberately not been used.

The files alongside this README are the optimised derivatives used in the preview:
- `hero.webp` (1500px) — from `5.webp`, the full-bleed home page image
- `tray.webp` (1200px) — from `4.webp`, About page
- `t1`–`t6.webp` (520px squares) — centre-cropped cells of the `1.webp` contact sheet;
  `t2`, `t3`, `t5`, `t6` are used as item thumbnails and `t4` as the About texture

They are inlined as base64 in `repeat-preview/src/photos.ts` so the preview stays a
single self-contained file.

**Open question for the owner:** are these photographs of repeat's actual products? If
not, they are representative imagery and should be replaced with real product shots
before launch — a menu photo that is not the product is misleading to customers.
