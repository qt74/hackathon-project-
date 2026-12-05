"""Memory and retrieval.

These tests pin the two promises the rest of the system leans on: a document
written to memory comes back with its citation intact, and retrieval is
hybrid (a lexical hit alone is enough, so the system still works without an
embedding provider).
"""
from __future__ import annotations

import asyncio

from app.memory import embeddings, store


def _write(db, business, **kw):
    kw.setdefault("kind", "note")
    kw.setdefault("title", "Untitled")
    kw.setdefault("body", "body")
    return asyncio.run(store.write_doc(db, business_id=business.id, **kw))


def _search(db, business, query, **kw):
    return asyncio.run(store.search(db, business_id=business.id, query=query, **kw))


# --- chunking ---------------------------------------------------------------

def test_chunking_covers_the_whole_text_and_terminates():
    body = "\n\n".join(f"Paragraph {i} about strollers in Doha." for i in range(60))
    chunks = store.chunk_text(body)
    assert chunks, "a non-empty body must produce at least one chunk"
    assert all(c.strip() for c in chunks)
    # Nothing is silently dropped.
    joined = " ".join(chunks)
    assert "Paragraph 0" in joined and "Paragraph 59" in joined


def test_chunking_handles_one_unbroken_wall_of_text():
    chunks = store.chunk_text("x" * 20000)
    assert 1 <= len(chunks) <= 64
    assert sum(len(c) for c in chunks) >= 20000 - len(chunks)


# --- round trip -------------------------------------------------------------

def test_doc_round_trips_with_its_citation(clean_db, business):
    doc = _write(
        clean_db,
        business,
        kind="brand",
        title="Brand voice",
        body="Elegant Baby speaks warmly and never shouts. Arabic and English carry equal weight.",
        source="owner",
        source_url="https://example.invalid/brand",
        confidence=0.9,
        data_quality="actual",
        tags=["brand", "voice"],
    )
    hits = _search(clean_db, business, "brand voice Arabic")
    assert hits, "a freshly written doc must be retrievable"
    top = hits[0]
    assert top["doc_id"] == str(doc.id)
    # Every field a citation needs is present.
    assert top["title"] == "Brand voice"
    assert top["source"] == "owner"
    assert top["source_url"] == "https://example.invalid/brand"
    assert top["confidence"] == 0.9
    assert top["data_quality"] == "actual"
    assert top["updated_at"]
    assert 0.0 < top["score"] <= 1.0


def test_replace_existing_title_does_not_leave_a_stale_copy(clean_db, business):
    _write(clean_db, business, kind="policy", title="Returns", body="Old policy: 7 days.")
    _write(
        clean_db,
        business,
        kind="policy",
        title="Returns",
        body="New policy: 14 days.",
        replace_existing_title=True,
    )
    hits = _search(clean_db, business, "returns policy days")
    bodies = " ".join(h["text"] for h in hits)
    assert "14 days" in bodies
    assert "7 days" not in bodies


# --- retrieval behaviour ----------------------------------------------------

def test_lexical_match_alone_retrieves(clean_db, business):
    """The offline embedding is a fallback, so lexical must carry a search."""
    _write(clean_db, business, kind="note", title="Supplier", body="Munchkin bottles land in Doha port.")
    _write(clean_db, business, kind="note", title="Unrelated", body="Payroll runs on the 28th.")
    hits = _search(clean_db, business, "Munchkin bottles")
    assert hits[0]["title"] == "Supplier"
    assert hits[0]["lexical_score"] > 0


def test_kind_filter_excludes_other_kinds(clean_db, business):
    _write(clean_db, business, kind="finance", title="Margin", body="Gross margin is thin on prams.")
    _write(clean_db, business, kind="note", title="Margin chat", body="Gross margin is thin on prams.")
    hits = _search(clean_db, business, "gross margin prams", kinds=["finance"])
    assert hits and all(h["kind"] == "finance" for h in hits)


def test_restricted_docs_are_not_returned_to_internal_readers(clean_db, business):
    _write(
        clean_db,
        business,
        kind="finance",
        title="Owner only",
        body="Secret acquisition talks with a distributor.",
        access_level="restricted",
    )
    assert _search(clean_db, business, "acquisition talks distributor") == []
    # ...but an explicit owner-level read finds it.
    hits = _search(
        clean_db, business, "acquisition talks distributor",
        access_levels=("public", "internal", "restricted"),
    )
    assert hits and hits[0]["title"] == "Owner only"


def test_results_are_diversified_across_documents(clean_db, business):
    long_body = "\n\n".join(["Doha stroller demand is rising."] * 40)
    _write(clean_db, business, kind="note", title="Doc A", body=long_body)
    _write(clean_db, business, kind="note", title="Doc B", body=long_body)
    hits = _search(clean_db, business, "Doha stroller demand", limit=8)
    per_doc = {}
    for h in hits:
        per_doc[h["doc_id"]] = per_doc.get(h["doc_id"], 0) + 1
    assert per_doc and max(per_doc.values()) <= 2


def test_search_for_nothing_in_particular_returns_nothing(clean_db, business):
    """Bootstrap writes the policy doc, so memory is never literally empty.

    A query that shares no vocabulary with anything stored must still come
    back empty rather than return the nearest unrelated document.
    """
    assert _search(clean_db, business, "zzzqqq xylophone submarine") == []


def test_stats_counts_documents_by_kind_and_quality(clean_db, business):
    before = store.stats(clean_db, business.id)["documents"]
    _write(clean_db, business, kind="finance", title="E", body="An estimate.", data_quality="estimate")
    st = store.stats(clean_db, business.id)
    assert st["documents"] == before + 1
    assert st["by_kind"].get("finance", 0) >= 1
    assert st["by_data_quality"].get("estimate", 0) >= 1


# --- embeddings -------------------------------------------------------------

def test_offline_embeddings_are_deterministic_and_unit_length():
    vecs, meta = asyncio.run(embeddings.embed(["عربات أطفال في الدوحة", "strollers in Doha"]))
    again, _ = asyncio.run(embeddings.embed(["عربات أطفال في الدوحة"]))
    assert len(vecs) == 2
    assert vecs[0] == again[0], "the fallback embedding must be deterministic"
    norm = sum(x * x for x in vecs[0]) ** 0.5
    assert abs(norm - 1.0) < 1e-6
    assert embeddings.cosine(vecs[0], vecs[0]) > 0.99


def test_arabic_normalisation_brings_spellings_together():
    a, _ = asyncio.run(embeddings.embed(["عربة أطفال"]))
    b, _ = asyncio.run(embeddings.embed(["عربه اطفال"]))
    assert embeddings.cosine(a[0], b[0]) > 0.5, "alef/ta-marbuta variants must not be strangers"
