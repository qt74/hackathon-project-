import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { EmptyState, ErrorState, PageHeader } from "@/components/store/ui";
import { categoriesQuery } from "@/lib/catalog";
import { pick, useLocale, useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/collections")({
  head: ({ params }) => pageHead(params.locale, "page.collections"),
  component: Collections,
});

function Collections() {
  const t = useT();
  const locale = useLocale();
  const categories = useQuery(categoriesQuery());

  return (
    <>
      <PageHeader title={t("page.collections")} />
      <div className="container-x pb-24">
        {categories.isPending ? (
          <ul className="space-y-6" aria-busy aria-label={t("common.loading")}>
            {Array.from({ length: 3 }).map((_, i) => (
              <li key={i} className="skeleton h-14" />
            ))}
          </ul>
        ) : categories.isError ? (
          <ErrorState onRetry={() => void categories.refetch()} />
        ) : categories.data.length === 0 ? (
          <EmptyState>{t("shop.empty")}</EmptyState>
        ) : (
          <ul>
            {categories.data.map((c) => (
              <li key={c.id}>
                <Link
                  to="/$locale/shop/$categorySlug"
                  params={{ locale, categorySlug: c.slug }}
                  className="type-h2 flex items-baseline justify-between gap-4 border-b border-ink/15 py-6 hover:border-ink"
                >
                  {pick(locale, c.name_en, c.name_ar)}
                  <span aria-hidden className="text-base rtl:-scale-x-100">&rarr;</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
