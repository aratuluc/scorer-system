import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adminSavePlayerWeekPredictions,
  autofillPredictionsAPI,
  formatApiError,
  getAdminFormDetail,
  getEnrichedMatches,
  getLeagueForms,
  patchLeagueFormStatus,
  resolvePendingSubmission,
  upsertLeagueForm,
} from "../../services/api";
import { getMaxScoredWeek } from "../../services/leaderboard_api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Lock,
  LockOpen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

function toLocalDatetimeInputValue(dateObj) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(
    dateObj.getDate(),
  )}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

function defaultManualKickoffLocal() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return toLocalDatetimeInputValue(d);
}

function formatShortDateTime(isoStr) {
  if (!isoStr) return "";
  try {
    return new Date(isoStr).toLocaleString("tr-TR", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function PendingSubmissionRow({ pending, missingPlayers, allPlayers, onResolve, isBusy }) {
  const [mode, setMode] = useState("create"); // "create" | "map"
  const [newName, setNewName] = useState(pending.raw_name);
  const [targetId, setTargetId] = useState("");
  const [saveAlias, setSaveAlias] = useState(true);

  const candidatePlayers = missingPlayers.length > 0 ? allPlayers : allPlayers;

  return (
    <div className="p-3 bg-white rounded-lg border border-amber-200 flex flex-col gap-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-slate-900">{pending.raw_name}</span>
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
            Pending New Player
          </span>
          <span className="text-[11px] text-muted-foreground font-mono">
            ({Object.keys(pending.predictions || {}).length} picks ·{" "}
            {formatShortDateTime(pending.submitted_at)})
          </span>
        </div>

        <div className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("create")}
            className={cn(
              "px-2 py-0.5 rounded font-semibold",
              mode === "create" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600",
            )}
          >
            Create Player
          </button>
          <button
            type="button"
            onClick={() => setMode("map")}
            className={cn(
              "px-2 py-0.5 rounded font-semibold",
              mode === "map" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600",
            )}
          >
            Map to Existing
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {mode === "create" ? (
          <input
            type="text"
            maxLength={30}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="h-8 px-2.5 border border-border rounded text-xs font-medium bg-white sm:w-56"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="h-8 px-2.5 border border-border rounded text-xs bg-white sm:w-52"
            >
              <option value="">Select existing player...</option>
              {candidatePlayers.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={saveAlias}
                onChange={(e) => setSaveAlias(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Remember alias</span>
            </label>
          </div>
        )}

        <div className="flex items-center gap-1.5 ml-auto">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => onResolve(pending.id, { action: "reject" })}
            className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50"
          >
            Reject
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              isBusy ||
              (mode === "create" && !newName.trim()) ||
              (mode === "map" && !targetId)
            }
            onClick={() =>
              onResolve(
                pending.id,
                mode === "create"
                  ? { action: "create", new_name: newName.trim(), save_alias: true }
                  : {
                      action: "map",
                      player_id: Number(targetId),
                      save_alias: saveAlias,
                    },
              )
            }
            className="h-7 px-3 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            Approve & Save Picks
          </Button>
        </div>
      </div>
    </div>
  );
}

function GameweekFormManager({ leagueId, onPlayersChanged }) {
  const queryClient = useQueryClient();
  const builderTitleId = useId();
  const poolSearchId = useId();

  const [selectedWeek, setSelectedWeek] = useState(null);
  const [banner, setBanner] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedReminder, setCopiedReminder] = useState(false);

  // Builder Modal State
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [builderWeek, setBuilderWeek] = useState(1);
  const [builderTitle, setBuilderTitle] = useState("");
  const [builderAutofillHome, setBuilderAutofillHome] = useState("4");
  const [builderAutofillAway, setBuilderAutofillAway] = useState("4");
  // Array of { key, match_id?, home_team, away_team, kickoff_time, competition_alias, is_manual, manual_kickoff_local?, multiplier }
  const [builderMatches, setBuilderMatches] = useState([]);
  const [poolSearch, setPoolSearch] = useState("");
  const [poolFilter, setPoolFilter] = useState("upcoming"); // "upcoming" | "unassigned" | "all"
  const [newManualHome, setNewManualHome] = useState("");
  const [newManualAway, setNewManualAway] = useState("");
  const [newManualKickoff, setNewManualKickoff] = useState(defaultManualKickoffLocal);
  const [newManualMult, setNewManualMult] = useState(1);

  // Admin Player Quick-Entry / Override Modal State
  const [editingPlayer, setEditingPlayer] = useState(null); // { player_id, player_name, predictions: { [matchId]: "2-1" } }
  const [playerScoreInputs, setPlayerScoreInputs] = useState({});

  const { data: formsList = [] } = useQuery({
    queryKey: ["leagueForms", leagueId],
    queryFn: () => getLeagueForms(leagueId),
  });

  const { data: maxWeekData } = useQuery({
    queryKey: ["scoredWeeks", leagueId],
    queryFn: () => getMaxScoredWeek(leagueId),
  });

  useEffect(() => {
    if (selectedWeek === null) {
      if (formsList.length > 0) {
        setSelectedWeek(formsList[0].week_num);
      } else if (maxWeekData !== undefined) {
        const mw = maxWeekData?.max_week || 0;
        setSelectedWeek(mw > 0 ? mw : 1);
      }
    }
  }, [formsList, maxWeekData, selectedWeek]);

  const activeWeekNum = selectedWeek || 1;

  const { data: detail, isLoading: isDetailLoading } = useQuery({
    queryKey: ["adminFormDetail", leagueId, activeWeekNum],
    queryFn: () => getAdminFormDetail(leagueId, activeWeekNum),
    enabled: Boolean(activeWeekNum),
  });

  // Lazy-load Mackolik pool only when Builder Modal is open
  const { data: poolMatches = [], isLoading: isPoolLoading } = useQuery({
    queryKey: ["enrichedMatches", leagueId],
    queryFn: () => getEnrichedMatches(leagueId),
    enabled: isBuilderOpen,
  });

  const allLeaguePlayers = useMemo(() => {
    if (!detail) return [];
    const subAsPlayers = detail.submitted_players.map((sp) => ({
      id: sp.player_id,
      name: sp.player_name,
    }));
    return [...subAsPlayers, ...detail.missing_players].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [detail]);

  const availableWeekOptions = useMemo(() => {
    const set = new Set();
    const maxW = maxWeekData?.max_week || 0;
    for (let i = 1; i <= maxW + 1; i++) set.add(i);
    formsList.forEach((f) => set.add(f.week_num));
    if (selectedWeek) set.add(selectedWeek);
    return [...set].sort((a, b) => b - a);
  }, [maxWeekData, formsList, selectedWeek]);

  const invalidateTracker = (weekToRefresh = activeWeekNum) => {
    queryClient.invalidateQueries({ queryKey: ["leagueForms", leagueId] });
    queryClient.invalidateQueries({
      queryKey: ["adminFormDetail", leagueId, weekToRefresh],
    });
    queryClient.invalidateQueries({ queryKey: ["gameweeks", leagueId] });
    queryClient.invalidateQueries({ queryKey: ["scoredWeeks", leagueId] });
    queryClient.invalidateQueries({ queryKey: ["enrichedMatches", leagueId] });
    queryClient.invalidateQueries({ queryKey: ["leaderboard", leagueId] });
  };

  const upsertFormMutation = useMutation({
    mutationFn: ({ weekNum, payload }) =>
      upsertLeagueForm(leagueId, weekNum, payload),
    onSuccess: (res) => {
      setSelectedWeek(res.week_num);
      invalidateTracker(res.week_num);
      setIsBuilderOpen(false);
      setBanner({
        type: "success",
        text: `Gameweek ${res.week_num} form published! Share the link below with your players.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Could not save Gameweek form."),
      });
    },
  });

  const toggleOpenMutation = useMutation({
    mutationFn: ({ weekNum, isOpen }) =>
      patchLeagueFormStatus(leagueId, weekNum, { is_open: isOpen }),
    onSuccess: () => {
      invalidateTracker();
    },
  });

  const resolvePendingMutation = useMutation({
    mutationFn: ({ pendingId, payload }) =>
      resolvePendingSubmission(leagueId, pendingId, payload),
    onSuccess: () => {
      invalidateTracker();
      queryClient.invalidateQueries({ queryKey: ["players", leagueId] });
      queryClient.invalidateQueries({ queryKey: ["playerAliases", leagueId] });
      onPlayersChanged?.();
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Failed to resolve pending submission."),
      });
    },
  });

  const savePlayerPredsMutation = useMutation({
    mutationFn: ({ playerId, predictions }) =>
      adminSavePlayerWeekPredictions(leagueId, activeWeekNum, playerId, {
        predictions,
      }),
    onSuccess: (res) => {
      invalidateTracker();
      setEditingPlayer(null);
      setBanner({
        type: "success",
        text: `Saved ${res.updated} predictions for ${res.player_name}.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Failed to save player predictions."),
      });
    },
  });

  const autofillMissingMutation = useMutation({
    mutationFn: () =>
      autofillPredictionsAPI(leagueId, {
        scored_week: activeWeekNum,
        home_pred: detail?.form?.autofill_home ?? 4,
        away_pred: detail?.form?.autofill_away ?? 4,
      }),
    onSuccess: (res) => {
      invalidateTracker();
      setBanner({
        type: "success",
        text: `Autofilled ${res.filled} missing prediction slot(s) in Gameweek ${activeWeekNum}.`,
      });
    },
  });

  // Open Form Builder for current week or a brand-new week
  const openBuilderForWeek = (targetWeek, existingDetail = null) => {
    setBuilderWeek(targetWeek);
    const useDetail =
      existingDetail && existingDetail.week_num === targetWeek
        ? existingDetail
        : null;
    setBuilderTitle(useDetail?.form?.title || `${targetWeek}. Hafta Tahmin Formu`);
    setBuilderAutofillHome(String(useDetail?.form?.autofill_home ?? 4));
    setBuilderAutofillAway(String(useDetail?.form?.autofill_away ?? 4));
    setBuilderMatches(
      (useDetail?.matches || []).map((m) => ({
        key: `db-${m.id}`,
        match_id: m.id,
        home_team: m.home_team,
        away_team: m.away_team,
        kickoff_time: m.kickoff_time,
        competition_alias: m.competition_alias,
        is_manual: m.is_manual,
        multiplier: m.multiplier || 1,
      })),
    );
    setNewManualHome("");
    setNewManualAway("");
    setNewManualKickoff(defaultManualKickoffLocal());
    setNewManualMult(1);
    setIsBuilderOpen(true);
  };

  const selectedDbMatchIds = useMemo(
    () => new Set(builderMatches.filter((m) => m.match_id).map((m) => m.match_id)),
    [builderMatches],
  );

  const selectedTeamWeekKeys = useMemo(
    () =>
      new Set(
        builderMatches.map(
          (m) =>
            `${m.home_team.trim().toLowerCase()}__${m.away_team
              .trim()
              .toLowerCase()}__${(m.kickoff_time || "").slice(0, 10)}`,
        ),
      ),
    [builderMatches],
  );

  const filteredPool = useMemo(() => {
    const now = Date.now();
    const tenDaysMs = 10 * 24 * 60 * 60 * 1000;
    const q = poolSearch.trim().toLowerCase();
    const seenKeys = new Set();
    const result = [];

    for (const m of poolMatches) {
      if (selectedDbMatchIds.has(m.id)) continue;

      const datePart = (m.kickoff_time || "").slice(0, 10);
      const teamDateKey = `${m.home_team.trim().toLowerCase()}__${m.away_team
        .trim()
        .toLowerCase()}__${datePart}`;
      const teamWeekKey = `${m.home_team.trim().toLowerCase()}__${m.away_team
        .trim()
        .toLowerCase()}__wk${m.fixture_week}`;

      if (selectedTeamWeekKeys.has(teamDateKey)) continue;
      if (seenKeys.has(teamDateKey) || (!m.is_manual && seenKeys.has(teamWeekKey))) {
        continue;
      }

      if (poolFilter === "upcoming") {
        if (m.scored_week && m.scored_week !== builderWeek) continue;
        if (m.status === "full time") continue;
        const koMs = new Date(m.kickoff_time).getTime();
        if (koMs < now - 6 * 3600 * 1000 || koMs > now + tenDaysMs) continue;
      } else if (poolFilter === "unassigned") {
        if (m.scored_week) continue;
      }

      if (
        q &&
        !m.home_team.toLowerCase().includes(q) &&
        !m.away_team.toLowerCase().includes(q) &&
        !(m.competition_alias || "").toLowerCase().includes(q)
      ) {
        continue;
      }

      seenKeys.add(teamDateKey);
      if (!m.is_manual) seenKeys.add(teamWeekKey);
      result.push(m);
    }

    return result;
  }, [
    poolMatches,
    selectedDbMatchIds,
    selectedTeamWeekKeys,
    poolFilter,
    poolSearch,
    builderWeek,
  ]);

  const addPoolMatchToBuilder = (m) => {
    setBuilderMatches((prev) => [
      ...prev,
      {
        key: `db-${m.id}`,
        match_id: m.id,
        home_team: m.home_team,
        away_team: m.away_team,
        kickoff_time: m.kickoff_time,
        competition_alias: m.competition_alias,
        is_manual: m.is_manual,
        multiplier: m.multiplier || 1,
      },
    ]);
  };

  const addInlineManualToBuilder = () => {
    if (!newManualHome.trim() || !newManualAway.trim()) return;
    const isoKo = newManualKickoff
      ? new Date(newManualKickoff).toISOString()
      : new Date(Date.now() + 86400000).toISOString();
    setBuilderMatches((prev) => [
      ...prev,
      {
        key: `manual-${Date.now()}-${Math.random()}`,
        match_id: null,
        home_team: newManualHome.trim(),
        away_team: newManualAway.trim(),
        kickoff_time: isoKo,
        competition_alias: "Manual",
        is_manual: true,
        multiplier: newManualMult,
      },
    ]);
    setNewManualHome("");
    setNewManualAway("");
    setNewManualMult(1);
  };

  const handleSaveBuilder = (e) => {
    e.preventDefault();
    if (builderMatches.length === 0) return;

    upsertFormMutation.mutate({
      weekNum: Number(builderWeek),
      payload: {
        title: builderTitle.trim() || null,
        is_open: detail?.form ? detail.form.is_open : true,
        autofill_home: parseInt(builderAutofillHome, 10) || 4,
        autofill_away: parseInt(builderAutofillAway, 10) || 4,
        matches: builderMatches.map((m) =>
          m.match_id
            ? { match_id: m.match_id, multiplier: m.multiplier }
            : {
                manual_home: m.home_team,
                manual_away: m.away_team,
                manual_kickoff: m.kickoff_time,
                multiplier: m.multiplier,
              },
        ),
      },
    });
  };

  const shareUrl = detail?.form
    ? `${window.location.origin}/form/${detail.form.slug}`
    : "";

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopyMissingReminder = async () => {
    if (!detail) return;
    const names = detail.missing_players.map((p) => p.name).join(", ");
    const lines = [
      `⏰ ${activeWeekNum}. Hafta tahmin formunu henüz doldurmayanlar (${detail.missing_players.length}): ${names}`,
    ];
    if (shareUrl) lines.push(`🔗 Form: ${shareUrl}`);
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopiedReminder(true);
    setTimeout(() => setCopiedReminder(false), 2000);
  };

  const openAdminPlayerModal = (playerObj, existingPredsMap = {}) => {
    const initial = {};
    (detail?.matches || []).forEach((m) => {
      const str = existingPredsMap[m.id] || "";
      const parts = str.split("-");
      initial[m.id] = {
        home: parts.length === 2 ? parts[0] : "",
        away: parts.length === 2 ? parts[1] : "",
      };
    });
    setPlayerScoreInputs(initial);
    setEditingPlayer(playerObj);
  };

  const handleAdminPlayerSave = (e) => {
    e.preventDefault();
    if (!editingPlayer || !detail) return;
    const list = [];
    detail.matches.forEach((m) => {
      const entry = playerScoreInputs[m.id];
      if (entry && entry.home !== "" && entry.away !== "") {
        list.push({
          match_id: m.id,
          home_pred: parseInt(entry.home, 10),
          away_pred: parseInt(entry.away, 10),
        });
      }
    });
    savePlayerPredsMutation.mutate({
      playerId: editingPlayer.id,
      predictions: list,
    });
  };

  const nextNewWeek = (maxWeekData?.max_week || 0) + 1;

  return (
    <Card className="border border-border bg-white shadow-sm rounded-xl overflow-hidden">
      <CardHeader className="p-4 sm:p-5 border-b border-border bg-slate-50/60">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-blue-600" />
              <span>Gameweek Form Builder & Live Tracker</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground mt-0.5">
              Publish shareable player score sheets with rolling kickoff/goal
              locks and track submissions live
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select Gameweek"
              value={String(activeWeekNum)}
              onChange={(e) => setSelectedWeek(Number(e.target.value))}
              className="h-8 px-2.5 bg-white border border-border rounded-md text-xs font-bold text-slate-800"
            >
              {availableWeekOptions.map((w) => (
                <option key={w} value={String(w)}>
                  Gameweek {w}
                </option>
              ))}
            </select>

            <Button
              type="button"
              size="sm"
              onClick={() => openBuilderForWeek(nextNewWeek, null)}
              className="h-8 px-3 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>+ New Week ({nextNewWeek})</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 flex flex-col gap-5">
        {banner && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "p-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2",
              banner.type === "success"
                ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                : "bg-rose-50 text-rose-900 border-rose-200",
            )}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isDetailLoading ? (
          <div className="py-8 flex justify-center">
            <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : !detail?.form ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                No Shareable Form Published for Gameweek {activeWeekNum} Yet
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {detail?.matches?.length > 0
                  ? `${detail.matches.length} matches are already assigned to Gameweek ${activeWeekNum}. Publish a form link or manage submissions below.`
                  : "Pick upcoming Mackolik fixtures or add manual matches to generate a shareable player link."}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => openBuilderForWeek(activeWeekNum, detail)}
              className="h-9 px-4 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shrink-0"
            >
              Build & Publish GW {activeWeekNum} Form
            </Button>
          </div>
        ) : (
          /* Shareable Link Bar */
          <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase",
                    detail.form.is_open
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-800",
                  )}
                >
                  {detail.form.is_open ? (
                    <>
                      <LockOpen className="w-3 h-3" /> Open
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" /> Closed
                    </>
                  )}
                </span>
                <span className="text-xs font-extrabold text-slate-900 truncate">
                  {detail.form.title || `Gameweek ${activeWeekNum} Form`}
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  ({detail.matches.length} matches · default{" "}
                  {detail.form.autofill_home}-{detail.form.autofill_away})
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs font-mono text-blue-700 truncate">
                <span className="truncate select-all">{shareUrl}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                onClick={handleCopyShareLink}
                className="h-8 px-3 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </Button>

              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-border bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <span>Preview</span>
                <ExternalLink className="w-3 h-3" />
              </a>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openBuilderForWeek(activeWeekNum, detail)}
                className="h-8 px-2.5 text-xs font-semibold bg-white"
              >
                <Edit3 className="w-3.5 h-3.5 mr-1" />
                Edit Form
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  toggleOpenMutation.mutate({
                    weekNum: activeWeekNum,
                    isOpen: !detail.form.is_open,
                  })
                }
                className="h-8 px-2.5 text-xs font-semibold bg-white"
              >
                {detail.form.is_open ? "Close Form" : "Reopen Form"}
              </Button>
            </div>
          </div>
        )}

        {/* Pending New Player Submissions Queue */}
        {detail?.pending_submissions?.length > 0 && (
          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-col gap-2.5">
            <h4 className="text-xs font-extrabold text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-amber-600" />
              <span>
                Pending New Player Submissions (
                {detail.pending_submissions.length})
              </span>
            </h4>
            {detail.pending_submissions.map((pend) => (
              <PendingSubmissionRow
                key={pend.id}
                pending={pend}
                missingPlayers={detail.missing_players}
                allPlayers={allLeaguePlayers}
                isBusy={resolvePendingMutation.isPending}
                onResolve={(pendingId, payload) =>
                  resolvePendingMutation.mutate({ pendingId, payload })
                }
              />
            ))}
          </div>
        )}

        {/* Submission Tracker (Submitted vs Missing) */}
        {detail && detail.matches.length > 0 && (
          <div className="border border-slate-200 rounded-xl bg-slate-50/40 p-4">
            <Tabs defaultValue="missing" className="w-full">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-2">
                <TabsList
                  variant="line"
                  aria-label="Submission status tabs"
                  className="border-b-0 w-auto gap-4"
                >
                  <TabsTrigger
                    value="missing"
                    className="px-2 py-1.5 text-xs font-bold"
                  >
                    Missing Players ({detail.missing_players.length})
                  </TabsTrigger>
                  <TabsTrigger
                    value="submitted"
                    className="px-2 py-1.5 text-xs font-bold"
                  >
                    Submitted ({detail.submitted_players.length} /{" "}
                    {detail.submitted_players.length +
                      detail.missing_players.length}
                    )
                  </TabsTrigger>
                </TabsList>

                {detail.missing_players.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCopyMissingReminder}
                      className="h-8 px-3 text-xs font-semibold bg-white"
                    >
                      {copiedReminder ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied Reminder!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                          <span>Copy Missing List</span>
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={autofillMissingMutation.isPending}
                      onClick={() => autofillMissingMutation.mutate()}
                      className="h-8 px-3 text-xs font-semibold bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Autofill Missing</span>
                    </Button>
                  </div>
                )}
              </div>

              <TabsContent value="missing" className="mt-3">
                {detail.missing_players.length === 0 ? (
                  <div className="p-4 rounded-lg bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Every player in the league has submitted for Gameweek{" "}
                      {activeWeekNum}!
                    </span>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white max-h-72 overflow-y-auto">
                    {detail.missing_players.map((mp) => (
                      <div
                        key={mp.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
                          <span className="text-sm font-semibold text-slate-800 break-words">
                            {mp.name}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openAdminPlayerModal(mp, {})}
                          className="h-8 px-3 text-xs font-semibold shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                          <span>Enter Picks</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="submitted" className="mt-3">
                {detail.submitted_players.length === 0 ? (
                  <p className="p-5 text-center text-xs text-muted-foreground italic bg-white rounded-lg border border-slate-200">
                    No submissions yet for Gameweek {activeWeekNum}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white max-h-72 overflow-y-auto">
                    {detail.submitted_players.map((sp) => (
                      <div
                        key={sp.player_id}
                        className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span className="text-sm font-semibold text-slate-800 break-words">
                            {sp.player_name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-mono font-semibold shrink-0">
                            {sp.predicted_count}/{detail.matches.length}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            openAdminPlayerModal(
                              { id: sp.player_id, name: sp.player_name },
                              sp.predictions,
                            )
                          }
                          className="h-8 px-3 text-xs font-semibold shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                          <span>View / Edit</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </CardContent>

      {/* =================================================================
          MODAL 1: FORM BUILDER (PICK MACKOLIK + MANUAL MATCHES)
         ================================================================= */}
      <Dialog open={isBuilderOpen} onOpenChange={setIsBuilderOpen}>
        <DialogContent className="sm:max-w-3xl bg-white border border-border rounded-xl shadow-xl p-5 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-slate-900">
              Configure Gameweek {builderWeek} Prediction Form
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select fixtures from Mackolik or add manual matches, set point
              multipliers, and publish your shareable link.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveBuilder} className="flex flex-col gap-4 mt-2">
            {/* Meta settings row */}
            <div className="grid grid-cols-1 sm:grid-cols-[90px_1fr_140px] gap-2.5 bg-slate-50 p-3 rounded-lg border border-border">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold uppercase text-slate-600">
                  Week #
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={builderWeek}
                  onChange={(e) =>
                    setBuilderWeek(Number(e.target.value.replace(/\D/g, "")) || 1)
                  }
                  className="h-8 px-2.5 bg-white border border-border rounded text-xs font-mono font-bold"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={builderTitleId}
                  className="text-[10px] font-bold uppercase text-slate-600"
                >
                  Form Display Title (Turkish)
                </label>
                <input
                  id={builderTitleId}
                  type="text"
                  value={builderTitle}
                  onChange={(e) => setBuilderTitle(e.target.value)}
                  placeholder="14. Hafta Tahmin Formu"
                  className="h-8 px-2.5 bg-white border border-border rounded text-xs font-semibold"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold uppercase text-slate-600">
                  Locked Default
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={builderAutofillHome}
                    onChange={(e) =>
                      setBuilderAutofillHome(e.target.value.replace(/\D/g, ""))
                    }
                    className="h-8 w-12 text-center bg-white border border-border rounded text-xs font-mono font-bold"
                  />
                  <span className="text-slate-400 font-bold">-</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={builderAutofillAway}
                    onChange={(e) =>
                      setBuilderAutofillAway(e.target.value.replace(/\D/g, ""))
                    }
                    className="h-8 w-12 text-center bg-white border border-border rounded text-xs font-mono font-bold"
                  />
                </div>
              </div>
            </div>

            {/* Selected Matches in This Form */}
            <div className="flex flex-col gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Selected Matches in Form ({builderMatches.length})
              </h4>

              {builderMatches.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-slate-300 text-center text-xs text-muted-foreground">
                  Click &ldquo;+ Add&rdquo; on Mackolik fixtures below or add a
                  manual match.
                </div>
              ) : (
                <div className="divide-y divide-border border border-border rounded-lg max-h-52 overflow-y-auto bg-white">
                  {builderMatches.map((m, idx) => (
                    <div
                      key={m.key}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-600 shrink-0">
                          {m.competition_alias || "Match"}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">
                          {m.home_team} vs {m.away_team}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                          {formatShortDateTime(m.kickoff_time)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex rounded border border-border bg-slate-100 p-0.5 text-[10px]">
                          {[1, 2, 3].map((mv) => (
                            <button
                              key={mv}
                              type="button"
                              onClick={() =>
                                setBuilderMatches((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, multiplier: mv } : x,
                                  ),
                                )
                              }
                              className={cn(
                                "px-1.5 py-0.5 rounded font-mono font-bold",
                                m.multiplier === mv
                                  ? mv > 1
                                    ? "bg-amber-500 text-white"
                                    : "bg-white text-slate-900 shadow-2xs"
                                  : "text-slate-500",
                              )}
                            >
                              {mv}x
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setBuilderMatches((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          aria-label="Remove match"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add Manual Match Inline */}
            <div className="p-3 rounded-lg border border-indigo-100 bg-indigo-50/40 flex flex-col gap-2">
              <span className="text-[11px] font-bold text-indigo-950">
                Add Custom / Manual Match (with Kickoff Time for Auto-Lock)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_175px_auto] gap-2 items-end">
                <input
                  type="text"
                  value={newManualHome}
                  onChange={(e) => setNewManualHome(e.target.value)}
                  placeholder="Home team"
                  className="h-8 px-2.5 bg-white border border-border rounded text-xs"
                />
                <input
                  type="text"
                  value={newManualAway}
                  onChange={(e) => setNewManualAway(e.target.value)}
                  placeholder="Away team"
                  className="h-8 px-2.5 bg-white border border-border rounded text-xs"
                />
                <input
                  type="datetime-local"
                  value={newManualKickoff}
                  onChange={(e) => setNewManualKickoff(e.target.value)}
                  className="h-8 px-2 bg-white border border-border rounded text-[11px] font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={addInlineManualToBuilder}
                  disabled={!newManualHome.trim() || !newManualAway.trim()}
                  className="h-8 px-3 text-xs font-bold bg-white text-indigo-700 border-indigo-200"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add
                </Button>
              </div>
            </div>

            {/* Synced Mackolik Fixture Picker */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Pick from Synced Mackolik Pool
                </span>
                <div className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-[11px]">
                  {[
                    { key: "upcoming", label: "Next 10 Days" },
                    { key: "unassigned", label: "All Unassigned" },
                    { key: "all", label: "All Synced" },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPoolFilter(opt.key)}
                      className={cn(
                        "px-2 py-0.5 rounded font-semibold",
                        poolFilter === opt.key
                          ? "bg-white text-blue-700 shadow-2xs"
                          : "text-slate-600",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <search>
                <div className="relative">
                  <label htmlFor={poolSearchId} className="sr-only">
                    Search Mackolik pool
                  </label>
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={poolSearchId}
                    type="search"
                    value={poolSearch}
                    onChange={(e) => setPoolSearch(e.target.value)}
                    placeholder="Filter by team or competition..."
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full h-8 pl-8 pr-3 bg-slate-50 border border-border rounded text-xs"
                  />
                </div>
              </search>

              <div className="divide-y divide-border border border-border rounded-lg max-h-52 overflow-y-auto bg-white">
                {isPoolLoading ? (
                  <p className="p-4 text-center text-xs text-muted-foreground">
                    Loading synced Mackolik fixtures...
                  </p>
                ) : filteredPool.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted-foreground italic">
                    No matching fixtures in this filter (try &ldquo;All
                    Unassigned&rdquo; or run Sync Structure on Scraping tab).
                  </p>
                ) : (
                  filteredPool.slice(0, 80).map((m) => (
                    <div
                      key={m.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-600 shrink-0">
                          {m.competition_alias || "Comp"} · Wk {m.fixture_week}
                        </span>
                        <span className="font-medium text-slate-800 truncate">
                          {m.home_team} vs {m.away_team}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {formatShortDateTime(m.kickoff_time)}
                        </span>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => addPoolMatchToBuilder(m)}
                        className="h-7 px-2.5 text-[11px] font-semibold shrink-0"
                      >
                        <Plus className="w-3 h-3 mr-1" />
                        Add
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <DialogFooter className="pt-2 border-t border-border">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsBuilderOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={
                  builderMatches.length === 0 || upsertFormMutation.isPending
                }
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4"
              >
                {upsertFormMutation.isPending
                  ? "Publishing..."
                  : `Save & Publish Gameweek ${builderWeek} Form`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* =================================================================
          MODAL 2: ADMIN PLAYER QUICK ENTRY / OVERRIDE
         ================================================================= */}
      <Dialog
        open={Boolean(editingPlayer)}
        onOpenChange={(open) => !open && setEditingPlayer(null)}
      >
        <DialogContent className="sm:max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl p-6 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-slate-900">
              Picks for {editingPlayer?.name} — Gameweek {activeWeekNum}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Enter or edit predicted scores directly (bypasses player kickoff
              locks).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleAdminPlayerSave}
            className="flex flex-col gap-4 mt-2"
          >
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/40">
              {(detail?.matches || []).map((m) => {
                const sc = playerScoreInputs[m.id] || { home: "", away: "" };
                return (
                  <div
                    key={m.id}
                    className="px-4 py-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-xs sm:text-sm bg-white"
                  >
                    <div className="text-right font-semibold text-slate-800 break-words">
                      {m.home_team}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`${m.home_team} score`}
                        value={sc.home}
                        onChange={(e) =>
                          setPlayerScoreInputs((prev) => ({
                            ...prev,
                            [m.id]: {
                              ...sc,
                              home: e.target.value.replace(/\D/g, ""),
                            },
                          }))
                        }
                        placeholder="-"
                        className="h-9 w-12 text-center border border-slate-300 rounded-md font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-slate-400 font-bold">:</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`${m.away_team} score`}
                        value={sc.away}
                        onChange={(e) =>
                          setPlayerScoreInputs((prev) => ({
                            ...prev,
                            [m.id]: {
                              ...sc,
                              away: e.target.value.replace(/\D/g, ""),
                            },
                          }))
                        }
                        placeholder="-"
                        className="h-9 w-12 text-center border border-slate-300 rounded-md font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div className="text-left font-semibold text-slate-800 break-words flex items-center gap-1.5">
                      <span>{m.away_team}</span>
                      {m.multiplier > 1 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 shrink-0">
                          {m.multiplier}x
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEditingPlayer(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savePlayerPredsMutation.isPending}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold"
              >
                {savePlayerPredsMutation.isPending
                  ? "Saving..."
                  : "Save Player Predictions"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default GameweekFormManager;
