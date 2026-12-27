"""Deterministic English prompts, with Unicode code-point offsets into the supplied text."""

import re

RULE_VERSION = "local-en-1"
CHECKS = {
    "personal_data": r"\b(personal data|email address|phone number|contact details)\b",
    "purposes": r"\b(purpose|in order to|we use|to deliver)\b",
    "withdrawal": r"\bwithdraw\w*\b",
    "rights": r"\b(access|correction|erasure|nomination)\b",
    "grievance": r"\b(grievance|complaints? contact)\b",
    "complaint": r"\b(board|lodge a complaint)\b",
}


def review_text(body):
    for key, pattern in CHECKS.items():
        match = re.search(pattern, body, re.I)
        yield {
            "check_key": key,
            "rule_version": RULE_VERSION,
            "passage_start": match.start() if match else None,
            "passage_end": match.end() if match else None,
        }
