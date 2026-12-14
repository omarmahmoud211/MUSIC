-- Step 4.2: hidden tracks, and the list of extras as a new friend gets it.
--
-- A hidden track is a track of a release that friends do not get until a
-- rule passes. The track carries the flag (release_tracks.is_hidden, there
-- since step 1.1) and the song carries one extra of the kind hidden_track,
-- which holds the rule: the same six rules as any other extra, and it can be
-- opened by hand like any other. While the rule has not passed for a friend,
-- the track, its song, its mixes, its lyrics and its files are not theirs to
-- read, exactly as before. Once it has passed, the track joins the tracklist
-- for that friend.
--
-- A hidden track never counts toward completing a release, before or after
-- it opens: private.release_progress still leaves out every track that
-- carries the flag.

-- ---------------------------------------------------------------------------
-- 1. One rule per hidden track
-- ---------------------------------------------------------------------------
alter table public.extras
  add constraint extras_hidden_track_on_song check (kind <> 'hidden_track' or song_id is not null);
create unique index extras_one_hidden_rule_per_song on public.extras (song_id) where kind = 'hidden_track';

-- ---------------------------------------------------------------------------
-- 2. When a track is out for a person
-- ---------------------------------------------------------------------------
-- Is this track out for this person, as far as its drop time and its hiding
-- go? Says nothing about whether the person may see the release. With no
-- person: for a friend who has not listened to anything yet.
create function private.track_out_for(p_user_id uuid, p_release_id uuid, p_song_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.release_tracks t
    where t.release_id = p_release_id
      and t.song_id = p_song_id
      and (t.available_at is null or t.available_at <= now())
      and (
        not t.is_hidden
        or exists (
          select 1
          from public.extras x
          where x.song_id = t.song_id
            and x.kind = 'hidden_track'
            and private.extra_rule_passes(p_user_id, x.id)
        )
      )
  );
$$;
revoke execute on function private.track_out_for(uuid, uuid, uuid) from public, anon, authenticated;

