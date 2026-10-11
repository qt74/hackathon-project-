import { useState, type FormEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";

import { EmptyState, PageHeader } from "@/components/store/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCart } from "@/lib/cart";
import { formatQAR } from "@/lib/format";
import { pick, useLocale, useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/checkout")({
  head: ({ params }) => pageHead(params.locale, "checkout.title"),
  component: Checkout,
});

type Errors = Partial<Record<"name" | "phone" | "address" | "city" | "email", string>>;

function Checkout() {
  const t = useT();
  const locale = useLocale();
  const { lines, subtotal } = useCart();
  const [errors, setErrors] = useState<Errors>({});

  // No payment provider is configured, so this form validates and stops. It never
  // creates an order, never shows a success state, and never simulates a payment.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const next: Errors = {};
    for (const k of ["name", "phone", "address", "city"] as const) {
      if (!get(k)) next[k] = t("checkout.required");
    }
    const email = get("email");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = t("checkout.invalidEmail");
    setErrors(next);
  }

  if (lines.length === 0) {
    return (
      <>
        <PageHeader title={t("checkout.title")} />
        <div className="container-x pb-24">
          <EmptyState>{t("checkout.emptyCart")}</EmptyState>
          <Button asChild variant="outline">
            <Link to="/$locale/shop" params={{ locale }}>{t("common.continueShopping")}</Link>
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("checkout.title")} />
      <div className="container-x pb-24">
        <div
          role="note"
          className="mb-10 border border-ink bg-soft-white p-5"
          aria-labelledby="pay-notice"
        >
          <p id="pay-notice" className="font-medium">{t("checkout.notice")}</p>
          <p className="mt-1 type-small text-muted-foreground">{t("checkout.noticeBody")}</p>
        </div>

        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <form onSubmit={onSubmit} noValidate className="space-y-10">
            <fieldset className="space-y-5">
              <legend className="type-eyebrow mb-4">{t("checkout.contact")}</legend>
              <Field id="name" label={t("checkout.name")} error={errors.name} required />
              <Field id="phone" label={t("checkout.phone")} type="tel" error={errors.phone} required />
              <Field id="email" label={t("checkout.email")} type="email" error={errors.email} />
            </fieldset>

            <fieldset className="space-y-5">
              <legend className="type-eyebrow mb-4">{t("checkout.shipping")}</legend>
              <Field id="address" label={t("checkout.address")} error={errors.address} required />
              <Field id="city" label={t("checkout.city")} error={errors.city} required />
              <div>
                <label htmlFor="notes" className="type-small mb-2 block">
                  {t("product.delivery")}
                </label>
                <Textarea id="notes" name="notes" rows={3} />
              </div>
            </fieldset>

            <Button type="submit" className="w-full" disabled>
              {t("checkout.pay")}
            </Button>
          </form>

          <aside className="space-y-4 lg:sticky lg:top-8 lg:self-start">
            <h2 className="type-eyebrow">{t("checkout.summary")}</h2>
            <ul className="divide-y divide-ink/10 border-y border-ink/10">
              {lines.map((l) => (
                <li key={l.key} className="flex justify-between gap-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate">{pick(locale, l.name_en, l.name_ar)}</span>
                    {l.variant_en && (
                      <span className="type-small text-muted-foreground">
                        {pick(locale, l.variant_en, l.variant_ar)}
                      </span>
                    )}
                    <span className="type-small text-muted-foreground"> &times;{l.quantity}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatQAR(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between font-medium">
              <span>{t("cart.subtotal")}</span>
              <span className="tabular-nums">{formatQAR(subtotal)}</span>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

function Field({
  id,
  label,
  type = "text",
  error,
  required,
}: {
  id: string;
  label: string;
  type?: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="type-small mb-2 block">
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      <Input
        id={id}
        name={id}
        type={type}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 type-small">
          {error}
        </p>
      )}
    </div>
  );
}
