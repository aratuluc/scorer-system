import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  formatApiError,
  getPublicForm,
  submitPublicForm,
} from "../../services/api";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Lock,
  Minus,
  Plus,
  Trophy,
  UserCheck,
  UserPlus,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

function normalizeTrAscii(str) {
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
    .replace(
      /[éáíóúñ]/g,
      (c) => ({ é: "e", á: "a", í: "i", ó: "o", ú: "u", ñ: "n" })[c] || c,
    )
    .replace(/\s+/g, "")
    .trim();
}

function editDistanceAtMostOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function matchPlayerClientSide(rawInput, roster = [], aliases = []) {
  const norm = normalizeTrAscii(rawInput);
  if (!norm) return null;

  const rosterById = new Map(roster.map((p) => [p.id, p]));
  const normalizedRoster = roster.map((p) => ({
    player: p,
    norm: normalizeTrAscii(p.name),
  }));

  // 1. Exact normalized roster match
  const exact = normalizedRoster.find((r) => r.norm === norm);
  if (exact) return exact.player;

  // 2. Exact saved PlayerAlias match
  const aliasHit = aliases.find((a) => a.normalized_alias === norm);
  if (aliasHit && rosterById.has(aliasHit.player_id)) {
    return rosterById.get(aliasHit.player_id);
  }

  // 3. Unique prefix match (3+ chars)
  if (norm.length >= 3) {
    const prefixHits = normalizedRoster.filter(
      (r) => r.norm.startsWith(norm) || norm.startsWith(r.norm),
    );
    if (prefixHits.length === 1) return prefixHits[0].player;
  }

  // 4. Unique 1-typo match (4+ chars)
  if (norm.length >= 4) {
    const typoHits = normalizedRoster.filter((r) =>
      editDistanceAtMostOne(norm, r.norm),
    );
    if (typoHits.length === 1) return typoHits[0].player;
  }

  return null;
}

