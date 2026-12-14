-- Step 3.3: the release tour and end credits.
--
-- The first time a friend opens a new release, the app plays its tour: a few
-- cards that reveal the cover, show the artist's note, list the tracks and
-- end on "Start listening". This table remembers who has seen which tour, so
-- it plays by itself only once per friend, on whichever device they open it.
--
-- The app never writes the table itself. It calls see_tour, which writes the
-- caller's own row with the server's clock, and only for a release the caller
-- can really open.
--
-- The end credits need nothing new here: they roll when the app learns of a
-- completion (release_completions, step 2.5) and read the credits a friend
-- may already read.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------
create table public.tour_views (
  user_id uuid not null references public.profiles (id) on delete cascade,
  release_id uuid not null references public.releases (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, release_id)
);

-- ---------------------------------------------------------------------------
-- 2. "I have seen this tour"
-- ---------------------------------------------------------------------------
-- Answers with the moment the caller first saw the tour of this release.
-- Calling it again changes nothing and gives the same moment.
create function public.see_tour(p_release_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_seen timestamptz;
begin
  if not private.is_member() then
    raise exception 'Only members can do this' using errcode = '42501';
  end if;
  if not (private.is_admin() or (private.can_see_release(p_release_id) and private.is_live(p_release_id))) then
    raise exception 'You cannot open this release' using errcode = '42501';
  end if;
  if not exists (select 1 from public.releases r where r.id = p_release_id) then
    raise exception 'This release does not exist' using errcode = '42501';
  end if;

  insert into public.tour_views (user_id, release_id)
  values (v_user_id, p_release_id)
  on conflict (user_id, release_id) do nothing;

  select t.seen_at into v_seen
  from public.tour_views t
  where t.user_id = v_user_id and t.release_id = p_release_id;
  return v_seen;
end;
$$;
revoke execute on function public.see_tour(uuid) from public, anon;
grant execute on function public.see_tour(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Access rules
-- ---------------------------------------------------------------------------
-- A friend reads only their own rows (whether a tour was seen is nobody
-- else's business). The admin reads all of them. Nobody writes from the app.
alter table public.tour_views enable row level security;

revoke all on table public.tour_views from anon, authenticated, service_role;
grant select on table public.tour_views to authenticated;
grant select, insert, update, delete on table public.tour_views to service_role;

create policy "tour_views: read your own (admin: all)"
on public.tour_views for select to authenticated
using ((select private.is_admin()) or user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. The artist's note
-- ---------------------------------------------------------------------------
-- The note on the tour's second card is a few sentences, not a letter.
alter table public.releases
  add constraint releases_note_short check (note_text is null or char_length(note_text) <= 600);
