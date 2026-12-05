from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import json
import secrets
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

import models, schemas
from services import csv_handler, scoring

SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def generate_unique_slug(db: Session, length: int = 8) -> str:
    for _ in range(20):
        candidate = "".join(secrets.choice(SLUG_ALPHABET) for _ in range(length))
        exists = (
            db.query(models.GameweekForm.id)
            .filter(models.GameweekForm.slug == candidate)
            .first()
        )
        if not exists:
            return candidate
    return secrets.token_urlsafe(8).lower().replace("-", "").replace("_", "")[:12]


def _fetch_week_alias_map(league_id: int, db: Session) -> Dict[int, str]:
    rows = (
        db.query(models.Week.id, models.LeagueLink.alias, models.LeagueLink.link)
        .join(models.LeagueLink, models.Week.league_link_id == models.LeagueLink.id)
        .filter(models.LeagueLink.league_id == league_id)
        .all()
    )
    return {w_id: (alias or link) for w_id, alias, link in rows}


def _to_public_form_match(
    match: models.Match,
    week_alias_map: Dict[int, str],
    now_utc: datetime,
) -> schemas.PublicFormMatch:
    is_manual = match.week_id is None and match.fixture_week == 0
    comp_alias = "Özel Maç" if is_manual else week_alias_map.get(match.week_id)
    reason = scoring.get_match_lock_reason(match, now_utc=now_utc)
    return schemas.PublicFormMatch(
        id=match.id,
        home_team=match.home_team,
        away_team=match.away_team,
        kickoff_time=match.kickoff_time,
        status=match.status,
        home_score=match.home_score,
        away_score=match.away_score,
        multiplier=match.multiplier if match.multiplier is not None else 1,
        competition_alias=comp_alias,
        is_manual=is_manual,
        is_locked=reason is not None,
        lock_reason=reason,
    )


def get_public_form_by_slug(slug: str, db: Session) -> schemas.PublicFormView:
    form = (
        db.query(models.GameweekForm)
        .filter(models.GameweekForm.slug == slug.strip().lower())
        .first()
    )
    if not form:
        raise HTTPException(404, "Tahmin formu bulunamadı.")

    league_row = (
        db.query(models.League.id, models.League.name, models.League.start_year)
        .filter(models.League.id == form.league_id)
        .first()
    )
    if not league_row:
        raise HTTPException(404, "Lig bulunamadı.")

    now_utc = datetime.now(ZoneInfo("UTC"))
    matches = (
        db.query(models.Match)
        .filter(
            models.Match.league_id == form.league_id,
            models.Match.scored_week == form.week_num,
        )
        .order_by(models.Match.kickoff_time.asc(), models.Match.id.asc())
        .all()
    )
    week_alias_map = _fetch_week_alias_map(form.league_id, db)

    players = (
        db.query(models.Player)
        .filter(models.Player.league_id == form.league_id)
        .order_by(models.Player.name.asc())
        .all()
    )

    match_ids = [m.id for m in matches]
    submitted_pids = set()
    if match_ids:
        rows = (
            db.query(func.distinct(models.Prediction.player_id))
            .filter(models.Prediction.match_id.in_(match_ids))
            .all()
        )
        submitted_pids = {r[0] for r in rows}

    aliases = (
        db.query(models.PlayerAlias.normalized_alias, models.PlayerAlias.player_id)
        .filter(models.PlayerAlias.league_id == form.league_id)
        .all()
    )

    return schemas.PublicFormView(
        slug=form.slug,
        league_id=form.league_id,
        league_name=f"{league_row.name.strip()} {league_row.start_year}",
        week_num=form.week_num,
        title=form.title,
        is_open=form.is_open,
        autofill_home=form.autofill_home,
        autofill_away=form.autofill_away,
        server_time=now_utc,
        matches=[_to_public_form_match(m, week_alias_map, now_utc) for m in matches],
        roster=[
            schemas.PublicRosterEntry(
                id=p.id,
                name=p.name,
                has_submitted=p.id in submitted_pids,
            )
            for p in players
        ],
        aliases=[
            schemas.PublicAliasEntry(normalized_alias=norm_a, player_id=p_id)
            for norm_a, p_id in aliases
        ],
    )


