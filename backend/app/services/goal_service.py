"""Goals: adding and changing them, and what counts for each."""

from collections import defaultdict
from collections.abc import Sequence
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import GoalLinks, Goals, Investments, ReturnAssumptions, Stocks
from app.schemas.goals import (
    ChoiceOut,
    ChoicePage,
    GoalDetail,
    GoalIn,
    GoalOfOut,
    GoalOut,
    GoalPage,
    GoalPreview,
    LinkIn,
    ReturnsIn,
    ReturnsOut,
)
from app.schemas.pages import PageRequest, cut
from app.services import account_service, goal_progress_service, goal_sources
from app.services.goal_progress_service import SPREAD, USUAL, Progress, in_order, rates_of, work_out
from app.services.goal_sources import MONEY_ACCOUNT, Key, Source, key_of, totals
from app.services.transaction_service import lock_user
from app.utils.dates import today

ZERO, WHOLE = Decimal(0), Decimal(100)
MOST = 50
FIELDS = ("kind", "name", "target_amount", "target_date", "inflation", "monthly", "monthly_in")


# ---------- Finding ----------


def _find(db: Session, user_id: int, goal_id: int) -> Goals:
    goal = db.get(Goals, goal_id, populate_existing=True)
    if goal is None or goal.user_id != user_id:
        raise NotFound("Goal not found")
    return goal


def _all(db: Session, user_id: int) -> tuple[list[Goals], dict[Goals, list[GoalLinks]]]:
    goals = db.scalars(select(Goals).where(Goals.user_id == user_id).order_by(Goals.id)).all()
    by_id = {goal.id: goal for goal in goals}
    links: dict[Goals, list[GoalLinks]] = defaultdict(list)
    for link in db.scalars(select(GoalLinks).where(GoalLinks.goal_id.in_(by_id)).order_by(GoalLinks.id)):
        links[by_id[link.goal_id]].append(link)
    return list(goals), links


def _running(links: dict[Goals, list[GoalLinks]], without: Goals | None = None) -> list[GoalLinks]:
    """The links of goals that aren't done. A goal that is done gives its share back."""
    return [link for goal, items in links.items() if goal.done_on is None and goal is not without for link in items]


# ---------- Adding and changing ----------


def _sources_by_ref(sources: dict[Key, Source]) -> dict[tuple[str, str], Key]:
    return {(source.asset_type, source.ref): key for key, source in sources.items()}


def _linked(
    given: Sequence[LinkIn], before: Sequence[GoalLinks], others: Sequence[GoalLinks], sources: dict[Key, Source]
) -> list[GoalLinks]:
    """The links as they were sent. What was linked already keeps its row."""
    keys, taken = _sources_by_ref(sources), totals(list(others))
    known = {key_of(link): link for link in before}
    result = []
    for item in given:
        key = keys.get((item.asset_type, item.ref))
        source = sources[key] if key else None
        if source is None or (source.is_gone and key not in known):
            what = "an account" if item.asset_type == MONEY_ACCOUNT else "an investment"
            raise InvalidRequest(f"You don't have {what} any more that you chose. Take it out and save again.")
        if item.share is not None and taken[key] + item.share > WHOLE:
            raise InvalidRequest(
                f"Only {_percent(WHOLE - taken[key])} of {source.name} is free. The rest counts for your other goals."
            )
        link = known.get(key) or GoalLinks(**{key[0]: key[1]}, sold_seen=source.sold)
        link.share, link.amount, link.counts_regular = item.share, item.amount, item.counts_regular
        result.append(link)
    return result


def _percent(value: Decimal) -> str:
    return f"{format(max(value, ZERO).normalize(), 'f')}%"


def _fill(goal: Goals, details: GoalIn) -> None:
    if details.target_date <= today() and details.target_date != goal.target_date:
        raise InvalidRequest("Pick a date after today")
    if goal.target_amount != details.target_amount:
        goal.priced_on = today()  # it was typed in today's money
    for name in FIELDS:
        setattr(goal, name, getattr(details, name))


def _last_place(goals: Sequence[Goals]) -> int:
    return max((goal.priority for goal in goals), default=0) + 1


def add(db: Session, user_id: int, details: GoalIn) -> int:
    lock_user(db, user_id)
    goals, links = _all(db, user_id)
    if len(goals) >= MOST:
        raise Conflict(f"You have {MOST} goals, which is the most Kosh keeps. Delete one first.")
    goal = Goals(user_id=user_id, priority=_last_place(goals))
    _fill(goal, details)
    linked = _linked(details.links, [], _running(links), _load(db, user_id)) if details.links else []
    db.add(goal)
    db.flush()
    for link in linked:
        link.goal_id = goal.id
    db.add_all(linked)
    db.commit()
    return goal.id


