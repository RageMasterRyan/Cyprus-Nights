-- 233 (22 Dec 2026): places listed as the wrong type.
-- Grill houses, kebab shops, restaurants, snack bars, theatres and halls had come in as bars, because the first spreadsheets used
-- types the import didn't know. Wineries stay under Bars (people go there to drink) and now say what they are: tag "winery".
update public.venues v
   set kind = t.k, source = case when v.source like 'Muse discovery list%' then 'public listings, corrected by the Cyprus Nights team 22 Dec 2026' else v.source end
  from (values
    ('restaurant', array['afterbite-larnaca-burgers-fried-chicken-','ammou-burger-bar','apple-restaurant-ayia-napa','christos-grill-and-seafood',
       'colosseum-restaurant-paphos-weddings','de-irmenlik-ba-p-nar-restaurant','grill-garage','grill-lovers-kebab-house','kyrenia-beach-restaurant',
       'lady-s-mile-restaurant','prime-grill','souvlaki-sthn-pitta-mas','stathis-grillhouse','yiota-s-kebab-and-grill-house','zembylas-fast-food-kato-paphos',
       'yialos-beach','sense-kissonerga','sir-meat','v293','il-socio-snack-bar','nov-l-the-agora']),
    ('cafe', array['freedom-snack-bar','teal-gourmet-snack-bar','brod-artisanal-bakery-bar','lion-heart-coffee-bar','cafe-glace-germasogeia',
       'famagusta-view-point-cafe','loop-cafe','room-9-cafe-billiards','shisha-palace-gima-cafe','petros-cafe-snack-bar-saripolou-limassol',
       'rodes-cafe-snack-bar','colours','old-town-bar']),
    ('taverna', array['xouzouri']),
    ('event_venue', array['ampelones-hall','base-events-venue','christiana-reception-halls','cornaro-art-center-events','flea-theatre','hall',
       'nicosia-municipal-theatre','pallas-theater','rialto-theatre','satiriko-theatro','stage-one-theatre-group-cyprus','v502'])
  ) t(k, ids)
 where v.id = any (t.ids) and v.claimed_by is null and v.kind is distinct from t.k;

update public.venues set tags = array(select distinct x from unnest(coalesce(tags, '{}') || array['winery']) x order by 1)
 where claimed_by is null and id = any (array['argyrides-vasa-winery','ayia-mavri-winery','chatzicharalampous-winery','christoudia-winery-family-winery-wine-ta',
   'constantinou-winery','dafermou-winery','ekfraseis-winery','fikardos-winery','g-theophanous-winery','hadjicharalambous-boutique-winery','kalamos-winery',
   'kamanterena-winery','kolios-winery','ktima-gerolemo','kyperounta-winery','linos-winery','lionspirit-winery-distillery','makarounas-vineyards',
   'makkas-winery','marathasa-wines','menargos-winery','nicolaides-winery','oenou-yi-winery','papaioannou-winery','revecca-winery','santa-irene-winery',
   'sterna-winery-and-wine-museum','tsangarides-winery','tsiakkas-winery','vasilikon-winery-cyprus','vlassides-winery','vouni-panayia-winery',
   'yiaskouris-winery','zambartas-wineries','zenon-winery']);

-- Saving the tags of a hotel bar failed with "bad_tag": the editor sends "hotel_bar" along, and the list here didn't know it.
-- "hotel_bar" and "winery" say what the place is, so only the team changes them; an owner's save leaves them as they were.
do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.set_tags(text,text,text[])'::regprocedure); o := d;
  d := replace(d, $x$'lgbtq','wheelchair'];$x$, $x$'lgbtq','wheelchair','hotel_bar','winery'];$x$);
  if d = o then raise exception 'set_tags: the list changed shape'; end if; o := d;
  d := replace(d, $x$  if p_kind = 'venue' then update public.venues set tags = clean where id = p_target;$x$,
$x$  if p_kind = 'venue' and not public.is_admin() then
    clean := array(select c from unnest(clean) c where c not in ('hotel_bar','winery')
                   union select c from public.venues v, unnest(coalesce(v.tags, '{}')) c where v.id = p_target and c in ('hotel_bar','winery') order by 1);
  end if;
  if p_kind = 'venue' then update public.venues set tags = clean where id = p_target;$x$);
  if d = o then raise exception 'set_tags: the update changed shape'; end if;
  execute d;
end $$;

-- "This is not a bar, it's a kebab shop" (reported 22 Dec): done above
update public.reports set status = 'fixed', resolved_at = now(), resolved_by = (select id from public.profiles where username = 'CyprusNights')
 where kind = 'venue' and target_id = 'zembylas-fast-food-kato-paphos' and status = 'open';
