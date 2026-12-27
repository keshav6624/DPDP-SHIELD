"""Integration suite against a migrated, seeded, disposable PostgreSQL Compose project."""

import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from shield.auth import origin
from shield.main import app
from shield.store import context, get_engine, one
from sqlalchemy.orm import Session

pytestmark = pytest.mark.skipif(
    os.getenv("SHIELD_INTEGRATION") != "1", reason="Requires isolated PostgreSQL test stack"
)


def client(persona):
    c = TestClient(app, base_url=origin)
    c.headers.update({"Origin": origin, "Content-Type": "application/json"})
    response = c.post("/api/v1/login", json={"account": persona, "password": "Shield-Demo-2026!"})
    assert response.status_code == 200, response.text
    return c


def workspace(c, slug="nilgiri-supply"):
    return next(w for w in c.get("/api/v1/workspaces").json()["items"] if w["slug"] == slug)


def post(c, url, body=None, key=None, revision=None):
    headers = {"Idempotency-Key": key or str(uuid4())}
    if revision is not None:
        headers["If-Match"] = str(revision)
    return c.post(url, json=body or {}, headers=headers)


def patch(c, url, body, revision):
    return c.patch(url, json=body, headers={"If-Match": str(revision)})


def api_base(c):
    return "/api/v1/workspaces/" + workspace(c)["id"]


def test_database_policies_and_history_permissions():
    c = client("owner")
    w = workspace(c)["id"]
    other = workspace(c, "konkan-studio")["id"]
    with Session(get_engine()) as db, db.begin():
        assert one(db, "SELECT current_user AS name")["name"] == "shield_app"
        assert one(db, "SELECT count(*) AS n FROM requests")["n"] == 0
        context(db, "workspace", w)
        assert one(db, "SELECT count(*) AS n FROM requests")["n"] > 0
        assert one(db, "SELECT count(*) AS n FROM requests WHERE workspace_id=:w", w=other)["n"] == 0
        for table in ("audit_events", "consent_events"):
            with pytest.raises(DBAPIError), db.begin_nested():
                db.execute(text("DELETE FROM " + table + " WHERE false"))
            with pytest.raises(DBAPIError), db.begin_nested():
                db.execute(text("UPDATE " + table + " SET id=id WHERE false"))


def test_workspace_and_role_boundaries():
    c = client("other-owner")
    a = client("owner")
    b = api_base(a)
    for module in (
        "overview",
        "scans",
        "notices",
        "requests",
        "consents",
        "incidents",
        "readiness",
        "audit",
        "members",
        "reports.pdf?from=2026-01-01&to=2026-01-02",
    ):
        assert c.get(b + "/" + module).status_code == 404
    operator = client("operator")
    for path in ("audit", "reports.pdf?from=2026-01-01&to=2026-01-02"):
        assert operator.get(b + "/" + path).status_code == 403
    assert (
        post(
            client("reviewer"),
            b + "/scans",
            {"row_count": 0, "column_count": 1, "findings": [], "detector_version": "1.0"},
        ).status_code
        == 403
    )
    fresh = post(
        a, "/api/v1/workspaces", {"name": "Integration tenant", "slug": "test-" + uuid4().hex[:10]}
    ).json()
    empty = a.get("/api/v1/workspaces/" + fresh["id"] + "/overview").json()
    assert empty["open_requests"] == empty["active_incidents"] == empty["unresolved_findings"] == 0
    last = a.get("/api/v1/workspaces/" + fresh["id"] + "/members").json()["items"][0]
    assert (
        patch(
            a,
            "/api/v1/workspaces/" + fresh["id"] + "/members/" + last["id"],
            {"role": "reviewer", "active": True},
            last["revision"],
        ).status_code
        == 409
    )


def test_scan_receipts_revisions_and_foreign_records():
    c = client("owner")
    b = api_base(c)
    other = "/api/v1/workspaces/" + workspace(c, "konkan-studio")["id"]
    body = {
        "row_count": 3,
        "column_count": 2,
        "detector_version": "1.0",
        "findings": [{"column_index": 1, "detector": "email", "match_count": 2}],
    }
    key = str(uuid4())
    first = post(c, b + "/scans", body, key)
    assert first.status_code == 201, first.text
    assert post(c, b + "/scans", body, key).json() == first.json()
    assert post(c, b + "/scans", dict(body, row_count=4), key).status_code == 409
    rid = first.json()["id"]
    assert c.get(other + "/scans/" + rid).status_code == 404
    f = c.get(b + "/scans/" + rid).json()["findings"][0]
    edit = {"status": "addressed", "reason_code": "removed"}
    assert patch(c, b + "/findings/" + f["id"], edit, 1).status_code == 200
    assert patch(c, b + "/findings/" + f["id"], edit, 1).status_code == 412
    for name in ("requests", "notices", "incidents", "scans"):
        record_id = c.get(b + "/" + name).json()["items"][0]["id"]
        assert c.get(other + "/" + name + "/" + record_id).status_code == 404