def change(db: Session, user_id: int, goal_id: int, details: GoalIn) -> None:
    lock_user(db, user_id)
    goal = _find(db, user_id, goal_id)
    _, links = _all(db, user_id)
    before = links[goal]
    others = [] if goal.done_on else _running(links, without=goal)
    after = _linked(details.links, before, others, _load(db, user_id)) if details.links else []
    _fill(goal, details)
    for link in before:
        if link not in after:
            db.delete(link)
    for link in after:
        link.goal_id = goal.id
    db.add_all(after)
    db.commit()


def delete(db: Session, user_id: int, goal_id: int) -> None:
    """The investments that count for it stay as they are."""
    lock_user(db, user_id)
    db.delete(_find(db, user_id, goal_id))
    db.commit()


def set_done(db: Session, user_id: int, goal_id: int, done: bool) -> None:
    lock_user(db, user_id)
    goal = _find(db, user_id, goal_id)
    goal.done_on = (goal.done_on or today()) if done else None
    db.flush()
    check(db, user_id)
    db.commit()


def set_order(db: Session, user_id: int, ids: list[int]) -> None:
    lock_user(db, user_id)
    goals = in_order(_all(db, user_id)[0])
    by_id = {goal.id: goal for goal in goals}
    chosen = iter([by_id[goal_id] for goal_id in dict.fromkeys(ids)])
    # They share out the places they have now, so goals on another page of the list stay where they are
    goals = [next(chosen) if goal.id in ids else goal for goal in goals]
    for place, goal in enumerate(goals, 1):
        goal.priority = place
    db.commit()


def check(db: Session, user_id: int) -> None:
    """After an undo or a goal that is opened again: nothing may count for more than there is of it."""
    taken = totals([link for link in _running(_all(db, user_id)[1]) if link.share is not None])
    if any(share > WHOLE for share in taken.values()):
        raise Conflict("More than 100% of an investment would count for your goals. Lower its share in one of them.")


def answer_sale(db: Session, user_id: int, link_id: int, account_id: int | None) -> None:
    """Where the money of a sale went: into an account, where it still counts for the goal, or it was spent."""
    lock_user(db, user_id)
    link = db.get(GoalLinks, link_id, populate_existing=True)
    if link is None or link.share is None:
        raise NotFound("Investment not found")
    goal = _find(db, user_id, link.goal_id)
    source = goal_sources.load(db, user_id, accounts=False)[key_of(link)]
    kept = (source.sold - link.sold_seen) * link.share / 100
    if kept <= 0:
        raise Conflict("Nothing was sold since you last answered this")
    if account_id is not None:
        account_service.find_open(db, user_id, account_id)
        into = db.scalar(select(GoalLinks).where(GoalLinks.goal_id == goal.id, GoalLinks.account_id == account_id))
        if into is None:
            into = GoalLinks(goal_id=goal.id, account_id=account_id, amount=ZERO)
            db.add(into)
        into.amount += round(kept, 2)
    link.sold_seen = source.sold
    if source.is_gone:
        db.delete(link)
    db.commit()


# ---------- Reading ----------


def _load(db: Session, user_id: int) -> dict[Key, Source]:
    return goal_sources.load(db, user_id)


def _rates(db: Session, user_id: int) -> dict[str, float]:
    return rates_of(db.get(ReturnAssumptions, user_id))


def list_page(db: Session, user_id: int, paging: PageRequest) -> GoalPage:
    goals, links = _all(db, user_id)
    if not goals:
        return GoalPage(
            total=0, items=[], running=0, on_track=0, more_each_month=ZERO, invested=ZERO, without_goal=ZERO
        )
    sources = _load(db, user_id)
    found = [item.out() for item in work_out(goals, links, sources, _rates(db, user_id))]
    page = cut(found, paging)
    running = [item for item in found if item.done_on is None]
    taken = totals(_running(links))
    invested = {key: item.value for key, item in sources.items() if item.asset_type != MONEY_ACCOUNT}
    return GoalPage(
        total=page.total,
        items=page.items,
        running=len(running),
        on_track=sum(item.status == "ON_TRACK" for item in running),
        more_each_month=sum((item.more_each_month or ZERO for item in running), ZERO),
        invested=sum(invested.values(), ZERO),
        without_goal=sum((value * (WHOLE - taken[key]) / 100 for key, value in invested.items()), ZERO),
    )


def _one(db: Session, user_id: int, goal: Goals, links: dict[Goals, list[GoalLinks]]) -> Progress:
    sources = _load(db, user_id) if any(links.values()) else {}
    return next(item for item in work_out(list(links), links, sources, _rates(db, user_id)) if item.goal is goal)


