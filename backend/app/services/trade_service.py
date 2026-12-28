"""Purchases and sales of one fund, stock or ETF together: what they come to, and saving them in one go."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.ledger import Ledger, NotEnoughUnits, Trade, replay
from app.calculations.price_series import PriceSeries
from app.core.errors import InvalidRequest, SourceUnavailable
from app.models import SIPS, SipInstallments, StockTransactions, Transactions
from app.schemas.trades import SaleIn, TradeFigures, TradeIn, TradesIn, TradeTotals
from app.services import account_service, sip_assets, voice_request_service
from app.services.sip_assets import Asset
from app.services.stock_service import amount_of
from app.services.transaction_service import lock_user

ZERO = Decimal(0)
Txn = Transactions | StockTransactions


@dataclass(frozen=True)
class Priced:
    """A trade with its price, or with why it can't be made."""

    given: SaleIn
    txn: Txn | None = None
    price_date: date | None = None
    problem: str | None = None


def refused(problem: str) -> TradeTotals:
    return TradeTotals(invested=ZERO, units=ZERO, sold=ZERO, with_earlier=False, trades=[], problem=problem)


def _received(txn: Txn) -> Decimal:
    return amount_of(txn) if isinstance(txn, StockTransactions) else txn.amount


def _count(units: Decimal) -> str:
    return f"{units:.3f}".rstrip("0").rstrip(".")


def _short(on: date, wanted: Decimal, held: Decimal) -> str:
    return (
        f"The sale on {on:%d %b %Y} is of {_count(wanted)} units, but only {_count(held)} are held by then. "
        "Lower it, or add the missing purchases."
    )


def _price(prices: PriceSeries, trade: SaleIn) -> tuple[date, Decimal] | None:
    """That day's price or the next one. A price of the user's own needs none."""
    has_started = bool(prices) and trade.date >= prices.first_date
    found = prices.on_or_after(trade.date) if has_started else None
    if trade.nav is not None:
        return found[0] if found else trade.date, trade.nav
    return found


def _prices(asset: Asset, trades: Sequence[SaleIn]) -> PriceSeries:
    try:
        return asset.prices(until=max(trade.date for trade in trades)) if trades else PriceSeries([])
    except SourceUnavailable:
        return PriceSeries([])


def _no_price(asset: Asset, trade: SaleIn) -> str:
    return f"There is no {asset.price_noun} for {trade.date:%d %b %Y} yet. Type the price, or pick another day."


def _sell(
    asset: Asset, user_id: int, sales: Sequence[SaleIn], trades: list[Trade], prices: PriceSeries, into: int | None
) -> tuple[list[Priced], Ledger, str | None]:
    """The sales in the order they were given, what is held after all of them, and what is wrong with them.

    They are worked out oldest first, because each one leaves less for those after it.
    """
    trades, done = list(trades), {}
    for place, sale in sorted(enumerate(sales), key=lambda pair: pair[1].date):
        if (found := _price(prices, sale)) is None:
            done[place] = Priced(sale, problem=_no_price(asset, sale))
            continue
        held = ZERO
        if sale.everything:
            try:
                held = replay(trades).units_on(found[0])
            except NotEnoughUnits as short:
                held = short.held
            if not held:
                problem = f"Nothing is held on {sale.date:%d %b %Y}, so nothing can be sold. Check the date."
                done[place] = Priced(sale, problem=problem)
                continue
        txn = asset.sell(user_id, sale, held, *found, into)
        trades.append(asset.as_trade(txn, -(len(trades) + 1)))
        done[place] = Priced(sale, txn, found[0])
    priced = [done[place] for place in range(len(sales))]
    problem = next((item.problem for item in priced if item.problem), None)
    try:
        return priced, replay(trades), problem
    except NotEnoughUnits as short:
        return priced, Ledger(), problem or _short(short.on, short.wanted, short.held)


def _figures(priced: Priced) -> TradeFigures:
    if priced.txn is None:
        return TradeFigures(note=priced.problem)
    is_share = isinstance(priced.txn, StockTransactions)
    return TradeFigures(
        nav=priced.txn.price if is_share else priced.txn.nav,
        nav_date=priced.price_date,
        amount=_received(priced.txn),
        units=Decimal(priced.txn.quantity) if is_share else priced.txn.units,
    )


