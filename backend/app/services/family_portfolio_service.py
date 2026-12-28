"""The holdings of everybody in a family as one portfolio.

A fund or stock that several people hold becomes one holding, with what each of them has. Accounts, spending, loans and
single transactions are never part of it. What a member hides is left out or counts without a name, as they chose in
family_privacy_service.py. They can choose differently for each person, so two people may see different totals. Of
themselves everybody sees what they chose for everybody.
"""

from collections import defaultdict
from dataclasses import replace
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import Users
from app.schemas.families import FamilyHoldingOut, FamilyHoldingPage, FamilySummary, HolderOut, MemberTotals
from app.schemas.pages import PageRequest
from app.schemas.portfolio import AllocationOut, TimelineOut
from app.services import family_privacy_service, family_service, holding_service, portfolio_service, stock_service
from app.services.contracts import Position, Snapshot, Visibility
from app.services.family_service import Member

ZERO = Decimal(0)
SAME_FIELDS = FamilyHoldingOut.model_fields.keys() - {"ref", "holders"}
Owned = list[tuple[Member, Position]]
PRIVATE = "PRIVATE"
PRIVATE_NAME = "Private investments"
HAS_PAGE = (holding_service.ASSET_TYPE, stock_service.ASSET_TYPE)  # pages that everybody can open


def _owned(db: Session, user: Users, member_ids: list[str] | None, asset_type: str | None = None) -> Owned:
    """What everybody shows this user of what they hold, or only the members that were picked.

    Every view of the family's money is made from this, so what is hidden here can't show up anywhere.
    """
    people = family_service.of_user(db, user.id)
    if member_ids:
        wanted = set(member_ids)
        people = [member for member in people if member.row.public_id in wanted]
        if len(people) != len(wanted):
            raise NotFound("This person is not in your family")
    choices = family_privacy_service.choices_of(db, [member.user.id for member in people], viewer_id=user.id)
    owned = []
    for member in people:
        unnamed = []
        for position in portfolio_service.positions(db, member.user.id, asset_type):
            divided = family_privacy_service.parts(position, choices.get(member.user.id, {}))
            if Visibility.SHOWN in divided:
                owned.append((member, divided[Visibility.SHOWN]))
            if Visibility.HIDDEN in divided:
                unnamed.append(divided[Visibility.HIDDEN])
        if unnamed and asset_type is None:  # it would say what kind they are
            owned.append((member, _unnamed(unnamed)))
    return owned


def _unnamed(items: list[Position]) -> Position:
    """All that one person hides but still counts, as a single amount that doesn't say what or how many it is."""
    return replace(
        _together(items),
        asset_type=PRIVATE,
        ref=PRIVATE,
        name=PRIVATE_NAME,
        units=None,
        price=None,
        price_date=None,
        price_before=None,
        groups={"asset_type": PRIVATE_NAME, "category": "Private", "issuer": PRIVATE_NAME},
        parted=None,
    )


def _together(items: list[Position]) -> Position:
    """The same fund or stock held by several people, as if one person had all of it."""
    first = items[0]
    if len(items) == 1:
        return first

    def snapshot_on(day: date) -> Snapshot:
        past = [item.snapshot_on(day) for item in items]
        return Snapshot(sum((one.invested for one in past), ZERO), sum((one.value for one in past), ZERO))

    return replace(
        first,
        parted=None,
        invested=sum((item.invested for item in items), ZERO),
        value=sum((item.value for item in items), ZERO),
        realised=sum((item.realised for item in items), ZERO),
        income=sum((item.income for item in items), ZERO),
        units=None if first.asset_type == PRIVATE else sum((item.units or ZERO for item in items), ZERO),
        flows=[flow for item in items for flow in item.flows],
        snapshot_on=snapshot_on,
    )


def _merged(owned: Owned) -> list[Position]:
    groups = defaultdict(list)
    for _, position in owned:
        groups[position.asset_type, position.ref].append(position)
    return [_together(items) for items in groups.values()]


def summary(db: Session, user: Users, member_ids: list[str] | None = None) -> FamilySummary:
    owned = _owned(db, user, member_ids)
    whole = portfolio_service.summary_of(_merged(owned))
    by_member = defaultdict(list)
    for member, position in owned:
        by_member[member.row.id].append(position)
    people = []
    for member in family_service.of_user(db, user.id):
        if member_ids and member.row.public_id not in member_ids:
            continue
        theirs = portfolio_service.summary_of(by_member[member.row.id])
        people.append(
            MemberTotals(
                member_id=member.row.public_id,
                name=member.name,
                is_you=member.user.id == user.id,
                holding_count=theirs.holding_count,
                share=theirs.total.value / whole.total.value if whole.total.value else None,
                totals=theirs.total,
            )
        )
    people.sort(key=lambda item: -item.totals.value)
    return FamilySummary(**dict(whole), members=people)


def holdings(
    db: Session,
    user: Users,
    paging: PageRequest,
    member_ids: list[str] | None = None,
    asset_type: str | None = None,
    text: str = "",
    category: str | None = None,
    sort: str = "value",
    ascending: bool = False,
) -> FamilyHoldingPage:
    owned = _owned(db, user, member_ids, asset_type)
    page = portfolio_service.page_of(_merged(owned), paging, text, category, sort, ascending)
    holders = defaultdict(list)
    for member, position in owned:
        holders[position.asset_type, position.ref].append((member, position))
    return FamilyHoldingPage(
        total=page.total,
        held=page.held,
        categories=page.categories,
        items=[
            FamilyHoldingOut(
                **{name: getattr(item, name) for name in SAME_FIELDS},
                ref=item.ref if item.asset_type in HAS_PAGE else None,
                holders=[
                    HolderOut(
                        member_id=member.row.public_id,
                        name=member.name,
                        units=position.units,
                        invested=position.invested,
                        value=position.value,
                    )
                    for member, position in sorted(holders[item.asset_type, item.ref], key=lambda pair: -pair[1].value)
                ],
            )
            for item in page.items
        ],
    )


def allocation(db: Session, user: Users, member_ids: list[str] | None = None) -> AllocationOut:
    return portfolio_service.allocation_of(_merged(_owned(db, user, member_ids)))


def timeline(
    db: Session,
    user: Users,
    member_ids: list[str] | None = None,
    benchmarks: list[str] | None = None,
    since: date | None = None,
    until: date | None = None,
) -> TimelineOut:
    owned = _owned(db, user, member_ids)
    return portfolio_service.compare([position for _, position in owned], benchmarks or [], since, until)
