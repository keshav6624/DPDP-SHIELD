import base64
import json
from datetime import date, datetime
from uuid import UUID
from fastapi.encoders import jsonable_encoder
from .store import fail, many


def page(s, query, *, params=None, filters=None, order="created_at", ascending=False):
    """Keyset pagination on a stable, server-selected tuple."""
    params = dict(params or {}, w=s.w)
    filters = filters or {}
    if set(s.req.query_params) - {"limit", "cursor", *filters}:
        fail(422, "Unsupported list filter.")
    clauses = []
    for name, expression in filters.items():
        val = s.req.query_params.get(name)
        if val:
            if len(val) > 100:
                fail(422, "Filter is too long.")
            if name in ("from", "to"):
                try:
                    val = date.fromisoformat(val)
                except ValueError:
                    fail(422, "Use a valid date.")
            clauses.append(expression)
            params[name] = val
    try:
        limit = int(s.req.query_params.get("limit", 25))
        if not 1 <= limit <= 100:
            raise ValueError
        cursor = s.req.query_params.get("cursor")
        if cursor:
            marker, uid = json.loads(base64.urlsafe_b64decode(cursor))
            if not isinstance(marker, str):
                raise ValueError
            value = date.fromisoformat(marker) if order == "target_at" else datetime.fromisoformat(marker)
            params.update(marker=value, last=UUID(uid))
            op = ">" if ascending else "<"
            clauses.append(f"({order},id) {op} (:marker,:last)")
    except (ValueError, TypeError):
        fail(422, "Invalid pagination parameters.")
    direction = "ASC" if ascending else "DESC"
    where = " WHERE " + " AND ".join("(" + c + ")" for c in clauses) if clauses else ""
    rows = many(
        s.db,
        f"SELECT * FROM ({query}) AS listed{where} ORDER BY {order} {direction},id {direction} LIMIT :lim",
        **params,
        lim=limit + 1,
    )
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        last = rows[-1]
        next_cursor = base64.urlsafe_b64encode(
            json.dumps(jsonable_encoder([last[order], last["id"]])).encode()
        ).decode()
    return {"items": rows, "next_cursor": next_cursor}
