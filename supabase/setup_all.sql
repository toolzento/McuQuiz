-- =====================================================================
-- CINEQUIZ — COMPLETE ALL-IN-ONE SUPABASE SETUP SQL
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> Run
-- Safe to re-run (idempotent). NO SUPABASE_SERVICE_ROLE_KEY required!
-- =====================================================================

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


-- CineQuiz Migration 0002: Row Level Security Policies & Role Helpers

-- Helper functions (SECURITY DEFINER with fixed search_path)
create or replace function public.has_role(check_user uuid, check_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = check_user and role = check_role
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt()->>'email', '')) = 'sahil.hussain.div@gmail.com';
$$;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin();
$$;

-- Auto-create profile + role on signup (admin ONLY for sahil.hussain.div@gmail.com)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_name text;
  final_username text;
  assigned_role public.app_role;
begin
  base_name := regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), '[^a-zA-Z0-9_]', '', 'g');
  if char_length(base_name) < 3 then
    base_name := 'player';
  end if;
  final_username := left(base_name, 16) || '_' || substr(encode(gen_random_bytes(3), 'hex'), 1, 5);
  assigned_role := case when lower(new.email) = 'sahil.hussain.div@gmail.com' then 'admin'::public.app_role else 'user'::public.app_role end;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), left(base_name, 20))
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, assigned_role)
  on conflict (user_id) do update set role = assigned_role;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Enable RLS on ALL tables
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.categories enable row level security;
alter table public.movies enable row level security;
alter table public.questions enable row level security;
alter table public.question_answers enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.quiz_session_answers enable row level security;
alter table public.xp_transactions enable row level security;
alter table public.badges enable row level security;
alter table public.user_badges enable row level security;
alter table public.daily_challenges enable row level security;
alter table public.daily_spins enable row level security;
alter table public.friendships enable row level security;
alter table public.multiplayer_rooms enable row level security;
alter table public.multiplayer_room_players enable row level security;
alter table public.seasons enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_entries enable row level security;
alter table public.user_quiz_submissions enable row level security;
alter table public.adsterra_slots enable row level security;
alter table public.announcements enable row level security;
alter table public.notifications enable row level security;
alter table public.referrals enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_settings enable row level security;

-- Profiles: public read (display fields), users can only update safe profile fields
drop policy if exists "profiles_select_all" on public.profiles;
create policy "profiles_select_all" on public.profiles for select using (true);
drop policy if exists "profiles_update_own_safe" on public.profiles;
create policy "profiles_update_own_safe" on public.profiles
  for update using (auth.uid() = id)
  with check (
    auth.uid() = id
    and xp = (select xp from public.profiles where id = auth.uid())
    and coins = (select coins from public.profiles where id = auth.uid())
    and level = (select level from public.profiles where id = auth.uid())
  );

-- User roles: user sees own role, admins manage all
drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin" on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "user_roles_admin_manage" on public.user_roles;
create policy "user_roles_admin_manage" on public.user_roles
  for all using (public.is_admin()) with check (public.is_admin());

-- Catalog tables: public read active/published, admin write
drop policy if exists "categories_select_all" on public.categories;
create policy "categories_select_all" on public.categories for select using (true);
drop policy if exists "categories_admin_all" on public.categories;
create policy "categories_admin_all" on public.categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "movies_select_all" on public.movies;
create policy "movies_select_all" on public.movies for select using (true);
drop policy if exists "movies_admin_all" on public.movies;
create policy "movies_admin_all" on public.movies for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "questions_select_published" on public.questions;
create policy "questions_select_published" on public.questions
  for select using (is_published = true or public.is_moderator());
drop policy if exists "questions_admin_all" on public.questions;
create policy "questions_admin_all" on public.questions
  for all using (public.is_admin()) with check (public.is_admin());

-- CRITICAL SECURITY: question_answers NEVER readable by regular users!
drop policy if exists "question_answers_admin_only" on public.question_answers;
create policy "question_answers_admin_only" on public.question_answers
  for all using (public.is_admin()) with check (public.is_admin());

-- Quiz sessions: strictly owner or admin (mutations via server/RPC)
drop policy if exists "sessions_select_own" on public.quiz_sessions;
create policy "sessions_select_own" on public.quiz_sessions
  for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "sessions_answers_select_own" on public.quiz_session_answers;
create policy "sessions_answers_select_own" on public.quiz_session_answers
  for select using (
    exists (
      select 1 from public.quiz_sessions s
      where s.id = session_id and (s.user_id = auth.uid() or public.is_admin())
    )
  );

-- XP ledger: read own only
drop policy if exists "xp_tx_select_own" on public.xp_transactions;
create policy "xp_tx_select_own" on public.xp_transactions
  for select using (auth.uid() = user_id or public.is_admin());

-- Badges & daily challenges: public read
drop policy if exists "badges_select_all" on public.badges;
create policy "badges_select_all" on public.badges for select using (true);
drop policy if exists "user_badges_select_all" on public.user_badges;
create policy "user_badges_select_all" on public.user_badges for select using (true);
drop policy if exists "daily_challenges_select_all" on public.daily_challenges;
create policy "daily_challenges_select_all" on public.daily_challenges for select using (true);
drop policy if exists "daily_spins_select_own" on public.daily_spins;
create policy "daily_spins_select_own" on public.daily_spins
  for select using (auth.uid() = user_id or public.is_admin());

-- Friendships: only participants
drop policy if exists "friendships_select_participant" on public.friendships;
create policy "friendships_select_participant" on public.friendships
  for select using (auth.uid() = requester_id or auth.uid() = addressee_id);
drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester" on public.friendships
  for insert with check (auth.uid() = requester_id and status = 'pending');
drop policy if exists "friendships_update_participant" on public.friendships;
create policy "friendships_update_participant" on public.friendships
  for update using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- Multiplayer rooms: enforce room membership on member updates
drop policy if exists "mp_rooms_select_public_or_member" on public.multiplayer_rooms;
create policy "mp_rooms_select_public_or_member" on public.multiplayer_rooms
  for select using (
    is_private = false
    or host_id = auth.uid()
    or exists (
      select 1 from public.multiplayer_room_players p
      where p.room_id = id and p.user_id = auth.uid()
    )
  );
drop policy if exists "mp_rooms_insert_host" on public.multiplayer_rooms;
create policy "mp_rooms_insert_host" on public.multiplayer_rooms
  for insert with check (auth.uid() = host_id);
drop policy if exists "mp_rooms_update_host" on public.multiplayer_rooms;
create policy "mp_rooms_update_host" on public.multiplayer_rooms
  for update using (auth.uid() = host_id);

drop policy if exists "mp_players_select_member" on public.multiplayer_room_players;
create policy "mp_players_select_member" on public.multiplayer_room_players
  for select using (
    exists (
      select 1 from public.multiplayer_room_players self
      where self.room_id = room_id and self.user_id = auth.uid()
    )
    or exists (
      select 1 from public.multiplayer_rooms r
      where r.id = room_id and r.is_private = false
    )
  );
drop policy if exists "mp_players_insert_self" on public.multiplayer_room_players;
create policy "mp_players_insert_self" on public.multiplayer_room_players
  for insert with check (auth.uid() = user_id);
drop policy if exists "mp_players_update_self" on public.multiplayer_room_players;
create policy "mp_players_update_self" on public.multiplayer_room_players
  for update using (auth.uid() = user_id);

-- Seasons & Tournaments
drop policy if exists "seasons_select_all" on public.seasons;
create policy "seasons_select_all" on public.seasons for select using (true);
drop policy if exists "seasons_admin_all" on public.seasons;
create policy "seasons_admin_all" on public.seasons for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "tournaments_select_all" on public.tournaments;
create policy "tournaments_select_all" on public.tournaments for select using (true);
drop policy if exists "tournaments_admin_all" on public.tournaments;
create policy "tournaments_admin_all" on public.tournaments for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "tournament_entries_select_all" on public.tournament_entries;
create policy "tournament_entries_select_all" on public.tournament_entries for select using (true);
drop policy if exists "tournament_entries_insert_self" on public.tournament_entries;
create policy "tournament_entries_insert_self" on public.tournament_entries
  for insert with check (auth.uid() = user_id);

