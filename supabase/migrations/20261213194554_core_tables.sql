-- Step 1.1: core tables, helper functions and access rules.
--
-- How access works, in short:
--   * Nobody can do anything until a rule below allows it.
--   * Visitors who are not logged in get nothing from these tables.
--   * A "member" is a logged-in user who has a row in `profiles`. Those rows are
--     only ever created by the server (the invite function in step 1.2), so an
--     account without a profile sees nothing, even if sign-up were left open.
--   * The admin reads and writes everything.
--   * A friend reads a release only when it is published, they are in its
--     audience, and its drop time has passed. Songs, versions, lyrics, credits
--     and files follow from that.
--
-- This project does not hand out table permissions automatically, so every
-- table below gets explicit grants.

-- ---------------------------------------------------------------------------
-- 1. A private place for helper functions
-- ---------------------------------------------------------------------------
-- The helpers run with full rights so they can look things up on a friend's
-- behalf. Keeping them in a schema the app cannot call directly follows the
-- Supabase guidance for functions used inside access rules.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Fixed lists of values
-- ---------------------------------------------------------------------------

create type public.user_role as enum ('admin', 'listener');
create type public.invite_kind as enum ('invite', 'reset');
create type public.release_type as enum ('single', 'ep', 'album');
create type public.release_status as enum ('draft', 'scheduled', 'live');
create type public.audience_mode as enum ('everyone', 'selected');
create type public.shuffle_lock_mode as enum ('all_tracks', 'in_order');
create type public.track_edition as enum ('standard', 'deluxe');
create type public.visualizer_style as enum ('auto', 'glow', 'bars', 'particles');

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------

-- One row per person. The id is the login account's id.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  display_name text not null,
  avatar_emoji text not null default '🎧',
  avatar_color text not null default '#7c3aed',
  role public.user_role not null default 'listener',
  created_at timestamptz not null default now(),
  constraint profiles_username_key unique (username),
  -- The login email is built from the username, so it stays simple:
  -- lowercase letters, digits and underscore, 3 to 20 characters.
  constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 40),
  constraint profiles_avatar_emoji_length check (char_length(avatar_emoji) between 1 and 16),
  constraint profiles_avatar_color_format check (avatar_color ~ '^#[0-9a-fA-F]{6}$')
);

-- Invite links and password-reset links. The code is always made by the
-- database, so it is always long and random.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  code text not null default replace(gen_random_uuid()::text, '-', ''),
  label text not null default '',
  kind public.invite_kind not null default 'invite',
  user_id uuid references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  redeemed_by uuid references public.profiles (id) on delete set null,
  redeemed_at timestamptz,
  constraint invites_code_key unique (code),
  constraint invites_code_length check (char_length(code) >= 24),
  -- A reset link belongs to one person. An invite link belongs to nobody yet.
  constraint invites_reset_has_user check ((kind = 'reset') = (user_id is not null))
);
create index invites_user_id_idx on public.invites (user_id);
create index invites_redeemed_by_idx on public.invites (redeemed_by);

-- The listen rules. Always exactly one row (id = 1).
create table public.settings (
  id smallint primary key default 1,
  play_seconds integer not null default 30,
  full_listen_percent integer not null default 80,
  daily_full_listen_cap integer not null default 10,
  default_shuffle_lock boolean not null default true,
  day_one_hours integer not null default 24,
  reactions_per_song integer not null default 20,
  reaction_emoji text[] not null default array['🔥', '😭', '🤯', '❤️', '😂', '💀'],
  constraint settings_single_row check (id = 1),
  constraint settings_play_seconds_range check (play_seconds between 1 and 600),
  constraint settings_full_listen_percent_range check (full_listen_percent between 1 and 100),
  constraint settings_daily_cap_range check (daily_full_listen_cap between 1 and 1000),
  constraint settings_day_one_hours_range check (day_one_hours between 1 and 720),
  constraint settings_reactions_range check (reactions_per_song between 0 and 1000),
  constraint settings_reaction_emoji_count check (cardinality(reaction_emoji) between 1 and 12)
);
insert into public.settings default values;

