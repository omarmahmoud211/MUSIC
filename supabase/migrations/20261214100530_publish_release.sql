-- Step 1.6: publishing a release, and taking it back.
--
-- A release that friends can see must look finished: a title, a cover and at
-- least one track. Publishing checks all three and flips the release in one
-- go, so a half-made release can never go out by a slip of the app.
--
-- Like the track functions, these run with the rights of the person calling
-- them, and start by asking for the admin.

-- ---------------------------------------------------------------------------
-- 1. Publish now
-- ---------------------------------------------------------------------------
-- Answers with the drop time. A release that was out before keeps its first
-- drop time; a drop time in the future (or none) becomes "now".
create function public.publish_release(p_release_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_release public.releases;
  v_release_at timestamptz;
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

  update public.releases r
  set status = 'live',
      release_at = least(coalesce(r.release_at, now()), now())
  where r.id = p_release_id
  returning r.release_at into v_release_at;

  return v_release_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Take a release back
-- ---------------------------------------------------------------------------
-- Makes it a draft again: friends lose it at once. Its drop time is kept, so
-- publishing it again does not make it look like a new release. Answers
-- whether it was published.
create function public.unpublish_release(p_release_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_changed integer;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can take a release back' using errcode = '42501';
  end if;

  update public.releases r
  set status = 'draft'
  where r.id = p_release_id and r.status <> 'draft';
  get diagnostics v_changed = row_count;

  return v_changed > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Who may run them
-- ---------------------------------------------------------------------------
revoke execute on function
  public.publish_release(uuid),
  public.unpublish_release(uuid)
from public, anon;

grant execute on function
  public.publish_release(uuid),
  public.unpublish_release(uuid)
to authenticated;

-- Tell the API layer about the new functions right away.
notify pgrst, 'reload schema';
