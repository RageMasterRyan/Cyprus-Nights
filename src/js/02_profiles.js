/* ===== Venue list, thumbnails, tabs ===== */
function head(){ return `<div class="logo-space" aria-hidden="true"></div><div><h1 class="sr-only">Cyprus Nights</h1>${annHtml()}${inviteBannerHtml()}${pushAskHtml()}${vnotesHtml()}${DATA==="loading" ? `<p class="muted" role="status">Loading bars and shows…${s.slow ? " Your connection looks slow, so this can take a minute." : ""}</p>` : ""}</div>
  ${searchBtn()}<div class="seg" role="group" aria-label="Main sections"><button data-go="map" class="${s.tab==="map"?"on":""}" aria-pressed="${s.tab==="map"}">Map</button><button data-go="list" class="${LIST_TABS.includes(s.tab)?"on":""}" aria-pressed="${LIST_TABS.includes(s.tab)}">List</button></div>
  ${LIST_TABS.includes(s.tab) ? `<div class="seg seg-sub" role="group" aria-label="List">${[["bars","Bars"],["tonight","Events"],["deals","Deals"],["sports","Sports"],["acts","Acts"]].map(([k,l])=>`<button data-go="${k}" class="${s.tab===k?"on":""}" aria-pressed="${s.tab===k}">${l}</button>`).join("")}</div>` : ""}`; }
const LIST_TABS = ["bars","tonight","deals","sports","acts"];
const vCard = (k,extra) => `<button class="card${bgCls(bars[k].banner)}" data-bar="${k}" style="flex-direction:row;gap:12px;align-items:flex-start${bgCss(bars[k].banner)}">${thumbSpan(bars[k].name,64)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><span style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><h2 style="font-size:18px">${bars[k].name}</h2><span class="tag">${winTag(k)}</span></span><span class="muted">${bars[k].area}${s.sort==="near" ? awayBit(k) : ""}</span><span class="muted">${kindLabel(k)}</span>${bizListFlair("venue", k)}${extra}<span class="muted">${hoursLine(k)}</span></span></button>`;
function venueRows(){
  let keys = vis().filter(k=>isBar(k) && barOk(k));
  const needHid = needsOn() ? vis().filter(k=>!barHasNeeds(k)).length : 0;
  const val = k => { const a = winScore(k); return a ? a.avg + a.n/1e4 : -1; };
  const F = s.sort==="fit" && hasTaste() ? fitSort(keys) : null;
  if(s.sort==="near" && s.youSet) nearSort(keys);
  else if(!F) keys.sort((x,y)=>(val(y)-val(x)) || (evCount(y)-evCount(x))); // unrated bars: fullest schedule first
  const fitNote = F ? `<p class="muted">Bars with everything you need come first, then those with the most of what you like.</p>` : "";
  return `<p class="muted">${keys.length} venues${s.dist==="All" ? "" : s.dist==="Custom" ? " in your drawn area" : " in the "+s.dist+" district"}.</p>${s.dist==="Custom" ? `<div class="chips"><button data-redraw>Redraw area on the map</button></div>` : ""}` + needNote(needHid, "bars") + fitNote + keys.slice(0,s.limit).map(k=>vCard(k,`${F ? `<span>${fitLine(F[k])}</span>` : ""}${dealsOn(k, TODAY).length ? `<span>🍹 Deal today: ${esc(dealsOn(k, TODAY)[0].title)}</span>` : ""}<span>${nextShow(k)}</span>`)).join("") + moreBtn(keys.length);
}
function barsList(){
  const mode = s.sort==="near" && s.youSet ? "near" : s.sort==="fit" && hasTaste() ? "fit" : "rating";
  const chips = [["rating","Best rated"],["near","Nearest to you"],["fit","For you"]].map(c=>`<button data-sort="${c[0]}" class="${mode===c[0]?"on":""}" aria-pressed="${mode===c[0]}">${c[1]}</button>`).join("");
  return head() + distChips(true) + tfHtml("bars") + dualSlider() + `<div class="chips" role="group" aria-label="Sort bars" style="margin:4px 0 10px"><span class="muted" style="align-self:center">Sort:</span>${chips}</div>${bomStrip()}<div id="list">${venueRows()}</div><div class="card" style="margin-top:12px"><h3>Don’t see a bar?</h3><p class="muted">Add a bar or venue that isn’t listed yet. An admin checks every new business before it appears.</p><button class="cta" data-add>Add business</button></div>`;
}
function actsList(){
  const mode = s.asort==="soonest" ? "soonest" : "rating";
  const chips = [["rating","Verified and best rated"],["soonest","Starting soonest"]].map(c=>`<button data-asort="${c[0]}" class="${mode===c[0]?"on":""}">${c[1]}</button>`).join("");
  const nextEv = a => events.filter(e=>actsOf(e).includes(a.id) && e.date>=TODAY).sort(evOrder)[0];
  const rows = acts.filter(a=>!a.removed).map(a=>({a, g:agg(aRev(a.id)), n:nextEv(a)}));
  // Default order: verified acts first; within each group, rated acts by rating (more reviews first on a tie), then the rest A to Z
  const byName = (x,y) => plain(x.a.name).localeCompare(plain(y.a.name), "en", {sensitivity:"base"});
  const byRating = (x,y) => (x.g ? 0 : 1) - (y.g ? 0 : 1) || (x.g && y.g ? (y.g.avg - x.g.avg) || (y.g.n - x.g.n) : 0) || byName(x,y);
  rows.sort(mode==="soonest" ? (x,y)=>(x.n ? 0 : 1) - (y.n ? 0 : 1) || (x.n ? evOrder(x.n, y.n) : 0) || byName(x,y) : (x,y)=>(isActClaimed(y.a.id) - isActClaimed(x.a.id)) || byRating(x,y));
  return head() + `<div class="chips">${chips}</div>` + rows.map(({a,g,n})=>`<button class="card${bgCls(a.banner)}" data-act="${a.id}" style="flex-direction:row;gap:12px;align-items:flex-start${bgCss(a.banner)}">${thumbSpan(a.name,64)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><span style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><h2 style="font-size:18px">${a.name}</h2><span class="tag">${g ? g.avg.toFixed(1)+" ("+g.n+")" : "no reviews"}</span></span>${isActClaimed(a.id) ? `<span class="tag">✓ Verified act</span>` : ""}${bizListFlair("act", a.id)}<span>${a.act}</span><span class="muted">${n ? "Next: "+fmt(n.date)+" · "+n.time+" · "+bars[n.bar].name : "No upcoming shows published"}</span></span></button>`).join("") + `<div class="card"><h3>Don’t see an act?</h3><p class="muted">Add a performer who isn’t listed yet. An admin checks every new act before it appears here.</p><button class="cta" data-addact>Add an act</button></div>`;
}
function refreshWin(){
  const dual = document.getElementById("dual"), lbl = document.getElementById("winlbl"), wa = document.getElementById("wa"), wb = document.getElementById("wb");
  if(dual) dual.style.setProperty("--bgrad", trackBg());
  if(lbl) lbl.textContent = winLabel();
  if(wa) wa.value = s.t0;
  if(wb) wb.value = s.t1;
  const l = document.getElementById("list"), pr = document.getElementById("profrate"), rl = document.getElementById("revlist");
  if(l) l.innerHTML = venueRows();
  if(pr && s.view==="bar") pr.innerHTML = profileHead(s.id);
  if(rl && s.view==="bar") rl.innerHTML = profileRevs(s.id);
}
const fmtR = v => Number.isInteger(v) ? String(v) : v.toFixed(1);
const ASP = [["atmosphere","Atmosphere"],["service","Service"],["drinks","Drinks selection"],["price","Price and value"],["clean","Cleanliness"],["music","Music and sound"]];
// Admins only: is the reviewer a local or a tourist? From "Where do you live?" (dev note 15)
let RESID = null;
function residTag(kind, id){
  if(!isAdm() || !sb) return "";
  if(!RESID){ RESID = {reviews:{}, members:{}, loading:true}; sb.rpc("admin_residency").then(({data})=>{ if(data){ RESID = data; render(true); } }); return ""; }
  const v = (RESID[kind] || {})[id];
  return v ? ` <span class="tag" title="Only admins see this. From where they said they live.">${v==="local" ? "🏠 Local" : "✈️ Tourist"}</span>` : "";
}
const reviewHtml = r => `<div class="row"><span><b>${fmtR(r.rating)}/5</b> · ${revName(r)}${revBadge(r)}${residTag("reviews", r.id)}${r.mine ? ` <span class="tag">just added</span>` : ""}${r.edited ? ` <span class="muted">(edited)</span>` : ""}${revEditable(r) ? ` <button class="lnk" data-revedit="${esc(r.id)}">✏️ Edit</button>` : ""}<br>${r.text ? esc(r.text) : `<span class="muted">(no written review)</span>`}<br>${revPhotosHtml(r)}${revVideoHtml(r)}${r.aspects ? `<span class="muted">${ASP.filter(a=>r.aspects[a[0]]).map(a=>a[1]+" "+r.aspects[a[0]]).join(" · ")}</span><br>` : ""}<span class="muted">Visited ${fmt(r.date)} · ${r.auto ? `Stay checked automatically · Stayed ${durTxt(r.dur)}, arrived ${pad(r.h)}:${pad(r.m)}` : `Stay confirmed by hand · Stayed at least 15 minutes, arrived ${pad(r.h)}:${pad(r.m)}`}</span>${replyHtml(r)}</span></div>`;
const newest = (x,y) => x.date<y.date ? 1 : x.date>y.date ? -1 : (y.ts||0)-(x.ts||0);
function profileRevs(k){
  const all = vRev(k).slice().sort(newest), win = all.filter(inWin), shown = win.filter(r=>!revBlk(r));
  return `<p class="muted">Showing ${shown.length} of ${all.length} reviews</p>` + blkNote(win.length - shown.length) + (shown.length ? shown.slice(0,12).map(reviewHtml).join("") : `<p class="muted">No reviews from visits in this time window.</p>`);
}
/* ===== Schedule reliability (091) ===== */
// Share of shows cancelled more than an hour after being added (quick fixes of a mistake don't count), split by who cancelled, with their reasons.
s.rel = {};
function loadRel(kind, id, force){ const key = kind + ":" + id; if(!sb || (!force && s.rel[key])) return; s.rel[key] = {loading:true};
  sb.rpc("schedule_reliability", {p_kind:kind, p_id:id}).then(({data, error})=>{ s.rel[key] = error || !data ? {err:true} : data; render(true); }); }
