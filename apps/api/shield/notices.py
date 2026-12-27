from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends
from pydantic import Field
from sqlalchemy.orm import Session
from .auth import Input, allow, portal, staff
from .lists import page
from .rules import CHECKS, review_text
from .store import (
    assignee,
    audit,
    connection,
    context,
    create_once,
    fail,
    fresh,
    insert,
    instant,
    many,
    new_ref,
    one,
    record,
    revision,
    run,
    update,
)

router = APIRouter(prefix="/workspaces/{workspace_id}")
customer = APIRouter(prefix="/portal/{slug}")


class Purpose(Input):
    key: str = Field(pattern=r"^[a-z][a-z0-9_-]{1,49}$")
    description: str = Field(min_length=4, max_length=300)
    categories: str = Field(min_length=2, max_length=250)


class Notice(Input):
    body: str = Field(min_length=20, max_length=24000)
    contact: str = Field(min_length=3, max_length=250)
    language: str = Field(pattern=r"^[a-z]{2}(-[A-Z]{2})?$")
    purposes: list[Purpose] = Field(min_length=1, max_length=25)


class Outcome(Input):
    outcome: Literal["accepted", "needs_changes"]


class Decision(Input):
    notice_id: UUID
    purpose_id: UUID
    action: Literal["grant", "refuse", "withdraw"]


class FollowUp(Input):
    owner_id: UUID | None = None
    status: Literal["pending", "completed"]
    evidence: str = Field(default="", max_length=150)


def purposes(db, w, nid):
    return many(
        db,
        "SELECT p.id,p.key,p.description,p.categories,np.wording FROM notice_purposes np JOIN purposes p ON p.id=np.purpose_id AND p.workspace_id=np.workspace_id WHERE np.workspace_id=:w AND np.notice_id=:n ORDER BY p.key",
        w=w,
        n=nid,
    )


def save_purposes(s, row, items):
    if len({p.key for p in items}) != len(items):
        fail(422, "Purpose keys must be unique within the notice.")
    run(s.db, "DELETE FROM notice_purposes WHERE workspace_id=:w AND notice_id=:n", w=s.w, n=row["id"])
    for p in items:
        existing = one(s.db, "SELECT * FROM purposes WHERE workspace_id=:w AND key=:k", w=s.w, k=p.key)
        if existing and (
            existing["description"] != p.description
            or existing["categories"] != p.categories
            or existing["retired_at"]
        ):
            fail(409, "Use a new purpose key when its meaning or categories change.")
        purpose = existing or insert(s.db, "purposes", workspace_id=s.w, **p.model_dump())
        insert(
            s.db,
            "notice_purposes",
            workspace_id=s.w,
            notice_id=row["id"],
            purpose_id=purpose["id"],
            wording=p.description,
        )


@router.get("/notices")
def notices(s=Depends(staff)):
    return page(
        s,
        "SELECT id,version,language,state,created_at,published_at,revision FROM notices WHERE workspace_id=:w",
        filters={"state": "state=:state"},
    )


@router.post("/notices", status_code=201)
def draft(body: Notice, s=Depends(staff)):
    allow(s, "owner", "operator")

    def save():
        version = one(s.db, "SELECT coalesce(max(version),0)+1 AS v FROM notices WHERE workspace_id=:w", w=s.w)[
            "v"
        ]
        row = insert(
            s.db, "notices", workspace_id=s.w, version=version, **body.model_dump(exclude={"purposes"})
        )
        save_purposes(s, row, body.purposes)
        audit(s, "notice.drafted", "notices", row["id"])
        return row

    return create_once(s, body, save)


@router.get("/notices/{rid}")
def notice(rid: UUID, s=Depends(staff)):
    row = record(s.db, "notices", s.w, rid)
    reviews = many(
        s.db,
        "SELECT * FROM notice_reviews WHERE workspace_id=:w AND notice_id=:id AND notice_revision=:v ORDER BY check_key",
        w=s.w,
        id=rid,
        v=(
            row["revision"]
            if row["state"] == "draft"
            else one(
                s.db,
                "SELECT max(notice_revision) AS v FROM notice_reviews WHERE workspace_id=:w AND notice_id=:id",
                w=s.w,
                id=rid,
            )["v"]
        ),
    )
    return dict(**row, purposes=purposes(s.db, s.w, rid), reviews=reviews)


