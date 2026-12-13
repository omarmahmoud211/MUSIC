-- Step 1.5: the tracks of a release.
--
-- Adding, ordering and removing a track each change several rows that must
-- stay in step (the song, its version, its place on the release). So each is
-- one function: either all of it happens or none of it.
--
-- The functions run with the rights of the person calling them (security
-- invoker), so the access rules of step 1.1 still apply to every row they
-- touch. Each one also starts by asking for the admin, so that anyone else
-- gets a clear refusal instead of a quiet "nothing changed".

-- ---------------------------------------------------------------------------
-- 1. No two tracks of a release share a position
-- ---------------------------------------------------------------------------
-- Deferrable: checked at the end of each statement, so that one UPDATE can
-- swap two positions. The new rule comes with its own index, which replaces
-- the old one.
drop index public.release_tracks_release_position_idx;

alter table public.release_tracks
  add constraint release_tracks_position_unique
  unique (release_id, position) deferrable initially immediate;

-- ---------------------------------------------------------------------------
-- 2. Add a track
-- ---------------------------------------------------------------------------
-- The app picks the two ids, uploads the files to
--   songs/{song_id}/{version_id}/audio.mp3 and analysis.json
-- and only then calls this. It creates the song, its first version and its
-- place at the end of the release, and answers with that position.
create function public.add_track(
  p_release_id uuid,
  p_song_id uuid,
  p_version_id uuid,
  p_title text,
  p_duration_ms integer
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_folder text := 'songs/' || p_song_id::text || '/' || p_version_id::text || '/';
  v_position integer;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can add a track' using errcode = '42501';
  end if;

  -- Holds the release still, so two tracks added at the same moment cannot
  -- get the same position.
  perform 1 from public.releases r where r.id = p_release_id for update;
  if not found then
    raise exception 'This release does not exist';
  end if;

  -- A track must never point at a file that is not there.
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = v_folder || 'audio.mp3'
  ) then
    raise exception 'The audio file of this track has not been uploaded';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = v_folder || 'analysis.json'
  ) then
    raise exception 'The analysis file of this track has not been uploaded';
  end if;

  insert into public.songs (id, title)
  values (p_song_id, coalesce(p_title, ''));

  insert into public.song_versions (id, song_id, audio_path, duration_ms, analysis_path)
  values (p_version_id, p_song_id, v_folder || 'audio.mp3', p_duration_ms, v_folder || 'analysis.json');

  update public.songs set current_version_id = p_version_id where id = p_song_id;

  select coalesce(max(t.position), 0) + 1 into v_position
  from public.release_tracks t
  where t.release_id = p_release_id;

  insert into public.release_tracks (release_id, song_id, position)
  values (p_release_id, p_song_id, v_position);

  return v_position;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Put the tracks in a new order
-- ---------------------------------------------------------------------------
-- p_song_ids is the whole tracklist in its new order.
create function public.reorder_tracks(p_release_id uuid, p_song_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can reorder tracks' using errcode = '42501';
  end if;

  perform 1 from public.releases r where r.id = p_release_id for update;

  -- The list must be the tracks of this release, each exactly once.
  if cardinality(p_song_ids) is distinct from (
       select count(*)::integer from public.release_tracks t where t.release_id = p_release_id
     )
     or (select count(distinct s) from unnest(p_song_ids) as s) is distinct from cardinality(p_song_ids)
     or exists (
       select 1 from public.release_tracks t
       where t.release_id = p_release_id and t.song_id <> all (p_song_ids)
     )
  then
    raise exception 'The new order must list every track of the release exactly once';
  end if;

  update public.release_tracks t
  set position = o.position
  from unnest(p_song_ids) with ordinality as o (song_id, position)
  where t.release_id = p_release_id
    and t.song_id = o.song_id
    and t.position <> o.position;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Take a track off a release
-- ---------------------------------------------------------------------------
-- A song that is then on no release at all is deleted, with its versions and
-- credits; the answer says whether that happened. The app deletes that song's
-- files first, because files can only be deleted through the storage service.
-- Asking twice does no harm: the second time simply changes nothing.
create function public.remove_track(p_release_id uuid, p_song_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_song_deleted boolean;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can remove a track' using errcode = '42501';
  end if;

  perform 1 from public.releases r where r.id = p_release_id for update;

  delete from public.release_tracks t
  where t.release_id = p_release_id and t.song_id = p_song_id;

  delete from public.songs s
  where s.id = p_song_id
    and not exists (select 1 from public.release_tracks t where t.song_id = s.id);
  v_song_deleted := found;

  -- Close the gap, keeping the order.
  update public.release_tracks t
  set position = o.position
  from (
    select x.song_id, row_number() over (order by x.position) as position
    from public.release_tracks x
    where x.release_id = p_release_id
  ) o
  where t.release_id = p_release_id
    and t.song_id = o.song_id
    and t.position <> o.position;

  return v_song_deleted;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Delete a release
-- ---------------------------------------------------------------------------
-- Songs that are on this release and on no other go with it. The answer says
-- whether there was a release to delete. As above, the app deletes the files
-- first.
create function public.delete_release(p_release_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can delete a release' using errcode = '42501';
  end if;

  delete from public.songs s
  where exists (
      select 1 from public.release_tracks t
      where t.song_id = s.id and t.release_id = p_release_id
    )
    and not exists (
      select 1 from public.release_tracks t
      where t.song_id = s.id and t.release_id <> p_release_id
    );

  delete from public.releases r where r.id = p_release_id;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Who may run them
-- ---------------------------------------------------------------------------
-- A new function can be run by anyone until that is taken away. Only
-- logged-in requests may try; the functions themselves then let only the
-- admin through.
revoke execute on function
  public.add_track(uuid, uuid, uuid, text, integer),
  public.reorder_tracks(uuid, uuid[]),
  public.remove_track(uuid, uuid),
  public.delete_release(uuid)
from public, anon;

grant execute on function
  public.add_track(uuid, uuid, uuid, text, integer),
  public.reorder_tracks(uuid, uuid[]),
  public.remove_track(uuid, uuid),
  public.delete_release(uuid)
to authenticated;

-- Tell the API layer about the new functions right away.
notify pgrst, 'reload schema';
