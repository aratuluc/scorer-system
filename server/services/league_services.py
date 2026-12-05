from datetime import datetime
from zoneinfo import ZoneInfo
from collections import defaultdict
from typing import Optional
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload
from fastapi import HTTPException

import models, schemas
from services import scoring, csv_handler


def handle_unset_fix(league_id: int, db: Session, payload: dict):
    new_real_predictions = []
    affected_weeks = set()
    for staging_id, unset_id in payload.items():
        staging_match = db.query(models.StagingMatch).filter(models.StagingMatch.id == int(staging_id)).first()
        unset_match = db.query(models.Match).filter(models.Match.id == int(unset_id)).first()

        if not staging_match or not unset_match:
            continue
        if staging_match.league_id != league_id or unset_match.league_id != league_id:
            continue

        unset_match.scored_week = staging_match.scored_week
        if staging_match.scored_week:
            affected_weeks.add(staging_match.scored_week)

        existing_preds = {
            p.player_id: p
            for p in db.query(models.Prediction).filter(models.Prediction.match_id == unset_match.id).all()
        }
        mult = unset_match.multiplier if unset_match.multiplier is not None else 1
        has_score = unset_match.home_score is not None and unset_match.away_score is not None

        for staging_pred in staging_match.staging_predictions:
            pts = (
                scoring.evaluate_score(
                    unset_match.home_score,
                    unset_match.away_score,
                    staging_pred.home_pred,
                    staging_pred.away_pred,
                ) * mult
                if has_score
                else None
            )
            if staging_pred.player_id in existing_preds:
                ep = existing_preds[staging_pred.player_id]
                ep.home_pred = staging_pred.home_pred
                ep.away_pred = staging_pred.away_pred
                ep.points = pts
            else:
                new_pred = models.Prediction(
                    player_id=staging_pred.player_id,
                    match_id=unset_match.id,
                    home_pred=staging_pred.home_pred,
                    away_pred=staging_pred.away_pred,
                    points=pts,
                )
                new_real_predictions.append(new_pred)
        db.delete(staging_match)

    db.add_all(new_real_predictions)
    db.commit()
    return {"fixed": len(new_real_predictions), "affected_weeks": sorted(affected_weeks)}


def _fetch_week_alias_map(league_id: int, db: Session) -> dict[int, str]:
    rows = (
        db.query(models.Week.id, models.LeagueLink.alias, models.LeagueLink.link)
        .join(models.LeagueLink, models.Week.league_link_id == models.LeagueLink.id)
        .filter(models.LeagueLink.league_id == league_id)
        .all()
    )
    return {w_id: (alias or link) for w_id, alias, link in rows}


def get_gameweeks_summary(league_id: int, db: Session) -> list[schemas.GameweekSummary]:
    exists = db.query(models.League.id).filter(models.League.id == league_id).first()
    if not exists:
        raise HTTPException(404, "League not found")

    total_players = (
        db.query(func.count(models.Player.id))
        .filter(models.Player.league_id == league_id)
        .scalar()
        or 0
    )

    scored_matches = (
        db.query(models.Match)
        .filter(
            models.Match.league_id == league_id,
            models.Match.scored_week.isnot(None),
            models.Match.scored_week > 0,
        )
        .order_by(models.Match.scored_week.asc(), models.Match.kickoff_time.asc(), models.Match.id.asc())
        .all()
    )
    if not scored_matches:
        return []

    week_alias_map = _fetch_week_alias_map(league_id, db)

    # Pure SQL GROUP BY counts instead of hydrating thousands of Prediction ORM rows
    match_pred_rows = (
        db.query(
            models.Prediction.match_id,
            func.count(func.distinct(models.Prediction.player_id)),
        )
        .join(models.Match, models.Prediction.match_id == models.Match.id)
        .join(models.Player, models.Prediction.player_id == models.Player.id)
        .filter(
            models.Match.league_id == league_id,
            models.Player.league_id == league_id,
            models.Match.scored_week > 0,
        )
        .group_by(models.Prediction.match_id)
        .all()
    )
    pred_count_by_match = {m_id: cnt for m_id, cnt in match_pred_rows}

    week_pred_rows = (
        db.query(
            models.Match.scored_week,
            func.count(func.distinct(models.Prediction.player_id)),
        )
        .join(models.Prediction, models.Prediction.match_id == models.Match.id)
        .join(models.Player, models.Prediction.player_id == models.Player.id)
        .filter(
            models.Match.league_id == league_id,
            models.Player.league_id == league_id,
            models.Match.scored_week > 0,
        )
        .group_by(models.Match.scored_week)
        .all()
    )
    pred_count_by_week = {w_num: cnt for w_num, cnt in week_pred_rows}

    grouped: dict[int, list[models.Match]] = defaultdict(list)
    for m in scored_matches:
        grouped[m.scored_week].append(m)

    summaries: list[schemas.GameweekSummary] = []
    for week_num in sorted(grouped.keys()):
        match_infos: list[schemas.GameweekMatchInfo] = []
        for m in grouped[week_num]:
            base_info = csv_handler.build_candidate_match_info(m, week_alias_map)
            match_infos.append(
                schemas.GameweekMatchInfo(
                    **base_info.model_dump(),
                    prediction_count=pred_count_by_match.get(m.id, 0),
                    total_players=total_players,
                )
            )

        summaries.append(
            schemas.GameweekSummary(
                week_num=week_num,
                matches=match_infos,
                players_predicted_count=pred_count_by_week.get(week_num, 0),
                total_players=total_players,
            )
        )

    return summaries


