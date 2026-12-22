from fastapi import APIRouter, BackgroundTasks, Depends

from app.dependencies import require_admin
from app.services import daily_service

router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)])


@router.post("/run-daily-job", status_code=202)
def run_daily_job(background: BackgroundTasks) -> dict[str, str]:
    """Refresh NAVs and post due SIP purchases now, for example from a scheduled GitHub workflow."""
    background.add_task(daily_service.run)
    return {"status": "started"}
