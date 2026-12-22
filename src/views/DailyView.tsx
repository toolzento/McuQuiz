import React, { useState } from 'react';
import { CalendarDays, ExternalLink, Gift } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { sfx } from '../lib/sound.ts';
import { AdSlotBanner } from '../components/AdSlotBanner.tsx';
import type { AdSettings, AdsterraSlot, UserProfile } from '../lib/types.ts';

interface Props {
  spinAvailable: boolean;
  adSettings?: AdSettings;
  adSlots?: AdsterraSlot[];
  onSpinClaimed: (updates: Partial<UserProfile>) => void;
  onPlayDaily: () => void;
}

const SEGMENTS = [
  { label: '40 XP', color: '#0F1A2E' },
  { label: '50 Coins', color: '#17233B' },
  { label: '60 XP + 40', color: '#0F1A2E' },
  { label: '100 Coins', color: '#17233B' },
  { label: '120 XP', color: '#0F1A2E' },
  { label: '250 Jackpot', color: '#9A3412' },
];

function getSafeHttpsUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const DailyView: React.FC<Props> = ({
  spinAvailable,
  adSettings,
  adSlots = [],
  onSpinClaimed,
  onPlayDaily,
}) => {
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [directLinkShown, setDirectLinkShown] = useState(false);
  const safeDirectLink = getSafeHttpsUrl(adSettings?.spin_direct_link_url);
  const dailyAd = adSlots.find(
    (s) => s.is_enabled && Array.isArray(s.target_pages) && s.target_pages.includes('daily'),
  );

  const openDirectLink = () => {
    if (!safeDirectLink) return;
    setDirectLinkShown(true);
    const a = document.createElement('a');
    a.href = safeDirectLink;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleSpin = async () => {
    if (spinning || !spinAvailable) return;
    setSpinning(true);
    setError('');
    setDirectLinkShown(false);
    try {
      const res = await apiFetch<{
        segmentIndex: number;
        prizeLabel: string;
        xpAwarded: number;
        coinsAwarded: number;
        newXp: number;
        newCoins: number;
        newLevel: number;
      }>('/api/daily/spin', { method: 'POST' });

      const sliceAngle = 360 / SEGMENTS.length;
      const targetAngle = 360 * 5 + (360 - (res.segmentIndex * sliceAngle + sliceAngle / 2));
      setRotation((prev) => prev + targetAngle);

      window.setTimeout(() => {
        setResult(`${res.prizeLabel} (+${res.xpAwarded} XP, +${res.coinsAwarded} coins)`);
        sfx.victory();
        onSpinClaimed({ xp: res.newXp, coins: res.newCoins, level: res.newLevel });
        setSpinning(false);
        if (safeDirectLink) openDirectLink();
      }, 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to spin right now.');
      setSpinning(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">Daily Challenge &amp; Spin Wheel</h1>
        <p className="mt-2 text-sm text-slate-400">
          Complete today’s five-question challenge for bonus XP and claim one server-verified prize spin every day.
        </p>
      </div>

      <div className="grid items-stretch gap-6 lg:grid-cols-2">
        {/* Daily Challenge */}
        <div className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-[#0C1322] p-8">
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-[#F97316]">
              <CalendarDays className="h-4 w-4" />
              Today’s Featured Set
            </p>
            <h2 className="mt-3 font-display text-2xl font-bold text-white">Daily Film Challenge</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Five curated questions across all genres with deterministic rotation. Finish with at least one right
              answer to unlock a +50 XP and +30 coin bonus.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl bg-[#060A13] p-4">
                <p className="text-xs text-slate-500">Completion Bonus</p>
                <p className="mt-1 font-mono font-semibold text-white tabular-nums">+50 XP</p>
              </div>
              <div className="rounded-xl bg-[#060A13] p-4">
                <p className="text-xs text-slate-500">Coin Bonus</p>
                <p className="mt-1 font-mono font-semibold text-[#F97316] tabular-nums">+30 Coins</p>
              </div>
            </div>
          </div>
          <button
            onClick={onPlayDaily}
            className="mt-8 min-h-[48px] w-full rounded-xl bg-[#F97316] text-sm font-semibold text-white transition hover:bg-[#EA580C]"
          >
            Start Daily Challenge
          </button>
        </div>

        {/* Spin Wheel */}
        <div className="flex flex-col items-center justify-between rounded-3xl border border-white/[0.08] bg-[#0C1322] p-8 text-center">
          <div className="w-full text-left">
            <p className="flex items-center gap-2 text-xs font-medium text-[#F97316]">
              <Gift className="h-4 w-4" />
              One Spin Every 24h
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">Prize Reel</h2>
          </div>

          <div className="relative my-6 flex h-64 w-64 items-center justify-center">
            {/* Pointer */}
            <div className="absolute -top-2 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-x-[10px] border-t-[18px] border-x-transparent border-t-[#F97316]" />

            <svg
              viewBox="0 0 200 200"
              className="h-full w-full drop-shadow-xl"
              style={{
                transform: `rotate(${rotation}deg)`,
                transition: spinning ? 'transform 2.8s cubic-bezier(0.17, 0.89, 0.25, 1)' : 'none',
              }}
            >
              {SEGMENTS.map((seg, idx) => {
                const start = (idx * 60 - 90) * (Math.PI / 180);
                const end = ((idx + 1) * 60 - 90) * (Math.PI / 180);
                const x1 = 100 + 96 * Math.cos(start);
                const y1 = 100 + 96 * Math.sin(start);
                const x2 = 100 + 96 * Math.cos(end);
                const y2 = 100 + 96 * Math.sin(end);
                const mid = (start + end) / 2;
                const tx = 100 + 62 * Math.cos(mid);
                const ty = 100 + 62 * Math.sin(mid);
                return (
                  <g key={seg.label}>
                    <path
                      d={`M100,100 L${x1},${y1} A96,96 0 0,1 ${x2},${y2} Z`}
                      fill={seg.color}
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="1"
                    />
                    <text
                      x={tx}
                      y={ty}
                      fill="#F8FAFC"
                      fontSize="8.5"
                      fontWeight="600"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${idx * 60 + 30}, ${tx}, ${ty})`}
                    >
                      {seg.label}
                    </text>
                  </g>
                );
              })}
              <circle cx="100" cy="100" r="18" fill="#060A13" stroke="#F97316" strokeWidth="3" />
            </svg>
          </div>

          {result && (
            <div className="mb-3 space-y-2">
              <p className="text-sm font-semibold text-emerald-400">Won: {result}</p>
              {safeDirectLink && directLinkShown && (
                <a
                  href={safeDirectLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#F97316]/40 bg-[#F97316]/10 px-4 text-xs font-semibold text-[#F97316] hover:bg-[#F97316]/20"
                >
                  Open Sponsor Link
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
          {error && <p className="mb-3 text-xs text-red-400">{error}</p>}

          <button
            disabled={spinning || !spinAvailable}
            onClick={handleSpin}
            className="min-h-[48px] w-full rounded-xl bg-[#F97316] text-sm font-semibold text-white transition hover:bg-[#EA580C] disabled:bg-white/10 disabled:text-slate-400"
          >
            {spinning ? 'Spinning...' : spinAvailable ? 'Spin for Reward' : 'Already Claimed Today'}
          </button>
        </div>
      </div>

      <AdSlotBanner slot={dailyAd} page="daily" />
    </div>
  );
};
