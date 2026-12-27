from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, Query, Response
from .auth import Input, allow, staff
from .pdf import render_report
from .store import audit, fail, insert, instant, many, one, revision, update
from .workspace import summary

router = APIRouter(prefix="/workspaces/{workspace_id}")
SOURCES = {
    "published_notice": ("notices", "'Notice v'||version", "state='published'", "revision"),
    "withdrawal_test": ("consent_events", "receipt", "action='withdraw'", "sequence"),
    "rights_workflow": ("requests", "reference", "status='completed' AND verified_at IS NOT NULL", "revision"),
    "reviewed_scan": (
        "scans",
        "reference",
        "NOT EXISTS (SELECT 1 FROM findings f WHERE f.workspace_id=r.workspace_id AND f.scan_id=r.id AND f.status='open')",
        "revision",
    ),
    "incident_exercise": ("incidents", "reference", "exercise AND status='closed'", "revision"),
}


class Evidence(Input):
    evidence_id: UUID
    confirm: bool = False


def source(s, key, rid=None):
    table, label, condition, version = SOURCES[key]
    where = " AND r.id=:id" if rid else ""
    return many(
        s.db,
        f"SELECT id,{label} AS reference,{version} AS revision FROM {table} r WHERE workspace_id=:w AND {condition}{where} ORDER BY reference,id",
        w=s.w,
        id=rid,
    )


def checks(s):
    saved = {r["key"]: r for r in many(s.db, "SELECT * FROM readiness_checks WHERE workspace_id=:w", w=s.w)}
    result = []
    for key in SOURCES:
        choices = source(s, key)
        row = saved.get(key, {})
        linked = next((c for c in choices if c["id"] == row.get("evidence_id")), None)
        current = bool(linked and linked["revision"] == row.get("evidence_revision"))
        result.append(
            dict(
                key=key,
                revision=row.get("revision", 0),
                evidence_id=row.get("evidence_id"),
                evidence_revision=row.get("evidence_revision"),
                confirmed_at=row.get("confirmed_at"),
                confirmed_by=row.get("confirmed_by"),
                current=current,
                documented=bool(current and row.get("confirmed_by")),
                choices=choices,
            )
        )
    return result


@router.get("/readiness")
def readiness(s=Depends(staff)):
    return {"items": checks(s)}


@router.put("/readiness/{key}")
def evidence(key: str, body: Evidence, s=Depends(staff)):
    if key not in SOURCES:
        fail(404, "Readiness check not found.")
    if body.confirm:
        allow(s, "owner", "reviewer")
    else:
        allow(s, "operator", "owner")
    existing = one(s.db, "SELECT * FROM readiness_checks WHERE workspace_id=:w AND key=:key", w=s.w, key=key)
    revision(s.req, existing or {"revision": 0})
    candidates = source(s, key, body.evidence_id)
    if not candidates:
        fail(409, "Choose current, eligible evidence.")
    fields = dict(
        evidence_id=body.evidence_id,
        evidence_type=SOURCES[key][0],
        evidence_revision=candidates[0]["revision"],
        confirmed_by=s.user["id"] if body.confirm else None,
        confirmed_at=instant() if body.confirm else None,
    )
    row = (
        update(s.db, "readiness_checks", existing, **fields)
        if existing
        else insert(s.db, "readiness_checks", workspace_id=s.w, key=key, **fields)
    )
    audit(s, "readiness.confirmed" if body.confirm else "readiness.linked", "readiness_checks", row["id"], key)
    return row


@router.get("/reports.pdf")
def report(start: date = Query(alias="from"), end: date = Query(alias="to"), s=Depends(staff)):
    allow(s, "owner", "reviewer")
    if end < start or (end - start).days > 366 or end == date.max:
        fail(422, "Choose an inclusive range of up to 367 days.")
    tz = one(s.db, "SELECT timezone FROM workspaces WHERE id=:id", id=s.w)["timezone"]
    zone = ZoneInfo(tz)
    low = datetime.combine(start, time.min, zone)
    high = datetime.combine(end + timedelta(days=1), time.min, zone)
    totals = many(
        s.db,
        "SELECT action,count(*) AS total FROM audit_events WHERE workspace_id=:w AND occurred_at>=:low AND occurred_at<:high GROUP BY action ORDER BY action",
        w=s.w,
        low=low,
        high=high,
    )
    evidence = []
    for c in checks(s):
        ref = next((x["reference"] for x in c["choices"] if x["id"] == c["evidence_id"]), None)
        evidence.append(
            [
                c["key"].replace("_", " ").title(),
                (ref + " / confirmed") if c["documented"] else ((ref or "No current evidence") + " / open"),
            ]
        )
    data = render_report(
        f"{start} through {end} ({tz})",
        instant().isoformat(timespec="seconds"),
        [[r["action"], str(r["total"])] for r in totals],
        [[k.replace("_", " ").title(), str(v)] for k, v in summary(s).items()],
        evidence,
    )
    audit(s, "report.generated", "workspaces", s.w)
    return Response(
        data,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="dpdp-activity.pdf"'},
    )
