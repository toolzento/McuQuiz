import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import {
  SEED_ADSTERRA_SLOTS,
  SEED_ANNOUNCEMENTS,
  SEED_BADGES,
  SEED_CATEGORIES,
  SEED_MOVIES,
  SEED_QUESTIONS,
  SEED_TOURNAMENTS,
} from './server/catalog.ts';
import {
  adSettingsSchema,
  adSlotUpdateSchema,
  adminClaimSchema,
  announcementSchema,
  answerQuizSchema,
  brandingSchema,
  bulkImportSchema,
  categorySchema,
  finishQuizSchema,
  lifelineSchema,
  movieSchema,
  profileUpdateSchema,
  questionInputSchema,
  startQuizSchema,
  submissionReviewSchema,
} from './src/lib/validation.ts';
import type {
  AdSettings,
  AdminQuestion,
  AdminUserRow,
  AdsterraSlot,
  Announcement,
  AppBranding,
  AppRole,
  AuditLog,
  Category,
  ImportBatch,
  LeaderboardEntry,
  Movie,
  PublicQuestion,
  QuizMode,
  Tournament,
  UserProfile,
  UserSubmission,
} from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://sybpzdpttngurmrybdia.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_iZRm9KdiLC3ujmnvrLosNQ_dXpkQOml';
const ADMIN_BOOTSTRAP_EMAIL = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'sahil.hussain.div@gmail.com').trim().toLowerCase();
const ADMIN_BOOTSTRAP_PASSCODE = process.env.ADMIN_BOOTSTRAP_PASSCODE || '';

const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Per-request RLS-scoped Supabase client — ZERO service_role key required */
function createUserSupabaseClient(accessToken: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

// Fallback store ONLY used when supabase/setup_all.sql hasn't been executed yet in Supabase SQL Editor.
// Once tables exist, ALL routes read & write directly to Supabase PostgreSQL using user JWT + RLS!
let categories: Category[] = structuredClone(SEED_CATEGORIES);
let movies: Movie[] = structuredClone(SEED_MOVIES);
let questions: AdminQuestion[] = structuredClone(SEED_QUESTIONS);
let adSlots: AdsterraSlot[] = structuredClone(SEED_ADSTERRA_SLOTS);
let announcements: Announcement[] = structuredClone(SEED_ANNOUNCEMENTS);
let tournaments: Tournament[] = structuredClone(SEED_TOURNAMENTS);
let submissions: UserSubmission[] = [];
let auditLogs: AuditLog[] = [];
let importBatches: ImportBatch[] = [];
let adSettings: AdSettings = { spin_direct_link_url: '' };
let branding: AppBranding = {
  appName: process.env.VITE_APP_NAME || 'CineQuiz',
  tagline: process.env.VITE_APP_TAGLINE || 'Competitive Movie Trivia Arena',
  accentColor: '#F97316',
  defaultLanguage: 'en',
};

interface ActiveSession {
  id: string;
  userId: string;
  mode: QuizMode;
  categorySlug: string | null;
  questionIds: string[];
  answers: Record<string, { selectedIndex: number; isCorrect: boolean; responseMs: number; pointsAwarded: number; xpAwarded: number; coinsAwarded: number }>;
  lifelinesUsed: Record<string, string[]>;
  startedAt: string;
  completedAt: string | null;
  isDaily?: boolean;
}

const sessions = new Map<string, ActiveSession>();
const completedIdempotency = new Map<string, unknown>();
const profiles = new Map<string, UserProfile>();
const userRoles = new Map<string, AppRole>();
const spinDates = new Map<string, string>();
const xpLedger: Array<{ userId: string; xp: number; coins: number; source: string; createdAt: number }> = [];
const tournamentEntries = new Map<string, Set<string>>();
let adminClaimed = false;
let dbStatusCache = { checkedAt: 0, reachable: false, migrationsApplied: false };

function toPublicQuestion(q: AdminQuestion): PublicQuestion {
  return {
    id: q.id,
    category_slug: q.category_slug,
    mode: q.mode,
    difficulty: q.difficulty,
    language: q.language,
    prompt: q.prompt,
    media_clue: q.media_clue ?? null,
    options: q.options,
    xp_reward: q.xp_reward,
    coin_reward: q.coin_reward,
    time_limit_sec: q.time_limit_sec,
  };
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(passcode: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function recordAudit(actorEmail: string, action: string, targetType: string, targetId?: string, details: Record<string, unknown> = {}) {
  auditLogs.unshift({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    actor_email: actorEmail,
    action,
    target_type: targetType,
    target_id: targetId ?? null,
    details,
    created_at: new Date().toISOString(),
  });
  if (auditLogs.length > 200) auditLogs.pop();
}

function calcLevel(xp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1);
}

function isOwnerAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_BOOTSTRAP_EMAIL);
}

function getOrCreateProfile(id: string, email?: string, displayName?: string): UserProfile {
  const role: AppRole = isOwnerAdminEmail(email) ? 'admin' : 'user';
  let profile = profiles.get(id);
  if (!profile) {
    const base = (displayName || email?.split('@')[0] || 'Player').replace(/[^a-zA-Z0-9_ ]/g, '').trim() || 'Player';
    profile = {
      id,
      email,
      username: `${base.toLowerCase().replace(/\s+/g, '_').slice(0, 14)}_${id.slice(0, 4)}`,
      display_name: base.slice(0, 28),
      avatar_color: '#F97316',
      bio: '',
      preferred_language: branding.defaultLanguage,
      role,
      xp: 0,
      coins: 120,
      level: 1,
      streak_days: 1,
      total_correct: 0,
      total_answered: 0,
      quizzes_completed: 0,
      referral_code: crypto.randomBytes(4).toString('hex'),
      badges: [],
    };
    profiles.set(id, profile);
    userRoles.set(id, role);
  } else {
    profile.role = role;
    if (email) profile.email = email;
    userRoles.set(id, role);
  }
  return profile;
}

function unlockEligibleBadges(profile: UserProfile): string[] {
  const unlocked: string[] = [];
  for (const badge of SEED_BADGES) {
    if (profile.badges.includes(badge.slug)) continue;
    let qualifies = false;
    if (badge.requirement_type === 'quizzes_completed' && profile.quizzes_completed >= badge.requirement_value) qualifies = true;
    if (badge.requirement_type === 'total_correct' && profile.total_correct >= badge.requirement_value) qualifies = true;
    if (badge.requirement_type === 'streak_days' && profile.streak_days >= badge.requirement_value) qualifies = true;
    if (badge.requirement_type === 'level' && profile.level >= badge.requirement_value) qualifies = true;
    if (qualifies) {
      profile.badges.push(badge.slug);
      profile.xp += badge.xp_bonus;
      profile.level = calcLevel(profile.xp);
      unlocked.push(badge.slug);
    }
  }
  return unlocked;
}

