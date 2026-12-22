import React from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays, Flame, Play, Swords, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AdSlotBanner } from '../components/AdSlotBanner.tsx';
import type {
  AdsterraSlot,
  Announcement,
  Category,
  LeaderboardEntry,
  NavView,
  QuizMode,
  UserProfile,
} from '../lib/types.ts';

interface Props {
  profile: UserProfile;
  categories: Category[];
  announcements: Announcement[];
  adSlots: AdsterraSlot[];
  topPlayers?: LeaderboardEntry[];
  dailySpinAvailable: boolean;
  onNavigate: (view: NavView) => void;
  onStartQuiz: (mode: QuizMode, categorySlug?: string | null) => void;
}

const FEATURED_REELS: Array<{
  mode: QuizMode;
  eyebrow: string;
  title: string;
  subtitle: string;
  image: string;
}> = [
  {
    mode: 'poster',
    eyebrow: 'Visual Thriller · 25–35 XP',
    title: 'Poster Mystery',
    subtitle: 'Read neo-noir lighting, silhouettes, and framing to name the film before the reel runs out.',
    image: '/src/assets/images/mode_poster_mystery_1797964658537.jpg',
  },
  {
    mode: 'mcq',
    eyebrow: 'Core Arena · 18s Clock',
    title: 'Sci-Fi & Directors Cut',
    subtitle: 'Four-choice theatrical trivia across Oscar sweeps, iconic scores, and plot twists.',
    image: '/src/assets/images/cat_scifi_cinema_1797964657902.jpg',
  },
];

const SECONDARY_REELS: Array<{
  mode: QuizMode;
  index: string;
  title: string;
  meta: string;
  desc: string;
  image?: string;
  emojiStrip?: string;
}> = [
  {
    mode: 'dialogue',
    index: '01',
    title: 'Dialogue Booth',
    meta: 'Quotes · 20–30 XP',
    desc: 'Identify unforgettable opening lines and final monologues from the screenplay alone.',
    image: '/src/assets/images/mode_dialogue_booth_1797964660272.jpg',
  },
  {
    mode: 'timeline',
    index: '02',
    title: 'Timeline Reels',
    meta: 'Eras · 20–35 XP',
    desc: 'Place landmark releases in exact chronological order across seven decades of film.',
    image: '/src/assets/images/mode_timeline_reels_1797964658522.jpg',
  },
  {
    mode: 'emoji',
    index: '03',
    title: 'Emoji Puzzle',
    meta: 'Speed · 20–30 XP',
    desc: 'Decode stripped-down four-emoji plot summaries at breakneck pace.',
    emojiStrip: '🚀 🕳️ ⏳ 📚',
  },
];

