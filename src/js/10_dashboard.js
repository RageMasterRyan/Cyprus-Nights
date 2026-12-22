/* ===== Owner dashboard (dev note 26, 17 Dec 2026) =====
   Read docs/OWNER_DASHBOARD.md before changing anything here: it explains why each part is the way it is, so a later
   change doesn't undo a decision by accident.
   The old dashboard put every tool and every number on one long page, which owners found overwhelming. Now it has
   three levels, each with one job:
     1. Home: tonight, what needs you, this week's key numbers, and one big button for each area.
     2. An area (Shows, Requests, Deals, Stats, Regulars, Points, Promote, Profile): one kind of task per page.
     3. In Stats, every number opens its own page with the detail behind it: when, what, and how it changed.
        Never who: owners never see who checked in, followed or is going (privacy.html promises this).
   Where you are: s.manage = "<view>:<id>" (in the dashboard), s.dp = area ("" = home), s.dst = stat page
   ("" = the stats page itself). Pull-to-refresh keeps them, and the Android back button goes up one level. */
s.dp = ""; s.dst = ""; s.dlim = {}; s.od = {};
// owner_detail (migration 156) feeds the stat pages: one lookup per page, cached and refreshed quietly.
// "live" (tonight on the home page) refreshes every minute, the rest every 2 minutes.
const od = (kind, id, what, days) => cached(s.od, [kind, id, what, days || 7].join(":"), "owner_detail", {p_kind:kind, p_id:id, p_what:what, p_days:days || 7}, what==="live" ? 60000 : 120000);
const bizRec = (kind, id) => kind==="venue" ? bars[id] : kind==="act" ? acts.find(a=>a.id===id) : taxis[id];
const pctOf = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";

