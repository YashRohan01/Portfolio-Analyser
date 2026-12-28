"""What a SIP can buy: a mutual fund, or a stock or ETF.

sip_service plans dates and keeps the schedule. Everything that differs between the two is here: where the
prices come from, how much an amount buys, and which table the purchases go into.
"""

from abc import ABC, abstractmethod
from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import date
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal
from functools import cached_property

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.calculations import entry_load, stamp_duty
from app.calculations.corporate_actions import split_factor
from app.calculations.ledger import Trade
from app.calculations.price_series import PriceSeries
from app.core.errors import InvalidRequest
from app.models import SIPS, Mutual_Funds, SipInstallments, Stocks, StockTransactions, Transactions
from app.schemas.price_time import AT_CLOSE, PriceAt, PriceTime
from app.schemas.sips import SipPlan
from app.schemas.trades import SaleIn, TradesIn
from app.services import (
    fund_service,
    holding_service,
    nav_service,
    stock_price_service,
    stock_service,
    trading_price_service,
)
from app.services.contracts import Position
from app.services.transaction_service import UNIT
from app.utils.dates import today
from app.utils.money import rupees

PAISA = Decimal("0.01")


@dataclass(frozen=True)
class Bought:
    """A purchase that was made, whichever table it is in."""

    id: int
    on: date
    price_date: date
    amount: Decimal
    charges: Decimal  # the part of the amount that bought nothing
    price: Decimal
    is_own_price: bool
    units: Decimal
    account_id: int | None


@dataclass(frozen=True)
class Order:
    amount: Decimal
    charges: Decimal
    units: Decimal


