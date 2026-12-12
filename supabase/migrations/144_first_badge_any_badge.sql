-- 144: the free first badge slot accepts any badge you've earned (birthday, level, collectibles, Beta Founder, awards),
-- not only achievements. Same rules as the extra slots (_member_badge_ok).
create or replace function public._check_badge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.badge is not null and new.badge is distinct from old.badge and not public._member_badge_ok(new.id, new.badge) then
    raise exception 'badge_not_unlocked';
  end if;
  return new;
end $$;
