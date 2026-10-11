import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { logoDataUri } from "./logo";
import { crumb, hero, tray } from "./photos";
import { formatQAR, menu, sections, serviceModes, type DietTag, type MenuItem } from "./data";
import { makeT, pick, type Locale, type TKey } from "./i18n";

const INSTAGRAM_URL = "https://www.instagram.com/repeat.qa";
const DIET_CODE: Record<DietTag, string> = {
  containsNuts: "N", glutenFree: "GF", vegan: "VG", dairyFree: "DF", eggFree: "EF",
};
/** Positive filters only. "Contains nuts" is an allergen warning, so it is offered as
 *  "without nuts" instead — nobody filters TO the thing they are allergic to. */
const DIET_FILTERS: DietTag[] = ["vegan", "glutenFree", "dairyFree", "eggFree"];
const DIET_TAGS = Object.keys(DIET_CODE) as DietTag[];

type Route = { n: "home" } | { n: "menu" } | { n: "page"; key: PageKey };
type PageKey = "about" | "visit" | "privacy" | "terms";

/** Original repeat logo. Fixed-colour circular badge — never recoloured, cropped or distorted. */
function BrandLogo({ px, className = "" }: { px: number; className?: string }) {
  return (
    <img src={logoDataUri} alt="repeat" width={px} height={px} style={{ width: px, height: px }}
      className={`inline-block shrink-0 object-contain ${className}`} />
  );
}

/** Shows real photography when the item has it; otherwise an explicitly labelled grey
 *  stand-in. Never a stock photo standing in for a product that has none. */
function SampleImage({ tone, label, ratio = "4/3", photo, alt, eager }: {
  tone: number; label: string; ratio?: string; photo?: string | null; alt?: string; eager?: boolean;
}) {
  if (photo) {
    return (
      <div className="relative w-full overflow-hidden bg-black" style={{ aspectRatio: ratio }}>
        <img src={photo} alt={alt ?? ""} loading={eager ? "eager" : "lazy"} decoding="async"
          className="h-full w-full object-cover" />
      </div>
    );
  }
  const g = Math.round(tone * 255);
  return (
    <div className="relative w-full overflow-hidden" style={{ aspectRatio: ratio, backgroundColor: `rgb(${g},${g},${g - 2})` }}
      role="img" aria-label={label}>
      {label && (
        <span className="absolute bottom-2 start-2 text-[10px] uppercase tracking-[0.14em]"
          style={{ color: tone > 0.6 ? "#8A8A8A" : "rgba(255,255,255,.55)" }}>{label}</span>
      )}
    </div>
  );
}

export default function App() {
  const [locale, setLocale] = useState<Locale>("en");
  const [route, setRoute] = useState<Route>({ n: "home" });
  const [navOpen, setNavOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const t = makeT(locale);
  const dir = locale === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);
  useEffect(() => { setNavOpen(false); window.scrollTo({ top: 0 }); }, [route]);

  const ctx: Ctx = { locale, t, go: setRoute, route };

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

      <Header ctx={ctx} navOpen={navOpen} setNavOpen={setNavOpen}
        onLang={() => setLocale(locale === "en" ? "ar" : "en")} />

      <main id="main" className="flex-1">
        {route.n === "home" && <Home ctx={ctx} />}
        {route.n === "menu" && <MenuPage ctx={ctx} />}
        {route.n === "page" && <ContentPage ctx={ctx} pageKey={route.key} />}
      </main>

      <Footer ctx={ctx} />
    </div>
  );
}

type Ctx = { locale: Locale; t: ReturnType<typeof makeT>; go: (r: Route) => void; route: Route };

/* ------------------------------------------------------------- chrome --- */
function NavLinks({ ctx, onNav, className }: { ctx: Ctx; onNav?: () => void; className?: string }) {
  const { t, go } = ctx;
  const items: [string, Route][] = [
    [t("menu"), { n: "menu" }],
    [t("about"), { n: "page", key: "about" }],
    [t("visit"), { n: "page", key: "visit" }],
  ];
  return (
    <ul className={className}>
      {items.map(([label, r]) => (
        <li key={label}>
          <a href="#" onClick={(e) => { e.preventDefault(); go(r); onNav?.(); }} className="hover:opacity-60">{label}</a>
        </li>
      ))}
    </ul>
  );
}

