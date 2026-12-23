from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.categories import (
    CategoryChange,
    CategoryIn,
    CategoryKind,
    CategoryOut,
    RuleIn,
    RulePage,
    RuleSaved,
    SuggestionOut,
)
from app.schemas.ids import CategoryId, RuleId
from app.services import category_service

router = APIRouter(tags=["Categories and rules"], route_class=PublicIdRoute)


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(user: CurrentUser, db: DbSession):
    return category_service.list_all(db, user.id)


@router.post("/categories", response_model=CategoryOut, status_code=201)
def add_category(details: CategoryIn, user: CurrentUser, db: DbSession):
    return category_service.add(db, user.id, details)


@router.get("/categories/suggestion", response_model=SuggestionOut)
def suggest_category(
    user: CurrentUser,
    db: DbSession,
    payee: Annotated[str, Query(max_length=200)] = "",
    note: Annotated[str, Query(max_length=200)] = "",
    kind: CategoryKind = "EXPENSE",
):
    """The category for a payee, or that the user has to be asked."""
    return category_service.suggest(db, user.id, kind, payee, note)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def change_category(category_id: CategoryId, details: CategoryChange, user: CurrentUser, db: DbSession):
    """Rename, hide or show. Past transactions keep the category."""
    return category_service.change(db, user.id, category_id, details)


@router.get("/rules", response_model=RulePage)
def list_rules(
    user: CurrentUser,
    db: DbSession,
    q: Annotated[str, Query(max_length=100)] = "",
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """What the user answered about payees, and their own keywords."""
    return category_service.list_rules(db, user.id, q, limit, offset)


@router.post("/rules", response_model=RuleSaved, status_code=201)
def add_rule(details: RuleIn, user: CurrentUser, db: DbSession):
    return category_service.save_rule(db, user.id, details)


@router.put("/rules/{rule_id}", response_model=RuleSaved)
def change_rule(rule_id: RuleId, details: RuleIn, user: CurrentUser, db: DbSession):
    return category_service.save_rule(db, user.id, details, rule_id)


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(rule_id: RuleId, user: CurrentUser, db: DbSession):
    """Past transactions keep the category it gave them."""
    category_service.delete_rule(db, user.id, rule_id)