/* ----- Times: always Cyprus time, and a night runs 6am to 6am (1am on Saturday is still Friday night) ----- */
let CY_FMT = null; try { CY_FMT = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Nicosia", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"}); } catch(_){}
function cyParts(iso){
  const d = new Date(iso);
  if(!CY_FMT) return {date:isoOf(d), h:d.getHours(), hm:String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0")};
  const o = {}; CY_FMT.formatToParts(d).forEach(p=>{ o[p.type] = p.value; });
  const h = (+o.hour) % 24; return {date:`${o.year}-${o.month}-${o.day}`, h, hm:String(h).padStart(2, "0") + ":" + o.minute};
}
const dHm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
const curNight = () => nowMin() < 360 ? isoPrev(nowIso()) : nowIso();
const fmtDM = d => new Date(d + "T12:00:00").toLocaleDateString("en-GB", {day:"numeric", month:"short"});
const nightTxt = (d, night) => d===night ? "Tonight" : d===isoPrev(night) ? "Last night" : fmt(d);

/* ----- Small building blocks ----- */
const dCard = (title, body) => body ? `<div class="card">${title ? `<h3>${title}</h3>` : ""}${body}</div>` : "";
const dTip = t => `<p class="dtip"><span aria-hidden="true">💡</span> <span>${t}</span></p>`;
const dMuted = t => `<p class="muted">${t}</p>`;
const dRow = (x, days) => `<button class="drow" data-dst="${x.k}"${days ? ` data-days="${days}"` : ""}><span><b>${x.title}</b>${x.sum ? `<span class="muted">${x.sum}</span>` : ""}</span><span class="chev" aria-hidden="true">›</span></button>`;
const dTile = (t, home) => `<button class="dtile" data-dst="${t.k}"${home ? ` data-days="7"` : ""}><b>${t.big}</b><span>${t.label}</span>${(home ? t.short : t.sub) ? `<span class="muted">${home ? t.short : t.sub}</span>` : ""}</button>`;
// "Last" then three short buttons, so all three fit on one line on a phone
const dPeriod = days => `<div class="chips" role="group" aria-label="Show the last" style="align-items:center"><span class="muted" aria-hidden="true">Last</span>${[7,30,90].map(n=>`<button data-stp="${n}" aria-pressed="${n===days}" class="${n===days ? "on" : ""}">${n} days</button>`).join("")}</div>`;
const dLoad = o => o.state==="error" ? `<div class="card"><p class="muted">This couldn’t be loaded.</p><button data-dreload>Try again</button></div>` : `<div class="card"><p class="muted" role="status">Loading the details…</p></div>`;
const dBig = (n, label, trend, facts) => `<div class="card"><p class="dbig">${n}</p><p style="margin:0">${label}</p>${trend ? `<p class="muted" style="margin:4px 0 0">${trend}</p>` : ""}${(facts || []).filter(Boolean).length ? `<ul class="dfacts">${facts.filter(Boolean).map(f=>`<li>${f}</li>`).join("")}</ul>` : ""}</div>`;
const secOf = (M, k) => (M.S || []).find(x=>x.k===k);
const secCard = (M, k) => { const x = secOf(M, k); return x && !x.empty ? dCard(x.title, x.body) : ""; };
const dRows = html => html ? `<div class="drows">${html}</div>` : "";
const relRows = (M, keys) => { const L = keys.map(k=>secOf(M, k)).filter(Boolean); return L.length ? dCard("Related", dRows(L.map(x=>dRow(x)).join(""))) : ""; };
// The header of every page inside the dashboard. Test profiles say so on every page (CLAUDE.md).
function dTop(kind, id, icon, title, back){
  const x = bizRec(kind, id) || {};
  return `${back || `<button class="back" data-dp="">← Dashboard</button>`}${x.test ? `<p class="dtest" role="note"><span aria-hidden="true">🧪</span> Test profile: everything here is test data.</p>` : ""}
    <h1 style="font-size:24px;margin-bottom:0"><span aria-hidden="true">${icon}</span> ${title}</h1><p class="muted" style="margin-top:2px">${x.name || ""}</p>`;
}

/* ----- Charts. One series each, numbers always written out, and a table for screen readers (see the dataviz notes) ----- */
// Bars per day; over 90 days, per week so each bar is still tappable-size
function dayChart(daily, one, many, key){
  key = key || "n"; if(!daily || !daily.length) return "";
  let pts = daily.map(x=>({day:x.day, n:+x[key] || 0}));
  const weekly = pts.length > 31;
  if(weekly){ const w = []; for(let i = pts.length; i > 0; i -= 7){ const g = pts.slice(Math.max(0, i - 7), i); w.unshift({day:g[0].day, to:g[g.length - 1].day, n:g.reduce((a,x)=>a + x.n, 0)}); } pts = w; }
  const max = Math.max(1, ...pts.map(x=>x.n)), H = 72, best = pts.reduce((a,b)=>b.n>a.n ? b : a);
  const lbl = x => weekly ? `${fmtDM(x.day)}–${fmtDM(x.to)}` : new Date(x.day + "T12:00:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric"});
  const cols = pts.map(x=>{ const h = x.n ? Math.max(3, Math.round(x.n / max * H)) : 0; return `<span class="ibar" data-tip="${lbl(x)}: ${nTxt(x.n, one, many)}" style="height:${H}px"><span style="height:${h}px"></span></span>`; }).join("");
  const table = `<table class="itable"><caption class="sr-only">${many[0].toUpperCase() + many.slice(1)} per ${weekly ? "week" : "day"}</caption><thead><tr><th scope="col">${weekly ? "Week" : "Day"}</th><th scope="col">How many</th></tr></thead><tbody>${pts.map(x=>`<tr><td>${lbl(x)}</td><td>${x.n}</td></tr>`).join("")}</tbody></table>`;
  return `<div class="ichart" aria-hidden="true"><div class="icols"${pts.length > 20 ? ` style="gap:1px"` : ""}>${cols}</div><div class="iaxis"><span>${weekly ? "Week of " + fmtDM(pts[0].day) : lbl(pts[0])}</span><span>${weekly ? "This week" : "Today"}</span></div></div>
    <p class="iy">${best.n ? `Best ${weekly ? "week" : "day"}: ${lbl(best)}, ${nTxt(best.n, one, many)}.` : `None in this period yet.`}</p>
    <details class="ifold"><summary>Show as a table</summary>${table}</details>`;
}
// Night of the week × time of night, with the count in every square (colour only makes busy squares easier to spot)
const DBANDS = [["Before 5pm", h=>h >= 6 && h < 17], ["5–8pm", h=>h >= 17 && h < 20], ["8–11pm", h=>h >= 20 && h < 23], ["11pm–2am", h=>h >= 23 || h < 2], ["2–6am", h=>h >= 2 && h < 6]];
const DNIGHTS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function busyGrid(times, one, many, cap){
  if(!times.length) return "";
  const g = DNIGHTS.map(()=>DBANDS.map(()=>0));
  times.forEach(t=>{ const p = cyParts(t), n = p.h < 6 ? isoPrev(p.date) : p.date, wd = (new Date(n + "T12:00:00").getDay() + 6) % 7, b = DBANDS.findIndex(x=>x[1](p.h)); if(b >= 0) g[wd][b]++; });
  const all = [].concat(...g), max = Math.max(1, ...all); let bi = 0, bj = 0;
  g.forEach((r, i)=>r.forEach((v, j)=>{ if(v > g[bi][bj]) { bi = i; bj = j; } }));
  const clear = all.filter(v=>v===g[bi][bj]).length===1; // only call a slot "busiest" if it beats every other slot
  const cell = v => v ? `<td style="--a:${(0.1 + 0.4 * v / max).toFixed(2)}">${v}</td>` : `<td><span aria-hidden="true">·</span><span class="sr-only">0</span></td>`;
  return `${g[bi][bj] && clear ? `<p>Busiest: <b>${DOW[bi]}, ${DBANDS[bj][0]}</b> (${nTxt(g[bi][bj], one, many)}).</p>` : ""}
    <div class="dgrid-w"><table class="dgrid"><caption class="sr-only">${cap}</caption><thead><tr><th scope="col"><span class="sr-only">Night</span></th>${DBANDS.map(b=>`<th scope="col">${b[0]}</th>`).join("")}</tr></thead>
    <tbody>${g.map((r, i)=>`<tr><th scope="row">${DNIGHTS[i]}</th>${r.map(cell).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="muted" style="font-size:13px;margin-top:4px">Each square shows how many. A night runs until 6am, so 1am on a Saturday counts as Friday night.</p>`;
}
// Individual records (a check-in, a follow, a code used…), newest first, grouped by night or day, 30 at a time
function dRecs(key, rows, groupOf, headOf, lineOf){
  if(!rows.length) return "";
  const lim = s.dlim[key] || 30, out = []; let cur = null;
  rows.slice(0, lim).forEach(r=>{ const g = groupOf(r); if(!cur || cur.g!==g){ cur = {g, items:[]}; out.push(cur); } cur.items.push(r); });
  return out.map(x=>`<h4 class="drec-h">${headOf(x.g, rows.filter(r=>groupOf(r)===x.g))}</h4><ul class="drec">${x.items.map(lineOf).join("")}</ul>`).join("")
    + (rows.length > lim ? `<button data-dmore="${key}" style="margin-top:8px">Show ${Math.min(30, rows.length - lim)} more</button>` : "");
}
const recLi = (time, txt) => `<li>${time ? `<time>${time}</time>` : ""}<span>${txt}</span></li>`;

/* ----- Navigation inside the dashboard ----- */
function dashTo(dp, dst, up){
  s.dp = dp || ""; s.dst = dst || ""; if(up) s._back = true;
  render(false);
  const h = app.querySelector("h1"); if(h){ h.tabIndex = -1; try { h.focus({preventScroll:true}); } catch(_){} }
}
// Up one level (Android back button): a stat page → the stats page → the dashboard home
function dashUp(){
  if(!s.manage || !inDash(s.view, s.id)) return false;
  if(s.dst){ dashTo("stats", "", true); return true; }
  if(s.dp){ dashTo("", "", true); return true; }
  return false;
}
function openBiz(kind, id, dp, dst){
  if(inDash(VIEW_OF[kind], id) && s.view===VIEW_OF[kind] && s.id===id){ dashTo(dp, dst); return; }
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = VIEW_OF[kind]; s.id = id; s.manage = s.view + ":" + id; s.dp = dp || ""; s.dst = dst || "";
  render(false);
}
// Old tool names (from notifications, the tour and older buttons) → where they live now
const TOOL_AREA = {req:"req", add:"shows", shows:"shows", tools:"shows", deals:"deals", stats:"stats", reviews:"stats", edit:"profile", tags:"profile", taxis:"profile", profile:"profile", share:"promote", poster:"promote", promote:"promote", shop:"points", points:"points", regs:"regs"};
function openTool(tab){
  const kind = bizKindHere(); if(!kind || !canManage(kind, s.id)) return;
  if(!inDash(s.view, s.id)){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.manage = s.view + ":" + s.id; }
  if(tab==="add") s.fold["dash:" + kind + ":add"] = true;
  if(tab==="poster") s.fold["poster:" + s.id] = true;
  if(tab==="shop") s.fold["dash:bizshop:" + kind] = true;
  dashTo(TOOL_AREA[tab] || "", tab==="reviews" ? "reviews" : "");
  if(tab==="add"){ const f = document.getElementById(kind==="venue" ? "of-title" : "af-title"); if(f) f.scrollIntoView({block:"center"}); }
  if(tab==="poster"){ const p = document.querySelector(`[data-fold="poster:${CSS.escape(s.id)}"]`); if(p) p.scrollIntoView({block:"start"}); }
  if(tab==="shop"){ const p = document.querySelector(`[data-fold="dash:bizshop:${kind}"]`); if(p) p.scrollIntoView({block:"start"}); }
}
app.addEventListener("click", e=>{
  const m = e.target.closest("[data-dmore]"); if(m){ const k = m.dataset.dmore, step = +(m.dataset.step || 30); s.dlim[k] = (s.dlim[k] || step) + step; render(true); return; }
  const r = e.target.closest("[data-dreload]");
  if(r){ const kind = bizKindHere(); if(!kind) return; const pre = kind + ":" + s.id;
    [s.ost, s.ins, s.od, s.oip, s.stay, s.bps, s.aud].forEach(st=>Object.keys(st).forEach(k=>{ if(k===pre || k.startsWith(pre + ":")) delete st[k]; })); render(true); return; }
  const a = e.target.closest("[data-dp],[data-dst]"); if(!a) return;
  const kind = bizKindHere(); if(!kind || !inDash(s.view, s.id)) return;
  if(a.dataset.days) s.stp = +a.dataset.days;
  if("addopen" in a.dataset) s.fold["dash:" + kind + ":add"] = true;
  if("dp" in a.dataset) dashTo(a.dataset.dp, a.dataset.dst || "", a.dataset.dp==="");
  else dashTo("stats", a.dataset.dst, a.dataset.dst==="");
  if("addopen" in a.dataset){ const f = document.getElementById(kind==="venue" ? "of-title" : "af-title"); if(f){ f.scrollIntoView({block:"center"}); f.focus({preventScroll:true}); } }
});

/* ----- The dashboard: home, an area, the stats page or a stat page ----- */
function dashAreas(kind, id){
  const v = kind==="venue", A = [];
  if(kind!=="taxi"){
    const wk = bizWeek(kind, id).length, rq = bizReqs(kind, id).length;
    A.push({k:"shows", icon:"🎤", title:"Shows", status:wk ? `${nTxt(wk, "show", "shows")} in the next 7 days` : "Nothing on in the next 7 days", alert:!wk});
    A.push({k:"req", icon:"📥", title:"Booking requests", status:rq ? `${rq} waiting for your answer` : "None waiting", alert:rq > 0});
  }
  if(v){ const n = (DEALS[id] || []).length + (((s.perks[id] || {}).deals) || []).length;
    A.push({k:"deals", icon:"🏷", title:"Deals", status:n ? `${nTxt(n, "deal", "deals")} running or coming up` : "No deals running"});
    const sp = events.filter(e=>e.bar===id && e.fx && e.date>=TODAY && e.date<=addDays(TODAY, 6)).length;
    A.push({k:"sports", icon:"📺", title:"Sports on TV", status:sp ? `${nTxt(sp, "match", "matches")} in the next 7 days` : "Pick the matches you’re showing"}); }
  A.push({k:"stats", icon:"📊", title:"Your stats", status:"Every number, with the detail behind it"});
  if(v){ barExtras(id); const r = s.regs[id]; A.push({k:"regs", icon:"👑", title:"Regulars and rewards", status:r ? `${nTxt(r.count, "Regular", "Regulars")} right now` : "Challenges and thank-yous"}); }
  if(kind!=="taxi"){ const d = bizP(kind, id), lv = d ? bizLevelOf(+d.points || 0, kind) : null;
    A.push({k:"points", icon:"🏅", title:"Points and achievements", status:lv ? `Level ${lv.level}${d.can_buy ? ` · ${(+d.balance || 0).toLocaleString("en-GB")} to spend` : ""}` : "Your level, achievements and shop"});
    A.push({k:"promote", icon:"📣", title:"Promote", status:v ? "Pictures, posters and your link" : "Pictures and your link"}); }
  const pc = profCheck(kind, id);
  A.push({k:"profile", icon:"✏️", title:"Profile", status:pc.done===pc.all ? "Everything filled in" : `${pc.done} of ${pc.all} filled in`, alert:pc.items.some(i=>!i[2] && i[3])});
  return A;
}
// What a complete profile has. The fourth value marks the ones that matter most (they go in "Needs your attention").
function profCheck(kind, id){
  const x = bizRec(kind, id) || {}, v = kind==="venue", t = kind==="taxi";
  const items = [["pic", "A profile picture", !!x.pic, true],
    v || t ? ["hours", "Opening hours", !!HRS[id], true] : ["desc", "A one-line description", !!(x.act && String(x.act).trim()), false],
    v || t ? ["phone", "A phone number", !!(x.phone || x.tel), v || t] : null,
    ["bio", "A bio (the “Bio” box below)", !!(x.bio && String(x.bio).trim()), false],
    ["links", "A website or social link", !!(x.links && x.links.length), false],
    t ? null : ["tags", v ? "Tags (live music, sea view…)" : "Music style tags", !!(x.tags && x.tags.length), false],
    ["banner", "A banner picture", !!x.banner, false]].filter(Boolean);
  return {items, done:items.filter(i=>i[2]).length, all:items.length};
}
function dashView(kind, id){
  const x = bizRec(kind, id); if(!x) return `<button class="back" data-back>← Back</button><div class="card"><p>This page isn’t available.</p></div>`;
  const T = kind==="venue" ? ownerCard(id, true) : kind==="act" ? actOwnerCard(id, true) : taxiOwnerCard(id, true);
  if(typeof T==="string") return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">${x.name}</h1>${T}`;
  const dp = dashAreas(kind, id).some(a=>a.k===s.dp) ? s.dp : "";
  if(dp==="stats") return dashStats(kind, id);
  if(dp) return dashArea(kind, id, dp, T);
  return dashHome(kind, id, T);
}

/* ----- 1. Home ----- */
function dashHome(kind, id, T){
  const x = bizRec(kind, id), own = ownsIt(kind, id);
  const head = `<button class="back" data-back>← Back</button>${x.test ? TESTNOTE : ""}<p class="muted" style="margin:4px 0 0">${own ? "💼 Your dashboard" : "🛠 Admin tools"} · only you can see this page</p><h1 style="font-size:26px;margin-top:2px">${x.name}</h1>${T.badge || ""}${T.adm ? ADMNOTE : ""}
    <div class="chips" style="margin:8px 0 4px"><button data-biz="public">👁 See ${own ? "your" : "the"} public page</button>${own && kind!=="taxi" ? `<button data-tour="start">🧭 Take the tour</button>` : ""}${own && myBiz().length > 1 ? `<button data-biz="switch">🔁 Switch business</button>` : ""}</div>`;
  return head + dCard(kind==="taxi" ? "🌙 Right now" : "🌙 Tonight", dTonight(kind, id))
    + dCard(own ? "Needs your attention" : "Needs the owner’s attention", dTodo(kind, id, own))
    + dCard("This week", dWeek(kind, id)) + dFavHome(kind, id)
    + `<h2 class="dh2">Your tools</h2><nav aria-label="Your tools"><div class="dtools">${dashAreas(kind, id).map(a=>`<button class="dtool${a.alert ? " alert" : ""}" data-dp="${a.k}"><span class="dtool-i" aria-hidden="true">${a.icon}</span><b>${a.title}</b><span class="muted">${a.status}</span></button>`).join("")}</div></nav>`
    + (own && kind!=="taxi" ? tourHtml(kind, id) : "");
}
// Tonight: opening hours, who's in (as numbers), and tonight's shows with the update and highlight buttons
function dTonight(kind, id){
  const v = kind==="venue", L = kind==="taxi" ? null : od(kind, id, "live"), live = L && L.state==="ready" ? L.d : null;
  const night = (live && live.night) || curNight();
  let out = "";
  if(v || kind==="taxi"){
    const st = openState(id, nowIso(), nowMin()), w = HRS[id], h = w && w[new Date(night + "T12:00:00").getDay()];
    const t = closedOn(id, night) ? `<b>Closed today</b> · you’ve set a closed day` : st==="unknown" ? `Your opening hours aren’t set yet, so people can’t see when you’re open. <button class="lnk" data-dp="profile">Add them ›</button>`
      : `<b>${st==="open" ? "Open now" : "Closed now"}</b> · ${dayRanges(h).length ? `tonight ${dayRanges(h).map(r=>dHm(r[0])+"–"+dHm(r[1])).join(", ")}` : "closed tonight (your weekly hours)"}`;
    out += `<p style="display:flex;gap:8px;align-items:center;margin:0">${ltHtml(st)} <span>${t}</span></p>`;
  }
  if(kind==="taxi") return out + `<p class="muted" style="margin:6px 0 0">${(TREC[id] || []).length ? recTxt(id) + ". " : ""}People can call you from your page${(bizRec(kind, id) || {}).phone ? "" : " once you add a phone number"}.</p>`;
  const fact = (n, one, many, dst) => `<button class="dfact" data-dst="${dst}" data-days="7"><b>${n}</b> ${n===1 ? one : many}</button>`;
  if(live) out += `<div class="dfacts-b">${v ? fact(+live.here, "person here now", "people here now", "checkins") + fact(+live.checkins, "check-in tonight", "check-ins tonight", "checkins") + fact(+live.stays, "verified visit tonight", "verified visits tonight", "stays")
      : fact(+live.stays, "verified visit at tonight’s show", "verified visits at tonight’s show", "stays")}${fact(+live.going, "person going tonight", "people going tonight", "going")}</div>${v ? `<p class="muted" style="font-size:13px;margin:4px 0 0">“Here now” counts people who checked in during the last 2 hours, or who the phone app shows are still here, unless they’ve left.</p>` : ""}`;
  else if(L && L.state==="loading") out += `<p class="muted" role="status">Loading tonight…</p>`;
  if(v){ const dl = dealsOn(id, night).filter(d=>!isListing(d));
    out += dl.length ? `<h4 class="drec-h">${dl.length===1 ? "Today’s deal" : "Today’s deals"}</h4>` + dl.map(d=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1"><b>${esc(d.title)}</b><br><span class="muted">${d.start_time ? esc(d.start_time + "–" + d.end_time) : "All day"}</span></span></div>`).join("")
      : `<p style="margin:10px 0 4px">No deal on today. Deals bring people in: members see them on the Deals list and your page.</p><button data-dp="deals">＋ Add a deal</button>`; }
  const shows = events.filter(e=>e.date===night && !e.cancelled && bizMatch(kind, id)(e)).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  out += shows.length ? `<h4 class="drec-h">${shows.length===1 ? "Tonight’s show" : "Tonight’s shows"}</h4>` + shows.map(e=>dShowRow(kind, id, e, night)).join("")
    : `<p style="margin:10px 0 4px">${v ? "Nothing on tonight." : "No gig tonight."}</p><button data-dp="shows" data-addopen>＋ Add a show</button>`;
  return out;
}
// One show with its numbers and the tools that matter on the night: post an update, highlight it
function dShowRow(kind, id, e, night){
  const xi = cached(s.ins, kind + ":" + id, "my_insights", {p_kind:kind, p_target:id}), z = xi.state==="ready" ? (xi.d.shows || []).find(q=>q.id===e.id) : null;
  const u = s.ui.upd, canUpd = e.date<=addDays(TODAY, 1);
  const bits = [z ? nTxt(+z.going, "person", "people") + " going" : "", z && +z.calendars ? `in ${nTxt(+z.calendars, "calendar", "calendars")}` : "", e.upd ? `Update posted: “${e.upd}”` : ""].filter(Boolean).join(" · ");
  return `<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${e.date===(night || curNight()) ? "Tonight" : fmt(e.date)}</b> · ${e.time}<br>${showLink(e)}${kind==="act" && bars[e.bar] ? `<br><span class="muted">${bars[e.bar].name}</span>` : ""}${bits ? `<br><span class="muted">${bits}</span>` : ""}</span>
    ${u && u.ev===e.id ? updForm(e) : canUpd ? `<span class="chips"><button data-biz="upd" data-v="${e.id}">📣 Post an update</button></span>` : ""}${hlRow(e)}</div>`;
}
// What needs doing, most urgent first. Nights you're closed don't count as empty.
function dTodo(kind, id, own){
  const v = kind==="venue", L = [];
  if(kind!=="taxi"){
    const rq = bizReqs(kind, id).length; if(rq) L.push([`<b>${nTxt(rq, "booking request", "booking requests")}</b> waiting for your answer`, `data-dp="req"`, "Answer"]);
    const rv = unreplied(kind, id).length; if(rv) L.push([`<b>${nTxt(rv, "review", "reviews")}</b> from the last 30 days without a reply`, `data-dp="stats" data-dst="reviews"`, "Reply"]);
    const wk = bizWeek(kind, id);
    if(v){ const empty = [];
      for(let i = 0; i < 7; i++){ const day = addDays(TODAY, i), w = HRS[id]; if(wk.some(e=>e.date===day) || closedOn(id, day) || (w && !w[new Date(day + "T12:00:00").getDay()])) continue; empty.push(day); }
      if(empty.length) L.push([empty.length===7 ? "No shows in the next 7 nights" : `No show on ${empty.length===1 ? "1 open night" : empty.length + " open nights"} this week: ${empty.map(d=>fmt(d).split(" ").slice(0, 2).join(" ")).join(", ")}`, `data-dp="shows" data-addopen`, "Add a show"]);
    } else if(!wk.length) L.push(["No gigs in the next 7 days", `data-dp="shows" data-addopen`, "Add a show"]);
  }
  const miss = profCheck(kind, id).items.filter(i=>!i[2] && i[3]).map(i=>i[1][0].toLowerCase() + i[1].slice(1)); // mid-sentence, so lower case
  if(miss.length) L.push([`Your profile is missing ${miss.length > 1 ? miss.slice(0, -1).join(", ") + " and " + miss[miss.length - 1] : miss[0]}`, `data-dp="profile"`, "Add it"]);
  return L.length ? L.map(t=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1">${t[0]}.</span><button ${t[1]}>${t[2]}</button></div>`).join("")
    : `<p style="margin:0"><span aria-hidden="true">✓</span> All caught up. Nothing needs ${own ? "you" : "the owner"} right now.</p>`;
}
// This week's four most useful numbers. Each opens its own page, set to the last 7 days.
function dWeek(kind, id){
  const M = statModel(kind, id, 7, true);
  if(M.state==="loading") return `<p class="muted" role="status">Loading your numbers…</p>`;
  if(M.state==="error") return `<p class="muted">Your numbers couldn’t be loaded.</p><button data-dreload>Try again</button>`;
  const keys = kind==="venue" ? ["checkins", "stays", "views", "followers"] : kind==="act" ? ["stays", "going", "views", "followers"] : ["views", "taps", "plans", "recommended"];
  return `<div class="dtiles">${keys.map(k=>M.T.find(t=>t.k===k)).filter(Boolean).map(t=>dTile(t, true)).join("")}</div><button class="lnk" data-dp="stats" style="margin-top:8px">See all your stats ›</button>`;
}
// Favourite stats are pinned to the home page too (same keys as the stats page's stars)
function dFavHome(kind, id){
  const favs = favStats().map(k=>DST_ALIAS[k] || k).filter((k, i, a)=>a.indexOf(k)===i); if(!favs.length) return "";
  const M = statModel(kind, id, 7, !favs.some(k=>!["views","taps","checkins","stays","followers","favourites","going","calendars","deal_used","plans","recommended","reviews"].includes(k)));
  if(M.state!=="ready") return "";
  const rows = favs.map(k=>{ const t = M.T.find(z=>z.k===k); if(t) return `<button class="drow" data-dst="${k}" data-days="7"><span><b>${t.big} ${t.label}</b>${t.short ? `<span class="muted">${t.short}</span>` : ""}</span><span class="chev" aria-hidden="true">›</span></button>`;
    const x = secOf(M, k); return x ? dRow(x, 7) : ""; }).join("");
  return rows ? dCard("★ Your favourite stats", dRows(rows)) : "";
}

/* ----- 2. Areas ----- */
function dashArea(kind, id, dp, T){
  const v = kind==="venue", own = ownsIt(kind, id), A = dashAreas(kind, id).find(a=>a.k===dp);
  const tab = k => { const x = T.list.find(z=>z[0]===k); return x ? x[2]() : ""; };
  const openDef = keys => keys.forEach(k=>{ if(!(k in s.fold)) s.fold[k] = true; });
  let body = "";
  if(dp==="shows") body = dMuted(`Add your shows, post updates on the night and keep your calendar right. Everyone who follows you is told about each new show${v ? ", and it goes on the map and the Events list" : ""}.`)
    + foldCard("dash:" + kind + ":add", "＋ Add a show", false, tab("add"))
    + dCard("Coming up in the next 7 days", dWeekShows(kind, id))
    + foldCard("dash:" + kind + ":shows", "✏️ Edit, copy or cancel a show", false, tab("shows"))
    + pcalHtml((v ? "b:" : "a:") + id);
  else if(dp==="req") body = `<div class="card">${tab("req")}</div>`;
  else if(dp==="deals") body = `<div class="card">${tab("deals")}</div>` + dCard("", dRows(`<button class="drow" data-dst="deal_used"><span><b>How your deals are doing</b><span class="muted">Codes given out and used, deal by deal, and when</span></span><span class="chev" aria-hidden="true">›</span></button>`));
  else if(dp==="regs"){ openDef(["dash:regs", "dash:chal", "dash:thanks:" + id]); barExtras(id);
    body = dMuted("A Regular has verified visits here on 3 different nights, each within 30 days of the last. Challenges and thank-yous turn visitors into Regulars and keep them coming back.")
      + (regDashCard(id) || `<div class="card"><p class="muted" role="status">Loading…</p></div>`)
      + (own ? chalToolCard(id) + thanksCard(id) : dCard("", dMuted("Only the verified owner can start challenges or thank Regulars, because they’re paid for with the business’s points."))); }
  else if(dp==="points"){ openDef(["dash:bizach:" + kind, "dash:bizshow:" + kind]);
    body = dMuted(`Every check-in, verified visit, review and follower earns ${v ? "your bar" : "you"} points. Climb the levels, win awards, and spend points in your shop.`) + bizAchCard(kind, id) + bizShopCard(kind, id, "show") + bizShopCard(kind, id); }
  else if(dp==="promote") body = dPromote(kind, id);
  else if(dp==="sports") body = sportsDash(id);
  else if(dp==="profile") body = dProfile(kind, id, tab);
  return dTop(kind, id, A.icon, A.title) + body;
}
function dWeekShows(kind, id){
  const week = bizWeek(kind, id);
  return week.length ? dMuted("“Post an update” tells everyone going, or with the show in their calendar, about a change such as a later start. It’s for tonight’s and tomorrow’s shows.") + week.map(e=>dShowRow(kind, id, e)).join("")
    : `<p style="margin:0 0 8px">Nothing on in the next 7 days.</p><button data-dp="shows" data-addopen>＋ Add a show</button>`;
}
function dPromote(kind, id){
  const v = kind==="venue", sh = s.ui.shimg && s.ui.shimg.key===kind + ":" + id;
  return dMuted("Ready-made pictures, posters and links that bring people in. Nothing is posted anywhere until you share it yourself.")
    + `<div class="card"><h3>📸 Share your week</h3>${sh ? shimgHtml() : `<p class="muted">A picture of your next 7 days of shows for your Instagram or Facebook story, with a QR code to your page.</p><button class="cta" data-biz="share">Make the picture</button>`}</div>`
    + (v ? posterCard(id) : "")
    + `<div class="card"><h3>📋 Monthly report card</h3><p class="muted">Your month in one picture: verified visits, your best night, biggest show, new followers and your rating.</p><div id="rcard">${reportCardHtml(kind, id)}</div></div>`
    + `<div class="card"><h3>🔗 Your page’s link</h3><p class="muted">Put it in your Instagram bio, on your website and in messages. It opens your page on Cyprus Nights.</p><div class="chips">${shareBtn(kind, id, "Share your page")}</div></div>`;
}
function dProfile(kind, id, tab){
  const pc = profCheck(kind, id), v = kind==="venue";
  const list = `<ul class="dcheck">${pc.items.map(i=>`<li><span aria-hidden="true">${i[2] ? "✅" : "⬜"}</span> ${i[1]}<span class="sr-only">${i[2] ? ": done" : ": not done yet"}</span></li>`).join("")}</ul>`;
  return `<div class="card"><h3>${pc.done===pc.all ? "✓ Your profile is complete" : `Your profile: ${pc.done} of ${pc.all} done`}</h3>${pc.done===pc.all ? "" : `<p class="muted">Complete profiles get more views and more check-ins. You can add everything below.</p>`}${list}</div>`
    + foldCard("dash:" + kind + ":edit", "✏️ Edit your profile", pc.done < pc.all, tab("edit"))
    + (v || kind==="taxi" ? closuresCard(kind, id) : "")
    + (kind!=="taxi" ? foldCard("dash:" + kind + ":tags", "🔖 Tags", false, tab("tags")) : "")
    + (v ? foldCard("dash:" + kind + ":taxis", "🚕 Recommended taxis", false, tab("taxis")) : "")
    + (v && FB_TOOLS ? fbImportCard(id) : "");
}

/* ----- 3. Stats: the stats page, then a page for every number and insight ----- */
const grpTitle = (g, kind) => (kind==="act" && {cust:"Your audience", rep:"Reputation"}[g]) || (STAT_GROUPS.find(x=>x[0]===g) || [0, ""])[1];
function dashStats(kind, id){
  const days = s.stp || 7, M = statModel(kind, id, days);
  if(s.dst) return dashDetail(kind, id, DST_ALIAS[s.dst] || s.dst, M);
  const top = dTop(kind, id, "📊", "Your stats") + dMuted("Only you can see these. They show when and what, never who.") + dPeriod(days);
  if(M.state==="loading") return top + `<p class="muted" role="status">Loading your stats…</p>`;
  if(M.state==="error") return top + `<p class="muted">Your stats couldn’t be loaded.</p><button data-dreload>Try again</button>`;
  const d = M.d, what = kind==="venue" ? "bars" : kind==="act" ? "acts" : "taxis";
  const rank = d.rank && d.views ? `<p class="card" style="flex-direction:row;gap:10px;align-items:center;margin:10px 0"><span aria-hidden="true" style="font-size:24px">🏆</span><span><b>#${d.rank} of ${d.rank_of} ${what}${kind==="venue" ? " in " + esc(d.rank_area) : ""}</b> for profile views in the last ${days} days.${d.rank===1 ? " Nobody had more." : ""}</span></p>` : "";
  const favs = favStats().map(k=>DST_ALIAS[k] || k).filter((k, i, a)=>a.indexOf(k)===i);
  const favRows = favs.map(k=>{ const t = M.T.find(z=>z.k===k); return t ? dRow({k, title:`${t.big} ${t.label}`, sum:t.sub}) : secOf(M, k) ? dRow(secOf(M, k)) : ""; }).join("");
  const loadingMore = M.S.some(x=>x.k==="more_loading") ? `<p class="muted" role="status">${secOf(M, "more_loading").sum==="Loading…" ? "Loading more stats…" : "Some stats couldn’t be loaded. <button class='lnk' data-dreload>Try again</button>"}</p>` : "";
  const groups = STAT_GROUPS.map(([g])=>{ const L = M.S.filter(x=>x.k!=="more_loading" && (SEC_GROUP[x.k] || "found")===g); return L.length ? dCard(grpTitle(g, kind), dRows(L.map(x=>dRow(x)).join(""))) : ""; }).join("");
  return top + rank + (favRows ? dCard("★ Your favourite stats", dRows(favRows)) : "")
    + `<h2 class="dh2">Key numbers</h2><p class="muted" style="margin-top:0">Tap any number to see the detail behind it.</p><div class="dtiles">${M.T.map(t=>dTile(t)).join("")}</div>`
    + `<h2 class="dh2">Insights</h2>` + loadingMore + groups
    + dMuted("Each visitor counts once per visit to the app, and each button once per visit. Your own visits aren’t counted. Tap ☆ on any stat’s page to pin it to the top here and on your dashboard.");
}
function dashDetail(kind, id, k, M){
  const days = s.stp || 7, fav = favStats().some(x=>(DST_ALIAS[x] || x)===k);
  const head = (title, inner) => `<button class="back" data-dst="">← Your stats</button>${(bizRec(kind, id) || {}).test ? `<p class="dtest" role="note"><span aria-hidden="true">🧪</span> Test profile: everything here is test data.</p>` : ""}
    <div class="dhead"><div><h1 style="font-size:24px;margin-bottom:0">${title}</h1><p class="muted" style="margin-top:2px">${(bizRec(kind, id) || {}).name || ""}</p></div>
    <button class="dfav${fav ? " on" : ""}" data-favstat="${k}">${fav ? "★ In your favourites" : "☆ Add to favourites"}</button></div>${dPeriod(days)}${inner}`;
  if(M.state==="loading") return head("Your stats", `<p class="muted" role="status">Loading…</p>`);
  if(M.state==="error") return head("Your stats", `<p class="muted">This couldn’t be loaded.</p><button data-dreload>Try again</button>`);
  const f = DETAIL[k], D = f ? f(kind, id, M, days) : null, x = secOf(M, k);
  if(D) return head(D.title, D.body);
  if(x) return head(x.title, `<div class="card">${x.body}</div>`);
  return head("This stat", `<div class="card"><p class="muted">This stat isn’t available here. It may only be for ${kind==="venue" ? "acts" : "bars"}.</p></div>`);
}
const TIPS = {
  views:"Sharing your page or your check-in poster’s QR code is the quickest way to get more views. <button class='lnk' data-dp='promote'>Promote your page ›</button>",
  checkins:"Put a check-in poster by your door and table cards on the tables: scanning the QR code opens your page ready to check in. <button class='lnk' data-dp='promote'>Get a poster ›</button>",
  stays:"A verified visit is someone who checked in and stayed at least 15 minutes. It’s what counts for your points, the leaderboards and Bar of the Month.",
  stays_act:"Only stays that overlap your show time count for you, so the bar’s earlier customers aren’t counted as yours.",
  followers:"Followers get a notification for every new show you add, so a full calendar keeps them coming back.",
  going:"Everyone going gets a reminder an hour before. If anything changes on the night, post an update from the Shows page and they’re all told.",
  deals:"Deals with a clear time window (like 6–8pm) give people a reason to come at a quiet time.",
  plans:"Night plans are routes people plan for a night out, often with friends. Shows and deals on a night make you more likely to be in them.",
  reviews:"Replying to reviews shows people you care. Your reply appears under the review on your public page, and the reviewer is told.",
  taps:"Directions and Call are people on their way or about to book. Keep your hours and phone number right under Profile."
};
// One builder per key number. Each returns {title, body}. They only ever show when and what, never who.
const DETAIL = {
  views(kind, id, M, days){ const d = M.d;
    return {title:"👁 Profile views", body:dBig(d.views, d.views===1 ? "profile view" : "profile views", perTrend(d.views, d.views_prev, days), [d.rank && d.views ? `#${d.rank} of ${d.rank_of} for views` : ""])
      + dCard("Day by day", d.views ? dayChart(d.daily || [], "view", "views") : dMuted("No views yet in this period."))
      + secCard(M, "sources") + secCard(M, "when_views") + relRows(M, ["funnel", "tapped"]) + dTip(TIPS.views)}; },
  taps(kind, id, M, days){ const d = M.d, o = od(kind, id, "taps", days);
    let body = dBig(d.taps, d.taps===1 ? "tap on your buttons" : "taps on your buttons", perTrend(d.taps, d.taps_prev, days)) + secCard(M, "tapped");
    if(o.state!=="ready") body += dLoad(o);
    else { const rows = o.d.rows || [], per = {}; rows.forEach(r=>{ per[r.day] = (per[r.day] || 0) + +r.n; });
      const daily = []; for(let i = days - 1; i >= 0; i--){ const day = addDays(TODAY, -i); daily.push({day, n:per[day] || 0}); }
      body += rows.length ? dCard("Day by day", dayChart(daily, "tap", "taps")) + dCard("Every day, button by button", dRecs("taps", rows, r=>r.day, (g, L)=>`${fmt(g)} · ${nTxt(L.reduce((a,r)=>a + +r.n, 0), "tap", "taps")}`, r=>recLi("", `${TAP_LBL[r.a] || esc(r.a)}: <b>${r.n}</b>`))) : ""; }
    return {title:"👆 Taps on your buttons", body:body + dTip(kind==="act" ? "Taps on your links and Share show people wanting more of you. Keep your links up to date under Profile." : TIPS.taps)}; },
  checkins(kind, id, M, days){ if(kind!=="venue") return null;
    const o = od(kind, id, "checkins", days), d = M.d;
    if(o.state!=="ready") return {title:"📍 Check-ins", body:dBig(d.checkins, d.checkins===1 ? "check-in" : "check-ins", perTrend(d.checkins, d.checkins_prev, days)) + dLoad(o)};
    const c = o.d, rows = c.rows || [], night = curNight();
    const line = r => recLi(cyParts(r.t).hm, `${r.ok ? `✅ Stayed${r.st ? ` <span class="muted">(confirmed ${cyParts(r.st).hm})</span>` : ""}` : r.n===night ? "Checked in, stay not confirmed yet" : "Checked in, no stay confirmed"}${r.m!=null ? ` · ⏱ ${durTxt(r.m)}` : ""}${r.first ? " · ⭐ First visit" : ""}${r.show ? ` · 🎤 ${esc(r.show)}` : ""}${r.here ? " · 📍 Here now" : ""}`);
    return {title:"📍 Check-ins", body:dBig(c.total, c.total===1 ? "check-in" : "check-ins", perTrend(+c.total, +c.prev, days),
        [`${c.stays} confirmed a stay (${pctOf(Math.min(+c.stays, +c.total), +c.total)})`, `${nTxt(+c.first, "first visit", "first visits")}`, +c.during ? `${c.during} during a show` : "", c.avg_mins!=null ? `${durTxt(c.avg_mins)} average stay (checked by the app)` : ""])
      + dCard("Night by night", dayChart(c.daily || [], "check-in", "check-ins"))
      + dCard("When people check in", busyGrid(rows.map(r=>r.t), "check-in", "check-ins", "Check-ins by night of the week and time of night"))
      + dCard("Every check-in", rows.length ? dMuted("Newest first. You see when, never who.") + dRecs("checkins", rows, r=>r.n, (g, L)=>`${nightTxt(g, night)} · ${nTxt(L.length, "check-in", "check-ins")}, ${L.filter(r=>r.ok).length} stayed`, line) + (c.more ? dMuted("Showing the latest 400.") : "") : dMuted("No check-ins in this period yet."))
      + relRows(M, ["loyalty", "flow", "when_checkins"]) + dTip(TIPS.checkins)}; },
  stays(kind, id, M, days){
    if(kind==="act"){ const o = od(kind, id, "stays", days), d = M.d;
      if(o.state!=="ready") return {title:"✅ Verified visits at your shows", body:dBig(d.stays, d.stays===1 ? "verified visit" : "verified visits", perTrend(d.stays, d.stays_prev, days)) + dLoad(o)};
      const a = o.d, sh = a.shows || [];
      return {title:"✅ Verified visits at your shows", body:dBig(a.total, +a.total===1 ? "verified visit at your shows" : "verified visits at your shows", perTrend(+a.total, +a.prev, days), [+a.kept ? `${a.kept} kept their word: said they were going, then came and stayed` : ""])
        + dCard("Night by night", dayChart(a.daily || [], "verified visit", "verified visits"))
        + dCard("Show by show", sh.length ? sh.map(x=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>${fmt(x.date)}</b>${x.time ? " · " + esc(x.time) : ""} · ${esc(x.title)}</span><span class="muted">${esc(x.bar)} · ${nTxt(+x.stays, "verified visit", "verified visits")} · ${x.going} going${+x.kept ? ` · ${x.kept} kept their word` : ""}${x.avg_mins!=null ? ` · ${durTxt(x.avg_mins)} average stay` : ""}</span></div>`).join("") : dMuted(`No shows in the last ${days} days.`))
        + secCard(M, "when_stays") + relRows(M, ["pull", "fans", "best_bars", "stay_len"]) + dTip(TIPS.stays_act)}; }
    if(kind!=="venue") return null;
    const o = od(kind, id, "checkins", days), d = M.d;
    if(o.state!=="ready") return {title:"✅ Verified visits", body:dBig(d.stays, d.stays===1 ? "verified visit" : "verified visits", perTrend(d.stays, d.stays_prev, days)) + dLoad(o)};
    const c = o.d, rows = (c.rows || []).filter(r=>r.ok), night = curNight();
    return {title:"✅ Verified visits", body:dBig(c.stays, +c.stays===1 ? "verified visit" : "verified visits", perTrend(+c.stays, +c.stays_prev, days),
        [`${pctOf(Math.min(+c.stays, +c.total), +c.total)} of check-ins`, +c.auto ? `${c.auto} checked by the phone app` : "", c.avg_mins!=null ? `${durTxt(c.avg_mins)} average stay` : ""])
      + dCard("Night by night", dayChart(c.daily || [], "verified visit", "verified visits", "s"))
      + dCard("When people confirm they stayed", busyGrid(rows.filter(r=>r.st).map(r=>r.st), "verified visit", "verified visits", "Verified visits by night of the week and time of night"))
      + secCard(M, "stay_len")
      + dCard("Every verified visit", rows.length ? dMuted("Newest first. You see when, never who.") + dRecs("stays", rows, r=>r.n, (g, L)=>`${nightTxt(g, night)} · ${nTxt(L.length, "verified visit", "verified visits")}`, r=>recLi(cyParts(r.t).hm, `Checked in${r.st ? `, confirmed ${cyParts(r.st).hm}` : ""}${r.m!=null ? ` · ⏱ stayed ${durTxt(r.m)}` : ""}${r.first ? " · ⭐ First visit" : ""}${r.show ? ` · 🎤 ${esc(r.show)}` : ""}`)) : dMuted("No verified visits in this period yet."))
      + relRows(M, ["loyalty", "shows_effect", "district"]) + dTip(TIPS.stays)}; },
  followers(kind, id, M, days){ if(kind==="taxi") return null;
    const o = od(kind, id, "followers", days), d = M.d;
    if(o.state!=="ready") return {title:"➕ Followers", body:dBig("+" + d.followers_new, d.followers_new===1 ? "new follower" : "new followers", "") + dLoad(o)};
    const f = o.d;
    return {title:"➕ Followers", body:dBig("+" + f.new, +f.new===1 ? "new follower" : "new followers", perTrend(+f.new, +f.prev, days),
        [`${nTxt(+f.total, "follower", "followers")} in total`, `${f.came} of them ${kind==="venue" ? "had a verified visit here" : "came to a show"} in this period`, `${f.going_next} ${+f.going_next===1 ? "is" : "are"} going to your next shows`])
      + dCard("Day by day", dayChart(f.daily || [], "new follower", "new followers"))
      + dCard("When people followed you", (f.rows || []).length ? dRecs("followers", f.rows, t=>cyParts(t).date, (g, L)=>`${fmt(g)} · ${nTxt(L.length, "new follower", "new followers")}`, t=>recLi(cyParts(t).hm, "Followed you")) : dMuted("No new followers in this period yet."))
      + followersListCard(kind, id) + relRows(M, ["funnel", "audience"]) + dTip(TIPS.followers)}; },
  favourites(kind, id, M, days){ if(kind==="taxi") return null;
    const o = od(kind, id, "followers", days), d = M.d;
    if(o.state!=="ready") return {title:"⭐ Favourites", body:dBig("+" + d.favourites_new, "saved you as a favourite", "") + dLoad(o)};
    const f = o.d;
    return {title:"⭐ Favourites", body:dBig("+" + f.fav_new, "saved you as a favourite", "", [`${f.fav_total} in total`])
      + dCard("When people saved you", (f.fav_rows || []).length ? dRecs("favs", f.fav_rows, t=>cyParts(t).date, (g, L)=>`${fmt(g)} · ${nTxt(L.length, "person", "people")}`, t=>recLi(cyParts(t).hm, "Saved you as a favourite")) : dMuted("Nobody new saved you as a favourite in this period."))
      + dTip("People save their favourite places so they can find them again quickly.")}; },
  going(kind, id, M, days){ if(kind==="taxi") return null;
    const o = od(kind, id, "going", days), d = M.d;
    if(o.state!=="ready") return {title:"🙋 Going to your shows", body:dBig(d.going, (d.going===1 ? "person" : "people") + " said they’re going", perTrend(d.going, d.going_prev, days)) + dLoad(o)};
    const g = o.d, sh = g.shows || [], up = sh.filter(x=>x.date>=TODAY).reverse(), past = sh.filter(x=>x.date<TODAY), pg = past.reduce((a,x)=>a + (+x.going || 0), 0), pc = past.reduce((a,x)=>a + (+x.came || 0), 0);
    const row = (x, isPast) => `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>${fmt(x.date)}</b>${x.time ? " · " + esc(x.time) : ""} · ${esc(x.title)}${x.bar ? ` <span class="muted">at ${esc(x.bar)}</span>` : ""}</span><span class="muted">${nTxt(+x.going, "person", "people")} going${+x.new && !isPast ? ` (${x.new} in this period)` : ""} · in ${nTxt(+x.cal, "calendar", "calendars")}${isPast && +x.going ? ` · ${x.came} came and stayed` : ""}</span></div>`;
    return {title:"🙋 Going to your shows", body:dBig(g.total, (+g.total===1 ? "time someone" : "times people") + " said they’re going", perTrend(+g.total, +g.prev, days), [`${nTxt(+g.cal, "show", "shows")} added to calendars`, pg ? `${pctOf(pc, pg)} of people going to past shows came and stayed` : ""])
      + dCard("Coming up", up.length ? up.map(x=>row(x, false)).join("") : dMuted("No shows in the next 30 days."))
      + dCard("Past shows", past.length ? past.map(x=>row(x, true)).join("") : dMuted(`No shows in the last ${days} days.`))
      + relRows(M, ["next_shows", "plan_pos", "cancels"]) + dTip(TIPS.going)}; },
  calendars(kind, id, M, days){ if(kind==="taxi") return null;
    const o = od(kind, id, "going", days), d = M.d;
    if(o.state!=="ready") return {title:"📅 Added to calendars", body:dBig(d.calendars, d.calendars===1 ? "show added to a calendar" : "shows added to calendars", "") + dLoad(o)};
    const L = (o.d.shows || []).filter(x=>+x.cal);
    return {title:"📅 Added to calendars", body:dBig(d.calendars, d.calendars===1 ? "show added to a calendar" : "shows added to calendars", "")
      + dCard("Show by show", L.length ? L.map(x=>`<div class="row"><span><b>${fmt(x.date)}</b> · ${esc(x.title)}</span><span class="muted" style="flex:none">${nTxt(+x.cal, "calendar", "calendars")}</span></div>`).join("") : dMuted("None of your shows are in anyone’s calendar yet."))
      + dTip("People with a show in their calendar get your updates too, just like people going.")}; },
  deal_used(kind, id, M, days){ if(kind!=="venue") return null;
    const o = od(kind, id, "deals", days), d = M.d;
    if(o.state!=="ready") return {title:"🏷 Deal codes used", body:dBig(d.deal_used, d.deal_used===1 ? "deal code used" : "deal codes used", perTrend(d.deal_used, d.deal_used_prev, days)) + dLoad(o)};
    const x = o.d, rows = x.rows || [];
    return {title:"🏷 Deal codes used", body:dBig(x.used, +x.used===1 ? "deal code used" : "deal codes used", perTrend(+x.used, +x.prev, days), [`${nTxt(+x.given, "code", "codes")} given out in this period`])
      + dCard("Deal by deal", (x.deals || []).length ? x.deals.map(z=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>${z.regulars ? "👑 " : "🍹 "}${esc(z.title)}</b></span><span class="muted">${fmt(z.from)}${z.to!==z.from ? " to " + fmt(z.to) : ""}${z.start ? `, ${esc(z.start)}–${esc(z.end || "")}` : ""} · ${z.used} of ${nTxt(+z.given, "code", "codes")} used${+z.used_p ? ` (${z.used_p} in this period)` : ""}</span></div>`).join("") : dMuted(`No deals in the last ${days} days.`) + `<button data-dp="deals">Post a deal</button>`)
      + dCard("Day by day", rows.length ? dayChart(x.daily || [], "code used", "codes used") : "")
      + dCard("When codes were used", rows.length ? busyGrid(rows.map(r=>r.t), "code used", "codes used", "Deal codes used by night of the week and time of night") + dRecs("deals", rows, r=>cyParts(r.t).date, (g, L)=>`${fmt(g)} · ${nTxt(L.length, "code", "codes")}`, r=>recLi(cyParts(r.t).hm, esc(r.deal))) : "")
      + secCard(M, "deal_effect") + dTip(TIPS.deals)}; },
  plans(kind, id, M, days){
    // n: the Night plans tile's own number (my_insights), shown while the list loads. Acts have no such tile.
    const o = od(kind, id, "plans", days), n = M.snap && M.snap.plans!=null ? +M.snap.plans : null, title = "🗓️ Night plans";
    if(o.state!=="ready") return {title, body:(n!=null ? dBig(n, kind==="taxi" ? "night plans coming up get home with you" : "night plans coming up include you", "") : "") + dLoad(o)};
    // total = every plan (the same count as the tile); the list itself stops at 300
    const rows = o.d.rows || [], tot = o.d.total!=null ? +o.d.total : rows.length, cut = tot > rows.length, ppl = rows.reduce((a,r)=>a + (+r.people || 0), 0);
    return {title, body:dBig(tot, (tot===1 ? "night plan" : "night plans") + (kind==="taxi" ? " coming up get home with you" : " coming up include you"), "", [rows.length ? `${nTxt(ppl, "person", "people")} on ${cut ? `the first ${rows.length}` : "them"}` : ""])
      + dCard("Coming up", rows.length ? dRecs("plans", rows, r=>r.date, (g, L)=>`${fmt(g)} · ${nTxt(L.length, "plan", "plans")}, ${nTxt(L.reduce((a,r)=>a + (+r.people || 0), 0), "person", "people")}`,
          r=>recLi(r.time ? esc(r.time) : "", `${kind==="taxi" ? "Getting home with you" : `Stop ${r.pos} of ${r.of}`}${r.show ? ` · 🎤 ${esc(r.show)}` : ""}${r.bar ? ` at ${esc(r.bar)}` : ""} · ${nTxt(+r.people, "person", "people")}`)) + (cut ? dMuted(`Showing the first ${rows.length}.`) : "") : dMuted("No night plans coming up include you yet."))
      + secCard(M, "plan_pos") + dTip(TIPS.plans)}; },
  recommended(kind, id){ if(kind!=="taxi") return null;
    const by = (TREC[id] || []).filter(v=>bars[v]);
    return {title:"👍 Recommended by bars", body:dBig(by.length, by.length===1 ? "bar recommends you" : "bars recommend you", "")
      + dCard("Bars that recommend you", by.length ? by.map(v=>`<div class="row"><span>${esc(bars[v].name)}</span><span class="muted" style="flex:none">${esc(bars[v].area || "")}</span></div>`).join("") : dMuted("No bars recommend you yet."))
      + dTip("Bar owners recommend the taxi firms they trust to get their customers home. Ask the bars you work with to add you: it’s under Profile → Recommended taxis in their dashboard.")}; },
  reviews(kind, id, M, days){ if(kind==="taxi") return null;
    const rv = (kind==="venue" ? vRev(id) : aRev(id)).slice().sort(newest), g = agg(rv), since = addDays(TODAY, 1 - days), un = unreplied(kind, id).length;
    const dist = [5,4,3,2,1].map(n=>({label:`${n} star${n===1 ? "" : "s"}`, n:rv.filter(r=>Math.round(r.rating)===n).length}));
    const months = []; for(let i = 0; i < 6; i++){ const m = monthStart(-i).slice(0, 7), L = rv.filter(r=>r.date.slice(0, 7)===m); if(L.length) months.push([m, L]); }
    const lim = s.dlim.reviews || 10;
    return {title:"⭐ Reviews", body:dBig(g ? fmtV(g.avg) + " ★" : "–", g ? `average ${aggTxt(g)}` : "No reviews yet", "", [`${rv.filter(r=>r.date>=since).length} new in the last ${days} days`, un ? `<b>${un} from the last 30 days without a reply</b>` : g ? "Every recent review has a reply" : ""])
      + (g ? dCard("Stars", hbars(dist, "Reviews by stars", {keepOrder:true, keepZero:true})) : "")
      + (months.length ? dCard("Month by month", months.map(([m, L])=>`<div class="row"><span>${monthName(m + "-01")}</span><span class="muted" style="flex:none">${fmtV(agg(L).avg)} ★ from ${nTxt(L.length, "review", "reviews")}</span></div>`).join("")) : "")
      + dCard("Latest reviews", rv.length ? dMuted("Reviews are public, and only come from verified visits. Reply under any of them.") + rv.slice(0, lim).map(reviewHtml).join("") + (rv.length > lim ? `<button data-dmore="reviews" data-step="10" style="margin-top:8px">Show ${Math.min(10, rv.length - lim)} more</button>` : "") : dMuted("No reviews yet. People can review you after a verified visit."))
      + secCard(M, "review_talk") + relRows(M, ["district"]) + dTip(TIPS.reviews)}; }
};
