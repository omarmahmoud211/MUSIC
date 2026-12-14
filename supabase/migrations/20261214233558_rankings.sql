-- Step 5.4: rank the tracklist. A friend who completed a release with three
-- or more tracks puts its songs into their own order. The group ranking (the
-- average place of each song) is shown only to friends who have sent theirs.
-- Only the admin sees each person's own ranking.

create table public.rankings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  release_id uuid not null references public.releases (id) on delete cascade,
  song_ids uuid[] not null,
  submitted_at timestamptz not null default now(),
  primary key (user_id, release_id)
);

alter table public.rankings enable row level security;
revoke all on public.rankings from anon, authenticated;
grant select on public.rankings to authenticated;

create policy "rankings: own, or the admin"
on public.rankings for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin()));

-- The songs of a release that are ranked: the same ones that count toward
-- completing it, in release order.
create function private.ranked_songs(p_release_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(t.song_id order by t.position), '{}')
  from public.release_tracks t
  where t.release_id = p_release_id
    and t.edition = 'standard'
    and not t.is_hidden
    and (t.available_at is null or t.available_at <= now());
$$;

-- Everything the release page needs about ranking, for the person asking.
create function public.ranking_state(p_release_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_songs uuid[];
  v_mine uuid[];
  v_group jsonb;
begin
  if not (private.can_see_release(p_release_id) and private.is_live(p_release_id)) then
    raise exception 'This release is not available' using errcode = '42501';
  end if;
  v_songs := private.ranked_songs(p_release_id);
  select r.song_ids into v_mine from public.rankings r where r.user_id = v_user and r.release_id = p_release_id;
  if v_mine is not null or private.is_admin() then
    select coalesce(jsonb_agg(jsonb_build_object('song_id', g.song_id, 'average', g.average, 'voters', g.voters) order by g.average, g.song_id), '[]'::jsonb)
    into v_group
    from (
      select s.song_id, round(avg(s.place), 2) as average, count(*) as voters
      from public.rankings r
      cross join lateral unnest(r.song_ids) with ordinality as s (song_id, place)
      where r.release_id = p_release_id and s.song_id = any (v_songs)
      group by s.song_id
    ) g;
  end if;
  return jsonb_build_object(
    'can', cardinality(v_songs) >= 3 and exists (select 1 from public.release_completions c where c.user_id = v_user and c.release_id = p_release_id),
    'song_ids', to_jsonb(v_songs),
    'mine', to_jsonb(v_mine),
    'group', v_group
  );
end;
$$;

-- Sends, or changes, the person's own ranking.
create function public.submit_ranking(p_release_id uuid, p_song_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_songs uuid[] := private.ranked_songs(p_release_id);
  v_first boolean;
begin
  if not exists (select 1 from public.release_completions c where c.user_id = v_user and c.release_id = p_release_id)
     or not (private.can_see_release(p_release_id) and private.is_live(p_release_id)) then
    raise exception 'Finish the release before ranking it' using errcode = '42501';
  end if;
  if cardinality(v_songs) < 3 then
    raise exception 'A release needs three tracks or more to be ranked' using errcode = '22023';
  end if;
  if p_song_ids is null
     or cardinality(p_song_ids) <> cardinality(v_songs)
     or not (p_song_ids <@ v_songs and v_songs <@ p_song_ids)
     or (select count(distinct s) from unnest(p_song_ids) s) <> cardinality(v_songs) then
    raise exception 'A ranking has every track of the release once' using errcode = '22023';
  end if;
  v_first := not exists (select 1 from public.rankings r where r.user_id = v_user and r.release_id = p_release_id);
  insert into public.rankings (user_id, release_id, song_ids)
  values (v_user, p_release_id, p_song_ids)
  on conflict (user_id, release_id) do update set song_ids = excluded.song_ids, submitted_at = now();
  if v_first then
    insert into public.activity (user_id, type, release_id) values (v_user, 'release_ranked', p_release_id);
  end if;
end;
$$;

revoke execute on function private.ranked_songs(uuid) from public, anon, authenticated;
revoke execute on function public.ranking_state(uuid) from public, anon;
revoke execute on function public.submit_ranking(uuid, uuid[]) from public, anon;
grant execute on function public.ranking_state(uuid) to authenticated;
grant execute on function public.submit_ranking(uuid, uuid[]) to authenticated;
