-- Step 1.10: onboarding.
--
-- The first time someone opens the app after joining, they choose the name
-- friends see and an avatar. `onboarded_at` remembers that this is done, on
-- the account itself, so it is asked once and not again on another phone.

alter table public.profiles add column onboarded_at timestamptz;

comment on column public.profiles.onboarded_at is
  'When this person chose their name and avatar. Null until they have.';

-- Saves the name and avatar a person chose and marks their onboarding done,
-- in one go. Only ever the caller's own profile. The table's own rules still
-- decide what a good name, emoji and color are. Answers with the profile.
--
-- It runs with the rights of its owner, because the app itself may not write
-- `onboarded_at` (nobody can mark someone else, or un-mark themselves).
create function public.finish_onboarding(p_display_name text, p_avatar_emoji text, p_avatar_color text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  update public.profiles p
  set display_name = btrim(p_display_name),
      avatar_emoji = p_avatar_emoji,
      avatar_color = lower(p_avatar_color),
      onboarded_at = coalesce(p.onboarded_at, now())
  where p.id = (select auth.uid())
  returning p.* into v_profile;

  if not found then
    raise exception 'Only a member can do this' using errcode = '42501';
  end if;

  return v_profile;
end;
$$;

revoke execute on function public.finish_onboarding(text, text, text) from public, anon;
grant execute on function public.finish_onboarding(text, text, text) to authenticated;

-- Tell the API layer about the new column and function right away.
notify pgrst, 'reload schema';