class Asset(ABC):
    trades: type[Transactions] | type[StockTransactions]
    kind: str
    name: str
    noun: str  # "fund", in a sentence
    price_noun: str  # "NAV", in a sentence
    price_title: str  # "NAV", at the start of one
    one: str = "one unit"
    has_duty = False  # stamp duty is taken out of what is paid
    scheme_code: int | None = None
    symbol: str | None = None

    def __init__(self, db: Session):
        self.db = db

    @property
    @abstractmethod
    def link(self) -> dict[str, int]:
        """The column of a SIP that points here."""

    @abstractmethod
    def prices(self, until: date | None = None) -> PriceSeries:
        """Prices as they were on each day. Newer ones are fetched if there are none from `until` on."""

    @abstractmethod
    def _count(self, invested: Decimal, price: Decimal) -> Decimal:
        """How many units this much money buys. Zero if it isn't enough for anything."""

    def charges(self, amount: Decimal, on: date) -> Decimal:
        """The part of a payment that buys nothing."""
        return Decimal(0)

    def paid_per_unit(self, price: Decimal, on: date) -> Decimal:
        """What a unit costs at the published price of a day."""
        return price

    def units(self, amount: Decimal, price: Decimal, on: date | None = None) -> Decimal:
        """What paying this amount buys, today unless told otherwise. Zero if it isn't enough for anything."""
        on = on or today()
        return self._count(amount - self.charges(amount, on), self.paid_per_unit(price, on))

    def cost(self, units: Decimal, price: Decimal | None, on: date | None = None) -> Decimal:
        """What has to be paid for these units at a published price. Zero while no price is known."""
        on = on or today()
        return self.total(units, price and self.paid_per_unit(price, on), on)

    def total(self, units: Decimal, paid_per_unit: Decimal | None, on: date) -> Decimal:
        """The same, once it is known what each unit costs."""
        return cost(units, paid_per_unit)

    @abstractmethod
    def buy(
        self, sip: SIPS, item: SipInstallments, price_date: date, price: Decimal, account_id: int | None
    ) -> Transactions | StockTransactions | None:
        """The purchase, not saved yet. None if the amount buys nothing."""

    @abstractmethod
    def tie(self, sip: SIPS, item: SipInstallments, txn: Transactions | StockTransactions) -> None:
        """Note at its place in the SIP which purchase it became."""

    @abstractmethod
    def bought(self, items: Iterable[SipInstallments]) -> dict[int, Bought]:
        """The purchases behind these places in the SIP, by installment id."""

    @abstractmethod
    def settle(self, user_id: int) -> None:
        """Bring the holding in line after a change. Refuses a change that leaves a sale short."""

    @abstractmethod
    def holding(self, user_id: int) -> holding_service.Holding | stock_service.Holding:
        """All the user has of it, also what no SIP bought and less what was sold."""

    @abstractmethod
    def sell(
        self, user_id: int, sale: SaleIn, held: Decimal, price_date: date, price: Decimal, account_id: int | None
    ) -> Transactions | StockTransactions:
        """The sale, not saved yet. `held` is what there is on that day, in the units of the ledger."""

    @abstractmethod
    def owned(self, user_id: int) -> list[Trade]:
        """Every saved purchase and sale of it, for a ledger."""

    @abstractmethod
    def as_trade(self, txn: Transactions | StockTransactions, number: int) -> Trade:
        """One that isn't saved yet, for a ledger. The number stands in for its id."""

    @property
    @abstractmethod
    def latest_price(self) -> Decimal | None: ...

    def note(self, price_date: date) -> str | None:
        """What the user should know about the price of a day. Only after `prices`."""
        return None

    def closest(self, units: Decimal | None) -> Decimal | None:
        """The nearest number of units that can be bought. Refuses one that rounds to nothing."""
        return units

    def order(self, sip: SIPS, item: SipInstallments, price: Decimal, on: date) -> Order:
        """What one purchase comes to. What the user typed for it wins over the plan.

        A typed price is what a unit really cost, so nothing comes on top of it.
        """
        units = item.custom_units or (sip.quantity if item.amount is None else None)
        paid = price if item.custom_nav is not None else self.paid_per_unit(price, on)
        amount = item.amount or (sip.amount if sip.quantity is None else self.total(units, paid, on))
        charges = self.charges(amount, on)
        if item.custom_invested is not None and item.custom_invested <= amount:
            charges = amount - item.custom_invested
        return Order(amount, charges, units or self._count(amount - charges, paid))

    def overspent(self, sip: SIPS, item: SipInstallments, price: Decimal, on: date) -> str | None:
        """Why a purchase can't be made as typed, if it takes more than its amount."""
        return None

    def check_invested(self, invested: Decimal | None) -> None:
        """Refuses an amount after stamp duty where there is none to take out."""
        if invested is not None and not self.has_duty:
            raise InvalidRequest("Only a mutual fund has an amount after stamp duty. Leave it empty.")

    def take_back(self, ids: list[int]) -> None:
        if ids:
            self.db.execute(delete(self.trades).where(self.trades.id.in_(ids)))

    def forget_sip(self, sip_id: int, with_purchases: bool) -> None:
        mine = self.trades.sip_id == sip_id
        self.db.execute(delete(self.trades).where(mine) if with_purchases else _set(self.trades, mine, sip_id=None))

    def pay_from(self, sip_id: int, account_id: int | None) -> None:
        """Only for past purchases that no account paid. The others keep theirs."""
        no_account = (self.trades.sip_id == sip_id, self.trades.account_id.is_(None))
        self.db.execute(_set(self.trades, *no_account, account_id=account_id))


def _set(table, *conditions, **values):
    return update(table).where(*conditions).values(**values)


