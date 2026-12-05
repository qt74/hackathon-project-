# Integrations

Nothing here is pretended. An integration is reported `configured` only when
every one of its environment variables is present, and `live` only after a
real call succeeds — which this build never fakes. When a credential is
missing the API answers `501 not_configured` and names the variable, instead
of returning a plausible result.

See the current state for your own install at `GET /api/integrations`, or the
**Integrations** page in the dashboard.

## The catalogue

| Provider | Category | Environment variables | What it unlocks | What happens without it |
|---|---|---|---|---|
| [anthropic](https://docs.anthropic.com) | ai_text | `ANTHROPIC_API_KEY` | agent reasoning, narrative reports, copywriting | Agents fall back to the offline deterministic engine: real computation, no generated analysis. |
| [openai](https://platform.openai.com/docs) | ai_text | `OPENAI_API_KEY` | agent reasoning, semantic embeddings for memory | Memory retrieval uses the lexical fallback, which matches wording rather than meaning and does not work across Arabic/English. |
| [gemini](https://ai.google.dev/docs) | ai_text | `GEMINI_API_KEY` | agent reasoning, long-context analysis | Nothing extra — any one text provider is enough. |
| [higgsfield](https://higgsfield.ai) | ai_media | `HIGGSFIELD_API_KEY` | product image generation, short-form video generation | The content factory plans, scripts and storyboards, then stops at the generation gate. No image or video is produced. |
| [meta_business](https://developers.facebook.com/docs/instagram-platform) | publishing | `META_ACCESS_TOKEN`, `META_PAGE_ID` | publish to Instagram and Facebook, read post performance | Approved assets queue for publishing instead of going live. |
| [meta_ads](https://developers.facebook.com/docs/marketing-apis) | advertising | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` | create and pause campaigns, read spend and ROAS | Media plans are produced for you to execute manually; no ad is created or changed. |
| [canva](https://www.canva.dev/docs/connect/) | design | `CANVA_ACCESS_TOKEN` | render layouts from brand templates, export assets | The designer produces layout specifications rather than rendered files. |
| [shopify](https://shopify.dev/docs/api/admin) | commerce | `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_TOKEN` | sync products, stock and orders, read real sales | Products, stock and sales must be imported by CSV or entered by hand, so most metrics stay 'unavailable'. |
| [google_analytics](https://developers.google.com/analytics/devguides/reporting/data/v1) | analytics | `GA4_PROPERTY_ID`, `GOOGLE_APPLICATION_CREDENTIALS` | sessions, conversion rate, channel attribution | website_sessions and conversion_rate stay 'unavailable'. |
| [smtp_email]() | communications | `SMTP_URL` | send approved customer and supplier email | Customer replies are drafted for you to send yourself. |
| [whatsapp_business](https://developers.facebook.com/docs/whatsapp) | communications | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | customer service replies, order updates | Replies are drafted only. In Qatar this is the channel most customers actually use, so wiring it matters. |

| Provider | Cost model |
|---|---|
| anthropic | per token, input and output priced separately |
| openai | per token; embeddings priced separately |
| gemini | per token |
| higgsfield | per generation credit |
| meta_business | free API; the content itself may carry paid promotion |
| meta_ads | ad spend, billed by Meta |
| canva | subscription |
| shopify | included in the Shopify plan |
| google_analytics | free tier |
| smtp_email | per provider |
| whatsapp_business | per conversation |

## What works with no credentials at all

This matters, because it is most of the system:

- The 53 agents, their prompts, tools, permissions and escalation rules.
- The brain cycle: assessment, weakness detection, task creation, assignment,
  conflict resolution, review and measurement.
- Competitive scoring over 13 weighted dimensions, with coverage and exclusion
  accounting.
- Inventory, margin, pricing and metric analysis — all of it deterministic
  Python over your own data.
- Business memory, hybrid retrieval, source attribution, confidence.
- Budgets, approvals, the audit log, the activity stream, the security scan.
- The whole dashboard.

What you lose without a text-provider key is **narration**: the sentences an
agent would write around the numbers. The offline engine marks those outputs
`simulated: true` with confidence `0.0` rather than inventing them.

## Adding a provider

1. Put the variable in `.env` (see `.env.example`).
2. Restart the backend.
3. Check `GET /api/integrations` — the row should move to `configured`.
4. Run one small task and look at the cost in **Finance**. Only once a real
   call has succeeded does anything report `live`.

Secrets are read from the environment only. They are never written to the
`integrations` table, never returned by the API, and are excluded from
`repr(Settings)` so a traceback cannot leak one.
