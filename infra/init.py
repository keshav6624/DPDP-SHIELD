"""Create local configuration once. Never replace an existing environment."""

import base64
import os
import secrets
from pathlib import Path

if not Path(".env").exists():
    lines = Path(".env.example").read_text()
    for name in ("POSTGRES_PASSWORD", "APP_DB_PASSWORD", "FIELD_KEY"):
        key = (
            base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()
            if name == "FIELD_KEY"
            else secrets.token_hex(28)
        )
        lines = lines.replace(f"{name}=\n", f"{name}={key}\n")
    with os.fdopen(os.open(".env", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        f.write(lines)
