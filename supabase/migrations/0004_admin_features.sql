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
