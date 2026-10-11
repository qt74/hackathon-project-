import { useEffect } from "react";
import { Outlet, createFileRoute, notFound } from "@tanstack/react-router";

import { CartDrawer, Footer, Header } from "@/components/store/chrome";
import { PreviewBanner } from "@/components/store/ui";
import { CartProvider } from "@/lib/cart";
import { isLocale, toLocale, translate } from "@/i18n";

/**
 * Locale layout. Owns the <html> lang/dir switch, the cart provider and the page chrome.
 * Any locale other than "en" or "ar" 404s rather than silently falling back, so a typo
 * in a URL never renders a half-translated page.
 */
export const Route = createFileRoute("/$locale")({
  beforeLoad: ({ params }) => {
    if (!isLocale(params.locale)) throw notFound();
  },
  component: LocaleLayout,
});

function LocaleLayout() {
  const { locale: raw } = Route.useParams();
  const locale = toLocale(raw);
  const dir = locale === "ar" ? "rtl" : "ltr";

  // Drives the RTL font swap and logical-property resolution in styles.css.
  useEffect(() => {
    const el = document.documentElement;
    el.lang = locale;
    el.dir = dir;
  }, [locale, dir]);

  return (
    <CartProvider>
      {/* dir is also set here so the server-rendered subtree is correct before hydration. */}
      <div dir={dir} lang={locale} className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-3 focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
        >
          {translate(locale, "a11y.skip")}
        </a>
        <PreviewBanner />
        <Header />
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        <Footer />
        <CartDrawer />
      </div>
    </CartProvider>
  );
}