-- User-generated quiz submissions
drop policy if exists "submissions_select_own_or_mod" on public.user_quiz_submissions;
create policy "submissions_select_own_or_mod" on public.user_quiz_submissions
  for select using (auth.uid() = author_id or public.is_moderator());
drop policy if exists "submissions_insert_own" on public.user_quiz_submissions;
create policy "submissions_insert_own" on public.user_quiz_submissions
  for insert with check (auth.uid() = author_id and status = 'pending');
drop policy if exists "submissions_mod_update" on public.user_quiz_submissions;
create policy "submissions_mod_update" on public.user_quiz_submissions
  for update using (public.is_moderator());

-- Adsterra, announcements, settings
drop policy if exists "adsterra_select_enabled_or_admin" on public.adsterra_slots;
create policy "adsterra_select_enabled_or_admin" on public.adsterra_slots
  for select using (is_enabled = true or public.is_admin());
drop policy if exists "adsterra_admin_all" on public.adsterra_slots;
create policy "adsterra_admin_all" on public.adsterra_slots
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "announcements_select_active" on public.announcements;
create policy "announcements_select_active" on public.announcements
  for select using (is_active = true or public.is_admin());
drop policy if exists "announcements_admin_all" on public.announcements;
create policy "announcements_admin_all" on public.announcements
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select using (auth.uid() = user_id);
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update using (auth.uid() = user_id);

drop policy if exists "referrals_select_own" on public.referrals;
create policy "referrals_select_own" on public.referrals
  for select using (auth.uid() = referrer_id or auth.uid() = referred_id or public.is_admin());

drop policy if exists "audit_logs_admin_only" on public.audit_logs;
create policy "audit_logs_admin_only" on public.audit_logs
  for select using (public.is_admin());
drop policy if exists "audit_logs_admin_insert" on public.audit_logs;
create policy "audit_logs_admin_insert" on public.audit_logs
  for insert with check (public.is_admin());

drop policy if exists "app_settings_select_all" on public.app_settings;
create policy "app_settings_select_all" on public.app_settings for select using (true);
drop policy if exists "app_settings_admin_all" on public.app_settings;
create policy "app_settings_admin_all" on public.app_settings for all using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- Explicit Table Grants (required for Supabase publishable keys)
-- Security is enforced by Row Level Security policies above.
-- public.question_answers stays STRICTLY revoked from clients.
-- ============================================================
grant usage on schema public to anon, authenticated;

-- Public read tables (RLS filters rows where applicable)
grant select on table
  public.categories,
  public.movies,
  public.questions,
  public.badges,
  public.seasons,
  public.tournaments,
  public.tournament_entries,
  public.announcements,
  public.adsterra_slots,
  public.daily_challenges,
  public.app_settings,
  public.profiles,
  public.user_badges
to anon, authenticated;

-- Authenticated user & admin tables (RLS restricts non-admins strictly)
grant select, insert, update, delete on table
  public.categories,
  public.movies,
  public.questions,
  public.badges,
  public.seasons,
  public.tournaments,
  public.tournament_entries,
  public.announcements,
  public.adsterra_slots,
  public.daily_challenges,
  public.app_settings,
  public.profiles,
  public.user_roles,
  public.user_badges,
  public.quiz_sessions,
  public.quiz_session_answers,
  public.xp_transactions,
  public.daily_spins,
  public.friendships,
  public.multiplayer_rooms,
  public.multiplayer_room_players,
  public.user_quiz_submissions,
  public.notifications,
  public.referrals,
  public.audit_logs
to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- NEVER expose answer keys to browser/anon/authenticated roles directly
revoke all on table public.question_answers from anon, authenticated;



-- CineQuiz Migration 0003: Atomic Reward Functions, Leaderboard Views & Seed Data

-- Grant admin strictly to the designated owner email (sahil.hussain.div@gmail.com)
create or replace function public.bootstrap_first_admin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if v_email <> 'sahil.hussain.div@gmail.com' then
    return false;
  end if;

  update public.user_roles set role = 'user' where user_id <> auth.uid() and role = 'admin';

  insert into public.user_roles (user_id, role, granted_by)
  values (auth.uid(), 'admin', auth.uid())
  on conflict (user_id) do update set role = 'admin', granted_by = auth.uid();

  insert into public.audit_logs (actor_id, actor_email, action, target_type, target_id, details)
  values (auth.uid(), v_email, 'admin.owner_granted', 'user_roles', auth.uid()::text, jsonb_build_object('owner', v_email));

  return true;
end;
$$;

