import React, { useState } from 'react';
import { Award, Bell, LogOut, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase.ts';
import { apiFetch } from '../lib/api.ts';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import type { BadgeDef, UserProfile } from '../lib/types.ts';

interface Props {
  profile: UserProfile;
  badges: BadgeDef[];
  authEmail: string | null;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  onProfileChange: (profile: UserProfile) => void;
  onAuthRefresh: () => void;
}

const AVATAR_COLORS = ['#F97316', '#0EA5E9', '#10B981', '#E11D48', '#8B5CF6', '#F59E0B'];

export const ProfileView: React.FC<Props> = ({
  profile,
  badges,
  authEmail,
  isAdmin = false,
  onOpenAdmin,
  onProfileChange,
  onAuthRefresh,
}) => {
  const { i18n } = useTranslation();
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [signupUsername, setSignupUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [username, setUsername] = useState(profile.username);
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [avatarColor, setAvatarColor] = useState(profile.avatar_color);
  const [lang, setLang] = useState(i18n.language || 'en');
  const [saveMsg, setSaveMsg] = useState('');
  const [notifStatus, setNotifStatus] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setAuthMsg('');
    try {
      if (authMode === 'signup') {
        const cleanUser = signupUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (cleanUser.length < 3 || cleanUser.length > 20) {
          throw new Error('Username must be 3–20 lowercase letters, numbers, or underscores.');
        }
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username: cleanUser, display_name: cleanUser } },
        });
        if (error) throw error;
        setAuthMsg('Account created! Check your inbox if email verification is enabled, or sign in now.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setAuthMsg('Signed in with Supabase Auth.');
      }
      onAuthRefresh();
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setAuthMsg('Signed out.');
    onAuthRefresh();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg('');
    try {
      const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const res = await apiFetch<{ profile: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          username: cleanUser.length >= 3 ? cleanUser : undefined,
          display_name: displayName,
          bio,
          avatar_color: avatarColor,
          preferred_language: lang,
        }),
      });
      i18n.changeLanguage(lang);
      window.localStorage.setItem('cinequiz_lang', lang);
      setUsername(res.profile.username);
      onProfileChange(res.profile);
      setSaveMsg('Profile saved.');
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : 'Failed to save.');
    }
  };

  const enablePush = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
  };

  const nextLevelXp = Math.pow(profile.level, 2) * 100;
  const pct = Math.min(100, Math.round((profile.xp / Math.max(100, nextLevelXp)) * 100));

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-8">
      {/* Header summary */}
      <section className="flex flex-col gap-6 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-5">
          <div
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl font-display text-2xl font-bold text-white"
            style={{ backgroundColor: profile.avatar_color }}
          >
            {profile.display_name.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <p className="text-xs font-medium text-[#F97316]">
              Level {profile.level} · {profile.role.toUpperCase()}
            </p>
            <h1 className="font-display text-2xl font-bold text-white">{profile.display_name}</h1>
            <p className="text-xs text-slate-400">
              {authEmail ? authEmail : 'Playing as guest — sign in below to sync your account'}
            </p>
          </div>
        </div>
        <div className="w-full max-w-xs space-y-2">
          <div className="flex justify-between text-xs text-slate-400 tabular-nums">
            <span>{profile.xp} XP</span>
            <span>Next level: {nextLevelXp} XP</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-[#F97316]" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Supabase Auth */}
        <section className="rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
          <h2 className="font-display text-xl font-semibold text-white">Supabase Account</h2>
          {authEmail ? (
            <div className="mt-4 space-y-4">
              <p className="text-sm text-slate-300">
                Signed in as <strong className="text-white">{authEmail}</strong>.
              </p>
              <button
                onClick={handleSignOut}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 px-5 text-sm font-medium text-white hover:bg-white/[0.06]"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>

              {isAdmin && (
                <div className="space-y-3 border-t border-white/[0.08] pt-4">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#F97316]">
                    <ShieldCheck className="h-4 w-4" />
                    Admin Access Active
                  </p>
                  <p className="text-xs text-slate-400">
                    Owner administrator privileges are enabled for this account.
                  </p>
                  {onOpenAdmin && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="min-h-[42px] rounded-xl bg-[#F97316] px-5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                    >
                      Open Admin Panel
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleAuth} className="mt-4 space-y-4">
              <div className="flex gap-1 rounded-xl bg-[#060A13] p-1">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`flex-1 rounded-lg py-2 text-xs font-medium ${
                    authMode === 'signin' ? 'bg-[#F97316] text-white' : 'text-slate-400'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`flex-1 rounded-lg py-2 text-xs font-medium ${
                    authMode === 'signup' ? 'bg-[#F97316] text-white' : 'text-slate-400'
                  }`}
                >
                  Create Account
                </button>
              </div>
              {authMode === 'signup' && (
                <input
                  required
                  minLength={3}
                  maxLength={20}
                  type="text"
                  value={signupUsername}
                  onChange={(e) => setSignupUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  placeholder="Choose public username (e.g. cine_master)"
                  className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
                />
              )}
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address (private — never shown publicly)"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              <input
                required
                minLength={6}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-sm text-white"
              />
              {authMsg && <p className="text-xs text-emerald-400">{authMsg}</p>}
              {authErr && <p className="text-xs text-red-400">{authErr}</p>}
              <button
                type="submit"
                className="min-h-[46px] w-full rounded-xl bg-[#F97316] text-sm font-semibold text-white hover:bg-[#EA580C]"
              >
                {authMode === 'signin' ? 'Sign In with Supabase' : 'Create Supabase Account'}
              </button>
            </form>
          )}
        </section>

        {/* Preferences */}
        <form onSubmit={handleSaveProfile} className="space-y-4 rounded-3xl border border-white/[0.08] bg-[#0C1322] p-7">
          <h2 className="font-display text-xl font-semibold text-white">Profile &amp; Preferences</h2>
          <label className="block space-y-1.5 text-sm">
            <span className="text-slate-400">Public Username (shown on Top 20)</span>
            <input
              required
              minLength={3}
              maxLength={20}
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
              placeholder="your_username"
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 font-mono text-white"
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-slate-400">Display name</span>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-slate-400">Bio</span>
            <input
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Favorite genre or director"
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-slate-400">Language</span>
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#060A13] px-3 text-white"
            >
              <option value="en">English</option>
              <option value="es">Español</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="fr">Français</option>
            </select>
          </label>
          <div className="space-y-2">
            <span className="text-sm text-slate-400">Avatar accent</span>
            <div className="flex gap-2.5">
              {AVATAR_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setAvatarColor(color)}
                  className={`h-8 w-8 rounded-full border-2 ${
                    avatarColor === color ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                  aria-label={`Color ${color}`}
                />
              ))}
            </div>
          </div>
          {saveMsg && <p className="text-xs text-emerald-400">{saveMsg}</p>}
          <button
            type="submit"
            className="min-h-[44px] w-full rounded-xl bg-white/[0.08] text-sm font-semibold text-white hover:bg-white/[0.14]"
          >
            Save Preferences
          </button>

          <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              onClick={enablePush}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 px-4 text-xs font-medium text-slate-200 hover:bg-white/[0.06]"
            >
              <Bell className="h-3.5 w-3.5 text-[#F97316]" />
              Push alerts: {notifStatus}
            </button>
            <div className="min-w-[140px]">
              <PWAInstallButton compact />
            </div>
          </div>
        </form>
      </div>

      {/* Badges */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-white">Badges</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map((b) => {
            const unlocked = profile.badges.includes(b.slug);
            return (
              <div
                key={b.slug}
                className={`rounded-2xl border p-5 ${
                  unlocked
                    ? 'border-[#F97316]/50 bg-[#F97316]/10'
                    : 'border-white/[0.07] bg-[#0C1322] opacity-70'
                }`}
              >
                <p className="flex items-center justify-between text-xs font-medium">
                  <span className={unlocked ? 'text-[#F97316]' : 'text-slate-500'}>
                    {unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">+{b.xp_bonus} XP</span>
                </p>
                <h3 className="mt-2 flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Award className={`h-4 w-4 ${unlocked ? 'text-[#F97316]' : 'text-slate-600'}`} />
                  {b.name}
                </h3>
                <p className="mt-1 text-xs text-slate-400">{b.description}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