function formatKickoff(isoStr, lang = "tr") {
  if (!isoStr) return "";
  try {
    const dt = new Date(isoStr);
    const locale = lang.startsWith("tr") ? "tr-TR" : "en-GB";
    return dt.toLocaleString(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function TeamScoreStepper({
  teamName,
  value,
  onChange,
  decreaseLabel,
  increaseLabel,
  inputAriaLabel,
  hasError,
}) {
  const numericVal = value === "" || value === undefined ? null : Number(value);

  const handleDecrement = () => {
    if (numericVal === null) {
      onChange("0");
    } else if (numericVal > 0) {
      onChange(String(numericVal - 1));
    }
  };

  const handleIncrement = () => {
    if (numericVal === null) {
      onChange("0");
    } else if (numericVal < 30) {
      onChange(String(numericVal + 1));
    }
  };

  const handleInput = (e) => {
    const cleaned = e.target.value.replace(/\D/g, "").slice(0, 2);
    if (cleaned === "") {
      onChange("");
      return;
    }
    const n = Math.min(30, parseInt(cleaned, 10));
    onChange(String(n));
  };

  return (
    <div className="flex flex-col items-center gap-2 flex-1 min-w-0">
      <span className="font-bold text-sm sm:text-base text-slate-900 text-center leading-tight line-clamp-2 min-h-[2.25rem] flex items-center justify-center px-1">
        {teamName}
      </span>

      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleDecrement}
          aria-label={decreaseLabel}
          className="h-10 w-10 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 transition-colors touch-manipulation"
        >
          <Minus className="w-4 h-4" />
        </button>

        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          aria-label={inputAriaLabel}
          aria-invalid={hasError ? "true" : undefined}
          value={value ?? ""}
          onChange={handleInput}
          placeholder="-"
          className={cn(
            "h-11 w-12 rounded-lg border text-center font-mono text-lg font-extrabold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors",
            hasError
              ? "border-rose-400 bg-rose-50/40 text-rose-900"
              : value !== "" && value !== undefined
                ? "border-blue-300 text-slate-900 shadow-xs"
                : "border-slate-300 text-slate-400",
          )}
        />

        <button
          type="button"
          onClick={handleIncrement}
          aria-label={increaseLabel}
          className="h-10 w-10 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 transition-colors touch-manipulation"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function PublicFormPage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const nameInputId = useId();
  const selectOverrideId = useId();
  const formHeadingId = useId();

  const [rawName, setRawName] = useState(
    () => localStorage.getItem("score_player_name") || "",
  );
  // "auto" | "__new__" | "player:<id>"
  const [manualSelection, setManualSelection] = useState("auto");
  const [confirmNewChecked, setConfirmNewChecked] = useState(false);

  // { [matchId]: { home: "2", away: "1" } }
  const [scores, setScores] = useState({});
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const matchRefs = useRef({});

  // Ensure Turkish is active by default on the player-facing sheet
  useEffect(() => {
    if (
      !i18n.language ||
      (!i18n.language.startsWith("tr") &&
        !localStorage.getItem("score_lang_pref"))
    ) {
      i18n.changeLanguage("tr");
    }
  }, [i18n]);

  const toggleLanguage = (lang) => {
    localStorage.setItem("score_lang_pref", lang);
    i18n.changeLanguage(lang);
  };

  const {
    data: formData,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["publicForm", slug],
    queryFn: () => getPublicForm(slug),
    refetchInterval: 30000,
  });

  const roster = formData?.roster || [];
  const aliases = formData?.aliases || [];
  const matches = formData?.matches || [];

  const autoMatchedPlayer = useMemo(
    () => matchPlayerClientSide(rawName, roster, aliases),
    [rawName, roster, aliases],
  );

  // Resolve final player selection state
  const resolvedPlayerState = useMemo(() => {
    if (manualSelection.startsWith("player:")) {
      const pid = Number(manualSelection.split(":")[1]);
      const found = roster.find((r) => r.id === pid);
      if (found) {
        return { mode: "existing", player: found };
      }
    }
    if (manualSelection === "__new__") {
      return { mode: "new", player: null };
    }
    // "auto"
    if (autoMatchedPlayer) {
      return { mode: "existing", player: autoMatchedPlayer };
    }
    if (confirmNewChecked && rawName.trim()) {
      return { mode: "new", player: null };
    }
    return { mode: "unresolved", player: null };
  }, [manualSelection, autoMatchedPlayer, confirmNewChecked, rawName, roster]);

  const unlockedMatches = useMemo(
    () => matches.filter((m) => !m.is_locked && formData?.is_open),
    [matches, formData?.is_open],
  );

  const filledUnlockedCount = useMemo(
    () =>
      unlockedMatches.filter((m) => {
        const entry = scores[m.id];
        return (
          entry &&
          entry.home !== "" &&
          entry.home !== undefined &&
          entry.away !== "" &&
          entry.away !== undefined
        );
      }).length,
    [unlockedMatches, scores],
  );

  const updateMatchScore = (matchId, side, val) => {
    setScores((prev) => ({
      ...prev,
      [matchId]: {
        home: prev[matchId]?.home ?? "",
        away: prev[matchId]?.away ?? "",
        [side]: val,
      },
    }));
    if (errorMsg) setErrorMsg("");
  };

  const handleNameInputChange = (e) => {
    setRawName(e.target.value);
    if (manualSelection.startsWith("player:")) {
      setManualSelection("auto");
    }
    setConfirmNewChecked(false);
    if (errorMsg) setErrorMsg("");
  };

  const handleDropdownChange = (e) => {
    const val = e.target.value;
    setManualSelection(val);
    if (val.startsWith("player:")) {
      const pid = Number(val.split(":")[1]);
      const found = roster.find((r) => r.id === pid);
      if (found) {
        setRawName(found.name);
      }
      setConfirmNewChecked(false);
    } else if (val === "__new__") {
      setConfirmNewChecked(true);
    }
    if (errorMsg) setErrorMsg("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setErrorMsg("");

    const trimmedName = rawName.trim();
    if (!trimmedName || resolvedPlayerState.mode === "unresolved") {
      setErrorMsg(t("form.enter_name_error"));
      document.getElementById(nameInputId)?.focus();
      return;
    }

    const firstIncomplete = unlockedMatches.find((m) => {
      const entry = scores[m.id];
      return (
        !entry ||
        entry.home === "" ||
        entry.home === undefined ||
        entry.away === "" ||
        entry.away === undefined
      );
    });

    if (firstIncomplete) {
      setErrorMsg(t("form.fill_all_error"));
      matchRefs.current[firstIncomplete.id]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      const predictionsPayload = unlockedMatches.map((m) => ({
        match_id: m.id,
        home_pred: parseInt(scores[m.id].home, 10),
        away_pred: parseInt(scores[m.id].away, 10),
      }));

      const submitPayload = {
        raw_name:
          resolvedPlayerState.mode === "existing"
            ? resolvedPlayerState.player.name
            : trimmedName,
        mode: resolvedPlayerState.mode,
        player_id:
          resolvedPlayerState.mode === "existing"
            ? resolvedPlayerState.player.id
            : null,
        predictions: predictionsPayload,
      };

      const res = await submitPublicForm(slug, submitPayload);
      localStorage.setItem("score_player_name", submitPayload.raw_name);
      setReceipt(res);
      queryClient.invalidateQueries({ queryKey: ["publicForm", slug] });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error(err);
      setErrorMsg(formatApiError(err, "Gönderim sırasında bir hata oluştu."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyReceipt = async () => {
    if (!receipt) return;
    const lines = [
      `${receipt.league_name} — ${receipt.week_num}. ${t("leaderboard.week")} (${receipt.player_name})`,
      ...receipt.items.map((it) => {
        const multTag = it.multiplier > 1 ? ` (${it.multiplier}x)` : "";
        return `• ${it.home_team} ${it.home_pred} - ${it.away_pred} ${it.away_team}${multTag}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2500);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-9 h-9 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm font-semibold text-slate-600">
          {t("form.loading")}
        </p>
      </div>
    );
  }

  if (isError || !formData) {
    return (
      <div className="max-w-lg mx-auto mt-12 p-8 bg-white rounded-2xl border border-slate-200 shadow-sm text-center">
        <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <p className="text-base font-bold text-slate-800">
          {t("form.not_found")}
        </p>
      </div>
    );
  }

  const formTitle =
    formData.title || t("form.week_title_default", { week: formData.week_num });
  const isAllLocked = unlockedMatches.length === 0;
  const activeLang = i18n.language?.startsWith("en") ? "en" : "tr";

  // ===================================================================
  // POST-SUBMISSION RECEIPT VIEW
  // ===================================================================
  if (receipt) {
    return (
      <div className="max-w-xl mx-auto py-2 px-1 sm:px-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
          <div
            className={cn(
              "p-6 text-center border-b",
              receipt.status === "saved"
                ? "bg-emerald-50/70 border-emerald-100"
                : "bg-amber-50/70 border-amber-100",
            )}
          >
            {receipt.status === "saved" ? (
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-2" />
            ) : (
              <Clock className="w-12 h-12 text-amber-600 mx-auto mb-2" />
            )}
            <h1 className="text-xl font-extrabold text-slate-900">
              {receipt.status === "saved"
                ? t("form.receipt_saved_title")
                : t("form.receipt_pending_title")}
            </h1>
            <p className="text-sm font-bold text-slate-700 mt-1">
              {t("form.receipt_player_week", {
                player: receipt.player_name,
                week: receipt.week_num,
              })}
            </p>
            {receipt.status === "pending_approval" && (
              <p className="text-xs text-amber-800 mt-2 max-w-md mx-auto">
                {t("form.receipt_pending_desc")}
              </p>
            )}
          </div>

          <div className="divide-y divide-slate-100 p-4">
            {receipt.items.map((item) => (
              <div
                key={item.match_id}
                className="py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
              >
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="font-semibold text-slate-800 truncate">
                    {item.home_team}{" "}
                    <span className="text-slate-400 font-normal mx-1">vs</span>{" "}
                    {item.away_team}
                  </span>
                  {item.note === "preserved_previous" && (
                    <span className="text-[11px] text-blue-600 font-medium">
                      {t("form.receipt_note_preserved")}
                    </span>
                  )}
                  {item.note === "locked_autofill" && (
                    <span className="text-[11px] text-slate-500">
                      {t("form.receipt_note_autofill")}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.multiplier > 1 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800">
                      {item.multiplier}x
                    </span>
                  )}
                  <span className="px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 font-mono font-extrabold text-slate-900">
                    {item.home_pred} - {item.away_pred}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row gap-2.5 justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyReceipt}
              className="h-10 text-xs font-bold bg-white flex items-center justify-center gap-1.5"
            >
              {copiedReceipt ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>{t("form.copied")}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-slate-600" />
                  <span>{t("form.copy_predictions")}</span>
                </>
              )}
            </Button>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setReceipt(null)}
                className="h-10 text-xs font-semibold flex-1 sm:flex-initial"
              >
                {t("form.edit_again")}
              </Button>
              <Link
                to={`/leaderboard/${receipt.league_id}?week=${receipt.week_num}`}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex-1 sm:flex-initial"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>{t("form.go_leaderboard")}</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================================================================
  // MAIN FORM VIEW
  // ===================================================================
  return (
    <div className="max-w-2xl mx-auto py-1 px-0.5 sm:px-3">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 mb-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <Link
              to={`/leaderboard/${formData.league_id}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:underline"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>{formData.league_name}</span>
            </Link>
            <h1
              id={formHeadingId}
              className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1"
            >
              {formTitle}
            </h1>
          </div>

          {/* Subtle Language Switcher (Default: TR) */}
          <div
            role="group"
            aria-label="Language"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] shrink-0"
          >
            <button
              type="button"
              onClick={() => toggleLanguage("tr")}
              className={cn(
                "px-2 py-0.5 rounded-md font-bold transition-colors",
                activeLang === "tr"
                  ? "bg-white text-blue-700 shadow-xs"
                  : "text-slate-500 hover:text-slate-800",
              )}
            >
              TR
            </button>
            <button
              type="button"
              onClick={() => toggleLanguage("en")}
              className={cn(
                "px-2 py-0.5 rounded-md font-bold transition-colors",
                activeLang === "en"
                  ? "bg-white text-blue-700 shadow-xs"
                  : "text-slate-500 hover:text-slate-800",
              )}
            >
              EN
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 mt-2 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>{t("form.lock_rule_hint")}</span>
        </p>
      </div>

      {/* Closed / All Locked Alert */}
      {!formData.is_open ? (
        <div className="p-5 bg-rose-50 border border-rose-200 rounded-2xl text-center mb-4">
          <Lock className="w-8 h-8 text-rose-500 mx-auto mb-2" />
          <h2 className="text-base font-extrabold text-rose-900">
            {t("form.closed_banner_title")}
          </h2>
          <p className="text-xs text-rose-800 mt-1">
            {t("form.closed_banner_desc")}
          </p>
        </div>
      ) : isAllLocked ? (
        <div className="p-5 bg-slate-100 border border-slate-300 rounded-2xl text-center mb-4">
          <Lock className="w-8 h-8 text-slate-500 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-800">
            {t("form.all_locked_banner")}
          </p>
        </div>
      ) : null}

      <form
        aria-labelledby={formHeadingId}
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        {/* 1. Player Identification & Live Matcher Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col gap-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            {t("form.player_section_title")}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Left: Free-text Name Input */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor={nameInputId}
                className="text-xs font-bold text-slate-700"
              >
                {t("form.name_label")} <span aria-hidden="true">*</span>
              </label>
              <input
                id={nameInputId}
                name="player_name"
                type="text"
                required
                maxLength={50}
                value={rawName}
                onChange={handleNameInputChange}
                placeholder={t("form.name_placeholder")}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={!formData.is_open || isAllLocked}
                className="h-11 px-3.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Right: Manual Roster Override Select */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor={selectOverrideId}
                className="text-xs font-bold text-slate-700"
              >
                {t("form.override_label")}
              </label>
              <select
                id={selectOverrideId}
                value={manualSelection}
                onChange={handleDropdownChange}
                disabled={!formData.is_open || isAllLocked}
                className="h-11 px-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="auto">{t("form.select_placeholder")}</option>
                {roster.map((p) => (
                  <option key={p.id} value={`player:${p.id}`}>
                    {p.name} {p.has_submitted ? "✓" : ""}
                  </option>
                ))}
                <option value="__new__">
                  {t("form.submit_as_new_option")}
                </option>
              </select>
            </div>
          </div>

          {/* Live Match Feedback Pill */}
          {rawName.trim() !== "" && (
            <div aria-live="polite" className="flex flex-col gap-2 mt-0.5">
              {resolvedPlayerState.mode === "existing" &&
                resolvedPlayerState.player && (
                  <>
                    <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 w-fit">
                      <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {t("form.matched_badge", {
                          name: resolvedPlayerState.player.name,
                        })}
                      </span>
                    </div>

                    {resolvedPlayerState.player.has_submitted && (
                      <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900 font-medium leading-relaxed">
                        {t("form.already_submitted_notice", {
                          name: resolvedPlayerState.player.name,
                        })}
                      </div>
                    )}
                  </>
                )}

              {resolvedPlayerState.mode === "new" && (
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900 w-fit">
                  <UserPlus className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>
                    {t("form.new_player_badge", { name: rawName.trim() })}
                  </span>
                </div>
              )}

              {resolvedPlayerState.mode === "unresolved" && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col gap-2 text-xs text-amber-950">
                  <p className="font-medium">{t("form.unmatched_prompt")}</p>
                  <label className="inline-flex items-center gap-2 font-bold text-indigo-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={confirmNewChecked}
                      onChange={(e) => setConfirmNewChecked(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-400 text-indigo-600"
                    />
                    <span>
                      {t("form.confirm_new_checkbox", {
                        name: rawName.trim(),
                      })}
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Matches List */}
        <div className="flex items-center justify-between px-1 pt-1">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            {t("form.matches_section_title")} ({matches.length})
          </h2>
          {formData.is_open && unlockedMatches.length > 0 && (
            <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
              {t("form.unlocked_progress", {
                filled: filledUnlockedCount,
                total: unlockedMatches.length,
              })}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {matches.map((match) => {
            const isLocked = match.is_locked || !formData.is_open;
            const entry = scores[match.id] || { home: "", away: "" };
            const isHomeMissing =
              attemptedSubmit && !isLocked && entry.home === "";
            const isAwayMissing =
              attemptedSubmit && !isLocked && entry.away === "";
            const isLiveGrace =
              !isLocked &&
              match.status === "live" &&
              (match.home_score || 0) + (match.away_score || 0) === 0;

            const lockLabel =
              match.lock_reason === "ft"
                ? t("form.locked_ft")
                : match.lock_reason === "goal"
                  ? t("form.locked_goal")
                  : t("form.locked_time");

            return (
              <div
                key={match.id}
                ref={(el) => {
                  matchRefs.current[match.id] = el;
                }}
                className={cn(
                  "rounded-2xl border transition-all overflow-hidden",
                  isLocked
                    ? "bg-slate-50/90 border-slate-200 opacity-80"
                    : match.multiplier > 1
                      ? "bg-white border-amber-300 shadow-xs ring-1 ring-amber-200/50"
                      : "bg-white border-slate-200 shadow-xs",
                )}
              >
                {/* Match Card Top Meta Bar */}
                <div
                  className={cn(
                    "px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[11px]",
                    isLocked
                      ? "bg-slate-100 border-slate-200 text-slate-600"
                      : match.multiplier > 1
                        ? "bg-amber-50/70 border-amber-200/70"
                        : "bg-slate-50/70 border-slate-100",
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold text-slate-600">
                    {match.competition_alias && (
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-bold">
                        {match.competition_alias}
                      </span>
                    )}
                    <span>{formatKickoff(match.kickoff_time, activeLang)}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {match.multiplier > 1 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500 text-white font-extrabold tracking-wide shadow-2xs">
                        <Flame className="w-3 h-3 fill-current" />
                        {t("form.bonus_multiplier", { mult: match.multiplier })}
                      </span>
                    )}
                    {isLocked && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">
                        <Lock className="w-3 h-3" />
                        {lockLabel}
                      </span>
                    )}
                  </div>
                </div>

                {/* Grace Window Live Alert */}
                {isLiveGrace && (
                  <div className="px-4 py-1.5 bg-amber-100/80 border-b border-amber-200 text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{t("form.grace_window_live")}</span>
                  </div>
                )}

                {/* Match Card Body */}
                {isLocked ? (
                  <div className="p-4 flex flex-col items-center gap-2 text-center">
                    <div className="flex items-center justify-center gap-3 text-sm font-bold text-slate-700">
                      <span>{match.home_team}</span>
                      <span className="px-2.5 py-0.5 rounded bg-slate-200 font-mono text-xs text-slate-800">
                        {match.home_score !== null && match.away_score !== null
                          ? `${match.home_score} - ${match.away_score}`
                          : "vs"}
                      </span>
                      <span>{match.away_team}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {t("form.locked_fallback_hint", {
                        home: formData.autofill_home,
                        away: formData.autofill_away,
                      })}
                    </p>
                  </div>
                ) : (
                  <div className="p-4 flex items-end justify-between gap-2 sm:gap-4">
                    <TeamScoreStepper
                      teamName={match.home_team}
                      value={entry.home}
                      onChange={(val) =>
                        updateMatchScore(match.id, "home", val)
                      }
                      decreaseLabel={t("form.decrease_score", {
                        team: match.home_team,
                      })}
                      increaseLabel={t("form.increase_score", {
                        team: match.home_team,
                      })}
                      inputAriaLabel={t("form.home_score_aria", {
                        team: match.home_team,
                      })}
                      hasError={isHomeMissing}
                    />

                    <span className="pb-2.5 font-mono text-lg font-black text-slate-300 select-none">
                      :
                    </span>

                    <TeamScoreStepper
                      teamName={match.away_team}
                      value={entry.away}
                      onChange={(val) =>
                        updateMatchScore(match.id, "away", val)
                      }
                      decreaseLabel={t("form.decrease_score", {
                        team: match.away_team,
                      })}
                      increaseLabel={t("form.increase_score", {
                        team: match.away_team,
                      })}
                      inputAriaLabel={t("form.away_score_aria", {
                        team: match.away_team,
                      })}
                      hasError={isAwayMissing}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Error Message & Submit Button */}
        {errorMsg && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-900 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {formData.is_open && !isAllLocked && (
          <div className="sticky bottom-3 z-20 pt-2">
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-lg transition-all"
            >
              {isSubmitting ? t("form.submitting") : t("form.submit_button")}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}

export default PublicFormPage;
