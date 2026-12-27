from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.goals import (
    ChoicePage,
    DoneIn,
    GoalDetail,
    GoalIn,
    GoalOfOut,
    GoalOut,
    GoalPage,
    GoalPreview,
    OrderIn,
    ReturnsIn,
    ReturnsOut,
    SoldIn,
)
from app.schemas.ids import GoalId, GoalLinkId
from app.schemas.pages import Paging
from app.services import goal_service

router = APIRouter(prefix="/goals", tags=["Goals"], route_class=PublicIdRoute)

Text = Annotated[str, Query(max_length=100)]


@router.get("", response_model=GoalPage)
def list_goals(user: CurrentUser, db: DbSession, paging: Paging):
    """The most important goal first, each with whether it is on track."""
    return goal_service.list_page(db, user.id, paging)


@router.post("", response_model=GoalDetail, status_code=201)
def add_goal(details: GoalIn, user: CurrentUser, db: DbSession):
    return goal_service.detail(db, user.id, goal_service.add(db, user.id, details))


@router.post("/preview", response_model=GoalOut)
def preview_goal(details: GoalPreview, user: CurrentUser, db: DbSession):
    """Whether it would be on track, before anything is saved."""
    return goal_service.preview(db, user.id, details)


@router.get("/choices", response_model=ChoicePage)
def list_choices(user: CurrentUser, db: DbSession, paging: Paging, text: Text = "", goal_id: GoalId | None = None):
    """What can count for a goal, and how much of each is free."""
    return goal_service.choices(db, user.id, paging, text, goal_id)


@router.get("/of", response_model=list[GoalOfOut])
def list_goals_of(user: CurrentUser, db: DbSession, asset_type: Text, ref: Text):
    """The goals that one fund, stock or other investment counts for."""
    return goal_service.of_investment(db, user.id, asset_type, ref)


@router.get("/returns", response_model=ReturnsOut)
def get_returns(user: CurrentUser, db: DbSession):
    """What the user expects each kind of investment to bring a year."""
    return goal_service.returns(db, user.id)


@router.put("/returns", status_code=204)
def set_returns(details: ReturnsIn, user: CurrentUser, db: DbSession):
    goal_service.set_returns(db, user.id, details)


@router.put("/order", status_code=204)
def set_order(details: OrderIn, user: CurrentUser, db: DbSession):
    goal_service.set_order(db, user.id, details.ids)


@router.post("/links/{link_id}/sold", status_code=204)
def answer_sale(link_id: GoalLinkId, details: SoldIn, user: CurrentUser, db: DbSession):
    """Say where the money went after a part of a linked investment was sold."""
    goal_service.answer_sale(db, user.id, link_id, details.account_id)


@router.get("/{goal_id}", response_model=GoalDetail)
def get_goal(goal_id: GoalId, user: CurrentUser, db: DbSession):
    return goal_service.detail(db, user.id, goal_id)


@router.put("/{goal_id}", status_code=204)
def change_goal(goal_id: GoalId, details: GoalIn, user: CurrentUser, db: DbSession):
    goal_service.change(db, user.id, goal_id, details)


@router.put("/{goal_id}/done", status_code=204)
def set_done(goal_id: GoalId, details: DoneIn, user: CurrentUser, db: DbSession):
    goal_service.set_done(db, user.id, goal_id, details.done)


@router.delete("/{goal_id}", status_code=204)
def delete_goal(goal_id: GoalId, user: CurrentUser, db: DbSession):
    goal_service.delete(db, user.id, goal_id)