def editable(s, rid):
    row = record(s.db, "notices", s.w, rid)
    revision(s.req, row)
    if row["state"] != "draft":
        fail(409, "Published wording is immutable. Create a new draft.")
    return row


@router.patch("/notices/{rid}")
def edit(rid: UUID, body: Notice, s=Depends(staff)):
    allow(s, "owner", "operator")
    row = editable(s, rid)
    result = update(s.db, "notices", row, **body.model_dump(exclude={"purposes"}))
    save_purposes(s, row, body.purposes)
    audit(s, "notice.edited", "notices", rid)
    return result


@router.post("/notices/{rid}/review", status_code=201)
def generate(rid: UUID, s=Depends(staff)):
    allow(s, "owner", "operator", "reviewer")

    def save():
        row = editable(s, rid)
        for check in review_text(row["body"]):
            if not one(
                s.db,
                "SELECT id FROM notice_reviews WHERE workspace_id=:w AND notice_id=:id AND notice_revision=:v AND check_key=:k",
                w=s.w,
                id=rid,
                v=row["revision"],
                k=check["check_key"],
            ):
                insert(
                    s.db,
                    "notice_reviews",
                    workspace_id=s.w,
                    notice_id=rid,
                    notice_revision=row["revision"],
                    **check
                )
        audit(s, "notice.checked", "notices", rid)
        return {"id": rid}

    return create_once(s, {}, save)


@router.patch("/reviews/{rid}")
def outcome(rid: UUID, body: Outcome, s=Depends(staff)):
    allow(s, "owner", "reviewer")
    review = record(s.db, "notice_reviews", s.w, rid)
    revision(s.req, review)
    row = record(s.db, "notices", s.w, review["notice_id"])
    if row["state"] != "draft" or review["notice_revision"] != row["revision"]:
        fail(409, "Review the current draft revision.")
    result = update(s.db, "notice_reviews", review, outcome=body.outcome, reviewer_id=s.user["id"])
    audit(s, "notice.reviewed", "notices", row["id"], body.outcome)
    return result


@router.post("/notices/{rid}/publish")
def publish(rid: UUID, s=Depends(staff)):
    allow(s, "owner")

    def save():
        row = editable(s, rid)
        count = one(
            s.db,
            "SELECT count(*) AS n FROM notice_reviews WHERE workspace_id=:w AND notice_id=:id AND notice_revision=:v AND outcome='accepted'",
            w=s.w,
            id=rid,
            v=row["revision"],
        )["n"]
        if count != len(CHECKS):
            fail(409, "Accept every check on this revision before publishing.")
        run(
            s.db,
            "UPDATE notices SET state='superseded',revision=revision+1,updated_at=now() WHERE workspace_id=:w AND language=:lang AND state='published'",
            w=s.w,
            lang=row["language"],
        )
        result = update(s.db, "notices", row, state="published", published_at=instant())
        audit(s, "notice.published", "notices", rid)
        return result

    return create_once(s, {}, save)


@customer.get("/notice")
def published(slug: str, language: str | None = None, db: Session = Depends(connection)):
    ws = one(db, "SELECT id,name FROM workspaces WHERE slug=:s", s=slug)
    if not ws:
        fail(404, "Workspace not found.")
    context(db, "workspace", ws["id"])
    rows = many(
        db,
        "SELECT id,body,contact,language,version,published_at FROM notices WHERE workspace_id=:w AND state='published' ORDER BY language",
        w=ws["id"],
    )
    current = next((r for r in rows if r["language"] == (language or "en")), rows[0] if rows else None)
    if current:
        current["purposes"] = purposes(db, ws["id"], current["id"])
    return {"business": ws["name"], "languages": [r["language"] for r in rows], "notice": current}


