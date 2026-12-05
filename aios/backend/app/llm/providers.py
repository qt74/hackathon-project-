"""Concrete providers: Anthropic, OpenAI, Google Gemini, and the offline engine.

Each provider is a thin, dependency-free HTTP client (httpx) so the backend
does not carry three vendor SDKs. Every call is retried on 429/5xx with
exponential backoff, and never retried on 4xx.
"""
from __future__ import annotations

import asyncio
import json
import random

import httpx

from ..config import get_settings
from .base import LLMError, LLMResult, Provider, Timer, approx_tokens


async def _post_json(url: str, *, headers: dict, payload: dict, timeout: float) -> dict:
    s = get_settings()
    attempt = 0
    last: Exception | None = None
    while attempt <= s.llm_max_retries:
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                r = await client.post(url, headers=headers, json=payload)
            if r.status_code == 200:
                return r.json()
            retryable = r.status_code == 429 or r.status_code >= 500
            body = r.text[:500]
            if not retryable:
                raise LLMError(f"HTTP {r.status_code}: {body}", status=r.status_code)
            last = LLMError(f"HTTP {r.status_code}: {body}", status=r.status_code, retryable=True)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last = LLMError(f"transport: {exc}", retryable=True)
        attempt += 1
        if attempt <= s.llm_max_retries:
            await asyncio.sleep(min(8.0, 0.75 * 2**attempt) * (0.7 + random.random() * 0.6))
    raise last or LLMError("request failed")


