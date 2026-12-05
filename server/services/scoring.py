from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from functools import lru_cache
from operator import and_
from shlex import join
from typing import Optional
import requests
import json
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload
import re
import models, schemas


def get_match_lock_reason(match: models.Match, now_utc: Optional[datetime] = None) -> Optional[str]:
    """
    Returns None if the match is still open for predictions, or the lock reason:
      - 'ft'   : match is full time
      - 'goal' : at least one goal has been scored
      - 'time' : 15 minutes past kickoff_time
    """
    if now_utc is None:
        now_utc = datetime.now(ZoneInfo("UTC"))

    if match.status == models.Status.FT:
        return "ft"

    if (match.home_score or 0) + (match.away_score or 0) > 0:
        return "goal"

    if match.kickoff_time is not None:
        ko = match.kickoff_time
        if ko.tzinfo is None:
            ko = ko.replace(tzinfo=ZoneInfo("UTC"))
        if now_utc >= ko + timedelta(minutes=15):
            return "time"

    return None


def is_match_locked(match: models.Match, now_utc: Optional[datetime] = None) -> bool:
    return get_match_lock_reason(match, now_utc=now_utc) is not None


def main():
    pass

@lru_cache(maxsize=None)
def evaluate_score(true_home: int, true_away: int, prediction_home: int, prediction_away: int):
    # Fallback missing predictions to a baseline default of 3-3
    if prediction_home is None: 
        prediction_home = 4
    if prediction_away is None: 
        prediction_away = 4
      
    # Determine actual match outcome
    if true_home > true_away:
        result = "home"
    elif true_away > true_home:
        result = "away"
    else:
        result = "draw"

    # Determine predicted match outcome
    if prediction_home > prediction_away:
        prediction_result = "home"
    elif prediction_away > prediction_home:
        prediction_result = "away"
    else:
        prediction_result = "draw"

    # =================================================================
    # SCENARIO 1: PERFECT MATCH (EXACT SCORELINE CAPTURED)
    # =================================================================
    if true_home == prediction_home and true_away == prediction_away:
        # High-scoring bonanza rule (Over 4.5 total goals) -> Return 12 points instantly
        if true_home + true_away >= 5:
            return 12
        
        # Standard perfect prediction -> Return 7 points instantly
        return 7
    
    # =================================================================
    # SCENARIO 2: PARTIAL MATCH (SCORE WRONG, BUT OUTCOME TRACED)
    # =================================================================
    total = 0
    
    # Correctly guessed the match result (1, X, 2) -> Add 2 points
    if result == prediction_result:
        total += 2
        # Correctly guessed the exact goal discrepancy (e.g., predicted 2-0, ended 3-1) -> Add 1 point
        if abs(true_home - true_away) == abs(prediction_home - prediction_away):
            total += 1
        
    # Individual team goal counter checks
    if true_home == prediction_home:
        total += 1
    if true_away == prediction_away:
        total += 1
      
    return total

def finalize(league_id: int, db: Session):
    unfinalized_predictions = (
        db.query(models.Prediction)
        .join(models.Match) 
        .options(joinedload(models.Prediction.match))
        .filter(
            models.Match.league_id == league_id,
            models.Match.status == models.Status.FT,
            models.Prediction.points.is_(None)
        )
        .all()
    )
    
    for prediction in unfinalized_predictions:
        mult = prediction.match.multiplier if prediction.match.multiplier is not None else 1
        prediction.points = evaluate_score(
            prediction.match.home_score,
            prediction.match.away_score,
            prediction.home_pred,
            prediction.away_pred,
        ) * mult
    
    db.commit()
    return len(unfinalized_predictions)


def regrade_match_predictions(match: models.Match, db: Session) -> int:
    predictions = db.query(models.Prediction).filter(models.Prediction.match_id == match.id).all()
    mult = match.multiplier if match.multiplier is not None else 1
    has_score = match.home_score is not None and match.away_score is not None

    for pred in predictions:
        if not has_score:
            pred.points = None
        else:
            pred.points = evaluate_score(
                match.home_score,
                match.away_score,
                pred.home_pred,
                pred.away_pred,
            ) * mult
    return len(predictions)

if __name__ == "__main__":
    main()