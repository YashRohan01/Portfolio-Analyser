"""Fits what somebody told about their purchases to the dates of the plan: which were skipped, for another amount or
on another day, and where single purchases and sales go between them."""

from bisect import bisect_right
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.price_series import PriceSeries
from app.schemas.sips import PlannedDate, SipPlan
from app.schemas.spoken_investments import (
    SpokenChange,
    ToldChange,
    ToldDate,
    ToldDates,
    ToldPlan,
    ToldPurchase,
    ToldSale,
)
from app.schemas.trades import TradeIn
from app.services import sip_assets, sip_service
from app.services.sip_assets import PAISA, Asset
from app.services.transaction_service import UNIT
from app.utils.dates import today

NEAR = timedelta(days=3)  # a day that is a little off still means the purchase next to it


def _in_words(day: date) -> str:
    return f"{day.day} {day:%B %Y}"


class _Fitting:
    def __init__(self, plan: SipPlan, asset: Asset, planned: list[PlannedDate], prices: PriceSeries):
        self.plan, self.asset, self.prices = plan, asset, prices
        self.past = [item for item in planned if item.is_past]
        self.days = [item.date for item in self.past]
        self.rows: dict[int, ToldDate] = {}
        self.added: list[ToldPurchase] = []
        self.missed: list[str] = []

    def row(self, place: int) -> ToldDate:
        if place not in self.rows:
            self.rows[place] = ToldDate(**dict(self.past[place]))
        return self.rows[place]

    def after(self, day: date) -> int:
        """The place of the last planned purchase up to this day."""
        return bisect_right(self.days, day) - 1

    def places(self, change: SpokenChange) -> list[int]:
        inside = [place for place, day in enumerate(self.days) if change.from_date <= day <= change.to_date]
        if inside or change.from_date != change.to_date:
            return inside
        near = [place for place, day in enumerate(self.days) if abs(day - change.from_date) <= NEAR]
        return sorted(near, key=lambda place: abs(self.days[place] - change.from_date))[:1]

    def priced(self, day: date) -> dict:
        has_started = bool(self.prices) and day >= self.prices.first_date
        found = self.prices.on_or_after(day) if has_started else None
        return {"nav_date": found[0], "nav": found[1]} if found else {"nav_date": None, "nav": None}

    def size(self, change: SpokenChange) -> dict:
        if change.amount:
            return {"own_amount": change.amount, "own_units": None}
        if not change.times:
            return {}
        if self.plan.amount:
            return {"own_amount": max((self.plan.amount * change.times).quantize(PAISA), Decimal(1)), "own_units": None}
        return {"own_units": self.asset.closest(max((self.plan.quantity * change.times).quantize(UNIT), UNIT))}

    def change(self, change: SpokenChange) -> None:
        places = self.places(change)
        when = _in_words(change.from_date)
        if change.to_date != change.from_date:
            when += f" to {_in_words(change.to_date)}"
        if not places:
            later = change.from_date > today()
            why = "hasn't come yet. Change it on the page of the SIP later" if later else "has no purchase in this plan"
            self.missed.append(f"{when} {why}, so nothing was changed there.")
            return
        if change.moved_to and (len(places) > 1 or change.moved_to > today()):
            self.missed.append(f"The purchase of {when} could not be moved to {_in_words(change.moved_to)}.")
            return
        for place in places:
            row = self.row(place)
            if change.skipped:
                row.selected, row.note = False, None
                continue
            size = self.size(change)
            if change.moved_to:
                self.move(place, change.moved_to, size)
                continue
            row.selected = True
            for name, value in size.items():
                setattr(row, name, value)

    def move(self, place: int, day: date, size: dict) -> None:
        """Between its neighbours a purchase keeps its place. Further away it is skipped, and added where it belongs."""
        row = self.row(place)
        older = self.days[place - 1] if place else date.min
        newer = self.days[place + 1] if place + 1 < len(self.days) else date.max
        values = {"date": day, "note": None, "units": None, "selected": True, **self.priced(day), **size}
        if older < day < newer:
            for name, value in values.items():
                setattr(row, name, value)
        elif day in self.days:
            row.selected, row.note = False, None
            self.join(self.days.index(day), values.get("own_amount") or self.plan.amount, values.get("own_units"))
        else:
            row.selected, row.note = False, None
            self.add(values)

    def add(self, values: dict) -> None:
        sequence = -len(self.added) - 1
        self.added.append(
            ToldPurchase(**{"sequence": sequence, "is_past": True, "after": self.after(values["date"]), **values})
        )

    def join(self, place: int, amount: Decimal | None, units: Decimal | None) -> None:
        """A second purchase on a planned day makes that one larger, because a SIP buys once a day."""
        row = self.row(place)
        if self.plan.amount:
            more = amount or (units and row.nav and self.asset.cost(units, row.nav, row.nav_date))
            if more:
                row.own_amount = (row.own_amount or self.plan.amount) * row.selected + more
        else:
            more = units or (amount and row.nav and self.asset.units(amount, row.nav, row.nav_date))
            if more or not amount:
                row.own_units = (row.own_units or self.plan.quantity) * row.selected + (more or self.plan.quantity)
        row.selected = True

    def buy(self, trade: TradeIn) -> None:
        if trade.date in self.days:
            return self.join(self.days.index(trade.date), trade.amount, trade.units)
        values = {"date": trade.date, "selected": True, **self.priced(trade.date)}
        amount, units = trade.amount, trade.units
        if amount is None and self.plan.amount and values["nav"]:
            amount = self.asset.cost(units, values["nav"], values["nav_date"])
        self.add({**values, "own_amount": amount, "own_units": units})
        return None


def fit(db: Session, told: ToldPlan) -> ToldDates:
    asset = sip_assets.of_plan(db, told.plan)
    told.plan.quantity = asset.closest(told.plan.quantity)
    planned, prices, _ = sip_service.plan_dates(told.plan, asset)
    fitting = _Fitting(told.plan, asset, planned, prices)
    for change in told.changes:
        fitting.change(change)
    for trade in told.trades:
        if trade.kind == "BUY":
            fitting.buy(trade)
    return ToldDates(
        changed=[ToldChange(planned=fitting.past[place], row=row) for place, row in sorted(fitting.rows.items())],
        added=fitting.added,
        sales=[
            ToldSale(**trade.model_dump(exclude={"kind"}), after=fitting.after(trade.date))
            for trade in told.trades
            if trade.kind == "SELL"
        ],
        missed=fitting.missed,
    )
