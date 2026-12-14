-- Step 4.4: badges, automatic and custom.
--
-- A badge is a small medal on a friend's profile. Three are handed out by
-- the database itself, each for one release:
--   Day One         the friend completed the release within the Day One
--                   window after it came out (the Rules screen sets the hours)
--   First Listener  the friend was the first to complete it
--   Front to Back   the friend heard every track in order, in full, with no
--                   skips, within one day (for releases of two tracks or more)
-- The admin can also make badges of his own and give them to friends by hand.
--
-- Automatic badges are written here, the moment a completion is written or
-- looked at again, never by the app. A friend can never write a badge or an
-- award; the admin writes only custom ones.

-- ---------------------------------------------------------------------------
-- 1. The tables
-- ---------------------------------------------------------------------------
create table public.badges (
  id uuid primary key default gen_random_uuid(),
  -- The three automatic badges have a key. A custom badge has none.
  key text,
  name text not null,
  description text not null default '',
  -- One emoji.
  icon text not null default '🏅',
  is_custom boolean not null default true,
  created_at timestamptz not null default now(),
  constraint badges_key_once unique (key),
  constraint badges_key_known check (key is null or key in ('day_one', 'first_listener', 'front_to_back')),
  constraint badges_custom_has_no_key check (is_custom = (key is null)),
  constraint badges_name_length check (char_length(btrim(name)) between 1 and 40),
  constraint badges_description_length check (char_length(description) <= 200),
  constraint badges_icon_length check (char_length(icon) between 1 and 16)
);

insert into public.badges (key, name, description, icon, is_custom) values
  ('day_one', 'Day One', 'Finished a release in its first hours.', '🌅', false),
  ('first_listener', 'First Listener', 'The first friend to finish a release.', '🥇', false),
  ('front_to_back', 'Front to Back', 'Every track in order, no skips, within one day.', '💿', false);

