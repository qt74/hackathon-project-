/**
 * PLACEHOLDER MENU DATA for a sweet shop.
 *
 * repeat's real menu has not been supplied. Every section, item, price and dietary tag
 * below exists only to demonstrate structure and layout. Nothing here is a real repeat
 * product or price, and the preview banner says so on every screen.
 */

/** Allergen/dietary tags that actually matter for desserts. No "spicy"; nearly all sweets
 *  are vegetarian, so that tag carries no signal and is omitted. */
import { b1, b2, b3, b4 } from "./photos";

export type DietTag = "containsNuts" | "glutenFree" | "vegan" | "dairyFree" | "eggFree";

export interface PriceOption {
  labelEn: string;
  labelAr: string;
  price: number;
}
export interface MenuItem {
  id: string;
  nameEn: string;
  nameAr: string | null;
  descEn: string | null;
  descAr: string | null;
  /** Lowest price, used for the "from" label when there are portion options. */
  price: number;
  /** Sweet shops price by portion — slice vs whole, box of 6 vs 12. */
  options: PriceOption[];
  sectionSlug: string;
  tags: DietTag[];
  featured: boolean;
  available: boolean;
  /** Needs ordering ahead (custom cakes, large boxes). */
  preOrder: boolean;
  /** Real product photography where it exists; null falls back to a labelled placeholder. */
  photo: string | null;
  tone: number;
}
export interface Section {
  slug: string;
  nameEn: string;
  nameAr: string;
}

export const sections: Section[] = [
  { slug: "cakes", nameEn: "Cakes", nameAr: "الكيك" },
  { slug: "cookies", nameEn: "Cookies & Brownies", nameAr: "الكوكيز والبراوني" },
  { slug: "pastries", nameEn: "Pastries", nameAr: "المعجنات الحلوة" },
  { slug: "gifting", nameEn: "Boxes & Gifting", nameAr: "علب وهدايا" },
  { slug: "drinks", nameEn: "Drinks", nameAr: "المشروبات" },
];

const slice = (a: number, b: number): PriceOption[] => [
  { labelEn: "Slice", labelAr: "قطعة", price: a },
  { labelEn: "Whole", labelAr: "كاملة", price: b },
];
const box = (a: number, b: number): PriceOption[] => [
  { labelEn: "Box of 6", labelAr: "علبة 6", price: a },
  { labelEn: "Box of 12", labelAr: "علبة 12", price: b },
];

let n = 0;
const item = (
  sectionSlug: string,
  options: PriceOption[] | number,
  tags: DietTag[],
  o: { featured?: boolean; available?: boolean; preOrder?: boolean; arName?: boolean; arDesc?: boolean; photo?: string } = {},
): MenuItem => {
  n += 1;
  const label = String(n).padStart(2, "0");
  const opts = typeof options === "number" ? [] : options;
  return {
    id: `i${label}`,
    nameEn: `Sample Item ${label}`,
    // One item deliberately has no Arabic name, to prove the English fallback works.
    nameAr: o.arName === false ? null : `صنف تجريبي ${label}`,
    descEn: "Placeholder description. Replace with the real product description.",
    descAr: o.arDesc === false ? null : "وصف تجريبي. يُستبدل بالوصف الحقيقي للمنتج.",
    price: typeof options === "number" ? options : Math.min(...opts.map((x) => x.price)),
    options: opts,
    sectionSlug,
    tags,
    featured: o.featured ?? false,
    available: o.available ?? true,
    preOrder: o.preOrder ?? false,
    photo: o.photo ?? null,
    tone: 0.3 + ((n * 37) % 60) / 100,
  };
};

export const menu: MenuItem[] = [
  item("cakes", slice(32, 210), ["containsNuts"]),
  item("cakes", slice(28, 185), ["glutenFree"]),
  item("cakes", slice(30, 195), ["vegan", "dairyFree", "eggFree"], { preOrder: true }),
  item("cakes", 240, [], { preOrder: true, arName: false }),
  // The brownie photography the owner supplied sits on these items.
  item("cookies", box(45, 85), ["containsNuts"], { featured: true, photo: b1 }),
  item("cookies", box(42, 78), ["containsNuts"], { featured: true, photo: b2 }),
  item("cookies", slice(26, 150), ["containsNuts"], { featured: true, photo: b4 }),
  item("cookies", 18, [], { available: false, photo: b3 }),
  item("pastries", 22, ["containsNuts"], { arDesc: false }),
  item("pastries", 26, ["eggFree"]),
  item("gifting", box(95, 170), ["containsNuts"], { preOrder: true }),
  item("gifting", 150, ["vegan", "dairyFree", "eggFree"], { preOrder: true }),
  item("drinks", 18, ["vegan", "dairyFree"]),
  item("drinks", 22, [], {}),
];

/** How customers get the order. Details are pending — none are invented here. */
export const serviceModes = ["delivery", "pickup", "catering"] as const;
export type ServiceMode = (typeof serviceModes)[number];

export const formatQAR = (v: number) =>
  new Intl.NumberFormat("en-QA", { style: "currency", currency: "QAR", maximumFractionDigits: 0 }).format(v);
