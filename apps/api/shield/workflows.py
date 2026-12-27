"""Pure workflow rules shared by HTTP handlers and offline unit tests."""

REQUEST_STEPS = {
    "received": {"verifying", "withdrawn"},
    "verifying": {"in_review", "withdrawn"},
    "in_review": {"completed", "declined", "withdrawn"},
    "completed": set(),
    "declined": set(),
    "withdrawn": set(),
}


def request_transition(old, new, verified, evidence, response, reason):
    if old in ("completed", "declined", "withdrawn"):
        return "Closed requests are read-only."
    if new != old and new not in REQUEST_STEPS[old]:
        return "Choose the next permitted request status."
    if new in ("in_review", "completed", "declined") and not verified:
        return "Verify identity and authority before review."
    if new == "completed" and not (evidence and response):
        return "Provide an action reference and a customer response."
    if new == "declined" and not (reason and response):
        return "Record the reason and a customer response."


def incident_transition(old, new, containment, notifications):
    allowed = {"open": {"open", "contained"}, "contained": {"contained", "closed"}, "closed": set()}
    if new not in allowed[old]:
        return "Choose the next permitted incident status."
    if new in ("contained", "closed") and not containment:
        return "Describe the containment action."
    if new == "closed" and (
        len(notifications) != 2
        or any(
            n["applicability"] == "undecided"
            or (n["applicability"] == "required" and not (n["sent_at"] and n["evidence"]))
            for n in notifications
        )
    ):
        return "Resolve both notification decisions before closure."
