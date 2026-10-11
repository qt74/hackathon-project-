import { createFileRoute } from "@tanstack/react-router";

import { ShopView } from "@/components/store/shop";
import { useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/shop/")({
  head: ({ params }) => pageHead(params.locale, "shop.title"),
  component: ShopIndex,
});

function ShopIndex() {
  const t = useT();
  return <ShopView title={t("shop.title")} />;
}
