import { supabase, SUPABASE_URL } from './supabase.ts';
import type {
  AdSettings,
  AdminQuestion,
  AdminUserRow,
  AdsterraSlot,
  AppBranding,
  Category,
  HealthStatus,
  ImportBatch,
  LeaderboardEntry,
  QuizMode,
  Tournament,
  UserProfile,
  UserSubmission,
} from './types.ts';

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'string') return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function getCurrentUserProfile(): Promise<UserProfile | null> {
  const { data: userRes } = await supabase.auth.getUser();
  const user = userRes.user;
  if (!user) return null;

  const [{ data: row }, { data: badgeRows }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('user_badges').select('badges(slug)').eq('user_id', user.id),
  ]);

  const badges: string[] = [];
  if (Array.isArray(badgeRows)) {
    for (const r of badgeRows as Array<{ badges?: { slug?: string } | { slug?: string }[] | null }>) {
      if (Array.isArray(r.badges)) {
        for (const b of r.badges) if (b?.slug) badges.push(b.slug);
      } else if (r.badges?.slug) {
        badges.push(r.badges.slug);
      }
    }
  }

  const normalizedEmail = (user.email || '').trim().toLowerCase();
  const isOwnerAdmin = normalizedEmail === 'sahil.hussain.div@gmail.com';

  return {
    id: user.id,
    email: user.email || '',
    username: row?.username || user.email?.split('@')[0] || 'player',
    display_name: row?.display_name || user.email?.split('@')[0] || 'Player',
    avatar_color: row?.avatar_color || '#F97316',
    bio: row?.bio || '',
    preferred_language: row?.preferred_language || 'en',
    role: isOwnerAdmin ? 'admin' : 'user',
    xp: row?.xp ?? 0,
    coins: row?.coins ?? 120,
    level: row?.level ?? 1,
    streak_days: row?.streak_days ?? 0,
    total_correct: row?.total_correct ?? 0,
    total_answered: row?.total_answered ?? 0,
    quizzes_completed: row?.quizzes_completed ?? 0,
    referral_code: row?.referral_code || user.id.slice(0, 8),
    badges,
  };
}

/**
 * Direct Supabase browser fallback for static hosts like Vercel where Express
 * /api/* routes are not running. All authorization & answer secrecy are
 * enforced by PostgreSQL RLS + SECURITY DEFINER RPCs (zero service_role key!).
 */