-- A single, EP or album.
--   status = draft      Omar is still working on it. Friends see nothing.
--   status = scheduled  Published, drops at release_at.
--   status = live       Published.
-- The drop time is what unlocks a release: whatever the status says, friends
-- get nothing but the teaser until release_at has passed.
-- shuffle_lock: empty means "follow the default in settings".
create table public.releases (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  type public.release_type not null default 'single',
  status public.release_status not null default 'draft',
  release_at timestamptz,
  cover_path text,
  cover_blur_path text,
  palette jsonb,
  theme jsonb,
  note_text text,
  note_audio_path text,
  intro_video_path text,
  audience_mode public.audience_mode not null default 'everyone',
  show_titles_before_drop boolean not null default false,
  teaser_text text,
  shuffle_lock boolean,
  shuffle_lock_mode public.shuffle_lock_mode not null default 'all_tracks',
  allow_lyric_cards boolean not null default false,
  show_versions boolean not null default false,
  created_at timestamptz not null default now(),
  -- A published release needs a title and a drop time.
  constraint releases_published_complete check (
    status = 'draft' or (release_at is not null and btrim(title) <> '')
  ),
  -- Files of a release live in its own folder: releases/{id}/...
  constraint releases_paths_in_own_folder check (
    (cover_path is null or starts_with(cover_path, 'releases/' || id::text || '/'))
    and (cover_blur_path is null or starts_with(cover_blur_path, 'releases/' || id::text || '/'))
    and (note_audio_path is null or starts_with(note_audio_path, 'releases/' || id::text || '/'))
    and (intro_video_path is null or starts_with(intro_video_path, 'releases/' || id::text || '/'))
  ),
  constraint releases_theme_is_object check (theme is null or jsonb_typeof(theme) = 'object')
);

-- Who may see a release whose audience is "selected friends".
create table public.release_audience (
  release_id uuid not null references public.releases (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (release_id, user_id)
);
create index release_audience_user_id_idx on public.release_audience (user_id);

-- A song. Its audio and lyrics live in song_versions (one row per mix).
-- features: the featured artists' names, shown in the title line.
create table public.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  features text[] not null default '{}',
  current_version_id uuid,
  visualizer_style public.visualizer_style not null default 'auto',
  loop_video_path text,
  theme jsonb,
  created_at timestamptz not null default now(),
  constraint songs_loop_video_in_own_folder check (
    loop_video_path is null or starts_with(loop_video_path, 'songs/' || id::text || '/')
  ),
  constraint songs_theme_is_object check (theme is null or jsonb_typeof(theme) = 'object')
);

-- One mix of a song: the MP3, its length, its analysis file and its lyrics.
create table public.song_versions (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references public.songs (id) on delete cascade,
  label text not null default '',
  audio_path text not null,
  duration_ms integer not null,
  analysis_path text,
  lyrics jsonb,
  lyrics_plain text,
  created_at timestamptz not null default now(),
  constraint song_versions_song_id_id_key unique (song_id, id),
  constraint song_versions_duration_positive check (duration_ms > 0),
  -- Files of a version live in songs/{song_id}/{version_id}/...
  constraint song_versions_paths_in_own_folder check (
    starts_with(audio_path, 'songs/' || song_id::text || '/' || id::text || '/')
    and (analysis_path is null or starts_with(analysis_path, 'songs/' || song_id::text || '/' || id::text || '/'))
  ),
  constraint song_versions_lyrics_is_array check (lyrics is null or jsonb_typeof(lyrics) = 'array')
);

-- A song's current version must be one of its own versions. Deleting that
-- version just empties the pointer.
alter table public.songs
  add constraint songs_current_version_fkey
  foreign key (id, current_version_id)
  references public.song_versions (song_id, id)
  on delete set null (current_version_id);

-- Which songs are on which release, and in what order.
--   available_at: a later drop time for a deluxe track (empty = with the release).
--   is_hidden: a hidden track. Friends cannot see it until the unlock rules of
--              Phase 4 exist.
create table public.release_tracks (
  release_id uuid not null references public.releases (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  position integer not null,
  edition public.track_edition not null default 'standard',
  available_at timestamptz,
  is_hidden boolean not null default false,
  primary key (release_id, song_id),
  constraint release_tracks_position_positive check (position >= 1)
);
create index release_tracks_song_id_idx on public.release_tracks (song_id);
create index release_tracks_release_position_idx on public.release_tracks (release_id, position);

-- Credits (role and name) for a release or for a song, never both.
create table public.credits (
  id uuid primary key default gen_random_uuid(),
  release_id uuid references public.releases (id) on delete cascade,
  song_id uuid references public.songs (id) on delete cascade,
  role text not null,
  name text not null,
  position integer not null default 1,
  constraint credits_one_parent check (num_nonnulls(release_id, song_id) = 1)
);
create index credits_release_id_idx on public.credits (release_id);
create index credits_song_id_idx on public.credits (song_id);

-- ---------------------------------------------------------------------------
-- 4. Helper functions used by the access rules
-- ---------------------------------------------------------------------------
-- All of them answer for the person making the request.

-- Is this a logged-in person with a profile?
create function private.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = (select auth.uid())
  );
$$;

-- Is this the admin?
create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

