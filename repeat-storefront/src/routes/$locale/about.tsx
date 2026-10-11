import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/about")({
  head: ({ params }) => pageHead(params.locale, "page.about"),
  component: () => <PolicyPage titleKey="page.about" sections={["about.story", "about.studio"]} />,
});
