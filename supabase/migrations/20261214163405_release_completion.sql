-- Step 2.5: release completion and the shuffle lock.
--
-- A friend completes a release when they have a full listen of every track
-- that is out. The moment that happens the server writes one row into
-- release_completions: when it was, which listener they are (the first to
-- finish is 1), and whether they heard the tracks in the release's order.
-- That row is the friend's ticket stub (a later step draws it).
--
-- The shuffle lock: on an EP or an album, shuffle opens only once the friend
-- has completed the release. Whether a release has the lock at all comes
-- from the release (shuffle_lock), or from the Rules screen when the release
-- does not say (default_shuffle_lock). A release can ask for the strict way
-- (shuffle_lock_mode = 'in_order'): the tracks heard in full one after the
-- other, in order.
--
-- The app asks release_progress how far the caller is. Completions are never
-- written by the app.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------
create table public.release_completions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  release_id uuid not null references public.releases (id) on delete cascade,
  completed_at timestamptz not null default now(),
  -- 1 for the first friend who completed the release, 2 for the second...
  listener_number integer not null,
  -- True when the tracks were heard in full in the order of the release.
  -- It can still become true later, with a later pass in order.
  in_order boolean not null default false,
  primary key (user_id, release_id),
  constraint release_completions_number_positive check (listener_number >= 1),
  constraint release_completions_number_once unique (release_id, listener_number)
);

