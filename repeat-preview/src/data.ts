/**
 * PLACEHOLDER MENU DATA.
 *
 * repeat's real menu has not been supplied. Every section name, dish, price and dietary
 * tag below exists only to show structure and layout. Nothing here is a real repeat dish
 * or price, and the preview banner says so on every screen.
 */
export type DietTag = "vegetarian" | "vegan" | "glutenFree" | "containsNuts" | "spicy";

export interface MenuItem {
  id: string;
  nameEn: string;
  nameAr: string | null;
  descEn: string | null;
  descAr: string | null;
  price: number;
  sectionSlug: string;
  tags: DietTag[];
  featured: boolean;
  available: boolean;
  tone: number;
}
export interface Section {
  slug: string;
  nameEn: string;
  nameAr: string;
}

export const sections: Section[] = [
  { slug: "breakfast", nameEn: "Breakfast", nameAr: "الفطور" },
  { slug: "mains", nameEn: "Mains", nameAr: "الأطباق الرئيسية" },
  { slug: "sides", nameEn: "Sides", nameAr: "المقبلات" },
  { slug: "sweets", nameEn: "Sweets", nameAr: "الحلويات" },
  { slug: "drinks", nameEn: "Drinks", nameAr: "المشروبات" },
];

let n = 0;
const item = (
  sectionSlug: string,
  price: number,
  tags: DietTag[],
  opts: { featured?: boolean; available?: boolean; arName?: boolean; arDesc?: boolean } = {},
): MenuItem => {
  n += 1;
  const label = String(n).padStart(2, "0");
  return {
    id: `i${label}`,
    nameEn: `Sample Dish ${label}`,
    // One item deliberately has no Arabic name, to prove the English fallback works.
    nameAr: opts.arName === false ? null : `طبق تجريبي ${label}`,
    descEn: "Placeholder description. Replace with the real dish description.",
    descAr: opts.arDesc === false ? null : "وصف تجريبي. يُستبدل بوصف الطبق الحقيقي.",
    price,
    sectionSlug,
    tags,
    featured: opts.featured ?? false,
    available: opts.available ?? true,
    tone: 0.3 + ((n * 37) % 60) / 100,
  };
};

export const menu: MenuItem[] = [
  item("breakfast", 28, ["vegetarian"], { featured: true }),
  item("breakfast", 34, ["vegetarian", "containsNuts"]),
  item("breakfast", 26, ["vegan", "glutenFree"]),
  item("mains", 58, [], { featured: true }),
  item("mains", 64, ["spicy"]),
  item("mains", 72, ["glutenFree"], { arName: false }),
  item("mains", 48, ["vegetarian"], { available: false }),
  item("sides", 18, ["vegan"]),
  item("sides", 22, ["vegetarian", "containsNuts"], { arDesc: false }),
  item("sweets", 32, ["vegetarian", "containsNuts"], { featured: true }),
  item("sweets", 28, ["vegan", "glutenFree"]),
  item("drinks", 16, ["vegan", "glutenFree"]),
  item("drinks", 20, ["vegetarian"]),
];

/** How customers get the food. Details are pending — none are invented here. */
export const serviceModes = ["delivery", "pickup", "dineIn", "catering"] as const;
export type ServiceMode = (typeof serviceModes)[number];

export const formatQAR = (v: number) =>
  new Intl.NumberFormat("en-QA", { style: "currency", currency: "QAR", maximumFractionDigits: 0 }).format(v);
