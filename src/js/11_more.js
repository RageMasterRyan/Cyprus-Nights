/* ===== Collectibles and points history on profiles (dev notes 2 and 11, migration 158) =====
   Members choose who sees each (everyone / friends / just me), like the journey. A bar's or act's points history is public.
   The database never sends where points came from (no bar names, no other members), only the kind, the amount and when. */
const PTS_KIND = {visit:"Verified visits", new_bar:"New places visited", review:"Reviews", report:"Problem reports that got fixed", achievement:"Achievements",
  mission:"Weekly missions", first_review:"First reviews", regular:"Being a Regular", collection:"Monthly collections", challenge:"Bar challenges",
  adjust:"Adjusted by the Cyprus Nights team", starter:"Starter quest", gift:"Gifts", grant:"Gifts (for spending only)", plan_bonus:"Group bonuses on night plans", stay:"Staying a while", match:"Watching matches at a bar"};
const BIZ_PTS_KIND = {checkin:"Check-ins", visit:"Verified visits", review:"Reviews", going:"People going to a show", attend:"People at a show",
  kept:"People who said they’d come and came", follow:"New followers", favourite:"Added to favourites", achievement:"Achievements",
  adjust:"Adjusted by the Cyprus Nights team", grant:"Gifts (for spending only)", gift:"Anniversary gifts", match_fan:"Fans who watched a match here"};
const ptsDay = t => new Date(t).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"});
const visBlurb = (vis, name, what) => vis==="friends" ? `${name} only shares their ${what} with friends.` : `${name} keeps their ${what} private.`;
// Seeing your own page "as a friend" or "as a stranger" hides what they wouldn't see
const asSees = (vis, as) => vis==="public" || (vis==="friends" && as==="friend");

