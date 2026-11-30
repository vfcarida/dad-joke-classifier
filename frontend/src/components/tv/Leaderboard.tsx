import { Flame, Trophy } from "lucide-react";
import type { LeaderboardEntry } from "@/lib/contracts";

interface Props {
  entries: LeaderboardEntry[];
  limit: number;
  title?: string;
  /** one line per comedian (scoreboard column); the full board adds jokes told and average */
  compact?: boolean;
}

export function Leaderboard({ entries, limit, title = "Comedian Leaderboard", compact = false }: Props) {
  const rows = entries.slice(0, limit);
  return (
    <div className={compact ? "rounded-[24px] border-2 border-line bg-panel/90 px-5 py-3" : "h-full rounded-[28px] border-2 border-line bg-panel/90 px-6 py-4"}>
      <h3 className="flex items-center gap-3 whitespace-nowrap text-[26px] font-black uppercase tracking-wider text-amber">
        <Trophy aria-hidden size={28} /> {title}
      </h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-[26px] text-muted">No comedians yet. Tell the first joke!</p>
      ) : compact ? (
        <ol className="mt-1 flex flex-col">
          {rows.map((entry) => (
            <li key={`${entry.rank}-${entry.comedian_name}`} className="flex h-[40px] items-center gap-3">
              <span className={`tabular w-9 text-center text-[28px] font-black ${entry.rank === 1 ? "text-amber" : "text-muted"}`}>{entry.rank}</span>
              <span className="min-w-0 flex-1 truncate text-[28px] font-bold text-ink">{entry.comedian_name}</span>
              <span className="tabular text-[30px] font-black text-ink">{entry.best_score}</span>
            </li>
          ))}
        </ol>
      ) : (
        <ol className="mt-3 flex flex-col gap-2">
          {rows.map((entry) => (
            <li key={`${entry.rank}-${entry.comedian_name}`} className="flex items-center gap-4 rounded-2xl bg-panel-2 px-4 py-2">
              <span className={`tabular w-12 text-center text-[36px] font-black ${entry.rank === 1 ? "text-amber" : "text-muted"}`}>{entry.rank}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[30px] font-bold leading-snug text-ink">{entry.comedian_name}</span>
                <span className="block text-[26px] leading-snug text-muted">
                  {entry.jokes_told} jokes &middot; avg {entry.average_score.toFixed(0)}
                </span>
              </span>
              {entry.current_streak > 1 && (
                <span className="flex items-center gap-1 text-[28px] font-black text-[#ff8a3d]">
                  <Flame aria-hidden size={30} />
                  {entry.current_streak}
                </span>
              )}
              <span className="tabular text-[40px] font-black text-ink">{entry.best_score}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