class Fund(Asset):
    trades = Transactions
    kind, noun, price_noun, price_title = "FUND", "fund", "NAV", "NAV"
    has_duty = True

    def __init__(self, db: Session, fund: Mutual_Funds, load: Decimal | None = None):
        super().__init__(db)
        self.load = load
        self.fund, self.scheme_code, self.name = fund, fund.scheme_code, fund.full_name

    @property
    def link(self) -> dict[str, int]:
        return {"scheme_code": self.scheme_code}

    def prices(self, until: date | None = None) -> PriceSeries:
        return nav_service.history(self.scheme_code, until)

    def _count(self, invested: Decimal, price: Decimal) -> Decimal:
        return (invested / price).quantize(UNIT)

    def charges(self, amount: Decimal, on: date) -> Decimal:
        return stamp_duty.within(amount, on)

    def paid_per_unit(self, price: Decimal, on: date) -> Decimal:
        return entry_load.price_with(self.load, price, on)

    def total(self, units: Decimal, paid_per_unit: Decimal | None, on: date) -> Decimal:
        invested = cost(units, paid_per_unit)
        return invested + stamp_duty.on_top(invested, on)

    def overspent(self, sip: SIPS, item: SipInstallments, price: Decimal, on: date) -> str | None:
        amount = self.order(sip, item, price, on).amount
        if item.custom_invested is None or item.custom_invested <= amount:
            return None
        return (
            f"{rupees(item.custom_invested)} invested on {item.purchase_date:%d %b %Y} is more than the "
            f"{rupees(amount)} paid. Enter a smaller figure, or a larger amount."
        )

    def buy(
        self, sip: SIPS, item: SipInstallments, price_date: date, price: Decimal, account_id: int | None
    ) -> Transactions:
        order = self.order(sip, item, price, price_date)
        return Transactions(
            user_id=sip.user_id,
            scheme_code=self.scheme_code,
            sip_id=sip.id,
            txn_type="BUY",
            txn_date=item.purchase_date,
            nav_date=price_date,
            amount=order.amount,
            charges=order.charges,
            nav=price,
            nav_is_custom=item.custom_nav is not None,
            units=order.units,
            account_id=account_id,
        )

    def sell(
        self, user_id: int, sale: SaleIn, held: Decimal, price_date: date, price: Decimal, account_id: int | None
    ) -> Transactions:
        units = held if sale.everything else sale.units or (sale.amount / price).quantize(UNIT)
        return Transactions(
            user_id=user_id,
            scheme_code=self.scheme_code,
            txn_type="SELL",
            txn_date=sale.date,
            nav_date=price_date,
            amount=sale.amount or cost(units, price),
            charges=Decimal(0),
            nav=price,
            nav_is_custom=sale.nav is not None,
            units=units,
            account_id=account_id,
        )

    def owned(self, user_id: int) -> list[Trade]:
        return holding_service.trades_of(holding_service.transactions_in(self.db, user_id, self.scheme_code))

    def as_trade(self, txn: Transactions, number: int) -> Trade:
        return replace(holding_service.trades_of([txn])[0], id=number)

    def tie(self, sip: SIPS, item: SipInstallments, txn: Transactions) -> None:
        item.transaction_id = txn.id

    @property
    def latest_price(self) -> Decimal | None:
        return self.fund.latest_nav

    def bought(self, items: Iterable[SipInstallments]) -> dict[int, Bought]:
        places = {item.transaction_id: item.id for item in items if item.transaction_id is not None}
        found = self.db.scalars(select(Transactions).where(Transactions.id.in_(places)))
        return {
            places[txn.id]: Bought(
                id=txn.id,
                on=txn.txn_date,
                price_date=txn.nav_date,
                amount=txn.amount,
                charges=txn.charges,
                price=txn.nav,
                is_own_price=txn.nav_is_custom,
                units=txn.units,
                account_id=txn.account_id,
            )
            for txn in found
        }

    def settle(self, user_id: int) -> None:
        holding_service.rebuild(self.db, user_id, self.scheme_code)

    def holding(self, user_id: int) -> holding_service.Holding:
        return holding_service.of_fund(self.db, user_id, self.fund)


