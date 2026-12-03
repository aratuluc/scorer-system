import { useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addPlayerAlias,
  addTeamAlias,
  deletePlayerAlias,
  deleteTeamAlias,
  formatApiError,
  getPlayerAliases,
  getPlayers,
  getTeamAliases,
} from "../../services/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Plus,
  Tag,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";

function CanonicalTeamCombobox({ teams = [], value, onChange }) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between h-8 px-2.5 text-xs font-normal bg-white border-border rounded-md"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || "Select Mackolik team..."}
          </span>
          <ChevronsUpDown className="ml-1.5 h-3.5 w-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[260px] p-0 bg-white border border-border rounded-lg shadow-lg"
      >
        <Command className="bg-white rounded-lg">
          <CommandInput
            placeholder="Search team name..."
            autoCorrect="off"
            spellCheck={false}
          />
          <CommandList className="max-h-60">
            <CommandEmpty>No team found in synced fixtures.</CommandEmpty>
            <CommandGroup>
              {teams.map((team) => (
                <CommandItem
                  key={team}
                  value={team}
                  onSelect={() => {
                    onChange(team);
                    setOpen(false);
                  }}
                  className="cursor-pointer text-xs"
                >
                  <span className="truncate">{team}</span>
                  {value === team && (
                    <Check className="ml-auto h-3.5 w-3.5 text-blue-600" />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function AliasesCard({ leagueId, canonicalTeams = [] }) {
  const queryClient = useQueryClient();
  const teamAliasInputId = useId();
  const playerAliasInputId = useId();
  const playerSelectId = useId();

  const [isOpen, setIsOpen] = useState(false);
  const [teamAliasText, setTeamAliasText] = useState("");
  const [canonicalTeam, setCanonicalTeam] = useState("");
  const [playerAliasText, setPlayerAliasText] = useState("");
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const { data: teamAliases = [] } = useQuery({
    queryKey: ["teamAliases", leagueId],
    queryFn: () => getTeamAliases(leagueId),
  });

  const { data: playerAliases = [] } = useQuery({
    queryKey: ["playerAliases", leagueId],
    queryFn: () => getPlayerAliases(leagueId),
  });

  const { data: players = [] } = useQuery({
    queryKey: ["players", leagueId],
    queryFn: () => getPlayers(leagueId),
  });

  const sortedTeams = useMemo(
    () => [...canonicalTeams].sort((a, b) => a.localeCompare(b)),
    [canonicalTeams],
  );

  const addTeamMutation = useMutation({
    mutationFn: (payload) => addTeamAlias(leagueId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teamAliases", leagueId] });
      setTeamAliasText("");
      setCanonicalTeam("");
      setErrorMsg("");
    },
    onError: (err) => {
      setErrorMsg(formatApiError(err, "Could not save team alias."));
    },
  });

  const delTeamMutation = useMutation({
    mutationFn: (aliasId) => deleteTeamAlias(leagueId, aliasId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teamAliases", leagueId] });
    },
  });

  const addPlayerMutation = useMutation({
    mutationFn: (payload) => addPlayerAlias(leagueId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["playerAliases", leagueId] });
      setPlayerAliasText("");
      setSelectedPlayerId("");
      setErrorMsg("");
    },
    onError: (err) => {
      setErrorMsg(formatApiError(err, "Could not save player alias."));
    },
  });

  const delPlayerMutation = useMutation({
    mutationFn: (aliasId) => deletePlayerAlias(leagueId, aliasId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["playerAliases", leagueId] });
    },
  });

  const handleTeamAliasSubmit = (e) => {
    e.preventDefault();
    if (!teamAliasText.trim() || !canonicalTeam.trim()) {
      setErrorMsg("Enter both the shorthand alias and target Mackolik team.");
      return;
    }
    addTeamMutation.mutate({
      alias: teamAliasText.trim(),
      canonical_name: canonicalTeam.trim(),
    });
  };

  const handlePlayerAliasSubmit = (e) => {
    e.preventDefault();
    if (!playerAliasText.trim() || !selectedPlayerId) {
      setErrorMsg("Enter the nickname and choose a target player.");
      return;
    }
    addPlayerMutation.mutate({
      alias: playerAliasText.trim(),
      player_id: Number(selectedPlayerId),
    });
  };

  const totalAliases = teamAliases.length + playerAliases.length;

  return (
    <Card className="border border-border bg-white shadow-sm rounded-xl overflow-hidden">
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full text-left p-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <Tag className="w-4 h-4 text-blue-600" />
              <div>
                <CardTitle className="text-sm font-bold text-slate-900">
                  Saved Team & Player Aliases ({totalAliases})
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Map Google Form shorthands (e.g. ManU → Manchester United) so
                  uploads match automatically
                </CardDescription>
              </div>
            </div>
            <ChevronDown
              className={cn(
                "w-4 h-4 text-slate-500 transition-transform",
                isOpen && "rotate-180",
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="border-t border-border p-4 bg-white">
          {errorMsg && (
            <div
              role="status"
              className="mb-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-800"
            >
              {errorMsg}
            </div>
          )}

          <Tabs defaultValue="teams" className="w-full">
            <TabsList
              variant="line"
              aria-label="Alias categories"
              className="border-b border-border w-full justify-start gap-4 pb-1 mb-3"
            >
              <TabsTrigger value="teams" className="px-3 py-1.5 text-xs font-bold">
                Team Aliases ({teamAliases.length})
              </TabsTrigger>
              <TabsTrigger value="players" className="px-3 py-1.5 text-xs font-bold">
                Player Aliases ({playerAliases.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="teams">
              <div className="flex flex-col gap-3">
                <form
                  onSubmit={handleTeamAliasSubmit}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end bg-slate-50 p-3 rounded-lg border border-border"
                >
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={teamAliasInputId}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Form Shorthand (e.g. ManU)
                    </label>
                    <input
                      id={teamAliasInputId}
                      type="text"
                      value={teamAliasText}
                      onChange={(e) => setTeamAliasText(e.target.value)}
                      placeholder="ManU"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-8 px-2.5 bg-white border border-border rounded-md text-xs"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Mackolik Team Name
                    </span>
                    {sortedTeams.length > 0 ? (
                      <CanonicalTeamCombobox
                        teams={sortedTeams}
                        value={canonicalTeam}
                        onChange={setCanonicalTeam}
                      />
                    ) : (
                      <input
                        type="text"
                        value={canonicalTeam}
                        onChange={(e) => setCanonicalTeam(e.target.value)}
                        placeholder="Manchester United"
                        className="h-8 px-2.5 bg-white border border-border rounded-md text-xs"
                      />
                    )}
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={addTeamMutation.isPending}
                    className="h-8 px-3 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Add
                  </Button>
                </form>

                {teamAliases.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-3 text-center">
                    No custom team aliases yet. Aliases are also saved
                    automatically during CSV upload preview!
                  </p>
                ) : (
                  <div className="divide-y divide-border border border-border rounded-lg max-h-56 overflow-y-auto">
                    {teamAliases.map((ta) => (
                      <div
                        key={ta.id}
                        className="px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2 font-mono">
                          <span className="font-bold text-slate-800">
                            {ta.alias}
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span className="text-blue-700 font-semibold">
                            {ta.canonical_name}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => delTeamMutation.mutate(ta.id)}
                          className="text-rose-600 hover:text-rose-800 p-1"
                          aria-label={`Delete alias ${ta.alias}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="players">
              <div className="flex flex-col gap-3">
                <form
                  onSubmit={handlePlayerAliasSubmit}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end bg-slate-50 p-3 rounded-lg border border-border"
                >
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={playerAliasInputId}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Form Name / Nickname
                    </label>
                    <input
                      id={playerAliasInputId}
                      type="text"
                      value={playerAliasText}
                      onChange={(e) => setPlayerAliasText(e.target.value)}
                      placeholder="e.g. Gokhan K."
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-8 px-2.5 bg-white border border-border rounded-md text-xs"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={playerSelectId}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Canonical Player
                    </label>
                    <select
                      id={playerSelectId}
                      value={selectedPlayerId}
                      onChange={(e) => setSelectedPlayerId(e.target.value)}
                      className="h-8 px-2.5 bg-white border border-border rounded-md text-xs"
                    >
                      <option value="">Select player...</option>
                      {players.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={addPlayerMutation.isPending}
                    className="h-8 px-3 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Add
                  </Button>
                </form>

                {playerAliases.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-3 text-center">
                    No custom player aliases saved yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border border border-border rounded-lg max-h-56 overflow-y-auto">
                    {playerAliases.map((pa) => (
                      <div
                        key={pa.id}
                        className="px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2 font-mono">
                          <span className="font-bold text-slate-800">
                            {pa.alias}
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span className="text-blue-700 font-semibold">
                            {pa.player_name || `Player #${pa.player_id}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => delPlayerMutation.mutate(pa.id)}
                          className="text-rose-600 hover:text-rose-800 p-1"
                          aria-label={`Delete player alias ${pa.alias}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

export default AliasesCard;
