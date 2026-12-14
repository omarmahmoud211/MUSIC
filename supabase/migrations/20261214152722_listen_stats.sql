-- Step 2.3: the numbers behind the Stats screens.
--
-- One function hands the admin the listens added up per release, song and
-- friend. The Stats screens work everything else out from these rows: the
-- totals of a release or a song, the finish rate, and the listeners by name.
--
--   starts         every pass through the song that began to sound
--   plays          the passes that count as a play
--   full_listens   the passes that count as a full listen (the daily limit applies)
--   heard_through  the passes that were heard in full, whether or not the daily
--                  limit let them count. The finish rate is this over starts.
--   skips          the passes that ended because the friend moved on to another song
--   heard_ms       real listening time
--
-- Only friends are counted. The admin's own listens are recorded like
-- anyone's, but they would blur the picture of how a release is doing.
-- A song that was taken off a release no longer shows up under it.
--
-- Only the admin may call it. A friend reads their own listens and totals
-- from the tables, and nobody else's.
create function public.listen_stats(p_release_id uuid default null)
returns table (
  release_id uuid,
  song_id uuid,
  user_id uuid,
  starts integer,
  plays integer,
  full_listens integer,
  heard_through integer,
  skips integer,
  heard_ms bigint,
  first_at timestamptz,
  last_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_percent integer;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can do this' using errcode = '42501';
  end if;

  -- The same reading of the full-listen rule as report_listen: asking for
  -- all 100% means 98%.
  select least(g.full_listen_percent, 98) into v_percent from public.settings g where g.id = 1;

  return query
  select s.release_id,
         s.song_id,
         s.user_id,
         count(*)::integer,
         (count(*) filter (where s.is_play))::integer,
         (count(*) filter (where s.is_full))::integer,
         (count(*) filter (where s.is_full or s.heard_ms::bigint * 100 >= v.duration_ms::bigint * v_percent))::integer,
         (count(*) filter (where s.end_reason = 'skipped'))::integer,
         coalesce(sum(s.heard_ms), 0)::bigint,
         min(s.started_at),
         max(s.last_report_at)
  from public.listen_sessions s
  join public.profiles p on p.id = s.user_id
  join public.release_tracks t on t.release_id = s.release_id and t.song_id = s.song_id
  left join public.song_versions v on v.id = s.version_id
  where p.role <> 'admin'
    and (p_release_id is null or s.release_id = p_release_id)
  group by s.release_id, s.song_id, s.user_id;
end;
$$;

revoke execute on function public.listen_stats(uuid) from public, anon;
grant execute on function public.listen_stats(uuid) to authenticated;
