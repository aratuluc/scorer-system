import { useId, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  autofillPredictionsAPI,
  createManualMatch,
  deleteManualMatch,
  formatApiError,
  getEnrichedMatches,
  getGameweeks,
  getLinks,
  linkManualMatchToScraped,
  updateMatchAdmin,
} from "@/services/api";
import { getLeaderboardTitle } from "@/services/leaderboard_api";
import AdminNav from "../common/AdminNav";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Calendar,
  Check,
  ChevronDown,
  Edit3,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS_LABELS = {
  "not started": "NS",
  live: "LIVE",
  "full time": "FT",
};

function AutofillPopover({
  label,
  missingInfo,
  onConfirm,
  isPending,
  compact = false,
}) {
  const [open, setOpen] = useState(false);
  const [homePred, setHomePred] = useState("4");
  const [awayPred, setAwayPred] = useState("4");

  const handleSubmit = async (e) => {
    e.preventDefault();
    const h = parseInt(homePred, 10);
    const a = parseInt(awayPred, 10);
    if (Number.isNaN(h) || Number.isNaN(a)) return;
    await onConfirm(h, a);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "text-[11px] font-semibold bg-white",
            compact ? "h-7 px-2" : "h-8 px-2.5",
          )}
        >
          <Sparkles className="w-3 h-3 mr-1 text-indigo-600" />
          <span>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-64 p-3 bg-white border border-border rounded-lg shadow-lg"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          <div>
            <p className="text-xs font-bold text-slate-900">
              Autofill Missing Predictions
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {missingInfo}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-0.5">
              <label className="text-[10px] font-semibold text-slate-600">
                Home Pred
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={homePred}
                onChange={(e) => setHomePred(e.target.value.replace(/\D/g, ""))}
                className="h-8 px-2 border border-border rounded text-xs font-mono text-center font-bold"
              />
            </div>
            <div className="flex flex-col gap-0.5">
              <label className="text-[10px] font-semibold text-slate-600">
                Away Pred
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={awayPred}
                onChange={(e) => setAwayPred(e.target.value.replace(/\D/g, ""))}
                className="h-8 px-2 border border-border rounded text-xs font-mono text-center font-bold"
              />
            </div>
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={isPending}
            className="h-8 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {isPending ? "Filling..." : `Fill Missing (${homePred}-${awayPred})`}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function ScoreEditorPopover({ match, onSave, isPending }) {
  const [open, setOpen] = useState(false);
  const [homeScore, setHomeScore] = useState(
    match.home_score !== null && match.home_score !== undefined
      ? String(match.home_score)
      : "",
  );
  const [awayScore, setAwayScore] = useState(
    match.away_score !== null && match.away_score !== undefined
      ? String(match.away_score)
      : "",
  );
  const [status, setStatus] = useState(match.status || "full time");

  const isLive = match.status === "live";
  const isFinished = match.status === "full time" || match.status === "FT";
  const statusShort = STATUS_LABELS[match.status] || match.status || "NS";

  const handleOpenChange = (next) => {
    if (next) {
      setHomeScore(
        match.home_score !== null && match.home_score !== undefined
          ? String(match.home_score)
          : "",
      );
      setAwayScore(
        match.away_score !== null && match.away_score !== undefined
          ? String(match.away_score)
          : "",
      );
      setStatus(
        match.status === "not started" ? "full time" : match.status || "full time",
      );
    }
    setOpen(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (homeScore === "" || awayScore === "") return;
    await onSave({
      home_score: parseInt(homeScore, 10),
      away_score: parseInt(awayScore, 10),
      status,
    });
    setOpen(false);
  };

  const handleClear = async () => {
    await onSave({ clear_score: true });
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Click to edit match score or status"
          className={cn(
            "group inline-flex items-center gap-1.5 font-extrabold text-xs px-2.5 py-1 rounded-md min-w-[74px] justify-center font-mono border transition-colors",
            isLive
              ? "bg-red-50 text-red-600 border-red-200 hover:bg-red-100"
              : isFinished
              ? "bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200"
              : "bg-slate-50 text-slate-600 border-border hover:bg-slate-100",
          )}
        >
          <span>
            {match.home_score !== null && match.away_score !== null
              ? `${match.home_score} - ${match.away_score}`
              : "vs"}
          </span>
          <span className="text-[9px] uppercase font-bold opacity-75">
            {statusShort}
          </span>
          <Edit3 className="w-2.5 h-2.5 opacity-40 group-hover:opacity-100" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        className="w-64 p-3 bg-white border border-border rounded-lg shadow-lg"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          <p className="text-xs font-bold text-slate-900">
            Update Match Score & Status
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-0.5">
              <label className="text-[10px] font-semibold text-slate-600 truncate">
                {match.home_team}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={homeScore}
                onChange={(e) => setHomeScore(e.target.value.replace(/\D/g, ""))}
                placeholder="0"
                className="h-8 px-2 border border-border rounded text-xs font-mono text-center font-bold"
              />
            </div>
            <div className="flex flex-col gap-0.5">
              <label className="text-[10px] font-semibold text-slate-600 truncate">
                {match.away_team}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={awayScore}
                onChange={(e) => setAwayScore(e.target.value.replace(/\D/g, ""))}
                placeholder="0"
                className="h-8 px-2 border border-border rounded text-xs font-mono text-center font-bold"
              />
            </div>
          </div>

          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] font-semibold text-slate-600">
              Match Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-8 px-2 border border-border rounded text-xs bg-white"
            >
              <option value="full time">Full Time (FT)</option>
              <option value="live">Live</option>
              <option value="not started">Not Started (NS)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {match.home_score !== null && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClear}
                disabled={isPending}
                className="h-7 text-[11px] text-rose-600 hover:text-rose-700 px-2"
              >
                Clear Score
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={homeScore === "" || awayScore === "" || isPending}
              className="h-7 text-xs ml-auto"
            >
              Save Score
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function LinkScrapedMatchPopover({ leagueId, manualMatch, onLink }) {
  const [open, setOpen] = useState(false);

  const { data: enrichedMatches = [], isLoading } = useQuery({
    queryKey: ["enrichedMatches", leagueId],
    queryFn: () => getEnrichedMatches(leagueId),
    enabled: open,
  });

  const scrapedMatches = useMemo(
    () => enrichedMatches.filter((m) => !m.is_manual),
    [enrichedMatches],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-[11px] text-indigo-700 border-indigo-200 hover:bg-indigo-50"
          title="Transfer predictions to a synced Mackolik fixture"
        >
          <Link2 className="w-3 h-3 mr-1" />
          <span>Link Mackolik</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[360px] p-0 bg-white border border-border rounded-lg shadow-lg"
      >
        <Command className="bg-white rounded-lg">
          <CommandInput
            placeholder="Search synced Mackolik fixture..."
            autoCorrect="off"
            spellCheck={false}
          />
          <CommandList className="max-h-64">
            <CommandEmpty>
              {isLoading
                ? "Loading Mackolik fixtures..."
                : "No Mackolik fixture found."}
            </CommandEmpty>
            <CommandGroup heading="Transfer predictions & multiplier into:">
              {scrapedMatches.map((m) => (
                <CommandItem
                  key={`link-target-${m.id}`}
                  value={`${m.home_team} ${m.away_team} ${m.competition_alias || ""} Wk ${m.fixture_week}`}
                  onSelect={() => {
                    onLink(manualMatch.id, m.id);
                    setOpen(false);
                  }}
                  className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                >
                  <span className="font-semibold text-xs text-slate-800">
                    {m.home_team} vs {m.away_team}
                  </span>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {m.competition_alias || "Comp"} · Wk {m.fixture_week}
                    {m.scored_week ? ` · GW ${m.scored_week}` : " · Unassigned"}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function AssignGameweekPopover({ match, maxWeek, onAssign }) {
  const [open, setOpen] = useState(false);
  const [gwInput, setGwInput] = useState(
    match.scored_week ? String(match.scored_week) : String((maxWeek || 0) + 1),
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    const w = parseInt(gwInput, 10);
    if (!w || w < 1) return;
    await onAssign(match.id, w);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "px-2 py-0.5 rounded text-[10px] font-bold font-mono border transition-colors",
            match.scored_week
              ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
              : "bg-slate-50 text-slate-500 border-border hover:bg-slate-100 hover:text-slate-800",
          )}
        >
          {match.scored_week ? `GW ${match.scored_week}` : "+ Assign GW"}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-52 p-3 bg-white border border-border rounded-lg shadow-lg"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <label className="text-xs font-bold text-slate-800">
            Assign to Gameweek #
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={gwInput}
              onChange={(e) => setGwInput(e.target.value.replace(/\D/g, ""))}
              className="h-8 w-20 px-2 border border-border rounded text-xs font-mono font-bold"
            />
            <Button type="submit" size="sm" className="h-8 text-xs flex-1">
              Save
            </Button>
          </div>
          {match.scored_week && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={async () => {
                await onAssign(match.id, null);
                setOpen(false);
              }}
              className="h-7 text-[11px] text-rose-600"
            >
              Unassign from GW {match.scored_week}
            </Button>
          )}
        </form>
      </PopoverContent>
    </Popover>
  );
}

function WeekOverview() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const compSearchId = useId();
  const manualHomeId = useId();
  const manualAwayId = useId();
  const manualWeekId = useId();

  const [activeTab, setActiveTab] = useState("gameweeks");
  const [banner, setBanner] = useState(null);
  const [compSearch, setCompSearch] = useState("");
  const [compFilter, setCompFilter] = useState("all"); // all | assigned | unassigned

  // Create Manual Match Modal
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualHome, setManualHome] = useState("");
  const [manualAway, setManualAway] = useState("");
  const [manualWeek, setManualWeek] = useState("1");
  const [manualMultiplier, setManualMultiplier] = useState(1);

  const { data: leagueTitleData } = useQuery({
    queryKey: ["leagueInfo", id],
    queryFn: () => getLeaderboardTitle(id),
  });

  const { data: gameweeks = [], isLoading: isGwLoading } = useQuery({
    queryKey: ["gameweeks", id],
    queryFn: () => getGameweeks(id),
  });

  const { data: linkList = [], isLoading: isLinksLoading } = useQuery({
    queryKey: ["links", id],
    queryFn: () => getLinks(id),
    enabled: activeTab === "competitions",
  });

  const maxScoredWeek = useMemo(
    () =>
      gameweeks.reduce(
        (acc, gw) => (gw.week_num > acc ? gw.week_num : acc),
        0,
      ),
    [gameweeks],
  );

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["gameweeks", id] });
    queryClient.invalidateQueries({ queryKey: ["links", id] });
    queryClient.invalidateQueries({ queryKey: ["enrichedMatches", id] });
    queryClient.invalidateQueries({ queryKey: ["matches", id] });
    queryClient.invalidateQueries({ queryKey: ["scoredWeeks", id] });
    queryClient.invalidateQueries({ queryKey: ["leaderboard", id] });
  };

  const updateMatchMutation = useMutation({
    mutationFn: ({ matchId, payload }) => updateMatchAdmin(id, matchId, payload),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Failed to update match."),
      });
    },
  });

  const createManualMutation = useMutation({
    mutationFn: (payload) => createManualMatch(id, payload),
    onSuccess: (created) => {
      invalidateAll();
      setIsManualModalOpen(false);
      setManualHome("");
      setManualAway("");
      setManualMultiplier(1);
      setBanner({
        type: "success",
        text: `Created manual match "${created.home_team} vs ${created.away_team}" in Gameweek ${created.scored_week}.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Could not create manual match."),
      });
    },
  });

  const deleteManualMutation = useMutation({
    mutationFn: (matchId) => deleteManualMatch(id, matchId),
    onSuccess: () => {
      invalidateAll();
      setBanner({ type: "success", text: "Manual match deleted." });
    },
  });

  const linkManualMutation = useMutation({
    mutationFn: ({ manualId, targetId }) =>
      linkManualMatchToScraped(id, manualId, targetId),
    onSuccess: (res) => {
      invalidateAll();
      setBanner({
        type: "success",
        text: `Linked manual match into Mackolik fixture (${res.predictions_transferred} predictions transferred).`,
      });
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Failed to link manual match."),
      });
    },
  });

  const autofillMutation = useMutation({
    mutationFn: (payload) => autofillPredictionsAPI(id, payload),
    onSuccess: (res) => {
      invalidateAll();
      setBanner({
        type: "success",
        text: `Autofilled ${res.filled} missing prediction slot(s). Leaderboard cache is updating!`,
      });
    },
    onError: (err) => {
      setBanner({
        type: "error",
        text: formatApiError(err, "Autofill failed."),
      });
    },
  });

  const openManualModal = () => {
    setManualWeek(String((maxScoredWeek || 0) + 1));
    setIsManualModalOpen(true);
  };

  const handleCreateManualSubmit = (e) => {
    e.preventDefault();
    const w = parseInt(manualWeek, 10);
    if (!manualHome.trim() || !manualAway.trim() || !w) return;
    createManualMutation.mutate({
      home_team: manualHome.trim(),
      away_team: manualAway.trim(),
      scored_week: w,
      multiplier: manualMultiplier,
    });
  };

  // Reverse order so the newest Gameweek is right at the top
  const orderedGameweeks = useMemo(
    () => [...gameweeks].sort((a, b) => b.week_num - a.week_num),
    [gameweeks],
  );

  if (isGwLoading) {
    return (
      <div className="p-4 max-w-4xl mx-auto flex flex-col justify-center items-center h-[300px]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-muted-foreground mt-4 font-semibold font-mono">
          Loading Gameweeks...
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-4xl mx-auto flex flex-col gap-5">
      <AdminNav leagueName={leagueTitleData?.title || ""} />

      {banner && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2",
            banner.type === "success"
              ? "bg-emerald-50 text-emerald-900 border-emerald-200"
              : "bg-rose-50 text-rose-900 border-rose-200",
          )}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Close message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="w-full"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-border shadow-xs">
          <TabsList
            variant="line"
            aria-label="Fixtures view mode"
            className="gap-4"
          >
            <TabsTrigger
              value="gameweeks"
              className="px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Trophy className="w-3.5 h-3.5 text-blue-600" />
              <span>Gameweeks / Scored ({gameweeks.length})</span>
            </TabsTrigger>
            <TabsTrigger
              value="competitions"
              className="px-3 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-slate-600" />
              <span>
                Mackolik Competitions
                {activeTab === "competitions" && !isLinksLoading
                  ? ` (${linkList.length})`
                  : ""}
              </span>
            </TabsTrigger>
          </TabsList>

          <Button
            type="button"
            size="sm"
            onClick={openManualModal}
            className="h-8 px-3 text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Manual Match</span>
          </Button>
        </div>

        {/* ============================================================
            TAB 1: GAMEWEEKS (SCORED WEEKS)
           ============================================================ */}
        <TabsContent value="gameweeks">
          <div className="flex flex-col gap-4 mt-3">
            {orderedGameweeks.length === 0 ? (
              <div className="text-center p-10 bg-white rounded-xl border border-border text-muted-foreground text-xs shadow-xs">
                No Gameweeks created yet. Upload a Google Form CSV on the
                Dashboard tab or click &ldquo;Add Manual Match&rdquo; above to
                start Gameweek 1.
              </div>
            ) : (
              orderedGameweeks.map((gw, gwIndex) => (
                <div
                  key={gw.week_num}
                  className="bg-white border border-border rounded-xl shadow-xs overflow-hidden"
                >
                  <Collapsible defaultOpen={gwIndex === 0}>
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/70 border-b border-border">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="flex items-center gap-2.5 text-left flex-1"
                        >
                          <span className="px-2.5 py-0.5 rounded bg-blue-600 text-white text-xs font-extrabold font-mono">
                            Gameweek {gw.week_num}
                          </span>
                          <span className="text-xs font-semibold text-slate-700">
                            {gw.matches.length} Matches
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-mono text-muted-foreground">
                            {gw.players_predicted_count}/{gw.total_players}{" "}
                            players submitted
                          </span>
                          <ChevronDown className="w-4 h-4 text-slate-500 ml-auto" />
                        </button>
                      </CollapsibleTrigger>

                      <AutofillPopover
                        label="Autofill Week"
                        missingInfo={`Fills blank player slots across all ${gw.matches.length} matches in Gameweek ${gw.week_num}.`}
                        isPending={autofillMutation.isPending}
                        onConfirm={(h, a) =>
                          autofillMutation.mutateAsync({
                            scored_week: gw.week_num,
                            home_pred: h,
                            away_pred: a,
                          })
                        }
                      />
                    </div>

                    <CollapsibleContent className="divide-y divide-border">
                      {gw.matches.map((match) => {
                        const missingCount = Math.max(
                          0,
                          match.total_players - match.prediction_count,
                        );
                        return (
                          <div
                            key={match.id}
                            className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                          >
                            {/* Left: Source Badge + Teams + Score Editor */}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
                              <span
                                className={cn(
                                  "w-fit shrink-0 px-2 py-0.5 rounded text-[10px] font-bold font-mono border",
                                  match.is_manual
                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200",
                                )}
                              >
                                {match.is_manual
                                  ? "Manual"
                                  : `${match.competition_alias || "Mackolik"} · Wk ${match.fixture_week}`}
                              </span>

                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span
                                  className="font-semibold text-xs text-slate-900 truncate"
                                  title={`${match.home_team} vs ${match.away_team}`}
                                >
                                  {match.home_team}{" "}
                                  <span className="text-muted-foreground font-normal mx-1">
                                    vs
                                  </span>{" "}
                                  {match.away_team}
                                </span>
                              </div>

                              <ScoreEditorPopover
                                match={match}
                                isPending={updateMatchMutation.isPending}
                                onSave={(payload) =>
                                  updateMatchMutation.mutateAsync({
                                    matchId: match.id,
                                    payload,
                                  })
                                }
                              />
                            </div>

                            {/* Right: Multiplier + Per-Match Autofill + Link/Unassign */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {/* Multiplier pills */}
                              <div
                                role="group"
                                aria-label={`Multiplier for ${match.home_team} vs ${match.away_team}`}
                                className="inline-flex items-center rounded-md border border-border bg-slate-100 p-0.5 text-[10px]"
                              >
                                {[1, 2, 3].map((multVal) => (
                                  <button
                                    key={multVal}
                                    type="button"
                                    onClick={() =>
                                      updateMatchMutation.mutate({
                                        matchId: match.id,
                                        payload: { multiplier: multVal },
                                      })
                                    }
                                    className={cn(
                                      "px-1.5 py-0.5 rounded font-mono font-bold transition-colors",
                                      Number(match.multiplier || 1) === multVal
                                        ? multVal > 1
                                          ? "bg-amber-500 text-white"
                                          : "bg-white text-slate-900 shadow-xs"
                                        : "text-slate-500 hover:text-slate-900",
                                    )}
                                  >
                                    {multVal}x
                                  </button>
                                ))}
                              </div>

                              {/* Prediction coverage & Per-Match Autofill */}
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded text-[10px] font-mono font-bold border",
                                  missingCount === 0
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-amber-50 text-amber-800 border-amber-200",
                                )}
                                title="Players with predictions for this match"
                              >
                                {match.prediction_count}/{match.total_players}{" "}
                                preds
                              </span>

                              {missingCount > 0 && (
                                <AutofillPopover
                                  compact
                                  label="Autofill"
                                  missingInfo={`Fills ${missingCount} missing player(s) for ${match.home_team} vs ${match.away_team}.`}
                                  isPending={autofillMutation.isPending}
                                  onConfirm={(h, a) =>
                                    autofillMutation.mutateAsync({
                                      match_id: match.id,
                                      home_pred: h,
                                      away_pred: a,
                                    })
                                  }
                                />
                              )}

                              {match.is_manual && (
                                <LinkScrapedMatchPopover
                                  leagueId={id}
                                  manualMatch={match}
                                  onLink={(manualId, targetId) =>
                                    linkManualMutation.mutate({
                                      manualId,
                                      targetId,
                                    })
                                  }
                                />
                              )}

                              {match.is_manual ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Delete manual match "${match.home_team} vs ${match.away_team}" and its predictions?`,
                                      )
                                    ) {
                                      deleteManualMutation.mutate(match.id);
                                    }
                                  }}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                                  title="Delete manual match"
                                  aria-label={`Delete manual match ${match.home_team} vs ${match.away_team}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Unassign "${match.home_team} vs ${match.away_team}" from Gameweek ${gw.week_num}?`,
                                      )
                                    ) {
                                      updateMatchMutation.mutate({
                                        matchId: match.id,
                                        payload: { clear_scored_week: true },
                                      });
                                    }
                                  }}
                                  className="text-[11px] text-slate-500 hover:text-rose-600 px-1.5 py-0.5 rounded hover:bg-rose-50 font-medium"
                                  title="Remove from this Gameweek"
                                >
                                  Unassign
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </CollapsibleContent>
                  </Collapsible>
                </div>
              ))
            )}
          </div>
        </TabsContent>

        {/* ============================================================
            TAB 2: MACKOLIK COMPETITIONS (FIXTURE_WEEK)
           ============================================================ */}
        <TabsContent value="competitions">
          <div className="flex flex-col gap-4 mt-3">
            {/* Search & Assignment Filter Bar */}
            <search className="bg-white p-3 rounded-xl border border-border shadow-xs flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="relative flex-1">
                <label htmlFor={compSearchId} className="sr-only">
                  Search Mackolik fixtures by team
                </label>
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={compSearchId}
                  type="search"
                  value={compSearch}
                  onChange={(e) => setCompSearch(e.target.value)}
                  placeholder="Search team across Mackolik fixtures..."
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full h-8 pl-8 pr-3 bg-slate-50 border border-border rounded-md text-xs"
                />
              </div>

              <div
                role="group"
                aria-label="Filter by Gameweek assignment"
                className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-[11px]"
              >
                {[
                  { key: "all", label: "All Fixtures" },
                  { key: "assigned", label: "Assigned to GW" },
                  { key: "unassigned", label: "Unassigned" },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCompFilter(opt.key)}
                    className={cn(
                      "px-2.5 py-1 rounded font-semibold transition-colors",
                      compFilter === opt.key
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </search>

            {isLinksLoading ? (
              <div className="flex flex-col items-center justify-center p-10 bg-white rounded-xl border border-border">
                <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-muted-foreground mt-3 font-mono">
                  Loading Mackolik competition fixtures...
                </p>
              </div>
            ) : linkList.length === 0 ? (
              <div className="text-center p-10 bg-white rounded-xl border border-border text-muted-foreground text-xs shadow-xs">
                No Mackolik competitions synced yet. Configure sources and run
                sync on the Scraping &amp; Control tab.
              </div>
            ) : (
              linkList.map((link) => {
                const q = compSearch.trim().toLowerCase();
                const filteredWeeks = link.weeks
                  .map((week) => {
                    const matches = week.matches.filter((m) => {
                      if (compFilter === "assigned" && !m.scored_week)
                        return false;
                      if (compFilter === "unassigned" && m.scored_week)
                        return false;
                      if (!q) return true;
                      return (
                        m.home_team.toLowerCase().includes(q) ||
                        m.away_team.toLowerCase().includes(q)
                      );
                    });
                    return { ...week, matches };
                  })
                  .filter((w) => w.matches.length > 0 || (!q && compFilter === "all"));

                return (
                  <div
                    key={link.id}
                    className="bg-white border border-border rounded-xl shadow-xs overflow-hidden"
                  >
                    <Collapsible defaultOpen={true}>
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="w-full flex justify-between items-center px-5 py-3.5 font-bold text-sm bg-slate-50/70 hover:bg-slate-100/70 transition-colors border-b border-border"
                        >
                          <span className="text-sm text-foreground font-extrabold">
                            {link.alias || link.link}
                          </span>
                          <span className="text-xs text-muted-foreground font-mono">
                            {filteredWeeks.length} weeks
                          </span>
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="p-4 flex flex-col gap-2.5 bg-white">
                        {filteredWeeks.length === 0 ? (
                          <p className="text-xs text-muted-foreground italic p-2">
                            No matching fixtures in this competition.
                          </p>
                        ) : (
                          filteredWeeks.map((week) => {
                            const assignedCount = week.matches.filter(
                              (m) => m.scored_week,
                            ).length;
                            return (
                              <Collapsible
                                key={week.id}
                                defaultOpen={Boolean(q) || compFilter !== "all"}
                                className="border border-border rounded-lg overflow-hidden"
                              >
                                <CollapsibleTrigger asChild>
                                  <button
                                    type="button"
                                    className="w-full flex justify-between items-center px-4 py-2 text-xs font-semibold bg-slate-50/60 hover:bg-slate-100/60 transition-colors"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="text-foreground">
                                        Mackolik Week {week.week_num}
                                      </span>
                                      {assignedCount > 0 && (
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                          {assignedCount} in Gameweeks
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-muted-foreground font-mono">
                                      ({week.date || "No date"})
                                    </span>
                                  </button>
                                </CollapsibleTrigger>
                                <CollapsibleContent className="divide-y divide-border border-t border-border bg-white">
                                  {week.matches.map((match) => (
                                    <div
                                      key={match.id}
                                      className="py-2 px-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/60"
                                    >
                                      <div className="flex items-center gap-2 flex-1 min-w-0">
                                        <span className="font-medium text-slate-800 truncate">
                                          {match.home_team}{" "}
                                          <span className="text-muted-foreground mx-1">
                                            vs
                                          </span>{" "}
                                          {match.away_team}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {match.multiplier > 1 && (
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-800">
                                            {match.multiplier}x
                                          </span>
                                        )}

                                        <ScoreEditorPopover
                                          match={match}
                                          isPending={
                                            updateMatchMutation.isPending
                                          }
                                          onSave={(payload) =>
                                            updateMatchMutation.mutateAsync({
                                              matchId: match.id,
                                              payload,
                                            })
                                          }
                                        />

                                        <AssignGameweekPopover
                                          match={match}
                                          maxWeek={maxScoredWeek}
                                          onAssign={(matchId, targetWeek) =>
                                            updateMatchMutation.mutateAsync({
                                              matchId,
                                              payload: targetWeek
                                                ? { scored_week: targetWeek }
                                                : { clear_scored_week: true },
                                            })
                                          }
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </CollapsibleContent>
                              </Collapsible>
                            );
                          })
                        )}
                      </CollapsibleContent>
                    </Collapsible>
                  </div>
                );
              })
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Create Manual Match Modal */}
      <Dialog open={isManualModalOpen} onOpenChange={setIsManualModalOpen}>
        <DialogContent className="sm:max-w-md bg-white border border-border rounded-xl shadow-lg p-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-600" />
              <span>Create Manual Match</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Add a fixture that is not on Mackolik yet (e.g. knockout tie or
              special match). You can score it manually or link it to a Mackolik
              fixture later.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleCreateManualSubmit}
            className="flex flex-col gap-3.5 mt-2"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={manualHomeId}
                  className="text-xs font-semibold text-slate-700"
                >
                  Home Team <span aria-hidden="true">*</span>
                </label>
                <input
                  id={manualHomeId}
                  type="text"
                  required
                  value={manualHome}
                  onChange={(e) => setManualHome(e.target.value)}
                  placeholder="e.g. Spain"
                  className="h-9 px-3 border border-border rounded-md text-xs"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={manualAwayId}
                  className="text-xs font-semibold text-slate-700"
                >
                  Away Team <span aria-hidden="true">*</span>
                </label>
                <input
                  id={manualAwayId}
                  type="text"
                  required
                  value={manualAway}
                  onChange={(e) => setManualAway(e.target.value)}
                  placeholder="e.g. France"
                  className="h-9 px-3 border border-border rounded-md text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={manualWeekId}
                  className="text-xs font-semibold text-slate-700"
                >
                  Gameweek # <span aria-hidden="true">*</span>
                </label>
                <input
                  id={manualWeekId}
                  type="text"
                  inputMode="numeric"
                  required
                  value={manualWeek}
                  onChange={(e) =>
                    setManualWeek(e.target.value.replace(/\D/g, ""))
                  }
                  className="h-9 px-3 border border-border rounded-md text-xs font-mono font-bold"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Points Multiplier
                </span>
                <div className="inline-flex h-9 items-center rounded-md border border-border bg-slate-100 p-1 text-xs">
                  {[1, 2, 3].map((mVal) => (
                    <button
                      key={mVal}
                      type="button"
                      onClick={() => setManualMultiplier(mVal)}
                      className={cn(
                        "flex-1 h-full rounded font-mono font-bold transition-colors",
                        manualMultiplier === mVal
                          ? mVal > 1
                            ? "bg-amber-500 text-white"
                            : "bg-white text-slate-900 shadow-xs"
                          : "text-slate-500 hover:text-slate-900",
                      )}
                    >
                      {mVal}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsManualModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={createManualMutation.isPending}
              >
                {createManualMutation.isPending
                  ? "Creating..."
                  : "Create Match"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default WeekOverview;
