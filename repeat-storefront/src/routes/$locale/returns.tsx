import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/returns")({
  head: ({ params }) => pageHead(params.locale, "page.returns"),
  component: () => <PolicyPage titleKey="page.returns" sections={["returns.eligibility", "returns.process", "returns.refunds", "returns.exchanges"]} />,
});