def submit_public_form(
    slug: str, payload: schemas.PublicFormSubmitRequest, db: Session
) -> Tuple[schemas.PublicFormSubmitReceipt, bool]:
    form = (
        db.query(models.GameweekForm)
        .filter(models.GameweekForm.slug == slug.strip().lower())
        .first()
    )
    if not form:
        raise HTTPException(404, "Tahmin formu bulunamadı.")

    if not form.is_open:
        raise HTTPException(400, "Bu haftanın tahmin formu yönetici tarafından kapatılmıştır.")

    league_row = (
        db.query(models.League.id, models.League.name, models.League.start_year)
        .filter(models.League.id == form.league_id)
        .first()
    )
    league_label = f"{league_row.name.strip()} {league_row.start_year}" if league_row else ""

    matches = (
        db.query(models.Match)
        .filter(
            models.Match.league_id == form.league_id,
            models.Match.scored_week == form.week_num,
        )
        .order_by(models.Match.kickoff_time.asc(), models.Match.id.asc())
        .all()
    )
    if not matches:
        raise HTTPException(400, "Bu formda henüz tahmin yapılacak maç bulunmuyor.")

    now_utc = datetime.now(ZoneInfo("UTC"))
    lock_reasons = {m.id: scoring.get_match_lock_reason(m, now_utc=now_utc) for m in matches}

    unlocked_ids = [m.id for m in matches if lock_reasons[m.id] is None]
    if not unlocked_ids:
        raise HTTPException(400, "Bu haftadaki tüm maçlar kilitlenmiştir.")

    submitted_map: Dict[int, Tuple[int, int]] = {
        item.match_id: (item.home_pred, item.away_pred) for item in payload.predictions
    }

    missing_unlocked = [m_id for m_id in unlocked_ids if m_id not in submitted_map]
    if missing_unlocked:
        raise HTTPException(400, "Lütfen kilitli olmayan tüm açık maçlar için skor girin.")

    raw_name_clean = payload.raw_name.strip()
    if not raw_name_clean:
        raise HTTPException(400, "Lütfen adınızı girin.")

    receipt_items: List[schemas.ReceiptItem] = []

    if payload.mode == "existing":
        if not payload.player_id:
            raise HTTPException(400, "Lütfen listeden oyuncunuzu seçin.")
        player = (
            db.query(models.Player)
            .filter(
                models.Player.id == payload.player_id,
                models.Player.league_id == form.league_id,
            )
            .first()
        )
        if not player:
            raise HTTPException(404, "Seçilen oyuncu bu ligde bulunamadı.")

        match_ids = [m.id for m in matches]
        existing_preds = {
            p.match_id: p
            for p in db.query(models.Prediction)
            .filter(
                models.Prediction.player_id == player.id,
                models.Prediction.match_id.in_(match_ids),
            )
            .all()
        }

        for m in matches:
            mult = m.multiplier if m.multiplier is not None else 1
            has_score = m.home_score is not None and m.away_score is not None
            is_locked = lock_reasons[m.id] is not None

            if not is_locked:
                h_pred, a_pred = submitted_map[m.id]
                note = None
            else:
                if m.id in existing_preds and existing_preds[m.id].home_pred is not None:
                    ep = existing_preds[m.id]
                    h_pred, a_pred = ep.home_pred, ep.away_pred
                    note = "preserved_previous"
                else:
                    h_pred, a_pred = form.autofill_home, form.autofill_away
                    note = "locked_autofill"

            pts = (
                scoring.evaluate_score(m.home_score, m.away_score, h_pred, a_pred) * mult
                if has_score
                else None
            )

            if m.id in existing_preds:
                if note != "preserved_previous":
                    existing_preds[m.id].home_pred = h_pred
                    existing_preds[m.id].away_pred = a_pred
                    existing_preds[m.id].points = pts
            else:
                db.add(
                    models.Prediction(
                        player_id=player.id,
                        match_id=m.id,
                        home_pred=h_pred,
                        away_pred=a_pred,
                        points=pts,
                    )
                )

            receipt_items.append(
                schemas.ReceiptItem(
                    match_id=m.id,
                    home_team=m.home_team,
                    away_team=m.away_team,
                    home_pred=h_pred,
                    away_pred=a_pred,
                    multiplier=mult,
                    note=note,
                )
            )

        db.commit()
        return (
            schemas.PublicFormSubmitReceipt(
                status="saved",
                player_name=player.name,
                league_id=form.league_id,
                league_name=league_label,
                week_num=form.week_num,
                items=receipt_items,
            ),
            True,
        )

    elif payload.mode == "new":
        norm_name = csv_handler.normalize_to_ascii(raw_name_clean)
        if not norm_name:
            raise HTTPException(400, "Geçerli bir oyuncu adı girin.")

        existing_pending = (
            db.query(models.PendingSubmission)
            .filter(
                models.PendingSubmission.form_id == form.id,
                models.PendingSubmission.normalized_name == norm_name,
            )
            .first()
        )
        prev_json: Dict[str, Dict[str, int]] = {}
        if existing_pending and existing_pending.predictions_json:
            try:
                prev_json = json.loads(existing_pending.predictions_json)
            except ValueError:
                prev_json = {}

        merged_json: Dict[str, Dict[str, int]] = {}
        for m in matches:
            mult = m.multiplier if m.multiplier is not None else 1
            is_locked = lock_reasons[m.id] is not None
            str_mid = str(m.id)

            if not is_locked:
                h_pred, a_pred = submitted_map[m.id]
                note = None
            else:
                if str_mid in prev_json:
                    h_pred = int(prev_json[str_mid]["home_pred"])
                    a_pred = int(prev_json[str_mid]["away_pred"])
                    note = "preserved_previous"
                else:
                    h_pred, a_pred = form.autofill_home, form.autofill_away
                    note = "locked_autofill"

            merged_json[str_mid] = {"home_pred": h_pred, "away_pred": a_pred}
            receipt_items.append(
                schemas.ReceiptItem(
                    match_id=m.id,
                    home_team=m.home_team,
                    away_team=m.away_team,
                    home_pred=h_pred,
                    away_pred=a_pred,
                    multiplier=mult,
                    note=note,
                )
            )

        serialized = json.dumps(merged_json)
        if existing_pending:
            existing_pending.raw_name = raw_name_clean
            existing_pending.predictions_json = serialized
            existing_pending.submitted_at = now_utc
        else:
            db.add(
                models.PendingSubmission(
                    form_id=form.id,
                    raw_name=raw_name_clean,
                    normalized_name=norm_name,
                    predictions_json=serialized,
                    submitted_at=now_utc,
                )
            )

        db.commit()
        return (
            schemas.PublicFormSubmitReceipt(
                status="pending_approval",
                player_name=raw_name_clean,
                league_id=form.league_id,
                league_name=league_label,
                week_num=form.week_num,
                items=receipt_items,
            ),
            False,
        )

    else:
        raise HTTPException(400, "Geçersiz gönderim modu.")


