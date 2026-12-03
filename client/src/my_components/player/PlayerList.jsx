import { useEffect, useId, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  addPlayer,
  deletePlayer,
  editPlayer,
  formatApiError,
  getPlayers,
  mergePlayer,
} from "../../services/api";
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  AlertTriangle,
  ChevronDown,
  Edit3,
  GitMerge,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

function PlayerList({ league_id, refreshKey }) {
  const queryClient = useQueryClient();
  const searchInputId = useId();
  const editNameInputId = useId();
  const mergeTargetSelectId = useId();

  const [isOpen, setIsOpen] = useState(true);
  const [players, setPlayers] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusBanner, setStatusBanner] = useState(null);

  // Add / Edit modal state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [playerNameInput, setPlayerNameInput] = useState("");

  // Merge modal state
  const [mergeSource, setMergeSource] = useState(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [saveMergeAlias, setSaveMergeAlias] = useState(true);
  const [isMerging, setIsMerging] = useState(false);

  const refreshPlayers = () => {
    getPlayers(league_id)
      .then(setPlayers)
      .catch((err) => console.error("Failed to refresh players:", err));
  };

  useEffect(() => {
    refreshPlayers();
  }, [league_id, refreshKey]);

  const numericPlayersCount = useMemo(
    () => players.filter((p) => /^\d+$/.test(String(p.name).trim())).length,
    [players],
  );

  const filteredPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [...players].sort((a, b) => {
      const aNum = /^\d+$/.test(String(a.name).trim()) ? 0 : 1;
      const bNum = /^\d+$/.test(String(b.name).trim()) ? 0 : 1;
      if (aNum !== bNum) return aNum - bNum;
      return a.name.localeCompare(b.name);
    });
    if (!q) return list;
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [players, searchQuery]);

  const openAddModal = () => {
    setSelectedPlayer(null);
    setPlayerNameInput("");
    setIsEditOpen(true);
  };

  const openEditModal = (player) => {
    setSelectedPlayer(player);
    setPlayerNameInput(player.name);
    setIsEditOpen(true);
  };

  const handleSavePlayer = async (e) => {
    e.preventDefault();
    const trimmed = playerNameInput.trim();
    if (!trimmed) return;
    try {
      if (selectedPlayer) {
        await editPlayer(league_id, selectedPlayer.id, {
          ...selectedPlayer,
          name: trimmed,
        });
        setStatusBanner({
          type: "success",
          text: `Renamed player to "${trimmed}".`,
        });
      } else {
        await addPlayer(league_id, { name: trimmed });
        setStatusBanner({
          type: "success",
          text: `Added new player "${trimmed}".`,
        });
      }
      refreshPlayers();
      queryClient.invalidateQueries({ queryKey: ["players", league_id] });
      setIsEditOpen(false);
    } catch (error) {
      console.error("Save failed:", error);
      setStatusBanner({
        type: "error",
        text: formatApiError(error, "Could not save player."),
      });
    }
  };

  const handleRemove = async (player) => {
    if (
      !window.confirm(
        `Delete "${player.name}" and all of their predictions? If this is a duplicate player, use "Merge" instead to keep their predictions!`,
      )
    ) {
      return;
    }
    try {
      await deletePlayer(league_id, player.id);
      refreshPlayers();
      queryClient.invalidateQueries({ queryKey: ["players", league_id] });
      queryClient.invalidateQueries({ queryKey: ["gameweeks", league_id] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard", league_id] });
      setStatusBanner({
        type: "success",
        text: `Deleted player "${player.name}".`,
      });
    } catch (error) {
      console.error("Delete failed", error);
      setStatusBanner({
        type: "error",
        text: formatApiError(error, "Could not delete player."),
      });
    }
  };

  const openMergeModal = (player) => {
    const isNumericBug = /^\d+$/.test(String(player.name).trim());
    setMergeSource(player);
    // If numeric name matches an existing player's ID, pre-select that player!
    const matchingById = isNumericBug
      ? players.find(
          (p) =>
            p.id === Number(String(player.name).trim()) && p.id !== player.id,
        )
      : null;
    setMergeTargetId(matchingById ? String(matchingById.id) : "");
    setSaveMergeAlias(!isNumericBug);
  };

  const handleMergeSubmit = async (e) => {
    e.preventDefault();
    if (!mergeSource || !mergeTargetId) return;
    try {
      setIsMerging(true);
      const res = await mergePlayer(league_id, mergeSource.id, {
        target_player_id: Number(mergeTargetId),
        save_alias: saveMergeAlias,
      });
      setStatusBanner({
        type: "success",
        text: `Merged "${res.merged_from}" into "${res.merged_into}" (${res.predictions_transferred} predictions moved). Leaderboard cache is rebuilding!`,
      });
      setMergeSource(null);
      refreshPlayers();
      queryClient.invalidateQueries({ queryKey: ["players", league_id] });
      queryClient.invalidateQueries({ queryKey: ["playerAliases", league_id] });
      queryClient.invalidateQueries({ queryKey: ["gameweeks", league_id] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard", league_id] });
    } catch (err) {
      console.error("Merge failed:", err);
      setStatusBanner({
        type: "error",
        text: formatApiError(err, "Failed to merge players."),
      });
    } finally {
      setIsMerging(false);
    }
  };

  return (
    <Card className="border border-border bg-white shadow-sm rounded-xl overflow-hidden">
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <div className="p-4 flex items-center justify-between gap-3 border-b border-border bg-slate-50/50">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2.5 text-left flex-1"
            >
              <Users className="w-4 h-4 text-blue-600 shrink-0" />
              <div>
                <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Players Roster ({players.length})</span>
                  {numericPlayersCount > 0 && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                      {numericPlayersCount} numeric duplicate(s) found
                    </span>
                  )}
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Add, rename, or merge duplicate players while preserving their
                  predictions
                </CardDescription>
              </div>
              <ChevronDown
                className={cn(
                  "w-4 h-4 text-slate-500 ml-auto transition-transform",
                  isOpen && "rotate-180",
                )}
              />
            </button>
          </CollapsibleTrigger>

          <Button
            type="button"
            size="sm"
            onClick={openAddModal}
            className="h-8 px-3 text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Player</span>
          </Button>
        </div>

        <CollapsibleContent>
          <CardContent className="p-4 flex flex-col gap-3">
            {statusBanner && (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  "p-2.5 rounded-lg border text-xs font-medium",
                  statusBanner.type === "success"
                    ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                    : "bg-rose-50 text-rose-900 border-rose-200",
                )}
              >
                {statusBanner.text}
              </div>
            )}

            {players.length > 5 && (
              <search>
                <div className="relative">
                  <label htmlFor={searchInputId} className="sr-only">
                    Search players
                  </label>
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={searchInputId}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter players by name..."
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full h-8 pl-8 pr-3 bg-slate-50 border border-border rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </search>
            )}

            <div className="divide-y divide-border border border-border rounded-lg max-h-72 overflow-y-auto">
              {filteredPlayers.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground italic">
                  No players found.
                </p>
              ) : (
                filteredPlayers.map((player) => {
                  const isNumericName = /^\d+$/.test(
                    String(player.name).trim(),
                  );
                  return (
                    <div
                      key={player.id}
                      className={cn(
                        "px-3 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 transition-colors",
                        isNumericName && "bg-amber-50/40",
                      )}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="font-semibold text-slate-800 truncate">
                          {player.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          #{player.id}
                        </span>
                        {isNumericName && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                            <AlertTriangle className="w-3 h-3" /> ID Duplicate —
                            Use Merge
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(player)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Edit3 className="w-3 h-3 mr-1 text-slate-500" />
                          Edit
                        </Button>
                        {players.length > 1 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openMergeModal(player)}
                            className="h-7 px-2 text-[11px] text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                          >
                            <GitMerge className="w-3 h-3 mr-1" />
                            Merge
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRemove(player)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>

      {/* Add / Edit Player Modal */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-sm bg-white border border-border rounded-xl shadow-lg p-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">
              {selectedPlayer ? "Edit Player Name" : "Add New Player"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Enter the canonical display name shown on the leaderboard.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSavePlayer} className="flex flex-col gap-4 mt-2">
            <div className="flex flex-col gap-1">
              <label
                htmlFor={editNameInputId}
                className="text-xs font-semibold text-slate-700"
              >
                Player Name <span aria-hidden="true">*</span>
              </label>
              <input
                id={editNameInputId}
                type="text"
                maxLength={30}
                required
                value={playerNameInput}
                onChange={(e) => setPlayerNameInput(e.target.value)}
                className="h-9 px-3 border border-border rounded-md text-xs bg-white"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save Player
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Merge Player Modal */}
      <Dialog
        open={Boolean(mergeSource)}
        onOpenChange={(open) => !open && setMergeSource(null)}
      >
        <DialogContent className="sm:max-w-md bg-white border border-border rounded-xl shadow-lg p-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <GitMerge className="w-4 h-4 text-indigo-600" />
              <span>Merge Player &ldquo;{mergeSource?.name}&rdquo;</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Transfers all match and season-bet predictions from{" "}
              <strong>{mergeSource?.name}</strong> into the target player,
              removes the duplicate entry, and recalculates the leaderboard.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleMergeSubmit} className="flex flex-col gap-4 mt-2">
            <div className="flex flex-col gap-1">
              <label
                htmlFor={mergeTargetSelectId}
                className="text-xs font-semibold text-slate-700"
              >
                Merge into Target Player <span aria-hidden="true">*</span>
              </label>
              <select
                id={mergeTargetSelectId}
                required
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="h-9 px-3 bg-white border border-border rounded-md text-xs font-medium"
              >
                <option value="">Select real player...</option>
                {players
                  .filter((p) => p.id !== mergeSource?.id)
                  .map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name} (#{p.id})
                    </option>
                  ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveMergeAlias}
                onChange={(e) => setSaveMergeAlias(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>
                Remember &ldquo;{mergeSource?.name}&rdquo; as an alias for future
                CSV uploads
              </span>
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setMergeSource(null)}
                disabled={isMerging}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!mergeTargetId || isMerging}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isMerging ? "Merging..." : "Merge & Recalculate"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default PlayerList;
