import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { AdSlotBanner } from '../components/AdSlotBanner.tsx';
import type { AdsterraSlot, LeaderboardEntry } from '../lib/types.ts';

interface Props {
  adSlots: AdsterraSlot[];
  onStartQuiz: () => void;
}

const PERIODS = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all', label: 'All-Time' },
] as const;

export const LeaderboardView: React.FC<Props> = ({ adSlots, onStartQuiz }) => {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'all'>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const footerAd =
    adSlots.find((s) => s.is_enabled && Array.isArray(s.target_pages) && s.target_pages.includes('leaderboard')) ||
    adSlots.find((s) => s.placement === 'footer');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ entries: LeaderboardEntry[] }>(`/api/leaderboard?period=${period}`)
      .then((res) => {
        if (active) setEntries(res.entries);
      })
      .catch(() => {
        if (active) setEntries([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Top 20 Leaderboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Verified player rankings shown by username only — email addresses stay private.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0C1322] p-1">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${
                period === p.id ? 'bg-[#F97316] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322]">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading rankings...</div>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center p-12 text-center">
            <Trophy className="h-9 w-9 text-slate-600" />
            <h2 className="mt-3 font-display text-lg font-semibold text-white">No scores recorded yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-400">
              Complete a quiz round or claim your daily spin to claim the top spot on this board.
            </p>
            <button
              onClick={onStartQuiz}
              className="mt-5 min-h-[44px] rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
            >
              Play First Round
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/[0.08] text-xs text-slate-400">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Rank</th>
                  <th className="px-5 py-3.5 font-medium">Player</th>
                  <th className="px-5 py-3.5 font-medium">Level</th>
                  <th className="px-5 py-3.5 font-medium">Accuracy</th>
                  <th className="px-5 py-3.5 text-right font-medium">XP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {entries.slice(0, 20).map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-4 font-mono font-semibold text-white tabular-nums">#{entry.rank}</td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: entry.avatar_color }}
                        >
                          {entry.username.slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <p className="font-medium text-white">@{entry.username}</p>
                          <p className="text-xs text-slate-500">{entry.display_name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 font-mono text-slate-300 tabular-nums">{entry.level}</td>
                    <td className="px-5 py-4 font-mono text-slate-300 tabular-nums">{entry.accuracy}%</td>
                    <td className="px-5 py-4 text-right font-mono font-semibold text-[#F97316] tabular-nums">
                      {entry.score}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdSlotBanner slot={footerAd} page="leaderboard" />
    </div>
  );
};