function Header({ ctx, navOpen, setNavOpen, onLang }: {
  ctx: Ctx; navOpen: boolean; setNavOpen: (b: boolean) => void; onLang: () => void;
}) {
  const { t, go } = ctx;
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-black/10 bg-white/95 backdrop-blur">
        <div className="container-x grid h-16 grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center">
            <button type="button" aria-label={t("openMenu")} aria-expanded={navOpen}
              onClick={() => setNavOpen(true)} className="-ms-3 grid h-11 w-11 place-items-center md:hidden">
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
            <button type="button" aria-label={t("langLabel")} onClick={onLang}
              className="grid h-11 min-w-11 place-items-center text-sm">{t("langToggle")}</button>
          </div>
        </div>
      </header>

      {navOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white md:hidden">
          <div className="container-x flex h-16 items-center justify-between">
            <BrandLogo px={40} />
            <button type="button" aria-label={t("close")} onClick={() => setNavOpen(false)}
              className="-me-3 grid h-11 w-11 place-items-center"><Icon d="M18 6 6 18M6 6l12 12" /></button>
          </div>
          <nav aria-label="Primary" className="container-x flex-1 pt-8">
            <NavLinks ctx={ctx} onNav={() => setNavOpen(false)} className="type-h1 space-y-5" />
          </nav>
        </div>
      )}
    </>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d={d} /></svg>
  );
}

