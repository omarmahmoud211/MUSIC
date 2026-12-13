-- Step 0.2: what the network test page needs.
-- The page checks that a friend's home Wi-Fi can reach Supabase at all.
-- Nothing here exposes real data: one function that returns the server time,
-- and read access to one small text file.

-- 1. A database function the test page calls. It only returns the server time.
create or replace function public.net_check()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select now();
$$;

-- Be explicit about who may call it, whatever the project's default grants are.
revoke execute on function public.net_check() from public;
grant execute on function public.net_check() to anon, authenticated;

-- 2. The one private bucket from the spec. Private means no file is readable
-- unless a policy below (or a later migration) allows it.
insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

-- 3. Anyone may read exactly one file: the small test file. Matching the full
-- name, not a folder, means this policy can never reveal another file.
create policy "net check: read the test file"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'media' and name = 'nettest/ping.txt');