class AnthropicProvider(Provider):
    name = "anthropic"
    URL = "https://api.anthropic.com/v1/messages"

    def available(self) -> bool:
        return bool(get_settings().anthropic_api_key)

    async def complete(self, *, system, user, model, temperature=0.3, max_tokens=4096, json_mode=True):
        s = get_settings()
        if not s.anthropic_api_key:
            raise LLMError("ANTHROPIC_API_KEY is not set")
        payload = {
            "model": model or s.anthropic_model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        if json_mode:
            # Anthropic has no JSON mode flag; prefilling the assistant turn
            # with "{" is the documented way to force a bare JSON object.
            payload["messages"].append({"role": "assistant", "content": "{"})
        with Timer() as t:
            data = await _post_json(
                self.URL,
                headers={
                    "x-api-key": s.anthropic_api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                payload=payload,
                timeout=s.llm_timeout_seconds,
            )
        text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
        if json_mode and text.lstrip().startswith(('"', "'")) is False and not text.lstrip().startswith("{"):
            text = "{" + text  # restore the prefill
        usage = data.get("usage") or {}
        return LLMResult(
            text=text,
            provider=self.name,
            model=data.get("model", payload["model"]),
            tokens_in=int(usage.get("input_tokens") or approx_tokens(system + user)),
            tokens_out=int(usage.get("output_tokens") or approx_tokens(text)),
            latency_ms=t.ms,
            stop_reason=data.get("stop_reason"),
            raw={"id": data.get("id")},
        )


class OpenAIProvider(Provider):
    name = "openai"
    URL = "https://api.openai.com/v1/chat/completions"

    def available(self) -> bool:
        return bool(get_settings().openai_api_key)

    async def complete(self, *, system, user, model, temperature=0.3, max_tokens=4096, json_mode=True):
        s = get_settings()
        if not s.openai_api_key:
            raise LLMError("OPENAI_API_KEY is not set")
        payload = {
            "model": model or s.openai_model,
            "temperature": temperature,
            "max_completion_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        with Timer() as t:
            data = await _post_json(
                self.URL,
                headers={
                    "Authorization": f"Bearer {s.openai_api_key}",
                    "content-type": "application/json",
                },
                payload=payload,
                timeout=s.llm_timeout_seconds,
            )
        choice = (data.get("choices") or [{}])[0]
        text = ((choice.get("message") or {}).get("content")) or ""
        usage = data.get("usage") or {}
        return LLMResult(
            text=text,
            provider=self.name,
            model=data.get("model", payload["model"]),
            tokens_in=int(usage.get("prompt_tokens") or approx_tokens(system + user)),
            tokens_out=int(usage.get("completion_tokens") or approx_tokens(text)),
            latency_ms=t.ms,
            stop_reason=choice.get("finish_reason"),
            raw={"id": data.get("id")},
        )


class GeminiProvider(Provider):
    name = "gemini"
    BASE = "https://generativelanguage.googleapis.com/v1beta/models"

    def available(self) -> bool:
        return bool(get_settings().gemini_api_key)

    async def complete(self, *, system, user, model, temperature=0.3, max_tokens=4096, json_mode=True):
        s = get_settings()
        if not s.gemini_api_key:
            raise LLMError("GEMINI_API_KEY is not set")
        m = model or s.gemini_model
        gen: dict = {"temperature": temperature, "maxOutputTokens": max_tokens}
        if json_mode:
            gen["responseMimeType"] = "application/json"
        payload = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": gen,
        }
        with Timer() as t:
            data = await _post_json(
                f"{self.BASE}/{m}:generateContent",
                headers={
                    "x-goog-api-key": s.gemini_api_key,
                    "content-type": "application/json",
                },
                payload=payload,
                timeout=s.llm_timeout_seconds,
            )
        cands = data.get("candidates") or [{}]
        parts = ((cands[0].get("content") or {}).get("parts")) or []
        text = "".join(p.get("text", "") for p in parts)
        usage = data.get("usageMetadata") or {}
        return LLMResult(
            text=text,
            provider=self.name,
            model=m,
            tokens_in=int(usage.get("promptTokenCount") or approx_tokens(system + user)),
            tokens_out=int(usage.get("candidatesTokenCount") or approx_tokens(text)),
            latency_ms=t.ms,
            stop_reason=cands[0].get("finishReason"),
            raw={},
        )


class OfflineProvider(Provider):
    """Runs when no provider key is configured.

    It does NOT pretend to be a language model. It returns a valid envelope that
    states no model ran, restates the inputs it was given, lists the data gaps,
    and leaves findings and recommendations to the deterministic analysis tools
    (``app.tools.analysis``), which run identically with or without a key.

    This is what lets the whole OS be demonstrated, and audited, with no
    credentials and no spend — without ever putting invented business facts in
    front of the owner.
    """

    name = "offline"

    def available(self) -> bool:
        return True

    async def complete(self, *, system, user, model, temperature=0.3, max_tokens=4096, json_mode=True):
        with Timer() as t:
            agent = _between(system, "Agent slug: `", "`") or "unknown"
            role = _between(system, "Role: ", "\n") or ""
            task = _between(user, "- Title: ", "\n") or "(untitled task)"
            retrieved = user.count("\n[") if "## Retrieved memory" in user else 0
            objectives = [
                ln.strip("- ").strip()
                for ln in _section(user, "## Live objectives").splitlines()
                if ln.strip().startswith("- ")
            ]
            gaps = [
                "No AI provider key is configured, so no narrative reasoning was produced. "
                "Set ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY to enable it.",
            ]
            if retrieved == 0:
                gaps.append("No business memory matched this task.")
            if not objectives or objectives[0].startswith("(none"):
                gaps.append("No live objectives are recorded for this business.")
            env = {
                "summary": (
                    f"[offline engine] {agent} received the task '{task}' and ran the "
                    f"deterministic checks for its role. No language model was called, so "
                    f"this run contains no generated analysis — only computed results and "
                    f"the inputs below. Role: {role}"
                ),
                "confidence": 0.0,
                "findings": [
                    {
                        "statement": f"{retrieved} memory item(s) were retrieved for this task.",
                        "evidence": "runtime context block",
                        "data_quality": "actual",
                        "confidence": 1.0,
                    }
                ],
                "recommendations": [],
                "approval_requests": [],
                "delegations": [],
                "metrics_observed": [],
                "data_gaps": gaps,
                "artifact": {
                    "engine": "offline-deterministic",
                    "agent": agent,
                    "task": task,
                    "objectives_seen": objectives[:10],
                    "retrieved_items": retrieved,
                },
            }
        text = json.dumps(env, ensure_ascii=False)
        return LLMResult(
            text=text,
            provider=self.name,
            model="deterministic",
            tokens_in=approx_tokens(system + user),
            tokens_out=approx_tokens(text),
            latency_ms=t.ms,
            stop_reason="complete",
            simulated=True,
        )


def _between(s: str, a: str, b: str) -> str | None:
    i = s.find(a)
    if i == -1:
        return None
    j = s.find(b, i + len(a))
    return s[i + len(a) : j] if j != -1 else s[i + len(a) :]


def _section(s: str, header: str) -> str:
    i = s.find(header)
    if i == -1:
        return ""
    j = s.find("\n## ", i + len(header))
    return s[i + len(header) : j if j != -1 else len(s)]