# =====================================================================
# ADMIN FORM BUILDER & SUBMISSION TRACKER SERVICES
# =====================================================================

def list_league_forms(league_id: int, db: Session) -> List[schemas.FormListItem]:
    forms = (
        db.query(models.GameweekForm)
        .filter(models.GameweekForm.league_id == league_id)
        .order_by(models.GameweekForm.week_num.desc())
        .all()
    )
    if not forms:
        return []

    total_players = (
        db.query(func.count(models.Player.id))
        .filter(models.Player.league_id == league_id)
        .scalar()
        or 0
    )

    match_counts = dict(
        db.query(models.Match.scored_week, func.count(models.Match.id))
        .filter(
            models.Match.league_id == league_id,
            models.Match.scored_week.isnot(None),
        )
        .group_by(models.Match.scored_week)
        .all()
    )

    sub_counts = dict(
        db.query(
            models.Match.scored_week,
            func.count(func.distinct(models.Prediction.player_id)),
        )
        .join(models.Prediction, models.Prediction.match_id == models.Match.id)
        .join(models.Player, models.Prediction.player_id == models.Player.id)
        .filter(
            models.Match.league_id == league_id,
            models.Player.league_id == league_id,
            models.Match.scored_week.isnot(None),
        )
        .group_by(models.Match.scored_week)
        .all()
    )

    pending_counts = dict(
        db.query(models.PendingSubmission.form_id, func.count(models.PendingSubmission.id))
        .filter(models.PendingSubmission.form_id.in_([f.id for f in forms]))
        .group_by(models.PendingSubmission.form_id)
        .all()
    )

    return [
        schemas.FormListItem(
            id=f.id,
            league_id=f.league_id,
            week_num=f.week_num,
            slug=f.slug,
            title=f.title,
            is_open=f.is_open,
            autofill_home=f.autofill_home,
            autofill_away=f.autofill_away,
            match_count=match_counts.get(f.week_num, 0),
            submitted_count=sub_counts.get(f.week_num, 0),
            total_players=total_players,
            pending_count=pending_counts.get(f.id, 0),
        )
        for f in forms
    ]


