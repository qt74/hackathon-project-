import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { logoDataUri } from "./logo";
import { categories, formatQAR, products, stockFor, type Product, type Variant } from "./data";
import { makeT, pick, type Locale, type TKey } from "./i18n";

const INSTAGRAM_URL = "https://www.instagram.com/repeat.qa";

type Route =
  | { n: "home" } | { n: "shop"; cat?: string } | { n: "collections" }
  | { n: "product"; slug: string } | { n: "cart" } | { n: "checkout" } | { n: "search" }
  | { n: "page"; key: PageKey };
type PageKey = "about" | "contact" | "faq" | "delivery" | "returns" | "privacy" | "terms";

interface Line {
  key: string; productId: string; slug: string; nameEn: string; nameAr: string | null;
  variantEn: string | null; variantAr: string | null; price: number; tone: number;
  quantity: number; max: number;
}

/* ---------------------------------------------------------------- logo ---- */
/** Original repeat logo. Fixed-colour circular badge — never recoloured, cropped or distorted. */
function BrandLogo({ px, className = "" }: { px: number; className?: string }) {
  return (
    <img src={logoDataUri} alt="repeat" width={px} height={px}
      style={{ width: px, height: px }}
      className={`inline-block shrink-0 object-contain ${className}`} />
  );
}

/** No real product photography exists yet, so this is an explicit stand-in, never a fake photo. */
function SampleImage({ tone, label, eager }: { tone: number; label: string; eager?: boolean }) {
  const g = Math.round(tone * 255);
  return (
    <div className="relative aspect-[3/4] w-full overflow-hidden"
      style={{ backgroundColor: `rgb(${g},${g},${g - 2})` }}
      role="img" aria-label={label}>
      <span className="absolute bottom-2 start-2 text-[10px] uppercase tracking-[0.14em]"
        style={{ color: tone > 0.6 ? "#8A8A8A" : "rgba(255,255,255,.55)" }}>
        {label}
      </span>
      {!eager && null}
    </div>
  );
}