def _detail(progress: Progress) -> GoalDetail:
    return GoalDetail(
        **dict(progress.out()),
        links=progress.links(),
        points=progress.points(),
        past=goal_progress_service.past(progress.goal),
    )


def detail(db: Session, user_id: int, goal_id: int) -> GoalDetail:
    goal = _find(db, user_id, goal_id)
    goals, links = _all(db, user_id)
    return _detail(_one(db, user_id, goal, {item: links[item] for item in goals}))


def preview(db: Session, user_id: int, details: GoalPreview) -> GoalOut:
    """The same sums as for a saved goal. Nothing is stored."""
    goals, links = _all(db, user_id)
    everything = {item: links[item] for item in goals}
    old = next((item for item in goals if item.id == details.goal_id), None)
    draft = Goals(
        user_id=user_id,
        priority=old.priority if old else _last_place(goals),
        target_amount=old and old.target_amount,
        priced_on=old and old.priced_on,
        target_date=old and old.target_date,
        done_on=None,
    )
    _fill(draft, details)
    everything.pop(old, None)
    sources = _load(db, user_id)
    before = [_copy(link) for link in links[old]] if old else []
    everything[draft] = _linked(details.links, before, _running(everything), sources)
    progress = next(
        item for item in work_out(list(everything), everything, sources, _rates(db, user_id)) if item.goal is draft
    )
    return progress.out()


def _copy(link: GoalLinks) -> GoalLinks:
    """One that isn't in the database, so changing it saves nothing."""
    names = ("scheme_code", "stock_id", "investment_id", "account_id", "share", "amount", "counts_regular", "sold_seen")
    return GoalLinks(**{name: getattr(link, name) for name in names})


def choices(db: Session, user_id: int, paging: PageRequest, text: str = "", goal_id: int | None = None) -> ChoicePage:
    """What can count for a goal: the largest first, with how much of it other goals leave free."""
    goals, links = _all(db, user_id)
    goal = next((item for item in goals if item.id == goal_id), None)
    taken = totals(_running(links, without=goal))
    words = text.lower().split()
    found = [
        _choice(source, taken[key])
        for key, source in _load(db, user_id).items()
        if (source.value > 0 or source.regular)
        and all(word in f"{source.name} {source.detail}".lower() for word in words)
    ]
    found.sort(key=lambda item: (not (item.free_share or item.free_amount), -item.value, item.name.lower()))
    page = cut(found, paging)
    return ChoicePage(total=page.total, items=page.items)


def _choice(source: Source, taken: Decimal) -> ChoiceOut:
    is_account = source.asset_type == MONEY_ACCOUNT
    return ChoiceOut(
        asset_type=source.asset_type,
        ref=source.ref,
        name=source.name,
        detail=source.detail,
        value=source.value,
        each_month=Decimal(source.each_month),
        returns=source.returns,
        free_share=None if is_account else max(ZERO, WHOLE - taken),
        free_amount=max(ZERO, source.value - taken) if is_account else None,
    )


def of_investment(db: Session, user_id: int, asset_type: str, ref: str) -> list[GoalOfOut]:
    """The goals that one fund, stock or other investment counts for."""
    query = (
        select(Goals.id, Goals.name, Goals.kind, GoalLinks.share)
        .join(GoalLinks, GoalLinks.goal_id == Goals.id)
        .where(Goals.user_id == user_id, Goals.done_on.is_(None))
        .order_by(Goals.priority, Goals.id)
    )
    if asset_type == "MUTUAL_FUND":
        if not (ref.isdecimal() and len(ref) < 10):
            return []
        query = query.where(GoalLinks.scheme_code == int(ref))
    elif asset_type == "STOCK":
        query = query.join(Stocks, Stocks.id == GoalLinks.stock_id).where(Stocks.symbol == ref.upper())
    else:
        query = query.join(Investments, Investments.id == GoalLinks.investment_id).where(Investments.public_id == ref)
    return [GoalOfOut(id=number, name=name, kind=kind, share=share) for number, name, kind, share in db.execute(query)]


# ---------- Expected returns ----------


def returns(db: Session, user_id: int) -> ReturnsOut:
    rates = _rates(db, user_id)
    return ReturnsOut(
        **{kind.lower(): Decimal(str(rate)) for kind, rate in rates.items()}, spread=dict(SPREAD), usual=dict(USUAL)
    )


def set_returns(db: Session, user_id: int, details: ReturnsIn) -> None:
    lock_user(db, user_id)
    row = db.get(ReturnAssumptions, user_id) or ReturnAssumptions(user_id=user_id)
    for name, value in details.model_dump().items():
        setattr(row, name, value)
    db.add(row)
    db.commit()
