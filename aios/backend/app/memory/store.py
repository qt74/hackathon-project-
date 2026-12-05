"""Business memory: write, chunk, embed, retrieve.

Retrieval is hybrid — a BM25-style lexical score blended with vector cosine —
because the offline embedding backend is lexical, and because business memory
is full of exact tokens (SKUs, metric keys, competitor names) that pure vector
search handles badly.

Every retrieved chunk carries its source, URL, timestamp, confidence,
data-quality label and access level, so an agent can cite it and the owner can
check it.
"""
from __future__ import annotations

import math
import uuid
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import MemoryChunk, MemoryDoc
from .embeddings import cosine, embed, tokenize

CHUNK_TARGET_CHARS = 1100
CHUNK_OVERLAP_CHARS = 150

KINDS = [
    "brand", "product", "objective", "feedback", "campaign", "sales",
    "competitor", "finance", "strategy", "conversation", "task", "result",
    "policy", "supplier",
]


def chunk_text(text: str) -> list[str]:
    """Paragraph-aware chunking with a small overlap."""
    text = (text or "").strip()
    if not text:
        return []
    paras = [p.strip() for p in text.split("\n\n") if p.strip()]
    chunks: list[str] = []
    cur = ""
    for p in paras:
        if len(cur) + len(p) + 2 <= CHUNK_TARGET_CHARS:
            cur = f"{cur}\n\n{p}" if cur else p
            continue
        if cur:
            chunks.append(cur)
            tail = cur[-CHUNK_OVERLAP_CHARS:]
            cur = f"{tail}\n\n{p}" if len(p) < CHUNK_TARGET_CHARS else p
        else:
            # A single oversized paragraph: hard-split it.
            for i in range(0, len(p), CHUNK_TARGET_CHARS):
                chunks.append(p[i : i + CHUNK_TARGET_CHARS])
            cur = ""
    if cur:
        chunks.append(cur)
    # Guarantee the size bound even when a single paragraph was oversized.
    bounded: list[str] = []
    for c in chunks:
        if len(c) <= CHUNK_TARGET_CHARS:
            bounded.append(c)
        else:
            for i in range(0, len(c), CHUNK_TARGET_CHARS):
                piece = c[i : i + CHUNK_TARGET_CHARS]
                if piece.strip():
                    bounded.append(piece)
    return bounded


async def write_doc(
    db: Session,
    *,
    business_id: uuid.UUID,
    kind: str,
    title: str,
    body: str,
    source: str = "owner",
    source_url: str | None = None,
    confidence: float = 1.0,
    data_quality: str = "actual",
    access_level: str = "internal",
    locale: str = "en",
    tags: list[str] | None = None,
    meta: dict | None = None,
    replace_existing_title: bool = False,
) -> MemoryDoc:
    if replace_existing_title:
        old = db.scalars(
            select(MemoryDoc).where(
                MemoryDoc.business_id == business_id,
                MemoryDoc.kind == kind,
                MemoryDoc.title == title,
            )
        ).all()
        for o in old:
            db.delete(o)
        db.flush()

    doc = MemoryDoc(
        business_id=business_id,
        kind=kind,
        title=title,
        body=body,
        locale=locale,
        source=source,
        source_url=source_url,
        confidence=confidence,
        data_quality=data_quality,
        access_level=access_level,
        tags=tags or [],
        meta=meta or {},
    )
    db.add(doc)
    db.flush()

    pieces = chunk_text(body)
    if pieces:
        vectors, model = await embed([f"{title}\n\n{p}" for p in pieces])
        for i, (p, v) in enumerate(zip(pieces, vectors)):
            db.add(
                MemoryChunk(
                    business_id=business_id,
                    doc_id=doc.id,
                    ord=i,
                    text=p,
                    tokens=len(tokenize(p)),
                    embedding_model=model,
                    embedding=v,
                )
            )
    db.flush()
    return doc


