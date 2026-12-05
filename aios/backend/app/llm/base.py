"""Provider-agnostic LLM interface."""
from __future__ import annotations

import json
import re
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field


@dataclass
class LLMResult:
    text: str
    provider: str
    model: str
    tokens_in: int = 0
    tokens_out: int = 0
    latency_ms: int = 0
    stop_reason: str | None = None
    raw: dict = field(default_factory=dict)
    simulated: bool = False  # True only for the offline engine


class LLMError(RuntimeError):
    def __init__(self, message: str, *, status: int | None = None, retryable: bool = False):
        super().__init__(message)
        self.status = status
        self.retryable = retryable


class Provider(ABC):
    name: str = "abstract"

    @abstractmethod
    async def complete(
        self,
        *,
        system: str,
        user: str,
        model: str,
        temperature: float = 0.3,
        max_tokens: int = 4096,
        json_mode: bool = True,
    ) -> LLMResult: ...

    @abstractmethod
    def available(self) -> bool: ...


_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.S)


def extract_json(text: str) -> tuple[dict | None, str | None]:
    """Pull the first JSON object out of a model response.

    Returns ``(obj, error)``. Models wrap JSON in prose or fences often enough
    that doing this properly is worth the twenty lines.
    """
    if not text or not text.strip():
        return None, "empty response"
    candidates: list[str] = []
    stripped = text.strip()
    candidates.append(stripped)
    for m in _FENCE.finditer(text):
        candidates.append(m.group(1).strip())
    # First balanced {...} span.
    start = stripped.find("{")
    if start != -1:
        depth = 0
        in_str = False
        esc = False
        for i, ch in enumerate(stripped[start:], start):
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
                continue
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    candidates.append(stripped[start : i + 1])
                    break
    for c in candidates:
        try:
            obj = json.loads(c)
            if isinstance(obj, dict):
                return obj, None
        except json.JSONDecodeError:
            continue
    return None, "no JSON object found in response"


def approx_tokens(text: str) -> int:
    """Rough token estimate used only when a provider returns no usage counts.

    ~4 characters per token for English, ~2.5 for Arabic script. Marked as an
    estimate wherever it reaches the ledger.
    """
    if not text:
        return 0
    arabic = sum(1 for ch in text if "؀" <= ch <= "ۿ")
    other = len(text) - arabic
    return int(other / 4 + arabic / 2.5) + 1


class Timer:
    def __enter__(self):
        self._t = time.perf_counter()
        return self

    def __exit__(self, *a):
        self.ms = int((time.perf_counter() - self._t) * 1000)
