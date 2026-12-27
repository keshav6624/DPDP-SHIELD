"""Independently authorized dry-run or atomic field purge of closed rights requests."""

import argparse
from datetime import timedelta
from uuid import UUID, uuid4
from sqlalchemy.orm import Session
from .store import context, get_engine, instant, lock, many, one, run


def execute(wid, days, apply):
    if days < 1:
        raise ValueError("Enter the independently approved retention period in days.")
    with Session(get_engine()) as db, db.begin():
        identity = one(
            db,
            "SELECT session_user AS principal,pg_has_role(session_user,'shield_retention','MEMBER') AS allowed",
        )
        if not identity["allowed"] or identity["principal"] in ("shield_app", "shield_migrate"):
            raise PermissionError("Use a dedicated retention principal.")
        run(db, "SET LOCAL ROLE shield_retention")
        actor = one(db, "SELECT id FROM users WHERE subject=:s", s="maintenance:" + identity["principal"])
        if not actor:
            raise PermissionError("Register the maintenance principal before use.")
        context(db, "workspace", wid)
        lock(db, wid)
        candidates = many(
            db,
            """SELECT r.id FROM requests r WHERE workspace_id=:w AND purged_at IS NULL
          AND updated_at<:cutoff AND status IN ('completed','declined','withdrawn')
          AND NOT EXISTS(SELECT 1 FROM retention_holds h WHERE h.workspace_id=r.workspace_id AND h.request_id=r.id AND h.active)
          ORDER BY id FOR UPDATE OF r""",
            w=wid,
            cutoff=instant() - timedelta(days=days),
        )
        if apply:
            request_id = uuid4()
            for row in candidates:
                run(
                    db,
                    "UPDATE requests SET details=NULL,internal_note=NULL,response=NULL,evidence=NULL,purged_at=now(),updated_at=now(),revision=revision+1 WHERE workspace_id=:w AND id=:id",
                    w=wid,
                    id=row["id"],
                )
                run(
                    db,
                    "INSERT INTO audit_events(workspace_id,actor_id,action,resource_type,resource_id,request_id,change) VALUES (:w,:a,'retention.purged','requests',:id,:r,'protected_fields_removed')",
                    w=wid,
                    a=actor["id"],
                    id=row["id"],
                    r=request_id,
                )
        return len(candidates)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", type=UUID, required=True)
    parser.add_argument("--days", type=int, required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(
        f"{execute(args.workspace,args.days,args.apply)} closed requests {'purged' if args.apply else 'eligible (dry run)'}."
    )
