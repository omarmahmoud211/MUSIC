-- Step 5.5: notes to the artist. A friend writes a private note about a
-- song; only the admin reads it, in his inbox. Notes are one-way.

create table public.artist_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint artist_notes_body_length check (char_length(btrim(body)) between 1 and 1000)
);

create index artist_notes_newest on public.artist_notes (created_at desc);

alter table public.artist_notes enable row level security;
revoke all on public.artist_notes from anon, authenticated;
grant select, delete on public.artist_notes to authenticated;
grant insert (song_id, body) on public.artist_notes to authenticated;
grant update (read_at) on public.artist_notes to authenticated;

-- How many notes the person asking has written in the last day.
create function private.notes_today()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.artist_notes n where n.user_id = auth.uid() and n.created_at > now() - interval '1 day';
$$;

revoke execute on function private.notes_today() from public, anon;
grant execute on function private.notes_today() to authenticated;

create policy "artist notes: only the admin reads"
on public.artist_notes for select to authenticated
using ((select private.is_admin()));

-- A friend writes about a song they can open, as themselves, at most 30 a day.
create policy "artist notes: friends write their own"
on public.artist_notes for insert to authenticated
with check (
  (select private.is_member())
  and user_id = (select auth.uid())
  and read_at is null
  and private.song_available(song_id)
  and private.notes_today() < 30
);

create policy "artist notes: the admin marks read"
on public.artist_notes for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy "artist notes: the admin deletes"
on public.artist_notes for delete to authenticated
using ((select private.is_admin()));