// Owner stats: cancellations of your shows, by you and by the other side, with reasons (owner-only, 091)
function relBody(kind, id){
  const key = kind + ":" + id; loadRel(kind, id); const r = s.rel[key];
  if(!r || r.loading) return `<p class="muted" role="status">Loading…</p>`;
  if(r.err) return `<p class="muted">This couldn’t be loaded.</p>`;
  const tot = +r.total || 0, late = +r.late || 0, pct = tot ? Math.round(100 * late / tot) : 0, me = kind==="venue" ? "you (the bar)" : "you (the act)", them = kind==="venue" ? "acts" : "bars";
  if(!tot) return `<p class="muted">No shows in the last 12 months yet, so there’s nothing to measure.</p>`;
  const show18 = x => new Date(x.date + "T18:00"), notice = x => { const h = Math.round((show18(x) - new Date(x.cancelled_at)) / 36e5); return h <= 0 ? "on the day" : h < 24 ? `${h} hour${h===1 ? "" : "s"} before` : `${Math.round(h / 24)} day${Math.round(h / 24)===1 ? "" : "s"} before`; };
  const whoTxt = x => x.side==="you" ? `<b>you</b>` : x.side==="them" ? `<b>${esc(x.who || (x.as==="act" ? "the act" : "the bar"))}</b> (${x.as==="act" ? "act" : "bar"})` : "someone (not recorded, from before reasons were required)";
  const when = x => new Date(x).toLocaleDateString("en-GB", {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"});
  const tiles = `<div class="itiles">
    <div class="itile"><b>${100 - pct}%</b><span>of ${tot} show${tot===1 ? "" : "s"} went ahead or are still on</span></div>
    <div class="itile"><b>${r.by_you || 0}</b><span>cancelled by ${me}</span></div>
    <div class="itile"><b>${r.by_them || 0}</b><span>cancelled by ${them}</span></div>
    <div class="itile"><b>${r.last_minute || 0}</b><span>cancelled less than 24 hours before</span></div>
    ${late ? `<div class="itile"><b>${r.avg_notice_days} days</b><span>average notice given</span></div>` : ""}</div>`;
  const parts = (r.partners || []).length ? `<h4 class="ach-g">${kind==="venue" ? "By act you booked" : "By bar you played"}</h4>` + r.partners.map(x=>`<div class="row"><span>${esc(x.name)}</span><span class="muted" style="flex:none">${nTxt(x.shows, "show", "shows")} · ${x.by_them} cancelled by them · ${x.by_you} by you</span></div>`).join("") : "";
  const list = late ? `<h4 class="ach-g">Every cancellation</h4>` + (r.list || []).map(x=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:2px">
      <span><b>${esc(x.title)}</b> · ${fmt(x.date)}${kind==="act" && bars[x.venue] ? ` at ${esc(bars[x.venue].name)}` : ""}</span>
      <span class="muted">Cancelled by ${whoTxt(x)}, ${notice(x)} · added ${when(x.created_at)}, cancelled ${when(x.cancelled_at)}${x.pending ? " · being checked by Cyprus Nights" : ""}</span>
      ${x.reason ? `<span>“${esc(x.reason)}”</span>` : `<span class="muted">No reason was given.</span>`}</div>`).join("") : `<p>Every show went ahead as planned. 🎉</p>`;
  return `<p class="muted">Shows dated in the last 12 months or coming up. Only cancellations made more than an hour after a show was added count, so quick fixes of a mistake don’t. Only you can see this.</p>${tiles}${parts}${list}`;
}
/* ===== Profile calendars ===== */
function pcalHtml(key){
  const st = s.pc[key] || (s.pc[key] = {mi:s.mi, day:TODAY}), kind = key[0], pid = key.slice(2);
  const match = e => kind==="b" ? e.bar===pid && !e.fx : actsOf(e).includes(pid); // the bar calendar shows events only; sports are listed apart
  const y = Math.floor(st.mi/12), m = st.mi%12, first = new Date(y,m,1), lead = (first.getDay()+6)%7, n = new Date(y,m+1,0).getDate();
  let cells = ""; for(let i=0;i<lead;i++) cells += "<span></span>";
  for(let d=1; d<=n; d++){ const iso = `${y}-${pad(m+1)}-${pad(d)}`, c = events.filter(e=>e.date===iso && match(e)).length; cells += `<button class="day ${iso===st.day?"sel":""}" data-pcal="d" data-key="${key}" data-v="${iso}" ${iso<LAUNCH?"disabled":""}>${d}${c?`<i>${c}</i>`:""}</button>`; }
  const evs = events.filter(e=>e.date===st.day && match(e));
  const list = evs.length ? evs.map(e=>`<div class="row${evCls(e)}"${evBg(e)}><span><b>${fmt(e.date)}</b> · ${e.date<TODAY?"Past":e.date===TODAY?"Today":"Upcoming"}<br>${showLink(e)}<br><span class="muted">${e.time}${e.date<TODAY?" · how it went: "+howItWent(e):""}</span><span class="chips">${kind==="b" ? actsOf(e).map(a=>`<button data-act="${a}">${acts.find(x=>x.id===a).name}</button>`).join("") : `<button data-bar="${e.bar}">Open ${bars[e.bar].name}</button>`}</span></span></div>`).join("") : `<p class="muted">Nothing published for ${fmt(st.day)}.</p>`;
  return foldCard(key + ":cal", "Calendar", true, `<div class="nav"><button data-pcal="m" data-key="${key}" data-v="-1" aria-label="Previous month" ${st.mi<=MIN?"disabled":""}>‹</button><b>${first.toLocaleString("en-GB",{month:"long",year:"numeric"})}</b><button data-pcal="m" data-key="${key}" data-v="1" aria-label="Next month" ${st.mi>=MAX?"disabled":""}>›</button></div><div class="grid"><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>${cells}</div><p class="muted">The number on a day is how many shows are published.</p>${list}`);
}
app.addEventListener("click", e=>{
  const c = e.target.closest("[data-pcal]"); if(!c) return;
  const st = s.pc[c.dataset.key]; if(!st) return;
  if(c.dataset.pcal==="d") st.day = c.dataset.v; else st.mi = Math.min(MAX, Math.max(MIN, st.mi + +c.dataset.v));
  render(true);
});
/* ===== Profiles ===== */
// ----- owner and act tools (saved in the database) -----
const DAYS = [["1","Monday"],["2","Tuesday"],["3","Wednesday"],["4","Thursday"],["5","Friday"],["6","Saturday"],["0","Sunday"]];
const REPL = /regular weekly slot|every |Mon, Wed and Fri/;
const dayName = v => DAYS.find(d=>d[0]===v)[1];
// Several acts on one show. `chosen` is a list of act ids; `attr` is "of" (owner form) or "af" (act form).
// The first act listed is the headline act. Acts that manage their own profile are asked to join and appear once they accept.
const MAX_ACTS = 6;
function actPicker(chosen, attr, label, withNew, newSel){
  const left = MAX_ACTS - chosen.length - (newSel ? 1 : 0);
  const rows = chosen.map((id, i)=>{ const a = acts.find(x=>x.id===id); return `<div class="row" style="gap:8px;align-items:center"><span style="flex:1">${i===0 && attr==="of" ? "🎤 " : "➕ "}<b>${a ? a.name : "An act"}</b>${a && claimedByOther("a", id) ? `<br><span class="muted">Manages their own profile, so they’ll be asked to confirm</span>` : ""}</span><button data-actrm="${attr}:${id}" aria-label="Remove ${a ? a.name : "this act"}">Remove</button></div>`; }).join("");
  const opts = `<option value="">${chosen.length ? "Add another performer…" : "Add a performer…"}</option>` + acts.filter(x=>!chosen.includes(x.id) && !(attr==="af" && x.id===s.id)).sort((x,y)=>x.name.localeCompare(y.name)).map(x=>`<option value="${x.id}">${x.name}</option>`).join("") + (withNew && !newSel ? `<option value="__new">New act (not listed yet)</option>` : "");
  return `<label class="fl" for="${attr}-addact">${label}</label>${rows}${left > 0 ? `<select id="${attr}-addact" data-actadd="${attr}">${opts}</select>` : `<p class="muted">That’s the most performers one show can have (${MAX_ACTS}).</p>`}`;
}
const barOpts = (sel, dist) => `<option value="">Choose a bar…</option>` + BAR_KEYS.filter(k=>bars[k].dist===dist).sort((x,y)=>bars[x].name.localeCompare(bars[y].name)).map(k=>`<option value="${k}" ${sel===k?"selected":""}>${esc(bars[k].name)}</option>`).join("") + `<option value="__new" ${sel==="__new"?"selected":""}>New bar…</option>`;
const pad2 = v => String(v).padStart(2,"0");
const tshort = v => pad2(Math.floor(v/60)%24) + ":" + pad2(v%60);
const tlab = v => tshort(v) + (v>=1440 ? " (next day)" : "");
const gridOpts = (from, to, sel, extra) => { const vs = []; for(let v=from; v<=to; v+=15) vs.push(v); if(sel!=="" && sel!=="late" && !vs.includes(+sel)) vs.push(+sel); vs.sort((a,b)=>a-b); return vs.map(v=>`<option value="${v}" ${String(sel)===String(v)?"selected":""}>${tlab(v)}</option>`).join(""); };
const startOpts = sel => `<option value="">Select a time…</option>` + gridOpts(0,1425,sel);
const endOpts = sel => `<option value="" ${sel===""?"selected":""}>No end time</option><option value="late" ${sel==="late"?"selected":""}>Until late</option>` + gridOpts(15,1800,sel);
const timeText = f => f.start==="" ? "" : f.end==="" ? tshort(+f.start) : f.end==="late" ? tshort(+f.start)+" till late" : tshort(+f.start)+"–"+tshort(+f.end);
const unesc = x => String(x||"").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&amp;/g,"&");
// Under the start time in the show forms: a start after midnight belongs to the night of the chosen date, so it says which day that is.
function lateHint(start, iso, wday){ // start = minutes ("30") or a time text; then the chosen date, or the weekday ("5")
  const hm = start==="" || start==null ? null : /^\d+$/.test(start) ? [Math.floor(start/60), start%60] : startHM({traw:start});
  if(!hm || hm[0]>=6) return "";
  const at = pad2(hm[0]) + ":" + pad2(hm[1]);
  if(iso) return `After midnight, so this starts on <b>${fmt(addDays(iso, 1))}</b> at ${at}. A day too late? Pick the date before.`;
  if(wday!=null && wday!=="") return `After midnight, so this starts on <b>${dayName(String((+wday + 1) % 7))}</b> at ${at}. A day too late? Pick the day before.`;
  return "After midnight counts as the night of the date you pick. For a New Year’s Eve party from 00:30, pick 31 December.";
}
const lateOf = f => !f ? "" : f.kind==="weekly" ? lateHint(f.start, "", f.day) : lateHint(f.start, f.date);
const lateLine = (id, h) => `<p class="muted" id="${id}" aria-live="polite" style="margin:${h ? "6px" : 0} 0 0">${h}</p>`;
const setLate = (el, h) => { if(el.innerHTML!==h){ el.innerHTML = h; el.style.marginTop = h ? "6px" : 0; } };
function whenFields(f, p){
  const wk = f.kind==="weekly", at = p==="own" ? "of" : "af";
  return `<div class="chips"><button data-${p}="kind" data-v="weekly" class="${wk?"on":""}">Every week</button><button data-${p}="kind" data-v="once" class="${wk?"":"on"}">One date</button></div>
  ${wk ? `<label class="fl" for="${p}-day">Day</label><select id="${p}-day" data-${at}="day">${DAYS.map(d=>`<option value="${d[0]}" ${f.day===d[0]?"selected":""}>${d[1]}</option>`).join("")}</select>` : `<label class="fl" for="${p}-date">Date</label><input type="date" id="${p}-date" data-${at}="date" value="${f.date}" min="${TODAY}" max="${idxDate(MAXI)}">`}
  <div><label class="fl" for="${p}-start">Start time</label><select id="${p}-start" data-${at}="start">${startOpts(f.start)}</select>${lateLine("ev-late", lateOf(f))}</div>
  <label class="fl" for="${p}-end">End time (optional)</label><select id="${p}-end" data-${at}="end">${endOpts(f.end)}</select>`;
}
const titleField = (id, at, val, ph, hint) => `<label class="fl" for="${id}">Event title <span class="tag">shown to the public</span></label><input type="text" id="${id}" data-${at}="title" value="${esc(val)}" placeholder="${esc(ph)}" maxlength="80"><p class="muted">${hint}</p><p class="muted" id="ev-prev" aria-live="polite"></p>`;

// Every tool below saves through a database function that checks who you are and applies the rules.
const TOOLERR = {too_many_acts:"A show can have up to 6 performers.", unknown_act:"One of those acts isn’t listed any more. Please remove it and try again.", reason_required:"Please say why the show is cancelled (10 to 300 characters).", sign_in_required:"Please sign in again.", not_owner:"Only the verified owner can do this.", not_allowed:"You can’t change this show.", bad_title:"Please enter the event title.", bad_time:"Please choose a start time.", bad_day:"Please choose a day.", bad_date:"Please pick a date from today onwards.", bad_name:"Please enter a name.", too_long:"Some of the text is too long.", bad_link:"The booking link must start with https://", bad_picture:"That picture couldn’t be saved.", bad_hours:"Please check the opening hours.", already_answered:"This request has already been answered.", too_late:"This date has already passed.", unknown_act:"That act isn’t in our database.", unknown_venue:"That bar isn’t in our database.", bad_venue:"Please enter the bar’s name.", bad_body:"Please write a comment first.", bad_kind:"Please choose every week or one date.", too_soon:"You sent an update a few minutes ago. Please wait 10 minutes before sending another.", bad_message:"Please write an update of 3 to 140 characters.", show_over:"This show has already happened.", unknown_show:"This show is no longer scheduled.", unknown_review:"This review has been removed.", bad_request:"Please check the dates and try again."};
const toolErr = err => TOOLERR[((err && err.message) || "").trim()] || "Something went wrong and nothing was saved. Please check your connection and try again.";
const rpc = (name, args) => sb ? sb.rpc(name, args) : Promise.resolve({error:{message:"offline"}});
const whenArgs = f => ({p_recurrence:f.kind, p_weekday:f.kind==="weekly" ? +f.day : null, p_date:f.kind==="once" ? f.date : null});
const plural = (n, w) => n + " " + w + (n===1 ? "" : "s");
// Pictures are resized in the browser, then uploaded to the profile's or show's own folder
const dataBlob = u => { const bin = atob(u.split(",")[1]), a = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i] = bin.charCodeAt(i); return new Blob([a], {type:"image/jpeg"}); };
// Why a picture didn't upload. The store refuses more once someone has added a lot in one day, or a folder is full (pic_room, migration 226).
const picErr = (err, what, rest) => /row-level security/i.test((err && err.message) || "") ? `You’ve added a lot of pictures, so ${what} couldn’t be uploaded${rest}. Please try again tomorrow, or carry on without it.`
  : `${what[0].toUpperCase() + what.slice(1)} couldn’t be uploaded${rest}. Please try again or choose another picture.`;
async function uploadPic(folder, dataUrl){
  const path = folder + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2,6) + ".jpg";
  const {error} = await sb.storage.from("pics").upload(path, dataBlob(dataUrl), {contentType:"image/jpeg", upsert:false});
  if(error) throw error;
  return sb.storage.from("pics").getPublicUrl(path).data.publicUrl;
}
// Booking requests you sent or received (the database only shows you your own)
async function loadReqs(){
  if(!sb || !s.acct){ s.reqs = []; return; }
  const {data, error} = await sb.from("booking_requests").select("id,from_side,act_id,venue_id,venue_name_text,recurrence,weekday,event_date,time_text,title,status,auto,created_at,join_series,extra_acts").order("created_at");
  if(error){ console.error("requests failed", error); return; }
  s.reqs = (data || []).map(r=>{ const a = acts.find(x=>x.id===r.act_id);
    return {id:r.id, from:r.from_side, act:r.act_id, actName:a ? a.name : "An act", bar:r.venue_id || "", barName:r.venue_id && bars[r.venue_id] ? bars[r.venue_id].name : esc(r.venue_name_text || "A bar"),
      kind:r.recurrence, day:String(r.weekday==null ? "" : r.weekday), date:r.event_date || "", time:esc(timeTxt(r.time_text)), title:esc(r.title), status:r.status, auto:r.auto, join:!!r.join_series, more:(r.extra_acts || []).length}; });
}
const toolNote = (t, x) => { NOTES.ownerSaved = [t, x]; s.note = "ownerSaved"; };

// ----- cancelling shows -----
const dayOfIso = iso => dayName(String(new Date(iso+"T12:00:00").getDay()));
function series(f){
  const g = {};
  events.filter(e=>e.date>=TODAY && f(e)).forEach(e=>{ const key = e.oid || "g"+hashOf(e.bar+"|"+actsOf(e).join(",")+"|"+e.title+"|"+e.time); (g[key] = g[key] || []).push(e); });
  return Object.entries(g).map(([key,es])=>{
    es.sort((x,y)=>x.date<y.date?-1:1); const e0 = es[0], ds = es.map(x=>x.date);
    let gap = 0; for(let i=1;i<ds.length;i++) gap = Math.max(gap, (new Date(ds[i]+"T12:00:00")-new Date(ds[i-1]+"T12:00:00"))/86400000);
    const names = [...new Set(es.map(x=>dayOfIso(x.date)))].join(", ");
    return {oid:key, bar:e0.bar, acts:actsOf(e0), title:e0.title, time:e0.time, es, when: es.length===1 ? fmt(e0.date) : gap>16 ? es.length+" dates ("+names+")" : "Every "+names};
  }).sort((x,y)=>x.es[0].date<y.es[0].date?-1:1);
}
const actNames = ids => ids.map(i=>acts.find(x=>x.id===i).name).join(" and ");
function cxHtml(sr, otherTxt){
  const c = s.cx;
  if(!c || c.oid!==sr.oid) return `<button data-cx="start" data-v="${sr.oid}">Cancel show</button>`;
  const left = Math.max(0, Math.ceil((5000-(Date.now()-c.t0))/1000)), one = c.scope==="one" && sr.es.length>1;
  const scope = sr.es.length>1 ? `<div class="chips"><button data-cxs="all" class="${one?"":"on"}">All ${sr.es.length} dates</button><button data-cxs="one" class="${one?"on":""}">Only ${fmt(sr.es[0].date)}</button></div>` : "";
  const why = (c.reason || "").trim(), ok = why.length >= 10;
  const reasonBox = `<label class="fl" for="cx-r"><b>Why is it cancelled?</b> (required)</label><textarea id="cx-r" data-cxr rows="3" maxlength="300" placeholder="e.g. The bar is closed for a private party">${esc(c.reason || "")}</textarea>
    <p class="muted" style="margin-top:4px">At least 10 characters. Your reason is sent to anyone going and to the other side (the bar or the act). Shows cancelled more than an hour after they were added appear in your and their owner stats.</p>`;
  return `<div class="cxbox"><p><b>Cancel “${sr.title}”?</b> It will be removed from the public schedule, the calendar and the heat map. This overrides any other source for this show. ${otherTxt}</p>${scope}${reasonBox}
  ${left>0 ? `<button class="cxwait" disabled id="cxbtn">Confirm cancellation (${left})</button>` : !ok ? `<button disabled aria-disabled="true">Write a reason to confirm</button>` : `<div class="slidebox"><span>Slide to confirm cancellation</span><input type="range" class="slide" min="0" max="100" value="0" data-slide="${sr.oid}" aria-label="Slide to confirm cancellation"></div>`}
  <button data-cx="abort">Keep the show</button></div>`;
}
const ntHtml = to => { const n = s.notes.filter(x=>x.to===to && !x.read); return n.length ? `<div class="card" style="border-color:var(--accent)"><h3>Notifications (${n.length})</h3>${n.map(x=>`<div class="row"><span>${x.text}</span><button data-nt="${x.id}">Dismiss</button></div>`).join("")}</div>` : ""; };
async function doCancel(key){
  const sr = series(()=>true).find(x=>x.oid===key); if(!sr){ s.cx = null; return; }
  const one = s.cx && s.cx.scope==="one" && sr.es.length>1, gone = one ? [sr.es[0]] : sr.es;
  const byBar = s.view==="bar", barName = bars[sr.bar].name, why = ((s.cx && s.cx.reason) || "").trim();
  if(why.length < 10){ render(true); return; }
  s.cx = null; render(true);
  const {error} = await rpc("cancel_shows", {p_ids:gone.map(e=>e.id), p_as:byBar ? "venue" : "act", p_reason:why});
  if(error){ toolNote("Not cancelled", toolErr(error)); render(true); return; }
  await Promise.all([reloadEvents(), loadReqs()]); s.rel = {};
  let other = "";
  if(byBar){
    const testOn = bars[sr.bar].test || sr.acts.some(a=>(acts.find(x=>x.id===a) || {}).test); // test profiles notify their own owner too
    const told = sr.acts.filter(a=>isActClaimed(a) && (ACT_CLAIMED[a]!==s.acct.id || testOn)), quiet = sr.acts.filter(a=>!isActClaimed(a));
    if(told.length) other = `${esc(actNames(told))} ${told.length>1 ? "have" : "has"} been notified.`;
    if(quiet.length) other += ` ${esc(actNames(quiet))} ${quiet.length>1 ? "haven’t" : "hasn’t"} claimed a profile, so nobody was notified for ${quiet.length>1 ? "them" : "that act"}.`;
  } else other = isBarClaimed(sr.bar) && (!ownsBar(sr.bar) || bars[sr.bar].test || sr.acts.some(a=>(acts.find(x=>x.id===a) || {}).test)) ? `${barName} has been notified.` : `${barName} hasn’t been claimed by an owner, so nobody needed to be notified.`;
  toolNote("Show cancelled", `Removed ${plural(gone.length, "date")} from the public schedule. This overrides other sources for those dates. ${other}`);
  render(true);
}
app.addEventListener("click", e=>{
  const c = e.target.closest("[data-cx]"), n = e.target.closest("[data-nt]"), sc = e.target.closest("[data-cxs]");
  if(sc && s.cx){ s.cx.scope = sc.dataset.cxs; render(true); return; }
  if(n){ const x = s.notes.find(y=>y.id===n.dataset.nt); if(x) x.read = true; render(true); return; }
  if(!c) return;
  if(c.dataset.cx==="start") s.cx = {oid:c.dataset.v, t0:Date.now(), scope:"all", reason:""}; else s.cx = null;
  render(true);
});
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset || !("slide" in t.dataset)) return;
  if(+t.value>=98) doCancel(t.dataset.slide);
});
app.addEventListener("change", e=>{ const t = e.target; if(t.dataset && "slide" in t.dataset && +t.value<98) t.value = 0; });
setInterval(()=>{
  if(!s.cx) return;
  const left = Math.ceil((5000-(Date.now()-s.cx.t0))/1000), b = document.getElementById("cxbtn");
  if(left>0){ if(b) b.textContent = "Confirm cancellation (" + left + ")"; } else if(b) cxRender();
}, 250);
// Re-draw the cancel box without losing the place in the reason being typed
function cxRender(){
  const a = document.activeElement, typing = a && a.id==="cx-r", pos = typing ? a.selectionStart : 0;
  render(true);
  if(typing){ const r = document.getElementById("cx-r"); if(r){ r.focus(); r.setSelectionRange(pos, pos); } }
}
app.addEventListener("input", e=>{ const t = e.target; if(!t.dataset || !("cxr" in t.dataset) || !s.cx) return;
  const was = (s.cx.reason || "").trim().length >= 10; s.cx.reason = t.value;
  if(was !== (t.value.trim().length >= 10) && !document.getElementById("cxbtn")) cxRender(); });
const whenText = p => p.kind==="weekly" ? "Every "+dayName(p.day) : fmt(p.date);
const DS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"], DORDER = [1,2,3,4,5,6,0];
function hoursLines(arr){
  const out = []; let i = 0;
  while(i<7){
    const di = DORDER[i], v = JSON.stringify(arr[di]); let j = i;
    while(j+1<7 && JSON.stringify(arr[DORDER[j+1]])===v) j++;
    const lab = i===j ? DS[di] : DS[di]+"–"+DS[DORDER[j]], x = arr[di];
    const rs = dayRanges(x);
    out.push(lab + " " + (rs.length ? rs.map(r=>tshort(r[0])+"–"+tshort(r[1])).join(", ") : "closed")); i = j+1;
  }
  return out;
}
// Shared opening-hours editor (owner profile editor uses attr "edh", admin review uses "rvh").
// Each day is {m:"open"|"closed", o, c, x:[[o,c],…]}: o/c is the first opening, x holds up to 2 more (split days).
function hrsFromArr(arr, defO, defC){
  const hrs = {};
  DORDER.forEach(d=>{ const rs = arr ? dayRanges(arr[d]) : [];
    hrs[d] = rs.length ? {m:"open", o:rs[0][0], c:rs[0][1], x:rs.slice(1).map(r=>[r[0], r[1]])} : {m: arr ? "closed" : "open", o:defO, c:defC, x:[]}; });
  return hrs;
}
function hrsRows(hrs, attr, allBtn){
  const sel = 'style="width:auto;flex:1 1 0;min-width:0;padding-left:10px;padding-right:24px"';
  return DORDER.map(d=>{ const r = hrs[d], x = r.x || [], n = DS[d];
    const pick = (f, i, from, to, v, lab) => `<select ${/o$/.test(f) ? 'style="width:auto;flex:0 0 104px;min-width:0"' : sel} data-${attr}="${d}:${f}${i!=null ? ":"+i : ""}" aria-label="${lab}">${gridOpts(from, to, String(v))}</select>`;
    const line = (inner, btn) => `<div style="display:flex;gap:6px;align-items:center;margin-top:6px">${inner}${btn || ""}</div>`;
    let body = "";
    if(r.m==="open"){
      body += line(pick("o", null, 0, 1425, r.o, `${n} opens`) + `<span class="muted">to</span>` + pick("c", null, 15, 1800, r.c, `${n} closes`));
      x.forEach((p,i)=>{ body += line(pick("xo", i, 0, 1425, p[0], `${n} opening ${i+2} starts`) + `<span class="muted">to</span>` + pick("xc", i, 15, 1800, p[1], `${n} opening ${i+2} ends`), `<button data-hx="${attr}:${d}:rm:${i}" aria-label="Remove ${n} opening ${i+2}" style="padding:0 12px">✕</button>`); });
      if(x.length<2 && Math.max(r.c, ...x.map(p=>p[1])) < 1410) body += `<button class="lnk" data-hx="${attr}:${d}:add" style="margin-top:4px">＋ Add another opening time on ${n}</button>`;
    }
    return `<div style="margin-top:12px"><div style="display:flex;gap:10px;align-items:center"><b style="width:44px">${n}</b><select ${sel} data-${attr}="${d}:m" aria-label="${n} open or closed"><option value="open" ${r.m==="open"?"selected":""}>Open</option><option value="closed" ${r.m==="closed"?"selected":""}>Closed</option></select></div>${body}</div>`; }).join("")
    + `<p class="muted" style="margin:8px 0 0">Closed in the afternoon? Use “Add another opening time” for split hours, like lunch and evening.</p><div class="chips" style="margin-top:8px"><button ${allBtn}>Copy Monday to every day</button></div>`;
}
const hrsCopy = r => ({...r, x:(r.x || []).map(p=>p.slice())});
function hrsSet(hrs, spec, v){ const [d, f, i] = spec.split(":"), r = hrs[d]; if(!r) return; r.x = r.x || [];
  if(f==="m") r.m = v; else if(f==="o" || f==="c") r[f] = +v; else if((f==="xo" || f==="xc") && r.x[+i]) r.x[+i][f==="xo" ? 0 : 1] = +v; }
function hrsAdd(r){ r.x = r.x || []; const last = Math.max(r.c, ...r.x.map(p=>p[1])); if(r.x.length>=2 || last>=1410) return;
  const o = Math.min(1425, Math.ceil((last+60)/15)*15); r.x.push([o, Math.min(1800, o+240)]); }
// Returns {arr} (7 days, or null when nothing is open) or {err} with a plain message naming the day.
function hrsToArr(hrs){
  const arr = [null,null,null,null,null,null,null]; let open = false;
  for(const d of DORDER){ const r = hrs[d]; if(r.m!=="open") continue;
    const rs = [[+r.o, +r.c], ...(r.x || []).map(p=>[+p[0], +p[1]])];
    for(let i=0; i<rs.length; i++){
      if(rs[i][1] <= rs[i][0]) return {err: DS[d] + (i ? `: opening ${i+1} must end after it starts.` : ": closing time must be after opening time.")};
      if(i && rs[i][0] < rs[i-1][1]) return {err: DS[d] + `: opening ${i+1} must start after opening ${i} ends.`};
    }
    arr[d] = dayStore(rs); open = true; }
  return {arr: open ? arr : null};
}
const otState = key => s.ot[key] || (s.ot[key] = {open:false, tab:"req"});
const prevHtml = () => {
  if(s.view==="bar"){ const f = s.of, t = timeTxt(timeText(f)), perf = f.perfSel==="__new" ? f.perf.trim() : ""; const title = f.title.trim(), names = f.acts.map(id=>(acts.find(x=>x.id===id) || {}).name).filter(Boolean); return title ? `Will be published as: <b>${esc(perf ? title+" with "+perf : title)}</b>${t ? " · "+t : ""}${names.length ? `<br>Performers: ${names.join(", ")}` : ""}` : "Enter the title above. This is the headline people will see."; }
  if(s.view==="act"){ const f = s.af, t = timeTxt(timeText(f)), a = acts.find(x=>x.id===s.id), title = f.title.trim() || a.act; return `Will be published as: <b>${esc(title)}</b>${t ? " · "+t : ""}`; }
  return "";
};
const updPrev = () => { const el = document.getElementById("ev-prev"), l = document.getElementById("ev-late"); if(el) el.innerHTML = prevHtml();
  if(l) setLate(l, lateOf(s.view==="act" ? s.af : s.of)); };
function toolsShell(key, id, label, count, tabs, body, leaveAttr){
  const o = otState(key);
  return `<div class="card" id="${id}"><button class="otb" data-ot="toggle" aria-expanded="${o.open}" style="display:flex;justify-content:space-between;align-items:center;width:100%;min-height:44px"><b>${label}</b><span>${count ? `<span class="tag">${count}</span> ` : ""}${o.open ? "▴" : "▾"}</span></button>
  ${o.open ? `<div class="seg" role="tablist" style="flex-wrap:wrap">${tabs.map(t=>`<button role="tab" data-otab="${t[0]}" class="${o.tab===t[0]?"on":""}">${t[1]}</button>`).join("")}</div>${body}` : ""}</div>`;
}
function reqRows(list, nameKey, ok, no){ return list.length ? list.map(r=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:8px"><span><b>${esc(r[nameKey])}</b> · ${whenText(r)} · ${r.time}<br>${r.title}${r.join ? `<br><span class="muted">This show is already public. Confirm to be listed on it alongside the other acts.</span>` : r.more ? `<br><span class="muted">With ${plural(r.more, "other act")} on the bill.</span>` : ""}</span><div class="chips"><button class="cta" data-${ok[0]}="ok" data-v="${r.id}">Confirm</button><button data-${no[0]}="no" data-v="${r.id}">Decline</button></div></div>`).join("") : `<p class="muted">No requests waiting.</p>`; }
function editForm(key, kind){
  const e = s.ed; if(!e || e.key!==key) return "";
  const pic = e.pic ? `<span class="thumb" style="width:88px;height:88px;background:url(${e.pic}) center/cover"></span>` : thumbSpan(e.name||"?",88);
  let h = `<div class="card" style="border:0;padding:0"><p class="muted">Changes only apply when you press Save.</p>
  <label class="fl">Profile picture</label><div style="display:flex;gap:12px;align-items:center">${pic}<div><input type="file" accept="image/*" data-edpic aria-label="Choose a profile picture">${e.pic ? `<button data-ed="rmpic">Remove picture</button>` : ""}</div></div>
  <label class="fl">Banner picture</label>${e.banner ? `<div class="banner pbanner" style="background:url(${e.banner}) center/cover" role="img" aria-label="Banner preview"></div>` : `<p class="muted">No banner yet.</p>`}<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px"><input type="file" accept="image/*" data-edbanner aria-label="Choose a banner picture">${e.banner ? `<button data-ed="rmbanner">Remove banner</button>` : ""}</div>
  <p class="muted">The banner is a wide picture shown at the top of your profile${kind==="taxi" ? "" : `, behind links to it, and behind your shows unless a show has its own picture${kind==="bar" ? " or the performer has one" : ""}`}. Pictures are public once you save.</p>
  <label class="fl" for="ed-name">Name</label><input type="text" id="ed-name" data-ed="name" value="${esc(e.name)}" maxlength="${Math.max(60, e.was.name.length)}">`;
  if(kind==="bar" || kind==="taxi") h += `<label class="fl" for="ed-area">Location (shown under the name)</label><input type="text" id="ed-area" data-ed="area" value="${esc(e.area)}" maxlength="${Math.max(80, e.was.area.length)}"><label class="fl" for="ed-phone">Phone</label><input type="text" id="ed-phone" data-ed="phone" value="${esc(e.phone)}" maxlength="30" inputmode="tel">${kind==="bar" ? `<label class="fl" for="ed-book">Booking link (optional)</label><input type="url" id="ed-book" data-ed="book" value="${esc(e.book)}" maxlength="300" placeholder="https://wa.me/357…"><p class="muted">Shown as a “Book a table” link. It must start with https://</p>` : `<p class="muted">Shown with a Call button. Use the number customers should ring for a taxi.</p>`}`;
  if(kind==="bar") h += vlocCard(key.replace(/^b:/, "")); // the edit key is "b:"+id; the pin needs the bare venue id
  else if(kind==="act") h += `<label class="fl" for="ed-desc">What you do (one line under your name)</label><input type="text" id="ed-desc" data-ed="desc" value="${esc(e.desc)}" maxlength="${Math.max(80, e.was.desc.length)}">`;
  h += `<label class="fl" for="ed-bio">Bio</label><textarea id="ed-bio" data-ed="bio" rows="5" maxlength="${Math.max(500, e.was.bio.length)}" placeholder="Tell people about ${kind==="bar" ? "your bar" : kind==="taxi" ? "your taxi firm" : "your act"}">${esc(e.bio)}</textarea>`;
  if(kind==="bar" || kind==="taxi"){
    h += `<label class="fl" for="ed-hon">Opening hours</label><select id="ed-hon" data-ed="hon"><option value="0" ${e.hon==="0"?"selected":""}>Don’t publish opening hours</option><option value="1" ${e.hon==="1"?"selected":""}>Publish opening hours</option></select>`;
    if(e.hon==="1") h += hrsRows(e.hrs, "edh", `data-ed="hrsall"`);
  }
  h += `<label class="fl" id="ed-links-lab">Links to your website and social media</label><p class="muted">Paste the address of each page, for example your Facebook or Instagram page. People see the site’s name, like “Facebook”, not the full address.</p>
  ${e.links.map((u,i)=>`<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="url" data-edl="${i}" value="${esc(u)}" maxlength="300" placeholder="https://facebook.com/…" aria-label="Link ${i+1}" style="flex:1;min-width:0"><button data-ed="rmlink" data-v="${i}" aria-label="Remove link ${i+1}">Remove</button></div><p class="muted" id="edl-lab-${i}" aria-live="polite">${u.trim() ? "Shown as: " + esc(linkLabel(normLink(u))) : ""}</p>`).join("")}
  ${e.links.length<10 ? `<button data-ed="addlink" style="margin-top:4px">Add a link</button>` : ""}`;
  h += `${e.err ? `<p role="alert" style="color:var(--accent)">${e.err}</p>` : ""}<div class="chips" style="margin-top:12px"><button class="cta" data-ed="save" ${e.busy ? "disabled" : ""}>${e.busy ? "Saving…" : "Save changes"}</button><button data-ed="discard">Discard changes</button></div></div>`;
  return h;
}
// What the form held when it was opened. Anything still the same is sent as null ("not touched"), so saving can never wipe or
// re-write something nobody changed (migration 220: a save in Admin used to clear the description and re-label the hours).
const edHrs = e => JSON.stringify([e.hon, e.hon==="1" ? e.hrs : 0]);
const edWas = e => ({name:e.name, area:e.area, phone:e.phone, bio:e.bio, book:e.book, desc:e.desc, hours:edHrs(e), links:JSON.stringify(e.links)});
function startEdit(key, kind, id){
  if(kind==="taxi"){
    const b = taxis[id], arr = HRS[id], hrs = hrsFromArr(arr, 0, 1440);
    s.ed = {key, kind, name:unesc(b.name), area:unesc(b.area), phone:unesc(b.phone||""), bio:unesc(b.bio||""), book:"", hon:arr ? "1" : "0", hrs, pic:b.pic||"", banner:b.banner||"", links:b.links.length ? b.links.slice() : [""], err:""};
    s.ed.was = edWas(s.ed); return;
  }
  if(kind==="bar"){
    const b = bars[id], arr = HRS[id], hrs = hrsFromArr(arr, 1080, 1500);
    s.ed = {key, kind, name:unesc(b.name), area:unesc(b.area), phone:unesc(b.phone||""), bio:b.bioDb, book:unesc(b.book||""), hon:arr ? "1" : "0", hrs, pic:b.pic||"", banner:b.banner||"", links:b.links.length ? b.links.slice() : [""], err:""};
  } else {
    const a = acts.find(x=>x.id===id);
    s.ed = {key, kind, name:unesc(a.name), desc:unesc(a.act), bio:unesc(a.bio||""), pic:a.pic||"", banner:a.banner||"", links:a.links.length ? a.links.slice() : [""], err:""};
  }
  s.ed.was = edWas(s.ed);
}
async function saveEdit(){
  const e = s.ed; if(!e || e.busy) return; const name = e.name.trim(), id = e.key.slice(2);
  if(!name){ e.err = "Please enter a name."; render(true); return; }
  let arr = null;
  // An owner's hours are always sent, so saving also confirms them; in Admin they're only sent if they were changed
  const mine = e.kind!=="act" && !!s.acct && ((e.kind==="taxi" ? taxis : bars)[id] || {}).claimedBy===s.acct.id, hSame = !mine && edHrs(e)===e.was.hours;
  if((e.kind==="bar" || e.kind==="taxi") && e.hon==="1" && !hSame){ const hv = hrsToArr(e.hrs); if(hv.err){ e.err = hv.err; render(true); return; } arr = hv.arr || [null,null,null,null,null,null,null]; }
  if(e.kind==="bar" && e.book.trim() && !/^https:\/\//.test(e.book.trim())){ e.err = TOOLERR.bad_link; render(true); return; }
  const links = e.links.map(normLink).filter(Boolean), badLink = e.links.find(u=>{ const x = normLink(u); return x && (!LINK_RE.test(x) || x.length>300); });
  if(badLink){ e.err = `“${esc(badLink.trim())}” doesn’t look like a web address. Please check it, or remove it.`; render(true); return; }
  e.busy = true; e.err = ""; render(true);
  let pic = e.pic;
  if(pic && pic.startsWith("data:")){
    try{ pic = await uploadPic((e.kind==="bar" ? "venue/" : e.kind==="taxi" ? "taxi/" : "act/") + id, pic); }
    catch(err){ console.error("upload failed", err); e.busy = false; e.err = picErr(err, "the picture", ", so nothing was saved"); render(true); return; }
  }
  let banner = e.banner;
  if(banner && banner.startsWith("data:")){
    try{ banner = await uploadPic((e.kind==="bar" ? "venue/" : e.kind==="taxi" ? "taxi/" : "act/") + id, banner); }
    catch(err){ console.error("upload failed", err); e.busy = false; e.err = picErr(err, "the banner", ", so nothing was saved"); render(true); return; }
  }
  const put = f => e[f]===e.was[f] ? null : e[f].trim(), hrs = {p_publish_hours:hSame ? null : !!arr, p_hours:arr, p_hours_lines:arr ? hoursLines(arr) : null}; // null = not touched
  const {error} = e.kind==="taxi"
    ? await rpc("save_taxi_profile", {p_id:id, p_name:put("name"), p_area:put("area"), p_phone:put("phone"), p_bio:put("bio"), ...hrs, p_pic_url:pic || null, p_banner_url:banner || ""})
    : e.kind==="bar"
    ? await rpc("save_venue_profile", {p_id:id, p_name:put("name"), p_area:put("area"), p_phone:put("phone"), p_bio:put("bio"), ...hrs, p_booking_url:put("book"), p_pic_url:pic || null, p_banner_url:banner || ""})
    : await rpc("save_act_profile", {p_id:id, p_name:put("name"), p_descr:put("desc"), p_bio:put("bio"), p_pic_url:pic || null, p_banner_url:banner || ""});
  const lr = error || JSON.stringify(e.links)===e.was.links ? {} : await rpc("save_profile_links", {p_kind:e.kind==="bar" ? "venue" : e.kind==="taxi" ? "taxi" : "act", p_id:id, p_links:links});
  e.busy = false;
  if(error || lr.error){ e.err = toolErr(error || lr.error); render(true); return; }
  if(e.kind==="bar") await refreshVenue(id); else if(e.kind==="taxi") await refreshTaxi(id); else { await refreshAct(id); await loadReqs(); }
  if(s.ed===e) s.ed = null;
  toolNote("Profile saved", "Your changes are saved and live on the public profile.");
  render(true);
}
const telOf = p => String(p || "").replace(/[^\d+]/g, "");
// Call, and the place's own website or social page, wherever the app says to check with them (a tester's suggestion, 2 Jan 2027).
// full: the number is written out, so it can also be dialled from another phone.
const callBtn = (k, full) => { const b = bars[k], t = telOf(b.phone); return t ? `<a class="callbtn" href="tel:${t}" data-tap="call" data-tapfor="venue:${esc(k)}"${full ? "" : ` aria-label="Call ${b.name}, ${b.phone}"`}>📞 Call${full ? " " + b.phone : ""}</a>` : ""; };
function contactBtns(k, full){
  const b = bars[k], u = b.links[0], site = u ? linkLabel(u) : "";
  const web = u ? `<a class="callbtn" href="${esc(u)}" data-tap="link" data-tapfor="venue:${esc(k)}" target="_blank" rel="noopener nofollow ugc">${site.includes(".") ? "🌐 Website" : "💬 " + esc(site)}<span class="sr-only"> of ${b.name} (opens in a new tab)</span></a>` : "";
  const call = callBtn(k, full);
  return call || web ? `<div class="chips" style="margin-top:8px">${call}${web}</div>` : "";
}
function getThereCard(k){
  const b = bars[k], p = BPOS[k];
  const dir = p ? `<a class="callbtn" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p[1]},${p[0]}" target="_blank" rel="noopener" data-tap="directions" data-dirask="${esc(k)}">🧭 Directions<span class="sr-only"> (asks before opening your maps app)</span></a>` : "";
  const call = callBtn(k, true);
  const book = b.book ? `<a class="callbtn" href="${b.book}" target="_blank" rel="noopener" data-tap="book">💬 Book a table on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>` : "";
  return dir || call || book ? `<div class="card"><h3>Get there</h3><div class="chips">${dir}${call}${book}</div></div>` : "";
}
const bioLate = k => late("bio:" + k, ()=>loadBio(k), "the description");
const aboutCard = k => { const b = bars[k], t = b.bio || b.about; if(b.bioDb===null) return `<div class="card"><h3>About</h3>${bioLate(k)}</div>`; return `<div class="card"><h3>About</h3><p>${t ? t.replace(/\n/g,"<br>") : `${kindOf(k)==="event_venue" ? "Venue for shows" : kindLabel(k)}${b.dist ? ` in the ${b.dist} district` : ""}. There’s no description yet.`}</p></div>`; };
const actBio = a => a.bio ? `<div class="card"><h3>About</h3><p>${a.bio.replace(/\n/g,"<br>")}</p></div>` : "";
// Shown instead of the claim box on profiles someone else has claimed and been verified for
const verifiedBadge = title => `<p class="verified" title="${title}"><span aria-hidden="true">✓</span> <b>Verified</b><span class="sr-only">. ${title}.</span></p>`;
// Admins get the owner tools on every profile, marked as admin access (they still aren't the owner for reviews or comments)
const isAdm = () => !!(s.acct && s.acct.admin);
const ADMNOTE = `<p class="muted">You’re using these tools as an admin. Shows you post are marked “posted by Cyprus Nights”.</p>`;
function ownerCard(k, asList){
  const adm = isAdm() && s.owner[k]!=="verified", st = adm ? "verified" : s.owner[k];
  const badge = adm && claimedByOther("b",k) ? verifiedBadge("This business is claimed and verified by its owner") : "";
  if(st!=="verified" && claimedByOther("b",k)) return verifiedBadge("This business is claimed and verified by its owner");
  if(st!=="verified") return `<div class="card"><h3>Own this business?</h3><p class="muted">Verified owners can post their own schedule here. It is shown as posted by the owner and replaces older automatic listings.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-own="claim">🔑 I have a verification code</button>` : `<button data-own="claim">${s.acct ? "Claim this business" : "Sign in to claim this business"}</button>`}${fbVerifyHtml("venue", k)}</div>`;
  const key = "b:"+k, o = otState(key), f = s.of;
  const reqs = s.reqs.filter(r=>r.bar===k && r.from!=="bar" && r.status==="pending"), sent = s.reqs.filter(r=>r.bar===k && r.from==="bar").slice().reverse();
  const tabs = [["req","Requests"+(reqs.length ? " ("+reqs.length+")" : "")],["add","Add a show"],["shows","Shows"],["deals","Deals"],["stats","Your stats"],["tags","Tags"],["taxis","Taxis"],["edit","Edit profile"]];
  const bodyOf = T => { let body = "";
  if(T==="req") body = `<p class="muted">Only you can see these. A show goes on the public schedule once you confirm it.</p>${reqRows(reqs,"actName",["req"],["req"])}<h3 style="margin-top:16px">Requests you sent to acts</h3><p class="muted">Acts that have claimed their profile must confirm a show before it goes public. Unclaimed acts are added straight away, so they don’t appear here.</p>${sent.length ? sent.map(r=>`<div class="row"><span><b>${esc(r.actName)}</b> · ${whenText(r)} · ${r.time}<br>${r.title}<br><span class="muted">${{pending:"Waiting for the act to confirm", confirmed:"Confirmed, now public", declined:"Declined by the act", cancelled:"Cancelled"}[r.status]}</span></span></div>`).join("") : `<p class="muted">None sent.</p>`}`;
  else if(T==="add") body = `<p class="muted">${adm ? "" : "Shows you add are marked as posted by the owner. "}A weekly slot replaces automatic listings for that day.</p>${whenFields(f,"own")}${titleField("of-title","of",f.title,"e.g. Quiz night","This becomes the published event title, exactly as you type it. Keep it short and clear.")}
  ${actPicker(f.acts, "of", "Performers (optional, up to 6)", true, f.perfSel==="__new")}
  ${f.perfSel==="__new" ? `<div class="row" style="gap:8px;align-items:end"><span style="flex:1"><label class="fl" for="of-perf">New act’s name</label><input type="text" id="of-perf" data-of="perf" value="${esc(f.perf)}" placeholder="Name of the act" maxlength="60"></span><button data-actrm="of:__new" aria-label="Remove the new act">Remove</button></div>` : ""}
  ${addPicHtml("of", f)}
  ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-own="add" style="margin-top:12px" ${s.tbusy ? "disabled" : ""}>${s.tbusy ? "Saving…" : "Publish to the schedule"}</button>`;
  else if(T==="shows"){ const list = series(e=>e.bar===k); body = `<p class="muted">Every upcoming show at your bar, whatever its source. Cancelling overrides other sources.</p>` + (list.length ? list.map(sr=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${sr.when}</b> · ${sr.time}<br>${sr.title}${sr.acts.length ? `<br><span class="muted">With ${esc(actNames(sr.acts))}</span>` : ""}</span>${showTools(sr)}${cxHtml(sr, sr.acts.length ? esc(actNames(sr.acts))+" will be notified." : "")}</div>`).join("") : `<p class="muted">No upcoming shows.</p>`); }
  else if(T==="deals") body = dealsTab(k);
  else if(T==="stats") body = insightsHtml("venue", k);
  else if(T==="tags") body = tagsTab("venue", k);
  else if(T==="taxis"){
    const ks = TAXI_KEYS.filter(x=>taxis[x] && BPOS[x]).map(x=>[x, BPOS[k] ? distM(BPOS[k][1],BPOS[k][0],BPOS[x][1],BPOS[x][0]) : 0]).sort((a,b)=>a[1]-b[1]);
    body = `<p class="muted">Recommend taxi firms you trust to get your customers home. Taxis can’t be rated by the public, so each taxi shows how many bars recommend it, and your bar page lists the ones you recommend.</p>${adm ? `<p class="muted">Only the bar’s verified owner can recommend taxis, so these buttons are off for admins.</p>` : ""}`
      + ks.map(([x,m])=>`<div class="row" style="align-items:center;gap:10px"><button class="lnk" data-taxi="${x}" style="flex:1;min-width:0;text-align:left"><b>${taxis[x].name}</b><br><span class="muted" style="font-weight:400">${mTxt(m)} away${recN(x) ? " · " + recTxt(x) : ""}</span></button>${adm ? "" : recBtn(k, x)}</div>`).join("");
  }
  else if(bars[k].bioDb===null) body = bioLate(k); // the form must hold the description before it opens
  else { if(!s.ed || s.ed.key!==key) startEdit(key,"bar",k); body = editForm(key,"bar"); }
  return body; };
  if(asList) return {badge, adm, list:tabs.map(x=>[x[0], x[1], ()=>bodyOf(x[0])])}; // bodies are built only when the dashboard shows them
  const body = bodyOf(o.tab);
  return badge + toolsShell(key, "ownercard", adm ? "Owner tools (admin)" : "Owner tools", reqs.length || "", tabs, (adm ? ADMNOTE : "") + body, 'data-own="leave"');
}
function actOwnerCard(id, asList){
  const adm = isAdm() && s.aown[id]!=="verified", st = adm ? "verified" : s.aown[id], a = acts.find(x=>x.id===id);
  const badge = adm && claimedByOther("a",id) ? verifiedBadge("This act profile is claimed and verified by the act") : "";
  if(st!=="verified" && claimedByOther("a",id)) return verifiedBadge("This act profile is claimed and verified by the act");
  if(st!=="verified") return `<div class="card"><h3>Are you this act?</h3><p class="muted">Verified acts can send shows to the bars they play. The bar owner confirms each one before it appears publicly.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-aown="claim">🔑 I have a verification code</button>` : `<button data-aown="claim">${s.acct ? "Claim this act profile" : "Sign in to claim this act profile"}</button>`}${fbVerifyHtml("act", id)}</div>`;
  const key = "a:"+id, o = otState(key), f = s.af;
  const mine = s.reqs.filter(r=>r.act===id && !(r.from==="bar" && r.status==="pending")).slice().reverse(), inc = s.reqs.filter(r=>r.act===id && r.from==="bar" && r.status==="pending");
  const stat = {cancelled:"Cancelled", pending:"Waiting for the bar owner", confirmed:"Confirmed, now public", declined:"Declined by the bar owner", unlisted:"Bar isn’t listed yet, so nobody can confirm it"};
  const tabs = [["req","Requests"+(inc.length ? " ("+inc.length+")" : "")],["add","Add a show"],["shows","Shows"],["stats","Your stats"],["tags","Tags"],["edit","Edit profile"]];
  const bodyOf = T => { let body = "";
  if(T==="req") body = `<p class="muted">Only you can see these. A show goes on the public schedule once you confirm it.</p>${reqRows(inc,"barName",["areq"],["areq"])}<h3 style="margin-top:16px">Your requests</h3>${mine.length ? mine.map(r=>`<div class="row"><span><b>${whenText(r)}</b> · ${r.time}<br>${r.title}<br><span class="muted">${esc(r.barName)} · ${r.auto ? "Published straight away, the bar hasn’t been claimed" : r.from==="bar" ? ({confirmed:"You confirmed this, now public", declined:"You declined this", cancelled:"Cancelled"}[r.status]) : stat[r.status]}</span></span></div>`).join("") : `<p class="muted">No requests sent yet.</p>`}`;
  else if(T==="add") body = `<p class="muted">If the bar has an owner, they must confirm first. If nobody has claimed the bar, it goes public straight away.</p>
  <label class="fl" for="af-dist">District</label><select id="af-dist" data-af="dist">${DISTS.map(d=>`<option value="${d}" ${f.dist===d?"selected":""}>${d}</option>`).join("")}</select>
  <label class="fl" for="af-bar">Bar in ${f.dist}</label><select id="af-bar" data-af="bar">${barOpts(f.bar, f.dist)}</select>
  ${f.bar==="__new" ? `<label class="fl" for="af-nb">New bar’s name</label><input type="text" id="af-nb" data-af="newbar" value="${esc(f.newbar)}" placeholder="Name of the bar" maxlength="60"><p class="muted">If the bar isn’t listed, the owner can’t confirm yet. We’ll keep your request. You can also add the bar to the map with “Add business”.</p>` : ""}
  ${whenFields(f,"aown")}${titleField("af-title","af",f.title,a.act,"This becomes the published event title. Leave it blank to use your profile line shown here.")}
  ${actPicker(f.more, "af", "Other acts on the bill (optional)", false, false)}
  ${addPicHtml("af", f)}
  ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-aown="add" style="margin-top:12px" ${s.tbusy ? "disabled" : ""}>${s.tbusy ? "Sending…" : "Send to the bar"}</button>`;
  else if(T==="shows"){ const list = series(e=>actsOf(e).includes(id)); body = `<p class="muted">Public shows you’re booked on. Cancelling removes it for you and the bar, and tells the bar.</p>` + (list.length ? list.map(sr=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${sr.when}</b> · ${sr.time}<br>${sr.title}<br><span class="muted">${bars[sr.bar].name}</span></span>${showTools(sr)}${cxHtml(sr, bars[sr.bar].name+" will be notified.")}</div>`).join("") : `<p class="muted">No public shows yet.</p>`); }
  else if(T==="stats") body = insightsHtml("act", id);
  else if(T==="tags") body = tagsTab("act", id);
  else { if(!s.ed || s.ed.key!==key) startEdit(key,"act",id); body = editForm(key,"act"); }
  return body; };
  if(asList) return {badge, adm, list:tabs.map(x=>[x[0], x[1], ()=>bodyOf(x[0])])}; // bodies are built only when the dashboard shows them
  const body = bodyOf(o.tab);
  return badge + toolsShell(key, "actowner", adm ? "Act tools (admin)" : "Act tools", inc.length || "", tabs, (adm ? ADMNOTE : "") + body, 'data-aown="leave"');
}
const validWhen = f => { if(f.start==="") return "Please choose a start time."; if(f.end!=="" && f.end!=="late" && +f.end<=+f.start) return "The end time must be after the start time."; return f.kind==="once" && (!f.date || f.date<TODAY || f.date>idxDate(MAXI)) ? "Please pick a date from today onwards." : ""; };
app.addEventListener("change", e=>{ const t = e.target; if(!t.dataset || !("actadd" in t.dataset) || !t.value) return;
  const f = t.dataset.actadd==="of" ? s.of : s.af, list = t.dataset.actadd==="of" ? f.acts : f.more;
  if(t.value==="__new") f.perfSel = "__new"; else if(!list.includes(t.value) && list.length < MAX_ACTS) list.push(t.value);
  f.err = ""; render(true); const sel = document.getElementById(t.dataset.actadd + "-addact"); if(sel) sel.focus(); });
