from pathlib import Path
from alembic import op

revision = "001"
down_revision = None


def upgrade():
    schema = Path(__file__).with_name("schema.sql").read_text()
    for statement in schema.split(";"):
        if statement.strip():
            op.get_bind().exec_driver_sql(statement)


def downgrade():
    # Do not discard customer data during an accidental rollback.
    raise RuntimeError("Restore a verified pre-migration backup for rollback.")
