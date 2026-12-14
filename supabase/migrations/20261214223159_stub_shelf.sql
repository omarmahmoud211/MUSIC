-- Step 4.3: ticket stubs and the profile shelf.
--
-- A friend who completes a release gets a ticket stub: the row that step 2.5
-- writes into release_completions. This step draws it. A stub says which
-- listener the friend was ("#2 of 6"), and the "of 6" is the number of
-- friends the release is out for, which a friend cannot count by themselves
-- (they do not read the audience lists). stub_shelf gives the stubs of one
-- person with that number.
--
-- Friends see each other's shelves, so anyone who is a member may ask for
-- anyone's. What they get is cut down to the releases they can open
-- themselves: a stub never tells a friend about a release that is not out
-- for them.

create function public.stub_shelf(p_user_id uuid)
returns table (
  release_id uuid,
  completed_at timestamptz,
  -- 1 for the first friend who completed the release.
  listener_number integer,
  -- How many friends the release is out for. Never less than the highest
  -- number handed out (a friend may have left since).
  listeners integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Only members can do this' using errcode = '42501';
  end if;

  return query
  select
    c.release_id,
    c.completed_at,
    c.listener_number,
    greatest(
      (
        select count(*)
        from public.profiles p
        where p.role <> 'admin'
          and (
            r.audience_mode = 'everyone'
            or exists (select 1 from public.release_audience a where a.release_id = r.id and a.user_id = p.id)
          )
      ),
      (select max(o.listener_number) from public.release_completions o where o.release_id = r.id)
    )::integer
  from public.release_completions c
  join public.releases r on r.id = c.release_id
  where c.user_id = p_user_id
    and (private.is_admin() or (private.can_see_release(r.id) and private.is_live(r.id)))
  order by c.completed_at desc, c.release_id;
end;
$$;
revoke execute on function public.stub_shelf(uuid) from public, anon;
grant execute on function public.stub_shelf(uuid) to authenticated;

notify pgrst, 'reload schema';
