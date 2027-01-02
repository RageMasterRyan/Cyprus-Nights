/* ===== Sports on TV (migrations 163-164, 18 Dec 2026) =====
   A fixture is one match or session (public.fixtures). A "showing" is an ordinary event at a bar with fixture_id set,
   so Going, Add to a plan, reminders and the show page all work for it with no extra code.
   Showings are kept OUT of the Events list, the calendar and the map's show counts: sport lives in its own Sports tab
   (the owner asked for that). Bar pages still list them, in their own "Sports on TV here" card.
   The Sports tab groups fixtures by league. Leagues and matches are sorted by how many places are showing them (most
   first), then by kick-off: a match on at 6 bars comes above one on at 4 (the owner's rule).
   Points for watching (8 for an automatic stay, 4 for a check-in by hand) are given by the database every 15 minutes
   after a match ends (_sport_tick). The app only explains them. */
let FIX = [], FIXMETA = {}, FIXOK = false; // FIXOK: the matches have arrived
s.spt = {sport:"", when:"week", mine:false, teams:null, season:null};
s.osp = {}; s.ofx = {}; s.osr = {}; // owner sports (cached), the owner's ticked matches, standing rules (cached)
const SPORT_ICON = {football:"⚽", darts:"🎯", boxing:"🥊", mma:"🥊", rugby:"🏉", motorsport:"🏎️", basketball:"🏀", tennis:"🎾", golf:"⛳", cricket:"🏏", snooker:"🎱", other:"🏆"};
const SPORT_NAME = {football:"Football", darts:"Darts", boxing:"Boxing", mma:"MMA", rugby:"Rugby", motorsport:"Motorsport", basketball:"Basketball", tennis:"Tennis", golf:"Golf", cricket:"Cricket", snooker:"Snooker", other:"Other"};
const FIX_COLS = "id,sport,competition,home,away,title,kickoff,duration_min,time_tbc,status,note";
// Times are always shown in Cyprus time, whatever the phone's own time zone is
const cyTime = remember(iso => new Date(iso).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit", timeZone:"Asia/Nicosia"}));
const cyDay = remember(iso => new Date(iso).toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short", timeZone:"Asia/Nicosia"}));
// The "night" a match belongs to, as for every other event: before 6am counts as the night before
const fxNight = f => cyDate(new Date(f.kickoff).getTime() - 6*3600e3);
const fxWhen = f => `${cyDay(f.kickoff)} · ${f.time_tbc ? "time to be confirmed" : cyTime(f.kickoff)}`;
const fxEnd = f => new Date(f.kickoff).getTime() + (f.duration_min || 120) * 60000;
const fxLive = f => Date.now() >= new Date(f.kickoff).getTime() && Date.now() < fxEnd(f);
const fxShows = fid => events.filter(e=>e.fx===fid && bars[e.bar]);
const fxTeams = f => [f.home, f.away].filter(Boolean);
const myTeam = f => !!(s.spt.teams && (fxTeams(f).some(t=>s.spt.teams.has(t)) || s.spt.teams.has(f.competition)));

async function loadFixtures(){
  if(!sb) return;
  const from = new Date(Date.now() - 36*3600e3).toISOString(), to = new Date(Date.now() + 40*86400e3).toISOString();
  const {data, error} = await allRows(()=>sb.from("fixtures").select(FIX_COLS).gte("kickoff", from).lte("kickoff", to).order("kickoff").order("id"));
  if(error){ console.error("fixtures failed", error); return false; }
  FIX = data; FIXOK = true;
  loadFixMeta();
  if(s.tab==="sports" || s.view==="fixture") render(true);
}
async function loadFixMeta(){
  const ids = FIX.filter(f=>fxEnd(f) > Date.now() - 86400e3).map(f=>f.id).slice(0, 300);
  if(!ids.length) return;
  const {data} = await sb.rpc("sports_meta", {p_ids:ids});
  if(data){ FIXMETA = data; if(s.tab==="sports" || s.view==="fixture") render(true); }
}
async function loadMySports(force){
  if(!sb || !s.acct){ s.spt.teams = new Set(); s.spt.season = null; return; }
  if(s.spt.season && !force) return;
  s.spt.season = s.spt.season || {loading:true};
  const {data} = await sb.rpc("my_sports");
  s.spt.teams = new Set((data && data.teams) || []); s.spt.season = data || {teams:[], watched:[]};
  if(s.tab==="sports" || s.view==="fixture") render(true);
}
async function followTeam(team, on){
  if(!s.acct){ goLogin(); return; }
  if(!s.spt.teams) s.spt.teams = new Set();
  const r = on ? await sb.from("fan_teams").insert({user_id:s.acct.id, team}) : await sb.from("fan_teams").delete().eq("team", team);
  if(r.error && !/duplicate/i.test(r.error.message)){ toolNote("Couldn’t save that", "Please try again in a moment."); render(true); return; }
  if(on) s.spt.teams.add(team); else s.spt.teams.delete(team);
  if(s.spt.season && s.spt.season.teams) s.spt.season.teams = [...s.spt.teams];
  toolNote((on ? "Following " : "Stopped following ") + esc(team), on ? "On days they play we’ll send you one message saying where it’s on (only when a place is showing it)." : "You won’t get match-day messages for them any more.");
  loadFixMeta(); render(true);
}

/* ----- The Sports tab ----- */
function sportsView(){
  const P = s.spt, here = inDist(), night = nightOf();
  if(s.acct && !P.season) loadMySports();
  const places = f => fxShows(f.id).filter(e=>here.has(e.bar)).length;
  let list = FIX.filter(f=>f.status!=="cancelled" && fxEnd(f) > Date.now());
  const cnt = {}; list.forEach(f=>{ cnt[f.sport] = (cnt[f.sport] || 0) + 1; });
  const sports = Object.keys(cnt).sort((a, b)=>cnt[b] - cnt[a]); // the sport with the most matches first
  if(P.sport) list = list.filter(f=>f.sport===P.sport);
  if(P.when==="today") list = list.filter(f=>fxNight(f)===night);
  else if(P.when==="tomorrow") list = list.filter(f=>fxNight(f)===addDays(night, 1));
  else if(P.when==="week") list = list.filter(f=>fxNight(f)<=addDays(night, 6));
  if(P.mine) list = list.filter(myTeam);
  const comps = {};
  list.forEach(f=>{ (comps[f.competition] = comps[f.competition] || []).push({f, n:places(f)}); });
  const groups = Object.entries(comps).map(([c, xs])=>{
    xs.sort((a, b)=>(b.n - a.n) || (new Date(a.f.kickoff) - new Date(b.f.kickoff)));
    return {c, xs, n:xs.reduce((t, x)=>t + x.n, 0), first:Math.min(...xs.map(x=>new Date(x.f.kickoff).getTime()))};
  }).sort((a, b)=>(b.n - a.n) || (a.first - b.first));
  const chip = (attr, v, on, label) => `<button ${attr}="${v}" class="${on ? "on" : ""}" aria-pressed="${on}">${label}</button>`;
  const filters = `<div class="card"><h3 id="sp-s" style="margin:0">Which sport?</h3><div class="chips" role="group" aria-labelledby="sp-s">${chip("data-spsport", "", !P.sport, "All sports")}${sports.map(k=>chip("data-spsport", k, P.sport===k, `${SPORT_ICON[k] || "🏆"} ${SPORT_NAME[k] || k}`)).join("")}</div>
    <h3 id="sp-w" style="margin:8px 0 0">When?</h3><div class="chips" role="group" aria-labelledby="sp-w">${[["today","Today"],["tomorrow","Tomorrow"],["week","Next 7 days"],["all","Everything listed"]].map(([k, l])=>chip("data-spwhen", k, P.when===k, l)).join("")}</div>
    <div class="chips">${chip("data-spmine", "1", P.mine, P.mine ? "★ My teams only" : "☆ My teams only")}</div></div>`;
  const where = s.dist==="All" ? "across Cyprus" : s.dist==="Custom" ? "in your drawn area" : "in " + s.dist;
  const empty = P.mine && !(P.teams && P.teams.size) ? `You’re not following any teams yet. Open a match and tap “☆ Follow” next to a team or league.`
    : `No ${P.sport ? (SPORT_NAME[P.sport] || "").toLowerCase() + " " : ""}matches listed for ${P.when==="today" ? "today" : P.when==="tomorrow" ? "tomorrow" : P.when==="week" ? "the next 7 days" : "the coming weeks"} yet. Try “Everything listed”.`;
  const body = groups.length ? `<p class="muted">${list.length} ${list.length===1 ? "match" : "matches"}. Leagues and matches showing at the most places ${where} come first. Times are Cyprus time.</p>`
    + groups.map((g, i)=>foldCard("sp:" + g.c, `${SPORT_ICON[g.xs[0].f.sport] || "🏆"} ${esc(g.c)} <span class="muted">· ${nTxt(g.xs.length, "match", "matches")}${g.n ? ` · ${nTxt(g.n, "showing", "showings")}` : ""}</span>`, i < 3, g.xs.slice(0, s.dlim["spl:" + g.c] || 8).map(fxRow).join("") + (g.xs.length > (s.dlim["spl:" + g.c] || 8) ? `<button data-dmore="spl:${esc(g.c)}" data-step="20">Show ${g.xs.length - (s.dlim["spl:" + g.c] || 8)} more</button>` : ""))).join("")
    : FIXOK ? `<div class="card"><p>${empty}</p></div>` : late("fix", loadFixtures, "the matches");
  return head() + `<div class="card"><h2 style="font-size:20px;margin:0">📺 Sports on TV</h2><p class="muted" style="margin:6px 0 0">Find where the match is on. Tap a match to see every place showing it, say you’re going, or add it to a night plan. Watching earns points and sports achievements.</p></div>`
    + seasonCard() + distChips(true) + filters + body;
}
function fxRow({f, n}){
  const m = FIXMETA[f.id] || {}, bits = [n ? `📺 Showing at ${nTxt(n, "place", "places")}` : "Not listed at any bar yet", m.going ? `${m.going} going` : "", m.fans ? `${nTxt(+m.fans, "fan", "fans")} following` : ""].filter(Boolean);
  return `<button class="card fx-row" data-fixture="${f.id}" style="flex-direction:row;align-items:center;gap:12px${n ? "" : ";opacity:.8"}"><span style="flex:1;min-width:0;text-align:left"><b>${myTeam(f) ? `<span aria-label="One of your teams">★</span> ` : ""}${esc(f.title)}</b>${fxLive(f) ? ` <span class="tag">Live now</span>` : ""}${f.status==="postponed" ? ` <span class="tag">Postponed</span>` : ""}<br><span class="muted">${fxWhen(f)}</span><br><span class="muted">${bits.join(" · ")}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
}
function seasonCard(){
  if(!s.acct) return `<div class="card"><p style="margin:0"><button class="lnk" data-acct="open">Sign in</button> to follow your teams, get a message when they play and collect sports achievements.</p></div>`;
  const S = s.spt.season; if(!S || S.loading) return "";
  const w = S.watched || [], teams = S.teams || [];
  const last = w.slice(0, 3).map(x=>`<li>${SPORT_ICON[x.sport] || "🏆"} ${esc(x.title)} <span class="muted">· ${cyDay(x.at)}${bars[x.venue] ? " at " + bars[x.venue].name : ""}${x.auto ? " · checked by the app" : ""}</span></li>`).join("");
  return foldCard("sp:season", `🏟 Your season <span class="muted">· ${nTxt(w.length, "match", "matches")} watched</span>`, false,
    `${teams.length ? `<p style="margin:0 0 6px">Following: ${teams.map(t=>`<span class="tag">★ ${esc(t)}</span>`).join(" ")}</p>` : `<p class="muted">Follow a team or league from any match page and we’ll tell you on the day where it’s on.</p>`}
    ${last ? `<ul style="margin:0;padding-left:18px">${last}</ul>` : `<p class="muted">No matches watched yet. Check in at a bar while a match it’s showing is on.</p>`}
    <p class="muted">Each match you watch at a bar earns 8 points when the app checks your stay (20 minutes or more during the match), or 4 if you check in by hand (from 15 minutes before it starts until it ends) and confirm you stayed. <button class="lnk" data-spach>See your sports achievements ›</button></p>`);
}

/* ----- A match page ----- */
function fixtureView(id){
  const f = FIX.find(x=>x.id===id), back = `<button class="back" data-back>← Back</button>`;
  if(!f && !FIXOK) return back + late("fix", loadFixtures, "the match");
  if(!f) return back + `<div class="card"><h2>This match isn’t listed any more</h2><p class="muted">It may have finished or been taken off.</p></div>`;
  if(s.acct && !s.spt.season) loadMySports();
  const m = FIXMETA[f.id] || {}, here = inDist(), past = fxEnd(f) < Date.now();
  const km = e => kmTo(e.bar);
  const sh = fxShows(f.id).sort((a, b)=>(!!bars[a.bar].noPin - !!bars[b.bar].noPin) || (here.has(b.bar) - here.has(a.bar)) || (km(a) - km(b)) || bars[a.bar].name.localeCompare(bars[b.bar].name));
  const fol = t => { const on = !!(s.spt.teams && s.spt.teams.has(t)); return `<button data-spfollow="${esc(t)}" data-on="${on ? 1 : 0}" class="${on ? "on" : ""}" aria-pressed="${on}">${on ? "★ Following" : "☆ Follow"} ${esc(t)}</button>`; };
  const row = e => { const b = bars[e.bar], st = BPOS[e.bar] ? openState(e.bar, nowIso(), nowMin()) : "unknown";
    return `<div class="card"><div style="display:flex;gap:12px;align-items:center">${ltHtml(st)}<span style="flex:1;min-width:0"><button class="lnk" data-bar="${e.bar}"><b>${b.name}</b></button><br><span class="muted">${b.area}${awayBit(e.bar)}</span>${e.desc ? `<br><span>${e.desc}</span>` : ""}</span></div>
      <div class="chips" style="margin-top:8px">${goingBtn(e)}${planShowBtn(e)}<button data-show="${evKey(e)}">Details</button>${past ? "" : callBtn(e.bar)}</div></div>`; };
  const nearby = !sh.length && !past ? vis().filter(k=>(bars[k].tags || []).includes("sports") && isBar(k)).map(k=>[k, s.youSet ? kmTo(k) : -evCount(k)]).sort((a, b)=>a[1] - b[1]).slice(0, 6).map(x=>x[0]) : []; // nearest, or the busiest schedules
  const mine = myBiz().filter(x=>x.kind==="venue" && !sh.some(e=>e.bar===x.id));
  const stats = [m.fans ? nTxt(+m.fans, "fan following", "fans following") : "", m.going ? `${m.going} going` : "", +m.watched ? `${m.watched} watched at a bar` : ""].filter(Boolean);
  return `${back}<p class="tag" style="margin-top:12px">${SPORT_ICON[f.sport] || "🏆"} ${esc(f.competition)}</p><h1 style="font-size:26px">${esc(f.title)}</h1>
  <div class="card"><p style="margin:0"><b>${fxWhen(f)}</b> <span class="muted">(Cyprus time)</span>${fxLive(f) ? ` <span class="tag">Live now</span>` : past ? ` <span class="tag">Finished</span>` : ""}</p>
    ${f.status==="postponed" ? `<p role="status"><b>Postponed.</b> We’ll update the date when it’s known.</p>` : ""}${f.time_tbc ? `<p class="muted">The start time isn’t confirmed yet. Check with the bar on the day.</p>` : ""}${f.note ? `<p class="muted">${esc(f.note)}</p>` : ""}
    ${stats.length ? `<p class="muted" style="margin:6px 0 0">${stats.join(" · ")}</p>` : ""}
    <div class="chips" style="margin-top:8px">${[...fxTeams(f), f.competition].map(fol).join("")}</div></div>
  <h2 class="dh2">${past ? "Where it was shown" : "Where it’s showing"} <span class="muted">(${sh.length})</span></h2>
  ${sh.length ? `<p class="muted">${s.youSet ? "Nearest to the blue “You” marker first." : "A to Z." + nearBtn()}</p>` + sh.map(row).join("")
    : `<div class="card"><p style="margin:0">No bar has listed this match yet.${nearby.length ? ` These sports bars${s.youSet ? " near you" : ""} often show the big games, so it’s worth a call:` : ""}</p>${nearby.map(k=>`<div class="card" style="flex-direction:row;align-items:center;gap:12px"><button class="dealpick" data-bar="${k}" style="flex:1;min-width:0;flex-direction:row;align-items:center;gap:12px">${thumbSpan(bars[k].name)}<span style="flex:1;min-width:0;text-align:left"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area}${awayBit(k)}</span></span></button>${callBtn(k)}</div>`).join("")}</div>`}
  ${mine.length && !past ? `<div class="card"><h3>Showing it at your bar?</h3><p class="muted">Add it and everyone looking for this match will see you.</p><div class="chips">${mine.map(x=>`<button class="cta" data-spaddmine="${esc(x.id)}">＋ Add to ${x.name}</button>`).join("")}</div></div>` : ""}
  <div class="card"><h3>Points for watching</h3><p class="muted" style="margin:0">Check in at a bar showing it while the match is on. If the app checks your stay (20 minutes or more during the match) you get 8 points, or 4 if you check in by hand (from 15 minutes before it starts until it ends) and confirm you stayed. Matches count towards Kick-Off, Hat-Trick, True Colours and the other sports achievements.</p></div>`;
}
function openFixture(id){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "fixture"; s.id = id; render(false); }

/* ----- On a bar's page ----- */
function barSportsCard(k){
  const up = events.filter(e=>e.bar===k && e.fx && e.date>=nightOf()).sort(evOrder);
  if(!up.length) return "";
  const f = e => FIX.find(x=>x.id===e.fx);
  return foldCard("bsp:" + k, `📺 Sports on TV here <span class="muted">· ${up.length}</span>`, true, up.slice(0, s.dlim["bsp:" + k] || 6).map(e=>{ const x = f(e);
    return `<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span>${x ? SPORT_ICON[x.sport] || "🏆" : "📺"} ${x ? `<button class="lnk" data-fixture="${x.id}">${esc(x.title)}</button>` : e.title}<br><span class="muted">${x ? fxWhen(x) + " · " + esc(x.competition) : fmt(e.date) + " · " + e.time}</span></span><span class="chips">${goingBtn(e)}${planShowBtn(e)}</span></div>`; }).join("")
    + (up.length > (s.dlim["bsp:" + k] || 6) ? `<button data-dmore="bsp:${esc(k)}" data-step="10">Show more</button>` : ""));
}

/* ----- The owner's dashboard: Sports area (bars only) ----- */
const osp = id => cached(s.osp, id, "owner_sports", {p_venue:id}, 60000);
const osr = id => cached(s.osr, id, "owner_showing_rules", {p_venue:id}, 60000);
// "Matches you always show": one switch per competition (database: showing_rules, migration 197).
// A rule lists every match of that competition for the next 2 weeks, on nights the bar is open at kick-off.
function rulesCard(id){
  const R = osr(id);
  if(R.state==="loading") return `<div class="card"><p class="muted" role="status">Loading…</p></div>`;
  if(R.state==="error" || !R.d) return "";
  const on = {}; (R.d.rules || []).forEach(r=>{ on[r.competition] = r; });
  const comps = [{competition:"*", sport:"other", n:null}].concat((R.d.competitions || []).filter(c=>c.competition!=="*"));
  const fromUs = Object.values(on).some(r=>r.source==="muse" && r.active);
  const row = c => { const r = on[c.competition], isOn = !!(r && r.active), busy = s.ui.srbusy===c.competition;
    const lab = c.competition==="*" ? "All live sport we list" : esc(c.competition);
    const sub = c.competition==="*" ? "Every match and event in the Sports tab" : `${SPORT_ICON[c.sport] || "🏆"} ${nTxt(c.n, "match", "matches")} in the next 6 weeks`;
    return `<label class="row" style="cursor:pointer"><input type="checkbox" data-srule="${esc(c.competition)}" data-vid="${esc(id)}" ${isOn ? "checked" : ""} ${busy ? "disabled" : ""} style="width:22px;height:22px;flex:none"><span style="flex:1"><b>${lab}</b><br><span class="muted">${sub}${r && r.active && r.source==="muse" ? " · added by Cyprus Nights from your published pages" : ""}</span></span>${busy ? `<span class="muted" role="status">Saving…</span>` : ""}</label>`; };
  return foldCard("osr:" + id, `🔁 Matches you always show <span class="muted">· ${Object.values(on).filter(r=>r.active).length} on</span>`, Object.values(on).some(r=>r.active),
    `<p class="muted">Show a whole league without ticking each match. Every match is listed at your bar 2 weeks ahead, on nights you’re open at kick-off. Remove any single match and it stays off. Switching a league off takes its future matches off your page; anyone who said they’re going is told.</p>`
    + (fromUs ? `<p class="muted">Some are switched on because your website or social pages say you show them. Switch off anything that’s wrong.</p>` : "")
    + comps.map(row).join(""));
}
function sportsDash(id){
  const O = osp(id);
  if(O.state==="loading") return `<div class="card"><p class="muted" role="status">Loading…</p></div>`;
  if(O.state==="error" || !O.d) return `<div class="card"><p>This couldn’t be loaded. <button class="lnk" data-dreload>Try again</button></p></div>`;
  const d = O.d, pick = s.ofx[id] || (s.ofx[id] = new Set());
  const tiles = [[d.showings, "matches shown (last 4 months)"], [d.watchers, "watched here"], [d.auto, "of those checked by the app"], [d.loyal, "fans who came to 3 or more"]];
  const avg = d.match_avg!=null && d.other_avg!=null ? `<p style="margin:8px 0 0">On match nights you average <b>${d.match_avg}</b> verified visits, against <b>${d.other_avg}</b> on other nights.</p>` : "";
  const byDay = {}; (d.upcoming || []).forEach(u=>{ const k = fxNight(u); (byDay[k] = byDay[k] || []).push(u); });
  const upRow = u => { const on = pick.has(u.id), dist = u.places_here ? `${u.places_here} in your district` : "none in your district yet";
    return u.mine ? `<div class="row"><span>✅ <b>${esc(u.title)}</b><br><span class="muted">${esc(u.competition)} · ${u.time_tbc ? "time to be confirmed" : cyTime(u.kickoff)} · you’re showing it${u.fans ? ` · ${u.fans} fans following` : ""}</span></span><button data-sprm="${u.mine}">Remove</button></div>`
      : `<label class="row" style="cursor:pointer"><input type="checkbox" data-sppick="${u.id}" ${on ? "checked" : ""} style="width:22px;height:22px;flex:none"><span style="flex:1"><b>${SPORT_ICON[u.sport] || "🏆"} ${esc(u.title)}</b><br><span class="muted">${esc(u.competition)} · ${u.time_tbc ? "time to be confirmed" : cyTime(u.kickoff)} · ${u.fans ? `${u.fans} fans following · ` : ""}${dist}</span></span></label>`; };
  const days = Object.keys(byDay).sort();
  const pickCard = `<div class="card"><h3>📅 Pick the matches you’re showing</h3><p class="muted">Tick them and save. They go on your page, in the Sports tab and on each match’s page, and fans of those teams are told on the day. The next 3 weeks are listed.</p>
    ${days.length ? days.map(k=>foldCard("osp:" + id + ":" + k, `${fmt(k)} <span class="muted">· ${byDay[k].length}</span>`, k<=addDays(nightOf(), 2), byDay[k].map(upRow).join(""))).join("") : `<p class="muted">No fixtures are listed for the next 3 weeks yet. Add one below.</p>`}
    <div style="margin-top:10px"><button class="cta" data-spsave="${esc(id)}" ${pick.size && !s.ui.spbusy ? "" : "disabled"}>${s.ui.spbusy ? "Saving…" : pick.size ? `Show ${nTxt(pick.size, "match", "matches")}` : "Tick matches to show them"}</button></div></div>`;
  const F = s.ui.spf || (s.ui.spf = {sport:"football", comp:"", home:"", away:"", title:"", date:addDays(nightOf(), 1), time:"20:00"});
  const addCard = foldCard("osp:add:" + id, "＋ Add a match we haven’t listed", false, `<p class="muted">Something you’re showing isn’t in the list? Add it here and it’s listed at your bar straight away.</p>
    <label class="fl" for="spf-sport">Sport</label><select id="spf-sport" data-spf="sport">${Object.keys(SPORT_NAME).map(k=>`<option value="${k}" ${F.sport===k ? "selected" : ""}>${SPORT_NAME[k]}</option>`).join("")}</select>
    <label class="fl" for="spf-comp">League or competition</label><input id="spf-comp" data-spf="comp" maxlength="80" placeholder="e.g. Premier League" value="${esc(F.comp)}">
    <label class="fl" for="spf-home">Home team or first fighter</label><input id="spf-home" data-spf="home" maxlength="60" value="${esc(F.home)}">
    <label class="fl" for="spf-away">Away team or second fighter</label><input id="spf-away" data-spf="away" maxlength="60" value="${esc(F.away)}">
    <label class="fl" for="spf-title">Or a name instead (for darts, golf, a Grand Prix…)</label><input id="spf-title" data-spf="title" maxlength="100" placeholder="e.g. World Darts Championship evening session" value="${esc(F.title)}">
    <div style="display:flex;gap:8px"><span style="flex:1"><label class="fl" for="spf-date">Date</label><input id="spf-date" type="date" data-spf="date" value="${F.date}"></span><span style="flex:1"><label class="fl" for="spf-time">Start (Cyprus time)</label><input id="spf-time" type="time" data-spf="time" value="${F.time}"></span></div>
    ${F.err ? `<p role="alert" style="color:var(--accent)">${F.err}</p>` : ""}<button class="cta" data-spadd="${esc(id)}" style="margin-top:8px" ${F.busy ? "disabled" : ""}>${F.busy ? "Adding…" : "Add and show it"}</button>`);
  const past = (d.past || []).slice(0, s.dlim["osp:past:" + id] || 10);
  const pastCard = d.past && d.past.length ? foldCard("osp:past:" + id, "How your past matches went", false, `<p class="muted">Numbers only: we never show who.</p>` + past.map(p=>`<div class="row"><span><b>${esc(p.title)}</b><br><span class="muted">${cyDay(p.kickoff)} · ${esc(p.competition)}</span></span><span class="muted" style="text-align:right">${p.going} said going<br>${+p.auto_n + +p.hand_n} watched (${p.auto_n} by the app)</span></div>`).join("")
    + (d.past.length > past.length ? `<button data-dmore="osp:past:${esc(id)}" data-step="20">Show more</button>` : "")) : "";
  const comps = (d.by_comp || []).length ? dCard("What your fans watch here", `<ul style="margin:0;padding-left:18px">${d.by_comp.map(x=>`<li>${esc(x.c)} <span class="muted">· ${nTxt(x.n, "fan visit", "fan visits")}</span></li>`).join("")}</ul>`) : "";
  return dMuted("Show the matches you’re putting on and fans find you in the Sports tab. Every fan who watches a match here earns your bar 2 points, and there are sports awards for your bar too: Game On, Sports Bar, Matchday Magnet, Fortress and more.")
    + `<div class="card"><div class="dtiles">${tiles.map(([n, l])=>`<div class="dtile"><b>${n || 0}</b><span class="muted">${l}</span></div>`).join("")}</div>${avg}</div>`
    + rulesCard(id) + pickCard + addCard + pastCard + comps;
}

/* ----- Admin: fixtures ----- */
s.afx = {open:null, busy:false, err:""};
function adminFixturesCard(){
  const A = s.afx, up = FIX.filter(f=>fxEnd(f) > Date.now()).slice(0, A.lim || 25);
  const row = f => A.open===f.id ? fxEditForm(f) : `<div class="row"><span><b>${SPORT_ICON[f.sport] || "🏆"} ${esc(f.title)}</b>${f.status!=="scheduled" ? ` <span class="tag">${f.status}</span>` : ""}<br><span class="muted">${esc(f.competition)} · ${fxWhen(f)} · ${nTxt(fxShows(f.id).length, "place", "places")}</span></span><button data-afx="edit" data-id="${f.id}">Edit</button></div>`;
  return `<div class="card"><button data-afx="new">＋ Add a fixture</button>${A.open==="new" ? fxEditForm(null) : ""}${up.map(row).join("")}${FIX.filter(f=>fxEnd(f) > Date.now()).length > up.length ? `<button data-afx="more">Show more</button>` : ""}</div>`;
}
function fxEditForm(f){
  const A = s.afx, v = f || {sport:"football", competition:"", home:"", away:"", title:"", kickoff:new Date(Date.now() + 86400e3).toISOString(), status:"scheduled", time_tbc:false, note:""};
  const d = new Date(v.kickoff).toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}), t = cyTime(v.kickoff);
  return `<form class="card" data-afxform="${f ? f.id : ""}" style="gap:4px"><label class="fl" for="afx-sport">Sport</label><select id="afx-sport" name="sport">${Object.keys(SPORT_NAME).map(k=>`<option value="${k}" ${v.sport===k ? "selected" : ""}>${SPORT_NAME[k]}</option>`).join("")}</select>
    <label class="fl" for="afx-comp">Competition</label><input id="afx-comp" name="competition" required value="${esc(v.competition)}">
    <label class="fl" for="afx-home">Home</label><input id="afx-home" name="home" value="${esc(v.home || "")}"><label class="fl" for="afx-away">Away</label><input id="afx-away" name="away" value="${esc(v.away || "")}">
    <label class="fl" for="afx-title">Title</label><input id="afx-title" name="title" placeholder="Blank = Home vs Away" value="${esc(v.title)}">
    <div style="display:flex;gap:8px"><span style="flex:1"><label class="fl" for="afx-date">Date</label><input id="afx-date" type="date" name="date" value="${d}"></span><span style="flex:1"><label class="fl" for="afx-time">Start (Cyprus)</label><input id="afx-time" type="time" name="time" value="${t}"></span></div>
    <label><input type="checkbox" name="tbc" ${v.time_tbc ? "checked" : ""}> Start time not confirmed</label>
    <label class="fl" for="afx-status">Status</label><select id="afx-status" name="status">${["scheduled","postponed","cancelled"].map(k=>`<option ${v.status===k ? "selected" : ""}>${k}</option>`).join("")}</select>
    <label class="fl" for="afx-note">Note</label><input id="afx-note" name="note" maxlength="200" value="${esc(v.note || "")}">
    ${A.err ? `<p role="alert" style="color:var(--accent)">${A.err}</p>` : ""}<div class="chips"><button class="cta" type="submit" ${A.busy ? "disabled" : ""}>${A.busy ? "Saving…" : "Save"}</button><button type="button" data-afx="close">Close</button></div></form>`;
}
// A Cyprus date and time typed in a form, as a real moment (Cyprus is UTC+2 in winter, +3 in summer)
function cyIso(date, time){
  const guess = new Date(`${date}T${time || "20:00"}:00Z`);
  const off = (new Date(guess.toLocaleString("en-US", {timeZone:"Asia/Nicosia"})) - new Date(guess.toLocaleString("en-US", {timeZone:"UTC"}))) / 60000;
  return new Date(guess.getTime() - off * 60000).toISOString();
}

/* ----- Clicks and typing ----- */
app.addEventListener("click", async e=>{
  const fx = e.target.closest("[data-fixture]"); if(fx){ openFixture(fx.dataset.fixture); return; }
  if(e.target.closest("[data-spach]")){ openPassport(); return; }
  const t = e.target.closest("[data-spsport],[data-spwhen],[data-spmine]");
  if(t){ const P = s.spt;
    if("spsport" in t.dataset) P.sport = t.dataset.spsport;
    else if("spwhen" in t.dataset) P.when = t.dataset.spwhen;
    else { if(!s.acct){ goLogin(); return; } P.mine = !P.mine; }
    render(true); return; }
  const fo = e.target.closest("[data-spfollow]"); if(fo){ followTeam(fo.dataset.spfollow, fo.dataset.on!=="1"); return; }
  const am = e.target.closest("[data-spaddmine]"); if(am && s.view==="fixture"){
    const {error} = await sb.rpc("owner_add_showings", {p_venue:am.dataset.spaddmine, p_fixtures:[s.id]});
    if(error){ toolNote("Couldn’t add it", "Please try again in a moment."); render(true); return; }
    delete s.osp[am.dataset.spaddmine]; await reloadEvents(); loadFixMeta(); toolNote("Added", `It’s listed at ${bars[am.dataset.spaddmine].name} now.`); render(true); return; }
  const sr = e.target.closest("[data-srule]"); if(sr){ const id = sr.dataset.vid, comp = sr.dataset.srule, want = sr.checked;
    const name = comp==="*" ? "all live sport" : comp;
    if(!want && !confirm(`Stop always showing ${name}? Its future matches come off your page, and anyone who said they’re going is told.`)){ sr.checked = true; return; }
    s.ui.srbusy = comp; render(true);
    const {data, error} = await sb.rpc("owner_set_showing_rule", {p_venue:id, p_competition:comp, p_on:want});
    s.ui.srbusy = null; delete s.osr[id]; delete s.osp[id];
    if(error) toolNote("Couldn’t save that", "Please try again in a moment.");
    else { await reloadEvents(); loadFixMeta(); const n = (data && data.changed) || 0;
      toolNote("Saved", want ? `${nTxt(n, "match is", "matches are")} listed at your bar now. New ones are added each morning.` : `${nTxt(n, "match", "matches")} taken off your page.`); }
    render(true); return; }
  const pk = e.target.closest("[data-sppick]"); if(pk){ const id = s.id, set = s.ofx[id] || (s.ofx[id] = new Set()); if(pk.checked) set.add(pk.dataset.sppick); else set.delete(pk.dataset.sppick); render(true); return; }
  const sv = e.target.closest("[data-spsave]"); if(sv){ const id = sv.dataset.spsave, set = s.ofx[id]; if(!set || !set.size || s.ui.spbusy) return;
    s.ui.spbusy = true; render(true);
    const {data, error} = await sb.rpc("owner_add_showings", {p_venue:id, p_fixtures:[...set]});
    s.ui.spbusy = false;
    if(error) toolNote("Couldn’t save that", "Please try again in a moment.");
    else { set.clear(); delete s.osp[id]; await reloadEvents(); loadFixMeta(); toolNote("Saved", `${nTxt(data || 0, "match is", "matches are")} listed at your bar now.`); }
    render(true); return; }
  const rm = e.target.closest("[data-sprm]"); if(rm){ const id = s.id;
    if(!confirm("Stop showing this match? Anyone who said they’re going will be told.")) return;
    const {data, error} = await sb.rpc("owner_remove_showing", {p_event:rm.dataset.sprm});
    if(error) toolNote("Couldn’t remove it", "Please try again in a moment.");
    else { delete s.osp[id]; await reloadEvents(); toolNote("Removed", data==="cancelled" ? "People who said they’re going have been told." : "It’s off your page."); }
    render(true); return; }
  const ad = e.target.closest("[data-spadd]"); if(ad){ const id = ad.dataset.spadd, F = s.ui.spf; if(F.busy) return;
    F.err = "";
    if(!F.comp.trim()) F.err = "Add the league or competition.";
    else if(!F.title.trim() && !(F.home.trim() && F.away.trim())) F.err = "Add both teams, or a name for the event.";
    else if(!F.date) F.err = "Add the date.";
    if(F.err){ render(true); return; }
    F.busy = true; render(true);
    const {error} = await sb.rpc("owner_add_fixture", {p_venue:id, p_sport:F.sport, p_competition:F.comp.trim(), p_home:F.home.trim(), p_away:F.away.trim(), p_title:F.title.trim(), p_kickoff:cyIso(F.date, F.time)});
    F.busy = false;
    if(error){ F.err = /bad_time/.test(error.message) ? "The date must be from today up to 4 months ahead." : /too_many/.test(error.message) ? "You’ve added a lot of matches today. Please try again tomorrow." : "That couldn’t be added. Please try again."; render(true); return; }
    s.ui.spf = null; delete s.osp[id]; await Promise.all([reloadEvents(), loadFixtures()]); toolNote("Added", "The match is listed at your bar now."); render(true); return; }
  const a = e.target.closest("[data-afx]"); if(a){ const A = s.afx, v = a.dataset.afx; A.err = "";
    if(v==="edit") A.open = a.dataset.id; else if(v==="new") A.open = "new"; else if(v==="close") A.open = null; else if(v==="more") A.lim = (A.lim || 25) + 50;
    render(true); return; }
});
app.addEventListener("input", e=>{ const f = e.target.closest("[data-spf]"); if(f && s.ui.spf) s.ui.spf[f.dataset.spf] = f.value; });
app.addEventListener("change", e=>{ const f = e.target.closest("[data-spf]"); if(f && s.ui.spf) s.ui.spf[f.dataset.spf] = f.value; });
app.addEventListener("submit", async e=>{
  const f = e.target.closest("[data-afxform]"); if(!f) return; e.preventDefault();
  const A = s.afx; if(A.busy) return;
  const g = n => (f.elements[n].value || "").trim(), id = f.dataset.afxform;
  const p = {sport:g("sport"), competition:g("competition"), home:g("home"), away:g("away"), title:g("title") || [g("home"), g("away")].filter(Boolean).join(" vs "), kickoff:cyIso(g("date"), g("time")), tbc:f.elements.tbc.checked, status:g("status"), note:g("note")};
  if(id) p.id = id;
  if(!p.competition || !p.title){ A.err = "Add the competition and the teams or a title."; render(true); return; }
  A.busy = true; render(true);
  const {error} = await sb.rpc("admin_fixture_save", {p});
  A.busy = false;
  if(error){ A.err = "That couldn’t be saved: " + error.message; render(true); return; }
  A.open = null; await Promise.all([loadFixtures(), reloadEvents()]); toolNote("Saved", "The fixture is updated."); render(true);
});

/* ===== An app left open stays up to date =====
   Phones can keep the app open in the background for days, so two things are checked when it comes back, and once a minute:
   1. A new night (it changes at 6am, see TODAY): the app's dates move on at once, and then it reloads to fetch the new shows and deals.
   2. A new version: each publish writes version.txt (.github/workflows/pages.yml). Looked at after 20+ minutes away.
   A reload is quiet and comes back to the same page. It never happens without a connection (the page itself isn't kept on the phone,
   so it would leave an empty screen), while something is half done, or while a visit or a night is being recorded. */
let verNow = null, hiddenAt = 0, usedAt = Date.now(), dayOld = false, verAsk = false, freshBusy = false;
async function liveVersion(){
  const c = window.AbortController ? new AbortController() : null, t = setTimeout(()=>c && c.abort(), 5000);
  try { const r = await fetch("version.txt?x=" + Date.now(), {cache:"no-store", signal:c ? c.signal : undefined}); return r.ok ? (await r.text()).trim() : null; } catch(err) { return null; } finally { clearTimeout(t); }
}
liveVersion().then(v => { verNow = v; });
// "Today" moves on, with everything that was still on the old night
function dayMoveOn(){
  const n = nightIso(); if(n===TODAY) return false;
  const was = TODAY, mon = iso => Math.min(MAX, Math.max(MIN, monthIdx(iso))); TODAY = n;
  if(!s.day || s.day < n) s.day = n;
  if(s.mi===mon(was)) s.mi = mon(n);
  Object.values(s.pc || {}).forEach(c=>{ if(c.day===was) c.day = n; if(c.mi===mon(was)) c.mi = mon(n); });
  mapClock(); return true;
}
// Pages where someone may be halfway through something, anything typed, an open pop-up, or a visit or night being recorded
const HALFWAY = ["login", "add", "addact", "plan", "myplan", "splan", "review", "find", "shoppick", "search"];
function halfDone(){
  return HALFWAY.includes(s.view) || !!s.pinning || !!s.drawing || !!s.rf || !!s.track || !!s.night || !!document.querySelector(".modal")
    || [...document.querySelectorAll("textarea, input[type=text], input[type=search], input[type=email], input[type=url], input[type=tel], input:not([type])")].some(el => !el.readOnly && el.value.trim());
}
async function freshen(back){
  if(document.hidden) return;
  if(s.saved || DATA==="error") retryLists(); // a weak signal earlier: try for the newest lists (01_map_data.js)
  if(DATA!=="ready") return;
  if(back){ if(hiddenAt && Date.now() - hiddenAt >= 20*60000) verAsk = true; hiddenAt = 0; }
  if(dayMoveOn()){ dayOld = true; render(true); }
  // On the way back in the page can be swapped at once; later only when nobody has touched it for two minutes
  if(!(dayOld || verAsk) || freshBusy || halfDone() || (!back && Date.now() - usedAt < 120000)) return;
  freshBusy = true; const at = Date.now(), v = await liveVersion(); freshBusy = false;
  if(!v) return; // no connection, or too slow: tried again in a minute
  if(!dayOld && (!verNow || v===verNow)){ verAsk = false; if(!verNow) verNow = v; return; }
  if(document.hidden || halfDone() || usedAt > at) return;
  savePlace(window.scrollY); reloadApp();
}
["pointerdown", "keydown", "wheel", "touchmove"].forEach(t=>document.addEventListener(t, ()=>{ usedAt = Date.now(); }, {passive:true, capture:true}));
document.addEventListener("visibilitychange", ()=>{ if(document.hidden) hiddenAt = Date.now(); else freshen(true); });
window.addEventListener("pageshow", e=>{ if(e.persisted) freshen(true); });
setInterval(()=>freshen(false), 60000);