def get_enriched_matches(league_id: int, db: Session) -> list[schemas.GameweekMatchInfo]:
    exists = db.query(models.League.id).filter(models.League.id == league_id).first()
    if not exists:
        raise HTTPException(404, "League not found")

    total_players = (
        db.query(func.count(models.Player.id))
        .filter(models.Player.league_id == league_id)
        .scalar()
        or 0
    )

    matches = (
        db.query(models.Match)
        .filter(models.Match.league_id == league_id)
        .order_by(models.Match.kickoff_time.asc(), models.Match.id.asc())
        .all()
    )
    if not matches:
        return []

    week_alias_map = _fetch_week_alias_map(league_id, db)

    match_pred_rows = (
        db.query(
            models.Prediction.match_id,
            func.count(func.distinct(models.Prediction.player_id)),
        )
        .join(models.Match, models.Prediction.match_id == models.Match.id)
        .join(models.Player, models.Prediction.player_id == models.Player.id)
        .filter(
            models.Match.league_id == league_id,
            models.Player.league_id == league_id,
        )
        .group_by(models.Prediction.match_id)
        .all()
    )
    pred_count_by_match = {m_id: cnt for m_id, cnt in match_pred_rows}

    # Deduplicate scraped fixtures by (normalized home, normalized away, fixture_week)
    # preferring rows that already have scored_week, predictions, week_id, or scores
    deduped_scraped: dict[tuple[str, str, int], models.Match] = {}
    manual_list: list[models.Match] = []

    def _match_priority(m: models.Match) -> tuple:
        return (
            1 if m.scored_week is not None else 0,
            pred_count_by_match.get(m.id, 0),
            1 if m.week_id is not None else 0,
            1 if m.home_score is not None else 0,
            m.id,
        )

    for m in matches:
        is_manual = m.week_id is None and m.fixture_week == 0
        if is_manual:
            manual_list.append(m)
            continue
        key = (
            csv_handler.normalize_to_ascii(m.home_team),
            csv_handler.normalize_to_ascii(m.away_team),
            m.fixture_week,
        )
        prev = deduped_scraped.get(key)
        if prev is None or _match_priority(m) > _match_priority(prev):
            deduped_scraped[key] = m

    final_matches = sorted(
        list(deduped_scraped.values()) + manual_list,
        key=lambda x: (x.kickoff_time, x.id),
    )

    return [
        schemas.GameweekMatchInfo(
            **csv_handler.build_candidate_match_info(m, week_alias_map).model_dump(),
            prediction_count=pred_count_by_match.get(m.id, 0),
            total_players=total_players,
        )
        for m in final_matches
    ]


