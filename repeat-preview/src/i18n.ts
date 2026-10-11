export type Locale = "en" | "ar";

export const en = {
  skip: "Skip to content",
  shop: "Shop", collections: "Collections", about: "About", contact: "Contact",
  menu: "Menu", close: "Close", search: "Search", cart: "Cart", home: "Home",
  langToggle: "ع", langLabel: "Switch to Arabic",
  bannerText: "Preview environment — sample catalogue data. Not real products or prices.",
  bannerDismiss: "Dismiss preview notice",
  sampleImage: "Sample image",
  heroPending: "Hero headline pending approval — no slogan has been invented.",
  featured: "Featured", newArrivals: "New arrivals", viewAll: "View all",
  followInstagram: "Follow on Instagram",
  all: "All", availability: "Availability", inStockOnly: "In stock only", allItems: "All items",
  sort: "Sort", sortNewest: "Newest", sortPriceAsc: "Price: low to high", sortPriceDesc: "Price: high to low",
  emptyShop: "No products match these filters.", itemCount: "{n} items",
  inStock: "In stock", outOfStock: "Out of stock",
  quantity: "Quantity", decrease: "Decrease quantity", increase: "Increase quantity",
  addToCart: "Add to cart", added: "Added", selectOption: "Select {option}",
  related: "You may also like", description: "Description", delivery: "Delivery",
  remove: "Remove", subtotal: "Subtotal", emptyCart: "Your cart is empty.",
  continueShopping: "Continue shopping", checkout: "Checkout", viewCart: "View cart",
  discount: "Discount code", apply: "Apply", discountPending: "Discount codes are not active yet.",
  checkoutTitle: "Checkout",
  payNotice: "Payment provider not yet configured",
  payNoticeBody: "Orders cannot be placed in this preview. No payment will be taken.",
  contactHeading: "Contact", shippingHeading: "Delivery address", summary: "Order summary",
  fullName: "Full name", email: "Email", phone: "Phone", address: "Address", city: "City",
  notes: "Delivery notes", payUnavailable: "Payment unavailable",
  required: "This field is required.", invalidEmail: "Enter a valid email address.",
  searchLabel: "Search products", searchPrompt: "Type a product name to search.",
  noResults: "No products found for “{q}”.", results: "{n} results for “{q}”",
  pending: "Content pending approval — not legally binding.",
  pageAbout: "About", pageContact: "Contact", pageFaq: "FAQ", pageDelivery: "Delivery",
  pageReturns: "Returns", pagePrivacy: "Privacy policy", pageTerms: "Terms of service",
  ourStory: "Our story", theStudio: "The studio", enquiries: "Enquiries", instagram: "Instagram",
  faqOrders: "Orders", faqDelivery: "Delivery", faqReturns: "Returns", faqCare: "Product care",
  deliveryAreas: "Delivery areas", deliveryTimes: "Delivery times", deliveryFees: "Delivery fees",
  returnsEligibility: "Eligibility", returnsProcess: "How to return", returnsRefunds: "Refunds",
  privacyCollect: "Information we collect", privacyUse: "How we use information", privacyRights: "Your rights",
  termsUse: "Use of this website", termsOrders: "Orders and pricing", termsLaw: "Governing law",
  footerShop: "Shop", footerHelp: "Help", footerFollow: "Follow",
  notFound: "Page not found", backHome: "Back to home",
};

