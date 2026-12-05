import { Link, useLocation, useParams } from "react-router-dom";
import { LayoutDashboard, Calendar, RefreshCw, ArrowLeft, Award } from "lucide-react";
import { cn } from "@/lib/utils";

function AdminNav({ leagueName }) {
  const { id } = useParams();
  const location = useLocation();

  const navItems = [
    {
      name: "Dashboard & Players",
      path: `/leagues/${id}`,
      icon: LayoutDashboard,
      active: location.pathname === `/leagues/${id}` || location.pathname === `/leagues/${id}/`,
    },
    {
      name: "Fixtures & Scores",
      path: `/leagues/${id}/weeks`,
      icon: Calendar,
      active: location.pathname.endsWith("/weeks"),
    },
    {
      name: "Scraping & Control",
      path: `/leagues/${id}/scrape`,
      icon: RefreshCw,
      active: location.pathname.endsWith("/scrape"),
    },
    {
      name: "Season Bets",
      path: `/leagues/${id}/custom-bets`,
      icon: Award,
      active: location.pathname.endsWith("/custom-bets"),
    },
  ];

  return (
    <div className="w-full bg-white border border-border rounded-xl shadow-sm mb-6 p-4">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        {/* Back Link and Title */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/leagues"
            className="p-2 hover:bg-muted/80 rounded-lg text-muted-foreground hover:text-foreground transition-colors border border-transparent hover:border-border shrink-0"
            title="Back to leagues list"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground font-mono block">
              League Admin Console
            </span>
            <h1 className="text-lg sm:text-xl font-extrabold text-foreground leading-tight truncate">
              {leagueName || "Loading League..."}
            </h1>
          </div>
        </div>

        {/* Tab links */}
        <nav className="flex flex-wrap sm:flex-nowrap bg-slate-100 p-1 rounded-lg border border-border w-full lg:w-auto overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  "flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold tracking-tight transition-all whitespace-nowrap flex-1 lg:flex-initial",
                  item.active
                    ? "bg-white text-blue-600 shadow-sm border border-slate-200/80"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/50"
                )}
              >
                <Icon className={cn("w-3.5 h-3.5 shrink-0", item.active ? "text-blue-600" : "text-slate-500")} />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default AdminNav;
