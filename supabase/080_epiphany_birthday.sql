-- 080: Optional date of birth (private, in "About you"); when given, the age range follows from it.
-- Two seasonal achievements: Epiphany Night (6 January, Fota) and Birthday Night (going out on your birthday;
-- only possible once a date of birth is saved).
alter table public.demographics add column if not exists birth_date date;

drop function if exists public.set_demographics(text,text,text,text);
create or replace function public.set_demographics(p_age text, p_gender text, p_lives text, p_from text, p_birth date default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); age int; band text := p_age;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_birth is not null then
    if p_birth < date '1900-01-01' or p_birth > (now() at time zone 'Asia/Nicosia')::date then raise exception 'bad_birth'; end if;
    age := extract(year from age((now() at time zone 'Asia/Nicosia')::date, p_birth))::int;
    if age < 18 then raise exception 'too_young'; end if;
    band := case when age < 25 then '18-24' when age < 35 then '25-34' when age < 45 then '35-44' when age < 55 then '45-54' when age < 65 then '55-64' else '65+' end;
  end if;
  insert into public.demographics (user_id, age_band, gender, lives, from_country, birth_date, updated_at)
  values (uid, band, p_gender, p_lives, case when p_lives = 'visitor' then coalesce(p_from, 'na') end, p_birth, now())
  on conflict (user_id) do update set age_band = excluded.age_band, gender = excluded.gender, lives = excluded.lives,
    from_country = excluded.from_country, birth_date = excluded.birth_date, updated_at = now();
  if p_birth is not null then perform public._award(uid); end if;
  return true;
end $$;
revoke all on function public.set_demographics(text,text,text,text,date) from public, anon;
grant execute on function public.set_demographics(text,text,text,text,date) to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := replace(f, $a$('summer','Summer Season','gold',10,'year','summer'),$a$,
    $a$('summer','Summer Season','gold',10,'year','summer'), ('epiphany','Epiphany Night','silver',1,'year','epiphany'), ('birthday','Birthday Night','silver',1,'year','birthday'),$a$);
  if position('epiphany' in f) = 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'summer',$a$,
    $a$  union all select 'epiphany', max(night), count(*)::int from s where extract(month from night) = 1 and extract(day from night) = 6 group by extract(year from night)
  union all select 'birthday', max(s.night), count(*)::int from s join public.demographics dm on dm.user_id = p_uid and dm.birth_date is not null
    where extract(month from s.night) = extract(month from dm.birth_date)
      and (extract(day from s.night) = extract(day from dm.birth_date)
        or (extract(month from dm.birth_date) = 2 and extract(day from dm.birth_date) = 29 and extract(day from s.night) = 28
            and extract(day from (date_trunc('year', s.night) + interval '1 month 28 days')) <> 29))
    group by extract(year from s.night)
  union all select 'summer',$a$);
  if position('birthday' in f) = 0 then raise exception '_achv_occ edit did not apply'; end if;
  execute f;
end $mig$;