class Share(Asset):
    """A stock or ETF. Only whole ones can be bought, so an amount buys as many as it covers, never more."""

    trades = StockTransactions
    price_noun, price_title = "price", "Price"

    def __init__(self, db: Session, stock: Stocks, when: PriceTime):
        super().__init__(db)
        self.when = when
        self._newest: date | None = None  # up to when newer prices were looked for
        self.instead: dict[date, PriceAt] = {}
        self.stock, self.name, self.symbol, self.kind = stock, stock.name, stock.symbol, stock.kind
        self.noun, self.one = ("ETF", "one unit") if stock.kind == "ETF" else ("stock", "one share")

    @property
    def link(self) -> dict[str, int]:
        return {"stock_id": self.stock.id}

    def prices(self, until: date | None = None) -> PriceSeries:
        if until is not None and (self._newest is None or until > self._newest):
            stock_price_service.catch_up(self.db, self.stock, min(until, today()))
            self._newest = until
        # Without a purchase to price, only the dates matter, and those are the same at every time
        traded = trading_price_service.at_time(self.db, self.stock, AT_CLOSE if until is None else self.when)
        self.instead = traded.instead
        return traded.prices

    def note(self, price_date: date) -> str | None:
        if (used := self.instead.get(price_date)) is None:
            return None
        wanted = "opening price" if self.when.at == "OPEN" else f"{self.when.time:%H:%M} price"
        return f"No {wanted} for this day, so it is the {'opening' if used == 'OPEN' else 'closing'} price"

    def _count(self, invested: Decimal, price: Decimal) -> Decimal:
        return (invested / price).quantize(Decimal(1), rounding=ROUND_FLOOR)

    def closest(self, units: Decimal | None) -> Decimal | None:
        if units is None:
            return None
        if not (whole := units.quantize(Decimal(1), rounding=ROUND_HALF_UP)):
            raise InvalidRequest(f"Enter at least {self.one}. A part of one can't be bought.")
        return whole

    def _limit(self, sip: SIPS, item: SipInstallments) -> Decimal | None:
        """What a purchase may cost. A fixed quantity costs what it costs."""
        return item.amount or (sip.amount if sip.quantity is None else None)

    def order(self, sip: SIPS, item: SipInstallments, price: Decimal, on: date) -> Order:
        order = super().order(sip, item, price, on)
        if self.overspent(sip, item, price, on):
            return replace(order, units=self._count(order.amount, price))
        return order

    def overspent(self, sip: SIPS, item: SipInstallments, price: Decimal, on: date) -> str | None:
        limit = self._limit(sip, item)
        if limit is None or item.custom_units is None or cost(item.custom_units, price) <= limit:
            return None
        return (
            f"{item.custom_units.normalize():f} at {rupees(price)} on {item.purchase_date:%d %b %Y} cost more than "
            f"{rupees(limit)}. Enter fewer units or a larger amount."
        )

    @property
    def latest_price(self) -> Decimal | None:
        return stock_price_service.latest_close(self.db, self.stock.id)

    def buy(
        self, sip: SIPS, item: SipInstallments, price_date: date, price: Decimal, account_id: int | None
    ) -> StockTransactions | None:
        count = self.order(sip, item, price, price_date).units
        if not count:
            return None
        return StockTransactions(
            user_id=sip.user_id,
            stock_id=self.stock.id,
            sip_id=sip.id,
            txn_type="BUY",
            trade_date=price_date,
            quantity=int(count),
            price=price,
            charges=Decimal(0),
            account_id=account_id,
        )

    @cached_property
    def _splits(self) -> dict[date, Decimal]:
        return stock_price_service.load(self.db, [self.stock.id])[self.stock.id].splits

    def sell(
        self, user_id: int, sale: SaleIn, held: Decimal, price_date: date, price: Decimal, account_id: int | None
    ) -> StockTransactions:
        """Only whole ones are sold: as many as come closest to the amount."""
        shares = held / split_factor(self._splits, price_date) if sale.everything else sale.units
        count = (shares or sale.amount / price).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        return StockTransactions(
            user_id=user_id,
            stock_id=self.stock.id,
            txn_type="SELL",
            trade_date=price_date,
            quantity=max(int(count), 0 if sale.everything else 1),
            price=price,
            charges=Decimal(0),
            account_id=account_id,
        )

    def owned(self, user_id: int) -> list[Trade]:
        return stock_service.trades_of(stock_service.transactions_in(self.db, user_id, self.stock.id), self._splits)

    def as_trade(self, txn: StockTransactions, number: int) -> Trade:
        return replace(stock_service.trades_of([txn], self._splits)[0], id=number)

    def tie(self, sip: SIPS, item: SipInstallments, txn: StockTransactions) -> None:
        item.stock_transaction_id = txn.id
        if sip.quantity is None:
            item.amount = item.amount or sip.amount  # the purchase only shows what the whole shares cost

    def bought(self, items: Iterable[SipInstallments]) -> dict[int, Bought]:
        places = {item.stock_transaction_id: item for item in items if item.stock_transaction_id is not None}
        found = self.db.scalars(select(StockTransactions).where(StockTransactions.id.in_(places)))
        return {
            places[txn.id].id: Bought(
                id=txn.id,
                on=places[txn.id].purchase_date,
                price_date=txn.trade_date,
                amount=stock_service.amount_of(txn),
                charges=txn.charges,
                price=txn.price,
                is_own_price=places[txn.id].custom_nav is not None,
                units=Decimal(txn.quantity),
                account_id=txn.account_id,
            )
            for txn in found
        }

    def settle(self, user_id: int) -> None:
        stock_service.check_sales(self.db, user_id, self.stock.id)

    def holding(self, user_id: int) -> stock_service.Holding:
        return stock_service.of_stock(self.db, user_id, self.stock.id)


