from datetime import datetime
from zoneinfo import ZoneInfo
import io
import re
from typing import Callable, Optional

import numpy as np
import pandas as pd
from rapidfuzz import process, fuzz
from sqlalchemy.orm import Session, selectinload

import models, schemas
from services import scoring

ENDPOINT = "https://arsiv.mackolik.com/AjaxHandlers/FixtureHandler.aspx"

# =====================================================================
# BUILT-IN FALLBACK TEAM NAME MAPPING MATRIX
# (League-scoped TeamAlias DB entries always take higher priority)
# =====================================================================
TEAM_NAME_MAP = {
    # International
    "Kore": "GüneyKore",
    "G.Afrika": "GüneyAfrika",
    "Meksika": "Meksika",
    "Çekya": "Çekya",
    "Kanada": "Kanada",
    "Bosna": "Bosna-Hersek",
    "Katar": "Katar",
    "İsviçre": "İsviçre",
    "Brezilya": "Brezilya",
    "Fas": "Fas",
    "Haiti": "Haiti",
    "İskoçya": "İskoçya",
    "Amerika": "ABD",
    "Paraguay": "Paraguay",
    "Avustralya": "Avustralya",
    "Türkiye": "Türkiye",
    "Almanya": "Almanya",
    "Curaçao": "Curaçao",
    "Fildişi": "FildişiSahili",
    "Ekvador": "Ekvador",
    "Hollanda": "Hollanda",
    "Japonya": "Japonya",
    "İsveç": "İsveç",
    "Tunus": "Tunus",
    "Belçika": "Belçika",
    "Mısır": "Mısır",
    "İran": "İran",
    "YeniZelanda": "YeniZelanda",
    "İspanya": "İspanya",
    "YeşilBurun": "YeşilBurunAdaları",
    "Arabistan": "SuudiArabistan",
    "Uruguay": "Uruguay",
    "Fransa": "Fransa",
    "Senegal": "Senegal",
    "Irak": "Irak",
    "Norveç": "Norveç",
    "Arjantin": "Arjantin",
    "Cezayir": "Cezayir",
    "Avusturya": "Avusturya",
    "Ürdün": "Ürdün",
    "Portekiz": "Portekiz",
    "Kongo": "D.KongoCumhuriyeti",
    "Özbekistan": "Özbekistan",
    "Kolombiya": "Kolombiya",
    "İngiltere": "İngiltere",
    "Hırvatistan": "Hırvatistan",
    "Gana": "Gana",
    "Panama": "Panama",

    # Turkish Clubs
    "Galatasaray": "Galatasaray",
    "GS": "Galatasaray",
    "Çorum": "Çorum FK",
    "Kasımpaşa": "Kasımpaşa",
    "Trabzon": "Trabzonspor",
    "TS": "Trabzonspor",
    "Konya": "Konyaspor",
    "Rize": "Çaykur Rizespor",
    "Gençler": "Gençlerbirliği",
    "Fenerbahçe": "Fenerbahçe",
    "FB": "Fenerbahçe",
    "Gaziantep": "Gaziantep FK",
    "Alanya": "Alanyaspor",
    "Başakşehir": "Başakşehir FK",
    "Kocaeli": "Kocaelispor",
    "Amed": "Amed SK",
    "Erzurum": "Erzurumspor FK",
    "Beşiktaş": "Beşiktaş",
    "BJK": "Beşiktaş",
    "Eyüp": "Eyüpspor",
    "Samsun": "Samsunspor",
    "Göztepe": "Göztepe",

    # Common European Club Shorthands
    "ManU": "Manchester United",
    "Man Utd": "Manchester United",
    "Man United": "Manchester United",
    "Man City": "Manchester City",
    "M.City": "Manchester City",
    "M.United": "Manchester United",
    "PSG": "Paris Saint-Germain",
    "Real": "Real Madrid",
    "Barça": "Barcelona",
    "Barca": "Barcelona",
    "Atletico": "Atletico Madrid",
    "Bayern": "Bayern Münih",
    "Dortmund": "Borussia Dortmund",
    "Leverkusen": "Bayer Leverkusen",
    "Inter": "Inter",
    "Juve": "Juventus",
}


