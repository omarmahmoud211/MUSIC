-- Step 2.4: the numbers behind the drop-off map.
--
-- For one song on one release, added up over every friend's listens:
--
--   heard     100 numbers, one per 1% of the song: how often that part was heard
--   exits     100 numbers: how many listens stopped inside that part, because
--             the friend moved on to another song or left the app
--   listens   how many listens there are
--   finished  how many of them played to the end
--
-- A listen with no ending noted that has been silent for two minutes counts
-- as stopped where it stood: the app was shut, or the song is paused there.
-- One that is still reporting is still going, and has no exit yet.
--
-- Only friends are counted, as in listen_stats, and only the admin may ask.
create function public.listen_dropoff(p_release_id uuid, p_song_id uuid)
returns table (
  heard integer[],
  exits integer[],
  listens integer,
  finished integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can do this' using errcode = '42501';
  end if;

  return query
  with picked as (
    select s.buckets, s.exit_ms, s.end_reason, s.last_report_at, v.duration_ms
    from public.listen_sessions s
    join public.profiles p on p.id = s.user_id
    join public.release_tracks t on t.release_id = s.release_id and t.song_id = s.song_id
    left join public.song_versions v on v.id = s.version_id
    where p.role <> 'admin'
      and s.release_id = p_release_id
      and s.song_id = p_song_id
  ),
  parts as (
    select g.part from generate_series(1, 100) as g (part)
  ),
  heard_by_part as (
    select u.part, sum(u.times)::integer as total
    from picked k
    cross join lateral unnest(k.buckets) with ordinality as u (times, part)
    group by u.part
  ),
  exits_by_part as (
    -- Where a listen stood, as a part of its own mix: mixes of one song can
    -- differ in length.
    select least(k.exit_ms::bigint * 100 / k.duration_ms, 99)::integer + 1 as part, count(*)::integer as total
    from picked k
    where k.duration_ms > 0
      and (
        k.end_reason in ('skipped', 'closed')
        or (k.end_reason is null and k.last_report_at < now() - interval '2 minutes')
      )
    group by 1
  )
  select
    (select array_agg(coalesce(h.total, 0) order by a.part) from parts a left join heard_by_part h on h.part = a.part),
    (select array_agg(coalesce(e.total, 0) order by a.part) from parts a left join exits_by_part e on e.part = a.part),
    (select count(*)::integer from picked),
    (select count(*)::integer from picked k where k.end_reason = 'finished');
end;
$$;

revoke execute on function public.listen_dropoff(uuid, uuid) from public, anon;
grant execute on function public.listen_dropoff(uuid, uuid) to authenticated;
