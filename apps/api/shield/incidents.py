from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, Field
from .auth import Input, allow, staff
from .lists import page
from .store import (
    assignee,
    audit,
    create_once,
    fail,
    insert,
    instant,
    many,
    new_ref,
    one,
    record,
    revision,
    update,
)
from .workflows import incident_transition

router = APIRouter(prefix="/workspaces/{workspace_id}")


class Incident(Input):
    awareness_at: AwareDatetime
    exercise: bool = False
    scope: str = Field(min_length=4, max_length=800)
    owner_id: UUID


class IncidentEdit(Input):
    owner_id: UUID
    status: Literal["open", "contained", "closed"]
    containment: str = Field(max_length=800)


class Notification(Input):
    applicability: Literal["required", "not_applicable"]
    rationale: str = Field(min_length=3, max_length=500)
    target_at: AwareDatetime | None = None
    sent_at: AwareDatetime | None = None
    evidence: str = Field(default="", max_length=150)


def decisions(s, rid):
    return many(
        s.db,
        "SELECT * FROM notifications WHERE workspace_id=:w AND incident_id=:id ORDER BY audience",
        w=s.w,
        id=rid,
    )


@router.get("/incidents")
def incidents(s=Depends(staff)):
    return page(
        s,
        "SELECT i.id,i.reference,i.awareness_at,i.exercise,i.created_at,i.status,u.display_name AS owner FROM incidents i JOIN memberships m ON m.id=i.owner_id JOIN users u ON u.id=m.user_id WHERE i.workspace_id=:w",
        filters={"status": "(status=:status OR (:status='active' AND status<>'closed'))"},
    )


@router.post("/incidents", status_code=201)
def create(body: Incident, s=Depends(staff)):
    allow(s, "operator", "owner")

    def save():
        assignee(s, body.owner_id)
        if body.awareness_at > instant():
            fail(422, "Awareness time must be in the past.")
        row = insert(s.db, "incidents", workspace_id=s.w, reference=new_ref("INC"), **body.model_dump())
        for audience in ("affected_people", "board"):
            insert(s.db, "notifications", workspace_id=s.w, incident_id=row["id"], audience=audience)
        audit(s, "incident.opened", "incidents", row["id"], "exercise" if body.exercise else "open")
        return row

    return create_once(s, body, save)


@router.get("/incidents/{rid}")
def incident(rid: UUID, s=Depends(staff)):
    row = record(s.db, "incidents", s.w, rid)
    ns = decisions(s, rid)
    if s.role == "reviewer":
        row.pop("scope")
        row.pop("containment")
        for n in ns:
            n.pop("rationale")
            n.pop("evidence")
    return dict(**row, notifications=ns)


@router.patch("/incidents/{rid}")
def edit(rid: UUID, body: IncidentEdit, s=Depends(staff)):
    allow(s, "owner", "operator")
    row = record(s.db, "incidents", s.w, rid)
    revision(s.req, row)
    assignee(s, body.owner_id)
    msg = incident_transition(row["status"], body.status, body.containment, decisions(s, rid))
    if msg:
        fail(409, msg)
    result = update(s.db, "incidents", row, **body.model_dump())
    audit(s, "incident.updated", "incidents", rid, body.status)
    return result


@router.put("/incidents/{rid}/notifications/{audience}")
def notification(
    rid: UUID, audience: Literal["board", "affected_people"], body: Notification, s=Depends(staff)
):
    allow(s, "owner", "operator")
    incident = record(s.db, "incidents", s.w, rid)
    n = one(
        s.db,
        "SELECT * FROM notifications WHERE workspace_id=:w AND incident_id=:id AND audience=:a",
        w=s.w,
        id=rid,
        a=audience,
    )
    revision(s.req, n)
    if incident["status"] == "closed":
        fail(409, "Closed incidents are read-only.")
    if body.applicability == "required" and not body.target_at:
        fail(422, "Provide an internal target time.")
    if body.sent_at and (
        not body.evidence or body.sent_at > instant() or body.sent_at < incident["awareness_at"]
    ):
        fail(422, "Supply a valid actual time and evidence of delivery.")
    if body.applicability == "not_applicable" and (body.target_at or body.sent_at or body.evidence):
        fail(422, "A non-applicable notification needs only a rationale.")
    result = update(s.db, "notifications", n, **body.model_dump())
    update(s.db, "incidents", incident, status=incident["status"])
    audit(s, "notification.decided", "incidents", rid, audience)
    return result
