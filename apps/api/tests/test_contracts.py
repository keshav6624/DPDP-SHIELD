from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pypdf import PdfReader
from shield.main import app
from shield.pdf import render_report
from shield.rules import review_text
from shield.scans import Scan
from shield.workflows import incident_transition, request_transition


def test_health_and_cross_origin_guard():
    with TestClient(app) as c:
        assert c.get("/health/live").json() == {"status": "live"}
        res = c.post(
            "/api/v1/login",
            json={"account": "x", "password": "x"},
            headers={"Origin": "https://different.example.test"},
        )
        assert res.status_code == 403
        assert "request_id" in res.json()
        assert res.headers["Cache-Control"] == "no-store"


def test_malformed_login_is_safe():
    from shield.auth import origin
    from shield.store import connection

    app.dependency_overrides[connection] = lambda: None
    try:
        with TestClient(app) as c:
            response = c.post("/api/v1/login", headers={"Origin": origin}, json={"raw": "private-canary"})
            assert response.status_code == 422
            assert "private-canary" not in response.text and "raw" not in response.text
    finally:
        app.dependency_overrides.pop(connection)


BODY = {
    "column_count": 2,
    "row_count": 3,
    "detector_version": "1.0",
    "findings": [{"column_index": 1, "match_count": 2, "detector": "email"}],
}


@pytest.mark.parametrize(
    "change",
    [
        {"headers": ["secret"]},
        {"filename": "file"},
        {"row_count": True},
        {"column_count": 101},
        {"row_count": 10001},
        {"detector_version": "2"},
        {"findings": BODY["findings"] * 2},
        {"findings": [dict(BODY["findings"][0], match_count=4)]},
        {"findings": [dict(BODY["findings"][0], column_index=3)]},
        {"findings": [dict(BODY["findings"][0], sample="value")]},
        {"findings": [dict(BODY["findings"][0], detector="unknown")]},
    ],
)
def test_scan_rejects_payloads(change):
    with pytest.raises(ValidationError):
        Scan.model_validate(dict(BODY, **change))


def test_valid_aggregate():
    assert Scan.model_validate(BODY).model_dump() == BODY


@pytest.mark.parametrize(
    ("old", "new", "verified", "evidence", "response", "reason", "ok"),
    [
        ("received", "completed", True, "x", "x", "", False),
        ("received", "verifying", False, "", "", "", True),
        ("verifying", "in_review", False, "", "", "", False),
        ("verifying", "in_review", True, "", "", "", True),
        ("in_review", "completed", True, "", "response", "", False),
        ("in_review", "completed", True, "ref", "response", "", True),
        ("in_review", "declined", True, "", "response", "", False),
        ("in_review", "declined", True, "", "response", "reason", True),
        ("completed", "withdrawn", True, "", "", "", False),
        ("received", "withdrawn", False, "", "", "", True),
    ],
)
def test_request_rules(old, new, verified, evidence, response, reason, ok):
    assert (request_transition(old, new, verified, evidence, response, reason) is None) == ok


@pytest.mark.parametrize(
    ("decisions", "ok"),
    [
        ([], False),
        ([{"applicability": "undecided"}] * 2, False),
        ([{"applicability": "required", "sent_at": None, "evidence": "ref"}] * 2, False),
        (
            [
                {"applicability": "not_applicable"},
                {"applicability": "required", "sent_at": "time", "evidence": "ref"},
            ],
            True,
        ),
    ],
)
def test_incident_closure(decisions, ok):
    assert (incident_transition("contained", "closed", "Containment recorded", decisions) is None) == ok


def test_review_offsets_and_absence():
    s = "📄 We use personal data. Withdraw. Access. Grievance. Board."
    results = list(review_text(s))
    assert len(results) == 6
    assert all(s[r["passage_start"] : r["passage_end"]] for r in results)
    assert all(r["passage_start"] is None for r in review_text("Unrelated wording"))


def test_export_is_aggregate_pdf():
    b = render_report(
        "2026-12-01 through 2026-12-24",
        "2026-12-24T12:00Z",
        [["request.received", "3"]],
        [["Open requests", "2"]],
        [["Published notice", "Notice v1 / confirmed"]],
    )
    text = "".join(p.extract_text() for p in PdfReader(BytesIO(b)).pages)
    for s in ("Activity during", "request.received", "Open requests", "Notice v1 / confirmed"):
        assert s in text
    assert b"/FontFile2" in b