function Footer({ ctx }: { ctx: Ctx }) {
  const { t, go } = ctx;
  const more: [string, PageKey][] = [[t("pagePrivacy"), "privacy"], [t("pageTerms"), "terms"]];
  return (
    <footer className="bg-black text-white">
      <div className="container-x section-y grid gap-12 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <BrandLogo px={64} />
        <nav aria-label={t("footerBrowse")}>
          <h2 className="type-eyebrow mb-4 text-white/60">{t("footerBrowse")}</h2>
          <NavLinks ctx={ctx} className="space-y-2 text-sm" />
        </nav>
        <nav aria-label={t("footerMore")}>
          <h2 className="type-eyebrow mb-4 text-white/60">{t("footerMore")}</h2>
          <ul className="space-y-2 text-sm">
            {more.map(([label, key]) => (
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

/* --------------------------------------------------------------- bits --- */
function PageHeader({ title }: { title: string }) {
  return (
    <header className="container-x pt-12 pb-8 md:pt-20 md:pb-12"><h1 className="type-h1">{title}</h1></header>
  );
}
function Pending({ ctx }: { ctx: Ctx }) {
  return <div className="pending-block">{ctx.t("pending")}</div>;
}
function Btn({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex min-h-11 items-center justify-center rounded-[2px] bg-black px-6 type-eyebrow text-white hover:opacity-85">
      {children}
    </button>
  );
}
function DietBadges({ ctx, tags }: { ctx: Ctx; tags: DietTag[] }) {
  const { t } = ctx;
  if (!tags.length) return null;
  return (
    <span className="inline-flex gap-1 align-middle">
      {tags.map((tag) => (
        <span key={tag} className="diet-badge" title={t(tag as TKey)}>
          <span aria-hidden>{DIET_CODE[tag]}</span>
          <span className="sr-only">{t(tag as TKey)}</span>
        </span>
      ))}
    </span>
  );
}

/* --------------------------------------------------------------- pages -- */
function Pillars({ ctx }: { ctx: Ctx }) {
  const { t } = ctx;
  const pillars: TKey[] = ["pillarLocal", "pillarFresh", "pillarQuality"];
  return (
    <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-3">
      {pillars.map((k) => (
        <li key={k} className="border-t border-black pt-4">
          <h3 className="type-eyebrow">{t(k)}</h3>
        </li>
      ))}
    </ul>
  );
}

function Home({ ctx }: { ctx: Ctx }) {
  const { t, go, locale } = ctx;
  const signatures = menu.filter((m) => m.featured);
  return (
    <>
      <section className="container-x pt-14 pb-16 md:pt-24 md:pb-24">
        <p className="type-eyebrow" style={{ color: "var(--gray)" }}>Qatar</p>
        <div className="mt-8 flex flex-col items-start gap-10 md:flex-row md:items-end md:justify-between">
          {/* The mark carries the h1; its alt text is the accessible name, so no tagline
              has to be invented to fill the slot. */}
          <h1 className="m-0"><BrandLogo px={200} className="md:!h-[280px] md:!w-[280px]" /></h1>
          <div className="max-w-sm">
            <p className="type-h2">{t("aboutLead")}</p>
            <p className="mt-4" style={{ color: "var(--charcoal)" }}>{t("aboutBody")}</p>
            <div className="mt-8"><Btn onClick={() => go({ n: "menu" })}>{t("viewMenu")}</Btn></div>
          </div>
        </div>
      </section>

      <div className="bg-black">
        <img src={hero} alt="" loading="eager" decoding="async"
          className="w-full object-cover" style={{ aspectRatio: "3/2", maxHeight: "70vh" }} />
      </div>

      <section className="container-x section-y border-t border-black/10" aria-labelledby="intro">
        <h2 id="intro" className="sr-only">{t("pageAbout")}</h2>
        <Pillars ctx={ctx} />
      </section>

      {/* Four service modes. Each says its details are pending rather than inventing them. */}
      <section id="how-to-order" className="container-x section-y border-t border-black/10"
        aria-labelledby="how-to-order-h">
        <h2 id="how-to-order-h" className="type-h2 mb-10">{t("howToOrder")}</h2>
        <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {serviceModes.map((m) => (
            <li key={m} className="border-t border-black pt-4">
              <h3 className="type-eyebrow">{t(m as TKey)}</h3>
              <p className="mt-3 type-small" style={{ color: "var(--charcoal)" }}>{t(`${m}Body` as TKey)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="container-x section-y border-t border-black/10">
        <div className="mb-10 flex items-baseline justify-between gap-4">
          <h2 className="type-h2">{t("featured")}</h2>
          <a href="#" onClick={(e) => { e.preventDefault(); go({ n: "menu" }); }}
            className="type-eyebrow underline underline-offset-4">{t("viewMenu")}</a>
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-3">
          {signatures.map((m) => (
            <article key={m.id}>
              <SampleImage tone={m.tone} label={t("sampleImage")} photo={m.photo}
                alt={m.photo ? pick(locale, m.nameEn, m.nameAr) : undefined} />
              <div className="mt-3 flex items-baseline justify-between gap-3">
                <h3 className="min-w-0 text-sm font-normal">{pick(locale, m.nameEn, m.nameAr)}</h3>
                {/* Items priced by portion show "from", so the lowest option is never
                    mistaken for the only price. */}
                <span className="shrink-0 text-sm tabular-nums">
                  {m.options.length > 0 && (
                    <span className="type-small" style={{ color: "var(--charcoal)" }}>{t("from")} </span>
                  )}
                  {formatQAR(m.price)}
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="container-x section-y border-t border-black/10">
        <h2 className="type-h2">{t("instagram")}</h2>
        <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" dir="ltr"
          className="mt-4 inline-block text-sm underline underline-offset-4">@repeat.qa</a>
      </section>
    </>
  );
}

function MenuPage({ ctx }: { ctx: Ctx }) {
  const { t, locale } = ctx;
  const [q, setQ] = useState("");
  const [diet, setDiet] = useState<DietTag | "all" | "noNuts">("all");
  const refs = useRef<Record<string, HTMLElement | null>>({});

  const term = q.trim().toLowerCase();
  const filtered = useMemo(
    () => menu.filter((m) => {
      if (diet === "noNuts" && m.tags.includes("containsNuts")) return false;
      if (diet !== "all" && diet !== "noNuts" && !m.tags.includes(diet)) return false;
      if (!term) return true;
      return [m.nameEn, m.nameAr, m.descEn].some((s) => s?.toLowerCase().includes(term));
    }),
    [term, diet],
  );
  const shown = sections
    .map((s) => ({ section: s, items: filtered.filter((m) => m.sectionSlug === s.slug) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      <PageHeader title={t("menu")} />
      <div className="container-x">
        <p className="pending-block max-w-2xl">{t("placeholderNote")}</p>
      </div>

      {/* Sticky section nav: the primary way to move around a long menu on a phone. */}
      <div className="sticky top-16 z-20 mt-8 border-y border-black/10 bg-white/95 backdrop-blur">
        <nav aria-label={t("menu")} className="container-x no-scrollbar flex gap-5 overflow-x-auto py-3">
          {shown.map(({ section }) => (
            <a key={section.slug} href={`#sec-${section.slug}`}
              onClick={(e) => {
                e.preventDefault();
                refs.current[section.slug]?.scrollIntoView({ block: "start" });
              }}
              className="type-eyebrow whitespace-nowrap border-b-2 border-transparent pb-1 hover:border-black">
              {pick(locale, section.nameEn, section.nameAr)}
            </a>
          ))}
        </nav>
      </div>

      <div className="container-x pt-8 pb-24">
        <div className="mb-10 flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="min-w-[14rem] flex-1">
            <label htmlFor="q" className="type-small mb-2 block">{t("searchLabel")}</label>
            <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
              className="min-h-11 w-full rounded-[2px] border border-black/30 bg-transparent px-3 text-sm" />
          </div>
          <div>
            <label htmlFor="diet" className="type-small mb-2 block">{t("dietary")}</label>
            <select id="diet" value={diet}
              onChange={(e) => setDiet(e.target.value as DietTag | "all" | "noNuts")}
              className="min-h-11 rounded-[2px] border border-black/30 bg-transparent px-3 text-sm">
              <option value="all">{t("dietaryAll")}</option>
              <option value="noNuts">{t("noNuts")}</option>
              {DIET_FILTERS.map((d) => (
                <option key={d} value={d}>{t(d as TKey)}</option>
              ))}
            </select>
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="py-16" style={{ color: "var(--charcoal)" }}>{t("noResults")}</p>
        ) : (
          <>
            <p className="sr-only" aria-live="polite">{t("itemCount", { n: filtered.length })}</p>
            <div className="space-y-16">
              {shown.map(({ section, items }) => (
                <section key={section.slug} id={`sec-${section.slug}`} className="section-anchor"
                  ref={(el) => { refs.current[section.slug] = el; }}
                  aria-labelledby={`h-${section.slug}`}>
                  <h2 id={`h-${section.slug}`} className="type-h2 mb-6 border-b border-black pb-3">
                    {pick(locale, section.nameEn, section.nameAr)}
                  </h2>
                  <ul className="divide-y divide-black/10">
                    {items.map((m) => <Dish key={m.id} ctx={ctx} item={m} />)}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}

        <section aria-labelledby="legend" className="mt-20 border-t border-black/10 pt-8">
          <h2 id="legend" className="type-eyebrow mb-4">{t("legend")}</h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-3">
            {DIET_TAGS.map((d) => (
              <li key={d} className="flex items-center gap-2 type-small">
                <span className="diet-badge" aria-hidden>{DIET_CODE[d]}</span>
                {t(d as TKey)}
              </li>
            ))}
          </ul>
          <p className="mt-6 pending-block max-w-2xl">{t("allergenNote")}</p>
        </section>
      </div>
    </>
  );
}

function Dish({ ctx, item }: { ctx: Ctx; item: MenuItem }) {
  const { t, locale } = ctx;
  const name = pick(locale, item.nameEn, item.nameAr);
  const desc = pick(locale, item.descEn, item.descAr);
  return (
    <li className={`flex gap-4 py-5 ${item.available ? "" : "opacity-55"}`}>
      <div className="w-20 shrink-0 sm:w-28">
        <SampleImage tone={item.tone} label="" ratio="1/1" photo={item.photo}
          alt={item.photo ? name : undefined} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="min-w-0 text-base font-normal">
            {name} <DietBadges ctx={ctx} tags={item.tags} />
          </h3>
          <span className="shrink-0 text-sm tabular-nums">
            {item.options.length > 0 && (
              <span className="type-small" style={{ color: "var(--charcoal)" }}>{t("from")} </span>
            )}
            {formatQAR(item.price)}
          </span>
        </div>
        {desc && <p className="mt-1 type-small" style={{ color: "var(--charcoal)" }}>{desc}</p>}
        {/* Sweet shops price by portion, so every option is listed rather than hidden. */}
        {item.options.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {item.options.map((o) => (
              <li key={o.labelEn} className="type-small tabular-nums">
                {pick(locale, o.labelEn, o.labelAr)} · {formatQAR(o.price)}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4">
          {item.preOrder && <p className="type-eyebrow" title={t("preOrderNote")}>{t("preOrder")}</p>}
          {!item.available && <p className="type-eyebrow">{t("unavailable")}</p>}
        </div>
      </div>
    </li>
  );
}

const PAGES: Record<PageKey, { title: TKey; sections: TKey[] }> = {
  about: { title: "pageAbout", sections: [] },
  visit: { title: "pageVisit", sections: ["location", "hours"] },
  privacy: { title: "pagePrivacy", sections: ["privacyCollect", "privacyUse"] },
  terms: { title: "pageTerms", sections: ["termsUse"] },
};

function ContentPage({ ctx, pageKey }: { ctx: Ctx; pageKey: PageKey }) {
  const { t } = ctx;
  const cfg = PAGES[pageKey];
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
          {pageKey === "about" && (
            <>
              <p className="type-h2">{t("aboutLead")}</p>
              <p className="mt-4" style={{ color: "var(--charcoal)" }}>{t("aboutBody")}</p>
              <div className="mt-10"><Pillars ctx={ctx} /></div>
              <div className="mt-12 grid gap-4 sm:grid-cols-2">
                <div className="overflow-hidden bg-black">
                  <img src={tray} alt="" loading="lazy" decoding="async"
                    className="w-full object-cover" style={{ aspectRatio: "4/3" }} />
                </div>
                <div className="overflow-hidden bg-black">
                  <img src={crumb} alt="" loading="lazy" decoding="async"
                    className="w-full object-cover" style={{ aspectRatio: "4/3" }} />
                </div>
              </div>
            </>
          )}
          {/* Instagram is the only verified channel. No phone, email or WhatsApp is shown. */}
          {pageKey === "visit" && (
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