def totals(asset: Asset, user_id: int, bought: Sequence[Txn], sales: Sequence[SaleIn]) -> TradeTotals:
    """What is held with purchases that aren't saved yet. A sale can also be of what the user had before,
    so that only counts when something is sold."""
    earlier = asset.owned(user_id) if sales else []
    trades = [*earlier, *(asset.as_trade(txn, -number) for number, txn in enumerate(bought, start=1))]
    priced, ledger, problem = _sell(asset, user_id, sales, trades, _prices(asset, sales), None)
    return TradeTotals(
        invested=ledger.cost,
        units=ledger.units,
        sold=sum((_received(item.txn) for item in priced if item.txn), ZERO),
        with_earlier=bool(earlier),
        trades=[_figures(item) for item in priced],
        problem=problem,
    )


def sell(db: Session, asset: Asset, user_id: int, sales: Sequence[SaleIn], into: int | None) -> None:
    """Adds sales of what is saved already. The caller commits."""
    prices = _prices(asset, sales)
    db.flush()
    priced, _, problem = _sell(asset, user_id, sales, asset.owned(user_id), prices, into)
    if problem:
        raise InvalidRequest(problem)
    db.add_all([item.txn for item in priced])
    asset.settle(user_id)


# ---------- A list of trades without a SIP ----------


def _buy(asset: Asset, user_id: int, trades: Sequence[TradeIn], prices: PriceSeries, account_id: int | None):
    """Each purchase follows the same rules as one of a SIP."""
    result = []
    for trade in trades:
        if (found := _price(prices, trade)) is None:
            result.append(Priced(trade, problem=_no_price(asset, trade)))
            continue
        units = asset.closest(trade.units)
        order = SIPS(user_id=user_id, amount=trade.amount, quantity=None if trade.amount else units)
        item = SipInstallments(purchase_date=trade.date, custom_nav=trade.nav, custom_units=units)
        problem = asset.overspent(order, item, found[1], found[0])
        txn = None if problem else asset.buy(order, item, *found, account_id)
        if txn is None and not problem:
            problem = sip_assets.too_little(asset, trade.amount, found[1])
        result.append(Priced(trade, txn, found[0], problem))
    return result


def _split(details: TradesIn) -> tuple[list[TradeIn], list[TradeIn]]:
    return [item for item in details.trades if item.kind == "BUY"], [
        item for item in details.trades if item.kind == "SELL"
    ]


def list_totals(db: Session, user_id: int, details: TradesIn) -> TradeTotals:
    """What the user will have of it, together with what they have now. Nothing is saved."""
    asset = sip_assets.of_plan(db, details)
    buys, sales = _split(details)
    prices = _prices(asset, details.trades)
    bought = _buy(asset, user_id, buys, prices, None)
    earlier = asset.owned(user_id)
    new = [asset.as_trade(item.txn, -number) for number, item in enumerate(bought, start=1) if item.txn]
    sold, ledger, problem = _sell(asset, user_id, sales, [*earlier, *new], prices, None)
    each = {id(item.given): _figures(item) for item in [*bought, *sold]}
    return TradeTotals(
        invested=ledger.cost,
        units=ledger.units,
        sold=sum((_received(item.txn) for item in sold if item.txn), ZERO),
        with_earlier=bool(earlier),
        trades=[each[id(trade)] for trade in details.trades],
        problem=next((item.problem for item in bought if item.problem), None) or problem,
    )


def add_list(db: Session, user_id: int, details: TradesIn) -> None:
    """All of them or none."""
    account_service.check_link(db, user_id, details.account_id)
    asset = sip_assets.of_plan(db, details)
    buys, sales = _split(details)
    prices = _prices(asset, details.trades)
    lock_user(db, user_id)
    bought = _buy(asset, user_id, buys, prices, details.account_id)
    if problem := next((item.problem for item in bought if item.problem), None):
        raise InvalidRequest(problem)
    db.add_all([item.txn for item in bought])
    if sales:
        sell(db, asset, user_id, sales, details.account_id)
    else:
        asset.settle(user_id)
    if details.voice_request_id is not None:
        voice_request_service.mark_saved(db, user_id, details.voice_request_id)
    db.commit()
