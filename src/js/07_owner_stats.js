/* ===== Owner stats ("Your stats" in owner tools): views, followers, favourites, going and plans (my_insights, migration 025) ===== */
// Views are counted once per profile per browser session, without saying who looked. Owners and admins looking at their own profile aren't counted.
s.ins = {}; s.ost = {};
function logViewOnce(){
  const src0 = s.vsrc; s.vsrc = null;
  if(!sb || !s.view) return;
  const kind = s.view==="bar" ? "venue" : s.view==="act" ? "act" : s.view==="taxi" ? "taxi" : null; if(!kind) return;
  const id = s.id, k = "cn-v:" + kind + ":" + id, src = src0 || visitSource();
  if(ownOrAdmin(kind, id)) return;
  try{ if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); }catch(err){}
  sb.rpc("log_view", {p_kind:kind, p_target:id, p_src:src}).then(()=>{}, ()=>{});
}
const ownOrAdmin = (kind, id) => isAdm() || (kind==="venue" && s.owner[id]==="verified") || (kind==="act" && s.aown[id]==="verified") || (kind==="taxi" && s.town[id]==="verified");
// Where the visitor came from, for the owner's "Where visitors found you" (only counts are kept)
function visitSource(){
  const p = s.stack[s.stack.length - 1]; if(!p) return "other";
  if(p.view) return ({search:"search", show:"show", plan:"plan", splan:"plan", acct:"account", bar:"profile", act:"profile", taxi:"profile"})[p.view] || "other";
  return ({map:"map", bars:"bars", tonight:"shows", acts:"acts", cal:"calendar"})[p.tab] || "other";
}
// Taps on a profile's own buttons (call, directions, website, booking, social, share). Once per visit each, owners and admins not counted.
function logTap(kind, id, action){
  if(!sb || !kind || !id || ownOrAdmin(kind, id)) return;
  const k = "cn-t:" + kind + ":" + id + ":" + action;
  try{ if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); }catch(err){}
  sb.rpc("log_tap", {p_kind:kind, p_target:id, p_action:action}).then(()=>{}, ()=>{});
}
app.addEventListener("click", e=>{
  const sh = e.target.closest("[data-share]");
  if(sh){ const m = {bar:"venue", act:"act", taxi:"taxi"}[sh.dataset.share]; if(m) logTap(m, sh.dataset.id, "share"); return; }
  const a = e.target.closest("[data-tap]"); if(!a) return;
  let action = a.dataset.tap;
  if(action==="link"){ const l = linkLabel(a.getAttribute("href") || ""); action = l==="Google Maps" ? "directions" : l==="WhatsApp" ? "book" : l.includes(".") || l==="Website" ? "website" : "social"; }
  let kind, id;
  if(a.dataset.tapfor){ const i = a.dataset.tapfor.indexOf(":"); kind = a.dataset.tapfor.slice(0, i); id = a.dataset.tapfor.slice(i + 1); }
  else { kind = {bar:"venue", act:"act", taxi:"taxi"}[s.view]; id = s.id; }
  if(kind) logTap(kind, id, action);
}, true);
const nTxt = (n, one, many) => `${n} ${n===1 ? one : many}`;
function viewsChart(daily, cap){
  if(!daily.length) return "";
  const max = Math.max(1, ...daily.map(x=>x.n)), H = 72, long = daily.length > 31;
  const lbl = d => new Date(d + "T12:00:00").toLocaleDateString("en-GB", long ? {day:"numeric", month:"short"} : {weekday:"short", day:"numeric"});
  const cols = daily.map(x=>{ const h = x.n ? Math.max(3, Math.round(x.n / max * H)) : 0;
    return `<span class="ibar" data-tip="${lbl(x.day)}: ${nTxt(x.n, "view", "views")}" style="height:${H}px"><span style="height:${h}px"></span></span>`; }).join("");
  const table = `<table class="itable"><caption class="sr-only">Profile views per day, ${cap || "last 14 days"}</caption><thead><tr><th scope="col">Day</th><th scope="col">Views</th></tr></thead><tbody>${daily.map(x=>`<tr><td>${lbl(x.day)}</td><td>${x.n}</td></tr>`).join("")}</tbody></table>`;
  return `<div class="ichart" aria-hidden="true"><div class="icols"${long ? ` style="gap:1px"` : ""}>${cols}</div><div class="iaxis"><span>${lbl(daily[0].day)}</span><span>Today</span></div><p class="iy">Busiest day: ${max} ${max===1 ? "view" : "views"}</p></div>
    <details class="ifold"><summary>Show views as a table</summary>${table}</details>`;
}
const STATS_FROM = "2026-12-09"; // where visitors came from, taps and busy hours are counted from this day
const SRC_LBL = {map:"The map", search:"Search", shows:"The Events list", bars:"The bars list", acts:"The acts list", calendar:"The calendar", profile:"Another bar or act’s page", show:"A show’s page", plan:"A night plan", link:"A link someone shared", qr:"Your QR code", push:"A phone notification", notification:"A notification in the app", account:"Their saved and followed list", other:"Somewhere else in the app"};
const TAP_LBL = {call:"Called you", directions:"Asked for directions", website:"Opened your website", book:"Tapped Book a table", social:"Opened your social pages", share:"Shared your profile"};
const DOW = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const HOUR_BANDS = [["Morning (6am–noon)", [6,7,8,9,10,11]], ["Afternoon (noon–5pm)", [12,13,14,15,16]], ["Early evening (5–8pm)", [17,18,19]], ["Evening (8–11pm)", [20,21,22]], ["Late (11pm–2am)", [23,0,1]], ["Small hours (2–6am)", [2,3,4,5]]];
const perTrend = (now, prev, days) => !now && !prev ? "" : now>prev ? `↑ ${now-prev} more than the ${days} days before` : now<prev ? `↓ ${prev-now} fewer than the ${days} days before` : `Same as the ${days} days before`;
// Horizontal bars with the label and number written out, so nothing depends on the bar itself
function hbars(rows, label, opts){
  rows = rows.filter(r=>r.n>0 || (opts && opts.keepZero));
  if(!rows.length) return "";
  if(!(opts && opts.keepOrder)) rows.sort((a,b)=>b.n-a.n);
  const max = Math.max(1, ...rows.map(r=>r.n)), tot = rows.reduce((a,r)=>a+r.n, 0);
  return `<ul class="hbl" aria-label="${label}">${rows.map(r=>`<li><span>${r.label}</span><span class="hbl-t" aria-hidden="true"><span style="width:${r.n ? Math.max(2, Math.round(r.n/max*100)) : 0}%"></span></span><b>${r.n}${tot ? `<span class="muted" style="font-weight:400"> · ${Math.round(r.n/tot*100)}%</span>` : ""}</b></li>`).join("")}</ul>`;
}
// Who the audience is: group totals from members' private "About you" answers (migration 066)
s.aud = {}; s.audW = "visitors";
function audienceHtml(kind, id, days){
  const a = cached(s.aud, kind + ":" + id + ":" + days, "audience_stats", {p_kind:kind, p_target:id, p_days:days});
  const groups = kind==="act" ? [["visitors","Verified stays on your show nights"],["going","Going to your shows"],["followers","Followers"]] : [["visitors","People with a verified stay"],["followers","Followers"]];
  const w = groups.some(g=>g[0]===s.audW) ? s.audW : "visitors";
  const chips = `<div class="chips" role="group" aria-label="Which people">${groups.map(([k,l])=>`<button data-audw="${k}" class="${w===k?"on":""}" aria-pressed="${w===k}">${l}</button>`).join("")}</div>`;
  const intro = `<p class="muted">From members’ private “About you” answers. You only ever see totals for groups of at least 5 people who answered, never who anyone is. ${w==="followers" ? "Everyone following you now." : `People from the last ${days} days.`}</p>`;
  let body;
  if(a.state==="loading") body = `<p class="muted" role="status">Loading…</p>`;
  else if(a.state==="error") body = `<p class="muted">This couldn’t be loaded.</p>`;
  else {
    const g = a.d[w] || {};
    if(g.hidden) body = `<p class="muted">${g.answered ? `${g.answered} of ${g.people} ${g.people===1 ? "person has" : "people have"} answered so far.` : `${nTxt(g.people || 0, "person", "people")} in this group.`} It shows once at least 5 people have answered, so nobody can be picked out.</p>`;
    else {
      const ord = q => DEMO_Q[q][1].map(x=>x[0]).concat("few");
      const bars_ = (q, label) => { const c = g[q] || {}; const rows = ord(q).filter(v=>c[v]).map(v=>({label:demoLbl(q, v), n:+c[v]})); return rows.length ? `<h4 style="margin:12px 0 4px">${label}</h4>` + hbars(rows, label, {keepOrder:true}) : ""; };
      body = `<p>${g.answered} of ${nTxt(g.people, "person", "people")} answered.</p>${bars_("age_band", "Age")}${bars_("gender", "Gender")}${bars_("lives", "Where they live")}${bars_("from_country", "Visitors from abroad: where they’re from")}`;
    }
  }
  return `<h3 style="margin-top:16px">Who your audience is</h3>${chips}${intro}${body}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-audw]"); if(b){ s.audW = b.dataset.audw; render(true); } });
// One cache for every owner-stats lookup: {state:"loading"|"ready"|"error", d, at}. Numbers already on screen stay
// there while they refresh quietly in the background (every 2 minutes by default), so pages never flash back to
// "Loading…" (dev note 26). A lookup that hangs is retried after 30 seconds.
function cached(store, key, fn, args, maxAge){
  const o = store[key], now = Date.now();
  if(o && (o.state==="loading" || o.busy) && now - (o.t0 || now) < 30000) return o;
  if(o && o.state!=="loading" && !o.busy && now - (o.at || 0) < (maxAge || 120000)) return o;
  if(!sb) return (store[key] = {state:"error", at:now});
  const old = o && o.state==="ready" ? o : null, tok = {};
  store[key] = old ? Object.assign(old, {busy:true, t0:now, tok}) : {state:"loading", at:now, t0:now, tok};
  const done = (data, error) => {
    const cur = store[key]; if(!cur || cur.tok!==tok) return; // a newer lookup has started since
    store[key] = error ? (old ? Object.assign(old, {busy:false, at:Date.now()}) : {state:"error", at:Date.now()}) : {state:"ready", d:data, at:Date.now()};
    render(true);
  };
  sb.rpc(fn, args).then(({data, error})=>done(data, error), err=>done(null, err || true));
  return store[key];
}
// The first sentence of a message, for one-line summaries
const lc1 = t => t ? t[0].toLowerCase() + t.slice(1) : "";
const firstSentence = t => { t = String(t || "").replace(/<[^>]+>/g, ""); const m = t.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : t).trim(); };
const shortTrend = (now, prev) => !now && !prev ? "" : now>prev ? `↑ ${now-prev} on the week before` : now<prev ? `↓ ${prev-now} on the week before` : "Same as the week before";
// "When…" sections: day of the week and time of day, for views, check-ins and verified stays
function whenData(wd, hrs){
  const dayRows = DOW.map((l,i)=>({label:l, n:+((wd || {})[i+1] || 0)}));
  const hourRows = HOUR_BANDS.map(([l,hs])=>({label:l, n:hs.reduce((a,h)=>a + +((hrs || {})[String(h).padStart(2,"0")] || 0), 0)}));
  return {dayRows, hourRows, busyDay:dayRows.reduce((a,b)=>b.n>a.n ? b : a), busyHour:hourRows.reduce((a,b)=>b.n>a.n ? b : a)};
}
function whenBody(title, wd, hrs, noun, tip){
  const w = whenData(wd, hrs); if(!w.busyDay.n) return "";
  return `<p>Most ${noun} come on <b>${w.busyDay.label}</b>${w.busyHour.n ? `, mostly in the <b>${w.busyHour.label.toLowerCase()}</b>` : ""}.${tip ? " " + tip : ""}</p>` + hbars(w.dayRows, `${title}: by day of the week`, {keepOrder:true, keepZero:true}) + (w.busyHour.n ? hbars(w.hourRows, `${title}: by time of day`, {keepOrder:true, keepZero:true}) : "");
}
const whenSum = (wd, hrs) => { const w = whenData(wd, hrs); return w.busyDay.n ? `Busiest: ${w.busyDay.label}${w.busyHour.n ? ", " + w.busyHour.label.replace(/ \(.*\)$/, "").toLowerCase() : ""}` : ""; };
// Which part of the stats page each insight sits in. Keys are also favourite-stat keys saved on accounts: never rename one.
const STAT_GROUPS = [["cust", "Your customers"], ["shows", "Your shows"], ["deals", "Your deals"], ["found", "How people find you"], ["rep", "Reviews and how you compare"]];
const SEC_GROUP = {audience:"cust", loyalty:"cust", stay_len:"cust", flow:"cust", when_checkins:"cust", when_stays:"cust", fans:"cust", pull:"cust",
  shows_effect:"shows", best_bars:"shows", next_shows:"shows", past_shows:"shows", plan_pos:"shows", cancels:"shows", bookings:"shows",
  deals:"deals", deal_effect:"deals", funnel:"found", sources:"found", tapped:"found", when_views:"found", review_talk:"rep", district:"rep", report_card:"rep"};
const DST_ALIAS = {views_chart:"views"}; // old favourite keys
// Everything on the stats pages comes from here. T = the key numbers (tiles), S = the insight sections. Each has a key
// (its favourite-stat key and the name of its own page) and a one-line summary for the stats page.
// lite = key numbers only (the dashboard home), so the home page doesn't fetch every insight.
function statModel(kind, id, days, lite){
  const o = cached(s.ost, kind + ":" + id + ":" + days, "owner_stats", {p_kind:kind, p_target:id, p_days:days});
  if(o.state!=="ready") return {state:o.state, days};
  const d = o.d, x = cached(s.ins, kind + ":" + id, "my_insights", {p_kind:kind, p_target:id}), snap = x.state==="ready" ? x.d : null;
  const T = [], S = [], v = kind==="venue";
  const tile = (k, big, label, sub, now, prev) => T.push({k, big, label, sub, short:now==null ? sub : shortTrend(now, prev)});
  const sec = (k, title, body, empty, sum) => S.push({k, title, body:body || `<p class="muted">${empty}</p>`, sum:body ? (sum || "") : firstSentence(empty), empty:!body});
  if(v && d.checkins!=null){
    tile("checkins", d.checkins, d.checkins===1 ? "check-in" : "check-ins", perTrend(d.checkins, d.checkins_prev, days), d.checkins, d.checkins_prev);
    tile("stays", d.stays, d.stays===1 ? "verified stay" : "verified stays", (d.checkins ? `${Math.round(100 * Math.min(d.stays, d.checkins) / d.checkins)}% of check-ins. ` : "") + perTrend(d.stays, d.stays_prev, days), d.stays, d.stays_prev);
  }
  if(kind==="act" && d.stays!=null) tile("stays", d.stays, d.stays===1 ? "verified stay at your shows" : "verified stays at your shows", perTrend(d.stays, d.stays_prev, days), d.stays, d.stays_prev);
  if(kind==="act") tile("going", d.going, (d.going===1 ? "person" : "people") + " said they’re going", perTrend(d.going, d.going_prev, days), d.going, d.going_prev);
  tile("views", d.views, d.views===1 ? "profile view" : "profile views", perTrend(d.views, d.views_prev, days), d.views, d.views_prev);
  if(kind!=="taxi") tile("followers", "+" + d.followers_new, d.followers_new===1 ? "new follower" : "new followers", `${nTxt(d.followers, "follower", "followers")} in total`, d.followers_new, d.followers_prev);
  if(v) tile("going", d.going, (d.going===1 ? "person" : "people") + " said they’re going", perTrend(d.going, d.going_prev, days), d.going, d.going_prev);
  tile("taps", d.taps, d.taps===1 ? "tap on your buttons" : "taps on your buttons", perTrend(d.taps, d.taps_prev, days), d.taps, d.taps_prev);
  if(snap && kind==="taxi") tile("plans", +snap.plans || 0, +snap.plans===1 ? "night plan gets home with you" : "night plans get home with you", "Coming up");
  if(kind==="taxi"){ const rb = (TREC[id] || []).filter(v=>bars[v]).length;  // the same list the Recommended page shows
    tile("recommended", rb, rb===1 ? "bar recommends you" : "bars recommend you", "Bars that trust you with their customers"); }
  if(kind!=="taxi"){
    const rv = v ? vRev(id) : aRev(id), g = agg(rv), since = addDays(TODAY, 1 - days), nNew = rv.filter(r=>r.date>=since).length;
    tile("reviews", g ? fmtV(g.avg) + " ★" : "–", g ? aggTxt(g) : "no reviews yet", nNew ? `${nNew} new in the last ${days} days` : `None new in the last ${days} days`);
    if(v && d.deal_used!=null) tile("deal_used", d.deal_used, d.deal_used===1 ? "deal code used" : "deal codes used", `${nTxt(d.deal_codes || 0, "code", "codes")} given out. ${perTrend(d.deal_used, d.deal_used_prev, days)}`, d.deal_used, d.deal_used_prev);
    if(snap && v) tile("plans", snap.plans, snap.plans===1 ? "night plan coming up" : "night plans coming up", "Plans people made that include you");
    tile("favourites", "+" + d.favourites_new, "saved you as a favourite", `${d.favourites} in total`);
    tile("calendars", d.calendars, d.calendars===1 ? "show added to a calendar" : "shows added to calendars", "");
  }
  if(lite) return {state:"ready", d, snap, T, S, days};
  // Insight sections, in the order they appear in their group
  if(kind!=="taxi"){
    sec("audience", "Who your audience is", audienceHtml(kind, id, days).replace(/^<h3[^>]*>[^<]*<\/h3>/, ""), "", audSum(kind, id, days));
    if(v && d.ci_hours){ sec("when_checkins", "When people check in", whenBody("When people check in", d.ci_weekdays, d.ci_hours, "check-ins", ""), "No check-ins in this period yet.", whenSum(d.ci_weekdays, d.ci_hours));
      sec("when_stays", "When people confirm they stayed", whenBody("When people confirm they stayed", d.st_weekdays, d.st_hours, "verified stays", "That’s 15 minutes or more after they checked in."), "No verified stays in this period yet.", whenSum(d.st_weekdays, d.st_hours)); }
    if(kind==="act" && d.st_hours) sec("when_stays", "When people confirm they stayed at your shows", whenBody("When people confirm they stayed", d.st_weekdays, d.st_hours, "verified stays", ""), "No verified stays on your show nights in this period yet.", whenSum(d.st_weekdays, d.st_hours));
    staySection(kind, id, days, sec); planSection(kind, id, days, sec); plusSections(kind, id, days, sec);
    sec("cancels", "📅 Cancelled shows", relBody(kind, id), "", relSum(kind, id));
    const ps = d.past_shows || [];
    sec("past_shows", "Your recent shows", ps.length ? ps.map(e=>`<div class="row"><span><b>${fmt(e.date)}</b> · ${esc(e.title)}</span><span class="muted" style="flex:none">${nTxt(e.going, "person", "people")} going</span></div>`).join("") : "", `No shows in the last ${days} days.`,
      `${nTxt(ps.length, "show", "shows")}, ${nTxt(ps.reduce((a,e)=>a + (+e.going || 0), 0), "person", "people")} going in all`);
    if(snap){ const ns = snap.shows || [];
      sec("next_shows", "Your next shows", ns.length ? `<p class="muted">The next 30 days. “Going” people get a reminder an hour before.</p>` + ns.map(e=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>${fmt(e.date)}</b> · ${esc(e.title)}</span><span class="muted">${nTxt(e.going, "person", "people")} going · in ${nTxt(e.calendars, "calendar", "calendars")} · in ${nTxt(e.plans, "plan", "plans")}</span></div>`).join("") : "", "No shows in the next 30 days. Add one and people can mark themselves as going.",
        `${nTxt(ns.length, "show", "shows")} in the next 30 days, ${nTxt(ns.reduce((a,e)=>a + (+e.going || 0), 0), "person", "people")} going`); }
    if(v && d.deal_list) sec("deals", "Your deals", d.deal_list.length ? `<p class="muted">Codes given out and used in this period. Each person gets one code per deal, and each code works once.</p>` + d.deal_list.map(z=>`<div class="row"><span>${z.regulars ? "👑 " : "🍹 "}${esc(z.title)}</span><span class="muted" style="flex:none">${z.used} used of ${nTxt(z.given, "code", "codes")}</span></div>`).join("") : "", "No deal codes given out in this period. Post a deal and people can get a one-time code to show your staff.",
      `${nTxt(d.deal_list.length, "deal", "deals")}: ${d.deal_list.reduce((a,z)=>a + (+z.used || 0), 0)} of ${nTxt(d.deal_list.reduce((a,z)=>a + (+z.given || 0), 0), "code", "codes")} used`);
    sec("report_card", "📋 Monthly report card", `<div id="rcard">${reportCardHtml(kind, id)}</div>`, "", rcSum(kind, id));
  }
  const src = hbars(Object.entries(d.sources || {}).map(([k,n])=>({label:SRC_LBL[k] || SRC_LBL.other, n})), "Where visitors found you");
  const early = addDays(TODAY, 1 - days) < STATS_FROM ? `<p class="muted">Counted from ${fmt(STATS_FROM)}, when these numbers started.</p>` : "";
  const topOf = obj => Object.entries(obj || {}).sort((a,b)=>b[1]-a[1])[0];
  const ts = topOf(d.sources), tt = topOf(d.actions), sTot = Object.values(d.sources || {}).reduce((a,n)=>a + +n, 0);
  sec("sources", "Where visitors found you", src ? src + early : "", "Nothing to show yet.", ts ? `Most found you through ${lc1(SRC_LBL[ts[0]] || SRC_LBL.other)} (${Math.round(100 * ts[1] / Math.max(1, sTot))}%)` : "");
  sec("tapped", "What visitors tapped", hbars(Object.entries(d.actions || {}).map(([k,n])=>({label:TAP_LBL[k] || k, n})), "What visitors tapped"), v ? "Nobody has tapped Directions, Call, Book or your links yet in this period." : "Nobody has tapped your links or Share yet in this period.",
    tt ? `${TAP_LBL[tt[0]] || tt[0]}: ${nTxt(+tt[1], "time", "times")}` : "");
  sec("when_views", "When people look at you", whenBody("When people look at you", d.weekdays, d.hours, "views", "Posting a show or a deal just before then gets it seen by the most people."), "Not enough views yet to tell.", whenSum(d.weekdays, d.hours));
  return {state:"ready", d, snap, T, S, days};
}
// The old owner-tools card (only reachable by URL now): point to the stats pages
function insightsHtml(kind, id){ return `<p>Your stats have their own pages now, with every number explained.</p><button class="cta" data-biz="stats">📊 Open your stats</button>`; }
const audSum = (kind, id, days) => { const a = s.aud[kind + ":" + id + ":" + days]; if(!a || a.state!=="ready") return "Age, gender and where people come from";
  const g = a.d.visitors || {}; if(g.hidden || !g.answered) return "Shows once at least 5 people have answered";
  const top = Object.entries(g.age_band || {}).filter(([k])=>k!=="few").sort((x,y)=>y[1]-x[1])[0];
  return top ? `Most are ${demoLbl("age_band", top[0])} · ${g.answered} answered` : `${g.answered} answered`; };
