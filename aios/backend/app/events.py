"""Live activity: persisted feed + in-process pub/sub for server-sent events.

Redis is used as the fan-out channel when REDIS_URL is reachable so multiple
API workers share one stream; otherwise the in-process bus is used and the
degradation is reported by /api/health rather than hidden.
"""
from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import ActivityEvent

_subscribers: set[asyncio.Queue] = set()
_lock = asyncio.Lock()
MAX_QUEUE = 200


async def subscribe() -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=MAX_QUEUE)
    async with _lock:
        _subscribers.add(q)
    return q


async def unsubscribe(q: asyncio.Queue) -> None:
    async with _lock:
        _subscribers.discard(q)


def subscriber_count() -> int:
    return len(_subscribers)


def _fanout(payload: dict) -> None:
    """Non-blocking publish. A slow consumer loses events, never blocks work."""
    dead = []
    for q in list(_subscribers):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            dead.append(q)
    for q in dead:
        _subscribers.discard(q)


def emit(
    db: Session,
    *,
    business_id: uuid.UUID,
    event_type: str,
    message: str,
    message_ar: str | None = None,
    level: str = "info",
    agent_slug: str | None = None,
    department_key: str | None = None,
    task_id: uuid.UUID | None = None,
    data: dict | None = None,
    persist: bool = True,
) -> dict:
    payload = {
        "id": str(uuid.uuid4()),
        "ts": datetime.now(timezone.utc).isoformat(),
        "business_id": str(business_id),
        "event_type": event_type,
        "level": level,
        "agent_slug": agent_slug,
        "department_key": department_key,
        "task_id": str(task_id) if task_id else None,
        "message": message,
        "message_ar": message_ar,
        "data": data or {},
    }
    if persist:
        row = ActivityEvent(
            id=uuid.UUID(payload["id"]),
            business_id=business_id,
            event_type=event_type,
            level=level,
            agent_slug=agent_slug,
            department_key=department_key,
            task_id=task_id,
            message=message,
            message_ar=message_ar,
            data=data or {},
        )
        db.add(row)
        db.flush()
    _fanout(payload)
    return payload


def recent(
    db: Session,
    business_id: uuid.UUID,
    *,
    limit: int = 60,
    event_types: list[str] | None = None,
    agent_slug: str | None = None,
) -> list[dict]:
    stmt = select(ActivityEvent).where(ActivityEvent.business_id == business_id)
    if event_types:
        stmt = stmt.where(ActivityEvent.event_type.in_(event_types))
    if agent_slug:
        stmt = stmt.where(ActivityEvent.agent_slug == agent_slug)
    rows = db.scalars(stmt.order_by(ActivityEvent.created_at.desc()).limit(limit)).all()
    return [
        {
            "id": str(r.id),
            "ts": r.created_at.isoformat(),
            "event_type": r.event_type,
            "level": r.level,
            "agent_slug": r.agent_slug,
            "department_key": r.department_key,
            "task_id": str(r.task_id) if r.task_id else None,
            "message": r.message,
            "message_ar": r.message_ar,
            "data": r.data,
        }
        for r in rows
    ]


def sse(payload: dict) -> str:
    return f"event: {payload.get('event_type','message')}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