-- ---------------------------------------------------------------------------
-- 2. How far one person is with one release
-- ---------------------------------------------------------------------------
-- tracks    the tracks that are out (not hidden, not waiting for a later date)
-- heard     how many of them the person has heard in full at least once
-- in_order  how many of them, from the first track on, they have heard in
--           full one after the other: track 1, then track 2 after it, ...
create function private.release_progress(p_user_id uuid, p_release_id uuid)
returns table (tracks integer, heard integer, in_order integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tracks integer := 0;
  v_heard integer := 0;
  v_chain integer := 0;
  v_broken boolean := false;
  v_after timestamptz := '-infinity';
  v_at timestamptz;
  v_track record;
begin
  for v_track in
    select t.song_id
    from public.release_tracks t
    where t.release_id = p_release_id
      and not t.is_hidden
      and (t.available_at is null or t.available_at <= now())
    order by t.position
  loop
    v_tracks := v_tracks + 1;
    if exists (
      select 1 from public.song_totals o
      where o.user_id = p_user_id and o.song_id = v_track.song_id and o.full_listens > 0
    ) then
      v_heard := v_heard + 1;
    end if;

    if not v_broken then
      -- The first full listen of this track that began after the one that
      -- counted for the track before.
      select min(s.started_at) into v_at
      from public.listen_sessions s
      where s.user_id = p_user_id and s.song_id = v_track.song_id and s.is_full and s.started_at > v_after;
      if v_at is null then
        v_broken := true;
      else
        v_chain := v_chain + 1;
        v_after := v_at;
      end if;
    end if;
  end loop;

  return query select v_tracks, v_heard, v_chain;
end;
$$;
revoke execute on function private.release_progress(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Writing a completion
-- ---------------------------------------------------------------------------
-- Looks at one person and one release, and writes the completion when it is
-- due. When there is one already, "heard in order" is switched on once a
-- pass in order has happened. Does nothing for the admin (the numbers are
-- the friends'), for a release that is not out, or for one the person is
-- not in the audience of.
create function private.settle_completion(p_user_id uuid, p_release_id uuid)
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
end;
$$;
revoke execute on function private.settle_completion(uuid, uuid) from public, anon, authenticated;

-- Every counted full listen may complete a release: each one the song is on
-- is looked at.
create function private.completions_after_full_listen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_release_id uuid;
begin
  if tg_op = 'UPDATE' and new.full_listens <= old.full_listens then
    return new;
  end if;
  if new.full_listens <= 0 then
    return new;
  end if;
  for v_release_id in
    select t.release_id from public.release_tracks t where t.song_id = new.song_id
  loop
    perform private.settle_completion(new.user_id, v_release_id);
  end loop;
  return new;
end;
$$;
revoke execute on function private.completions_after_full_listen() from public, anon, authenticated;

create trigger song_totals_complete_releases
after insert or update of full_listens on public.song_totals
for each row execute function private.completions_after_full_listen();

-- ---------------------------------------------------------------------------
-- 4. What the app asks: how far am I with this release?
-- ---------------------------------------------------------------------------
-- tracks           the tracks that are out
-- heard            how many of them count toward opening shuffle: heard in
--                  full, and with the strict way, heard in full in order
-- lock_on          whether this release locks shuffle at all
-- shuffle_locked   whether shuffle is locked for the caller right now. Never
--                  for the admin: the lock is for the friends
-- strict           whether the release asks for the tracks in order
-- completed_at, listener_number   the caller's completion, when there is one
--
-- Completing a release can also come about without a new listen (a track is
-- taken off, the friend is added to the release later). So this function
-- settles the caller's completion before it answers.
--
-- Shuffle that has opened stays open: a completion is never taken back, also
-- when a track is added to the release afterwards.
create function public.release_progress(p_release_id uuid)
returns table (
  tracks integer,
  heard integer,
  lock_on boolean,
  shuffle_locked boolean,
  strict boolean,
  completed_at timestamptz,
  listener_number integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_release record;
  v_progress record;
  v_completion record;
  v_lock_on boolean;
  v_strict boolean;
  v_count integer;
  v_open boolean;
begin
  if not private.is_member() then
    raise exception 'Only members can do this' using errcode = '42501';
  end if;
  if not (private.is_admin() or (private.can_see_release(p_release_id) and private.is_live(p_release_id))) then
    raise exception 'You cannot open this release' using errcode = '42501';
  end if;

  select r.type, r.shuffle_lock, r.shuffle_lock_mode into v_release from public.releases r where r.id = p_release_id;
  if not found then
    raise exception 'This release does not exist' using errcode = '42501';
  end if;

  perform private.settle_completion(v_user_id, p_release_id);

  select * into v_progress from private.release_progress(v_user_id, p_release_id);
  select c.completed_at, c.listener_number, c.in_order into v_completion
  from public.release_completions c
  where c.user_id = v_user_id and c.release_id = p_release_id;

  v_strict := v_release.shuffle_lock_mode = 'in_order';
  v_lock_on := v_release.type <> 'single'
    and coalesce(v_release.shuffle_lock, (select g.default_shuffle_lock from public.settings g where g.id = 1), true);
  v_count := case when v_strict then v_progress.in_order else v_progress.heard end;
  v_open := v_count >= v_progress.tracks
    or (v_completion.completed_at is not null and (not v_strict or v_completion.in_order));
  -- Once open, the count reads as done, also when a track was added since.
  if v_open then
    v_count := v_progress.tracks;
  end if;

  return query select
    v_progress.tracks,
    v_count,
    v_lock_on,
    v_lock_on and not v_open and not private.is_admin(),
    v_strict,
    v_completion.completed_at,
    v_completion.listener_number;
end;
$$;
revoke execute on function public.release_progress(uuid) from public, anon;
grant execute on function public.release_progress(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Access rules
-- ---------------------------------------------------------------------------
-- A friend reads the completions of the releases they can open: their own
-- and their friends' (finishing a release is something friends see of each
-- other). The admin reads all of them. Nobody writes them from the app.
alter table public.release_completions enable row level security;

revoke all on table public.release_completions from anon, authenticated, service_role;
grant select on table public.release_completions to authenticated;
grant select, insert, update, delete on table public.release_completions to service_role;

create policy "release_completions: read those of releases you can open (admin: all)"
on public.release_completions for select to authenticated
using ((select private.is_admin()) or (private.can_see_release(release_id) and private.is_live(release_id)));
