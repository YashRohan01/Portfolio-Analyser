"""The ids of rows, as they go in and out of the API.

Outside, a row is known by its public id: random text that says nothing about how many rows there are or whose they
are. Inside, services work with the row's number. app/routers/public_ids.py swaps one for the other.
"""

from typing import Annotated, Any

from pydantic import PlainSerializer, PlainValidator, WithJsonSchema


class PublicId(str):
    """What the browser sent for a row. It is swapped for the row's number before a service sees it."""

    table: str
    label: str


class RowId(int):
    """The number of a row, on its way out. It can't be sent before `public` is filled in."""

    table: str
    public: str | None = None

    @classmethod
    def of(cls, table: str, number: int) -> "RowId":
        row = cls(number)
        row.table = table
        return row


def _write(value: Any) -> str:
    public = value.public if isinstance(value, RowId) else value
    if not isinstance(public, str):
        raise ValueError("The number of a row can't be sent out. Does its router use PublicIdRoute?")
    return public


_AS_TEXT = PlainSerializer(_write, return_type=str, when_used="json")


def row_id(table: str, label: str) -> Any:
    """The type of a field, path or query value that names a row of this table."""

    def read(value: Any) -> int | str:
        if isinstance(value, RowId | PublicId):
            return value
        if isinstance(value, str):
            given = PublicId(value)
            given.table, given.label = table, label
            return given
        if isinstance(value, int) and not isinstance(value, bool):
            return RowId.of(table, value)
        raise ValueError("Choose one from the list")

    return Annotated[int, PlainValidator(read), _AS_TEXT, WithJsonSchema({"type": "string"})]


def _read_ref(value: Any) -> str | RowId:
    if isinstance(value, str | RowId):
        return value
    raise ValueError("A plain number doesn't say which table it belongs to")


# For a list whose rows come from several tables: an id from another answer, a public id, a scheme code or a symbol
Ref = Annotated[str, PlainValidator(_read_ref), _AS_TEXT, WithJsonSchema({"type": "string"})]

AccountId = row_id("accounts", "Account")
CategoryId = row_id("categories", "Category")
EntryId = row_id("account_entries", "Transaction")
RuleId = row_id("payee_rules", "Rule")
SipId = row_id("sips", "SIP")
InstallmentId = row_id("sip_installments", "Purchase")
TransactionId = row_id("transactions", "Transaction")
StockTransactionId = row_id("stock_transactions", "Transaction")
InvestmentId = row_id("investments", "Investment")
InvestmentEntryId = row_id("investment_entries", "Entry")
LoanId = row_id("loans", "Loan")
RecurringId = row_id("recurring_payments", "Recurring payment")
GoalId = row_id("goals", "Goal")
GoalLinkId = row_id("goal_links", "Investment")
StatementId = row_id("statement_imports", "Statement")
StatementLineId = row_id("statement_lines", "Line")
ActivityId = row_id("activities", "Activity")
VoiceRequestId = row_id("voice_requests", "Voice request")
