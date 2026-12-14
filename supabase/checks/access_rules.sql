-- Access-rule checks for the core tables (step 1.1).
--
-- What it does: creates fake people, releases, songs and files, then asks the
-- database the same questions the app would ask as the admin, as two friends,
-- as an account with no profile, and as a logged-out visitor. Each answer is
-- compared with what the spec says that person may see or do.
--
-- It is safe to run on the real project: everything happens inside one
-- transaction that is rolled back at the end, so nothing is saved.
--
-- Run it from the project folder:
--   npx supabase db query --remote --yes -f supabase/checks/access_rules.sql
-- The answer is one row: how many checks passed, and a list of any that failed.

begin;

-- ---------------------------------------------------------------------------
-- Fake data. All ids start with 00000000-0000-4000- so counts can ignore real rows.
--   people    a000-...1 admin, ...2 friend one, ...3 friend two, ...4 no profile
--   releases  b000-...1 dropped/everyone, ...2 dropped/selected (friend one),
--             ...3 scheduled for tomorrow/everyone, ...4 draft
--   songs     c000-...1 on release 1, ...2 on release 2, ...3 on release 3,
--             ...4 on release 4, ...5 hidden on release 1, ...6 deluxe (tomorrow) on release 1
--   versions  d000-...N is the current version of song N, d000-...11 is an old mix of song 1
-- ---------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rlstest-admin@test.invalid'),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rlstest-one@test.invalid'),
  ('00000000-0000-4000-a000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rlstest-two@test.invalid'),
  ('00000000-0000-4000-a000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rlstest-none@test.invalid');

insert into public.profiles (id, username, display_name, role) values
  ('00000000-0000-4000-a000-000000000001', 'rlstest_admin', 'Test Admin', 'admin'),
  ('00000000-0000-4000-a000-000000000002', 'rlstest_one', 'Friend One', 'listener'),
  ('00000000-0000-4000-a000-000000000003', 'rlstest_two', 'Friend Two', 'listener');

insert into public.releases (id, title, type, status, release_at, audience_mode) values
  ('00000000-0000-4000-b000-000000000001', 'Dropped for everyone', 'ep', 'live', now() - interval '1 day', 'everyone'),
  ('00000000-0000-4000-b000-000000000002', 'Dropped for friend one', 'single', 'live', now() - interval '1 day', 'selected'),
  ('00000000-0000-4000-b000-000000000003', 'Scheduled for tomorrow', 'single', 'scheduled', now() + interval '1 day', 'everyone'),
  ('00000000-0000-4000-b000-000000000004', 'Draft', 'single', 'draft', null, 'everyone');

insert into public.release_audience (release_id, user_id) values
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002');

insert into public.songs (id, title) values
  ('00000000-0000-4000-c000-000000000001', 'Song 1'),
  ('00000000-0000-4000-c000-000000000002', 'Song 2'),
  ('00000000-0000-4000-c000-000000000003', 'Song 3'),
  ('00000000-0000-4000-c000-000000000004', 'Song 4'),
  ('00000000-0000-4000-c000-000000000005', 'Hidden song'),
  ('00000000-0000-4000-c000-000000000006', 'Deluxe song');

insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select v.id::uuid, v.song_id::uuid, v.label, 'songs/' || v.song_id || '/' || v.id || '/audio.mp3', 180000
from (values
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-c000-000000000001', 'Current'),
  ('00000000-0000-4000-d000-000000000011', '00000000-0000-4000-c000-000000000001', 'Old mix'),
  ('00000000-0000-4000-d000-000000000002', '00000000-0000-4000-c000-000000000002', 'Current'),
  ('00000000-0000-4000-d000-000000000003', '00000000-0000-4000-c000-000000000003', 'Current'),
  ('00000000-0000-4000-d000-000000000004', '00000000-0000-4000-c000-000000000004', 'Current'),
  ('00000000-0000-4000-d000-000000000005', '00000000-0000-4000-c000-000000000005', 'Current'),
  ('00000000-0000-4000-d000-000000000006', '00000000-0000-4000-c000-000000000006', 'Current')
) as v (id, song_id, label);

update public.songs
set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid
where id::text like '00000000-0000-4000-c000-%';

insert into public.release_tracks (release_id, song_id, position, edition, available_at, is_hidden) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000001', 1, 'standard', null, false),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000005', 2, 'standard', null, true),
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000006', 3, 'deluxe', now() + interval '1 day', false),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-c000-000000000002', 1, 'standard', null, false),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-c000-000000000003', 1, 'standard', null, false),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-c000-000000000004', 1, 'standard', null, false);

insert into public.credits (release_id, song_id, role, name) values
  ('00000000-0000-4000-b000-000000000001', null, 'Producer', 'Test'),
  ('00000000-0000-4000-b000-000000000002', null, 'Producer', 'Test'),
  ('00000000-0000-4000-b000-000000000003', null, 'Producer', 'Test'),
  (null, '00000000-0000-4000-c000-000000000001', 'Writer', 'Test'),
  (null, '00000000-0000-4000-c000-000000000003', 'Writer', 'Test');

-- Fifteen fake files. Only the names matter here.
insert into storage.objects (bucket_id, name) values
  ('media', 'releases/00000000-0000-4000-b000-000000000001/cover.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000002/cover.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000002/cover_blur.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000003/cover.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000003/cover_blur.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000004/cover_blur.jpg'),
  ('media', 'songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000001/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000011/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000002/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000001/loop.mp4'),
  ('media', 'songs/00000000-0000-4000-c000-000000000002/00000000-0000-4000-d000-000000000002/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000003/00000000-0000-4000-d000-000000000003/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000005/00000000-0000-4000-d000-000000000005/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000006/00000000-0000-4000-d000-000000000006/audio.mp3'),
  ('media', 'extras/00000000-0000-4000-e000-000000000001/demo.mp3');

-- ---------------------------------------------------------------------------
-- The checker: run one query as one person and note the answer.
-- p_uid empty means a logged-out visitor.
-- ---------------------------------------------------------------------------

create temp table check_results (
  ord serial,
  name text,
  expected text,
  actual text
) on commit drop;

create function pg_temp.check_as(p_name text, p_uid uuid, p_query text, p_expected text)
returns void
language plpgsql
as $f$
declare
  actual text;
begin
  begin
    if p_uid is null then
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      set local role anon;
    else
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
      set local role authenticated;
    end if;
    execute p_query into actual;
    set local role postgres;
  exception when others then
    actual := 'ERROR ' || sqlstate;
  end;
  set local role postgres;
  perform set_config('request.jwt.claims', '', true);
  insert into check_results (name, expected, actual)
  values (p_name, p_expected, coalesce(actual, 'NULL'));
end;
$f$;

-- Short names for the questions asked again and again.
create temp table q (name text primary key, sql text) on commit drop;
insert into q values
  ('releases', $$select count(*) from public.releases where id::text like '00000000-0000-4000-b000-%'$$),
  ('songs', $$select count(*) from public.songs where id::text like '00000000-0000-4000-c000-%'$$),
  ('versions', $$select count(*) from public.song_versions where id::text like '00000000-0000-4000-d000-%'$$),
  ('tracks', $$select count(*) from public.release_tracks where release_id::text like '00000000-0000-4000-b000-%'$$),
  ('credits', $$select count(*) from public.credits where coalesce(release_id, song_id)::text like '00000000-0000-4000-%'$$),
  ('audience', $$select count(*) from public.release_audience where release_id::text like '00000000-0000-4000-b000-%'$$),
  ('invites', $$select count(*) from public.invites where label like 'rlstest%'$$),
  ('profiles', $$select count(*) from public.profiles where username like 'rlstest%'$$),
  ('settings', $$select count(*) from public.settings$$),
  ('files', $$select count(*) from storage.objects where bucket_id = 'media' and name like '%/00000000-0000-4000-%'$$);

create function pg_temp.count_as(p_who text, p_uid uuid, p_what text, p_expected text)
returns void
language sql
as $f$
  select pg_temp.check_as(p_who || ' sees ' || p_expected || ' ' || p_what, p_uid, (select sql from q where name = p_what), p_expected);
$f$;

create function pg_temp.file_as(p_who text, p_uid uuid, p_file text, p_expected text)
returns void
language sql
as $f$
  select pg_temp.check_as(
    p_who || case p_expected when '1' then ' can read ' else ' cannot read ' end || p_file,
    p_uid,
    format('select count(*) from storage.objects where bucket_id = %L and name = %L', 'media', p_file),
    p_expected
  );
$f$;

-- ---------------------------------------------------------------------------
-- 1. Starting state
-- ---------------------------------------------------------------------------

-- The admin sees everything.
select pg_temp.count_as('admin', '00000000-0000-4000-a000-000000000001', w, e)
from (values ('releases', '4'), ('songs', '6'), ('versions', '7'), ('tracks', '6'), ('credits', '5'),
             ('audience', '1'), ('profiles', '3'), ('settings', '1'), ('files', '15')) as t (w, e);

-- Friend one is in the audience of both dropped releases.
select pg_temp.count_as('friend one', '00000000-0000-4000-a000-000000000002', w, e)
from (values ('releases', '2'), ('songs', '2'), ('versions', '2'), ('tracks', '2'), ('credits', '3'),
             ('audience', '0'), ('invites', '0'), ('profiles', '3'), ('settings', '1'), ('files', '7')) as t (w, e);

-- Friend two is only in the audience of the "everyone" releases.
select pg_temp.count_as('friend two', '00000000-0000-4000-a000-000000000003', w, e)
from (values ('releases', '1'), ('songs', '1'), ('versions', '1'), ('tracks', '1'), ('credits', '2'),
             ('audience', '0'), ('invites', '0'), ('profiles', '3'), ('settings', '1'), ('files', '4')) as t (w, e);

-- A logged-in account without a profile is not a member and sees nothing.
select pg_temp.count_as('account without profile', '00000000-0000-4000-a000-000000000004', w, e)
from (values ('releases', '0'), ('songs', '0'), ('versions', '0'), ('tracks', '0'), ('credits', '0'),
             ('audience', '0'), ('invites', '0'), ('profiles', '0'), ('settings', '0'), ('files', '0')) as t (w, e);

-- A logged-out visitor is refused outright on every table, and sees no files.
select pg_temp.check_as('visitor is refused on ' || w, null, (select sql from q where name = w), 'ERROR 42501')
from (values ('releases'), ('songs'), ('versions'), ('tracks'), ('credits'), ('audience'), ('invites'), ('profiles'), ('settings')) as t (w);
select pg_temp.count_as('visitor', null, 'files', '0');
select pg_temp.check_as('visitor cannot run a helper function', null, 'select private.is_admin()', 'ERROR 42501');

-- File by file, for friend one.
select pg_temp.file_as('friend one', '00000000-0000-4000-a000-000000000002', f, e)
from (values
  ('releases/00000000-0000-4000-b000-000000000001/cover.jpg', '1'),
  ('releases/00000000-0000-4000-b000-000000000002/cover.jpg', '1'),
  ('releases/00000000-0000-4000-b000-000000000003/cover_blur.jpg', '1'),
  ('releases/00000000-0000-4000-b000-000000000003/cover.jpg', '0'),
  ('releases/00000000-0000-4000-b000-000000000004/cover_blur.jpg', '0'),
  ('songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000001/audio.mp3', '1'),
  ('songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000011/audio.mp3', '0'),
  ('songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000002/audio.mp3', '0'),
  ('songs/00000000-0000-4000-c000-000000000001/loop.mp4', '1'),
  ('songs/00000000-0000-4000-c000-000000000003/00000000-0000-4000-d000-000000000003/audio.mp3', '0'),
  ('songs/00000000-0000-4000-c000-000000000005/00000000-0000-4000-d000-000000000005/audio.mp3', '0'),
  ('songs/00000000-0000-4000-c000-000000000006/00000000-0000-4000-d000-000000000006/audio.mp3', '0'),
  ('extras/00000000-0000-4000-e000-000000000001/demo.mp3', '0')
) as t (f, e);

-- Friend two is outside the audience of release 2: not even its blurred cover.
select pg_temp.file_as('friend two', '00000000-0000-4000-a000-000000000003', f, e)
from (values
  ('releases/00000000-0000-4000-b000-000000000002/cover_blur.jpg', '0'),
  ('releases/00000000-0000-4000-b000-000000000002/cover.jpg', '0'),
  ('songs/00000000-0000-4000-c000-000000000002/00000000-0000-4000-d000-000000000002/audio.mp3', '0')
) as t (f, e);

-- ---------------------------------------------------------------------------
-- 2. What a friend may change
-- ---------------------------------------------------------------------------

