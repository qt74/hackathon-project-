export type Locale = "en" | "ar";

export const en = {
  skip: "Skip to content",
  menu: "Menu", about: "About", visit: "Visit", home: "Home",
  openMenu: "Open menu", close: "Close",
  langToggle: "ع", langLabel: "Switch to Arabic",

  bannerText: "Preview — placeholder menu. Not repeat's real products or prices.",
  bannerDismiss: "Dismiss preview notice",
  placeholderNote:
    "The sections, items and prices below are placeholders, shown to demonstrate layout. They will be replaced with repeat's real menu.",

  aboutLead: "repeat is a local Qatari brand.",
  aboutBody: "Everything is freshly made at home, with high-quality ingredients.",
  pillarLocal: "Local Qatari brand",
  pillarFresh: "Freshly made at home",
  pillarQuality: "High-quality ingredients",
  viewMenu: "View menu",
  sampleImage: "Sample image",

  howToOrder: "How to order",
  delivery: "Delivery", pickup: "Pickup", dineIn: "Dine-in", catering: "Catering",
  deliveryBody: "Delivery areas, fees and times pending approval.",
  pickupBody: "Collection address and opening hours pending approval.",
  dineInBody: "Scan at the table to browse this menu.",
  cateringBody: "Event orders, custom cakes and gift boxes. Lead times pending approval.",

  allSections: "All",
  dietary: "Dietary", dietaryAll: "No filter",
  vegan: "Vegan", glutenFree: "Gluten free", dairyFree: "Dairy free",
  eggFree: "Egg free", containsNuts: "Contains nuts",
  noNuts: "Without nuts",
  legend: "Dietary key",
  from: "From",
  preOrder: "Pre-order",
  preOrderNote: "Requires ordering ahead. Lead time pending approval.",
  allergenNote: "Allergen information is pending approval and is not yet confirmed. Several items are made where nuts are present. Please speak to staff about any allergy before ordering.",
  unavailable: "Unavailable today",
  searchLabel: "Search the menu",
  noResults: "No items match.",
  itemCount: "{n} items",
  featured: "Signatures",

  contact: "Contact", instagram: "Instagram", location: "Location", hours: "Opening hours",
  pending: "Content pending approval — not legally binding.",
  pageAbout: "About", pageVisit: "Visit", pagePrivacy: "Privacy policy", pageTerms: "Terms",
  ourStory: "Our story",
  privacyCollect: "Information we collect", privacyUse: "How we use information",
  termsUse: "Use of this website",
  footerBrowse: "Browse", footerMore: "More", footerFollow: "Follow",
};

export const ar: Record<keyof typeof en, string> = {
  skip: "تخطَّ إلى المحتوى",
  menu: "القائمة", about: "عن المطعم", visit: "زورونا", home: "الرئيسية",
  openMenu: "فتح القائمة", close: "إغلاق",
  langToggle: "EN", langLabel: "التبديل إلى الإنجليزية",

  bannerText: "معاينة — قائمة تجريبية. ليست أطباق أو أسعار repeat الحقيقية.",
  bannerDismiss: "إخفاء إشعار المعاينة",
  placeholderNote:
    "الأقسام والأصناف والأسعار أدناه تجريبية، لعرض التصميم فقط. سيتم استبدالها بقائمة repeat الحقيقية.",

  aboutLead: "repeat علامة تجارية قطرية محلية.",
  aboutBody: "نحضّر جميع أصنافنا طازجة في المنزل، بمكونات عالية الجودة.",
  pillarLocal: "علامة قطرية محلية",
  pillarFresh: "تُحضَّر طازجة في المنزل",
  pillarQuality: "مكونات عالية الجودة",
  viewMenu: "تصفح القائمة",
  sampleImage: "صورة تجريبية",

  howToOrder: "كيفية الطلب",
  delivery: "التوصيل", pickup: "الاستلام", dineIn: "تناول في المطعم", catering: "خدمة المناسبات",
  deliveryBody: "مناطق ورسوم وأوقات التوصيل قيد الاعتماد.",
  pickupBody: "عنوان الاستلام وساعات العمل قيد الاعتماد.",
  dineInBody: "امسح الرمز على الطاولة لتصفح هذه القائمة.",
  cateringBody: "طلبات المناسبات والكيك المخصص وعلب الهدايا. مدة التحضير قيد الاعتماد.",

  allSections: "الكل",
  dietary: "الخيارات الغذائية", dietaryAll: "بدون تصفية",
  vegan: "نباتي صرف", glutenFree: "خالٍ من الغلوتين", dairyFree: "خالٍ من الألبان",
  eggFree: "خالٍ من البيض", containsNuts: "يحتوي على مكسرات",
  noNuts: "بدون مكسرات",
  legend: "دليل الرموز الغذائية",
  from: "ابتداءً من",
  preOrder: "طلب مسبق",
  preOrderNote: "يتطلب الطلب المسبق. مدة التحضير قيد الاعتماد.",
  allergenNote: "معلومات مسببات الحساسية قيد الاعتماد ولم تُعتمد بعد. تُحضَّر عدة أصناف في مكان توجد فيه المكسرات. يُرجى إبلاغ الموظفين بأي حساسية قبل الطلب.",
  unavailable: "غير متوفر اليوم",
  searchLabel: "ابحث في القائمة",
  noResults: "لا توجد أصناف مطابقة.",
  itemCount: "{n} أصناف",
  featured: "أطباقنا المميزة",

  contact: "تواصل", instagram: "إنستغرام", location: "الموقع", hours: "ساعات العمل",
  pending: "المحتوى قيد الاعتماد — غير ملزم قانونياً.",
  pageAbout: "عن المطعم", pageVisit: "زورونا", pagePrivacy: "سياسة الخصوصية", pageTerms: "الشروط",
  ourStory: "قصتنا",
  privacyCollect: "المعلومات التي نجمعها", privacyUse: "كيف نستخدم المعلومات",
  termsUse: "استخدام الموقع",
  footerBrowse: "تصفح", footerMore: "المزيد", footerFollow: "تابعنا",
};

export type TKey = keyof typeof en;
const dict: Record<Locale, Record<TKey, string>> = { en, ar };

export function makeT(locale: Locale) {
  return (key: TKey, vars?: Record<string, string | number>) => {
    let s = dict[locale][key];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

/** Arabic falls back to English when a field is empty, never to a blank. */
export const pick = (locale: Locale, e: string | null, a: string | null) =>
  locale === "ar" && a && a.trim() ? a : (e ?? "");