/* ---------------------------------------------------------------- app ----- */
export default function App() {
  const [locale, setLocale] = useState<Locale>("en");
  const [route, setRoute] = useState<Route>({ n: "home" });
  const [lines, setLines] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const t = makeT(locale);
  const dir = locale === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  useEffect(() => {
    setMenuOpen(false);
    mainRef.current?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [route]);

  const go = (r: Route) => setRoute(r);

  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.price, 0);

  function add(line: Omit<Line, "key">) {
    const key = `${line.productId}:${line.variantEn ?? "base"}`;
    setLines((prev) => {
      const hit = prev.find((l) => l.key === key);
      if (hit) return prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(l.max, l.quantity + line.quantity) } : l));
      return [...prev, { ...line, key }];
    });
    setCartOpen(true);
  }
  const setQty = (key: string, q: number) =>
    setLines((p) => p.map((l) => (l.key === key ? { ...l, quantity: Math.max(1, Math.min(l.max, q)) } : l)));
  const remove = (key: string) => setLines((p) => p.filter((l) => l.key !== key));

  const ctx = { locale, t, go, route, add, lines, setQty, remove, subtotal, count };

  return (
    <div dir={dir} lang={locale} className="flex min-h-screen flex-col bg-white">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-3 focus:bg-black focus:px-4 focus:py-2 focus:text-white">
        {t("skip")}
      </a>

      {!dismissed && (
        <div role="note" className="bg-black text-white">
          <div className="container-x flex items-center gap-3 py-2">
            <p className="min-w-0 flex-1 text-xs leading-snug">{t("bannerText")}</p>
            <button type="button" aria-label={t("bannerDismiss")} onClick={() => setDismissed(true)}
              className="grid h-8 w-8 shrink-0 place-items-center text-lg leading-none">×</button>
          </div>
        </div>
      )}

      <Header ctx={ctx} onCart={() => setCartOpen(true)} menuOpen={menuOpen} setMenuOpen={setMenuOpen} onLang={() => setLocale(locale === "en" ? "ar" : "en")} />

      <main id="main" ref={mainRef} className="flex-1">
        {route.n === "home" && <Home ctx={ctx} />}
        {route.n === "shop" && <Shop ctx={ctx} cat={route.cat} />}
        {route.n === "collections" && <Collections ctx={ctx} />}
        {route.n === "product" && <ProductPage ctx={ctx} slug={route.slug} />}
        {route.n === "cart" && <CartPage ctx={ctx} />}
        {route.n === "checkout" && <Checkout ctx={ctx} />}
        {route.n === "search" && <SearchPage ctx={ctx} />}
        {route.n === "page" && <ContentPage ctx={ctx} pageKey={route.key} />}
      </main>

      <Footer ctx={ctx} />
      <CartDrawer ctx={ctx} open={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
}

type Ctx = {
  locale: Locale; t: ReturnType<typeof makeT>; go: (r: Route) => void; route: Route;
  add: (l: Omit<Line, "key">) => void; lines: Line[]; setQty: (k: string, q: number) => void;
  remove: (k: string) => void; subtotal: number; count: number;
};

/* ------------------------------------------------------------- chrome ----- */
function NavLinks({ ctx, onNav, className }: { ctx: Ctx; onNav?: () => void; className?: string }) {
  const { t, go } = ctx;
  const items: [string, Route][] = [
    [t("shop"), { n: "shop" }], [t("collections"), { n: "collections" }],
    [t("about"), { n: "page", key: "about" }], [t("contact"), { n: "page", key: "contact" }],
  ];
  return (
    <ul className={className}>
      {items.map(([label, r]) => (
        <li key={label}>
          <a href="#" onClick={(e) => { e.preventDefault(); go(r); onNav?.(); }}
            className="hover:opacity-60">{label}</a>
        </li>
      ))}
    </ul>
  );
}

function Header({ ctx, onCart, menuOpen, setMenuOpen, onLang }: {
  ctx: Ctx; onCart: () => void; menuOpen: boolean; setMenuOpen: (b: boolean) => void; onLang: () => void;
}) {
  const { t, go, count } = ctx;
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-black/10 bg-white/95 backdrop-blur">
        <div className="container-x grid h-16 grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center">
            <button type="button" aria-label={t("menu")} aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
              className="-ms-3 grid h-11 w-11 place-items-center md:hidden">
              <Icon d="M3 6h18M3 12h18M3 18h18" />
            </button>
            <nav aria-label="Primary" className="hidden md:block">
              <NavLinks ctx={ctx} className="type-eyebrow flex gap-8" />
            </nav>
          </div>
          <a href="#" aria-label="repeat — home" onClick={(e) => { e.preventDefault(); go({ n: "home" }); }}>
            <BrandLogo px={40} />
          </a>
          <div className="-me-3 flex items-center justify-end">
            <button type="button" aria-label={t("search")} onClick={() => go({ n: "search" })}
              className="grid h-11 w-11 place-items-center">
              <Icon d="M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm10 2-4.35-4.35" />
            </button>
            <button type="button" aria-label={t("langLabel")} onClick={onLang}
              className="grid h-11 min-w-11 place-items-center text-sm">{t("langToggle")}</button>
            <button type="button" aria-label={`${t("cart")}, ${count}`} onClick={onCart}
              className="relative grid h-11 w-11 place-items-center">
              <Icon d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4H6ZM3 6h18M16 10a4 4 0 0 1-8 0" />
              {count > 0 && (
                <span className="absolute end-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-black px-1 text-[10px] tabular-nums text-white">
                  {count}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white md:hidden">
          <div className="container-x flex h-16 items-center justify-between">
            <BrandLogo px={40} />
            <button type="button" aria-label={t("close")} onClick={() => setMenuOpen(false)}
              className="-me-3 grid h-11 w-11 place-items-center"><Icon d="M18 6 6 18M6 6l12 12" /></button>
          </div>
          <nav aria-label="Primary" className="container-x flex-1 pt-8">
            <NavLinks ctx={ctx} onNav={() => setMenuOpen(false)} className="type-h1 space-y-5" />
          </nav>
        </div>
      )}
    </>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function Footer({ ctx }: { ctx: Ctx }) {
  const { t, go } = ctx;
  const help: [string, PageKey][] = [
    [t("pageFaq"), "faq"], [t("pageDelivery"), "delivery"], [t("pageReturns"), "returns"],
    [t("pagePrivacy"), "privacy"], [t("pageTerms"), "terms"],
  ];
  return (
    <footer className="bg-black text-white">
      <div className="container-x section-y grid gap-12 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <BrandLogo px={64} />
        <nav aria-label={t("footerShop")}>
          <h2 className="type-eyebrow mb-4 text-white/60">{t("footerShop")}</h2>
          <NavLinks ctx={ctx} className="space-y-2 text-sm" />
        </nav>
        <nav aria-label={t("footerHelp")}>
          <h2 className="type-eyebrow mb-4 text-white/60">{t("footerHelp")}</h2>
          <ul className="space-y-2 text-sm">
            {help.map(([label, key]) => (
              <li key={key}>
                <a href="#" onClick={(e) => { e.preventDefault(); go({ n: "page", key }); }}
                  className="hover:opacity-60">{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h2 className="type-eyebrow mb-4 text-white/60">{t("footerFollow")}</h2>
          <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" dir="ltr"
            className="text-sm underline underline-offset-4">@repeat.qa</a>
        </div>
      </div>
      <div className="container-x pb-8 type-small text-white/50" dir="ltr">© {new Date().getFullYear()} repeat</div>
    </footer>
  );
}

/* ---------------------------------------------------------------- bits ---- */
function PageHeader({ title }: { title: string }) {
  return (
    <header className="container-x pt-12 pb-8 md:pt-20 md:pb-12">
      <h1 className="type-h1">{title}</h1>
    </header>
  );
}
function Pending({ ctx }: { ctx: Ctx }) {
  return <div className="pending-block">{ctx.t("pending")}</div>;
}
function Btn({ children, onClick, disabled, variant = "solid", className = "", type = "button" }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean;
  variant?: "solid" | "outline"; className?: string; type?: "button" | "submit";
}) {
  const base = "inline-flex min-h-11 items-center justify-center rounded-[2px] px-6 type-eyebrow transition-opacity disabled:cursor-not-allowed disabled:opacity-35";
  const look = variant === "solid" ? "bg-black text-white hover:opacity-85" : "border border-black text-black hover:bg-black hover:text-white";
  return <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${look} ${className}`}>{children}</button>;
}

function ProductCard({ ctx, p }: { ctx: Ctx; p: Product }) {
  const { locale, t, go } = ctx;
  const name = pick(locale, p.nameEn, p.nameAr);
  const s = stockFor(p);
  return (
    <a href="#" onClick={(e) => { e.preventDefault(); go({ n: "product", slug: p.slug }); }}
      className="group block">
      <SampleImage tone={p.tone} label={t("sampleImage")} />
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 truncate text-sm font-normal">{name}</h3>
        <span className="shrink-0 text-sm tabular-nums">{formatQAR(p.price)}</span>
      </div>
      <span className="type-small" style={{ color: "var(--charcoal)" }}>
        {s.available ? t("inStock") : t("outOfStock")}
      </span>
    </a>
  );
}
function Grid({ ctx, items }: { ctx: Ctx; items: Product[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
      {items.map((p) => <ProductCard key={p.id} ctx={ctx} p={p} />)}
    </div>
  );
}

/* --------------------------------------------------------------- pages --- */
function Home({ ctx }: { ctx: Ctx }) {
  const { t, go, locale } = ctx;
  const featured = products.filter((p) => p.featured);
  const newest = [...products].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);
  return (
    <>
      {/* No slogan is invented. The hero carries the real mark and the one verified fact
          (the brand is Qatar-based); the headline slot is shown as pending. */}
      <section className="container-x pt-14 pb-16 md:pt-24 md:pb-24">
        <p className="type-eyebrow" style={{ color: "var(--gray)" }}>Qatar</p>
        <div className="mt-8 flex flex-col items-start gap-10 md:flex-row md:items-end md:justify-between">
          {/* The mark carries the page's h1. Its alt text supplies the accessible name,
              so the heading is "repeat" without inventing a tagline to fill the slot. */}
          <h1 className="m-0">
            <BrandLogo px={200} className="md:!h-[280px] md:!w-[280px]" />
          </h1>
          <div className="max-w-sm">
            <div className="pending-block">{t("heroPending")}</div>
            <Btn className="mt-6" onClick={() => go({ n: "shop" })}>{t("shop")}</Btn>
          </div>
        </div>
      </section>

      <Block ctx={ctx} title={t("featured")} onAll={() => go({ n: "shop" })}>
        <Grid ctx={ctx} items={featured} />
      </Block>

      <Block ctx={ctx} title={t("newArrivals")} onAll={() => go({ n: "shop" })}>
        <Grid ctx={ctx} items={newest} />
      </Block>

      <Block ctx={ctx} title={t("collections")}>
        <ul>
          {categories.map((c) => (
            <li key={c.slug}>
              <a href="#" onClick={(e) => { e.preventDefault(); go({ n: "shop", cat: c.slug }); }}
                className="type-h2 flex items-baseline justify-between gap-4 border-b border-black/15 py-6 hover:border-black">
                {pick(locale, c.nameEn, c.nameAr)}
                <span aria-hidden className="text-base rtl:-scale-x-100">→</span>
              </a>
            </li>
          ))}
        </ul>
      </Block>

      <section className="container-x section-y border-t border-black/10">
        <h2 className="type-h2">{t("followInstagram")}</h2>
        <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" dir="ltr"
          className="mt-4 inline-block text-sm underline underline-offset-4">@repeat.qa</a>
      </section>
    </>
  );
}

function Block({ ctx, title, onAll, children }: { ctx: Ctx; title: string; onAll?: () => void; children: ReactNode }) {
  return (
    <section className="container-x section-y border-t border-black/10">
      <div className="mb-10 flex items-baseline justify-between gap-4">
        <h2 className="type-h2">{title}</h2>
        {onAll && (
          <a href="#" onClick={(e) => { e.preventDefault(); onAll(); }}
            className="type-eyebrow underline underline-offset-4">{ctx.t("viewAll")}</a>
        )}
      </div>
      {children}
    </section>
  );
}

function Shop({ ctx, cat }: { ctx: Ctx; cat?: string }) {
  const { t, locale, go } = ctx;
  const [avail, setAvail] = useState<"all" | "in">("all");
  const [sort, setSort] = useState<"new" | "asc" | "desc">("new");

  const list = useMemo(() => {
    let l = products.filter((p) => (cat ? p.categorySlug === cat : true));
    if (avail === "in") l = l.filter((p) => stockFor(p).available);
    const s = [...l];
    if (sort === "asc") s.sort((a, b) => a.price - b.price);
    else if (sort === "desc") s.sort((a, b) => b.price - a.price);
    else s.sort((a, b) => b.createdAt - a.createdAt);
    return s;
  }, [cat, avail, sort]);

  const category = categories.find((c) => c.slug === cat);
  const sel = "rounded-[2px] border-0 border-b border-black/30 bg-transparent py-1 text-sm";

  return (
    <>
      <PageHeader title={category ? pick(locale, category.nameEn, category.nameAr) : t("shop")} />
      <div className="container-x pb-24">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <nav aria-label={t("collections")} className="-mb-1 flex flex-wrap gap-x-5 gap-y-2">
            <Chip active={!cat} onClick={() => go({ n: "shop" })}>{t("all")}</Chip>
            {categories.map((c) => (
              <Chip key={c.slug} active={c.slug === cat} onClick={() => go({ n: "shop", cat: c.slug })}>
                {pick(locale, c.nameEn, c.nameAr)}
              </Chip>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-2">
              <label htmlFor="avail" className="type-eyebrow" style={{ color: "var(--charcoal)" }}>{t("availability")}</label>
              <select id="avail" className={sel} value={avail} onChange={(e) => setAvail(e.target.value as "all" | "in")}>
                <option value="all">{t("allItems")}</option>
                <option value="in">{t("inStockOnly")}</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="sort" className="type-eyebrow" style={{ color: "var(--charcoal)" }}>{t("sort")}</label>
              <select id="sort" className={sel} value={sort} onChange={(e) => setSort(e.target.value as "new" | "asc" | "desc")}>
                <option value="new">{t("sortNewest")}</option>
                <option value="asc">{t("sortPriceAsc")}</option>
                <option value="desc">{t("sortPriceDesc")}</option>
              </select>
            </div>
          </div>
        </div>
        {list.length === 0 ? (
          <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("emptyShop")}</p>
        ) : (
          <>
            <p className="sr-only" aria-live="polite">{t("itemCount", { n: list.length })}</p>
            <Grid ctx={ctx} items={list} />
          </>
        )}
      </div>
    </>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <a href="#" onClick={(e) => { e.preventDefault(); onClick(); }}
      aria-current={active ? "page" : undefined}
      className={`type-eyebrow border-b-2 pb-1 ${active ? "border-black text-black" : "border-transparent hover:text-black"}`}
      style={active ? undefined : { color: "var(--charcoal)" }}>
      {children}
    </a>
  );
}

function Collections({ ctx }: { ctx: Ctx }) {
  const { t, locale, go } = ctx;
  return (
    <>
      <PageHeader title={t("collections")} />
      <div className="container-x pb-24">
        <ul>
          {categories.map((c) => (
            <li key={c.slug}>
              <a href="#" onClick={(e) => { e.preventDefault(); go({ n: "shop", cat: c.slug }); }}
                className="type-h2 flex items-baseline justify-between gap-4 border-b border-black/15 py-6 hover:border-black">
                {pick(locale, c.nameEn, c.nameAr)}
                <span aria-hidden className="text-base rtl:-scale-x-100">→</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function QtyStepper({ ctx, value, max, onChange }: { ctx: Ctx; value: number; max: number; onChange: (n: number) => void }) {
  const { t } = ctx;
  return (
    <div className="inline-flex items-center border border-black/30" role="group" aria-label={t("quantity")}>
      <button type="button" aria-label={t("decrease")} disabled={value <= 1} onClick={() => onChange(value - 1)}
        className="grid h-10 w-10 place-items-center disabled:opacity-30">−</button>
      <span className="w-9 text-center text-sm tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label={t("increase")} disabled={value >= max} onClick={() => onChange(value + 1)}
        className="grid h-10 w-10 place-items-center disabled:opacity-30">+</button>
    </div>
  );
}

function ProductPage({ ctx, slug }: { ctx: Ctx; slug: string }) {
  const { t, locale, add, go } = ctx;
  const p = products.find((x) => x.slug === slug);
  const [variant, setVariant] = useState<Variant | null>(null);
  const [qty, setQty] = useState(1);
  useEffect(() => { setVariant(null); setQty(1); }, [slug]);

  if (!p) {
    return (
      <>
        <PageHeader title={t("notFound")} />
        <div className="container-x pb-24"><Btn variant="outline" onClick={() => go({ n: "shop" })}>{t("backHome")}</Btn></div>
      </>
    );
  }

  const name = pick(locale, p.nameEn, p.nameAr);
  const desc = pick(locale, p.descEn, p.descAr);
  const s = stockFor(p, variant);
  const needsChoice = p.variants.length > 0 && !variant;
  const related = products.filter((r) => r.id !== p.id && r.categorySlug === p.categorySlug).slice(0, 4);

  return (
    <>
      <div className="container-x grid gap-10 pt-8 pb-20 md:grid-cols-2 md:gap-16 md:pt-14">
        <div>
          <SampleImage tone={p.tone} label={t("sampleImage")} eager />
          <div className="mt-3 grid grid-cols-4 gap-3">
            {[0.08, -0.06, 0.14].map((d, i) => (
              <SampleImage key={i} tone={Math.min(0.95, Math.max(0.2, p.tone + d))} label="" />
            ))}
          </div>
        </div>

        <div className="md:pt-2">
          <h1 className="type-h1">{name}</h1>
          <p className="mt-4 text-lg tabular-nums">{formatQAR(p.price)}</p>
          <p className="mt-2 type-small" style={{ color: "var(--charcoal)" }}>
            {s.available ? t("inStock") : t("outOfStock")}
          </p>

          {p.variants.length > 0 && (
            <fieldset className="mt-8">
              <legend className="type-eyebrow mb-3">
                {t("selectOption", { option: locale === "ar" ? p.variants[0].optionNameAr : p.variants[0].optionNameEn })}
              </legend>
              <div className="flex flex-wrap gap-2">
                {p.variants.map((v) => {
                  const out = v.stock <= 0;
                  return (
                    <button key={v.id} type="button" disabled={out} aria-pressed={variant?.id === v.id}
                      onClick={() => { setVariant(v); setQty(1); }}
                      className={`min-h-11 rounded-[2px] border px-4 text-sm ${
                        variant?.id === v.id ? "border-black bg-black text-white" : "border-black/30"
                      } ${out ? "cursor-not-allowed line-through opacity-40" : ""}`}>
                      {pick(locale, v.valueEn, v.valueAr)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <QtyStepper ctx={ctx} value={qty} max={Math.max(1, s.max)} onChange={setQty} />
            <Btn className="flex-1" disabled={!s.available || needsChoice}
              onClick={() => add({
                productId: p.id, slug: p.slug, nameEn: p.nameEn, nameAr: p.nameAr,
                variantEn: variant ? `${variant.optionNameEn}: ${variant.valueEn}` : null,
                variantAr: variant ? `${variant.optionNameAr}: ${variant.valueAr}` : null,
                price: p.price, tone: p.tone, quantity: qty, max: Math.max(1, s.max),
              })}>
              {t("addToCart")}
            </Btn>
          </div>

          {desc && (
            <section className="mt-12">
              <h2 className="type-eyebrow mb-3">{t("description")}</h2>
              <p style={{ color: "var(--charcoal)" }}>{desc}</p>
            </section>
          )}
          <section className="mt-10">
            <h2 className="type-eyebrow mb-3">{t("delivery")}</h2>
            <Pending ctx={ctx} />
          </section>
        </div>
      </div>

      {related.length > 0 && (
        <section className="container-x section-y border-t border-black/10">
          <h2 className="type-h2 mb-10">{t("related")}</h2>
          <Grid ctx={ctx} items={related} />
        </section>
      )}
    </>
  );
}

function CartLines({ ctx }: { ctx: Ctx }) {
  const { t, locale, lines, setQty, remove } = ctx;
  return (
    <ul className="divide-y divide-black/10">
      {lines.map((l) => (
        <li key={l.key} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-4 py-5">
          <SampleImage tone={l.tone} label="" />
          <div className="min-w-0 space-y-2">
            <div className="flex justify-between gap-2">
              <p className="truncate text-sm">{pick(locale, l.nameEn, l.nameAr)}</p>
              <p className="shrink-0 text-sm tabular-nums">{formatQAR(l.price * l.quantity)}</p>
            </div>
            {l.variantEn && (
              <p className="type-small" style={{ color: "var(--charcoal)" }}>
                {pick(locale, l.variantEn, l.variantAr)}
              </p>
            )}
            <div className="flex items-center justify-between">
              <QtyStepper ctx={ctx} value={l.quantity} max={l.max} onChange={(q) => setQty(l.key, q)} />
              <button type="button" onClick={() => remove(l.key)} className="type-small underline underline-offset-4">
                {t("remove")}
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function CartDrawer({ ctx, open, onClose }: { ctx: Ctx; open: boolean; onClose: () => void }) {
  const { t, lines, subtotal, go, locale } = ctx;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("cart")}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div dir={locale === "ar" ? "rtl" : "ltr"}
        className="absolute inset-y-0 end-0 flex w-full max-w-md flex-col bg-white">
        <div className="flex h-16 items-center justify-between border-b border-black/10 px-5">
          <h2 className="type-eyebrow">{t("cart")}</h2>
          <button type="button" aria-label={t("close")} onClick={onClose}
            className="-me-3 grid h-11 w-11 place-items-center"><Icon d="M18 6 6 18M6 6l12 12" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5">
          {lines.length ? <CartLines ctx={ctx} /> : <p className="py-12" style={{ color: "var(--charcoal)" }}>{t("emptyCart")}</p>}
        </div>
        {lines.length > 0 && (
          <div className="space-y-3 border-t border-black/10 p-5">
            <div className="flex justify-between text-sm">
              <span>{t("subtotal")}</span><span className="tabular-nums">{formatQAR(subtotal)}</span>
            </div>
            <Btn className="w-full" onClick={() => { onClose(); go({ n: "checkout" }); }}>{t("checkout")}</Btn>
            <Btn className="w-full" variant="outline" onClick={() => { onClose(); go({ n: "cart" }); }}>{t("viewCart")}</Btn>
          </div>
        )}
      </div>
    </div>
  );
}

function CartPage({ ctx }: { ctx: Ctx }) {
  const { t, lines, subtotal, go } = ctx;
  return (
    <>
      <PageHeader title={t("cart")} />
      <div className="container-x pb-24">
        {lines.length === 0 ? (
          <>
            <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("emptyCart")}</p>
            <Btn variant="outline" onClick={() => go({ n: "shop" })}>{t("continueShopping")}</Btn>
          </>
        ) : (
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <CartLines ctx={ctx} />
            <aside className="space-y-6">
              <div>
                <label htmlFor="disc" className="type-eyebrow mb-2 block">{t("discount")}</label>
                <div className="flex gap-2">
                  {/* Disabled rather than pretending to accept a code it cannot validate. */}
                  <input id="disc" disabled aria-describedby="disc-note"
                    className="min-h-11 w-full rounded-[2px] border border-black/30 bg-transparent px-3 text-sm disabled:opacity-50" />
                  <Btn variant="outline" disabled>{t("apply")}</Btn>
                </div>
                <p id="disc-note" className="mt-2 type-small" style={{ color: "var(--charcoal)" }}>{t("discountPending")}</p>
              </div>
              <div className="flex justify-between border-t border-black/15 pt-4">
                <span>{t("subtotal")}</span><span className="tabular-nums">{formatQAR(subtotal)}</span>
              </div>
              <Btn className="w-full" onClick={() => go({ n: "checkout" })}>{t("checkout")}</Btn>
            </aside>
          </div>
        )}
      </div>
    </>
  );
}

function Checkout({ ctx }: { ctx: Ctx }) {
  const { t, locale, lines, subtotal, go } = ctx;
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Validates and stops. Never creates an order, never shows success, never simulates payment.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const next: Record<string, string> = {};
    for (const k of ["name", "phone", "address", "city"]) if (!get(k)) next[k] = t("required");
    const email = get("email");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = t("invalidEmail");
    setErrors(next);
  }

  if (lines.length === 0) {
    return (
      <>
        <PageHeader title={t("checkoutTitle")} />
        <div className="container-x pb-24">
          <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("emptyCart")}</p>
          <Btn variant="outline" onClick={() => go({ n: "shop" })}>{t("continueShopping")}</Btn>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("checkoutTitle")} />
      <div className="container-x pb-24">
        <div role="note" className="mb-10 border border-black bg-[var(--soft-white)] p-5">
          <p className="font-medium">{t("payNotice")}</p>
          <p className="mt-1 type-small" style={{ color: "var(--charcoal)" }}>{t("payNoticeBody")}</p>
        </div>

        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <form onSubmit={onSubmit} noValidate className="space-y-10">
            <fieldset className="space-y-5">
              <legend className="type-eyebrow mb-4">{t("contactHeading")}</legend>
              <F id="name" label={t("fullName")} err={errors.name} req />
              <F id="phone" label={t("phone")} type="tel" err={errors.phone} req />
              <F id="email" label={t("email")} type="email" err={errors.email} />
            </fieldset>
            <fieldset className="space-y-5">
              <legend className="type-eyebrow mb-4">{t("shippingHeading")}</legend>
              <F id="address" label={t("address")} err={errors.address} req />
              <F id="city" label={t("city")} err={errors.city} req />
              <div>
                <label htmlFor="notes" className="type-small mb-2 block">{t("notes")}</label>
                <textarea id="notes" name="notes" rows={3}
                  className="w-full rounded-[2px] border border-black/30 bg-transparent p-3 text-sm" />
              </div>
            </fieldset>
            <Btn type="submit" className="w-full" disabled>{t("payUnavailable")}</Btn>
          </form>

          <aside className="space-y-4">
            <h2 className="type-eyebrow">{t("summary")}</h2>
            <ul className="divide-y divide-black/10 border-y border-black/10">
              {lines.map((l) => (
                <li key={l.key} className="flex justify-between gap-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate">{pick(locale, l.nameEn, l.nameAr)}</span>
                    {l.variantEn && (
                      <span className="type-small" style={{ color: "var(--charcoal)" }}>
                        {pick(locale, l.variantEn, l.variantAr)}
                      </span>
                    )}
                    <span className="type-small" style={{ color: "var(--charcoal)" }}> ×{l.quantity}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatQAR(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between font-medium">
              <span>{t("subtotal")}</span><span className="tabular-nums">{formatQAR(subtotal)}</span>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

function F({ id, label, type = "text", err, req }: { id: string; label: string; type?: string; err?: string; req?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="type-small mb-2 block">{label}{req && <span aria-hidden> *</span>}</label>
      <input id={id} name={id} type={type} required={req}
        aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-e` : undefined}
        className="min-h-11 w-full rounded-[2px] border border-black/30 bg-transparent px-3 text-sm" />
      {err && <p id={`${id}-e`} role="alert" className="mt-2 type-small">{err}</p>}
    </div>
  );
}

function SearchPage({ ctx }: { ctx: Ctx }) {
  const { t } = ctx;
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const results = term
    ? products.filter((p) => [p.nameEn, p.nameAr].some((n) => n?.toLowerCase().includes(term)))
    : [];
  return (
    <>
      <PageHeader title={t("search")} />
      <div className="container-x pb-24">
        <div className="mb-10 max-w-md">
          <label htmlFor="q" className="type-small mb-2 block">{t("searchLabel")}</label>
          <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
            className="min-h-11 w-full rounded-[2px] border border-black/30 bg-transparent px-3 text-sm" />
        </div>
        {!term ? (
          <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("searchPrompt")}</p>
        ) : results.length === 0 ? (
          <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("noResults", { q })}</p>
        ) : (
          <>
            <p className="mb-8 type-small" aria-live="polite" style={{ color: "var(--charcoal)" }}>
              {t("results", { n: results.length, q })}
            </p>
            <Grid ctx={ctx} items={results} />
          </>
        )}
      </div>
    </>
  );
}

const PAGE_SECTIONS: Record<PageKey, { title: TKey; sections: TKey[] }> = {
  about: { title: "pageAbout", sections: ["ourStory", "theStudio"] },
  contact: { title: "pageContact", sections: ["enquiries"] },
  faq: { title: "pageFaq", sections: ["faqOrders", "faqDelivery", "faqReturns", "faqCare"] },
  delivery: { title: "pageDelivery", sections: ["deliveryAreas", "deliveryTimes", "deliveryFees"] },
  returns: { title: "pageReturns", sections: ["returnsEligibility", "returnsProcess", "returnsRefunds"] },
  privacy: { title: "pagePrivacy", sections: ["privacyCollect", "privacyUse", "privacyRights"] },
  terms: { title: "pageTerms", sections: ["termsUse", "termsOrders", "termsLaw"] },
};

function ContentPage({ ctx, pageKey }: { ctx: Ctx; pageKey: PageKey }) {
  const { t } = ctx;
  const cfg = PAGE_SECTIONS[pageKey];
  return (
    <>
      <PageHeader title={t(cfg.title)} />
      <div className="container-x pb-24">
        <div className="max-w-2xl space-y-12">
          {cfg.sections.map((k) => (
            <section key={k} aria-labelledby={k}>
              <h2 id={k} className="type-h2 mb-4">{t(k)}</h2>
              <Pending ctx={ctx} />
            </section>
          ))}
          {/* Instagram is the only verified channel. No phone, email or WhatsApp is shown. */}
          {pageKey === "contact" && (
            <section aria-labelledby="ig">
              <h2 id="ig" className="type-h2 mb-4">{t("instagram")}</h2>
              <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" dir="ltr"
                className="text-sm underline underline-offset-4">@repeat.qa</a>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