select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000002', s, e)
from (values
  ('friend changes their own display name and avatar',
   $$with x as (update public.profiles set display_name = 'New Name', avatar_emoji = '🎸', avatar_color = '#00ff00'
               where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, '1'),
  ('friend cannot make themselves admin',
   $$with x as (update public.profiles set role = 'admin' where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot change their username',
   $$with x as (update public.profiles set username = 'rlstest_other' where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot change another profile',
   $$with x as (update public.profiles set display_name = 'Hacked' where id = '00000000-0000-4000-a000-000000000003' returning 1) select count(*) from x$$, '0'),
  ('friend cannot add a profile',
   $$with x as (insert into public.profiles (id, username, display_name) values ('00000000-0000-4000-a000-000000000004', 'rlstest_none', 'None') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot delete a profile',
   $$with x as (delete from public.profiles where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot add a release',
   $$with x as (insert into public.releases (title) values ('Nope') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot change a release',
   $$with x as (update public.releases set title = 'Hacked' where id::text like '00000000-0000-4000-b000-%' returning 1) select count(*) from x$$, '0'),
  ('friend cannot delete a song',
   $$with x as (delete from public.songs where id::text like '00000000-0000-4000-c000-%' returning 1) select count(*) from x$$, '0'),
  ('friend cannot change lyrics',
   $$with x as (update public.song_versions set lyrics_plain = 'x' where id::text like '00000000-0000-4000-d000-%' returning 1) select count(*) from x$$, '0'),
  ('friend cannot add themselves to an audience',
   $$with x as (insert into public.release_audience values ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-000000000002') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot change the listen rules',
   $$with x as (update public.settings set play_seconds = 1 where id = 1 returning 1) select count(*) from x$$, '0'),
  ('friend cannot create an invite',
   $$with x as (insert into public.invites (label, expires_at) values ('rlstest', now() + interval '1 day') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('friend cannot upload a file',
   $$with x as (insert into storage.objects (bucket_id, name) values ('media', 'releases/00000000-0000-4000-b000-000000000001/x.jpg') returning 1) select count(*) from x$$, 'ERROR 42501'),
  -- Storage itself refuses every direct delete (files must be deleted through
  -- the Storage API, where the admin-only delete rule applies).
  ('friend cannot delete a file',
   $$with x as (delete from storage.objects where bucket_id = 'media' and name like '%/00000000-0000-4000-%' returning 1) select count(*) from x$$, 'ERROR 42501')
) as t (n, s, e);

-- ---------------------------------------------------------------------------
-- 3. What the admin may change
-- ---------------------------------------------------------------------------

select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin creates an invite and gets a 32-character code',
   $$with x as (insert into public.invites (label, expires_at) values ('rlstest invite', now() + interval '7 days') returning code) select char_length(code) from x$$, '32'),
  ('admin cannot choose the invite code',
   $$with x as (insert into public.invites (label, expires_at, code) values ('rlstest weak', now() + interval '7 days', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('admin cannot mark an invite as used from the app',
   $$with x as (update public.invites set redeemed_at = now() where label = 'rlstest invite' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('admin sees the invite',
   $$select count(*) from public.invites where label like 'rlstest%'$$, '1'),
  ('admin changes the listen rules',
   $$with x as (update public.settings set play_seconds = 31 where id = 1 returning 1) select count(*) from x$$, '1'),
  ('admin cannot change a role from the app',
   $$with x as (update public.profiles set role = 'admin' where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('admin changes a friend display name',
   $$with x as (update public.profiles set display_name = 'Renamed' where id = '00000000-0000-4000-a000-000000000003' returning 1) select count(*) from x$$, '1'),
  ('admin adds a draft release',
   $$with x as (insert into public.releases (id, title) values ('00000000-0000-4000-b000-000000000009', 'New draft') returning 1) select count(*) from x$$, '1'),
  ('a release cannot be published without a drop time',
   $$with x as (update public.releases set status = 'scheduled' where id = '00000000-0000-4000-b000-000000000009' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a song cannot point at another song''s version',
   $$with x as (update public.songs set current_version_id = '00000000-0000-4000-d000-000000000002' where id = '00000000-0000-4000-c000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23503'),
  ('a version cannot keep its audio in another folder',
   $$with x as (insert into public.song_versions (song_id, audio_path, duration_ms) values ('00000000-0000-4000-c000-000000000001', 'songs/elsewhere/audio.mp3', 1000) returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('admin uploads a file',
   $$with x as (insert into storage.objects (bucket_id, name) values ('media', 'releases/00000000-0000-4000-b000-000000000009/cover.jpg') returning 1) select count(*) from x$$, '1'),
  ('admin deletes the draft release',
   $$with x as (delete from public.releases where id = '00000000-0000-4000-b000-000000000009' returning 1) select count(*) from x$$, '1')
) as t (n, s, e);

-- ---------------------------------------------------------------------------
-- 3b. The track functions (step 1.5)
-- ---------------------------------------------------------------------------
-- A fifth release, a draft, to try the functions on. It is deleted again at
-- the end of this part, so the parts below are not affected.
insert into public.releases (id, title) values ('00000000-0000-4000-b000-000000000005', 'Function test');

-- Uploaded files for three new songs (7, 8 and 9). Song 10 has no files, and
-- song 12 has its audio but no analysis file.
insert into storage.objects (bucket_id, name)
select 'media', 'songs/00000000-0000-4000-c000-00000000000' || n || '/00000000-0000-4000-d000-00000000000' || n || '/' || f
from generate_series(7, 9) as n, (values ('audio.mp3'), ('analysis.json')) as files (f);
insert into storage.objects (bucket_id, name) values
  ('media', 'songs/00000000-0000-4000-c000-000000000012/00000000-0000-4000-d000-000000000012/audio.mp3');

-- Nobody but the admin may run them, not even on a release they can see.
select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, 'ERROR 42501')
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('add a track',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-d000-000000000007', 'Nope', 1000)$$),
  ('reorder tracks',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-000000000006', '00000000-0000-4000-c000-000000000005', '00000000-0000-4000-c000-000000000001']::uuid[])) select count(*) from x$$),
  ('remove a track',
   $$select public.remove_track('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000001')$$),
  ('delete a release',
   $$select public.delete_release('00000000-0000-4000-b000-000000000001')$$)
) as f (n, s);

insert into check_results (name, expected, actual)
select 'the refused calls changed nothing', '5,6,6,1|2|3',
  concat_ws(',',
    (select count(*) from public.releases where id::text like '00000000-0000-4000-b000-%'),
    (select count(*) from public.songs where id::text like '00000000-0000-4000-c000-%'),
    (select count(*) from public.release_tracks where release_id::text like '00000000-0000-4000-b000-%'),
    (select string_agg(position::text, '|' order by position) from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000001'));

-- The admin adds tracks.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin cannot add a track whose audio was not uploaded',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000010', '00000000-0000-4000-d000-000000000010', 'No files', 1000)$$, 'ERROR P0001'),
  ('admin cannot add a track whose analysis file was not uploaded',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000012', '00000000-0000-4000-d000-000000000012', 'No analysis', 1000)$$, 'ERROR P0001'),
  ('admin cannot add a track to a release that does not exist',
   $$select public.add_track('00000000-0000-4000-b000-0000000000ff', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-d000-000000000007', 'Nowhere', 1000)$$, 'ERROR P0001'),
  ('admin cannot add a track with no length',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-d000-000000000007', 'Too short', 0)$$, 'ERROR 23514'),
  ('admin adds a first track and it gets position 1',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-d000-000000000007', 'Seven', 187000)$$, '1'),
  ('a second track gets position 2',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000008', '00000000-0000-4000-d000-000000000008', 'Eight', 200000)$$, '2'),
  ('a third track gets position 3',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000009', '00000000-0000-4000-d000-000000000009', 'Nine', 215000)$$, '3'),
  ('the same song cannot be added twice',
   $$select public.add_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-d000-000000000007', 'Seven again', 187000)$$, 'ERROR 23505'),
  ('two tracks of a release cannot share a position',
   $$with x as (insert into public.release_tracks (release_id, song_id, position) values ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000002', 2) returning 1) select count(*) from x$$, 'ERROR 23505')
) as t (n, s, e);

insert into check_results (name, expected, actual)
select 'a new track has its song, its version, its files and its place',
  'Seven|187000|songs/00000000-0000-4000-c000-000000000007/00000000-0000-4000-d000-000000000007/audio.mp3|songs/00000000-0000-4000-c000-000000000007/00000000-0000-4000-d000-000000000007/analysis.json|true|1',
  (select concat_ws('|', s.title, v.duration_ms, v.audio_path, v.analysis_path, (s.current_version_id = v.id)::text, t.position)
   from public.songs s
   join public.song_versions v on v.song_id = s.id
   join public.release_tracks t on t.song_id = s.id
   where s.id = '00000000-0000-4000-c000-000000000007');

-- The admin puts them in a new order: 9, 7, 8.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('a new order that leaves a track out is refused',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', array['00000000-0000-4000-c000-000000000009', '00000000-0000-4000-c000-000000000007']::uuid[])) select count(*) from x$$, 'ERROR P0001'),
  ('a new order that names a track twice is refused',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', array['00000000-0000-4000-c000-000000000009', '00000000-0000-4000-c000-000000000009', '00000000-0000-4000-c000-000000000007']::uuid[])) select count(*) from x$$, 'ERROR P0001'),
  ('a new order that names a song of another release is refused',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', array['00000000-0000-4000-c000-000000000009', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-c000-000000000001']::uuid[])) select count(*) from x$$, 'ERROR P0001'),
  ('an empty new order is refused',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', array[]::uuid[])) select count(*) from x$$, 'ERROR P0001'),
  ('a missing new order is refused',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', null)) select count(*) from x$$, 'ERROR P0001'),
  ('admin puts the tracks in a new order',
   $$with x as (select public.reorder_tracks('00000000-0000-4000-b000-000000000005', array['00000000-0000-4000-c000-000000000009', '00000000-0000-4000-c000-000000000007', '00000000-0000-4000-c000-000000000008']::uuid[])) select count(*) from x$$, '1')
) as t (n, s, e);

insert into check_results (name, expected, actual)
select 'the tracks are in the new order, numbered 1 to 3', '9,7,8 at 1,2,3',
  (select string_agg(right(song_id::text, 1), ',' order by position) || ' at ' || string_agg(position::text, ',' order by position)
   from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000005');

-- Song 1 (a track of release 1) is put on this release too, as its fourth
-- track, with a credit. Song 8 and the release get a credit as well.
insert into public.release_tracks (release_id, song_id, position)
values ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000001', 4);
insert into public.credits (release_id, song_id, role, name) values
  ('00000000-0000-4000-b000-000000000005', null, 'Producer', 'Function test'),
  (null, '00000000-0000-4000-c000-000000000008', 'Writer', 'Function test');

select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin takes a track off, and its song is deleted because no release has it',
   $$select public.remove_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007')$$, 'true'),
  ('taking the same track off again changes nothing',
   $$select public.remove_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000007')$$, 'false'),
  ('admin takes a shared song off this release, and the song stays',
   $$select public.remove_track('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000001')$$, 'false')
) as t (n, s, e);

insert into check_results (name, expected, actual)
select 'the tracks left are numbered 1 and 2, and the shared song is untouched', '9,8 at 1,2; song 7 gone: true; song 1 on release 1 at 1',
  (select string_agg(right(song_id::text, 1), ',' order by position) || ' at ' || string_agg(position::text, ',' order by position)
   from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000005')
  || '; song 7 gone: ' || (not exists (select 1 from public.songs where id = '00000000-0000-4000-c000-000000000007'))::text
  || '; song 1 on release 1 at ' || (select position::text from public.release_tracks
       where release_id = '00000000-0000-4000-b000-000000000001' and song_id = '00000000-0000-4000-c000-000000000001');

-- Song 1 goes back on, so that deleting the release meets a shared song.
insert into public.release_tracks (release_id, song_id, position)
values ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-c000-000000000001', 3);

select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin deletes the release',
   $$select public.delete_release('00000000-0000-4000-b000-000000000005')$$, 'true'),
  ('deleting it again changes nothing',
   $$select public.delete_release('00000000-0000-4000-b000-000000000005')$$, 'false')
) as t (n, s, e);

insert into check_results (name, expected, actual)
select 'its own songs, versions and credits went with it, and the shared song stayed', '0,0,0,0,1,1',
  concat_ws(',',
    (select count(*) from public.releases where id = '00000000-0000-4000-b000-000000000005'),
    (select count(*) from public.songs where id in ('00000000-0000-4000-c000-000000000008', '00000000-0000-4000-c000-000000000009')),
    (select count(*) from public.song_versions where id in ('00000000-0000-4000-d000-000000000008', '00000000-0000-4000-d000-000000000009')),
    (select count(*) from public.credits where name = 'Function test'),
    (select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000001'),
    (select count(*) from public.release_tracks where song_id = '00000000-0000-4000-c000-000000000001'));

-- ---------------------------------------------------------------------------
-- 3c. Publishing a release (step 1.6)
-- ---------------------------------------------------------------------------
-- A sixth release, a draft with nothing in it yet. It is deleted again at the
-- end of this part.
insert into public.releases (id, title) values ('00000000-0000-4000-b000-000000000006', '');

select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, 'ERROR 42501')
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('publish a release', $$select public.publish_release('00000000-0000-4000-b000-000000000004')$$),
  ('take a release back', $$select public.unpublish_release('00000000-0000-4000-b000-000000000001')$$)
) as f (n, s);

insert into check_results (name, expected, actual)
select 'the refused calls changed nothing', 'live,draft',
  (select string_agg(status::text, ',' order by id) from public.releases
   where id in ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-b000-000000000001'));

-- Step by step, the release gets what it needs.
select pg_temp.check_as('admin cannot publish a release that does not exist', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-0000000000ff')$$, 'ERROR P0001');
select pg_temp.check_as('admin cannot publish a release without a title', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006')$$, 'ERROR P0001');

update public.releases set title = 'Publish test' where id = '00000000-0000-4000-b000-000000000006';
select pg_temp.check_as('nor without a cover', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006')$$, 'ERROR P0001');

update public.releases
set cover_path = 'releases/00000000-0000-4000-b000-000000000006/cover.jpg',
    cover_blur_path = 'releases/00000000-0000-4000-b000-000000000006/cover_blur.jpg'
where id = '00000000-0000-4000-b000-000000000006';
insert into storage.objects (bucket_id, name) values
  ('media', 'releases/00000000-0000-4000-b000-000000000006/cover.jpg');
select pg_temp.check_as('nor while one of the two cover files is missing', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006')$$, 'ERROR P0001');

insert into storage.objects (bucket_id, name) values
  ('media', 'releases/00000000-0000-4000-b000-000000000006/cover_blur.jpg');
select pg_temp.check_as('nor without a track', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006')$$, 'ERROR P0001');

insert into public.release_tracks (release_id, song_id, position, is_hidden)
values ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-c000-000000000004', 1, true);
select pg_temp.check_as('nor when its only track is a hidden one', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006')$$, 'ERROR P0001');
select pg_temp.check_as('before it is published, a friend sees nothing of it', '00000000-0000-4000-a000-000000000002',
  $$select count(*) from public.releases where id = '00000000-0000-4000-b000-000000000006'$$, '0');

update public.release_tracks set is_hidden = false where release_id = '00000000-0000-4000-b000-000000000006';
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('with a title, a cover and a track, the admin publishes it, and it drops now',
   $$select public.publish_release('00000000-0000-4000-b000-000000000006') = now()$$, 'true'),
  ('it is live',
   $$select status || ' ' || (release_at = now()) from public.releases where id = '00000000-0000-4000-b000-000000000006'$$, 'live true'),
  ('publishing it again changes nothing',
   $$select public.publish_release('00000000-0000-4000-b000-000000000006') = now()$$, 'true')
) as t (n, s, e);
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000002', s, e)
from (values
  ('a friend now sees the release',
   $$select count(*) from public.releases where id = '00000000-0000-4000-b000-000000000006'$$, '1'),
  ('and its track',
   $$select count(*) from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000006'$$, '1'),
  ('and may open its cover',
   $$select count(*) from storage.objects where name = 'releases/00000000-0000-4000-b000-000000000006/cover.jpg'$$, '1')
) as t (n, s, e);

-- It came out two days ago, is taken back, and published again.
update public.releases set release_at = now() - interval '2 days' where id = '00000000-0000-4000-b000-000000000006';
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin takes it back',
   $$select public.unpublish_release('00000000-0000-4000-b000-000000000006')$$, 'true'),
  ('taking it back again changes nothing',
   $$select public.unpublish_release('00000000-0000-4000-b000-000000000006')$$, 'false'),
  ('taking back a release that does not exist changes nothing',
   $$select public.unpublish_release('00000000-0000-4000-b000-0000000000ff')$$, 'false'),
  ('it is a draft again and keeps its first drop time',
   $$select status || ' ' || (release_at = now() - interval '2 days') from public.releases where id = '00000000-0000-4000-b000-000000000006'$$, 'draft true')
) as t (n, s, e);
select pg_temp.check_as('a friend has lost it', '00000000-0000-4000-a000-000000000002',
  $$select (select count(*) from public.releases where id = '00000000-0000-4000-b000-000000000006') + (select count(*) from storage.objects where name like 'releases/00000000-0000-4000-b000-000000000006/%')$$, '0');
select pg_temp.check_as('published again, it keeps its first drop time', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006') = now() - interval '2 days'$$, 'true');

-- A drop time in the future (step 1.9 will set those) becomes "now".
update public.releases set status = 'draft', release_at = now() + interval '3 days' where id = '00000000-0000-4000-b000-000000000006';
select pg_temp.check_as('publishing a draft with a later drop time makes it drop now', '00000000-0000-4000-a000-000000000001',
  $$select public.publish_release('00000000-0000-4000-b000-000000000006') = now()$$, 'true');

-- Its two fake files stay behind (file rows cannot be deleted with SQL); with
-- the release gone, nobody but the admin can see them.
delete from public.releases where id = '00000000-0000-4000-b000-000000000006';

-- ---------------------------------------------------------------------------
-- 3d. Lyrics (step 1.8)
-- ---------------------------------------------------------------------------

select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin saves the lyrics of a song that is out, and of one that is not',
   $$with x as (update public.song_versions set lyrics = '[{"t":1.5,"text":"one"},{"t":null,"text":"two"}]'::jsonb, lyrics_plain = E'one\ntwo'
       where id in ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-d000-000000000003') returning 1) select count(*) from x$$, '2'),
  ('lyrics that are not a list of lines are refused',
   $$with x as (update public.song_versions set lyrics = '{"t":1,"text":"one"}'::jsonb where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('more than 600 lines are refused',
   $$with x as (update public.song_versions set lyrics = (select jsonb_agg(jsonb_build_object('t', null, 'text', 'la')) from generate_series(1, 601))
       where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('600 lines are fine',
   $$with x as (update public.song_versions set lyrics = (select jsonb_agg(jsonb_build_object('t', n, 'text', 'la')) from generate_series(1, 600) n)
       where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, '1'),
  ('words the size of a book are refused',
   $$with x as (update public.song_versions set lyrics_plain = repeat('la ', 70000) where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('admin puts the short lyrics back',
   $$with x as (update public.song_versions set lyrics = '[{"t":1.5,"text":"one"},{"t":null,"text":"two"}]'::jsonb where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, '1')
) as t (n, s, e);

select pg_temp.check_as('a friend reads the lyrics of a song they may play', '00000000-0000-4000-a000-000000000002',
  $$select (lyrics -> 0 ->> 'text') || ' at ' || (lyrics -> 0 ->> 't') || ', ' || replace(lyrics_plain, E'\n', '/') from public.song_versions where id = '00000000-0000-4000-d000-000000000001'$$, 'one at 1.5, one/two');
select pg_temp.check_as('a friend gets no lyrics of a song that is not out', '00000000-0000-4000-a000-000000000002',
  $$select count(*) from public.song_versions where id = '00000000-0000-4000-d000-000000000003' and lyrics is not null$$, '0');
select pg_temp.check_as('a friend cannot write lyrics', '00000000-0000-4000-a000-000000000002',
  $$with x as (update public.song_versions set lyrics = '[]'::jsonb where id = '00000000-0000-4000-d000-000000000001' returning 1) select count(*) from x$$, '0');
select pg_temp.check_as('a visitor gets no lyrics at all', null,
  $$select count(*) from public.song_versions where lyrics is not null$$, 'ERROR 42501');

-- ---------------------------------------------------------------------------
-- 3e. Scheduling, the audience and the teaser (step 1.9)
-- ---------------------------------------------------------------------------
-- Release 3 is scheduled for tomorrow, for everyone. A seventh release, a
-- finished draft, is made here and deleted again at the end of this part.
insert into public.releases (id, title, cover_path, cover_blur_path) values
  ('00000000-0000-4000-b000-000000000007', 'Schedule test',
   'releases/00000000-0000-4000-b000-000000000007/cover.jpg', 'releases/00000000-0000-4000-b000-000000000007/cover_blur.jpg');
insert into storage.objects (bucket_id, name) values
  ('media', 'releases/00000000-0000-4000-b000-000000000007/cover.jpg'),
  ('media', 'releases/00000000-0000-4000-b000-000000000007/cover_blur.jpg');
insert into public.release_tracks (release_id, song_id, position)
values ('00000000-0000-4000-b000-000000000007', '00000000-0000-4000-c000-000000000004', 1);

select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, 'ERROR 42501')
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('schedule a release', $$select public.schedule_release('00000000-0000-4000-b000-000000000007', now() + interval '1 day')$$),
  ('choose who gets a release', $$select public.set_audience('00000000-0000-4000-b000-000000000002', 'everyone', '{}')$$)
) as f (n, s);
select pg_temp.check_as('visitor cannot read the teasers', null,
  $$select count(*) from public.upcoming_releases()$$, 'ERROR 42501');
select pg_temp.check_as('an account without a profile gets no teaser', '00000000-0000-4000-a000-000000000004',
  $$select count(*) from public.upcoming_releases()$$, '0');

-- The teaser of the release that is scheduled for tomorrow.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000003', s, e)
from (values
  ('before the drop a friend gets one teaser',
   $$select count(*) from public.upcoming_releases()$$, '1'),
  ('it tells the drop time (still ahead by the server clock) and the number of tracks',
   $$select track_count || ' ' || (release_at > server_now) || ' ' || (server_now = now()) from public.upcoming_releases()$$, '1 true true'),
  ('it carries no title, no track titles and no file path',
   $$select string_agg(k, ',' order by k) from public.upcoming_releases() u, jsonb_object_keys(to_jsonb(u)) k$$, 'id,palette,release_at,server_now,teaser_text,theme,track_count'),
  ('the table itself still gives the friend no row of that release',
   $$select count(*) from public.releases where id = '00000000-0000-4000-b000-000000000003'$$, '0'),
  ('nor its song, its lyrics or its sound file',
   $$select (select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000003') + (select count(*) from public.song_versions where id = '00000000-0000-4000-d000-000000000003') + (select count(*) from storage.objects where name like 'songs/00000000-0000-4000-c000-000000000003/%')$$, '0'),
  ('a release that is out has no teaser, and neither has a draft',
   $$select count(*) from public.upcoming_releases() where id <> '00000000-0000-4000-b000-000000000003'$$, '0')
) as t (n, s, e);

-- The teaser text.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin writes a teaser text',
   $$with x as (update public.releases set teaser_text = '  Soon.  ' where id = '00000000-0000-4000-b000-000000000003' returning 1) select count(*) from x$$, '1'),
  ('a teaser text longer than 280 letters is refused',
   $$with x as (update public.releases set teaser_text = repeat('x', 281) where id = '00000000-0000-4000-b000-000000000003' returning 1) select count(*) from x$$, 'ERROR 23514')
) as t (n, s, e);
select pg_temp.check_as('the friend reads the teaser text, tidied', '00000000-0000-4000-a000-000000000003',
  $$select teaser_text from public.upcoming_releases()$$, 'Soon.');
select pg_temp.check_as('a friend cannot write one', '00000000-0000-4000-a000-000000000003',
  $$with x as (update public.releases set teaser_text = 'Mine' where id = '00000000-0000-4000-b000-000000000003' returning 1) select count(*) from x$$, '0');

-- The audience.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin gives the scheduled release to friend one only (an id that is nobody is skipped)',
   $$select public.set_audience('00000000-0000-4000-b000-000000000003', 'selected', array['00000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-0000000000ff']::uuid[])$$, '1'),
  ('admin cannot choose the audience of a release that does not exist',
   $$select public.set_audience('00000000-0000-4000-b000-0000000000ff', 'everyone', '{}')$$, 'ERROR P0001')
) as t (n, s, e);
select pg_temp.check_as('friend one still gets the teaser', '00000000-0000-4000-a000-000000000002',
  $$select count(*) from public.upcoming_releases()$$, '1');
select pg_temp.check_as('friend two, outside the audience, gets nothing: no teaser and no blurred cover', '00000000-0000-4000-a000-000000000003',
  $$select (select count(*) from public.upcoming_releases()) + (select count(*) from storage.objects where name = 'releases/00000000-0000-4000-b000-000000000003/cover_blur.jpg')$$, '0');
select pg_temp.check_as('back to everyone, the list of picked friends is kept', '00000000-0000-4000-a000-000000000001',
  $$select public.set_audience('00000000-0000-4000-b000-000000000003', 'everyone', array['00000000-0000-4000-a000-000000000002']::uuid[])$$, '1');
select pg_temp.check_as('and friend two gets the teaser and the blurred cover again', '00000000-0000-4000-a000-000000000003',
  $$select (select count(*) from public.upcoming_releases()) + (select count(*) from storage.objects where name = 'releases/00000000-0000-4000-b000-000000000003/cover_blur.jpg')$$, '2');
select pg_temp.check_as('an empty list takes everybody off it', '00000000-0000-4000-a000-000000000001',
  $$select public.set_audience('00000000-0000-4000-b000-000000000003', 'everyone', null)$$, '0');

-- Scheduling.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('admin cannot schedule a release that is not finished (no cover)',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000004', now() + interval '1 day')$$, 'ERROR P0001'),
  ('nor for a time that has passed',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000007', now() - interval '1 hour')$$, 'ERROR P0001'),
  ('nor without a time',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000007', null)$$, 'ERROR P0001'),
  ('nor more than two years ahead',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000007', now() + interval '3 years')$$, 'ERROR P0001'),
  ('nor a release that is already out',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000001', now() + interval '1 day')$$, 'ERROR P0001'),
  ('the refused calls left the draft a draft',
   $$select status || ' ' || (release_at is null) from public.releases where id = '00000000-0000-4000-b000-000000000007'$$, 'draft true'),
  ('admin schedules the finished draft for the day after tomorrow',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000007', now() + interval '2 days') = now() + interval '2 days'$$, 'true'),
  ('it is scheduled',
   $$select status || ' ' || (release_at = now() + interval '2 days') from public.releases where id = '00000000-0000-4000-b000-000000000007'$$, 'scheduled true'),
  ('its drop time can be moved',
   $$select public.schedule_release('00000000-0000-4000-b000-000000000007', now() + interval '3 hours') = now() + interval '3 hours'$$, 'true')
) as t (n, s, e);
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000002', s, e)
from (values
  ('a friend now gets two teasers, the nearest drop first',
   $$select string_agg(right(id::text, 1), ',' order by release_at) from public.upcoming_releases()$$, '7,3'),
  ('and may open the blurred cover, but not the cover, the track or the sound',
   $$select (select count(*) from storage.objects where name = 'releases/00000000-0000-4000-b000-000000000007/cover_blur.jpg') || ' ' || ((select count(*) from storage.objects where name = 'releases/00000000-0000-4000-b000-000000000007/cover.jpg') + (select count(*) from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000007') + (select count(*) from storage.objects where name like 'songs/00000000-0000-4000-c000-000000000004/%'))$$, '1 0')
) as t (n, s, e);
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('"publish now" on a scheduled release drops it at once',
   $$select public.publish_release('00000000-0000-4000-b000-000000000007') = now()$$, 'true'),
  ('taken back and scheduled again, it gets its new time',
   $$select public.unpublish_release('00000000-0000-4000-b000-000000000007') || ' ' || (public.schedule_release('00000000-0000-4000-b000-000000000007', now() + interval '1 day') = now() + interval '1 day')$$, 'true true')
) as t (n, s, e);

-- Back to how things were: release 3 without a teaser text, release 7 gone
-- (its two fake files stay behind, readable by nobody but the admin).
update public.releases set teaser_text = null where id = '00000000-0000-4000-b000-000000000003';
delete from public.releases where id = '00000000-0000-4000-b000-000000000007';

-- ---------------------------------------------------------------------------
-- 3f. Onboarding (step 1.10)
-- ---------------------------------------------------------------------------
select pg_temp.check_as(n, u, s, e)
from (values
  ('a new profile is not marked as onboarded', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.profiles where id::text like '00000000-0000-4000-a000-%' and onboarded_at is not null$$, '0'),
  ('visitor cannot finish onboarding', null::uuid,
   $$select (public.finish_onboarding('Nobody', '🎧', '#000000')).username$$, 'ERROR 42501'),
  ('an account without a profile cannot finish onboarding', '00000000-0000-4000-a000-000000000004'::uuid,
   $$select (public.finish_onboarding('Nobody', '🎧', '#000000')).username$$, 'ERROR 42501'),
  ('a friend cannot mark themselves onboarded by writing the column', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.profiles set onboarded_at = now() where id = '00000000-0000-4000-a000-000000000002' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('an empty name is refused', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select (public.finish_onboarding('   ', '🎧', '#000000')).username$$, 'ERROR 23514'),
  ('a name of more than 40 letters is refused', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select (public.finish_onboarding(repeat('x', 41), '🎧', '#000000')).username$$, 'ERROR 23514'),
  ('a color that is not a color is refused', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select (public.finish_onboarding('Sam', '🎧', 'red')).username$$, 'ERROR 23514'),
  ('after those refusals the friend is still not onboarded', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.profiles where id = '00000000-0000-4000-a000-000000000002' and onboarded_at is not null$$, '0'),
  ('a friend finishes onboarding: the name (tidied), the avatar and the mark are saved', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select p.username || ' / ' || p.display_name || ' / ' || p.avatar_emoji || ' / ' || p.avatar_color || ' / ' || (p.onboarded_at = now()) || ' / ' || p.role
     from public.finish_onboarding('  Sam  ', '🦊', '#FF8800') p$$, 'rlstest_one / Sam / 🦊 / #ff8800 / true / listener'),
  ('it marked nobody else', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select string_agg(username, ',' order by username) from public.profiles where id::text like '00000000-0000-4000-a000-%' and onboarded_at is not null$$, 'rlstest_one')
) as t (n, u, s, e);

-- ---------------------------------------------------------------------------
-- 3g. Counting listens (step 2.1)
-- ---------------------------------------------------------------------------
-- Sessions f000-...1 to ...5. Songs are 3 minutes long (180000 ms), so by the
-- starting rules a play is 30000 ms heard and a full listen 144000 ms.
-- Inside this one transaction the server's clock stands still, so the checks
-- move a session's start back by hand where time has to pass.

-- The starting rules, whatever an earlier check left behind.
update public.settings set play_seconds = 30, full_listen_percent = 80, daily_full_listen_cap = 10;

-- A report, as the app sends it: the whole state of the session.
create function pg_temp.listen(p_session integer, p_song integer, p_version integer, p_release integer, p_heard integer, p_end text default null, p_parts integer default 100)
returns text
language sql
as $f$
  select format(
    'select counts_as_play || '' / '' || counts_as_full from public.report_listen(%L, %L, %L, %L, %s, array_fill(1::smallint, array[%s]), %s, %L)',
    '00000000-0000-4000-f000-' || lpad(p_session::text, 12, '0'),
    '00000000-0000-4000-c000-' || lpad(p_song::text, 12, '0'),
    '00000000-0000-4000-d000-' || lpad(p_version::text, 12, '0'),
    '00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0'),
    p_heard, p_parts, p_heard, p_end
  );
$f$;

-- What the totals say about one person and one song: plays / full listens / whether a first full listen is noted.
create function pg_temp.totals(p_person integer, p_song integer)
returns text
language sql
as $f$
  select format(
    'select coalesce((select t.plays || '' / '' || t.full_listens || '' / '' || (t.first_full_at is not null) from public.song_totals t where t.user_id = %L and t.song_id = %L), ''none'')',
    '00000000-0000-4000-a000-' || lpad(p_person::text, 12, '0'),
    '00000000-0000-4000-c000-' || lpad(p_song::text, 12, '0')
  );
$f$;

-- Moves the start of a session back, as if that much time had passed.
create function pg_temp.started_ago(p_session integer, p_ago interval)
returns void
language sql
as $f$
  update public.listen_sessions set started_at = now() - p_ago
  where id = ('00000000-0000-4000-f000-' || lpad(p_session::text, 12, '0'))::uuid;
$f$;

-- Who may report, and for what.
select pg_temp.check_as(n, u, s, e)
from (values
  ('visitor cannot report a listen', null::uuid, pg_temp.listen(1, 1, 1, 1, 0), 'ERROR 42501'),
  ('an account without a profile cannot report a listen', '00000000-0000-4000-a000-000000000004'::uuid, pg_temp.listen(1, 1, 1, 1, 0), 'ERROR 42501'),
  ('friend two cannot report a listen on a release they are not in', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(1, 2, 2, 2, 0), 'ERROR 42501'),
  ('a friend cannot report a listen on a release that has not dropped', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 3, 3, 3, 0), 'ERROR 42501'),
  ('nor on a draft', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 4, 4, 4, 0), 'ERROR 42501'),
  ('nor on a hidden track', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 5, 5, 1, 0), 'ERROR 42501'),
  ('nor on a deluxe track before its own drop', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 6, 6, 1, 0), 'ERROR 42501'),
  ('nor on an older mix the release does not show', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 11, 1, 0), 'ERROR 42501'),
  ('nor on a song with a release it is not on', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 2, 2, 1, 0), 'ERROR 42501'),
  ('nor with a mix of another song', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 2, 1, 0), 'ERROR 42501'),
  ('a report without its hundred parts is refused', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 0, null, 99), 'ERROR 22023'),
  ('negative heard time is refused', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, -1), 'ERROR 22023'),
  ('a first report cannot bring more than 25 seconds with it', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 25001), 'ERROR 22023'),
  ('after those refusals no listen exists', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.listen_sessions where id::text like '00000000-0000-4000-f000-%'$$, '0'),
  ('friend one starts a listen: not a play yet', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 0), 'false / false'),
  ('heard time ahead of the clock is refused', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 5001), 'ERROR 22023'),
  ('5 seconds ahead is let through', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 5000), 'false / false')
) as t (n, u, s, e);

select pg_temp.started_ago(1, interval '40 seconds');
select pg_temp.check_as(n, u, s, e)
from (values
  ('just under 30 seconds heard is not a play', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 29999), 'false / false'),
  ('no totals yet', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), 'none'),
  ('30 seconds heard is a play', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 30000), 'true / false'),
  ('the totals count one play', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '1 / 0 / false'),
  ('heard time cannot go down', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 29000), 'ERROR 22023'),
  ('friend two cannot report on friend one''s listen', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(1, 1, 1, 1, 31000), 'ERROR 42501'),
  ('a listen cannot change its song', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 2, 2, 2, 31000), 'ERROR 22023')
) as t (n, u, s, e);

select pg_temp.started_ago(1, interval '200 seconds');
select pg_temp.check_as(n, u, s, e)
from (values
  ('just under 80% heard is not a full listen', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 143999), 'true / false'),
  ('80% heard is a full listen', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 144000, 'finished'), 'true / true'),
  ('the totals count one play and one full listen, and note the first', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '1 / 1 / true'),
  ('more reports of the same listen count nothing twice', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 150000, 'finished'), 'true / true'),
  ('the totals are unchanged', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '1 / 1 / true'),
  ('heard time above 105% of the song is refused', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 189001, 'finished'), 'ERROR 22023'),
  ('105% itself is let through', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(1, 1, 1, 1, 189000, 'finished'), 'true / true'),
  ('the listen is saved as reported: heard time, where it stood (never past the end), how it ended, its parts', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select heard_ms || ' / ' || exit_ms || ' / ' || end_reason::text || ' / ' || cardinality(buckets) || ' / ' || (last_report_at = now()) || ' / ' || (user_id = '00000000-0000-4000-a000-000000000002')
     from public.listen_sessions where id = '00000000-0000-4000-f000-000000000001'$$, '189000 / 180000 / finished / 100 / true / true'),

  -- Who reads what.
  ('friend one reads their own listen', '00000000-0000-4000-a000-000000000002'::uuid, $$select count(*) from public.listen_sessions$$, '1'),
  ('and their own totals', '00000000-0000-4000-a000-000000000002'::uuid, $$select count(*) from public.song_totals$$, '1'),
  ('friend two reads no listens of friend one', '00000000-0000-4000-a000-000000000003'::uuid, $$select count(*) from public.listen_sessions$$, '0'),
  ('and no totals', '00000000-0000-4000-a000-000000000003'::uuid, $$select count(*) from public.song_totals$$, '0'),
  ('the admin reads everyone''s listens', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.listen_sessions where id::text like '00000000-0000-4000-f000-%'$$, '1'),
  ('and totals', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.song_totals where user_id::text like '00000000-0000-4000-a000-%'$$, '1'),
  ('an account without a profile reads none', '00000000-0000-4000-a000-000000000004'::uuid,
   $$select (select count(*) from public.listen_sessions) + (select count(*) from public.song_totals)$$, '0'),
  ('visitor is refused the listens', null::uuid, $$select count(*) from public.listen_sessions$$, 'ERROR 42501'),
  ('and the totals', null::uuid, $$select count(*) from public.song_totals$$, 'ERROR 42501'),

  -- Nobody writes around report_listen.
  ('a friend cannot add a listen by hand', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.listen_sessions (id, user_id, song_id, buckets, heard_ms, is_play, is_full)
       values ('00000000-0000-4000-f000-000000000099', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', array_fill(1::smallint, array[100]), 180000, true, true) returning 1)
     select count(*) from x$$, 'ERROR 42501'),
  ('nor change one', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.listen_sessions set is_full = true returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor delete one', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (delete from public.listen_sessions returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor change their totals', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.song_totals set full_listens = 99 returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor add totals', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.song_totals (user_id, song_id, plays, full_listens)
       values ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000002', 9, 9) returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin cannot write listens by hand either', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.listen_sessions set is_full = false returning 1) select count(*) from x$$, 'ERROR 42501')
) as t (n, u, s, e);

-- The daily limit, set to one full listen per song for a moment.
update public.settings set daily_full_listen_cap = 1;
select pg_temp.check_as('friend one starts the song again: a new listen', '00000000-0000-4000-a000-000000000002', pg_temp.listen(2, 1, 1, 1, 0), 'false / false');
select pg_temp.started_ago(2, interval '200 seconds');
select pg_temp.check_as(n, u, s, e)
from (values
  ('past the daily limit a listen is still a play, but not a counted full listen', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(2, 1, 1, 1, 150000), 'true / false'),
  ('the totals: two plays, one full listen', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '2 / 1 / true')
) as t (n, u, s, e);

-- A full listen from another day does not use up today's limit.
select pg_temp.started_ago(1, interval '2 days');
select pg_temp.check_as(n, u, s, e)
from (values
  ('yesterday''s full listens do not count against today', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(2, 1, 1, 1, 151000, 'finished'), 'true / true'),
  ('the totals: two plays, two full listens', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '2 / 2 / true'),
  ('the limit is per person: friend two starts their own listen', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(3, 1, 1, 1, 0), 'false / false')
) as t (n, u, s, e);

-- Changed rules count for listens from now on. What already counted stays.
update public.settings set play_seconds = 60, full_listen_percent = 100;
select pg_temp.started_ago(3, interval '300 seconds');
select pg_temp.check_as(n, u, s, e)
from (values
  ('with the play rule at 60 seconds, 59.999 is not a play', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(3, 1, 1, 1, 59999), 'false / false'),
  ('60 seconds is', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(3, 1, 1, 1, 60000), 'true / false'),
  ('with the full-listen rule at 100%, just under 98% is not a full listen', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(3, 1, 1, 1, 176399), 'true / false'),
  ('98% is: the last instants of a song are never reported', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(3, 1, 1, 1, 176400, 'finished'), 'true / true'),
  ('friend two''s totals', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(3, 1), '1 / 1 / true'),
  ('listens counted under the old rules still count', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(is_play || '/' || is_full, ', ' order by id) from public.listen_sessions where user_id = '00000000-0000-4000-a000-000000000002'$$, 'true/true, true/true'),
  ('and so do their totals', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 1), '2 / 2 / true')
) as t (n, u, s, e);

-- A song shorter than the play rule: (nearly) all of it is a play.
update public.settings set play_seconds = 30, full_listen_percent = 95, daily_full_listen_cap = 10;
update public.song_versions set duration_ms = 20000 where id = '00000000-0000-4000-d000-000000000002';
select pg_temp.check_as('a first report of a short song cannot bring more than a quarter of it (plus the 5 seconds)', '00000000-0000-4000-a000-000000000002', pg_temp.listen(6, 2, 2, 2, 10001), 'ERROR 22023');
select pg_temp.check_as('so nobody claims a whole short song in one go', '00000000-0000-4000-a000-000000000002', pg_temp.listen(6, 2, 2, 2, 20000, 'finished'), 'ERROR 22023');
select pg_temp.check_as('friend one starts a 20-second song', '00000000-0000-4000-a000-000000000002', pg_temp.listen(4, 2, 2, 2, 0), 'false / false');
select pg_temp.started_ago(4, interval '30 seconds');
select pg_temp.check_as(n, u, s, e)
from (values
  ('just under 90% of a short song is not a play', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(4, 2, 2, 2, 17999), 'false / false'),
  ('90% of it is', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(4, 2, 2, 2, 18000), 'true / false'),
  ('and 95%, the rule for a moment, is a full listen', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(4, 2, 2, 2, 19000, 'finished'), 'true / true'),
  ('more than 105% of the short song is refused', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(4, 2, 2, 2, 21001, 'finished'), 'ERROR 22023'),
  ('totals are kept per song', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.totals(2, 2), '1 / 1 / true')
) as t (n, u, s, e);

-- A full listen is always a play, also when the full-listen rule is the lower one.
update public.settings set full_listen_percent = 10;
select pg_temp.check_as('with the full-listen rule at 10%, 18 seconds of a 3-minute song is a full listen and so a play', '00000000-0000-4000-a000-000000000003', pg_temp.listen(5, 1, 1, 1, 18000), 'true / true');

-- A listen that went to the background and came back.
update public.settings set full_listen_percent = 80;
select pg_temp.check_as(n, u, s, e)
from (values
  ('a listen marked closed can go on', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(5, 1, 1, 1, 19000, 'closed'), 'true / true'),
  ('and is open again at its next report', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.listen(5, 1, 1, 1, 20000), 'true / true'),
  ('its end is empty again', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select coalesce(end_reason::text, 'still going') || ' / ' || heard_ms from public.listen_sessions where id = '00000000-0000-4000-f000-000000000005'$$, 'still going / 20000')
) as t (n, u, s, e);

-- Back to the starting rules.
update public.settings set play_seconds = 30, full_listen_percent = 80, daily_full_listen_cap = 10;
update public.song_versions set duration_ms = 180000 where id = '00000000-0000-4000-d000-000000000002';

-- ---------------------------------------------------------------------------
-- 3h. The Rules screen (step 2.2)
-- ---------------------------------------------------------------------------
-- The starting rules, whatever the real ones are at the moment.
update public.settings set play_seconds = 30, full_listen_percent = 80, daily_full_listen_cap = 10, default_shuffle_lock = true, day_one_hours = 24, reactions_per_song = 20;

select pg_temp.check_as(n, u, s, e)
from (values
  ('a friend reads every rule', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select play_seconds || ' / ' || full_listen_percent || ' / ' || daily_full_listen_cap || ' / ' || default_shuffle_lock || ' / ' || day_one_hours || ' / ' || reactions_per_song from public.settings$$, '30 / 80 / 10 / true / 24 / 20'),
  ('a friend cannot switch the shuffle lock', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.settings set default_shuffle_lock = false returning 1) select count(*) from x$$, '0'),
  ('nor add a second set of rules', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.settings (id) values (2) returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin cannot add a second set of rules either', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.settings (id) values (2) returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor delete the rules', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.settings returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin changes every rule', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set play_seconds = 45, full_listen_percent = 100, daily_full_listen_cap = 3, default_shuffle_lock = false, day_one_hours = 48, reactions_per_song = 0 where id = 1 returning *)
     select play_seconds || ' / ' || full_listen_percent || ' / ' || daily_full_listen_cap || ' / ' || default_shuffle_lock || ' / ' || day_one_hours || ' / ' || reactions_per_song from x$$, '45 / 100 / 3 / false / 48 / 0'),
  ('a play rule of 0 seconds is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set play_seconds = 0 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('and one of more than 10 minutes', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set play_seconds = 601 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a full listen of 0% is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set full_listen_percent = 0 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('and of more than 100%', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set full_listen_percent = 101 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a daily limit of 0 is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set daily_full_listen_cap = 0 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a Day One of 0 hours is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set day_one_hours = 0 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('and of more than 30 days', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set day_one_hours = 721 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('fewer than 0 reactions is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.settings set reactions_per_song = -1 returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('after those refusals the rules are as the admin left them', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select play_seconds || ' / ' || full_listen_percent || ' / ' || daily_full_listen_cap || ' / ' || default_shuffle_lock || ' / ' || day_one_hours || ' / ' || reactions_per_song from public.settings$$, '45 / 100 / 3 / false / 48 / 0')
) as t (n, u, s, e);

-- Back to the starting rules.
update public.settings set play_seconds = 30, full_listen_percent = 80, daily_full_listen_cap = 10, default_shuffle_lock = true, day_one_hours = 24, reactions_per_song = 20;

-- ---------------------------------------------------------------------------
-- 3i. The numbers for the Stats screens (step 2.3)
-- ---------------------------------------------------------------------------
-- After the checks above, song 1 on release 1 has two finished listens by
-- friend one and two by friend two, all counted in full.

-- Who may ask.
select pg_temp.check_as(n, u, s, e)
from (values
  ('visitor is refused the stats', null::uuid, $$select count(*) from public.listen_stats()$$, 'ERROR 42501'),
  ('an account without a profile is refused the stats', '00000000-0000-4000-a000-000000000004'::uuid, $$select count(*) from public.listen_stats()$$, 'ERROR 42501'),
  ('a friend is refused the stats', '00000000-0000-4000-a000-000000000002'::uuid, $$select count(*) from public.listen_stats()$$, 'ERROR 42501'),
  ('also for a release they are in', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.listen_stats('00000000-0000-4000-b000-000000000001')$$, 'ERROR 42501'),
  ('the admin gets one row per release, song and friend', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(right(user_id::text, 1) || ': ' || starts || '/' || plays || '/' || full_listens || '/' || heard_through || '/' || skips || '/' || heard_ms, ', ' order by user_id)
     from public.listen_stats('00000000-0000-4000-b000-000000000001')$$, '2: 2/2/2/2/0/340000, 3: 2/2/2/2/0/196400'),
  ('asked for everything, the rows of every release come', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(right(release_id::text, 1) || '-' || right(song_id::text, 1) || '-' || right(user_id::text, 1), ', ' order by release_id, user_id)
     from public.listen_stats() where release_id::text like '00000000-0000-4000-b000-%'$$, '1-1-2, 1-1-3, 2-2-2'),
  ('a release nobody listened to gives no rows', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.listen_stats('00000000-0000-4000-b000-000000000004')$$, '0'),
  ('first and last listen are in order', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select bool_and(first_at <= last_at) from public.listen_stats('00000000-0000-4000-b000-000000000001')$$, 'true')
) as t (n, u, s, e);

-- More listens, written straight into the table the way report_listen would
-- have left them: a skip, a listen heard in full that the daily limit did not
-- count, the admin's own listen, a listen of a song that is not on the
-- release (any more), and one whose release is gone.
insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, heard_ms, buckets, exit_ms, end_reason, is_play, is_full) values
  ('00000000-0000-4000-f000-000000000011', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 5000, array_fill(0::smallint, array[100]), 5000, 'skipped', false, false),
  ('00000000-0000-4000-f000-000000000012', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 150000, array_fill(1::smallint, array[100]), 150000, 'closed', true, false),
  ('00000000-0000-4000-f000-000000000013', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001', 180000, array_fill(1::smallint, array[100]), 180000, 'finished', true, true),
  ('00000000-0000-4000-f000-000000000014', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000002', '00000000-0000-4000-d000-000000000002', '00000000-0000-4000-b000-000000000001', 180000, array_fill(1::smallint, array[100]), 180000, 'finished', true, true),
  ('00000000-0000-4000-f000-000000000015', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', null, 180000, array_fill(1::smallint, array[100]), 180000, 'finished', true, true);

select pg_temp.check_as(n, u, s, e)
from (values
  ('a skip is a start and a skip, not a play; a listen heard in full past the daily limit still reads as heard through', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select starts || '/' || plays || '/' || full_listens || '/' || heard_through || '/' || skips || '/' || heard_ms
     from public.listen_stats('00000000-0000-4000-b000-000000000001') where user_id = '00000000-0000-4000-a000-000000000002'$$, '4/3/2/3/1/495000'),
  ('the admin''s own listens are left out, and so is a song that is not on the release', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(right(song_id::text, 1) || '-' || right(user_id::text, 1), ', ' order by user_id) from public.listen_stats('00000000-0000-4000-b000-000000000001')$$, '1-2, 1-3'),
  ('friend two''s numbers are untouched by friend one''s listens', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select starts || '/' || plays || '/' || full_listens || '/' || heard_through || '/' || skips || '/' || heard_ms
     from public.listen_stats('00000000-0000-4000-b000-000000000001') where user_id = '00000000-0000-4000-a000-000000000003'$$, '2/2/2/2/0/196400')
) as t (n, u, s, e);

-- Heard through follows the full-listen rule of the moment, but what was
-- counted as a full listen stays heard through.
update public.settings set full_listen_percent = 100;
select pg_temp.check_as('with the rule raised to 100%, the uncounted listen falls short and the counted ones stay', '00000000-0000-4000-a000-000000000001',
  $$select starts || '/' || plays || '/' || full_listens || '/' || heard_through
    from public.listen_stats('00000000-0000-4000-b000-000000000001') where user_id = '00000000-0000-4000-a000-000000000002'$$, '4/3/2/2');
update public.settings set full_listen_percent = 80;

-- Those extra listens go again, with what they added to the totals.
delete from public.listen_sessions where id::text like '00000000-0000-4000-f000-00000000001%';
delete from public.song_totals where user_id = '00000000-0000-4000-a000-000000000001';
update public.song_totals set plays = 2, full_listens = 2 where user_id = '00000000-0000-4000-a000-000000000002' and song_id = '00000000-0000-4000-c000-000000000001';
update public.song_totals set plays = 1, full_listens = 1 where user_id = '00000000-0000-4000-a000-000000000002' and song_id = '00000000-0000-4000-c000-000000000002';

-- ---------------------------------------------------------------------------
-- 3j. The numbers for the drop-off map (step 2.4)
-- ---------------------------------------------------------------------------
-- Song 1 on release 1 still has its four listens from above: three finished,
-- one still going, each with every part heard once.

-- What one map says: how often six of its parts were heard, three of its
-- exits with their sum, and the listens and the finished ones.
create function pg_temp.map_of(p_release integer, p_song integer)
returns text
language sql
as $f$
  select format(
    $q$select heard[1] || '/' || heard[5] || '/' || heard[6] || '/' || heard[40] || '/' || heard[41] || '/' || heard[100] || ' of ' || cardinality(heard)
         || ', exits ' || exits[6] || '/' || exits[41] || '/' || exits[100] || ' sum ' || (select sum(x) from unnest(exits) as x) || ' of ' || cardinality(exits)
         || ', listens ' || listens || '/' || finished
       from public.listen_dropoff(%L, %L)$q$,
    '00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0'),
    '00000000-0000-4000-c000-' || lpad(p_song::text, 12, '0')
  );
$f$;

select pg_temp.check_as(n, u, s, e)
from (values
  ('visitor is refused the drop-off map', null::uuid, pg_temp.map_of(1, 1), 'ERROR 42501'),
  ('an account without a profile is refused it', '00000000-0000-4000-a000-000000000004'::uuid, pg_temp.map_of(1, 1), 'ERROR 42501'),
  ('a friend is refused it, also for a song they have heard', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.map_of(1, 1), 'ERROR 42501'),
  ('the admin gets the map: every part heard four times, no exits, a listen that is still going is not an exit', '00000000-0000-4000-a000-000000000001'::uuid,
   pg_temp.map_of(1, 1), '4/4/4/4/4/4 of 100, exits 0/0/0 sum 0 of 100, listens 4/3'),
  ('a song nobody started gives a map of zeros', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select (select sum(x) from unnest(heard) as x) || '/' || cardinality(heard) || '/' || (select sum(x) from unnest(exits) as x) || '/' || cardinality(exits) || '/' || listens || '/' || finished
     from public.listen_dropoff('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-c000-000000000004')$$, '0/100/0/100/0/0'),
  ('a song asked under a release it is not on gives a map of zeros', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select (select sum(x) from unnest(heard) as x) || '/' || listens from public.listen_dropoff('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000002')$$, '0/0')
) as t (n, u, s, e);

-- More listens of the song, written the way report_listen would have left
-- them: a skip 40% in, the app closed at the same place after hearing that
-- stretch twice, one that went silent five minutes ago 5% in, one closed at
-- the very end, and the admin's own skip.
insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, heard_ms, buckets, exit_ms, end_reason, last_report_at) values
  ('00000000-0000-4000-f000-000000000021', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001',
   10000, array_fill(1::smallint, array[40]) || array_fill(0::smallint, array[60]), 72000, 'skipped', now()),
  ('00000000-0000-4000-f000-000000000022', '00000000-0000-4000-a000-000000000003', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001',
   10000, array_fill(2::smallint, array[40]) || array_fill(0::smallint, array[60]), 73799, 'closed', now()),
  ('00000000-0000-4000-f000-000000000023', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001',
   9000, array_fill(1::smallint, array[5]) || array_fill(0::smallint, array[95]), 9000, null, now() - interval '5 minutes'),
  ('00000000-0000-4000-f000-000000000024', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001',
   0, array_fill(0::smallint, array[100]), 180000, 'closed', now()),
  ('00000000-0000-4000-f000-000000000025', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-c000-000000000001', '00000000-0000-4000-d000-000000000001', '00000000-0000-4000-b000-000000000001',
   10000, array_fill(9::smallint, array[100]), 90000, 'skipped', now());

select pg_temp.check_as(n, u, s, e)
from (values
  ('parts add up over every friend''s listens, and each stop is marked in the part it happened in', '00000000-0000-4000-a000-000000000001'::uuid,
   pg_temp.map_of(1, 1), '8/8/7/7/4/4 of 100, exits 1/2/1 sum 4 of 100, listens 8/3'),
  ('the admin''s own listen is in neither', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select max(x) from public.listen_dropoff('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-c000-000000000001'), unnest(heard) as x$$, '8'),
  ('a friend still cannot read it', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.map_of(1, 1), 'ERROR 42501')
) as t (n, u, s, e);

-- Those extra listens go again.
delete from public.listen_sessions where id::text like '00000000-0000-4000-f000-00000000002%';
delete from public.song_totals where user_id = '00000000-0000-4000-a000-000000000001';

-- ---------------------------------------------------------------------------
-- 3k. Release completion and the shuffle lock (step 2.5)
-- ---------------------------------------------------------------------------
-- Two more releases, both out for everyone:
--   b000-...31  an EP of three tracks (songs 31, 32, 33)
--   b000-...32  an EP of two tracks (songs 34, 35) that wants them heard in order
insert into public.releases (id, title, type, status, release_at, audience_mode, shuffle_lock_mode) values
  ('00000000-0000-4000-b000-000000000031', 'Three tracks', 'ep', 'live', now() - interval '1 day', 'everyone', 'all_tracks'),
  ('00000000-0000-4000-b000-000000000032', 'Two tracks in order', 'ep', 'live', now() - interval '1 day', 'everyone', 'in_order');
insert into public.songs (id, title)
select ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Song ' || n from generate_series(31, 36) as n;
insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Current',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000
from generate_series(31, 36) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text like '00000000-0000-4000-c000-00000000003%';
insert into public.release_tracks (release_id, song_id, position) values
  ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-c000-000000000031', 1),
  ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-c000-000000000032', 2),
  ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-c000-000000000033', 3),
  ('00000000-0000-4000-b000-000000000032', '00000000-0000-4000-c000-000000000034', 1),
  ('00000000-0000-4000-b000-000000000032', '00000000-0000-4000-c000-000000000035', 2);

-- A full listen of a song by a person, begun so many minutes ago, written the
-- way report_listen leaves one.
create function pg_temp.full_listen(p_session integer, p_person integer, p_song integer, p_release integer, p_minutes_ago integer)
returns void
language sql
as $f$
  insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, started_at, heard_ms, buckets, exit_ms, end_reason, is_play, is_full)
  values (
    ('00000000-0000-4000-f000-' || lpad(p_session::text, 12, '0'))::uuid,
    ('00000000-0000-4000-a000-' || lpad(p_person::text, 12, '0'))::uuid,
    ('00000000-0000-4000-c000-' || lpad(p_song::text, 12, '0'))::uuid,
    ('00000000-0000-4000-d000-' || lpad(p_song::text, 12, '0'))::uuid,
    ('00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0'))::uuid,
    now() - p_minutes_ago * interval '1 minute', 180000, array_fill(1::smallint, array[100]), 180000, 'finished', true, true
  );
$f$;

-- What release_progress says: tracks heard of tracks, lock on / locked, strict, completed, listener number.
create function pg_temp.progress(p_release integer)
returns text
language sql
as $f$
  select format(
    $q$select heard || ' of ' || tracks || ', lock ' || lock_on || '/' || shuffle_locked || ', strict ' || strict || ', done ' || (completed_at is not null) || ', number ' || coalesce(listener_number::text, 'none')
       from public.release_progress(%L)$q$,
    '00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0')
  );
$f$;

-- What the completions of a release say: person, number and whether in order, by number.
create function pg_temp.completions(p_release integer)
returns text
language sql
as $f$
  select format(
    $q$select coalesce(string_agg(right(user_id::text, 1) || ' is ' || listener_number || case when in_order then ' in order' else '' end, ', ' order by listener_number), 'none')
       from public.release_completions where release_id = %L$q$,
    '00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0')
  );
$f$;

-- The listens reported further up already completed two releases.
select pg_temp.check_as(n, u, s, e)
from (values
  ('the full listens reported above completed the one-track release, in the order they came', '00000000-0000-4000-a000-000000000001'::uuid,
   pg_temp.completions(1), '2 is 1 in order, 3 is 2 in order'),
  ('and friend one''s single', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(2), '2 is 1 in order'),

  -- Who may ask.
  ('visitor cannot ask for progress', null::uuid, pg_temp.progress(31), 'ERROR 42501'),
  ('an account without a profile cannot either', '00000000-0000-4000-a000-000000000004'::uuid, pg_temp.progress(31), 'ERROR 42501'),
  ('friend two cannot ask about a release they are not in', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.progress(2), 'ERROR 42501'),
  ('a friend cannot ask about a release that has not dropped', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(3), 'ERROR 42501'),
  ('nor about a draft', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(4), 'ERROR 42501'),

  -- The lock, before anything is heard.
  ('an EP starts with shuffle locked', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(31), '0 of 3, lock true/true, strict false, done false, number none'),
  ('a single never locks shuffle', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(2), '1 of 1, lock false/false, strict false, done true, number 1'),
  ('only tracks that are out count: the hidden and the later one do not', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(1), '1 of 1, lock true/false, strict false, done true, number 1')
) as t (n, u, s, e);

-- Friend one hears tracks 1 and 3, then 2.
select pg_temp.full_listen(31, 2, 31, 31, 50);
select pg_temp.full_listen(32, 2, 33, 31, 40);
select pg_temp.check_as(n, u, s, e)
from (values
  ('two of three tracks heard: still locked', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(31), '2 of 3, lock true/true, strict false, done false, number none'),
  ('and no completion yet', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(31), 'none')
) as t (n, u, s, e);
select pg_temp.full_listen(33, 2, 32, 31, 30);
select pg_temp.check_as(n, u, s, e)
from (values
  ('the last track heard: the completion is written, as listener 1, not in order', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(31), '2 is 1'),
  ('and shuffle is open', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(31), '3 of 3, lock true/false, strict false, done true, number 1'),
  ('friend two is still locked', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.progress(31), '0 of 3, lock true/true, strict false, done false, number none')
) as t (n, u, s, e);

-- Friend two hears them in order. The admin hears them too.
select pg_temp.full_listen(34, 3, 31, 31, 29);
select pg_temp.full_listen(35, 3, 32, 31, 28);
select pg_temp.full_listen(36, 3, 33, 31, 27);
select pg_temp.full_listen(37, 1, 31, 31, 26);
select pg_temp.full_listen(38, 1, 32, 31, 25);
select pg_temp.full_listen(39, 1, 33, 31, 24);
select pg_temp.check_as(n, u, s, e)
from (values
  ('the second friend to finish is listener 2, and in order', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(31), '2 is 1, 3 is 2 in order'),
  ('the admin gets no completion: the numbers are the friends''', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.release_completions where user_id = '00000000-0000-4000-a000-000000000001'$$, '0'),
  ('the admin''s own progress is counted all the same', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.progress(31), '3 of 3, lock true/false, strict false, done false, number none')
) as t (n, u, s, e);

-- Friend one hears track 3 once more, after track 2: now it was in order too.
select pg_temp.full_listen(40, 2, 33, 31, 20);
select pg_temp.check_as('a later pass in order is noted on the completion', '00000000-0000-4000-a000-000000000001', pg_temp.completions(31), '2 is 1 in order, 3 is 2 in order');

-- A track is added afterwards.
insert into public.release_tracks (release_id, song_id, position) values ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-c000-000000000036', 4);
select pg_temp.check_as(n, u, s, e)
from (values
  ('a track added later does not lock shuffle again for who had completed', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(31), '4 of 4, lock true/false, strict false, done true, number 1'),
  ('nor take a completion away', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(31), '2 is 1 in order, 3 is 2 in order'),
  ('someone without a completion has the new track still to hear (and the admin is never locked)', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.progress(31), '3 of 4, lock true/false, strict false, done false, number none')
) as t (n, u, s, e);

-- The strict way: track 2 first, then track 1.
select pg_temp.check_as('a strict release says so', '00000000-0000-4000-a000-000000000002', pg_temp.progress(32), '0 of 2, lock true/true, strict true, done false, number none');
select pg_temp.check_as('the admin is not locked, also before hearing anything', '00000000-0000-4000-a000-000000000001', pg_temp.progress(32), '0 of 2, lock true/false, strict true, done false, number none');
select pg_temp.full_listen(41, 2, 35, 32, 19);
select pg_temp.full_listen(42, 2, 34, 32, 18);
select pg_temp.check_as(n, u, s, e)
from (values
  ('both tracks heard the wrong way round: the release is completed', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(32), '2 is 1'),
  ('but strict shuffle stays locked, with one track counted', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(32), '1 of 2, lock true/true, strict true, done true, number 1')
) as t (n, u, s, e);
select pg_temp.full_listen(43, 2, 35, 32, 17);
select pg_temp.check_as(n, u, s, e)
from (values
  ('track 2 heard again after track 1: strict shuffle opens', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(32), '2 of 2, lock true/false, strict true, done true, number 1'),
  ('and the completion now says in order', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(32), '2 is 1 in order')
) as t (n, u, s, e);

-- Where the lock comes from: the release, or the Rules screen when the release does not say.
update public.releases set shuffle_lock = false where id = '00000000-0000-4000-b000-000000000032';
select pg_temp.check_as('a release can switch the lock off', '00000000-0000-4000-a000-000000000003', pg_temp.progress(32), '0 of 2, lock false/false, strict true, done false, number none');
update public.releases set shuffle_lock = null where id = '00000000-0000-4000-b000-000000000032';
update public.settings set default_shuffle_lock = false;
select pg_temp.check_as('a release that does not say follows the Rules screen: off', '00000000-0000-4000-a000-000000000003', pg_temp.progress(32), '0 of 2, lock false/false, strict true, done false, number none');
update public.releases set shuffle_lock = true where id = '00000000-0000-4000-b000-000000000032';
select pg_temp.check_as('a release can switch the lock on against the Rules screen', '00000000-0000-4000-a000-000000000003', pg_temp.progress(32), '0 of 2, lock true/true, strict true, done false, number none');
update public.settings set default_shuffle_lock = true;
update public.releases set shuffle_lock = null where id = '00000000-0000-4000-b000-000000000032';

-- Completing without a new listen: friend two has heard track 1, then track 2 is taken off.
select pg_temp.full_listen(44, 3, 34, 32, 16);
select pg_temp.check_as('one of two heard: not completed', '00000000-0000-4000-a000-000000000001', pg_temp.completions(32), '2 is 1 in order');
delete from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000032' and song_id = '00000000-0000-4000-c000-000000000035';
select pg_temp.check_as(n, u, s, e)
from (values
  ('with the unheard track taken off, asking for progress completes the release', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.progress(32), '1 of 1, lock true/false, strict true, done true, number 2'),
  ('as the next listener', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(32), '2 is 1 in order, 3 is 2 in order')
) as t (n, u, s, e);

-- No completion where a friend has no business: a release they are not in, one that has not dropped.
select pg_temp.full_listen(45, 3, 2, 2, 15);
select pg_temp.full_listen(46, 2, 3, 3, 14);
select pg_temp.check_as(n, u, s, e)
from (values
  ('a full listen of a song does not complete a release the friend is not in', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(2), '2 is 1 in order'),
  ('nor one that has not dropped', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(3), 'none'),

  -- Who reads completions, and that nobody writes them.
  ('friends read each other''s completions of a release they are both in', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.release_completions where release_id = '00000000-0000-4000-b000-000000000031'$$, '2'),
  ('but not those of a release they are not in', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.release_completions where release_id = '00000000-0000-4000-b000-000000000002'$$, '0'),
  ('the admin reads them all', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.release_completions where release_id::text like '00000000-0000-4000-b000-%'$$, '7'),
  ('an account without a profile reads none', '00000000-0000-4000-a000-000000000004'::uuid, $$select count(*) from public.release_completions$$, '0'),
  ('visitor is refused the completions', null::uuid, $$select count(*) from public.release_completions$$, 'ERROR 42501'),
  ('a friend cannot write a completion by hand', '00000000-0000-4000-a000-000000000003'::uuid,
   $$with x as (insert into public.release_completions (user_id, release_id, listener_number) values ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-b000-000000000002', 1) returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor make themselves listener 1', '00000000-0000-4000-a000-000000000003'::uuid,
   $$with x as (update public.release_completions set listener_number = 99 returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('nor delete one', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (delete from public.release_completions returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin cannot write one by hand either', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.release_completions set in_order = false returning 1) select count(*) from x$$, 'ERROR 42501')
) as t (n, u, s, e);

-- A release that is taken back hides its completions from friends, and keeps them.
update public.releases set status = 'draft' where id = '00000000-0000-4000-b000-000000000031';
select pg_temp.check_as(n, u, s, e)
from (values
  ('the completions of a release that was taken back are hidden from friends', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_completions where release_id = '00000000-0000-4000-b000-000000000031'$$, '0'),
  ('and kept', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(31), '2 is 1 in order, 3 is 2 in order')
) as t (n, u, s, e);

-- The two extra releases and their songs go again. Their completions and listens go with them.
delete from public.songs where id::text like '00000000-0000-4000-c000-00000000003%';
delete from public.releases where id in ('00000000-0000-4000-b000-000000000031', '00000000-0000-4000-b000-000000000032');
delete from public.listen_sessions where id in ('00000000-0000-4000-f000-000000000045', '00000000-0000-4000-f000-000000000046');
delete from public.song_totals where user_id = '00000000-0000-4000-a000-000000000003' and song_id = '00000000-0000-4000-c000-000000000002';
delete from public.song_totals where user_id = '00000000-0000-4000-a000-000000000002' and song_id = '00000000-0000-4000-c000-000000000003';
delete from public.song_totals where user_id = '00000000-0000-4000-a000-000000000001';

-- ---------------------------------------------------------------------------
-- 3l. The release tour (step 3.3)
-- ---------------------------------------------------------------------------
-- Who has seen which tour: written only by see_tour, for the caller, and only
-- for a release the caller can open.
select pg_temp.check_as(n, u, s, e)
from (values
  ('visitor cannot mark a tour as seen', null::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000001') is not null$$, 'ERROR 42501'),
  ('an account without a profile cannot either', '00000000-0000-4000-a000-000000000004'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000001') is not null$$, 'ERROR 42501'),
  ('friend two cannot mark the tour of a release they are not in', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000002') is not null$$, 'ERROR 42501'),
  ('a friend cannot mark the tour of a release that has not dropped', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000003') is not null$$, 'ERROR 42501'),
  ('nor of a draft', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000004') is not null$$, 'ERROR 42501'),
  ('nor of a release that does not exist', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000999') is not null$$, 'ERROR 42501'),
  ('before any tour, a friend has no tour views', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.tour_views$$, '0'),

  ('friend one marks the tour of a release as seen, and gets the moment back', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000001') <= clock_timestamp()$$, 'true'),
  ('marking it again changes nothing: one row, the same moment', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select (public.see_tour('00000000-0000-4000-b000-000000000001') = (select seen_at from public.tour_views where release_id = '00000000-0000-4000-b000-000000000001'))::text
       || ' ' || (select count(*) from public.tour_views)$$, 'true 1'),
  ('a tour is per release: friend one marks another release', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000002') is not null$$, 'true'),
  ('and has two rows now', '00000000-0000-4000-a000-000000000002'::uuid, $$select count(*) from public.tour_views$$, '2'),
  ('friend two does not see friend one''s rows', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.tour_views$$, '0'),
  ('friend two marks the same tour', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000001') is not null$$, 'true'),
  ('every friend has their own row', '00000000-0000-4000-a000-000000000003'::uuid, $$select count(*) from public.tour_views$$, '1'),
  ('the admin reads everybody''s', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.tour_views$$, '3'),
  ('the admin can mark the tour of a release that is not out yet (he previews it)', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.see_tour('00000000-0000-4000-b000-000000000003') is not null$$, 'true'),

  ('a friend cannot write a row by hand', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.tour_views (user_id, release_id) values ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000031') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('or change when they saw a tour', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.tour_views set seen_at = now() - interval '1 year' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('or make the app forget that they saw it', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (delete from public.tour_views returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('a visitor reads nothing of it', null::uuid, $$select count(*) from public.tour_views$$, 'ERROR 42501'),

  -- The note on the tour's second card.
  ('a note longer than 600 letters is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.releases set note_text = repeat('x', 601) where id = '00000000-0000-4000-b000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('one of 600 is kept', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.releases set note_text = repeat('x', 600) where id = '00000000-0000-4000-b000-000000000001' returning char_length(note_text) as size) select size from x$$, '600'),
  ('a friend reads the note of a release that is out', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select char_length(note_text) from public.releases where id = '00000000-0000-4000-b000-000000000001'$$, '600'),
  ('a friend cannot write one', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.releases set note_text = 'mine' where id = '00000000-0000-4000-b000-000000000001' returning 1) select count(*) from x$$, '0'),
  ('so the note is still the admin''s', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select char_length(note_text) from public.releases where id = '00000000-0000-4000-b000-000000000001'$$, '600')
) as t (n, u, s, e);

-- The release goes on without a note, as the checks further down expect.
update public.releases set note_text = null where id = '00000000-0000-4000-b000-000000000001';
delete from public.tour_views where release_id::text like '00000000-0000-4000-b000-%';

-- ---------------------------------------------------------------------------
-- 3m. New mixes and deluxe tracks (step 3.5)
-- ---------------------------------------------------------------------------
-- One more release, out for everyone, with the shuffle lock on:
--   b000-...41  an EP of two tracks (songs 41 and 42)
-- Files are there for a second mix of song 41 (d000-...51), for half of a
-- third (d000-...52 has no analysis file), and for three more songs (43, 44
-- and 45) that become deluxe tracks.
insert into public.releases (id, title, type, status, release_at, audience_mode, shuffle_lock, shuffle_lock_mode) values
  ('00000000-0000-4000-b000-000000000041', 'Mixes and deluxe', 'ep', 'live', now() - interval '1 day', 'everyone', true, 'all_tracks');
insert into public.songs (id, title)
select ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Song ' || n from generate_series(41, 42) as n;
insert into public.song_versions (id, song_id, label, audio_path, duration_ms, lyrics, lyrics_plain)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'First',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000,
  '[{"t": 1, "text": "Hello"}]'::jsonb, 'Hello'
from generate_series(41, 42) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text like '00000000-0000-4000-c000-00000000004%';
insert into public.release_tracks (release_id, song_id, position) values
  ('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000041', 1),
  ('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000042', 2);
insert into storage.objects (bucket_id, name) values
  ('media', 'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000041/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000051/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000051/analysis.json'),
  ('media', 'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000052/audio.mp3');
insert into storage.objects (bucket_id, name)
select 'media', 'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/' || f
from generate_series(43, 45) as n, (values ('audio.mp3'), ('analysis.json')) as files (f);

-- Nobody but the admin may run the new functions.
select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, 'ERROR 42501')
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('add a mix',
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051', 200000, 'New')) select count(*) from x$$),
  ('delete a mix',
   $$select public.remove_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000041')$$),
  ('add a deluxe track',
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000043', '00000000-0000-4000-d000-000000000043', 'Nope', 150000, null)$$)
) as f (n, s);

-- Deluxe tracks. Friend one has heard the first of the two tracks.
select pg_temp.full_listen(71, 2, 41, 41, 30);

select pg_temp.check_as(n, u, s, e)
from (values
  ('one of the two tracks heard: shuffle is locked', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(41),
   '1 of 2, lock true/true, strict false, done false, number none'),
  ('a deluxe track cannot be added to a draft', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-c000-000000000043', '00000000-0000-4000-d000-000000000043', 'Bonus', 150000, null)$$, 'ERROR P0001'),
  ('nor to a release that does not exist', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-0000000000ff', '00000000-0000-4000-c000-000000000043', '00000000-0000-4000-d000-000000000043', 'Bonus', 150000, null)$$, 'ERROR P0001'),
  ('nor without its files', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000046', '00000000-0000-4000-d000-000000000046', 'Bonus', 150000, null)$$, 'ERROR P0001'),
  ('the refused calls added nothing', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.songs where id::text like '00000000-0000-4000-c000-00000000004%'$$, '2'),
  ('the admin adds a deluxe track to a release that is out', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000043', '00000000-0000-4000-d000-000000000043', 'Bonus', 150000, null)$$, '3'),
  ('it is marked deluxe and is out from that moment', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select edition || ' ' || (available_at = now()) from public.release_tracks where song_id = '00000000-0000-4000-c000-000000000043'$$, 'deluxe true'),
  ('friends get it right away', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000043'$$, '1'),
  ('a deluxe track can come later', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000044', '00000000-0000-4000-d000-000000000044', 'Later', 150000, now() + interval '1 day')$$, '4'),
  ('it keeps its time', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select edition || ' ' || (available_at = now() + interval '1 day') from public.release_tracks where song_id = '00000000-0000-4000-c000-000000000044'$$, 'deluxe true'),
  ('friends do not get it before then', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000044'$$, '0'),
  ('nor the row that says it is coming', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000041'$$, '3'),
  ('a time that has passed counts as now', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.add_deluxe_track('00000000-0000-4000-b000-000000000041', '00000000-0000-4000-c000-000000000045', '00000000-0000-4000-d000-000000000045', 'Past', 150000, now() - interval '1 hour')$$, '5'),
  ('its drop time is the moment it was added', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select available_at = now() from public.release_tracks where song_id = '00000000-0000-4000-c000-000000000045'$$, 'true'),
  ('a deluxe track cannot lose its time', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.release_tracks set available_at = null where song_id = '00000000-0000-4000-c000-000000000044' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a friend cannot move a drop time', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.release_tracks set available_at = now() where song_id = '00000000-0000-4000-c000-000000000044' returning 1) select count(*) from x$$, '0'),
  ('deluxe tracks are not counted: still one of two', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(41),
   '1 of 2, lock true/true, strict false, done false, number none')
) as t (n, u, s, e);

-- Friend one hears the second standard track too.
select pg_temp.full_listen(72, 2, 42, 41, 20);

select pg_temp.check_as(n, u, s, e)
from (values
  ('the two standard tracks heard: the release is completed and shuffle opens, deluxe tracks unheard', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(41),
   '2 of 2, lock true/false, strict false, done true, number 1'),
  ('the admin moves the later track''s drop to now', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.release_tracks set available_at = now() where song_id = '00000000-0000-4000-c000-000000000044' returning 1) select count(*) from x$$, '1'),
  ('friends get it then', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000044'$$, '1'),
  ('a deluxe track that comes out does not lock shuffle again', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.progress(41),
   '2 of 2, lock true/false, strict false, done true, number 1'),
  ('a friend who has not started still has two tracks to hear, not five', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.progress(41),
   '0 of 2, lock true/true, strict false, done false, number none'),

  -- New mixes.
  ('a mix without its files is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000059', 200000, 'New mix')) select count(*) from x$$, 'ERROR P0001'),
  ('so is one with its sound but no analysis file', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000052', 200000, 'New mix')) select count(*) from x$$, 'ERROR P0001'),
  ('and one for a song that does not exist', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-0000000000ff', '00000000-0000-4000-d000-000000000051', 200000, 'New mix')) select count(*) from x$$, 'ERROR P0001'),
  ('a name of more than 60 letters is refused', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051', 200000, repeat('x', 61))) select count(*) from x$$, 'ERROR 23514'),
  ('the admin adds a mix', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051', 200000, 'New mix')) select count(*) from x$$, '1'),
  ('it is the mix friends hear from then on', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select right(current_version_id::text, 2) from public.songs where id = '00000000-0000-4000-c000-000000000041'$$, '51'),
  ('it starts with the lyrics of the mix before it', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select label || ', ' || lyrics_plain || ', ' || jsonb_array_length(lyrics) from public.song_versions where id = '00000000-0000-4000-d000-000000000051'$$, 'New mix, Hello, 1'),
  ('the same mix cannot be added twice', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.add_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051', 200000, 'New mix')) select count(*) from x$$, 'ERROR 23505'),
  ('the mix before it is kept', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(right(id::text, 2), ',' order by id) from public.song_versions where song_id = '00000000-0000-4000-c000-000000000041'$$, '41,51'),
  ('a friend gets the new mix only', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select string_agg(right(id::text, 2), ',' order by id) from public.song_versions where song_id = '00000000-0000-4000-c000-000000000041'$$, '51')
) as t (n, u, s, e);

select pg_temp.file_as('the new mix: friend one', '00000000-0000-4000-a000-000000000002',
  'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000051/audio.mp3', '1');
select pg_temp.file_as('the mix before it: friend one', '00000000-0000-4000-a000-000000000002',
  'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000041/audio.mp3', '0');

-- Friend two hears the new mix in full. Then the release starts showing older mixes.
insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, started_at, heard_ms, buckets, exit_ms, end_reason, is_play, is_full)
values ('00000000-0000-4000-f000-000000000073', '00000000-0000-4000-a000-000000000003', '00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051',
  '00000000-0000-4000-b000-000000000041', now() - interval '5 minutes', 200000, array_fill(1::smallint, array[100]), 200000, 'finished', true, true);
update public.releases set show_versions = true where id = '00000000-0000-4000-b000-000000000041';

select pg_temp.file_as('once the release shows older mixes, the mix before it: friend one', '00000000-0000-4000-a000-000000000002',
  'songs/00000000-0000-4000-c000-000000000041/00000000-0000-4000-d000-000000000041/audio.mp3', '1');

select pg_temp.check_as(n, u, s, e)
from (values
  ('once the release shows older mixes, a friend gets both', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select string_agg(right(id::text, 2), ',' order by id) from public.song_versions where song_id = '00000000-0000-4000-c000-000000000041'$$, '41,51'),
  ('a friend cannot pick the mix everybody hears', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.songs set current_version_id = '00000000-0000-4000-d000-000000000041' where id = '00000000-0000-4000-c000-000000000041' returning 1) select count(*) from x$$, '0'),
  ('the admin makes the first mix the current one again', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.songs set current_version_id = '00000000-0000-4000-d000-000000000041' where id = '00000000-0000-4000-c000-000000000041' returning 1) select count(*) from x$$, '1'),
  ('a mix of another song cannot be made current', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.songs set current_version_id = '00000000-0000-4000-d000-000000000042' where id = '00000000-0000-4000-c000-000000000041' returning 1) select count(*) from x$$, 'ERROR 23503'),
  ('the mix friends hear cannot be deleted', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.remove_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000041')$$, 'ERROR P0001'),
  ('an older mix can', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.remove_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051')$$, 'true'),
  ('asking twice does no harm', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.remove_version('00000000-0000-4000-c000-000000000041', '00000000-0000-4000-d000-000000000051')$$, 'false'),
  ('a mix cannot be deleted through another song', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.remove_version('00000000-0000-4000-c000-000000000042', '00000000-0000-4000-d000-000000000041')$$, 'false'),
  ('the listens of the deleted mix stay with the song', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) || ' listens, ' || count(version_id) || ' with a mix' from public.listen_sessions where song_id = '00000000-0000-4000-c000-000000000041'$$, '2 listens, 1 with a mix'),
  ('and still count for the friend who heard it', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select full_listens from public.song_totals where song_id = '00000000-0000-4000-c000-000000000041' and user_id = '00000000-0000-4000-a000-000000000003'$$, '1')
) as t (n, u, s, e);

-- The extra release, its songs and their files go again. Listens, totals and the completion go with them.
delete from public.songs where id::text like '00000000-0000-4000-c000-00000000004%';
delete from public.releases where id = '00000000-0000-4000-b000-000000000041';
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'media' and name like 'songs/00000000-0000-4000-c000-00000000004%';

-- ---------------------------------------------------------------------------
-- 3n. Extras and the rules that open them (step 4.1)
-- ---------------------------------------------------------------------------
-- One more release, out for everyone:
--   b000-...61  an EP of two tracks (songs 61 and 62)
-- and eleven extras, each with one file in its own folder:
--   e000-...60  on the hidden song of release 1, always open
--   e000-...61  on release 61, a note, always open
--   e000-...62  on song 61, opens after 2 full listens of song 61
--   e000-...63  on release 61, opens when release 61 is completed, secret until then
--   e000-...64  on release 61, opens tomorrow
--   e000-...65  on song 62, opens when all friends together have 3 full listens of song 61
--   e000-...66  on release 61, opened by hand only
--   e000-...67  on the draft (release 4), always open
--   e000-...68  on release 2 (friend one only), always open
--   e000-...69  on release 61, opens at 4 full listens of the release's songs by all friends, secret until then
--   e000-...70  on song 62, opens after 5 listens of a song that is then deleted
insert into public.releases (id, title, type, status, release_at, audience_mode) values
  ('00000000-0000-4000-b000-000000000061', 'Extras', 'ep', 'live', now() - interval '1 day', 'everyone');
insert into public.songs (id, title) values
  ('00000000-0000-4000-c000-000000000061', 'Song 61'),
  ('00000000-0000-4000-c000-000000000062', 'Song 62'),
  ('00000000-0000-4000-c000-000000000063', 'A song that goes');
insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'First',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000
from generate_series(61, 62) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text in ('00000000-0000-4000-c000-000000000061', '00000000-0000-4000-c000-000000000062');
insert into public.release_tracks (release_id, song_id, position) values
  ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-c000-000000000061', 1),
  ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-c000-000000000062', 2);

insert into public.extras (id, release_id, song_id, kind, title, body, media_path, position, show_when_locked, rule_type, rule_threshold, rule_song_id, rule_release_id, rule_unlock_at)
select ('00000000-0000-4000-e000-0000000000' || x.n)::uuid, x.release_id::uuid, x.song_id::uuid, x.kind::public.extra_kind, 'Extra ' || x.n, 'Words of ' || x.n,
  'extras/00000000-0000-4000-e000-0000000000' || x.n || '/file', x.n, x.shown, x.rule::public.extra_rule, x.threshold, x.rule_song::uuid, x.rule_release::uuid, x.unlock_at
from (values
  (60, null, '00000000-0000-4000-c000-000000000005', 'note', true, 'always', null, null, null, null::timestamptz),
  (61, '00000000-0000-4000-b000-000000000061', null, 'note', true, 'always', null, null, null, null),
  (62, null, '00000000-0000-4000-c000-000000000061', 'audio', true, 'song_listens', 2, '00000000-0000-4000-c000-000000000061', null, null),
  (63, '00000000-0000-4000-b000-000000000061', null, 'note', false, 'release_complete', null, null, '00000000-0000-4000-b000-000000000061', null),
  (64, '00000000-0000-4000-b000-000000000061', null, 'images', true, 'date', null, null, null, now() + interval '1 day'),
  (65, null, '00000000-0000-4000-c000-000000000062', 'audio', true, 'group_goal', 3, '00000000-0000-4000-c000-000000000061', null, null),
  (66, '00000000-0000-4000-b000-000000000061', null, 'video', true, 'manual', null, null, null, null),
  (67, '00000000-0000-4000-b000-000000000004', null, 'note', true, 'always', null, null, null, null),
  (68, '00000000-0000-4000-b000-000000000002', null, 'note', true, 'always', null, null, null, null),
  (69, '00000000-0000-4000-b000-000000000061', null, 'note', false, 'group_goal', 4, null, '00000000-0000-4000-b000-000000000061', null),
  (70, null, '00000000-0000-4000-c000-000000000062', 'audio', true, 'song_listens', 5, '00000000-0000-4000-c000-000000000063', null, null)
) as x (n, release_id, song_id, kind, shown, rule, threshold, rule_song, rule_release, unlock_at);
insert into storage.objects (bucket_id, name)
select 'media', 'extras/00000000-0000-4000-e000-0000000000' || n || '/file' from generate_series(60, 70) as n;

-- What release_extras says of release 61: each extra, open or locked, and how far along.
insert into q values
  ('extras', $$select count(*) from public.extras where id::text like '00000000-0000-4000-e000-%'$$),
  ('extras of 61', $$select coalesce(string_agg(right(id::text, 2) || ' ' || case when unlocked then 'open' else 'locked' end || coalesce(' ' || have || '/' || need, ''), ', ' order by id), 'none')
     from public.release_extras('00000000-0000-4000-b000-000000000061')$$);

-- Only the admin writes extras and opens them by hand.
select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, case when p.uid is null then 'ERROR 42501' else f.e end)
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('add an extra',
   $$with x as (insert into public.extras (release_id, kind, title) values ('00000000-0000-4000-b000-000000000061', 'note', 'Mine') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('change an extra',
   $$with x as (update public.extras set rule_type = 'always', title = 'Open now' where id::text like '00000000-0000-4000-e000-%' returning 1) select count(*) from x$$, '0'),
  ('delete an extra',
   $$with x as (delete from public.extras where id::text like '00000000-0000-4000-e000-%' returning 1) select count(*) from x$$, '0'),
  ('open an extra by hand',
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000066', null) returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('read what was opened by hand',
   $$select count(*) from public.manual_unlocks$$, '0')
) as f (n, s, e);

-- What the table itself refuses, even from the admin.
select pg_temp.check_as(n, '00000000-0000-4000-a000-000000000001', s, e)
from (values
  ('an extra cannot belong to a release and a song at once',
   $$with x as (insert into public.extras (release_id, song_id, kind) values ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-c000-000000000061', 'note') returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('nor to nothing',
   $$with x as (insert into public.extras (kind) values ('note') returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('its file must be in its own folder',
   $$with x as (update public.extras set media_path = 'extras/00000000-0000-4000-e000-000000000062/file' where id = '00000000-0000-4000-e000-000000000061' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('or anywhere else in the bucket',
   $$with x as (update public.extras set media_path = 'songs/00000000-0000-4000-c000-000000000061/00000000-0000-4000-d000-000000000061/audio.mp3' where id = '00000000-0000-4000-e000-000000000061' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a rule cannot ask for zero listens',
   $$with x as (update public.extras set rule_threshold = 0 where id = '00000000-0000-4000-e000-000000000062' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('nor look at a song and a release at once',
   $$with x as (update public.extras set rule_release_id = '00000000-0000-4000-b000-000000000061' where id = '00000000-0000-4000-e000-000000000062' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('a title has a longest length',
   $$with x as (update public.extras set title = repeat('x', 81) where id = '00000000-0000-4000-e000-000000000061' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('the admin reads every extra', (select sql from q where name = 'extras'), '11')
) as t (n, s, e);

-- Before anybody has listened.
select pg_temp.check_as(n, u, s, e)
from (values
  ('a friend reads only the extras that are open for them', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'extras'), '2'),
  ('which are the always-open ones of releases they can see', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select string_agg(right(id::text, 2), ',' order by id) from public.extras where id::text like '00000000-0000-4000-e000-%'$$, '61,68'),
  ('a friend outside an audience does not get that release''s extra', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select string_agg(right(id::text, 2), ',' order by id) from public.extras where id::text like '00000000-0000-4000-e000-%'$$, '61'),
  ('an account without a profile reads none', '00000000-0000-4000-a000-000000000004'::uuid, (select sql from q where name = 'extras'), '0'),
  ('a visitor is refused', null::uuid, (select sql from q where name = 'extras'), 'ERROR 42501'),
  ('the list for a friend: open ones, and locked ones that may be shown, with progress', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 locked 0/2, 64 locked, 65 locked 0/3, 66 locked, 70 locked 0/5'),
  ('a locked extra comes without its words and its file', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000061') where not unlocked and (body is not null or media_path is not null)$$, '0'),
  ('but with its title and its kind', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select title || ' ' || kind from public.release_extras('00000000-0000-4000-b000-000000000061') where id = '00000000-0000-4000-e000-000000000062'$$, 'Extra 62 audio'),
  ('an open one comes whole', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select body || ' ' || media_path from public.release_extras('00000000-0000-4000-b000-000000000061') where id = '00000000-0000-4000-e000-000000000061'$$,
   'Words of 61 extras/00000000-0000-4000-e000-000000000061/file'),
  ('a dated one says when it opens', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select (unlock_at = now() + interval '1 day')::text from public.release_extras('00000000-0000-4000-b000-000000000061') where id = '00000000-0000-4000-e000-000000000064'$$, 'true'),
  ('the list of a draft is empty for a friend', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000004')$$, '0'),
  ('so is the list of a release they are not in the audience of', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000002')$$, '0'),
  ('the friend who is in it gets it', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000002')$$, '1'),
  ('an extra on a hidden track is not listed', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000001')$$, '0'),
  ('an account without a profile gets no list', '00000000-0000-4000-a000-000000000004'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000061')$$, '0'),
  ('a visitor is refused the list', null::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000061')$$, 'ERROR 42501'),
  ('the admin gets every extra of the release, open', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) || ' ' || bool_and(unlocked) from public.release_extras('00000000-0000-4000-b000-000000000061')$$, '8 true')
) as t (n, u, s, e);

-- Files follow the same rules.
select pg_temp.file_as(who, uid, 'extras/00000000-0000-4000-e000-0000000000' || n || '/file', e)
from (values
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 61, '1'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 62, '0'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 63, '0'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 64, '0'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 66, '0'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 67, '0'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 68, '1'),
  ('friend one', '00000000-0000-4000-a000-000000000002'::uuid, 60, '0'),
  ('friend two', '00000000-0000-4000-a000-000000000003'::uuid, 68, '0'),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid, 61, '0'),
  ('visitor', null::uuid, 61, '0'),
  ('admin', '00000000-0000-4000-a000-000000000001'::uuid, 63, '1')
) as t (who, uid, n, e);

-- Song listens. Friend one hears song 61 once, then a second time.
select pg_temp.full_listen(81, 2, 61, 61, 50);
select pg_temp.check_as('one listen of two: still locked, and the row says 1 of 2', '00000000-0000-4000-a000-000000000002',
  (select sql from q where name = 'extras of 61'), '61 open, 62 locked 1/2, 64 locked, 65 locked 1/3, 66 locked, 70 locked 0/5');
select pg_temp.full_listen(82, 2, 61, 61, 40);
select pg_temp.check_as(n, u, s, e)
from (values
  ('two listens: the extra opens', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 open 2/2, 64 locked, 65 locked 2/3, 66 locked, 70 locked 0/5'),
  ('its row can be read', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select body from public.extras where id = '00000000-0000-4000-e000-000000000062'$$, 'Words of 62'),
  ('not by the friend who has not listened', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000062'$$, '0'),
  ('who sees their own count, not the other friend''s', '00000000-0000-4000-a000-000000000003'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 locked 0/2, 64 locked, 65 locked 2/3, 66 locked, 70 locked 0/5')
) as t (n, u, s, e);
select pg_temp.file_as(who, uid, 'extras/00000000-0000-4000-e000-000000000062/file', e)
from (values
  ('friend one, after two listens,', '00000000-0000-4000-a000-000000000002'::uuid, '1'),
  ('friend two, without them,', '00000000-0000-4000-a000-000000000003'::uuid, '0')
) as t (who, uid, e);

-- The group goal: 3 full listens of song 61 by all friends together. The
-- admin's own listen does not count; friend two's does.
select pg_temp.full_listen(83, 1, 61, 61, 35);
select pg_temp.check_as('the admin''s listen does not count toward a group goal', '00000000-0000-4000-a000-000000000002',
  (select sql from q where name = 'extras of 61'), '61 open, 62 open 2/2, 64 locked, 65 locked 2/3, 66 locked, 70 locked 0/5');
select pg_temp.full_listen(84, 3, 61, 61, 30);
select pg_temp.check_as(n, u, s, e)
from (values
  ('the third listen by a friend opens the group goal for the one who listened', '00000000-0000-4000-a000-000000000003'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 locked 1/2, 64 locked, 65 open 3/3, 66 locked, 70 locked 0/5'),
  ('and for the other friend too', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 open 2/2, 64 locked, 65 open 3/3, 66 locked, 70 locked 0/5'),
  ('nobody has completed the release yet', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.completions(61), 'none')
) as t (n, u, s, e);

-- Friend one hears the second track: the release is completed, and all
-- friends together now have 4 full listens of its songs.
select pg_temp.full_listen(85, 2, 62, 61, 20);
select pg_temp.check_as(n, u, s, e)
from (values
  ('completing the release opens its secret extra, and the fourth listen the secret group goal', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 open 2/2, 63 open 2/2, 64 locked, 65 open 3/3, 66 locked, 69 open 4/4, 70 locked 0/5'),
  ('the friend who has not completed it gets the group goal only', '00000000-0000-4000-a000-000000000003'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 locked 1/2, 64 locked, 65 open 3/3, 66 locked, 69 open 4/4, 70 locked 0/5')
) as t (n, u, s, e);
select pg_temp.file_as(who, uid, 'extras/00000000-0000-4000-e000-0000000000' || n || '/file', e)
from (values
  ('friend one, who completed the release,', '00000000-0000-4000-a000-000000000002'::uuid, 63, '1'),
  ('friend two, who did not,', '00000000-0000-4000-a000-000000000003'::uuid, 63, '0'),
  ('friend two, with the group goal reached,', '00000000-0000-4000-a000-000000000003'::uuid, 69, '1')
) as t (who, uid, n, e);

-- The date, and opening by hand.
select pg_temp.check_as(n, u, s, e)
from (values
  ('the admin moves a date into the past', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.extras set rule_unlock_at = now() - interval '1 minute' where id = '00000000-0000-4000-e000-000000000064' returning 1) select count(*) from x$$, '1'),
  ('and the dated extra is open', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000064'$$, '1'),
  ('the admin opens an extra by hand for one friend', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000066', '00000000-0000-4000-a000-000000000003') returning 1) select count(*) from x$$, '1'),
  ('that friend has it', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000066'$$, '1'),
  ('the other does not', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000066'$$, '0'),
  ('the same friend cannot be listed twice', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000066', '00000000-0000-4000-a000-000000000003') returning 1) select count(*) from x$$, 'ERROR 23505'),
  ('the admin opens it for everyone', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000066', null) returning 1) select count(*) from x$$, '1'),
  ('"everyone" cannot be listed twice either', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000066', null) returning 1) select count(*) from x$$, 'ERROR 23505'),
  ('now the other friend has it too', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000066'$$, '1'),
  ('friends still cannot read who got what by hand', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.manual_unlocks$$, '0'),
  ('the admin takes both back', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.manual_unlocks where extra_id = '00000000-0000-4000-e000-000000000066' returning 1) select count(*) from x$$, '2'),
  ('and it is locked again', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000066'$$, '0'),
  ('any extra can be opened by hand, whatever its rule', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000062', '00000000-0000-4000-a000-000000000003') returning 1) select count(*) from x$$, '1'),
  ('the friend with one listen of two has it', '00000000-0000-4000-a000-000000000003'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 open 1/2, 64 open, 65 open 3/3, 66 locked, 69 open 4/4, 70 locked 0/5'),
  ('opening by hand does not reach past the audience', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) values ('00000000-0000-4000-e000-000000000067', null), ('00000000-0000-4000-e000-000000000060', null) returning 1) select count(*) from x$$, '2'),
  ('an extra of a draft stays out of reach', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.extras where id in ('00000000-0000-4000-e000-000000000067', '00000000-0000-4000-e000-000000000060')$$, '0')
) as t (n, u, s, e);
select pg_temp.file_as('friend one, even after it was opened by hand,', '00000000-0000-4000-a000-000000000002', 'extras/00000000-0000-4000-e000-000000000067/file', '0');

-- A rule that loses its song, and an extra that is deleted.
delete from public.songs where id = '00000000-0000-4000-c000-000000000063';
select pg_temp.check_as(n, u, s, e)
from (values
  ('when the song a rule looks at is deleted, the extra stays', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select rule_type || ' ' || coalesce(rule_song_id::text, 'no song') from public.extras where id = '00000000-0000-4000-e000-000000000070'$$, 'song_listens no song'),
  ('and stays shut, with no progress to show', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 61'), '61 open, 62 open 2/2, 63 open 2/2, 64 open, 65 open 3/3, 66 locked, 69 open 4/4, 70 locked'),
  ('the admin deletes an extra', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.extras where id = '00000000-0000-4000-e000-000000000061' returning 1) select count(*) from x$$, '1'),
  ('and one that was opened by hand', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.extras where id = '00000000-0000-4000-e000-000000000062' returning 1) select count(*) from x$$, '1')
) as t (n, u, s, e);
select pg_temp.check_as('what was opened by hand goes with it', '00000000-0000-4000-a000-000000000001',
  $$select count(*) from public.manual_unlocks where extra_id = '00000000-0000-4000-e000-000000000062'$$, '0');
select pg_temp.file_as('friend one, once the extra is deleted,', '00000000-0000-4000-a000-000000000002', 'extras/00000000-0000-4000-e000-000000000061/file', '0');

-- The extra release, its songs, the extras and their files go again.
delete from public.extras where id::text like '00000000-0000-4000-e000-%';
delete from public.songs where id::text like '00000000-0000-4000-c000-00000000006%';
delete from public.releases where id = '00000000-0000-4000-b000-000000000061';
delete from q where name in ('extras', 'extras of 61');
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'media' and (name like 'extras/00000000-0000-4000-e000-00000000006%' or name like 'extras/00000000-0000-4000-e000-000000000070%');

-- ---------------------------------------------------------------------------
-- 3o. Hidden tracks (step 4.2)
-- ---------------------------------------------------------------------------
-- One more release, out for everyone:
--   b000-...71  an EP of three tracks (songs 71, 72 and 73)
-- The admin hides song 73. It has a loop video, and a note (extra e000-...71)
-- that is always open.
insert into public.releases (id, title, type, status, release_at, audience_mode) values
  ('00000000-0000-4000-b000-000000000071', 'Hidden tracks', 'ep', 'live', now() - interval '1 day', 'everyone');
insert into public.songs (id, title)
select ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Song ' || n from generate_series(71, 73) as n;
insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'First',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000
from generate_series(71, 73) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text like '00000000-0000-4000-c000-00000000007%';
insert into public.release_tracks (release_id, song_id, position)
select '00000000-0000-4000-b000-000000000071', ('00000000-0000-4000-c000-0000000000' || n)::uuid, n - 70 from generate_series(71, 73) as n;
insert into public.extras (id, song_id, kind, title, body, media_path) values
  ('00000000-0000-4000-e000-000000000071', '00000000-0000-4000-c000-000000000073', 'note', 'About 73', 'Words of 71', 'extras/00000000-0000-4000-e000-000000000071/file');
insert into storage.objects (bucket_id, name) values
  ('media', 'songs/00000000-0000-4000-c000-000000000073/00000000-0000-4000-d000-000000000073/audio.mp3'),
  ('media', 'songs/00000000-0000-4000-c000-000000000073/loop.mp4'),
  ('media', 'extras/00000000-0000-4000-e000-000000000071/file');

insert into q values
  ('tracks of 71', $$select coalesce(string_agg(right(song_id::text, 2), ',' order by position), 'none') from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000071'$$),
  ('hide 73', $$select (public.hide_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000073') is not null)::text$$),
  ('show 73', $$with x as (select public.show_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000073')) select count(*) from x$$),
  ('rule of 73', $$select count(*) from public.extras where song_id = '00000000-0000-4000-c000-000000000073' and kind = 'hidden_track'$$),
  ('extras of 71', $$select coalesce(string_agg(kind || ' ' || case when unlocked then 'open' else 'locked' end || coalesce(' ' || have || '/' || need, '') || ' of ' || coalesce(right(song_id::text, 2), 'unknown'), ', ' order by kind::text), 'none')
     from public.release_extras('00000000-0000-4000-b000-000000000071')$$),
  ('extras of 71 as a new friend', $$select coalesce(string_agg(kind || ' ' || case when unlocked then 'open' else 'locked' end || coalesce(' ' || have || '/' || need, '') || ' of ' || coalesce(right(song_id::text, 2), 'unknown'), ', ' order by kind::text), 'none')
     from public.release_extras('00000000-0000-4000-b000-000000000071', true)$$),
  ('progress of 71', $$select heard || ' of ' || tracks || ', done ' || (completed_at is not null) from public.release_progress('00000000-0000-4000-b000-000000000071')$$);

-- Only the admin hides a track or shows it again.
select pg_temp.check_as(p.who || ' cannot ' || f.n, p.uid, f.s, 'ERROR 42501')
from (values
  ('friend', '00000000-0000-4000-a000-000000000002'::uuid),
  ('account without profile', '00000000-0000-4000-a000-000000000004'::uuid),
  ('visitor', null::uuid)
) as p (who, uid),
(values
  ('hide a track', (select sql from q where name = 'hide 73')),
  ('show a hidden track', (select sql from q where name = 'show 73'))
) as f (n, s);

select pg_temp.check_as(n, u, s, e)
from (values
  ('before it is hidden a friend has all three tracks', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'tracks of 71'), '71,72,73'),
  ('a song that is not on the release cannot be hidden there', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.hide_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000001') is null$$, 'ERROR P0001'),
  ('the admin hides the third track', '00000000-0000-4000-a000-000000000001'::uuid, (select sql from q where name = 'hide 73'), 'true'),
  ('the track carries the flag', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select string_agg(right(song_id::text, 2) || ' ' || is_hidden, ', ' order by position) from public.release_tracks where release_id = '00000000-0000-4000-b000-000000000071'$$, '71 false, 72 false, 73 true'),
  ('its song got the rule that opens it: only by hand, and secret', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select rule_type || ' ' || show_when_locked from public.extras where song_id = '00000000-0000-4000-c000-000000000073' and kind = 'hidden_track'$$, 'manual false'),
  ('hiding it once more keeps the one rule', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select (public.hide_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000073') = (select id from public.extras where song_id = '00000000-0000-4000-c000-000000000073' and kind = 'hidden_track'))::text$$, 'true'),
  ('a song cannot have two such rules', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.extras (song_id, kind) values ('00000000-0000-4000-c000-000000000073', 'hidden_track') returning 1) select count(*) from x$$, 'ERROR 23505'),
  ('and a release cannot have one: it belongs to a song', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.extras (release_id, kind) values ('00000000-0000-4000-b000-000000000071', 'hidden_track') returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('the admin hides the second track too', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select (public.hide_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000072') is not null)::text$$, 'true'),
  ('but not the last one that is left for everyone', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select public.hide_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000071') is null$$, 'ERROR P0001'),
  ('the admin shows the second track again', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (select public.show_track('00000000-0000-4000-b000-000000000071', '00000000-0000-4000-c000-000000000072')) select count(*) from x$$, '1'),
  ('and its rule is gone with the hiding', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.extras where song_id = '00000000-0000-4000-c000-000000000072'$$, '0'),

  -- Hidden, with a rule nobody has passed.
  ('a friend no longer gets the hidden track', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'tracks of 71'), '71,72'),
  ('nor its song', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.songs where id = '00000000-0000-4000-c000-000000000073'$$, '0'),
  ('nor its mix', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.song_versions where song_id = '00000000-0000-4000-c000-000000000073'$$, '0'),
  ('nor the note that belongs to it', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000071'$$, '0'),
  ('and cannot report a listen of it', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(95, 73, 73, 71, 0), 'ERROR 42501'),
  ('a secret hidden track shows nothing at all', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'extras of 71'), 'none'),
  ('the admin still has every track', '00000000-0000-4000-a000-000000000001'::uuid, (select sql from q where name = 'tracks of 71'), '71,72,73'),

  -- The admin gives it a rule: one full listen of the first track, shown locked.
  ('the admin sets its rule', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.extras set rule_type = 'song_listens', rule_threshold = 1, rule_song_id = '00000000-0000-4000-c000-000000000071', show_when_locked = true, title = 'One more'
       where song_id = '00000000-0000-4000-c000-000000000073' and kind = 'hidden_track' returning 1) select count(*) from x$$, '1'),
  ('shown locked, it comes with its progress and without saying which song it is', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 71'), 'hidden_track locked 0/1 of unknown'),
  ('and with the title the admin gave the locked row', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select title || ' / ' || coalesce(body, 'no words') || ' / ' || coalesce(media_path, 'no file') from public.release_extras('00000000-0000-4000-b000-000000000071')$$, 'One more / no words / no file'),
  ('the track itself is still not theirs', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'tracks of 71'), '71,72'),
  ('the admin, as himself, gets everything open', '00000000-0000-4000-a000-000000000001'::uuid,
   (select sql from q where name = 'extras of 71'), 'hidden_track open 0/1 of 73, note open of 73'),
  ('and in his preview what a new friend gets', '00000000-0000-4000-a000-000000000001'::uuid,
   (select sql from q where name = 'extras of 71 as a new friend'), 'hidden_track locked 0/1 of unknown'),
  ('locked there too without words or file', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.release_extras('00000000-0000-4000-b000-000000000071', true) where body is not null or media_path is not null or song_id is not null$$, '0')
) as t (n, u, s, e);
select pg_temp.file_as(who, uid, f, '0')
from (values
  ('friend one, while the track is hidden,', '00000000-0000-4000-a000-000000000002'::uuid, 'songs/00000000-0000-4000-c000-000000000073/00000000-0000-4000-d000-000000000073/audio.mp3'),
  ('friend one, while the track is hidden,', '00000000-0000-4000-a000-000000000002'::uuid, 'songs/00000000-0000-4000-c000-000000000073/loop.mp4'),
  ('friend one, while the track is hidden,', '00000000-0000-4000-a000-000000000002'::uuid, 'extras/00000000-0000-4000-e000-000000000071/file')
) as t (who, uid, f);

-- Friend one hears the first track in full: the hidden track joins the
-- tracklist, for that friend only.
select pg_temp.full_listen(91, 2, 71, 71, 50);
select pg_temp.check_as(n, u, s, e)
from (values
  ('the rule passed: the hidden track joins the tracklist', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'tracks of 71'), '71,72,73'),
  ('with its song', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select title from public.songs where id = '00000000-0000-4000-c000-000000000073'$$, 'Song 73'),
  ('its mix', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select count(*) from public.song_versions where song_id = '00000000-0000-4000-c000-000000000073'$$, '1'),
  ('and what belongs to it', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 71'), 'hidden_track open 1/1 of 73, note open of 73'),
  ('a listen of it can be reported', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.listen(96, 73, 73, 71, 0), 'false / false'),
  ('asking for the preview changes nothing for a friend', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'extras of 71 as a new friend'), 'hidden_track open 1/1 of 73, note open of 73'),
  ('the friend who has not listened still has two tracks', '00000000-0000-4000-a000-000000000003'::uuid, (select sql from q where name = 'tracks of 71'), '71,72'),
  ('and the locked row', '00000000-0000-4000-a000-000000000003'::uuid, (select sql from q where name = 'extras of 71'), 'hidden_track locked 0/1 of unknown'),
  ('a hidden track does not count toward completing the release, open or not', '00000000-0000-4000-a000-000000000002'::uuid,
   (select sql from q where name = 'progress of 71'), '1 of 2, done false')
) as t (n, u, s, e);
select pg_temp.file_as(who, uid, f, e)
from (values
  ('friend one, with the track open,', '00000000-0000-4000-a000-000000000002'::uuid, 'songs/00000000-0000-4000-c000-000000000073/00000000-0000-4000-d000-000000000073/audio.mp3', '1'),
  ('friend one, with the track open,', '00000000-0000-4000-a000-000000000002'::uuid, 'songs/00000000-0000-4000-c000-000000000073/loop.mp4', '1'),
  ('friend one, with the track open,', '00000000-0000-4000-a000-000000000002'::uuid, 'extras/00000000-0000-4000-e000-000000000071/file', '1'),
  ('friend two, for whom it is still hidden,', '00000000-0000-4000-a000-000000000003'::uuid, 'songs/00000000-0000-4000-c000-000000000073/00000000-0000-4000-d000-000000000073/audio.mp3', '0')
) as t (who, uid, f, e);

select pg_temp.full_listen(92, 2, 72, 71, 40);
select pg_temp.check_as(n, u, s, e)
from (values
  ('the two tracks that are there for everyone complete the release', '00000000-0000-4000-a000-000000000002'::uuid, (select sql from q where name = 'progress of 71'), '2 of 2, done true'),
  ('the admin opens the hidden track by hand for everyone', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.manual_unlocks (extra_id, user_id) select id, null from public.extras where song_id = '00000000-0000-4000-c000-000000000073' and kind = 'hidden_track' returning 1) select count(*) from x$$, '1'),
  ('now the other friend has it too', '00000000-0000-4000-a000-000000000003'::uuid, (select sql from q where name = 'tracks of 71'), '71,72,73'),
  ('and so does a new friend, in the admin''s preview', '00000000-0000-4000-a000-000000000001'::uuid,
   (select sql from q where name = 'extras of 71 as a new friend'), 'hidden_track open 0/1 of 73, note open of 73'),
  ('the admin takes that back', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.manual_unlocks where extra_id in (select id from public.extras where kind = 'hidden_track' and song_id = '00000000-0000-4000-c000-000000000073') returning 1) select count(*) from x$$, '1'),
  ('and it is hidden from that friend again', '00000000-0000-4000-a000-000000000003'::uuid, (select sql from q where name = 'tracks of 71'), '71,72'),
  ('the admin shows the track to everyone', '00000000-0000-4000-a000-000000000001'::uuid, (select sql from q where name = 'show 73'), '1'),
  ('its rule is gone', '00000000-0000-4000-a000-000000000001'::uuid, (select sql from q where name = 'rule of 73'), '0'),
  ('the note of the song stays', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.extras where id = '00000000-0000-4000-e000-000000000071'$$, '1'),
  ('and every friend has the track', '00000000-0000-4000-a000-000000000003'::uuid, (select sql from q where name = 'tracks of 71'), '71,72,73')
) as t (n, u, s, e);

-- The extra release, its songs, their extras and files go again.
delete from public.extras where id = '00000000-0000-4000-e000-000000000071';
delete from public.songs where id::text like '00000000-0000-4000-c000-00000000007%';
delete from public.releases where id = '00000000-0000-4000-b000-000000000071';
delete from q where name in ('tracks of 71', 'hide 73', 'show 73', 'rule of 73', 'extras of 71', 'extras of 71 as a new friend', 'progress of 71');
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'media' and (name like 'songs/00000000-0000-4000-c000-00000000007%' or name like 'extras/00000000-0000-4000-e000-000000000071%');

-- ---------------------------------------------------------------------------
-- 3p. Ticket stubs and the shelf (step 4.3)
-- ---------------------------------------------------------------------------
-- Two more singles that are out:
--   b000-...81  for everyone (song 81)
--   b000-...82  for friend one only (song 82)
-- Friend one completes both, friend two the first.
insert into public.releases (id, title, type, status, release_at, audience_mode) values
  ('00000000-0000-4000-b000-000000000081', 'Stub for all', 'single', 'live', now() - interval '1 day', 'everyone'),
  ('00000000-0000-4000-b000-000000000082', 'Stub for one', 'single', 'live', now() - interval '1 day', 'selected');
insert into public.release_audience (release_id, user_id) values
  ('00000000-0000-4000-b000-000000000082', '00000000-0000-4000-a000-000000000002');
insert into public.songs (id, title)
select ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Song ' || n from generate_series(81, 82) as n;
insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'First',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000
from generate_series(81, 82) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text like '00000000-0000-4000-c000-00000000008%';
insert into public.release_tracks (release_id, song_id, position)
select ('00000000-0000-4000-b000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 1 from generate_series(81, 82) as n;

-- The stubs of a person among these two releases: release, number, of how many.
create function pg_temp.shelf(p_person integer)
returns text
language sql
as $f$
  select format(
    $q$select coalesce(string_agg(right(release_id::text, 2) || ' #' || listener_number || ' of ' || listeners, ', ' order by release_id), 'none')
       from public.stub_shelf(%L) where release_id::text like '00000000-0000-4000-b000-00000000008%%'$q$,
    '00000000-0000-4000-a000-' || lpad(p_person::text, 12, '0')
  );
$f$;

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('nobody has a stub of a release they have not completed', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(2), 'none')
) as c (n, uid, s, expected);

select pg_temp.full_listen(101, 2, 81, 81, 50);
select pg_temp.full_listen(102, 2, 82, 82, 40);
select pg_temp.full_listen(103, 3, 81, 81, 30);

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('friend one has a stub for each release they completed, with their number and how many friends it is out for', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(2), '81 #1 of 2, 82 #1 of 1'),
  ('friend two was the second listener of the first', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.shelf(3), '81 #2 of 2'),
  ('friend one sees the shelf of friend two', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(3), '81 #2 of 2'),
  ('friend two sees of friend one''s shelf only the release that is out for them too', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.shelf(2), '81 #1 of 2'),
  ('the admin sees a whole shelf', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.shelf(2), '81 #1 of 2, 82 #1 of 1'),
  ('the admin has no stubs: the numbers are the friends''', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.shelf(1), 'none'),
  ('a person who does not exist has an empty shelf', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(99), 'none'),
  ('an account without a profile is refused a shelf', '00000000-0000-4000-a000-000000000004'::uuid, pg_temp.shelf(2), 'ERROR 42501'),
  ('a visitor is refused a shelf', null::uuid, pg_temp.shelf(2), 'ERROR 42501')
) as c (n, uid, s, expected);

-- The first single is taken back from friend two: it is out for friend one only.
update public.releases set audience_mode = 'selected' where id = '00000000-0000-4000-b000-000000000081';
insert into public.release_audience (release_id, user_id) values
  ('00000000-0000-4000-b000-000000000081', '00000000-0000-4000-a000-000000000002');

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('a release that is no longer out for a friend leaves their own shelf', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.shelf(3), 'none'),
  ('and they see nothing of it on a friend''s shelf', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.shelf(2), 'none'),
  ('the count never drops under the numbers already handed out', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(2), '81 #1 of 2, 82 #1 of 1'),
  ('the admin still sees the stub of the friend it was taken from', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.shelf(3), '81 #2 of 2')
) as c (n, uid, s, expected);

-- A release that goes back to being a draft takes its stubs off the shelves of friends.
update public.releases set status = 'draft' where id = '00000000-0000-4000-b000-000000000082';

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('a release that is taken back leaves the shelf', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.shelf(2), '81 #1 of 2'),
  ('the admin still has it on the friend''s shelf', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.shelf(2), '81 #1 of 2, 82 #1 of 1')
) as c (n, uid, s, expected);


-- ---------------------------------------------------------------------------
-- 3q. Badges (step 4.4)
-- ---------------------------------------------------------------------------
-- Three more releases, out for everyone:
--   b000-...91  an EP of three tracks (songs 91, 92, 93), out for two hours
--   b000-...92  an EP of two tracks (songs 94, 95), out for three days
--   b000-...93  a single (song 96), out for three days
-- The Day One window is a day.
update public.settings set day_one_hours = 24 where id = 1;
insert into public.releases (id, title, type, status, release_at, audience_mode) values
  ('00000000-0000-4000-b000-000000000091', 'Badges new', 'ep', 'live', now() - interval '2 hours', 'everyone'),
  ('00000000-0000-4000-b000-000000000092', 'Badges old', 'ep', 'live', now() - interval '3 days', 'everyone'),
  ('00000000-0000-4000-b000-000000000093', 'Badges single', 'single', 'live', now() - interval '3 days', 'everyone');
insert into public.songs (id, title)
select ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'Song ' || n from generate_series(91, 96) as n;
insert into public.song_versions (id, song_id, label, audio_path, duration_ms)
select ('00000000-0000-4000-d000-0000000000' || n)::uuid, ('00000000-0000-4000-c000-0000000000' || n)::uuid, 'First',
  'songs/00000000-0000-4000-c000-0000000000' || n || '/00000000-0000-4000-d000-0000000000' || n || '/audio.mp3', 180000
from generate_series(91, 96) as n;
update public.songs set current_version_id = replace(id::text, '-c000-', '-d000-')::uuid where id::text like '00000000-0000-4000-c000-00000000009%';
insert into public.release_tracks (release_id, song_id, position) values
  ('00000000-0000-4000-b000-000000000091', '00000000-0000-4000-c000-000000000091', 1),
  ('00000000-0000-4000-b000-000000000091', '00000000-0000-4000-c000-000000000092', 2),
  ('00000000-0000-4000-b000-000000000091', '00000000-0000-4000-c000-000000000093', 3),
  ('00000000-0000-4000-b000-000000000092', '00000000-0000-4000-c000-000000000094', 1),
  ('00000000-0000-4000-b000-000000000092', '00000000-0000-4000-c000-000000000095', 2),
  ('00000000-0000-4000-b000-000000000093', '00000000-0000-4000-c000-000000000096', 1);

-- The badges of a person among these three releases: which badge, for which release.
create function pg_temp.medals(p_person integer)
returns text
language sql
as $f$
  select format(
    $q$select coalesce(string_agg(b.key || ' ' || right(u.release_id::text, 2), ', ' order by b.key, u.release_id), 'none')
       from public.user_badges u join public.badges b on b.id = u.badge_id
       where u.user_id = %L and u.release_id::text like '00000000-0000-4000-b000-00000000009%%'$q$,
    '00000000-0000-4000-a000-' || lpad(p_person::text, 12, '0')
  );
$f$;

-- A song that was skipped a few seconds in.
create function pg_temp.skipped_listen(p_session integer, p_person integer, p_song integer, p_release integer, p_minutes_ago integer)
returns void
language sql
as $f$
  insert into public.listen_sessions (id, user_id, song_id, version_id, release_id, started_at, heard_ms, buckets, exit_ms, end_reason, is_play, is_full)
  values (
    ('00000000-0000-4000-f000-' || lpad(p_session::text, 12, '0'))::uuid,
    ('00000000-0000-4000-a000-' || lpad(p_person::text, 12, '0'))::uuid,
    ('00000000-0000-4000-c000-' || lpad(p_song::text, 12, '0'))::uuid,
    ('00000000-0000-4000-d000-' || lpad(p_song::text, 12, '0'))::uuid,
    ('00000000-0000-4000-b000-' || lpad(p_release::text, 12, '0'))::uuid,
    now() - p_minutes_ago * interval '1 minute', 4000, array_fill(0::smallint, array[100]), 4000, 'skipped', false, false
  );
$f$;

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('there are three automatic badges, which every member reads', '00000000-0000-4000-a000-000000000002'::uuid,
   $$select string_agg(key, ',' order by key) from public.badges where not is_custom$$, 'day_one,first_listener,front_to_back'),
  ('an account without a profile reads no badges', '00000000-0000-4000-a000-000000000004'::uuid, $$select count(*) from public.badges$$, '0'),
  ('a visitor is refused the badges', null::uuid, $$select count(*) from public.badges$$, 'ERROR 42501'),
  ('a visitor is refused the awards', null::uuid, $$select count(*) from public.user_badges$$, 'ERROR 42501'),
  ('nobody has a badge before finishing', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.medals(2), 'none')
) as c (n, uid, s, expected);

-- Friend one hears the new EP from front to back, two hours after it came out.
select pg_temp.full_listen(111, 2, 91, 91, 50);
select pg_temp.full_listen(112, 2, 92, 91, 45);
select pg_temp.check_as('no badge before the release is completed', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.medals(2), 'none');
select pg_temp.full_listen(113, 2, 93, 91, 40);

-- Friend two hears it out of order, then with a skip in the middle, then properly.
select pg_temp.full_listen(114, 3, 93, 91, 39);
select pg_temp.full_listen(115, 3, 91, 91, 38);
select pg_temp.full_listen(116, 3, 92, 91, 37);
select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('the first to finish, in order, within the window gets all three', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.medals(2), 'day_one 91, first_listener 91, front_to_back 91'),
  ('the second, out of order, gets Day One only', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(3), 'day_one 91')
) as c (n, uid, s, expected);

select pg_temp.full_listen(117, 3, 91, 91, 30);
select pg_temp.skipped_listen(118, 3, 92, 91, 29);
select pg_temp.full_listen(119, 3, 92, 91, 28);
select pg_temp.full_listen(120, 3, 93, 91, 27);
select pg_temp.check_as('a pass in order with a skip in it is not front to back', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(3), 'day_one 91');
select pg_temp.full_listen(121, 3, 91, 91, 20);
select pg_temp.full_listen(122, 3, 92, 91, 19);
select pg_temp.check_as('nor is a pass that is not finished', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(3), 'day_one 91');
select pg_temp.full_listen(123, 3, 93, 91, 18);
select pg_temp.check_as('a later clean pass earns Front to Back', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(3), 'day_one 91, front_to_back 91');

-- The old EP: no Day One any more. Friend two takes two days over it.
select pg_temp.full_listen(124, 2, 94, 92, 15);
select pg_temp.full_listen(125, 2, 95, 92, 14);
select pg_temp.full_listen(126, 3, 94, 92, 2880);
select pg_temp.full_listen(127, 3, 95, 92, 13);
-- The single.
select pg_temp.full_listen(128, 2, 96, 93, 12);
-- The admin listens too.
select pg_temp.full_listen(129, 1, 94, 92, 11);
select pg_temp.full_listen(130, 1, 95, 92, 10);

select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('after the window there is no Day One; a single is never front to back', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.medals(2),
   'day_one 91, first_listener 91, first_listener 92, first_listener 93, front_to_back 91, front_to_back 92'),
  ('a pass that took more than a day is not front to back', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(3), 'day_one 91, front_to_back 91'),
  ('the admin earns no badges', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.medals(1), 'none'),
  ('friends see each other''s badges', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(2),
   'day_one 91, first_listener 91, first_listener 92, first_listener 93, front_to_back 91, front_to_back 92'),
  ('the admin sees them', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.medals(3), 'day_one 91, front_to_back 91'),
  ('an account without a profile sees none', '00000000-0000-4000-a000-000000000004'::uuid, pg_temp.medals(2), 'none')
) as c (n, uid, s, expected);

-- What nobody may write from the app, and what only the admin may.
select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('a friend cannot make a badge', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.badges (name, icon) values ('Mine', '⭐') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('a friend cannot change a badge', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.badges set name = 'Mine' returning 1) select count(*) from x$$, '0'),
  ('a friend cannot delete a badge', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (delete from public.badges returning 1) select count(*) from x$$, '0'),
  ('a friend cannot give themselves a badge', '00000000-0000-4000-a000-000000000003'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id, release_id) select '00000000-0000-4000-a000-000000000003', id, '00000000-0000-4000-b000-000000000091' from public.badges where key = 'first_listener' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('a friend cannot take a badge away', '00000000-0000-4000-a000-000000000003'::uuid,
   $$with x as (delete from public.user_badges returning 1) select count(*) from x$$, '0'),
  ('a friend cannot change an award', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (update public.user_badges set awarded_at = now() returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin cannot change an automatic badge', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.badges set name = 'Mine' where not is_custom returning 1) select count(*) from x$$, '0'),
  ('the admin cannot delete an automatic badge', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.badges where not is_custom returning 1) select count(*) from x$$, '0'),
  ('the admin cannot hand out an automatic badge', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) select '00000000-0000-4000-a000-000000000003', id from public.badges where key = 'first_listener' returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin cannot take an automatic badge back', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.user_badges u using public.badges b where b.id = u.badge_id and not b.is_custom returning 1) select count(*) from x$$, '0'),
  ('the admin makes a custom badge', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.badges (id, name, description, icon) values ('00000000-0000-4000-9000-000000000001', 'Roadie', 'Carried the amp.', '🎸') returning 1) select count(*) from x$$, '1'),
  ('and changes it', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.badges set name = 'Head roadie' where id = '00000000-0000-4000-9000-000000000001' returning 1) select count(*) from x$$, '1'),
  ('a badge needs a name', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (update public.badges set name = '  ' where id = '00000000-0000-4000-9000-000000000001' returning 1) select count(*) from x$$, 'ERROR 23514'),
  ('the admin gives it to a friend', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) values ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001') returning 1) select count(*) from x$$, '1'),
  ('but not twice', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) values ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001') returning 1) select count(*) from x$$, 'ERROR 23505'),
  ('not to himself', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) values ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-9000-000000000001') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('and not for a release', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id, release_id) values ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-9000-000000000001', '00000000-0000-4000-b000-000000000091') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the other friend sees the custom badge on the friend who has it', '00000000-0000-4000-a000-000000000003'::uuid,
   $$select count(*) from public.user_badges where badge_id = '00000000-0000-4000-9000-000000000001' and user_id = '00000000-0000-4000-a000-000000000002'$$, '1'),
  ('the friend who has it cannot hand it on', '00000000-0000-4000-a000-000000000002'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) values ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-9000-000000000001') returning 1) select count(*) from x$$, 'ERROR 42501'),
  ('the admin takes it back', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.user_badges where badge_id = '00000000-0000-4000-9000-000000000001' returning 1) select count(*) from x$$, '1'),
  ('and gives it again', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (insert into public.user_badges (user_id, badge_id) values ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001') returning 1) select count(*) from x$$, '1'),
  ('deleting a custom badge takes it off everyone', '00000000-0000-4000-a000-000000000001'::uuid,
   $$with x as (delete from public.badges where id = '00000000-0000-4000-9000-000000000001' returning 1) select (select count(*) from x) || ' badge, ' || (select count(*) from public.user_badges where badge_id = '00000000-0000-4000-9000-000000000001') || ' awards seen before'$$, '1 badge, 1 awards seen before'),
  ('and afterwards nobody has it', '00000000-0000-4000-a000-000000000001'::uuid,
   $$select count(*) from public.user_badges where badge_id = '00000000-0000-4000-9000-000000000001'$$, '0')
) as c (n, uid, s, expected);

-- A release that is out for one friend only keeps its badges from the other.
update public.releases set audience_mode = 'selected' where id = '00000000-0000-4000-b000-000000000092';
insert into public.release_audience (release_id, user_id) values
  ('00000000-0000-4000-b000-000000000092', '00000000-0000-4000-a000-000000000002');
select pg_temp.check_as(c.n, c.uid, c.s, c.expected)
from (values
  ('a badge earned for a release is hidden from a friend the release is not out for', '00000000-0000-4000-a000-000000000003'::uuid, pg_temp.medals(2),
   'day_one 91, first_listener 91, first_listener 93, front_to_back 91'),
  ('the friend it is out for still has them all', '00000000-0000-4000-a000-000000000002'::uuid, pg_temp.medals(2),
   'day_one 91, first_listener 91, first_listener 92, first_listener 93, front_to_back 91, front_to_back 92')
) as c (n, uid, s, expected);

-- The three releases and their songs go again (their badges go with them).
delete from public.songs where id::text like '00000000-0000-4000-c000-00000000009%';
delete from public.releases where id::text like '00000000-0000-4000-b000-00000000009%';
select pg_temp.check_as('the badges of a deleted release are gone', '00000000-0000-4000-a000-000000000001'::uuid, pg_temp.medals(2), 'none');


-- ---------------------------------------------------------------------------
-- 4. Changes over time (made as the database owner, then seen by friend two)
-- ---------------------------------------------------------------------------

-- Release 1 starts showing older versions.
update public.releases set show_versions = true where id = '00000000-0000-4000-b000-000000000001';
select pg_temp.count_as('after "show older versions": friend two', '00000000-0000-4000-a000-000000000003', 'versions', '2');
select pg_temp.file_as('after "show older versions": friend two', '00000000-0000-4000-a000-000000000003',
  'songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000011/audio.mp3', '1');

-- The deluxe track's own drop time passes.
update public.release_tracks set available_at = now() - interval '1 minute'
where song_id = '00000000-0000-4000-c000-000000000006';
select pg_temp.count_as('after the deluxe drop: friend two', '00000000-0000-4000-a000-000000000003', 'songs', '2');

-- The hidden track stops being hidden.
update public.release_tracks set is_hidden = false where song_id = '00000000-0000-4000-c000-000000000005';
select pg_temp.count_as('after un-hiding: friend two', '00000000-0000-4000-a000-000000000003', 'songs', '3');

-- The scheduled release reaches its drop time. Its status is not touched.
update public.releases set release_at = now() - interval '1 minute' where id = '00000000-0000-4000-b000-000000000003';
select pg_temp.count_as('after the scheduled drop: friend two', '00000000-0000-4000-a000-000000000003', w, e)
from (values ('releases', '2'), ('songs', '4'), ('credits', '4')) as t (w, e);
select pg_temp.file_as('after the scheduled drop: friend two', '00000000-0000-4000-a000-000000000003',
  'songs/00000000-0000-4000-c000-000000000003/00000000-0000-4000-d000-000000000003/audio.mp3', '1');

-- A release marked live but with a drop time in the future stays locked.
update public.releases set release_at = now() + interval '1 day' where id = '00000000-0000-4000-b000-000000000001';
select pg_temp.count_as('live status but future drop time: friend two', '00000000-0000-4000-a000-000000000003', w, e)
from (values ('releases', '1'), ('songs', '1')) as t (w, e);
select pg_temp.file_as('live status but future drop time: friend two', '00000000-0000-4000-a000-000000000003',
  'songs/00000000-0000-4000-c000-000000000001/00000000-0000-4000-d000-000000000001/audio.mp3', '0');

-- Un-publishing hides a release again, blurred cover included.
update public.releases set status = 'draft' where id = '00000000-0000-4000-b000-000000000003';
select pg_temp.count_as('after un-publishing: friend two', '00000000-0000-4000-a000-000000000003', w, e)
from (values ('releases', '0'), ('songs', '0'), ('versions', '0'), ('tracks', '0'), ('credits', '0'), ('files', '0')) as t (w, e);

-- Deleting a song's current version empties the pointer and keeps the song.
delete from public.song_versions where id = '00000000-0000-4000-d000-000000000002';
insert into check_results (name, expected, actual)
select 'deleting the current version keeps the song', 'true',
  (select (current_version_id is null)::text from public.songs where id = '00000000-0000-4000-c000-000000000002');

-- Removing a friend's profile removes their access.
delete from public.profiles where id = '00000000-0000-4000-a000-000000000003';
select pg_temp.count_as('after removal: friend two', '00000000-0000-4000-a000-000000000003', 'profiles', '0');

-- The stored emoji survived the trip into the database.
insert into check_results (name, expected, actual)
select 'default reaction emoji are stored correctly', '128293,128557,129327,10084,128514,128128',
  (select string_agg(ascii(e)::text, ',' order by ord) from public.settings, unnest(reaction_emoji) with ordinality as u (e, ord));

-- ---------------------------------------------------------------------------
-- Result
-- ---------------------------------------------------------------------------

select
  count(*) filter (where expected = actual) as passed,
  count(*) as total,
  coalesce(
    jsonb_agg(jsonb_build_object('check', name, 'expected', expected, 'got', actual) order by ord)
      filter (where expected is distinct from actual),
    '[]'::jsonb
  ) as failed
from check_results;

rollback;