def deduplicate_league_matches(league_id: int, db: Session) -> dict:
    """
    Safely merges duplicate scraped Match rows sharing (home_team, away_team, fixture_week),
    preserving predictions, scored_week, scores, week_id, and multipliers on the survivor row.
    """
    all_matches = (
        db.query(models.Match)
        .options(selectinload(models.Match.predictions))
        .filter(models.Match.league_id == league_id)
        .all()
    )
    groups: dict[tuple[str, str, int], list[models.Match]] = defaultdict(list)
    for m in all_matches:
        if m.week_id is None and m.fixture_week == 0:
            continue
        key = (
            csv_handler.normalize_to_ascii(m.home_team),
            csv_handler.normalize_to_ascii(m.away_team),
            m.fixture_week,
        )
        groups[key].append(m)

    removed_matches = 0
    transferred_preds = 0
    affected_weeks = set()

    for _, group in groups.items():
        if len(group) <= 1:
            continue

        group.sort(
            key=lambda m: (
                1 if m.scored_week is not None else 0,
                len(m.predictions),
                1 if m.week_id is not None else 0,
                1 if m.home_score is not None else 0,
                m.id,
            ),
            reverse=True,
        )
        survivor = group[0]
        survivor_preds = {p.player_id: p for p in survivor.predictions}

        for dup in group[1:]:
            if survivor.scored_week is None and dup.scored_week is not None:
                survivor.scored_week = dup.scored_week
            if dup.scored_week:
                affected_weeks.add(dup.scored_week)
            if survivor.scored_week:
                affected_weeks.add(survivor.scored_week)
            if survivor.week_id is None and dup.week_id is not None:
                survivor.week_id = dup.week_id
            if survivor.home_score is None and dup.home_score is not None:
                survivor.home_score = dup.home_score
                survivor.away_score = dup.away_score
                survivor.status = dup.status
            if (survivor.multiplier or 1) == 1 and (dup.multiplier or 1) > 1:
                survivor.multiplier = dup.multiplier

            for dp in list(dup.predictions):
                if dp.player_id not in survivor_preds:
                    new_p = models.Prediction(
                        player_id=dp.player_id,
                        match_id=survivor.id,
                        home_pred=dp.home_pred,
                        away_pred=dp.away_pred,
                        points=dp.points,
                    )
                    db.add(new_p)
                    survivor_preds[dp.player_id] = new_p
                    transferred_preds += 1
            dup.predictions.clear()
            db.delete(dup)
            removed_matches += 1

        scoring.regrade_match_predictions(survivor, db)

    db.commit()
    return {
        "duplicates_removed": removed_matches,
        "predictions_merged": transferred_preds,
        "affected_weeks": sorted(affected_weeks),
    }


def create_manual_match(
    league_id: int, payload: schemas.ManualMatchCreate, db: Session
) -> models.Match:
    lg = db.get(models.League, league_id)
    if not lg:
        raise HTTPException(404, "League not found")

    home_clean = payload.home_team.strip()
    away_clean = payload.away_team.strip()
    if not home_clean or not away_clean:
        raise HTTPException(400, "Home and away team names are required.")

    status = payload.status
    if payload.home_score is not None and payload.away_score is not None and status == models.Status.NS:
        status = models.Status.FT

    new_match = models.Match(
        league_id=league_id,
        fixture_week=0,
        week_id=None,
        home_team=home_clean,
        away_team=away_clean,
        scored_week=payload.scored_week,
        multiplier=max(1, payload.multiplier or 1),
        kickoff_time=payload.kickoff_time or datetime.now(ZoneInfo("UTC")),
        home_score=payload.home_score,
        away_score=payload.away_score,
        status=status,
    )
    db.add(new_match)
    db.commit()
    db.refresh(new_match)
    return new_match