async function checkSupabaseStatus(force = false) {
  if (!force && Date.now() - dbStatusCache.checkedAt < 15_000) return dbStatusCache;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/categories?select=id&limit=1`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
      signal: AbortSignal.timeout(3500),
    });
    const migrationsApplied = res.ok;
    dbStatusCache = { checkedAt: Date.now(), reachable: true, migrationsApplied };
  } catch {
    dbStatusCache = { checkedAt: Date.now(), reachable: false, migrationsApplied: false };
  }
  return dbStatusCache;
}

interface AuthedUser {
  id: string;
  email: string;
  role: AppRole;
  token: string;
  client: SupabaseClient;
}

async function resolveAuth(req: Request): Promise<AuthedUser | null> {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) {
      try {
        const { data, error } = await supabaseAnon.auth.getUser(token);
        if (!error && data.user) {
          const email = data.user.email || '';
          const client = createUserSupabaseClient(token);
          const role: AppRole = isOwnerAdminEmail(email) ? 'admin' : 'user';
          userRoles.set(data.user.id, role);
          getOrCreateProfile(data.user.id, email, data.user.user_metadata?.display_name);
          return { id: data.user.id, email, role, token, client };
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function resolveActorOrGuest(req: Request, user: AuthedUser | null): { id: string; email: string; isGuest: boolean } {
  if (user) return { id: user.id, email: user.email, isGuest: false };
  const guestHeader = String(req.headers['x-guest-id'] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const id = guestHeader.length >= 6 ? `guest_${guestHeader}` : 'guest_local';
  getOrCreateProfile(id, 'guest@local', 'Guest Player');
  return { id, email: 'guest@local', isGuest: true };
}

function requireAdmin(req: Request, res: Response, user: AuthedUser | null): user is AuthedUser {
  if (!user) {
    res.status(401).json({ error: 'Sign in with a verified account to access admin controls.' });
    return false;
  }
  if (user.role !== 'admin' || !isOwnerAdminEmail(user.email)) {
    res.status(403).json({ error: 'Admin access is restricted to the designated owner account.' });
    return false;
  }
  return true;
}

async function fetchLiveProfile(user: AuthedUser): Promise<UserProfile> {
  const { data: row } = await user.client.from('profiles').select('*').eq('id', user.id).maybeSingle();
  const { data: badgeRows } = await user.client
    .from('user_badges')
    .select('badges(slug)')
    .eq('user_id', user.id);

  const badgeSlugs: string[] = [];
  if (Array.isArray(badgeRows)) {
    for (const r of badgeRows as Array<{ badges?: { slug?: string } | { slug?: string }[] | null }>) {
      if (Array.isArray(r.badges)) {
        for (const b of r.badges) if (b?.slug) badgeSlugs.push(b.slug);
      } else if (r.badges?.slug) {
        badgeSlugs.push(r.badges.slug);
      }
    }
  }

  if (!row) return getOrCreateProfile(user.id, user.email);
  return {
    id: row.id,
    email: user.email,
    username: row.username,
    display_name: row.display_name,
    avatar_color: row.avatar_color || '#F97316',
    bio: row.bio || '',
    preferred_language: row.preferred_language || 'en',
    role: user.role,
    xp: row.xp ?? 0,
    coins: row.coins ?? 0,
    level: row.level ?? 1,
    streak_days: row.streak_days ?? 0,
    total_correct: row.total_correct ?? 0,
    total_answered: row.total_answered ?? 0,
    quizzes_completed: row.quizzes_completed ?? 0,
    referral_code: row.referral_code || user.id.slice(0, 8),
    badges: badgeSlugs,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(String(origin)).host;
          if (originHost !== String(host)) {
            return res.status(403).json({ error: 'Cross-origin mutation blocked.' });
          }
        } catch {
          return res.status(403).json({ error: 'Invalid origin header.' });
        }
      }
    }
    next();
  });

  const apiLimiter = rateLimit({ windowMs: 60_000, max: 180, standardHeaders: true, legacyHeaders: false });
  const strictLimiter = rateLimit({ windowMs: 60_000, max: 40, standardHeaders: true, legacyHeaders: false });
  app.use('/api', apiLimiter);

  // Health & Live Supabase Detection
  app.get('/api/health', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    const status = await checkSupabaseStatus(force);
    let qCount = questions.filter((q) => q.is_published).length;
    let cCount = categories.length;
    let claimed = adminClaimed || Boolean(ADMIN_BOOTSTRAP_PASSCODE) || Boolean(ADMIN_BOOTSTRAP_EMAIL);

    if (status.migrationsApplied) {
      const [qRes, cRes, admRes] = await Promise.all([
        supabaseAnon.from('questions').select('id', { count: 'exact', head: true }).eq('is_published', true),
        supabaseAnon.from('categories').select('id', { count: 'exact', head: true }),
        supabaseAnon.rpc('has_any_admin'),
      ]);
      if (typeof qRes.count === 'number') qCount = qRes.count;
      if (typeof cRes.count === 'number') cCount = cRes.count;
      if (typeof admRes.data === 'boolean') claimed = admRes.data;
    }

    res.json({
      ok: true,
      supabaseUrl: SUPABASE_URL,
      supabaseReachable: status.reachable,
      migrationsApplied: status.migrationsApplied,
      authMode: 'publishable_rls',
      adminClaimed: claimed,
      questionCount: qCount,
      categoryCount: cCount,
    });
  });

  // Public Bootstrap (reads directly from Supabase PostgreSQL once setup_all.sql is run!)
  app.get('/api/public/bootstrap', async (req: Request, res: Response) => {
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);
    const actor = resolveActorOrGuest(req, user);

    if (status.migrationsApplied) {
      const db = user ? user.client : supabaseAnon;
      const [catRes, qRes, badgeRes, annRes, adRes, trnRes, entryRes, setRes, adSetRes, topRes] = await Promise.all([
        db.from('categories').select('*').order('sort_order', { ascending: true }),
        db.from('questions').select('category_id').eq('is_published', true),
        db.from('badges').select('*'),
        db.from('announcements').select('*').eq('is_active', true).order('created_at', { ascending: false }),
        db.from('adsterra_slots').select('*').eq('is_enabled', true),
        db.from('tournaments').select('*').order('starts_at', { ascending: true }),
        db.from('tournament_entries').select('tournament_id, user_id'),
        db.from('app_settings').select('value').eq('key', 'branding').maybeSingle(),
        db.from('app_settings').select('value').eq('key', 'ads').maybeSingle(),
        db.from('leaderboard_all_time').select('*').limit(20),
      ]);

      const countByCatId = new Map<string, number>();
      if (Array.isArray(qRes.data)) {
        for (const r of qRes.data as Array<{ category_id: string | null }>) {
          if (r.category_id) countByCatId.set(r.category_id, (countByCatId.get(r.category_id) || 0) + 1);
        }
      }

      const entryCounts = new Map<string, number>();
      const joinedSet = new Set<string>();
      if (Array.isArray(entryRes.data)) {
        for (const e of entryRes.data as Array<{ tournament_id: string; user_id: string }>) {
          entryCounts.set(e.tournament_id, (entryCounts.get(e.tournament_id) || 0) + 1);
          if (user && e.user_id === user.id) joinedSet.add(e.tournament_id);
        }
      }

      const liveProfile = user ? await fetchLiveProfile(user) : getOrCreateProfile(actor.id, actor.email);
      let spinAvailable = true;
      if (user) {
        const today = new Date().toISOString().slice(0, 10);
        const { data: spinRow } = await user.client
          .from('daily_spins')
          .select('id')
          .eq('user_id', user.id)
          .eq('spin_date', today)
          .maybeSingle();
        spinAvailable = !spinRow;
      }

      const sortedCats = ((catRes.data || []) as Category[])
        .map((c) => ({
          ...c,
          question_count: countByCatId.get(c.id) || 0,
        }))
        .sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || a.sort_order - b.sort_order);

      const topPlayers: LeaderboardEntry[] = (Array.isArray(topRes.data) ? topRes.data : []).map(
        (row: Record<string, unknown>, idx: number) => ({
          rank: idx + 1,
          id: String(row.id),
          username: String(row.username || 'player'),
          display_name: String(row.display_name || row.username || 'Player'),
          avatar_color: String(row.avatar_color || '#F97316'),
          level: Number(row.level || 1),
          score: Number(row.score || 0),
          streak_days: Number(row.streak_days || 0),
          accuracy: Number(row.accuracy || 0),
        }),
      );

      return res.json({
        branding: (setRes.data?.value as AppBranding | undefined) || branding,
        adSettings: (adSetRes.data?.value as AdSettings | undefined) || adSettings,
        categories: sortedCats,
        badges: badgeRes.data?.length ? badgeRes.data : SEED_BADGES,
        announcements: annRes.data || [],
        adSlots: adRes.data || [],
        tournaments: (trnRes.data || []).map((t: Tournament) => ({
          ...t,
          participant_count: entryCounts.get(t.id) || 0,
          joined: joinedSet.has(t.id),
        })),
        topPlayers,
        profile: liveProfile,
        dailySpinAvailable: spinAvailable,
      });
    }

    const profile = getOrCreateProfile(actor.id, actor.email);
    const catWithCounts = [...categories]
      .map((c) => ({
        ...c,
        question_count: questions.filter((q) => q.is_published && q.category_slug === c.slug).length,
      }))
      .sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || a.sort_order - b.sort_order);

    const topPlayers: LeaderboardEntry[] = Array.from(profiles.values())
      .filter((p) => !p.id.startsWith('guest_'))
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 20)
      .map((p, idx) => ({
        rank: idx + 1,
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_color: p.avatar_color,
        level: p.level,
        score: p.xp,
        streak_days: p.streak_days,
        accuracy: p.total_answered > 0 ? Math.round((p.total_correct / p.total_answered) * 100) : 0,
      }));

    res.json({
      branding,
      adSettings,
      categories: catWithCounts,
      badges: SEED_BADGES,
      announcements: announcements.filter((a) => a.is_active),
      adSlots: adSlots.filter((s) => s.is_enabled),
      tournaments: tournaments.map((t) => ({
        ...t,
        participant_count: tournamentEntries.get(t.id)?.size ?? 0,
        joined: tournamentEntries.get(t.id)?.has(actor.id) ?? false,
      })),
      topPlayers,
      profile,
      dailySpinAvailable: spinDates.get(actor.id) !== new Date().toISOString().slice(0, 10),
    });
  });

  // Profile
  app.get('/api/profile', async (req: Request, res: Response) => {
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);
    if (status.migrationsApplied && user) {
      return res.json({ profile: await fetchLiveProfile(user) });
    }
    const actor = resolveActorOrGuest(req, user);
    res.json({ profile: getOrCreateProfile(actor.id, actor.email) });
  });

  app.patch('/api/profile', strictLimiter, async (req: Request, res: Response) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied && user) {
      if (parsed.data.username) {
        const { error: uErr } = await user.client.rpc('update_my_username', {
          p_username: parsed.data.username,
        });
        if (uErr) return res.status(400).json({ error: uErr.message });
      }
      const { error } = await user.client
        .from('profiles')
        .update({
          display_name: parsed.data.display_name,
          bio: parsed.data.bio,
          avatar_color: parsed.data.avatar_color,
          preferred_language: parsed.data.preferred_language,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ profile: await fetchLiveProfile(user) });
    }

    const actor = resolveActorOrGuest(req, user);
    const profile = getOrCreateProfile(actor.id, actor.email);
    if (parsed.data.username) {
      const taken = Array.from(profiles.values()).some(
        (p) => p.id !== profile.id && p.username.toLowerCase() === parsed.data.username!.toLowerCase(),
      );
      if (taken) return res.status(409).json({ error: 'Username is already taken' });
      profile.username = parsed.data.username;
    }
    profile.display_name = parsed.data.display_name;
    profile.bio = parsed.data.bio;
    profile.avatar_color = parsed.data.avatar_color;
    profile.preferred_language = parsed.data.preferred_language;
    res.json({ profile });
  });

  // Owner-only Admin Verification (uses PostgreSQL RPC when migrations applied)
  app.post('/api/admin/bootstrap', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!user) return res.status(401).json({ error: 'Please sign in with Supabase Auth first.' });

    if (!isOwnerAdminEmail(user.email)) {
      return res.status(403).json({ error: 'Admin access is restricted to the designated owner account.' });
    }

    const parsed = adminClaimSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request.' });

    if (ADMIN_BOOTSTRAP_PASSCODE) {
      if (!parsed.data.passcode || parsed.data.passcode.length < 8) {
        return res.status(400).json({ error: 'Enter the configured admin bootstrap passcode.' });
      }
      const envHash = hashPasscode(ADMIN_BOOTSTRAP_PASSCODE);
      if (!verifyPasscode(parsed.data.passcode, envHash)) {
        return res.status(403).json({ error: 'Invalid bootstrap passcode.' });
      }
    }

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data: granted, error } = await user.client.rpc('bootstrap_first_admin');
      if (error) return res.status(400).json({ error: error.message });
      if (!granted) return res.status(403).json({ error: 'Admin access is restricted to the designated owner account.' });
      user.role = 'admin';
      userRoles.set(user.id, 'admin');
      return res.json({ role: 'admin', profile: await fetchLiveProfile(user) });
    }

    userRoles.set(user.id, 'admin');
    adminClaimed = true;
    recordAudit(user.email, 'admin.owner_granted', 'user_roles', user.id, { owner: ADMIN_BOOTSTRAP_EMAIL });
    res.json({ role: 'admin', profile: getOrCreateProfile(user.id, user.email) });
  });

  // Quiz Engine
  app.post('/api/quiz/start', strictLimiter, async (req: Request, res: Response) => {
    const parsed = startQuizSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quiz request' });

    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);
    const { mode, categorySlug, difficulty, limit, isDaily } = parsed.data;

    if (status.migrationsApplied) {
      const db = user ? user.client : supabaseAnon;
      const { data, error } = await db.rpc('start_quiz_session', {
        p_mode: mode,
        p_category_slug: categorySlug || null,
        p_difficulty: difficulty || null,
        p_limit: limit,
        p_is_daily: Boolean(isDaily),
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const actor = resolveActorOrGuest(req, user);
    let pool = questions.filter((q) => q.is_published);
    if (!isDaily) {
      const modeMatches = pool.filter((q) => q.mode === mode);
      if (modeMatches.length > 0) pool = modeMatches;
    }
    if (categorySlug) {
      const catMatches = pool.filter((q) => q.category_slug === categorySlug);
      if (catMatches.length >= 2) pool = catMatches;
    }
    if (difficulty) {
      const diffMatches = pool.filter((q) => q.difficulty === difficulty);
      if (diffMatches.length >= 2) pool = diffMatches;
    }

    const selected = isDaily
      ? [...pool].sort((a, b) => a.id.localeCompare(b.id)).slice(0, Math.min(limit, pool.length))
      : [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(limit, pool.length));

    const sessionId = `qs_${crypto.randomUUID()}`;
    const session: ActiveSession = {
      id: sessionId,
      userId: actor.id,
      mode,
      categorySlug: categorySlug || null,
      questionIds: selected.map((q) => q.id),
      answers: {},
      lifelinesUsed: {},
      startedAt: new Date().toISOString(),
      completedAt: null,
      isDaily,
    };
    sessions.set(sessionId, session);

    res.json({
      sessionId,
      mode,
      categorySlug: session.categorySlug,
      questions: selected.map(toPublicQuestion),
      startedAt: session.startedAt,
    });
  });

  app.post('/api/quiz/lifeline', strictLimiter, async (req: Request, res: Response) => {
    const parsed = lifelineSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid lifeline request' });
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied && user) {
      const { data, error } = await user.client.rpc('use_quiz_lifeline', {
        p_session_id: parsed.data.sessionId,
        p_question_id: parsed.data.questionId,
        p_type: parsed.data.type,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const actor = resolveActorOrGuest(req, user);
    const session = sessions.get(parsed.data.sessionId);
    if (!session || session.userId !== actor.id) return res.status(404).json({ error: 'Session not found' });

    const q = questions.find((item) => item.id === parsed.data.questionId);
    if (!q || !session.questionIds.includes(q.id)) return res.status(404).json({ error: 'Question not in session' });

    const costMap = { fifty_fifty: 20, skip: 25, freeze: 15 } as const;
    const cost = costMap[parsed.data.type];
    const profile = getOrCreateProfile(actor.id, actor.email);
    if (profile.coins < cost) return res.status(400).json({ error: `Not enough coins (${cost} required).` });

    const used = session.lifelinesUsed[q.id] || [];
    if (used.includes(parsed.data.type)) return res.status(409).json({ error: 'Lifeline already used on this question.' });

    profile.coins -= cost;
    used.push(parsed.data.type);
    session.lifelinesUsed[q.id] = used;

    let removedIndices: number[] = [];
    if (parsed.data.type === 'fifty_fifty') {
      const wrong = [0, 1, 2, 3].filter((idx) => idx !== q.correct_index).sort(() => Math.random() - 0.5);
      removedIndices = wrong.slice(0, 2);
    }

    res.json({
      type: parsed.data.type,
      coinsSpent: cost,
      remainingCoins: profile.coins,
      removedIndices,
      extraSeconds: parsed.data.type === 'freeze' ? 10 : 0,
    });
  });

  app.post('/api/quiz/answer', strictLimiter, async (req: Request, res: Response) => {
    const parsed = answerQuizSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid answer payload' });

    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied) {
      const db = user ? user.client : supabaseAnon;
      const { data, error } = await db.rpc('check_quiz_answer', {
        p_session_id: parsed.data.sessionId,
        p_question_id: parsed.data.questionId,
        p_selected_index: parsed.data.selectedIndex,
        p_response_ms: parsed.data.responseMs,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const actor = resolveActorOrGuest(req, user);
    const session = sessions.get(parsed.data.sessionId);
    if (!session || session.userId !== actor.id) return res.status(404).json({ error: 'Quiz session not found.' });
    if (session.completedAt) return res.status(409).json({ error: 'Session already completed.' });

    const q = questions.find((item) => item.id === parsed.data.questionId);
    if (!q || !session.questionIds.includes(q.id)) return res.status(404).json({ error: 'Question not part of this session.' });

    const existing = session.answers[q.id];
    if (existing) {
      return res.json({
        questionId: q.id,
        selectedIndex: existing.selectedIndex,
        isCorrect: existing.isCorrect,
        correctIndex: q.correct_index,
        explanation: q.explanation,
        pointsAwarded: existing.pointsAwarded,
        xpAwarded: existing.xpAwarded,
        coinsAwarded: existing.coinsAwarded,
      });
    }

    const isCorrect = parsed.data.selectedIndex === q.correct_index;
    const maxMs = q.time_limit_sec * 1000;
    const speedRatio = Math.max(0, 1 - parsed.data.responseMs / Math.max(1000, maxMs));
    const pointsAwarded = isCorrect ? Math.round(100 + speedRatio * 100) : 0;
    const xpAwarded = isCorrect ? q.xp_reward : 4;
    const coinsAwarded = isCorrect ? q.coin_reward : 0;

    session.answers[q.id] = {
      selectedIndex: parsed.data.selectedIndex,
      isCorrect,
      responseMs: parsed.data.responseMs,
      pointsAwarded,
      xpAwarded,
      coinsAwarded,
    };

    res.json({
      questionId: q.id,
      selectedIndex: parsed.data.selectedIndex,
      isCorrect,
      correctIndex: q.correct_index,
      explanation: q.explanation,
      pointsAwarded,
      xpAwarded,
      coinsAwarded,
    });
  });

  app.post('/api/quiz/finish', strictLimiter, async (req: Request, res: Response) => {
    const parsed = finishQuizSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid finish payload' });

    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied && user) {
      const { data, error } = await user.client.rpc('finish_quiz_session', {
        p_session_id: parsed.data.sessionId,
        p_idempotency_key: parsed.data.idempotencyKey,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    if (completedIdempotency.has(parsed.data.idempotencyKey)) {
      return res.json(completedIdempotency.get(parsed.data.idempotencyKey));
    }

    const actor = resolveActorOrGuest(req, user);
    const session = sessions.get(parsed.data.sessionId);
    if (!session || session.userId !== actor.id) {
      return res.json({
        sessionId: parsed.data.sessionId,
        mode: 'mcq',
        totalQuestions: 5,
        correctCount: 0,
        accuracy: 0,
        score: 0,
        xpEarned: 0,
        coinsEarned: 0,
        newXp: 0,
        newCoins: 120,
        newLevel: 1,
        streakDays: 1,
        newlyUnlockedBadges: [],
      });
    }

    session.completedAt = new Date().toISOString();
    const answerList = Object.values(session.answers);
    const correctCount = answerList.filter((a) => a.isCorrect).length;
    const totalQuestions = session.questionIds.length;
    const score = answerList.reduce((acc, a) => acc + a.pointsAwarded, 0);
    const dailyBonusXp = session.isDaily && correctCount > 0 ? 50 : 0;
    const dailyBonusCoins = session.isDaily && correctCount > 0 ? 30 : 0;
    const xpEarned = answerList.reduce((acc, a) => acc + a.xpAwarded, 0) + dailyBonusXp;
    const coinsEarned = answerList.reduce((acc, a) => acc + a.coinsAwarded, 0) + dailyBonusCoins;

    const profile = getOrCreateProfile(actor.id, actor.email);
    profile.xp += xpEarned;
    profile.coins += coinsEarned;
    profile.level = calcLevel(profile.xp);
    profile.total_correct += correctCount;
    profile.total_answered += totalQuestions;
    profile.quizzes_completed += 1;

    const newlyUnlockedBadges = unlockEligibleBadges(profile);
    xpLedger.push({ userId: actor.id, xp: xpEarned, coins: coinsEarned, source: session.isDaily ? 'daily_challenge' : `quiz:${session.mode}`, createdAt: Date.now() });

    const summary = {
      sessionId: session.id,
      mode: session.mode,
      totalQuestions,
      correctCount,
      accuracy: totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0,
      score,
      xpEarned,
      coinsEarned,
      newXp: profile.xp,
      newCoins: profile.coins,
      newLevel: profile.level,
      streakDays: profile.streak_days,
      newlyUnlockedBadges,
    };

    completedIdempotency.set(parsed.data.idempotencyKey, summary);
    res.json(summary);
  });

  // Daily Spin Wheel
  app.post('/api/daily/spin', strictLimiter, async (req: Request, res: Response) => {
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied && user) {
      const { data, error } = await user.client.rpc('claim_daily_spin');
      if (error) return res.status(409).json({ error: error.message });
      const liveProfile = await fetchLiveProfile(user);
      const labelToIdx: Record<string, number> = {
        '40 XP': 0, '50 Coins': 1, '60 XP + 40 Coins': 2, '100 Coins': 3, '120 XP Boost': 4, '250 Coins Jackpot': 5,
      };
      return res.json({
        segmentIndex: labelToIdx[data.prize_label] ?? 0,
        prizeLabel: data.prize_label,
        xpAwarded: data.xp_awarded,
        coinsAwarded: data.coins_awarded,
        newXp: liveProfile.xp,
        newCoins: liveProfile.coins,
        newLevel: liveProfile.level,
      });
    }

    const actor = resolveActorOrGuest(req, user);
    const today = new Date().toISOString().slice(0, 10);
    if (spinDates.get(actor.id) === today) {
      return res.status(409).json({ error: 'Daily spin already claimed today. Come back tomorrow!' });
    }

    const segments = [
      { index: 0, label: '40 XP', xp: 40, coins: 15, weight: 25 },
      { index: 1, label: '50 Coins', xp: 20, coins: 50, weight: 22 },
      { index: 2, label: '60 XP + 40 Coins', xp: 60, coins: 40, weight: 20 },
      { index: 3, label: '100 Coins', xp: 30, coins: 100, weight: 16 },
      { index: 4, label: '120 XP Boost', xp: 120, coins: 25, weight: 12 },
      { index: 5, label: '250 Coins Jackpot', xp: 80, coins: 250, weight: 5 },
    ];
    const totalWeight = segments.reduce((sum, s) => sum + s.weight, 0);
    let roll = Math.random() * totalWeight;
    let picked = segments[0];
    for (const seg of segments) {
      roll -= seg.weight;
      if (roll <= 0) {
        picked = seg;
        break;
      }
    }

    spinDates.set(actor.id, today);
    const profile = getOrCreateProfile(actor.id, actor.email);
    profile.xp += picked.xp;
    profile.coins += picked.coins;
    profile.level = calcLevel(profile.xp);
    xpLedger.push({ userId: actor.id, xp: picked.xp, coins: picked.coins, source: 'daily_spin', createdAt: Date.now() });

    res.json({
      segmentIndex: picked.index,
      prizeLabel: picked.label,
      xpAwarded: picked.xp,
      coinsAwarded: picked.coins,
      newXp: profile.xp,
      newCoins: profile.coins,
      newLevel: profile.level,
    });
  });

  // Leaderboards
  app.get('/api/leaderboard', async (req: Request, res: Response) => {
    const period = String(req.query.period || 'all');
    const status = await checkSupabaseStatus();

    if (status.migrationsApplied) {
      const viewName =
        period === 'daily'
          ? 'leaderboard_daily'
          : period === 'weekly'
            ? 'leaderboard_weekly'
            : period === 'monthly'
              ? 'leaderboard_monthly'
              : 'leaderboard_all_time';
      const { data } = await supabaseAnon.from(viewName).select('*').limit(50);
      const entries: LeaderboardEntry[] = (data || []).map((row: Record<string, unknown>, idx: number) => ({
        rank: idx + 1,
        id: String(row.id),
        username: String(row.username || 'player'),
        display_name: String(row.display_name || 'Player'),
        avatar_color: String(row.avatar_color || '#F97316'),
        level: Number(row.level || 1),
        score: Number(row.score || 0),
        streak_days: Number(row.streak_days || 0),
        accuracy: Number(row.accuracy || 0),
      }));
      return res.json({ period, entries });
    }

    const nowMs = Date.now();
    const cutoff =
      period === 'daily'
        ? nowMs - 86400_000
        : period === 'weekly'
          ? nowMs - 7 * 86400_000
          : period === 'monthly'
            ? nowMs - 30 * 86400_000
            : 0;

    const scores = new Map<string, number>();
    if (cutoff > 0) {
      for (const tx of xpLedger) {
        if (tx.createdAt >= cutoff) scores.set(tx.userId, (scores.get(tx.userId) || 0) + tx.xp);
      }
    }

    const entries: LeaderboardEntry[] = Array.from(profiles.values())
      .map((p) => ({
        rank: 0,
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_color: p.avatar_color,
        level: p.level,
        score: cutoff > 0 ? scores.get(p.id) || 0 : p.xp,
        streak_days: p.streak_days,
        accuracy: p.total_answered > 0 ? Math.round((p.total_correct / p.total_answered) * 100) : 0,
      }))
      .filter((e) => e.score > 0 || cutoff === 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 50)
      .map((e, idx) => ({ ...e, rank: idx + 1 }));

    res.json({ period, entries });
  });

  // Multiplayer Question Deck
  app.get('/api/multiplayer/deck', strictLimiter, async (req: Request, res: Response) => {
    const mode = String(req.query.mode || 'mcq') as QuizMode;
    const status = await checkSupabaseStatus();

    if (status.migrationsApplied) {
      const { data, error } = await supabaseAnon.rpc('start_quiz_session', {
        p_mode: mode,
        p_limit: 5,
        p_is_daily: false,
      });
      if (!error && data?.questions) {
        return res.json({ deck: data.questions });
      }
    }

    const seed = String(req.query.seed || 'default');
    let pool = questions.filter((q) => q.is_published && q.mode === mode);
    if (pool.length < 5) pool = questions.filter((q) => q.is_published);
    const hash = (str: string) =>
      str.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const deck = [...pool]
      .sort((a, b) => (hash(seed + a.id) % 1000) - (hash(seed + b.id) % 1000))
      .slice(0, 5)
      .map(toPublicQuestion);
    res.json({ deck });
  });

  app.post('/api/multiplayer/check', strictLimiter, async (req: Request, res: Response) => {
    const { questionId, selectedIndex, responseMs } = req.body || {};
    const status = await checkSupabaseStatus();

    if (status.migrationsApplied) {
      const { data, error } = await supabaseAnon.rpc('check_multiplayer_answer', {
        p_question_id: String(questionId),
        p_selected_index: Number(selectedIndex),
        p_response_ms: Number(responseMs) || 0,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const q = questions.find((item) => item.id === String(questionId));
    if (!q) return res.status(404).json({ error: 'Question not found' });
    const idx = Number(selectedIndex);
    const isCorrect = idx === q.correct_index;
    const ms = Math.max(0, Math.min(30000, Number(responseMs) || 0));
    const speedRatio = Math.max(0, 1 - ms / (q.time_limit_sec * 1000));
    const points = isCorrect ? Math.round(100 + speedRatio * 100) : 0;
    res.json({ isCorrect, correctIndex: q.correct_index, points, explanation: q.explanation });
  });

  // Tournaments
  app.post('/api/tournaments/:id/join', strictLimiter, async (req: Request, res: Response) => {
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied) {
      if (!user) return res.status(401).json({ error: 'Sign in with Supabase Auth to join tournaments.' });
      const { data, error } = await user.client.rpc('join_tournament', { p_tournament_id: req.params.id });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const tournament = tournaments.find((t) => t.id === req.params.id);
    if (!tournament) return res.status(404).json({ error: 'Tournament not found' });
    const actor = resolveActorOrGuest(req, user);
    const profile = getOrCreateProfile(actor.id, actor.email);

    let set = tournamentEntries.get(tournament.id);
    if (!set) {
      set = new Set();
      tournamentEntries.set(tournament.id, set);
    }
    if (set.has(actor.id)) return res.json({ joined: true, coins: profile.coins, participant_count: set.size });
    if (tournament.entry_fee_coins > 0 && profile.coins < tournament.entry_fee_coins) {
      return res.status(400).json({ error: `Insufficient coins (${tournament.entry_fee_coins} required).` });
    }
    profile.coins -= tournament.entry_fee_coins;
    set.add(actor.id);
    res.json({ joined: true, coins: profile.coins, participant_count: set.size });
  });

  // Community Quiz Submissions
  app.get('/api/submissions/mine', async (req: Request, res: Response) => {
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied && user) {
      const { data } = await user.client
        .from('user_quiz_submissions')
        .select('*')
        .eq('author_id', user.id)
        .order('created_at', { ascending: false });
      return res.json({ submissions: data || [] });
    }

    const actor = resolveActorOrGuest(req, user);
    res.json({ submissions: submissions.filter((s) => s.author_id === actor.id) });
  });

  app.post('/api/submissions', strictLimiter, async (req: Request, res: Response) => {
    const parsed = questionInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid submission' });
    const status = await checkSupabaseStatus();
    const user = await resolveAuth(req);

    if (status.migrationsApplied) {
      if (!user) return res.status(401).json({ error: 'Sign in with Supabase Auth to submit community quizzes.' });
      const { data, error } = await user.client
        .from('user_quiz_submissions')
        .insert({
          author_id: user.id,
          category_slug: parsed.data.category_slug,
          mode: parsed.data.mode,
          difficulty: parsed.data.difficulty,
          language: parsed.data.language,
          prompt: parsed.data.prompt,
          media_clue: parsed.data.media_clue ?? null,
          options: parsed.data.options,
          correct_index: parsed.data.correct_index,
          explanation: parsed.data.explanation,
          status: 'pending',
        })
        .select()
        .single();
      if (error) return res.status(400).json({ error: error.message });
      return res.status(201).json({ submission: data });
    }

    const actor = resolveActorOrGuest(req, user);
    const profile = getOrCreateProfile(actor.id, actor.email);
    const sub: UserSubmission = {
      id: `sub-${crypto.randomUUID().slice(0, 8)}`,
      author_id: actor.id,
      author_name: profile.display_name,
      category_slug: parsed.data.category_slug,
      mode: parsed.data.mode,
      difficulty: parsed.data.difficulty,
      language: parsed.data.language,
      prompt: parsed.data.prompt,
      media_clue: parsed.data.media_clue ?? null,
      options: parsed.data.options,
      correct_index: parsed.data.correct_index,
      explanation: parsed.data.explanation,
      status: 'pending',
      created_at: new Date().toISOString(),
    };
    submissions.unshift(sub);
    res.status(201).json({ submission: sub });
  });

  // ---------------- ADMIN API (role-gated server-side + PostgreSQL RLS) ----------------
  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const status = await checkSupabaseStatus();

    if (status.migrationsApplied) {
      const [catRes, movRes, qRes, subRes, adRes, annRes, logRes, setRes, adSetRes, batchRes, sessRes, profRes] = await Promise.all([
        user.client.from('categories').select('*').order('sort_order', { ascending: true }),
        user.client.from('movies').select('*').order('created_at', { ascending: false }),
        user.client.from('questions').select('*').order('created_at', { ascending: false }),
        user.client.from('user_quiz_submissions').select('*').order('created_at', { ascending: false }),
        user.client.from('adsterra_slots').select('*'),
        user.client.from('announcements').select('*').order('created_at', { ascending: false }),
        user.client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
        user.client.from('app_settings').select('value').eq('key', 'branding').maybeSingle(),
        user.client.from('app_settings').select('value').eq('key', 'ads').maybeSingle(),
        user.client.from('import_batches').select('*').order('created_at', { ascending: false }).limit(50),
        user.client.from('quiz_sessions').select('id, completed_at, mode'),
        user.client.from('profiles').select('id', { count: 'exact', head: true }),
      ]);

      const catList = ((catRes.data || []) as Category[]).sort(
        (a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || a.sort_order - b.sort_order,
      );
      const catSlugById = new Map(catList.map((c) => [c.id, c.slug]));
      const qList = (qRes.data || []).map((q: Record<string, unknown>) => ({
        ...q,
        category_slug: catSlugById.get(String(q.category_id)) || 'general',
        correct_index: 0,
        explanation: '',
      })) as AdminQuestion[];
      const subList = (subRes.data || []).map((s: Record<string, unknown>) => ({
        ...s,
        author_name: String(s.author_name || 'Player'),
      })) as UserSubmission[];
      const adList = (adRes.data || []) as AdsterraSlot[];
      const sessList = (sessRes.data || []) as Array<{ mode: string; completed_at: string | null }>;

      return res.json({
        stats: {
          totalQuestions: qList.length,
          publishedQuestions: qList.filter((q) => q.is_published).length,
          totalCategories: catList.length,
          totalSessions: sessList.length,
          completedSessions: sessList.filter((s) => Boolean(s.completed_at)).length,
          pendingSubmissions: subList.filter((s) => s.status === 'pending').length,
          activePlayers: profRes.count ?? 0,
          enabledAdSlots: adList.filter((a) => a.is_enabled).length,
        },
        byMode: ['mcq', 'emoji', 'poster', 'dialogue', 'timeline'].map((m) => ({
          mode: m,
          questions: qList.filter((q) => q.mode === m).length,
          sessions: sessList.filter((s) => s.mode === m).length,
        })),
        byCategory: catList.map((c) => ({
          name: c.name,
          questions: qList.filter((q) => q.category_slug === c.slug).length,
        })),
        categories: catList,
        movies: movRes.data || [],
        questions: qList,
        submissions: subList,
        adSlots: adList,
        adSettings: (adSetRes.data?.value as AdSettings | undefined) || adSettings,
        importBatches: (batchRes.data || []) as ImportBatch[],
        announcements: annRes.data || [],
        auditLogs: (logRes.data || []).map((l: Record<string, unknown>) => ({
          ...l,
          actor_email: String(l.actor_email || l.actor_id || 'admin'),
        })),
        branding: (setRes.data?.value as AppBranding | undefined) || branding,
      });
    }

    const byMode = ['mcq', 'emoji', 'poster', 'dialogue', 'timeline'].map((m) => ({
      mode: m,
      questions: questions.filter((q) => q.mode === m).length,
      sessions: Array.from(sessions.values()).filter((s) => s.mode === m).length,
    }));

    const byCategory = categories.map((c) => ({
      name: c.name,
      questions: questions.filter((q) => q.category_slug === c.slug).length,
    }));

    res.json({
      stats: {
        totalQuestions: questions.length,
        publishedQuestions: questions.filter((q) => q.is_published).length,
        totalCategories: categories.length,
        totalSessions: sessions.size,
        completedSessions: Array.from(sessions.values()).filter((s) => Boolean(s.completedAt)).length,
        pendingSubmissions: submissions.filter((s) => s.status === 'pending').length,
        activePlayers: profiles.size,
        enabledAdSlots: adSlots.filter((a) => a.is_enabled).length,
      },
      byMode,
      byCategory,
      categories: [...categories].sort(
        (a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || a.sort_order - b.sort_order,
      ),
      movies,
      questions,
      submissions,
      adSlots,
      adSettings,
      importBatches,
      announcements,
      auditLogs: auditLogs.slice(0, 80),
      branding,
    });
  });

  app.post('/api/admin/questions', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = questionInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_create_question', { p_payload: parsed.data });
      if (error) return res.status(400).json({ error: error.message });
      return res.status(201).json({ question: data });
    }

    const created: AdminQuestion = {
      id: `q-${crypto.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      media_clue: parsed.data.media_clue ?? null,
      created_at: new Date().toISOString(),
    };
    questions.unshift(created);
    recordAudit(user.email, 'question.create', 'questions', created.id, { mode: created.mode, category: created.category_slug });
    res.status(201).json({ question: created });
  });

  app.delete('/api/admin/questions/:id', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { error } = await user.client.from('questions').delete().eq('id', req.params.id);
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ ok: true });
    }
    const idx = questions.findIndex((q) => q.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Question not found' });
    const [removed] = questions.splice(idx, 1);
    recordAudit(user.email, 'question.delete', 'questions', removed.id);
    res.json({ ok: true });
  });

  app.post('/api/admin/questions/bulk', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = bulkImportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid import batch' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_bulk_import_questions', {
        p_questions: parsed.data.questions,
        p_label: parsed.data.label || null,
        p_category_slug: parsed.data.category_slug || null,
        p_mode: parsed.data.mode || null,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }

    const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
    const existingPrompts = new Set(questions.map((q) => q.prompt.trim().toLowerCase()));
    let imported = 0;
    let skippedDuplicates = 0;
    const createdIds: string[] = [];

    for (const row of parsed.data.questions) {
      const normalized = row.prompt.trim().toLowerCase();
      if (existingPrompts.has(normalized)) {
        skippedDuplicates += 1;
        continue;
      }
      existingPrompts.add(normalized);
      const created: AdminQuestion = {
        id: `q-imp-${crypto.randomUUID().slice(0, 8)}`,
        ...row,
        category_slug: parsed.data.category_slug || row.category_slug,
        mode: parsed.data.mode || row.mode,
        import_batch_id: batchId,
        media_clue: row.media_clue ?? null,
        created_at: new Date().toISOString(),
      };
      questions.unshift(created);
      createdIds.push(created.id);
      imported += 1;
    }

    importBatches.unshift({
      id: batchId,
      label: parsed.data.label || `Bulk Import ${new Date().toLocaleDateString()}`,
      category_slug: parsed.data.category_slug || null,
      mode: parsed.data.mode || null,
      imported_count: imported,
      skipped_count: skippedDuplicates,
      created_at: new Date().toISOString(),
    });
    recordAudit(user.email, 'question.bulk_import', 'import_batches', batchId, { imported, skippedDuplicates });
    res.json({ batchId, imported, skippedDuplicates, createdIds });
  });

  app.delete('/api/admin/import-batches/:id', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_rollback_import_batch', {
        p_batch_id: req.params.id,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }
    const before = questions.length;
    questions = questions.filter((q) => q.import_batch_id !== req.params.id);
    const deletedQuestions = before - questions.length;
    importBatches = importBatches.filter((b) => b.id !== req.params.id);
    recordAudit(user.email, 'import_batch.rollback', 'import_batches', req.params.id, { deletedQuestions });
    res.json({ ok: true, deletedQuestions, batchId: req.params.id });
  });

  app.get('/api/admin/users', async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_list_users');
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ users: (data || []) as AdminUserRow[] });
    }
    const list: AdminUserRow[] = Array.from(profiles.values())
      .filter((p) => !p.id.startsWith('guest_'))
      .sort((a, b) => b.xp - a.xp)
      .map((p) => ({
        id: p.id,
        email: p.email || '',
        username: p.username,
        display_name: p.display_name,
        avatar_color: p.avatar_color,
        level: p.level,
        xp: p.xp,
        coins: p.coins,
        streak_days: p.streak_days,
        quizzes_completed: p.quizzes_completed,
        created_at: new Date().toISOString(),
      }));
    res.json({ users: list });
  });

  app.post('/api/admin/categories/:id/feature', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_set_featured_category', {
        p_category_id: req.params.id,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json(data);
    }
    categories = categories
      .map((c, idx) => ({
        ...c,
        is_featured: c.id === req.params.id,
        sort_order: c.id === req.params.id ? 1 : idx + 2,
      }))
      .sort((a, b) => a.sort_order - b.sort_order);
    recordAudit(user.email, 'category.feature', 'categories', req.params.id);
    res.json({ ok: true, featured_id: req.params.id });
  });

  app.patch('/api/admin/ad-settings', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = adSettingsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ad settings' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { error } = await user.client
        .from('app_settings')
        .upsert({ key: 'ads', value: parsed.data, updated_at: new Date().toISOString() });
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ adSettings: parsed.data });
    }
    adSettings = parsed.data;
    recordAudit(user.email, 'ad_settings.update', 'app_settings', 'ads', { hasDirectLink: Boolean(parsed.data.spin_direct_link_url) });
    res.json({ adSettings });
  });

  app.post('/api/admin/categories', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.from('categories').insert(parsed.data).select().single();
      if (error) return res.status(400).json({ error: error.message });
      return res.status(201).json({ category: data });
    }

    if (categories.some((c) => c.slug === parsed.data.slug)) {
      return res.status(409).json({ error: 'Category slug already exists' });
    }
    const cat: Category = { id: `cat-${crypto.randomUUID().slice(0, 6)}`, ...parsed.data };
    categories.push(cat);
    recordAudit(user.email, 'category.create', 'categories', cat.slug);
    res.status(201).json({ category: cat });
  });

  app.post('/api/admin/movies', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = movieSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid movie' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data: cat } = await user.client.from('categories').select('id').eq('slug', parsed.data.category_slug).maybeSingle();
      const { data, error } = await user.client
        .from('movies')
        .insert({
          category_id: cat?.id || null,
          title: parsed.data.title,
          release_year: parsed.data.release_year,
          director: parsed.data.director,
          language: parsed.data.language,
        })
        .select()
        .single();
      if (error) return res.status(400).json({ error: error.message });
      return res.status(201).json({ movie: data });
    }

    const movie: Movie = { id: `mov-${crypto.randomUUID().slice(0, 6)}`, ...parsed.data };
    movies.unshift(movie);
    recordAudit(user.email, 'movie.create', 'movies', movie.id, { title: movie.title });
    res.status(201).json({ movie });
  });

  app.patch('/api/admin/submissions/:id', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = submissionReviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid review decision' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client.rpc('admin_review_submission', {
        p_submission_id: req.params.id,
        p_status: parsed.data.status,
        p_note: parsed.data.review_note || null,
      });
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ submission: data });
    }

    const sub = submissions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found' });

    sub.status = parsed.data.status;
    sub.review_note = parsed.data.review_note || null;

    if (parsed.data.status === 'approved') {
      const published: AdminQuestion = {
        id: `q-ugc-${crypto.randomUUID().slice(0, 8)}`,
        category_slug: sub.category_slug,
        mode: sub.mode,
        difficulty: sub.difficulty,
        language: sub.language,
        prompt: sub.prompt,
        media_clue: sub.media_clue ?? null,
        options: sub.options,
        correct_index: sub.correct_index,
        explanation: sub.explanation,
        xp_reward: 25,
        coin_reward: 12,
        time_limit_sec: 18,
        is_published: true,
        created_at: new Date().toISOString(),
      };
      questions.unshift(published);
      const authorProfile = profiles.get(sub.author_id);
      if (authorProfile) {
        authorProfile.coins += 50;
        if (!authorProfile.badges.includes('director-cut')) {
          authorProfile.badges.push('director-cut');
          authorProfile.xp += 200;
          authorProfile.level = calcLevel(authorProfile.xp);
        }
      }
    }
    recordAudit(user.email, `submission.${parsed.data.status}`, 'user_quiz_submissions', sub.id);
    res.json({ submission: sub });
  });

  app.patch('/api/admin/ad-slots/:id', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = adSlotUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ad slot config' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client
        .from('adsterra_slots')
        .update({ ...parsed.data, updated_at: new Date().toISOString() })
        .eq('id', req.params.id)
        .select()
        .single();
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ slot: data });
    }

    const slot = adSlots.find((s) => s.id === req.params.id);
    if (!slot) return res.status(404).json({ error: 'Ad slot not found' });

    slot.zone_id = parsed.data.zone_id;
    slot.format = parsed.data.format;
    slot.is_enabled = parsed.data.is_enabled;
    slot.frequency_cap_per_hour = parsed.data.frequency_cap_per_hour;
    if (parsed.data.target_pages) slot.target_pages = parsed.data.target_pages;
    slot.updated_at = new Date().toISOString();
    recordAudit(user.email, 'adsterra.update', 'adsterra_slots', slot.slot_key, { is_enabled: slot.is_enabled, target_pages: slot.target_pages });
    res.json({ slot });
  });

  app.post('/api/admin/announcements', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid announcement' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { data, error } = await user.client
        .from('announcements')
        .insert({ ...parsed.data, created_by: user.id })
        .select()
        .single();
      if (error) return res.status(400).json({ error: error.message });
      return res.status(201).json({ announcement: data });
    }

    const ann: Announcement = {
      id: `ann-${crypto.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      created_at: new Date().toISOString(),
    };
    announcements.unshift(ann);
    recordAudit(user.email, 'announcement.create', 'announcements', ann.id, { kind: ann.kind });
    res.status(201).json({ announcement: ann });
  });

  app.patch('/api/admin/branding', strictLimiter, async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const parsed = brandingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid branding config' });

    const status = await checkSupabaseStatus();
    if (status.migrationsApplied) {
      const { error } = await user.client
        .from('app_settings')
        .upsert({ key: 'branding', value: parsed.data, updated_at: new Date().toISOString() });
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ branding: parsed.data });
    }

    branding = parsed.data;
    recordAudit(user.email, 'branding.update', 'app_settings', 'branding', branding as unknown as Record<string, unknown>);
    res.json({ branding });
  });

  // Expose single all-in-one setup_all.sql + individual migration files for Admin copy/download
  app.get('/api/admin/migrations', async (req: Request, res: Response) => {
    const user = await resolveAuth(req);
    if (!requireAdmin(req, res, user)) return;
    const files: Array<{ name: string; sql: string }> = [];
    const allInOnePath = path.resolve(process.cwd(), 'supabase/setup_all.sql');
    if (fs.existsSync(allInOnePath)) {
      files.push({ name: 'setup_all.sql (Recommended — Run Once!)', sql: fs.readFileSync(allInOnePath, 'utf8') });
    }
    const dir = path.resolve(process.cwd(), 'supabase/migrations');
    if (fs.existsSync(dir)) {
      for (const file of fs.readdirSync(dir).sort()) {
        if (!file.endsWith('.sql')) continue;
        const resolved = path.resolve(dir, file);
        if (!resolved.startsWith(dir + path.sep)) continue;
        files.push({ name: file, sql: fs.readFileSync(resolved, 'utf8') });
      }
    }
    res.json({ files });
  });

  // Serve Vite or production static build
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Ensure Vite never opens an HMR WebSocket in this Express middleware server
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      configFile: path.resolve(process.cwd(), 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 still emits transport.connect(...) inside /@vite/client even when hmr/ws are false;
    // neutralize only that call in dev middleware while preserving updateStyle/CSS helpers.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled: skip websocket connect */',
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;',
          );
        res.setHeader('Content-Type', 'application/javascript');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CineQuiz server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CineQuiz server:', err);
  process.exit(1);
});