-- May this person know the release exists? True when it is published and they
-- are in its audience. It says nothing about whether it has dropped yet.
create function private.can_see_release(p_release_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
    or (
      private.is_member()
      and exists (
        select 1
        from public.releases r
        where r.id = p_release_id
          and r.status <> 'draft'
          and (
            r.audience_mode = 'everyone'
            or exists (
              select 1
              from public.release_audience a
              where a.release_id = r.id
                and a.user_id = (select auth.uid())
            )
          )
      )
    );
$$;

-- Has the release dropped? Uses the server's clock, never the device's.
create function private.is_live(p_release_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.releases r
    where r.id = p_release_id
      and r.status <> 'draft'
      and r.release_at is not null
      and r.release_at <= now()
  );
$$;

-- May this person play this track of this release right now?
create function private.track_available(p_release_id uuid, p_song_id uuid)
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
      and exists (
        select 1
        from public.release_tracks t
        where t.release_id = p_release_id
          and t.song_id = p_song_id
          and not t.is_hidden
          and (t.available_at is null or t.available_at <= now())
      )
    );
$$;

-- Is the song an available track on at least one release this person can see?
create function private.song_available(p_song_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
    or exists (
      select 1
      from public.release_tracks t
      where t.song_id = p_song_id
        and private.track_available(t.release_id, t.song_id)
    );
$$;

-- May this person read this mix of a song? The current mix of an available
-- song: yes. An older mix: only through a release that shows older versions.
create function private.version_available(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
    or exists (
      select 1
      from public.song_versions v
      join public.songs s on s.id = v.song_id
      where v.id = p_version_id
        and (
          (s.current_version_id = v.id and private.song_available(s.id))
          or exists (
            select 1
            from public.release_tracks t
            join public.releases r on r.id = t.release_id
            where t.song_id = s.id
              and r.show_versions
              and private.track_available(t.release_id, t.song_id)
          )
        )
    );
$$;

-- May this person read this file in the media bucket? The file's path says
-- which release or song it belongs to, and the same checks apply:
--   releases/{release_id}/cover_blur.jpg   anyone in the audience, even before the drop
--   releases/{release_id}/{other file}     audience, after the drop
--   songs/{song_id}/{version_id}/{file}    when that version is readable
--   songs/{song_id}/{file}                 when the song is available
-- Anything else (extras arrive in Phase 4) is refused.
create function private.can_read_media(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts text[] := string_to_array(p_name, '/');
  part_count integer := coalesce(array_length(string_to_array(p_name, '/'), 1), 0);
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if private.is_admin() then
    return true;
  end if;
  if not private.is_member() then
    return false;
  end if;

  if parts[1] = 'releases' and part_count = 3 and parts[2] ~ uuid_pattern then
    if parts[3] = 'cover_blur.jpg' then
      return private.can_see_release(parts[2]::uuid);
    end if;
    return private.can_see_release(parts[2]::uuid) and private.is_live(parts[2]::uuid);
  end if;

  if parts[1] = 'songs' and part_count = 4 and parts[2] ~ uuid_pattern and parts[3] ~ uuid_pattern then
    return exists (
        select 1
        from public.song_versions v
        where v.id = parts[3]::uuid and v.song_id = parts[2]::uuid
      )
      and private.version_available(parts[3]::uuid);
  end if;

  if parts[1] = 'songs' and part_count = 3 and parts[2] ~ uuid_pattern then
    return private.song_available(parts[2]::uuid);
  end if;

  return false;
end;
$$;

-- Only logged-in requests and server functions may run the helpers.
revoke execute on function
  private.is_member(),
  private.is_admin(),
  private.can_see_release(uuid),
  private.is_live(uuid),
  private.track_available(uuid, uuid),
  private.song_available(uuid),
  private.version_available(uuid),
  private.can_read_media(text)
from public, anon;

grant execute on function
  private.is_member(),
  private.is_admin(),
  private.can_see_release(uuid),
  private.is_live(uuid),
  private.track_available(uuid, uuid),
  private.song_available(uuid),
  private.version_available(uuid),
  private.can_read_media(text)
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Table permissions and access rules
-- ---------------------------------------------------------------------------
-- Two layers. The grants say which actions a logged-in request may attempt at
-- all. The policies then decide row by row.

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.settings enable row level security;
alter table public.releases enable row level security;
alter table public.release_audience enable row level security;
alter table public.songs enable row level security;
alter table public.song_versions enable row level security;
alter table public.release_tracks enable row level security;
alter table public.credits enable row level security;

revoke all on table
  public.profiles,
  public.invites,
  public.settings,
  public.releases,
  public.release_audience,
  public.songs,
  public.song_versions,
  public.release_tracks,
  public.credits
from anon, authenticated, service_role;

-- Server functions (step 1.2 onward) work with the service role.
grant select, insert, update, delete on table
  public.profiles,
  public.invites,
  public.releases,
  public.release_audience,
  public.songs,
  public.song_versions,
  public.release_tracks,
  public.credits
to service_role;
grant select, update on table public.settings to service_role;

-- profiles: members see each other. A person may change only their own
-- display name and avatar. Username and role can never be changed from the app.
grant select on table public.profiles to authenticated;
grant update (display_name, avatar_emoji, avatar_color) on table public.profiles to authenticated;

create policy "profiles: members read all profiles"
on public.profiles for select to authenticated
using ((select private.is_member()));

create policy "profiles: change your own profile (admin: any profile)"
on public.profiles for update to authenticated
using (id = (select auth.uid()) or (select private.is_admin()))
with check (id = (select auth.uid()) or (select private.is_admin()));

-- invites: admin only. The app may set the label, kind, person and expiry, and
-- nothing else, so the code is always the random one from the database. Marking
-- an invite as used is done by the server function.
grant select, delete on table public.invites to authenticated;
grant insert (label, kind, user_id, expires_at) on table public.invites to authenticated;
grant update (label, expires_at) on table public.invites to authenticated;

create policy "invites: admin only"
on public.invites for all to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

-- settings: members read the rules, the admin changes them.
grant select, update on table public.settings to authenticated;

create policy "settings: members read"
on public.settings for select to authenticated
using ((select private.is_member()));

create policy "settings: admin changes"
on public.settings for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

-- The content tables. Each has one read rule (the admin reads everything,
-- friends read what the helpers allow) and three admin-only write rules.
grant select, insert, update, delete on table
  public.releases,
  public.release_audience,
  public.songs,
  public.song_versions,
  public.release_tracks,
  public.credits
to authenticated;

-- releases. Before the drop a friend gets no row at all from this table. The
-- countdown page (step 1.9) will read its few teaser fields through a function.
create policy "releases: read dropped releases in your audience (admin: all)"
on public.releases for select to authenticated
using ((select private.is_admin()) or (private.can_see_release(id) and private.is_live(id)));

create policy "releases: admin adds"
on public.releases for insert to authenticated
with check ((select private.is_admin()));

create policy "releases: admin changes"
on public.releases for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "releases: admin deletes"
on public.releases for delete to authenticated
using ((select private.is_admin()));

-- release_audience: friends never read this list.
create policy "release_audience: admin only"
on public.release_audience for all to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

-- songs
create policy "songs: read available songs (admin: all)"
on public.songs for select to authenticated
using ((select private.is_admin()) or private.song_available(id));

create policy "songs: admin adds"
on public.songs for insert to authenticated
with check ((select private.is_admin()));

create policy "songs: admin changes"
on public.songs for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "songs: admin deletes"
on public.songs for delete to authenticated
using ((select private.is_admin()));

-- song_versions (audio, lyrics)
create policy "song_versions: read available versions (admin: all)"
on public.song_versions for select to authenticated
using ((select private.is_admin()) or private.version_available(id));

create policy "song_versions: admin adds"
on public.song_versions for insert to authenticated
with check ((select private.is_admin()));

create policy "song_versions: admin changes"
on public.song_versions for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "song_versions: admin deletes"
on public.song_versions for delete to authenticated
using ((select private.is_admin()));

-- release_tracks
create policy "release_tracks: read available tracks (admin: all)"
on public.release_tracks for select to authenticated
using ((select private.is_admin()) or private.track_available(release_id, song_id));

create policy "release_tracks: admin adds"
on public.release_tracks for insert to authenticated
with check ((select private.is_admin()));

create policy "release_tracks: admin changes"
on public.release_tracks for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "release_tracks: admin deletes"
on public.release_tracks for delete to authenticated
using ((select private.is_admin()));

-- credits
create policy "credits: read credits of what you can play (admin: all)"
on public.credits for select to authenticated
using (
  (select private.is_admin())
  or (release_id is not null and private.can_see_release(release_id) and private.is_live(release_id))
  or (song_id is not null and private.song_available(song_id))
);

create policy "credits: admin adds"
on public.credits for insert to authenticated
with check ((select private.is_admin()));

create policy "credits: admin changes"
on public.credits for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "credits: admin deletes"
on public.credits for delete to authenticated
using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 6. Files in the media bucket
-- ---------------------------------------------------------------------------
-- A signed link can only be made for a file the person may read, so these
-- rules are what keeps audio locked until the drop time.

-- One read rule for everyone: the helper says yes to the admin for any file.
create policy "media: read files you may open"
on storage.objects for select to authenticated
using (bucket_id = 'media' and private.can_read_media(name));

create policy "media: admin uploads files"
on storage.objects for insert to authenticated
with check (bucket_id = 'media' and (select private.is_admin()));

create policy "media: admin replaces files"
on storage.objects for update to authenticated
using (bucket_id = 'media' and (select private.is_admin()))
with check (bucket_id = 'media' and (select private.is_admin()));

create policy "media: admin deletes files"
on storage.objects for delete to authenticated
using (bucket_id = 'media' and (select private.is_admin()));
