"""Which external services this OS knows how to use, and what each needs.

``status`` is computed from the environment at runtime — never stored as a
guess. An integration is ``configured`` only when every one of its
``required_env`` variables is present; it is reported ``live`` only after a
successful call, which this build does not fake.
"""
from __future__ import annotations

import os

CATALOG: list[dict] = [
    {
        "provider": "anthropic",
        "category": "ai_text",
        "required_env": ["ANTHROPIC_API_KEY"],
        "capabilities": ["agent reasoning", "narrative reports", "copywriting"],
        "cost_model": "per token, input and output priced separately",
        "docs_url": "https://docs.anthropic.com",
        "blocked_without": "Agents fall back to the offline deterministic engine: real "
                           "computation, no generated analysis.",
    },
    {
        "provider": "openai",
        "category": "ai_text",
        "required_env": ["OPENAI_API_KEY"],
        "capabilities": ["agent reasoning", "semantic embeddings for memory"],
        "cost_model": "per token; embeddings priced separately",
        "docs_url": "https://platform.openai.com/docs",
        "blocked_without": "Memory retrieval uses the lexical fallback, which matches wording "
                           "rather than meaning and does not work across Arabic/English.",
    },
    {
        "provider": "gemini",
        "category": "ai_text",
        "required_env": ["GEMINI_API_KEY"],
        "capabilities": ["agent reasoning", "long-context analysis"],
        "cost_model": "per token",
        "docs_url": "https://ai.google.dev/docs",
        "blocked_without": "Nothing extra — any one text provider is enough.",
    },
    {
        "provider": "higgsfield",
        "category": "ai_media",
        "required_env": ["HIGGSFIELD_API_KEY"],
        "capabilities": ["product image generation", "short-form video generation"],
        "cost_model": "per generation credit",
        "docs_url": "https://higgsfield.ai",
        "blocked_without": "The content factory plans, scripts and storyboards, then stops at "
                           "the generation gate. No image or video is produced.",
    },
    {
        "provider": "meta_business",
        "category": "publishing",
        "required_env": ["META_ACCESS_TOKEN", "META_PAGE_ID"],
        "capabilities": ["publish to Instagram and Facebook", "read post performance"],
        "cost_model": "free API; the content itself may carry paid promotion",
        "docs_url": "https://developers.facebook.com/docs/instagram-platform",
        "blocked_without": "Approved assets queue for publishing instead of going live.",
    },
    {
        "provider": "meta_ads",
        "category": "advertising",
        "required_env": ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"],
        "capabilities": ["create and pause campaigns", "read spend and ROAS"],
        "cost_model": "ad spend, billed by Meta",
        "docs_url": "https://developers.facebook.com/docs/marketing-apis",
        "blocked_without": "Media plans are produced for you to execute manually; no ad is "
                           "created or changed.",
    },
    {
        "provider": "canva",
        "category": "design",
        "required_env": ["CANVA_ACCESS_TOKEN"],
        "capabilities": ["render layouts from brand templates", "export assets"],
        "cost_model": "subscription",
        "docs_url": "https://www.canva.dev/docs/connect/",
        "blocked_without": "The designer produces layout specifications rather than rendered "
                           "files.",
    },
    {
        "provider": "shopify",
        "category": "commerce",
        "required_env": ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_ADMIN_TOKEN"],
        "capabilities": ["sync products, stock and orders", "read real sales"],
        "cost_model": "included in the Shopify plan",
        "docs_url": "https://shopify.dev/docs/api/admin",
        "blocked_without": "Products, stock and sales must be imported by CSV or entered by "
                           "hand, so most metrics stay 'unavailable'.",
    },
    {
        "provider": "google_analytics",
        "category": "analytics",
        "required_env": ["GA4_PROPERTY_ID", "GOOGLE_APPLICATION_CREDENTIALS"],
        "capabilities": ["sessions, conversion rate, channel attribution"],
        "cost_model": "free tier",
        "docs_url": "https://developers.google.com/analytics/devguides/reporting/data/v1",
        "blocked_without": "website_sessions and conversion_rate stay 'unavailable'.",
    },
    {
        "provider": "smtp_email",
        "category": "communications",
        "required_env": ["SMTP_URL"],
        "capabilities": ["send approved customer and supplier email"],
        "cost_model": "per provider",
        "docs_url": "",
        "blocked_without": "Customer replies are drafted for you to send yourself.",
    },
    {
        "provider": "whatsapp_business",
        "category": "communications",
        "required_env": ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID"],
        "capabilities": ["customer service replies", "order updates"],
        "cost_model": "per conversation",
        "docs_url": "https://developers.facebook.com/docs/whatsapp",
        "blocked_without": "Replies are drafted only. In Qatar this is the channel most "
                           "customers actually use, so wiring it matters.",
    },
]

BY_PROVIDER = {c["provider"]: c for c in CATALOG}


def status_for(entry: dict) -> tuple[str, list[str]]:
    missing = [e for e in entry["required_env"] if not os.environ.get(e)]
    return ("configured" if not missing else "not_configured"), missing
