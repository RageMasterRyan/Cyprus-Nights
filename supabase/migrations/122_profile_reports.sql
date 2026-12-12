-- 122: more reasons for reporting a bar, act, taxi or show, and reporting a member's page
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.submit_report(text,text,text,text,text,jsonb)'::regprocedure);
  f := replace(f, $a$"other":"something else"}'$a$, $a$"other":"something else","not_open":"not open when listed","deal_not_honoured":"a deal or perk wasn’t honoured","show_didnt_happen":"a listed show didn’t happen","no_show":"didn’t turn up","profanity":"rude or offensive words","overcharged":"overcharged","unsafe":"unsafe driving or behaviour","fake":"fake, duplicate or impersonation","cheating":"possible cheating"}'$a$);
  f := replace(f, $a$if p_reason not in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other') then$a$,
                  $a$if p_reason not in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other','not_open','deal_not_honoured','show_didnt_happen','no_show','profanity','overcharged','unsafe','fake','cheating') then$a$);
  f := replace(f, $a$when 'show' then exists (select 1 from public.events where id::text = tgt)$a$,
                  $a$when 'show' then exists (select 1 from public.events where id::text = tgt)
                        when 'member' then exists (select 1 from public.profiles where lower(username) = lower(tgt))$a$);
  if position('cheating' in f) = 0 or position('''member''' in f) = 0 then raise exception 'submit_report edit did not apply'; end if;
  execute f;
end $mig$;
alter table public.reports drop constraint reports_kind_check, add constraint reports_kind_check check (kind = any (array['venue','act','taxi','show','food','site','member']));
alter table public.reports drop constraint reports_reason_check, add constraint reports_reason_check check (reason = any (array['wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','bug','check_in','account','suggestion','other','not_open','deal_not_honoured','show_didnt_happen','no_show','profanity','overcharged','unsafe','fake','cheating']));
