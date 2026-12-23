"""The correction for months without a statement goes to the first transaction after them

Until now it stood on the day before the account's old start, so the balance moved before anything was recorded.
Only the day of these corrections changes. Their amounts and every other row stay as they are.

Revision ID: d8c7b6a5f4e3
Revises: c7d6e5f4a3b2
Create Date: 2026-12-23 09:20:00

"""

from datetime import date, timedelta
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "d8c7b6a5f4e3"
down_revision: Union[str, Sequence[str], None] = "c7d6e5f4a3b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

GAPS = sa.text("""
    SELECT id, account_id, correction_id, until, closing_balance, old_opened_on FROM statement_imports
    WHERE correction_id IS NOT NULL AND old_opened_on IS NOT NULL
""")
STATEMENTS = sa.text("""
    SELECT since, until, opening_balance, closing_balance FROM statement_imports
    WHERE account_id = :account_id AND status = 'SAVED' AND since < :before ORDER BY since, until
""")
NEXT = sa.text("""
    SELECT min(day) FROM (
        SELECT entry_date AS day FROM account_entries
        WHERE :account_id IN (account_id, to_account_id)
            AND id NOT IN (SELECT correction_id FROM statement_imports WHERE correction_id IS NOT NULL)
        UNION ALL SELECT txn_date FROM transactions WHERE account_id = :account_id
        UNION ALL SELECT trade_date FROM stock_transactions WHERE account_id = :account_id
        UNION ALL SELECT entry_date FROM investment_entries WHERE account_id = :account_id
    ) AS days WHERE day > :after
""")
MOVE = sa.text("UPDATE account_entries SET entry_date = :day WHERE id = :id")


def upgrade() -> None:
    """Upgrade schema."""
    connection = op.get_bind()
    for gap in connection.execute(GAPS).all():
        end, closing = gap.until, gap.closing_balance
        for row in connection.execute(STATEMENTS, {"account_id": gap.account_id, "before": gap.old_opened_on}):
            follows = row.since <= end + timedelta(days=1) or (closing is not None and row.opening_balance == closing)
            if follows and row.until > end:
                end, closing = row.until, row.closing_balance
        found = connection.scalar(NEXT, {"account_id": gap.account_id, "after": end})
        day = min(found or max(end + timedelta(days=1), gap.old_opened_on), date.today())
        connection.execute(MOVE, {"day": day, "id": gap.correction_id})


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("""
        UPDATE account_entries SET entry_date = statement_imports.old_opened_on - 1 FROM statement_imports
        WHERE account_entries.id = statement_imports.correction_id AND statement_imports.old_opened_on IS NOT NULL
    """)