app.addEventListener("click", e=>{ const b = e.target.closest && e.target.closest("[data-actrm]"); if(!b) return;
  const [attr, id] = b.dataset.actrm.split(":"), f = attr==="of" ? s.of : s.af;
  if(id==="__new"){ f.perfSel = ""; f.perf = ""; } else { const list = attr==="of" ? f.acts : f.more, i = list.indexOf(id); if(i>=0) list.splice(i, 1); }
  render(true); });
app.addEventListener("click", e=>{ const b = e.target.closest && e.target.closest("[data-hx]"); if(!b) return;
  const [attr, d, op, i] = b.dataset.hx.split(":"), hrs = attr==="edh" ? s.ed && s.ed.hrs : s.rev && s.rev.f && s.rev.f.hrs; if(!hrs || !hrs[d]) return;
  if(op==="add") hrsAdd(hrs[d]); else if(op==="rm") hrs[d].x.splice(+i, 1);
  if(attr==="rvh") s.rev.dirty = true; render(true); });
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset) return;
  if("of" in t.dataset){ s.of[t.dataset.of] = t.value; if(t.dataset.of==="perfSel") render(true); else updPrev(); }
  else if("af" in t.dataset){ s.af[t.dataset.af] = t.value; if(t.dataset.af==="dist"){ s.af.bar = ""; s.af.err = ""; } if(t.dataset.af==="bar" || t.dataset.af==="dist") render(true); else updPrev(); }
  else if("ed" in t.dataset && s.ed && t.tagName!=="BUTTON"){ s.ed[t.dataset.ed] = t.value; if(t.dataset.ed==="hon") render(true); }
  else if("edl" in t.dataset && s.ed){ const i = +t.dataset.edl; s.ed.links[i] = t.value; const l = document.getElementById("edl-lab-"+i); if(l) l.textContent = t.value.trim() ? "Shown as: " + linkLabel(normLink(t.value)) : ""; }
  else if("edh" in t.dataset && s.ed){ hrsSet(s.ed.hrs, t.dataset.edh, t.value); if(t.dataset.edh.endsWith(":m")) render(true); }
});
app.addEventListener("change", e=>{
  const t = e.target;
  if(t.dataset && "edbanner" in t.dataset && t.files && t.files[0] && s.ed){
    const rb = new FileReader();
    rb.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"), W = 1200, H = 500, r = Math.max(W/im.width, H/im.height), w = W/r, h = H/r; c.width = W; c.height = H; c.getContext("2d").drawImage(im, (im.width-w)/2, (im.height-h)/2, w, h, 0, 0, W, H); if(s.ed){ s.ed.banner = c.toDataURL("image/jpeg", .8); render(true); } }; im.src = rb.result; };
    rb.readAsDataURL(t.files[0]); return;
  }
  if(!t.dataset || !("edpic" in t.dataset) || !t.files || !t.files[0] || !s.ed) return;
  const rd = new FileReader();
  rd.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"), n = 256, m = Math.min(im.width, im.height); c.width = c.height = n; c.getContext("2d").drawImage(im, (im.width-m)/2, (im.height-m)/2, m, m, 0, 0, n, n); if(s.ed){ s.ed.pic = c.toDataURL("image/jpeg", .82); render(true); } }; im.src = rd.result; };
  rd.readAsDataURL(t.files[0]);
});

