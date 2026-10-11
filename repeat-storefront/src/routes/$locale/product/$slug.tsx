import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { QtyStepper } from "@/components/store/chrome";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  Pending,
  ProductGrid,
  ProductImage,
} from "@/components/store/ui";
import { Button } from "@/components/ui/button";
import { hasText, productQuery, productsQuery, stockFor, type VariantRow } from "@/lib/catalog";
import { pick, useLocale, useT } from "@/i18n";
import { formatQAR } from "@/lib/format";
import { useCart } from "@/lib/cart";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$locale/product/$slug")({
  head: ({ params }) => pageHead(params.locale, null),
  component: ProductPage,
});

function ProductPage() {
  const { slug } = Route.useParams();
  const t = useT();
  const locale = useLocale();
  const { add, setOpen } = useCart();

  const product = useQuery(productQuery(slug));
  const all = useQuery(productsQuery());

  const [variantId, setVariantId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [active, setActive] = useState(0);

  const p = product.data;

  // The schema stores each variant as a single option_name/option_value pair, so it cannot
  // express combinations across two option groups (e.g. Size x Colour). Grouping is for
  // display; selection is a single row. Multi-group products need a variant-combination
  // table before they can be modelled correctly.
  const groups = useMemo(() => {
    const m = new Map<string, VariantRow[]>();
    for (const v of p?.product_variants ?? []) {
      const key = v.option_name_en;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(v);
    }
    return [...m.entries()];
  }, [p]);

  if (product.isPending) {
    return (
      <div className="container-x section-y grid gap-10 md:grid-cols-2">
        <div className="skeleton aspect-[3/4]" />
        <div className="space-y-4">
          <div className="skeleton h-10 w-2/3" />
          <div className="skeleton h-5 w-24" />
          <div className="skeleton h-24 w-full" />
        </div>
      </div>
    );
  }

  if (product.isError) {
    return (
      <div className="container-x section-y">
        <ErrorState onRetry={() => void product.refetch()} />
      </div>
    );
  }

  if (!p) {
    return (
      <>
        <PageHeader title={t("product.notFound")} />
        <div className="container-x pb-24">
          <EmptyState>{t("product.notFoundBody")}</EmptyState>
          <Button asChild variant="outline">
            <Link to="/$locale/shop" params={{ locale }}>{t("common.continueShopping")}</Link>
          </Button>
        </div>
      </>
    );
  }

  const name = pick(locale, p.name_en, p.name_ar);
  const description = pick(locale, p.description_en, p.description_ar);
  const selected = p.product_variants.find((v) => v.id === variantId) ?? null;
  const needsChoice = groups.length > 0 && !selected;
  const s = stockFor(p, selected);
  const price = selected?.price_override_qar ?? p.price_qar;
  const images = p.product_images;
  const related = (all.data ?? [])
    .filter((r) => r.id !== p.id && r.category_id === p.category_id)
    .slice(0, 4);

  return (
    <>
      <div className="container-x grid gap-10 pt-8 pb-20 md:grid-cols-2 md:gap-16 md:pt-14">
        {/* Gallery: swipeable on mobile via scroll-snap, thumbnail-driven on desktop. */}
        <div>
          <div className="md:hidden">
            <ul
              className="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-2 overflow-x-auto px-5"
              aria-label={t("product.gallery")}
            >
              {(images.length ? images : [null]).map((img, i) => (
                <li key={img?.id ?? i} className="w-[82%] shrink-0 snap-center">
                  <ProductImage
                    src={img?.url}
                    alt={pick(locale, img?.alt_en, img?.alt_ar) || name}
                    eager={i === 0}
                  />
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden md:block">
            <ProductImage
              src={images[active]?.url}
              alt={pick(locale, images[active]?.alt_en, images[active]?.alt_ar) || name}
              eager
            />
            {images.length > 1 && (
              <ul className="mt-3 flex gap-3">
                {images.map((img, i) => (
                  <li key={img.id}>
                    <button
                      type="button"
                      aria-label={t("product.viewImage", { n: i + 1 })}
                      aria-current={i === active ? "true" : undefined}
                      onClick={() => setActive(i)}
                      className={cn("block w-20 border", i === active ? "border-ink" : "border-transparent")}
                    >
                      <ProductImage src={img.url} alt="" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="md:pt-4">
          <h1 className="type-h1">{name}</h1>
          <p className="mt-4 text-lg tabular-nums">{formatQAR(price)}</p>
          <p className="mt-2 type-small text-muted-foreground">
            {!s.available ? t("product.outOfStock") : s.backorder ? t("product.backorder") : t("product.inStock")}
          </p>

          {groups.map(([optionName, rows]) => {
            const optionLabel = pick(locale, optionName, rows[0]?.option_name_ar);
            return (
              <fieldset key={optionName} className="mt-8">
                <legend className="type-eyebrow mb-3">{t("product.selectOption", { option: optionLabel })}</legend>
                <div className="flex flex-wrap gap-2">
                  {rows.map((v) => {
                    const out = p.track_inventory && v.stock_quantity <= 0 && !p.allow_backorder;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={out}
                        aria-pressed={variantId === v.id}
                        onClick={() => {
                          setVariantId(v.id);
                          setQty(1);
                        }}
                        className={cn(
                          "min-h-11 border px-4 text-sm",
                          variantId === v.id ? "border-ink bg-ink text-paper" : "border-ink/30",
                          out && "cursor-not-allowed line-through opacity-40",
                        )}
                      >
                        {pick(locale, v.option_value_en, v.option_value_ar)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <QtyStepper value={qty} max={Math.max(1, s.max)} onChange={setQty} />
            <Button
              className="min-h-11 flex-1"
              disabled={!s.available || needsChoice}
              onClick={() => {
                add({
                  productId: p.id,
                  variantId: selected?.id ?? null,
                  slug: p.slug,
                  name_en: p.name_en,
                  name_ar: p.name_ar,
                  variant_en: selected ? `${selected.option_name_en}: ${selected.option_value_en}` : null,
                  variant_ar: selected?.option_value_ar
                    ? `${selected.option_name_ar ?? selected.option_name_en}: ${selected.option_value_ar}`
                    : null,
                  price,
                  image: images[0]?.url ?? null,
                  quantity: qty,
                  max: Math.max(1, s.max),
                });
                setOpen(true);
              }}
            >
              {t("product.addToCart")}
            </Button>
          </div>
          {needsChoice && (
            <p className="mt-3 type-small text-muted-foreground" role="status">
              {t("product.selectOption", { option: pick(locale, groups[0][0], groups[0][1][0]?.option_name_ar) })}
            </p>
          )}

          {hasText(description) && (
            <section className="mt-12">
              <h2 className="type-eyebrow mb-3">{t("product.description")}</h2>
              <p className="max-w-prose whitespace-pre-line text-muted-foreground">{description}</p>
            </section>
          )}

          <section className="mt-12">
            <h2 className="type-eyebrow mb-3">{t("product.delivery")}</h2>
            <Pending />
          </section>
        </div>
      </div>

      {related.length > 0 && (
        <section className="container-x section-y border-t border-ink/10">
          <h2 className="type-h2 mb-10">{t("product.related")}</h2>
          <ProductGrid products={related} />
        </section>
      )}
    </>
  );
}
