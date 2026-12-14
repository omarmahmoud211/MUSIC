-- Step 2.1: counting listens.
--
-- A listen session is one pass through a song by one person. The app reports
-- how much of the song was really heard, every 15 seconds and whenever the
-- song pauses, ends or the app goes to the background, through one function:
-- report_listen. That function is the only way a listen is ever written. It
-- checks what it is told against the server's own clock and the length of the
-- song, and decides by the rules in `settings` whether the session counts as
-- a play and as a full listen.
--
-- song_totals keeps one running count per person and song. A trigger keeps
-- it in step with the sessions.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- How a session ended. Empty while the song is still going.
--   finished  the song played to its end
--   skipped   the listener moved on to another song
--   closed    the app went away
create type public.listen_end as enum ('finished', 'skipped', 'closed');

create table public.listen_sessions (
  -- Made by the app, so that a report sent twice lands on the same row.
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  -- The mix that was playing and the release it was played from. Both go
  -- empty when that mix or release is deleted: the listen stays with the song.
  version_id uuid,
  release_id uuid references public.releases (id) on delete set null,
  started_at timestamptz not null default now(),
  last_report_at timestamptz not null default now(),
  -- Real playback time, in milliseconds. Seeking adds nothing.
  heard_ms integer not null default 0,
  -- One number per 1% of the song: how many times that part was heard.
  buckets smallint[] not null,
  -- Where in the song the session stood at its last report.
  exit_ms integer not null default 0,
  end_reason public.listen_end,
  -- Counted as a play (feeds stats) and as a full listen (feeds unlocks).
  -- Once true they stay true.
  is_play boolean not null default false,
  is_full boolean not null default false,
  constraint listen_sessions_version_fkey foreign key (song_id, version_id)
    references public.song_versions (song_id, id) on delete set null (version_id),
  constraint listen_sessions_heard_not_negative check (heard_ms >= 0),
  constraint listen_sessions_exit_not_negative check (exit_ms >= 0),
  constraint listen_sessions_hundred_buckets check (array_ndims(buckets) = 1 and cardinality(buckets) = 100)
);
-- For the daily limit, and for a person's own history of a song.
create index listen_sessions_user_song_started_idx on public.listen_sessions (user_id, song_id, started_at);
-- For the stats of a song and of a release.
create index listen_sessions_song_id_idx on public.listen_sessions (song_id);
create index listen_sessions_release_id_idx on public.listen_sessions (release_id);
create index listen_sessions_version_idx on public.listen_sessions (song_id, version_id);

