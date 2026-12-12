-- 004: move the last bar details that only lived in the app's code into the database,
-- so bars, acts, shows and reviews all come from the database only.

alter table public.venues add column if not exists booking_url text
  check (booking_url is null or booking_url ~ '^https://');
grant update (booking_url) on public.venues to authenticated;

update public.venues set hours_note = 'From the pages that update weekly. Older pages on the same site show different times and were ignored.' where id = 'meeting';
update public.venues set booking_url = 'https://wa.me/35795132093' where id = 'meeting';
update public.venues set booking_url = 'https://wa.me/35796097979' where id = 'sapphire';
update public.venues set bio = 'Live music, big-screen sports, wood-fired pizza and the widest 0% alcohol selection in Paphos. Room for up to 200 guests. The site says there is entertainment every night, but its weekly schedule is posted as images, so the app can’t show it yet.' where id = 'monara';
update public.venues set bio = 'Family-run pub since 1991 with live sport, bingo, karaoke and tribute acts. A directory lists bingo on Mondays at 8pm and live music Tuesday to Sunday at 9:30pm; the site’s own weekly list wasn’t readable.' where id = 'pitstop';
update public.venues set bio = 'Craft beer taproom and pub in the Old Town, serving since 2014, with rotating taps and pizzas.' where id = 'beeroom';
update public.venues set bio = 'Grill, cocktails and shisha lounge on Bar Street.' where id = 'schaschlik';
update public.venues set bio = 'Sports bar and grill showing football, rugby, tennis, golf and Formula 1, with burgers, ribs and steaks.' where id = 'flyingpig';
update public.venues set bio = 'Lounge bar in the Old Town, from morning coffee to evening cocktails.' where id = 'piedra';
update public.venues set bio = 'Lounge bar on a cliff above the sea in Chlorakas, known for sunsets, cocktails and breakfast.' where id = 'baracas';
update public.venues set bio = 'A directory lists live music on Fridays and Saturdays at 8pm, plus live sport on big screens. The bar hasn’t published a dated schedule we could read.' where id = 'rose';
update public.venues set bio = 'A directory lists live music on Saturdays at 8pm and live football and rugby on big screens. The bar hasn’t published a dated schedule we could read.' where id = 'oneills';