def of_plan(db: Session, plan: SipPlan | TradesIn) -> Asset:
    """The first time somebody picks a stock, its whole price history is fetched and stored."""
    if plan.scheme_code is not None:
        return Fund(db, fund_service.get(db, plan.scheme_code), plan.entry_load)
    return Share(db, stock_price_service.get_or_add(db, plan.symbol), PriceTime(plan.price_at, plan.price_time))


def of_sip(db: Session, sip: SIPS) -> Asset:
    if sip.scheme_code is not None:
        return Fund(db, db.get(Mutual_Funds, sip.scheme_code), sip.entry_load)
    return Share(db, db.get(Stocks, sip.stock_id), PriceTime(sip.price_at, sip.price_time))


def cost(units: Decimal, price: Decimal | None) -> Decimal:
    """Zero while no price is known."""
    return max((units * price).quantize(PAISA), PAISA) if price else Decimal(0)


def too_little(asset: Asset, amount: Decimal, price: Decimal) -> str:
    return f"{rupees(amount)} doesn't buy {asset.one} at {rupees(price)}. Enter a larger amount."


def positions(db: Session, user_id: int, sip_id: int | None = None) -> dict[int, Position]:
    """What each SIP bought, by the id of the SIP, as if nothing was sold."""
    sip = db.get(SIPS, sip_id) if sip_id is not None else None
    funds = _fund_positions(db, user_id, sip_id) if sip is None or sip.scheme_code is not None else {}
    shares = _share_positions(db, user_id, sip_id) if sip is None or sip.stock_id is not None else {}
    return funds | shares


def _by_sip(db: Session, query, trades, user_id: int, sip_id: int | None) -> dict[int, tuple]:
    chosen = trades.sip_id.is_not(None) if sip_id is None else trades.sip_id == sip_id
    query = query.where(trades.user_id == user_id, chosen)
    groups: dict[int, tuple] = {}
    for txn, asset in db.execute(query.order_by(trades.sip_id)):
        groups.setdefault(txn.sip_id, (asset, []))[1].append(txn)
    return groups


def _fund_positions(db: Session, user_id: int, sip_id: int | None) -> dict[int, Position]:
    query = select(Transactions, Mutual_Funds).join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
    result = {}
    for key, (fund, transactions) in _by_sip(db, query, Transactions, user_id, sip_id).items():
        result[key] = holding_service.build_position(fund, transactions)
        result[key].prices = nav_service.history_or_empty(fund.scheme_code)
        result[key].groups["kind"] = Fund.kind
    return result


def _share_positions(db: Session, user_id: int, sip_id: int | None) -> dict[int, Position]:
    query = select(StockTransactions, Stocks).join(Stocks, Stocks.id == StockTransactions.stock_id)
    groups = _by_sip(db, query, StockTransactions, user_id, sip_id)
    market = stock_price_service.load(db, {stock.id for stock, _ in groups.values()})
    result = {}
    for key, (stock, transactions) in groups.items():
        result[key] = stock_service.build_position(stock, transactions, market[stock.id])
        result[key].prices = market[stock.id].prices
        result[key].groups["kind"] = stock.kind
    return result