-- Who has which badge. An automatic badge is earned for a release; a custom
-- one is given without a release.
create table public.user_badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id uuid not null references public.badges (id) on delete cascade,
  release_id uuid references public.releases (id) on delete cascade,
  awarded_at timestamptz not null default now(),
  constraint user_badges_once unique nulls not distinct (user_id, badge_id, release_id)
);
create index user_badges_badge on public.user_badges (badge_id);
create index user_badges_release on public.user_badges (release_id) where release_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Front to Back
-- ---------------------------------------------------------------------------
-- Looks for a pass through the release that ends with the latest full listen
-- of its last track (the tracks that count toward completing it: not deluxe,
-- not hidden): before it the latest full listen of the track before,
-- and so on back to the first track. The pass counts when it took a day at
-- most from the start of the first track to the start of the last, and when
-- none of the release's tracks was skipped along the way.
--
-- This is asked after every full listen, so every pass is looked at as it
-- ends.
create function private.front_to_back(p_user_id uuid, p_release_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tracks integer := 0;
  v_before timestamptz := 'infinity';
  v_first timestamptz;
  v_last timestamptz;
  v_at timestamptz;
  v_track record;
begin
  for v_track in
    select t.song_id
    from public.release_tracks t
    where t.release_id = p_release_id
      and t.edition = 'standard'
      and not t.is_hidden
      and (t.available_at is null or t.available_at <= now())
    order by t.position desc
  loop
    v_tracks := v_tracks + 1;
    select max(s.started_at) into v_at
    from public.listen_sessions s
    where s.user_id = p_user_id and s.song_id = v_track.song_id and s.is_full and s.started_at < v_before;
    if v_at is null then
      return false;
    end if;
    if v_last is null then
      v_last := v_at;
    end if;
    v_first := v_at;
    v_before := v_at;
  end loop;

  if v_tracks < 2 or v_last - v_first > interval '1 day' then
    return false;
  end if;

  return not exists (
    select 1
    from public.listen_sessions s
    join public.release_tracks t on t.song_id = s.song_id and t.release_id = p_release_id
    where s.user_id = p_user_id
      and s.started_at >= v_first
      and s.started_at <= v_last
      and s.end_reason = 'skipped'
      and not s.is_full
  );
end;
$$;
revoke execute on function private.front_to_back(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Handing out the automatic badges
-- ---------------------------------------------------------------------------
-- Looks at one person's completion of one release and writes the badges it
-- has earned and does not have yet. Does nothing without a completion.
-- p_at is the moment the badges are dated.
create function private.award_badges(p_user_id uuid, p_release_id uuid, p_at timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_completion record;
  v_release_at timestamptz;
  v_hours integer;
begin
  select c.completed_at, c.listener_number into v_completion
  from public.release_completions c
  where c.user_id = p_user_id and c.release_id = p_release_id;
  if not found then
    return;
  end if;

  if v_completion.listener_number = 1 then
    insert into public.user_badges (user_id, badge_id, release_id, awarded_at)
    select p_user_id, b.id, p_release_id, p_at from public.badges b where b.key = 'first_listener'
    on conflict do nothing;
  end if;

  select r.release_at into v_release_at from public.releases r where r.id = p_release_id;
  select g.day_one_hours into v_hours from public.settings g where g.id = 1;
  if v_release_at is not null and v_completion.completed_at <= v_release_at + coalesce(v_hours, 24) * interval '1 hour' then
    insert into public.user_badges (user_id, badge_id, release_id, awarded_at)
    select p_user_id, b.id, p_release_id, p_at from public.badges b where b.key = 'day_one'
    on conflict do nothing;
  end if;

  if not exists (
    select 1
    from public.user_badges u
    join public.badges b on b.id = u.badge_id
    where u.user_id = p_user_id and u.release_id = p_release_id and b.key = 'front_to_back'
  ) and private.front_to_back(p_user_id, p_release_id) then
    insert into public.user_badges (user_id, badge_id, release_id, awarded_at)
    select p_user_id, b.id, p_release_id, p_at from public.badges b where b.key = 'front_to_back'
    on conflict do nothing;
  end if;
end;
$$;
revoke execute on function private.award_badges(uuid, uuid, timestamptz) from public, anon, authenticated;

-- settle_completion as step 2.5 wrote it, and now it also hands out badges:
-- when the completion is written, and each time it is looked at again (a
-- pass from front to back may come later).
create or replace function private.settle_completion(p_user_id uuid, p_release_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_progress record;
begin
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.role <> 'admin') then
    return;
  end if;
  if not exists (
    select 1
    from public.releases r
    where r.id = p_release_id
      and r.status <> 'draft'
      and r.release_at is not null
      and r.release_at <= now()
      and (
        r.audience_mode = 'everyone'
        or exists (select 1 from public.release_audience a where a.release_id = r.id and a.user_id = p_user_id)
      )
  ) then
    return;
  end if;

  select * into v_progress from private.release_progress(p_user_id, p_release_id);
  if v_progress.tracks = 0 or v_progress.heard < v_progress.tracks then
    return;
  end if;

  if exists (select 1 from public.release_completions c where c.user_id = p_user_id and c.release_id = p_release_id) then
    if v_progress.in_order = v_progress.tracks then
      update public.release_completions c
      set in_order = true
      where c.user_id = p_user_id and c.release_id = p_release_id and not c.in_order;
    end if;
    perform private.award_badges(p_user_id, p_release_id);
    return;
  end if;

  -- One at a time per release, so that two friends who finish in the same
  -- instant cannot get the same number.
  perform pg_advisory_xact_lock(hashtextextended('release_completion:' || p_release_id::text, 0));
  insert into public.release_completions (user_id, release_id, listener_number, in_order)
  select p_user_id, p_release_id, coalesce(max(c.listener_number), 0) + 1, v_progress.in_order = v_progress.tracks
  from public.release_completions c
  where c.release_id = p_release_id
  on conflict (user_id, release_id) do nothing;
  perform private.award_badges(p_user_id, p_release_id);
end;
$$;
revoke execute on function private.settle_completion(uuid, uuid) from public, anon, authenticated;

-- The completions that are there already get their badges now, dated the day
-- the release was completed (so that the app does not announce them as new).
do $$
declare
  v_row record;
begin
  for v_row in select c.user_id, c.release_id, c.completed_at from public.release_completions c loop
    perform private.award_badges(v_row.user_id, v_row.release_id, v_row.completed_at);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Access rules
-- ---------------------------------------------------------------------------
-- Everyone in the group reads the badges there are. The admin makes, changes
-- and deletes custom ones; the three automatic ones are fixed.
alter table public.badges enable row level security;
revoke all on table public.badges from anon, authenticated, service_role;
grant select, insert, update, delete on table public.badges to authenticated;
grant select, insert, update, delete on table public.badges to service_role;

create policy "badges: members read them all"
on public.badges for select to authenticated
using ((select private.is_member()));

create policy "badges: the admin adds custom ones"
on public.badges for insert to authenticated
with check ((select private.is_admin()) and is_custom);

create policy "badges: the admin changes custom ones"
on public.badges for update to authenticated
using ((select private.is_admin()) and is_custom)
with check ((select private.is_admin()) and is_custom);

create policy "badges: the admin deletes custom ones"
on public.badges for delete to authenticated
using ((select private.is_admin()) and is_custom);

-- Friends see each other's badges. A badge earned for a release shows only
-- to those the release is out for. The admin gives and takes back custom
-- badges; nobody writes an automatic one from the app.
alter table public.user_badges enable row level security;
revoke all on table public.user_badges from anon, authenticated, service_role;
grant select, insert, delete on table public.user_badges to authenticated;
grant select, insert, update, delete on table public.user_badges to service_role;

create policy "user_badges: members read those they may know of (admin: all)"
on public.user_badges for select to authenticated
using (
  (select private.is_admin())
  or ((select private.is_member()) and (release_id is null or (private.can_see_release(release_id) and private.is_live(release_id))))
);

create policy "user_badges: the admin gives custom badges"
on public.user_badges for insert to authenticated
with check (
  (select private.is_admin())
  and release_id is null
  and exists (select 1 from public.badges b where b.id = badge_id and b.is_custom)
  and exists (select 1 from public.profiles p where p.id = user_id and p.role <> 'admin')
);

create policy "user_badges: the admin takes custom badges back"
on public.user_badges for delete to authenticated
using ((select private.is_admin()) and exists (select 1 from public.badges b where b.id = badge_id and b.is_custom));

notify pgrst, 'reload schema';