const relSum = (kind, id) => { const r = s.rel[kind + ":" + id]; if(!r || r.loading || r.err) return "Which shows were cancelled, when and by whom";
  const tot = +r.total || 0, late = +r.late || 0;
  return !tot ? "No shows in the last 12 months yet" : late ? `${nTxt(late, "show", "shows")} of ${tot} cancelled in 12 months` : `All ${tot} went ahead or are still on`; };
const rcSum = (kind, id) => { const m = ((s.rcSel || {})[kind + ":" + id]) || monthStart(-1), o = s.rc[kind + ":" + id + ":" + m];
  return o && o.state==="ready" ? `${monthName(m)}: ${nTxt(+o.d.stays || 0, "verified stay", "verified stays")}, ${nTxt(+o.d.followers_new || 0, "new follower", "new followers")}` : "Your month in one picture you can share"; };
// Favourite stats: kept on the owner's account (084), so they follow them to any phone
s.favSt = null;
function favStats(){
  if(s.favSt===null && sb && s.acct){ s.favSt = []; sb.rpc("my_fav_stats").then(({data, error})=>{ if(!error && Array.isArray(data)){ s.favSt = data; render(true); } }); }
  return s.favSt || [];
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-favstat]"); if(!b || !s.acct) return;
  // An older saved key (views_chart) means the same page as its new key (views): treat them as one, or the star could never be switched off
  const k = b.dataset.favstat, cur = favStats(), same = x => (DST_ALIAS[x] || x)===(DST_ALIAS[k] || k);
  const next = cur.some(same) ? cur.filter(x=>!same(x)) : cur.concat(k);
  s.favSt = next; render(true);
  const {data, error} = await sb.rpc("set_fav_stats", {p_keys:next});
  if(error){ s.favSt = cur; toolNote("Not saved", "Your favourite stats couldn’t be saved. Please try again."); render(true); } else if(Array.isArray(data)){ s.favSt = data; }
});
app.addEventListener("click", e=>{ const p = e.target.closest("[data-stp]"); if(p){ s.stp = +p.dataset.stp; render(true); return; } if(e.target.closest("[data-ins]")){ const kind = s.view==="bar" ? "venue" : s.view==="taxi" ? "taxi" : "act"; delete s.ins[kind + ":" + s.id]; delete s.ost[kind + ":" + s.id + ":" + (s.stp || 7)]; render(true); } });

