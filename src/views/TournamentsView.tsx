import React, { useState } from 'react';
import { Calendar, Trophy } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Tournament, UserProfile } from '../lib/types.ts';

interface Props {
  tournaments: Tournament[];
  profile: UserProfile;
  onUpdateTournament: (id: string, participantCount: number, remainingCoins: number) => void;
}

export const TournamentsView: React.FC<Props> = ({ tournaments, profile, onUpdateTournament }) => {
  const [joining, setJoining] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleJoin = async (id: string) => {
    setJoining(id);
    setError('');
    try {
      const res = await apiFetch<{ joined: boolean; coins: number; participant_count: number }>(
        `/api/tournaments/${id}/join`,
        { method: 'POST' },
      );
      onUpdateTournament(id, res.participant_count, res.coins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join tournament.');
    } finally {
      setJoining(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-8">
      {/* Season Banner */}
      <section className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0C1322]">
        <div className="grid items-stretch md:grid-cols-12">
          <div className="flex flex-col justify-center p-8 md:col-span-8">
            <p className="text-xs font-medium text-[#F97316]">Active Season · 53 days remaining</p>
            <h1 className="mt-2 font-display text-3xl font-bold text-white">Season 1: Midnight Premiere</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
              Enter themed movie trivia cups to earn bonus XP, coins, and seasonal recognition. Your current
              balance is <strong className="font-mono text-white tabular-nums">{profile.coins}</strong> coins.
            </p>
          </div>
          <div className="relative min-h-[200px] md:col-span-4">
            <img
              src="/src/assets/images/mode_tournament_trophy_1797964658926.jpg"
              alt="CineQuiz seasonal trophy"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C1322] via-transparent to-transparent md:bg-gradient-to-r md:from-[#0C1322]" />
          </div>
        </div>
      </section>

      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      <div className="grid gap-5 md:grid-cols-3">
        {tournaments.map((trn) => (
          <div
            key={trn.id}
            className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0C1322] p-6"
          >
            <div>
              <p className="text-xs font-medium text-[#F97316]">
                {trn.status.toUpperCase()} · {trn.mode.toUpperCase()}
              </p>
              <h2 className="mt-2 font-display text-xl font-semibold text-white">{trn.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{trn.description}</p>

              <div className="mt-5 space-y-2 border-t border-white/[0.06] pt-4 text-xs text-slate-400">
                <p className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Trophy className="h-3.5 w-3.5 text-[#F97316]" />
                    Prize Pool
                  </span>
                  <span className="font-mono text-white tabular-nums">
                    {trn.prize_xp} XP · {trn.prize_coins} coins
                  </span>
                </p>
                <p className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    Players
                  </span>
                  <span className="font-mono text-white tabular-nums">
                    {trn.participant_count}/{trn.max_participants}
                  </span>
                </p>
                <p className="flex items-center justify-between">
                  <span>Entry Fee</span>
                  <span className="font-mono text-white tabular-nums">
                    {trn.entry_fee_coins === 0 ? 'Free' : `${trn.entry_fee_coins} coins`}
                  </span>
                </p>
              </div>
            </div>

            <button
              disabled={trn.joined || joining === trn.id}
              onClick={() => handleJoin(trn.id)}
              className="mt-6 min-h-[44px] w-full rounded-xl bg-[#F97316] text-sm font-semibold text-white transition hover:bg-[#EA580C] disabled:bg-white/10 disabled:text-emerald-300"
            >
              {trn.joined ? 'Registered' : joining === trn.id ? 'Joining...' : 'Join Tournament'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
