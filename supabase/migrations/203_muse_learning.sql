-- 203: Muse's held changes learn from the owner's answers, so fewer reach the owner over time.
-- WHY (for future sessions): the owner asked that flags "learn from my response so I get less as time goes on".
-- How it works, in plain terms:
--   * Every time the owner approves or turns down a held change, each field in it (tags, phone, website,
--     links, hours, or a seasonal closure) is recorded in muse_learn, by a trigger on muse_holds.
--   * When Muse sends a held change, each field is checked against that record:
--       - the same value for the same place was turned down before  -> dropped, never asked again;
--       - this kind of field has at least 5 answers, 90%+ approved, and the last 3 were approvals -> done automatically;
--       - at least 5 answers, 90%+ turned down, last 3 turned down  -> dropped automatically;
--       - otherwise it waits for the owner as before (only the fields still in doubt).
--   * Learning never applies to risky changes: taking a place off the map, merging places, names, pins, kinds.
--   * One "turn down" after a run of approvals stops that field auto-applying (the "last 3" rule), so the owner
--     can always correct it simply by turning one down.
--   * Every learned action is written to muse_holds with a note starting "Learned:" so it shows in the admin
--     history and in decisions.json for Muse. Rows noted "Learned:" are never counted as owner answers,
--     so the learning cannot feed on itself.
--   * After each owner answer, waiting holds are checked again, so the queue shrinks straight away.

create table if not exists public.muse_learn (
  id bigserial primary key,
  hold_id bigint,
  kind text not null,
  field text not null,
  band int not null default 0,
  venue_id text,
  value jsonb,
  ok boolean not null,
  decided_at timestamptz not null default now()
);
create index if not exists muse_learn_kfb on public.muse_learn (kind, field, band, decided_at desc);
alter table public.muse_learn enable row level security;  -- no policies: only security-definer functions use it

-- The fields inside one held change. venue_set: one row per changed field (hours_lines rides with hours).
-- Other kinds: one row named after the kind, with the confidence in tens as the band.
create or replace function public._muse_fields(it jsonb)
returns table (field text, band int, value jsonb)
language sql immutable set search_path to '' as $$
  select k, 0, v from jsonb_each(coalesce(it->'set', '{}'::jsonb)) e(k, v)
   where it->>'kind' = 'venue_set' and k <> 'hours_lines'
  union all
  select it->>'kind', coalesce((substring(it->>'reason' from '(\d+)%'))::int / 10 * 10, 0),
         case when it->>'kind' = 'venue_close' then jsonb_build_object('to', it->'to') end
   where it->>'kind' <> 'venue_set';
$$;

create or replace function public._muse_learnable(p_kind text, p_field text)
returns boolean language sql immutable set search_path to '' as $$
  select (p_kind = 'venue_set' and p_field in ('add_tags', 'phone', 'website', 'add_links', 'hours'))
      or (p_kind = 'venue_close' and p_field = 'venue_close');
$$;

-- 'approve', 'reject' or null, with the counts for the note.
create or replace function public._muse_learned(p_kind text, p_field text, p_band int)
returns jsonb language sql stable security definer set search_path to '' as $$
  with d as (select ok, row_number() over (order by decided_at desc, id desc) rn
               from public.muse_learn where kind = p_kind and field = p_field and band = p_band),
       s as (select count(*) n, count(*) filter (where ok) yes,
                    bool_and(ok) filter (where rn <= 3) last_yes, bool_and(not ok) filter (where rn <= 3) last_no from d)
  select jsonb_build_object('n', n, 'yes', yes,
           'verdict', case when not public._muse_learnable(p_kind, p_field) or n < 5 then null
                           when yes >= 0.9 * n and last_yes then 'approve'
                           when (n - yes) >= 0.9 * n and last_no then 'reject' end)
  from s;
$$;

