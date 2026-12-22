"""Lists are sent in pages. No endpoint sends every row at once."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Query
from pydantic import BaseModel

PAGE_SIZE = 30


@dataclass(frozen=True)
class PageRequest:
    limit: int = PAGE_SIZE
    offset: int = 0


def _page_request(
    limit: Annotated[int, Query(ge=1, le=PAGE_SIZE)] = PAGE_SIZE, offset: Annotated[int, Query(ge=0)] = 0
) -> PageRequest:
    return PageRequest(limit, offset)


Paging = Annotated[PageRequest, Depends(_page_request)]


class Page[Row](BaseModel):
    total: int
    items: list[Row]


def cut[Row](rows: Sequence[Row], paging: PageRequest) -> Page[Row]:
    """One page of a list that had to be worked out as a whole."""
    return Page(total=len(rows), items=rows[paging.offset : paging.offset + paging.limit])
