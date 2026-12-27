from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy.orm import Session
from .auth import Input, Scope, allow, identity, staff
from .lists import page
from .store import (
    audit,
    connection,
    context,
    create_once,
    fail,
    fresh,
    insert,
    key_for,
    lock,
    many,
    one,
    record,
    revision,
    update,
)

root = APIRouter()
router = APIRouter(prefix="/workspaces/{workspace_id}")
Role = Literal["owner", "operator", "reviewer"]


class Workspace(Input):
    name: str = Field(min_length=2, max_length=100)
    slug: str = Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=64)


class Member(Input):
    user_id: UUID
    role: Role


class MemberEdit(Input):
    role: Role
    active: bool


class Settings(Input):
    timezone: str = Field(max_length=64)
    target_days: int = Field(ge=1, le=365)


@root.get("/workspaces")
def accessible(user=Depends(identity), db: Session = Depends(connection)):
    return {
        "items": many(
            db,
            "SELECT w.*,m.role FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.user_id=:u AND m.active ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'operator' THEN 1 ELSE 2 END,w.name,w.id",
            u=user["id"],
        ),
        "portals": many(
            db,
            "SELECT w.slug,w.name FROM customers c JOIN workspaces w ON w.id=c.workspace_id WHERE c.user_id=:u ORDER BY w.name",
            u=user["id"],
        ),
    }


@root.post("/workspaces", status_code=201)
def create_workspace(body: Workspace, req: Request, user=Depends(identity), db: Session = Depends(connection)):
    if not user["staff_enabled"]:
        fail(403, "Staff provisioning is required.")
    key_for(req)
    lock(db, user["id"])
    # Deterministic workspace ID allows safe retries of first-workspace creation.
    from uuid import uuid5

    wid = uuid5(user["id"], str(key_for(req)))
    context(db, "workspace", wid)
    s = Scope(db, wid, user, req, "owner")

    def save():
        row = insert(db, "workspaces", id=wid, **body.model_dump())
        insert(db, "memberships", workspace_id=wid, user_id=user["id"], role="owner")
        audit(s, "workspace.created", "workspaces", wid)
        return row

    return create_once(s, body, save)


@router.get("/members")
def members(s=Depends(staff)):
    return page(
        s,
        "SELECT m.id,m.user_id,m.created_at,m.revision,m.active,m.role,u.display_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=:w",
    )


@router.post("/members", status_code=201)
def add_member(body: Member, s=Depends(staff)):
    allow(s, "owner")
    fresh(s)

    def save():
        if not one(s.db, "SELECT id FROM users WHERE id=:id AND staff_enabled", id=body.user_id):
            fail(422, "Choose a verified staff user ID.")
        row = insert(s.db, "memberships", workspace_id=s.w, **body.model_dump())
        audit(s, "member.added", "memberships", row["id"], row["role"])
        return row

    return create_once(s, body, save)


@router.patch("/members/{rid}")
def member_edit(rid: UUID, body: MemberEdit, s=Depends(staff)):
    allow(s, "owner")
    fresh(s)
    row = record(s.db, "memberships", s.w, rid)
    revision(s.req, row)
    if row["active"] and row["role"] == "owner" and (not body.active or body.role != "owner"):
        if not one(
            s.db,
            "SELECT id FROM memberships WHERE workspace_id=:w AND role='owner' AND active AND id<>:id",
            w=s.w,
            id=rid,
        ):
            fail(409, "Keep at least one active owner.")
    result = update(s.db, "memberships", row, **body.model_dump())
    audit(s, "member.updated", "memberships", rid, body.role if body.active else "inactive")
    return result


@router.patch("/settings")
def settings(body: Settings, s=Depends(staff)):
    allow(s, "owner")
    row = one(s.db, "SELECT * FROM workspaces WHERE id=:id", id=s.w)
    revision(s.req, row)
    try:
        ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        fail(422, "Choose a recognized IANA timezone.")
    result = one(
        s.db,
        "UPDATE workspaces SET timezone=:timezone,target_days=:target_days,updated_at=now(),revision=revision+1 WHERE id=:id RETURNING *",
        id=s.w,
        **body.model_dump(),
    )
    audit(s, "settings.updated", "workspaces", s.w)
    return result


OPEN = "status NOT IN ('completed','declined','withdrawn')"


def summary(s):
    return one(
        s.db,
        f"""SELECT
      (SELECT count(*) FROM requests WHERE workspace_id=:w AND {OPEN}) AS open_requests,
      (SELECT count(*) FROM findings WHERE workspace_id=:w AND status='open') AS unresolved_findings,
      (SELECT count(*) FROM incidents WHERE workspace_id=:w AND status<>'closed') AS active_incidents""",
        w=s.w,
    )


@router.get("/overview")
def overview(s=Depends(staff)):
    return dict(
        **summary(s),
        requests=many(
            s.db,
            f"SELECT id,reference,kind,status,target_at FROM requests WHERE workspace_id=:w AND {OPEN} ORDER BY target_at,id LIMIT 5",
            w=s.w,
        ),
        activity=many(
            s.db,
            "SELECT id,action,resource_type,resource_id,occurred_at FROM audit_events WHERE workspace_id=:w ORDER BY occurred_at DESC,id DESC LIMIT 6",
            w=s.w,
        ),
        is_empty=not one(
            s.db,
            "SELECT id FROM audit_events WHERE workspace_id=:w AND action<>'workspace.created' LIMIT 1",
            w=s.w,
        ),
    )


@router.get("/audit")
def activity(s=Depends(staff)):
    allow(s, "owner", "reviewer")
    return page(
        s,
        "SELECT a.*,u.display_name AS actor FROM audit_events a JOIN users u ON u.id=a.actor_id WHERE a.workspace_id=:w",
        order="occurred_at",
        filters={
            "actor": "actor_id::text=:actor",
            "action": "action=:action",
            "record": "resource_id::text=:record",
            "from": "occurred_at>=CAST(:from AS date)",
            "to": "occurred_at<CAST(:to AS date)+interval '1 day'",
        },
    )


class Binding(Input):
    user_id: UUID
    verified_identity_and_authority: Literal[True]


@router.get("/customers/unbound")
def unbound(s=Depends(staff)):
    allow(s, "owner")
    return page(
        s,
        "SELECT id,reference,review_required,revision,created_at FROM customers WHERE workspace_id=:w AND user_id IS NULL",
    )


@router.patch("/customers/{rid}/binding")
def bind_customer(rid: UUID, body: Binding, s=Depends(staff)):
    allow(s, "owner")
    fresh(s)
    row = record(s.db, "customers", s.w, rid)
    revision(s.req, row)
    if row["user_id"] or not one(s.db, "SELECT id FROM users WHERE id=:id", id=body.user_id):
        fail(409, "Choose an unbound customer and an existing verified user.")
    result = update(s.db, "customers", row, user_id=body.user_id)
    audit(s, "customer.bound", "customers", rid)
    return {"reference": result["reference"], "revision": result["revision"]}
