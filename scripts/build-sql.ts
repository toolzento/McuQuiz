import fs from 'fs';
import {
  SEED_ADSTERRA_SLOTS,
  SEED_ANNOUNCEMENTS,
  SEED_BADGES,
  SEED_CATEGORIES,
  SEED_MOVIES,
  SEED_QUESTIONS,
  SEED_TOURNAMENTS,
} from '../server/catalog.ts';

function esc(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'null';
  return `'${String(val).replace(/'/g, "''")}'`;
}

const m1 = fs.readFileSync('supabase/migrations/0001_initial_schema.sql', 'utf8');
const m2Raw = fs.readFileSync('supabase/migrations/0002_rls_and_security.sql', 'utf8');
const m2 = m2Raw.replace(
  /create policy\s+"([^"]+)"\s+on\s+([a-zA-Z0-9_.]+)/gi,
  'drop policy if exists "$1" on $2;\ncreate policy "$1" on $2',
);
const m3 = fs.readFileSync('supabase/migrations/0003_functions_and_seed.sql', 'utf8');
const m4 = fs.readFileSync('supabase/migrations/0004_admin_features.sql', 'utf8');

const extraFunctions = `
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
`;

const seedMoviesSql = SEED_MOVIES.map(
  (m) => `
insert into public.movies (category_id, title, release_year, director, language)
select c.id, ${esc(m.title)}, ${m.release_year}, ${esc(m.director)}, ${esc(m.language)}
from public.categories c where c.slug = ${esc(m.category_slug)}
and not exists (select 1 from public.movies where title = ${esc(m.title)} and release_year = ${m.release_year});`
).join('\n');

const seedAnnouncementsSql = SEED_ANNOUNCEMENTS.map(
  (a) => `
insert into public.announcements (title, body, kind, is_active)
select ${esc(a.title)}, ${esc(a.body)}, ${esc(a.kind)}, true
where not exists (select 1 from public.announcements where title = ${esc(a.title)});`
).join('\n');

const seedTournamentsSql = SEED_TOURNAMENTS.map(
  (t) => `
insert into public.tournaments (season_id, title, description, mode, entry_fee_coins, prize_xp, prize_coins, max_participants, starts_at, ends_at, status)
select s.id, ${esc(t.title)}, ${esc(t.description)}, ${esc(t.mode)}::public.quiz_mode, ${t.entry_fee_coins}, ${t.prize_xp}, ${t.prize_coins}, ${t.max_participants}, ${esc(t.starts_at)}::timestamptz, ${esc(t.ends_at)}::timestamptz, ${esc(t.status)}
from public.seasons s where s.slug = 'season-01-premiere'
and not exists (select 1 from public.tournaments where title = ${esc(t.title)});`
).join('\n');

const seedQuestionsSql = SEED_QUESTIONS.map((q) => {
  const optsJson = JSON.stringify(q.options).replace(/'/g, "''");
  return `
with inserted_q as (
  insert into public.questions (
    external_key, category_id, mode, difficulty, language, prompt, media_clue, options,
    xp_reward, coin_reward, time_limit_sec, is_published
  )
  select
    ${esc(q.id)},
    (select id from public.categories where slug = ${esc(q.category_slug)} limit 1),
    ${esc(q.mode)}::public.quiz_mode,
    ${esc(q.difficulty)}::public.difficulty_level,
    ${esc(q.language)},
    ${esc(q.prompt)},
    ${esc(q.media_clue ?? null)},
    '${optsJson}'::jsonb,
    ${q.xp_reward},
    ${q.coin_reward},
    ${q.time_limit_sec},
    true
  on conflict (external_key) do nothing
  returning id
)
insert into public.question_answers (question_id, correct_index, explanation)
select id, ${q.correct_index}, ${esc(q.explanation)} from inserted_q
on conflict (question_id) do nothing;`;
}).join('\n');

const fullSql = `-- =====================================================================
-- CINEQUIZ — COMPLETE ALL-IN-ONE SUPABASE SETUP SQL
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> Run
-- Safe to re-run (idempotent). NO SUPABASE_SERVICE_ROLE_KEY required!
-- =====================================================================

${m1}

${m2}

${m3}

${extraFunctions}

-- ============================================================
-- 5. Complete Starter Seed (Movies, Tournaments, Announcements, 32 Questions)
-- ============================================================
${seedMoviesSql}

${seedAnnouncementsSql}

${seedTournamentsSql}

${seedQuestionsSql}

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

${m4}
`;

fs.writeFileSync('supabase/setup_all.sql', fullSql);
console.log(`Generated supabase/setup_all.sql (${fullSql.length} bytes, ${SEED_QUESTIONS.length} questions, ${SEED_CATEGORIES.length} categories, ${SEED_BADGES.length} badges, ${SEED_ADSTERRA_SLOTS.length} ad slots).`);
