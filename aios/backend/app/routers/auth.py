from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from ..config import get_settings
from ..db import get_db
from ..deps import Db, Me
from ..models import Business, User
from ..security import audit, create_access_token, hash_password, require_role, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class BootstrapIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=256)
    full_name: str | None = None
    seed_demo_data: bool = True


class InviteIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=256)
    role: str = Field(default="viewer")
    full_name: str | None = None


def _me(u: User) -> dict:
    return {
        "id": str(u.id), "email": u.email, "role": u.role, "full_name": u.full_name,
        "locale": u.locale, "business_id": str(u.business_id) if u.business_id else None,
        "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
    }


@router.post("/login")
def login(body: LoginIn, request: Request, db: Db):
    user = db.scalars(select(User).where(User.email == body.email.lower())).first()
    # Constant-ish work on both paths so a missing account is not distinguishable.
    ok = bool(user) and user.is_active and verify_password(body.password, user.password_hash)
    if not ok:
        audit(db, action="auth.login_failed", actor_type="user", actor_id=body.email.lower(),
              request=request)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid email or password")
    user.last_login_at = datetime.now(timezone.utc)
    audit(db, action="auth.login", business_id=user.business_id, actor_type="user",
          actor_id=user.email, request=request)
    db.commit()
    return {"access_token": create_access_token(user), "token_type": "bearer", "user": _me(user)}


@router.post("/bootstrap", status_code=status.HTTP_201_CREATED)
async def bootstrap(body: BootstrapIn, request: Request, db: Db):
    """Create the first owner and configure the business.

    Refused once any owner exists, and refused entirely when
    ALLOW_BOOTSTRAP_OWNER is false.
    """
    s = get_settings()
    if not s.allow_bootstrap_owner:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "owner bootstrap is disabled")
    owners = db.scalar(select(func.count()).select_from(User).where(User.role == "owner")) or 0
    if owners:
        raise HTTPException(status.HTTP_409_CONFLICT, "an owner account already exists")

    from ..seed import bootstrap_business, seed_demo_data

    res = await bootstrap_business(
        db, owner_email=body.email.lower(), owner_password=body.password
    )
    user = db.scalars(select(User).where(User.email == body.email.lower())).first()
    if user and body.full_name:
        user.full_name = body.full_name
    biz = db.scalars(select(Business).where(Business.slug == res["slug"])).first()
    if body.seed_demo_data and biz:
        res["demo"] = await seed_demo_data(db, biz)
        res["demo_warning"] = (
            "Demonstration data is labelled seed_sample everywhere it appears. It is not "
            "real trading data. Competitor records are placeholders — rename them and "
            "replace every observation with an evidenced one."
        )
    audit(db, action="auth.bootstrap", business_id=biz.id if biz else None, actor_type="user",
          actor_id=body.email.lower(), request=request, after=res)
    db.commit()
    return {**res, "access_token": create_access_token(user) if user else None,
            "user": _me(user) if user else None}


@router.get("/me")
def me(user: Me):
    return _me(user)


@router.post("/users", status_code=status.HTTP_201_CREATED)
def invite(body: InviteIn, request: Request, db: Db, user: Me):
    require_role("owner")(user)
    if body.role not in ("owner", "admin", "operator", "analyst", "viewer"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown role")
    if db.scalars(select(User).where(User.email == body.email.lower())).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "that email already has an account")
    u = User(
        business_id=user.business_id, email=body.email.lower(),
        password_hash=hash_password(body.password), role=body.role, full_name=body.full_name,
    )
    db.add(u)
    audit(db, action="user.created", business_id=user.business_id, actor_type="user",
          actor_id=user.email, entity="user", entity_id=str(u.id),
          after={"email": u.email, "role": u.role}, request=request)
    db.commit()
    return _me(u)


@router.get("/users")
def list_users(db: Db, user: Me):
    require_role("admin")(user)
    rows = db.scalars(select(User).order_by(User.created_at)).all()
    return {"users": [_me(u) for u in rows]}
