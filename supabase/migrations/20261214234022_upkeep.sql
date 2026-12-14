-- Step 6.1: upkeep. A request that keeps the project awake, how much of the
-- free plan's room is used, and the list of files for the admin's export.

-- Called every few days by a scheduled job (see .github/workflows), so the
-- project is never a week without activity. It reads one row and says when.
create function public.keep_alive()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select now() from public.settings where id = 1;
$$;

revoke execute on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

-- How full the project is, for the admin's meter. Bytes.
create function public.storage_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can read this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'media_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id = 'media'),
    'media_files', (select count(*) from storage.objects o where o.bucket_id = 'media'),
    'database_bytes', pg_database_size(current_database())
  );
end;
$$;

-- Every file in the media bucket, for the export.
create function public.media_list()
returns table (name text, bytes bigint, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can read this' using errcode = '42501';
  end if;
  return query
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at
  from storage.objects o
  where o.bucket_id = 'media'
  order by o.name;
end;
$$;

revoke execute on function public.storage_usage() from public, anon;
revoke execute on function public.media_list() from public, anon;
grant execute on function public.storage_usage() to authenticated;
grant execute on function public.media_list() to authenticated;
