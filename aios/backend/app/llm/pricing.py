"""Token pricing.

IMPORTANT, and deliberate: these rates are **unverified defaults**. Provider
pricing changes and this file is not a price list. Every ledger row costed with
an unverified rate is written with ``estimated = True`` and the UI shows it as
an estimate. Set real rates in ``pricing_overrides.json`` (or the
``AIOS_PRICING_JSON`` env var) from your provider's current billing page, and
the rate is then treated as verified.

Rates are USD per 1,000,000 tokens; QAR is derived at the configured peg.
"""
from __future__ import annotations

import json
import os
import pathlib
from dataclasses import dataclass

from ..config import get_settings

_OVERRIDE_PATH = pathlib.Path(__file__).with_name("pricing_overrides.json")


@dataclass(frozen=True)
class Rate:
    input_usd_per_mtok: float
    output_usd_per_mtok: float
    verified: bool = False
    note: str = "unverified default — set from your provider's price list"


# Order of magnitude placeholders so cost tracking is wired end to end from the
# first run. They are NOT quoted as fact anywhere in the product.
DEFAULT_RATES: dict[str, Rate] = {
    "anthropic:default": Rate(3.0, 15.0),
    "openai:default": Rate(2.5, 10.0),
    "gemini:default": Rate(1.5, 6.0),
    "offline:deterministic": Rate(0.0, 0.0, verified=True, note="no model call is made"),
}

# Per-unit media costs, same honesty rule.
DEFAULT_MEDIA_RATES: dict[str, Rate] = {
    "image:default": Rate(0.0, 0.04),
    "video:default": Rate(0.0, 0.50),
}


def _load_overrides() -> dict[str, Rate]:
    raw = os.environ.get("AIOS_PRICING_JSON")
    data: dict = {}
    if raw:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            data = {}
    elif _OVERRIDE_PATH.exists():
        try:
            data = json.loads(_OVERRIDE_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            data = {}
    out: dict[str, Rate] = {}
    for key, v in (data.get("rates") or {}).items():
        try:
            out[key] = Rate(
                float(v["input_usd_per_mtok"]),
                float(v["output_usd_per_mtok"]),
                verified=True,
                note=v.get("note", "set by owner"),
            )
        except (KeyError, TypeError, ValueError):
            continue
    return out


def rate_for(provider: str, model: str | None) -> Rate:
    overrides = _load_overrides()
    for key in (f"{provider}:{model}", f"{provider}:default"):
        if key in overrides:
            return overrides[key]
    for key in (f"{provider}:{model}", f"{provider}:default"):
        if key in DEFAULT_RATES:
            return DEFAULT_RATES[key]
    return Rate(0.0, 0.0, verified=False, note="no rate configured for this provider")


def cost_qar(provider: str, model: str | None, tokens_in: int, tokens_out: int) -> tuple[float, bool]:
    """Return ``(cost_in_qar, is_estimated)``."""
    r = rate_for(provider, model)
    s = get_settings()
    usd = (tokens_in / 1_000_000) * r.input_usd_per_mtok + (
        tokens_out / 1_000_000
    ) * r.output_usd_per_mtok
    return round(usd * s.usd_to_qar, 6), not r.verified


def media_cost_qar(kind: str, units: int = 1) -> tuple[float, bool]:
    r = DEFAULT_MEDIA_RATES.get(f"{kind}:default", Rate(0.0, 0.0))
    s = get_settings()
    return round(r.output_usd_per_mtok * units * s.usd_to_qar, 6), not r.verified


def pricing_table() -> list[dict]:
    overrides = _load_overrides()
    merged = {**DEFAULT_RATES, **overrides}
    s = get_settings()
    return [
        {
            "key": k,
            "input_usd_per_mtok": r.input_usd_per_mtok,
            "output_usd_per_mtok": r.output_usd_per_mtok,
            "input_qar_per_mtok": round(r.input_usd_per_mtok * s.usd_to_qar, 4),
            "output_qar_per_mtok": round(r.output_usd_per_mtok * s.usd_to_qar, 4),
            "verified": r.verified,
            "note": r.note,
        }
        for k, r in sorted(merged.items())
    ]