def normalize_to_ascii(text) -> str:
    """
    Strips Turkish chars to lowercase ASCII without spaces (Gökhan -> gokhan).
    """
    if not text:
        return ""
    text = str(text).replace("İ", "i").replace("I", "ı").lower()
    replacements = {
        "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g", "ı": "i",
        "é": "e", "á": "a", "í": "i", "ó": "o", "ú": "u", "ñ": "n",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    return re.sub(r"\s+", "", text).strip()


NORMALIZED_TEAM_NAME_MAP = {
    normalize_to_ascii(k): v for k, v in TEAM_NAME_MAP.items()
}


def normalize_team_name(raw_name: str) -> str:
    if not raw_name:
        return raw_name
    cleaned = raw_name.strip()
    if cleaned in TEAM_NAME_MAP:
        return TEAM_NAME_MAP[cleaned]
    norm = normalize_to_ascii(cleaned)
    return NORMALIZED_TEAM_NAME_MAP.get(norm, cleaned)


def run_rapidfzf(
    string: str,
    mapping: dict,
    scorer: Callable = fuzz.token_set_ratio,
    cutoff: int = 80,
) -> str | None:
    if not string or not mapping:
        return None

    result = process.extractOne(
        string,
        mapping.keys(),
        scorer=scorer,
        score_cutoff=cutoff,
    )
    return mapping.get(result[0]) if result else None


def split_match_header(header: str) -> tuple[Optional[str], Optional[str]]:
    """
    Splits CSV column headers like 'ManU - Arsenal', 'Tahminler [Bosna-Hersek - İsviçre]',
    'Galatasaray vs Fenerbahçe', or 'Meksika-G.Afrika' into (raw_home, raw_away).
    """
    if not header:
        return (None, None)

    cleaned = str(header).strip()
    # Unwrap Google Forms matrix bracket notation e.g. "Maçlar [Team A - Team B]"
    bracket_match = re.search(r"\[([^\[\]]+)\]\s*$", cleaned)
    if bracket_match:
        cleaned = bracket_match.group(1).strip()

    # 1. Prefer spaced separators first so hyphenated team names stay intact
    spaced_patterns = [
        r"\s+[-–—]\s+",
        r"\s+vs\.?\s+",
    ]
    for pat in spaced_patterns:
        parts = re.split(pat, cleaned, maxsplit=1, flags=re.IGNORECASE)
        if len(parts) == 2 and parts[0].strip() and parts[1].strip():
            return (parts[0].strip(), parts[1].strip())

    # 2. En-dash or em-dash without spaces
    for dash in ("–", "—"):
        if dash in cleaned:
            parts = cleaned.split(dash, 1)
            if len(parts) == 2 and parts[0].strip() and parts[1].strip():
                return (parts[0].strip(), parts[1].strip())

    # 3. Single hyphen fallback
    hyphen_parts = [p.strip() for p in cleaned.split("-") if p.strip()]
    if len(hyphen_parts) == 2:
        return (hyphen_parts[0], hyphen_parts[1])
    elif len(hyphen_parts) > 2:
        # Check if first two or last two form a known hyphenated name in TEAM_NAME_MAP
        left_join = f"{hyphen_parts[0]}-{hyphen_parts[1]}"
        right_join = "-".join(hyphen_parts[2:])
        if normalize_to_ascii(left_join) in NORMALIZED_TEAM_NAME_MAP.values():
            return (left_join, right_join)
        return (hyphen_parts[0], "-".join(hyphen_parts[1:]))

    return (None, None)


def parse_score_cell(raw_value) -> tuple[Optional[tuple[int, int]], bool]:
    """
    Parses a score cell (e.g., '2-1', '2 - 1', '2:1', '2–1').
    Returns (parsed_tuple_or_None, is_invalid_non_empty).
    """
    if raw_value is None or (isinstance(raw_value, float) and np.isnan(raw_value)) or pd.isna(raw_value):
        return (None, False)

    s = str(raw_value).strip()
    if not s or s.lower() in {"nan", "none", "-", ""}:
        return (None, False)

    m = re.match(r"^(\d+)\s*[-–—:/]\s*(\d+)$", s)
    if not m:
        return (None, True)

    return ((int(m.group(1)), int(m.group(2))), False)


def detect_csv_columns(df: pd.DataFrame) -> tuple[str, list[str]]:
    """
    Identifies the player name column and the list of match prediction columns.
    """
    cols = list(df.columns)
    if not cols:
        raise ValueError("CSV file has no columns.")

    name_col = None
    name_keywords = ("isim", "name", "username", "player", "oyuncu", "adsoyad", "katilimci")
    for col in cols:
        norm_col = normalize_to_ascii(col)
        if any(kw in norm_col for kw in name_keywords):
            name_col = col
            break

    if name_col is None:
        name_col = cols[1] if len(cols) > 1 else cols[0]

    skip_First_keywords = ("zaman", "time", "tarih", "date", "timestamp")
    skip_meta_keywords = ("eposta", "email", "mail", "puan", "score")

    match_cols = []
    for idx, col in enumerate(cols):
        if col == name_col:
            continue
        norm_col = normalize_to_ascii(col)
        if idx == 0 and any(kw in norm_col for kw in skip_First_keywords):
            continue
        if idx <= 2 and any(kw == norm_col or norm_col.startswith(kw) for kw in skip_meta_keywords):
            raw_h, raw_a = split_match_header(col)
            if not (raw_h and raw_a):
                continue
        match_cols.append(col)

    return name_col, match_cols


def build_candidate_match_info(
    match: models.Match, week_alias_map: dict[int, str]
) -> schemas.CandidateMatchInfo:
    is_manual = match.week_id is None and match.fixture_week == 0
    comp_alias = "Manual" if is_manual else week_alias_map.get(match.week_id)
    return schemas.CandidateMatchInfo(
        id=match.id,
        home_team=match.home_team,
        away_team=match.away_team,
        fixture_week=match.fixture_week,
        scored_week=match.scored_week,
        kickoff_time=match.kickoff_time,
        status=match.status,
        home_score=match.home_score,
        away_score=match.away_score,
        multiplier=match.multiplier if match.multiplier is not None else 1,
        competition_alias=comp_alias,
        is_manual=is_manual,
    )


def resolve_single_team(
    raw_team: Optional[str],
    db_alias_map: dict[str, str],
    canonical_ascii_map: dict[str, str],
) -> tuple[Optional[str], str]:
    """
    Resolves a raw team string using:
      1. League DB TeamAlias
      2. Exact ASCII match against league's canonical team names
      3. Built-in TEAM_NAME_MAP dictionary
      4. Safe fuzzy match (WRatio, avoiding short partial_ratio traps)
    Returns (resolved_team_name, resolution_kind).
    """
    if not raw_team:
        return (None, "unmatched")

    cleaned = raw_team.strip()
    norm = normalize_to_ascii(cleaned)
    if not norm:
        return (None, "unmatched")

    # 1. Exact canonical match
    if norm in canonical_ascii_map:
        return (canonical_ascii_map[norm], "exact")

    # 2. League-saved TeamAlias
    if norm in db_alias_map:
        target = db_alias_map[norm]
        target_norm = normalize_to_ascii(target)
        return (canonical_ascii_map.get(target_norm, target), "alias")

    # 3. Built-in shorthand dictionary
    if norm in NORMALIZED_TEAM_NAME_MAP:
        mapped = NORMALIZED_TEAM_NAME_MAP[norm]
        mapped_norm = normalize_to_ascii(mapped)
        if mapped_norm in canonical_ascii_map:
            return (canonical_ascii_map[mapped_norm], "dict")
        # Try fuzzy against canonical using expanded dictionary name
        fuzzy_from_dict = run_rapidfzf(mapped_norm, canonical_ascii_map, fuzz.WRatio, cutoff=85)
        if fuzzy_from_dict:
            return (fuzzy_from_dict, "dict")
        return (mapped, "dict")

    # 4. Safe fuzzy match on canonical teams
    cutoff = 90 if len(norm) < 4 else 83
    fuzzy_hit = run_rapidfzf(norm, canonical_ascii_map, fuzz.WRatio, cutoff=cutoff)
    if fuzzy_hit:
        return (fuzzy_hit, "fuzzy")

    return (cleaned, "unmatched")


def upsert_team_alias(
    db: Session, league_id: int, alias_str: str, canonical_name: str
) -> Optional[models.TeamAlias]:
    if not alias_str or not canonical_name:
        return None
    alias_clean = alias_str.strip()
    canonical_clean = canonical_name.strip()
    norm = normalize_to_ascii(alias_clean)
    if not norm or norm == normalize_to_ascii(canonical_clean):
        return None

    existing = (
        db.query(models.TeamAlias)
        .filter(
            models.TeamAlias.league_id == league_id,
            models.TeamAlias.normalized_alias == norm,
        )
        .first()
    )
    if existing:
        existing.alias = alias_clean
        existing.canonical_name = canonical_clean
        return existing

    new_alias = models.TeamAlias(
        league_id=league_id,
        alias=alias_clean,
        normalized_alias=norm,
        canonical_name=canonical_clean,
    )
    db.add(new_alias)
    return new_alias


def upsert_player_alias(
    db: Session, league_id: int, alias_str: str, player_id: int, canonical_player_name: Optional[str] = None
) -> Optional[models.PlayerAlias]:
    if not alias_str or not player_id:
        return None
    alias_clean = alias_str.strip()
    norm = normalize_to_ascii(alias_clean)
    if not norm:
        return None
    if canonical_player_name and norm == normalize_to_ascii(canonical_player_name):
        return None

    existing = (
        db.query(models.PlayerAlias)
        .filter(
            models.PlayerAlias.league_id == league_id,
            models.PlayerAlias.normalized_alias == norm,
        )
        .first()
    )
    if existing:
        existing.alias = alias_clean
        existing.player_id = player_id
        return existing

    new_alias = models.PlayerAlias(
        league_id=league_id,
        player_id=player_id,
        alias=alias_clean,
        normalized_alias=norm,
    )
    db.add(new_alias)
    return new_alias


def preview_weekly_csv(
    db: Session, league_id: int, df: pd.DataFrame, week_num: int
) -> schemas.CsvUploadPreviewResponse:
    """
    Dry-run CSV parser: performs zero database writes and returns full match,
    player, and prediction resolution metadata for Admin confirmation.
    """
    league_db = (
        db.query(models.League)
        .options(
            selectinload(models.League.matches),
            selectinload(models.League.players),
            selectinload(models.League.links).selectinload(models.LeagueLink.weeks),
            selectinload(models.League.team_aliases),
            selectinload(models.League.player_aliases),
        )
        .filter(models.League.id == league_id)
        .first()
    )
    if not league_db:
        raise ValueError("League not found.")

    week_alias_map: dict[int, str] = {}
    for link in league_db.links:
        label = link.alias or link.link
        for w in link.weeks:
            week_alias_map[w.id] = label

    canonical_teams = sorted(
        {m.home_team for m in league_db.matches} | {m.away_team for m in league_db.matches}
    )
    canonical_ascii_map = {normalize_to_ascii(t): t for t in canonical_teams}
    team_alias_map = {ta.normalized_alias: ta.canonical_name for ta in league_db.team_aliases}

    player_exact_map = {normalize_to_ascii(p.name): p for p in league_db.players}
    player_by_id = {p.id: p for p in league_db.players}
    player_alias_map = {
        pa.normalized_alias: player_by_id[pa.player_id]
        for pa in league_db.player_aliases
        if pa.player_id in player_by_id
    }
    player_name_fuzzy_map = {normalize_to_ascii(p.name): p.name for p in league_db.players}

    name_col, match_cols = detect_csv_columns(df)
    warnings: list[str] = []

    all_candidate_infos = [
        build_candidate_match_info(m, week_alias_map)
        for m in sorted(
            league_db.matches,
            key=lambda x: (
                0 if x.scored_week == week_num else (1 if x.scored_week is None else 2),
                x.kickoff_time,
                x.id,
            ),
        )
    ]
    candidate_by_id = {c.id: c for c in all_candidate_infos}

    # 1. Resolve Match Columns
    match_previews: list[schemas.CsvMatchPreview] = []
    for col in match_cols:
        raw_home, raw_away = split_match_header(col)
        if not raw_home or not raw_away:
            warnings.append(f"Column '{col}' could not be split into Home - Away teams.")
            match_previews.append(
                schemas.CsvMatchPreview(
                    column_key=col,
                    raw_home=raw_home,
                    raw_away=raw_away,
                    status="invalid_header",
                )
            )
            continue

        res_home, home_kind = resolve_single_team(raw_home, team_alias_map, canonical_ascii_map)
        res_away, away_kind = resolve_single_team(raw_away, team_alias_map, canonical_ascii_map)

        norm_res_home = normalize_to_ascii(res_home)
        norm_res_away = normalize_to_ascii(res_away)

        both_matched = [
            m for m in league_db.matches
            if normalize_to_ascii(m.home_team) == norm_res_home
            and normalize_to_ascii(m.away_team) == norm_res_away
        ]

        # Rank exact team matches: already in target scored_week -> fixture_week == week_num & unset -> unset -> others
        both_matched.sort(
            key=lambda m: (
                0 if m.scored_week == week_num else (
                    1 if (m.scored_week is None and m.fixture_week == week_num) else (
                        2 if m.scored_week is None else 3
                    )
                ),
                abs((m.fixture_week or 0) - week_num),
                m.kickoff_time,
            )
        )

        # Also include partial (one-side) matches as helpful fallback suggestions in candidate_matches
        partial_matched = [
            m for m in league_db.matches
            if m not in both_matched and (
                normalize_to_ascii(m.home_team) == norm_res_home
                or normalize_to_ascii(m.away_team) == norm_res_away
            )
        ]
        partial_matched.sort(key=lambda m: (0 if m.scored_week is None else 1, m.kickoff_time))

        ordered_candidates = [
            candidate_by_id[m.id] for m in (both_matched + partial_matched[:12])
        ]

        suggested_id = None
        suggested_mult = 1
        if len(both_matched) == 1:
            chosen = both_matched[0]
            suggested_id = chosen.id
            suggested_mult = chosen.multiplier or 1
            if home_kind == "exact" and away_kind == "exact":
                status = "exact"
            elif "fuzzy" in (home_kind, away_kind):
                status = "fuzzy"
            else:
                status = "alias"
        elif len(both_matched) > 1:
            # Check if one is already assigned to this exact scored_week
            in_this_week = [m for m in both_matched if m.scored_week == week_num]
            unset_options = [m for m in both_matched if m.scored_week is None]
            if len(in_this_week) == 1:
                chosen = in_this_week[0]
                suggested_id = chosen.id
                suggested_mult = chosen.multiplier or 1
                status = "exact" if (home_kind == "exact" and away_kind == "exact") else "alias"
            elif len(unset_options) == 1:
                chosen = unset_options[0]
                suggested_id = chosen.id
                suggested_mult = chosen.multiplier or 1
                status = "fuzzy" if "fuzzy" in (home_kind, away_kind) else "alias"
            else:
                suggested_id = both_matched[0].id
                suggested_mult = both_matched[0].multiplier or 1
                status = "ambiguous"
        else:
            status = "unmatched"

        match_previews.append(
            schemas.CsvMatchPreview(
                column_key=col,
                raw_home=raw_home,
                raw_away=raw_away,
                resolved_home=res_home,
                resolved_away=res_away,
                home_resolution=home_kind,
                away_resolution=away_kind,
                status=status,
                suggested_match_id=suggested_id,
                suggested_multiplier=suggested_mult,
                candidate_matches=ordered_candidates,
            )
        )

    # 2. Deduplicate Player Rows (keep latest Google Form submission if repeated)
    deduped_rows: dict[str, tuple[int, pd.Series, bool]] = {}
    row_order: list[str] = []
    for idx, row in df.iterrows():
        raw_val = row[name_col]
        if pd.isna(raw_val) or not str(raw_val).strip():
            continue
        raw_name = str(raw_val).strip()
        norm_key = normalize_to_ascii(raw_name)
        if not norm_key:
            continue
        is_dup = norm_key in deduped_rows
        if not is_dup:
            row_order.append(norm_key)
        deduped_rows[norm_key] = (int(idx), row, is_dup)

    player_previews: list[schemas.CsvPlayerPreview] = []
    valid_predictions_count = 0

    for norm_key in row_order:
        row_idx, row, is_dup = deduped_rows[norm_key]
        raw_name = str(row[name_col]).strip()
        if is_dup:
            warnings.append(
                f"Player '{raw_name}' submitted multiple times in this CSV; keeping their latest row."
            )

        if norm_key in player_exact_map:
            p_obj = player_exact_map[norm_key]
            p_status = "exact"
            sug_pid = p_obj.id
            sug_pname = p_obj.name
        elif norm_key in player_alias_map:
            p_obj = player_alias_map[norm_key]
            p_status = "alias"
            sug_pid = p_obj.id
            sug_pname = p_obj.name
        else:
            fuzzy_pname = run_rapidfzf(norm_key, player_name_fuzzy_map, fuzz.token_set_ratio, cutoff=82)
            if fuzzy_pname:
                p_obj = player_exact_map.get(normalize_to_ascii(fuzzy_pname))
                p_status = "fuzzy"
                sug_pid = p_obj.id if p_obj else None
                sug_pname = p_obj.name if p_obj else None
            else:
                p_status = "unknown"
                sug_pid = None
                sug_pname = None

        preds_dict: dict[str, Optional[str]] = {}
        invalid_cells: list[str] = []

        for col in match_cols:
            parsed_score, is_invalid = parse_score_cell(row[col])
            if is_invalid:
                invalid_cells.append(f"{col}: '{row[col]}'")
                preds_dict[col] = None
            elif parsed_score is not None:
                preds_dict[col] = f"{parsed_score[0]}-{parsed_score[1]}"
                valid_predictions_count += 1
            else:
                preds_dict[col] = None

        if invalid_cells:
            warnings.append(
                f"Unparseable score cell(s) for '{raw_name}': {', '.join(invalid_cells)}"
            )

        player_previews.append(
            schemas.CsvPlayerPreview(
                row_index=row_idx,
                raw_name=raw_name,
                status=p_status,
                suggested_player_id=sug_pid,
                suggested_player_name=sug_pname,
                duplicate_submission=is_dup,
                predictions=preds_dict,
                invalid_cells=invalid_cells,
            )
        )

    return schemas.CsvUploadPreviewResponse(
        week_num=week_num,
        name_column=name_col,
        matches=match_previews,
        all_league_matches=all_candidate_infos,
        players=player_previews,
        valid_predictions_count=valid_predictions_count,
        warnings=warnings,
    )


def commit_weekly_csv(
    db: Session, league_id: int, payload: schemas.CsvUploadCommitRequest
) -> dict:
    """
    Atomically applies the Admin-verified CSV upload mapping:
    1. Creates new players & saves player aliases
    2. Maps existing matches or creates manual matches, stamping scored_week & multiplier
    3. Saves team aliases for future CSV uploads
    4. Upserts predictions and computes points if match scores already exist
    """
    league_db = (
        db.query(models.League)
        .options(selectinload(models.League.matches), selectinload(models.League.players))
        .filter(models.League.id == league_id)
        .first()
    )
    if not league_db:
        raise ValueError("League not found.")

    players_by_id = {p.id: p for p in league_db.players}
    players_by_norm = {normalize_to_ascii(p.name): p for p in league_db.players}
    matches_by_id = {m.id: m for m in league_db.matches}

    players_created = 0
    aliases_saved = 0
    manual_matches_created = 0
    matches_mapped = 0
    predictions_saved = 0
    affected_weeks = {payload.week_num}

    # 1. Resolve / Create Matches by column_key
    resolved_matches_by_col: dict[str, models.Match] = {}
    now_utc = datetime.now(ZoneInfo("UTC"))

    for m_item in payload.matches:
        if m_item.action == "skip":
            continue

        target_match: Optional[models.Match] = None
        mult = max(1, int(m_item.multiplier or 1))

        if m_item.action == "map":
            if not m_item.match_id or m_item.match_id not in matches_by_id:
                raise ValueError(f"Selected match ID {m_item.match_id} does not belong to this league.")
            target_match = matches_by_id[m_item.match_id]
            if target_match.scored_week and target_match.scored_week != payload.week_num:
                affected_weeks.add(target_match.scored_week)
            target_match.scored_week = payload.week_num
            if target_match.multiplier != mult:
                target_match.multiplier = mult
                scoring.regrade_match_predictions(target_match, db)
            matches_mapped += 1

        elif m_item.action == "manual":
            h_name = (m_item.manual_home or m_item.raw_home or "").strip()
            a_name = (m_item.manual_away or m_item.raw_away or "").strip()
            if not h_name or not a_name:
                raise ValueError(f"Manual match for '{m_item.column_key}' requires both home and away team names.")

            # Reuse if an identical manual match already exists in this scored_week
            existing_manual = next(
                (
                    m for m in league_db.matches
                    if m.scored_week == payload.week_num
                    and normalize_to_ascii(m.home_team) == normalize_to_ascii(h_name)
                    and normalize_to_ascii(m.away_team) == normalize_to_ascii(a_name)
                ),
                None,
            )
            if existing_manual:
                target_match = existing_manual
                target_match.multiplier = mult
            else:
                target_match = models.Match(
                    league_id=league_id,
                    fixture_week=0,
                    week_id=None,
                    scored_week=payload.week_num,
                    home_team=h_name,
                    away_team=a_name,
                    multiplier=mult,
                    status=models.Status.NS,
                    kickoff_time=now_utc,
                )
                db.add(target_match)
                db.flush()
                matches_by_id[target_match.id] = target_match
                manual_matches_created += 1

        if target_match:
            resolved_matches_by_col[m_item.column_key] = target_match
            if m_item.save_team_aliases:
                if m_item.raw_home:
                    if upsert_team_alias(db, league_id, m_item.raw_home, target_match.home_team):
                        aliases_saved += 1
                if m_item.raw_away:
                    if upsert_team_alias(db, league_id, m_item.raw_away, target_match.away_team):
                        aliases_saved += 1

    # 2. Preload Existing Predictions for Target Matches
    target_match_ids = [m.id for m in resolved_matches_by_col.values()]
    existing_preds = (
        db.query(models.Prediction)
        .filter(models.Prediction.match_id.in_(target_match_ids))
        .all()
        if target_match_ids
        else []
    )
    pred_lookup = {(p.player_id, p.match_id): p for p in existing_preds}

    # 3. Resolve / Create Players & Upsert Predictions
    for p_item in payload.players:
        if p_item.action == "skip":
            continue

        player_obj: Optional[models.Player] = None
        if p_item.action == "existing":
            if not p_item.player_id or p_item.player_id not in players_by_id:
                raise ValueError(f"Selected player ID {p_item.player_id} not found in league.")
            player_obj = players_by_id[p_item.player_id]
        elif p_item.action == "create":
            clean_new_name = (p_item.new_name or p_item.raw_name or "").strip()
            if not clean_new_name:
                raise ValueError("Cannot create a player with an empty name.")
            norm_new = normalize_to_ascii(clean_new_name)
            if norm_new in players_by_norm:
                player_obj = players_by_norm[norm_new]
            else:
                player_obj = models.Player(name=clean_new_name[:30], league_id=league_id)
                db.add(player_obj)
                db.flush()
                players_by_id[player_obj.id] = player_obj
                players_by_norm[norm_new] = player_obj
                players_created += 1

        if not player_obj:
            continue

        if p_item.save_player_alias and p_item.raw_name:
            if upsert_player_alias(db, league_id, p_item.raw_name, player_obj.id, player_obj.name):
                aliases_saved += 1

        for col_key, score_str in p_item.predictions.items():
            if col_key not in resolved_matches_by_col or not score_str:
                continue
            parsed_score, is_invalid = parse_score_cell(score_str)
            if is_invalid or parsed_score is None:
                continue

            home_pred, away_pred = parsed_score
            match_obj = resolved_matches_by_col[col_key]
            mult = match_obj.multiplier if match_obj.multiplier is not None else 1
            pts = None
            if match_obj.home_score is not None and match_obj.away_score is not None:
                pts = scoring.evaluate_score(
                    match_obj.home_score, match_obj.away_score, home_pred, away_pred
                ) * mult

            lookup_key = (player_obj.id, match_obj.id)
            if lookup_key in pred_lookup:
                existing_p = pred_lookup[lookup_key]
                existing_p.home_pred = home_pred
                existing_p.away_pred = away_pred
                existing_p.points = pts
            else:
                new_p = models.Prediction(
                    player_id=player_obj.id,
                    match_id=match_obj.id,
                    home_pred=home_pred,
                    away_pred=away_pred,
                    points=pts,
                )
                db.add(new_p)
                pred_lookup[lookup_key] = new_p
            predictions_saved += 1

    db.commit()

    return {
        "week_num": payload.week_num,
        "affected_weeks": sorted(affected_weeks),
        "players_created": players_created,
        "aliases_saved": aliases_saved,
        "manual_matches_created": manual_matches_created,
        "matches_mapped": matches_mapped,
        "predictions_saved": predictions_saved,
    }


# =====================================================================
# LEGACY COMPATIBILITY WRAPPERS
# =====================================================================
def process_weekly_csv(db: Session, league_id: int, df: pd.DataFrame, week_num: int):
    """
    Preserved for backwards compatibility if legacy /upload/{week_num} is called.
    """
    preview = preview_weekly_csv(db, league_id, df, week_num)
    commit_matches = []
    for m in preview.matches:
        if m.suggested_match_id:
            commit_matches.append(
                schemas.CommitMatchMapping(
                    column_key=m.column_key,
                    action="map",
                    match_id=m.suggested_match_id,
                    multiplier=m.suggested_multiplier,
                    save_team_aliases=False,
                    raw_home=m.raw_home,
                    raw_away=m.raw_away,
                )
            )
    commit_players = []
    unknown_players = []
    for p in preview.players:
        if p.suggested_player_id and p.status in ("exact", "alias", "fuzzy"):
            commit_players.append(
                schemas.CommitPlayerMapping(
                    raw_name=p.raw_name,
                    action="existing",
                    player_id=p.suggested_player_id,
                    save_player_alias=False,
                    predictions=p.predictions,
                )
            )
        else:
            unknown_players.append(
                {"name": p.raw_name, "preds": p.predictions, "week": week_num}
            )
    res = commit_weekly_csv(
        db,
        league_id,
        schemas.CsvUploadCommitRequest(
            week_num=week_num, matches=commit_matches, players=commit_players
        ),
    )
    return {
        "total_processed": res["predictions_saved"],
        "unknown_players": unknown_players,
    }


def handle_fix(fix_data: list[schemas.UnknownFix], league_id: int, db: Session):
    """
    Fixed legacy handler (properly handles numeric player IDs in choiceValue).
    """
    if not fix_data:
        return {"new": 0, "update": 0}
    week_num = fix_data[0].week_num
    league_db = (
        db.query(models.League)
        .options(selectinload(models.League.players))
        .filter(models.League.id == league_id)
        .first()
    )
    by_id = {str(p.id): p for p in league_db.players}
    by_name = {p.name: p for p in league_db.players}

    new_count = 0
    update_count = 0
    for fix in fix_data:
        player = None
        if fix.choiceValue and fix.choiceValue != "init":
            player = by_id.get(str(fix.choiceValue)) or by_name.get(fix.choiceValue)
            if player:
                update_count += 1
        if not player:
            new_name = (fix.textValue or fix.name).strip()
            player = by_name.get(new_name)
            if not player:
                player = models.Player(name=new_name[:30], league_id=league_id)
                db.add(player)
                db.flush()
                by_name[player.name] = player
                new_count += 1
            else:
                update_count += 1
    db.commit()
    return {"new": new_count, "update": update_count}
