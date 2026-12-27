from functools import lru_cache
import hashlib
import json
import os
from datetime import datetime, timezone
from uuid import UUID, uuid4

from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session


@lru_cache
def get_engine():
    url = os.environ["DATABASE_URL"]
    if not url.startswith("postgresql+psycopg://"):
        raise RuntimeError("A PostgreSQL psycopg connection is required.")
    return create_engine(url, pool_pre_ping=True)


cipher = Fernet(os.environ["FIELD_KEY"])


def protect(value):
    return cipher.encrypt(value.encode()).decode() if value else None


def reveal(value):
    return cipher.decrypt(value.encode()).decode() if value else None


def fail(status, message):
    raise HTTPException(status, message)


def one(db, sql, **params):
    result = db.execute(text(sql), params).mappings().first()
    return dict(result) if result else None


def many(db, sql, **params):
    return [dict(r) for r in db.execute(text(sql), params).mappings()]


def run(db, sql, **params):
    db.execute(text(sql), params)


def connection():
    with Session(get_engine()) as db, db.begin():
        role = one(
            db, "SELECT current_user AS name,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user"
        )
        if role["name"] != "shield_app" or role["rolsuper"] or role["rolbypassrls"]:
            raise RuntimeError("The API requires the restricted application role.")
        yield db


def context(db, name, value):
    one(db, "SELECT set_config(:name,:value,true)", name="shield." + name, value=str(value))


def lock(db, key):
    one(db, "SELECT pg_advisory_xact_lock(hashtextextended(:key,0))", key=str(key))


def insert(db, table, **values):
    fields = ", ".join(values)
    binds = ", ".join(":" + k for k in values)
    return one(db, f"INSERT INTO {table} ({fields}) VALUES ({binds}) RETURNING *", **values)


def record(db, table, wid, rid):
    row = one(db, f"SELECT * FROM {table} WHERE workspace_id=:w AND id=:id", w=wid, id=rid)
    if row is None:
        fail(404, "Record not found.")
    return row


def update(db, table, row, **values):
    fields = ", ".join(k + "=:" + k for k in values)
    result = one(
        db,
        f"UPDATE {table} SET {fields}, revision=revision+1,updated_at=now() WHERE id=:id AND workspace_id=:w AND revision=:rev RETURNING *",
        **values,
        id=row["id"],
        w=row["workspace_id"],
        rev=row["revision"],
    )
    if not result:
        fail(412, "This record changed. Reload and review the latest version.")
    return result


def revision(req, row):
    if req.headers.get("if-match", "").strip('"') != str(row["revision"]):
        fail(412, "This record changed. Reload and review the latest version.")


def audit(s, action, table, rid, change=None):
    insert(
        s.db,
        "audit_events",
        workspace_id=s.w,
        actor_id=s.user["id"],
        action=action,
        resource_type=table,
        resource_id=rid,
        request_id=s.req.state.request_id,
        change=change,
    )


def new_ref(prefix):
    return prefix + "-" + uuid4().hex[:12].upper()


def assignee(s, rid):
    if rid:
        member = record(s.db, "memberships", s.w, rid)
        if not member["active"] or member["role"] not in ("operator", "owner"):
            fail(422, "Choose an active operator or owner.")


def instant():
    return datetime.now(timezone.utc)


def fresh(s):
    if (instant() - s.user["verified_at"]).total_seconds() > 900:
        fail(403, "Sign in again to verify this sensitive action.")


def key_for(req):
    try:
        return UUID(req.headers.get("idempotency-key", ""))
    except ValueError:
        fail(422, "A valid Idempotency-Key is required.")


def create_once(s, payload, callback):
    key = key_for(s.req)
    op = s.req.url.path
    fingerprint = hashlib.sha256(json.dumps(jsonable_encoder(payload), sort_keys=True).encode()).hexdigest()
    lock(s.db, s.w)
    args = dict(w=s.w, u=s.user["id"], op=op, k=key)
    run(s.db, "DELETE FROM idempotency_keys WHERE workspace_id=:w AND expiry<=now()", w=s.w)
    cached = one(
        s.db,
        "SELECT fingerprint,result FROM idempotency_keys WHERE workspace_id=:w AND actor_id=:u AND operation=:op AND key=:k",
        **args,
    )
    if cached:
        if cached["fingerprint"] != fingerprint:
            fail(409, "This key was used for a different request.")
        return json.loads(reveal(cached["result"]["sealed"]))
    result = jsonable_encoder(callback())
    run(
        s.db,
        "INSERT INTO idempotency_keys(workspace_id,actor_id,operation,key,fingerprint,result,expiry) VALUES(:w,:u,:op,:k,:fp,CAST(:result AS jsonb),now()+interval '24 hours')",
        **args,
        fp=fingerprint,
        result=json.dumps({"sealed": protect(json.dumps(result))}),
    )
    return result
