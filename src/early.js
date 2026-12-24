/* Runs first, while the rest of the page is still on its way (build.sh puts it at the top of the page).
   On a first visit it starts downloading the ready-made copy of the lists (data/lists.json, made by tools/make_lists.mjs) straight away,
   instead of after the whole app has arrived and started. readyLists in 01_map_data.js picks it up, or downloads it itself.
   It stays out of the way when the phone already has a copy of the lists (cn-cat, written by catPut), and when someone is signed
   in or just signing in (they may see hidden places, so their lists come from the database). Also on a slow connection, as far as
   the phone says so (iPhones don't): there the lists would hold up the app itself.
   These settings are here, and not with the app, because this comes first and make_lists.mjs reads them here too. */
const SB_URL = "https://wisabofypanacfgxlcmf.supabase.co", SB_KEY = "sb_publishable_rnl0rl80fLXWqsY_6PmlfQ_7H6kMAmU";
const SB_TOKEN = "sb-" + new URL(SB_URL).hostname.split(".")[0] + "-auth-token"; // where supabase-js keeps the sign-in on this device
const VENUE_COLS = "hidden,id,kind,name,area,district,lat,lng,phone,website,bio,source,hours,hours_lines,hours_note,booking_url,pic_url,banner_url,links,seed,claimed_by,tags,test_only";
// A first visit downloads the places without their descriptions (a third of that download), so the map fills sooner; loadBios brings
// them straight after. Until a place's description is here its bioDb is null, which is not the same as "" (there isn't one).
const VENUE_FIRST = VENUE_COLS.replace(",bio,", ",");
const ACT_COLS = "hidden,id,name,descr,bio,slot,home_venue,pic_url,banner_url,links,claimed_by,tags,test_only";
const EV_COLS = "id,venue_id,act_ids,title,event_date,time_text,source,source_url,series_id,descr,pic_url,update_msg,update_at,fixture_id";
const TAXI_COLS = "id,name,area,district,lat,lng,phone,website,bio,hours,hours_lines,hours_note,links,pic_url,banner_url,source,claimed_by";
const CAT_VER = "1|" + VENUE_COLS + "|" + ACT_COLS + "|" + EV_COLS + "|" + TAXI_COLS;
let EARLY = null; // the ready-made lists on their way
try{
  const saved = localStorage.getItem("cn-cat"), net = navigator.connection || {}, slow = net.saveData || /2g|3g/.test(net.effectiveType || "") || net.downlink < 3, first = saved===null ? !localStorage.getItem("cn-welcomed") : saved!==CAT_VER;
  if(first && !slow && window.fetch && !localStorage.getItem(SB_TOKEN) && !/access_token=|[?&]code=/.test(location.href)){ EARLY = fetch("data/lists.json"); EARLY.catch(()=>{}); }
}catch(e){}