-- Keep only the parts of a label ("Name: hours …; website …") for the fields still waiting.
create or replace function public._muse_label_keep(p_label text, p_fields text[])
returns text language plpgsql immutable set search_path to '' as $$
declare head text; parts text[]; p text; f text; kept text[] := '{}';
begin
  if p_label is null or position(': ' in p_label) = 0 then return p_label; end if;
  head := split_part(p_label, ': ', 1);
  parts := string_to_array(substr(p_label, length(head) + 3), '; ');
  foreach p in array parts loop
    f := case when p like 'hours%' then 'hours' when p like 'website%' then 'website' when p like 'phone%' then 'phone'
              when p like 'add tags%' then 'add_tags' when p like 'add links%' then 'add_links' end;
    if f is null or f = any (p_fields) then kept := kept || p; end if;
  end loop;
  return head || ': ' || array_to_string(kept, '; ');
end $$;

-- Split one held change into what the owner's past answers settle and what still needs them.
-- Returns {learn: item|null, rest: item|null, refused: [fields], why: text}.
create or replace function public._muse_learn_item(it jsonb)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare f record; lv jsonb; tgt text := coalesce(it->>'venue_id', it->>'event_id', it->>'drop', it->>'ref');
        learn_f text[] := '{}'; rest_f text[] := '{}'; refused text[] := '{}'; why text[] := '{}';
        s jsonb := coalesce(it->'set', '{}'::jsonb);
begin
  if it->>'kind' not in ('venue_set', 'venue_close') then
    return jsonb_build_object('learn', null, 'rest', it, 'refused', '[]'::jsonb, 'why', null);
  end if;
  for f in select * from public._muse_fields(it) loop
    if exists (select 1 from public.muse_learn m where m.kind = it->>'kind' and m.field = f.field and m.venue_id = tgt
                 and m.value = f.value and not m.ok) then
      refused := refused || f.field; why := why || (replace(f.field, '_', ' ') || ': you turned this exact change down before');
      continue;
    end if;
    lv := public._muse_learned(it->>'kind', f.field, f.band);
    if lv->>'verdict' = 'approve' then
      learn_f := learn_f || f.field;
      why := why || format('%s: you approved %s of %s like this', replace(f.field, '_', ' '), lv->>'yes', lv->>'n');
    elsif lv->>'verdict' = 'reject' then
      refused := refused || f.field;
      why := why || format('%s: you turned down %s of %s like this', replace(f.field, '_', ' '), (lv->>'n')::int - (lv->>'yes')::int, lv->>'n');
    else rest_f := rest_f || f.field; end if;
  end loop;
  if 'hours' = any (learn_f) then learn_f := learn_f || 'hours_lines'::text; end if;
  if 'hours' = any (rest_f) then rest_f := rest_f || 'hours_lines'::text; end if;
  if it->>'kind' = 'venue_close' then
    return jsonb_build_object(
      'learn', case when cardinality(learn_f) > 0 then it end,
      'rest', case when cardinality(rest_f) > 0 then it end,
      'refused', to_jsonb(refused), 'why', nullif(array_to_string(why, '; '), ''));
  end if;
  return jsonb_build_object(
    'learn', case when cardinality(learn_f) > 0 then
       it || jsonb_build_object('set', (select jsonb_object_agg(k, v) from jsonb_each(s) e(k, v) where k = any (learn_f)),
                                'label', public._muse_label_keep(it->>'label', learn_f)) end,
    'rest', case when cardinality(rest_f) > 0 then
       it || jsonb_build_object('set', (select jsonb_object_agg(k, v) from jsonb_each(s) e(k, v) where k = any (rest_f)),
                                'label', public._muse_label_keep(it->>'label', rest_f)) end,
    'refused', to_jsonb(refused), 'why', nullif(array_to_string(why, '; '), ''));
end $$;