function ptsHistoryHtml(h, labels, key){
  const by = h.by || [], rec = h.recent || [], more = s.fold[key + ":all"];
  if(!by.length) return `<p class="muted">No points yet.</p>`;
  return `<ul class="pts-by">${by.map(x=>`<li><span>${labels[x.reason] || "Other"}</span><b>${(+x.pts).toLocaleString("en-GB")}</b><span class="muted"> · ${x.n} time${+x.n===1?"":"s"}</span></li>`).join("")}</ul>
    ${rec.length ? `<h4 class="ach-g">Latest</h4>` : ""}<ul class="pts-rec">${rec.slice(0, more ? 60 : 10).map(x=>`<li><span class="muted">${ptsDay(x.at)}</span> ${labels[x.reason] || "Other"} <b>+${x.pts}</b></li>`).join("")}</ul>
    ${rec.length > 10 && !more ? `<button class="lnk" data-ptsmore="${key}">Show more</button>` : ""}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-ptsmore]"); if(!b) return; s.fold[b.dataset.ptsmore + ":all"] = true; render(true); });

function showcaseCards(m, d){
  const sc = m.sc; if(!sc || sc.missing) return "";
  const as = sc.me ? (m.as || "me") : null, nm = esc(d.name);
  const seeC = sc.collect && (!as || as==="me" || asSees(sc.collect_vis, as)), seeP = sc.points && (!as || as==="me" || asSees(sc.points_vis, as));
  const note = (vis, what) => sc.me && as==="me" ? `<p class="muted">You share your ${what} with: <b>${JVIS[vis][0]}</b>. Change it on your account page.</p>` : "";
  let col;
  if(!seeC) col = `<div class="card"><h3>🎟 Collectibles</h3><p class="muted">${visBlurb(sc.collect_vis, nm, "collectibles")}</p></div>`;
  else {
    const c = sc.collect, tiles = [
      ...(c.limited || []).map(x=>[badgeInfo(x.item), x.at]),
      ...(c.gifts || []).map(x=>[badgeInfo(x.occasion==="birthday" ? "bday:" + x.year : "anniv:" + x.year), x.at]),
      ...(c.monthly || []).map(x=>[{icon:x.scope==="all" ? "🏝️" : "🎟", name:collName(x.month, x.scope).replace(/^\S+\s+/, ""), desc:"A monthly collection, completed"}, x.at])].filter(x=>x[0]);
    col = foldCard("mcollect", `🎟 Collectibles <span class="muted">· ${tiles.length}</span>`, true, `${note(sc.collect_vis, "collectibles")}${tiles.length
      ? `<ul class="ach-grid">${tiles.map(([b, at])=>`<li class="ach ach-on t-gold"><span class="ach-ic" aria-hidden="true">${b.icon}</span><span class="ach-tx"><b>${esc(b.name)}</b><span class="ach-d">${esc(b.desc || "")}</span>${at ? `<span class="ach-m">${ptsDay(at)}</span>` : ""}</span></li>`).join("")}</ul>`
      : `<p class="muted">${sc.me ? "You haven’t collected anything yet. Monthly collections, limited items and birthday gifts show here." : "Nothing collected yet."}</p>`}`);
  }
  const pts = !seeP ? `<div class="card"><h3>⭐ Points history</h3><p class="muted">${visBlurb(sc.points_vis, nm, "points history")}</p></div>`
    : foldCard("mpoints", `⭐ Points history <span class="muted">· ${(+sc.points.earned || 0).toLocaleString("en-GB")} earned</span>`, false, `${note(sc.points_vis, "points history")}${ptsHistoryHtml(sc.points, PTS_KIND, "mpts")}`);
  return col + pts;
}
function loadShowcase(name){ if(!sb) return;
  sb.rpc("member_showcase", {p_name:name}).then(({data})=>{ if(s.member && s.member.name===name){ s.member.sc = data || null; render(true); } }); }

// Account page: who sees your collectibles and your points history
const VIS_WHAT = {collect:["🎟 Who sees your collectibles", "Monthly collections, limited items and birthday gifts on your trophy page.", "collectVis", "public"],
  points:["⭐ Who sees your points history", "What you earned points for and when (never where you went).", "pointsVis", "friends"]};
function visCard(w){
  const [title, why, field, def] = VIS_WHAT[w], v = (s.acct && s.acct[field]) || def;
    return `<div class="card"><h3>${title}</h3><p class="muted">${why}</p><div class="chips" role="radiogroup" aria-label="${title.slice(2)}">${Object.entries(JVIS).map(([k, [l]])=>
      `<button role="radio" aria-checked="${v===k}" class="${v===k ? "on" : ""}" data-pvis="${w}:${k}">${v===k ? "✓ " : ""}${l}</button>`).join("")}</div><p class="muted" style="margin-bottom:0">Right now ${JVIS[v][1]}.</p></div>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-pvis]"); if(!b || !sb || !s.acct) return;
  const [w, v] = b.dataset.pvis.split(":"); if(!VIS_WHAT[w]) return; // the plan page uses data-pvis too
  const f = VIS_WHAT[w][2], old = s.acct[f];
  s.acct[f] = v; render(true);
  const {error} = await sb.rpc("set_profile_vis", {p_what:w, p_vis:v});
  if(error){ s.acct[f] = old; toolNote("Couldn’t save", "Something went wrong saving that. Please try again."); render(true); } });

