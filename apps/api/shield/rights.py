from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends
from pydantic import Field
from .auth import Input, allow, portal, staff
from .lists import page
from .store import (
    assignee,
    audit,
    create_once,
    fail,
    fresh,
    insert,
    instant,
    new_ref,
    one,
    protect,
    record,
    reveal,
    revision,
    update,
)
from .workflows import request_transition

router = APIRouter(prefix="/workspaces/{workspace_id}")
customer = APIRouter(prefix="/portal/{slug}")
Kind = Literal["access", "correction", "erasure", "grievance", "nomination"]


class Intake(Input):
    kind: Kind
    details: str = Field(min_length=4, max_length=2000)
    specialist_review: bool = False


class Offline(Intake):
    customer_reference: str | None = Field(default=None, max_length=80)


class Edit(Input):
    assignee_id: UUID | None = None
    target_at: date
    status: Literal["received", "verifying", "in_review", "completed", "declined", "withdrawn"]
    identity_and_authority_verified: bool = False
    specialist_authority_verified: bool = False
    internal_note: str = Field(default="", max_length=2000)
    response: str = Field(default="", max_length=2000)
    evidence: str = Field(default="", max_length=150)


def intake(s, body, cust):
    ws = one(s.db, "SELECT target_days,timezone FROM workspaces WHERE id=:id", id=s.w)
    if body.specialist_review and not cust["review_required"]:
        update(s.db, "customers", cust, review_required=True)
    row = insert(
        s.db,
        "requests",
        workspace_id=s.w,
        reference=new_ref("REQ"),
        customer_id=cust["id"],
        kind=body.kind,
        details=protect(body.details),
        target_at=instant().astimezone(ZoneInfo(ws["timezone"])).date() + timedelta(days=ws["target_days"]),
    )
    audit(s, "request.received", "requests", row["id"], "received")
    return public(row)


def public(row):
    return {
        **{k: row[k] for k in ("id", "reference", "kind", "received_at", "target_at", "status", "revision")},
        "response": reveal(row["response"]),
    }


QUEUE = """SELECT r.id,r.reference,r.kind,r.received_at,r.target_at,r.created_at,r.assignee_id,r.revision,r.status,u.display_name AS owner
 FROM requests r LEFT JOIN memberships m ON m.id=r.assignee_id LEFT JOIN users u ON u.id=m.user_id WHERE r.workspace_id=:w"""


@router.get("/requests")
def queue(s=Depends(staff)):
    return page(
        s,
        QUEUE,
        order="target_at",
        ascending=True,
        filters={
            "status": "(status=:status OR (:status='open' AND status NOT IN ('withdrawn','declined','completed')))",
            "assignee": "assignee_id::text=:assignee",
            "reference": "lower(reference) LIKE '%'||lower(:reference)||'%'",
        },
    )


@router.post("/requests", status_code=201)
def offline(body: Offline, s=Depends(staff)):
    allow(s, "owner", "operator")

    def save():
        if body.customer_reference:
            cust = one(
                s.db,
                "SELECT * FROM customers WHERE workspace_id=:w AND reference=:ref",
                w=s.w,
                ref=body.customer_reference,
            )
            if not cust:
                fail(404, "Customer reference not found.")
            fresh(s)
        else:
            cust = insert(
                s.db,
                "customers",
                workspace_id=s.w,
                reference=new_ref("CUS"),
                review_required=body.specialist_review,
            )
        return intake(s, body, cust)

    return create_once(s, body, save)


@customer.post("/requests", status_code=201)
def submit(body: Intake, s=Depends(portal)):
    return create_once(s, body, lambda: intake(s, body, s.customer))


@customer.get("/requests")
def mine(s=Depends(portal)):
    return page(
        s,
        "SELECT id,reference,kind,received_at,target_at,status,revision,created_at FROM requests WHERE workspace_id=:w AND customer_id=:c",
        params={"c": s.customer["id"]},
    )


def own(s, reference):
    row = one(
        s.db,
        "SELECT * FROM requests WHERE workspace_id=:w AND customer_id=:c AND reference=:ref",
        w=s.w,
        c=s.customer["id"],
        ref=reference,
    )
    if not row:
        fail(404, "Request not found.")
    return row


@customer.get("/requests/{reference}")
def track(reference: str, s=Depends(portal)):
    return public(own(s, reference))


@customer.post("/requests/{reference}/withdraw")
def withdraw(reference: str, s=Depends(portal)):
    def save():
        row = own(s, reference)
        revision(s.req, row)
        if row["status"] in ("withdrawn", "completed", "declined"):
            fail(409, "This request is already closed.")
        result = update(s.db, "requests", row, status="withdrawn")
        audit(s, "request.withdrawn", "requests", row["id"], "withdrawn")
        return public(result)

    return create_once(s, {}, save)


@router.get("/requests/{rid}")
def details(rid: UUID, s=Depends(staff)):
    row = record(s.db, "requests", s.w, rid)
    cust = record(s.db, "customers", s.w, row["customer_id"])
    result = {
        **{
            k: row[k]
            for k in (
                "id",
                "reference",
                "kind",
                "received_at",
                "target_at",
                "status",
                "revision",
                "assignee_id",
                "verified_at",
            )
        },
        "specialist_review": cust["review_required"],
    }
    if s.role != "reviewer":
        fresh(s)
        result.update(
            customer_reference=cust["reference"],
            details=reveal(row["details"]),
            internal_note=reveal(row["internal_note"]),
            response=reveal(row["response"]),
            evidence=reveal(row["evidence"]),
        )
    return result


@router.patch("/requests/{rid}")
def change(rid: UUID, body: Edit, s=Depends(staff)):
    allow(s, "operator", "owner")
    fresh(s)
    row = record(s.db, "requests", s.w, rid)
    revision(s.req, row)
    assignee(s, body.assignee_id)
    cust = record(s.db, "customers", s.w, row["customer_id"])
    if (
        body.identity_and_authority_verified
        and cust["review_required"]
        and not body.specialist_authority_verified
    ):
        fail(409, "Record the specialist authority check before verification.")
    if body.identity_and_authority_verified and row["status"] != "verifying":
        fail(409, "Move the request to verification first.")
    verified = row["verified_at"] or (instant() if body.identity_and_authority_verified else None)
    message = request_transition(
        row["status"], body.status, verified, body.evidence, body.response, body.internal_note
    )
    if message:
        fail(409, message)
    if body.status == "in_review" and not body.assignee_id:
        fail(409, "Assign the request before review.")
    result = update(
        s.db,
        "requests",
        row,
        assignee_id=body.assignee_id,
        target_at=body.target_at,
        status=body.status,
        verified_at=verified,
        verified_by=row["verified_by"] or (s.user["id"] if verified else None),
        internal_note=protect(body.internal_note),
        response=protect(body.response),
        evidence=protect(body.evidence),
    )
    audit(s, "request.updated", "requests", rid, body.status)
    return public(result)
