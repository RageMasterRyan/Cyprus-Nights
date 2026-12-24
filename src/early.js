/* Runs first, while the rest of the page is still on its way (build.sh puts it at the top of the page).
   On a first visit it asks for the big public lists straight away, instead of after the whole app has arrived and started. The app
   then asks as usual, and sbFetch hands it these answers (03_account.js). It only guesses: whatever isn't here, failed or doesn't
   fit is simply asked for again, so nothing can go missing because of it.
   It stays out of the way when the phone already has a copy of the lists (cn-cat, written by catPut), and when someone is signed
   in or just signing in (they may see hidden places, so their lists are different). Also on a slow connection, as far as the phone
   says so (iPhones don't): there the lists would hold up the app itself, and its screen came 3 seconds later (24 Dec 2026).
   These settings are here, and not with the app, because both need them and this comes first. */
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
const EARLY = new Map(); // address -> the answer on its way
try{
  const saved = localStorage.getItem("cn-cat"), net = navigator.connection || {}, slow = net.saveData || /2g|3g/.test(net.effectiveType || "") || net.downlink < 3, first = saved===null ? !localStorage.getItem("cn-welcomed") : saved!==CAT_VER;
  if(first && !slow && window.fetch && !localStorage.getItem(SB_TOKEN) && !/access_token=|[?&]code=/.test(location.href)){
    const ask = (path, opt) => { const u = SB_URL + "/rest/v1/" + path, p = fetch(u, Object.assign({headers:{apikey:SB_KEY, Authorization:"Bearer " + SB_KEY}}, opt)); p.catch(()=>{}); EARLY.set(u, p); };
    const list = (table, cols, order, pages) => { for(let i = 0; i < pages; i++) ask(table + "?" + new URLSearchParams({select:cols, order:order.map(c=>c + ".asc").join(","), offset:i * 1000, limit:1000})); };
    ask("rpc/catalog_changes", {method:"POST", body:'{"p_since":null}', headers:{apikey:SB_KEY, Authorization:"Bearer " + SB_KEY, "Content-Type":"application/json"}}); // the time, before the lists
    list("venues", VENUE_FIRST, ["seed", "name", "id"], 3); list("events", EV_COLS, ["event_date", "id"], 3);
    list("acts", ACT_COLS, ["name", "id"], 1); list("taxis", TAXI_COLS, ["name", "id"], 1);
  }
}catch(e){}
