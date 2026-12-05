import axios from "axios";
const API_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

// Create a base instance
export const api = axios.create({
  baseURL: API_URL, // Your FastAPI URL
});

export const formatApiError = (err, fallback = "Something went wrong.") => {
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((item) => {
        if (typeof item === "string") return item;
        const loc = Array.isArray(item?.loc) ? item.loc.join(".") : "";
        const msg = item?.msg || JSON.stringify(item);
        return loc ? `${loc}: ${msg}` : msg;
      })
      .join(" | ");
  }
  if (detail && typeof detail === "object") {
    return JSON.stringify(detail);
  }
  if (typeof err?.message === "string" && err.message.trim()) {
    return err.message;
  }
  return fallback;
};

api.interceptors.request.use((config) => {
  const adminToken = localStorage.getItem("adminToken");

  if (adminToken) {
    config.headers.Authorization = `Bearer ${adminToken}`;
  }
  return config;
});

export const getLeagues = async () => {
  const response = await api.get("/leagues/");
  return response.data;
};

export const getLeague = async (league_id) => {
  const response = await api.get(`/leagues/${league_id}`);
  return response.data;
};

export const createLeague = async (leagueData) => {
  const response = await api.post("/leagues/", leagueData);
  return response.data;
};

export const getLinks = async (league_id) => {
  const response = await api.get(`/leagues/${league_id}/links`);
  return response.data;
};
export const addLink = async (league_id, linkData) => {
  const response = await api.post(`/leagues/${league_id}/links`, linkData);
  return response.data;
};

export const deleteLink = async (id, league_id) => {
  const response = await api.delete(`/leagues/${league_id}/links/${id}`);
  return response.data;
};

export const uploadLeagueCSV = async (leagueId, weeknum, fileObject) => {
  const formData = new FormData();

  formData.append("file", fileObject);

  const response = await api.post(
    `/leagues/${leagueId}/upload/${weeknum}`,
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );

  return response.data;
};

export const getPlayers = async (league_id) => {
  const response = await api.get(`/leagues/${league_id}/players`);
  return response.data;
};
export const addPlayer = async (league_id, player_data) => {
  const response = await api.post(`/leagues/${league_id}/players`, player_data);
  return response.data;
};
export const editPlayer = async (league_id, player_id, player_data) => {
  const response = await api.patch(
    `/leagues/${league_id}/players/${player_id}`,
    player_data,
  );
  return response.data;
};
export const deletePlayer = async (league_id, player_id) => {
  await api.delete(`/leagues/${league_id}/players/${player_id}`);
};

export const sendUnknownFix = async (league_id, fix_data) => {
  const response = await api.put(`/leagues/${league_id}/predictions`, fix_data);
  return response.data;
};

export const initializeLeague = async (league_id) => {
  const response = await api.put(`/leagues/${league_id}/matches`);
  return response.data;
};

export const finalizePredictions = async (league_id) => {
  const response = await api.post(`/leagues/${league_id}/predictions`);
  return response.data;
};

export const getLeaderboard = async (league_id, weeknum) => {
  const response = await api.get(`/leaderboards/${league_id}`, {
    params: { week: weeknum },
  });
  return response.data;
};

export const initializeWeeksAPI = async (league_id) => {
  const response = await api.put(`/leagues/${league_id}/weeks`);
  return response.data;
};

export const getWeeks = async (league_id) => {
  const response = await api.get(`/leagues/${league_id}/weeks`);
  return response.data;
};

export const getScoredWeeks = async (league_id) => {
  const response = await api.get(`/leaderboards/${league_id}/weeks`, {
    params: {
      type: "scored",
    },
  });
  return response.data;
};

export const fetchAllScores = async (league_id) => {
  const response = await api.put(`/leagues/${league_id}/matches/`);
  return response.data;
};

export const autofillPredictionsAPI = async (league_id, payload = null) => {
  const response = await api.post(
    `/leagues/${league_id}/predictions:autofill`,
    payload,
  );
  return response.data;
};

export const loginAdmin = async (username, password) => {
  const formData = new URLSearchParams();
  formData.append("username", username);
  formData.append("password", password);

  // Using your axios 'api' instance
  const response = await api.post("/api/admin/login", formData, {
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });

  // Axios automatically parses the JSON for us
  const data = response.data;

  // Notice the exact camelCase key to match your interceptor!
  localStorage.setItem("adminToken", data.access_token);

  return data;
};

export const getMatches = async (leagueID, isUnset, weeknum) => {
  const response = await api.get(`/leagues/${leagueID}/matches`, {
    params: {
      unset: isUnset,
      week: weeknum,
    },
  });
  return response.data;
};

export const sendUnsetFix = async (leagueID, payload) => {
  const response = await api.patch(`/leagues/${leagueID}/fix`, payload, {
    params: { type: "unsetMatches" },
  });
  return response.data;
};

export const getPlayerPredictions = async (leagueID, playerID, weekNum) => {
  const response = await api.get(`/predictions/${leagueID}`, {
    params: { player_id: playerID, week_num: weekNum },
  });
  return response.data;
};

export const getStagingMatches = async (league_id) => {
  const response = await api.get(`/leagues/${league_id}/staging-matches`);
  return response.data;
};

export const initializeWeeksDeltaAPI = async (league_id) => {
  const response = await api.put(`/leagues/${league_id}/weeks-delta`);
  return response.data;
};

export const initializeMatchesDeltaAPI = async (league_id) => {
  const response = await api.put(`/leagues/${league_id}/matches-delta`);
  return response.data;
};

