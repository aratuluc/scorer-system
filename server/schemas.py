from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field, computed_field
from enum import Enum
from pydantic import BaseModel, model_validator
from typing import Optional

from services import scoring
from models import Status 

#=== LEAGUE ===

class LeagueBase(BaseModel): 
    name: str = Field(..., min_length=3, max_length=50, description="Name must be 3-50 chars")
    start_year: int

class LeagueCreate(LeagueBase): ...

class LeagueUpdate(BaseModel):
    name: Optional[str] = None
    start_year: Optional[int] = None

class League(LeagueBase): 
    id: int
    model_config = {"from_attributes": True}
    matches: List["Match"]
    players: List["Player"]
    links: List["LinkResponse"]
    is_active_for_scraping: bool
    # Removed direct weeks relationship from here

    @computed_field
    def team_map(self) -> List[str]:
        teams = set()
        for m in self.matches:
            teams.add(m.home_team)
            teams.add(m.away_team)
        return sorted(list(teams))
    
#=== MATCH ===

class MatchBase(BaseModel): 
    home_team: str
    away_team: str
    fixture_week: int
    league_id: int

class MatchCreate(MatchBase): ...

class Match(MatchBase): 
    id: int
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    scored_week: Optional[int] = None
    multiplier: int = 1
    status: Status
    kickoff_time: datetime
    is_live: bool
    # Nested competition week tracking details
    week_id: Optional[int] = None

    model_config = {"from_attributes": True}

#=== PLAYER ===

class PlayerBase(BaseModel): 
    name: str
class PlayerCreate(PlayerBase): ...

class Player(PlayerBase):
    id: int
    league_id: int
    model_config = {"from_attributes": True}

class PlayerLeaderboard(Player):
    predictions: List["Prediction"] = Field(exclude=True)
    
    @computed_field
    def points(self) -> int:
        return sum(p.display_points for p in self.predictions)

#=== PREDICTION ===

class PredictionBase(BaseModel): 
    home_pred: Optional[int]
    away_pred: Optional[int]

class PredictionCreate(PredictionBase): ...

class Prediction(PredictionBase): 
    match_id: int
    player_id: int
    points: Optional[int]
    id: int
 
    match: "Match" = Field(exclude=True)
    model_config = {"from_attributes": True}
    
    @computed_field
    def display_points(self) -> int:
        if self.points is not None:
            return self.points
        if self.match.home_score is None or self.match.away_score is None:
            return 0
        return scoring.evaluate_score(self.match.home_score, self.match.away_score, self.home_pred, self.away_pred) * self.match.multiplier
    
class DisplayPrediction(PredictionBase):
    id: int
    home_team: str
    away_team: str
    home_score: Optional[int]
    away_score: Optional[int]
    points: int 
    scored_week: Optional[int] = None

    @model_validator(mode='before')
    @classmethod
    def flatten_prediction(cls, data):
        
        extracted_home_team = data.match.home_team
        extracted_away_team = data.match.away_team
        extracted_home_score = data.match.home_score
        extracted_away_score = data.match.away_score
        mult = data.match.multiplier

        if extracted_home_score is None or extracted_away_score is None:
            calculated_points = 0
        else:
            calculated_points = scoring.evaluate_score(extracted_home_score, extracted_away_score, data.home_pred, data.away_pred)

        return {
            "id": data.id,
            "home_pred": data.home_pred,
            "away_pred": data.away_pred,
            "home_team": extracted_home_team,
            "away_team": extracted_away_team,
            "home_score": extracted_home_score,
            "away_score": extracted_away_score,
            "points": calculated_points*mult,
            "scored_week": data.match.scored_week
        }

#=== LINK ===

class LinkBase(BaseModel):
    link: str
    alias: str

class LinkCreate(LinkBase):
    pass

class LinkResponse(LinkBase):
    id: int
    league_id: int
    
    weeks: List["Week"] = []
    
    model_config = {"from_attributes": True}

#=== WEEK === 

class WeekBase(BaseModel):
    week_num: int
    date: str
    league_link_id: int

class WeekCreate(WeekBase): ...

class Week(WeekBase):
    id: int
    matches: List["Match"] = []
    hasPassed: bool
    model_config = {"from_attributes": True}

class WeekScored(WeekBase):
    id: int

#=== ETC === 
class UnknownFix(BaseModel):
    name: str
    data: dict
    textValue: str
    choiceValue: str
    week_num: int
    model_config = {"from_attributes": True}

class LeaderboardRow(BaseModel):
    player_id: int
    player_name: str
    points: int
    rank: int

    model_config = {"from_attributes": True}

#=== CUSTOM BET ===

class CustomPredictionBase(BaseModel):
    player_id: int
    prediction: Optional[str] = None
    points: Optional[int] = 0

