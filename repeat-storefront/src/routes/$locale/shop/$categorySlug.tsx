import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { ShopView } from "@/components/store/shop";
import { EmptyState, PageHeader } from "@/components/store/ui";
import { categoriesQuery } from "@/lib/catalog";
import { pick, useLocale, useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/shop/$categorySlug")({
  head: ({ params }) => pageHead(params.locale, "shop.title"),
  component: CategoryPage,
});

function CategoryPage() {
  const { categorySlug } = Route.useParams();
  const t = useT();
  const locale = useLocale();
  const categories = useQuery(categoriesQuery());

  const category = categories.data?.find((c) => c.slug === categorySlug);

  // Only call it missing once the list has actually loaded.
  if (categories.isSuccess && !category) {
    return (
      <>
        <PageHeader title={t("shop.title")} />
        <div className="container-x pb-24">
          <EmptyState>{t("shop.categoryNotFound")}</EmptyState>
        </div>
      </>
    );
  }

  return (
    <ShopView
      title={category ? pick(locale, category.name_en, category.name_ar) : t("shop.title")}
      categorySlug={categorySlug}
    />
  );
}
