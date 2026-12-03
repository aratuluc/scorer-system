import { useEffect, useId, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commitLeagueCSV,
  formatApiError,
  getPlayers,
  previewLeagueCSV,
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
  CommandSeparator,
} from "@/components/ui/command";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Tag,
  Upload,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

function normalizeKey(str) {
  if (!str) return "";
  return String(str)
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/\s+/g, "")
    .trim();
}

function formatShortDate(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function MatchSearchCombobox({
  selectedMatchId,
  candidates = [],
  allMatches = [],
  onSelectMatch,
  onSelectManual,
}) {
  const [open, setOpen] = useState(false);

  const selectedMatch = useMemo(
    () => allMatches.find((m) => m.id === selectedMatchId) || null,
    [allMatches, selectedMatchId],
  );

  const candidateIds = useMemo(
    () => new Set(candidates.map((c) => c.id)),
    [candidates],
  );

  const otherMatches = useMemo(
    () => allMatches.filter((m) => !candidateIds.has(m.id)),
    [allMatches, candidateIds],
  );

  const renderMatchLabel = (m) => {
    const comp = m.is_manual
      ? "Manual"
      : m.competition_alias
      ? `${m.competition_alias} · Wk ${m.fixture_week}`
      : `Wk ${m.fixture_week}`;
    const gw = m.scored_week ? `GW ${m.scored_week}` : "Unassigned";
    const dt = formatShortDate(m.kickoff_time);
    return {
      primary: `${m.home_team} vs ${m.away_team}`,
      secondary: [comp, dt, gw].filter(Boolean).join(" · "),
      searchValue: `${m.home_team} ${m.away_team} ${comp} ${gw} ${m.id}`,
    };
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between h-9 px-3 text-xs font-normal bg-white border-border rounded-md"
        >
          {selectedMatch ? (
            <span className="truncate text-left font-medium text-slate-800">
              {selectedMatch.home_team} vs {selectedMatch.away_team}
              <span className="ml-1.5 text-[10px] text-muted-foreground font-mono">
                (
                {selectedMatch.is_manual
                  ? "Manual"
                  : `${selectedMatch.competition_alias || "Comp"} Wk ${selectedMatch.fixture_week}`}
                {selectedMatch.scored_week
                  ? ` · GW ${selectedMatch.scored_week}`
                  : ""}
                )
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              Search & select fixture...
            </span>
          )}
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[380px] sm:w-[440px] p-0 bg-white border border-border rounded-lg shadow-lg"
      >
        <Command className="bg-white rounded-lg">
          <CommandInput
            placeholder="Search team, competition, or week..."
            autoCorrect="off"
            spellCheck={false}
          />
          <CommandList className="max-h-72">
            <CommandEmpty>No matching fixture found.</CommandEmpty>
            <CommandGroup heading="Quick Action">
              <CommandItem
                value="__create_manual_match__"
                onSelect={() => {
                  onSelectManual();
                  setOpen(false);
                }}
                className="text-indigo-700 font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-indigo-600" />
                <span>+ Create as Manual Match instead</span>
              </CommandItem>
            </CommandGroup>
            {candidates.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Suggested Fixtures">
                  {candidates.map((m) => {
                    const info = renderMatchLabel(m);
                    const isSelected = m.id === selectedMatchId;
                    return (
                      <CommandItem
                        key={`cand-${m.id}`}
                        value={info.searchValue}
                        onSelect={() => {
                          onSelectMatch(m);
                          setOpen(false);
                        }}
                        className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="font-semibold text-slate-800">
                            {info.primary}
                          </span>
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-blue-600" />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {info.secondary}
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            )}
            {otherMatches.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="All League Fixtures">
                  {otherMatches.map((m) => {
                    const info = renderMatchLabel(m);
                    const isSelected = m.id === selectedMatchId;
                    return (
                      <CommandItem
                        key={`all-${m.id}`}
                        value={info.searchValue}
                        onSelect={() => {
                          onSelectMatch(m);
                          setOpen(false);
                        }}
                        className="flex flex-col items-start gap-0.5 py-1.5 cursor-pointer"
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="font-medium text-slate-700">
                            {info.primary}
                          </span>
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-blue-600" />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {info.secondary}
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CsvUploader({ refreshPlayers }) {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const fileInputId = useId();
  const weekInputId = useId();
  const formHeadingId = useId();

  const [selectedFile, setSelectedFile] = useState(null);
  const [weekNum, setWeekNum] = useState("");
  const [hasEditedWeek, setHasEditedWeek] = useState(false);

  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [matchDrafts, setMatchDrafts] = useState([]);
  const [playerDrafts, setPlayerDrafts] = useState([]);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error' | 'warning', text }
  const [showMatchedPlayers, setShowMatchedPlayers] = useState(false);

  const { data: maxWeekData } = useQuery({
    queryKey: ["scoredWeeks", id],
    queryFn: () => getMaxScoredWeek(id),
  });

  const { data: realPlayers = [] } = useQuery({
    queryKey: ["players", id],
    queryFn: () => getPlayers(id),
  });

  useEffect(() => {
    if (!hasEditedWeek && maxWeekData !== undefined && weekNum === "") {
      setWeekNum(String((maxWeekData?.max_week || 0) + 1));
    }
  }, [maxWeekData, hasEditedWeek, weekNum]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setFeedback(null);
    setPreviewData(null);

    if (file) {
      const m = file.name.match(/(\d+)/);
      if (m && m[1]) {
        setWeekNum(m[1]);
        setHasEditedWeek(true);
      }
    }
  };

  const initializeDraftsFromPreview = (data) => {
    const mDrafts = data.matches.map((m) => {
      const hasSuggested = Boolean(m.suggested_match_id);
      return {
        column_key: m.column_key,
        status: m.status,
        raw_home: m.raw_home || "",
        raw_away: m.raw_away || "",
        resolved_home: m.resolved_home || m.raw_home || "",
        resolved_away: m.resolved_away || m.raw_away || "",
        candidate_matches: m.candidate_matches || [],
        action:
          m.status === "invalid_header"
            ? "skip"
            : hasSuggested
            ? "map"
            : "manual",
        match_id: m.suggested_match_id || null,
        manual_home: m.resolved_home || m.raw_home || "",
        manual_away: m.resolved_away || m.raw_away || "",
        multiplier: m.suggested_multiplier || 1,
        save_team_aliases: true,
      };
    });

    const pDrafts = data.players.map((p) => {
      const isKnown = Boolean(p.suggested_player_id);
      return {
        row_index: p.row_index,
        raw_name: p.raw_name,
        status: p.status,
        duplicate_submission: p.duplicate_submission,
        invalid_cells: p.invalid_cells || [],
        predictions: p.predictions || {},
        action: isKnown ? "existing" : "create",
        player_id: p.suggested_player_id || null,
        new_name: p.raw_name,
        save_player_alias: true,
      };
    });

    setMatchDrafts(mDrafts);
    setPlayerDrafts(pDrafts);
  };

  const handlePreviewSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setFeedback({ type: "error", text: "Please select a CSV file first." });
      return;
    }
    const parsedWeek = parseInt(weekNum, 10);
    if (!parsedWeek || parsedWeek < 1) {
      setFeedback({
        type: "error",
        text: "Please enter a valid Gameweek number (1 or higher).",
      });
      return;
    }

    try {
      setIsPreviewLoading(true);
      setFeedback(null);
      const res = await previewLeagueCSV(id, parsedWeek, selectedFile);
      setPreviewData(res);
      initializeDraftsFromPreview(res);
    } catch (err) {
      console.error(err);
      setFeedback({
        type: "error",
        text: formatApiError(
          err,
          "Could not parse CSV preview. Please check the file format.",
        ),
      });
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const updateMatchDraft = (index, patch) => {
    setMatchDrafts((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  const updatePlayerDraft = (index, patch) => {
    setPlayerDrafts((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  const validationIssues = useMemo(() => {
    if (!previewData) return [];
    const issues = [];
    matchDrafts.forEach((m) => {
      if (m.action === "map" && !m.match_id) {
        issues.push(`Select a fixture for "${m.column_key}" (or switch to Manual Match).`);
      } else if (
        m.action === "manual" &&
        (!m.manual_home.trim() || !m.manual_away.trim())
      ) {
        issues.push(`Enter both home and away team names for "${m.column_key}".`);
      }
    });
    playerDrafts.forEach((p) => {
      if (p.action === "existing" && !p.player_id) {
        issues.push(`Select an existing player for "${p.raw_name}".`);
      } else if (p.action === "create" && !p.new_name.trim()) {
        issues.push(`Enter a player name for "${p.raw_name}".`);
      }
    });
    return issues;
  }, [previewData, matchDrafts, playerDrafts]);

  const handleCommitSubmit = async (e) => {
    e.preventDefault();
    if (!previewData) return;
    if (validationIssues.length > 0) {
      setFeedback({ type: "error", text: validationIssues[0] });
      return;
    }

    try {
      setIsCommitting(true);
      setFeedback(null);

      const payload = {
        week_num: previewData.week_num,
        matches: matchDrafts.map((m) => ({
          column_key: m.column_key,
          action: m.action,
          match_id: m.action === "map" ? Number(m.match_id) : null,
          manual_home: m.action === "manual" ? m.manual_home.trim() : null,
          manual_away: m.action === "manual" ? m.manual_away.trim() : null,
          multiplier: Number(m.multiplier) || 1,
          save_team_aliases: Boolean(m.save_team_aliases),
          raw_home: m.raw_home || null,
          raw_away: m.raw_away || null,
        })),
        players: playerDrafts.map((p) => ({
          raw_name: p.raw_name,
          action: p.action,
          player_id: p.action === "existing" ? Number(p.player_id) : null,
          new_name: p.action === "create" ? p.new_name.trim() : null,
          save_player_alias: Boolean(p.save_player_alias),
          predictions: p.predictions,
        })),
      };

      const res = await commitLeagueCSV(id, payload);

      queryClient.invalidateQueries({ queryKey: ["gameweeks", id] });
      queryClient.invalidateQueries({ queryKey: ["matches", id] });
      queryClient.invalidateQueries({ queryKey: ["enrichedMatches", id] });
      queryClient.invalidateQueries({ queryKey: ["players", id] });
      queryClient.invalidateQueries({ queryKey: ["teamAliases", id] });
      queryClient.invalidateQueries({ queryKey: ["playerAliases", id] });
      queryClient.invalidateQueries({ queryKey: ["scoredWeeks", id] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard", id] });
      refreshPlayers?.();

      const summaryParts = [
        `Gameweek ${res.week_num} saved`,
        `${res.predictions_saved} predictions recorded`,
      ];
      if (res.matches_mapped > 0)
        summaryParts.push(`${res.matches_mapped} fixtures linked`);
      if (res.manual_matches_created > 0)
        summaryParts.push(`${res.manual_matches_created} manual matches created`);
      if (res.players_created > 0)
        summaryParts.push(`${res.players_created} new players added`);
      if (res.aliases_saved > 0)
        summaryParts.push(`${res.aliases_saved} aliases remembered`);

      setFeedback({
        type: "success",
        text: `${summaryParts.join(" · ")}. Leaderboard cache is updating!`,
      });
      setPreviewData(null);
      setSelectedFile(null);
      setHasEditedWeek(false);
      setWeekNum(String(res.week_num + 1));
    } catch (err) {
      console.error(err);
      setFeedback({
        type: "error",
        text: formatApiError(
          err,
          "Failed to commit Gameweek upload. No changes were saved.",
        ),
      });
    } finally {
      setIsCommitting(false);
    }
  };

  const attentionPlayerIndices = useMemo(
    () =>
      playerDrafts
        .map((p, idx) => ({ p, idx }))
        .filter(({ p }) => p.status === "unknown" || p.status === "fuzzy"),
    [playerDrafts],
  );

  const exactPlayerIndices = useMemo(
    () =>
      playerDrafts
        .map((p, idx) => ({ p, idx }))
        .filter(({ p }) => p.status === "exact" || p.status === "alias"),
    [playerDrafts],
  );

  const renderMatchStatusBadge = (status) => {
    switch (status) {
      case "exact":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" /> Exact Match
          </span>
        );
      case "alias":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
            <Tag className="w-3 h-3" /> Alias / Shorthand
          </span>
        );
      case "fuzzy":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Sparkles className="w-3 h-3" /> Fuzzy — Verify
          </span>
        );
      case "ambiguous":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3 h-3" /> Multiple Fixtures
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertTriangle className="w-3 h-3" /> Unmatched in Mackolik
          </span>
        );
    }
  };

  const getAliasPreviewLabels = (m) => {
    if (!previewData) return [];
    let targetHome = "";
    let targetAway = "";
    if (m.action === "map" && m.match_id) {
      const found = previewData.all_league_matches.find(
        (x) => x.id === Number(m.match_id),
      );
      if (found) {
        targetHome = found.home_team;
        targetAway = found.away_team;
      }
    } else if (m.action === "manual") {
      targetHome = m.manual_home;
      targetAway = m.manual_away;
    }
    const pairs = [];
    if (
      m.raw_home &&
      targetHome &&
      normalizeKey(m.raw_home) !== normalizeKey(targetHome)
    ) {
      pairs.push(`"${m.raw_home}" → "${targetHome}"`);
    }
    if (
      m.raw_away &&
      targetAway &&
      normalizeKey(m.raw_away) !== normalizeKey(targetAway)
    ) {
      pairs.push(`"${m.raw_away}" → "${targetAway}"`);
    }
    return pairs;
  };

  return (
    <Card className="border border-border bg-white shadow-sm rounded-xl overflow-hidden">
      <CardHeader className="pb-4 border-b border-border bg-slate-50/50">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle
              id={formHeadingId}
              className="text-base font-extrabold text-slate-900 flex items-center gap-2"
            >
              <FileSpreadsheet className="w-5 h-5 text-blue-600" />
              <span>Upload Gameweek CSV (Google Forms)</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground mt-0.5">
              Preview & verify match mappings, multipliers, and player names
              before saving to the database.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 flex flex-col gap-5">
        {/* Step 1: Upload & Preview Form */}
        <form
          aria-labelledby={formHeadingId}
          onSubmit={handlePreviewSubmit}
          className="flex flex-col sm:flex-row gap-3 sm:items-end"
        >
          <div className="flex-1 flex flex-col gap-1">
            <label
              htmlFor={fileInputId}
              className="text-xs font-semibold text-slate-700"
            >
              Google Form Responses CSV <span aria-hidden="true">*</span>
            </label>
            <input
              id={fileInputId}
              name="csv_file"
              type="file"
              accept=".csv"
              onChange={handleFileChange}
              className="block w-full text-xs text-slate-600
                file:mr-3 file:py-2 file:px-3.5
                file:rounded-md file:border-0
                file:text-xs file:font-semibold
                file:bg-blue-50 file:text-blue-700
                hover:file:bg-blue-100
                border border-border rounded-md cursor-pointer bg-white h-9"
            />
          </div>

          <div className="w-full sm:w-36 flex flex-col gap-1">
            <label
              htmlFor={weekInputId}
              className="text-xs font-semibold text-slate-700"
            >
              Gameweek # <span aria-hidden="true">*</span>
            </label>
            <input
              id={weekInputId}
              name="week_num"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={weekNum}
              onChange={(e) => {
                setWeekNum(e.target.value.replace(/\D/g, ""));
                setHasEditedWeek(true);
              }}
              placeholder="e.g. 1"
              required
              className="h-9 px-3 bg-white border border-border rounded-md text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <Button
            type="submit"
            disabled={isPreviewLoading || isCommitting}
            className="h-9 px-5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {isPreviewLoading ? "Analyzing CSV..." : "Preview Upload"}
            </span>
          </Button>
        </form>

        {/* Live Status Banner */}
        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "p-3.5 rounded-lg border text-xs font-medium flex items-start justify-between gap-3",
              feedback.type === "success" &&
                "bg-emerald-50 text-emerald-900 border-emerald-200",
              feedback.type === "warning" &&
                "bg-amber-50 text-amber-900 border-amber-200",
              feedback.type === "error" &&
                "bg-rose-50 text-rose-900 border-rose-200",
            )}
          >
            <div className="flex items-start gap-2">
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-current shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-current opacity-60 hover:opacity-100"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Step 2: Interactive Preview & Commit Form */}
        {previewData && (
          <form
            onSubmit={handleCommitSubmit}
            className="flex flex-col gap-6 pt-3 border-t border-border"
          >
            {/* Preview Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-blue-50/60 border border-blue-200/80 rounded-lg">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded bg-blue-600 text-white font-extrabold font-mono">
                  Gameweek {previewData.week_num}
                </span>
                <span className="font-semibold text-slate-700">
                  {previewData.matches.length} Match Columns
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-slate-700">
                  {previewData.players.length} Players
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-emerald-700">
                  {previewData.valid_predictions_count} Valid Scores Parsed
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPreviewData(null)}
                className="h-7 text-xs text-slate-600 hover:text-slate-900"
              >
                Discard Preview
              </Button>
            </div>

            {/* Warnings Box */}
            {previewData.warnings?.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  <span>CSV Parsing Notes ({previewData.warnings.length})</span>
                </p>
                <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                  {previewData.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Section A: Match Columns Mapping */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  1. Match Columns & Multipliers ({matchDrafts.length})
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  Link each Google Form column to a Mackolik fixture or create a
                  manual match
                </span>
              </div>

              <div className="divide-y divide-border border border-border rounded-lg overflow-hidden bg-white">
                {matchDrafts.map((m, idx) => {
                  const aliasPairs = getAliasPreviewLabels(m);
                  return (
                    <div
                      key={m.column_key}
                      className={cn(
                        "p-3.5 flex flex-col gap-3 transition-colors",
                        m.action === "skip" && "bg-slate-50 opacity-60",
                        m.action !== "skip" &&
                          (m.status === "unmatched" || m.status === "ambiguous") &&
                          "bg-amber-50/20",
                      )}
                    >
                      {/* Top line: CSV Header + Status Badge + Mode Toggle + Multiplier */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-xs text-slate-900 font-mono bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            {m.column_key}
                          </span>
                          {renderMatchStatusBadge(m.status)}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {/* Mode switcher */}
                          <div
                            role="group"
                            aria-label={`Mapping mode for ${m.column_key}`}
                            className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-[11px]"
                          >
                            {[
                              { key: "map", label: "Mackolik Fixture" },
                              { key: "manual", label: "Manual Match" },
                              { key: "skip", label: "Skip" },
                            ].map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() =>
                                  updateMatchDraft(idx, { action: opt.key })
                                }
                                className={cn(
                                  "px-2 py-1 rounded font-semibold transition-colors",
                                  m.action === opt.key
                                    ? "bg-white text-blue-700 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900",
                                )}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          {/* Multiplier selector */}
                          {m.action !== "skip" && (
                            <div
                              role="group"
                              aria-label={`Points multiplier for ${m.column_key}`}
                              className="inline-flex items-center rounded-md border border-border bg-slate-100 p-0.5 text-[11px]"
                            >
                              {[1, 2, 3].map((multVal) => (
                                <button
                                  key={multVal}
                                  type="button"
                                  onClick={() =>
                                    updateMatchDraft(idx, {
                                      multiplier: multVal,
                                    })
                                  }
                                  className={cn(
                                    "px-2 py-1 rounded font-mono font-bold transition-colors",
                                    Number(m.multiplier) === multVal
                                      ? multVal > 1
                                        ? "bg-amber-500 text-white shadow-xs"
                                        : "bg-white text-slate-900 shadow-xs"
                                      : "text-slate-500 hover:text-slate-900",
                                  )}
                                >
                                  {multVal}x
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Mapping body */}
                      {m.action === "map" && (
                        <div className="flex flex-col gap-2">
                          <MatchSearchCombobox
                            selectedMatchId={m.match_id}
                            candidates={m.candidate_matches}
                            allMatches={previewData.all_league_matches}
                            onSelectMatch={(chosen) =>
                              updateMatchDraft(idx, {
                                match_id: chosen.id,
                                multiplier:
                                  chosen.multiplier > 1
                                    ? chosen.multiplier
                                    : m.multiplier,
                              })
                            }
                            onSelectManual={() =>
                              updateMatchDraft(idx, { action: "manual" })
                            }
                          />
                          {aliasPairs.length > 0 && (
                            <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={m.save_team_aliases}
                                onChange={(e) =>
                                  updateMatchDraft(idx, {
                                    save_team_aliases: e.target.checked,
                                  })
                                }
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span>
                                Remember team alias:{" "}
                                <strong className="font-mono text-slate-800">
                                  {aliasPairs.join(" , ")}
                                </strong>
                              </span>
                            </label>
                          )}
                        </div>
                      )}

                      {m.action === "manual" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-indigo-50/40 p-2.5 rounded-md border border-indigo-100">
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] font-bold uppercase text-indigo-900">
                              Manual Home Team
                            </label>
                            <input
                              type="text"
                              value={m.manual_home}
                              onChange={(e) =>
                                updateMatchDraft(idx, {
                                  manual_home: e.target.value,
                                })
                              }
                              placeholder="Home team"
                              className="h-8 px-2.5 text-xs bg-white border border-border rounded"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] font-bold uppercase text-indigo-900">
                              Manual Away Team
                            </label>
                            <input
                              type="text"
                              value={m.manual_away}
                              onChange={(e) =>
                                updateMatchDraft(idx, {
                                  manual_away: e.target.value,
                                })
                              }
                              placeholder="Away team"
                              className="h-8 px-2.5 text-xs bg-white border border-border rounded"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section B: Players Resolution */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-600" />
                  <span>2. Players Resolution ({playerDrafts.length})</span>
                </h4>

                {attentionPlayerIndices.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPlayerDrafts((prev) =>
                        prev.map((p) =>
                          p.status === "unknown"
                            ? { ...p, action: "create", new_name: p.raw_name }
                            : p,
                        ),
                      )
                    }
                    className="h-7 text-[11px] px-2.5 bg-white"
                  >
                    Set all unknown as Create New
                  </Button>
                )}
              </div>

              {/* Players needing review (unknown / fuzzy) */}
              {attentionPlayerIndices.length > 0 ? (
                <div className="divide-y divide-border border border-amber-200 rounded-lg overflow-hidden bg-amber-50/20">
                  {attentionPlayerIndices.map(({ p, idx }) => {
                    const chosenExisting = realPlayers.find(
                      (rp) => rp.id === Number(p.player_id),
                    );
                    const showAliasToggle =
                      p.action === "existing" &&
                      chosenExisting &&
                      normalizeKey(p.raw_name) !==
                        normalizeKey(chosenExisting.name);

                    return (
                      <div
                        key={`p-attn-${p.row_index}-${p.raw_name}`}
                        className="p-3 flex flex-col gap-2.5 bg-white/80"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900">
                              {p.raw_name}
                            </span>
                            {p.status === "fuzzy" ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                Fuzzy Match Suggestion
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                                New / Unrecognized Name
                              </span>
                            )}
                          </div>

                          <div
                            role="group"
                            aria-label={`Player action for ${p.raw_name}`}
                            className="inline-flex rounded-md border border-border bg-slate-100 p-0.5 text-[11px]"
                          >
                            {[
                              { key: "existing", label: "Map to Existing" },
                              { key: "create", label: "Create New Player" },
                              { key: "skip", label: "Skip Row" },
                            ].map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() =>
                                  updatePlayerDraft(idx, { action: opt.key })
                                }
                                className={cn(
                                  "px-2 py-1 rounded font-semibold transition-colors",
                                  p.action === opt.key
                                    ? "bg-white text-blue-700 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900",
                                )}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {p.action === "existing" && (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                            <select
                              aria-label={`Select existing player for ${p.raw_name}`}
                              value={p.player_id ? String(p.player_id) : ""}
                              onChange={(e) =>
                                updatePlayerDraft(idx, {
                                  player_id: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                })
                              }
                              className="h-8 px-2.5 bg-white border border-border rounded text-xs font-medium text-slate-800 sm:w-64"
                            >
                              <option value="">Select league player...</option>
                              {realPlayers.map((rp) => (
                                <option key={rp.id} value={String(rp.id)}>
                                  {rp.name}
                                </option>
                              ))}
                            </select>

                            {showAliasToggle && (
                              <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={p.save_player_alias}
                                  onChange={(e) =>
                                    updatePlayerDraft(idx, {
                                      save_player_alias: e.target.checked,
                                    })
                                  }
                                  className="rounded border-slate-300 text-blue-600"
                                />
                                <span>
                                  Remember{" "}
                                  <strong className="font-mono text-slate-800">
                                    &ldquo;{p.raw_name}&rdquo; → &ldquo;
                                    {chosenExisting.name}&rdquo;
                                  </strong>
                                </span>
                              </label>
                            )}
                          </div>
                        )}

                        {p.action === "create" && (
                          <div className="flex items-center gap-2">
                            <ArrowRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <input
                              type="text"
                              maxLength={30}
                              value={p.new_name}
                              onChange={(e) =>
                                updatePlayerDraft(idx, {
                                  new_name: e.target.value,
                                })
                              }
                              placeholder="New player name"
                              className="h-8 px-2.5 bg-white border border-border rounded text-xs font-medium text-slate-800 sm:w-64"
                            />
                            <span className="text-[11px] text-muted-foreground">
                              Will be added to league roster
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>
                    All {playerDrafts.length} players in the CSV matched
                    existing roster names or saved aliases!
                  </span>
                </div>
              )}

              {/* Collapsible Matched Players list */}
              {exactPlayerIndices.length > 0 && (
                <Collapsible
                  open={showMatchedPlayers}
                  onOpenChange={setShowMatchedPlayers}
                  className="border border-border rounded-lg overflow-hidden bg-slate-50/40"
                >
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100/70 transition-colors"
                    >
                      <span>
                        Auto-matched Players ({exactPlayerIndices.length})
                      </span>
                      <ChevronDown
                        className={cn(
                          "w-4 h-4 text-slate-500 transition-transform",
                          showMatchedPlayers && "rotate-180",
                        )}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="divide-y divide-border border-t border-border bg-white max-h-60 overflow-y-auto">
                    {exactPlayerIndices.map(({ p, idx }) => {
                      const matchedObj = realPlayers.find(
                        (rp) => rp.id === Number(p.player_id),
                      );
                      return (
                        <div
                          key={`p-exact-${p.row_index}-${p.raw_name}`}
                          className="px-3.5 py-2 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="font-medium text-slate-800">
                              {p.raw_name}
                            </span>
                            {p.status === "alias" && matchedObj && (
                              <span className="text-[11px] text-blue-600 font-mono">
                                → {matchedObj.name} (alias)
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updatePlayerDraft(idx, {
                                action: p.action === "skip" ? "existing" : "skip",
                              })
                            }
                            className="text-[11px] text-slate-500 hover:text-slate-900 underline"
                          >
                            {p.action === "skip" ? "Undo skip" : "Skip row"}
                          </button>
                        </div>
                      );
                    })}
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>

            {/* Commit Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-border">
              <div className="text-xs">
                {validationIssues.length > 0 ? (
                  <span className="text-rose-600 font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{validationIssues[0]}</span>
                  </span>
                ) : (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Ready to commit Gameweek {previewData.week_num} to database
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPreviewData(null)}
                  disabled={isCommitting}
                  className="h-9 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isCommitting}
                  className="h-9 px-5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {isCommitting
                    ? "Saving Gameweek..."
                    : `Confirm & Save Gameweek ${previewData.week_num}`}
                </Button>
              </div>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default CsvUploader;
