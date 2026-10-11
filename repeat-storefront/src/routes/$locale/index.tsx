import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { ErrorState, GridSkeleton, ProductGrid } from "@/components/store/ui";
import { INSTAGRAM_URL } from "@/components/store/chrome";
import {
  categoriesQuery,
  hasText,
  homepageQuery,
  productsQuery,
  type HomepageSection,
} from "@/lib/catalog";
import { pick, useLocale, useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/")({
  head: ({ params }) => pageHead(params.locale, null),
  component: Home,
});

function Home() {
  const t = useT();
  const locale = useLocale();
  const products = useQuery(productsQuery());
  const categories = useQuery(categoriesQuery());
  const content = useQuery(homepageQuery());

  // A section renders only when the owner has created and made visible its record.
  const section = (key: string): HomepageSection | undefined =>
    content.data?.find((s) => s.section_key === key);

  const all = products.data ?? [];
  const featured = all.filter((p) => p.is_featured);
  const newest = all.slice(0, 4);

  return (
    <>
      <Hero section={section("hero")} />

      {products.isPending ? (
        <section className="container-x section-y">
          <GridSkeleton n={4} />
        </section>
      ) : products.isError ? (
        <section className="container-x section-y">
          <ErrorState onRetry={() => void products.refetch()} />
        </section>
      ) : (
        <>
          {section("featured") && featured.length > 0 && (
            <Block
              title={pick(locale, section("featured")!.headline_en, section("featured")!.headline_ar) || t("home.featured")}
              href={{ to: "/$locale/shop", params: { locale } }}
            >
              <ProductGrid products={featured} />
            </Block>
          )}

          {section("new_arrivals") && newest.length > 0 && (
            <Block
              title={pick(locale, section("new_arrivals")!.headline_en, section("new_arrivals")!.headline_ar) || t("home.newArrivals")}
              href={{ to: "/$locale/shop", params: { locale } }}
            >
              <ProductGrid products={newest} />
            </Block>
          )}
        </>
      )}

      {section("collections") && (categories.data?.length ?? 0) > 0 && (
        <Block
          title={pick(locale, section("collections")!.headline_en, section("collections")!.headline_ar) || t("home.collections")}
        >
          <ul className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {(categories.data ?? []).map((c) => (
              <li key={c.id}>
                <Link
                  to="/$locale/shop/$categorySlug"
                  params={{ locale, categorySlug: c.slug }}
                  className="type-h2 flex items-baseline justify-between gap-4 border-b border-ink/15 py-6 hover:border-ink"
                >
                  {pick(locale, c.name_en, c.name_ar)}
                  <span aria-hidden className="text-base rtl:-scale-x-100">
                    &rarr;
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <BrandIntro section={section("brand_intro")} />

      {section("instagram") && (
        <section className="container-x section-y border-t border-ink/10">
          <h2 className="type-h2">
            {pick(locale, section("instagram")!.headline_en, section("instagram")!.headline_ar) || t("home.instagram")}
          </h2>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noreferrer"
            dir="ltr"
            className="mt-4 inline-block text-sm underline underline-offset-4"
          >
            @repeat.qa
          </a>
        </section>
      )}

      <DeliveryBar section={section("delivery")} />
    </>
  );
}

/** Collapses entirely when the owner has supplied neither a headline nor an image. */
function Hero({ section }: { section?: HomepageSection }) {
  const locale = useLocale();
  if (!section) return null;
  const headline = pick(locale, section.headline_en, section.headline_ar);
  const body = pick(locale, section.body_en, section.body_ar);
  if (!hasText(headline) && !section.image_url) return null;

  return (
    <section className="container-x pt-10 pb-16 md:pt-16 md:pb-24">
      {section.image_url && (
        <img
          src={section.image_url}
          alt={headline || "repeat"}
          className="mb-10 aspect-[4/5] w-full object-cover md:aspect-[16/9]"
        />
      )}
      {hasText(headline) && <h1 className="type-display max-w-5xl">{headline}</h1>}
      {hasText(body) && <p className="mt-6 max-w-xl text-muted-foreground">{body}</p>}
    </section>
  );
}

function BrandIntro({ section }: { section?: HomepageSection }) {
  const locale = useLocale();
  if (!section) return null;
  const headline = pick(locale, section.headline_en, section.headline_ar);
  const body = pick(locale, section.body_en, section.body_ar);
  if (!hasText(headline) && !hasText(body)) return null;
  return (
    <section className="container-x section-y border-t border-ink/10">
      <div className="max-w-2xl">
        {hasText(headline) && <h2 className="type-h2">{headline}</h2>}
        {hasText(body) && <p className="mt-6 text-muted-foreground">{body}</p>}
      </div>
    </section>
  );
}

function DeliveryBar({ section }: { section?: HomepageSection }) {
  const locale = useLocale();
  if (!section) return null;
  const body = pick(locale, section.body_en, section.body_ar);
  if (!hasText(body)) return null;
  return (
    <section className="bg-soft-white">
      <p className="container-x py-6 text-center type-small">{body}</p>
    </section>
  );
}

function Block({
  title,
  href,
  children,
}: {
  title: string;
  href?: { to: "/$locale/shop"; params: { locale: string } };
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <section className="container-x section-y border-t border-ink/10">
      <div className="mb-10 flex items-baseline justify-between gap-4">
        <h2 className="type-h2">{title}</h2>
        {href && (
          <Link to={href.to} params={href.params} className="type-eyebrow underline underline-offset-4">
            {t("common.viewAll")}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
