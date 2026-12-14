-- Step 5.2: the activity feed and the listening-now strip.
--
-- The feed says what happened among the friends: a release dropped, a friend
-- finished a release or earned a badge, the crew reached a goal. It never
-- says anything about plays, skips or counts. Its rows are written by the
-- database only. A row about a release is shown only to people that release
-- is out for.

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  -- Who it is about; null for something the whole crew did.
  user_id uuid references public.profiles (id) on delete cascade,
  type text not null,
  release_id uuid references public.releases (id) on delete cascade,
  song_id uuid references public.songs (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint activity_type_known check (type in ('release_completed', 'badge_earned', 'release_ranked', 'goal_reached'))
);

create index activity_newest on public.activity (created_at desc);
-- A goal is announced once.
create unique index activity_goal_once on public.activity ((data ->> 'extra_id')) where type = 'goal_reached';

alter table public.activity enable row level security;
revoke all on public.activity from anon, authenticated;
grant select on public.activity to authenticated;

create policy "activity: members read what is theirs to know"
on public.activity for select to authenticated
using (
  (select private.is_member())
  and (release_id is null or (private.can_see_release(release_id) and private.is_live(release_id)))
);

-- A friend finished a release.
create function private.note_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activity (user_id, type, release_id, created_at)
  values (new.user_id, 'release_completed', new.release_id, new.completed_at);
  return new;
end;
$$;

create trigger activity_after_completion
after insert on public.release_completions
for each row execute function private.note_completion();

-- A friend earned, or was given, a badge.
create function private.note_badge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activity (user_id, type, release_id, data, created_at)
  values (new.user_id, 'badge_earned', new.release_id, jsonb_build_object('badge_id', new.badge_id), new.awarded_at);
  return new;
end;
$$;

create trigger activity_after_badge
after insert on public.user_badges
for each row execute function private.note_badge();

-- A badge that is taken back or deleted takes its line with it.
create function private.forget_badge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.activity a
  where a.type = 'badge_earned'
    and a.user_id = old.user_id
    and a.data ->> 'badge_id' = old.badge_id::text
    and a.release_id is not distinct from old.release_id;
  return old;
end;
$$;

create trigger activity_after_badge_gone
after delete on public.user_badges
for each row execute function private.forget_badge();

-- The crew reached a goal: looked at after every full listen.
create function private.note_goals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
begin
  if tg_op = 'UPDATE' and new.full_listens is not distinct from old.full_listens then
    return new;
  end if;
  for e in
    select x.id, x.title, coalesce(x.release_id, x.rule_release_id, (select t.release_id from public.release_tracks t where t.song_id = coalesce(x.song_id, x.rule_song_id) order by t.release_id limit 1)) as about
    from public.extras x
    where x.rule_type = 'group_goal'
      and x.rule_threshold is not null
      and num_nonnulls(x.rule_song_id, x.rule_release_id) = 1
      and (x.rule_song_id = new.song_id or x.rule_release_id in (select t.release_id from public.release_tracks t where t.song_id = new.song_id))
      and private.group_listens(x.rule_song_id, x.rule_release_id) >= x.rule_threshold
  loop
    insert into public.activity (type, release_id, data)
    values ('goal_reached', e.about, jsonb_build_object('extra_id', e.id, 'title', e.title))
    on conflict do nothing;
  end loop;
  return new;
end;
$$;

create trigger activity_after_full_listen
after insert or update on public.song_totals
for each row execute function private.note_goals();

-- What happened before this step.
insert into public.activity (user_id, type, release_id, created_at)
select c.user_id, 'release_completed', c.release_id, c.completed_at from public.release_completions c;
insert into public.activity (user_id, type, release_id, data, created_at)
select b.user_id, 'badge_earned', b.release_id, jsonb_build_object('badge_id', b.badge_id), b.awarded_at from public.user_badges b;

-- The feed: the activity rows the person may know of, and the releases that
-- have dropped for them (a drop has no row: a scheduled release goes live by
-- the clock alone). The newest first.
create function public.activity_feed(p_limit integer default 40)
returns table (id uuid, type text, user_id uuid, release_id uuid, data jsonb, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Only members can read the feed' using errcode = '42501';
  end if;
  return query
  select f.id, f.type, f.user_id, f.release_id, f.data, f.created_at
  from (
    select a.id, a.type, a.user_id, a.release_id, a.data, a.created_at
    from public.activity a
    where a.release_id is null or (private.can_see_release(a.release_id) and private.is_live(a.release_id))
    union all
    select r.id, 'release_dropped', null::uuid, r.id, '{}'::jsonb, r.release_at
    from public.releases r
    where private.can_see_release(r.id) and private.is_live(r.id)
  ) f
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

revoke execute on function public.activity_feed(integer) from public, anon;
grant execute on function public.activity_feed(integer) to authenticated;

-- Listening now: members announce what they are playing on one private
-- Realtime channel, and see each other there. Only ids travel; each person
-- looks the titles up with their own rights.
create policy "listening: members see who is there"
on realtime.messages for select to authenticated
using ((select realtime.topic()) = 'listening' and realtime.messages.extension in ('presence') and (select private.is_member()));

create policy "listening: members say they are there"
on realtime.messages for insert to authenticated
with check ((select realtime.topic()) = 'listening' and realtime.messages.extension in ('presence') and (select private.is_member()));
