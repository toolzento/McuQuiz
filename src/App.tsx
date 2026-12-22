import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  Clapperboard,
  Film,
  Home,
  PlusCircle,
  Shield,
  Swords,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './lib/i18n.ts';
import { supabase } from './lib/supabase.ts';
import { apiFetch } from './lib/api.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { HomeView } from './views/HomeView.tsx';

// Lazy-load secondary views so the public home page bundle stays ultra-light and fast
const QuizView = lazy(() => import('./views/QuizView.tsx').then((m) => ({ default: m.QuizView })));
const DailyView = lazy(() => import('./views/DailyView.tsx').then((m) => ({ default: m.DailyView })));
const LeaderboardView = lazy(() => import('./views/LeaderboardView.tsx').then((m) => ({ default: m.LeaderboardView })));
const MultiplayerView = lazy(() => import('./views/MultiplayerView.tsx').then((m) => ({ default: m.MultiplayerView })));
const TournamentsView = lazy(() => import('./views/TournamentsView.tsx').then((m) => ({ default: m.TournamentsView })));
const SocialView = lazy(() => import('./views/SocialView.tsx').then((m) => ({ default: m.SocialView })));
const SubmitQuizView = lazy(() => import('./views/SubmitQuizView.tsx').then((m) => ({ default: m.SubmitQuizView })));
const ProfileView = lazy(() => import('./views/ProfileView.tsx').then((m) => ({ default: m.ProfileView })));
const AdminView = lazy(() => import('./views/AdminView.tsx').then((m) => ({ default: m.AdminView })));
import type {
  AdSettings,
  AdsterraSlot,
  Announcement,
  AppBranding,
  BadgeDef,
  Category,
  HealthStatus,
  LeaderboardEntry,
  NavView,
  QuizMode,
  Tournament,
  UserProfile,
} from './lib/types.ts';

const DEFAULT_PROFILE: UserProfile = {
  id: 'local',
  username: 'player',
  display_name: 'Player',
  avatar_color: '#F97316',
  bio: '',
  preferred_language: 'en',
  role: 'user',
  xp: 0,
  coins: 120,
  level: 1,
  streak_days: 1,
  total_correct: 0,
  total_answered: 0,
  quizzes_completed: 0,
  referral_code: 'cinequiz',
  badges: [],
};

const OWNER_ADMIN_EMAIL = 'sahil.hussain.div@gmail.com';

