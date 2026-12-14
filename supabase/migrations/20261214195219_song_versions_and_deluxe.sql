-- Step 3.5: new mixes of a song, and deluxe tracks.
--
-- A new mix: the admin uploads another version of a song. From then on it is
-- the mix friends hear. Listens stay with the song (they always were counted
-- per song), and the lyrics of the mix before it are copied over. Older mixes
-- stay in the database; friends can hear them only through a release that
-- says so (releases.show_versions, a rule that step 1.1 already enforces).
--
-- A deluxe track: a track added to a release that is already out, with a
-- drop time of its own. Friends cannot see it before that time (step 1.1
-- enforces that too). Deluxe tracks do not count toward completing a
-- release, so adding one never locks shuffle again for anybody.

-- ---------------------------------------------------------------------------
-- 1. Small rules
-- ---------------------------------------------------------------------------
-- A mix has a short name ("Original", "2027 remaster").
alter table public.song_versions
  add constraint song_versions_label_short check (char_length(label) <= 60);

-- A deluxe track always says when it came (or comes) out.
alter table public.release_tracks
  add constraint release_tracks_deluxe_has_time check (edition <> 'deluxe' or available_at is not null);

-- ---------------------------------------------------------------------------
-- 2. Add a mix
-- ---------------------------------------------------------------------------
-- The app picks the id of the new mix, uploads the files to
--   songs/{song_id}/{version_id}/audio.mp3 and analysis.json
-- and only then calls this. It creates the mix with the lyrics of the mix
-- that was current, and makes it the song's current one: all of it or none.
create function public.add_version(
  p_song_id uuid,
  p_version_id uuid,
  p_duration_ms integer,
  p_label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_folder text := 'songs/' || p_song_id::text || '/' || p_version_id::text || '/';
  v_current uuid;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can add a mix' using errcode = '42501';
  end if;

  -- Holds the song still, so two mixes added at the same moment are added
  -- one after the other.
  select s.current_version_id into v_current from public.songs s where s.id = p_song_id for update;
  if not found then
    raise exception 'This song does not exist';
  end if;

  -- A mix must never point at a file that is not there.
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = v_folder || 'audio.mp3'
  ) then
    raise exception 'The audio file of this mix has not been uploaded';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = v_folder || 'analysis.json'
  ) then
    raise exception 'The analysis file of this mix has not been uploaded';
  end if;

  insert into public.song_versions (id, song_id, label, audio_path, duration_ms, analysis_path, lyrics, lyrics_plain)
  values (
    p_version_id, p_song_id, coalesce(p_label, ''), v_folder || 'audio.mp3', p_duration_ms, v_folder || 'analysis.json',
    (select v.lyrics from public.song_versions v where v.id = v_current),
    (select v.lyrics_plain from public.song_versions v where v.id = v_current)
  );

  update public.songs set current_version_id = p_version_id where id = p_song_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Delete an older mix
-- ---------------------------------------------------------------------------
-- The mix friends hear cannot be deleted: another one must be made current
-- first. Listens of the deleted mix stay counted for the song. The answer
-- says whether there was a mix to delete. The app deletes its files first,
-- because files can only be deleted through the storage service.
create function public.remove_version(p_song_id uuid, p_version_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can delete a mix' using errcode = '42501';
  end if;

  -- Holds the song still, so its current mix cannot change under this.
  perform 1 from public.songs s where s.id = p_song_id for update;
  if exists (select 1 from public.songs s where s.id = p_song_id and s.current_version_id = p_version_id) then
    raise exception 'This is the mix friends hear. Make another mix the current one first.';
  end if;

  delete from public.song_versions v where v.id = p_version_id and v.song_id = p_song_id;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Add a deluxe track
-- ---------------------------------------------------------------------------
-- Like add_track, for a release that is already out: the new track is marked
-- deluxe and gets its own drop time (now, when none is given or the one given
-- has passed). All of it or none, so friends never see it for a moment as an
-- ordinary track.
create function public.add_deluxe_track(
  p_release_id uuid,
  p_song_id uuid,
  p_version_id uuid,
  p_title text,
  p_duration_ms integer,
  p_available_at timestamptz default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_position integer;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can add a track' using errcode = '42501';
  end if;
  if not exists (select 1 from public.releases r where r.id = p_release_id) then
    raise exception 'This release does not exist';
  end if;
  if not private.is_live(p_release_id) then
    raise exception 'Deluxe tracks are for a release that is already out';
  end if;

  v_position := public.add_track(p_release_id, p_song_id, p_version_id, p_title, p_duration_ms);

  update public.release_tracks t
  set edition = 'deluxe', available_at = greatest(coalesce(p_available_at, now()), now())
  where t.release_id = p_release_id and t.song_id = p_song_id;

  return v_position;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Deluxe tracks do not count toward completing a release
-- ---------------------------------------------------------------------------
-- The same function as in step 2.5, with one more condition: only the
-- standard tracks are counted. A friend who has heard those has completed the
-- release, whatever is added to it later.
create or replace function private.release_progress(p_user_id uuid, p_release_id uuid)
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
      and t.edition = 'standard'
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
-- 6. Who may run them
-- ---------------------------------------------------------------------------
-- Only logged-in requests may try; the functions themselves then let only the
-- admin through.
revoke execute on function
  public.add_version(uuid, uuid, integer, text),
  public.remove_version(uuid, uuid),
  public.add_deluxe_track(uuid, uuid, uuid, text, integer, timestamptz)
from public, anon;

grant execute on function
  public.add_version(uuid, uuid, integer, text),
  public.remove_version(uuid, uuid),
  public.add_deluxe_track(uuid, uuid, uuid, text, integer, timestamptz)
to authenticated;

-- Tell the API layer about the new functions right away.
notify pgrst, 'reload schema';