/* ===== More owner stats (093): which shows work, customer flow, loyalty, deals, reviews, district, plans; acts: pull, best bars, fans ===== */
s.oip = {}; s.rc = {};
const vName = id => bars[id] ? esc(plain(bars[id].name)) : "Another bar";
const avgTxt = v => v==null ? "–" : fmtV(v);
function plusSections(kind, id, days, sec){
  const o = cached(s.oip, kind + ":" + id + ":" + days, "owner_insights_plus", {p_kind:kind, p_id:id, p_days:days});
  if(o.state!=="ready"){ sec("more_loading", "More stats", o.state==="error" ? `<p class="muted">These stats couldn’t be loaded.</p>` : `<p class="muted" role="status">Loading…</p>`, "", o.state==="error" ? "Couldn’t be loaded" : "Loading…"); return; }
  const d = o.d, row = (l, r) => `<div class="row"><span>${l}</span><span class="muted" style="flex:none;text-align:right">${r}</span></div>`;
  const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
  // Views turning into actions
  const f = d.funnel || {};
  sec("funnel", "From looking to going", f.views ? `<p class="muted">What happened after people looked at your page in the last ${days} days.</p>` +
    hbars([{label:"Looked at your page", n:+f.views}, {label:"Followed you", n:+f.follows}, {label:"Said they’re going to a show", n:+f.going}, {label:kind==="venue" ? "Verified a stay" : "Verified a stay at your shows", n:+f.stays}], "From looking to going", {keepOrder:true, keepZero:true}) +
    `<p>${pct(f.follows, f.views)} of views led to a follow, and ${pct(f.going, f.views)} to someone saying they’re going.</p>` : "", `No page views in the last ${days} days yet.`,
    `${nTxt(+f.views || 0, "view", "views")} → ${nTxt(+f.follows || 0, "follow", "follows")} → ${nTxt(+f.stays || 0, "verified stay", "verified stays")}`);
  // Bookings
  const b = d.bookings || {}, bt = (+b.sent || 0) + (+b.received || 0);
  sec("bookings", "Booking requests", bt ? row("Sent by you", b.sent) + row(kind==="venue" ? "Sent to you by acts" : "Sent to you by bars", b.received) + row("Confirmed", b.confirmed) + row("Declined", b.declined) + row("Still waiting", b.pending) + row("Cancelled", b.cancelled) +
    row("How long you take to answer", b.my_hours==null ? "Not enough answers yet" : fmtV(b.my_hours) + " hours on average") + row(kind==="venue" ? "How long acts take to answer you" : "How long bars take to answer you", b.their_hours==null ? "Not enough answers yet" : fmtV(b.their_hours) + " hours on average") +
    `<p class="muted">Answer times are counted from 11 December 2026, when we started recording them.</p>` : "", `No booking requests in the last ${days} days.`,
    `${nTxt(bt, "request", "requests")}: ${b.confirmed} confirmed, ${b.pending} waiting`);
  if(kind==="venue"){
    const se = d.shows_effect || {};
    sec("shows_effect", "Which nights bring people in", (se.act_nights || se.event_nights) ? `<p class="muted">Average verified stays per night in the last ${days} days.</p>` +
      row(`🎤 Nights with an act (${se.act_nights})`, avgTxt(se.act_avg) + " a night") + row(`🎱 Nights with an event but no act (${se.event_nights})`, avgTxt(se.event_avg) + " a night") + row(`Nights with nothing on (${se.plain_nights})`, avgTxt(se.plain_avg) + " a night") +
      ((d.top_acts || []).length ? `<h4>Your acts, last 12 months</h4>` + d.top_acts.map(a=>row(`${esc(a.name)} · ${nTxt(a.shows, "show", "shows")}`, `${avgTxt(a.stays)} stays · ${avgTxt(a.going)} going, on average`)).join("") : "") +
      ((d.top_kinds || []).length ? `<h4>By kind of act</h4>` + d.top_kinds.map(k=>row(`${esc(TAG_A[k.tag] || k.tag)} · ${nTxt(k.nights, "night", "nights")}`, avgTxt(k.stays) + " stays a night")).join("") : "") : "", `No shows or events in the last ${days} days.`,
      `Act nights: ${avgTxt(se.act_avg)} stays a night · nights with nothing on: ${avgTxt(se.plain_avg)}`);
    const fl = d.flow || {};
    sec("flow", "Where your customers go before and after", fl.people ? `<p class="muted">From verified stays in the last 12 months. A bar only shows when 3 or more of your customers went there the same night, so nobody can be picked out.</p>` +
      `<p>${nTxt(fl.with_other, "person", "people")} of ${fl.people} also verified a stay at another bar the same night.</p>` +
      ((fl.before || []).length ? `<h4>Before coming to you</h4>` + fl.before.map(x=>row(vName(x.id), nTxt(x.n, "person", "people"))).join("") : "") +
      ((fl.after || []).length ? `<h4>After leaving you</h4>` + fl.after.map(x=>row(vName(x.id), nTxt(x.n, "person", "people"))).join("") : "") +
      (!(fl.before || []).length && !(fl.after || []).length ? `<p class="muted">No other bar has 3 or more of your customers yet.</p>` : "") : "", "No verified stays in the last 12 months yet.",
      `${fl.with_other} of ${fl.people} also went to another bar the same night`);
    const ly = d.loyalty || {};
    sec("loyalty", "New and returning customers", ly.people || ly.cohort ? (ly.people ? `<p>In the last ${days} days, <b>${ly.new}</b> ${ly.new===1 ? "was a first visit" : "were first visits"} and <b>${ly.returning}</b> ${ly.returning===1 ? "was someone coming back" : "were people coming back"}.</p>` + hbars([{label:"First time", n:+ly.new}, {label:"Coming back", n:+ly.returning}], "New and returning", {keepOrder:true, keepZero:true}) : "") +
      (ly.cohort ? `<p>Of the ${nTxt(ly.cohort, "person", "people")} whose first visit was 1–4 months ago, <b>${ly.came_back}</b> (${pct(ly.came_back, ly.cohort)}) came back within 30 days.</p>` : "") : "", `No verified stays in the last ${days} days yet.`,
      ly.people ? `${nTxt(+ly.new, "first visit", "first visits")}, ${ly.returning} coming back` : `${pct(ly.came_back, ly.cohort)} of new customers came back`);
    const de = d.deal_effect || [];
    sec("deal_effect", "Did your deals work?", de.length ? `<p class="muted">Verified stays per day during each deal’s hours, against the same days and hours in the 4 weeks before it started. Other things change too, like the weather, so treat it as a guide.</p>` +
      de.map(x=>{ const up = x.before ? Math.round(100 * (x.during - x.before) / x.before) : null;
        return row(`🍹 ${esc(x.title)} · ${nTxt(x.days, "day", "days")} · ${nTxt(x.used, "code used", "codes used")}`, `${fmtV(x.during)} a day vs ${fmtV(x.before)} before${up==null ? "" : up>0 ? ` · <b>up ${up}%</b>` : up<0 ? ` · down ${-up}%` : " · no change"}`); }).join("") : "", `No deals ran in the last ${days} days.`,
      `${nTxt(de.length, "deal", "deals")} compared with the weeks before`);
    const rt = d.review_talk || {}, asp = Object.entries(rt.aspects || {}), ASP = {atmosphere:"Atmosphere", music:"Music", drinks:"Drinks", service:"Service", price:"Price", clean:"Cleanliness"};
    sec("review_talk", "What your reviews say", rt.count ? `<p class="muted">From ${nTxt(rt.count, "review", "reviews")} in the last 12 months.</p>` +
      (asp.length ? `<h4>Scores out of 5</h4>` + asp.sort((a,b)=>b[1]-a[1]).map(([k,v])=>row(ASP[k] || esc(k), fmtV(v))).join("") : "") +
      (Object.keys(rt.by_day || {}).length ? `<h4>Rating by night of the visit</h4>` + [1,2,3,4,5,6,0].filter(i=>rt.by_day[i]).map(i=>row(DOW[(i+6)%7], `${fmtV(rt.by_day[i].avg)} ★ from ${nTxt(rt.by_day[i].n, "review", "reviews")}`)).join("") : "") +
      ((rt.words || []).length ? `<h4>Words people use most</h4><p>${rt.words.map(w=>`<span style="display:inline-block;margin:2px;padding:2px 8px;border:1px solid var(--line, #444);border-radius:999px">${esc(w.w)} <span class="muted">×${w.n}</span></span>`).join(" ")}</p>` : "") : "", "No reviews in the last 12 months yet.",
      asp.length ? `Best scored: ${ASP[asp[0][0]] || esc(asp[0][0])} (${fmtV(asp[0][1])} out of 5)` : `From ${nTxt(rt.count, "review", "reviews")}`);
    const di = d.district || {};
    sec("district", `You and other bars in ${esc(di.name || "your district")}`, di.bars ? `<p class="muted">Compared with the average of ${di.bars} bars in ${esc(di.name)}. Other bars are never named.</p>` +
      row(`Verified stays, last ${days} days`, `You: <b>${di.my_stays}</b> · average: ${avgTxt(di.stays_avg)}`) +
      row("Rating, last 12 months", `You: <b>${di.my_rating==null ? "no reviews" : fmtV(di.my_rating)}</b> · average: ${di.rating_avg==null ? "–" : fmtV(di.rating_avg)}`) +
      row(`People going per show, last ${days} days`, `You: <b>${avgTxt(di.my_going)}</b> · average: ${avgTxt(di.going_avg)}`) : "", "Not enough bars in your district to compare yet.",
      `Your verified stays: ${di.my_stays} · district average: ${avgTxt(di.stays_avg)}`);
  } else {
    const p = d.pull || {};
    sec("pull", "How many people you bring in", p.shows ? `<p>At your ${nTxt(p.shows, "show", "shows")} in the last ${days} days, an average of <b>${avgTxt(p.stays)}</b> ${+p.stays===1 ? "person" : "people"} verified a stay and <b>${avgTxt(p.going)}</b> said they were going.</p>` +
      `<p>On other nights at the same bars, the average was <b>${avgTxt(p.base)}</b> verified stays.${p.base!=null && p.stays!=null && +p.stays > +p.base ? " That’s the difference you make." : ""}</p>` : "", `No shows in the last ${days} days.`,
      `${avgTxt(p.stays)} verified stays a show · ${avgTxt(p.base)} on other nights`);
    sec("best_bars", "Your best bars", (d.best_bars || []).length ? `<p class="muted">Last 12 months, averages per show.</p>` + d.best_bars.map(x=>row(`${vName(x.id)} · ${nTxt(x.shows, "show", "shows")}`, `${avgTxt(x.stays)} stays · ${avgTxt(x.going)} going${x.rating!=null ? ` · ${fmtV(x.rating)} ★` : ""}`)).join("") : "", "No shows in the last 12 months yet.",
      (d.best_bars || []).length ? `Best: ${vName(d.best_bars[0].id)}, ${avgTxt(d.best_bars[0].stays)} stays a show` : "");
    const fa = d.fans || {};
    sec("fans", "Fans who follow you around", fa.people ? `<p class="muted">People who verified a stay at your shows in the last 12 months. Never named.</p>` +
      row("Came to at least one show", fa.people) + row("Came to 2 or more", fa.repeat) + row("Followed you to 2 or more bars", fa.multi_bar) + row("Superfans: 5 or more shows", fa.super) : "", "No verified stays at your shows in the last 12 months yet.",
      `${nTxt(+fa.people, "person", "people")}, ${fa.repeat} came back, ${nTxt(+fa.super, "superfan", "superfans")}`);
  }
}
/* ===== How long people stay (094): automatic stays only ===== */
s.stay = {};
function staySection(kind, id, days, sec){
  const o = cached(s.stay, kind + ":" + id + ":" + days, "stay_stats", {p_kind:kind, p_id:id, p_days:days});
  if(o.state!=="ready"){ sec("stay_len", "⏱ How long people stay", o.state==="error" ? `<p class="muted">This couldn’t be loaded.</p>` : `<p class="muted" role="status">Loading…</p>`, "", o.state==="error" ? "Couldn’t be loaded" : "Loading…"); return; }
  const d = o.d, row = (l, r) => `<div class="row"><span>${l}</span><span class="muted" style="flex:none;text-align:right">${r}</span></div>`;
  const note = `<p class="muted">From people who let the Cyprus Nights phone app check their stay automatically: ${d.auto} of your ${nTxt(d.stays, "verified stay", "verified stays")} in the last ${days} days${d.stays ? ` (${Math.round(100 * d.auto / d.stays)}%)` : ""}. Stays confirmed by hand only tell us people stayed at least 15 minutes, so they aren’t counted here.</p>`;
  const b = d.bands || {}, DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  sec("stay_len", "⏱ How long people stay", d.auto ? note + `<p>On average people stay <b>${durTxt(d.avg)}</b>${d.median!=null ? `, and half stay longer than ${durTxt(d.median)}` : ""}.</p>` +
    hbars([{label:"Under 1 hour", n:+b.under1}, {label:"1 to 2 hours", n:+b.h1_2}, {label:"2 to 3 hours", n:+b.h2_3}, {label:"3 hours or more", n:+b.h3plus}], "How long people stay", {keepOrder:true, keepZero:true}) +
    (Object.keys(d.by_day || {}).length ? `<h4>By night of the week</h4>` + [1,2,3,4,5,6,0].filter(i=>d.by_day[i]).map(i=>row(DAYS[i], `${durTxt(d.by_day[i].avg)} on average · ${nTxt(d.by_day[i].n, "stay", "stays")}`)).join("") : "") +
    (kind==="venue" && (d.show_n || d.plain_n) ? `<h4>Show nights and other nights</h4>` + row(`🎤 Nights with an act (${nTxt(d.show_n, "stay", "stays")})`, d.show_avg!=null ? durTxt(d.show_avg) : "–") + row(`Other nights (${nTxt(d.plain_n, "stay", "stays")})`, d.plain_avg!=null ? durTxt(d.plain_avg) : "–") : "") +
    (kind==="act" && (d.by_bar || []).length ? `<h4>At each bar on your show nights</h4>` + d.by_bar.map(x=>row(`${vName(x.id)} · ${nTxt(x.n, "stay", "stays")}`, durTxt(x.avg))).join("") : "")
    : "", `No automatic stays in the last ${days} days yet. This fills up as people use the Cyprus Nights phone app and let it check their stay automatically.`,
    d.auto ? `${durTxt(d.avg)} on average, from ${nTxt(+d.auto, "stay", "stays")} checked by the app` : "");
}
/* ===== Night plans (143): how often you're in plans, who turns up, who stays longer than planned ===== */
s.bps = {};
function planSection(kind, id, days, sec){
  const o = cached(s.bps, kind + ":" + id + ":" + days, "biz_plan_stats", {p_kind:kind, p_id:id, p_days:days}), T = "🗓️ Night plans";
  if(o.state!=="ready"){ sec("plan_pos", T, o.state==="error" ? `<p class="muted">This couldn’t be loaded.</p>` : `<p class="muted" role="status">Loading…</p>`, "", o.state==="error" ? "Couldn’t be loaded" : "Loading…"); return; }
  const d = o.d || {}, row = (l, r) => `<div class="row"><span>${l}</span><span class="muted" style="flex:none;text-align:right">${r}</span></div>`;
  const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
  const you = kind==="venue" ? "you" : "your shows";
  const any = +d.upcoming_plans || +d.past_plans;
  sec("plan_pos", T, any ? `<p class="muted">Night plans people made that include ${you}. People are never named.</p>` +
    `<h4>Coming up</h4>` + row("Plans", d.upcoming_plans) + row("People on them", d.upcoming_people) +
    `<h4>Last ${days} days</h4>` + row("Plans", d.past_plans) + row("People on them", d.past_people) +
    row("Turned up (verified a stay)", `${d.turned_up} · ${pct(+d.turned_up, +d.past_people)}`) +
    (kind==="venue" ? hbars([{label:"First stop", n:+d.first}, {label:"In the middle", n:+d.middle}, {label:"Last stop", n:+d.last}, {label:"The only stop", n:+d.only}], "Where you sit in night plans", {keepOrder:true, keepZero:true}) : "") +
    (+d.moving_on ? `<h4>When the plan was to move on afterwards</h4>` +
      row("Plans where people came and were due to move on", d.moving_on) +
      row(kind==="venue" ? "Stayed with you instead of going on" : "Stayed on after your show instead of going on", `${d.ended_here} · ${pct(+d.ended_here, +d.moving_on)}`) +
      row("Stayed longer than planned", +d.auto_moving_on ? `${d.stayed_longer} of ${d.auto_moving_on}${d.stayed_longer_mins!=null ? ` · ${durTxt(+d.stayed_longer_mins)} extra on average` : ""}` : "–") +
      `<p class="muted">“Stayed longer than planned” only counts people whose stay the phone app checked automatically, and means more than 15 minutes past the time the plan said to go on to the next stop.</p>` +
      ((d.next_bars || []).length ? `<h4>Where plans go next</h4>` + d.next_bars.map(x=>row(esc(x.name), nTxt(x.plans, "plan", "plans"))).join("") : "") : "")
    : "", `No night plans in the last ${days} days or coming up include ${you} yet.`,
    `${nTxt(+d.upcoming_plans || 0, "plan", "plans")} coming up · ${d.turned_up} of ${nTxt(+d.past_people || 0, "person", "people")} turned up lately`);
}
/* ===== Monthly report card ===== */
const monthStart = off => { const d = new Date(TODAY + "T12:00:00"); d.setDate(1); d.setMonth(d.getMonth() + off); return d.toISOString().slice(0, 7) + "-01"; };
async function loadRc(kind, id, m){
  const key = kind + ":" + id + ":" + m; s.rc[key] = {state:"loading"};
  const {data, error} = await sb.rpc("report_card", {p_kind:kind, p_id:id, p_month:m});
  s.rc[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()};
  render(true);
}
function rcLines(d){
  const L = [], ch = (a, b) => b ? (a>b ? ` (up from ${b})` : a<b ? ` (down from ${b})` : " (same as before)") : "";
  L.push(["🧾", `${nTxt(d.stays, "verified stay", "verified stays")}${ch(d.stays, d.stays_prev)}`]);
  if(d.best_night) L.push(["🌟", `Best night: ${fmt(d.best_night.night)}, ${nTxt(d.best_night.n, "stay", "stays")}${d.best_night.show ? ` (${plain(d.best_night.show)})` : ""}`]);
  if(d.biggest_show) L.push(["🎤", `Biggest show: ${plain(d.biggest_show.title)}, ${nTxt(d.biggest_show.going, "person", "people")} going`]);
  L.push(["📅", `${nTxt(d.shows, "show or event", "shows and events")}`]);
  L.push(["➕", `${nTxt(d.followers_new, "new follower", "new followers")}, ${d.followers} in total`]);
  if(d.reviews) L.push(["⭐", `${fmtV(d.rating)} from ${nTxt(d.reviews, "review", "reviews")}${d.rating_prev!=null ? ` (${+d.rating >= +d.rating_prev ? "up from" : "down from"} ${fmtV(d.rating_prev)})` : ""}`]);
  if(d.rank) L.push(["🏆", `#${d.rank} of ${d.ranked} for points in ${d.area}`]);
  return L;
}
function reportCardHtml(kind, id){
  const st = s.rcSel = s.rcSel || {}, m = st[kind + ":" + id] || monthStart(-1), key = kind + ":" + id + ":" + m, o = s.rc[key];
  if(!o) loadRc(kind, id, m);
  const chips = `<div class="chips" role="group" aria-label="Month">${[[monthStart(-1), monthName(monthStart(-1))], [monthStart(0), "This month so far"]].map(([v,l])=>`<button data-rcm="${v}" aria-pressed="${v===m}" class="${v===m ? "on" : ""}">${l}</button>`).join("")}</div>`;
  if(!o || o.state==="loading") return chips + `<p class="muted" role="status">Loading your report card…</p>`;
  if(o.state==="error") return chips + `<p class="muted">Your report card couldn’t be loaded.</p>`;
  return chips + `<ul class="rclist" aria-label="Report card for ${monthName(m)}">${rcLines(o.d).map(([i,t])=>`<li><span aria-hidden="true">${i}</span> ${esc(t)}</li>`).join("")}</ul>
    <button data-rcshare="${kind}:${id}">📸 Share as a picture</button>`;
}
app.addEventListener("click", e=>{
  const c = e.target.closest("[data-rcm]"); if(!c) return;
  const kind = bizKindHere(); if(!kind) return; s.rcSel = s.rcSel || {}; s.rcSel[kind + ":" + s.id] = c.dataset.rcm; render(true);
});
s.rcShare = null;
async function makeRcImg(){
  const st = s.rcShare; if(!st) return;
  const o = s.rc[st.kind + ":" + st.id + ":" + st.m]; if(!o || o.state!=="ready"){ st.busy = false; st.err = "Load the report card first."; render(true); return; }
  try{
    await loadQR();
    const W = 1080, H = 1920, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"), L = 90, R = W - 90, name = st.kind==="venue" ? plain(bars[st.id].name) : plain(acts.find(a=>a.id===st.id).name);
    const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#22143a"); bg.addColorStop(.5, "#0B0A10"); bg.addColorStop(1, "#2b1809");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const edge = x.createLinearGradient(0, 0, W, H); edge.addColorStop(0, "#F2A541"); edge.addColorStop(1, "#9B5DE5");
    x.strokeStyle = edge; x.lineWidth = 10; x.beginPath(); x.roundRect(30, 30, W-60, H-60, 48); x.stroke();
    let y = 150;
    try{ const ic = await loadImg("icon-192.png"); x.save(); x.beginPath(); x.roundRect(L, y, 92, 92, 22); x.clip(); x.drawImage(ic, L, y, 92, 92); x.restore(); }catch(err){}
    x.fillStyle = "#F2A541"; x.font = `700 38px ${FONT}`; x.textBaseline = "middle"; x.fillText("CYPRUS NIGHTS", L + 116, y + 46); x.textBaseline = "alphabetic";
    y += 210; x.fillStyle = "#B8B2C4"; x.font = `600 46px ${FONT}`; x.fillText((st.m===monthStart(0) ? "SO FAR IN " : "") + monthName(st.m).toUpperCase(), L, y);
    x.fillStyle = "#F4F1EA"; x.font = `800 88px ${FONT}`;
    for(const ln of wrapText(x, name, R - L, 2)){ y += 100; x.fillText(ln, L, y); }
    y += 40;
    for(const [ic, t] of rcLines(o.d)){
      y += 18; x.strokeStyle = "rgba(244,241,234,.18)"; x.lineWidth = 2; x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke();
      x.font = `52px ${FONT}`; x.fillStyle = "#FFFFFF"; x.fillText(ic, L, y + 70);
      x.font = `600 40px ${FONT}`; x.fillStyle = "#F4F1EA"; const ls = wrapText(x, t, R - L - 100, 2);
      ls.forEach((ln, i)=>x.fillText(ln, L + 100, y + 64 + i*50)); y += 64 + (ls.length - 1)*50 + 22;
    }
    const url = siteUrl((st.kind==="venue" ? "bar=" : "act=") + encodeURIComponent(st.id) + "&src=qr"), qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const qrSize = 260, n = qr.getModuleCount(), qx = L, qy = H - 150 - qrSize, pad2 = 20, cell = (qrSize - pad2*2) / n;
    x.fillStyle = "#FFFFFF"; x.beginPath(); x.roundRect(qx, qy, qrSize, qrSize, 24); x.fill(); x.fillStyle = "#0B0A10";
    for(let r=0;r<n;r++) for(let q=0;q<n;q++) if(qr.isDark(r, q)) x.fillRect(qx + pad2 + q*cell, qy + pad2 + r*cell, Math.ceil(cell), Math.ceil(cell));
    x.fillStyle = "#F4F1EA"; x.font = `700 46px ${FONT}`; x.fillText("Thank you!", qx + qrSize + 50, qy + qrSize/2 - 16);
    x.fillStyle = "#B8B2C4"; x.font = `400 34px ${FONT}`; x.fillText("Scan to follow us on Cyprus Nights", qx + qrSize + 50, qy + qrSize/2 + 36);
    const blob = await new Promise(ok=>c.toBlob(ok, "image/png"));
    if(s.rcShare!==st) return;
    st.blob = blob; st.url = URL.createObjectURL(blob); st.name = name;
  }catch(err){ console.error("report card picture failed", err); st.err = "The picture couldn’t be made. Please check your connection and try again."; }
  st.busy = false; render(true);
}
function rcShareHtml(){
  const st = s.rcShare; if(!st) return "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="rcsh-h"><div class="card ach-pop"><h3 id="rcsh-h">Share your report card</h3>
    <p class="muted">A picture for your Instagram story, to thank your customers. It shows only the numbers on your report card, never who came.</p>
    ${st.err ? `<p role="alert" style="color:var(--accent)">${st.err}</p>` : st.busy || !st.url ? `<p class="muted" role="status">Making your picture…</p>` : `<img src="${st.url}" alt="Preview: ${esc(st.name)} report card for ${monthName(st.m)}" style="width:100%;max-width:280px;align-self:center;border-radius:12px">`}
    <div class="chips">${st.url ? `<button class="cta" data-rcsh="share">Share</button><span class="links"><a href="${st.url}" download="cyprus-nights-report-card.png">Download</a></span>` : ""}<button data-rcsh="close">Close</button></div></div></div>`;
}
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-rcshare]");
  if(o){ const i = o.dataset.rcshare.indexOf(":"), kind = o.dataset.rcshare.slice(0, i), id = o.dataset.rcshare.slice(i + 1);
    if(s.rcShare && s.rcShare.url) URL.revokeObjectURL(s.rcShare.url);
    s.rcShare = {kind, id, m:(s.rcSel || {})[kind + ":" + id] || monthStart(-1), busy:true}; render(true); makeRcImg(); return; }
  const g = e.target.closest("[data-rcsh]"), st = s.rcShare; if(!g || !st) return;
  if(g.dataset.rcsh==="close"){ if(st.url) URL.revokeObjectURL(st.url); s.rcShare = null; render(true); return; }
  if(g.dataset.rcsh==="share" && st.blob){
    const file = new File([st.blob], "cyprus-nights-report-card.png", {type:"image/png"});
    if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file], title:st.name + " on Cyprus Nights"}); }catch(err){} return; }
    const a = document.createElement("a"); a.href = st.url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    toolNote("Picture saved", "Your phone can’t share pictures straight from the browser, so we’ve downloaded it. Post it from your photos or downloads."); render(true);
  }
});
/* ===== Tags: what a bar offers and what an act plays. Owners tick them; everyone can filter by them ===== */
const TAG_V = {live_music:"🎸 Live music", dj:"🎧 DJ", karaoke:"🎤 Karaoke", quiz:"❓ Quiz night", sports:"⚽ Sports on TV", comedy:"😂 Comedy", dancing:"💃 Dancing",
  sea_view:"🌊 Sea view", outdoor:"🌿 Outdoor seating", happy_hour:"🍹 Happy hour", cocktails:"🍸 Cocktails", craft_beer:"🍺 Craft beer", food:"🍽 Serves food", pool_darts:"🎱 Pool or darts", lgbtq:"🏳️‍🌈 LGBTQ+ friendly", wheelchair:"♿ Wheelchair access", hotel_bar:"🏨 Hotel bar"};
const TAG_A = {rock:"Rock", pop:"Pop", party_covers:"Party covers", acoustic:"Acoustic", jazz_blues:"Jazz and blues", soul_funk:"Soul and funk", country:"Country", greek:"Greek music", latin:"Latin", electronic:"Electronic", tribute:"Tribute act", dj:"DJ", karaoke_host:"Karaoke host", quiz_host:"Quiz host", comedy:"Comedy"};
// Filter groups: within a group any ticked tag matches; across groups all must match
const TF_WHAT = ["live_music","dj","karaoke","quiz","sports","comedy","dancing"], TF_PLACE = ["sea_view","outdoor","happy_hour","cocktails","craft_beer","food","pool_darts","lgbtq","wheelchair"];
const TF_STYLE = ["rock","pop","party_covers","acoustic","jazz_blues","soul_funk","country","greek","latin","electronic","tribute"];
// Show titles are read too, so filters work before anyone has ticked tags
const TAG_RX = {live_music:/\blive\b|\bband\b|acoustic|unplugged|\bduo\b|\btrio\b|singer|guitar|gig\b/i, dj:/\bdj\b|\bdjs\b/i, karaoke:/karaoke/i, quiz:/\bquiz/i,
  sports:/football|premier league|champions league|\bmatch\b|rugby|\bf1\b|grand prix|\bufc\b|boxing|\bsports?\b|six nations/i, comedy:/comedy|stand[- ]?up/i, dancing:/danc|salsa|bachata|kizomba|\bparty\b|disco/i,
  rock:/\brock\b|metal|punk|grunge/i, pop:/\bpop\b|chart/i, party_covers:/cover|party/i, acoustic:/acoustic|unplugged/i, jazz_blues:/jazz|blues|swing/i, soul_funk:/soul|funk|motown|r&amp;b|r&b/i, country:/country|bluegrass/i,
  greek:/greek|rebetiko|bouzouki|laiko|ελλην/i, latin:/latin|salsa|bachata|reggaeton/i, electronic:/house|techno|trance|electronic|edm|drum (and|&amp;) bass/i, tribute:/tribute/i, happy_hour:/happy hour/i};
const ACT_HAS = {live_music:TF_STYLE, dj:["dj","electronic"], karaoke:["karaoke_host"], quiz:["quiz_host"], comedy:["comedy"]};
const actTags = e => actsOf(e).flatMap(id=>{ const a = acts.find(x=>x.id===id); return a && a.tags ? a.tags : []; });
function showMatches(e, t){
  const b = bars[e.bar] || {}, at = actTags(e);
  if(TF_PLACE.includes(t)) return (b.tags || []).includes(t) || (t==="happy_hour" && TAG_RX.happy_hour.test(e.title));
  if(TF_STYLE.includes(t)) return at.includes(t) || TAG_RX[t].test(e.title);
  return (ACT_HAS[t] || []).some(x=>at.includes(x)) || (TAG_RX[t] && TAG_RX[t].test(e.title)) || (!at.length && !TF_WHAT.some(w=>TAG_RX[w].test(e.title)) && (b.tags || []).includes(t));
}
s.tf = new Set();
const tfGroups = () => [TF_WHAT, TF_STYLE, TF_PLACE].map(g=>g.filter(t=>s.tf.has(t))).filter(g=>g.length);
// Your needs ("Your kind of night") hide bars and shows that lack them, unless you've chosen to show everything
s.needsOff = false;
// Refuses hide every bar that has them, and those bars' shows
const needsOn = () => !!(s.acct && (s.needs.size || s.refuses.size) && !s.needsOff);
const barRefused = k => [...s.refuses].some(t=>hasTag(k, t));
const barHasNeeds = k => [...s.needs].every(t=>hasTag(k, t)) && !barRefused(k);
const showHasNeeds = e => [...s.needs].every(t=>TF_PLACE.includes(t) ? hasTag(e.bar, t) : showMatches(e, t)) && !barRefused(e.bar);
const tfShowOk = e => tfGroups().every(g=>g.some(t=>showMatches(e, t)));
const showOk = e => (!needsOn() || showHasNeeds(e)) && tfShowOk(e);
function needNote(hidden, what){
  if(!s.acct || !(s.needs.size || s.refuses.size)) return "";
  const why = [s.needs.size ? "without what you need (" + [...s.needs].map(tagName).join(", ") + ")" : "", s.refuses.size ? "with something you refuse (" + [...s.refuses].map(tagName).join(", ") + ")" : ""].filter(Boolean).join(" or ");
  if(s.needsOff) return `<div class="card" style="flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:180px">Showing all ${what}, including those ${why}.</span><button data-needs="on">Hide them again</button></div>`;
  return hidden ? `<div class="card" style="flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:180px">Hiding ${hidden} ${what} ${why}, from “Your kind of night”.</span><button data-needs="off">Show them</button></div>` : "";
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-needs]"); if(!b) return; s.needsOff = b.dataset.needs==="off"; render(true); });
// A bar matches by its own tags, or by an upcoming show that matches
function barOk(k){
  if(needsOn() && !barHasNeeds(k)) return false;
  const gs = tfGroups(); if(!gs.length) return true;
  const tags = bars[k].tags || [], up = events.filter(e=>e.bar===k && e.date>=TODAY);
  return gs.every(g=>g.some(t=>(TF_STYLE.includes(t) ? false : tags.includes(t)) || up.some(e=>showMatches(e, t))));
}
function tfHtml(where, compact){
  const n = s.tf.size, chip = (t, l) => `<button data-tf="${t}" class="${s.tf.has(t) ? "on" : ""}" aria-pressed="${s.tf.has(t)}">${l}</button>`;
  const style = s.tf.has("live_music") || TF_STYLE.some(t=>s.tf.has(t));
  const wrap = (title, body) => compact ? `<details class="ifold" data-fold="tf:${where}" ${(("tf:" + where) in s.fold ? s.fold["tf:" + where] : n>0) ? "open" : ""}><summary>⚙ ${title}</summary>${body}</details>` : foldCard("tf:" + where, title, n>0, body);
  return wrap(`${compact ? "Filter: what kind of night?" : "What kind of night?"}${n ? ` (${n} chosen)` : ""}`, `<div class="chips" role="group" aria-label="What’s on">${TF_WHAT.map(t=>chip(t, TAG_V[t])).join("")}</div>
    ${style ? `<p class="muted" style="margin:6px 0 0">Music style</p><div class="chips" role="group" aria-label="Music style">${TF_STYLE.map(t=>chip(t, TAG_A[t])).join("")}</div>` : ""}
    <p class="muted" style="margin:6px 0 0">The place</p><div class="chips" role="group" aria-label="The place">${TF_PLACE.map(t=>chip(t, TAG_V[t])).join("")}</div>
    <p class="muted" style="margin:6px 0 0">Bars tick these on their profile, and we also read show titles. Pick several in a row to see any of them.</p>${n ? `<div class="chips"><button data-tf="__clear">Clear all</button></div>` : ""}`);
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-tf]"); if(!b) return; const t = b.dataset.tf; s.tfTouched = true;
  if(t==="__clear") s.tf.clear(); else if(s.tf.has(t)){ s.tf.delete(t); if(t==="live_music") TF_STYLE.forEach(x=>s.tf.delete(x)); } else s.tf.add(t);
  s.limit = 40; render(true); });
const tagsRow = (kind, id) => { const x = kind==="venue" ? bars[id] : acts.find(a=>a.id===id), L = kind==="venue" ? TAG_V : TAG_A; const t = (x && x.tags || []).filter(z=>L[z]);
  return t.length ? `<ul class="tagrow" aria-label="${kind==="venue" ? "What this bar offers" : "Music and style"}">${t.map(z=>`<li>${L[z]}</li>`).join("")}</ul>` : ""; };
// Owner tools tab
s.tg = null; // {key, sel:Set, busy, err}
function tagsTab(kind, id){
  const key = kind + ":" + id, x = kind==="venue" ? bars[id] : acts.find(a=>a.id===id), L = kind==="venue" ? TAG_V : TAG_A;
  if(!s.tg || s.tg.key!==key) s.tg = {key, sel:new Set(x.tags || []), busy:false, err:""};
  const g = s.tg, same = [...g.sel].sort().join()===[...(x.tags || [])].sort().join();
  return `<p class="muted">${kind==="venue" ? "Tick what your bar offers. People filter the Bars and Events lists and the night planner by these." : "Tick your music and style. People looking for, say, live rock or a quiz will find your shows."}</p>
    <div class="chips" role="group" aria-label="Tags">${Object.keys(L).map(t=>`<button data-tg="${t}" class="${g.sel.has(t) ? "on" : ""}" aria-pressed="${g.sel.has(t)}">${g.sel.has(t) ? "✓ " : ""}${L[t]}</button>`).join("")}</div>
    ${g.err ? `<p role="alert" style="color:var(--accent)">${g.err}</p>` : ""}<div class="chips" style="margin-top:8px"><button class="cta" data-tg="__save" ${g.busy || same ? "disabled" : ""}>${g.busy ? "Saving…" : same ? "Saved" : "Save tags"}</button></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-tg]"); if(!b || !s.tg) return; const t = b.dataset.tg, g = s.tg;
  if(t!=="__save"){ g.sel.has(t) ? g.sel.delete(t) : g.sel.add(t); g.err = ""; render(true); return; }
  const [kind, id] = [g.key.slice(0, g.key.indexOf(":")), g.key.slice(g.key.indexOf(":") + 1)];
  g.busy = true; render(true);
  const {data, error} = await sb.rpc("set_tags", {p_kind:kind, p_target:id, p_tags:[...g.sel]});
  g.busy = false;
  if(error){ g.err = toolErr(error); render(true); return; }
  if(kind==="venue") bars[id].tags = data || []; else { const a = acts.find(x=>x.id===id); if(a) a.tags = data || []; }
  g.sel = new Set(data || []); toolNote("Tags saved", "Your tags are live. People can now find you with the “What kind of night?” filters."); render(true);
});

