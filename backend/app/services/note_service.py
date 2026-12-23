"""The notes a user wrote before, to offer them again while a note is typed."""

from sqlalchemy import func, select, union_all
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Session

from app.models import AccountEntries, RecurringPayments, StatementImports, StatementLines
from app.schemas.entries import NoteOut


def past(db: Session, user_id: int, q: str, limit: int = 5) -> list[NoteOut]:
    """The user's own notes with every typed word in them: first those that start with it, then the most used."""
    typed = q.strip()
    if not typed:
        return []
    written = union_all(
        # A correction has a note too, but Kosh wrote that one
        select(AccountEntries.note, AccountEntries.created_at.label("at")).where(
            AccountEntries.user_id == user_id, AccountEntries.kind != "CORRECTION"
        ),
        select(RecurringPayments.note, RecurringPayments.created_at).where(RecurringPayments.user_id == user_id),
        # Sorted, but not a transaction yet. Afterwards the transaction has the note.
        select(StatementLines.note, StatementImports.created_at)
        .join(StatementImports, StatementImports.id == StatementLines.import_id)
        .where(StatementImports.user_id == user_id, StatementImports.status == "REVIEW"),
    ).subquery()
    newest = func.max(written.c.at)
    rows = db.scalars(
        select(func.array_agg(aggregate_order_by(written.c.note, written.c.at.desc()))[1])  # as it was last written
        .where(*(written.c.note.icontains(word, autoescape=True) for word in typed.split()))
        .group_by(func.lower(written.c.note))
        .order_by(
            func.lower(written.c.note).startswith(typed.lower(), autoescape=True).desc(),
            func.count().desc(),
            newest.desc(),
            func.lower(written.c.note),
        )
        .limit(limit)
    )
    return [NoteOut(note=note) for note in rows]
