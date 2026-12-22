export type QuizMode = 'mcq' | 'emoji' | 'poster' | 'dialogue' | 'timeline';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type AppRole = 'user' | 'moderator' | 'admin';
export type SubmissionStatus = 'pending' | 'approved' | 'rejected';

export type NavView =
  | 'home'
  | 'play'
  | 'daily'
  | 'leaderboard'
  | 'multiplayer'
  | 'social'
  | 'tournaments'
  | 'submit'
  | 'profile'
  | 'admin';

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  image_url?: string | null;
  sort_order: number;
  is_featured?: boolean;
  question_count?: number;
}

export interface Movie {
  id: string;
  category_slug: string;
  title: string;
  release_year: number;
  director: string;
  language: string;
}

/** Public question payload — NEVER includes correctIndex or explanation */
export interface PublicQuestion {
  id: string;
  category_slug: string;
  mode: QuizMode;
  difficulty: DifficultyLevel;
  language: string;
  prompt: string;
  media_clue?: string | null;
  options: [string, string, string, string];
  xp_reward: number;
  coin_reward: number;
  time_limit_sec: number;
}

/** Server-only full question (used inside server & admin only) */
export interface AdminQuestion extends PublicQuestion {
  correct_index: number;
  explanation: string;
  is_published: boolean;
  import_batch_id?: string | null;
  created_at: string;
}

export interface ImportBatch {
  id: string;
  label: string;
  category_slug?: string | null;
  mode?: string | null;
  imported_count: number;
  skipped_count: number;
  created_at: string;
}

export interface AdminUserRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_color: string;
  level: number;
  xp: number;
  coins: number;
  streak_days: number;
  quizzes_completed: number;
  created_at: string;
}

export type AdPageKey = 'home' | 'play' | 'daily' | 'leaderboard' | 'tournaments' | 'social' | 'profile';

export interface AdSettings {
  spin_direct_link_url: string;
}

export interface UserProfile {
  id: string;
  email?: string;
  username: string;
  display_name: string;
  avatar_color: string;
  bio: string;
  preferred_language: string;
  role: AppRole;
  xp: number;
  coins: number;
  level: number;
  streak_days: number;
  total_correct: number;
  total_answered: number;
  quizzes_completed: number;
  referral_code: string;
  badges: string[];
}

export interface BadgeDef {
  slug: string;
  name: string;
  description: string;
  icon_name: string;
  requirement_type: string;
  requirement_value: number;
  xp_bonus: number;
}

export interface QuizSessionStart {
  sessionId: string;
  mode: QuizMode;
  categorySlug: string | null;
  questions: PublicQuestion[];
  startedAt: string;
}

export interface QuizAnswerResult {
  questionId: string;
  selectedIndex: number;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  pointsAwarded: number;
  xpAwarded: number;
  coinsAwarded: number;
}

export interface QuizFinishSummary {
  sessionId: string;
  mode: QuizMode;
  totalQuestions: number;
  correctCount: number;
  accuracy: number;
  score: number;
  xpEarned: number;
  coinsEarned: number;
  newXp: number;
  newCoins: number;
  newLevel: number;
  streakDays: number;
  newlyUnlockedBadges: string[];
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  level: number;
  score: number;
  streak_days: number;
  accuracy: number;
}

export interface Tournament {
  id: string;
  title: string;
  description: string;
  mode: QuizMode;
  entry_fee_coins: number;
  prize_xp: number;
  prize_coins: number;
  max_participants: number;
  participant_count: number;
  starts_at: string;
  ends_at: string;
  status: 'upcoming' | 'open' | 'live' | 'completed';
  joined?: boolean;
}

export interface UserSubmission {
  id: string;
  author_id: string;
  author_name: string;
  category_slug: string;
  mode: QuizMode;
  difficulty: DifficultyLevel;
  language: string;
  prompt: string;
  media_clue?: string | null;
  options: [string, string, string, string];
  correct_index: number;
  explanation: string;
  status: SubmissionStatus;
  review_note?: string | null;
  created_at: string;
}

export interface AdsterraSlot {
  id: string;
  slot_key: string;
  name: string;
  placement: 'header' | 'inline' | 'sidebar' | 'post_quiz' | 'footer' | 'native';
  zone_id: string;
  format: string;
  is_enabled: boolean;
  frequency_cap_per_hour: number;
  target_pages?: AdPageKey[];
  updated_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  kind: 'winner' | 'event' | 'update' | 'shoutout';
  featured_username?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_email: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AppBranding {
  appName: string;
  tagline: string;
  accentColor: string;
  defaultLanguage: string;
}

export interface FriendItem {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  level: number;
  status: 'pending_in' | 'pending_out' | 'accepted';
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  link_view?: NavView | null;
  is_read: boolean;
  created_at: string;
}

export interface HealthStatus {
  ok: boolean;
  supabaseUrl: string;
  supabaseReachable: boolean;
  migrationsApplied: boolean;
  authMode: 'publishable_rls';
  adminClaimed: boolean;
  questionCount: number;
  categoryCount: number;
}