def _bm25_scores(query_tokens: list[str], corpus: list[list[str]], k1=1.4, b=0.72) -> list[float]:
    n = len(corpus)
    if n == 0:
        return []
    dls = [len(c) for c in corpus]
    avgdl = sum(dls) / n or 1.0
    df = Counter()
    sets = [set(c) for c in corpus]
    for s in sets:
        for t in s:
            df[t] += 1
    scores = [0.0] * n
    qset = Counter(query_tokens)
    for t, qf in qset.items():
        if t not in df:
            continue
        idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
        for i, c in enumerate(corpus):
            f = c.count(t)
            if not f:
                continue
            scores[i] += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dls[i] / avgdl)) * min(qf, 3)
    return scores


async def search(
    db: Session,
    *,
    business_id: uuid.UUID,
    query: str,
    kinds: list[str] | None = None,
    limit: int = 8,
    min_score: float = 0.02,
    access_levels: tuple[str, ...] = ("public", "internal"),
    lexical_weight: float = 0.6,
) -> list[dict]:
    """Hybrid retrieval. Returns citation-ready dicts."""
    stmt = select(MemoryChunk, MemoryDoc).join(MemoryDoc, MemoryChunk.doc_id == MemoryDoc.id).where(
        MemoryChunk.business_id == business_id,
        MemoryDoc.access_level.in_(access_levels),
    )
    if kinds:
        stmt = stmt.where(MemoryDoc.kind.in_(kinds))
    rows = db.execute(stmt).all()
    if not rows:
        return []

    now = datetime.now(timezone.utc)
    qtokens = tokenize(query)
    corpus = [tokenize(f"{d.title} {c.text}") for c, d in rows]
    lex = _bm25_scores(qtokens, corpus)
    lex_max = max(lex) if lex and max(lex) > 0 else 1.0

    qvecs, _ = await embed([query])
    qv = qvecs[0]

    scored: list[tuple[float, MemoryChunk, MemoryDoc, float, float]] = []
    for i, (c, d) in enumerate(rows):
        if d.valid_until and d.valid_until < now:
            continue
        lscore = lex[i] / lex_max
        vscore = cosine(qv, c.embedding or [])
        blended = lexical_weight * lscore + (1 - lexical_weight) * max(0.0, vscore)
        blended *= 0.6 + 0.4 * float(d.confidence or 1.0)
        scored.append((blended, c, d, lscore, vscore))

    scored.sort(key=lambda r: r[0], reverse=True)
    out: list[dict] = []
    seen_docs: Counter = Counter()
    for blended, c, d, lscore, vscore in scored:
        if blended < min_score:
            break
        if seen_docs[d.id] >= 2:  # diversify: at most 2 chunks per document
            continue
        seen_docs[d.id] += 1
        out.append(
            {
                "doc_id": str(d.id),
                "chunk_id": str(c.id),
                "kind": d.kind,
                "title": d.title,
                "text": c.text,
                "locale": d.locale,
                "source": d.source,
                "source_url": d.source_url,
                "confidence": float(d.confidence or 1.0),
                "data_quality": d.data_quality,
                "access_level": d.access_level,
                "tags": d.tags,
                "updated_at": d.updated_at.isoformat() if d.updated_at else None,
                "score": round(blended, 4),
                "lexical_score": round(lscore, 4),
                "vector_score": round(vscore, 4),
            }
        )
        if len(out) >= limit:
            break
    return out


def stats(db: Session, business_id: uuid.UUID) -> dict:
    docs = db.scalars(select(MemoryDoc).where(MemoryDoc.business_id == business_id)).all()
    chunks = db.scalars(select(MemoryChunk).where(MemoryChunk.business_id == business_id)).all()
    by_kind: Counter = Counter(d.kind for d in docs)
    by_quality: Counter = Counter(d.data_quality for d in docs)
    return {
        "documents": len(docs),
        "chunks": len(chunks),
        "by_kind": dict(sorted(by_kind.items())),
        "by_data_quality": dict(sorted(by_quality.items())),
        "models": sorted({c.embedding_model for c in chunks}),
    }
