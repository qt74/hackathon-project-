import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/faq")({
  head: ({ params }) => pageHead(params.locale, "page.faq"),
  component: () => <PolicyPage titleKey="page.faq" sections={["faq.orders", "faq.delivery", "faq.returns", "faq.care"]} />,
});
