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
