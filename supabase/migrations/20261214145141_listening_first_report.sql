-- Step 2.1, continued: a first report may not bring a whole short song with it.
--
-- The first report of a listen may carry some heard time, for the case that
-- the report sent at the start of the song got lost. That was up to 20
-- seconds for every song, which for a song of 20 seconds is all of it: one
-- made-up report could have claimed a full listen. It is now 20 seconds or a
-- quarter of the song, whichever is less. With the 5 seconds the clock check
-- allows on top, a first report can never reach a play or a full listen of
-- any song longer than a few seconds.
--
-- Nothing else in the function changes.

create or replace function public.report_listen(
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
  -- How much heard time a first report may carry: this much, and never more
  -- than a quarter of the song.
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
    select v.duration_ms into v_duration from public.song_versions v where v.id = p_version_id and v.song_id = p_song_id;
    if v_duration is null
      or not exists (select 1 from public.release_tracks t where t.release_id = p_release_id and t.song_id = p_song_id)
      or not private.track_available(p_release_id, p_song_id)
      or not private.version_available(p_version_id)
    then
      raise exception 'You cannot play this song' using errcode = '42501';
    end if;

    insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, started_at, buckets)
    values (
      p_session_id, v_user, p_song_id, p_version_id, p_release_id,
      now() - least(p_heard_ms, c_first_report_ms, v_duration / 4) * interval '1 millisecond',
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