export const HomeView: React.FC<Props> = ({
  profile,
  categories,
  announcements,
  adSlots,
  topPlayers = [],
  dailySpinAvailable,
  onNavigate,
  onStartQuiz,
}) => {
  const { t } = useTranslation();
  const inlineAd =
    adSlots.find((s) => s.is_enabled && Array.isArray(s.target_pages) && s.target_pages.includes('home')) ||
    adSlots.find((s) => s.placement === 'inline');
  const featuredCategory = categories.find((c) => c.is_featured) || categories[0];

  return (
    <div className="space-y-12 pb-10">
      {/* 1. Full-Bleed Theatrical Widescreen Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#05080F]">
        {/* Background Auditorium Still — Eager & High Priority for Instant LCP */}
        <div className="relative min-h-[420px] sm:min-h-[460px] lg:min-h-[500px]">
          <img
            src="/src/assets/images/hero_cinequiz_arena_1797964659668.jpg"
            alt="Cinema auditorium with warm orange projector beam"
            loading="eager"
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />

          {/* Measured Cinema Vignette Scrim (zero extra network assets) */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#05080F]/95 via-[#05080F]/72 to-[#05080F]/25" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#05080F] via-transparent to-[#05080F]/45" />

          {/* Hero Foreground */}
          <div className="relative z-10 flex min-h-[420px] flex-col justify-between p-7 sm:min-h-[460px] sm:p-10 lg:min-h-[500px] lg:p-14">
            <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-300">
              <span className="text-[#F97316]">Now Showing</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Season 1: Midnight Premiere</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>5 Thriller Modes</span>
            </div>

            <div className="my-8 max-w-2xl">
              <h1 className="font-display text-4xl font-bold leading-[1.04] tracking-tight text-white sm:text-5xl lg:text-6xl">
                {t('hero.title')}
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-300 sm:text-base">
                {t('hero.subtitle')}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  onClick={() => onStartQuiz('mcq', featuredCategory?.slug || null)}
                  className="inline-flex min-h-[50px] items-center gap-2.5 whitespace-nowrap rounded-xl bg-[#F97316] px-7 text-sm font-semibold text-white shadow-lg shadow-[#F97316]/20 transition duration-200 hover:bg-[#EA580C] active:scale-[0.98]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {featuredCategory?.is_featured ? `Play ${featuredCategory.name}` : t('hero.ctaPrimary')}
                </button>
                <button
                  onClick={() => onNavigate('multiplayer')}
                  className="inline-flex min-h-[50px] items-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-[#05080F]/55 px-6 text-sm font-semibold text-white backdrop-blur-sm transition duration-200 hover:border-white/40 hover:bg-white/10"
                >
                  <Swords className="h-4 w-4 text-[#F97316]" />
                  {t('hero.ctaSecondary')}
                </button>
              </div>
            </div>

            {/* Bottom Theatrical Player Bar (Single Clean Hairline Row) */}
            <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-white/10 pt-5 text-sm">
              <div className="flex flex-wrap items-center gap-x-7 gap-y-2 tabular-nums">
                <div>
                  <span className="text-xs text-slate-400">Level </span>
                  <span className="font-mono font-semibold text-white">{profile.level}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-400">Coins </span>
                  <span className="font-mono font-semibold text-[#F97316]">{profile.coins}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Flame className="h-3.5 w-3.5 text-[#F97316]" />
                  <span className="font-mono font-semibold text-white">{profile.streak_days}d</span>
                  <span className="text-xs text-slate-400">streak</span>
                </div>
                <div>
                  <span className="font-mono font-semibold text-white">{profile.xp}</span>
                  <span className="text-xs text-slate-400"> XP</span>
                </div>
              </div>

              <button
                onClick={() => onNavigate('daily')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#F97316] transition hover:text-orange-300"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {dailySpinAvailable ? 'Claim Daily Spin' : 'Daily Challenge Ready'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Double Feature — Asymmetric 7/5 Widescreen Split */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#F97316]">Featured Double Feature</p>
            <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
              Step under the projector
            </h2>
          </div>
          <button
            onClick={() => onNavigate('play')}
            className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-slate-300 transition hover:text-[#F97316] sm:inline-flex"
          >
            All modes
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid items-stretch gap-5 lg:grid-cols-12">
          {FEATURED_REELS.map((reel, idx) => (
            <button
              key={reel.mode}
              onClick={() => onStartQuiz(reel.mode)}
              className={`group relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0B111E] text-left transition duration-200 hover:border-[#F97316]/60 ${
                idx === 0 ? 'lg:col-span-7' : 'lg:col-span-5'
              }`}
            >
              <div className="relative h-72 w-full sm:h-80">
                <img
                  src={reel.image}
                  alt={reel.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#05080F] via-[#05080F]/55 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
                  <p className="text-xs font-medium text-[#F97316]">{reel.eyebrow}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-4">
                    <h3 className="font-display text-2xl font-bold text-white">{reel.title}</h3>
                    <ArrowUpRight className="h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#F97316]" />
                  </div>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-300">
                    {reel.subtitle}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Three-Column Cinema Reel Modes */}
      <section className="grid gap-5 md:grid-cols-3">
        {SECONDARY_REELS.map((reel) => (
          <button
            key={reel.mode}
            onClick={() => onStartQuiz(reel.mode)}
            className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B111E] text-left transition duration-200 hover:border-[#F97316]/50 hover:bg-[#0F172A]"
          >
            <div className="relative h-44 w-full overflow-hidden bg-[#060A13]">
              {reel.image ? (
                <>
                  <img
                    src={reel.image}
                    alt={reel.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B111E] via-transparent to-transparent" />
                </>
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#131D33] to-[#23140B]">
                  <span className="text-4xl tracking-[0.22em]" aria-hidden="true">
                    {reel.emojiStrip}
                  </span>
                </div>
              )}
            </div>
            <div className="flex flex-1 flex-col p-5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono text-[#F97316]">{reel.index}</span>
                <span>{reel.meta}</span>
              </div>
              <h3 className="mt-2 font-display text-lg font-semibold text-white group-hover:text-[#F97316]">
                {reel.title}
              </h3>
              <p className="mt-1.5 flex-1 text-sm leading-relaxed text-slate-400">{reel.desc}</p>
            </div>
          </button>
        ))}
      </section>

      {/* Optional Adsterra Slot (only visible when enabled & permitted for home) */}
      <AdSlotBanner slot={inlineAd} page="home" />

      {/* 4. Championship Showdown Banner */}
      <section className="overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-r from-[#0B111E] via-[#0E1628] to-[#1A1009]">
        <div className="grid items-stretch md:grid-cols-12">
          <div className="flex flex-col justify-center p-8 sm:p-10 md:col-span-8">
            <p className="flex items-center gap-1.5 text-xs font-medium text-[#F97316]">
              <Trophy className="h-3.5 w-3.5" />
              Seasonal Showdown
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">
              Compete for the Season 1 Midnight Premiere cup
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300">
              Join scheduled genre tournaments or invite friends directly into live 1v1 duels powered by real-time
              presence rooms. Every round earns XP, coins, and leaderboard rank.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                onClick={() => onNavigate('tournaments')}
                className="inline-flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#F97316] px-6 text-sm font-semibold text-white transition hover:bg-[#EA580C]"
              >
                View Tournaments
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => onNavigate('leaderboard')}
                className="inline-flex min-h-[46px] items-center whitespace-nowrap rounded-xl border border-white/15 px-6 text-sm font-semibold text-white transition hover:bg-white/[0.07]"
              >
                Leaderboard
              </button>
            </div>
          </div>

          <div className="relative min-h-[220px] md:col-span-4">
            <img
              src="/src/assets/images/mode_tournament_trophy_1797964658926.jpg"
              alt="Sculpted obsidian and orange cinema lens trophy"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B111E] via-transparent to-transparent md:bg-gradient-to-r md:from-[#0E1628]" />
          </div>
        </div>
      </section>

      {/* 5. Top 20 Players Dashboard (Usernames only — emails stay private) */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#F97316]">Live Arena Standings</p>
            <h2 className="mt-1 font-display text-2xl font-bold text-white">Top 20 Players</h2>
          </div>
          <button
            onClick={() => onNavigate('leaderboard')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#F97316] hover:text-orange-300"
          >
            Full rankings
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B111E]">
          {topPlayers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No ranked players yet — play a quiz round to claim #1.
            </div>
          ) : (
            <div className="grid divide-y divide-white/[0.06] md:grid-cols-2 md:divide-y-0">
              {topPlayers.slice(0, 20).map((player) => (
                <div
                  key={player.id}
                  className="flex items-center justify-between gap-3 border-white/[0.06] px-5 py-3.5 md:border-b md:odd:border-r"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-7 shrink-0 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                      #{player.rank}
                    </span>
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: player.avatar_color }}
                    >
                      {player.username.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">@{player.username}</p>
                      <p className="text-[11px] text-slate-500">Lv {player.level}</p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-[#F97316] tabular-nums">
                    {player.score} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6. Genre Shelf & Announcements */}
      <section className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <h2 className="font-display text-xl font-bold text-white">Explore by genre</h2>
          <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-[#0B111E]">
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => onStartQuiz('mcq', cat.slug)}
                className="group flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium text-white group-hover:text-[#F97316]">
                    <span>{cat.name}</span>
                    {cat.is_featured && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#F97316]">
                        Top Pick
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{cat.description}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {cat.question_count ?? 0} Qs
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-600 transition group-hover:translate-x-0.5 group-hover:text-[#F97316]" />
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <h2 className="font-display text-xl font-bold text-white">Box office notes</h2>
          <div className="space-y-3">
            {announcements.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#0B111E] p-6 text-sm text-slate-400">
                No announcements yet.
              </div>
            ) : (
              announcements.slice(0, 4).map((ann) => (
                <div key={ann.id} className="rounded-2xl border border-white/[0.08] bg-[#0B111E] p-5">
                  <p className="text-xs font-medium text-[#F97316]">
                    {ann.kind.charAt(0).toUpperCase() + ann.kind.slice(1)}
                    {ann.featured_username ? ` · ${ann.featured_username}` : ''}
                  </p>
                  <h3 className="mt-1 font-display text-base font-semibold text-white">{ann.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{ann.body}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
