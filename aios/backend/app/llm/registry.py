"""Provider selection."""
from __future__ import annotations

from ..config import get_settings
from .base import Provider
from .providers import AnthropicProvider, GeminiProvider, OfflineProvider, OpenAIProvider

_PROVIDERS: dict[str, Provider] = {
    "anthropic": AnthropicProvider(),
    "openai": OpenAIProvider(),
    "gemini": GeminiProvider(),
    "offline": OfflineProvider(),
}

PREFERENCE = ["anthropic", "openai", "gemini"]


def get_provider(name: str | None = None) -> Provider:
    s = get_settings()
    want = name or s.default_provider
    if want and want != "auto":
        p = _PROVIDERS.get(want)
        if p is None:
            raise KeyError(f"unknown provider '{want}'")
        if p.available():
            return p
        # Asked for a specific provider that has no key: fall back, loudly.
        return _PROVIDERS["offline"]
    for key in PREFERENCE:
        if _PROVIDERS[key].available():
            return _PROVIDERS[key]
    return _PROVIDERS["offline"]


def model_for(provider_name: str, tier: str = "standard", override: str | None = None) -> str:
    if override:
        return override
    s = get_settings()
    return {
        "anthropic": s.anthropic_model,
        "openai": s.openai_model,
        "gemini": s.gemini_model,
        "offline": "deterministic",
    }.get(provider_name, "deterministic")


def provider_status() -> list[dict]:
    out = []
    for key, p in _PROVIDERS.items():
        out.append(
            {
                "provider": key,
                "available": p.available(),
                "is_offline_fallback": key == "offline",
                "selected": get_provider().name == key,
            }
        )
    return out
