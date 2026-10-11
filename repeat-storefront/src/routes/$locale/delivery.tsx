import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/delivery")({
  head: ({ params }) => pageHead(params.locale, "page.delivery"),
  component: () => <PolicyPage titleKey="page.delivery" sections={["delivery.areas", "delivery.times", "delivery.fees", "delivery.tracking"]} />,
});