def update_match_admin(
    league_id: int, match_id: int, payload: schemas.MatchAdminUpdate, db: Session
) -> tuple[models.Match, list[int]]:
    match = (
        db.query(models.Match)
        .filter(models.Match.id == match_id, models.Match.league_id == league_id)
        .first()
    )
    if not match:
        raise HTTPException(404, "Match not found in this league.")

    affected_weeks = set()
    if match.scored_week:
        affected_weeks.add(match.scored_week)

    needs_regrade = False

    if payload.clear_scored_week:
        match.scored_week = None
    elif payload.scored_week is not None:
        match.scored_week = payload.scored_week if payload.scored_week > 0 else None
        if match.scored_week:
            affected_weeks.add(match.scored_week)

    if payload.multiplier is not None:
        new_mult = max(1, int(payload.multiplier))
        if match.multiplier != new_mult:
            match.multiplier = new_mult
            needs_regrade = True

    if payload.home_team is not None and payload.home_team.strip():
        match.home_team = payload.home_team.strip()
    if payload.away_team is not None and payload.away_team.strip():
        match.away_team = payload.away_team.strip()

    if payload.clear_score:
        match.home_score = None
        match.away_score = None
        match.status = models.Status.NS
        needs_regrade = True
    else:
        if payload.home_score is not None or payload.away_score is not None:
            if payload.home_score is None or payload.away_score is None:
                raise HTTPException(400, "Both home_score and away_score must be provided together.")
            match.home_score = payload.home_score
            match.away_score = payload.away_score
            if payload.status is None and match.status == models.Status.NS:
                match.status = models.Status.FT
            needs_regrade = True

        if payload.status is not None:
            match.status = payload.status
            needs_regrade = True

    if needs_regrade:
        scoring.regrade_match_predictions(match, db)

    db.commit()
    db.refresh(match)
    return match, sorted(affected_weeks)


def delete_manual_match(league_id: int, match_id: int, db: Session) -> list[int]:
    match = (
        db.query(models.Match)
        .filter(models.Match.id == match_id, models.Match.league_id == league_id)
        .first()
    )
    if not match:
        raise HTTPException(404, "Match not found.")
    if not (match.week_id is None and match.fixture_week == 0):
        raise HTTPException(
            400,
            "Only manual matches can be deleted. For scraped Mackolik fixtures, unassign them from the Gameweek instead.",
        )

    affected = [match.scored_week] if match.scored_week else []
    db.delete(match)
    db.commit()
    return affected


def link_manual_match_to_scraped(
    league_id: int, manual_id: int, target_id: int, db: Session
) -> dict:
    if manual_id == target_id:
        raise HTTPException(400, "Cannot link a match to itself.")

    manual_match = (
        db.query(models.Match)
        .options(selectinload(models.Match.predictions))
        .filter(models.Match.id == manual_id, models.Match.league_id == league_id)
        .first()
    )
    target_match = (
        db.query(models.Match)
        .options(selectinload(models.Match.predictions))
        .filter(models.Match.id == target_id, models.Match.league_id == league_id)
        .first()
    )

    if not manual_match or not target_match:
        raise HTTPException(404, "Match not found in this league.")
    if not (manual_match.week_id is None and manual_match.fixture_week == 0):
        raise HTTPException(400, "Source match must be a manual match.")

    affected_weeks = set()
    if manual_match.scored_week:
        affected_weeks.add(manual_match.scored_week)
        target_match.scored_week = manual_match.scored_week
    if target_match.scored_week:
        affected_weeks.add(target_match.scored_week)

    if manual_match.multiplier and manual_match.multiplier > 1:
        target_match.multiplier = manual_match.multiplier

    target_preds_by_pid = {p.player_id: p for p in target_match.predictions}
    moved_count = 0
    for mp in list(manual_match.predictions):
        if mp.player_id not in target_preds_by_pid:
            new_p = models.Prediction(
                player_id=mp.player_id,
                match_id=target_match.id,
                home_pred=mp.home_pred,
                away_pred=mp.away_pred,
            )
            db.add(new_p)
            moved_count += 1

    db.delete(manual_match)
    db.flush()
    scoring.regrade_match_predictions(target_match, db)
    db.commit()

    return {
        "target_match_id": target_match.id,
        "predictions_transferred": moved_count,
        "affected_weeks": sorted(affected_weeks),
    }


