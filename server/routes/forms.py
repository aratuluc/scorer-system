from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.orm import Session

from database import get_db
import schemas
from services import form_services, leaderboard_services

router = APIRouter()


@router.get("/{slug}", response_model=schemas.PublicFormView)
def get_public_form(slug: str, db: Session = Depends(get_db)):
    return form_services.get_public_form_by_slug(slug, db)


@router.post("/{slug}/submit", response_model=schemas.PublicFormSubmitReceipt)
def submit_public_form(
    slug: str,
    payload: schemas.PublicFormSubmitRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    receipt, should_rebuild = form_services.submit_public_form(slug, payload, db)
    if should_rebuild:
        background_tasks.add_task(
            leaderboard_services.rebuild_weeks_and_overall_wrapper,
            receipt.league_id,
            [receipt.week_num],
        )
    return receipt