create table public.song_totals (
  user_id uuid not null references public.profiles (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  plays integer not null default 0,
  full_listens integer not null default 0,
  -- The moment of this person's first full listen of the song. Never emptied.
  first_full_at timestamptz,
  primary key (user_id, song_id),
  constraint song_totals_not_negative check (plays >= 0 and full_listens >= 0)
);
create index song_totals_song_id_idx on public.song_totals (song_id);

-- ---------------------------------------------------------------------------
-- 2. The trigger that keeps song_totals current
-- ---------------------------------------------------------------------------
-- It adds one play when a session becomes a play and one full listen when it
-- becomes a full listen. Sessions that disappear (with their song or their
-- person) take the totals with them through the tables' own rules.
create function private.keep_song_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plays integer := new.is_play::integer;
  v_fulls integer := new.is_full::integer;
begin
  if tg_op = 'UPDATE' then
    v_plays := v_plays - old.is_play::integer;
    v_fulls := v_fulls - old.is_full::integer;
  end if;
  if v_plays = 0 and v_fulls = 0 then
    return new;
  end if;

  insert into public.song_totals as t (user_id, song_id, plays, full_listens, first_full_at)
  values (new.user_id, new.song_id, greatest(v_plays, 0), greatest(v_fulls, 0), case when v_fulls > 0 then now() end)
  on conflict (user_id, song_id) do update
  set plays = greatest(t.plays + v_plays, 0),
      full_listens = greatest(t.full_listens + v_fulls, 0),
      first_full_at = coalesce(t.first_full_at, excluded.first_full_at);
  return new;
end;
$$;
revoke execute on function private.keep_song_totals() from public, anon, authenticated;

create trigger listen_sessions_keep_song_totals
after insert or update of is_play, is_full on public.listen_sessions
for each row execute function private.keep_song_totals();

-- ---------------------------------------------------------------------------
-- 3. report_listen
-- ---------------------------------------------------------------------------
-- The app sends the whole state of a session each time (not the change since
-- the last report), so a report that got lost is made up for by the next one.
--
-- It refuses:
--   - a song the caller may not play right now
--   - heard time that goes down
--   - heard time above 105% of the song's length
--   - heard time that is ahead of the server's clock: more than the time that
--     passed since the session started, plus 5 seconds
--
-- The first report of a session sets its start. The app sends one the moment
-- the song starts; should that one get lost, a first report may carry up to
-- 20 seconds of heard time, and the start is then placed that much earlier.
--
-- The rules are read from `settings` at the moment of each report:
--   play         play_seconds heard, or (nearly) all of a shorter song
--   full listen  full_listen_percent of the song heard
--   daily limit  at most daily_full_listen_cap full listens per person, song
--                and day (a day by Cairo's calendar) are counted
-- A session that already counts keeps counting whatever the rules become.
--
-- Answers whether the session counts as a play and as a full listen.
create function public.report_listen(
  p_session_id uuid,
  p_song_id uuid,
  p_version_id uuid,
  p_release_id uuid,
  p_heard_ms integer,
  p_buckets smallint[],
  p_exit_ms integer,
  p_end_reason public.listen_end default null
)
returns table (counts_as_play boolean, counts_as_full boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_session public.listen_sessions;
  v_settings public.settings;
  v_duration integer;
  v_play boolean;
  v_full boolean;
  v_today integer;
  -- How much heard time a first report may carry.
  c_first_report_ms constant integer := 20000;
  -- How far heard time may run ahead of the server's clock.
  c_clock_slack_ms constant integer := 5000;
begin
  if v_user is null or not exists (select 1 from public.profiles p where p.id = v_user) then
    raise exception 'Only a member can do this' using errcode = '42501';
  end if;

  if p_session_id is null or p_song_id is null or p_version_id is null or p_release_id is null
    or p_heard_ms is null or p_heard_ms < 0
    or p_exit_ms is null or p_exit_ms < 0
    or p_buckets is null or array_ndims(p_buckets) is distinct from 1 or cardinality(p_buckets) <> 100
    or exists (select 1 from unnest(p_buckets) as b (part) where b.part is null or b.part < 0 or b.part > 110)
  then
    raise exception 'This listen report is not filled in right' using errcode = '22023';
  end if;

  select s.* into v_session from public.listen_sessions s where s.id = p_session_id for update;

  if not found then
    -- A new session: the caller must be allowed to play this mix of this
    -- song from this release right now.
    if not exists (select 1 from public.release_tracks t where t.release_id = p_release_id and t.song_id = p_song_id)
      or not exists (select 1 from public.song_versions v where v.id = p_version_id and v.song_id = p_song_id)
      or not private.track_available(p_release_id, p_song_id)
      or not private.version_available(p_version_id)
    then
      raise exception 'You cannot play this song' using errcode = '42501';
    end if;

    insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, started_at, buckets)
    values (
      p_session_id, v_user, p_song_id, p_version_id, p_release_id,
      now() - least(p_heard_ms, c_first_report_ms) * interval '1 millisecond',
      array_fill(0::smallint, array[100])
    )
    on conflict (id) do nothing;

    select s.* into v_session from public.listen_sessions s where s.id = p_session_id for update;
  end if;

  if v_session.user_id <> v_user then
    raise exception 'This listen is not yours' using errcode = '42501';
  end if;
  if v_session.song_id <> p_song_id
    or v_session.version_id is distinct from p_version_id
    or v_session.release_id is distinct from p_release_id
  then
    raise exception 'This listen is for another song' using errcode = '22023';
  end if;

  select v.duration_ms into v_duration from public.song_versions v where v.id = v_session.version_id;
  if v_duration is null then
    -- The mix was deleted while it played.
    raise exception 'This song is not available any more' using errcode = '42501';
  end if;

  if p_heard_ms < v_session.heard_ms then
    raise exception 'Heard time cannot go down' using errcode = '22023';
  end if;
  if p_heard_ms::bigint * 100 > v_duration::bigint * 105 then
    raise exception 'Heard time is longer than the song' using errcode = '22023';
  end if;
  if p_heard_ms > extract(epoch from (now() - v_session.started_at)) * 1000 + c_clock_slack_ms then
    raise exception 'Heard time is ahead of the clock' using errcode = '22023';
  end if;

  select st.* into v_settings from public.settings st where st.id = 1;

  -- A full listen. Asking for all 100% means 98%: the last instants of a song
  -- are never reported.
  v_full := v_session.is_full;
  if not v_full and p_heard_ms::bigint * 100 >= v_duration::bigint * least(v_settings.full_listen_percent, 98) then
    -- One at a time per person and song, so two devices cannot both slip
    -- under the daily limit.
    perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_song_id::text, 0));
    select count(*) into v_today
    from public.listen_sessions s
    where s.user_id = v_user
      and s.song_id = p_song_id
      and s.is_full
      and s.id <> p_session_id
      and (s.started_at at time zone 'Africa/Cairo')::date = (v_session.started_at at time zone 'Africa/Cairo')::date;
    v_full := v_today < v_settings.daily_full_listen_cap;
  end if;

  -- A play: enough seconds, or nearly all (90%) of a song shorter than that.
  -- A full listen is always a play too.
  v_play := v_session.is_play
    or v_full
    or p_heard_ms >= least(v_settings.play_seconds::bigint * 1000, v_duration::bigint * 9 / 10);

  update public.listen_sessions s
  set heard_ms = p_heard_ms,
      buckets = p_buckets,
      exit_ms = least(p_exit_ms, v_duration),
      end_reason = p_end_reason,
      last_report_at = now(),
      is_play = v_play,
      is_full = v_full
  where s.id = p_session_id;

  return query select v_play, v_full;
end;
$$;

revoke execute on function public.report_listen(uuid, uuid, uuid, uuid, integer, smallint[], integer, public.listen_end) from public, anon;
grant execute on function public.report_listen(uuid, uuid, uuid, uuid, integer, smallint[], integer, public.listen_end) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Access rules
-- ---------------------------------------------------------------------------
-- A friend reads their own listens and totals. The admin reads everyone's.
-- Nobody writes either table from the app: only report_listen does.
alter table public.listen_sessions enable row level security;
alter table public.song_totals enable row level security;

revoke all on table public.listen_sessions, public.song_totals from anon, authenticated, service_role;
grant select on table public.listen_sessions, public.song_totals to authenticated;
grant select, insert, update, delete on table public.listen_sessions, public.song_totals to service_role;

create policy "listen_sessions: read your own (admin: all)"
on public.listen_sessions for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "song_totals: read your own (admin: all)"
on public.song_totals for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin()));
