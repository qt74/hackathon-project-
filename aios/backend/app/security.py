"""Authentication, password hashing and role-based access control.

Password hashing uses PBKDF2-HMAC-SHA256 from the standard library
(600k iterations, per-password 16-byte salt) rather than an external
bcrypt/argon2 wheel, so the deployment has one less binary dependency.
Hashes are stored in a self-describing format and the verifier is
constant-time.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import AuditLog, User

PBKDF2_ROUNDS = 600_000
_bearer = HTTPBearer(auto_error=False)

# role -> set of roles it covers (owner covers everything)
ROLE_ORDER = ["viewer", "analyst", "operator", "admin", "owner"]


def hash_password(password: str) -> str:
    if len(password) < 10:
        raise ValueError("password must be at least 10 characters")
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ROUNDS)
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ROUNDS,
        base64.b64encode(salt).decode(),
        base64.b64encode(dk).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, rounds, salt_b64, hash_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), base64.b64decode(salt_b64), int(rounds)
        )
        return hmac.compare_digest(dk, base64.b64decode(hash_b64))
    except Exception:
        return False


def create_access_token(user: User) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
        "biz": str(user.business_id) if user.business_id else None,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=s.access_token_ttl_minutes)).timestamp()),
        "jti": secrets.token_hex(8),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm=s.jwt_algorithm)


def decode_token(token: str) -> dict:
    s = get_settings()
    try:
        return jwt.decode(token, s.jwt_secret, algorithms=[s.jwt_algorithm])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")


def current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "authentication required")
    data = decode_token(creds.credentials)
    user = db.get(User, data["sub"])
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "user not found or disabled")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(minimum: str):
    """Dependency factory: refuse anyone below ``minimum`` in ROLE_ORDER."""
    floor = ROLE_ORDER.index(minimum)

    def _dep(user: CurrentUser) -> User:
        try:
            level = ROLE_ORDER.index(user.role)
        except ValueError:
            level = -1
        if level < floor:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, f"role '{minimum}' or higher required"
            )
        return user

    return _dep


RequireOwner = Annotated[User, Depends(require_role("owner"))]
RequireAdmin = Annotated[User, Depends(require_role("admin"))]
RequireOperator = Annotated[User, Depends(require_role("operator"))]
RequireAnalyst = Annotated[User, Depends(require_role("analyst"))]


def audit(
    db: Session,
    *,
    action: str,
    business_id=None,
    actor_type: str = "system",
    actor_id: str | None = None,
    entity: str | None = None,
    entity_id: str | None = None,
    before: dict | None = None,
    after: dict | None = None,
    request: Request | None = None,
) -> AuditLog:
    row = AuditLog(
        business_id=business_id,
        actor_type=actor_type,
        actor_id=actor_id,
        action=action,
        entity=entity,
        entity_id=str(entity_id) if entity_id else None,
        before=before,
        after=after,
        ip=(request.client.host if request and request.client else None),
        user_agent=(request.headers.get("user-agent", "")[:300] if request else None),
    )
    db.add(row)
    return row