-- The same function as in step 1.1, except that a hidden track is no longer
-- shut for good: it is available once its rule has passed for the person.
create or replace function private.track_available(p_release_id uuid, p_song_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
    or (
      private.can_see_release(p_release_id)
      and private.is_live(p_release_id)
      and private.track_out_for((select auth.uid()), p_release_id, p_song_id)
    );
$$;

-- ---------------------------------------------------------------------------
-- 3. Hiding a track, and showing it again
-- ---------------------------------------------------------------------------
-- Hides a track of a release and gives its song the extra that holds the
-- rule, if it has none yet. The rule starts as "only by hand" and secret, so
-- that nothing shows until the admin has chosen. Answers with the extra's id.
create function public.hide_track(p_release_id uuid, p_song_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_extra uuid;
begin
  if not private.is_admin() then
    raise exception 'Only the admin can hide a track' using errcode = '42501';
  end if;
  if not exists (select 1 from public.release_tracks t where t.release_id = p_release_id and t.song_id = p_song_id) then
    raise exception 'This song is not on this release';
  end if;
  -- A release keeps at least one track that is there for everyone.
  if not exists (
    select 1 from public.release_tracks t
    where t.release_id = p_release_id and t.song_id <> p_song_id and not t.is_hidden
  ) then
    raise exception 'A release needs at least one track that is not hidden';
  end if;

  update public.release_tracks t set is_hidden = true where t.release_id = p_release_id and t.song_id = p_song_id;

  select x.id into v_extra from public.extras x where x.song_id = p_song_id and x.kind = 'hidden_track';
  if v_extra is null then
    insert into public.extras (song_id, kind, rule_type, show_when_locked)
    values (p_song_id, 'hidden_track', 'manual', false)
    returning id into v_extra;
  end if;
  return v_extra;
end;
$$;

-- Makes a hidden track an ordinary one again: every friend who may play the
-- release gets it. Its rule goes, unless the song is still hidden on another
-- release.
create function public.show_track(p_release_id uuid, p_song_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can show a hidden track' using errcode = '42501';
  end if;
  update public.release_tracks t set is_hidden = false where t.release_id = p_release_id and t.song_id = p_song_id;
  if not found then
    raise exception 'This song is not on this release';
  end if;
  if not exists (select 1 from public.release_tracks t where t.song_id = p_song_id and t.is_hidden) then
    delete from public.extras x where x.song_id = p_song_id and x.kind = 'hidden_track';
  end if;
end;
$$;

revoke execute on function public.hide_track(uuid, uuid), public.show_track(uuid, uuid) from public, anon;
grant execute on function public.hide_track(uuid, uuid), public.show_track(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. What a friend is shown of a release's extras
-- ---------------------------------------------------------------------------
-- The same list as in step 4.1, with two additions.
--
-- The rule of a hidden track is listed for the track it hides: locked (when
-- it may be shown locked) with how far along the friend is, or open once the
-- track has joined the tracklist. Locked, it says nothing of the song.
--
-- p_as_friend: for the admin's preview. The admin then gets the list as a
-- friend who has not listened to anything and for whom nothing was opened by
-- hand: what is locked comes locked, without its words and file. For anyone
-- else it changes nothing.
drop function public.release_extras(uuid);
create function public.release_extras(p_release_id uuid, p_as_friend boolean default false)
returns table (
  id uuid,
  release_id uuid,
  song_id uuid,
  kind public.extra_kind,
  title text,
  "position" integer,
  unlocked boolean,
  body text,
  media_path text,
  rule_type public.extra_rule,
  rule_song_id uuid,
  rule_release_id uuid,
  unlock_at timestamptz,
  have bigint,
  need bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_admin boolean := private.is_admin();
  -- The admin as himself gets everything, open.
  v_all boolean;
  -- The person whose listens count: nobody in the admin's preview.
  v_user uuid;
  v_extra public.extras%rowtype;
  v_open boolean;
  v_have bigint;
  v_need bigint;
begin
  if not v_admin and not (private.is_member() and private.can_see_release(p_release_id) and private.is_live(p_release_id)) then
    return;
  end if;
  v_all := v_admin and not coalesce(p_as_friend, false);
  v_user := case when v_admin and not v_all then null else (select auth.uid()) end;

  for v_extra in
    select x.*
    from public.extras x
    where x.release_id = p_release_id
      or exists (
        select 1
        from public.release_tracks t
        where t.release_id = p_release_id
          and t.song_id = x.song_id
          and (
            v_all
            -- The rule of a hidden track: for the track it hides, once that is due.
            or (x.kind = 'hidden_track' and t.is_hidden and (t.available_at is null or t.available_at <= now()))
            -- Anything else of a song: when the song is out for the person.
            or (x.kind <> 'hidden_track' and private.track_out_for(v_user, t.release_id, t.song_id))
          )
      )
    order by (x.release_id is null), x.song_id, x.position, x.created_at, x.id
  loop
    v_open := v_all or private.extra_rule_passes(v_user, v_extra.id);
    continue when not v_open and not v_extra.show_when_locked;

    v_have := null;
    v_need := null;
    if v_extra.rule_type = 'song_listens' and v_extra.rule_song_id is not null then
      v_need := v_extra.rule_threshold;
      select coalesce(max(o.full_listens), 0) into v_have
      from public.song_totals o where o.user_id = v_user and o.song_id = v_extra.rule_song_id;
    elsif v_extra.rule_type = 'release_complete' and v_extra.rule_release_id is not null then
      select p.heard, p.tracks into v_have, v_need from private.release_progress(v_user, v_extra.rule_release_id) p;
    elsif v_extra.rule_type = 'group_goal' and num_nonnulls(v_extra.rule_song_id, v_extra.rule_release_id) = 1 then
      v_need := v_extra.rule_threshold;
      v_have := private.group_listens(v_extra.rule_song_id, v_extra.rule_release_id);
    end if;

    id := v_extra.id;
    release_id := v_extra.release_id;
    -- A hidden track that is still locked does not say which song it is.
    song_id := case when v_open or v_extra.kind <> 'hidden_track' then v_extra.song_id end;
    kind := v_extra.kind;
    title := v_extra.title;
    "position" := v_extra.position;
    unlocked := v_open;
    body := case when v_open then v_extra.body end;
    media_path := case when v_open then v_extra.media_path end;
    rule_type := v_extra.rule_type;
    rule_song_id := v_extra.rule_song_id;
    rule_release_id := v_extra.rule_release_id;
    unlock_at := case when v_extra.rule_type = 'date' then v_extra.rule_unlock_at end;
    have := v_have;
    need := v_need;
    return next;
  end loop;
end;
$$;

revoke execute on function public.release_extras(uuid, boolean) from public, anon;
grant execute on function public.release_extras(uuid, boolean) to authenticated;

-- Tell the API layer about the new functions right away.
notify pgrst, 'reload schema';
