"""Per-purchase detail of anything that is bought and sold in units: funds, stocks and ETFs."""

from decimal import Decimal
from itertools import groupby

from app.calculations import returns
from app.calculations.ledger import Ledger
from app.schemas.holdings import OpenLotOut, SaleOut, SalePartOut
from app.schemas.ids import RowId
from app.schemas.pages import Page, PageRequest
from app.utils.dates import today


def open_lots(ledger: Ledger, price: Decimal, table: str) -> list[OpenLotOut]:
    """The purchases that are still held, newest first. `table` is where the ledger's trades are saved."""
    total_gain = sum((lot.units_left * (price - lot.price) for lot in ledger.open_lots), Decimal(0))
    result = []
    for lot in reversed(ledger.open_lots):
        held_days = (today() - lot.bought_on).days
        gain = lot.units_left * (price - lot.price)
        result.append(
            OpenLotOut(
                transaction_id=RowId.of(table, lot.trade_id),
                bought_on=lot.bought_on,
                held_days=held_days,
                units_bought=lot.units_bought,
                units_left=lot.units_left,
                buy_price=lot.price,
                value=lot.units_left * price,
                gain=gain,
                gain_per_unit=price - lot.price,
                share_of_gain=gain / total_gain if total_gain > 0 else None,
                yearly_return=returns.yearly_return(float(lot.price), float(price), held_days),
            )
        )
    return result


def sales(ledger: Ledger, table: str) -> list[SaleOut]:
    """Newest first, and so are the purchases behind each sale."""
    return [
        SaleOut(
            transaction_id=RowId.of(table, sale.trade_id),
            sold_on=sale.sold_on,
            units=sale.units,
            amount=sale.amount,
            average_cost_gain=sale.average_cost_gain,
            parts=[
                SalePartOut(
                    bought_on=part.bought_on,
                    held_days=part.held_days,
                    units=part.units,
                    buy_price=part.buy_price,
                    sell_price=part.sell_price,
                    gain=part.gain,
                    gain_per_unit=part.gain_per_unit,
                    yearly_return=returns.yearly_return(float(part.buy_price), float(part.sell_price), part.held_days),
                )
                for part in reversed(sale.parts)
            ],
        )
        for sale in reversed(ledger.sales)
    ]


def sales_page(sales: list[SaleOut], paging: PageRequest) -> Page[SaleOut]:
    """A sale can come from hundreds of purchases, so the page counts those rows and not the sales."""
    rows = [(sale, part) for sale in sales for part in sale.parts]
    shown = []
    for _, group in groupby(rows[paging.offset : paging.offset + paging.limit], key=lambda row: row[0].transaction_id):
        parts = list(group)
        shown.append(parts[0][0].model_copy(update={"parts": [part for _, part in parts]}))
    return Page(total=len(rows), items=shown)