export const getCustomBets = async (league_id) => {
  const response = await api.get(`/leaderboards/${league_id}/custom-bets`);
  return response.data;
};

export const createCustomBet = async (league_id, betData) => {
  const response = await api.post(`/leagues/${league_id}/custom-bets`, betData);
  return response.data;
};

export const updateCustomBet = async (league_id, bet_id, payload) => {
  const response = await api.put(`/leagues/${league_id}/custom-bets/${bet_id}`, payload);
  return response.data;
};

export const deleteCustomBet = async (league_id, bet_id) => {
  const response = await api.delete(`/leagues/${league_id}/custom-bets/${bet_id}`);
  return response.data;
};

export const uploadCustomBetsCSV = async (league_id, fileObject) => {
  const formData = new FormData();
  formData.append("file", fileObject);
  const response = await api.post(`/leagues/${league_id}/custom-bets/upload-csv`, formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
  return response.data;
};

// === UPLOAD PREVIEW & COMMIT ===

export const previewLeagueCSV = async (leagueId, weekNum, fileObject) => {
  const formData = new FormData();
  formData.append("file", fileObject);
  const response = await api.post(
    `/leagues/${leagueId}/upload/preview`,
    formData,
    {
      params: { week_num: Number(weekNum) },
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
};

export const commitLeagueCSV = async (leagueId, payload) => {
  const response = await api.post(`/leagues/${leagueId}/upload/commit`, payload);
  return response.data;
};

// === GAMEWEEKS & MATCH ADMIN ===

export const getGameweeks = async (leagueId) => {
  const response = await api.get(`/leagues/${leagueId}/gameweeks`);
  return response.data;
};

export const getEnrichedMatches = async (leagueId) => {
  const response = await api.get(`/leagues/${leagueId}/matches/enriched`);
  return response.data;
};

export const createManualMatch = async (leagueId, payload) => {
  const response = await api.post(`/leagues/${leagueId}/matches/manual`, payload);
  return response.data;
};

export const updateMatchAdmin = async (leagueId, matchId, payload) => {
  const response = await api.patch(
    `/leagues/${leagueId}/matches/${matchId}`,
    payload,
  );
  return response.data;
};

export const deleteManualMatch = async (leagueId, matchId) => {
  const response = await api.delete(`/leagues/${leagueId}/matches/${matchId}`);
  return response.data;
};

export const deduplicateLeagueMatches = async (leagueId) => {
  const response = await api.post(`/leagues/${leagueId}/matches/deduplicate`);
  return response.data;
};

export const linkManualMatchToScraped = async (leagueId, manualId, targetId) => {
  const response = await api.post(
    `/leagues/${leagueId}/matches/${manualId}/link/${targetId}`,
  );
  return response.data;
};

// === ALIASES & PLAYER MERGE ===

export const getTeamAliases = async (leagueId) => {
  const response = await api.get(`/leagues/${leagueId}/team-aliases`);
  return response.data;
};

export const addTeamAlias = async (leagueId, payload) => {
  const response = await api.post(`/leagues/${leagueId}/team-aliases`, payload);
  return response.data;
};

export const deleteTeamAlias = async (leagueId, aliasId) => {
  const response = await api.delete(
    `/leagues/${leagueId}/team-aliases/${aliasId}`,
  );
  return response.data;
};

export const getPlayerAliases = async (leagueId) => {
  const response = await api.get(`/leagues/${leagueId}/player-aliases`);
  return response.data;
};

export const addPlayerAlias = async (leagueId, payload) => {
  const response = await api.post(
    `/leagues/${leagueId}/player-aliases`,
    payload,
  );
  return response.data;
};

export const deletePlayerAlias = async (leagueId, aliasId) => {
  const response = await api.delete(
    `/leagues/${leagueId}/player-aliases/${aliasId}`,
  );
  return response.data;
};

export const mergePlayer = async (leagueId, sourcePlayerId, payload) => {
  const response = await api.post(
    `/leagues/${leagueId}/players/${sourcePlayerId}/merge`,
    payload,
  );
  return response.data;
};

// === PUBLIC & ADMIN SCORE INPUT FORMS ===

export const getPublicForm = async (slug) => {
  const response = await api.get(`/forms/${slug}`);
  return response.data;
};

export const submitPublicForm = async (slug, payload) => {
  const response = await api.post(`/forms/${slug}/submit`, payload);
  return response.data;
};

export const getLeagueForms = async (leagueId) => {
  const response = await api.get(`/leagues/${leagueId}/forms`);
  return response.data;
};

export const getAdminFormDetail = async (leagueId, weekNum) => {
  const response = await api.get(`/leagues/${leagueId}/forms/${weekNum}`);
  return response.data;
};

export const upsertLeagueForm = async (leagueId, weekNum, payload) => {
  const response = await api.put(
    `/leagues/${leagueId}/forms/${weekNum}`,
    payload,
  );
  return response.data;
};

export const patchLeagueFormStatus = async (leagueId, weekNum, payload) => {
  const response = await api.patch(
    `/leagues/${leagueId}/forms/${weekNum}`,
    payload,
  );
  return response.data;
};

export const resolvePendingSubmission = async (
  leagueId,
  pendingId,
  payload,
) => {
  const response = await api.post(
    `/leagues/${leagueId}/pending-submissions/${pendingId}/resolve`,
    payload,
  );
  return response.data;
};

export const adminSavePlayerWeekPredictions = async (
  leagueId,
  weekNum,
  playerId,
  payload,
) => {
  const response = await api.put(
    `/leagues/${leagueId}/forms/${weekNum}/players/${playerId}/predictions`,
    payload,
  );
  return response.data;
};