class CustomPredictionCreate(CustomPredictionBase):
    pass

class CustomPrediction(CustomPredictionBase):
    id: int
    custom_bet_id: int
    
    model_config = {"from_attributes": True}

class CustomBetBase(BaseModel):
    title: str
    result: Optional[str] = None

class CustomBetCreate(CustomBetBase):
    pass

class CustomBet(CustomBetBase):
    id: int
    league_id: int
    predictions: List[CustomPrediction] = []
    
    model_config = {"from_attributes": True}

class CustomBetUpdate(BaseModel):
    title: str
    result: Optional[str] = None
    predictions: List[CustomPredictionBase]

#=== ALIASES ===

class TeamAliasCreate(BaseModel):
    alias: str
    canonical_name: str

class TeamAliasResponse(BaseModel):
    id: int
    league_id: int
    alias: str
    normalized_alias: str
    canonical_name: str

    model_config = {"from_attributes": True}

class PlayerAliasCreate(BaseModel):
    alias: str
    player_id: int

class PlayerAliasResponse(BaseModel):
    id: int
    league_id: int
    player_id: int
    player_name: Optional[str] = None
    alias: str
    normalized_alias: str

    model_config = {"from_attributes": True}

#=== UPLOAD PREVIEW & COMMIT ===

class CandidateMatchInfo(BaseModel):
    id: int
    home_team: str
    away_team: str
    fixture_week: int
    scored_week: Optional[int] = None
    kickoff_time: datetime
    status: Status
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    multiplier: int = 1
    competition_alias: Optional[str] = None
    is_manual: bool = False

class CsvMatchPreview(BaseModel):
    column_key: str
    raw_home: Optional[str] = None
    raw_away: Optional[str] = None
    resolved_home: Optional[str] = None
    resolved_away: Optional[str] = None
    home_resolution: str = "unmatched"
    away_resolution: str = "unmatched"
    status: str
    suggested_match_id: Optional[int] = None
    suggested_multiplier: int = 1
    candidate_matches: List[CandidateMatchInfo] = []

class CsvPlayerPreview(BaseModel):
    row_index: int
    raw_name: str
    status: str
    suggested_player_id: Optional[int] = None
    suggested_player_name: Optional[str] = None
    duplicate_submission: bool = False
    predictions: dict[str, Optional[str]] = {}
    invalid_cells: List[str] = []

class CsvUploadPreviewResponse(BaseModel):
    week_num: int
    name_column: str
    matches: List[CsvMatchPreview]
    all_league_matches: List[CandidateMatchInfo]
    players: List[CsvPlayerPreview]
    valid_predictions_count: int
    warnings: List[str] = []

class CommitMatchMapping(BaseModel):
    column_key: str
    action: str  # "map" | "manual" | "skip"
    match_id: Optional[int] = None
    manual_home: Optional[str] = None
    manual_away: Optional[str] = None
    multiplier: int = 1
    save_team_aliases: bool = True
    raw_home: Optional[str] = None
    raw_away: Optional[str] = None

class CommitPlayerMapping(BaseModel):
    raw_name: str
    action: str  # "existing" | "create" | "skip"
    player_id: Optional[int] = None
    new_name: Optional[str] = None
    save_player_alias: bool = True
    predictions: dict[str, Optional[str]] = {}

class CsvUploadCommitRequest(BaseModel):
    week_num: int
    matches: List[CommitMatchMapping]
    players: List[CommitPlayerMapping]

#=== GAMEWEEKS & MATCH ADMIN ===

class GameweekMatchInfo(CandidateMatchInfo):
    prediction_count: int = 0
    total_players: int = 0

class GameweekSummary(BaseModel):
    week_num: int
    matches: List[GameweekMatchInfo]
    players_predicted_count: int
    total_players: int

class ManualMatchCreate(BaseModel):
    home_team: str
    away_team: str
    scored_week: Optional[int] = None
    multiplier: int = 1
    kickoff_time: Optional[datetime] = None
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    status: Status = Status.NS

class MatchAdminUpdate(BaseModel):
    scored_week: Optional[int] = None
    clear_scored_week: bool = False
    multiplier: Optional[int] = None
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    clear_score: bool = False
    status: Optional[Status] = None
    home_team: Optional[str] = None
    away_team: Optional[str] = None

class AutofillRequest(BaseModel):
    scored_week: Optional[int] = None
    match_id: Optional[int] = None
    home_pred: int = 4
    away_pred: int = 4

class PlayerMergeRequest(BaseModel):
    target_player_id: int
    save_alias: bool = True

League.model_rebuild()
Match.model_rebuild()
PlayerLeaderboard.model_rebuild()
Prediction.model_rebuild()
LinkResponse.model_rebuild()
Week.model_rebuild()
CustomPrediction.model_rebuild()
CustomBet.model_rebuild()