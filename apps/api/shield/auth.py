import hashlib
import os
import secrets
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlparse
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from .store import connection, context, fail, insert, instant, lock, one, run

router = APIRouter()
demo = os.getenv("DEMO_MODE", "false").lower() == "true"
origin = os.environ["PUBLIC_ORIGIN"].rstrip("/")
production = os.getenv("APP_ENV", "production") != "development"
if demo and (production or urlparse(origin).hostname not in ("localhost", "127.0.0.1", "::1")):
    raise RuntimeError("Demo access requires a loopback development origin.")
if production and not origin.startswith("https://"):
    raise RuntimeError("Production requires an HTTPS public origin.")
issuer = os.getenv("SUPABASE_URL", "").rstrip("/") + "/auth/v1"
if not demo and (not issuer.startswith("https://") or not os.getenv("SUPABASE_ANON_KEY")):
    raise RuntimeError("Configure Supabase for authenticated access.")
if not demo:
    import jwt

    jwks = jwt.PyJWKClient(issuer + "/.well-known/jwks.json")


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Login(Input):
    account: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def identity(req: Request, db: Session = Depends(connection)):
    token = req.cookies.get("shield_session", "")
    user = one(
        db,
        "SELECT u.*,s.verified_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=:h AND s.expires_at>now()",
        h=digest(token),
    )
    if not user:
        fail(401, "Sign in to continue.")
    context(db, "actor", user["id"])
    return user


@router.get("/auth/config")
def config():
    return {"demo": demo}


@router.post("/login")
def login(body: Login, req: Request, response: Response, db: Session = Depends(connection)):
    lifetime = timedelta(hours=8)
    if demo:
        if (
            req.headers.get("origin") != origin
            or req.headers.get("x-shield-ingress-host", req.headers.get("host", "")) != urlparse(origin).netloc
        ):
            fail(403, "Demo login is limited to the local application.")
        user = one(db, "SELECT * FROM users WHERE subject=:s", s="demo:" + body.account)
        if not user or not secrets.compare_digest(body.password.encode(), b"Shield-Demo-2026!"):
            fail(401, "Account or password is incorrect.")
    else:
        try:
            result = httpx.post(
                issuer + "/token?grant_type=password",
                headers={"apikey": os.environ["SUPABASE_ANON_KEY"]},
                json={"email": body.account, "password": body.password},
                timeout=8,
            )
            if result.status_code != 200:
                fail(401, "Account or password is incorrect.")
            token = result.json()["access_token"]
            claims = jwt.decode(
                token,
                jwks.get_signing_key_from_jwt(token).key,
                algorithms=["RS256", "ES256"],
                issuer=issuer,
                audience="authenticated",
                options={"require": ["sub", "exp", "iat", "iss", "aud"]},
            )
            subject = str(UUID(claims["sub"]))
            lifetime = timedelta(seconds=min(28800, claims["exp"] - instant().timestamp()))
        except (httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError):
            fail(401, "Identity could not be verified.")
        lock(db, subject)
        user = one(db, "SELECT * FROM users WHERE subject=:s", s=subject)
        if not user:
            user = insert(db, "users", subject=subject, display_name="Verified user")
    token = secrets.token_urlsafe(40)
    run(
        db,
        "DELETE FROM sessions WHERE expires_at<=now() OR token_hash=:previous",
        previous=digest(req.cookies.get("shield_session", "")),
    )
    insert(db, "sessions", user_id=user["id"], token_hash=digest(token), expires_at=instant() + lifetime)
    response.set_cookie(
        "shield_session",
        token,
        httponly=True,
        secure=production,
        samesite="strict",
        path="/",
        max_age=int(lifetime.total_seconds()),
    )
    return {"display_name": user["display_name"]}


@router.get("/session")
def session(user=Depends(identity)):
    return {k: user[k] for k in ("id", "display_name", "staff_enabled")}


@router.post("/logout")
def logout(req: Request, response: Response, db: Session = Depends(connection)):
    run(db, "DELETE FROM sessions WHERE token_hash=:h", h=digest(req.cookies.get("shield_session", "")))
    response.delete_cookie("shield_session", path="/")
    return {"signed_out": True}


@dataclass
class Scope:
    db: Session
    w: UUID
    user: dict
    req: Request
    role: str
    customer: dict | None = None


def staff(workspace_id: UUID, req: Request, user=Depends(identity), db: Session = Depends(connection)):
    context(db, "workspace", workspace_id)
    if req.method != "GET":
        lock(db, workspace_id)
    row = one(
        db,
        "SELECT role FROM memberships WHERE workspace_id=:w AND user_id=:u AND active",
        w=workspace_id,
        u=user["id"],
    )
    if not row:
        fail(404, "Workspace not found.")
    return Scope(db, workspace_id, user, req, row["role"])


def portal(slug: str, req: Request, user=Depends(identity), db: Session = Depends(connection)):
    ws = one(db, "SELECT id FROM workspaces WHERE slug=:s", s=slug)
    if not ws:
        fail(404, "Workspace not found.")
    context(db, "workspace", ws["id"])
    if req.method != "GET":
        lock(db, ws["id"])
    cust = one(db, "SELECT * FROM customers WHERE workspace_id=:w AND user_id=:u", w=ws["id"], u=user["id"])
    if not cust:
        fail(403, "This account has no verified customer binding here.")
    return Scope(db, ws["id"], user, req, "customer", cust)


def allow(s, *roles):
    if s.role not in roles:
        fail(403, "Your role does not permit this action.")