export default function App() {
  const { t } = useTranslation();
  const [view, setView] = useState<NavView>('home');
  const [branding, setBranding] = useState<AppBranding>({
    appName: 'CineQuiz',
    tagline: 'Competitive Movie Trivia Arena',
    accentColor: '#F97316',
    defaultLanguage: 'en',
  });
  const [categories, setCategories] = useState<Category[]>([]);
  const [badges, setBadges] = useState<BadgeDef[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [adSlots, setAdSlots] = useState<AdsterraSlot[]>([]);
  const [adSettings, setAdSettings] = useState<AdSettings>({ spin_direct_link_url: '' });
  const [topPlayers, setTopPlayers] = useState<LeaderboardEntry[]>([]);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [dailySpinAvailable, setDailySpinAvailable] = useState(true);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [quizMode, setQuizMode] = useState<QuizMode>('mcq');
  const [quizCategory, setQuizCategory] = useState<string | null>(null);
  const [autoDaily, setAutoDaily] = useState(false);
  const [initialRoomCode, setInitialRoomCode] = useState('');

  const loadBootstrap = useCallback(async () => {
    try {
      const [boot, healthRes] = await Promise.all([
        apiFetch<{
          branding: AppBranding;
          adSettings?: AdSettings;
          categories: Category[];
          badges: BadgeDef[];
          announcements: Announcement[];
          adSlots: AdsterraSlot[];
          tournaments: Tournament[];
          topPlayers?: LeaderboardEntry[];
          profile: UserProfile;
          dailySpinAvailable: boolean;
        }>('/api/public/bootstrap'),
        apiFetch<HealthStatus>('/api/health').catch(() => null),
      ]);
      setBranding(boot.branding);
      if (boot.adSettings) setAdSettings(boot.adSettings);
      if (Array.isArray(boot.topPlayers)) setTopPlayers(boot.topPlayers);
      setCategories(boot.categories);
      setBadges(boot.badges);
      setAnnouncements(boot.announcements);
      setAdSlots(boot.adSlots);
      setTournaments(boot.tournaments);
      setProfile(boot.profile);
      setDailySpinAvailable(boot.dailySpinAvailable);
      if (healthRes) setHealth(healthRes);
    } catch (err) {
      console.error('Bootstrap error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deep link for 1v1 room invites
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room) {
      setInitialRoomCode(room.toUpperCase());
      setView('multiplayer');
    }

    supabase.auth.getSession().then(({ data }) => {
      setAuthEmail(data.session?.user?.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthEmail(session?.user?.email ?? null);
      loadBootstrap();
    });

    loadBootstrap();
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [loadBootstrap]);

  const handleStartQuiz = (mode: QuizMode, cat: string | null = null) => {
    setQuizMode(mode);
    setQuizCategory(cat);
    setAutoDaily(false);
    setView('play');
  };

  const handlePlayDaily = () => {
    setQuizMode('mcq');
    setQuizCategory(null);
    setAutoDaily(true);
    setView('play');
  };

  const updateProfilePartial = (updates: Partial<UserProfile>) => {
    setProfile((prev) => ({ ...prev, ...updates }));
  };

  const isAdmin =
    Boolean(authEmail) && authEmail!.trim().toLowerCase() === OWNER_ADMIN_EMAIL;

  useEffect(() => {
    if (!loading && !isAdmin && view === 'admin') {
      setView('home');
    }
  }, [loading, isAdmin, view]);

  const navItems: Array<{ id: NavView; label: string; icon: typeof Home }> = [
    { id: 'home', label: t('nav.home'), icon: Home },
    { id: 'play', label: t('nav.play'), icon: Clapperboard },
    { id: 'daily', label: t('nav.daily'), icon: CalendarDays },
    { id: 'multiplayer', label: t('nav.multiplayer'), icon: Swords },
    { id: 'leaderboard', label: t('nav.leaderboard'), icon: Trophy },
    { id: 'tournaments', label: t('nav.tournaments'), icon: Film },
    { id: 'social', label: t('nav.social'), icon: Users },
    { id: 'submit', label: t('nav.submit'), icon: PlusCircle },
    { id: 'profile', label: t('nav.profile'), icon: User },
    ...(isAdmin ? [{ id: 'admin' as NavView, label: t('nav.admin'), icon: Shield }] : []),
  ];

  const mobileTabs: Array<{ id: NavView; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Arena', icon: Home },
    { id: 'play', label: 'Play', icon: Clapperboard },
    { id: 'multiplayer', label: '1v1', icon: Swords },
    { id: 'leaderboard', label: 'Ranks', icon: Trophy },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen bg-[#060A13] text-[#F8FAFC]">
        {/* Desktop Sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-white/[0.07] bg-[#080E1B] lg:flex">
          <div className="flex h-16 items-center px-6">
            <button
              onClick={() => setView('home')}
              className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap"
            >
              {branding.appName}
              <span className="text-[#F97316]">.</span>
            </button>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-xl px-3.5 text-sm font-medium transition ${
                    active
                      ? 'bg-[#F97316]/12 text-[#F97316]'
                      : 'text-slate-400 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-3 border-t border-white/[0.07] p-4">
            <PWAInstallButton />
            <button
              onClick={() => setView('profile')}
              className="flex w-full items-center justify-between rounded-xl bg-[#0C1322] px-3 py-2.5 text-left text-xs transition hover:bg-[#111B2E]"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-white">{profile.display_name}</p>
                <p className="text-slate-400 tabular-nums">
                  Lv {profile.level} · {profile.coins} coins
                </p>
              </div>
              <span
                className="h-7 w-7 shrink-0 rounded-full"
                style={{ backgroundColor: profile.avatar_color }}
              />
            </button>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex min-h-screen flex-1 flex-col lg:pl-60">
          {/* Compact Mobile Header (aggregate with bottom nav stays under 15% cap) */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#060A13]/95 px-4 backdrop-blur-md lg:hidden">
            <button
              onClick={() => setView('home')}
              className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              {branding.appName}
              <span className="text-[#F97316]">.</span>
            </button>
            <div className="flex items-center gap-3 text-xs font-mono text-slate-300 tabular-nums">
              <span>{profile.coins}c</span>
              {isAdmin && (
                <button
                  onClick={() => setView('admin')}
                  className="whitespace-nowrap rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-sans font-medium text-slate-300"
                >
                  Admin
                </button>
              )}
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-10 lg:py-8 lg:pb-10">
            {loading ? (
              <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-400">
                Loading {branding.appName}...
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-400">
                    Loading...
                  </div>
                }
              >
                {view === 'home' && (
                  <HomeView
                    profile={profile}
                    categories={categories}
                    announcements={announcements}
                    adSlots={adSlots}
                    topPlayers={topPlayers}
                    dailySpinAvailable={dailySpinAvailable}
                    onNavigate={setView}
                    onStartQuiz={handleStartQuiz}
                  />
                )}
                {view === 'play' && (
                  <QuizView
                    categories={categories}
                    profile={profile}
                    appName={branding.appName}
                    adSlots={adSlots}
                    initialMode={quizMode}
                    initialCategory={quizCategory}
                    autoStartDaily={autoDaily}
                    onProfileUpdate={updateProfilePartial}
                    onClearDaily={() => setAutoDaily(false)}
                  />
                )}
                {view === 'daily' && (
                  <DailyView
                    spinAvailable={dailySpinAvailable}
                    adSettings={adSettings}
                    adSlots={adSlots}
                    onSpinClaimed={(updates) => {
                      updateProfilePartial(updates);
                      setDailySpinAvailable(false);
                    }}
                    onPlayDaily={handlePlayDaily}
                  />
                )}
                {view === 'leaderboard' && (
                  <LeaderboardView adSlots={adSlots} onStartQuiz={() => handleStartQuiz('mcq')} />
                )}
                {view === 'multiplayer' && (
                  <MultiplayerView profile={profile} initialRoomCode={initialRoomCode} />
                )}
                {view === 'tournaments' && (
                  <TournamentsView
                    tournaments={tournaments}
                    profile={profile}
                    onUpdateTournament={(id, count, coins) => {
                      setTournaments((prev) =>
                        prev.map((t) => (t.id === id ? { ...t, participant_count: count, joined: true } : t)),
                      );
                      updateProfilePartial({ coins });
                    }}
                  />
                )}
                {view === 'social' && (
                  <SocialView profile={profile} announcements={announcements} onNavigate={setView} />
                )}
                {view === 'submit' && <SubmitQuizView categories={categories} />}
                {view === 'profile' && (
                  <ProfileView
                    profile={profile}
                    badges={badges}
                    authEmail={authEmail}
                    isAdmin={isAdmin}
                    onOpenAdmin={() => setView('admin')}
                    onProfileChange={setProfile}
                    onAuthRefresh={loadBootstrap}
                  />
                )}
                {view === 'admin' && isAdmin && (
                  <AdminView
                    profile={{ ...profile, email: authEmail || profile.email, role: 'admin' }}
                    health={health}
                    isAdmin={isAdmin}
                    onGoProfile={() => setView('profile')}
                    onDataChanged={loadBootstrap}
                  />
                )}
              </Suspense>
            )}
          </main>
        </div>

        {/* Mobile Bottom Tab Bar */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 items-center border-t border-white/[0.08] bg-[#060A13]/95 backdrop-blur-md lg:hidden">
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#F97316]' : 'text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <OfflineIndicator />
      </div>
    </ErrorBoundary>
  );
}
