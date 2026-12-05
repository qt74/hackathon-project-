"""Shared FastAPI dependencies."""
from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Business, User
from .security import current_user


def current_business(
    user: Annotated[User, Depends(current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Business:
    """The caller's business. Every data route is scoped through this, which is
    what keeps the multi-tenant boundary from depending on each handler."""
    if user.business_id:
        biz = db.get(Business, user.business_id)
        if biz is not None:
            return biz
    biz = db.scalars(select(Business).order_by(Business.created_at)).first()
    if biz is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "no business configured; run bootstrap")
    return biz


Db = Annotated[Session, Depends(get_db)]
Biz = Annotated[Business, Depends(current_business)]
Me = Annotated[User, Depends(current_user)]
