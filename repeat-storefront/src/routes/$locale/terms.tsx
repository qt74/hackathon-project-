import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/terms")({
  head: ({ params }) => pageHead(params.locale, "page.terms"),
  component: () => <PolicyPage titleKey="page.terms" sections={["terms.use", "terms.orders", "terms.liability", "terms.law"]} />,
});