async function respond(r, ok){
  if(s.tbusy) return; s.tbusy = true; render(true);
  const {data, error} = await rpc("respond_booking", {p_id:r.id, p_accept:ok});
  s.tbusy = false;
  if(error){ toolNote("Not saved", toolErr(error)); await loadReqs(); render(true); return; }
  await Promise.all([loadReqs(), ok ? reloadEvents() : null]);
  if(!ok) toolNote("Request declined", `We’ve let ${r.from==="bar" ? r.barName : esc(r.actName)} know.`);
  else toolNote("Show confirmed", r.from==="bar" ? `Your show at ${r.barName} is now on the public schedule (${plural(data.added, "show")}).` : `${esc(r.actName)} is now on the public schedule for ${bars[r.bar].name} (${plural(data.added, "show")}).`);
  render(true);
}
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-own]"), q = e.target.closest("[data-req]"), ao = e.target.closest("[data-aown]"), ar = e.target.closest("[data-areq]");
  if(o && s.view==="bar"){
    const k = s.id, v = o.dataset.own, f = s.of;
    if(v==="kind"){ f.kind = o.dataset.v; f.err = ""; }
    else if(v==="add"){
      const time = timeText(f), title = f.title.trim(), perf = f.perf.trim(), sel = f.perfSel, chosen = f.acts.slice();
      if(!title){ f.err = "Please enter the event title. It is published exactly as written."; render(true); return; }
      if(sel==="__new" && !perf){ f.err = "Please enter the new act’s name."; render(true); return; }
      const bad = validWhen(f); if(bad){ f.err = bad; render(true); return; }
      if(s.tbusy) return;
      const actId = chosen[0] || "";
      s.tbusy = true; f.err = ""; render(true);
      const {data, error} = await rpc("owner_post_show", Object.assign({p_venue:k, p_act:actId || null, p_title:sel==="__new" ? title+" with "+perf : title, p_time:time, p_more:chosen.slice(1)}, whenArgs(f)));
      s.tbusy = false;
      if(error){ f.err = toolErr(error); render(true); return; }
      const xd = (f.descr || "").trim(), xp = f.pic || "";
      Object.assign(f, {start:"", end:"", title:"", perf:"", perfSel:"", acts:[], err:"", descr:"", pic:""});
      const extra = data.status==="sent" ? (xd || xp ? " You can add the picture and description on the show page once it’s confirmed." : "") : await attachDetails(data.ids, xd, xp);
      if(data.status==="sent"){
        await loadReqs();
        toolNote("Sent to the act", `${acts.find(x=>x.id===actId).name} has claimed their profile, so they need to confirm this show. It stays private until they do. We’ve sent them a notification.${chosen.length>1 ? " The other performers are added (or asked) once they confirm." : ""}${extra}`);
      } else {
        await reloadEvents();
        toolNote("Schedule updated", `Added ${plural(data.added, "show")} to ${bars[k].name}.${data.asked ? ` ${plural(data.asked, "act")} who manage${data.asked===1 ? "s" : ""} their own profile ${data.asked===1 ? "was" : "were"} asked to join and will appear once they accept.` : actId ? " Acts that haven’t claimed their profile are added straight away." : ""}${data.removed ? " Replaced "+plural(data.removed, "automatic listing")+" for that day." : ""}${extra} Check the calendar and the heat map.`);
      }
    }
    render(true); return;
  }
  if(q && s.view==="bar"){ const r = s.reqs.find(x=>x.id===q.dataset.v); if(r) respond(r, q.dataset.req==="ok"); return; }
  if(ar && s.view==="act"){ const r = s.reqs.find(x=>x.id===ar.dataset.v); if(r) respond(r, ar.dataset.areq==="ok"); return; }
  if(ao && s.view==="act"){
    const id = s.id, v = ao.dataset.aown, f = s.af, a = acts.find(x=>x.id===id);
    if(v==="kind"){ f.kind = ao.dataset.v; f.err = ""; }
    else if(v==="add"){
      const time = timeText(f), nb = f.newbar.trim();
      if(!f.bar){ f.err = "Please choose a bar from the list, or New bar."; render(true); return; }
      if(f.bar==="__new" && !nb){ f.err = "Please enter the bar’s name."; render(true); return; }
      const bad = validWhen(f); if(bad){ f.err = bad; render(true); return; }
      if(s.tbusy) return;
      const listed = f.bar!=="__new", bar = f.bar;
      s.tbusy = true; f.err = ""; render(true);
      const {data, error} = await rpc("act_post_show", Object.assign({p_act:id, p_venue:listed ? bar : null, p_venue_name:listed ? null : nb + " (" + f.dist + ")", p_title:f.title.trim() || unesc(a.act) || unesc(a.name), p_time:time, p_more:f.more.slice()}, whenArgs(f)));
      s.tbusy = false;
      if(error){ f.err = toolErr(error); render(true); return; }
      const xd = (f.descr || "").trim(), xp = f.pic || "";
      const hadMore = f.more.length; Object.assign(f, {start:"", end:"", title:"", newbar:"", more:[], err:"", descr:"", pic:""});
      const extra = data.status==="published" ? await attachDetails(data.ids, xd, xp) : xd || xp ? " You can add the picture and description on the show page once it’s confirmed." : "";
      await Promise.all([loadReqs(), data.status==="published" ? reloadEvents() : null]);
      if(data.status==="published") toolNote("Show added", `${bars[bar].name} hasn’t been claimed by an owner, so no confirmation was needed. ${plural(data.added, "show")} ${data.added===1 ? "is" : "are"} now on the public schedule.${data.asked ? ` ${plural(data.asked, "other act")} ${data.asked===1 ? "was" : "were"} asked to join and will appear once they accept.` : ""}${extra}`);
      else if(data.status==="sent") toolNote("Sent", `Your show was sent to the owner of ${bars[bar].name}. It stays private until they confirm it. We’ve sent them a notification.${hadMore ? " The other acts are added once it’s confirmed." : ""}${extra}`);
      else toolNote("Saved", "That bar isn’t listed yet, so no owner can confirm it. We’ve kept your request.");
    }
    render(true);
  }
});

