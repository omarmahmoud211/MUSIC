-- Step 5.1: reactions on the waveform.
--
-- A reaction is one emoji a person left at one moment of a song. Everybody
-- who can open the song sees all reactions on it, with who left them.
-- A reaction is left through react(), which keeps to the emoji set and to
-- the limit per friend, per song, both from the settings row.

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  t_ms integer not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  constraint reactions_t_ms_range check (t_ms >= 0),
  constraint reactions_emoji_length check (char_length(emoji) between 1 and 16)
);

create index reactions_song on public.reactions (song_id, t_ms);
create index reactions_user_song on public.reactions (user_id, song_id);

alter table public.reactions enable row level security;

revoke all on public.reactions from anon, authenticated;
grant select, delete on public.reactions to authenticated;

-- Reactions are read by every member who can open the song.
create policy "reactions: members read those of songs they can open"
on public.reactions for select to authenticated
using ((select private.is_member()) and private.song_available(song_id));

-- A person takes back their own; the admin can remove any.
create policy "reactions: own or admin deletes"
on public.reactions for delete to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin()));

-- Leaves a reaction at a moment of a song, and gives it back.
create function public.react(p_song_id uuid, p_t_ms integer, p_emoji text)
returns public.reactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_limit integer;
  v_set text[];
  v_length integer;
  v_row public.reactions;
begin
  if not private.is_member() then
    raise exception 'Only members can react' using errcode = '42501';
  end if;
  if not private.song_available(p_song_id) then
    raise exception 'This song is not available' using errcode = '42501';
  end if;
  select g.reactions_per_song, g.reaction_emoji into v_limit, v_set from public.settings g where g.id = 1;
  if p_emoji is null or not (p_emoji = any (v_set)) then
    raise exception 'That emoji is not one of the reactions' using errcode = '22023';
  end if;
  if p_t_ms is null or p_t_ms < 0 then
    raise exception 'A reaction needs a moment of the song' using errcode = '22023';
  end if;
  -- Never past the end of the song (its longest mix).
  select max(v.duration_ms) into v_length from public.song_versions v where v.song_id = p_song_id;
  if v_length is not null and p_t_ms > v_length then
    p_t_ms := v_length;
  end if;
  -- One person reacting from two phones at once still keeps to the limit.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || p_song_id::text, 51));
  if (select count(*) from public.reactions r where r.user_id = v_user and r.song_id = p_song_id) >= v_limit then
    raise exception 'You have left all your reactions on this song' using errcode = 'P0001';
  end if;
  insert into public.reactions (user_id, song_id, t_ms, emoji)
  values (v_user, p_song_id, p_t_ms, p_emoji)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.react(uuid, integer, text) from public, anon;
grant execute on function public.react(uuid, integer, text) to authenticated;
