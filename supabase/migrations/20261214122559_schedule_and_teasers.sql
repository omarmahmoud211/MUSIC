-- Step 1.9: scheduling, the countdown's teaser, and the audience picker.
--
-- The access rules already go by a release's drop time: before it, a friend
-- in the audience may read the blurred cover and nothing else (no row of the
-- release, no song, no lyrics, no sound file); from that moment on,
-- everything. Nothing has to run at the drop time itself.
--
-- This migration adds what the admin needs to set a release up that way
-- (schedule it, choose who gets it) and the one thing a friend may read before
-- the drop: a teaser without the title, the track titles or any file path.

-- ---------------------------------------------------------------------------
-- 1. What a release needs before friends may see it
-- ---------------------------------------------------------------------------
-- Shared by "publish now" and "schedule": only the admin, and only a release
-- that looks finished (a title, a cover, a track). Locks the release's row
-- and hands it back.
create function private.require_ready(p_release_id uuid)
returns public.releases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_release public.releases;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can publish a release' using errcode = '42501';
  end if;

  select * into v_release from public.releases r where r.id = p_release_id for update;
  if not found then
    raise exception 'This release does not exist';
  end if;

  if btrim(v_release.title) = '' then
    raise exception 'This release needs a title before it can be published';
  end if;

  -- Both cover files: the sharp one and the blurred one.
  if v_release.cover_path is null or v_release.cover_blur_path is null
    or (
      select count(*) from storage.objects o
      where o.bucket_id = 'media' and o.name in (v_release.cover_path, v_release.cover_blur_path)
    ) < 2
  then
    raise exception 'This release needs a cover before it can be published';
  end if;

  -- At least one track that friends can play.
  if not exists (
    select 1
    from public.release_tracks t
    join public.songs s on s.id = t.song_id
    where t.release_id = p_release_id
      and s.current_version_id is not null
      and not t.is_hidden
  ) then
    raise exception 'This release needs at least one track before it can be published';
  end if;

  return v_release;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Publish now (as before, with the checks moved into the helper)
-- ---------------------------------------------------------------------------
-- Answers with the drop time. A release that was out before keeps its first
-- drop time; a drop time in the future (or none) becomes "now".
create or replace function public.publish_release(p_release_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_release_at timestamptz;
begin
  perform private.require_ready(p_release_id);

  update public.releases r
  set status = 'live',
      release_at = least(coalesce(r.release_at, now()), now())
  where r.id = p_release_id
  returning r.release_at into v_release_at;

  return v_release_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Schedule a release, or move its drop time
-- ---------------------------------------------------------------------------
-- From this call on, friends in the audience see the countdown. At the drop
-- time the release opens by itself. A release that is already out cannot be
-- scheduled: it has to be taken back to a draft first.
create function public.schedule_release(p_release_id uuid, p_release_at timestamptz)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_release public.releases;
begin
  v_release := private.require_ready(p_release_id);

  if p_release_at is null or p_release_at < now() + interval '1 minute' then
    raise exception 'Pick a time that is at least a minute from now';
  end if;
  if p_release_at > now() + interval '2 years' then
    raise exception 'Pick a time within the next two years';
  end if;
  if v_release.status <> 'draft' and v_release.release_at <= now() then
    raise exception 'This release is already out. Take it back to a draft before giving it a new time';
  end if;

  update public.releases r
  set status = 'scheduled',
      release_at = p_release_at
  where r.id = p_release_id;

  return p_release_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Who gets a release
-- ---------------------------------------------------------------------------
-- Sets "everyone" or "selected friends" and the list of selected friends in
-- one go, so a release is never half-way between two audiences. The list is
-- kept while the release is for everyone, so switching back loses nothing.
-- Answers with how many friends are on the list.
create function public.set_audience(p_release_id uuid, p_mode public.audience_mode, p_user_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(p_user_ids, '{}');
begin
  if not private.is_admin() then
    raise exception 'Only the admin can choose who gets a release' using errcode = '42501';
  end if;

  perform 1 from public.releases r where r.id = p_release_id for update;
  if not found then
    raise exception 'This release does not exist';
  end if;

  update public.releases r set audience_mode = p_mode where r.id = p_release_id;

  delete from public.release_audience a
  where a.release_id = p_release_id and not (a.user_id = any (v_ids));

  -- Only people who have an account; anything else in the list is skipped.
  insert into public.release_audience (release_id, user_id)
  select p_release_id, p.id from public.profiles p where p.id = any (v_ids)
  on conflict do nothing;

  return (select count(*)::integer from public.release_audience a where a.release_id = p_release_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The teaser: what a friend may know before the drop
-- ---------------------------------------------------------------------------
-- One row per release that is scheduled, has not dropped yet, and has this
-- person in its audience. It carries the drop time, the number of tracks, the
-- teaser text and the colors of the cover (the blurred cover itself is a file
-- they may read). It leaves out the title, the track titles and every file
-- path. `server_now` lets the app count down by the server's clock instead of
-- the device's.
--
-- This runs with the rights of its owner, because the table itself gives a
-- friend no row before the drop.
create function public.upcoming_releases()
returns table (
  id uuid,
  release_at timestamptz,
  track_count integer,
  teaser_text text,
  palette jsonb,
  theme jsonb,
  server_now timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    r.release_at,
    (
      select count(*)::integer
      from public.release_tracks t
      join public.songs s on s.id = t.song_id
      where t.release_id = r.id
        and not t.is_hidden
        and s.current_version_id is not null
    ),
    nullif(btrim(r.teaser_text), ''),
    r.palette,
    r.theme,
    now()
  from public.releases r
  where r.status <> 'draft'
    and r.release_at > now()
    and private.can_see_release(r.id)
  order by r.release_at, r.id;
$$;

-- The teaser text is a line or two, not a letter.
alter table public.releases
  add constraint releases_teaser_short check (teaser_text is null or char_length(teaser_text) <= 280);

-- ---------------------------------------------------------------------------
-- 6. Who may run them
-- ---------------------------------------------------------------------------
revoke execute on function
  private.require_ready(uuid),
  public.schedule_release(uuid, timestamptz),
  public.set_audience(uuid, public.audience_mode, uuid[]),
  public.upcoming_releases()
from public, anon;

grant execute on function
  private.require_ready(uuid),
  public.schedule_release(uuid, timestamptz),
  public.set_audience(uuid, public.audience_mode, uuid[]),
  public.upcoming_releases()
to authenticated;

-- Tell the API layer about the new functions right away.
notify pgrst, 'reload schema';