/* ===== Report a problem: a discreet link on every listing; admins see reports in Admin ===== */
const RP_REASONS = {wrong_hours:"The opening hours are wrong", closed:"It has closed down", wrong_info:"The name, phone number or a link is wrong", wrong_location:"It’s in the wrong place on the map",
  show_cancelled:"This show isn’t happening", offensive:"Something offensive or inappropriate", bug:"Something isn’t working", check_in:"Checking in or confirming a visit isn’t working", account:"Something’s wrong with my account or points", suggestion:"I have a suggestion", other:"Something else",
  not_open:"It wasn’t open when it said it would be", deal_not_honoured:"They didn’t honour a deal or perk posted here", show_didnt_happen:"A listed show or event didn’t happen",
  no_show:"They didn’t turn up", profanity:"Swearing or rude words in its name, info or pictures", overcharged:"They charged more than agreed",
  unsafe:"Unsafe driving or behaviour", fake:"It’s fake, a duplicate, or pretending to be someone else", cheating:"I think they’re cheating (fake check-ins or reviews)"};
const RP_KINDS = {venue:["not_open","deal_not_honoured","show_didnt_happen","wrong_hours","closed","wrong_info","wrong_location","profanity","offensive","fake","cheating","other"],
  act:["no_show","wrong_info","profanity","offensive","fake","cheating","other"], taxi:["no_show","overcharged","unsafe","wrong_hours","closed","wrong_info","wrong_location","profanity","other"],
  show:["show_didnt_happen","show_cancelled","wrong_info","profanity","offensive","other"], member:["profanity","offensive","cheating","fake","other"], site:["bug","check_in","account","wrong_info","offensive","suggestion","other"]};
