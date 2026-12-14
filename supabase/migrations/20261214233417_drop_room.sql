-- Step 5.3: the drop moment. Friends waiting on a release's page see each
-- other and send emoji that float on everybody's screen, over one private
-- Realtime channel per release: "drop:{release id}". Only people the release
-- is for may join it.

create function private.can_join_drop(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_topic is null or p_topic not like 'drop:%' then
    return false;
  end if;
  return private.is_member() and private.can_see_release(substring(p_topic from 6)::uuid);
exception when others then
  return false;
end;
$$;

revoke execute on function private.can_join_drop(text) from public, anon;
grant execute on function private.can_join_drop(text) to authenticated;

create policy "drop room: the audience listens in"
on realtime.messages for select to authenticated
using (realtime.messages.extension in ('presence', 'broadcast') and private.can_join_drop((select realtime.topic())));

create policy "drop room: the audience takes part"
on realtime.messages for insert to authenticated
with check (realtime.messages.extension in ('presence', 'broadcast') and private.can_join_drop((select realtime.topic())));
