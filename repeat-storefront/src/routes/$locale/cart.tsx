import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";

import { CartLines } from "@/components/store/chrome";
import { EmptyState, PageHeader } from "@/components/store/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCart } from "@/lib/cart";
import { formatQAR } from "@/lib/format";
import { useLocale, useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/cart")({
  head: ({ params }) => pageHead(params.locale, "page.cart"),
  component: CartPage,
});

function CartPage() {
  const t = useT();
  const locale = useLocale();
  const { lines, subtotal } = useCart();
  const [code, setCode] = useState("");

  return (
    <>
      <PageHeader title={t("cart.title")} />
      <div className="container-x pb-24">
        {lines.length === 0 ? (
          <>
            <EmptyState>{t("cart.empty")}</EmptyState>
            <Button asChild variant="outline">
              <Link to="/$locale/shop" params={{ locale }}>{t("common.continueShopping")}</Link>
            </Button>
          </>
        ) : (
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <CartLines />

            <aside className="space-y-6 lg:sticky lg:top-8 lg:self-start">
              {/* Discount codes are not validated yet — the input is disabled rather than
                  pretending to accept a code. */}
              <div>
                <label htmlFor="discount" className="type-eyebrow mb-2 block">
                  {t("cart.discount")}
                </label>
                <div className="flex gap-2">
                  <Input
                    id="discount"
                    value={code}
                    disabled
                    onChange={(e) => setCode(e.target.value)}
                    aria-describedby="discount-note"
                  />
                  <Button type="button" variant="outline" disabled>
                    {t("cart.apply")}
                  </Button>
                </div>
                <p id="discount-note" className="mt-2 type-small text-muted-foreground">
                  {t("cart.discountPending")}
                </p>
              </div>

              <div className="flex justify-between border-t border-ink/15 pt-4">
                <span>{t("cart.subtotal")}</span>
                <span className="tabular-nums">{formatQAR(subtotal)}</span>
              </div>

              <Button asChild className="w-full">
                <Link to="/$locale/checkout" params={{ locale }}>{t("cart.checkout")}</Link>
              </Button>
              <Link
                to="/$locale/shop"
                params={{ locale }}
                className="block text-center type-small underline underline-offset-4"
              >
                {t("common.continueShopping")}
              </Link>
            </aside>
          </div>
        )}
      </div>
    </>
  );
}
