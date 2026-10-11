export type Locale = "en" | "ar";

export const en = {
  skip: "Skip to content",
  menu: "Menu", about: "About", visit: "Visit", home: "Home",
  openMenu: "Open menu", close: "Close",
  langToggle: "ع", langLabel: "Switch to Arabic",

  bannerText: "Preview — placeholder menu. Not repeat's real dishes or prices.",
  bannerDismiss: "Dismiss preview notice",
  placeholderNote:
    "The sections, dishes and prices below are placeholders, shown to demonstrate layout. They will be replaced with repeat's real menu.",

  heroPending: "Headline pending approval — no slogan has been invented.",
  viewMenu: "View menu",
  sampleImage: "Sample image",

  howToOrder: "How to order",
  delivery: "Delivery", pickup: "Pickup", dineIn: "Dine-in", catering: "Catering",
  deliveryBody: "Delivery areas, fees and times pending approval.",
  pickupBody: "Collection address and opening hours pending approval.",
  dineInBody: "Scan at the table to browse this menu.",
  cateringBody: "Catering and pre-order details pending approval.",

  allSections: "All",
  dietary: "Dietary", dietaryAll: "No filter",
  vegetarian: "Vegetarian", vegan: "Vegan", glutenFree: "Gluten free",
  containsNuts: "Contains nuts", spicy: "Spicy",
  legend: "Dietary key",
  allergenNote: "Full allergen information pending approval. Please ask staff about allergies.",
  unavailable: "Unavailable today",
  searchLabel: "Search the menu",
  noResults: "No dishes match.",
  itemCount: "{n} dishes",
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
    "الأقسام والأطباق والأسعار أدناه تجريبية، لعرض التصميم فقط. سيتم استبدالها بقائمة repeat الحقيقية.",

  heroPending: "العنوان قيد الاعتماد — لم يتم ابتكار أي شعار.",
  viewMenu: "تصفح القائمة",
  sampleImage: "صورة تجريبية",

  howToOrder: "كيفية الطلب",
  delivery: "التوصيل", pickup: "الاستلام", dineIn: "تناول في المطعم", catering: "خدمة المناسبات",
  deliveryBody: "مناطق ورسوم وأوقات التوصيل قيد الاعتماد.",
  pickupBody: "عنوان الاستلام وساعات العمل قيد الاعتماد.",
  dineInBody: "امسح الرمز على الطاولة لتصفح هذه القائمة.",
  cateringBody: "تفاصيل خدمة المناسبات والطلب المسبق قيد الاعتماد.",

  allSections: "الكل",
  dietary: "الخيارات الغذائية", dietaryAll: "بدون تصفية",
  vegetarian: "نباتي", vegan: "نباتي صرف", glutenFree: "خالٍ من الغلوتين",
  containsNuts: "يحتوي على مكسرات", spicy: "حار",
  legend: "دليل الرموز الغذائية",
  allergenNote: "معلومات مسببات الحساسية الكاملة قيد الاعتماد. يُرجى إبلاغ الموظفين بأي حساسية.",
  unavailable: "غير متوفر اليوم",
  searchLabel: "ابحث في القائمة",
  noResults: "لا توجد أطباق مطابقة.",
  itemCount: "{n} أطباق",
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