def get_admin_form_detail(
    league_id: int, week_num: int, db: Session
) -> schemas.AdminFormDetailResponse:
    exists = db.query(models.League.id).filter(models.League.id == league_id).first()
    if not exists:
        raise HTTPException(404, "League not found")

    form = (
        db.query(models.GameweekForm)
        .filter(
            models.GameweekForm.league_id == league_id,
            models.GameweekForm.week_num == week_num,
        )
        .first()
    )

    now_utc = datetime.now(ZoneInfo("UTC"))
    matches = (
        db.query(models.Match)
        .filter(
            models.Match.league_id == league_id,
            models.Match.scored_week == week_num,
        )
        .order_by(models.Match.kickoff_time.asc(), models.Match.id.asc())
        .all()
    )
    week_alias_map = _fetch_week_alias_map(league_id, db)

    players = (
        db.query(models.Player)
        .filter(models.Player.league_id == league_id)
        .order_by(models.Player.name.asc())
        .all()
    )

    match_ids = [m.id for m in matches]
    preds_by_player: Dict[int, Dict[int, str]] = {}
    if match_ids:
        pred_rows = (
            db.query(models.Prediction)
            .filter(models.Prediction.match_id.in_(match_ids))
            .all()
        )
        for pr in pred_rows:
            if pr.home_pred is not None and pr.away_pred is not None:
                preds_by_player.setdefault(pr.player_id, {})[pr.match_id] = (
                    f"{pr.home_pred}-{pr.away_pred}"
                )

    submitted_players: List[schemas.AdminSubmittedPlayerInfo] = []
    missing_players: List[schemas.Player] = []

    for p in players:
        p_preds = preds_by_player.get(p.id)
        if p_preds:
            submitted_players.append(
                schemas.AdminSubmittedPlayerInfo(
                    player_id=p.id,
                    player_name=p.name,
                    predicted_count=len(p_preds),
                    predictions=p_preds,
                )
            )
        else:
            missing_players.append(schemas.Player.model_validate(p))

    pending_infos: List[schemas.AdminPendingSubmissionInfo] = []
    if form:
        pendings = (
            db.query(models.PendingSubmission)
            .filter(models.PendingSubmission.form_id == form.id)
            .order_by(models.PendingSubmission.submitted_at.asc())
            .all()
        )
        for pend in pendings:
            parsed_map: Dict[int, str] = {}
            try:
                raw_dict = json.loads(pend.predictions_json or "{}")
                for k, v in raw_dict.items():
                    parsed_map[int(k)] = f"{v['home_pred']}-{v['away_pred']}"
            except (ValueError, KeyError, TypeError):
                pass
            pending_infos.append(
                schemas.AdminPendingSubmissionInfo(
                    id=pend.id,
                    raw_name=pend.raw_name,
                    submitted_at=pend.submitted_at,
                    predictions=parsed_map,
                )
            )

    form_item = None
    if form:
        form_item = schemas.FormListItem(
            id=form.id,
            league_id=form.league_id,
            week_num=form.week_num,
            slug=form.slug,
            title=form.title,
            is_open=form.is_open,
            autofill_home=form.autofill_home,
            autofill_away=form.autofill_away,
            match_count=len(matches),
            submitted_count=len(submitted_players),
            total_players=len(players),
            pending_count=len(pending_infos),
        )

    return schemas.AdminFormDetailResponse(
        form=form_item,
        week_num=week_num,
        matches=[_to_public_form_match(m, week_alias_map, now_utc) for m in matches],
        submitted_players=submitted_players,
        missing_players=missing_players,
        pending_submissions=pending_infos,
    )


