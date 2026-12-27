"""Explicit, transactional synthetic seed. Existing workspace slugs are never modified."""

import os
from datetime import timedelta
from uuid import uuid4
from sqlalchemy.orm import Session
from .rules import review_text
from .store import get_engine, insert, instant, lock, one, protect

PERSONAS = {
    "owner": "Anika Rao",
    "operator": "Priya Sen",
    "reviewer": "Dev Shah",
    "other-owner": "Mira Das",
    "customer": "Customer One",
    "customer-two": "Customer Two",
    "specialist-case": "Representative case",
}


def seed():
    if os.getenv("APP_ENV") != "development" or os.getenv("DEMO_MODE") != "true":
        raise RuntimeError("Demo seed requires explicit development mode.")
    with Session(get_engine()) as db, db.begin():
        lock(db, "dpdp-demo-seed")
        people = {}
        for login, name in PERSONAS.items():
            people[login] = one(db, "SELECT * FROM users WHERE subject=:s", s="demo:" + login) or insert(
                db,
                "users",
                subject="demo:" + login,
                display_name=name,
                staff_enabled=login in ("owner", "operator", "reviewer", "other-owner"),
            )
        for slug, name, owner in (
            ("nilgiri-supply", "Nilgiri Supply Co.", "owner"),
            ("konkan-studio", "Konkan Studio", "other-owner"),
        ):
            if one(db, "SELECT id FROM workspaces WHERE slug=:s", s=slug):
                continue
            ws = insert(db, "workspaces", slug=slug, name=name)
            w = ws["id"]

            def add(table, **data):
                return insert(db, table, workspace_id=w, **data)

            def event(action, table, row, days=0):
                add(
                    "audit_events",
                    actor_id=people[owner]["id"],
                    action=action,
                    resource_type=table,
                    resource_id=row["id"],
                    request_id=uuid4(),
                    occurred_at=instant() - timedelta(days=days),
                )

            roles = {owner: "owner", "operator": "operator", "reviewer": "reviewer"}
            if slug == "konkan-studio":
                roles["owner"] = "reviewer"
            members = {
                login: add("memberships", user_id=people[login]["id"], role=role)
                for login, role in roles.items()
            }
            customers = [
                add(
                    "customers",
                    reference=f"CUS-00{i+11}",
                    user_id=people[k]["id"],
                    review_required=k == "specialist-case",
                )
                for i, k in enumerate(("customer", "customer-two", "specialist-case"))
            ]
            event("workspace.created", "workspaces", ws, 12)
            body = (
                f"{name} uses personal data including your email address and delivery address to fulfil orders. "
                "The purpose of optional stock alerts is to notify you of availability. You can refuse or withdraw each purpose in the customer portal. "
                "Use the requests page for access, correction, erasure or nomination. Contact the grievance desk at privacy@example.test. "
                "You may lodge a complaint with the Data Protection Board through its applicable channel."
            )
            n = add(
                "notices",
                version=1,
                language="en",
                contact="privacy@example.test",
                body=body,
                state="published",
                revision=2,
                published_at=instant() - timedelta(days=8),
            )
            purposes = []
            for key, desc, cat in (
                ("order-updates", "Send updates about an order", "Order reference, email address"),
                (
                    "stock-alerts",
                    "Send requested stock availability alerts",
                    "Product preference, email address",
                ),
            ):
                p = add("purposes", key=key, description=desc, categories=cat)
                add("notice_purposes", notice_id=n["id"], purpose_id=p["id"], wording=desc)
                purposes.append(p)
            for check in review_text(body):
                add(
                    "notice_reviews",
                    notice_id=n["id"],
                    notice_revision=1,
                    outcome="accepted",
                    reviewer_id=people["reviewer"]["id"],
                    **check,
                )
            event("notice.published", "notices", n, 8)
            add(
                "readiness_checks",
                key="published_notice",
                evidence_type="notices",
                evidence_id=n["id"],
                evidence_revision=2,
                confirmed_by=people["reviewer"]["id"],
                confirmed_at=instant() - timedelta(days=6),
            )
            for i, (kind, status, delta) in enumerate(
                (
                    ("correction", "in_review", -1),
                    ("access", "verifying", 1),
                    ("erasure", "received", 2),
                    ("grievance", "received", 4),
                    ("nomination", "completed", 5),
                )
            ):
                r = add(
                    "requests",
                    reference=f"REQ-{42+i:04}",
                    customer_id=customers[i % 2]["id"],
                    kind=kind,
                    status=status,
                    received_at=instant() - timedelta(days=5 - i),
                    assignee_id=members["operator"]["id"] if i != 2 else None,
                    target_at=instant().date() + timedelta(days=delta),
                    details=protect(
                        [
                            "Update the delivery contact on my account.",
                            "Provide an account data summary.",
                            "Remove the stored delivery preference.",
                            "Review an unexpected stock alert.",
                            "Record my nominated contact.",
                        ][i]
                    ),
                    verified_at=instant() - timedelta(days=2) if status in ("completed", "in_review") else None,
                    verified_by=people["operator"]["id"] if status in ("completed", "in_review") else None,
                    evidence=protect("OPS-381") if i == 4 else None,
                    response=protect("Your nomination has been recorded.") if i == 4 else None,
                )
                event("request." + status, "requests", r, 5 - i)
            sc = add(
                "scans",
                reference="SCN-0018",
                row_count=480,
                column_count=6,
                detector_version="1.0",
                created_by=people["operator"]["id"],
            )
            for i, (det, count) in enumerate((("email", 412), ("indian_mobile", 305), ("pan", 18))):
                add(
                    "findings",
                    scan_id=sc["id"],
                    column_index=i + 1,
                    detector=det,
                    match_count=count,
                    assignee_id=members["operator"]["id"],
                )
            event("scan.saved", "scans", sc, 1)
            for seq, act in enumerate(("grant", "withdraw"), 1):
                e = add(
                    "consent_events",
                    customer_id=customers[0]["id"],
                    notice_id=n["id"],
                    purpose_id=purposes[1]["id"],
                    action=act,
                    sequence=seq,
                    actor_id=people["customer"]["id"],
                    receipt=f"RCT-002{seq}",
                    occurred_at=instant() - timedelta(days=3 - seq),
                )
                event("consent." + act, "consent_events", e, 3 - seq)
            add("follow_ups", event_id=e["id"], owner_id=members["operator"]["id"])
            inc = add(
                "incidents",
                reference="INC-0007",
                exercise=True,
                awareness_at=instant() - timedelta(days=2),
                scope="Tabletop exercise for a misdirected delivery summary.",
                owner_id=members[owner]["id"],
            )
            for audience in ("board", "affected_people"):
                add("notifications", incident_id=inc["id"], audience=audience)
            event("incident.opened", "incidents", inc)


if __name__ == "__main__":
    seed()