export async function callDirectSupabase<T>(path: string, options: RequestInit = {}): Promise<T> {
  const [rawPath, queryStr = ''] = path.split('?');
  const method = (options.method || 'GET').toUpperCase();
  const body = parseBody(options.body);
  const params = new URLSearchParams(queryStr);

  // Health
  if (rawPath === '/api/health') {
    const { error: catErr, count: cCount } = await supabase
      .from('categories')
      .select('id', { count: 'exact', head: true });
    const migrationsApplied = !catErr;
    let qCount = 0;
    let adminClaimed = false;
    if (migrationsApplied) {
      const [qRes, aRes] = await Promise.all([
        supabase.from('questions').select('id', { count: 'exact', head: true }).eq('is_published', true),
        supabase.rpc('has_any_admin'),
      ]);
      qCount = qRes.count ?? 0;
      adminClaimed = Boolean(aRes.data);
    }
    const status: HealthStatus = {
      ok: true,
      supabaseUrl: SUPABASE_URL,
      supabaseReachable: true,
      migrationsApplied,
      authMode: 'publishable_rls',
      adminClaimed,
      questionCount: qCount,
      categoryCount: cCount ?? 0,
    };
    return status as T;
  }

  // Public bootstrap
  if (rawPath === '/api/public/bootstrap') {
    const [catRes, qRes, badgeRes, annRes, adRes, trnRes, entryRes, setRes, adSetRes, topRes, profile] = await Promise.all([
      supabase.from('categories').select('*').order('sort_order', { ascending: true }),
      supabase.from('questions').select('category_id').eq('is_published', true),
      supabase.from('badges').select('*'),
      supabase.from('announcements').select('*').eq('is_active', true).order('created_at', { ascending: false }),
      supabase.from('adsterra_slots').select('*').eq('is_enabled', true),
      supabase.from('tournaments').select('*').order('starts_at', { ascending: true }),
      supabase.from('tournament_entries').select('tournament_id, user_id'),
      supabase.from('app_settings').select('value').eq('key', 'branding').maybeSingle(),
      supabase.from('app_settings').select('value').eq('key', 'ads').maybeSingle(),
      supabase.from('leaderboard_all_time').select('*').limit(20),
      getCurrentUserProfile(),
    ]);

    if (catRes.error) {
      if (catRes.error.code === '42501' || catRes.error.message.includes('permission denied')) {
        throw new Error(
          'Supabase table permissions missing (42501). Re-run the latest supabase/setup_all.sql (with GRANTs) in Supabase Dashboard → SQL Editor.',
        );
      }
      throw new Error(
        'Supabase tables not found yet. Run supabase/setup_all.sql in your Supabase Dashboard → SQL Editor first.',
      );
    }

    const counts = new Map<string, number>();
    for (const q of (qRes.data || []) as Array<{ category_id: string | null }>) {
      if (q.category_id) counts.set(q.category_id, (counts.get(q.category_id) || 0) + 1);
    }
    const entryCounts = new Map<string, number>();
    const joined = new Set<string>();
    for (const e of (entryRes.data || []) as Array<{ tournament_id: string; user_id: string }>) {
      entryCounts.set(e.tournament_id, (entryCounts.get(e.tournament_id) || 0) + 1);
      if (profile && e.user_id === profile.id) joined.add(e.tournament_id);
    }

    let spinAvailable = true;
    if (profile) {
      const today = new Date().toISOString().slice(0, 10);
      const { data: spinRow } = await supabase
        .from('daily_spins')
        .select('id')
        .eq('user_id', profile.id)
        .eq('spin_date', today)
        .maybeSingle();
      spinAvailable = !spinRow;
    }

    const sortedCats = ((catRes.data || []) as Category[])
      .map((c) => ({
        ...c,
        question_count: counts.get(c.id) || 0,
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

    return {
      branding: (setRes.data?.value as AppBranding | undefined) || {
        appName: 'CineQuiz',
        tagline: 'Competitive Movie Trivia Arena',
        accentColor: '#F97316',
        defaultLanguage: 'en',
      },
      adSettings: (adSetRes.data?.value as AdSettings | undefined) || { spin_direct_link_url: '' },
      categories: sortedCats,
      badges: badgeRes.data || [],
      announcements: annRes.data || [],
      adSlots: adRes.data || [],
      tournaments: (trnRes.data || []).map((t: Tournament) => ({
        ...t,
        participant_count: entryCounts.get(t.id) || 0,
        joined: joined.has(t.id),
      })),
      topPlayers,
      profile: profile || {
        id: 'guest',
        username: 'guest',
        display_name: 'Guest Player',
        avatar_color: '#F97316',
        bio: '',
        preferred_language: 'en',
        role: 'user',
        xp: 0,
        coins: 120,
        level: 1,
        streak_days: 0,
        total_correct: 0,
        total_answered: 0,
        quizzes_completed: 0,
        referral_code: 'cinequiz',
        badges: [],
      },
      dailySpinAvailable: spinAvailable,
    } as T;
  }

  // Profile
  if (rawPath === '/api/profile' && method === 'GET') {
    return { profile: await getCurrentUserProfile() } as T;
  }
  if (rawPath === '/api/profile' && method === 'PATCH') {
    const profile = await getCurrentUserProfile();
    if (!profile) throw new Error('Sign in with Supabase Auth first.');
    if (typeof body.username === 'string' && body.username.trim()) {
      const { error: uErr } = await supabase.rpc('update_my_username', { p_username: body.username.trim() });
      if (uErr) throw new Error(uErr.message);
    }
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: body.display_name,
        bio: body.bio,
        avatar_color: body.avatar_color,
        preferred_language: body.preferred_language,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profile.id);
    if (error) throw new Error(error.message);
    return { profile: await getCurrentUserProfile() } as T;
  }

  // Owner-only Admin Verification (direct PostgreSQL SECURITY DEFINER RPC!)
  if (rawPath === '/api/admin/bootstrap' && method === 'POST') {
    const { data: userRes } = await supabase.auth.getUser();
    const email = (userRes.user?.email || '').trim().toLowerCase();
    if (email !== 'sahil.hussain.div@gmail.com') {
      throw new Error('Admin access is restricted to the designated owner account.');
    }
    const { data: granted, error } = await supabase.rpc('bootstrap_first_admin');
    if (error) {
      if (error.message.includes('Could not find the function')) {
        throw new Error('Please run supabase/setup_all.sql in Supabase Dashboard → SQL Editor first.');
      }
      throw new Error(error.message);
    }
    if (!granted) {
      throw new Error('Admin access is restricted to the designated owner account.');
    }
    return { role: 'admin', profile: await getCurrentUserProfile() } as T;
  }

  // Quiz Engine RPCs
  if (rawPath === '/api/quiz/start' && method === 'POST') {
    const { data, error } = await supabase.rpc('start_quiz_session', {
      p_mode: (body.mode as QuizMode) || 'mcq',
      p_category_slug: (body.categorySlug as string | null) || null,
      p_difficulty: (body.difficulty as string | null) || null,
      p_limit: Number(body.limit) || 6,
      p_is_daily: Boolean(body.isDaily),
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  if (rawPath === '/api/quiz/answer' && method === 'POST') {
    const { data, error } = await supabase.rpc('check_quiz_answer', {
      p_session_id: body.sessionId,
      p_question_id: body.questionId,
      p_selected_index: Number(body.selectedIndex),
      p_response_ms: Number(body.responseMs) || 0,
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  if (rawPath === '/api/quiz/lifeline' && method === 'POST') {
    const { data, error } = await supabase.rpc('use_quiz_lifeline', {
      p_session_id: body.sessionId,
      p_question_id: body.questionId,
      p_type: body.type,
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  if (rawPath === '/api/quiz/finish' && method === 'POST') {
    const { data, error } = await supabase.rpc('finish_quiz_session', {
      p_session_id: body.sessionId,
      p_idempotency_key: body.idempotencyKey,
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  // Daily Spin
  if (rawPath === '/api/daily/spin' && method === 'POST') {
    const { data, error } = await supabase.rpc('claim_daily_spin');
    if (error) throw new Error(error.message);
    const profile = await getCurrentUserProfile();
    const labelToIdx: Record<string, number> = {
      '40 XP': 0, '50 Coins': 1, '60 XP + 40 Coins': 2, '100 Coins': 3, '120 XP Boost': 4, '250 Coins Jackpot': 5,
    };
    return {
      segmentIndex: labelToIdx[data.prize_label] ?? 0,
      prizeLabel: data.prize_label,
      xpAwarded: data.xp_awarded,
      coinsAwarded: data.coins_awarded,
      newXp: profile?.xp ?? 0,
      newCoins: profile?.coins ?? 0,
      newLevel: profile?.level ?? 1,
    } as T;
  }

  // Leaderboard
  if (rawPath === '/api/leaderboard') {
    const period = params.get('period') || 'all';
    const viewName =
      period === 'daily'
        ? 'leaderboard_daily'
        : period === 'weekly'
          ? 'leaderboard_weekly'
          : period === 'monthly'
            ? 'leaderboard_monthly'
            : 'leaderboard_all_time';
    const { data, error } = await supabase.from(viewName).select('*').limit(50);
    if (error) throw new Error(error.message);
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
    return { period, entries } as T;
  }

  // Multiplayer
  if (rawPath === '/api/multiplayer/deck') {
    const mode = params.get('mode') || 'mcq';
    const { data, error } = await supabase.rpc('start_quiz_session', {
      p_mode: mode,
      p_limit: 5,
      p_is_daily: false,
    });
    if (error) throw new Error(error.message);
    return { deck: data.questions } as T;
  }

  if (rawPath === '/api/multiplayer/check' && method === 'POST') {
    const { data, error } = await supabase.rpc('check_multiplayer_answer', {
      p_question_id: body.questionId,
      p_selected_index: Number(body.selectedIndex),
      p_response_ms: Number(body.responseMs) || 0,
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  // Tournaments
  const joinMatch = rawPath.match(/^\/api\/tournaments\/([^/]+)\/join$/);
  if (joinMatch && method === 'POST') {
    const { data, error } = await supabase.rpc('join_tournament', { p_tournament_id: joinMatch[1] });
    if (error) throw new Error(error.message);
    return data as T;
  }

  // Submissions
  if (rawPath === '/api/submissions/mine') {
    const profile = await getCurrentUserProfile();
    if (!profile) return { submissions: [] } as T;
    const { data } = await supabase
      .from('user_quiz_submissions')
      .select('*')
      .eq('author_id', profile.id)
      .order('created_at', { ascending: false });
    return { submissions: data || [] } as T;
  }
  if (rawPath === '/api/submissions' && method === 'POST') {
    const profile = await getCurrentUserProfile();
    if (!profile) throw new Error('Sign in with Supabase Auth to submit a quiz.');
    const { data, error } = await supabase
      .from('user_quiz_submissions')
      .insert({
        author_id: profile.id,
        category_slug: body.category_slug,
        mode: body.mode,
        difficulty: body.difficulty,
        language: body.language || 'en',
        prompt: body.prompt,
        media_clue: body.media_clue || null,
        options: body.options,
        correct_index: Number(body.correct_index),
        explanation: body.explanation || '',
        status: 'pending',
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { submission: data } as T;
  }

  // Admin Overview & Mutations
  if (rawPath === '/api/admin/overview') {
    const [catRes, movRes, qRes, subRes, adRes, annRes, logRes, setRes, adSetRes, batchRes, sessRes, profRes] = await Promise.all([
      supabase.from('categories').select('*').order('sort_order', { ascending: true }),
      supabase.from('movies').select('*').order('created_at', { ascending: false }),
      supabase.from('questions').select('*').order('created_at', { ascending: false }),
      supabase.from('user_quiz_submissions').select('*').order('created_at', { ascending: false }),
      supabase.from('adsterra_slots').select('*'),
      supabase.from('announcements').select('*').order('created_at', { ascending: false }),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('app_settings').select('value').eq('key', 'branding').maybeSingle(),
      supabase.from('app_settings').select('value').eq('key', 'ads').maybeSingle(),
      supabase.from('import_batches').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('quiz_sessions').select('id, completed_at, mode'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ]);

    const firstErr =
      catRes.error || movRes.error || qRes.error || subRes.error || adRes.error || annRes.error || logRes.error;
    if (firstErr) {
      if (firstErr.code === '42501' || firstErr.message.includes('permission denied')) {
        throw new Error(
          'Supabase table permissions missing (42501). Run the updated supabase/setup_all.sql (with GRANT statements) in Supabase Dashboard → SQL Editor.',
        );
      }
      throw new Error(firstErr.message);
    }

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

    return {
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
      adSettings: (adSetRes.data?.value as AdSettings | undefined) || { spin_direct_link_url: '' },
      importBatches: (batchRes.error ? [] : (batchRes.data || [])) as ImportBatch[],
      announcements: annRes.data || [],
      auditLogs: (logRes.data || []).map((l: Record<string, unknown>) => ({
        ...l,
        actor_email: String(l.actor_email || l.actor_id || 'admin'),
      })),
      branding: (setRes.data?.value as AppBranding | undefined) || {
        appName: 'CineQuiz',
        tagline: 'Competitive Movie Trivia Arena',
        accentColor: '#F97316',
        defaultLanguage: 'en',
      },
    } as T;
  }

  if (rawPath === '/api/admin/migrations') {
    return { files: [] } as T;
  }

  if (rawPath === '/api/admin/questions' && method === 'POST') {
    const { data, error } = await supabase.rpc('admin_create_question', { p_payload: body });
    if (error) throw new Error(error.message);
    return { question: data } as T;
  }

  const delQMatch = rawPath.match(/^\/api\/admin\/questions\/([^/]+)$/);
  if (delQMatch && method === 'DELETE') {
    const { error } = await supabase.from('questions').delete().eq('id', delQMatch[1]);
    if (error) throw new Error(error.message);
    return { ok: true } as T;
  }

  if (rawPath === '/api/admin/questions/bulk' && method === 'POST') {
    const { data, error } = await supabase.rpc('admin_bulk_import_questions', {
      p_questions: body.questions,
      p_label: (body.label as string) || null,
      p_category_slug: (body.category_slug as string) || null,
      p_mode: (body.mode as string) || null,
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  const rollbackMatch = rawPath.match(/^\/api\/admin\/import-batches\/([^/]+)$/);
  if (rollbackMatch && method === 'DELETE') {
    const { data, error } = await supabase.rpc('admin_rollback_import_batch', {
      p_batch_id: rollbackMatch[1],
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  if (rawPath === '/api/admin/users' && method === 'GET') {
    const { data, error } = await supabase.rpc('admin_list_users');
    if (error) throw new Error(error.message);
    return { users: (data || []) as AdminUserRow[] } as T;
  }

  const featureCatMatch = rawPath.match(/^\/api\/admin\/categories\/([^/]+)\/feature$/);
  if (featureCatMatch && method === 'POST') {
    const { data, error } = await supabase.rpc('admin_set_featured_category', {
      p_category_id: featureCatMatch[1],
    });
    if (error) throw new Error(error.message);
    return data as T;
  }

  if (rawPath === '/api/admin/ad-settings' && method === 'PATCH') {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: 'ads', value: body, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { adSettings: body } as T;
  }

  if (rawPath === '/api/admin/categories' && method === 'POST') {
    const { data, error } = await supabase.from('categories').insert(body).select().single();
    if (error) throw new Error(error.message);
    return { category: data } as T;
  }

  if (rawPath === '/api/admin/movies' && method === 'POST') {
    const { data: cat } = await supabase.from('categories').select('id').eq('slug', body.category_slug).maybeSingle();
    const { data, error } = await supabase
      .from('movies')
      .insert({
        category_id: cat?.id || null,
        title: body.title,
        release_year: body.release_year,
        director: body.director,
        language: body.language || 'en',
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { movie: data } as T;
  }

  const revMatch = rawPath.match(/^\/api\/admin\/submissions\/([^/]+)$/);
  if (revMatch && method === 'PATCH') {
    const { data, error } = await supabase.rpc('admin_review_submission', {
      p_submission_id: revMatch[1],
      p_status: body.status,
      p_note: body.review_note || null,
    });
    if (error) throw new Error(error.message);
    return { submission: data } as T;
  }

  const adMatch = rawPath.match(/^\/api\/admin\/ad-slots\/([^/]+)$/);
  if (adMatch && method === 'PATCH') {
    const { data, error } = await supabase
      .from('adsterra_slots')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', adMatch[1])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { slot: data } as T;
  }

  if (rawPath === '/api/admin/announcements' && method === 'POST') {
    const profile = await getCurrentUserProfile();
    const { data, error } = await supabase
      .from('announcements')
      .insert({ ...body, created_by: profile?.id || null })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { announcement: data } as T;
  }

  if (rawPath === '/api/admin/branding' && method === 'PATCH') {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: 'branding', value: body, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { branding: body } as T;
  }

  throw new Error(`Endpoint ${rawPath} is not available.`);
}