def upsert_league_form(
    league_id: int, week_num: int, payload: schemas.FormUpsertRequest, db: Session
) -> Tuple[models.GameweekForm, List[int]]:
    exists = db.query(models.League.id).filter(models.League.id == league_id).first()
    if not exists:
        raise HTTPException(404, "League not found")

    if not payload.matches:
        raise HTTPException(400, "Select or add at least one match for this Gameweek form.")

    now_utc = datetime.now(ZoneInfo("UTC"))
    default_manual_ko = now_utc + timedelta(days=1)

    current_week_matches = {
        m.id: m
        for m in db.query(models.Match)
        .filter(models.Match.league_id == league_id, models.Match.scored_week == week_num)
        .all()
    }

    affected_weeks = {week_num}
    kept_match_ids = set()

    for item in payload.matches:
        mult = max(1, int(item.multiplier or 1))
        if item.match_id:
            match = (
                db.query(models.Match)
                .filter(models.Match.id == item.match_id, models.Match.league_id == league_id)
                .first()
            )
            if not match:
                raise HTTPException(404, f"Match #{item.match_id} not found in this league.")
            if match.scored_week and match.scored_week != week_num:
                affected_weeks.add(match.scored_week)
            match.scored_week = week_num
            if match.multiplier != mult:
                match.multiplier = mult
                scoring.regrade_match_predictions(match, db)
            if item.manual_kickoff and match.week_id is None and match.fixture_week == 0:
                match.kickoff_time = item.manual_kickoff
            kept_match_ids.add(match.id)
        else:
            h_name = (item.manual_home or "").strip()
            a_name = (item.manual_away or "").strip()
            if not h_name or not a_name:
                raise HTTPException(400, "Manual matches require both home and away team names.")
            ko = item.manual_kickoff or default_manual_ko
            if ko.tzinfo is None:
                ko = ko.replace(tzinfo=ZoneInfo("Europe/Istanbul")).astimezone(ZoneInfo("UTC"))

            new_m = models.Match(
                league_id=league_id,
                fixture_week=0,
                week_id=None,
                scored_week=week_num,
                home_team=h_name,
                away_team=a_name,
                multiplier=mult,
                kickoff_time=ko,
                status=models.Status.NS,
            )
            db.add(new_m)
            db.flush()
            kept_match_ids.add(new_m.id)

    # Unassign matches removed from this Gameweek in the builder
    for old_id, old_m in current_week_matches.items():
        if old_id not in kept_match_ids:
            old_m.scored_week = None

    form = (
        db.query(models.GameweekForm)
        .filter(
            models.GameweekForm.league_id == league_id,
            models.GameweekForm.week_num == week_num,
        )
        .first()
    )
    clean_title = payload.title.strip() if payload.title and payload.title.strip() else None

    if form:
        form.title = clean_title
        form.is_open = payload.is_open
        form.autofill_home = payload.autofill_home
        form.autofill_away = payload.autofill_away
    else:
        form = models.GameweekForm(
            league_id=league_id,
            week_num=week_num,
            slug=generate_unique_slug(db),
            title=clean_title,
            is_open=payload.is_open,
            autofill_home=payload.autofill_home,
            autofill_away=payload.autofill_away,
            created_at=now_utc,
        )
        db.add(form)

    db.commit()
    db.refresh(form)
    return form, sorted(affected_weeks)


def update_form_status(
    league_id: int, week_num: int, payload: schemas.FormStatusUpdateRequest, db: Session
) -> models.GameweekForm:
    form = (
        db.query(models.GameweekForm)
        .filter(
            models.GameweekForm.league_id == league_id,
            models.GameweekForm.week_num == week_num,
        )
        .first()
    )
    if not form:
        raise HTTPException(404, "Form not found for this Gameweek.")

    if payload.is_open is not None:
        form.is_open = payload.is_open
    if payload.regenerate_slug:
        form.slug = generate_unique_slug(db)
    if payload.title is not None:
        form.title = payload.title.strip() or None
    if payload.autofill_home is not None:
        form.autofill_home = payload.autofill_home
    if payload.autofill_away is not None:
        form.autofill_away = payload.autofill_away

    db.commit()
    db.refresh(form)
    return form


