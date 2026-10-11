import { createFileRoute, redirect } from "@tanstack/react-router";

/** Bare "/" always resolves to a locale-prefixed URL. English is the default. */
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/$locale", params: { locale: "en" }, replace: true });
  },
  component: () => null,
});