-- Act on a split: do the learned part, record learned and refused parts as history rows.
-- Returns {rest: item|null, outcome: text}.
create or replace function public._muse_learn_act(p_run text, it jsonb, lr jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r text; tgt text := coalesce(it->>'venue_id', it->>'event_id', it->>'drop', it->>'ref'); outs text[] := '{}';
begin
  if lr->'learn' is not null and jsonb_typeof(lr->'learn') = 'object' then
    begin r := public._muse_apply_item(lr->'learn', true);
    exception when others then r := 'failed: ' || left(sqlerrm, 200);
    end;
    insert into public.muse_holds (run_id, kind, target, label, reason, item, status, outcome, note, decided_at)
    values (p_run, it->>'kind', tgt, coalesce(lr->'learn'->>'label', it->>'label'), it->>'reason', lr->'learn',
            case when r like 'done:%' or r like 'skip:%' then 'applied' else 'failed' end, r,
            left('Learned: ' || coalesce(lr->>'why', ''), 300), now());
    outs := outs || ('learned ' || r);
  end if;
  if jsonb_array_length(coalesce(lr->'refused', '[]')) > 0 then
    insert into public.muse_holds (run_id, kind, target, label, reason, item, status, outcome, note, decided_at)
    values (p_run, it->>'kind', tgt, it->>'label', it->>'reason', it, 'rejected', 'rejected (learned)',
            left('Learned: ' || coalesce(lr->>'why', ''), 300), now());
    outs := outs || ('turned down (learned): ' || (select string_agg(x, ', ') from jsonb_array_elements_text(lr->'refused') x));
  end if;
  return jsonb_build_object('rest', lr->'rest', 'outcome', array_to_string(outs, '; '));
end $$;

-- Re-check everything waiting after the owner answers, so the queue shrinks straight away.
create or replace function public._muse_learn_sweep()
returns int language plpgsql security definer set search_path to '' as $$
declare h record; lr jsonb; a jsonb; n int := 0;
begin
  for h in select * from public.muse_holds where status = 'pending' and kind in ('venue_set', 'venue_close') order by id for update loop
    lr := public._muse_learn_item(h.item);
    if (lr->'learn' is null or jsonb_typeof(lr->'learn') <> 'object') and jsonb_array_length(coalesce(lr->'refused', '[]')) = 0 then continue; end if;
    a := public._muse_learn_act(h.run_id, h.item, lr);
    if a->'rest' is null or jsonb_typeof(a->'rest') <> 'object' then
      update public.muse_holds set status = 'applied', outcome = 'settled by what you taught it: ' || (a->>'outcome'),
             note = left('Learned: ' || coalesce(lr->>'why', ''), 300), decided_at = now() where id = h.id;
    else
      update public.muse_holds set item = a->'rest', label = coalesce(a->'rest'->>'label', label),
             note = left('Learned: part done (' || coalesce(lr->>'why', '') || '); the rest still waits', 300) where id = h.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Record each owner answer, then re-check the queue.
create or replace function public._muse_holds_learn_trg()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if old.status = 'pending' and new.status in ('applied', 'rejected') and coalesce(new.note, '') not like 'Learned:%' then
    insert into public.muse_learn (hold_id, kind, field, band, venue_id, value, ok)
    select new.id, new.kind, f.field, f.band, new.target, f.value, new.status = 'applied' from public._muse_fields(new.item) f;
    if pg_trigger_depth() = 1 then perform public._muse_learn_sweep(); end if;
  end if;
  return null;
end $$;
drop trigger if exists muse_holds_learn on public.muse_holds;
create trigger muse_holds_learn after update of status on public.muse_holds
  for each row execute function public._muse_holds_learn_trg();

-- _muse_exec: held items go through the learning step before they reach the owner.
create or replace function public._muse_exec(p jsonb, p_run text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare it jsonb; r text; up jsonb := null; done jsonb := '[]'::jsonb; holds int := 0; learned int := 0; c record; lr jsonb; a jsonb;
begin
  if jsonb_array_length(coalesce(p->'payload'->'venues', '[]')) + jsonb_array_length(coalesce(p->'payload'->'acts', '[]'))
     + jsonb_array_length(coalesce(p->'payload'->'events', '[]')) + jsonb_array_length(coalesce(p->'payload'->'deals', '[]'))
     + jsonb_array_length(coalesce(p->'payload'->'fixtures', '[]')) + jsonb_array_length(coalesce(p->'payload'->'showing_rules', '[]')) > 0 then
    up := public._muse_upsert(p->'payload');
  end if;
  for c in select x.value v from jsonb_array_elements(coalesce(p->'checks', '[]'::jsonb)) x loop
    insert into public.muse_venue_checks (venue_id, run_id, checked, status, confidence)
    values (c.v->>'venue_id', p_run, (c.v->>'checked')::date, c.v->>'status', (c.v->>'confidence')::int)
    on conflict (venue_id, run_id) do nothing;
  end loop;
  for it in select public._muse_resolve(x) from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x loop
    if it->>'decision' = 'hold' then
      r := 'hold: ' || coalesce(it->>'reason', 'for a person to look at');
      lr := public._muse_learn_item(it);
      if (lr->'learn' is not null and jsonb_typeof(lr->'learn') = 'object') or jsonb_array_length(coalesce(lr->'refused', '[]')) > 0 then
        a := public._muse_learn_act(p_run, it, lr);
        learned := learned + 1;
        if a->'rest' is null or jsonb_typeof(a->'rest') <> 'object' then r := 'done: settled by what the owner taught it: ' || (a->>'outcome');
        else it := a->'rest'; end if;
      end if;
    else
      begin r := public._muse_apply_item(it, false);
      exception when others then r := 'hold: it failed (' || left(sqlerrm, 200) || ')';
      end;
    end if;
    if r like 'hold: %' then
      insert into public.muse_holds (run_id, kind, target, label, reason, item)
      values (p_run, it->>'kind', coalesce(it->>'venue_id', it->>'event_id', it->>'drop', it->>'ref'), coalesce(it->>'label', it->>'kind'), substr(r, 7), it);
      holds := holds + 1;
    end if;
    done := done || jsonb_build_object('key', it->>'key', 'label', it->>'label', 'outcome', r);
  end loop;
  for c in select mc.venue_id, v.name from public.muse_venue_checks mc join public.venues v on v.id = mc.venue_id
           where mc.run_id = p_run and mc.status = 'cannot_verify' and not v.hidden loop
    if (select count(*) = 3 and bool_and(status = 'cannot_verify') from (select status from public.muse_venue_checks
          where venue_id = c.venue_id order by checked desc, run_id desc limit 3) t)
       and not exists (select 1 from public.muse_holds where kind = 'venue_remove' and target = c.venue_id and status = 'pending') then
      insert into public.muse_holds (run_id, kind, target, label, reason, item)
      values (p_run, 'venue_remove', c.venue_id, 'Take ' || c.name || ' off the map?', 'Muse couldn''t find any sign of it three checks in a row',
              jsonb_build_object('kind', 'venue_remove', 'venue_id', c.venue_id, 'note', 'No sign of it in three Muse checks in a row'));
      holds := holds + 1;
    end if;
  end loop;
  return jsonb_build_object('imported', up, 'items', done, 'held_for_admin', holds, 'settled_by_learning', learned);
end $function$;

-- What the app has learned, for the Admin Muse tab.
create or replace function public.admin_muse_learning()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return (select coalesce(jsonb_agg(x order by x->>'field'), '[]'::jsonb) from (
    select jsonb_build_object('kind', kind, 'field', field, 'band', band) || public._muse_learned(kind, field, band) x
      from public.muse_learn group by kind, field, band) t);
end $$;
revoke all on function public.admin_muse_learning() from public, anon;
grant execute on function public.admin_muse_learning() to authenticated;
do $$ declare f text; begin
  foreach f in array array['_muse_fields(jsonb)','_muse_learnable(text,text)','_muse_learned(text,text,integer)','_muse_label_keep(text,text[])',
    '_muse_learn_item(jsonb)','_muse_learn_act(text,jsonb,jsonb)','_muse_learn_sweep()','_muse_holds_learn_trg()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Backfill: the owner's answers so far. Holds 13, 20, 21, 22 were approved by the owner through Claude (tags);
-- holds 8, 12, 16, 18, 24, 36 had their tags approved the same way while the rest of each still waits.
insert into public.muse_learn (hold_id, kind, field, band, venue_id, value, ok, decided_at)
select h.id, h.kind, f.field, f.band, h.target, f.value, h.status = 'applied', coalesce(h.decided_at, now())
  from public.muse_holds h, public._muse_fields(h.item) f
 where h.status in ('applied', 'rejected') and coalesce(h.note, '') not like 'Learned:%';
insert into public.muse_learn (hold_id, kind, field, band, venue_id, value, ok)
select id, 'venue_set', 'add_tags', 0, target, null, true from public.muse_holds where id in (8, 12, 16, 18, 24, 36);

-- Settle what is already waiting, using the answers so far.
select public._muse_learn_sweep();
