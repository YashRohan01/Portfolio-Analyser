"""The history of what a user did, and undoing parts of it."""

from collections.abc import Sequence

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import AppError, Conflict, NotFound
from app.models import Activities, ActivityChanges, SipInstallments
from app.schemas.activity import ActivityOut, ActivityPage, Area, UndoneOut, UndoPlan
from app.schemas.pages import PageRequest
from app.services import activity_recorder, activity_undo, activity_words, public_id_service
from app.services.activity_recorder import APP, PUT_BACK, UNDO, USER
from app.services.transaction_service import lock_user

SHOWN = 30


def _changes(*conditions):
    return select(ActivityChanges.id).where(ActivityChanges.activity_id == Activities.id, *conditions).exists()


# Every day the app plans the next purchases of each SIP. Only what it does with them is news.
IS_PLANNING = (ActivityChanges.table_name == SipInstallments.__tablename__) & (ActivityChanges.op == "INSERT")
IS_NEWS = (Activities.kind != APP) | _changes(~IS_PLANNING)


def _describe(db: Session, user_id: int, activities: Sequence[Activities]) -> list[ActivityOut]:
    words = activity_words.describe(db, user_id, activities)
    undone_by = [item.undone_by_id for item in activities if item.undone_by_id]
    undone_on = dict(db.execute(select(Activities.id, Activities.created_at).where(Activities.id.in_(undone_by))).all())
    return [
        ActivityOut(
            id=item.id,
            about=words[item.id].about,
            title=words[item.id].title,
            detail=words[item.id].detail,
            place=words[item.id].place,
            by_app=item.kind == APP,
            on=item.created_at,
            undone_on=undone_on.get(item.undone_by_id),
            can_undo=item.kind == USER and item.undone_by_id is None,
            can_put_back=item.kind == UNDO and item.undone_by_id is None,
        )
        for item in activities
    ]


def list_page(db: Session, user_id: int, paging: PageRequest, area: Area | None = None) -> ActivityPage:
    conditions = [Activities.user_id == user_id, IS_NEWS]
    if area is not None:
        conditions.append(_changes(ActivityChanges.table_name.in_(activity_words.tables_of(area))))
    total = db.scalar(select(func.count(Activities.id)).where(*conditions))
    rows = db.scalars(
        select(Activities).where(*conditions).order_by(Activities.id.desc()).limit(paging.limit).offset(paging.offset)
    ).all()
    return ActivityPage(total=total, items=_describe(db, user_id, rows))


def _find(db: Session, user_id: int, ids: Sequence[int]) -> list[Activities]:
    found = db.scalars(
        select(Activities)
        .where(Activities.user_id == user_id, Activities.id.in_(ids))
        .execution_options(populate_existing=True)
    ).all()
    if len(found) != len(set(ids)):
        raise NotFound("Activity not found")
    return list(found)


def _to_undo(db: Session, user_id: int, ids: Sequence[int]) -> tuple[list[int], list[int]]:
    """The chosen activities and the later ones that have to go with them."""
    chosen = _find(db, user_id, ids)
    if any(item.undone_by_id for item in chosen):
        raise Conflict("Some of this is undone already. Reload the page.")
    if any(item.kind != USER for item in chosen):
        raise Conflict("Only what you did yourself can be chosen. Undo the SIP or recurring payment behind it.")
    mine = [item.id for item in chosen]
    return mine, sorted(activity_undo.builds_on(db, user_id, mine), reverse=True)


def plan(db: Session, user_id: int, ids: Sequence[int]) -> UndoPlan:
    """Tries it out and takes it back, so the answer is never a guess."""
    lock_user(db, user_id)
    chosen, later = _to_undo(db, user_id, ids)
    activity_recorder.stop(db)
    problem = in_the_way = None
    try:
        with db.begin_nested() as attempt:
            activity_undo.replay_backwards(db, user_id, chosen + later)
            attempt.rollback()
    except AppError as exc:
        problem, in_the_way = exc.message, getattr(exc, "in_the_way", None)
    rows = sorted(_find(db, user_id, later[:SHOWN]), key=lambda item: -item.id)
    result = UndoPlan(later_count=len(later), later=_describe(db, user_id, rows), problem=problem)
    result.in_the_way = public_id_service.still_there(db, in_the_way)  # also takes back what was tried
    return result


def _take_back(db: Session, user_id: int, kind: str, action: str, ids: list[int]) -> Activities:
    public_id = activity_recorder.start(db, user_id, action, kind)
    act = Activities(public_id=public_id, user_id=user_id, kind=kind, action=action, undid=sorted(ids))
    db.add(act)
    db.flush()
    activity_undo.replay_backwards(db, user_id, ids)
    return act


def undo(db: Session, user_id: int, ids: Sequence[int], later_count: int) -> UndoneOut:
    lock_user(db, user_id)
    chosen, later = _to_undo(db, user_id, ids)
    if len(later) != later_count:
        raise Conflict("More was done with these since you looked. Check again what will be undone.")
    act = _take_back(db, user_id, UNDO, "activity.undo", chosen + later)
    db.execute(update(Activities).where(Activities.id.in_(chosen + later)).values(undone_by_id=act.id))
    db.commit()
    return UndoneOut(id=act.id, count=len(chosen) + len(later))


def put_back(db: Session, user_id: int, activity_id: int) -> UndoneOut:
    lock_user(db, user_id)
    [undone] = _find(db, user_id, [activity_id])
    if undone.kind != UNDO:
        raise Conflict("Only something that was undone can be put back")
    if undone.undone_by_id is not None:
        raise Conflict("This is put back already. Reload the page.")
    ids = list(undone.undid)
    act = _take_back(db, user_id, PUT_BACK, "activity.put_back", [undone.id])
    act.undid = ids
    undone.undone_by_id = act.id
    db.execute(update(Activities).where(Activities.id.in_(ids)).values(undone_by_id=None))
    db.commit()
    return UndoneOut(id=act.id, count=len(ids))