const RP_WHAT = {venue:"bar", act:"act", taxi:"taxi firm", show:"show", site:"page", member:"member"};
// Reasons about something that happened on a given night: ask when
const RP_WHEN = ["not_open","deal_not_honoured","show_didnt_happen","no_show","overcharged","unsafe"];
// Which page a footer report was sent from, in words, for the admins
function pageLabel(){
  const v = s.view, id = s.id;
  if(v==="bar" && bars[id]) return "Bar page: " + plain(bars[id].name);
  if(v==="act"){ const a = acts.find(x=>x.id===id); if(a) return "Act page: " + plain(a.name); }
  if(v==="taxi" && taxis[id]) return "Taxi page: " + plain(taxis[id].name);
  if(v==="show"){ const e = events.find(x=>x._k===id); return e ? "Show page: " + plain(e.title) + " (" + fmt(e.date) + ")" : "Show page"; }
  const V = {add:"Add a business", addact:"Add an act", plan:"Plan a night", search:"Search", splan:"Shared plan", login:"Sign in", acct:"Account page"};
  if(V[v]) return V[v];
  const T = {map:"Map tab", tonight:"Events list", bars:"Bars list", cal:"Events calendar", acts:"Acts list", admin:"Admin"};
  return T[s.tab] || "Main page";
}
// A short description of the device, to help reproduce "something isn't working"
function deviceLabel(){
  const u = navigator.userAgent, os = /iPhone|iPad/.test(u) ? "iPhone/iPad" : /Android/.test(u) ? "Android" : /Mac/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : /Linux/.test(u) ? "Linux" : "Other";
  const br = /SamsungBrowser/.test(u) ? "Samsung Internet" : /Edg\//.test(u) ? "Edge" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "other browser";
  const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? ", installed app" : "";
  return `${os}, ${br}${app}, screen ${innerWidth}×${innerHeight}`;
}
// Background details for "Report a problem": recent screens and recent errors, kept only in memory on this device
const RP_LOG = {trail:[], errs:[], last:""};
function rpTrail(){ try { const k = s.view ? s.view + (s.id ? ":" + s.id : "") : "tab:" + s.tab; if(k===RP_LOG.last) return; RP_LOG.last = k;
  RP_LOG.trail.push(new Date().toTimeString().slice(0,8) + " " + pageLabel()); if(RP_LOG.trail.length > 12) RP_LOG.trail.shift(); } catch(e){} }