def resolve_pending_submission(
    league_id: int, pending_id: int, payload: schemas.ResolvePendingRequest, db: Session
) -> dict:
    pending = (
        db.query(models.PendingSubmission)
        .join(models.GameweekForm, models.PendingSubmission.form_id == models.GameweekForm.id)
        .filter(
            models.PendingSubmission.id == pending_id,
            models.GameweekForm.league_id == league_id,
        )
        .first()
    )
    if not pending:
        raise HTTPException(404, "Pending submission not found.")

    form = pending.form
    week_num = form.week_num

    if payload.action == "reject":
        db.delete(pending)
        db.commit()
        return {"status": "rejected", "week_num": week_num, "rebuild": False}

    player: Optional[models.Player] = None
    if payload.action == "map":
        if not payload.player_id:
            raise HTTPException(400, "Target player_id is required.")
        player = (
            db.query(models.Player)
            .filter(models.Player.id == payload.player_id, models.Player.league_id == league_id)
            .first()
        )
        if not player:
            raise HTTPException(404, "Target player not found in league.")
    elif payload.action == "create":
        clean_name = (payload.new_name or pending.raw_name).strip()
        if not clean_name:
            raise HTTPException(400, "Player name cannot be empty.")
        norm_target = csv_handler.normalize_to_ascii(clean_name)
        existing_players = db.query(models.Player).filter(models.Player.league_id == league_id).all()
        player = next(
            (p for p in existing_players if csv_handler.normalize_to_ascii(p.name) == norm_target),
            None,
        )
        if not player:
            player = models.Player(name=clean_name[:30], league_id=league_id)
            db.add(player)
            db.flush()
    else:
        raise HTTPException(400, "Invalid resolution action.")

    if payload.save_alias and pending.raw_name:
        csv_handler.upsert_player_alias(db, league_id, pending.raw_name, player.id, player.name)

    raw_preds: Dict[str, Dict[str, int]] = {}
    try:
        raw_preds = json.loads(pending.predictions_json or "{}")
    except ValueError:
        raw_preds = {}

    matches = (
        db.query(models.Match)
        .filter(models.Match.league_id == league_id, models.Match.scored_week == week_num)
        .all()
    )
    match_by_id = {m.id: m for m in matches}
    existing_preds = {
        p.match_id: p
        for p in db.query(models.Prediction)
        .filter(
            models.Prediction.player_id == player.id,
            models.Prediction.match_id.in_(list(match_by_id.keys())),
        )
        .all()
    } if match_by_id else {}

    saved_count = 0
    for mid_str, score_obj in raw_preds.items():
        mid = int(mid_str)
        if mid not in match_by_id:
            continue
        m = match_by_id[mid]
        h_pred = int(score_obj["home_pred"])
        a_pred = int(score_obj["away_pred"])
        mult = m.multiplier if m.multiplier is not None else 1
        pts = (
            scoring.evaluate_score(m.home_score, m.away_score, h_pred, a_pred) * mult
            if (m.home_score is not None and m.away_score is not None)
            else None
        )
        if mid in existing_preds:
            existing_preds[mid].home_pred = h_pred
            existing_preds[mid].away_pred = a_pred
            existing_preds[mid].points = pts
        else:
            db.add(
                models.Prediction(
                    player_id=player.id,
                    match_id=mid,
                    home_pred=h_pred,
                    away_pred=a_pred,
                    points=pts,
                )
            )
        saved_count += 1

    db.delete(pending)
    db.commit()
    return {
        "status": "approved",
        "player_id": player.id,
        "player_name": player.name,
        "predictions_saved": saved_count,
        "week_num": week_num,
        "rebuild": True,
    }


def admin_save_player_week_predictions(
    league_id: int,
    week_num: int,
    player_id: int,
    payload: schemas.AdminPlayerWeekPredictionsRequest,
    db: Session,
) -> dict:
    player = (
        db.query(models.Player)
        .filter(models.Player.id == player_id, models.Player.league_id == league_id)
        .first()
    )
    if not player:
        raise HTTPException(404, "Player not found in league.")

    matches = (
        db.query(models.Match)
        .filter(models.Match.league_id == league_id, models.Match.scored_week == week_num)
        .all()
    )
    match_by_id = {m.id: m for m in matches}

    existing_preds = {
        p.match_id: p
        for p in db.query(models.Prediction)
        .filter(
            models.Prediction.player_id == player.id,
            models.Prediction.match_id.in_(list(match_by_id.keys())),
        )
        .all()
    } if match_by_id else {}

    updated = 0
    for item in payload.predictions:
        if item.match_id not in match_by_id:
            continue
        m = match_by_id[item.match_id]
        mult = m.multiplier if m.multiplier is not None else 1
        pts = (
            scoring.evaluate_score(m.home_score, m.away_score, item.home_pred, item.away_pred) * mult
            if (m.home_score is not None and m.away_score is not None)
            else None
        )
        if item.match_id in existing_preds:
            existing_preds[item.match_id].home_pred = item.home_pred
            existing_preds[item.match_id].away_pred = item.away_pred
            existing_preds[item.match_id].points = pts
        else:
            db.add(
                models.Prediction(
                    player_id=player.id,
                    match_id=item.match_id,
                    home_pred=item.home_pred,
                    away_pred=item.away_pred,
                    points=pts,
                )
            )
        updated += 1

    db.commit()
    return {"player_id": player.id, "player_name": player.name, "updated": updated, "week_num": week_num}