app.addEventListener("click", e=>{
  const ot = e.target.closest("[data-ot]"), tb = e.target.closest("[data-otab]"), ed = e.target.closest("button[data-ed]");
  if(!ot && !tb && !ed) return;
  if(s.view!=="bar" && s.view!=="act" && s.view!=="taxi") return;
  const key = (s.view==="bar" ? "b:" : s.view==="taxi" ? "t:" : "a:") + s.id, o = otState(key);
  if(ot){ o.open = !o.open; if(!o.open) s.ed = null; render(true); return; }
  if(tb){ o.tab = tb.dataset.otab; if(o.tab!=="edit") s.ed = null; render(true); return; }
  const v = ed.dataset.ed;
  if(v==="save"){ saveEdit(); return; } else if(v==="discard") s.ed = null; else if(v==="rmpic" && s.ed) s.ed.pic = ""; else if(v==="rmbanner" && s.ed) s.ed.banner = "";
  else if(v==="addlink" && s.ed && s.ed.links.length<10){ s.ed.links.push(""); render(true); const ins = document.querySelectorAll("[data-edl]"); if(ins.length) ins[ins.length-1].focus(); return; }
  else if(v==="rmlink" && s.ed){ s.ed.links.splice(+ed.dataset.v, 1); if(!s.ed.links.length) s.ed.links.push(""); }
  else if(v==="hrsall" && s.ed){ const m = s.ed.hrs[1]; DORDER.forEach(d=>{ s.ed.hrs[d] = hrsCopy(m); }); }
  render(true);
});
(function(){ let last = ""; new MutationObserver(()=>{ const el = document.getElementById("ev-prev"); if(!el) { last = ""; return; } const h = prevHtml(); if(el.dataset.p!==h){ el.dataset.p = h; el.innerHTML = h; } }).observe(app, {childList:true, subtree:true}); })();
/* ===== Profiles continued ===== */
/* ===== Verified visits: check in, then "Confirm" 15 minutes later. A verified visit can be reviewed for 7 days. ===== */
s.visits = [];
const VISIT_WAIT = 15*60000, VISIT_LIMIT = 6*3600000;
async function loadVisits(){
  if(!sb || !s.acct){ s.visits = []; return; }
  const {data, error} = await sb.rpc("my_visits");
  if(!error) s.visits = (data || []).map(v=>({id:v.id, bar:v.venue_id, start:Date.parse(v.started_at), conf:v.confirmed_at ? Date.parse(v.confirmed_at) : 0, exp:v.expires_at ? Date.parse(v.expires_at) : 0, venueDone:!!v.venue_reviewed, actsDone:v.acts_reviewed || [], auto:!!v.auto, showActs:v.show_acts || null, actsOn:v.acts_on || v.show_acts_on || null}));
  if(!error && IN_APP){
    const tr = await sb.rpc("my_visit_tracking");
    if(!tr.error) for(const x of tr.data || []){ const v = s.visits.find(y=>y.id===x.id); if(v){ v.auto = !!x.auto; v.left = x.left_at ? Date.parse(x.left_at) : 0; v.close = x.close_at ? Date.parse(x.close_at) : 0; } }
    if(!s.track || trackWatch===null) trackResume();
    nightResume();
  }
  if(!error) loadFriendNights();
}
const openVisit = k => s.visits.find(v=>v.bar===k && !v.conf && Date.now()-v.start < VISIT_LIMIT);
const hm = ms => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const dayTxt = ms => new Date(ms).toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
// The visit's night: the date it started, or the day before if it started after midnight but before 6am
const visitDate = v => { const d = new Date(v.start - (new Date(v.start).getHours() < 6 ? 86400000 : 0)); return isoOf(d); };
// Acts this stay can review: shows the stay covered: an automatic stay overlapping it, or a check-in by hand during it (the server works it out). Acts that were on that night
// but not covered are in visitActsOn, so the review screen can explain why.
const visitActsOn = v => (v.actsOn || [...new Set(events.filter(e=>e.bar===v.bar && (e.date===isoOf(new Date(v.start)) || e.date===visitDate(v))).flatMap(actsOf))]).filter(a=>!ownsAct(a) && acts.some(x=>x.id===a));
const visitActs = v => (v.showActs || []).filter(a=>!ownsAct(a) && acts.some(x=>x.id===a));
const visitLeft = v => !v.venueDone || visitActs(v).some(a=>!v.actsDone.includes(a));
const reviewable = k => s.visits.filter(v=>v.bar===k && v.conf && v.exp > Date.now() && visitLeft(v));
/* ===== Push notifications: the "Confirm you stayed" reminder ===== */
// Beta invite links (?invite=NIGHT-XXXXX): keep the code on this device until it's used, and tidy the address
try{ const q = new URLSearchParams(location.search), iv = q.get("invite");
  if(iv){ localStorage.setItem("cn-invite", iv.slice(0, 20)); q.delete("invite"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } }catch(err){}
const IN_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); // running inside the phone app
const APP_LOGIN = "com.cyprusnights.app://login";
// In the Android app, notifications come through Firebase (the PushNotifications plugin); on the website, through the browser.
const NP = IN_APP && window.Capacitor.Plugins ? window.Capacitor.Plugins.PushNotifications : null;
let NPERM = "default", NTOKEN = null;
const PUSH_OK = NP ? true : "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const notePerm = () => NP ? NPERM : (typeof Notification!=="undefined" ? Notification.permission : "default");
const npPerm = r => r && r.receive==="granted" ? "granted" : r && r.receive==="denied" ? "denied" : "default";
let npWait = null;
// Ask Firebase for this phone's token (it arrives through the "registration" event)
function npToken(){
  return new Promise((res, rej)=>{ npWait = {res, rej}; NP.register().catch(rej); setTimeout(()=>rej(new Error("timeout")), 20000); });
}
if(NP){
  NP.addListener("registration", tk=>{ NTOKEN = tk.value; if(npWait){ npWait.res(tk.value); npWait = null; } });
  NP.addListener("registrationError", err=>{ console.error("app push registration failed", err); if(npWait){ npWait.rej(new Error("register")); npWait = null; } });
  // A notification arrived while the app is open: refresh the in-app list so it shows straight away
  NP.addListener("pushNotificationReceived", ()=>{ if(typeof loadVNotes==="function") loadVNotes().then(()=>render(true)).catch(()=>{}); });
  // Tapping a notification opens the page it's about
  NP.addListener("pushNotificationActionPerformed", a=>{
    const u = a && a.notification && a.notification.data && a.notification.data.url;
    if(u){ try{ const to = new URL(u, location.origin + "/"); if(to.origin===location.origin) location.href = to.href; }catch(err){} }
  });
  NP.createChannel({id:"cn-default", name:"Cyprus Nights", description:"Shows, reminders and updates", importance:4, visibility:1}).catch(()=>{});
  NP.checkPermissions().then(r=>{ NPERM = npPerm(r); }).catch(()=>{});
}
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone===true;
let swReg = null;
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(r=>{ swReg = r; }).catch(err=>console.error("service worker failed", err));
s.rem = {}; // visit id -> when its reminder is due
async function loadReminders(){
  if(!sb || !s.acct){ s.rem = {}; return; }
  const {data, error} = await sb.rpc("my_reminders"); if(error) return; s.rem = {};
  (data || []).forEach(r=>{ s.rem[r.visit_id] = Date.parse(r.due_at); });
}
const b64ToU8 = x => { const s2 = (x + "===".slice((x.length+3)%4)).replace(/-/g,"+").replace(/_/g,"/"), raw = atob(s2); return Uint8Array.from(raw, c=>c.charCodeAt(0)); };
// Ask permission (must run straight from a tap), subscribe this device and save it to the account
async function enablePush(){
  if(NP){
    NPERM = npPerm(await NP.requestPermissions());
    if(NPERM!=="granted") throw new Error("denied");
    const tk = await npToken();
    const {error} = await sb.rpc("save_app_push", {p_token:tk}); if(error) throw error;
    s.pushOn = true; return;
  }
  const perm = Notification.permission==="granted" ? "granted" : await Notification.requestPermission();
  if(perm!=="granted") throw new Error("denied");
  const reg = swReg || await navigator.serviceWorker.ready;
  const {data:key} = await sb.rpc("push_public_key"); if(!key) throw new Error("nokey");
  let sub = await reg.pushManager.getSubscription();
  if(!sub) sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:b64ToU8(key)});
  const j = sub.toJSON();
  const {error} = await sb.rpc("save_push_sub", {p_endpoint:j.endpoint, p_p256dh:j.keys.p256dh, p_auth:j.keys.auth});
  if(error) throw error;
  s.pushOn = true; // every way of turning notifications on goes through here, so the account page always shows it
}
// Is this device getting push notifications for the signed-in account? Re-saving keeps the device linked to whoever is signed in.
s.pushOn = false;
async function syncPush(){
  if(NP){
    if(!sb || !s.acct){ s.pushOn = false; return; }
    try{ NPERM = npPerm(await NP.checkPermissions()); }catch(err){}
    if(NPERM!=="granted"){ s.pushOn = false; return; }
    s.pushOn = true; // allowed on this phone, so don't ask again
    try{ const tk = NTOKEN || await npToken(); const {error} = await sb.rpc("save_app_push", {p_token:tk}); if(error) console.error("saving this phone for notifications failed; tried again next time", error); }
    catch(err){ console.error("app push check failed", err); }
    return;
  }
  if(!PUSH_OK || !sb || !s.acct || Notification.permission!=="granted"){ s.pushOn = false; return; }
  try{
    const reg = swReg || await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if(!sub){ // permission is already granted, so the device can be linked again without asking (e.g. after signing out and back in)
      const {data:key} = await sb.rpc("push_public_key");
      if(key) sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:b64ToU8(key)}).catch(()=>null);
    }
    if(!sub){ s.pushOn = false; return; }
    s.pushOn = true; // the phone is subscribed and allowed, so never ask again because of a slow connection
    const j = sub.toJSON(), {error} = await sb.rpc("save_push_sub", {p_endpoint:j.endpoint, p_p256dh:j.keys.p256dh, p_auth:j.keys.auth});
    if(error) console.error("saving this device for notifications failed; tried again next time", error);
  }catch(err){ console.error("push check failed", err); if(Notification.permission==="granted") s.pushOn = true; } // permission is granted: don't nag; it's checked again next time
}
// Signing out unlinks this phone from the account but leaves notifications allowed, so signing back in turns them straight back on
async function pushUnlink(){
  if(NP){ try{ if(NTOKEN && sb && s.acct) await sb.rpc("delete_app_push", {p_token:NTOKEN}); }catch(err){ console.error("push unlink failed", err); } s.pushOn = false; return; }
  try{
    const reg = swReg || await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); // not "ready": that waits for ever where there's none
    if(sub && sb && s.acct) await sb.rpc("delete_push_sub", {p_endpoint:sub.endpoint});
  }catch(err){ console.error("push unlink failed", err); }
  s.pushOn = false;
}
async function pushOff(){
  if(NP){ try{ if(NTOKEN && sb && s.acct) await sb.rpc("delete_app_push", {p_token:NTOKEN}); await NP.unregister(); NTOKEN = null; }catch(err){ console.error("push off failed", err); } s.pushOn = false; return; }
  try{
    const reg = swReg || await navigator.serviceWorker.ready, sub = reg && await reg.pushManager.getSubscription();
    if(sub){ if(sb && s.acct) await sb.rpc("delete_push_sub", {p_endpoint:sub.endpoint}); await sub.unsubscribe(); }
  }catch(err){ console.error("push off failed", err); }
  s.pushOn = false;
}
function pushCard(){
  let body;
  if(s.pushOn) body = `<p>🔔 Notifications are on for this device. You’ll get a notification for everything that appears in your Cyprus Nights notifications, such as new shows from bars and acts you follow, and “Confirm you stayed” reminders.</p><button data-push="off">Turn off on this device</button>`;
  else if(NP) body = `<p class="muted">Get a notification on this phone for everything that appears in your Cyprus Nights notifications, such as new shows from bars and acts you follow.</p>${NPERM==="denied" ? `<p class="muted">Your phone is blocking notifications from Cyprus Nights. Turn them on in your phone’s Settings → Apps → Cyprus Nights → Notifications, then come back here.</p>` : ""}<button data-push="on">🔔 Turn on notifications</button>`;
  else if(IN_APP) body = `<p class="muted">To get notifications in the app, please install the newest version of the Cyprus Nights app.</p>`;
  else if(PUSH_OK && !(IOS && !STANDALONE)) body = `<p class="muted">Get a notification on this device for everything that appears in your Cyprus Nights notifications, such as new shows from bars and acts you follow.</p>${typeof Notification!=="undefined" && Notification.permission==="denied" ? `<p class="muted">Your browser is blocking notifications from this site. Allow them in your browser or phone settings first.</p>` : `<button class="cta" data-push="on">Turn on notifications</button>`}`;
  else if(IOS) body = `<p class="muted">On iPhone and iPad, notifications work once Cyprus Nights is on your Home Screen: tap Share, then “Add to Home Screen”, and open it from there.</p>`;
  else body = `<p class="muted">This browser can’t receive notifications.</p>`;
  return `<div class="card"><h3>Notifications on this device</h3>${body}</div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-push]"); if(!b) return;
  b.disabled = true;
  if(b.dataset.push==="on"){
    try{ await enablePush(); s.pushOn = true; NOTES.pushOnOk = ["Notifications are on", "You’ll get a notification on this device whenever something appears in your Cyprus Nights notifications. You can turn them off here at any time."]; s.note = "pushOnOk"; }
    catch(err){ s.note = err && err.message==="denied" ? "pushDenied" : "pushErr"; }
  } else await pushOff();
  render(true);
});
function remindHtml(v){
  if(s.rem[v.id]) return `<p class="muted">🔔 We’ll send you a reminder at ${hm(s.rem[v.id])}.</p>`;
  if(PUSH_OK && !(IOS && !STANDALONE)) return `<button data-remind="${v.id}" style="margin-top:8px">🔔 Remind me in 15 minutes</button>`;
  if(IOS) return `<p class="muted">Tip: to get a reminder when it’s time, add Cyprus Nights to your Home Screen (tap Share, then “Add to Home Screen”) and open it from there.</p>`;
  return "";
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-remind]"); if(!b) return;
  const id = b.dataset.remind;
  b.disabled = true; b.textContent = "Setting a reminder…";
  try{
    await enablePush();
    const {data, error} = await sb.rpc("set_visit_reminder", {p_visit:id});
    if(error) throw error;
    s.rem[id] = Date.parse(data); s.pushOn = true;
    NOTES.remindOk = ["Reminder set", `We’ll send a notification at ${hm(s.rem[id])} reminding you to confirm you stayed. Tap it, then tap “Confirm” to verify your visit.`]; s.note = "remindOk";
  }catch(err){
    s.note = err && err.message==="denied" ? "pushDenied" : "pushErr";
  }
  render(true);
});
Object.assign(NOTES, {
  pushDenied: ["Notifications are off", "Your browser is blocking notifications from Cyprus Nights. To get reminders, allow notifications for this site in your browser or phone settings, then try again."],
  pushErr: ["Couldn’t turn on notifications", "Something went wrong setting up notifications. Please try again."]
});
const countdown = v => { const r = Math.max(0, Math.ceil((VISIT_WAIT - (Date.now()-v.start))/1000)); return pad(Math.floor(r/60)) + ":" + pad(r%60); };
function ciCard(k){
  const ov = s.acct && openVisit(k), rv = s.acct ? reviewable(k) : [], tv = s.acct && s.track && s.track.bar===k && s.track.conf ? s.visits.find(v=>v.id===s.track.visit) : null;
  let body;
  // Leaving before the stay is confirmed: checking out ends the check-in (no verified visit, no points) (migration 189)
  const coBtn = `<p class="muted" style="margin-top:10px">Leaving before then? Check out so it doesn’t count.</p><button data-ci="checkout">🚪 Check out</button>`;
  // No map pin yet: there's nothing to measure "you're here" against, so say so instead of "you're too far away"
  if(bars[k].noPin && !ov && !tv) body = `<p class="muted">You can’t check in here yet, because we don’t know this place’s exact spot on the map.</p>`;
  else if(!s.acct) body = `<button class="cta" data-ci="start">Sign in to check in</button><p class="muted">Check in when you arrive to verify you’re here, then confirm you stayed 15 minutes later. That verifies your visit, so you can review it.</p>`;
  else if(s.ciShow && s.ciShow.k===k) body = ciShowHtml(k);
  else if(s.ciChoice===k && !ov) body = ciChoiceHtml(k);
  else if(ov && ov.auto && s.track && s.track.visit===ov.id) body = `<button disabled>Checking automatically</button><p class="muted">Checked in at ${hm(ov.start)}. We’ll confirm your stay at about ${hm(ov.start + VISIT_WAIT)} without you needing to tap anything. Keep your phone with you.</p><button data-ci="manual">Confirm by hand instead</button>${coBtn}`;
  else if(tv) body = `<p>✅ Your stay is verified. We’re checking until you leave, even if you stay past closing time, then we’ll stop by ourselves (after 12 hours at most). Leaving early? Check out and your stay ends now.</p><button data-ci="checkout">🚪 Check out</button>`;
  else if(ov && Date.now()-ov.start < VISIT_WAIT) body = `<button disabled>Confirm in <span id="ci-count">${countdown(ov)}</span></button><p class="muted">Checked in at ${hm(ov.start)}. In 15 minutes, tap “Confirm” and we’ll check your location again to confirm you stayed. That verifies your visit.</p>${remindHtml(ov)}${coBtn}`;
  else if(ov) body = `<button class="cta" data-ci="confirm">Confirm</button><p class="muted">Checked in at ${hm(ov.start)}. Tap “Confirm” and we’ll check your location again to confirm you stayed, which verifies your visit. You can confirm until ${hm(ov.start + VISIT_LIMIT)}.</p>${coBtn}`;
  else body = `<button class="cta" data-ci="start">Check in</button><p class="muted">Tap “Check in” to verify you’re here. Your location is only used for this check, and isn’t stored.</p>`;
  const rev = rv.length ? `<button data-rev="open" style="margin-top:8px">Write a review</button><p class="muted">You have ${rv.length===1 ? "a verified visit" : rv.length + " verified visits"} here you can review. ${rv.length===1 ? `You can review it until ${dayTxt(rv[0].exp)}.` : "Each can be reviewed for 7 days."}</p>` : "";
  return `<div class="card${s.ciHi===k ? " ci-hi" : ""}" id="cicard"><h3>${tv ? "Checking your stay" : ov ? "Confirm you stayed" : "Are you here?"}</h3>${body}${rev}</div>`;
}
/* ===== Automatic stay tracking (phone app only, migration 094). After a Check in, the app confirms the stay at 15 minutes,
   then checks every 5 minutes, and whenever the phone moves away, until the person leaves (stays past closing time count too, owner 21 Dec 2026; 12-hour limit, migration 205). ===== */
const BGL = IN_APP && window.Capacitor.Plugins ? window.Capacitor.Plugins.BackgroundGeolocation : null;
const CAN_TRACK = !!BGL;
const TRACK_EVERY = 5*60000;  // a "still here" check every 5 minutes, so stays are recorded to the nearest 5 minutes (owner, 19 Dec 2026). The server still ends a visit after 50 minutes without one, in case Android holds the app back.
let trackWatch = null, trackTimer = null, trackLoc = null, trackBusy = false, trackFarSince = 0;
const saveTrack = () => { try{ if(s.track) localStorage.setItem("cn-track", JSON.stringify(s.track)); else localStorage.removeItem("cn-track"); }catch(err){} };
// Calls the database through the phone's own connection, which keeps working when the app is in the background
async function nativeRpc(fn, args){
  let {data:{session}} = await sb.auth.getSession();
  if(!session || session.expires_at*1000 < Date.now() + 120000){ const r = await sb.auth.refreshSession(); session = r.data && r.data.session; }
  if(!session) throw new Error("sign_in_required");
  const H = window.Capacitor.Plugins.CapacitorHttp;
  const res = await H.post({url:SB_URL + "/rest/v1/rpc/" + fn, headers:{apikey:SB_KEY, Authorization:"Bearer " + session.access_token, "Content-Type":"application/json"}, data:args});
  if(res.status >= 300){ const d = typeof res.data==="string" ? (()=>{ try{ return JSON.parse(res.data); }catch(e){ return {message:res.data}; } })() : res.data; throw new Error((d && (d.message || d.hint)) || ("http " + res.status)); }
  return typeof res.data==="string" ? (()=>{ try{ return JSON.parse(res.data); }catch(e){ return res.data; } })() : res.data;
}
// Admin test diary: what the tracker did, kept on this phone only (last 150 lines)
const tlog = msg => { try{ const L = JSON.parse(localStorage.getItem("cn-tlog") || "[]"); L.push([Date.now(), msg]); localStorage.setItem("cn-tlog", JSON.stringify(L.slice(-150))); }catch(err){} };
let tlogLastLoc = 0;
const durTxt = m => { m = Math.round(m); const h = Math.floor(m/60), r = m%60; return h ? `${h} h${r ? " " + r + " min" : ""}` : `${r} min`; };
async function trackRun(){
  const t = s.track; if(!t || !BGL) return;
  if(s.night){ nightWatchMode(true); if(!trackTimer) trackTimer = setInterval(trackTick, 60000); return; } // Track my night's watcher feeds this stay too (13_night.js)
  if(trackWatch===null){
    tlog("Started watching location (" + ((bars[t.bar] || {}).name || t.bar) + ")");
    try{
      trackWatch = await BGL.addWatcher({backgroundTitle:"Checking your visit to " + plain((bars[t.bar] || {}).name || "the bar"),
        backgroundMessage:"Stops by itself when you leave. Tap to open Cyprus Nights.", requestPermissions:true, stale:false, distanceFilter:0}, // 0, not 20: with 20 a phone sitting still at the table sent nothing, so checks came 30-40 min apart and the server ended a 4-hour stay as "lost" after 3 h (owner, 21 Dec 2026). trackTick still only calls the server every 5 minutes.
        (loc, err)=>{
          if(err){ tlog("Location error: " + (err.code || "") + " " + (err.message || "")); if(err.code==="NOT_AUTHORIZED") trackStop("denied"); else console.error("tracking", err); return; }
          trackLoc = {lat:loc.latitude, lng:loc.longitude, acc:loc.accuracy || 0, at:Date.now(), mock:loc.simulated===true};
          const bp = BPOS[t.bar];
          if(bp && Date.now() - tlogLastLoc > 5*60000){ tlogLastLoc = Date.now(); tlog(`Location: ${Math.round(distM(trackLoc.lat, trackLoc.lng, bp[1], bp[0]))} m from the bar (accuracy ${Math.round(trackLoc.acc)} m)`); }
          trackTick();
        });
    }catch(err){ tlog("Couldn't start watching: " + (err && err.message)); console.error("tracking failed to start", err); trackStop("failed"); return; }
  }
  if(!trackTimer) trackTimer = setInterval(trackTick, 60000);
}
async function trackTick(){
  const t = s.track; if(!t || !trackLoc || trackBusy) return;
  const now = Date.now(), b = BPOS[t.bar]; if(!b) return; // BPOS is [lng, lat], so latitude is b[1]
  const far = distM(trackLoc.lat, trackLoc.lng, b[1], b[0]) > STAY_M + Math.min(trackLoc.acc, 150);
  if(far && !trackFarSince) tlog(`Looks like you've moved away (${Math.round(distM(trackLoc.lat, trackLoc.lng, b[1], b[0]))} m). Checking again in 2 minutes`);
  if(!far && trackFarSince) tlog("Back near the bar");
  trackFarSince = far ? (trackFarSince || now) : 0;
  const args = {p_visit:t.visit, p_lat:trackLoc.lat, p_lng:trackLoc.lng, p_acc:trackLoc.acc, p_mock:!!trackLoc.mock, p_device:DEVICE};
  trackBusy = true;
  try{
    if(!t.conf){
      if(now - t.start < VISIT_WAIT + 20000) return;
      try{
        const exp = await nativeRpc("confirm_visit", args);
        t.conf = now; t.ping = now; saveTrack(); tlog("✅ Stay verified automatically (15 minutes)");
        const v = s.visits.find(x=>x.id===t.visit); if(v){ v.conf = now; v.exp = Date.parse(exp); }
        NOTES.visitOk = ["Thank you for taking part!", `Your stay at ${bars[t.bar].name} is verified. We’ll keep checking until you leave, even past closing time, then stop by ourselves, and your review will show how long you stayed. You can review this visit for the next 7 days.`];
        s.note = "visitOk"; Promise.all([loadPassport(), loadMission(), loadVNotes(), loadCollection()]).then(()=>render(true)); render(true);
      }catch(err){
        tlog("Verify at 15 minutes failed: " + err.message);
        if(/not_here/.test(err.message)){ NOTES.trackGone = ["You’d left before 15 minutes", "We couldn’t verify this stay because you weren’t at the bar 15 minutes after checking in."]; trackStop("gone", "trackGone"); }
        else if(/too_late|unknown_visit|checkins_blocked/.test(err.message)) trackStop("gone");
        else console.error("confirm failed", err);
      }
      return;
    }
    // After the stay is confirmed: a check every 5 minutes, when the phone has been away for 2 minutes, or at closing time
    if(now - t.ping >= TRACK_EVERY || (trackFarSince && now - trackFarSince >= 120000) || (t.close && now >= t.close)){
      const r = await nativeRpc("visit_ping", args);
      t.ping = now; saveTrack(); tlog("Check: " + ((r && r.status) || "?") + (r && r.minutes ? ` (${durTxt(r.minutes)} so far)` : ""));
      if(r && r.status!=="here" && r.status!=="poor_accuracy"){
        const v = s.visits.find(x=>x.id===t.visit); if(v){ v.auto = true; v.left = now; }
        NOTES.trackDone = ["Your stay is recorded", `You stayed at ${bars[t.bar].name} for ${durTxt(r.minutes || 0)}. We’ve stopped checking your location.`];
        trackStop("done", "trackDone");
      }
    }
  }catch(err){ tlog("Check failed: " + (err && err.message)); console.error("tracking check failed", err); }
  finally{ trackBusy = false; }
}
async function trackStop(why, note){
  tlog("Stopped checking (" + why + ")");
  if(trackWatch!==null){ try{ await BGL.removeWatcher({id:trackWatch}); }catch(err){} }
  trackWatch = null; if(trackTimer){ clearInterval(trackTimer); trackTimer = null; }
  trackLoc = null; trackFarSince = 0; s.track = null; saveTrack();
  if(s.night) nightWatchMode(false); // back to fewer location updates while only the night is tracked
  if(why==="denied"){ NOTES.trackDenied = ["Location is off for Cyprus Nights", "Automatic checking needs location permission. You can still confirm your stay by hand: tap Confirm 15 minutes after checking in."]; note = "trackDenied"; }
  if(note) s.note = note;
  render(true);
}
async function trackBegin(v, k){
  if(!CAN_TRACK) return false;
  try{
    const LN = window.Capacitor.Plugins.LocalNotifications; if(LN) await LN.requestPermissions(); // Android 13+ needs it to show the "checking your visit" notification
  }catch(err){}
  const {data, error} = await sb.rpc("set_visit_auto", {p_visit:v.id, p_on:true});
  if(error){ tlog("Couldn't switch on automatic checking: " + error.message); return false; }
  tlog("Checked in, automatic checking chosen");
  v.auto = true; v.close = data && data.close_at ? Date.parse(data.close_at) : v.start + 6*3600000;
  s.track = {visit:v.id, bar:k, start:v.start, conf:0, ping:0, close:v.close}; saveTrack();
  trackRun(); return true;
}
// Pick up where we left off if the app was closed while checking
async function trackResume(){
  if(!CAN_TRACK || !s.acct) return;
  let t = null; try{ t = JSON.parse(localStorage.getItem("cn-track") || "null"); }catch(err){}
  if(!t) return;
  const v = s.visits.find(x=>x.id===t.visit);
  if(!v || v.left || (!v.conf && Date.now() - v.start > VISIT_LIMIT)){ s.track = null; saveTrack(); return; }
  if(v.conf && !t.conf){ t.conf = v.conf; t.ping = Date.now(); }
  tlog("App reopened, carrying on checking"); s.track = t; trackRun();
}
function tlogCard(){
  if(!CAN_TRACK || !(s.acct && s.acct.admin)) return "";
  let L = []; try{ L = JSON.parse(localStorage.getItem("cn-tlog") || "[]"); }catch(err){}
  const hm = ms => new Date(ms).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit", second:"2-digit"});
  return `<details class="cxbox" id="tlog"><summary><b>🛠 What the app did</b> <span class="muted">(admin test diary, this phone only)</span></summary>
    ${L.length ? `<ol class="tlog">${L.slice().reverse().map(([at,m])=>`<li><span class="muted">${new Date(at).toLocaleDateString("en-GB",{day:"numeric",month:"short"})} ${hm(at)}</span> ${esc(m)}</li>`).join("")}</ol>` : `<p class="muted">Nothing yet. Check in with “Check automatically” and the steps appear here.</p>`}
    <button data-tlog="refresh">Refresh</button> <button data-tlog="clear">Clear the diary</button></details>`;
}
// A show is on here tonight: a check-in by hand counts for the show only if it happens while the show is on (listed start + 2h)
const showsTonight = k => events.filter(e=>e.bar===k && e.date===nightOf() && !e.cancelled && actsOf(e).length);
// When a show starts (same rule as the database's _show_start): times before 6am belong to the night of the listed date.
function showStartAt(e){
  const t = e.time || ""; let h, mi, m = /(\d{1,2})(?::(\d{2}))?\s*(?:[–-]\s*\d{1,2}(?::\d{2})?\s*)?(am|pm)/i.exec(t);
  if(m){ h = +m[1]; mi = +(m[2]||0); if(h<1 || h>12 || mi>59) return null; if(m[3].toLowerCase()==="pm" && h<12) h += 12; if(m[3].toLowerCase()==="am" && h===12) h = 0; }
  else { m = /(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/.exec(t); if(!m) return null; h = +m[1]; mi = +m[2]; }
  const d = new Date(e.date + "T00:00:00"); if(h<6) d.setDate(d.getDate()+1); d.setHours(h, mi, 0, 0); return d;
}
const SHOW_LEN = 2*3600e3; // a show is counted as lasting 2 hours from its listed start
const showHM = d => d.toLocaleTimeString("en-GB", {hour:"numeric", minute:"2-digit"});
// Shows tonight that a check-in by hand right now would miss because they haven't started yet.
// Empty when a show is on now (checking in now counts), has no start time, or is over.
function showsNotStarted(k){
  const ev = showsTonight(k), now = Date.now();
  if(ev.some(e=>{ const st = showStartAt(e); return !st || (now >= +st && now < +st + SHOW_LEN); })) return [];
  return ev.filter(e=>{ const st = showStartAt(e); return st && now < +st; });
}
function ciShowHtml(k){
  const ev = showsNotStarted(k), names = [...new Set(ev.flatMap(actsOf))].map(a=>(acts.find(x=>x.id===a) || {}).name).filter(Boolean);
  const st = ev.length ? showStartAt(ev[0]) : null, until = st ? showHM(new Date(+st + SHOW_LEN)) : "";
  return `<div class="cxbox" id="cishow" role="alert"><h3>🎤 There’s a show here tonight</h3>
  <p>${esc(names.join(" and ") || "An act")} ${names.length > 1 ? "are" : "is"} on at ${esc(plain(bars[k].name))}${st ? ` from ${esc(showHM(st))}` : ""}.</p>
  <p>If you check in by hand now, before the show starts, your visit <b>won’t count for the show</b>: no review of the show and no stay for the act. Check in by hand while the show is on${st ? ` (${esc(showHM(st))} to ${esc(until)})` : ""} and it counts. Your visit to the bar counts either way.</p>
  ${CAN_TRACK ? `<button class="cta" data-ci="start" data-mode="auto">📍 Check automatically instead</button><p class="muted">The app keeps checking you’re here, so your stay counts for the show if you’re still here when it’s on.</p>` : ""}
  <button data-ci="cishowwait">⏰ Wait until the show starts</button>
  <button data-ci="start" data-mode="manual" data-sure="1">✋ Check in now anyway</button></div>`;
}
const ciChoiceHtml = k => `<div class="cxbox" id="cichoice"><h3>How should we confirm your stay?</h3>
  <button class="cta" data-ci="start" data-mode="auto">📍 Check automatically</button>
  <p class="muted">The app checks you’re still here, so you don’t need to come back and tap. It confirms your stay after 15 minutes, then checks every 5 minutes until you leave, even if you stay after closing time, and then stops by itself (after 12 hours at most). Your review will show how long you stayed. While it’s checking, your phone shows a notification. Your phone will ask to let Cyprus Nights use your location and show notifications.</p>
  <button data-ci="start" data-mode="manual">✋ I’ll confirm by hand</button>
  <p class="muted">Tap Confirm 15 minutes after checking in. Your review will say you stayed at least 15 minutes.</p>
  <button data-ci="cancel">Not now</button></div>`;

/* ----- "Check in" straight from the map (owner, 21 Dec 2026) -----
   One tap finds where you are and asks "Check in at <the nearest place>?". Confirm and it's done; other places
   close enough to check in at are listed below, so a wrong guess is one tap to fix. Guests see the button too
   (a reason to sign in) and get a "sign in free" prompt. The rule for "close enough" is the server's own
   (start_visit: within 40 m of the pin, plus the phone's accuracy up to another 40 m), so anything offered can be checked into.
   On the app it checks automatically (better data, nothing to remember); on the web it's by hand, as on the bar page. */
const CI_BASE = 40, CI_ACC = 40, CI_ACC_MAX = 100;
const curVisit = () => s.visits.find(v=>!v.left && ((s.track && s.track.visit===v.id) || (!v.conf && Date.now()-v.start < VISIT_LIMIT)));
function mapCiBtn(){
  const v = s.acct && curVisit(), b = v && bars[v.bar];
  if(b) return `<button class="mbtn txt" data-mci="open" data-k="${esc(v.bar)}"><span aria-hidden="true">✅</span> Checked in: ${esc(plain(b.name)).slice(0, 22)}</button>`;
  return `<button class="mbtn txt cta" data-mci="start"><span aria-hidden="true">✅</span> Check in</button>`;
}
function mciNear(p){
  const lat = p.coords.latitude, lng = p.coords.longitude, acc = p.coords.accuracy || 0, reach = CI_BASE + Math.min(Math.max(acc, 0), CI_ACC);
  const all = Object.keys(bars).filter(k=>BPOS[k] && !bars[k].removed).map(k=>({k, m:distM(lat, lng, BPOS[k][1], BPOS[k][0])})).sort((a,b)=>a.m-b.m);
  return {ok:all.filter(x=>x.m <= reach).slice(0, 6), near:all.slice(0, 3), acc};
}
function mciHtml(){
  const m = s.mci, close = `<button data-mci="close">Not now</button>`;
  let body;
  if(m.step==="guest") body = `<h3 id="mci-h">Check in for free</h3><p>Sign in to check in where you are. It’s free, and checking in earns you points and achievements and lets you review the places you’ve been.</p>
    <button class="cta" data-mci="login">Sign in free</button>${close}`;
  else if(m.step==="finding") body = `<h3 id="mci-h">Finding where you are…</h3><p class="muted">This takes a few seconds. Your location is only used to find the place you’re at.</p>${close}`;
  else if(m.step==="poor") body = `<h3 id="mci-h">We can’t tell exactly where you are</h3><p>Your phone’s location is only accurate to about ${Math.round(m.acc)} metres, which isn’t close enough to check in. Try again outside or near a window, or turn on precise location.</p><button class="cta" data-mci="start">Try again</button>${close}`;
  else if(m.step==="none") body = `<h3 id="mci-h">No place close enough</h3><p>You need to be at the place itself to check in.${m.near.length ? ` The nearest we know of:` : ""}</p>
    ${m.near.map(x=>`<button data-mci="bar" data-k="${esc(x.k)}">${esc(plain(bars[x.k].name))} <span class="muted">· ${x.m < 1000 ? Math.round(x.m) + " m" : (x.m/1000).toFixed(1) + " km"} away</span></button>`).join("")}
    <p class="muted">At a place that isn’t on the map? <button class="lnk" data-add data-mci="suggest">Suggest it</button></p><button data-mci="start">Try again</button>${close}`;
  else {
    const [top, ...rest] = m.ok, k = top.k, b = bars[k], show = !CAN_TRACK && showsNotStarted(k).length;
    body = `<h3 id="mci-h">Check in at ${esc(plain(b.name))}?</h3>${show ? `<p class="muted">🎤 There’s a show here later. Checking in by hand now counts for the bar but not for the show; you can check in again on the bar page once it starts.</p>` : ""}
    <button class="cta" data-mci="go" data-k="${esc(k)}"${m.busy ? " disabled" : ""}>${m.busy ? "Checking you in…" : "✅ Confirm"}</button>
    ${rest.length ? `<p class="muted" style="margin-bottom:0">Not there? You could be at:</p>${rest.map(x=>`<button data-mci="go" data-k="${esc(x.k)}"${m.busy ? " disabled" : ""}>${esc(plain(bars[x.k].name))} <span class="muted">· ${Math.round(x.m)} m</span></button>`).join("")}` : ""}
    ${close}`;
  }
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mci-h"><div class="card" style="gap:8px;max-height:88vh;overflow:auto">${body}</div></div>`;
}
async function mciGo(k){
  const m = s.mci; if(!m || m.busy) return; m.busy = true; render(true);
  const p = m.fix, pos = {p_lat:p.coords.latitude, p_lng:p.coords.longitude, p_acc:p.coords.accuracy || 0, p_mock:!!p.mock, p_device:DEVICE};
  const {data, error} = await sb.rpc("start_visit", {p_venue:k, ...pos});
  s.mci = null;
  if(error){ s.note = /not_here/.test(error.message) ? "locFar" : /too_many/.test(error.message) ? "visitMany" : /poor_accuracy/.test(error.message) ? "locPoor" : /beta_code_required/.test(error.message) ? "betaNeed" : /checkins_blocked/.test(error.message) ? "visitBlocked" : "visitErr"; render(true); return; }
  const row = (data || [])[0]; if(row && !s.visits.some(v=>v.id===row.id)) s.visits.unshift({id:row.id, bar:k, start:Date.parse(row.started_at), conf:0, exp:0, venueDone:false, actsDone:[]});
  s.note = "checkin";
  const v = row && s.visits.find(x=>x.id===row.id);
  if(v && CAN_TRACK && await trackBegin(v, k)){ NOTES.trackOn = ["Checked in", `You’re checked in at ${bars[k].name}. We’ll confirm your stay automatically at about ${hm(v.start + VISIT_WAIT)}. You don’t need to do anything else.`]; s.note = "trackOn"; }
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = k; s.ptab = null; render(false);
}
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-mci]"); if(!t) return;
  const a = t.dataset.mci;
  if(a==="close"){ s.mci = null; render(true); return; }
  if(a==="login"){ s.mci = null; goLogin(); return; }
  if(a==="suggest"){ s.mci = null; return; } // the "Suggest a place" page opens through data-add
  if(a==="open" || a==="bar"){ s.mci = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = t.dataset.k; s.ptab = null; render(false); return; }
  if(a==="go"){ mciGo(t.dataset.k); return; }
  if(a==="start"){
    if(!s.acct){ s.mci = {step:"guest"}; render(true); return; }
    if(!navigator.geolocation && !BGL){ s.note = "locDenied"; render(true); return; }
    s.mci = {step:"finding"}; render(true);
    getFix(p=>{
      if(!s.mci) return;
      const r = mciNear(p);
      s.mci = r.acc > CI_ACC_MAX ? {step:"poor", acc:r.acc} : r.ok.length ? {step:"pick", ok:r.ok, fix:p} : {step:"none", near:r.near};
      render(true);
    }, err=>{ s.mci = null; s.note = err && err.code===1 ? "locDenied" : "locFail"; render(true); });
  }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.mci){ s.mci = null; render(true); } });

