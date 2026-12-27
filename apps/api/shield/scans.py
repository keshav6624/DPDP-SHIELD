from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends
from pydantic import Field, model_validator
from .auth import Input, allow, staff
from .lists import page
from .store import assignee, audit, create_once, fail, insert, many, new_ref, record, revision, update

router = APIRouter(prefix="/workspaces/{workspace_id}")


class Finding(Input):
    column_index: int = Field(ge=1, le=100, strict=True)
    detector: Literal["email", "indian_mobile", "pan", "aadhaar_like"]
    match_count: int = Field(ge=1, le=10000, strict=True)


class Scan(Input):
    row_count: int = Field(ge=0, le=10000, strict=True)
    column_count: int = Field(ge=1, le=100, strict=True)
    detector_version: Literal["1.0"]
    findings: list[Finding] = Field(max_length=400)

    @model_validator(mode="after")
    def bounds(self):
        seen = set()
        for f in self.findings:
            key = (f.column_index, f.detector)
            if key in seen or f.column_index > self.column_count or f.match_count > self.row_count:
                raise ValueError("Invalid aggregate.")
            seen.add(key)
        return self


class Disposition(Input):
    assignee_id: UUID | None = None
    status: Literal["open", "addressed", "false_positive"]
    reason_code: Literal["corrected", "removed", "expected_format", "not_personal", "reopened"] | None = None


@router.get("/scans")
def scans(s=Depends(staff)):
    return page(
        s,
        "SELECT sc.*, (SELECT count(*) FROM findings f WHERE f.workspace_id=sc.workspace_id AND f.scan_id=sc.id AND status='open') AS unresolved FROM scans sc WHERE sc.workspace_id=:w",
        filters={"status": "(:status='open' AND unresolved>0) OR (:status='reviewed' AND unresolved=0)"},
    )


@router.post("/scans", status_code=201)
def save_scan(body: Scan, s=Depends(staff)):
    allow(s, "owner", "operator")

    def save():
        row = insert(
            s.db,
            "scans",
            workspace_id=s.w,
            reference=new_ref("SCN"),
            created_by=s.user["id"],
            **body.model_dump(exclude={"findings"})
        )
        for finding in body.findings:
            insert(s.db, "findings", workspace_id=s.w, scan_id=row["id"], **finding.model_dump())
        audit(s, "scan.saved", "scans", row["id"])
        return row

    return create_once(s, body, save)


@router.get("/scans/{rid}")
def detail(rid: UUID, s=Depends(staff)):
    return dict(
        **record(s.db, "scans", s.w, rid),
        findings=many(
            s.db,
            "SELECT * FROM findings WHERE workspace_id=:w AND scan_id=:id ORDER BY column_index,detector",
            w=s.w,
            id=rid,
        )
    )


@router.patch("/findings/{rid}")
def resolve(rid: UUID, body: Disposition, s=Depends(staff)):
    allow(s, "owner", "operator")
    row = record(s.db, "findings", s.w, rid)
    revision(s.req, row)
    assignee(s, body.assignee_id)
    reasons = {
        "addressed": {"corrected", "removed"},
        "false_positive": {"not_personal", "expected_format"},
        "open": {None, "reopened"},
    }
    if body.reason_code not in reasons[body.status] or (
        row["status"] != "open" and body.status == "open" and body.reason_code != "reopened"
    ):
        fail(422, "Choose a reason that matches the disposition.")
    result = update(s.db, "findings", row, **body.model_dump())
    scan = record(s.db, "scans", s.w, row["scan_id"])
    update(s.db, "scans", scan, detector_version=scan["detector_version"])
    audit(s, "finding.reviewed", "scans", row["scan_id"], body.status)
    return result
