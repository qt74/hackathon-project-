"""Embeddings with a working offline fallback.

``hash`` provider: a deterministic feature-hashing embedding over word and
character 4-gram features, L2-normalised to 512 dimensions. It is a *lexical*
representation, not a semantic one — it will match paraphrases poorly. That
limit is stated in the UI and in the docs rather than hidden, and it is why
retrieval is hybrid (lexical BM25-style score blended with vector cosine).

``openai`` provider: real semantic embeddings when OPENAI_API_KEY is set.
"""
from __future__ import annotations

import hashlib
import math
import re
import unicodedata

import httpx

from ..config import get_settings

DIM = 512
_WORD = re.compile(r"[\w؀-ۿ]+", re.UNICODE)

# Light Arabic normalisation: strip diacritics and unify alef/ya/ta-marbuta so
# "إيليغانت" and "ايليغانت" land in the same bucket.
_AR_DIACRITICS = re.compile(r"[ً-ْـ]")
_AR_MAP = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي"})


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    text = _AR_DIACRITICS.sub("", text).translate(_AR_MAP)
    return text


def tokenize(text: str) -> list[str]:
    return _WORD.findall(normalise(text))


def _bucket(feature: str) -> tuple[int, int]:
    h = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
    idx = int.from_bytes(h[:4], "big") % DIM
    sign = 1 if h[4] & 1 else -1
    return idx, sign


def hash_embed(text: str) -> list[float]:
    vec = [0.0] * DIM
    toks = tokenize(text)
    for t in toks:
        i, s = _bucket("w:" + t)
        vec[i] += s
        for n in range(len(t) - 3):
            i2, s2 = _bucket("c:" + t[n : n + 4])
            vec[i2] += s2 * 0.5
    for a, b in zip(toks, toks[1:]):
        i, s = _bucket(f"b:{a}_{b}")
        vec[i] += s * 0.75
    norm = math.sqrt(sum(v * v for v in vec))
    return [v / norm for v in vec] if norm else vec


async def openai_embed(texts: list[str]) -> list[list[float]]:
    s = get_settings()
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            "https://api.openai.com/v1/embeddings",
            headers={"Authorization": f"Bearer {s.openai_api_key}"},
            json={"model": s.openai_embedding_model, "input": texts},
        )
    r.raise_for_status()
    return [d["embedding"] for d in r.json()["data"]]


async def embed(texts: list[str]) -> tuple[list[list[float]], str]:
    """Return ``(vectors, model_name)``."""
    s = get_settings()
    if s.embedding_provider == "openai" and s.openai_api_key:
        try:
            return await openai_embed(texts), s.openai_embedding_model
        except Exception:
            pass  # fall through to the lexical fallback rather than failing a task
    return [hash_embed(t) for t in texts], f"hash-{DIM}"


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def embedding_backend() -> dict:
    s = get_settings()
    semantic = s.embedding_provider == "openai" and bool(s.openai_api_key)
    return {
        "provider": "openai" if semantic else "hash",
        "model": s.openai_embedding_model if semantic else f"hash-{DIM}",
        "dimensions": DIM,
        "semantic": semantic,
        "note": (
            "Real semantic embeddings."
            if semantic
            else "Lexical feature-hashing fallback: matches wording, not meaning. "
            "Set OPENAI_API_KEY and EMBEDDING_PROVIDER=openai for semantic recall."
        ),
    }
