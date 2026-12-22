-- CineQuiz Migration 0001: Core Relational Schema
-- Run in Supabase SQL Editor (Project -> SQL Editor -> New query)

create extension if not exists pgcrypto;

-- 1. Roles enum
do $$ begin
  create type public.app_role as enum ('user', 'moderator', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.quiz_mode as enum ('mcq', 'emoji', 'poster', 'dialogue', 'timeline');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.difficulty_level as enum ('easy', 'medium', 'hard');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.submission_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

-- 2. User profiles (publicly readable display fields only; balances updated atomically by RPC)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 24),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_color text not null default '#F97316',
  bio text not null default '' check (char_length(bio) <= 240),
  preferred_language text not null default 'en',
  xp integer not null default 0 check (xp >= 0),
  coins integer not null default 100 check (coins >= 0),
  level integer not null default 1 check (level >= 1),
  streak_days integer not null default 0 check (streak_days >= 0),
  last_played_date date,
  total_correct integer not null default 0 check (total_correct >= 0),
  total_answered integer not null default 0 check (total_answered >= 0),
  quizzes_completed integer not null default 0 check (quizzes_completed >= 0),
  referral_code text unique not null default encode(gen_random_bytes(5), 'hex'),
  referred_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Separate user_roles table (users can NEVER self-assign roles)
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'user',
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 4. Categories & Movies
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text not null default '',
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.movies (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  title text not null,
  release_year integer check (release_year between 1888 and 2100),
  director text,
  language text not null default 'en',
  poster_url text,
  clue_emojis text,
  created_at timestamptz not null default now()
);

-- 5. Questions (PUBLIC payload — NO correct_index column here!)
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  movie_id uuid references public.movies(id) on delete set null,
  mode public.quiz_mode not null default 'mcq',
  difficulty public.difficulty_level not null default 'medium',
  language text not null default 'en',
  prompt text not null,
  media_clue text,
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  xp_reward integer not null default 20 check (xp_reward between 5 and 200),
  coin_reward integer not null default 10 check (coin_reward between 1 and 100),
  time_limit_sec integer not null default 18 check (time_limit_sec between 8 and 60),
  is_published boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 6. Isolated Question Answers (RLS blocks all non-admin reads!)
create table if not exists public.question_answers (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text not null default '',
  updated_at timestamptz not null default now()
);

-- 7. Quiz Sessions & Answers (server-authoritative scoring)
create table if not exists public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode public.quiz_mode not null default 'mcq',
  category_id uuid references public.categories(id) on delete set null,
  question_ids uuid[] not null,
  score integer not null default 0,
  correct_count integer not null default 0,
  total_questions integer not null default 0,
  xp_earned integer not null default 0,
  coins_earned integer not null default 0,
  idempotency_key text unique,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_session_answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.quiz_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  selected_index smallint not null check (selected_index between -1 and 3),
  is_correct boolean not null,
  response_ms integer not null default 0,
  points_awarded integer not null default 0,
  created_at timestamptz not null default now(),
  unique(session_id, question_id)
);

-- 8. XP & Coins Ledger (immutable audit trail)
create table if not exists public.xp_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  xp_delta integer not null default 0,
  coin_delta integer not null default 0,
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 9. Badges
create table if not exists public.badges (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text not null,
  icon_name text not null default 'Award',
  requirement_type text not null,
  requirement_value integer not null default 1,
  xp_bonus integer not null default 50
);

create table if not exists public.user_badges (
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_id uuid not null references public.badges(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

-- 10. Daily Challenges & Spin Wheel
create table if not exists public.daily_challenges (
  challenge_date date primary key,
  title text not null,
  description text not null,
  mode public.quiz_mode not null default 'mcq',
  question_ids uuid[] not null default '{}',
  bonus_xp integer not null default 120,
  bonus_coins integer not null default 60
);

create table if not exists public.daily_spins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  spin_date date not null default current_date,
  prize_label text not null,
  xp_awarded integer not null default 0,
  coins_awarded integer not null default 0,
  created_at timestamptz not null default now(),
  unique(user_id, spin_date)
);

-- 11. Friendships & Social
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

-- 12. Multiplayer Rooms (paired with Supabase Realtime Presence + Broadcast)
create table if not exists public.multiplayer_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text unique not null,
  host_id uuid not null references auth.users(id) on delete cascade,
  mode public.quiz_mode not null default 'mcq',
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  is_private boolean not null default false,
  question_ids uuid[] not null default '{}',
  max_players smallint not null default 2 check (max_players between 2 and 8),
  winner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists public.multiplayer_room_players (
  room_id uuid not null references public.multiplayer_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  score integer not null default 0,
  is_ready boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- 13. Seasons & Tournaments
create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default false
);

create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  season_id uuid references public.seasons(id) on delete set null,
  title text not null,
  description text not null default '',
  mode public.quiz_mode not null default 'mcq',
  entry_fee_coins integer not null default 0 check (entry_fee_coins >= 0),
  prize_xp integer not null default 500,
  prize_coins integer not null default 300,
  max_participants integer not null default 64,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('upcoming', 'open', 'live', 'completed')),
  created_at timestamptz not null default now()
);

create table if not exists public.tournament_entries (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  best_score integer not null default 0,
  joined_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- 14. User-Generated Quiz Submissions (Admin approval required)
create table if not exists public.user_quiz_submissions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  category_slug text not null,
  mode public.quiz_mode not null default 'mcq',
  difficulty public.difficulty_level not null default 'medium',
  language text not null default 'en',
  prompt text not null,
  media_clue text,
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text not null default '',
  status public.submission_status not null default 'pending',
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

-- 15. Adsterra Advertising Slots
create table if not exists public.adsterra_slots (
  id uuid primary key default gen_random_uuid(),
  slot_key text unique not null,
  name text not null,
  placement text not null check (placement in ('header', 'inline', 'sidebar', 'post_quiz', 'footer', 'native')),
  zone_id text not null default '',
  format text not null default '728x90',
  is_enabled boolean not null default false,
  frequency_cap_per_hour integer not null default 6,
  updated_at timestamptz not null default now()
);

-- 16. Announcements, Notifications & Referrals
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  kind text not null default 'winner' check (kind in ('winner', 'event', 'update', 'shoutout')),
  featured_username text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  link_view text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referred_id uuid unique not null references auth.users(id) on delete cascade,
  reward_coins integer not null default 50,
  created_at timestamptz not null default now()
);

-- 17. Privileged Audit Logs & Branding Config
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Indexes for performance
create index if not exists idx_questions_mode_pub on public.questions (mode, is_published);
create index if not exists idx_questions_category on public.questions (category_id);
create index if not exists idx_xp_tx_user_created on public.xp_transactions (user_id, created_at desc);
create index if not exists idx_xp_tx_created on public.xp_transactions (created_at desc);
create index if not exists idx_quiz_sessions_user on public.quiz_sessions (user_id, created_at desc);
create index if not exists idx_submissions_status on public.user_quiz_submissions (status, created_at desc);
create index if not exists idx_notifications_user on public.notifications (user_id, is_read, created_at desc);
create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);
