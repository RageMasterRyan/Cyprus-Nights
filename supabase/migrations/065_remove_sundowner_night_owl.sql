-- 065: Sundowner and Night Owl removed (the owner found them pointless), with the Night Owl banner.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := regexp_replace(f, '\s*\(''sundowner'',[^)]*\),\s*\(''night_owl'',[^)]*\),', '', 'g');
  if position('sundowner' in f) > 0 or position('night_owl' in f) > 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._member_banners()'::regprocedure);
  f := replace(f, $a$('ban:owl',30,'night_owl'), $a$, '');
  if position('night_owl' in f) > 0 then raise exception '_member_banners edit did not apply'; end if;
  execute f;
end $mig$;
-- Nobody bought the Night Owl banner; the one Sundowner unlocked is removed with its points.
delete from public.owned_items where item = 'ban:owl';
delete from public.points_ledger where reason = 'achievement' and ref in ('sundowner','night_owl');
delete from public.achievements where code in ('sundowner','night_owl');
update public.profiles set badge = null where badge in ('sundowner','night_owl');
update public.profiles set badges = array_remove(array_remove(badges,'sundowner'),'night_owl') where badges && array['sundowner','night_owl'];