EVENTS = """SELECT e.id,e.receipt,e.notice_id,e.customer_id,e.purpose_id,e.action,e.sequence,e.occurred_at,
 p.description,p.key,n.version,c.reference AS customer_reference,f.status AS follow_up_status,
 f.id AS follow_up_id,f.revision AS follow_up_revision,f.owner_id
 FROM consent_events e JOIN purposes p ON p.id=e.purpose_id JOIN notices n ON n.id=e.notice_id
 JOIN customers c ON c.id=e.customer_id LEFT JOIN follow_ups f ON f.event_id=e.id WHERE e.workspace_id=:w"""


@customer.get("/decisions")
def history(s=Depends(portal)):
    base = EVENTS + " AND e.customer_id=:c"
    return dict(
        **page(s, base, params={"c": s.customer["id"]}, order="occurred_at"),
        current=many(
            s.db,
            "SELECT DISTINCT ON (purpose_id) * FROM (" + base + ") ev ORDER BY purpose_id,sequence DESC",
            w=s.w,
            c=s.customer["id"],
        ),
        review_required=s.customer["review_required"]
    )


@customer.post("/decisions", status_code=201)
def decide(body: Decision, s=Depends(portal)):
    def save():
        if s.customer["review_required"] and body.action != "withdraw":
            fail(403, "Specialist review is required before ordinary consent collection.")
        notice = record(s.db, "notices", s.w, body.notice_id)
        if not one(
            s.db,
            "SELECT id FROM notice_purposes WHERE workspace_id=:w AND notice_id=:n AND purpose_id=:p",
            w=s.w,
            n=body.notice_id,
            p=body.purpose_id,
        ):
            fail(404, "Purpose not found on this notice.")
        last = one(
            s.db,
            "SELECT * FROM consent_events WHERE workspace_id=:w AND purpose_id=:p AND customer_id=:c ORDER BY sequence DESC LIMIT 1",
            w=s.w,
            p=body.purpose_id,
            c=s.customer["id"],
        )
        if body.action == "withdraw":
            if not last or last["action"] != "grant" or last["notice_id"] != body.notice_id:
                fail(409, "Choose a current grant to withdraw.")
        elif notice["state"] != "published" or (
            last and (last["action"] == body.action or (last["action"] == "grant" and body.action == "refuse"))
        ):
            fail(409, "This decision is unavailable. Withdraw a current grant directly.")
        event = insert(
            s.db,
            "consent_events",
            workspace_id=s.w,
            customer_id=s.customer["id"],
            actor_id=s.user["id"],
            receipt=new_ref("RCT"),
            sequence=(last["sequence"] if last else 0) + 1,
            **body.model_dump()
        )
        pending = body.action == "withdraw"
        if pending:
            insert(s.db, "follow_ups", workspace_id=s.w, event_id=event["id"])
        audit(s, "consent." + body.action, "consent_events", event["id"], body.action)
        return {
            "receipt": event["receipt"],
            "occurred_at": event["occurred_at"],
            "action": body.action,
            "follow_up_status": "pending" if pending else None,
        }

    return create_once(s, body, save)


@router.get("/consents")
def consents(s=Depends(staff)):
    return page(
        s,
        EVENTS,
        order="occurred_at",
        filters={"status": "follow_up_status=:status", "action": "action=:action"},
    )


@router.patch("/follow-ups/{rid}")
def followup(rid: UUID, body: FollowUp, s=Depends(staff)):
    allow(s, "owner", "operator")
    row = record(s.db, "follow_ups", s.w, rid)
    revision(s.req, row)
    if row["status"] == "completed" or (body.status == "completed" and not body.evidence):
        fail(409, "A pending follow-up and external action reference are required.")
    assignee(s, body.owner_id)
    if body.status == "completed":
        fresh(s)
    result = update(
        s.db,
        "follow_ups",
        row,
        completed_at=instant() if body.status == "completed" else None,
        **body.model_dump()
    )
    audit(s, "follow_up.updated", "follow_ups", rid, body.status)
    return result