function rpErr(where, msg){ RP_LOG.errs.push(new Date().toTimeString().slice(0,8) + " " + String(where).slice(0,60) + ": " + String(msg || "").slice(0,200)); if(RP_LOG.errs.length > 10) RP_LOG.errs.shift(); }
addEventListener("error", e=>rpErr("page", e.message));
addEventListener("unhandledrejection", e=>rpErr("page", e.reason && (e.reason.message || e.reason)));
if(sb){ const rpc0 = sb.rpc.bind(sb); sb.rpc = (fn, args, o) => { const q = rpc0(fn, args, o); try { const th = q.then.bind(q); q.then = (ok, bad) => th(r=>{ if(r && r.error) rpErr(fn, r.error.message); return r; }).then(ok, bad); } catch(e){} return q; }; }
async function rpPerm(name){ try { const r = await navigator.permissions.query({name}); return r.state; } catch(e){ return "unknown"; } }
// Everything useful for the admins, without the person's location
async function rpContext(){
  const ov = (s.visits || []).filter(v=>!v.conf && Date.now()-v.start < VISIT_LIMIT).map(v=>(bars[v.bar] ? plain(bars[v.bar].name) : v.bar) + ", checked in " + Math.round((Date.now()-v.start)/60000) + " min ago");
  const c = navigator.connection || {};
  return {page:pageLabel(), address:location.pathname + location.search + location.hash, screen:{view:s.view || null, tab:s.tab, id:s.id || null, district:s.dist, map:s.mapMode || null},
    signed_in:!!s.acct, display_name:s.acct ? (s.acct.username || null) : null, owner_of:s.acct ? myBiz().length : 0, admin:!!(s.acct && s.acct.admin),
    open_check_ins:ov, device:deviceLabel(), browser:navigator.userAgent.slice(0,250), pixel_ratio:devicePixelRatio, language:navigator.language, time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    local_time:new Date().toString().slice(0,33), online:navigator.onLine, connection:c.effectiveType || null, installed:!!(matchMedia("(display-mode: standalone)").matches || navigator.standalone),
    location_permission:await rpPerm("geolocation"), notifications:NP ? "app: " + NPERM : typeof Notification!=="undefined" ? Notification.permission : "not supported", push_on:!!s.pushOn,
    offline_helper:!!(navigator.serviceWorker && navigator.serviceWorker.controller), loaded:{bars:Object.keys(bars).length, events:events.length, acts:acts.length, taxis:Object.keys(taxis).length},
    recent_screens:RP_LOG.trail.slice(), recent_errors:RP_LOG.errs.slice()};
}
const RP_CTX_LABELS = [["page","Page"],["address","Address"],["signed_in","Signed in"],["display_name","Display name"],["owner_of","Businesses they run"],["open_check_ins","Check-ins waiting to be confirmed"],["device","Device"],["browser","Browser details"],["language","Language"],["time_zone","Time zone"],["local_time","Their time"],["online","Online"],["connection","Connection"],["installed","Installed as an app"],["location_permission","Location permission"],["notifications","Notifications permission"],["push_on","Phone notifications on"],["offline_helper","Offline helper running"],["loaded","Loaded"],["screen","Screen state"],["recent_screens","Recent screens"],["recent_errors","Recent errors"]];
function rpCtxHtml(c){
  const val = v => v==null || v==="" ? "–" : v===true ? "Yes" : v===false ? "No" : Array.isArray(v) ? (v.length ? `<ul style="margin:2px 0 0 18px;padding:0">${v.map(x=>`<li>${esc(String(x))}</li>`).join("")}</ul>` : "None") : typeof v==="object" ? esc(Object.entries(v).filter(([,x])=>x!=null).map(([k,x])=>k + ": " + x).join(", ")) : esc(String(v));
  return `<dl class="rp-ctx">${RP_CTX_LABELS.filter(([k])=>k in c).map(([k,l])=>`<dt>${l}</dt><dd>${val(c[k])}</dd>`).join("")}</dl>`;
}
// One tap back to the map from anywhere, however deep (hidden when already there)
const mapBtn = () => !s.view && s.tab==="map" ? "" : `<button class="hbtn mapbtn" data-home><span aria-hidden="true">🗺️</span> What’s on</button>`;
/* ===== Get the app (beta): download page, and "update ready" inside the app ===== */
// public/app/latest.json says which app version is newest; the app compares it with its own version number.
// Every version is signed with the same permanent key, so new versions install over the old one.
// The file itself can live anywhere (a GitHub release keeps the 10 MB file out of the repository); latest.json's "url" says where.
const APP_DL_DEFAULT = "/app/cyprus-nights.apk";
const appDl = () => (APP_LATEST && /^https:\/\//.test(APP_LATEST.url || "")) ? APP_LATEST.url : APP_DL_DEFAULT;
let APP_LATEST = null, APP_MINE = null;
async function checkAppVersion(){
  try{ const r = await fetch("/app/latest.json?t=" + Date.now(), {cache:"no-store"}); if(r.ok) APP_LATEST = await r.json(); }catch(err){}
  if(IN_APP){ try{ const A = window.Capacitor.Plugins.App; if(A && A.getInfo){ const i = await A.getInfo(); APP_MINE = parseInt(i.build, 10) || 1; } }catch(err){} }
  render(true);
}
const appUpdate = () => IN_APP && APP_LATEST && APP_MINE && APP_MINE < APP_LATEST.versionCode;
const supBtn = () => DONATE_URL ? `<button class="hbtn supbtn" data-support><span aria-hidden="true">🍺</span> Support us<span class="sr-only"> (opens Buy Me a Coffee)</span></button>` : "";
app.addEventListener("click", async e=>{ if(!e.target.closest("[data-support]")) return;
  if(IN_APP && window.Capacitor.Plugins.Browser){ try{ await window.Capacitor.Plugins.Browser.open({url:DONATE_URL}); return; }catch(err){} }
  window.open(DONATE_URL, "_blank", "noopener"); });
const appBtn = () => !s.acct ? "" : IN_APP ? (appUpdate() ? `<button class="hbtn appbtn" data-getapp><span aria-hidden="true">📲</span> Update the app</button>` : "")
  : `<button class="hbtn appbtn" data-getapp><span aria-hidden="true">📲</span> Get the app</button>`;
function getAppView(){
  const L = APP_LATEST, ver = L ? L.versionName : "beta", size = L && L.size ? `, ${L.size}` : "";
  const dl = `<a class="cta" href="${esc(appDl())}" download="cyprus-nights.apk" style="display:inline-block;text-decoration:none;margin-top:8px">⬇️ Download for Android (version ${esc(ver)}${esc(size)})</a>`;
  const steps = `<ol style="padding-left:20px;margin:8px 0">
      <li>Tap <b>Download</b>. If your browser warns that the file might be harmful, tap <b>Download anyway</b>.</li>
      <li>Open the file from the download notification, or from your <b>Files</b> app → <b>Downloads</b>.</li>
      <li>Android may say it can’t install apps from this source. Tap <b>Settings</b>, switch on <b>Allow from this source</b>, go back and tap <b>Install</b>.</li>
      <li>If <b>Google Play Protect</b> says it doesn’t recognise the app, tap <b>More details</b> → <b>Install anyway</b>. It says this about every app that isn’t from the Play Store yet.</li>
      <li>Open <b>Cyprus Nights</b> and sign in.</li></ol>`;
  if(IN_APP) return head() + `<h2>📲 ${appUpdate() ? "A new version of the app is ready" : "You have the latest app"}</h2>
    <div class="card">${appUpdate() ? `<p>Version ${esc(ver)} is ready. It installs over the one you have, and you stay signed in.</p>${dl}${steps}` : `<p>You’re using the newest test version. We’ll show <b>📲 Update the app</b> at the top when there’s a new one.</p>`}</div>`;
  return head() + `<h2>📲 Get the Cyprus Nights app</h2>
    <div class="card"><h3>The app is in testing</h3>
      <p>Cyprus Nights will be on <b>Google Play</b> and the <b>App Store</b> once they’ve checked and approved it. Until then, Android phones can install the test app straight from us.</p></div>
    <div class="card"><h3>Android phones</h3>${dl}${steps}
      <p class="muted"><b>Had an earlier test app?</b> Uninstall it first, just this once. From this version on, updates install over the top and you stay signed in; the app shows <b>📲 Update the app</b> when a new one is ready.</p></div>
    <div class="card"><h3>iPhone</h3><p>There’s no iPhone app yet. Use cyprusnights.com in Safari: tap the <b>Share</b> button, then <b>Add to Home Screen</b>, and it opens like an app. Notifications work from there too.</p></div>
    <div class="card"><h3>Rather not install anything?</h3><p>You can test almost everything right here on the website: the map, events, check-ins, reviews, points, missions and notifications. The app adds two things: it can confirm your stay automatically while your phone is locked, and its notifications are more reliable.</p></div>`;
}
app.addEventListener("click", e=>{ if(!e.target.closest("[data-getapp]")) return;
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "getapp"; render(false); scrollTo(0, 0); if(!APP_LATEST) checkAppVersion(); });
setTimeout(checkAppVersion, 3000);
app.addEventListener("click", e=>{ if(!e.target.closest("[data-home]")) return;
  s.stack = []; s.view = null; s.id = null; s.manage = null; s.dp = ""; s.dst = ""; s.pinning = null; s.tab = "map"; render(false); });
const rpBtn = () => `<button class="hbtn rpbtn" data-rp="site"><span aria-hidden="true">⚑</span> Report a problem</button>`;
s.rp = null; // {kind, id, name, reason, details, err, busy}
const reportHtml = (kind, id, name) => `<div class="rp-prof" style="margin-top:${kind==="show" ? "16px" : "8px"}"><button class="rp-pbtn" data-rp="open" data-kind="${kind}" data-id="${esc(id)}" data-name="${esc(plain(name || ""))}"><span aria-hidden="true">⚑</span> Report this ${RP_WHAT[kind]}</button><span class="muted" style="font-size:13px">Not open when listed, a deal not honoured, rude words or anything else. Our team checks every report.</span></div>`;
function rpHtml(){
  const r = s.rp; if(!r) return "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="rp-h"><div class="card" style="max-height:88vh;overflow:auto;max-width:480px">
    <h2 id="rp-h" tabindex="-1" style="font-size:22px;outline:none">Report a problem</h2><p class="muted">${r.kind==="site" ? "About: " : ""}${esc(r.name)}</p>
    ${r.done ? `<p role="status">${r.kind==="site" ? "Thanks. Your report has been sent to the Cyprus Nights team." : "Thanks. Your report has been sent to the Cyprus Nights team, who will check it and fix the listing if it’s wrong."}</p><button class="cta" data-rp="close" style="width:100%">Close</button>` : `
    <fieldset style="border:0;padding:0;margin:0"><legend class="fl">What’s wrong?</legend>${RP_KINDS[r.kind].map(x=>`<label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="radio" name="rp-reason" data-rpr value="${x}" ${r.reason===x ? "checked" : ""} style="width:22px;height:22px">${RP_REASONS[x]}</label>`).join("")}</fieldset>
    <label class="fl" for="rp-d">${r.kind==="site" ? "What happened? What did you expect?" : (RP_WHEN.includes(r.reason) ? "When was this, and what happened?" : "Tell us more") + (r.reason==="other" ? "" : " (optional)")}</label><textarea id="rp-d" data-rpd rows="${r.kind==="site" ? 7 : 5}" style="min-height:${r.kind==="site" ? 170 : 130}px;resize:vertical" maxlength="${r.kind==="site" ? 1000 : 500}" placeholder="${r.kind==="site" ? "For example: I tapped Going on a show and nothing happened" : r.kind==="show" ? "For example: the bar says it was moved to Friday" : "For example: they now close at 2am on Saturdays"}">${esc(r.details)}</textarea>
    <p class="muted">${r.kind==="site" ? `Only the Cyprus Nights team sees reports. To help us find the problem, we also send the page you were on, the last few screens you opened, any errors the app hit, and your type of phone and browser, never your location.${s.acct ? " Your display name is included so we can ask you about it." : " You’re not signed in, so we can’t reply to you."}` : `Only the Cyprus Nights team sees reports, with your name so we can ask you about it. The ${RP_WHAT[r.kind]} doesn’t see who reported it.`}</p>
    ${r.kind==="site" && r.ctx ? `<details class="rp-what"><summary>See exactly what we’ll send</summary>${rpCtxHtml(r.ctx)}</details>` : ""}
    ${r.err ? `<p role="alert" style="color:var(--accent)">${r.err}</p>` : ""}<div class="chips"><button class="cta" data-rp="send" ${r.busy ? "disabled" : ""}>${r.busy ? "Sending…" : "Send report"}</button><button data-rp="close">Cancel</button></div>`}</div></div>`;
}
const RPERR = {need_details:"Please tell us a bit more about what’s wrong.", sign_in_required:"Please sign in to report a listing.", too_many:"You’ve sent a lot of reports today. Please try again tomorrow.", unknown_profile:"This listing isn’t available any more.", bad_reason:"Please choose what’s wrong."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-rp]"); if(!b) return; const v = b.dataset.rp;
  if(v==="site"){ const pg = pageLabel(); s.rp = {kind:"site", id:pg, name:pg, device:deviceLabel(), reason:b.dataset.reason || "", details:"", err:"", busy:false, done:false, ctx:null}; render(true); const h = document.getElementById("rp-h"); if(h) h.focus();
    const c = await rpContext(); if(s.rp && s.rp.kind==="site" && !s.rp.ctx){ s.rp.ctx = c; render(true); } return; }
  if(v==="open"){ if(!s.acct){ goLogin(); return; } s.rp = {kind:b.dataset.kind, id:b.dataset.id, name:b.dataset.name, reason:"", details:"", err:"", busy:false, done:false}; render(true); const h = document.getElementById("rp-h"); if(h) h.focus(); return; }
  if(!s.rp) return;
  if(v==="close"){ s.rp = null; render(true); return; }
  if(v==="send" && !s.rp.busy){
    const r = s.rp; if(!r.reason){ r.err = RPERR.bad_reason; render(true); return; }
    if((r.reason==="other" || r.kind==="site") && !r.details.trim()){ r.err = RPERR.need_details; render(true); return; }
    r.busy = true; r.err = ""; render(true);
    const {error} = await sb.rpc("submit_report", {p_kind:r.kind, p_target:r.id, p_reason:r.reason, p_details:r.details.trim(), p_device:r.device || "", p_context:r.kind==="site" ? (r.ctx || await rpContext()) : null});
    r.busy = false; if(error){ const k = Object.keys(RPERR).find(x=>(error.message || "").includes(x)); r.err = k ? RPERR[k] : "Your report couldn’t be sent. Please check your connection and try again."; } else r.done = true;
    render(true);
  }
});
app.addEventListener("click", e=>{ const b = e.target.closest("[data-rp-member]"); if(!b) return; s.adm.sub = "members"; admOpenMember(b.dataset.rpMember); scrollTo(0,0); });
app.addEventListener("change", e=>{ const t = e.target; if(s.rp && t.dataset && "rpr" in t.dataset){ s.rp.reason = t.value; s.rp.err = ""; render(true); const c = document.querySelector('[data-rpr][value="' + t.value + '"]'); if(c) c.focus(); } });
app.addEventListener("input", e=>{ const t = e.target; if(s.rp && t.dataset && "rpd" in t.dataset) s.rp.details = t.value; });
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.rp){ s.rp = null; render(true); } });
// Admin: Reports tab
function rpTarget(kind, id){
  if(kind==="site") return null;
  if(kind==="venue") return bars[id] ? {name:bars[id].name, attr:`data-bar="${id}"`} : null;
  if(kind==="act"){ const a = acts.find(x=>x.id===id); return a ? {name:a.name, attr:`data-act="${id}"`} : null; }
  if(kind==="taxi") return taxis[id] ? {name:taxis[id].name, attr:`data-taxi="${id}"`} : null;
  if(kind==="member") return {name:esc(id), attr:`data-member="${esc(id)}"`};
  const e = events.find(x=>x.id===id); return e ? {name:`${e.title} (${fmt(e.date)}, ${bars[e.bar] ? bars[e.bar].name : ""})`, attr:`data-show="${evKey(e)}"`} : null;
}