def autofill_predictions_scoped(
    league_id: int, payload: Optional[schemas.AutofillRequest], db: Session
) -> dict:
    req = payload or schemas.AutofillRequest()
    league_db = (
        db.query(models.League)
        .options(selectinload(models.League.players))
        .filter(models.League.id == league_id)
        .first()
    )
    if not league_db:
        raise HTTPException(404, "League not found")

    query = db.query(models.Match).options(selectinload(models.Match.predictions)).filter(
        models.Match.league_id == league_id
    )

    if req.match_id is not None:
        query = query.filter(models.Match.id == req.match_id)
    elif req.scored_week is not None:
        query = query.filter(models.Match.scored_week == req.scored_week)
    else:
        query = query.filter(models.Match.scored_week.isnot(None))

    matches = query.all()
    all_player_ids = {player.id for player in league_db.players}

    filled = 0
    affected_weeks = set()

    for match in matches:
        if match.scored_week:
            affected_weeks.add(match.scored_week)
        predicted_player_ids = {pred.player_id for pred in match.predictions}
        mult = match.multiplier if match.multiplier is not None else 1
        has_score = match.home_score is not None and match.away_score is not None
        pts = (
            scoring.evaluate_score(
                match.home_score, match.away_score, req.home_pred, req.away_pred
            ) * mult
            if has_score
            else None
        )

        for p_id in all_player_ids:
            if p_id not in predicted_player_ids:
                db.add(
                    models.Prediction(
                        player_id=p_id,
                        match_id=match.id,
                        home_pred=req.home_pred,
                        away_pred=req.away_pred,
                        points=pts,
                    )
                )
                filled += 1

    db.commit()
    return {"filled": filled, "affected_weeks": sorted(affected_weeks)}


def merge_players(
    league_id: int, source_id: int, payload: schemas.PlayerMergeRequest, db: Session
) -> dict:
    if source_id == payload.target_player_id:
        raise HTTPException(400, "Cannot merge a player into themselves.")

    source = (
        db.query(models.Player)
        .options(selectinload(models.Player.predictions))
        .filter(models.Player.id == source_id, models.Player.league_id == league_id)
        .first()
    )
    target = (
        db.query(models.Player)
        .options(selectinload(models.Player.predictions))
        .filter(models.Player.id == payload.target_player_id, models.Player.league_id == league_id)
        .first()
    )
    if not source or not target:
        raise HTTPException(404, "Source or target player not found in this league.")

    target_match_preds = {p.match_id: p for p in target.predictions}
    moved_predictions = 0

    for sp in list(source.predictions):
        if sp.match_id not in target_match_preds:
            new_pred = models.Prediction(
                player_id=target.id,
                match_id=sp.match_id,
                home_pred=sp.home_pred,
                away_pred=sp.away_pred,
                points=sp.points,
            )
            db.add(new_pred)
            target_match_preds[sp.match_id] = new_pred
            moved_predictions += 1
        else:
            tp = target_match_preds[sp.match_id]
            if tp.home_pred is None and sp.home_pred is not None:
                tp.home_pred = sp.home_pred
                tp.away_pred = sp.away_pred
                tp.points = sp.points
    source.predictions.clear()

    # Transfer CustomPrediction entries if target lacks one
    source_custom = (
        db.query(models.CustomPrediction)
        .filter(models.CustomPrediction.player_id == source.id)
        .all()
    )
    target_custom_by_bet = {
        cp.custom_bet_id: cp
        for cp in db.query(models.CustomPrediction)
        .filter(models.CustomPrediction.player_id == target.id)
        .all()
    }
    for scp in source_custom:
        tcp = target_custom_by_bet.get(scp.custom_bet_id)
        if not tcp:
            scp.player_id = target.id
        else:
            if not tcp.prediction and scp.prediction:
                tcp.prediction = scp.prediction
                tcp.points = scp.points
            db.delete(scp)

    # Re-point any existing PlayerAlias rows from source -> target
    for pa in (
        db.query(models.PlayerAlias)
        .filter(models.PlayerAlias.league_id == league_id, models.PlayerAlias.player_id == source.id)
        .all()
    ):
        pa.player_id = target.id
        pa.player = target

    # Clean up cached LeaderboardRow entries referencing source so FK constraints pass cleanly
    db.query(models.LeaderboardRow).filter(models.LeaderboardRow.player_id == source.id).delete(
        synchronize_session=False
    )

    alias_created = False
    source_name = source.name
    if payload.save_alias and source_name and not source_name.strip().isdigit():
        if csv_handler.upsert_player_alias(db, league_id, source_name, target.id, target.name):
            alias_created = True
    elif payload.save_alias and source_name and source_name.strip().isdigit():
        # Still honor explicit save_alias if requested, though numeric IDs usually shouldn't be aliased
        pass

    db.flush()
    db.delete(source)
    db.commit()

    return {
        "merged_from": source_name,
        "merged_into": target.name,
        "predictions_transferred": moved_predictions,
        "alias_saved": alias_created,
    }