const STAY_M = 200; // the "still here" distance from the venue's pin, in metres, plus the phone's own accuracy up to 150 m: the same rule as the database's _near_venue
const distM = (la1, lo1, la2, lo2) => { const R = 6371000, r = Math.PI/180, a = Math.sin((la2-la1)*r/2)**2 + Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2; return 2*R*Math.asin(Math.sqrt(a)); };
const TESTNOTE = `<p class="card" role="note" style="border:2px dashed var(--accent);flex-direction:row;gap:8px"><span aria-hidden="true">🧪</span><span><b>Test profile.</b> This isn’t a real business. The Cyprus Nights team uses it to try out the app, so its shows, deals and reviews are test data. Its owner gets every notification and confirmation step, even for things they did themselves.</span></p>`;
function barView(k){
  if(inDash("bar", k)) return dashView("venue", k);
  barExtras(k);
  const b = bars[k], all = agg(vRev(k)), tab = s.ptab==="reviews" ? "reviews" : "schedule";
  return `<button class="back" data-back>← Back</button>${admRemoveCard("venue", k)}${manageCard("venue", k)}${missionBanner(k)}${b.test ? TESTNOTE : ""}${bannerTop(b.banner, b.name)}${closureNotice(k)}
  <div style="display:flex;gap:14px;align-items:center">${thumbBtn(b.name,88)}<div><h1 style="font-size:26px">${bizNm("venue", k, b.name)}</h1>${bizTag("venue", k)}${kindWord(k)!=="bar" ? `<p class="muted" style="margin:2px 0">${isHotelBar(k) ? "🏨 Hotel bar" : isWinery(k) ? "🍇 Winery" : KINDS[kindOf(k)].one}</p>` : ""}${b.noPin ? `<p class="muted" style="margin:2px 0">📍 Not on the map yet. We know shows happen here but haven’t pinned the exact spot.</p>` : ""}<p>${BPOS[k] ? `<button class="lnk muted" data-dirask="${esc(k)}" aria-label="${esc(b.area)}: get directions"><span aria-hidden="true">📍</span> ${b.area}</button>` : `<span class="muted">${b.area}</span>`}</p><p><span class="tag" style="font-size:20px">${all ? all.avg.toFixed(1) : "–"}</span> ${all ? `<button class="lnk muted" data-allrev="venue|${esc(k)}">from ${all.n}${all.n===1 ? " review" : " reviews"} ›</button>` : `<span class="muted">no reviews yet</span>`}</p></div></div>
  ${profileActions("venue", k, b.name)}${tagsRow("venue", k)}
  ${bizLevelCard("venue", k)}
  ${dealsCard(k)}${perksCard(k)}
  ${bomBarCard(k)}
  ${ciCard(k)}${tlogCard()}${nudgeCard(k)}${challengeCard(k)}${regularsCard(k)}
  ${canManage("venue", k) ? "" : ownerCard(k)}
  ${getThereCard(k)}
  ${aboutCard(k)}
  ${linksCard(b.links)}
  ${recTaxisCard(k)}
  ${nearTaxiCard(k)}
  <div class="seg"><button data-ptab="schedule" class="${tab==="schedule"?"on":""}">Schedule</button><button data-ptab="reviews" class="${tab==="reviews"?"on":""}">Reviews</button></div>
  ${tab==="schedule" ? pcalHtml("b:"+k) + hoursCard(b) + barSched(k) + barSportsCard(k) : profileRatings(k)}
  <p class="muted">${b.claimedBy ? "This page is looked after by its owner." : `These details come from ${srcTxt(b.source)}. The owner hasn’t confirmed them yet.`}${events.some(e=>e.bar===k && e.owner) ? " Shows marked “posted by the owner” or “posted by the act” come from verified profiles." : ""}</p>${reportHtml("venue", k, b.name)}${disputeHtml("venue", k)}${admMergeCard("venue", k)}`;
}
function actView(id){
  if(inDash("act", id)) return dashView("act", id);
  const a = acts.find(x=>x.id===id), b = bars[a.bar], tab = s.atab==="reviews" ? "reviews" : "schedule", g = agg(aRev(id));
  return `<button class="back" data-back>← Back</button>${admRemoveCard("act", id)}${manageCard("act", id)}${a.test ? TESTNOTE : ""}${bannerTop(a.banner, a.name)}
  <div style="display:flex;gap:14px;align-items:center">${thumbBtn(a.name,88)}<div><h1 style="font-size:26px">${bizNm("act", id, a.name)}</h1>${bizTag("act", id)}<p>${a.act}</p><p><span class="tag" style="font-size:20px">${g ? g.avg.toFixed(1) : "–"}</span> ${g ? `<button class="lnk muted" data-allrev="act|${esc(id)}">from ${g.n}${g.n===1 ? " review" : " reviews"} ›</button>` : `<span class="muted">no reviews yet</span>`}</p></div></div>
  ${profileActions("act", id, a.name)}${ownsAct(id) ? "" : `<div class="chips">${revShowBtn([id], "Review a show you saw")}</div>`}${tagsRow("act", id)}
  ${bizLevelCard("act", id)}
  ${canManage("act", id) ? "" : actOwnerCard(id)}
  ${actBio(a)}
  ${linksCard(a.links)}
  ${b ? `<div class="card"><h3>Plays at</h3><button class="card${bgCls(b.banner)}" data-bar="${a.bar}" style="${bgCss(b.banner).slice(1)}"><h3>${b.name}</h3><p class="muted">${whenOf(a)}</p></button></div>` : ""}
  <div class="seg"><button data-atab="schedule" class="${tab==="schedule"?"on":""}">Schedule</button><button data-atab="reviews" class="${tab==="reviews"?"on":""}">Reviews</button></div>
  ${tab==="reviews" ? actRatingsCard(a.id) : pcalHtml("a:"+a.id) + actSched(a)}${reportHtml("act", id, a.name)}${disputeHtml("act", id)}${admMergeCard("act", id)}`;
}
function taxiOwnerCard(k, asList){
  const adm = isAdm() && s.town[k]!=="verified", st = adm ? "verified" : s.town[k];
  const badge = adm && claimedByOther("t",k) ? verifiedBadge("This taxi profile is claimed and verified by its owner") : "";
  if(st!=="verified" && claimedByOther("t",k)) return verifiedBadge("This taxi profile is claimed and verified by its owner");
  if(st!=="verified") return `<div class="card"><h3>Run this taxi firm?</h3><p class="muted">Verified owners can keep the phone number, opening hours, pictures and links up to date here.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-town="claim">🔑 I have a verification code</button>` : `<button data-town="claim">${s.acct ? "Claim this taxi profile" : "Sign in to claim this taxi profile"}</button>`}</div>`;
  const key = "t:"+k, o = otState(key); if(o.tab!=="stats") o.tab = "edit";
  const bodyOf = T => { if(T==="stats") return insightsHtml("taxi", k); if(!s.ed || s.ed.key!==key) startEdit(key,"taxi",k); return editForm(key,"taxi"); };
  if(asList) return {badge, adm, list:[["edit","Edit profile", ()=>bodyOf("edit")], ["stats","Your stats", ()=>bodyOf("stats")]]};
  const body = bodyOf(o.tab);
  return badge + toolsShell(key, "taxiowner", adm ? "Owner tools (admin)" : "Owner tools", "", [["edit","Edit profile"],["stats","Your stats"]], (adm ? `<p class="muted">You’re using these tools as an admin.</p>` : "") + body);
}
function taxiRecCard(k){
  const by = (TREC[k] || []).filter(v=>bars[v]), mine = Object.keys(s.owner || {}).filter(v=>s.owner[v]==="verified" && bars[v]);
  return `<div class="card"><h3>${by.length ? "👍 " + recTxt(k) : "Recommended by bars"}</h3>${by.length ? by.map(v=>`<button class="lnk" data-bar="${v}" style="display:block">${bars[v].name}<span class="muted" style="font-weight:400"> · ${bars[v].area}</span></button>`).join("") : `<p class="muted">No bars recommend this taxi firm yet.</p>`}
  <p class="muted">Taxis aren’t rated by the public. Instead, verified bar owners recommend the taxi firms they trust to get their customers home.</p>${mine.length ? mine.map(v=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1">${bars[v].name}</span>${recBtn(v, k)}</div>`).join("") : ""}</div>`;
}
function taxiView(k){
  const x = taxis[k]; if(!x) return `<button class="back" data-back>← Back</button><div class="card"><p>This taxi profile isn’t available.</p></div>`;
  if(inDash("taxi", k)) return dashView("taxi", k);
  const st = openState(k, nowIso(), nowMin());
  const near = BAR_KEYS.filter(b=>BPOS[b]).map(b=>[b, distM(BPOS[k][1],BPOS[k][0],BPOS[b][1],BPOS[b][0])]).filter(z=>z[1]<=800).sort((a,b)=>a[1]-b[1]).slice(0,6);
  return `<button class="back" data-back>← Back</button>${manageCard("taxi", k)}${bannerTop(x.banner, x.name)}${closureNotice(k)}
  <div style="display:flex;gap:14px;align-items:center">${thumbSpan(x.name,88)}<div><h1 style="font-size:26px">${x.name}</h1><p class="muted">${x.area}</p><p style="display:flex;gap:8px;align-items:center">${ltHtml(st)} ${st==="open" ? "Open now" : st==="closed" ? "Closed now" : "Opening hours not published"}</p></div></div>
  <div class="chips" style="margin:10px 0">${shareBtn("taxi", k)}</div>
  ${x.tel ? `<div class="card"><h3>Get a taxi</h3><a class="cta" href="tel:${x.tel}" data-tap="call">Call ${x.phone}</a><p class="muted">Phone number from the firm’s own website. Agree the fare before you set off.</p></div>` : ""}
  ${taxiRecCard(k)}
  ${canManage("taxi", k) ? "" : taxiOwnerCard(k)}
  ${x.bio ? `<div class="card"><h3>About</h3><p>${x.bio.replace(/\n/g,"<br>")}</p></div>` : ""}
  <div class="card"><h3>Opening hours</h3>${x.hours ? x.hours.map(l=>`<p>${l}</p>`).join("") : `<p class="muted">Not published. Phone to check they’re working.</p>`}${x.hoursNote ? `<p class="muted">${x.hoursNote}</p>` : ""}</div>
  ${linksCard(x.links)}
  ${near.length ? `<div class="card"><h3>Places within a short walk</h3>${near.map(([b,m])=>`<button class="lnk" data-bar="${b}" style="display:block">${bars[b].name}<span class="muted" style="font-weight:400"> · ${mTxt(m)}, ${walkTxt(m)}</span></button>`).join("")}</div>` : ""}
  <p class="muted">${x.claimedBy ? "This page is looked after by its owner." : `These details come from ${srcTxt(x.source)}.`} The position on the map is approximate, so don’t use it for navigation.</p>${reportHtml("taxi", k, x.name)}${disputeHtml("taxi", k)}`;
}
/* ===== Collapsible sections (native details/summary, open state kept between re-renders) ===== */
s.fold = {};
const foldCard = (key, title, openByDefault, body) => { const o = key in s.fold ? s.fold[key] : openByDefault;
  return `<details class="card fold" data-fold="${esc(key)}" ${o ? "open" : ""}><summary><h3>${title}</h3><span class="chev" aria-hidden="true">▾</span></summary>${body}</details>`; };
app.addEventListener("toggle", e=>{ const d = e.target; if(d && d.dataset && "fold" in d.dataset && d.isConnected) s.fold[d.dataset.fold] = d.open; }, true);
// A plain collapsible block (not a card) whose open state is kept between re-renders
const foldBox = (key, openByDefault, summary, body, cls) => { const o = key in s.fold ? s.fold[key] : openByDefault;
  return `<details class="foldbox ${cls || ""}" data-fold="${esc(key)}" ${o ? "open" : ""}><summary>${summary}<span class="chev" aria-hidden="true">▾</span></summary>${body}</details>`; };
const ACH_G_ICON = {"Big nights": "🎉", "Your month": "📅", "Seasonal (once a year)": "🎄", "Leaderboard": "🏅", "Hidden": "❔", "Getting out": "🚶", "Different bars": "🍻", "Explorer": "🧭", "Weekend streak": "🔥", "Shows": "🎤", "Reviews": "✍️", "Staying a while": "⏳", "Friends": "👥", "Bar of the Month and Year wins": "👑", "Check-ins": "📍", "Leaderboard titles": "🏅", "Live crowds": "🎶", "Regulars": "⭐", "Reviews and fans": "💬", "Shows hosted": "🎪", "Shows played": "🎸", "Superfans": "💖", "Verified visits": "✅", "Bar of the Month and Year": "👑", "Busy nights (check-ins)": "🌃", "Busy show nights": "🎆", "Buzz this month": "📣", "Check-ins in a month": "📍", "Crowds at one show": "🙌", "Fans this month": "💖", "Gigs this month": "🎸", "Leaderboards": "🏅", "Nights people stayed": "⏳", "Regulars in a month": "⭐", "Verified visits in a month": "✅", "What’s on this month": "🗓️"};
// Achievements as collapsible sections and categories, with how many are unlocked in each
function achSections(groups, tile, isOn, keyPre, subs){
  return [["month","🔁 Repeatable", subs.month],["life","🏛️ Lifetime", subs.life]].map(([per, h, sub])=>{
    const gs = groups.filter(g=>g[0]===per), all = gs.flatMap(g=>g[2]), won = all.filter(x=>isOn(x[0])).length;
    return foldBox(keyPre + "-" + per, true, `<h3 class="ach-sec">${h} <span class="muted ach-cnt">${won} of ${all.length}</span></h3>`, `<p class="muted">${sub}</p>`
      + gs.map(([, g, list])=>foldBox(keyPre + "-" + per + "-" + g, false, `<h4 class="ach-g"><span aria-hidden="true">${ACH_G_ICON[g] || "🏆"}</span> ${g} <span class="muted ach-cnt">${list.filter(x=>isOn(x[0])).length} of ${list.length}</span></h4>`, `<ul class="ach-grid">${list.map(tile).join("")}</ul>`, "ach-cat")).join(""), "ach-per");
  }).join("");
}
// Also note it on click (the toggle event comes later, and the page may have been redrawn by then)
app.addEventListener("click", e=>{ const sm = e.target.closest("details.fold > summary"); if(sm){ const d = sm.parentElement; s.fold[d.dataset.fold] = !d.open; } }, true);

/* ===== Disputing a claim: a discreet link at the bottom of claimed profiles ===== */
s.dsp = null; // {key, reason, err, busy, done}
function disputeHtml(kind, id){
  const by = kind==="venue" ? bars[id] && bars[id].claimedBy : kind==="taxi" ? taxis[id] && taxis[id].claimedBy : ACT_CLAIMED[id]; if(!by) return "";
  const key = kind + ":" + id, d = s.dsp && s.dsp.key===key ? s.dsp : null, mine = s.acct && by===s.acct.id;
  const what = kind==="venue" ? "This business has been claimed by its verified owner." : kind==="taxi" ? "This taxi profile has been claimed by its verified owner." : "This act profile has been claimed by the verified act.";
  let more = "";
  if(d && d.done) more = `<p role="status">Thanks. Your dispute has been sent and is waiting for an admin to look at it. You’ll get a notification when it’s been reviewed.</p>`;
  else if(d) more = `<label class="fl" for="dsp-reason">Why do you think this claim is wrong?</label><textarea id="dsp-reason" data-dspf rows="4" maxlength="1000" placeholder="For example: I own this bar and didn’t claim it">${esc(d.reason)}</textarea>
    <p class="muted">An admin will review it. Your name and email are shown to the admin, not to the account that claimed it.</p>${d.err ? `<p role="alert" style="color:var(--accent)">${d.err}</p>` : ""}
    <div class="chips"><button class="cta" data-dsp="send" ${d.busy ? "disabled" : ""}>${d.busy ? "Sending…" : "Send dispute"}</button><button data-dsp="cancel">Cancel</button></div>`;
  return `<div class="dispute" style="margin-top:24px;border-top:1px solid var(--line);padding-top:12px"><p class="muted" style="font-size:13px">${what}${mine || d ? "" : ` <button class="lnk" data-dsp="open" data-kind="${kind}" data-id="${id}" style="font-size:13px;min-height:44px">Dispute this claim</button>`}</p>${more}</div>`;
}
const DSPERR = {already_sent:"You’ve already disputed this claim. It’s waiting for an admin.", too_many:"You’ve sent several disputes today. Please try again tomorrow.", not_claimed:"This profile isn’t claimed any more.", own_profile:"You can’t dispute your own claim.", bad_reason:"Please say why you think the claim is wrong."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-dsp]"); if(!b) return;
  const v = b.dataset.dsp;
  if(v==="open"){ if(!s.acct){ goLogin(); return; } s.dsp = {key:b.dataset.kind + ":" + b.dataset.id, reason:"", err:"", busy:false, done:false}; render(true); const t = document.getElementById("dsp-reason"); if(t) t.focus(); return; }
  if(v==="cancel"){ s.dsp = null; render(true); return; }
  if(v==="send" && s.dsp && !s.dsp.busy){
    const d = s.dsp, [kind, id] = [d.key.slice(0, d.key.indexOf(":")), d.key.slice(d.key.indexOf(":")+1)];
    if(!d.reason.trim()){ d.err = DSPERR.bad_reason; render(true); return; }
    d.busy = true; d.err = ""; render(true);
    const {error} = await rpc("dispute_claim", {p_kind:kind, p_target:id, p_reason:d.reason.trim()});
    d.busy = false;
    if(error) d.err = DSPERR[(error.message || "").trim()] || toolErr(error); else d.done = true;
    render(true);
  }
});
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "dspf" in t.dataset && s.dsp) s.dsp.reason = t.value; });