// Bars and acts: how they earned their points (public)
s.bph = {};
function bizPtsHtml(kind, id){
  const key = kind + ":" + id, h = s.bph[key];
  if(!h) return `<button class="lnk" data-bph="${esc(key)}" style="margin-top:6px">⭐ See how these points were earned</button>`;
  if(h==="loading") return `<p class="muted" role="status">Loading…</p>`;
  if(h.err) return `<p class="muted">Couldn’t load the points history. <button class="lnk" data-bph="${esc(key)}">Try again</button></p>`;
  return `<details class="ach-st" open><summary>⭐ How these points were earned</summary>${ptsHistoryHtml(h, BIZ_PTS_KIND, "bpts:" + key)}</details>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-bph]"); if(!b || !sb) return; const key = b.dataset.bph, i = key.indexOf(":");
  s.bph[key] = "loading"; render(true);
  const {data, error} = await sb.rpc("biz_points_history", {p_kind:key.slice(0, i), p_id:key.slice(i + 1)});
  s.bph[key] = error ? {err:true} : data; render(true); });

/* ===== Every follower, with when they followed (dev note 10, migration 159) =====
   Names only for members whose trophy page is public; everyone else is "A member". Loyalty counts match the
   Loyal Ten / Old Friends achievements (people still following after 1 and 3 years). */
s.ofl = {};
function followersListCard(kind, id){
  const key = kind + ":" + id, f = s.ofl[key];
  if(!f){ s.ofl[key] = "loading"; sb && sb.rpc("owner_followers", {p_kind:kind, p_id:id}).then(({data, error})=>{ s.ofl[key] = error ? {err:true} : data; render(true); }); }
  if(!f || f==="loading") return dCard("💛 All your followers", `<p class="muted" role="status">Loading…</p>`);
  if(f.err) return dCard("💛 All your followers", `<p class="muted">This couldn’t be loaded.</p><button data-oflre="${esc(key)}">Try again</button>`);
  const rows = (f.rows || []).slice().reverse(), all = s.fold["ofl:" + key];
  const long = t => { const d = Math.floor((Date.now() - new Date(t)) / 86400000); return d >= 365 ? `${Math.floor(d / 365)} year${d >= 730 ? "s" : ""}` : d >= 30 ? `${Math.floor(d / 30)} month${d >= 60 ? "s" : ""}` : d >= 1 ? `${d} day${d===1 ? "" : "s"}` : "today"; };
  return dCard("💛 All your followers", `<p>${nTxt(+f.total, "person follows", "people follow")} you. <b>${f.y1}</b> for a year or more${+f.y3 ? `, <b>${f.y3}</b> for 3 years or more` : ""}.</p>
    <p class="muted">Keep 10, 50 and 100 followers for a year (and for 3 years) to unlock the Loyal followers achievements. Names only show for members who keep their trophy page public.</p>
    ${rows.length ? `<ul class="pts-by">${rows.slice(0, all ? 1000 : 30).map(r=>`<li><span>${r.name ? `<button class="lnk" data-member="${esc(r.name)}">${esc(r.name)}</button>` : "A member"}</span><span class="muted">since ${ptsDay(r.at)} · ${long(r.at)}</span></li>`).join("")}</ul>
    ${rows.length > 30 && !all ? `<button class="lnk" data-oflall="${esc(key)}">Show all ${rows.length}</button>` : ""}` : `<p class="muted">Nobody follows you yet.</p>`}`);
}
app.addEventListener("click", e=>{ const a = e.target.closest("[data-oflall]"), r = e.target.closest("[data-oflre]");
  if(a){ s.fold["ofl:" + a.dataset.oflall] = true; render(true); }
  if(r){ delete s.ofl[r.dataset.oflre]; render(true); } });

/* ===== Admin → Records → Everyone’s activity (dev note 14, migration 160) =====
   Everything members and businesses do, newest first, from activity_log (filled by database triggers).
   Tabs pick a kind of activity; the search box narrows to a member's display name or a bar's or act's name. */
s.ev = {tab:"all", who:"", rows:null, counts:{}, done:false, busy:false, err:false};
const EV_TABS = [["all","Everything"], ["checkins","Check-ins"], ["stays","Verified visits"], ["follows","Follows and favourites"], ["friends","Friends and messages"],
  ["reviews","Reviews"], ["going","Going and plans"], ["shop","Shop and votes"], ["taps","Button taps"], ["reports","Reports and claims"], ["sports","Sports"]];
const EV_TAB_KINDS = {checkins:["checkin"], stays:["verified","left"], follows:["follow","unfollow","favourite","unfavourite"], friends:["friend_request","friend_added","friend_removed","message"],
  reviews:["review"], going:["going","not_going","calendar_add","plan_created","plan_joined"], shop:["bought","vote"], taps:["tap"], reports:["report","claim"], sports:["watched","fan_team"]};
const TAP_WORD = {call:"Call", directions:"Directions", website:"Website", book:"Book", social:"social media", share:"Share"};
function evLine(r){
  const d = r.detail || {}, p = `<b>${esc(r.place || (r.tk==="plan" ? "a night plan" : "something that’s gone"))}</b>`, mins = d.minutes!=null ? ` · ${d.minutes} min` : "", how = d.auto ? "checked by the app" : "by hand";
  switch(r.kind){
    case "checkin": return `checked in at ${p}${d.auto ? " (app tracking on)" : ""}`;
    case "verified": return `verified a stay at ${p}${mins} · ${how}`;
    case "left": return `left ${p}${mins}${d.reason ? ` · ${esc(String(d.reason).replace(/_/g, " "))}` : ""}`;
    case "follow": return `followed ${p}`;
    case "unfollow": return `unfollowed ${p}${d.since ? ` (had followed since ${ptsDay(d.since)})` : ""}`;
    case "favourite": return `saved ${p} as a favourite`;
    case "unfavourite": return `removed ${p} from favourites`;
    case "going": return `said they’re going to ${p}`;
    case "not_going": return `is no longer going to ${p}`;
    case "calendar_add": return `added ${p} to their calendar`;
    case "plan_created": return `made a night plan${d.date ? ` for ${ptsDay(d.date)}` : ""}${d.visibility ? ` (${esc(d.visibility)})` : ""}`;
    case "plan_joined": return `joined a night plan`;
    case "friend_request": return `sent a friend request to ${p}`;
    case "friend_added": return `became friends with ${p}`;
    case "friend_removed": return `removed ${p} as a friend`;
    case "message": return `sent a message to ${p}`;
    case "review": return `reviewed ${p}${d.rating ? ` · ${"★".repeat(d.rating)}` : ""}${d.minutes ? ` · stayed ${d.minutes} min (${d.auto ? "app" : "by hand"})` : ""}`;
    case "bought": return `bought ${esc(String(d.item || "something"))} in the shop`;
    case "vote": return `voted for ${p} for Bar of the Month`;
    case "tap": return `tapped ${TAP_WORD[d.action] || esc(String(d.action || "a button"))} on ${p}`;
    case "report": return `reported a problem with ${p}${d.reason ? ` (${esc(String(d.reason).replace(/_/g, " "))})` : ""}`;
    case "claim": return `asked to run ${p}`;
    case "watched": return `watched ${esc(String(d.title || "a match"))} at ${p} · ${d.auto ? "checked by the app" : "checked in by hand"}`;
    case "fan_team": return `started following ${p}`;
    default: return esc(r.kind) + " " + p;
  }
}
async function loadEvery(fresh){
  const E = s.ev; if(E.busy || !sb) return;
  if(fresh){ E.rows = null; E.done = false; E.err = false; }
  E.busy = true;
  const before = !fresh && E.rows && E.rows.length ? E.rows[E.rows.length - 1].id : null;
  const {data, error} = await sb.rpc("admin_activity_log", {p_tab:E.tab, p_who:E.who || null, p_before:before});
  E.busy = false;
  if(error){ E.err = true; if(!E.rows) E.rows = []; }
  else { E.counts = data.counts || {}; E.rows = (fresh || !E.rows ? [] : E.rows).concat(data.rows || []); E.done = (data.rows || []).length < 100; }
  if(s.tab==="admin") render(true);
}
function everyoneHtml(){
  const E = s.ev, n24 = k => (EV_TAB_KINDS[k] || Object.keys(E.counts)).reduce((t, x)=>t + (+E.counts[x] || 0), 0);
  const tabs = `<div class="seg seg-wrap" role="group" aria-label="Kind of activity">${EV_TABS.map(([k, l])=>`<button data-evtab="${k}" class="${E.tab===k ? "on" : ""}" aria-pressed="${E.tab===k}">${l}${n24(k) ? ` <span class="muted">${n24(k)}</span>` : ""}</button>`).join("")}</div>`;
  const search = `<form class="row" data-evform style="border:0;padding:0;margin:8px 0;align-items:center"><label for="ev-who" class="sr-only">Member or place</label><input id="ev-who" placeholder="Member or bar/act name" value="${esc(E.who)}" style="flex:1"><button type="submit">Search</button>${E.who ? `<button type="button" data-evclear>Clear</button>` : ""}</form>`;
  let body;
  if(E.rows===null) body = `<p class="muted" role="status">Loading…</p>`;
  else if(E.err && !E.rows.length) body = `<p>This couldn’t be loaded. <button class="lnk" data-evtab="${E.tab}">Try again</button></p>`;
  else if(!E.rows.length) body = `<p class="muted">Nothing here${E.who ? ` for “${esc(E.who)}”` : ""} yet.</p>`;
  else { let day = "";
    body = `<ul class="pts-rec">${E.rows.map(r=>{ const dd = new Date(r.at).toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long", timeZone:"Asia/Nicosia"}), hd = dd!==day ? `</ul><h4 class="ach-g">${dd}</h4><ul class="pts-rec">` : ""; day = dd;
      return `${hd}<li><span class="muted">${new Date(r.at).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit", timeZone:"Asia/Nicosia"})}</span> <b>${esc(r.who)}</b> ${evLine(r)}</li>`; }).join("")}</ul>
      ${E.done ? "" : `<button data-evmore${E.busy ? " disabled" : ""}>Show older</button>`}`; }
  return `<div class="card"><h3>👣 Everyone’s activity</h3><p class="muted">Everything members and businesses do, newest first, in Cyprus time. Numbers on the tabs are the last 24 hours. Message text is never recorded, only who messaged whom. Kept for a year.</p>${tabs}${search}${body}</div>`;
}
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-evtab]"); if(t){ s.ev.tab = t.dataset.evtab; loadEvery(true); render(true); return; }
  if(e.target.closest("[data-evmore]")){ loadEvery(false); render(true); return; }
  if(e.target.closest("[data-evclear]")){ s.ev.who = ""; loadEvery(true); render(true); } });
app.addEventListener("submit", e=>{ const f = e.target.closest("[data-evform]"); if(!f) return; e.preventDefault(); s.ev.who = (f.querySelector("#ev-who").value || "").trim(); loadEvery(true); render(true); });

/* ===== Find my night (dev note 23) =====
   A step-by-step picker. Every answer narrows the list live, so people can stop at any step and pick.
   Signed-in members: picking a result calls record_find (migration 161), which counts their answers
   and picks in profiles.find_hist. After 3+ uses, "✨ Find a night for you" fills in their usual
   answers and lifts places like the ones they picked before (shared tags). */
const FN_FOOD = new Set(["restaurant","taverna","cafe"]);
const FN_TIMES = [["early","Early evening (7pm)",19*60],["late","Later on (10pm)",22*60],["midnight","After midnight",24*60]];
s.fn = s.fn || {a:{}};
function fnDate(a){ const n = nightOf(); return a.when==="tomorrow" ? addDays(n, 1) : a.when==="day2" ? addDays(n, 2) : n; }
// Places that still fit the answers given so far (any step left blank doesn't filter)
// Sports on TV picked: "Which match?" lists that night's matches that a bar (in the chosen district) is showing, most places first
function fnMatchStep(){
  const a = s.fn.a, d = fnDate(a), n = {};
  events.forEach(e=>{ if(e.fx && e.date===d && bars[e.bar] && (!a.dist || bars[e.bar].dist===a.dist)) n[e.fx] = (n[e.fx] || 0) + 1; });
  const opts = FIX.filter(f=>n[f.id]).sort((x, y)=>n[y.id] - n[x.id] || new Date(x.kickoff) - new Date(y.kickoff)).slice(0, 12)
    .map(f=>[f.id, `${SPORT_ICON[f.sport] || "🏆"} ${f.title} · ${f.time_tbc ? "time TBC" : cyTime(f.kickoff)} (${n[f.id]})`]);
  return opts.length ? [["match", "Which match?", opts]] : [];
}
function fnMatches(a){
  const d = fnDate(a), tm = (FN_TIMES.find(x=>x[0]===a.time) || [])[2];
  const showOn = new Set(events.filter(e=>e.date===d).map(e=>e.bar));
  return BAR_KEYS.filter(k=>{
    const b = bars[k]; if(!b) return false;
    if(b.evOnly && !showOn.has(k)) return false; // show-only venues count only on show nights
    if(a.dist && b.dist!==a.dist) return false;
    if(tm!=null){ const st = tm>=1440 ? openState(k, addDays(d, 1), tm-1440) : openState(k, d, tm); if(st==="closed") return false; }
    else if(closedOn(k, d)) return false;
    if(a.food==="yes" && !FN_FOOD.has(kindOf(k)) && !(b.tags || []).includes("food")) return false;
    if(a.what && !hasTag(k, a.what, d)) return false;
    if((a.extras || []).some(t=>!hasTag(k, t, d))) return false;
    if(a.kind && kindOf(k)!==a.kind) return false;
    if(a.match && !events.some(e=>e.bar===k && e.fx===a.match)) return false;
    return true;
  });
}
// How much a place looks like the ones this member picked before
function fnLike(k){
  const p = ((s.acct || {}).findHist || {}).picks || {}; let sc = 0;
  const mine = new Set(bars[k].tags || []);
  for(const [id, n] of Object.entries(p)){ if(!bars[id]) continue; if(id===k){ sc += n; continue; }
    const t = bars[id].tags || []; if(!t.length || !mine.size) continue;
    const same = t.filter(x=>mine.has(x)).length; sc += n * same / new Set([...t, ...mine]).size; }
  return sc;
}
// The member's most common answer for each step, used by "Find a night for you"
function fnUsual(){
  const h = (s.acct || {}).findHist || {}, uses = h.uses || 0, a = {};
  for(const [step, vals] of Object.entries(h.ans || {})){
    const top = Object.entries(vals).sort((x,y)=>y[1]-x[1]);
    if(step==="extras"){ const ex = top.filter(([,n])=>n >= uses/2).map(([v])=>v).filter(v=>TF_PLACE.includes(v)).slice(0,2); if(ex.length) a.extras = ex; continue; }
    if(top.length && top[0][1] >= uses/2) a[step] = top[0][0];
  }
  if(a.dist && !DISTS.includes(a.dist)) delete a.dist;
  return a;
}
const FN_STEPS = () => [
  ["dist", "Where?", DISTS.map(d=>[d, d])],
  ["when", "When?", [["tonight","Tonight"],["tomorrow","Tomorrow"],["day2", fmtLong(addDays(nightOf(), 2)).split(" ").slice(0,3).join(" ")]]],
  ["time", "What time?", FN_TIMES.map(x=>[x[0], x[1]])],
  ["food", "Want food?", [["yes","Yes, food too"],["no","Just drinks"]]],
  ["what", "Anything on?", TF_WHAT.map(t=>[t, TAG_V[t]])],
  ...(s.fn.a.what==="sports" ? fnMatchStep() : []),
  ["extras", "Nice to have (pick any)", TF_PLACE.filter(t=>t!=="food").map(t=>[t, TAG_V[t]])],
  ["kind", "Kind of place?", Object.keys(KINDS).filter(k=>k!=="event_venue").map(k=>[k, KINDS[k].one])]];
function findView(){
  const a = s.fn.a, list = fnMatches(a), h = (s.acct || {}).findHist || {};
  const steps = FN_STEPS().map(([key, q, opts])=>{
    const multi = key==="extras", cur = a[key];
    const on = v => multi ? (cur || []).includes(v) : cur===v;
    return `<fieldset class="card fn-step"><legend><b>${q}</b>${cur && (!multi || cur.length) ? ` <button class="lnk" data-fnclear="${key}">Any</button>` : ` <span class="muted">· any</span>`}</legend>
      <div class="chips">${opts.map(([v, l])=>`<button data-fn="${key}:${esc(v)}" class="${on(v) ? "on" : ""}" aria-pressed="${on(v)}">${on(v) ? "✓ " : ""}${esc(l)}</button>`).join("")}</div></fieldset>`;
  }).join("");
  const rate = k => { const r = agg(vRev(k)); return r ? r.avg : 0; };
  const score = k => rate(k) + fnLike(k) * 0.6 + (a.food==="no" && kindOf(k)==="bar" ? 0.3 : 0);
  const sorted = list.slice().sort((x,y)=>score(y) - score(x) || bars[x].name.localeCompare(bars[y].name));
  const lim = s.fn.lim || 15, d = fnDate(a);
  const rows = sorted.slice(0, lim).map(k=>{ const r = agg(vRev(k)), sh = events.filter(e=>e.bar===k && e.date===d);
    return `<button class="card" data-fnpick="${esc(k)}" style="flex-direction:row;align-items:center;gap:12px"><span class="lt q">${r ? r.avg.toFixed(1) : "?"}</span><span><b>${esc(bars[k].name)}</b> <span class="muted">· ${esc(KINDS[kindOf(k)].one)} · ${esc(bars[k].dist || "")}</span><br><span class="muted">${r ? `Rated ${r.avg.toFixed(1)} from ${nTxt(r.n, "review", "reviews")}` : "No reviews yet"}${sh.length ? ` · 🎵 ${esc(sh[0].title || "Show on")}${sh.length>1 ? ` +${sh.length-1}` : ""}` : ""}${fnLike(k) > 0.3 ? " · ✨ like places you’ve picked" : ""}</span></span></button>`; }).join("");
  const usual = s.acct && (h.uses || 0) >= 3 && Object.keys(fnUsual()).length
    ? `<p><button data-fnusual class="primary">✨ Find a night for you</button> <span class="muted">Uses your usual answers. You can change any of them.</span></p>` : "";
  const tip = !s.acct ? `<p class="muted">Sign in and the app will learn what you like, so next time one tap finds your night.</p>` : (h.uses || 0) < 3 ? `<p class="muted">Pick a place a few times and you’ll get a one-tap “Find a night for you” button that remembers what you like.</p>` : "";
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🧭 Find my night</h1>
    <p class="muted">Answer as many questions as you like. The list below updates as you go, so stop whenever something looks good.</p>${usual}${tip}
    ${Object.keys(a).length ? `<p><button data-fnreset>Start again</button></p>` : ""}
    <div class="fn-bar" role="status"><b>${nTxt(list.length, "place fits", "places fit")}</b> <a href="#fn-res" class="lnk">See them ↓</a></div>
    ${steps}
    <h2 id="fn-res" style="font-size:20px">${list.length ? `${nTxt(list.length, "place fits", "places fit")} ${a.when==="tomorrow" ? "tomorrow" : a.when==="day2" ? "on " + fmtLong(d) : "tonight"}` : "Nothing fits all of that"}</h2>
    ${list.length ? rows + (list.length > lim ? `<p><button data-fnmore>Show more (${list.length - lim} left)</button></p>` : "") : `<p class="muted">Try tapping “Any” on one of the questions above.</p>`}`;
}
function openFind(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "find"; s.fn = {a:{}}; render(false); }
app.addEventListener("click", async e=>{
  const t = e.target.closest("[data-findnight],[data-fn],[data-fnclear],[data-fnreset],[data-fnmore],[data-fnusual],[data-fnpick]"); if(!t) return;
  if(t.hasAttribute("data-findnight")){ openFind(); return; }
  const a = s.fn.a;
  if(t.dataset.fn){ const i = t.dataset.fn.indexOf(":"), k = t.dataset.fn.slice(0, i), v = t.dataset.fn.slice(i+1);
    if(k==="extras"){ const x = new Set(a.extras || []); x.has(v) ? x.delete(v) : x.add(v); a.extras = [...x]; if(!a.extras.length) delete a.extras; }
    else if(a[k]===v) delete a[k]; else a[k] = v;
    if(a.match && (a.what!=="sports" || !fnMatchStep().some(st=>st[2].some(o=>o[0]===a.match)))) delete a.match; // a match from another night or district
    s.fn.lim = 15; render(true); return; }
  if(t.dataset.fnclear){ delete a[t.dataset.fnclear]; if(t.dataset.fnclear==="what") delete a.match; render(true); return; }
  if(t.hasAttribute("data-fnreset")){ s.fn = {a:{}}; render(true); return; }
  if(t.hasAttribute("data-fnmore")){ s.fn.lim = (s.fn.lim || 15) + 15; render(true); return; }
  if(t.hasAttribute("data-fnusual")){ s.fn = {a:fnUsual(), usual:true}; render(true); return; }
  if(t.dataset.fnpick){ const k = t.dataset.fnpick;
    if(sb && s.acct){ sb.rpc("record_find", {p_answers:a, p_pick:k}).then(({data})=>{ if(data && s.acct) s.acct.findHist = data; }); }
    openBar(k); }
});