export const ar: Record<keyof typeof en, string> = {
  skip: "تخطَّ إلى المحتوى",
  shop: "المتجر", collections: "التشكيلات", about: "عن العلامة", contact: "تواصل",
  menu: "القائمة", close: "إغلاق", search: "بحث", cart: "السلة", home: "الرئيسية",
  langToggle: "EN", langLabel: "التبديل إلى الإنجليزية",
  bannerText: "بيئة تجريبية — بيانات منتجات للعرض فقط. ليست منتجات أو أسعاراً حقيقية.",
  bannerDismiss: "إخفاء إشعار المعاينة",
  sampleImage: "صورة تجريبية",
  heroPending: "عنوان القسم الرئيسي قيد الاعتماد — لم يتم ابتكار أي شعار.",
  featured: "مختارات", newArrivals: "وصل حديثاً", viewAll: "عرض الكل",
  followInstagram: "تابعنا على إنستغرام",
  all: "الكل", availability: "التوفر", inStockOnly: "المتوفر فقط", allItems: "كل المنتجات",
  sort: "الترتيب", sortNewest: "الأحدث", sortPriceAsc: "السعر: من الأقل", sortPriceDesc: "السعر: من الأعلى",
  emptyShop: "لا توجد منتجات مطابقة لهذه الفلاتر.", itemCount: "{n} منتجات",
  inStock: "متوفر", outOfStock: "غير متوفر",
  quantity: "الكمية", decrease: "تقليل الكمية", increase: "زيادة الكمية",
  addToCart: "أضف إلى السلة", added: "تمت الإضافة", selectOption: "اختر {option}",
  related: "قد يعجبك أيضاً", description: "الوصف", delivery: "التوصيل",
  remove: "إزالة", subtotal: "المجموع الفرعي", emptyCart: "سلتك فارغة.",
  continueShopping: "متابعة التسوق", checkout: "إتمام الطلب", viewCart: "عرض السلة",
  discount: "رمز الخصم", apply: "تطبيق", discountPending: "رموز الخصم غير مفعّلة بعد.",
  checkoutTitle: "إتمام الطلب",
  payNotice: "لم يتم إعداد مزوّد الدفع بعد",
  payNoticeBody: "لا يمكن إتمام الطلبات في هذه المعاينة. لن يتم تحصيل أي مبلغ.",
  contactHeading: "بيانات التواصل", shippingHeading: "عنوان التوصيل", summary: "ملخص الطلب",
  fullName: "الاسم الكامل", email: "البريد الإلكتروني", phone: "رقم الهاتف", address: "العنوان", city: "المدينة",
  notes: "ملاحظات التوصيل", payUnavailable: "الدفع غير متاح",
  required: "هذا الحقل مطلوب.", invalidEmail: "أدخل بريداً إلكترونياً صالحاً.",
  searchLabel: "ابحث عن المنتجات", searchPrompt: "اكتب اسم المنتج للبحث.",
  noResults: "لا توجد نتائج لـ ”{q}“.", results: "{n} نتائج لـ ”{q}“",
  pending: "المحتوى قيد الاعتماد — غير ملزم قانونياً.",
  pageAbout: "عن العلامة", pageContact: "تواصل", pageFaq: "الأسئلة الشائعة", pageDelivery: "التوصيل",
  pageReturns: "الإرجاع", pagePrivacy: "سياسة الخصوصية", pageTerms: "الشروط والأحكام",
  ourStory: "قصتنا", theStudio: "الاستوديو", enquiries: "الاستفسارات", instagram: "إنستغرام",
  faqOrders: "الطلبات", faqDelivery: "التوصيل", faqReturns: "الإرجاع", faqCare: "العناية بالمنتج",
  deliveryAreas: "مناطق التوصيل", deliveryTimes: "أوقات التوصيل", deliveryFees: "رسوم التوصيل",
  returnsEligibility: "الأهلية", returnsProcess: "كيفية الإرجاع", returnsRefunds: "المبالغ المستردة",
  privacyCollect: "المعلومات التي نجمعها", privacyUse: "كيف نستخدم المعلومات", privacyRights: "حقوقك",
  termsUse: "استخدام الموقع", termsOrders: "الطلبات والأسعار", termsLaw: "القانون الحاكم",
  footerShop: "المتجر", footerHelp: "المساعدة", footerFollow: "تابعنا",
  notFound: "الصفحة غير موجودة", backHome: "العودة للرئيسية",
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
