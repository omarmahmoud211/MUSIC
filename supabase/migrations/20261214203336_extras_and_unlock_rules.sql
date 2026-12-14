-- Step 4.1: extras and the rules that open them.
--
-- An extra is something attached to a release or to a song: a piece of audio
-- (a demo, a voice memo), a note, a set of images, a loop video, a visualizer
-- style or a hidden track. Each extra has one rule that says when it opens
-- for a friend:
--   always            at once
--   song_listens      the friend has N full listens of a chosen song
--   release_complete  the friend has completed a chosen release
--   date              a set moment has passed
--   group_goal        all friends together have N full listens of a chosen
--                     song, or of the songs of a chosen release
--   manual            the admin opens it, for one friend or for everyone
-- The admin can also open any extra by hand, whatever its rule.
--
-- A friend gets the row of an extra, and its files, only once it is open.
-- Until then the app shows what public.release_extras hands out: for an extra
-- that may be shown while locked, its title and how far along the friend is,
-- never its content; for a secret one, nothing at all.

-- ---------------------------------------------------------------------------
-- 1. The tables
-- ---------------------------------------------------------------------------
create type public.extra_kind as enum ('audio', 'note', 'images', 'video', 'visualizer', 'hidden_track');
create type public.extra_rule as enum ('always', 'song_listens', 'release_complete', 'date', 'group_goal', 'manual');

create table public.extras (
  id uuid primary key default gen_random_uuid(),
  -- An extra belongs to a release or to a song, never to both.
  release_id uuid references public.releases (id) on delete cascade,
  song_id uuid references public.songs (id) on delete cascade,
  kind public.extra_kind not null,
  title text not null default '',
  -- The words of a note, or the name of a visualizer style.
  body text not null default '',
  -- The file of the extra, or for a set of images the folder they are in.
  media_path text,
  position integer not null default 1,
  -- Locked, it shows as a locked row with progress (true) or not at all (false).
  show_when_locked boolean not null default true,
  rule_type public.extra_rule not null default 'always',
  -- N, for song_listens and group_goal.
  rule_threshold integer,
  -- The song or release the rule looks at. When that song or release is
  -- deleted the rule is left without one, and stays shut until the admin
  -- picks another.
  rule_song_id uuid references public.songs (id) on delete set null,
  rule_release_id uuid references public.releases (id) on delete set null,
  rule_unlock_at timestamptz,
  created_at timestamptz not null default now(),
  constraint extras_one_parent check (num_nonnulls(release_id, song_id) = 1),
  constraint extras_title_short check (char_length(title) <= 80),
  constraint extras_body_short check (char_length(body) <= 4000),
  constraint extras_threshold_sensible check (rule_threshold is null or rule_threshold between 1 and 100000),
  constraint extras_one_rule_target check (num_nonnulls(rule_song_id, rule_release_id) <= 1),
  -- An extra's files live in its own folder, so that the rule for reading
  -- files can tell which extra a file belongs to.
  constraint extras_media_in_own_folder check (
    media_path is null or media_path = 'extras/' || id::text or media_path like 'extras/' || id::text || '/%'
  )
);
create index extras_release_id_idx on public.extras (release_id);
create index extras_song_id_idx on public.extras (song_id);
create index extras_rule_song_id_idx on public.extras (rule_song_id);
create index extras_rule_release_id_idx on public.extras (rule_release_id);

