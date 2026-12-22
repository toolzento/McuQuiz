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
create policy "profiles_select_all" on public.profiles for select using (true);
create policy "profiles_update_own_safe" on public.profiles
  for update using (auth.uid() = id)
  with check (
    auth.uid() = id
    and xp = (select xp from public.profiles where id = auth.uid())
    and coins = (select coins from public.profiles where id = auth.uid())
    and level = (select level from public.profiles where id = auth.uid())
  );

-- User roles: user sees own role, admins manage all
create policy "user_roles_select_own_or_admin" on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin());
create policy "user_roles_admin_manage" on public.user_roles
  for all using (public.is_admin()) with check (public.is_admin());

-- Catalog tables: public read active/published, admin write
create policy "categories_select_all" on public.categories for select using (true);
create policy "categories_admin_all" on public.categories for all using (public.is_admin()) with check (public.is_admin());

create policy "movies_select_all" on public.movies for select using (true);
create policy "movies_admin_all" on public.movies for all using (public.is_admin()) with check (public.is_admin());

create policy "questions_select_published" on public.questions
  for select using (is_published = true or public.is_moderator());
create policy "questions_admin_all" on public.questions
  for all using (public.is_admin()) with check (public.is_admin());

-- CRITICAL SECURITY: question_answers NEVER readable by regular users!
create policy "question_answers_admin_only" on public.question_answers
  for all using (public.is_admin()) with check (public.is_admin());

-- Quiz sessions: strictly owner or admin (mutations via server/RPC)
create policy "sessions_select_own" on public.quiz_sessions
  for select using (auth.uid() = user_id or public.is_admin());
create policy "sessions_answers_select_own" on public.quiz_session_answers
  for select using (
    exists (
      select 1 from public.quiz_sessions s
      where s.id = session_id and (s.user_id = auth.uid() or public.is_admin())
    )
  );

-- XP ledger: read own only
create policy "xp_tx_select_own" on public.xp_transactions
  for select using (auth.uid() = user_id or public.is_admin());

-- Badges & daily challenges: public read
create policy "badges_select_all" on public.badges for select using (true);
create policy "user_badges_select_all" on public.user_badges for select using (true);
create policy "daily_challenges_select_all" on public.daily_challenges for select using (true);
create policy "daily_spins_select_own" on public.daily_spins
  for select using (auth.uid() = user_id or public.is_admin());

-- Friendships: only participants
create policy "friendships_select_participant" on public.friendships
  for select using (auth.uid() = requester_id or auth.uid() = addressee_id);
create policy "friendships_insert_requester" on public.friendships
  for insert with check (auth.uid() = requester_id and status = 'pending');
create policy "friendships_update_participant" on public.friendships
  for update using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- Multiplayer rooms: enforce room membership on member updates
create policy "mp_rooms_select_public_or_member" on public.multiplayer_rooms
  for select using (
    is_private = false
    or host_id = auth.uid()
    or exists (
      select 1 from public.multiplayer_room_players p
      where p.room_id = id and p.user_id = auth.uid()
    )
  );
create policy "mp_rooms_insert_host" on public.multiplayer_rooms
  for insert with check (auth.uid() = host_id);
create policy "mp_rooms_update_host" on public.multiplayer_rooms
  for update using (auth.uid() = host_id);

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
create policy "mp_players_insert_self" on public.multiplayer_room_players
  for insert with check (auth.uid() = user_id);
create policy "mp_players_update_self" on public.multiplayer_room_players
  for update using (auth.uid() = user_id);

-- Seasons & Tournaments
create policy "seasons_select_all" on public.seasons for select using (true);
create policy "seasons_admin_all" on public.seasons for all using (public.is_admin()) with check (public.is_admin());

create policy "tournaments_select_all" on public.tournaments for select using (true);
create policy "tournaments_admin_all" on public.tournaments for all using (public.is_admin()) with check (public.is_admin());

create policy "tournament_entries_select_all" on public.tournament_entries for select using (true);
create policy "tournament_entries_insert_self" on public.tournament_entries
  for insert with check (auth.uid() = user_id);

-- User-generated quiz submissions
create policy "submissions_select_own_or_mod" on public.user_quiz_submissions
  for select using (auth.uid() = author_id or public.is_moderator());
create policy "submissions_insert_own" on public.user_quiz_submissions
  for insert with check (auth.uid() = author_id and status = 'pending');
create policy "submissions_mod_update" on public.user_quiz_submissions
  for update using (public.is_moderator());

-- Adsterra, announcements, settings
create policy "adsterra_select_enabled_or_admin" on public.adsterra_slots
  for select using (is_enabled = true or public.is_admin());
create policy "adsterra_admin_all" on public.adsterra_slots
  for all using (public.is_admin()) with check (public.is_admin());

create policy "announcements_select_active" on public.announcements
  for select using (is_active = true or public.is_admin());
create policy "announcements_admin_all" on public.announcements
  for all using (public.is_admin()) with check (public.is_admin());

create policy "notifications_select_own" on public.notifications
  for select using (auth.uid() = user_id);
create policy "notifications_update_own" on public.notifications
  for update using (auth.uid() = user_id);

create policy "referrals_select_own" on public.referrals
  for select using (auth.uid() = referrer_id or auth.uid() = referred_id or public.is_admin());

create policy "audit_logs_admin_only" on public.audit_logs
  for select using (public.is_admin());
create policy "audit_logs_admin_insert" on public.audit_logs
  for insert with check (public.is_admin());

create policy "app_settings_select_all" on public.app_settings for select using (true);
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