def test_concurrent_decisions_and_old_grant_withdrawal():
    c = client("owner")
    b = api_base(c)
    customer = client("customer-two")
    p = "/api/v1/portal/nilgiri-supply"
    key = "optional-" + uuid4().hex[:8]
    body = {
        "body": "We use personal data for order notes. Withdraw permission. Access and correction. Grievance and Board complaint.",
        "contact": "desk@example.test",
        "language": "en",
        "purposes": [{"key": key, "description": "Send order notes", "categories": "Order reference"}],
    }

    def publish():
        n = post(c, b + "/notices", body).json()
        assert post(c, b + "/notices/" + n["id"] + "/review", revision=n["revision"]).status_code == 201
        reviews = c.get(b + "/notices/" + n["id"]).json()["reviews"]
        for r in reviews:
            assert (
                patch(c, b + "/reviews/" + r["id"], {"outcome": "accepted"}, r["revision"]).status_code == 200
            )
        assert post(c, b + "/notices/" + n["id"] + "/publish", revision=n["revision"]).status_code == 200
        return customer.get(p + "/notice").json()["notice"]

    n = publish()
    decision = {"notice_id": n["id"], "purpose_id": n["purposes"][0]["id"], "action": "grant"}
    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(lambda _: post(customer, p + "/decisions", decision).status_code, range(2)))
    assert sorted(codes) == [201, 409]
    assert post(client("specialist-case"), p + "/decisions", decision).status_code == 403
    evidence = c.get(b + "/readiness").json()["items"][0]
    assert (
        c.put(
            b + "/readiness/published_notice",
            headers={"If-Match": str(evidence["revision"])},
            json={"evidence_id": n["id"], "confirm": True},
        ).status_code
        == 200
    )
    publish()
    assert not c.get(b + "/readiness").json()["items"][0]["documented"]
    withdrawal = post(customer, p + "/decisions", dict(decision, action="withdraw"))
    assert withdrawal.status_code == 201 and withdrawal.json()["follow_up_status"] == "pending"


def test_customer_tracking_and_private_response():
    c = client("customer")
    owner = client("owner")
    other = client("customer-two")
    p = "/api/v1/portal/nilgiri-supply/requests"
    b = api_base(owner)
    r = post(c, p, {"kind": "correction", "details": "Adjust the synthetic delivery preference."}).json()
    assert other.get(p + "/" + r["reference"]).status_code == 404
    m = next(x for x in owner.get(b + "/members").json()["items"] if x["role"] == "operator")
    body = {
        "status": "verifying",
        "target_at": r["target_at"],
        "assignee_id": m["id"],
        "internal_note": "private-staff-note",
    }
    url = b + "/requests/" + r["id"]
    assert patch(owner, url, body, 1).status_code == 200
    assert (
        patch(owner, url, dict(body, status="in_review", identity_and_authority_verified=True), 2).status_code
        == 200
    )
    assert (
        patch(
            owner, url, dict(body, status="completed", response="Preference corrected.", evidence="EXT-TEST"), 3
        ).status_code
        == 200
    )
    track = c.get(p + "/" + r["reference"])
    assert track.json()["response"] == "Preference corrected." and "private-staff-note" not in track.text
    assert "details" not in client("reviewer").get(url).json()


def test_audit_is_atomic():
    c = client("owner")
    b = api_base(c)
    member = next(x for x in c.get(b + "/members").json()["items"] if x["role"] == "owner")
    old = c.get(b + "/audit?record=" + member["id"]).json()["items"]
    bad = patch(c, b + "/members/" + member["id"], {"active": False, "role": "owner"}, member["revision"])
    assert bad.status_code == 409
    assert c.get(b + "/audit?record=" + member["id"]).json()["items"] == old


def test_incident_report_and_evidence():
    from datetime import datetime, timezone
    from io import BytesIO
    from zoneinfo import ZoneInfo
    from pypdf import PdfReader

    c = client("owner")
    b = api_base(c)
    m = next(x for x in c.get(b + "/members").json()["items"] if x["role"] == "owner")
    now = datetime.now(timezone.utc)
    r = post(
        c,
        b + "/incidents",
        {
            "exercise": True,
            "scope": "Private synthetic exercise detail.",
            "awareness_at": now.isoformat(),
            "owner_id": m["id"],
        },
    ).json()
    url = b + "/incidents/" + r["id"]
    assert (
        patch(
            c,
            url,
            {"status": "contained", "owner_id": m["id"], "containment": "Restricted access."},
            r["revision"],
        ).status_code
        == 200
    )
    for n in c.get(url).json()["notifications"]:
        assert (
            c.put(
                url + "/notifications/" + n["audience"],
                headers={"If-Match": str(n["revision"])},
                json={"applicability": "not_applicable", "rationale": "Documented exercise."},
            ).status_code
            == 200
        )
    rev = c.get(url).json()["revision"]
    assert (
        patch(
            c, url, {"status": "closed", "owner_id": m["id"], "containment": "Restricted access."}, rev
        ).status_code
        == 200
    )
    chk = next(x for x in c.get(b + "/readiness").json()["items"] if x["key"] == "incident_exercise")
    assert (
        c.put(
            b + "/readiness/incident_exercise",
            headers={"If-Match": str(chk["revision"])},
            json={"evidence_id": r["id"], "confirm": True},
        ).status_code
        == 200
    )
    day = now.astimezone(ZoneInfo(workspace(c)["timezone"])).date().isoformat()
    pdf = c.get(b + "/reports.pdf", params={"from": day, "to": day})
    assert pdf.status_code == 200
    out = "".join(p.extract_text() for p in PdfReader(BytesIO(pdf.content)).pages)
    assert r["reference"] in out and "Private synthetic exercise detail" not in out