-- Extras the admin opened by hand. user_id empty means for everyone.
create table public.manual_unlocks (
  extra_id uuid not null references public.extras (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint manual_unlocks_once unique nulls not distinct (extra_id, user_id)
);
create index manual_unlocks_user_id_idx on public.manual_unlocks (user_id);

-- ---------------------------------------------------------------------------
-- 2. The rules
-- ---------------------------------------------------------------------------
-- How many full listens all friends together have of a song, or of the songs
-- of a release. The admin's own listens are left out.
create function private.group_listens(p_song_id uuid, p_release_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(o.full_listens), 0)::bigint
  from public.song_totals o
  join public.profiles p on p.id = o.user_id
  where p.role = 'listener'
    and (
      (p_song_id is not null and o.song_id = p_song_id)
      or (
        p_release_id is not null
        and o.song_id in (select t.song_id from public.release_tracks t where t.release_id = p_release_id)
      )
    );
$$;

-- Has this extra's rule passed for this person? Says nothing about whether
-- the person may see the release or song the extra belongs to.
create function private.extra_rule_passes(p_user_id uuid, p_extra_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.extras%rowtype;
begin
  select * into e from public.extras x where x.id = p_extra_id;
  if not found then
    return false;
  end if;

  -- Opened by hand, for this person or for everyone.
  if exists (
    select 1 from public.manual_unlocks m
    where m.extra_id = e.id and (m.user_id is null or m.user_id = p_user_id)
  ) then
    return true;
  end if;

  if e.rule_type = 'always' then
    return true;
  elsif e.rule_type = 'date' then
    return e.rule_unlock_at is not null and e.rule_unlock_at <= now();
  elsif e.rule_type = 'song_listens' then
    return e.rule_song_id is not null
      and e.rule_threshold is not null
      and coalesce(
        (select o.full_listens from public.song_totals o where o.user_id = p_user_id and o.song_id = e.rule_song_id),
        0
      ) >= e.rule_threshold;
  elsif e.rule_type = 'release_complete' then
    return e.rule_release_id is not null
      and exists (
        select 1 from public.release_completions c
        where c.user_id = p_user_id and c.release_id = e.rule_release_id
      );
  elsif e.rule_type = 'group_goal' then
    return e.rule_threshold is not null
      and num_nonnulls(e.rule_song_id, e.rule_release_id) = 1
      and private.group_listens(e.rule_song_id, e.rule_release_id) >= e.rule_threshold;
  end if;

  -- manual: only by hand.
  return false;
end;
$$;

-- May the person who is asking open this extra right now? The admin always
-- may. A friend may when the release or song it belongs to is theirs to play
-- and the extra's rule has passed.
create function private.extra_unlocked(p_extra_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
    or (
      private.is_member()
      and exists (
        select 1
        from public.extras x
        where x.id = p_extra_id
          and (
            (x.release_id is not null and private.can_see_release(x.release_id) and private.is_live(x.release_id))
            or (x.song_id is not null and private.song_available(x.song_id))
          )
      )
      and private.extra_rule_passes((select auth.uid()), p_extra_id)
    );
$$;

revoke execute on function
  private.group_listens(uuid, uuid),
  private.extra_rule_passes(uuid, uuid),
  private.extra_unlocked(uuid)
from public, anon;
revoke execute on function
  private.group_listens(uuid, uuid),
  private.extra_rule_passes(uuid, uuid)
from authenticated;
-- The rules for reading rows and files run as the person who asks.
grant execute on function private.extra_unlocked(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Who may read and write the rows
-- ---------------------------------------------------------------------------
alter table public.extras enable row level security;
alter table public.manual_unlocks enable row level security;

revoke all on table public.extras, public.manual_unlocks from anon, authenticated, service_role;
grant select, insert, update, delete on table public.extras, public.manual_unlocks to authenticated, service_role;

create policy "extras: read the ones that are open for you (admin: all)"
on public.extras for select to authenticated
using ((select private.is_admin()) or private.extra_unlocked(id));

create policy "extras: admin adds"
on public.extras for insert to authenticated
with check ((select private.is_admin()));

create policy "extras: admin changes"
on public.extras for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "extras: admin deletes"
on public.extras for delete to authenticated
using ((select private.is_admin()));

-- What was opened by hand is the admin's business only.
create policy "manual_unlocks: admin reads"
on public.manual_unlocks for select to authenticated
using ((select private.is_admin()));

create policy "manual_unlocks: admin adds"
on public.manual_unlocks for insert to authenticated
with check ((select private.is_admin()));

create policy "manual_unlocks: admin deletes"
on public.manual_unlocks for delete to authenticated
using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 4. Files
-- ---------------------------------------------------------------------------
-- The same function as in step 1.1, with one more kind of path:
--   extras/{extra_id}/{file}   when that extra is open for the person
create or replace function private.can_read_media(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts text[] := string_to_array(p_name, '/');
  part_count integer := coalesce(array_length(string_to_array(p_name, '/'), 1), 0);
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if private.is_admin() then
    return true;
  end if;
  if not private.is_member() then
    return false;
  end if;

  if parts[1] = 'releases' and part_count = 3 and parts[2] ~ uuid_pattern then
    if parts[3] = 'cover_blur.jpg' then
      return private.can_see_release(parts[2]::uuid);
    end if;
    return private.can_see_release(parts[2]::uuid) and private.is_live(parts[2]::uuid);
  end if;

  if parts[1] = 'songs' and part_count = 4 and parts[2] ~ uuid_pattern and parts[3] ~ uuid_pattern then
    return exists (
        select 1
        from public.song_versions v
        where v.id = parts[3]::uuid and v.song_id = parts[2]::uuid
      )
      and private.version_available(parts[3]::uuid);
  end if;

  if parts[1] = 'songs' and part_count = 3 and parts[2] ~ uuid_pattern then
    return private.song_available(parts[2]::uuid);
  end if;

  if parts[1] = 'extras' and part_count = 3 and parts[2] ~ uuid_pattern then
    return private.extra_unlocked(parts[2]::uuid);
  end if;

  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What a friend is shown of a release's extras
-- ---------------------------------------------------------------------------
-- The extras of a release and of the songs on it that the person can play.
-- An open extra comes whole. A locked one comes without its words and file,
-- and only when it may be shown locked. have and need say how far along the
-- rule is: the person's own listens, the tracks they have heard, or the
-- listens of all friends together (only the total, never who).
create function public.release_extras(p_release_id uuid)
returns table (
  id uuid,
  release_id uuid,
  song_id uuid,
  kind public.extra_kind,
  title text,
  "position" integer,
  unlocked boolean,
  body text,
  media_path text,
  rule_type public.extra_rule,
  rule_song_id uuid,
  rule_release_id uuid,
  unlock_at timestamptz,
  have bigint,
  need bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_extra public.extras%rowtype;
  v_open boolean;
  v_have bigint;
  v_need bigint;
begin
  if not private.is_admin() and not (private.is_member() and private.can_see_release(p_release_id) and private.is_live(p_release_id)) then
    return;
  end if;

  for v_extra in
    select x.*
    from public.extras x
    where x.release_id = p_release_id
      or x.song_id in (
        select t.song_id from public.release_tracks t
        where t.release_id = p_release_id and private.track_available(t.release_id, t.song_id)
      )
    order by (x.release_id is null), x.song_id, x.position, x.created_at, x.id
  loop
    v_open := private.extra_unlocked(v_extra.id);
    continue when not v_open and not v_extra.show_when_locked;

    v_have := null;
    v_need := null;
    if v_extra.rule_type = 'song_listens' and v_extra.rule_song_id is not null then
      v_need := v_extra.rule_threshold;
      select coalesce(max(o.full_listens), 0) into v_have
      from public.song_totals o where o.user_id = v_user and o.song_id = v_extra.rule_song_id;
    elsif v_extra.rule_type = 'release_complete' and v_extra.rule_release_id is not null then
      select p.heard, p.tracks into v_have, v_need from private.release_progress(v_user, v_extra.rule_release_id) p;
    elsif v_extra.rule_type = 'group_goal' and num_nonnulls(v_extra.rule_song_id, v_extra.rule_release_id) = 1 then
      v_need := v_extra.rule_threshold;
      v_have := private.group_listens(v_extra.rule_song_id, v_extra.rule_release_id);
    end if;

    id := v_extra.id;
    release_id := v_extra.release_id;
    song_id := v_extra.song_id;
    kind := v_extra.kind;
    title := v_extra.title;
    "position" := v_extra.position;
    unlocked := v_open;
    body := case when v_open then v_extra.body end;
    media_path := case when v_open then v_extra.media_path end;
    rule_type := v_extra.rule_type;
    rule_song_id := v_extra.rule_song_id;
    rule_release_id := v_extra.rule_release_id;
    unlock_at := case when v_extra.rule_type = 'date' then v_extra.rule_unlock_at end;
    have := v_have;
    need := v_need;
    return next;
  end loop;
end;
$$;

revoke execute on function public.release_extras(uuid) from public, anon;
grant execute on function public.release_extras(uuid) to authenticated;

-- Tell the API layer about the new tables and function right away.
notify pgrst, 'reload schema';