/* ===== Show profile pages (details, pictures and comments are saved in the database) ===== */
let _ek = 0;
const evKey = e => e._k || (e._k = "s" + (++_ek));
const showLink = e => `<button class="lnk" data-show="${evKey(e)}">${e.title}</button>`;
// A show's background: its own picture; else the acts' banner or profile picture; else the bar's banner or profile picture
const evPic = e => { if(e.pic) return e.pic; const as = actsOf(e).map(id=>acts.find(a=>a.id===id)).filter(Boolean), b = bars[e.bar] || {};
  return (as.find(a=>a.banner) || {}).banner || (as.find(a=>a.pic) || {}).pic || b.banner || b.pic || ""; };
const evCls = e => (evPic(e) ? " hasbg" : "") + (HL.has(e.id) ? " evhl" : "");
const evBg = e => evPic(e) ? ` style="background:linear-gradient(rgba(11,10,16,.62),rgba(11,10,16,.86)),url(${evPic(e)}) center/cover"` : "";
Object.assign(s, {sd:{as:"", text:"", desc:null}, cm:{}});
async function loadComments(id){
  if(!sb || !id) return;
  const {data, error} = await sb.from("show_comments").select("id,user_id,as_kind,as_id,author_name,body,created_at").eq("event_id", id).order("created_at");
  if(error) return false;
  s.cm[id] = data || [];
  if(s.view==="show") render(true);
}
function mayPost(e){
  const out = [];
  if(s.owner[e.bar]==="verified") out.push({v:"bar:"+e.bar, kind:"venue", id:e.bar, name:bars[e.bar].name, role:"Venue owner"});
  actsOf(e).forEach(id => { if(s.aown[id]==="verified"){ const a = acts.find(x=>x.id===id); if(a) out.push({v:"act:"+id, kind:"act", id, name:a.name, role:"Performer"}); } });
  return out;
}
const cmWhen = t => new Date(t).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
// "Review this show" on show and act pages: open the review form at the bar, on the stay that covered the show (dev note 8)
const revShowBtn = (ids, label) => ids.length ? `<button data-revshow="${ids.join(",")}">⭐ ${label}</button>` : "";
function revShowOpen(ids){
  if(!s.acct){ goLogin(); return; }
  if(!s.acct.username){ s.note = "needName"; render(true); return; }
  const now = Date.now(), fit = v => v.conf && ids.some(a=>visitActs(v).includes(a) && !v.actsDone.includes(a));
  const v = s.visits.find(x=>fit(x) && x.exp > now);
  if(v){
    const a = ids.find(a=>visitActs(v).includes(a) && !v.actsDone.includes(a));
    s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = v.bar; s.ptab = "schedule";
    s.rf = {k:v.bar, step:"ent", vid:v.id, r:{}, text:"", act:a, as:"name", err:""}; render(false); return;
  }
  const old = s.visits.some(fit), done = s.visits.some(x=>x.conf && ids.some(a=>x.actsDone.includes(a)));
  toolNote("Review this show", done && !old ? "You’ve already reviewed this act for the stays you had during their shows. Thank you!"
    : old ? "Your stay during this show was more than 7 days ago, so it can’t be reviewed any more. Reviews open for 7 days after a stay."
    : "To review a show, check in at the bar while the show is on and let the app confirm you stayed (automatic tracking in the app). A stay that doesn’t overlap the show’s time can’t review the act, so reviews always come from people who actually saw it.");
  render(true);
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-revshow]"); if(b) revShowOpen(b.dataset.revshow.split(",")); });
function showView(key){
  const e = events.find(x=>x._k===key), back = `<button class="back" data-back>← Back</button>`;
  if(!e) return back + `<div class="card"><h2>This show is no longer scheduled</h2><p class="muted">It may have been cancelled by the venue or the performer.</p></div>`;
  const b = bars[e.bar], who = actsOf(e), st = e.date<TODAY ? "Past show" : e.date===TODAY ? "Today" : "Upcoming";
  const can = mayPost(e), sd = s.sd, cms = s.cm[e.id];
  if(sd.desc===null) sd.desc = unesc(e.desc);
  if(!can.some(c=>c.v===sd.as)) sd.as = can[0] ? can[0].v : "";
  const banner = evPic(e) ? `<div class="banner" style="background:url(${evPic(e)}) center/cover" role="img" aria-label="Picture for ${esc(unesc(e.title))}"></div>` : ""; // no picture (and no bar logo): show nothing rather than a big empty box
  const notes = !cms && e.id ? late("cm:" + e.id, ()=>loadComments(e.id), "the comments") : cms && cms.length ? cms.map(n=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:4px"><span><b>${esc(n.author_name)}</b> <span class="tag">${n.as_kind==="venue" ? "Venue owner" : "Performer"}</span> <span class="muted">${cmWhen(n.created_at)}</span></span><span>${esc(n.body).replace(/\n/g,"<br>")}</span>${s.acct && n.user_id===s.acct.id ? `<button data-shw="del" data-v="${n.id}">Delete my comment</button>` : ""}</div>`).join("") : `<p class="muted">No comments yet.</p>`;
  const manage = can.length || isAdm() ? `<div class="card"><h3>Manage this show</h3>${!can.length ? ADMNOTE : ""}${e.date>=TODAY ? updSection(e) : ""}
    <label class="fl">Picture</label><div style="display:flex;gap:10px;flex-wrap:wrap"><input type="file" accept="image/*" data-shpic aria-label="Choose a picture for this show">${e.pic ? `<button data-shw="rmpic">Remove picture</button>` : ""}</div><p class="muted">The picture is saved straight away and shown publicly for this date. Without one, the performer’s banner or profile picture is used, or else the bar’s.</p>
    <label class="fl" for="sh-desc">About this show</label><textarea id="sh-desc" data-shd="desc" rows="4" maxlength="600" placeholder="What can people expect?">${esc(sd.desc)}</textarea><button class="cta" data-shw="savedesc" style="margin-top:8px" ${sd.busy ? "disabled" : ""}>Save</button>
    ${can.length ? `<label class="fl" for="sh-as">Post a comment as</label><select id="sh-as" data-shd="as">${can.map(c=>`<option value="${c.v}" ${sd.as===c.v?"selected":""}>${esc(c.name)} (${c.role})</option>`).join("")}</select>
    <textarea id="sh-text" data-shd="text" rows="3" maxlength="500" aria-label="Comment" placeholder="e.g. Doors at 8, requests welcome" style="margin-top:8px">${esc(sd.text)}</textarea>${sd.err ? `<p role="alert" style="color:var(--accent)">${sd.err}</p>` : ""}<button class="cta" data-shw="post" style="margin-top:8px" ${sd.busy ? "disabled" : ""}>Post comment</button>` : sd.err ? `<p role="alert" style="color:var(--accent)">${sd.err}</p>` : ""}</div>` : `<p class="muted">The venue owner and performers can add a picture, details and comments here once they’re verified.</p>`;
  return `${back}${banner}<p class="tag" style="margin-top:12px">${st}</p><h1 style="font-size:26px">${e.title}</h1>
  <div class="card"><h3>Details</h3><p><b>${fmt(e.date)}</b> · ${e.time}</p><p><button class="lnk" data-bar="${e.bar}">${b.name}</button><br><span class="muted">${b.area}</span></p>${who.length ? `<div class="chips">${who.map(a=>`<button data-act="${a}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>` : ""}${e.desc ? `<p style="margin-top:10px">${linkUrls(e.desc).replace(/\n/g,"<br>")}</p>${showSource(e, b, true) ? `<p class="muted" style="margin-top:8px">${showSource(e, b, true)}</p>` : ""}` : `<p class="muted" style="margin-top:10px">${showSource(e, b)}</p>`}${evPast(e) ? "" : contactBtns(e.bar, true)}${e.upd ? `<p role="note" style="margin-top:10px;padding:10px 12px;border:2px solid var(--accent);border-radius:12px"><span aria-hidden="true">📣</span> <b>Update:</b> ${e.upd}${e.updAt ? ` <span class="muted">(${cmWhen(e.updAt)})</span>` : ""}</p>` : ""}${e.date<TODAY ? `<p class="muted">How it went: ${howItWent(e)}</p>` : ""}<div class="chips" style="margin-top:10px">${goingBtn(e)}${myCalBtn(e)}${planShowBtn(e)}${e.date<=TODAY ? revShowBtn(who.filter(a=>!ownsAct(a)), "Review this show") : ""}${shareBtn("show", e._k)}${calBtn(e)}</div>${!evPast(e) ? `<p class="muted">“Going” reminds you an hour before it starts, and only the number going is shown, never who. “My calendar” saves it privately to the calendar on your account page. “Export” copies it to your phone’s own calendar.</p>` : ""}</div>
  <div class="card"><h3>Comments from the venue and performers</h3><p class="muted">Only the venue owner and performers can post here. Everyone can read.</p>${notes}</div>${manage}${adminShowBoxHtml(e)}${e.id ? reportHtml("show", e.id, e.title) : ""}`;
}
// Where a show's details came from. The web address is never shown: it sits behind a short "source" link.
const srcLink = u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">source</a>`;
// Web addresses inside (already escaped) text become short links: "Tickets: https://…" -> "Tickets", anything else -> "link".
const linkUrls = t => String(t || "").replace(/(Tickets:\s*)?(https?:\/\/[^\s<]+[^\s<.,;:!?)])/gi, (m, tk, u) =>
  `<a href="${u}" target="_blank" rel="noopener noreferrer">${tk ? "Tickets" : "link"}</a>`);
function showSource(e, b, brief){
  const s0 = e.src || "", url = e.srcUrl || (s0==="venue website" && /^https?:\/\//.test(b.site || "") ? b.site : "");
  const poss = /['’]s$/i.test(b.name) ? b.name : b.name + "’s";
  const from = s0==="venue website" ? `${poss} own website`
    : s0==="facebook page" ? `${poss} Facebook page`
    : s0==="owner" || s0==="bar_confirmed" ? `${b.name}, posted in the app by the bar`
    : s0==="act" || s0==="act_confirmed" ? `the act, posted in the app${s0==="act_confirmed" ? " and confirmed by the bar" : ""}`
    : s0==="admin" ? "the Cyprus Nights team"
    : s0 ? esc(s0) : "a public listing";
  const link = url ? ` (${srcLink(url)})` : "";
  if(brief) return url ? `Details from ${from}${link}.` : "";
  return `No description yet. These details come from ${from}${link}. Check with the venue before you go.`;
}
// Saves the show's description and picture; reloads the schedule so every list shows the change
async function saveShow(ev, desc, pic){
  const {error} = await rpc("save_show_details", {p_event:ev.id, p_descr:desc, p_pic_url:pic || null});
  if(error){ s.sd.err = toolErr(error); return false; }
  await reloadEvents(); return true;
}
app.addEventListener("click", async e=>{
  const t = e.target.closest("[data-show]");
  if(t){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "show"; s.id = t.dataset.show; s.sd = {as:"", text:"", desc:null, err:""}; const ev = events.find(x=>x._k===s.id); render(false); if(ev && s.cm[ev.id]) loadComments(ev.id); return; }
  const w = e.target.closest("[data-shw]"); if(!w || s.view!=="show") return;
  const ev = events.find(x=>x._k===s.id); if(!ev) return; const sd = s.sd, v = w.dataset.shw;
  if(sd.busy) return;
  sd.busy = true; sd.err = ""; render(true);
  if(v==="rmpic"){ if(await saveShow(ev, unesc(ev.desc), null)) toolNote("Saved", "The picture was removed."); }
  else if(v==="savedesc"){ if(await saveShow(ev, sd.desc.trim(), ev.pic)) toolNote("Saved", "The show details are live."); }
  else if(v==="post"){
    const text = sd.text.trim(), who = mayPost(ev).find(c=>c.v===sd.as);
    if(!who){ sd.busy = false; render(true); return; }
    if(!text) sd.err = "Please write a comment first.";
    else { const {error} = await rpc("post_show_comment", {p_event:ev.id, p_as_kind:who.kind, p_as_id:who.id, p_body:text}); if(error) sd.err = toolErr(error); else { sd.text = ""; await loadComments(ev.id); } }
  }
  else if(v==="del"){ const {error} = await sb.from("show_comments").delete().eq("id", w.dataset.v); if(error) sd.err = toolErr(error); await loadComments(ev.id); }
  sd.busy = false; render(true);
});
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "shd" in t.dataset && s.view==="show"){ s.sd[t.dataset.shd] = t.value; if(t.dataset.shd==="as") render(true); } });
app.addEventListener("change", e=>{
  const t = e.target; if(!t.dataset || !("shpic" in t.dataset) || !t.files || !t.files[0] || s.view!=="show") return;
  const key = s.id, rd = new FileReader();
  rd.onload = () => { const im = new Image(); im.onload = async () => {
    const c = document.createElement("canvas"), W = 720, H = 405, r = Math.max(W/im.width, H/im.height), w = W/r, h = H/r; c.width = W; c.height = H; c.getContext("2d").drawImage(im, (im.width-w)/2, (im.height-h)/2, w, h, 0, 0, W, H);
    const ev = events.find(x=>x._k===key); if(!ev) return;
    s.sd.busy = true; s.sd.err = ""; render(true);
    try{ const url = await uploadPic("show/" + ev.id, c.toDataURL("image/jpeg", .8)); if(await saveShow(ev, unesc(ev.desc), url)) toolNote("Saved", "The picture is now on the show page."); }
    catch(err){ console.error("upload failed", err); s.sd.err = picErr(err, "the picture", ""); }
    s.sd.busy = false; if(s.view==="show") render(true);
  }; im.src = rd.result; };
  rd.readAsDataURL(t.files[0]);
});

