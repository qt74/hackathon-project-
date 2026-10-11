import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import {
  EmptyState,
  ErrorState,
  GridSkeleton,
  PageHeader,
  ProductGrid,
} from "./ui";
import {
  categoriesQuery,
  productsQuery,
  stockFor,
  type Product,
} from "@/lib/catalog";
import { pick, useLocale, useT } from "@/i18n";
import { cn } from "@/lib/utils";

type Availability = "all" | "in";
type Sort = "new" | "asc" | "desc";

const SELECT_CLASS =
  "border-0 border-b border-ink/30 bg-transparent py-1 text-sm focus-visible:outline-2";

function chipClass(active: boolean) {
  return cn(
    "type-eyebrow border-b-2 pb-1 motion-safe:transition-colors",
    active
      ? "border-ink text-ink"
      : "border-transparent text-muted-foreground hover:text-ink",
  );
}

/** Category lives in the URL (shareable, indexable); sort and availability are view state. */
export function ShopView({
  title,
  categorySlug,
}: {
  title: string;
  categorySlug?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const [availability, setAvailability] = useState<Availability>("all");
  const [sort, setSort] = useState<Sort>("new");

  const products = useQuery(productsQuery());
  const categories = useQuery(categoriesQuery());

  const visible = useMemo(() => {
    let list: Product[] = products.data ?? [];
    if (categorySlug)
      list = list.filter((p) => p.categories?.slug === categorySlug);
    if (availability === "in") list = list.filter((p) => stockFor(p).available);
    const sorted = [...list];
    if (sort === "asc") sorted.sort((a, b) => a.price_qar - b.price_qar);
    else if (sort === "desc") sorted.sort((a, b) => b.price_qar - a.price_qar);
    else
      sorted.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    return sorted;
  }, [products.data, categorySlug, availability, sort]);

  return (
    <>
      <PageHeader title={title} />
      <div className="container-x pb-24">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <nav
            aria-label={t("shop.category")}
            className="-mb-1 flex flex-wrap gap-x-5 gap-y-2"
          >
            <Link
              to="/$locale/shop"
              params={{ locale }}
              aria-current={!categorySlug ? "page" : undefined}
              className={chipClass(!categorySlug)}
            >
              {t("shop.all")}
            </Link>
            {(categories.data ?? []).map((c) => (
              <Link
                key={c.id}
                to="/$locale/shop/$categorySlug"
                params={{ locale, categorySlug: c.slug }}
                aria-current={c.slug === categorySlug ? "page" : undefined}
                className={chipClass(c.slug === categorySlug)}
              >
                {pick(locale, c.name_en, c.name_ar)}
              </Link>
            ))}
          </nav>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Field label={t("shop.availability")} id="availability">
              <select
                id="availability"
                className={SELECT_CLASS}
                value={availability}
                onChange={(e) =>
                  setAvailability(e.target.value as Availability)
                }
              >
                <option value="all">{t("shop.availabilityAll")}</option>
                <option value="in">{t("shop.availabilityInStock")}</option>
              </select>
            </Field>
            <Field label={t("shop.sort")} id="sort">
              <select
                id="sort"
                className={SELECT_CLASS}
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
              >
                <option value="new">{t("shop.sortNewest")}</option>
                <option value="asc">{t("shop.sortPriceAsc")}</option>
                <option value="desc">{t("shop.sortPriceDesc")}</option>
              </select>
            </Field>
          </div>
        </div>

        {products.isPending ? (
          <GridSkeleton n={8} />
        ) : products.isError ? (
          <ErrorState onRetry={() => void products.refetch()} />
        ) : visible.length === 0 ? (
          <EmptyState>{t("shop.empty")}</EmptyState>
        ) : (
          <>
            <p className="sr-only" aria-live="polite">
              {t("shop.count", { n: visible.length })}
            </p>
            <ProductGrid products={visible} />
          </>
        )}
      </div>
    </>
  );
}

function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="type-eyebrow text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
