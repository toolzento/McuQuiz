import React, { useState } from 'react';
import { Check, Copy, Share2, Swords } from 'lucide-react';
import type { Announcement, NavView, UserProfile } from '../lib/types.ts';

interface Props {
  profile: UserProfile;
  announcements: Announcement[];
  onNavigate: (view: NavView) => void;
}

export const SocialView: React.FC<Props> = ({ profile, announcements, onNavigate }) => {
  const [copiedRef, setCopiedRef] = useState(false);

  const referralUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/?ref=${profile.referral_code}`;

  const copyReferral = () => {
    navigator.clipboard.writeText(referralUrl).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1800);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-white">Friends &amp; Community</h1>
        <p className="mt-1 text-sm text-slate-400">
          Invite fellow movie buffs, launch private 1v1 duels, and follow winner shoutouts.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Private Challenge Card */}
        <div className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
          <p className="text-xs font-medium text-[#F97316]">Private Battles</p>
          <h2 className="mt-2 font-display text-xl font-semibold text-white">Challenge a friend 1v1</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Generate a real-time room code and send the invite link. Both players sync instantaneously via Supabase
            Realtime channels.
          </p>
          <button
            onClick={() => onNavigate('multiplayer')}
            className="mt-6 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#F97316] px-5 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
          >
            <Swords className="h-4 w-4" />
            Open 1v1 Lobby
          </button>
        </div>

        {/* Referral Link */}
        <div className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#F97316]">
            <Share2 className="h-3.5 w-3.5" />
            Referral Program
          </p>
          <h2 className="mt-2 font-display text-xl font-semibold text-white">Invite friends, earn coins</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Share your personal link. Verified referrals earn +50 bonus coins after completing their first match.
          </p>
          <div className="mt-5 flex items-center gap-2">
            <input
              readOnly
              value={referralUrl}
              className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#060A13] px-3 font-mono text-xs text-slate-300"
            />
            <button
              onClick={copyReferral}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-white hover:bg-white/[0.12]"
            >
              {copiedRef ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedRef ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>

      {/* Winner Shoutouts & Feed */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-white">Community shoutouts</h2>
        <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-[#0C1322]">
          {announcements.length === 0 ? (
            <p className="p-6 text-sm text-slate-400">No shoutouts published yet.</p>
          ) : (
            announcements.map((item) => (
              <div key={item.id} className="p-5">
                <p className="text-xs font-medium text-[#F97316]">
                  {item.kind.toUpperCase()}
                  {item.featured_username ? ` · Featuring ${item.featured_username}` : ''}
                </p>
                <h3 className="mt-1 font-display text-base font-semibold text-white">{item.title}</h3>
                <p className="mt-1 text-sm text-slate-400">{item.body}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
