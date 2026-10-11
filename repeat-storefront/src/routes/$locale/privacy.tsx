import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/privacy")({
  head: ({ params }) => pageHead(params.locale, "page.privacy"),
  component: () => <PolicyPage titleKey="page.privacy" sections={["privacy.collect", "privacy.use", "privacy.sharing", "privacy.rights"]} />,
});
