/**
 * Sample catalogue — mirrors the seeded rows in the real Postgres schema, including its
 * deliberate edge cases: an out-of-stock item, an item with no Arabic name (to exercise the
 * English fallback), and a variant with zero stock.
 *
 * Every row is sample data. Nothing here is a real repeat product, price or stock level.
 */
export interface Variant {
  id: string;
  optionNameEn: string;
  optionNameAr: string;
  valueEn: string;
  valueAr: string;
  stock: number;
}
export interface Product {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  descEn: string | null;
  descAr: string | null;
  price: number;
  categorySlug: string;
  featured: boolean;
  stock: number;
  variants: Variant[];
  tone: number;
  createdAt: number;
}
export interface Category {
  slug: string;
  nameEn: string;
  nameAr: string;
}

export const categories: Category[] = [
  { slug: "sample-category-a", nameEn: "Sample Category A", nameAr: "فئة تجريبية أ" },
  { slug: "sample-category-b", nameEn: "Sample Category B", nameAr: "فئة تجريبية ب" },
];

const sizes = (p: string, s: [string, string, number][]): Variant[] =>
  s.map(([v, ar, stock], i) => ({
    id: `${p}-v${i}`,
    optionNameEn: "Size",
    optionNameAr: "المقاس",
    valueEn: v,
    valueAr: ar,
    stock,
  }));

export const products: Product[] = [
  {
    id: "p1", slug: "sample-item-01", nameEn: "Sample Item 01", nameAr: "منتج تجريبي ٠١",
    descEn: "Placeholder description for a sample item.", descAr: "وصف تجريبي لمنتج للعرض فقط.",
    price: 100, categorySlug: "sample-category-a", featured: true, stock: 8, tone: 0.90,
    variants: sizes("p1", [["S", "S", 3], ["M", "M", 0], ["L", "L", 5]]), createdAt: 6,
  },
  {
    id: "p2", slug: "sample-item-02", nameEn: "Sample Item 02", nameAr: "منتج تجريبي ٠٢",
    descEn: "Placeholder description for a sample item.", descAr: null,
    price: 140, categorySlug: "sample-category-a", featured: true, stock: 10, tone: 0.82,
    variants: [], createdAt: 5,
  },
  {
    // No Arabic name on purpose: the Arabic storefront must fall back to English, not blank.
    id: "p3", slug: "sample-item-03", nameEn: "Sample Item 03", nameAr: null,
    descEn: "Placeholder description for a sample item.", descAr: null,
    price: 180, categorySlug: "sample-category-a", featured: true, stock: 0, tone: 0.70,
    variants: [], createdAt: 4,
  },
  {
    id: "p4", slug: "sample-item-04", nameEn: "Sample Item 04", nameAr: "منتج تجريبي ٠٤",
    descEn: "Placeholder description for a sample item.", descAr: "وصف تجريبي لمنتج للعرض فقط.",
    price: 220, categorySlug: "sample-category-b", featured: false, stock: 10, tone: 0.60,
    variants: sizes("p4", [["One size", "مقاس واحد", 10]]), createdAt: 3,
  },
  {
    id: "p5", slug: "sample-item-05", nameEn: "Sample Item 05", nameAr: "منتج تجريبي ٠٥",
    descEn: "Placeholder description for a sample item.", descAr: "وصف تجريبي لمنتج للعرض فقط.",
    price: 260, categorySlug: "sample-category-b", featured: false, stock: 4, tone: 0.48,
    variants: [], createdAt: 2,
  },
  {
    id: "p6", slug: "sample-item-06", nameEn: "Sample Item 06", nameAr: "منتج تجريبي ٠٦",
    descEn: "Placeholder description for a sample item.", descAr: "وصف تجريبي لمنتج للعرض فقط.",
    price: 320, categorySlug: "sample-category-b", featured: false, stock: 10, tone: 0.33,
    variants: [], createdAt: 1,
  },
];

export function stockFor(p: Product, v?: Variant | null) {
  const qty = v ? v.stock : p.variants.length ? p.variants.reduce((s, x) => s + x.stock, 0) : p.stock;
  return { qty, available: qty > 0, max: Math.max(0, qty) };
}

export const formatQAR = (n: number) =>
  new Intl.NumberFormat("en-QA", { style: "currency", currency: "QAR", maximumFractionDigits: 0 }).format(n);
