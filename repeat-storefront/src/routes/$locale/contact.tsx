import { createFileRoute } from "@tanstack/react-router";

import { PolicyPage } from "@/components/store/ui";
import { INSTAGRAM_URL } from "@/components/store/chrome";
import { useT } from "@/i18n";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/$locale/contact")({
  head: ({ params }) => pageHead(params.locale, "page.contact"),
  component: Contact,
});

function Contact() {
  const t = useT();
  return (
    <PolicyPage titleKey="page.contact" sections={["contact.enquiries"]}>
      {/* Instagram is the only verified contact channel. No phone, email or WhatsApp is
          shown, because none has been supplied and approved. */}
      <section aria-labelledby="contact-instagram">
        <h2 id="contact-instagram" className="type-h2 mb-4">
          {t("contact.instagram")}
        </h2>
        <a
          href={INSTAGRAM_URL}
          target="_blank"
          rel="noreferrer"
          dir="ltr"
          className="text-sm underline underline-offset-4"
        >
          @repeat.qa
        </a>
      </section>
    </PolicyPage>
  );
}
