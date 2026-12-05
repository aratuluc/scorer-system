import { useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getLeague,
  getMatches,
  sendUnsetFix,
  getStagingMatches,
} from "../../services/api";
import { Button } from "@/components/ui/button";
import AdminNav from "../common/AdminNav";
import GameweekFormManager from "../forms/GameweekFormManager";
import CsvUploader from "../prediction-upload/CsvUploader";
import AliasesCard from "./AliasesCard";
import PlayerList from "../player/PlayerList";
import { Spinner } from "@/components/ui/spinner";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, FileSpreadsheet } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

function LeagueDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [refreshKey, setRefreshKey] = useState(0);
  const [isCsvBackupOpen, setIsCsvBackupOpen] = useState(false);

  const { data: league } = useQuery({
    queryKey: ["league", id],
    queryFn: () => getLeague(id),
  });

  // Legacy Staging Matches (only displayed if old unaligned records exist)
  const { data: stagingMatches = [] } = useQuery({
    queryKey: ["stagingMatches", id],
    queryFn: () => getStagingMatches(id),
  });

  const { data: unsetMatches = [] } = useQuery({
    queryKey: ["matches", id, "unset"],
    queryFn: () => getMatches(id, true, 0),
    enabled: stagingMatches.length > 0,
  });

  const fixMutation = useMutation({
    mutationFn: (payload) => sendUnsetFix(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stagingMatches", id] });
      queryClient.invalidateQueries({ queryKey: ["matches", id] });
      queryClient.invalidateQueries({ queryKey: ["gameweeks", id] });
    },
  });

  const refreshPlayers = () => {
    setRefreshKey((a) => a + 1);
    queryClient.invalidateQueries({ queryKey: ["players", id] });
    queryClient.invalidateQueries({ queryKey: ["league", id] });
  };

  return (
    <div className="p-4 max-w-4xl mx-auto flex flex-col gap-6">
      <AdminNav
        leagueName={
          league?.name ? `${league.name} (${league.start_year})` : ""
        }
      />

      <GameweekFormManager leagueId={id} onPlayersChanged={refreshPlayers} />

      {/* Collapsible CSV Upload Backup Section */}
      <Collapsible
        open={isCsvBackupOpen}
        onOpenChange={setIsCsvBackupOpen}
        className="bg-white border border-border rounded-xl shadow-sm overflow-hidden"
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-4 h-4 text-slate-500" />
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Import from Google Forms CSV (Backup / Historical)
                </p>
                <p className="text-xs text-muted-foreground">
                  Upload and preview historical CSV sheets whenever needed
                </p>
              </div>
            </div>
            <ChevronDown
              className={cn(
                "w-4 h-4 text-slate-500 transition-transform",
                isCsvBackupOpen && "rotate-180",
              )}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t border-border p-3 bg-slate-50/40">
          <CsvUploader refreshPlayers={refreshPlayers} />
        </CollapsibleContent>
      </Collapsible>

      <AliasesCard
        leagueId={id}
        canonicalTeams={league?.team_map || []}
      />

      {stagingMatches.length > 0 && (
        <StagingMatchesCard
          stagingMatches={stagingMatches}
          unsetMatches={unsetMatches}
          fixMutation={fixMutation}
        />
      )}

      <PlayerList league_id={id} refreshKey={refreshKey} />
    </div>
  );
}

export function StagingMatchesCard({
  stagingMatches,
  unsetMatches,
  fixMutation,
}) {
  const [fixes, setFixes] = useState({});

  const handleChangeForStagings = (stagingId, realMatchId) => {
    setFixes((prev) => ({
      ...prev,
      [stagingId]: Number(realMatchId),
    }));
  };

  return (
    <Card className="border-amber-200 bg-amber-50/20">
      <CardHeader>
        <div className="flex justify-between items-center w-full p-2">
          <div>
            <CardTitle className="text-sm font-bold">
              Legacy Staging Matches ({stagingMatches.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Align remaining legacy staging matches to database fixtures.
            </CardDescription>
          </div>

          <Button
            type="button"
            onClick={() => fixMutation.mutate(fixes)}
            disabled={Object.keys(fixes).length === 0 || fixMutation.isPending}
          >
            Submit Alignment{" "}
            {fixMutation.isPending && <Spinner className="ml-2" />}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="divide-y border-t mt-2 bg-white">
        {stagingMatches.map((match) => (
          <div
            className="flex justify-between items-center py-3 px-1"
            key={match.id}
          >
            <div className="flex flex-col gap-1">
              <span className="font-medium text-sm text-foreground">
                {match.home_team} vs. {match.away_team}
              </span>
              <span className="w-max px-2 py-0.5 text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-200 rounded">
                Parsed Week {match.scored_week}
              </span>
            </div>

            <Select
              value={fixes[match.id] ? String(fixes[match.id]) : ""}
              onValueChange={(val) => handleChangeForStagings(match.id, val)}
            >
              <SelectTrigger className="w-[320px] bg-background border-muted text-left font-normal">
                <SelectValue placeholder="Map to Database Fixture..." />
              </SelectTrigger>

              <SelectContent>
                {unsetMatches.map((unset) => {
                  const unsetStrId = String(unset.id);
                  return (
                    <SelectItem
                      key={`staging-fix-option-${match.id}-${unset.id}`}
                      value={unsetStrId}
                    >
                      {`${unset.home_team} vs ${unset.away_team} (Wk ${unset.fixture_week})`}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default LeagueDetail;
