import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { EmptyState, ErrorState, GridSkeleton, PageHeader, ProductGrid } from "@/components/store/ui";
import { Input } from "@/components/ui/input";
import { productsQuery } from "@/lib/catalog";
import { useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/search")({
  head: ({ params }) => pageHead(params.locale, "search.title"),
  component: SearchPage,
});

function SearchPage() {
  const t = useT();
  const [q, setQ] = useState("");
  const products = useQuery(productsQuery());

  const term = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!term) return [];
    return (products.data ?? []).filter((p) =>
      [p.name_en, p.name_ar].some((n) => n?.toLowerCase().includes(term)),
    );
  }, [products.data, term]);

  return (
    <>
      <PageHeader title={t("search.title")} />
      <div className="container-x pb-24">
        <div className="mb-10 max-w-md">
          <label htmlFor="q" className="type-small mb-2 block">
            {t("search.label")}
          </label>
          <Input
            id="q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
        </div>

        {products.isError ? (
          <ErrorState onRetry={() => void products.refetch()} />
        ) : !term ? (
          <EmptyState>{t("search.prompt")}</EmptyState>
        ) : products.isPending ? (
          <GridSkeleton n={4} />
        ) : results.length === 0 ? (
          <EmptyState>{t("search.noResults", { q })}</EmptyState>
        ) : (
          <>
            <p className="mb-8 type-small text-muted-foreground" aria-live="polite">
              {t("search.results", { n: results.length, q })}
            </p>
            <ProductGrid products={results} />
          </>
        )}
      </div>
    </>
  );
}