-- Atomic XP + Coin award with idempotency key
create or replace function public.award_xp_and_coins(
  p_user_id uuid,
  p_source text,
  p_xp integer,
  p_coins integer,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns table(new_xp integer, new_coins integer, new_level integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_xp integer;
  v_coins integer;
  v_level integer;
begin
  if p_idempotency_key is not null then
    select id into v_existing from public.xp_transactions where idempotency_key = p_idempotency_key;
    if v_existing is not null then
      return query select p.xp, p.coins, p.level from public.profiles p where p.id = p_user_id;
      return;
    end if;
  end if;

  insert into public.xp_transactions (user_id, source, xp_delta, coin_delta, idempotency_key, metadata)
  values (p_user_id, p_source, p_xp, p_coins, p_idempotency_key, p_metadata);

  update public.profiles
  set
    xp = greatest(0, xp + p_xp),
    coins = greatest(0, coins + p_coins),
    level = greatest(1, floor(sqrt(greatest(0, xp + p_xp)::numeric / 100))::integer + 1),
    updated_at = now()
  where id = p_user_id
  returning xp, coins, level into v_xp, v_coins, v_level;

  return query select v_xp, v_coins, v_level;
end;
$$;

-- Atomic Daily Spin (server picks prize, enforces 1 spin/day)
create or replace function public.claim_daily_spin()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.daily_spins;
  v_roll numeric;
  v_label text;
  v_xp integer;
  v_coins integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_existing from public.daily_spins where user_id = v_uid and spin_date = current_date;
  if v_existing.id is not null then
    raise exception 'Daily spin already claimed today';
  end if;

  v_roll := random();
  if v_roll < 0.05 then
    v_label := '250 Coins Jackpot'; v_xp := 80; v_coins := 250;
  elsif v_roll < 0.20 then
    v_label := '120 XP Boost'; v_xp := 120; v_coins := 25;
  elsif v_roll < 0.40 then
    v_label := '100 Coins'; v_xp := 30; v_coins := 100;
  elsif v_roll < 0.65 then
    v_label := '60 XP + 40 Coins'; v_xp := 60; v_coins := 40;
  elsif v_roll < 0.85 then
    v_label := '50 Coins'; v_xp := 20; v_coins := 50;
  else
    v_label := '40 XP'; v_xp := 40; v_coins := 20;
  end if;

  insert into public.daily_spins (user_id, spin_date, prize_label, xp_awarded, coins_awarded)
  values (v_uid, current_date, v_label, v_xp, v_coins);

  perform public.award_xp_and_coins(
    v_uid,
    'daily_spin',
    v_xp,
    v_coins,
    'spin:' || v_uid::text || ':' || current_date::text,
    jsonb_build_object('prize', v_label)
  );

  return jsonb_build_object('prize_label', v_label, 'xp_awarded', v_xp, 'coins_awarded', v_coins);
end;
$$;

-- Leaderboard Views
create or replace view public.leaderboard_all_time as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_color,
  p.level,
  p.xp as score,
  p.streak_days,
  case when p.total_answered > 0 then round((p.total_correct::numeric / p.total_answered::numeric) * 100, 1) else 0 end as accuracy
from public.profiles p
order by p.xp desc
limit 100;

create or replace view public.leaderboard_daily as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_color,
  p.level,
  coalesce(sum(t.xp_delta), 0)::integer as score,
  p.streak_days
from public.profiles p
join public.xp_transactions t on t.user_id = p.id and t.created_at >= date_trunc('day', now())
group by p.id
order by score desc
limit 100;

create or replace view public.leaderboard_weekly as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_color,
  p.level,
  coalesce(sum(t.xp_delta), 0)::integer as score,
  p.streak_days
from public.profiles p
join public.xp_transactions t on t.user_id = p.id and t.created_at >= date_trunc('week', now())
group by p.id
order by score desc
limit 100;

create or replace view public.leaderboard_monthly as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_color,
  p.level,
  coalesce(sum(t.xp_delta), 0)::integer as score,
  p.streak_days
from public.profiles p
join public.xp_transactions t on t.user_id = p.id and t.created_at >= date_trunc('month', now())
group by p.id
order by score desc
limit 100;

-- Seed Core Data (Idempotent)
insert into public.categories (slug, name, description, sort_order) values
  ('sci-fi', 'Sci-Fi & Cyberpunk', 'Space odysseys, time loops, and dystopian futures.', 1),
  ('noir-thriller', 'Noir & Thrillers', 'Plot twists, detectives, and psychological suspense.', 2),
  ('classics', 'World Classics', 'Landmark cinema from Hollywood to Tokyo and Paris.', 3),
  ('blockbusters', 'Modern Blockbusters', 'Box-office hits, franchises, and cinematic universes.', 4),
  ('animation', 'Animation & Fantasy', 'Hand-drawn classics, Pixar worlds, and Studio Ghibli.', 5)
on conflict (slug) do nothing;

insert into public.badges (slug, name, description, icon_name, requirement_type, requirement_value, xp_bonus) values
  ('first-frame', 'First Frame', 'Complete your first CineQuiz session.', 'Film', 'quizzes_completed', 1, 50),
  ('sharp-eye', 'Sharp Eye', 'Answer 25 movie trivia questions correctly.', 'Eye', 'total_correct', 25, 100),
  ('box-office-streak', 'Streak Runner', 'Maintain a 7-day play streak.', 'Flame', 'streak_days', 7, 150),
  ('duel-victor', 'Duel Victor', 'Win a live 1v1 multiplayer battle.', 'Swords', 'mp_wins', 1, 120),
  ('director-cut', 'Director''s Cut', 'Have a community quiz approved by moderators.', 'Clapperboard', 'approved_submissions', 1, 200),
  ('cinephile-elite', 'Cinephile Elite', 'Reach Level 10.', 'Trophy', 'level', 10, 300)
on conflict (slug) do nothing;

insert into public.adsterra_slots (slot_key, name, placement, format, is_enabled) values
  ('home_banner', 'Arena Banner', 'inline', '728x90', false),
  ('post_quiz_card', 'Post-Quiz Native Slot', 'post_quiz', 'native', false),
  ('leaderboard_footer', 'Leaderboard Footer', 'footer', '728x90', false),
  ('sidebar_compact', 'Sidebar Compact Unit', 'sidebar', '300x250', false)
on conflict (slot_key) do nothing;

insert into public.seasons (slug, name, starts_at, ends_at, is_active) values
  ('season-01-premiere', 'Season 1: Midnight Premiere', now() - interval '7 days', now() + interval '53 days', true)
on conflict (slug) do nothing;

insert into public.app_settings (key, value) values
  ('branding', '{"appName": "CineQuiz", "tagline": "Competitive Movie Trivia Arena", "accentColor": "#F97316", "defaultLanguage": "en"}'::jsonb)
on conflict (key) do nothing;



-- ============================================================
-- 4. Full Backend RPC Functions (Zero Service-Role Key Needed!)
-- ============================================================

-- Add optional external_key column on questions so re-running setup_all.sql is 100% idempotent
alter table public.questions add column if not exists external_key text unique;

-- Public helper to check if any admin exists yet
create or replace function public.has_any_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where role = 'admin');
$$;

-- Start a server-authoritative quiz session (NEVER exposes correct_index or explanation!)
create or replace function public.start_quiz_session(
  p_mode public.quiz_mode,
  p_category_slug text default null,
  p_difficulty public.difficulty_level default null,
  p_limit integer default 6,
  p_is_daily boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cat_id uuid;
  v_q_ids uuid[];
  v_questions jsonb;
  v_session_id uuid;
begin
  if p_category_slug is not null and p_category_slug <> '' then
    select id into v_cat_id from public.categories where slug = p_category_slug limit 1;
  end if;

  with candidates as (
    select q.*
    from public.questions q
    where q.is_published = true
      and (p_is_daily = true or q.mode = p_mode)
      and (v_cat_id is null or q.category_id = v_cat_id)
      and (p_difficulty is null or q.difficulty = p_difficulty)
    order by case when p_is_daily then md5(current_date::text || q.id::text) else md5(gen_random_uuid()::text) end
    limit greatest(3, least(15, p_limit))
  )
  select
    array_agg(id),
    jsonb_agg(jsonb_build_object(
      'id', id,
      'category_slug', coalesce((select slug from public.categories c where c.id = candidates.category_id), 'general'),
      'mode', mode,
      'difficulty', difficulty,
      'language', language,
      'prompt', prompt,
      'media_clue', media_clue,
      'options', options,
      'xp_reward', xp_reward,
      'coin_reward', coin_reward,
      'time_limit_sec', time_limit_sec
    ))
  into v_q_ids, v_questions
  from candidates;

  if v_q_ids is null or array_length(v_q_ids, 1) is null then
    raise exception 'No published questions available for this filter';
  end if;

  if v_uid is not null then
    insert into public.quiz_sessions (user_id, mode, category_id, question_ids, total_questions)
    values (v_uid, p_mode, v_cat_id, v_q_ids, array_length(v_q_ids, 1))
    returning id into v_session_id;
  else
    v_session_id := gen_random_uuid();
  end if;

  return jsonb_build_object(
    'sessionId', v_session_id,
    'mode', p_mode,
    'categorySlug', p_category_slug,
    'questions', coalesce(v_questions, '[]'::jsonb),
    'startedAt', now()
  );
end;
$$;

-- Verify answer strictly inside PostgreSQL against isolated question_answers
create or replace function public.check_quiz_answer(
  p_session_id uuid,
  p_question_id uuid,
  p_selected_index integer,
  p_response_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_q public.questions;
  v_a public.question_answers;
  v_is_correct boolean;
  v_speed_ratio numeric;
  v_points integer;
  v_xp integer;
  v_coins integer;
begin
  select * into v_q from public.questions where id = p_question_id;
  if v_q.id is null then
    raise exception 'Question not found';
  end if;

  select * into v_a from public.question_answers where question_id = p_question_id;
  if v_a.question_id is null then
    raise exception 'Answer key missing for question';
  end if;

  v_is_correct := (p_selected_index = v_a.correct_index);
  v_speed_ratio := greatest(0, 1 - (greatest(0, p_response_ms)::numeric / greatest(1000, v_q.time_limit_sec * 1000)::numeric));
  v_points := case when v_is_correct then round(100 + v_speed_ratio * 100)::integer else 0 end;
  v_xp := case when v_is_correct then v_q.xp_reward else 4 end;
  v_coins := case when v_is_correct then v_q.coin_reward else 0 end;

  if v_uid is not null then
    insert into public.quiz_session_answers (session_id, question_id, selected_index, is_correct, response_ms, points_awarded)
    select s.id, p_question_id, greatest(-1, least(3, p_selected_index)), v_is_correct, greatest(0, p_response_ms), v_points
    from public.quiz_sessions s
    where s.id = p_session_id and s.user_id = v_uid
    on conflict (session_id, question_id) do nothing;
  end if;

  return jsonb_build_object(
    'questionId', p_question_id,
    'selectedIndex', p_selected_index,
    'isCorrect', v_is_correct,
    'correctIndex', v_a.correct_index,
    'explanation', v_a.explanation,
    'pointsAwarded', v_points,
    'xpAwarded', v_xp,
    'coinsAwarded', v_coins
  );
end;
$$;

-- Multiplayer answer check (keeps correct answers hidden until guessed)
create or replace function public.check_multiplayer_answer(
  p_question_id uuid,
  p_selected_index integer,
  p_response_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q public.questions;
  v_a public.question_answers;
  v_is_correct boolean;
  v_speed_ratio numeric;
  v_points integer;
begin
  select * into v_q from public.questions where id = p_question_id;
  select * into v_a from public.question_answers where question_id = p_question_id;
  if v_q.id is null or v_a.question_id is null then
    raise exception 'Question not found';
  end if;
  v_is_correct := (p_selected_index = v_a.correct_index);
  v_speed_ratio := greatest(0, 1 - (greatest(0, p_response_ms)::numeric / greatest(1000, v_q.time_limit_sec * 1000)::numeric));
  v_points := case when v_is_correct then round(100 + v_speed_ratio * 100)::integer else 0 end;
  return jsonb_build_object('isCorrect', v_is_correct, 'correctIndex', v_a.correct_index, 'points', v_points, 'explanation', v_a.explanation);
end;
$$;

-- Lifeline coin deduction inside PostgreSQL
create or replace function public.use_quiz_lifeline(
  p_session_id uuid,
  p_question_id uuid,
  p_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cost integer;
  v_coins integer;
  v_correct integer;
  v_removed jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  v_cost := case p_type when 'fifty_fifty' then 20 when 'skip' then 25 when 'freeze' then 15 else 0 end;
  if v_cost = 0 then raise exception 'Invalid lifeline type'; end if;

  update public.profiles
  set coins = coins - v_cost, updated_at = now()
  where id = v_uid and coins >= v_cost
  returning coins into v_coins;

  if v_coins is null then raise exception 'Insufficient coins'; end if;

  if p_type = 'fifty_fifty' then
    select correct_index into v_correct from public.question_answers where question_id = p_question_id;
    select coalesce(jsonb_agg(idx), '[]'::jsonb) into v_removed
    from (select idx from unnest(array[0,1,2,3]) as idx where idx <> v_correct order by random() limit 2) t;
  end if;

  return jsonb_build_object(
    'type', p_type,
    'coinsSpent', v_cost,
    'remainingCoins', v_coins,
    'removedIndices', v_removed,
    'extraSeconds', case when p_type = 'freeze' then 10 else 0 end
  );
end;
$$;

-- Atomic quiz completion + rewards + badge unlocks
create or replace function public.finish_quiz_session(
  p_session_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.quiz_sessions;
  v_correct integer := 0;
  v_score integer := 0;
  v_xp integer := 0;
  v_coins integer := 0;
  v_new_xp integer;
  v_new_coins integer;
  v_new_level integer;
  v_streak integer;
  v_unlocked text[] := '{}';
  v_b record;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_s from public.quiz_sessions where id = p_session_id and user_id = v_uid;
  if v_s.id is null then raise exception 'Session not found'; end if;

  if v_s.completed_at is not null then
    select xp, coins, level, streak_days into v_new_xp, v_new_coins, v_new_level, v_streak from public.profiles where id = v_uid;
    return jsonb_build_object(
      'sessionId', v_s.id, 'mode', v_s.mode, 'totalQuestions', v_s.total_questions,
      'correctCount', v_s.correct_count,
      'accuracy', case when v_s.total_questions > 0 then round((v_s.correct_count::numeric / v_s.total_questions::numeric) * 100) else 0 end,
      'score', v_s.score, 'xpEarned', v_s.xp_earned, 'coinsEarned', v_s.coins_earned,
      'newXp', v_new_xp, 'newCoins', v_new_coins, 'newLevel', v_new_level,
      'streakDays', v_streak, 'newlyUnlockedBadges', '[]'::jsonb
    );
  end if;

  select
    coalesce(sum(case when sa.is_correct then 1 else 0 end), 0)::integer,
    coalesce(sum(sa.points_awarded), 0)::integer,
    coalesce(sum(case when sa.is_correct then q.xp_reward else 4 end), 0)::integer,
    coalesce(sum(case when sa.is_correct then q.coin_reward else 0 end), 0)::integer
  into v_correct, v_score, v_xp, v_coins
  from public.quiz_session_answers sa
  join public.questions q on q.id = sa.question_id
  where sa.session_id = v_s.id;

  update public.quiz_sessions
  set score = v_score, correct_count = v_correct, xp_earned = v_xp, coins_earned = v_coins,
      idempotency_key = p_idempotency_key, completed_at = now()
  where id = v_s.id;

  update public.profiles
  set
    total_correct = total_correct + v_correct,
    total_answered = total_answered + v_s.total_questions,
    quizzes_completed = quizzes_completed + 1,
    streak_days = case
      when last_played_date = current_date then greatest(1, streak_days)
      when last_played_date = current_date - 1 then streak_days + 1
      else 1
    end,
    last_played_date = current_date
  where id = v_uid
  returning streak_days into v_streak;

  select r.new_xp, r.new_coins, r.new_level into v_new_xp, v_new_coins, v_new_level
  from public.award_xp_and_coins(v_uid, 'quiz:' || v_s.mode::text, v_xp, v_coins, p_idempotency_key, jsonb_build_object('session_id', v_s.id)) r;

  -- Check badges
  for v_b in select * from public.badges loop
    if not exists (select 1 from public.user_badges where user_id = v_uid and badge_id = v_b.id) then
      if (v_b.requirement_type = 'quizzes_completed' and (select quizzes_completed from public.profiles where id = v_uid) >= v_b.requirement_value)
         or (v_b.requirement_type = 'total_correct' and (select total_correct from public.profiles where id = v_uid) >= v_b.requirement_value)
         or (v_b.requirement_type = 'streak_days' and v_streak >= v_b.requirement_value)
         or (v_b.requirement_type = 'level' and v_new_level >= v_b.requirement_value) then
        insert into public.user_badges (user_id, badge_id) values (v_uid, v_b.id) on conflict do nothing;
        v_unlocked := array_append(v_unlocked, v_b.slug);
        perform public.award_xp_and_coins(v_uid, 'badge:' || v_b.slug, v_b.xp_bonus, 0, 'badge:' || v_uid::text || ':' || v_b.slug);
      end if;
    end if;
  end loop;

  select xp, coins, level into v_new_xp, v_new_coins, v_new_level from public.profiles where id = v_uid;

  return jsonb_build_object(
    'sessionId', v_s.id, 'mode', v_s.mode, 'totalQuestions', v_s.total_questions,
    'correctCount', v_correct,
    'accuracy', case when v_s.total_questions > 0 then round((v_correct::numeric / v_s.total_questions::numeric) * 100) else 0 end,
    'score', v_score, 'xpEarned', v_xp, 'coinsEarned', v_coins,
    'newXp', v_new_xp, 'newCoins', v_new_coins, 'newLevel', v_new_level,
    'streakDays', v_streak, 'newlyUnlockedBadges', to_jsonb(v_unlocked)
  );
end;
$$;

-- Join tournament atomically
create or replace function public.join_tournament(p_tournament_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_coins integer;
  v_count integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_t from public.tournaments where id = p_tournament_id;
  if v_t.id is null then raise exception 'Tournament not found'; end if;

  if exists (select 1 from public.tournament_entries where tournament_id = p_tournament_id and user_id = v_uid) then
    select coins into v_coins from public.profiles where id = v_uid;
    select count(*)::integer into v_count from public.tournament_entries where tournament_id = p_tournament_id;
    return jsonb_build_object('joined', true, 'coins', v_coins, 'participant_count', v_count);
  end if;

  if v_t.entry_fee_coins > 0 then
    update public.profiles set coins = coins - v_t.entry_fee_coins where id = v_uid and coins >= v_t.entry_fee_coins returning coins into v_coins;
    if v_coins is null then raise exception 'Insufficient coins'; end if;
  else
    select coins into v_coins from public.profiles where id = v_uid;
  end if;

  insert into public.tournament_entries (tournament_id, user_id) values (p_tournament_id, v_uid) on conflict do nothing;
  select count(*)::integer into v_count from public.tournament_entries where tournament_id = p_tournament_id;
  return jsonb_build_object('joined', true, 'coins', v_coins, 'participant_count', v_count);
end;
$$;

-- Admin: create question + isolated answer key atomically
create or replace function public.admin_create_question(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat_id uuid;
  v_qid uuid;
begin
  if not public.is_admin() then raise exception 'Admin role required'; end if;
  select id into v_cat_id from public.categories where slug = (p_payload->>'category_slug') limit 1;

  insert into public.questions (
    category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published, created_by
  )
  values (
    v_cat_id,
    (p_payload->>'mode')::public.quiz_mode,
    coalesce((p_payload->>'difficulty')::public.difficulty_level, 'medium'),
    coalesce(p_payload->>'language', 'en'),
    p_payload->>'prompt',
    nullif(p_payload->>'media_clue', ''),
    p_payload->'options',
    coalesce((p_payload->>'xp_reward')::integer, 25),
    coalesce((p_payload->>'coin_reward')::integer, 10),
    coalesce((p_payload->>'time_limit_sec')::integer, 18),
    coalesce((p_payload->>'is_published')::boolean, true),
    auth.uid()
  )
  returning id into v_qid;

  insert into public.question_answers (question_id, correct_index, explanation)
  values (v_qid, (p_payload->>'correct_index')::smallint, coalesce(p_payload->>'explanation', ''));

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'question.create', 'questions', v_qid::text, jsonb_build_object('mode', p_payload->>'mode'));

  return jsonb_build_object('id', v_qid);
end;
$$;

-- Admin: bulk import MCQ batch with deduplication
create or replace function public.admin_bulk_import_questions(p_questions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_imported integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_admin() then raise exception 'Admin role required'; end if;
  for v_item in select * from jsonb_array_elements(p_questions) loop
    if exists (select 1 from public.questions where lower(trim(prompt)) = lower(trim(v_item->>'prompt'))) then
      v_skipped := v_skipped + 1;
    else
      perform public.admin_create_question(v_item);
      v_imported := v_imported + 1;
    end if;
  end loop;
  insert into public.audit_logs (actor_id, action, target_type, details)
  values (auth.uid(), 'question.bulk_import', 'questions', jsonb_build_object('imported', v_imported, 'skipped', v_skipped));
  return jsonb_build_object('imported', v_imported, 'skippedDuplicates', v_skipped);
end;
$$;

-- Admin: review user-submitted quiz (auto-publishes + rewards author on approval)
create or replace function public.admin_review_submission(
  p_submission_id uuid,
  p_status public.submission_status,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.user_quiz_submissions;
  v_cat_id uuid;
  v_qid uuid;
begin
  if not public.is_moderator() then raise exception 'Moderator or admin role required'; end if;
  select * into v_sub from public.user_quiz_submissions where id = p_submission_id;
  if v_sub.id is null then raise exception 'Submission not found'; end if;

  update public.user_quiz_submissions
  set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_submission_id;

  if p_status = 'approved' and v_sub.status <> 'approved' then
    select id into v_cat_id from public.categories where slug = v_sub.category_slug limit 1;
    insert into public.questions (category_id, mode, difficulty, language, prompt, media_clue, options, is_published, created_by)
    values (v_cat_id, v_sub.mode, v_sub.difficulty, v_sub.language, v_sub.prompt, v_sub.media_clue, v_sub.options, true, v_sub.author_id)
    returning id into v_qid;

    insert into public.question_answers (question_id, correct_index, explanation)
    values (v_qid, v_sub.correct_index, v_sub.explanation);

    perform public.award_xp_and_coins(v_sub.author_id, 'ugc_approved', 200, 50, 'ugc:' || v_sub.id::text);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id)
  values (auth.uid(), 'submission.' || p_status::text, 'user_quiz_submissions', p_submission_id::text);

  return jsonb_build_object('id', p_submission_id, 'status', p_status);
end;
$$;


-- ============================================================
-- 5. Complete Starter Seed (Movies, Tournaments, Announcements, 32 Questions)
-- ============================================================

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Inception', 2010, 'Christopher Nolan', 'en'
from public.categories c where c.slug = 'sci-fi'
and not exists (select 1 from public.movies where title = 'Inception' and release_year = 2010);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Blade Runner 2049', 2017, 'Denis Villeneuve', 'en'
from public.categories c where c.slug = 'sci-fi'
and not exists (select 1 from public.movies where title = 'Blade Runner 2049' and release_year = 2017);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Interstellar', 2014, 'Christopher Nolan', 'en'
from public.categories c where c.slug = 'sci-fi'
and not exists (select 1 from public.movies where title = 'Interstellar' and release_year = 2014);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Parasite', 2019, 'Bong Joon-ho', 'ko'
from public.categories c where c.slug = 'noir-thriller'
and not exists (select 1 from public.movies where title = 'Parasite' and release_year = 2019);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Se7en', 1995, 'David Fincher', 'en'
from public.categories c where c.slug = 'noir-thriller'
and not exists (select 1 from public.movies where title = 'Se7en' and release_year = 1995);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'The Godfather', 1972, 'Francis Ford Coppola', 'en'
from public.categories c where c.slug = 'classics'
and not exists (select 1 from public.movies where title = 'The Godfather' and release_year = 1972);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Seven Samurai', 1954, 'Akira Kurosawa', 'ja'
from public.categories c where c.slug = 'classics'
and not exists (select 1 from public.movies where title = 'Seven Samurai' and release_year = 1954);

insert into public.movies (category_id, title, release_year, director, language)
select c.id, 'Spirited Away', 2001, 'Hayao Miyazaki', 'ja'
from public.categories c where c.slug = 'animation'
and not exists (select 1 from public.movies where title = 'Spirited Away' and release_year = 2001);


insert into public.announcements (title, body, kind, is_active)
select 'Season 1: Midnight Premiere is live', 'Climb the seasonal ladder across MCQ, Emoji, Poster, Dialogue, and Timeline modes to earn exclusive badges.', 'event', true
where not exists (select 1 from public.announcements where title = 'Season 1: Midnight Premiere is live');

insert into public.announcements (title, body, kind, is_active)
select 'Community submissions open', 'Write original movie trivia questions. Approved entries earn the Director’s Cut badge and bonus coins.', 'shoutout', true
where not exists (select 1 from public.announcements where title = 'Community submissions open');


insert into public.tournaments (season_id, title, description, mode, entry_fee_coins, prize_xp, prize_coins, max_participants, starts_at, ends_at, status)
select s.id, 'Midnight Sci-Fi Cup', 'Fast-paced 10-round showdown covering classic and modern sci-fi cinema.', 'mcq'::public.quiz_mode, 0, 600, 350, 64, '2026-12-21T21:27:52.831Z'::timestamptz, '2026-12-28T21:27:52.831Z'::timestamptz, 'live'
from public.seasons s where s.slug = 'season-01-premiere'
and not exists (select 1 from public.tournaments where title = 'Midnight Sci-Fi Cup');

insert into public.tournaments (season_id, title, description, mode, entry_fee_coins, prize_xp, prize_coins, max_participants, starts_at, ends_at, status)
select s.id, 'Golden Era Dialogue Sprint', 'Identify iconic quotes from noir, drama, and world cinema before the buzzer.', 'dialogue'::public.quiz_mode, 40, 800, 500, 32, '2026-12-23T21:27:52.831Z'::timestamptz, '2026-12-30T21:27:52.831Z'::timestamptz, 'open'
from public.seasons s where s.slug = 'season-01-premiere'
and not exists (select 1 from public.tournaments where title = 'Golden Era Dialogue Sprint');

insert into public.tournaments (season_id, title, description, mode, entry_fee_coins, prize_xp, prize_coins, max_participants, starts_at, ends_at, status)
select s.id, 'Directors Timeline Masters', 'Order landmark releases correctly across seven decades of filmmaking.', 'timeline'::public.quiz_mode, 60, 1000, 750, 32, '2026-12-26T21:27:52.831Z'::timestamptz, '2027-01-03T21:27:52.831Z'::timestamptz, 'upcoming'
from public.seasons s where s.slug = 'season-01-premiere'
and not exists (select 1 from public.tournaments where title = 'Directors Timeline Masters');


with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-1',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'mcq'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Who directed the 2010 mind-bending heist film Inception?',
    null,
    '["Denis Villeneuve","Christopher Nolan","Ridley Scott","Alex Garland"]'::jsonb,
    20,
    10,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Christopher Nolan wrote and directed Inception (2010).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-2',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'mcq'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Which film won Best Picture at the 2020 Academy Awards, becoming the first non-English winner?',
    null,
    '["Roma","Shoplifters","Parasite","Drive My Car"]'::jsonb,
    25,
    12,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 2, 'Bong Joon-ho’s Parasite swept Best Picture, Director, Screenplay, and International Feature.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-3',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'mcq'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Who served as cinematographer on Blade Runner 2049, winning his first Academy Award?',
    null,
    '["Hoyte van Hoytema","Roger Deakins","Emmanuel Lubezki","Greig Fraser"]'::jsonb,
    35,
    18,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Roger Deakins won his first Oscar after 14 nominations for Blade Runner 2049.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-4',
    (select id from public.categories where slug = 'classics' limit 1),
    'mcq'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'In Akira Kurosawa’s Rashomon, how many conflicting accounts describe the crime in the forest?',
    null,
    '["Two","Three","Four","Five"]'::jsonb,
    30,
    15,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 2, 'Four witnesses — the bandit, the wife, the samurai (via medium), and the woodcutter — tell conflicting stories.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-5',
    (select id from public.categories where slug = 'animation' limit 1),
    'mcq'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which Studio Ghibli film won the Academy Award for Best Animated Feature in 2003?',
    null,
    '["Princess Mononoke","My Neighbor Totoro","Spirited Away","Howl’s Moving Castle"]'::jsonb,
    20,
    10,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 2, 'Spirited Away became the first hand-drawn, non-English animated film to win the Oscar.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-6',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'mcq'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Who composed the haunting synth-heavy score for Dune (2021) and Interstellar (2014)?',
    null,
    '["Johann Johannsson","Hans Zimmer","Ludwig Goransson","Trent Reznor"]'::jsonb,
    25,
    12,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Hans Zimmer composed both scores, winning his second Oscar for Dune.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-7',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'mcq'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Which Alfred Hitchcock film famously uses a vertigo-inducing dolly zoom shot in a bell tower?',
    null,
    '["Rear Window","Vertigo","North by Northwest","Psycho"]'::jsonb,
    30,
    15,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Second-unit cameraman Irmin Roberts pioneered the dolly zoom technique for Vertigo (1958).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-mcq-8',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'mcq'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'What is the name of the fictional metal used in Black Panther’s Wakanda?',
    null,
    '["Adamantium","Vibranium","Mithril","Unobtanium"]'::jsonb,
    20,
    10,
    15,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Wakanda’s technology is powered by a meteorite deposit of Vibranium.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-1',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'emoji'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Decode the film from this emoji sequence:',
    '🚀 🕳️ ⏳ 📚',
    '["Gravity","Interstellar","Arrival","The Martian"]'::jsonb,
    25,
    12,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'A deep-space wormhole journey, time dilation, and a tesseract behind a bookshelf — Interstellar.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-2',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'emoji'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which movie matches these emojis?',
    '🚢 🧊 💎 💔',
    '["The Poseidon Adventure","Titanic","Life of Pi","The Abyss"]'::jsonb,
    20,
    10,
    15,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The doomed liner, iceberg, Heart of the Ocean diamond, and romance — Titanic (1997).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-3',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'emoji'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Identify the thriller described by these clues:',
    '🏠 🍑 🌧️ 🪜',
    '["Knives Out","Parasite","Get Out","Memories of Murder"]'::jsonb,
    25,
    14,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The luxury house, peach allergy, torrential rainstorm, and hidden basement stairs — Parasite.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-4',
    (select id from public.categories where slug = 'animation' limit 1),
    'emoji'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which animated adventure do these emojis represent?',
    '🎈 🏠 👴 🐕',
    '["Up","Soul","Ratatouille","Inside Out"]'::jsonb,
    20,
    10,
    15,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 0, 'Carl ties thousands of balloons to his house alongside Dug the dog in Pixar’s Up (2009).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-5',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'emoji'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Decode this dystopian classic:',
    '💊 🔴 🔵 🕶️',
    '["Minority Report","The Matrix","Equilibrium","Total Recall"]'::jsonb,
    25,
    12,
    16,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The red pill or blue pill choice offered to Neo in The Matrix (1999).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-emj-6',
    (select id from public.categories where slug = 'classics' limit 1),
    'emoji'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Which iconic film matches this sequence?',
    '🏨 🪓 ❄️ 👯',
    '["Fargo","The Shining","Misery","The Thing"]'::jsonb,
    30,
    16,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The Overlook Hotel, axe, frozen maze, and twin sisters — Stanley Kubrick’s The Shining.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-1',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'poster'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Visual Clue: A lone silhouetted detective under glowing streetlamps in endless acid rain. Which neo-noir masterpiece pioneered this look?',
    '/src/assets/images/mode_poster_mystery_1797964658537.jpg',
    '["Chinatown","Blade Runner","The Third Man","Sin City"]'::jsonb,
    25,
    14,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Ridley Scott’s Blade Runner (1982) defined rain-drenched neo-noir cinematography.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-2',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'poster'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Visual Clue: An astronaut silhouette staring out an arched viewport at a blazing solar eclipse. Which film echoes this frame?',
    '/src/assets/images/cat_scifi_cinema_1797964657902.jpg',
    '["Sunshine","First Man","Moon","Contact"]'::jsonb,
    25,
    14,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 0, 'Danny Boyle’s Sunshine (2007) centers on a crew inside an observation room facing the dying sun.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-3',
    (select id from public.categories where slug = 'classics' limit 1),
    'poster'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Visual Clue: A glowing beam cutting across velvet seats in an empty theater. Which Oscar winner celebrates the magic of the projection booth?',
    '/src/assets/images/hero_cinequiz_arena_1797964659668.jpg',
    '["Cinema Paradiso","The Artist","Sunset Boulevard","La La Land"]'::jsonb,
    30,
    15,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 0, 'Giuseppe Tornatore’s Cinema Paradiso (1988) follows a boy befriending a Sicilian projectionist.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-4',
    (select id from public.categories where slug = 'classics' limit 1),
    'poster'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Visual Clue: Coiled 35mm celluloid reels on slate. Which silent-era documentary famously opens inside a spinning projector booth?',
    '/src/assets/images/mode_timeline_reels_1797964658522.jpg',
    '["Nanook of the North","Man with a Movie Camera","Metropolis","Modern Times"]'::jsonb,
    35,
    18,
    22,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Dziga Vertov’s 1929 experimental documentary showcases the camera, editor, and projectionist.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-5',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'poster'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Visual Clue: A classic brushed-metal condenser mic and warm desk lamp. Which 1974 thriller centers on an audio surveillance expert?',
    '/src/assets/images/mode_dialogue_booth_1797964660272.jpg',
    '["The Conversation","Blow Out","All the President’s Men","Klute"]'::jsonb,
    30,
    16,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 0, 'Francis Ford Coppola’s The Conversation stars Gene Hackman as obsessed wiretapper Harry Caul.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-pos-6',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'poster'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Visual Clue: A minimalist obsidian lens trophy. Which festival awards the prestigious Palme d’Or?',
    '/src/assets/images/mode_tournament_trophy_1797964658926.jpg',
    '["Venice Film Festival","Cannes Film Festival","Berlinale","Sundance"]'::jsonb,
    20,
    10,
    16,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The Palme d’Or is the highest prize awarded at the Cannes Film Festival in France.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-1',
    (select id from public.categories where slug = 'classics' limit 1),
    'dialogue'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which film features this iconic line?',
    '“Here’s looking at you, kid.”',
    '["Gone with the Wind","Casablanca","Citizen Kane","The Maltese Falcon"]'::jsonb,
    20,
    10,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Humphrey Bogart famously delivers this line as Rick Blaine in Casablanca (1942).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-2',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'dialogue'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Name the movie that ends a monologue with these words:',
    '“All those moments will be lost in time, like tears in rain.”',
    '["Alien","Blade Runner","Ex Machina","Gattaca"]'::jsonb,
    30,
    15,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Rutger Hauer improvised the unforgettable “tears in rain” line in Blade Runner (1982).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-3',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'dialogue'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Which crime classic includes this chilling line?',
    '“The greatest trick the devil ever pulled was convincing the world he didn’t exist.”',
    '["Goodfellas","The Usual Suspects","Heat","L.A. Confidential"]'::jsonb,
    25,
    14,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Spoken by Roger “Verbal” Kint in Bryan Singer’s The Usual Suspects (1995).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-4',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'dialogue'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Identify the film from this quote:',
    '“Why so serious?”',
    '["Fight Club","The Dark Knight","Joker","Pulp Fiction"]'::jsonb,
    20,
    10,
    15,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Heath Ledger’s Joker delivers this line repeatedly in The Dark Knight (2008).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-5',
    (select id from public.categories where slug = 'classics' limit 1),
    'dialogue'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Which film contains this quiet farewell?',
    '“Nobody’s perfect.”',
    '["The Apartment","Some Like It Hot","Double Indemnity","Sunset Boulevard"]'::jsonb,
    30,
    16,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The closing line of Billy Wilder’s comedy classic Some Like It Hot (1959).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-dlg-6',
    (select id from public.categories where slug = 'animation' limit 1),
    'dialogue'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which Pixar feature opens with this unforgettable advice?',
    '“Anyone can cook.”',
    '["Brave","Ratatouille","Luca","Coco"]'::jsonb,
    20,
    10,
    15,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Chef Auguste Gusteau’s motto drives Remy’s dream in Ratatouille (2007).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-1',
    (select id from public.categories where slug = 'sci-fi' limit 1),
    'timeline'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Which sci-fi landmark was released FIRST?',
    '1968 – 1982 Release Window',
    '["Star Wars: A New Hope","2001: A Space Odyssey","Alien","Close Encounters of the Third Kind"]'::jsonb,
    25,
    12,
    20,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, '2001: A Space Odyssey premiered in 1968, nearly a decade before Star Wars (1977).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-2',
    (select id from public.categories where slug = 'classics' limit 1),
    'timeline'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Which of these Best Picture winners premiered EARLIEST?',
    '1970s – 1990s Timeline',
    '["The Silence of the Lambs","The Godfather Part II","One Flew Over the Cuckoo’s Nest","Amadeus"]'::jsonb,
    35,
    18,
    22,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'The Godfather Part II won for 1974, ahead of Cuckoo’s Nest (1975), Amadeus (1984), and Lambs (1991).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-3',
    (select id from public.categories where slug = 'blockbusters' limit 1),
    'timeline'::public.quiz_mode,
    'easy'::public.difficulty_level,
    'en',
    'Which Christopher Nolan film was released between The Dark Knight (2008) and The Dark Knight Rises (2012)?',
    '2008 → ? → 2012',
    '["The Prestige","Inception","Interstellar","Memento"]'::jsonb,
    20,
    10,
    16,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Inception released in July 2010 right between the two Batman sequels.' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-4',
    (select id from public.categories where slug = 'animation' limit 1),
    'timeline'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Place Pixar’s films in order: which came IMMEDIATELY after Toy Story (1995)?',
    '1995 → ? → 1999',
    '["Monsters, Inc.","A Bug’s Life","Finding Nemo","The Incredibles"]'::jsonb,
    25,
    12,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'A Bug’s Life (1998) was Pixar’s second feature film before Toy Story 2 (1999).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-5',
    (select id from public.categories where slug = 'noir-thriller' limit 1),
    'timeline'::public.quiz_mode,
    'medium'::public.difficulty_level,
    'en',
    'Which David Fincher thriller arrived in 1995?',
    '1995 Release',
    '["Fight Club","Se7en","Zodiac","Gone Girl"]'::jsonb,
    25,
    12,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Se7en premiered in 1995, followed by Fight Club (1999), Zodiac (2007), and Gone Girl (2014).' from inserted_q
on conflict (question_id) do nothing;

with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    'q-tml-6',
    (select id from public.categories where slug = 'classics' limit 1),
    'timeline'::public.quiz_mode,
    'hard'::public.difficulty_level,
    'en',
    'Which movie was released in 1994 — often called cinema’s greatest single year?',
    '1994 Milestone',
    '["Fargo","Pulp Fiction","Goodfellas","Heat"]'::jsonb,
    30,
    15,
    18,
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, 1, 'Pulp Fiction, The Shawshank Redemption, and Forrest Gump all premiered in 1994.' from inserted_q
on conflict (question_id) do nothing;

-- Lock admin role exclusively to sahil.hussain.div@gmail.com (idempotent)
update public.user_roles set role = 'user'::public.app_role where role = 'admin'::public.app_role;
insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where lower(email) = 'sahil.hussain.div@gmail.com'
on conflict (user_id) do update set role = 'admin'::public.app_role;

-- Grant SELECT on leaderboard views to anon/authenticated
grant select on table
  public.leaderboard_all_time,
  public.leaderboard_daily,
  public.leaderboard_weekly,
  public.leaderboard_monthly
to anon, authenticated;

-- Grant RPC execution rights safely to anon/authenticated roles
grant execute on function public.has_any_admin() to anon, authenticated;
grant execute on function public.start_quiz_session(public.quiz_mode, text, public.difficulty_level, integer, boolean) to anon, authenticated;
grant execute on function public.check_quiz_answer(uuid, uuid, integer, integer) to anon, authenticated;
grant execute on function public.check_multiplayer_answer(uuid, integer, integer) to anon, authenticated;
grant execute on function public.bootstrap_first_admin() to authenticated;
grant execute on function public.claim_daily_spin() to authenticated;
grant execute on function public.use_quiz_lifeline(uuid, uuid, text) to authenticated;
grant execute on function public.finish_quiz_session(uuid, text) to authenticated;
grant execute on function public.join_tournament(uuid) to authenticated;
grant execute on function public.admin_create_question(jsonb) to authenticated;
grant execute on function public.admin_review_submission(uuid, public.submission_status, text) to authenticated;

-- CineQuiz Migration 0004: Bulk Import Batches & Rollback, Ad Placement Rules,
-- Spin Direct-Link Settings, Home Featured Category, Unique Signup Usernames,
-- and Admin-Only User Directory (email hidden from public views).

-- 1. Import batch tracking for safe bulk rollback / undo
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  label text not null default 'Bulk Import',
  category_slug text,
  mode text,
  imported_count integer not null default 0,
  skipped_count integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.import_batches enable row level security;
drop policy if exists "import_batches_admin_all" on public.import_batches;
create policy "import_batches_admin_all" on public.import_batches
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on table public.import_batches to authenticated;

alter table public.questions
  add column if not exists import_batch_id uuid references public.import_batches(id) on delete set null;

create index if not exists idx_questions_import_batch on public.questions (import_batch_id);

-- 2. Per-section ad banner placement permissions
alter table public.adsterra_slots
  add column if not exists target_pages text[] not null default array['home', 'play', 'leaderboard']::text[];

-- Backfill sensible defaults matching each slot's placement
update public.adsterra_slots set target_pages = array['home']::text[]
  where slot_key = 'home_banner' and (target_pages is null or array_length(target_pages, 1) is null);
update public.adsterra_slots set target_pages = array['play']::text[]
  where slot_key = 'post_quiz_card' and (target_pages is null or array_length(target_pages, 1) is null);
update public.adsterra_slots set target_pages = array['leaderboard']::text[]
  where slot_key = 'leaderboard_footer' and (target_pages is null or array_length(target_pages, 1) is null);

-- 3. Featured Home top category flag
alter table public.categories
  add column if not exists is_featured boolean not null default false;

-- 4. Default Spin Direct-Link ad setting inside app_settings (admin configurable)
insert into public.app_settings (key, value)
values ('ads', '{"spin_direct_link_url":""}'::jsonb)
on conflict (key) do nothing;

-- 5. Respect unique user-chosen username on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested text;
  final_username text;
  assigned_role public.app_role;
begin
  requested := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', ''), '[^a-zA-Z0-9_]', '', 'g'));
  if char_length(requested) >= 3 then
    requested := left(requested, 20);
    if exists (select 1 from public.profiles where lower(username) = requested) then
      final_username := left(requested, 14) || '_' || substr(encode(gen_random_bytes(3), 'hex'), 1, 5);
    else
      final_username := requested;
    end if;
  else
    requested := lower(regexp_replace(split_part(new.email, '@', 1), '[^a-zA-Z0-9_]', '', 'g'));
    if char_length(requested) < 3 then requested := 'player'; end if;
    final_username := left(requested, 14) || '_' || substr(encode(gen_random_bytes(3), 'hex'), 1, 5);
  end if;

  assigned_role := case
    when lower(new.email) = 'sahil.hussain.div@gmail.com' then 'admin'::public.app_role
    else 'user'::public.app_role
  end;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), final_username)
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, assigned_role)
  on conflict (user_id) do update set role = assigned_role;

  return new;
end;
$$;

-- Safe public username availability check (exposes ZERO email or profile data)
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(regexp_replace(coalesce(p_username, ''), '[^a-zA-Z0-9_]', '', 'g'))
  );
$$;

-- Allow signed-in users to update their own unique username
create or replace function public.update_my_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := lower(regexp_replace(coalesce(p_username, ''), '[^a-zA-Z0-9_]', '', 'g'));
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_clean) < 3 or char_length(v_clean) > 20 then
    raise exception 'Username must be 3-20 letters, numbers, or underscores';
  end if;
  if exists (select 1 from public.profiles where lower(username) = v_clean and id <> v_uid) then
    raise exception 'Username is already taken';
  end if;
  update public.profiles set username = v_clean, updated_at = now() where id = v_uid;
  return v_clean;
end;
$$;

-- 6. Admin-only User Directory (joins auth.users so ONLY admin sees email addresses)
create or replace function public.admin_list_users()
returns table(
  id uuid,
  email text,
  username text,
  display_name text,
  avatar_color text,
  level integer,
  xp integer,
  coins integer,
  streak_days integer,
  quizzes_completed integer,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin role required';
  end if;
  return query
  select
    p.id,
    u.email::text,
    p.username,
    p.display_name,
    p.avatar_color,
    p.level,
    p.xp,
    p.coins,
    p.streak_days,
    p.quizzes_completed,
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  order by p.xp desc, p.created_at desc
  limit 500;
end;
$$;

-- 7. Pin a category to the top featured spot on Home Page
create or replace function public.admin_set_featured_category(p_category_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat public.categories;
begin
  if not public.is_admin() then raise exception 'Admin role required'; end if;
  select * into v_cat from public.categories where id = p_category_id;
  if v_cat.id is null then raise exception 'Category not found'; end if;

  update public.categories set is_featured = false, sort_order = sort_order + 10 where id <> p_category_id;
  update public.categories set is_featured = true, sort_order = 1 where id = p_category_id;

  -- Re-sequence cleanly starting from 1
  with ordered as (
    select id, row_number() over (order by is_featured desc, sort_order asc, name asc) as rn
    from public.categories
  )
  update public.categories c set sort_order = o.rn from ordered o where c.id = o.id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'category.feature', 'categories', p_category_id::text, jsonb_build_object('slug', v_cat.slug));

  return jsonb_build_object('ok', true, 'featured_id', p_category_id);
end;
$$;

-- 8. Bulk import with batch tracking (for safe rollback later)
drop function if exists public.admin_bulk_import_questions(jsonb);
create or replace function public.admin_bulk_import_questions(
  p_questions jsonb,
  p_label text default null,
  p_category_slug text default null,
  p_mode text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_id uuid;
  v_item jsonb;
  v_cat_id uuid;
  v_qid uuid;
  v_imported integer := 0;
  v_skipped integer := 0;
  v_effective_cat text;
  v_effective_mode text;
begin
  if not public.is_admin() then raise exception 'Admin role required'; end if;

  insert into public.import_batches (label, category_slug, mode, created_by)
  values (
    coalesce(nullif(trim(p_label), ''), 'Bulk Import ' || to_char(now(), 'YYYY-MM-DD HH24:MI')),
    nullif(trim(coalesce(p_category_slug, '')), ''),
    nullif(trim(coalesce(p_mode, '')), ''),
    auth.uid()
  )
  returning id into v_batch_id;

  for v_item in select * from jsonb_array_elements(p_questions) loop
    if exists (select 1 from public.questions where lower(trim(prompt)) = lower(trim(v_item->>'prompt'))) then
      v_skipped := v_skipped + 1;
    else
      v_effective_cat := coalesce(nullif(trim(coalesce(p_category_slug, '')), ''), v_item->>'category_slug');
      v_effective_mode := coalesce(nullif(trim(coalesce(p_mode, '')), ''), v_item->>'mode', 'mcq');
      select id into v_cat_id from public.categories where slug = v_effective_cat limit 1;

      insert into public.questions (
        category_id, import_batch_id, mode, difficulty, language, prompt, media_clue, options,
        xp_reward, coin_reward, time_limit_sec, is_published, created_by
      )
      values (
        v_cat_id,
        v_batch_id,
        v_effective_mode::public.quiz_mode,
        coalesce((v_item->>'difficulty')::public.difficulty_level, 'medium'),
        coalesce(v_item->>'language', 'en'),
        v_item->>'prompt',
        nullif(v_item->>'media_clue', ''),
        v_item->'options',
        coalesce((v_item->>'xp_reward')::integer, 25),
        coalesce((v_item->>'coin_reward')::integer, 10),
        coalesce((v_item->>'time_limit_sec')::integer, 18),
        coalesce((v_item->>'is_published')::boolean, true),
        auth.uid()
      )
      returning id into v_qid;

      insert into public.question_answers (question_id, correct_index, explanation)
      values (v_qid, (v_item->>'correct_index')::smallint, coalesce(v_item->>'explanation', ''));

      v_imported := v_imported + 1;
    end if;
  end loop;

  update public.import_batches
  set imported_count = v_imported, skipped_count = v_skipped
  where id = v_batch_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'question.bulk_import', 'import_batches', v_batch_id::text,
    jsonb_build_object('imported', v_imported, 'skipped', v_skipped, 'label', p_label)
  );

  return jsonb_build_object(
    'batchId', v_batch_id,
    'imported', v_imported,
    'skippedDuplicates', v_skipped
  );
end;
$$;

-- 9. Rollback (delete) all questions created in a specific import batch
create or replace function public.admin_rollback_import_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
  v_label text;
begin
  if not public.is_admin() then raise exception 'Admin role required'; end if;
  select label into v_label from public.import_batches where id = p_batch_id;
  if v_label is null then raise exception 'Import batch not found'; end if;

  with removed as (
    delete from public.questions where import_batch_id = p_batch_id returning id
  )
  select count(*)::integer into v_deleted from removed;

  delete from public.import_batches where id = p_batch_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(), 'import_batch.rollback', 'import_batches', p_batch_id::text,
    jsonb_build_object('label', v_label, 'deletedQuestions', v_deleted)
  );

  return jsonb_build_object('ok', true, 'deletedQuestions', v_deleted, 'batchId', p_batch_id);
end;
$$;

grant execute on function public.is_username_available(text) to anon, authenticated;
grant execute on function public.update_my_username(text) to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_set_featured_category(uuid) to authenticated;
grant execute on function public.admin_bulk_import_questions(jsonb, text, text, text) to authenticated;
grant execute on function public.admin_rollback_import_batch(uuid) to authenticated;

