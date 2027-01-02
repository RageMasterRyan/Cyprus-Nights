/* ===== First-time welcome: three short screens, ending at the starter quest ===== */
s.welcome = !localStorage.getItem("cn-welcomed") && !location.search ? {step:0, dists:[]} : null;
function welcomeHtml(){
  const w = s.welcome; if(!w) return "";
  const dots = `<p class="muted" style="margin:0" aria-hidden="true">${[0,1,2].map(i=>i===w.step ? "●" : "○").join(" ")}</p><p class="sr-only">Step ${w.step + 1} of 3</p>`;
  const body = w.step===0 ? `<h3 id="wel-h" tabindex="-1">Welcome to Cyprus Nights 🌙</h3><p>Bars, live music and what’s on tonight, all over Cyprus.</p>
      <ul class="wel-l"><li><span aria-hidden="true">🗺️</span> <b>Map</b>: see which bars are open and how they’re rated.</li><li><span aria-hidden="true">📋</span> <b>List</b>: bars, events and acts, with ratings only from people who were really there.</li><li><span aria-hidden="true">🏠</span> <b>Get home</b>: taxis open right now, whenever you need one.</li></ul>`
    : w.step===1 ? `<h3 id="wel-h" tabindex="-1">How check-ins work</h3>
      <ol class="wel-l"><li>At a bar, tap <b>Check in</b>.</li><li>15 minutes later, tap <b>Confirm</b>. That makes it a verified visit.${IN_APP ? " Or let the app check for you automatically." : ""}</li><li>Verified visits earn points, stamps and achievements, and let you review the bar within 7 days.</li></ol>
      <p class="muted">Your location is only used to check you’re at the bar. It’s never stored. Only people with a verified visit can leave a review, so ratings stay honest.</p>`
    : `<h3 id="wel-h" tabindex="-1">Where do you go out?</h3><p>Pick the districts you like. We’ll show you there first${s.acct ? " and save it to your preferences" : ""}. You can change this any time.</p>
      <div class="chips" role="group" aria-label="Districts you like">${DISTS.map(d=>`<button data-weld="${d}" aria-pressed="${w.dists.includes(d)}" class="${w.dists.includes(d) ? "on" : ""}">${w.dists.includes(d) ? "✓ " : ""}${d}</button>`).join("")}</div>
      <p>Then try the <b>starter quest</b>: five first steps worth up to <b>35 points</b>, which also unlock weekly missions and monthly collections.</p>`;
  const nav = w.step < 2 ? `<button class="cta" data-wel="next">Next</button>${w.step ? `<button data-wel="back">Back</button>` : ""}<button data-wel="skip">Skip</button>`
    : `<button class="cta" data-wel="quest">${s.acct ? "Start the starter quest" : "Sign in and start the quest"}</button><button data-wel="done">Just look around</button><button data-wel="back">Back</button>`;
  // Pop in once: the page redraws several times while it loads, and the box shouldn't bounce each time
  if(!welPopAt) welPopAt = Date.now();
  const gone = Date.now() - welPopAt, pop = gone < 450 ? ` wel-pop" style="animation-delay:-${gone}ms` : "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="wel-h"><div class="card ach-pop wel${pop}">${dots}${body}<div class="chips">${nav}</div></div></div>`;
}
let welPopAt = 0;
function welcomeFocus(){ const h = document.getElementById("wel-h"); if(h) h.focus(); }
if(s.welcome) setTimeout(welcomeFocus, 600);
async function welcomeAfterLogin(){
  const d = JSON.parse(localStorage.getItem("cn-welcome-dist") || "[]"); if(!d.length || !s.acct) return;
  localStorage.removeItem("cn-welcome-dist");
  const {data} = await sb.from("profiles").select("like_districts,dislike_districts").eq("id", s.acct.id).maybeSingle();
  if(data && !(data.like_districts || []).length){
    const like = d.filter(x=>DISTS.includes(x) && !(data.dislike_districts || []).includes(x));
    if(like.length) await sb.from("profiles").update({like_districts:like}).eq("id", s.acct.id);
  }
}
async function welcomeFinish(quest){
  const w = s.welcome; s.welcome = null; localStorage.setItem("cn-welcomed", "1");
  if(w && w.dists.length){
    if(w.dists.length===1){ s.dist = w.dists[0]; s.limit = 40; }
    if(s.acct){ if(!(s.ldist && s.ldist.size)){ const {error} = await sb.from("profiles").update({like_districts:w.dists}).eq("id", s.acct.id); if(!error) s.ldist = new Set(w.dists); } }
    else localStorage.setItem("cn-welcome-dist", JSON.stringify(w.dists));
  }
  if(quest){ if(s.acct){ openPassport(); return; } localStorage.setItem("cn-welcome-go", "1"); goLogin(); return; }
  render(true);
}
app.addEventListener("click", e=>{
  const d = e.target.closest("[data-weld]");
  if(d && s.welcome){ const x = d.dataset.weld, l = s.welcome.dists; s.welcome.dists = l.includes(x) ? l.filter(y=>y!==x) : l.concat(x); render(true); const b = document.querySelector(`[data-weld="${x}"]`); if(b) b.focus(); return; }
  const b = e.target.closest("[data-wel]"); if(!b) return; const v = b.dataset.wel;
  if(v==="open"){ s.welcome = {step:0, dists:[]}; render(true); welcomeFocus(); return; }
  if(!s.welcome) return;
  if(v==="next"){ s.welcome.step++; render(true); welcomeFocus(); }
  else if(v==="back"){ s.welcome.step = Math.max(0, s.welcome.step - 1); render(true); welcomeFocus(); }
  else if(v==="skip" || v==="done") welcomeFinish(false);
  else if(v==="quest") welcomeFinish(true);
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.welcome) welcomeFinish(false); });
// Admin overview (054): this week against last week, what's waiting, the busiest bars, and the points economy
async function loadOverview(){
  const {data, error} = await sb.rpc("admin_overview");
  s.adm.ov = error ? {err:true} : data; if(s.tab==="admin" && !s.view) render(true);
}
const ovChange = (now, prev) => now===prev ? "same as last week" : prev===0 ? `▲ up from 0 last week` : `${now > prev ? "▲ up" : "▼ down"} from ${prev} last week`;
// "Waiting for you" (22 Dec 2026): everything that needs the admin, in one list, with a button to each place.
const INBOX = [["pending","suggested bars or places to check"], ["claims","ownership claims to approve"], ["acts","new acts to approve"], ["disputes","ownership disputes"],
  ["reports","problem reports"], ["flags","flagged check-ins"], ["safety","safety checks"], ["sched","schedule-check finds to confirm"], ["muse","Muse changes held for you"],
  ["apphealth","app health problems"], ["merge","possible duplicates to decide"], ["health","listings that may be out of date"], ["errors","new app errors"]];
function adminInboxHtml(){
  const rows = INBOX.map(([k, what])=>[k, what, admWaiting(k)]).filter(r=>r[2] > 0);
  if(!rows.length) return `<div class="card"><h3>📥 Waiting for you</h3><p style="margin:0">🎉 Nothing is waiting. You’re all caught up.</p></div>`;
  return `<div class="card"><h3>📥 Waiting for you</h3>${rows.map(([k, what, n])=>`<div class="inbox-row"><b class="n">${n}</b><span style="flex:1">${what}</span><button data-adm-tab="${k}">Open</button></div>`).join("")}</div>`;
}
function adminOverviewHtml(){
  return adminInboxHtml() + adminOverviewHtml0();
}
function adminOverviewHtml0(){
  const a = s.adm, o = a.ov;
  if(!o) return `<p class="muted" role="status">Loading…</p>`;
  if(o.err) return `<div class="card"><p>The overview couldn’t be loaded. <button class="lnk" data-adm-tab="overview">Try again</button></p></div>`;
  const w = o.week, cl = a.claims || [], num = n => (+n || 0).toLocaleString("en-GB");
  const tile = (label, pair, help) => `<div class="ov-t"><span class="ov-l">${label}</span><b class="ov-n">${num(pair[0])}</b><span class="ov-c">${ovChange(+pair[0], +pair[1])}</span>${help ? `<span class="ov-c">${help}</span>` : ""}</div>`;
  const waiting = [["pending","Suggested bars to approve", (a.list || []).filter(r=>!revIsLater(r)).length], ["claims","Ownership claims", cl.length], ["acts","New acts", (a.nacts || []).filter(r=>!revIsLater(r)).length],
                   ["disputes","Disputes", (a.disputes || []).length], ["reports","Problem reports", (a.reports || []).length], ["flags","Flagged check-ins", +o.flags || 0]].filter(x=>x[2] > 0);
  const p = o.points, top = o.top || [];
  return `<div class="card"><h3>Waiting for you</h3>${waiting.length ? `<ul class="ov-wait">${waiting.map(([k, l, n])=>`<li><button data-adm-tab="${k}">${l}: <b>${n}</b></button></li>`).join("")}</ul>` : `<p>Nothing is waiting for you. 🎉</p>`}</div>
    <div class="card"><h3>The last 7 days</h3><p class="muted">Compared with the 7 days before. Test profiles are left out.</p>
      <div class="ov-grid">${tile("New accounts", w.signups)}${tile("Active people", w.active, "made a verified visit or earned points")}${tile("Check-ins", w.checkins)}${tile("Verified visits", w.visits, "checked in, then confirmed they stayed")}
      ${tile("Reviews", w.reviews)}${tile("Follows", w.follows)}${tile("“Going” taps", w.going)}${tile("Profile views", w.views)}</div>
      <p class="muted" style="margin-top:8px">${num(o.accounts)} accounts in total · ${num(o.push)} with phone notifications on.</p></div>
    <div class="card"><h3>Busiest bars this week</h3>${top.length ? `<div style="overflow-x:auto"><table class="ov-tb"><caption class="sr-only">The 5 busiest bars in the last 7 days</caption>
      <thead><tr><th scope="col">Bar</th><th scope="col">Verified visits</th><th scope="col">Check-ins</th><th scope="col">Reviews</th><th scope="col">Views</th></tr></thead>
      <tbody>${top.map(b=>`<tr><th scope="row">${bars[b.id] ? `<button class="lnk" data-bar="${esc(b.id)}">${esc(b.name)}</button>` : esc(b.name)}</th><td>${num(b.visits)}</td><td>${num(b.checkins)}</td><td>${num(b.reviews)}</td><td>${num(b.views)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No bar activity yet this week.</p>`}</div>
    <div class="card"><h3>Points</h3>
      <p><b>Visitors:</b> ${num(p.balances)} points held by ${num(p.holders)} ${+p.holders===1 ? "person" : "people"}. This week ${num(p.earned)} earned, ${num(p.spent)} spent${+p.taken ? `, ${num(p.taken)} taken back after flagged check-ins` : ""}.</p>
      <p><b>Bars and acts:</b> ${num(p.biz_balances)} points held. This week ${num(p.biz_earned)} earned and ${num(p.biz_spent)} spent, including challenge payouts.</p>
      <p class="muted">If points pile up much faster than they’re spent, it may be time for more ways to use them or higher prices.</p></div>`;
}
// Suspicious check-ins (050): impossible travel and too many bars in one night
async function loadFlags(){
  const {data, error} = await sb.rpc("admin_flags");
  s.adm.flags = error ? null : (data || []); s.adm.flagsErr = !!error; render(true);
}
const FLAG_WHY = {impossible_travel:"Impossible travel", night_limit:"Too many bars in one night", mock_location:"Fake-location app", frozen_gps:"Frozen GPS (identical readings)",
  pin_perfect:"Location copied from the map pin", odd_accuracy:"Impossible 0 m accuracy", shared_device:"Phone shared with another account"};
function adminFlagsHtml(){
  const a = s.adm, list = a.flags;
  if(a.flagsErr) return `<p class="muted">The list couldn’t be loaded. Please try again.</p>`;
  if(!list) return `<p class="muted" role="status">Loading…</p>`;
  const intro = `<p class="muted">Check-ins that looked impossible: too far from the person’s last check-in to travel there in time, or more than 8 different bars in one night. They were accepted as normal and are waiting for you. <b>Genuine</b> clears the flag. <b>Not genuine</b> undoes that check-in completely: its points, its stamp, any review written from it, anything it unlocked that no longer holds, the points the bar and acts earned from it, and any challenge points the bar paid out because of it, which go back to the bar.</p>`;
  if(!list.length) return intro + `<div class="card"><p>Nothing to review right now.</p></div>`;
  return intro + list.map(u=>`<div class="card"><h3>${esc(u.name)}${u.blocked ? ` <span class="tag">check-ins paused</span>` : ""}</h3>
    <p class="muted">Points balance ${u.balance} · earned in the last 7 days ${u.week}</p>
    ${(u.flags || []).map(f=>`<div class="chal"><p><b>${FLAG_WHY[f.reason] || f.reason}</b>${f.bar ? ` at ${esc(f.bar)}` : ""}: ${esc(f.detail || "")} <span class="muted">${new Date(f.at).toLocaleString("en-GB",{day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})}</span></p>
      <div class="chips"><button data-flagr="ok" data-f="${f.id}">Genuine</button><button data-flagr="undo" data-f="${f.id}">Not genuine: undo it</button></div></div>`).join("")}
    <div class="chips" style="margin-top:8px"><button data-flag="${u.blocked ? "unblock" : "block"}" data-u="${u.user}">${u.blocked ? "Turn check-ins back on" : "Pause their check-ins"}</button></div>
    <p class="muted" style="margin-top:6px">They get a short notification when a check-in is undone or their check-ins are paused, telling them they can use Report a problem if it’s a mistake.</p></div>`).join("");
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-flagr]"); if(!b || !isAdm()) return;
  const ok = b.dataset.flagr==="ok";
  if(!ok && !confirm("Undo this check-in? Its points, stamp and any review from it are removed, along with anything it unlocked that no longer holds. Points bars and acts earned from it are removed, and challenge points a bar paid because of it go back to the bar. This can’t be reversed.")) return;
  b.disabled = true;
  const {data, error} = await sb.rpc("admin_review_flag", {p_flag:b.dataset.f, p_genuine:ok});
  if(error) toolNote("That didn’t work", toolErr(error));
  else toolNote(ok ? "Marked as genuine" : "Check-in undone", ok ? "The flag is cleared and nothing was changed." : `${data.points} point${data.points===1?"":"s"} taken off their account${data.reviews ? `, ${data.reviews} review${data.reviews===1?"":"s"} removed` : ""}${data.refunded ? `, and ${data.refunded} challenge points returned to the bar` : ""}. They’ve been told.`);
  loadFlags();
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-flag]"); if(!b || !isAdm()) return;
  const act = b.dataset.flag, u = b.dataset.u;
  if(act==="block" && !confirm("Pause this account’s check-ins? They can’t check in or confirm visits until you turn check-ins back on.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("admin_resolve", {p_user:u, p_action:act});
  if(error) toolNote("That didn’t work", toolErr(error));
  else toolNote("Done", act==="block" ? "Their check-ins are paused." : "Their check-ins are back on.");
  loadFlags();
});
/* ===== Safety: daily check for points gained too fast, freeze / unfreeze / ban (migration 069) ===== */
async function loadSched(){
  sb.rpc("admin_fb_posts").then(fp=>{ s.adm.fbp = fp && !fp.error ? fp.data || [] : []; if(s.tab==="admin" && s.adm.sched) render(true); });
  if(s.adm.lp) loadPlaces(); // the first time, the list loads itself when it's drawn
  sb.rpc("admin_cancel_checks").then(cc=>{ s.adm.cchk = cc && !cc.error ? cc.data || [] : []; if(s.tab==="admin" && s.adm.sched) render(true); }); // separate, so the rest never waits for it
  sb.rpc("admin_discovery_score").then(q=>{ s.adm.score = q && !q.error ? q.data : null; if(s.tab==="admin" && s.adm.sched) render(true); });
  const {data, error} = await sb.rpc("admin_schedule_review");
  s.adm.sched = error ? null : data; s.adm.schedErr = !!error; if(s.tab==="admin") render(true);
}
const schedDay = x => new Date(x + "T12:00:00").toLocaleDateString("en-GB",{weekday:"short", day:"numeric", month:"short"});
// Bars an admin can add a listed show to. One shared suggestion list (a datalist) serves every item, instead of
// a 2,700-option dropdown per item. Names in bars{} are already HTML-escaped, so labels are compared escaped.
const lfBars = () => BAR_KEYS.filter(k=>bars[k] && !bars[k].test).map(k=>({id:k, label:bars[k].name + (bars[k].area ? " (" + bars[k].area + ")" : "")})).sort((x,y)=>x.label.localeCompare(y.label));
/* The weekly score (migration 253): how many of the shows on other sites the app has, and which sources send copies. */
function scoreHtml(q){
  const now = q && (q.weeks || []).find(w=>w.week===q.week); if(!now || !now.listed) return "";
  const pct = x => Math.round(100 * x.have / x.listed) + "%", num = (th, ...td) => `<tr><th scope="row">${th}</th>${td.map(x=>`<td>${x}</td>`).join("")}</tr>`;
  const day = d => new Date(d + "T12:00:00").toLocaleDateString("en-GB",{day:"numeric", month:"short"});
  const tbl = (cap, heads, rows) => `<div style="overflow-x:auto"><table class="ov-tb"><caption class="sr-only">${cap}</caption><thead><tr>${heads.map(h=>`<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  const old = q.weeks.filter(w=>w.week < q.week);
  return `<div class="card"><h3>Weekly score</h3>
    <p>The app has <b>${pct(now)}</b> of the shows that other event sites list for this week: ${now.have} of ${now.listed}.</p>
    ${tbl("This week’s shows by website", ["Website", "Listed", "In the app"], now.sites.map(x=>num(esc(x.site), x.listed, `${x.have} (${pct(x)})`)))}
    <p>Copies this week: ${+now.joined ? `the app joined ${now.joined} by itself` : "none joined"}, and it asked you about ${+now.asked || "none"}.</p>
    <p class="muted">Most of the missing ones are at places that aren’t on the map. Muse looks into those every day, and once a place is added its shows come in by themselves.</p>
    ${old.length ? `<details class="adm-fold"><summary>Earlier weeks (${old.length})</summary>${tbl("Earlier weeks", ["Week from", "Listed", "In the app", "Copies joined", "Questions"], old.map(w=>num(day(w.week), w.listed, w.listed ? `${w.have} (${pct(w)})` : "–", w.joined, w.asked)))}</details>` : ""}
    ${(q.copies || []).length ? `<details class="adm-fold"><summary>Which sources send copies</summary><p class="muted">The last 8 weeks: how many shows each source gave us, and how many of those we already had from somewhere else.</p>${tbl("Copies by source", ["Source", "Shows", "Copies"], q.copies.map(x=>num(esc(x.site), x.shows, `${x.copies} (${Math.round(100 * x.copies / x.shows)}%)`)))}
      ${+q.no_source ? `<p class="muted">${nTxt(+q.no_source, "older copy isn’t", "older copies aren’t")} in this table: the app didn’t note where they came from at the time.</p>` : ""}</details>` : ""}</div>`;
}
function adminSchedHtml(){
  const a = s.adm, d = a.sched;
  const intro = `<p class="muted">Every morning at about 07:40 (or when you tap Run the check now) the app reads:</p><ul class="muted">
    <li><b>Bar websites</b>: The Meeting Bar, Du Soleil, Bor Dello, Moondog’s, Aura and any calendar feeds you’ve added. New shows go into the app straight away, and their pages say where the details came from. Owners and linked acts are told what was added. If a show it added disappears from the website, the bar’s owner is asked whether to cancel it (or you are, while the bar is unclaimed).</li>
    <li><b>Official fixture lists</b>: Premier League, Scottish Premiership, Cyprus First Division and Cup, Champions, Europa and Conference League. They are matched to Muse’s fixtures so nothing is listed twice, and kick-off times are kept up to date when they move for TV.</li>
    <li><b>Public event listings</b>: onradar.events, info.cy, Cyprus.bz, Lima Events, LetsGo Cyprus and Minthis Resort. A show at a place the app is sure about goes straight on. Anything else is rejected and kept on record, and looked at again after every check, in case the place is on the map by then. When one place has been rejected 20 times it’s shown below for you to decide.</li></ul>
    <p class="muted">In the afternoon, at about 16:30 (17:30 in summer), it reads the bar websites and event listings once more, because many one-night shows are only listed on the day itself. Copies are merged after every check.</p>
    <p class="muted">Darts and boxing dates, Cyprus Events Map, EventsHub, SoldOut, Kind Events and Facebook stay with Muse: those sites can’t be read by a script, or ask not to be.</p>`;
  if(a.schedErr) return intro + `<p class="muted">This couldn’t be loaded. Please try again.</p>`;
  if(!d) return intro + `<p class="muted" role="status">Loading…</p>`;
  const L = d.last, R = L && L.report && L.report.bars;
  const when = x => new Date(x).toLocaleString("en-GB",{weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"});
  const running = a.schedRun || (L && !L.finished && Date.now() - new Date(L.started) < 180000);
  const label = x => x.manual ? "run by an admin" : x.report && x.report.mode==="later" ? "afternoon check" : "morning check";
  const added1 = n => `${nTxt(+n || 0, "new event", "new events")} added`;
  const siteLines = R => `<ul>${Object.entries(R).map(([k,v])=>`<li>${esc(k)}: ${v.error ? `<b>couldn’t be read</b> (${esc(v.error)})`
            : v.fixtures ? `${v.read} upcoming, ${v.new} new${v.moved ? `, ${v.moved} kick-off time${v.moved===1?"":"s"} updated` : ""}`
            : v.listing ? `${v.read} listed, ${v.new} added${v.waiting ? `, ${v.waiting} waiting for you` : ""}${v.rejected ? `, ${v.rejected} rejected` : ""}`
            : `${v.read} listed, ${v.new} new`}${v.note ? ` <span class="muted">(${esc(v.note)})</span>` : ""}</li>`).join("")}</ul>`;
  // The second look at shows it had turned down (_listing_retry) is added to the check's report a few minutes later.
  const again = g => g && +g.new + +g.had > 0 ? `<p>Then it looked again at shows it had rejected: ${added1(g.new)}${+g.had ? `, ${+g.had} we already had` : ""}.</p>${(g.places || []).length ? `<ul class="muted">${g.places.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>` : ""}` : "";
  const dupLine = u => u && !u.error ? `<p>${nTxt(+u.merged || 0, "copy", "copies")} merged${+u.waiting ? `, ${+u.waiting} waiting for you in <button class="lnk" data-adm-tab="merge">Merge duplicates</button>` : ""}.</p>` : "";
  const cut = `<p><b>This check stopped before it finished</b>, so some websites may not have been read. The app did the last steps by itself (duplicates and messages). Tap Run the check now to read them all again.</p>`;
  const last = `<div class="card"><h3>Last check</h3>${!L ? `<p class="muted">The check hasn’t run yet.</p>` : running ? `<p role="status">Checking the websites now. This takes about a minute…</p>`
      : `<p>${when(L.finished || L.started)} (${label(L)}): ${L.report ? added1(L.report.new) + "." : "it didn’t report back."}</p>`
        + (L.report && L.report.cut_short ? cut : "") + (R ? siteLines(R) : "") + (L.report ? again(L.report.again) + dupLine(L.report.duplicates) : "")}
    ${(d.runs || []).length ? `<details class="adm-fold"><summary>Earlier checks (${d.runs.length})</summary>${d.runs.map(x=>`<details class="adm-fold"><summary>${when(x.finished || x.started)} (${label(x)}): ${x.report ? added1(x.report.new) : "it didn’t report back"}${x.report && x.report.cut_short ? ", stopped before it finished" : ""}</summary>${x.report ? (x.report.bars ? siteLines(x.report.bars) : "") + again(x.report.again) + dupLine(x.report.duplicates) : ""}</details>`).join("")}</details>` : ""}
    <div class="chips"><button class="cta" data-schedrun="1" ${running ? "disabled" : ""}>${running ? "Checking…" : "Run the check now"}</button></div></div>`;
  const realActs = acts.filter(x=>!x.test).slice().sort((x,y)=>x.name.localeCompare(y.name));
  const actCards = d.acts.length ? d.acts.map(q=>`<div class="card"><h3>${esc(q.name)}</h3>
      <p class="muted">Found at ${esc(q.venue || "a bar")}: ${q.events.map(e=>`${esc(e.title)} (${schedDay(e.date)})`).join(", ")}</p>
      ${q.suggest ? `<p>Is this <b>${esc(q.suggest_name)}</b>?</p><div class="chips"><button class="cta" data-actq="link" data-q="${q.id}" data-act="${esc(q.suggest)}">Yes, link to ${esc(q.suggest_name)}</button></div>` : `<p>No act profile looks like this name.</p>`}
      <label class="muted" for="aq-${q.id}">Or link it to another act</label>
      <div class="chips"><select id="aq-${q.id}" data-actsel="${q.id}"><option value="">Choose an act…</option>${realActs.map(x=>`<option value="${esc(x.id)}">${x.name}</option>`).join("")}</select><button data-actq="pick" data-q="${q.id}">Link</button></div>
      <div class="chips"><button data-actq="new" data-q="${q.id}">Create a new act profile</button><button data-actq="notact" data-q="${q.id}">Not an act</button></div></div>`).join("")
    : `<div class="card"><p>No performer names to confirm.</p></div>`;
  const gone = d.gone.length ? d.gone.map(g=>`<div class="card"><h3>${esc(g.title)}</h3><p>${esc(g.venue)} <span class="muted">· ${schedDay(g.date)}</span></p>
      <p class="muted">This show is no longer on the bar’s website.${g.claimed ? " The owner has been asked too." : ""}</p>
      <div class="chips"><button class="cta" data-sgone="cancel" data-ev="${g.event}">Cancel it in the app</button><button data-sgone="keep" data-ev="${g.event}">Keep it</button></div></div>`).join("")
    : `<p class="muted">Nothing has disappeared from a website.</p>`;
  const added = d.added.length ? `<ul>${d.added.map(f=>`<li>${schedDay(f.date)} · <b>${esc(f.title)}</b> at ${esc(f.venue)}${f.url ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener">website</a>` : ""}</li>`).join("")}</ul>` : `<p class="muted">Nothing added in the last two weeks.</p>`;
  const cc = a.cchk || [];
  const cchk = cc.length ? cc.map(x=>`<div class="card"><h3>${esc(x.title)}</h3><p>${esc(x.venue_name || "a bar")} <span class="muted">· ${schedDay(x.date)}</span></p>
      <p>Cancelled by ${x.as==="act" ? "the act" : "the bar"}${x.who ? ` (${esc(x.who)})` : ""}: “${esc(x.reason || "no reason")}”</p>
      <p class="muted">Our website check added this show${x.url ? ` from <a href="${esc(x.url)}" target="_blank" rel="noopener">this page</a>` : ""}. Was it a real show? Until you decide, the cancellation counts as normal.</p>
      <div class="chips"><button class="cta" data-cchk="real" data-ev="${x.id}">Real show, real cancellation</button><button data-cchk="err" data-ev="${x.id}">Our mistake: never a real show</button></div></div>`).join("")
    : `<p class="muted">No cancelled website-check shows to look at.</p>`;
  const fbp = a.fbp || [];
  const fbHtml = `<h3>Facebook posts that may be shows</h3><p class="muted">From bars that import their Facebook page. Facebook Events are added automatically; ordinary posts that mention live music, a DJ, a quiz, a time and so on wait here. Add the show yourself from the bar’s page if it’s real, then mark it.</p>`
    + (fbp.length ? fbp.map(x=>`<div class="card"><p><b>${esc(x.name)}</b> <span class="muted">· posted ${x.at ? new Date(x.at).toLocaleString("en-GB",{weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"}) : ""}</span></p>
      <p style="white-space:pre-wrap">${esc((x.message || "").slice(0, 600))}${(x.message || "").length > 600 ? "…" : ""}</p>
      <div class="chips">${x.url ? `<a class="callbtn" href="${esc(x.url)}" target="_blank" rel="noopener">Open the post</a>` : ""}<button data-bar="${esc(x.venue)}">Open the bar</button>
      <button data-fbp="added" data-v="${esc(x.id)}">✓ I’ve added it</button><button data-fbp="dismissed" data-v="${esc(x.id)}">Not a show</button></div></div>`).join("")
      : `<p class="muted">Nothing waiting.</p>`);
  const lfHtml = lpHtml();
  return intro + last + scoreHtml(a.score) + lfHtml + (FB_TOOLS ? fbHtml : "") + `<h3>Cancelled shows to check</h3><p class="muted">If our check added a show that was never real, mark it as our mistake and the cancellation won’t count towards anyone’s schedule reliability.</p>` + cchk + `<h3 style="margin-top:16px">Performer names to confirm</h3>` + actCards + `<h3 style="margin-top:16px">Gone from a website</h3>` + gone + `<h3 style="margin-top:16px">Added in the last two weeks</h3>` + added;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-schedrun]"); if(!b || !isAdm()) return;
  b.disabled = true;
  const {data, error} = await sb.rpc("admin_run_schedule_check");
  if(error){ toolNote("That didn’t work", toolErr(error)); render(true); return; }
  s.adm.schedRun = true;
  toolNote(data==="running" ? "Already running" : "Checking now", "The websites are being checked. Results appear here in about a minute.");
  render(true);
  // Look for the results a few times while the check runs.
  for(const wait of [30000, 30000, 30000, 60000]){
    await new Promise(r=>setTimeout(r, wait));
    await loadSched();
    const L = s.adm.sched && s.adm.sched.last;
    if(L && L.finished){ s.adm.schedRun = false; await reloadEvents(); if(s.tab==="admin") render(true); return; }
  }
  s.adm.schedRun = false; loadSched();
});
/* Listing places (migration 182): unsure listings are rejected and kept. A place rejected 20+ times
   waits here: link it to a place we have, add it as a new place (coordinates pasted from Google Maps),
   or reject it with a private reason. Every answer is remembered for future checks. */
const LP_KINDS = [["bar","Bar"],["event_venue","Venue for shows (theatre, hall, square…)"],["restaurant","Restaurant"],["taverna","Taverna"],["cafe","Café"],["hotel","Hotel bar"]];
// "34.7768, 32.4245" or a Google Maps link with @34.77,32.42 or ?q=34.77,32.42
const lpCoords = t => { const m = /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(String(t || "")); return m ? [+m[1], +m[2]] : null; };
function lpCardHtml(x){
  const k = esc(x.key), id = String(x.key).replace(/[^a-z0-9]+/gi, "-").slice(0, 60), nm = String(x.place || "").split(",")[0].trim();
  const ll = x.lat && x.lng ? `${(+x.lat).toFixed(5)}, ${(+x.lng).toFixed(5)}` : "";
  return `<div class="card lp-card" data-k="${k}"><h4 style="margin:0">“${esc(x.place)}”</h4>
    <p class="muted">${nTxt(+x.n, "show", "shows")} rejected${+x.upcoming ? ` (${x.upcoming} still to come)` : ""} · ${esc((x.sources || []).map(y=>String(y).replace(/^the /, "")).join(", "))}${x.url ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener">see a listing</a>` : ""}</p>
    ${(x.titles || []).length ? `<ul>${x.titles.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    ${x.muse ? `<p>🔎 Muse looked into it: ${esc(x.muse)}</p>` : ""}
    <details><summary><b>It’s a place we have</b></summary>
      ${x.hint && bars[x.hint] ? `<p>Closest match: <b>${bars[x.hint].name}</b> <span class="muted">(${bars[x.hint].area})</span></p><div class="chips"><button class="cta" data-lp="hint" data-v="${esc(x.hint)}">Yes, it’s ${bars[x.hint].name}</button></div>` : ""}
      <label for="lp-v-${id}">Type the place’s name and pick it from the list</label>
      <div class="chips"><input id="lp-v-${id}" data-lp-in="v" data-ta="lf" role="combobox" aria-autocomplete="list" autocomplete="off" placeholder="Type the place’s name…"><button data-lp="merge">Link to this place</button></div></details>
    <details><summary><b>Add it as a new place</b></summary>
      <label for="lp-n-${id}">Name</label><input id="lp-n-${id}" data-lp-in="n" maxlength="120" value="${esc(nm)}">
      <label for="lp-t-${id}">Type of place</label><select id="lp-t-${id}" data-lp-in="t">${LP_KINDS.map(([v, l])=>`<option value="${v}"${v===(/theatre|hall|square|plateia|garden|park|church|stadium|arena|amphitheatre|market/i.test(x.place) ? "event_venue" : "bar") ? " selected" : ""}>${l}</option>`).join("")}</select>
      <label for="lp-c-${id}">Map position (latitude, longitude)</label><input id="lp-c-${id}" data-lp-in="c" inputmode="decimal" placeholder="e.g. 34.77681, 32.42451" value="${ll}">
      <p class="muted">In Google Maps, press and hold (or right-click) on the entrance and tap the numbers at the top to copy them, then paste them here. A Google Maps link works too.${ll ? " The numbers filled in came from the listing: check them first." : ""}</p>
      <p><button class="cta" data-lp="new">Add this place</button></p></details>
    <details><summary><b>Reject it</b></summary>
      <label for="lp-r-${id}">Why? (only admins see this)</label><input id="lp-r-${id}" data-lp-in="r" maxlength="300" placeholder="e.g. Town square, not a venue">
      <p class="muted">Its shows are skipped now and in every future check.</p><p><button data-lp="reject">Reject this place</button></p></details></div>`;
}
async function loadPlaces(){ const {data, error} = await sb.rpc("admin_listing_places"); if(error) return false; s.adm.lp = data || {}; if(s.tab==="admin" && s.adm.sched) render(true); }
function lpHtml(){
  const L = s.adm.lp, op = s.adm.lpOpen || {};
  const head = `<h3 style="margin-top:16px">Places from public listings</h3>
    <p class="muted">Shows the app isn’t sure about are rejected automatically and kept on record. Muse gets the list of places it doesn’t know every day and adds the real ones, and their shows then come back by themselves. A place only comes to you once it has been rejected 20 times. Your answer is remembered, so future shows there go straight in, or are skipped.</p>`;
  if(!L) return head + late("places", loadPlaces, "the places");
  const rev = L.review || [], auto = L.auto || [], rej = L.rejected || [];
  return head + (rev.length ? rev.map(lpCardHtml).join("") : `<p class="muted">No places to review. 👍</p>`)
    + `<details class="card" data-lp-sec="auto"${op.auto ? " open" : ""}><summary><b>Rejected automatically</b> <span class="hl-n">${auto.length}</span></summary>
       <p class="muted">Places with fewer than 20 rejected shows. Open one to decide early.</p>
       ${auto.length ? `<ul class="hl-list">${auto.map(x=>`<li>${esc(x.place)} <span class="muted">· ${nTxt(+x.n, "show", "shows")}</span> <button class="lnk" data-lp-open="${esc(x.key)}" aria-expanded="${!!op[x.key]}">${op[x.key] ? "Close" : "Decide"}</button>${op[x.key] ? lpCardHtml(x) : ""}</li>`).join("")}</ul>` : `<p class="muted">None.</p>`}</details>
    <details class="card" data-lp-sec="rej"${op.rej ? " open" : ""}><summary><b>Places you or Muse rejected</b> <span class="hl-n">${rej.length}</span></summary>
       ${rej.length ? `<ul class="hl-list">${rej.map(x=>`<li><b>${esc(x.place)}</b> <span class="muted">· ${x.at ? admDay(String(x.at).slice(0, 10)) : ""} · ${nTxt(+x.n, "show", "shows")} skipped</span>${x.reason ? `<br><span class="muted">Reason: ${esc(x.reason)}</span>` : ""} <button class="lnk" data-lp="undo" data-k="${esc(x.key)}">Take back</button></li>`).join("")}</ul>` : `<p class="muted">None yet.</p>`}</details>`;
}
const LP_ERR = {need_reason:"Please type a short reason first.", need_name:"Please give the place a name.", bad_location:"Those numbers aren’t a spot in Cyprus. Paste the latitude and longitude from Google Maps, like 34.77681, 32.42451.", not_found:"That place couldn’t be found. Pick it from the suggestions as you type."};
app.addEventListener("click", async e=>{
  const sec = e.target.closest("[data-lp-sec] > summary"); if(sec){ const d = sec.parentElement; s.adm.lpOpen = s.adm.lpOpen || {}; s.adm.lpOpen[d.dataset.lpSec] = !d.open; return; }
  const op = e.target.closest("[data-lp-open]"); if(op){ s.adm.lpOpen = s.adm.lpOpen || {}; const k = op.dataset.lpOpen; s.adm.lpOpen[k] = !s.adm.lpOpen[k]; s.adm.lpOpen.auto = true; render(true); return; }
  const b = e.target.closest("[data-lp]"); if(!b || !isAdm()) return;
  const card = b.closest(".lp-card"), act = b.dataset.lp, key = card ? card.dataset.k : b.dataset.k;
  const val = n => { const el = card && card.querySelector(`[data-lp-in="${n}"]`); return el ? el.value.trim() : ""; };
  const args = {p_key: unesc(key), p_action: act==="hint" ? "merge" : act};
  if(act==="hint") args.p_venue = b.dataset.v;
  if(act==="merge"){ const hit = lfBars().find(x=>x.label===esc(val("v"))); if(!hit){ toolNote("Choose a place first", "Start typing the place’s name and pick it from the suggestions."); return; } args.p_venue = hit.id; }
  if(act==="new"){ const c = lpCoords(val("c")); if(!c){ toolNote("Map position needed", LP_ERR.bad_location); return; } Object.assign(args, {p_name: val("n"), p_kind: val("t") || "bar", p_lat: c[0], p_lng: c[1]}); }
  if(act==="reject"){ args.p_reason = val("r"); if(args.p_reason.length < 3){ toolNote("Reason needed", LP_ERR.need_reason); return; } }
  if(act==="undo" && !confirm("Take back this answer? Its shows will be rejected automatically again until you decide.")) return;
  b.disabled = true;
  const {data, error} = await sb.rpc("admin_listing_place_decide", args);
  if(error){ const k = Object.keys(LP_ERR).find(x=>(error.message || "").includes(x)); toolNote("That didn’t work", k ? LP_ERR[k] : toolErr(error)); b.disabled = false; return; }
  if(act==="reject") toolNote("Rejected", "Shows listed there will be skipped from now on.");
  else if(act==="undo") toolNote("Taken back", "Its shows will be rejected automatically again until you decide.");
  else {
    toolNote(act==="new" ? "Place added" : "Linked", `${+data.added ? nTxt(+data.added, "show was", "shows were") + " added." : "No upcoming shows to add."} Future shows listed there go straight in.`);
    if(act==="new"){ const {data:vr} = await sb.from("venues").select(VENUE_COLS).eq("id", data.venue).maybeSingle(); if(vr) addVenueRow(vr); }
    if(+data.added) await reloadEvents();
  }
  await loadPlaces(); loadWaitCounts(); render(true);
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-actq]"); if(!b || !isAdm()) return;
  const q = b.dataset.q; let action = b.dataset.actq, act = b.dataset.act || null;
  if(action==="pick"){ const sel = app.querySelector(`[data-actsel="${q}"]`); act = sel && sel.value; if(!act){ toolNote("Choose an act first", "Pick the act from the list, then tap Link."); return; } action = "link"; }
  if(action==="new" && !confirm("Create a new act profile with this name? It appears under Acts straight away, and its shows are linked to it.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("admin_act_decide", {p_id:q, p_action:action, p_act:act});
  if(error) toolNote("That didn’t work", toolErr(error));
  else toolNote(action==="notact" ? "Noted" : "Linked", action==="notact" ? "It won’t be asked about again." : action==="new" ? "The new act profile is listed under Acts, and its shows are linked. Next time this name appears it’s linked automatically." : "Its shows are linked. Next time this name appears it’s linked automatically.");
  if(!error && action!=="notact"){ if(action==="new"){ await reloadActs(); } await reloadEvents(); }
  loadSched();
});
app.addEventListener("click", async e=>{
  const fb = e.target.closest("[data-fbp]");
  if(fb && s.acct){ fb.disabled = true; const {error} = await sb.rpc("admin_fb_post_decide", {p_id:fb.dataset.v, p_status:fb.dataset.fbp});
    if(!error) s.adm.fbp = (s.adm.fbp || []).filter(x=>x.id!==fb.dataset.v); else { s.note = "linkErr"; } render(true); return; }
  const b = e.target.closest("[data-cchk]"); if(!b || !s.acct) return; b.disabled = true;
  const real = b.dataset.cchk==="real", {error} = await sb.rpc("admin_cancel_decide", {p_event:b.dataset.ev, p_real:real});
  if(error) toolNote("That didn’t work", toolErr(error)); else { toolNote(real ? "Counted" : "Marked as our mistake", real ? "It stays as a normal cancellation." : "This cancellation no longer counts towards anyone’s schedule reliability."); s.rel = {}; }
  loadSched();
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-sgone]"); if(!b || !s.acct) return;
  const cancel = b.dataset.sgone==="cancel";
  if(cancel && !confirm("Cancel this show in the app? Anyone going is told it’s cancelled.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("sched_gone_decide", {p_event:b.dataset.ev, p_cancel:cancel});
  if(error) toolNote("That didn’t work", toolErr(error)); else toolNote(cancel ? "Cancelled" : "Kept", cancel ? "The show is cancelled in the app." : "The show stays in the app.");
  if(b.dataset.id){ s.vnotes = s.vnotes.filter(x=>x.id!==b.dataset.id); }
  if(cancel) await reloadEvents();
  if(s.tab==="admin" && s.adm.sub==="sched") loadSched(); else render(true);
});
async function loadSafety(){
  const [{data, error}, ties] = await Promise.all([sb.rpc("admin_safety"), sb.rpc("admin_ban_ties")]);
  s.adm.safety = error ? null : data; s.adm.safetyErr = !!error; s.adm.ties = ties.error ? [] : (ties.data || []); if(s.tab==="admin") render(true);
}
const SAFE_WHY = {fast_points:"Gaining points unusually fast", many_visits:"Lots of verified visits", new_accounts:"Check-ins mostly from brand-new accounts"};
const SAFE_KIND = {member:"Member", venue:"Bar", act:"Act"};
function banTiesHtml(){
  const L = s.adm.ties || [];
  const pl = (n, w) => `${n} ${w}${+n===1 ? "" : "s"}`;
  const intro = `<h3 style="margin-top:16px">Bars linked to banned accounts</h3><p class="muted">When a member is banned, we note which bars they voted for in Bar of the Month, checked in at or reviewed. If lots of banned accounts point at the same bar, the bar may be encouraging cheating. It’s worth a look, but it isn’t proof: cheaters also visit real bars. You get a notification when 3, 5 or 10 banned accounts have voted for the same bar. Accounts unbanned with <b>restore</b> are taken off this list; ones reset to zero stay on it.</p>`;
  if(!L.length) return intro + `<div class="card"><p>No bars linked to banned accounts.</p></div>`;
  return intro + L.map(b=>`<details class="card"><summary><b>${esc(b.name)}</b>${b.district ? ` <span class="muted">· ${esc(b.district)}</span>` : ""}<br>
      <span>${pl(b.voters, "banned voter")} · ${pl(b.accounts, "banned account")} in all</span></summary>
      <p class="muted">${pl(b.votes, "vote")}, ${pl(b.checkins, "check-in")} and ${pl(b.reviews, "review")} from banned accounts. Last ban ${safeWhen(b.last_ban)}.</p>
      <ul>${b.people.map(m=>`<li><b>${esc(m.name)}</b>${m.still_banned ? "" : ` <span class="tag">Reset and unbanned</span>`}: ${pl(m.votes, "vote")}, ${pl(m.checkins, "check-in")}, ${pl(m.reviews, "review")}${m.reason ? ` · <span class="muted">${esc(m.reason)}</span>` : ""} <span class="muted">· banned ${safeWhen(m.at)}</span></li>`).join("")}</ul>
      <div class="chips"><button data-bar="${esc(b.id)}">Open the bar</button></div></details>`).join("");
}
const safeWhen = d => new Date(d).toLocaleString("en-GB",{day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"});
function adminSafetyHtml(){
  const a = s.adm, d = a.safety;
  if(a.safetyErr) return `<p class="muted">The safety list couldn’t be loaded. Please try again.</p>`;
  if(!d) return `<p class="muted" role="status">Loading…</p>`;
  const intro = `<p class="muted">Every night the app checks for members, bars and acts gaining points unusually fast: more than 300 points or 8 verified visits in 24 hours for a member; for a bar or act, more than 60 points from customers in 24 hours and over 5 times its usual daily amount, or most check-ins coming from accounts less than a week old. <b>Dismiss</b> clears the flag. <b>Freeze</b> lets the account carry on as normal, but nothing it does counts on the records until you unfreeze it or ban it.</p>`;
  const flags = d.flags.length ? d.flags.map(f=>`<div class="card"><h3>${esc(f.name || f.t)} <span class="tag">${SAFE_KIND[f.k]}</span></h3>
      <p><b>${SAFE_WHY[f.reason] || esc(f.reason)}:</b> ${esc(f.detail || "")} <span class="muted">${safeWhen(f.at)}</span></p>
      <div class="chips"><button data-safe="dismiss" data-f="${f.id}">Dismiss</button><button data-safe="freeze" data-f="${f.id}">Freeze</button></div></div>`).join("")
    : `<div class="card"><p>Nothing flagged right now.</p></div>`;
  const holds = d.holds.length ? d.holds.map(h=>`<div class="card"><h3>${esc(h.name || h.t)} <span class="tag">${SAFE_KIND[h.k]}</span> <span class="tag">${h.status==="banned" ? "Banned" : "Frozen"}</span></h3>
      <p class="muted">Since ${safeWhen(h.since)}${h.status==="frozen" ? ` · ${h.pts} point${+h.pts===1?"":"s"} held back so far` : ""}</p>
      <div class="chips">${h.status==="frozen" ? `<button data-hold="unfreeze" data-k="${h.k}" data-t="${esc(h.t)}">Unfreeze</button><button data-hold="ban" data-k="${h.k}" data-t="${esc(h.t)}">Ban</button>` : (h.k==="member" ? `<button data-mem-open="${esc(h.t)}" data-adm-goto="members">Unban (restore or reset)…</button>` : `<button data-hold="unfreeze" data-k="${h.k}" data-t="${esc(h.t)}">Lift the ban</button>`)}</div></div>`).join("")
    : `<p class="muted">No frozen or banned accounts.</p>`;
  return intro + `<h3>Flagged</h3>` + flags + `<h3 style="margin-top:16px">Frozen and banned</h3>
    <p class="muted"><b>Frozen</b> accounts work as normal for their owner, so they aren’t tipped off. Behind the scenes their points, the points they give bars and acts, their Bar of the Month votes, follows and Going taps don’t count, and their new reviews are hidden from everyone else. A frozen bar or act also drops out of leaderboards and Bar of the Month. <b>Unfreeze</b> puts all of it on the records. <b>Ban</b> throws it away; a banned member’s check-ins are turned off and they’re told, and a banned bar or act stops earning points but keeps its page.</p>` + holds + banTiesHtml();
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-safe]"); if(!b || !isAdm()) return;
  const fr = b.dataset.safe==="freeze";
  if(fr && !confirm("Freeze this account? It keeps working as normal for them, but nothing it does counts on the records until you unfreeze or ban it. They aren’t told.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("admin_safety_flag", {p_flag:b.dataset.f, p_action:fr ? "freeze" : "dismiss"});
  if(error) toolNote("That didn’t work", toolErr(error)); else toolNote(fr ? "Frozen" : "Dismissed", fr ? "The account is frozen. It’s listed under Frozen and banned." : "The flag is cleared.");
  loadSafety();
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-hold]"); if(!b || !isAdm()) return;
  const ban = b.dataset.hold==="ban", kind = b.dataset.k;
  if(ban && !confirm(kind==="member" ? "Ban this member? Everything they’ve ever done (check-ins, reviews, points, votes, follows, and points they gave bars and acts) disappears from the app, their check-ins are turned off and they’re told. Nothing is deleted: open them under Admin → Members to unban and restore, or unban and reset." : "Ban this business? Points held back since the freeze are thrown away, and it stops earning points and appearing on leaderboards and in Bar of the Month. Its page and shows stay up. The owner is told.")) return;
  if(!ban && !confirm(b.dataset.banned ? "Unban and restore everything they did, exactly as it was?" : "Unfreeze? Everything held back is put on the records straight away.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("admin_hold", {p_kind:kind, p_target:b.dataset.t, p_action:ban ? "ban" : "unfreeze"});
  if(error) toolNote("That didn’t work", toolErr(error)); else toolNote(ban ? "Banned" : "Unfrozen", ban ? (kind==="member" ? "Everything they did is hidden and their check-ins are off. To undo it, open them under Admin → Members." : "Everything held back was thrown away.") : "Everything held back is now on the records.");
  loadSafety();
});
function adminReportsHtml(){
  const a = s.adm;
  if(a.rstate==="loading" || (a.reports==null && a.rstate!=="error")) return `<p class="muted" role="status">Loading…</p>`;
  if(a.rstate==="error") return `<div class="card"><p>Reports couldn’t be loaded.</p><button data-adm="reload">Try again</button></div>`;
  const snz = a.snoozed && a.snoozed.length ? foldCard("adm:snoozed", `⏰ Put off for later (${a.snoozed.length})`, false, a.snoozed.map(r=>`<div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><span><b>${RP_REASONS[r.reason] || esc(r.reason)}</b>${r.details ? ` · ${esc(r.details)}` : ""}<br><span class="muted">Comes back ${new Date(r.until).toLocaleString("en-GB",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</span></span><button data-rpsnz-back="${r.id}">Bring back now</button></div>`).join("")) : "";
  const ha = a.hoursAlerts && a.hoursAlerts.length ? `<div class="card" style="border-color:var(--accent)"><h3>🕐 Still there after closing (${a.hoursAlerts.length})</h3><p class="muted">Someone with automatic checking was still at these bars an hour after the closing time we list. The hours may be wrong (or it was a late lock-in). Open the bar to check or edit its hours.</p>${a.hoursAlerts.map(h=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:6px"><span><b>${esc(h.name)}</b> <span class="muted">${esc(h.area || "")}</span><br><span class="muted">Listed closing ${new Date(h.close).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})} · seen there after it ${h.times===1 ? "once" : h.times + " times"}, last on ${new Date(h.last).toLocaleString("en-GB",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</span></span><div class="chips"><button data-bar="${esc(h.venue)}">Open the bar</button><button class="cta" data-hral="fixed" data-v="${esc(h.venue)}">Hours updated</button><button data-hral="dismissed" data-v="${esc(h.venue)}">Hours are right</button></div></div>`).join("")}</div>` : "";
  if(!a.reports.length) return ha + `<div class="card"><p class="muted">No open reports.</p></div>` + snz;
  return ha + snz + `<p class="muted">Oldest first. “Fixed” means you corrected the problem; “Dismiss” means nothing was wrong or there’s nothing to do. The reporter isn’t notified either way.</p>` + a.reports.map(r=>{ const t = rpTarget(r.kind, r.target_id), busy = a.busy===r.id;
    return `<div class="card"><p class="tag">${r.kind==="site" ? "App or page" : RP_WHAT[r.kind] ? RP_WHAT[r.kind][0].toUpperCase() + RP_WHAT[r.kind].slice(1) : esc(r.kind)}</p><h3>${r.kind==="site" ? esc(r.target_id) : t ? t.name : esc(r.target_id) + " (no longer listed)"}</h3>
      <p><b>${RP_REASONS[r.reason] || esc(r.reason)}</b></p>${r.details ? `<p>${esc(r.details).replace(/\n/g,"<br>")}</p>` : ""}
      <p class="muted">From ${esc(r.reporter || "a user")} on ${new Date(r.created_at).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}${r.same_target>1 ? ` · ${r.same_target} open reports about this ${r.kind==="site" ? "page" : "listing"}` : ""}${r.device ? `<br>Device: ${esc(r.device)}` : ""}${r.reporter_username ? `<br>Display name: ${esc(r.reporter_username)}` : ""}</p>
      ${r.context ? `<details class="rp-what"><summary>Details sent with the report</summary>${rpCtxHtml(r.context)}</details>` : ""}
      <div class="chips">${t ? `<button ${t.attr}>Open it</button>` : ""}${r.reporter_id ? `<button data-rp-member="${r.reporter_id}">Look up the member</button>` : ""}<button class="cta" data-rpa="fixed" data-id="${r.id}" ${busy ? "disabled" : ""}>Fixed</button><button data-rpa="dismissed" data-id="${r.id}" ${busy ? "disabled" : ""}>Dismiss</button><button data-rpsnz="${r.id}" aria-expanded="${a.snzOpen===r.id}">⏰ Remind me later</button></div>${a.snzOpen===r.id ? `<div class="chips" role="group" aria-label="Bring this report back in"><span class="muted">Bring it back in:</span>${RP_SNOOZE.map(([h, l])=>`<button data-rpsnz-h="${h}" data-id="${r.id}" ${busy ? "disabled" : ""}>${l}</button>`).join("")}</div>` : ""}</div>`; }).join("");
}
const RP_SNOOZE = [[1, "1 hour"], [4, "4 hours"], [24, "Tomorrow"], [72, "3 days"], [168, "A week"], [720, "A month"]];
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-rpsnz]"), h = e.target.closest("[data-rpsnz-h]"), bk = e.target.closest("[data-rpsnz-back]");
  if(!(o || h || bk) || !isAdm()) return;
  if(o){ s.adm.snzOpen = s.adm.snzOpen===o.dataset.rpsnz ? null : o.dataset.rpsnz; render(true); return; }
  if(bk){ bk.disabled = true; const {error} = await sb.rpc("admin_unsnooze_report", {p_id:bk.dataset.rpsnzBack}); s.adm.msg = {text:error ? "That report couldn’t be brought back. Please try again." : "The report is back in the list."}; loadAdminReports(); return; }
  const id = h.dataset.id, hrs = +h.dataset.rpsnzH; s.adm.busy = id; render(true);
  const {error} = await sb.rpc("admin_snooze_report", {p_id:id, p_hours:hrs});
  s.adm.busy = null; s.adm.snzOpen = null;
  if(error){ s.adm.msg = {text:"That report couldn’t be put off. Please try again."}; render(true); return; }
  const lbl = (RP_SNOOZE.find(x=>x[0]===hrs) || [0, hrs + " hours"])[1].toLowerCase();
  s.adm.msg = {text:`Put off for ${lbl==="tomorrow" ? "a day" : lbl}. It comes back in the list then, and you’ll get a notification.`};
  loadAdminReports();
});
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-hral]"); if(!b || !isAdm()) return; b.disabled = true;
  const {error} = await sb.rpc("admin_resolve_hours_alert", {p_venue:b.dataset.v, p_status:b.dataset.hral});
  s.adm.msg = {text:error ? "That couldn’t be saved. Please try again." : b.dataset.hral==="fixed" ? "Marked as fixed." : "Noted: the hours are right."}; loadAdminReports(); });
async function loadAdminReports(){
  sb.rpc("admin_hours_alerts").then(({data})=>{ s.adm.hoursAlerts = data || []; if(s.tab==="admin" && !s.view) render(true); });
  sb.rpc("admin_snoozed_reports").then(({data})=>{ s.adm.snoozed = data || []; if(s.tab==="admin" && !s.view) render(true); });
  s.adm.rstate = "loading";
  const {data, error} = await sb.rpc("admin_reports");
  if(error){ s.adm.rstate = "error"; s.adm.reports = null; } else { s.adm.rstate = "ready"; s.adm.reports = (data || []).sort((x,y)=>x.created_at<y.created_at ? -1 : 1); }
  if(s.tab==="admin" && !s.view) render(true);
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-rpa]"); if(!b || !isAdm()) return;
  s.adm.busy = b.dataset.id; render(true);
  const {error} = await sb.rpc("resolve_report", {p_id:b.dataset.id, p_status:b.dataset.rpa});
  s.adm.busy = null;
  if(error) s.adm.msg = {text:"That report couldn’t be updated. Please try again."}; else { s.adm.reports = s.adm.reports.filter(r=>r.id!==b.dataset.id); s.adm.msg = {text:b.dataset.rpa==="fixed" ? "Marked as fixed." : "Report dismissed."}; }
  render(true);
});

/* ===== Search across everything: bars, acts, upcoming shows and taxis ===== */
const foldOf = remember(x => plain(x).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), 30000); // every name is compared again for each letter typed
const fold = x => foldOf(String(x || ""));
s.srq = "";
function openSearch(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "search"; s.id = null; render(false); const i = document.getElementById("sr-q"); if(i) i.focus(); }
function searchResults(){
  const q = fold(s.srq).trim(); if(q.length<2) return `<p class="muted">Type at least 2 letters. You can search by name, town or area, or what’s on, like “karaoke” or “quiz”.</p>`;
  const words = q.split(/\s+/), hit = (...xs) => { const h = xs.map(fold).join(" "); return words.every(w=>h.includes(w)); };
  const start = xs => fold(xs).startsWith(q) ? 0 : 1; // names that start with what was typed come first when we don't know what's near
  const bs = BAR_KEYS.filter(k=>hit(bars[k].name, bars[k].area, bars[k].dist, kindLabel(k), (bars[k].tags || []).map(t=>TAG_V[t]).join(" "))).sort((a,b)=>s.youSet ? kmTo(a)-kmTo(b) : start(bars[a].name)-start(bars[b].name) || AZ(bars[a].name, bars[b].name)).slice(0, 12);
  const as = acts.filter(a=>!a.removed && hit(a.name, a.act, (a.tags || []).map(t=>TAG_A[t]).join(" "))).slice(0, 10);
  const evs = events.filter(e=>!evPast(e) && hit(e.title, bars[e.bar] ? bars[e.bar].name : "", bars[e.bar] ? bars[e.bar].area : "", actsOf(e).map(id=>(acts.find(a=>a.id===id) || {}).name).join(" "))).sort(evOrder).slice(0, 15);
  const ts = TAXI_KEYS.filter(k=>taxis[k] && hit(taxis[k].name, taxis[k].area, taxis[k].dist, "taxi")).slice(0, 8);
  const sec = (title, n, rows) => n ? `<h2 style="font-size:18px;margin-top:12px">${title} (${n})</h2>` + rows : "";
  const row = (attr, name, sub) => `<button class="card" ${attr} style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(name)}<span style="flex:1;min-width:0;text-align:left"><b>${name}</b><br><span class="muted">${sub}</span></span></button>`;
  const out = sec("Places", bs.length, bs.map(k=>row(`data-bar="${k}"`, bars[k].name, kindLabel(k) + " · " + bars[k].area + (BPOS[k] ? awayBit(k) : ""))).join(""))
    + sec("Acts", as.length, as.map(a=>row(`data-act="${a.id}"`, a.name, a.act)).join(""))
    + sec("Shows coming up", evs.length, evs.map(e=>row(`data-show="${evKey(e)}"`, e.title, `${fmt(e.date)} · ${e.time} · ${bars[e.bar] ? bars[e.bar].name : ""}`)).join(""))
    + sec("Taxis", ts.length, ts.map(k=>row(`data-taxi="${k}"`, taxis[k].name, taxis[k].area)).join(""));
  return out ? out + addPromptHtml("Not what you were looking for?") : `<p class="muted">Nothing matches “${esc(s.srq.trim())}”. Try fewer letters, or another spelling: many places have Greek and English names.</p>` + addPromptHtml("Is it missing from Cyprus Nights?");
}
// One clear way in for anyone whose bar or act isn't listed yet (it goes to Admin → Suggested bars / New acts)
const addPromptHtml = (lead) => `<div class="card addprompt"><h3>➕ ${lead || "Can’t find a bar or act?"}</h3><p class="muted">Tell us about it, whether it’s your own business or a place you love. We check every suggestion before it appears.</p><div class="chips"><button class="cta" data-add>🍻 Suggest a bar</button><button data-addact>🎤 Suggest an act</button></div></div>`;
const searchView = () => `<button class="back" data-back>← Back</button><h1 style="font-size:26px">Search</h1>
  <label class="sr-only" for="sr-q">Search places, acts, shows and taxis</label><input type="search" id="sr-q" data-sq value="${esc(s.srq)}" placeholder="Bar, act, show, town…" autocomplete="off" enterkeyhint="search">
  <div id="sr-res" aria-live="polite">${searchResults()}</div>`;
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "sq" in t.dataset){ s.srq = t.value; const r = document.getElementById("sr-res"); if(r) r.innerHTML = searchResults(); } });
app.addEventListener("click", e=>{ if(e.target.closest("[data-search]")) openSearch(); });
const searchBtn = () => `<button class="searchbtn" data-search><span aria-hidden="true">🔍</span> Search places, acts, shows and taxis</button>`;

/* ===== Deals and happy hours: owners post short offers; followers hear about at most one a day per bar (deals, migration 025) ===== */
// DEALS: venue id -> [deal]. Guests are told how many deals there are, where and when, but not what they are: the database doesn't
// even send them the text (deals_teaser, migration 228). So signing in asks again.
const DEALS = {}; let DEALSOK = "", dealsAs = ""; // whose list has arrived, and whose was asked for last: "guest" or "member"
const dealsIn = () => !!DEALSOK && !(s.acct && DEALSOK==="guest");
const dealsAt = k => (DEALS[k] || []).filter(d=>d.title || !s.acct); // just signed in: the text is still on its way
async function loadDeals(){
  if(!sb) return;
  const {data:{session}} = await sb.auth.getSession(), as = dealsAs = session ? "member" : "guest";
  const {data, error} = await allRows(()=>as==="guest" ? sb.rpc("deals_teaser") : sb.from("deals").select("id,venue_id,title,details,from_date,to_date,start_time,end_time,weekdays,source,source_url,source_label").gte("to_date", TODAY).order("from_date").order("id"));
  if(as!==dealsAs) return; // signed in meanwhile: the full list is on its way
  if(error) return false;
  for(const k in DEALS) delete DEALS[k]; DEALSOK = as;
  (data || []).forEach(d=>{ (DEALS[d.venue_id] = DEALS[d.venue_id] || []).push(d); });
  for(const k in DEALS) DEALS[k].sort((a,b)=>(a.source==='listing') - (b.source==='listing')); // the bar's own deals always come first
  render(true);
}
/* Weekly deals (migration 191): weekdays 0 = Sunday ... 6 = Saturday, like getDay(); null = every day.
   source "listing" = added from a published page (Muse), with source_url; those have no codes and never notify anyone. */
const DDOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"], DOW_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const dowOf = day => new Date(day + "T12:00:00").getDay();
const dealOn = (d, day) => d.from_date<=day && d.to_date>=day && (!d.weekdays || d.weekdays.includes(dowOf(day)));
const daysTxt = w => { const o = w.slice().sort((a,b)=>((a+6)%7)-((b+6)%7)); return o.length===1 ? DOW_LONG[o[0]] : o.map(x=>DDOW[x]).join(", "); };
const dealNext = d => { for(let i=0;i<8;i++){ const x = addDays(TODAY, i); if(dealOn(d, x)) return x; } return null; };
const isListing = d => d.source==="listing";
const hmMin = t => { const [h, m] = String(t).split(":").map(Number); return h*60 + m; };
// The day a deal is running for right now, or null when it isn't on. Until 6am, or until the deal's own end when it runs past
// midnight, the night before comes first: a Friday 22:00–02:00 deal still works at 1am on Saturday. The database gives out and
// accepts codes by the same rule (_deal_day, migration 222).
const pastMid = d => !!d.start_time && hmMin(d.end_time) < hmMin(d.start_time);
const dealDay = d => { const m = nowMin(), cal = nowIso(), eve = addDays(cal, -1);
  return dealOn(d, eve) && m < Math.max(360, pastMid(d) ? hmMin(d.end_time) : 0) ? eve : dealOn(d, cal) ? cal : null; };
const dealNow = d => { const day = dealDay(d); if(!day || !d.start_time) return !!day;
  const m = nowMin(), a = hmMin(d.start_time), b = hmMin(d.end_time), late = day < nowIso(); // late: in the small hours of that night
  return pastMid(d) ? (late ? m < b : m >= a) : m >= a && m < b && (late || a >= 360); };
const dealsOn = (k, day) => dealsAt(k).filter(d=>dealOn(d, day));
function dealWhen(d){
  const t = d.start_time ? `${d.start_time}–${d.end_time}` : "all day";
  if(d.weekdays && d.weekdays.length) return `Every ${daysTxt(d.weekdays)}, ${t}${d.from_date>TODAY ? `, from ${fmt(d.from_date)}` : ""}${isListing(d) || d.to_date > addDays(TODAY, 120) ? "" : `, until ${fmt(d.to_date)}`}`;
  if(d.from_date===d.to_date) return `${d.from_date===TODAY ? "Today" : fmt(d.from_date)}, ${t}`;
  return `${d.from_date<=TODAY ? "Every day until" : fmt(d.from_date) + " to"} ${fmt(d.to_date)}, ${t}`;
}
const dealRow = d => `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>🍹 ${esc(d.title)}</b></span><span class="muted">${dealWhen(d)}</span>${d.details ? `<span>${esc(d.details)}</span>` : ""}</div>`;
function dealCode(k, d){
  if(isListing(d)) return `<span class="muted">Found on ${d.source_label ? esc(d.source_label) : "a published page"}${d.source_url ? ` · <a href="${esc(d.source_url)}" target="_blank" rel="noopener">Source</a>` : ""}. Not posted by the bar, so check with them before you go.</span>${contactBtns(k, true)}`;
  const o = (((s.perks[k] || {}).open) || []).find(x=>x.id===d.id) || {};
  const stats = o.claimed != null ? `<span class="muted">As the owner: ${o.claimed} code${o.claimed===1?"":"s"} given out · ${o.redeemed} used</span>` : "";
  return dealCodeMine(k, d, o) + stats;
}
function dealCodeMine(k, d, o){
  const day = dealDay(d);
  if(o.code && o.used && d.weekdays && day && cyDate(Date.parse(o.used) - 6*3600e3) < day) o = {}; // a weekly deal: a fresh code each night it's on
  if(o.code) return `<span class="perk-code" aria-label="Your code is ${o.code.split("").join(" ")}">${o.code}</span><span class="muted">${o.used ? `Used ${new Date(o.used).toLocaleDateString("en-GB",{day:"numeric", month:"short"})}. Each code works once.` : "Show this code to the staff to get the deal. It works once."}</span>`;
  if(!day && d.from_date > TODAY) return `<span class="muted">Starts ${shortDay(d.from_date)}. Come back then for your one-time code.</span>`;
  if(!day){ const n = dealNext(d); return `<span class="muted">${n ? `On again ${n===addDays(TODAY, 1) ? "tomorrow" : DOW_LONG[dowOf(n)]}. Come back then for your one-time code.` : "Not on today."}</span>`; }
  return `<button class="cta" data-perk="${d.id}" data-v="${k}" style="align-self:flex-start">${s.acct ? "Get my one-time code" : "Sign in to get your one-time code"}</button>`;
}
function regDealRow(k, d){
  const p = s.perks[k] || {}, locked = !p.regular;
  const x = {id:d.id, from_date:d.from, to_date:d.to, start_time:d.start, end_time:d.end, weekdays:d.weekdays};
  const base = `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>👑 ${esc(d.title)}</b> <span class="tag">Regulars only</span></span><span class="muted">${dealWhen(x)}</span>${d.details ? `<span>${esc(d.details)}</span>` : ""}`;
  const stats = p.owner ? `<span class="muted">As the owner: ${d.claimed} code${d.claimed===1?"":"s"} given out · ${d.redeemed} used</span>` : "";
  const tail = locked ? `<span class="muted"><span aria-hidden="true">🔒</span> Only ${esc(bars[k].name)}’s Regulars can get a code. Verify visits here on 3 different nights, each within 30 days of the last, to become one.</span>`
    : dealCodeMine(k, x, {code:d.code, used:d.used});
  return base + tail + stats + `</div>`;
}
// Guests: how many deals there are, never what they are. Signing in to see them is the hook, and it must be clear that it's free.
const dealLock = (list, when) => { const on = list.filter(x=>dealNow(x[1])).length;
  return `<p>${list.length ? `<span aria-hidden="true">🔒</span> <b>${nTxt(list.length, "deal", "deals")}</b> at ${nTxt(new Set(list.map(x=>x[0])).size, "place", "places")} here${when}${on ? `, ${on} on right now` : ""}.` : "Bars post happy hours and offers here."}</p>
    <p class="muted">A Cyprus Nights account is free, always. Sign in to see every deal, get your one-time codes and hear about new deals near you.</p>
    <button class="cta" data-acct="open" style="align-self:flex-start">Sign in free to see the deals</button>`; };
const dealsCard = k => { barExtras(k); const pub = dealsAt(k), regs = (((s.perks[k] || {}).deals) || []).filter(d=>d.title || !s.acct); if(!pub.length && !regs.length) return "";
  if(!s.acct){ const n = pub.length + regs.length; // guests: how many, not what
    return `<div class="card"><h3>Deals</h3><p><span aria-hidden="true">🔒</span> <b>${esc(bars[k].name)} has ${nTxt(n, "deal", "deals")}</b>.</p><p class="muted">A Cyprus Nights account is free, always. Sign in to see ${n===1 ? "it" : "them"} and get your one-time code.</p><button class="cta" data-acct="open" style="align-self:flex-start">Sign in free to see ${n===1 ? "the deal" : "the deals"}</button></div>`; }
  return `<div class="card"><h3>Deals</h3>${pub.map(d=>dealRow(d).replace(/<\/div>$/, dealCode(k, d) + "</div>")).join("")}${regs.map(d=>regDealRow(k, d)).join("")}${pub.some(d=>!isListing(d)) ? `<p class="muted">Deals from the bar work once per person, with a one-time code (weekly deals: once each time they’re on). Get yours here and show it to the staff.</p>` : ""}</div>`; };
s.dl = {title:"", details:"", from:"", to:"", timed:false, start:"18:00", end:"20:00", err:"", busy:false, weekly:false, days:[]};
const DLERR = {same_deal:"This deal is already on your page: same name, days and times. To change it, end the old one first.", bad_title:"Please give the deal a short title (3 to 80 characters).", bad_dates:"Please pick dates from today, starting within the next 60 days: up to 30 days for a one-off deal, or up to a year for a weekly one.", no_days:"Please pick at least one day of the week that falls between those dates.", bad_times:"Please give a start and end time that are different.", too_many:"You’ve used all your deal slots. End a deal first, or buy another slot in the Business shop on your dashboard."};
function dealsTab(k){
  const f = s.dl; if(!f.from) f.from = TODAY; if(!f.to || f.to<f.from) f.to = f.weekly ? addDays(f.from, 365) : f.from;
  if(!f.weekly && f.to > addDays(f.from, 30)) f.to = f.from;
  const mine = dealsAt(k); barExtras(k); const perks = ((s.perks[k] || {}).deals || []);
  return `<p class="muted">Post a short offer, like “2-for-1 cocktails 6–8pm”, or a weekly one like a happy hour every Thursday. It shows on your page, in the Deals list and in the Events list. Each person gets a one-time code to show your staff, so every deal is used once per person. People who follow you get a notification, at most once a day.</p>
    <label class="fl" for="dl-t">Deal</label><input type="text" id="dl-t" data-dl="title" maxlength="80" value="${esc(f.title)}" placeholder="e.g. 2-for-1 cocktails">
    <label class="fl" for="dl-d">Details (optional)</label><textarea id="dl-d" data-dl="details" rows="2" maxlength="300" placeholder="e.g. House cocktails only, at the bar">${esc(f.details)}</textarea>
    <div style="display:flex;gap:10px"><div style="flex:1"><label class="fl" for="dl-f">From</label><input type="date" id="dl-f" data-dl="from" value="${f.from}" min="${TODAY}" max="${addDays(TODAY, 60)}"></div><div style="flex:1"><label class="fl" for="dl-u">Until</label><input type="date" id="dl-u" data-dl="to" value="${f.to}" min="${f.from}" max="${addDays(f.from, f.weekly ? 366 : 30)}"></div></div>
    <label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="checkbox" data-dl="weekly" ${f.weekly ? "checked" : ""} style="width:22px;height:22px">Repeat every week on certain days (like a happy hour)</label>
    ${f.weekly ? `<div class="chips" role="group" aria-label="Days of the week">${[1,2,3,4,5,6,0].map(x=>`<button type="button" data-dlday="${x}" aria-pressed="${f.days.includes(x)}" class="${f.days.includes(x) ? "on" : ""}">${f.days.includes(x) ? "✓ " : ""}${DDOW[x]}</button>`).join("")}</div><p class="muted" style="margin-top:4px">It runs every ${f.days.length ? daysTxt(f.days) : "week on the days you pick"} until the “Until” date (up to a year), or until you end it.</p>` : ""}
    <label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="checkbox" data-dl="timed" ${f.timed ? "checked" : ""} style="width:22px;height:22px">Only at certain times each day</label>
    <label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="checkbox" data-dl="regs" ${f.regs ? "checked" : ""} style="width:22px;height:22px">👑 Only for my Regulars (each Regular gets a one-time code)</label>
    ${f.timed ? `<div style="display:flex;gap:10px"><div style="flex:1"><label class="fl" for="dl-s">From</label><input type="time" id="dl-s" data-dl="start" value="${f.start}"></div><div style="flex:1"><label class="fl" for="dl-e">Until</label><input type="time" id="dl-e" data-dl="end" value="${f.end}"></div></div>` : ""}
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-dla="post" data-v="${k}" style="margin-top:10px" ${f.busy ? "disabled" : ""}>${f.busy ? "Posting…" : "Post deal"}</button>
    <h3 style="margin-top:16px">Your deals</h3>${mine.length || perks.length ? mine.map(d=>{ const o = (((s.perks[k] || {}).open) || []).find(x=>x.id===d.id); return `<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${esc(d.title)}</b><br><span class="muted">${dealWhen(d)}${isListing(d) ? ` · added by Cyprus Nights from ${d.source_url ? `<a href="${esc(d.source_url)}" target="_blank" rel="noopener">${d.source_label ? esc(d.source_label) : "a published page"}</a>` : "a published page"}. Remove it if it’s wrong or no longer on; we won’t add it back` : ""}${o && o.claimed != null ? ` · ${o.claimed} code${o.claimed===1?"":"s"} given out, ${o.redeemed} used` : ""}</span></span><button data-dla="end" data-v="${d.id}" ${isListing(d) ? `data-listing="1"` : ""}>${isListing(d) ? "Remove" : "End it now"}</button></div>`; }).join("")
      + perks.map(d=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>👑 ${esc(d.title)}</b><br><span class="muted">Regulars-only deal · ${dealWhen({from_date:d.from, to_date:d.to, start_time:d.start, end_time:d.end, weekdays:d.weekdays})}${d.claimed != null ? ` · ${d.claimed} code${d.claimed===1?"":"s"} given out, ${d.redeemed} used` : ""}</span></span><button data-dla="end" data-v="${d.id}">End it now</button></div>`).join("") : `<p class="muted">No deals running.</p>`}
    <h3 style="margin-top:16px">Check a deal code</h3><p class="muted">Every deal works with a one-time code. When someone shows you their code, type it here. Each code works once.</p>
    <div class="row" style="gap:8px;align-items:flex-end"><div style="flex:1"><label class="fl" for="pc-in">Code</label><input type="text" id="pc-in" data-pcin maxlength="10" autocapitalize="characters" autocomplete="off" value="${esc(s.pc.code)}" placeholder="e.g. K7M2QX"></div><button class="cta" data-pccheck="${k}" ${s.pc.busy ? "disabled" : ""}>Check code</button></div>
    ${s.pc.msg ? `<p role="status" style="margin-top:8px">${s.pc.msg}</p>` : ""}
    ${ongoingPerksTool(k)}`;
}
s.pc = {code:"", msg:"", busy:false};
app.addEventListener("input", e=>{ if(e.target.dataset && "pcin" in e.target.dataset){ s.pc.code = e.target.value; s.pc.msg = ""; } });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-pccheck]"); if(!b || s.pc.busy) return;
  const code = s.pc.code.trim(); if(!code){ s.pc.msg = "Type the code first."; render(true); return; }
  s.pc.busy = true; render(true);
  const {data, error} = await sb.rpc("redeem_perk", {p_venue:b.dataset.pccheck, p_code:code});
  s.pc.busy = false;
  if(error){ const x = Object.keys(PERK_ERR).find(z=>(error.message || "").includes(z)); s.pc.msg = "✗ " + (x ? PERK_ERR[x] : "That didn’t work. Please try again."); }
  else if(data.ok){ s.pc.msg = `✓ Valid! <b>${esc(data.title)}</b> for ${esc(data.name)}. The code is now used.`; s.pc.code = ""; barExtras(b.dataset.pccheck, true); }
  else s.pc.msg = `✗ This code was already used on ${new Date(data.used).toLocaleString("en-GB",{day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})} (${esc(data.title)}, ${esc(data.name)}).`;
  render(true);
});
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "dl" in t.dataset){ const f = s.dl, n = t.dataset.dl; f[n] = n==="timed" || n==="regs" || n==="weekly" ? t.checked : t.value; f.err = ""; if(n==="weekly") f.to = f.weekly ? addDays(f.from || TODAY, 365) : f.from; if(n==="timed" || n==="from" || n==="weekly") render(true); } });
app.addEventListener("click", e=>{ const b = e.target.closest("button[data-dlday]"); if(!b) return; const x = +b.dataset.dlday, f = s.dl;
  f.days = f.days.includes(x) ? f.days.filter(y=>y!==x) : f.days.concat(x); f.err = ""; render(true); });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-dla]"); if(!b) return; const f = s.dl;
  if(b.dataset.dla==="end"){ if(!confirm(b.dataset.listing ? "Remove this deal? We found it on a published page; it disappears from your page and we won’t add it back." : "End this deal now? It disappears from your page, and your followers are told it’s no longer on.")) return; b.disabled = true; const {error} = await sb.rpc("end_deal", {p_id:b.dataset.v}); if(error){ toolNote("Couldn’t end the deal", toolErr(error)); render(true); return; } await loadDeals(); toolNote("Deal ended", "It’s no longer on your page. If it was running or still to come, your followers have been told it isn’t on any more."); render(true); return; }
  if(f.busy) return; const k = b.dataset.v;
  if(f.title.trim().length<3){ f.err = DLERR.bad_title; render(true); return; }
  if(f.weekly && !f.days.length){ f.err = "Please pick at least one day of the week."; render(true); return; }
  f.busy = true; render(true);
  const regs = !!f.regs;
  const {error} = await sb.rpc("post_deal", {p_venue:k, p_title:f.title.trim(), p_details:f.details.trim(), p_from:f.from, p_to:f.to, p_start:f.timed ? f.start : null, p_end:f.timed ? f.end : null, p_regulars:regs, p_weekdays:f.weekly ? f.days : null});
  f.busy = false;
  if(error){ const x = Object.keys(DLERR).find(z=>(error.message || "").includes(z)); f.err = x ? DLERR[x] : toolErr(error); render(true); return; }
  s.dl = {title:"", details:"", from:"", to:"", timed:false, start:"18:00", end:"20:00", err:"", busy:false, weekly:false, days:[]};
  if(regs){ toolNote("Perk posted", "Your Regulars can now see it on your page and get a one-time code each. Your current Regulars have been told."); barExtras(k, true); render(true); return; }
  toolNote("Deal posted", "Your deal is live on your page, in the Deals list and in the Events list. Your followers have been told, unless you posted another deal in the last 24 hours."); await loadDeals(); render(true);
});
// One deal in a list: tap it for the bar's page, with the bar's contact buttons below it
const dealPick = (k, inner) => `<div class="card" style="gap:0"><button class="dealpick" data-bar="${k}">${inner}</button>${contactBtns(k)}</div>`;
// "Deals" on the Events list, for the chosen night
function tnDealsHtml(d){
  const here = new Set(visAll().filter(barOk)), list = Object.keys(DEALS).filter(k=>here.has(k) && bars[k]).flatMap(k=>dealsOn(k, d).map(x=>[k, x]));
  if(!list.length) return "";
  if(!s.acct) return foldCard("tn:deals", `Deals (${list.length})`, true, dealLock(list, d===TODAY ? "" : " that night"));
  list.sort((a,b)=>(kmTo(a[0]) - kmTo(b[0])) || AZ(bars[a[0]].name, bars[b[0]].name));
  return foldCard("tn:deals", `Deals (${list.length})`, true, list.map(([k,x])=>dealPick(k, `<b>🍹 ${esc(x.title)}</b><span class="muted">${bars[k].name} · ${x.start_time ? x.start_time + "–" + x.end_time : "all day"}</span>${x.details ? `<span>${esc(x.details)}</span>` : ""}`)).join(""));
}

/* ===== Deals list (List → Deals): every deal near you, nearest first, for today, tomorrow or the next 7 days.
   Uses the map's district or drawn area, like the other lists. A bar's own deals and deals found on published pages both show;
   the second kind is labelled with its source. ===== */
s.dlw = "today";
function dealsListView(){
  const here = inDist(), when = s.dlw, days = when==="today" ? [TODAY] : when==="tomorrow" ? [addDays(TODAY, 1)] : [0,1,2,3,4,5,6].map(i=>addDays(TODAY, i));
  const list = Object.keys(DEALS).filter(k=>here.has(k) && bars[k]).flatMap(k=>dealsAt(k).filter(d=>days.some(x=>dealOn(d, x))).map(d=>[k, d]));
  list.sort((a,b)=>(dealNow(b[1]) - dealNow(a[1])) || (kmTo(a[0]) - kmTo(b[0])) || (isListing(a[1]) - isListing(b[1])) || AZ(bars[a[0]].name, bars[b[0]].name));
  const chip = (k, l) => `<button data-dlw="${k}" aria-pressed="${when===k}" class="${when===k ? "on" : ""}">${l}</button>`;
  const row = ([k, d]) => dealPick(k, `<span><b>🍹 ${esc(d.title)}</b>${dealNow(d) ? ` <span class="tag">On now</span>` : ""}${isListing(d) ? ` <span class="tag">From a published page</span>` : ""}</span>
    <span>${bars[k].name} <span class="muted">· ${bars[k].area || ""}${BPOS[k] ? awayBit(k) : ""}</span></span>
    <span class="muted">${dealWhen(d)}</span>${d.details ? `<span>${esc(d.details)}</span>` : ""}`);
  const whenChips = `<div class="chips" role="group" aria-label="When">${chip("today","Today")}${chip("tomorrow","Tomorrow")}${chip("week","Next 7 days")}</div>`;
  if(!dealsIn() && DATA==="ready") return head() + distChips(true) + whenChips + late("deals", loadDeals, "the deals");
  // Guests see how many deals there are, but not what they are: signing in is the hook.
  if(!s.acct) return head() + distChips(true) + whenChips + `<div class="card" style="gap:8px"><h2>Sign in free to see the deals</h2>${dealLock(list, "")}</div>`;
  return head() + distChips(true) + whenChips
    + `<p class="muted">${list.length ? `${nTxt(list.length, "deal", "deals")}${s.youSet ? ", nearest to the blue “You” marker first." : "." + nearBtn()}` : "No deals listed here for then yet."} Deals posted by the bar come with a one-time code on the bar’s page. Deals marked “From a published page” were found by Cyprus Nights on the bar’s own website or social pages: check with the bar before you go.</p>`
    + list.map(row).join("");
}
app.addEventListener("click", e=>{ const b = e.target.closest("button[data-dlw]"); if(!b) return; s.dlw = b.dataset.dlw; render(true); });

/* ===== Plans with friends: the owner shares a link; friends open it, tap "I'm in", and hear about changes ===== */
s.sp = null; // the shared plan being looked at: {id, k, state, d, busy, err}
s.joined = [];
async function loadJoined(){ if(!sb || !s.acct){ s.joined = []; return; } const {data, error} = await sb.rpc("my_joined_plans"); if(!error) s.joined = data || []; }
function openShared(id, k){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "splan"; s.id = id + "|" + (k || ""); s.sp = null; render(false); }
async function loadShared(){
  const [id, k] = s.id.split("|");
  const {data, error} = await sb.rpc("get_shared_plan", {p_id:id, p_token:k || null});
  if(s.view!=="splan" || !s.id.startsWith(id)) return;
  if(error && netErr(error)) return false;
  s.sp = error ? {id, k, state:"gone"} : {id, k, state:"ready", d:data};
  if(!error) for(const st of (data.stops || [])) if(st.bar && !bars[st.bar]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", st.bar).maybeSingle(); if(v) addVenueRow(v); }
  render(true);
}
function sharedPlanView(){
  const back = `<button class="back" data-back>← Back</button>`;
  if(!s.sp || s.sp.id!==s.id.split("|")[0]) return back + late("splan:" + s.id, loadShared, "the plan");
  const sp = s.sp;
  if(sp.state==="gone") return back + `<div class="card"><h2>This plan isn’t available</h2><p class="muted">It may have been deleted, or its owner stopped sharing it. Ask them for a new link.</p></div>`;
  const d = sp.d, stops = (d.stops || []).filter(x=>bars[x.bar]), tx = d.taxi && taxis[d.taxi], night = nightOf();
  const evs = stops.map(x=>x.ev && events.find(e=>e.id===x.ev)).filter(e=>e && !evPast(e)), notGoing = evs.filter(e=>!s.going.has(e.id));
  const list = stops.length ? stops.map((x,i)=>{ const e = x.ev && events.find(z=>z.id===x.ev);
    return `<div class="card" style="flex-direction:row;gap:12px;align-items:flex-start"><span class="tag" style="font-size:18px">${i+1}</span><span style="flex:1;min-width:0"><b>${esc(x.time)}</b> · <button class="lnk" data-bar="${x.bar}">${bars[x.bar].name}</button><br><span class="muted">${bars[x.bar].area}</span>${e ? `<br>🎵 ${showLink(e)} <span class="muted">· ${e.time}</span>` : ""}</span></div>`; }).join("") : `<div class="card"><p class="muted">No stops yet.</p></div>`;
  let act = "";
  if(d.is_owner) act = `<p>This is your plan.</p><button class="cta" data-spl="edit">Open it in the planner</button>`;
  else if(d.is_member) act = `<p><b>✓ You’re in.</b> You’ll get a notification if ${esc(d.owner || "the planner")} changes the date, the stops or the taxi.</p><div class="chips">${notGoing.length ? `<button class="cta" data-spl="going">＋ Going to ${notGoing.length===1 ? "the show" : `all ${notGoing.length} shows`}</button>` : ""}<button data-spl="leave">Leave this plan</button></div>`;
  else act = `<p class="muted">Tap “I’m in” to join. ${esc(d.owner || "The planner")} sees your display name, and you’ll hear if the plan changes.</p><button class="cta" data-spl="join" ${sp.busy ? "disabled" : ""}>${s.acct ? (sp.busy ? "Joining…" : "I’m in") : "Sign in to say I’m in"}</button>`;
  const th = PLAN_THEMES[d.theme] ? d.theme : null;
  return back + `<div class="${th ? "pth pth-" + th : ""}"><p class="tag">${th ? PLAN_THEMES[th][1] + " " : ""}${d.date<night ? "This night has passed" : d.date===night ? "Tonight" : "Night out"}</p><h1 style="font-size:26px">${esc(d.name)}</h1><p class="muted">${fmtLong(d.date)} · planned by ${esc(d.owner || "a Cyprus Nights user")}</p></div>
    <div class="card">${act}${sp.err ? `<p role="alert" style="color:var(--accent)">${sp.err}</p>` : ""}${s.clash && s.clash.from==="join" ? clashHtml(s.clash) : ""}</div>
    <h2 style="font-size:20px">The night</h2>${list}
    ${tx ? `<div class="card"><h3>Getting home</h3><p><button class="lnk" data-taxi="${d.taxi}">🚕 ${tx.name}</button></p>${tx.tel ? `<a class="callbtn" href="tel:${tx.tel}" data-tap="call" data-tapfor="taxi:${d.taxi}">Call ${tx.phone}</a>` : ""}<p class="muted">Never drink and drive.</p></div>` : ""}
    ${whoGoingCard(d.owner, d.members || [], d.is_owner)}`;
}
const SPERR = {own_plan:"This is your own plan.", too_many:"This plan already has the most people it can have (30).", not_found:"This plan isn’t shared any more. Ask for a new link."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-spl]"); if(!b || s.view!=="splan" || !s.sp || !s.sp.d) return; const sp = s.sp, v = b.dataset.spl;
  if(v==="join"){
    if(!s.acct){ goLogin(); return; }
    sp.busy = true; sp.err = ""; render(true);
    const {error} = await sb.rpc("join_plan", {p_id:sp.id, p_token:sp.k || null});
    sp.busy = false;
    if(error && /plan_clash/.test(error.message || "")){ await openClash("join", sp.d.date, sp.id); return; }
    if(error){ const k = Object.keys(SPERR).find(x=>(error.message || "").includes(x)); sp.err = k ? SPERR[k] : "We couldn’t add you. Please try again."; render(true); return; }
    await loadJoined(); s.sp = null; toolNote("You’re in!", "We’ve told the planner. You’ll get a notification if the plan changes. Tap “Going” on the shows to get a reminder before each one."); render(true); return;
  }
  if(v==="leave"){ if(!confirm("Leave this plan? You won’t hear about changes any more.")) return; await sb.rpc("leave_plan", {p_id:sp.id}); await loadJoined(); s.sp = null; render(true); return; }
  if(v==="edit"){ const x = s.plans.find(z=>z.id===sp.id); if(x){ s.stack.pop(); s.view = null; openPlanner({...JSON.parse(JSON.stringify(x)), autoName:false, dirty:false}); } return; }
  if(v==="going"){
    b.disabled = true; let n = 0;
    for(const st of sp.d.stops || []){ const ev = st.ev && events.find(z=>z.id===st.ev); if(!ev || evPast(ev) || s.going.has(ev.id)) continue;
      const {data, error} = await sb.rpc("set_going", {p_event:ev.id, p_on:true}); if(!error){ s.going.set(ev.id, data && data.remind_at); GOING[ev.id] = (GOING[ev.id] || 0) + 1; n++; } }
    toolNote(n ? "You’re going!" : "Couldn’t update", n ? `We’ll remind you an hour before ${n===1 ? "the show" : "each show"}.` : "Something went wrong. Please try again."); render(true);
  }
});
// In the planner: invite friends, see who's in, stop sharing
async function loadPlanShare(p){
  if(!p || !p.id || p.shareState==="loading" || (p.shareState && Date.now() - (p.shareAt || 0) < 30000)) return;
  if(!p.shareState) p.shareState = "loading"; p.shareAt = Date.now();
  const {data} = await sb.rpc("get_shared_plan", {p_id:p.id, p_token:null});
  const was = JSON.stringify(p.members || null) + p.shared;
  p.shareState = "ready"; p.shared = !!(data && data.shared); p.members = data ? data.members || [] : [];
  if(s.plan===p && (s.view==="plan" || s.view==="myplan") && was !== JSON.stringify(p.members) + p.shared) render(true);
}
// Who's going on a plan: display names only (usernames), never real names
function whoGoingCard(owner, members, meOwner){
  const me = s.acct && s.acct.username, rows = [[owner || "A Cyprus Nights member", "planner"]].concat(members.map(n=>[n || "A Cyprus Nights member", ""]));
  return `<div class="card"><h3>Who’s going (${rows.length})</h3><ul class="whogo">${rows.map(([n, r], i)=>`<li>${thumbSpan(n, 28)}<span><b>${whoNm(n)}</b>${r ? ` <span class="muted">· planner</span>` : ""}${tagLn(n)}${(i===0 ? meOwner : !meOwner && me && n===me) ? ` <span class="muted">· you</span>` : ""}</span></li>`).join("")}</ul><p class="muted">Shown by display name only.</p>${planBonusNote()}</div>`;
}
// Who's going on your own plan, kept up to date (re-read at most every 30 seconds while the page is open)
function planWhoHtml(p){
  if(!s.acct || !p.id) return "";
  loadPlanShare(p); if(!p.shareState || p.shareState==="loading") return "";
  return whoGoingCard(s.acct.username, p.members || [], true);
}
function planFriendsHtml(p, noWho){
  if(!s.acct) return "";
  if(!p.id) return `<div class="card"><h3>Friends</h3><p class="muted">Save your plan first, then you can invite friends to it with a link.</p></div>`;
  loadPlanShare(p); if(!p.shareState || p.shareState==="loading") return "";
  const m = p.members || [];
  return (noWho ? "" : whoGoingCard(s.acct.username, m, true)) + `<div class="card"><h3>Invite friends</h3><p class="muted">${p.shared ? "Anyone with your link can see this plan and tap “I’m in”. They hear about changes to the date, stops and taxi." : "Send friends a link to this plan. They can tap “I’m in” and will hear about any changes."}</p>
    <div class="chips"><button class="cta" data-pfr="invite">${p.shared ? "↗ Send the link again" : "↗ Invite friends"}</button>${p.shared ? `<button data-pfr="stop">Stop sharing</button>` : ""}</div>${planSendHtml(p)}</div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-pfr]"); if(!b || (s.view!=="plan" && s.view!=="myplan") || !s.plan || !s.plan.id) return; const p = s.plan;
  if(b.dataset.pfr==="invite"){
    if(p.dirty){ toolNote("Save first", "Please save your changes first, so friends see the latest plan."); render(true); return; }
    b.disabled = true; const {data, error} = await sb.rpc("share_plan", {p_id:p.id});
    if(error){ toolNote("Couldn’t share", "We couldn’t make a link. Please try again."); render(true); return; }
    p.shared = true; render(true);
    shareIt(plain(p.name), `${plain(p.name)}, ${fmtLong(p.date)}. Are you in? Open the plan:`, siteUrl("plan=" + p.id + "&k=" + data)); return;
  }
  if(b.dataset.pfr==="stop"){ if(!confirm("Stop sharing? The old link stops working, and everyone who joined is removed from the plan.")) return;
    await sb.rpc("unshare_plan", {p_id:p.id}); p.shared = false; p.members = []; render(true); }
});
app.addEventListener("click", e=>{ const b = e.target.closest("[data-spopen]"); if(b) openShared(b.dataset.spopen, ""); });
/* One plan per night: saving or joining a plan on a night you already have one asks you to pick (migration 142) */
s.clash = null;
async function openClash(from, date, except){
  const {data} = await sb.rpc("plan_clash", {p_date:date, p_except:except || null});
  s.clash = {from, date, list:data || []}; render(true);
  const el = document.getElementById("clash"); if(el) el.scrollIntoView({block:"center"});
}
function clashHtml(c){
  const x = c.list[0]; if(!x) return "";
  const what = c.from==="save" ? "save this plan" : "join this plan";
  return `<div class="cxbox" id="clash" role="alert"><h3>📅 You already have a plan that night</h3>
    <p>${x.own ? `Your plan “${esc(x.name)}”` : `“${esc(x.name)}” by ${esc(x.owner || "a friend")}, which you’ve joined,`} is on ${fmtLong(c.date)} too. You can only have one plan a night, so pick one.</p>
    <button class="cta" data-clash="drop">${x.own ? `Delete “${esc(x.name)}” and ${what}` : `Leave “${esc(x.name)}” and ${what}`}</button>
    <button data-clash="keep">Keep “${esc(x.name)}”</button>${c.from==="save" ? `<p class="muted">Or pick a different night for this plan.</p>` : ""}</div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-clash]"); if(!b || !s.clash) return; const c = s.clash, x = c.list[0];
  if(b.dataset.clash==="keep"){ s.clash = null; render(true); return; }
  if(x.own && !confirm(`Delete your plan “${x.name}”? Anyone who joined it is told it’s off.`)) return;
  b.disabled = true;
  const {error} = await sb.rpc(x.own ? "delete_plan" : "leave_plan", {p_id:x.id});
  if(error){ b.disabled = false; toolNote("Couldn’t do that", "Please try again."); render(true); return; }
  await Promise.all([loadPlans(), loadJoined()]);
  c.list.shift(); if(c.list.length){ render(true); return; }
  s.clash = null; render(true);
  const again = document.querySelector(c.from==="save" ? '[data-plan="save"]' : '[data-spl="join"]'); if(again) again.click();
});
// Group bonus: shown on a plan's page
const planBonusNote = () => `<p class="muted">🤝 <b>Group bonus:</b> each stop counts on its own. If 2 or more of you verify a stay at the same stop, everyone who made it there gets +50% for each extra person (up to +300%) on their points at that stop: the check-in, time spent there and reviews. So if 5 of you make the first two stops but only 2 reach the last, the last stop’s bonus is for those 2. It’s added the next morning, and a review you write later, up to 7 days after the night, gets the bonus too.</p>`;
// From a notification or ?myplan=: your own plan opens in the planner, a plan you joined opens read-only
function openMyPlan(id){
  const x = s.plans.find(z=>z.id===id);
  if(x) showMyPlan(id); else openShared(id, "");
}

/* ===== My business: a dashboard at the top of the owner's own bar or act page ===== */
s.ui = {upd:null, se:null, cp:null, rr:null, shimg:null};
// Businesses this account runs (verified claims only; admins see their usual tools on other profiles)
const myBiz = () => !s.acct ? [] : [
  ...Object.keys(s.owner || {}).filter(k=>s.owner[k]==="verified" && bars[k]).map(k=>({kind:"venue", id:k, name:bars[k].name})),
  ...Object.keys(s.aown || {}).filter(id=>s.aown[id]==="verified" && acts.some(a=>a.id===id)).map(id=>({kind:"act", id, name:acts.find(a=>a.id===id).name})),
  ...Object.keys(s.town || {}).filter(k=>s.town[k]==="verified" && taxis[k]).map(k=>({kind:"taxi", id:k, name:taxis[k].name}))];
const VIEW_OF = {venue:"bar", act:"act", taxi:"taxi"};
const ownsIt = (kind, id) => (kind==="venue" ? s.owner : kind==="act" ? s.aown : s.town)[id]==="verified";
const canManage = (kind, id) => !!s.acct && (ownsIt(kind, id) || isAdm());
const inDash = (view, id) => s.manage===view + ":" + id && canManage(view==="bar" ? "venue" : view, id);
// On a public page, owners (and admins) get one button to their dashboard instead of the tools
function manageCard(kind, id){
  if(!canManage(kind, id)) return "";
  const own = ownsIt(kind, id), other = !own && claimedByOther(kind==="venue" ? "b" : kind==="act" ? "a" : "t", id);
  return (other ? verifiedBadge("This profile is claimed and verified by its owner") : "") + `<div class="card" style="border:2px solid var(--accent);flex-direction:row;align-items:center;gap:12px;flex-wrap:wrap"><span style="flex:1;min-width:180px">${own ? `<b>You run this page.</b> Your shows, ${kind==="venue" ? "deals, " : ""}requests, stats and profile settings are in your dashboard.` : `<b>Admin.</b> Edit this profile${kind==="taxi" ? "" : " and its shows"} in the admin tools.`}</span><button class="cta" data-biz="manage" data-kind="${kind}" data-v="${esc(id)}">${own ? "💼 Open your dashboard" : "🛠 Admin tools"}</button></div>`;
}
function regDashCard(id){
  barExtras(id); const r = s.regs[id]; if(!r) return "";
  return foldCard("dash:regs", `👑 Your Regulars (${r.count})`, false, `<p><b>${r.count}</b> Regular${r.count===1?"":"s"} right now</p><p class="muted">A Regular has verified visits here on 3 different nights, each within 30 days of the last. They stop being a Regular if they don’t check in for 30 days. You only see how many, plus the display names of Regulars who chose to be listed${(r.names || []).length ? `: ${r.names.map(esc).join(", ")}` : ""}. A challenge is a good way to turn visitors into Regulars.</p>`);
}
s.chf = {nights:3, reward:20, places:20, days:30, busy:false, err:""};
function chalToolCard(id){
  barExtras(id); const c = s.chals[id], f = s.chf; if(!c) return foldCard("dash:chal", "🏁 Challenges", false, late("x:" + id, ()=>loadExtras(id), "your challenges"));
  const cost = f.reward * f.places, avail = c.available == null ? 0 : c.available, run = c.running || [];
  const opt = (k, lo, hi, step) => { let o = ""; for(let v = lo; v <= hi; v += step) o += `<option value="${v}"${+f[k]===v ? " selected" : ""}>${v}</option>`; return o; };
  const row = x => `<li><b>${x.nights} nights → +${x.reward} points</b> · ${x.done} of ${x.places} finished · ${x.active ? `ends ${shortDay(x.ends_at)} <button data-chal="end" data-id="${x.id}">End now</button>` : `ended ${shortDay(x.ended_at || x.ends_at)}`}</li>`;
  return foldCard("dash:chal", `🏁 Challenges${run.length ? ` (${run.length} running)` : ""}`, false, `
    <p class="muted">Reward visitors who keep coming back, paid for with your business points. The full cost is set aside while a challenge runs; places nobody uses are given back when it ends. Your own visits don’t count.</p>
    <p>Business points you can use: <b>${avail.toLocaleString("en-GB")}</b>${c.reserved ? ` (${c.reserved.toLocaleString("en-GB")} set aside for running challenges)` : ""}</p>
    ${run.length ? `<p><b>Running</b></p><ul>${run.map(row).join("")}</ul>` : ""}
    ${run.length < 3 ? `<p><b>Start a challenge</b></p>
    <div class="chal-form">
      <label>Different nights to visit <select data-chf="nights">${opt("nights", 2, 10, 1)}</select></label>
      <label>Points each finisher gets <select data-chf="reward">${opt("reward", 5, 100, 5)}</select></label>
      <label>Places <select data-chf="places">${[1,5,10,20,30,50,75,100,200,500].map(v=>`<option value="${v}"${+f.places===v ? " selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>Runs for <select data-chf="days">${[7,14,21,30,45,60].map(v=>`<option value="${v}"${+f.days===v ? " selected" : ""}>${v} days</option>`).join("")}</select></label>
    </div>
    <p>Visitors see: <b>“Visit on ${f.nights} different nights in the next ${f.days} days: +${f.reward} points.”</b> Cost: up to <b>${cost.toLocaleString("en-GB")}</b> business points.</p>
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}
    <button class="cta" data-chal="start" ${f.busy || cost > avail ? "disabled" : ""}>${f.busy ? "Starting…" : "Start challenge"}</button>${cost > avail ? `<p class="muted">You need ${(cost - avail).toLocaleString("en-GB")} more business points for this. Try fewer places or a smaller reward.</p>` : ""}` : `<p class="muted">You can run up to 3 challenges at once.</p>`}
    ${(c.past || []).length ? `<details class="ach-st"><summary>Finished challenges</summary><ul>${c.past.map(row).join("")}</ul></details>` : ""}`);
}
app.addEventListener("change", e=>{ const sel = e.target.closest("[data-chf]"); if(!sel) return; s.chf[sel.dataset.chf] = +sel.value; s.chf.err = ""; render(true); const n = app.querySelector(`[data-chf="${sel.dataset.chf}"]`); if(n) n.focus(); });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-chal]"); if(!b) return; const id = s.id, f = s.chf;
  if(b.dataset.chal==="start"){
    if(!confirm(`Start this challenge? Up to ${(f.reward * f.places).toLocaleString("en-GB")} business points will be set aside until it ends.`)) return;
    f.busy = true; f.err = ""; render(true);
    const {error} = await sb.rpc("create_challenge", {p_venue:id, p_nights:f.nights, p_reward:f.reward, p_places:f.places, p_days:f.days});
    f.busy = false;
    if(error) f.err = /not_enough_points/.test(error.message) ? "There aren’t enough business points for this challenge." : /too_many/.test(error.message) ? "You already have 3 challenges running." : "The challenge couldn’t be started. Please try again.";
    else toolNote("Challenge started", "Visitors can see it on your bar’s page now. Finishers get their points automatically.");
    barExtras(id, true); render(true); return;
  }
  if(b.dataset.chal==="end"){
    if(!confirm("End this challenge now? Places nobody has used go back to your business points.")) return;
    b.disabled = true;
    const {error} = await sb.rpc("end_challenge", {p_id:b.dataset.id});
    if(error) toolNote("Not ended", "That didn’t work. Please try again."); else toolNote("Challenge ended", "Unused places have gone back to your business points.");
    barExtras(id, true); render(true);
  }
});
const shopBtn = () => `<button class="hbtn shopbtn" data-shop="open"><span aria-hidden="true">🛍</span> Points shop</button>`;
const lbBtn = () => `<button class="hbtn lbbtn" data-lb="open"><span aria-hidden="true">🏅</span> Leaderboards</button>`;
const bizBtn = () => myBiz().length ? `<button class="hbtn" data-biz="go" aria-label="Management: your business dashboard"><span aria-hidden="true">💼</span> Management</button>` : "";
// Admin is a header button for admins only (it used to be a third tab)
const admBtn = () => s.acct && s.acct.admin ? `<button class="hbtn${s.tab==="admin" && !s.view ? " on" : ""}" data-admgo aria-label="Admin tools"><span aria-hidden="true">🛠</span> Admin${admWaitTotal() ? ` <span class="adm-n">${admWaitTotal()}</span><span class="sr-only"> things waiting</span>` : ""}</button>` : "";
app.addEventListener("click", e=>{ if(!e.target.closest("[data-admgo]") || !isAdm()) return; s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.msg = null; render(false); loadAdminQueue(); });
const bizMatch = (kind, id) => kind==="venue" ? e=>e.bar===id : e=>actsOf(e).includes(id);
const bizWeek = (kind, id) => events.filter(e=>e.date>=TODAY && e.date<=addDays(TODAY, 6) && bizMatch(kind, id)(e)).sort((x,y)=>x.date<y.date ? -1 : x.date>y.date ? 1 : 0);
const bizReqs = (kind, id) => s.reqs.filter(r=>r.status==="pending" && (kind==="venue" ? r.bar===id && r.from!=="bar" : r.act===id && r.from==="bar"));
const REPLIES = {};
const unreplied = (kind, id) => (kind==="venue" ? vRev(id) : aRev(id)).filter(r=>r.id && !REPLIES[r.id] && r.date>=addDays(TODAY, -30));
const updForm = e => `<div class="cxbox"><label class="fl" for="upd-text">Update for “${e.title}”</label><input type="text" id="upd-text" data-updt maxlength="140" value="${esc(s.ui.upd.text)}" placeholder="e.g. Starts at 10pm tonight, free entry till 11">
  <p class="muted">Up to 140 characters. It shows on the show page and is sent as a notification.</p>${s.ui.upd.err ? `<p role="alert" style="color:var(--accent)">${s.ui.upd.err}</p>` : ""}
  <span class="chips"><button class="cta" data-biz="updsend" data-v="${e.id}" ${s.ui.upd.busy ? "disabled" : ""}>${s.ui.upd.busy ? "Sending…" : "Send update"}</button><button data-biz="updx">Cancel</button></span></div>`;
async function bizUpd(b, v){
  if(v==="upd"){ s.ui.upd = {ev:b.dataset.v, text:"", err:"", busy:false}; render(true); const i = document.getElementById("upd-text"); if(i) i.focus(); return; }
  if(v==="updx"){ s.ui.upd = null; render(true); return; }
  if(v==="updsend" && s.ui.upd && !s.ui.upd.busy){
    const u = s.ui.upd, txt = u.text.trim();
    if(txt.length<3){ u.err = "Please write the update first."; render(true); return; }
    u.busy = true; u.err = ""; render(true);
    const {data, error} = await rpc("post_show_update", {p_event:u.ev, p_msg:txt});
    u.busy = false;
    if(error){ u.err = toolErr(error); render(true); return; }
    s.ui.upd = null; await reloadEvents();
    toolNote("Update sent", data ? `We’ve told ${nTxt(data, "person", "people")} who ${data===1 ? "is" : "are"} going or ${data===1 ? "has" : "have"} the show in their calendar. It’s also shown on the show page.` : "It’s shown on the show page. Nobody has said they’re going yet, so no notifications were sent.");
    render(true);
  }
}
// On the show page: post or remove a short update
const updSection = e => `<h3 style="font-size:16px">Post an update</h3>${s.ui.upd && s.ui.upd.ev===e.id ? updForm(e) : `<p class="muted">For a change such as a later start or free entry. Everyone going, or with the show in their calendar, gets a notification.</p><span class="chips"><button data-biz="upd" data-v="${e.id}">📣 Post an update</button>${e.upd ? `<button data-st="clrupd">Remove the current update</button>` : ""}</span>`}`;
// The picker for owners of more than one bar or act
function bizPicker(){
  const list = myBiz();
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">Management</h1><p class="muted">Choose which dashboard to open.</p>` +
    list.map(b=>`<button class="card" data-biz="pick" data-kind="${b.kind}" data-v="${esc(b.id)}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(b.name)}<span><b>${b.name}</b><br><span class="muted">${b.kind==="venue" ? kindLabel(b.id) : b.kind==="act" ? "Act" : "Taxi"}${bizReqs(b.kind, b.id).length ? " · " + nTxt(bizReqs(b.kind, b.id).length, "request", "requests") + " waiting" : ""}</span></span></button>`).join("") + addPromptHtml("Run another bar or act?");
}
const bizKindHere = () => s.view==="bar" ? "venue" : s.view==="act" ? "act" : s.view==="taxi" ? "taxi" : null;
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "updt" in t.dataset && s.ui.upd) s.ui.upd.text = t.value; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-biz]"); if(!b) return;
  const v = b.dataset.biz;
  if(v==="go"){ const l = myBiz(); if(l.length===1) openBiz(l[0].kind, l[0].id); else { s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "biz"; render(false); } return; }
  if(v==="pick"){ s.stack.pop(); s.view = null; openBiz(b.dataset.kind, b.dataset.v); return; }
  if(v==="open"){ openBiz(b.dataset.kind, b.dataset.v); return; }
  if(v==="upd" || v==="updx" || v==="updsend") return bizUpd(b, v);
  // From a public page into its dashboard: Back from the dashboard returns to the public page
  if(v==="manage"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.manage = VIEW_OF[b.dataset.kind] + ":" + b.dataset.v; s.dp = ""; s.dst = ""; render(false); return; }
  if(v==="public"){ s.manage = null; s.dp = ""; s.dst = ""; const t = s.stack[s.stack.length - 1]; if(t && t.view===s.view && t.id===s.id) s.stack.pop(); render(false); return; }
  if(v==="switch"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "biz"; render(false); return; }
  const kind = bizKindHere(); if(!kind) return;
  if(["req","add","stats","deals","tools","shows","reviews","profile","promote","points"].includes(v)){ openTool(v); return; }
  if(v==="share"){ if(inDash(s.view, s.id) && s.dp!=="promote") dashTo("promote", ""); s.ui.shimg = {key:kind + ":" + s.id, kind, id:s.id, fmt:"story", url:null, busy:true}; render(true); makeShareImg(); const el = document.getElementById("shimg"); if(el){ el.scrollIntoView({behavior:"smooth", block:"start"}); const h = el.querySelector("h3"); if(h){ h.tabIndex = -1; h.focus({preventScroll:true}); } } return; }
});
/* ===== "This week at…" pictures for Instagram stories and posts ===== */
let QR_LOADING = null;
const loadQR = () => window.qrcode ? Promise.resolve() : QR_LOADING || (QR_LOADING = new Promise((ok, no)=>{
  const sc = document.createElement("script"); sc.src = "vendor/qrcode-generator-1.4.4.js"; sc.onload = ok; sc.onerror = ()=>{ QR_LOADING = null; no(new Error("qr")); }; document.head.appendChild(sc); }));
const loadImg = src => new Promise((ok, no)=>{ const im = new Image(); im.onload = ()=>ok(im); im.onerror = no; im.src = src; });
function wrapText(x, text, maxW, maxLines){
  const words = String(text).split(/\s+/), lines = []; let cur = "";
  for(const w of words){ const t = cur ? cur + " " + w : w; if(x.measureText(t).width<=maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
  if(cur) lines.push(cur);
  if(lines.length>maxLines){ lines.length = maxLines; let l = lines[maxLines-1]; while(l.length && x.measureText(l + "…").width>maxW) l = l.slice(0, -1); lines[maxLines-1] = l.trim() + "…"; }
  return lines;
}
const FONT = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
async function makeShareImg(){
  const st = s.ui.shimg; if(!st) return;
  st.busy = true; st.err = ""; if(st.url){ URL.revokeObjectURL(st.url); st.url = null; }
  const week = bizWeek(st.kind, st.id), name = st.kind==="venue" ? plain(bars[st.id].name) : plain(acts.find(a=>a.id===st.id).name);
  if(!week.length){ st.busy = false; st.err = "There are no shows in the next 7 days to put on the picture. Add a show first, then try again."; render(true); return; }
  try{
    await loadQR();
    const story = st.fmt==="story", W = 1080, H = story ? 1920 : 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"), L = 90, R = W - 90;
    const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#22143a"); bg.addColorStop(.5, "#0B0A10"); bg.addColorStop(1, "#2b1809");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const edge = x.createLinearGradient(0, 0, W, H); edge.addColorStop(0, "#F2A541"); edge.addColorStop(1, "#9B5DE5");
    x.strokeStyle = edge; x.lineWidth = 10; x.beginPath(); x.roundRect(30, 30, W-60, H-60, 48); x.stroke();
    let y = story ? 150 : 110;
    try{ const ic = await loadImg("icon-192.png"); x.save(); x.beginPath(); x.roundRect(L, y, 92, 92, 22); x.clip(); x.drawImage(ic, L, y, 92, 92); x.restore(); }catch(err){}
    x.fillStyle = "#F2A541"; x.font = `700 38px ${FONT}`; x.textBaseline = "middle"; x.fillText("CYPRUS NIGHTS", L + 116, y + 46);
    y += story ? 190 : 150; x.textBaseline = "alphabetic";
    x.fillStyle = "#B8B2C4"; x.font = `500 46px ${FONT}`; x.fillText(st.kind==="venue" ? "This week at" : "This week with", L, y);
    x.fillStyle = "#F4F1EA"; x.font = `800 ${story ? 92 : 80}px ${FONT}`;
    for(const ln of wrapText(x, name, R - L, 2)){ y += story ? 104 : 90; x.fillText(ln, L, y); }
    y += story ? 70 : 50;
    const qrSize = story ? 300 : 230, bottom = H - (story ? 170 : 110) - qrSize, max = story ? 7 : 4;
    const rows = week.slice(0, max), more = week.length>max, rowH = Math.min(story ? 150 : 140, (bottom - (more ? 120 : 50) - y) / Math.max(1, rows.length));
    for(const e of rows){
      x.strokeStyle = "rgba(244,241,234,.18)"; x.lineWidth = 2; x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke();
      const day = e.date===TODAY ? "TONIGHT" : new Date(e.date + "T12:00:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric"}).toUpperCase();
      x.fillStyle = "#F2A541"; x.font = `700 38px ${FONT}`; x.fillText(day, L, y + 54);
      x.fillStyle = "#F4F1EA"; x.font = `700 42px ${FONT}`; x.fillText(wrapText(x, plain(e.title), R - L - 250, 1)[0], L + 250, y + 54);
      const sub = [plain(timeTxt(e.traw)), st.kind==="act" ? plain(bars[e.bar].name) : ""].filter(Boolean).join(" · ");
      x.fillStyle = "#B8B2C4"; x.font = `400 34px ${FONT}`; if(sub) x.fillText(wrapText(x, sub, R - L - 250, 1)[0], L + 250, y + 102);
      y += rowH;
    }
    if(week.length>max){ x.fillStyle = "#B8B2C4"; x.font = `500 36px ${FONT}`; x.fillText(`+ ${week.length - max} more this week on Cyprus Nights`, L, y + 50); }
    // QR code to the page
    const url = siteUrl((st.kind==="venue" ? "bar=" : "act=") + encodeURIComponent(st.id) + "&src=qr"), qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const n = qr.getModuleCount(), qx = L, qy = H - (story ? 170 : 110) - qrSize, pad2 = 22, cell = (qrSize - pad2*2) / n;
    x.fillStyle = "#FFFFFF"; x.beginPath(); x.roundRect(qx, qy, qrSize, qrSize, 24); x.fill(); x.fillStyle = "#0B0A10";
    for(let r=0;r<n;r++) for(let q=0;q<n;q++) if(qr.isDark(r, q)) x.fillRect(qx + pad2 + q*cell, qy + pad2 + r*cell, Math.ceil(cell), Math.ceil(cell));
    x.fillStyle = "#F4F1EA"; x.font = `700 46px ${FONT}`; x.fillText("Scan to follow", qx + qrSize + 50, qy + qrSize/2 - 16);
    x.fillStyle = "#B8B2C4"; x.font = `400 34px ${FONT}`; x.fillText("and never miss a show", qx + qrSize + 50, qy + qrSize/2 + 36);
    const blob = await new Promise(ok=>c.toBlob(ok, "image/png"));
    if(s.ui.shimg!==st) return;
    st.blob = blob; st.url = URL.createObjectURL(blob); st.n = week.length; st.name = name;
  }catch(err){ console.error("share picture failed", err); st.err = "The picture couldn’t be made. Please check your connection and try again."; }
  st.busy = false; render(true);
}
const shimgHtml = () => { const st = s.ui.shimg, fn = "cyprus-nights-this-week.png";
  return `<div class="cxbox" id="shimg"><h3>Share this week</h3><p class="muted">A picture of your next 7 days for your Instagram story or feed. The QR code opens your page on Cyprus Nights.</p>
  <div class="chips" role="group" aria-label="Picture shape"><button data-shf="story" aria-pressed="${st.fmt==="story"}" class="${st.fmt==="story" ? "on" : ""}">Story (tall)</button><button data-shf="post" aria-pressed="${st.fmt==="post"}" class="${st.fmt==="post" ? "on" : ""}">Feed post</button></div>
  ${st.err ? `<p role="alert" style="color:var(--accent)">${st.err}</p><button data-shg="close">Close</button>` : st.busy || !st.url ? `<p class="muted" role="status">Making your picture…</p>`
  : `<img src="${st.url}" alt="Preview: ${esc(st.name)}, ${nTxt(st.n, "show", "shows")} in the next 7 days, with a QR code to the page" style="width:100%;max-width:${st.fmt==="story" ? 280 : 360}px;align-self:center;border-radius:12px">
    <div class="chips"><button class="cta" data-shg="share">Share</button><span class="links"><a href="${st.url}" download="${fn}">Download</a></span><button data-shg="close">Close</button></div>`}</div>`; };
app.addEventListener("click", async e=>{
  const f = e.target.closest("[data-shf]"), g = e.target.closest("[data-shg]"), st = s.ui.shimg; if(!st || (!f && !g)) return;
  if(f){ if(st.fmt!==f.dataset.shf){ st.fmt = f.dataset.shf; render(true); makeShareImg(); } return; }
  if(g.dataset.shg==="close"){ if(st.url) URL.revokeObjectURL(st.url); s.ui.shimg = null; render(true); return; }
  if(g.dataset.shg==="share" && st.blob){
    const file = new File([st.blob], "cyprus-nights-this-week.png", {type:"image/png"});
    if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file], title:"This week at " + st.name}); }catch(err){} return; }
    const a = document.createElement("a"); a.href = st.url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    toolNote("Picture saved", "Your phone can’t share pictures straight from the browser, so we’ve downloaded it. Post it from your photos or downloads."); render(true);
  }
});
/* ===== Share an achievement: a story picture with a QR code back to the app ===== */
s.achShare = null;
async function makeAchImg(){
  const st = s.achShare; if(!st) return;
  const a = ACH[st.code], tier = ACH_TIER[a.tier], rp = s.pp && s.pp.repeats && s.pp.repeats[st.code], name = s.acct && s.acct.username ? s.acct.username : "";
  try{
    await loadQR();
    const W = 1080, H = 1920, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"), L = 90, R = W - 90, col = {bronze:"#D08B55", silver:"#C9CED6", gold:"#F2C14E", legend:"#B98CF2"}[a.tier] || "#F2A541";
    const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#22143a"); bg.addColorStop(.5, "#0B0A10"); bg.addColorStop(1, "#2b1809");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const edge = x.createLinearGradient(0, 0, W, H); edge.addColorStop(0, "#F2A541"); edge.addColorStop(1, "#9B5DE5");
    x.strokeStyle = edge; x.lineWidth = 10; x.beginPath(); x.roundRect(30, 30, W-60, H-60, 48); x.stroke();
    let y = 150;
    try{ const ic = await loadImg("icon-192.png"); x.save(); x.beginPath(); x.roundRect(L, y, 92, 92, 22); x.clip(); x.drawImage(ic, L, y, 92, 92); x.restore(); }catch(err){}
    x.fillStyle = "#F2A541"; x.font = `700 38px ${FONT}`; x.textBaseline = "middle"; x.fillText("CYPRUS NIGHTS", L + 116, y + 46);
    x.textBaseline = "alphabetic"; x.textAlign = "center";
    y = 470; x.fillStyle = "#B8B2C4"; x.font = `600 48px ${FONT}`; x.fillText("ACHIEVEMENT UNLOCKED", W/2, y);
    y += 70; x.fillStyle = col; x.beginPath(); x.arc(W/2, y + 190, 200, 0, Math.PI*2); x.globalAlpha = .16; x.fill(); x.globalAlpha = 1;
    x.strokeStyle = col; x.lineWidth = 8; x.beginPath(); x.arc(W/2, y + 190, 200, 0, Math.PI*2); x.stroke();
    x.font = `220px ${FONT}`; x.fillStyle = "#FFFFFF"; x.textBaseline = "middle"; x.fillText(a.icon, W/2, y + 200); x.textBaseline = "alphabetic";
    y += 520; x.fillStyle = "#F4F1EA"; x.font = `800 92px ${FONT}`;
    for(const ln of wrapText(x, a.name, R - L, 2)){ x.fillText(ln, W/2, y); y += 104; }
    x.fillStyle = "#B8B2C4"; x.font = `400 44px ${FONT}`;
    for(const ln of wrapText(x, a.desc, R - L, 3)){ x.fillText(ln, W/2, y); y += 58; }
    y += 30; x.fillStyle = col; x.font = `700 46px ${FONT}`; x.fillText(tier.word.toUpperCase() + (rp && rp[0] > 1 ? `  ·  ×${rp[0]}` : ""), W/2, y);
    if(name){ y += 90; x.fillStyle = "#F4F1EA"; x.font = `700 54px ${FONT}`; x.fillText(name, W/2, y); y += 60; x.fillStyle = "#B8B2C4"; x.font = `400 40px ${FONT}`; x.fillText(`Level ${achScore().level}: ${achScore().title}`, W/2, y); }
    x.textAlign = "left";
    const url = siteUrl((name ? "member=" + encodeURIComponent(name) + "&" : "") + "src=share"), qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const qrSize = 260, n = qr.getModuleCount(), qx = L, qy = H - 150 - qrSize, pad2 = 20, cell = (qrSize - pad2*2) / n;
    x.fillStyle = "#FFFFFF"; x.beginPath(); x.roundRect(qx, qy, qrSize, qrSize, 24); x.fill(); x.fillStyle = "#0B0A10";
    for(let r=0;r<n;r++) for(let q=0;q<n;q++) if(qr.isDark(r, q)) x.fillRect(qx + pad2 + q*cell, qy + pad2 + r*cell, Math.ceil(cell), Math.ceil(cell));
    x.fillStyle = "#F4F1EA"; x.font = `700 46px ${FONT}`; x.fillText("Can you beat it?", qx + qrSize + 50, qy + qrSize/2 - 16);
    x.fillStyle = "#B8B2C4"; x.font = `400 34px ${FONT}`; x.fillText("Scan to start your Night Out Passport", qx + qrSize + 50, qy + qrSize/2 + 36);
    const blob = await new Promise(ok=>c.toBlob(ok, "image/png"));
    if(s.achShare!==st) return;
    st.blob = blob; st.url = URL.createObjectURL(blob);
  }catch(err){ console.error("achievement picture failed", err); st.err = "The picture couldn’t be made. Please check your connection and try again."; }
  st.busy = false; render(true);
}
function achShareHtml(){
  const st = s.achShare; if(!st) return ""; const a = ACH[st.code];
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="achsh-h"><div class="card ach-pop"><h3 id="achsh-h">Share ${esc(a.name)}</h3>
    <p class="muted">A picture for your Instagram story or to send to friends. The QR code leads to your trophy page on Cyprus Nights. It never shows where you went.</p>
    ${st.err ? `<p role="alert" style="color:var(--accent)">${st.err}</p>` : st.busy || !st.url ? `<p class="muted" role="status">Making your picture…</p>` : `<img src="${st.url}" alt="Preview: ${esc(a.name)} achievement unlocked${s.acct && s.acct.username ? " by " + esc(s.acct.username) : ""}, with a QR code" style="width:100%;max-width:240px;align-self:center;border-radius:12px">`}
    <div class="chips">${st.url ? `<button class="cta" data-achsh="share">Share</button><span class="links"><a href="${st.url}" download="cyprus-nights-${a.code}.png">Download</a></span>` : ""}<button data-achsh="close">Close</button></div></div></div>`;
}
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-achshare]");
  if(o && ACH[o.dataset.achshare]){ s.achNew = null; if(s.achShare && s.achShare.url) URL.revokeObjectURL(s.achShare.url); s.achShare = {code:o.dataset.achshare, busy:true}; render(true); makeAchImg(); return; }
  const g = e.target.closest("[data-achsh]"), st = s.achShare; if(!g || !st) return;
  if(g.dataset.achsh==="close"){ if(st.url) URL.revokeObjectURL(st.url); s.achShare = null; render(true); return; }
  if(g.dataset.achsh==="share" && st.blob){
    const file = new File([st.blob], "cyprus-nights-" + st.code + ".png", {type:"image/png"});
    if(navigator.canShare && navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file], title:ACH[st.code].name + " on Cyprus Nights"}); }catch(err){} return; }
    const a = document.createElement("a"); a.href = st.url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    toolNote("Picture saved", "Your phone can’t share pictures straight from the browser, so we’ve downloaded it. Post it from your photos or downloads.");
  }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.achShare){ if(s.achShare.url) URL.revokeObjectURL(s.achShare.url); s.achShare = null; render(true); } });
/* ===== Better show tools: edit, copy to more dates, picture and description when creating ===== */
function showTools(sr){
  const se = s.ui.se, cp = s.ui.cp;
  if(se && se.oid===sr.oid) return editBox(sr);
  if(cp && cp.oid===sr.oid) return copyBox(sr);
  return `<span class="chips"><button data-st="edit" data-v="${sr.oid}">Edit</button><button data-st="copy" data-v="${sr.oid}">Copy to more dates</button><button data-show="${sr.es[0]._k}">Picture and details</button></span>`;
}
const seLate = sr => { // the line under the start time (see lateHint): the picked date, or the weekday all the dates share
  const se = s.ui.se, one = se.scope==="one" || sr.es.length===1, days = new Set(sr.es.map(e=>new Date(e.date + "T12:00:00").getDay()));
  return lateHint(se.start==="" ? sr.es[0].traw : se.start, one ? se.date : "", !one && days.size===1 ? [...days][0] : "");
};
function editBox(sr){
  const se = s.ui.se, one = se.scope==="one" || sr.es.length===1;
  return `<div class="cxbox"><p><b>Edit “${sr.title}”</b></p>
  ${sr.es.length>1 ? `<div class="chips" role="group" aria-label="Which dates"><button data-st="scope" data-v="all" aria-pressed="${!one}" class="${one ? "" : "on"}">All ${sr.es.length} dates</button><button data-st="scope" data-v="one" aria-pressed="${one}" class="${one ? "on" : ""}">Only ${fmt(sr.es[0].date)}</button></div>` : ""}
  <label class="fl" for="se-title">Event title</label><input type="text" id="se-title" data-se="title" value="${esc(se.title)}" maxlength="80">
  ${one ? `<label class="fl" for="se-date">Date</label><input type="date" id="se-date" data-se="date" value="${se.date}" min="${TODAY}" max="${addDays(TODAY, 400)}">` : ""}
  <div><label class="fl" for="se-start">Start time</label><select id="se-start" data-se="start"><option value="" ${se.start==="" ? "selected" : ""}>Keep: ${esc(sr.es[0].traw || "not published")}</option>${gridOpts(0,1425,se.start)}</select>${lateLine("se-late", seLate(sr))}</div>
  ${se.start!=="" ? `<label class="fl" for="se-end">End time (optional)</label><select id="se-end" data-se="end">${endOpts(se.end)}</select>` : ""}
  <p class="muted">Anyone going, or with the show in their calendar, gets a notification about the change.${sr.acts.length || s.view==="act" ? " So does the other side of the show." : ""}</p>
  ${se.err ? `<p role="alert" style="color:var(--accent)">${se.err}</p>` : ""}
  <span class="chips"><button class="cta" data-st="save" data-v="${sr.oid}" ${se.busy ? "disabled" : ""}>${se.busy ? "Saving…" : "Save changes"}</button><button data-st="close">Cancel</button></span></div>`;
}
function copyBox(sr){
  const cp = s.ui.cp;
  return `<div class="cxbox"><p><b>Copy “${sr.title}” to more dates</b></p><p class="muted">Same title, time${sr.acts.length ? ", act" : ""} and description. Followers get one notification for all the new dates.</p>
  <div class="chips"><button data-st="cpweeks" data-v="${sr.oid}">＋ The next 4 weeks, same day</button></div>
  <label class="fl" for="cp-date">Add a date</label><div style="display:flex;gap:8px;flex-wrap:wrap"><input type="date" id="cp-date" data-cpd value="${cp.pick}" min="${TODAY}" max="${addDays(TODAY, 400)}"><button data-st="cpadd">Add</button></div>
  ${lateStart(sr.es[0].traw) ? `<p class="muted">This show starts after midnight, so pick the date of the evening before.</p>` : ""}
  ${cp.dates.length ? `<div class="chips" aria-label="Dates to copy to">${cp.dates.map(d=>`<button data-st="cprm" data-v="${d}" aria-label="Remove ${fmt(d)}">${fmt(d)} ✕</button>`).join("")}</div>` : `<p class="muted">No dates picked yet.</p>`}
  ${cp.err ? `<p role="alert" style="color:var(--accent)">${cp.err}</p>` : ""}
  <span class="chips"><button class="cta" data-st="cpgo" data-v="${sr.oid}" ${cp.busy || !cp.dates.length ? "disabled" : ""}>${cp.busy ? "Copying…" : cp.dates.length ? `Copy to ${nTxt(cp.dates.length, "date", "dates")}` : "Copy"}</button><button data-st="close">Cancel</button></span></div>`;
}
const srByOid = oid => series(()=>true).find(x=>x.oid===oid);
app.addEventListener("input", e=>{ const t = e.target; if(!t.dataset) return;
  if("se" in t.dataset && s.ui.se){ s.ui.se[t.dataset.se] = t.value; if(t.dataset.se==="start") render(true);
    if(t.dataset.se==="date"){ const l = document.getElementById("se-late"), sr = srByOid(s.ui.se.oid); if(l && sr) setLate(l, seLate(sr)); } } // no redraw: that would break off typing a date
  if("cpd" in t.dataset && s.ui.cp) s.ui.cp.pick = t.value;
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-st]"); if(!b) return;
  const v = b.dataset.st, se = s.ui.se, cp = s.ui.cp;
  if(v==="close"){ s.ui.se = null; s.ui.cp = null; render(true); return; }
  if(v==="edit"){ const sr = srByOid(b.dataset.v); if(!sr) return; s.ui.cp = null; s.ui.se = {oid:sr.oid, title:plain(sr.title), date:sr.es[0].date, start:"", end:"", scope:"all", err:"", busy:false}; render(true); return; }
  if(v==="copy"){ s.ui.se = null; s.ui.cp = {oid:b.dataset.v, dates:[], pick:"", err:"", busy:false}; render(true); return; }
  if(v==="scope" && se){ se.scope = b.dataset.v; render(true); return; }
  if(v==="cprm" && cp){ cp.dates = cp.dates.filter(d=>d!==b.dataset.v); render(true); return; }
  const addD = d => { if(d && d>=TODAY && !cp.dates.includes(d) && cp.dates.length<20) cp.dates.push(d); cp.dates.sort(); };
  if(v==="cpadd" && cp){ if(!cp.pick || cp.pick<TODAY){ cp.err = "Please pick a date from today onwards."; } else { cp.err = ""; addD(cp.pick); cp.pick = ""; } render(true); return; }
  if(v==="cpweeks" && cp){ const sr = srByOid(b.dataset.v); if(!sr) return; const last = sr.es[sr.es.length-1].date; for(let i=1;i<=4;i++) addD(addDays(last, 7*i)); cp.err = ""; render(true); return; }
  if(v==="cpgo" && cp && !cp.busy){
    const sr = srByOid(b.dataset.v); if(!sr || !cp.dates.length) return;
    cp.busy = true; cp.err = ""; render(true);
    const {data, error} = await rpc("copy_show", {p_event:sr.es[0].id, p_dates:cp.dates, p_as:s.view==="bar" ? "venue" : "act"});
    cp.busy = false;
    if(error){ cp.err = toolErr(error); render(true); return; }
    s.ui.cp = null;
    if(data.status==="sent"){ await loadReqs(); toolNote("Sent for confirmation", `The other side of this show has a verified profile, so they need to confirm the ${nTxt(data.requests, "new date", "new dates")}. We’ve sent them one notification.`); }
    else { await reloadEvents(); toolNote("Show copied", `Added ${nTxt(data.added, "date", "dates")} to the public schedule. Your followers get one notification for all of them.`); }
    render(true); return;
  }
  if(v==="save" && se && !se.busy){
    const sr = srByOid(b.dataset.v); if(!sr) return;
    const one = se.scope==="one" || sr.es.length===1, ids = one ? [sr.es[0].id] : sr.es.map(x=>x.id);
    const title = se.title.trim(), time = se.start==="" ? (sr.es[0].traw || "") : timeText(se);
    if(!title){ se.err = "Please enter the event title."; render(true); return; }
    if(!time){ se.err = "Please choose a start time."; render(true); return; }
    if(one && (!se.date || se.date<TODAY)){ se.err = "Please pick a date from today onwards."; render(true); return; }
    se.busy = true; se.err = ""; render(true);
    const {data, error} = await rpc("edit_shows", {p_ids:ids, p_title:title, p_time:time, p_date:one && se.date!==sr.es[0].date ? se.date : null});
    se.busy = false;
    if(error){ se.err = toolErr(error); render(true); return; }
    s.ui.se = null; await reloadEvents();
    toolNote(data ? "Show updated" : "Nothing changed", data ? `Changed ${nTxt(data, "date", "dates")}. Anyone going, or with the show in their calendar, has been told.` : "The show already had these details.");
    render(true); return;
  }
  if(v==="clrupd"){ const ev = events.find(x=>x._k===s.id); if(!ev) return; const {error} = await rpc("clear_show_update", {p_event:ev.id}); if(error) toolNote("Not removed", toolErr(error)); else { await reloadEvents(); toolNote("Update removed", "It’s no longer shown on the show page. Notifications already sent can’t be taken back."); } render(true); return; }
});
// Picture and description chosen while adding a show; attached once the show is published
const addPicHtml = (at, f) => `<label class="fl" for="${at}-descr">About this show (optional)</label><textarea id="${at}-descr" data-${at}="descr" rows="3" maxlength="600" placeholder="What can people expect?">${esc(f.descr || "")}</textarea>
  <label class="fl">Picture (optional)</label><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${f.pic ? `<img src="${f.pic}" alt="Chosen picture" style="width:128px;border-radius:8px">` : ""}<input type="file" accept="image/*" data-addpic="${at}" aria-label="Choose a picture for this show">${f.pic ? `<button data-addpicrm="${at}">Remove picture</button>` : ""}</div>`;
app.addEventListener("change", e=>{
  const t = e.target; if(!t.dataset || !("addpic" in t.dataset) || !t.files || !t.files[0]) return;
  const f = t.dataset.addpic==="of" ? s.of : s.af, rd = new FileReader();
  rd.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"), W = 720, H = 405, r = Math.max(W/im.width, H/im.height), w = W/r, h = H/r; c.width = W; c.height = H; c.getContext("2d").drawImage(im, (im.width-w)/2, (im.height-h)/2, w, h, 0, 0, W, H); f.pic = c.toDataURL("image/jpeg", .8); render(true); }; im.src = rd.result; };
  rd.readAsDataURL(t.files[0]);
});
app.addEventListener("click", e=>{ const b = e.target.closest("[data-addpicrm]"); if(!b) return; (b.dataset.addpicrm==="of" ? s.of : s.af).pic = ""; render(true); });
// Returns a sentence for the owner's confirmation note
async function attachDetails(ids, descr, pic){
  if(!ids || !ids.length || (!descr && !pic)) return "";
  try{
    const url = pic ? await uploadPic("show/" + ids[0], pic) : null;
    const {error} = await rpc("save_series_details", {p_ids:ids, p_descr:descr, p_pic_url:url});
    if(error) throw error;
    return " The picture and description were added.";
  }catch(err){ console.error("show details failed", err); return " The show is published, but the picture or description couldn’t be saved. You can add them on the show page."; }
}
/* ===== Owner replies to reviews ===== */
// Photos on reviews (unlocked with points). Anyone can see them.
const REV_PHOTOS = {};
const photoUrl = path => sb ? sb.storage.from("pics").getPublicUrl(path).data.publicUrl : "";
async function loadRevPhotos(){
  if(!sb) return;
  const {data, error} = await allRows(()=>sb.from("review_photos").select("id,review_id,path,position").order("position").order("id"));
  if(error){ console.error("review photos failed", error); return; }
  for(const k in REV_PHOTOS) delete REV_PHOTOS[k];
  (data || []).forEach(x=>{ (REV_PHOTOS[x.review_id] = REV_PHOTOS[x.review_id] || []).push(x); });
}
const revPhotosHtml = r => { const ph = REV_PHOTOS[r.id]; if(!ph || !ph.length) return "";
  const canDel = s.acct && (r.uid===s.acct.id || s.acct.admin);
  return `<span class="rph">${ph.map((x,i)=>`<span class="rph-i"><a href="${esc(photoUrl(x.path))}" target="_blank" rel="noopener"><img src="${esc(photoUrl(x.path))}" alt="Photo ${i+1} from this review" loading="lazy"></a>${canDel ? `<button class="lnk" data-rph="${x.id}" aria-label="Remove photo ${i+1}">Remove</button>` : ""}</span>`).join("")}</span><br>`; };
async function loadReplies(){
  if(!sb) return;
  const {data, error} = await allRows(()=>sb.from("review_replies").select("review_id,body,as_name,updated_at").order("review_id"));
  if(error){ console.error("replies failed", error); return; }
  for(const k in REPLIES) delete REPLIES[k];
  (data || []).forEach(x=>{ REPLIES[x.review_id] = x; });
}
const ownsReviewed = r => r.kind==="act" ? s.aown[r.key]==="verified" : s.owner[r.key]==="verified";
function replyHtml(r){
  const x = REPLIES[r.id], rr = s.ui.rr, mine = r.id && ownsReviewed(r);
  if(rr && rr.id===r.id) return `<div class="cxbox"><label class="fl" for="rr-text">Your public reply</label><textarea id="rr-text" data-rrt rows="3" maxlength="600">${esc(rr.text)}</textarea>
    <p class="muted">Everyone can read your reply. ${x ? "" : "The reviewer gets a notification. "}Keep it friendly: thank them, or explain what you’re doing about a problem.</p>${rr.err ? `<p role="alert" style="color:var(--accent)">${rr.err}</p>` : ""}
    <span class="chips"><button class="cta" data-rr="send" data-v="${r.id}" ${rr.busy ? "disabled" : ""}>${rr.busy ? "Saving…" : x ? "Save reply" : "Post reply"}</button>${x ? `<button data-rr="del" data-v="${r.id}">Delete reply</button>` : ""}<button data-rr="close">Cancel</button></span></div>`;
  return (x ? `<div style="margin:8px 0 0 12px;padding-left:12px;border-left:3px solid var(--accent)"><b>Reply from ${esc(x.as_name)}</b><br>${esc(x.body).replace(/\n/g,"<br>")}</div>` : "")
    + (mine ? `<button class="lnk" data-rr="open" data-v="${r.id}" style="margin-top:6px">${x ? "Edit your reply" : "Reply publicly"}</button>` : "");
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "rrt" in t.dataset && s.ui.rr) s.ui.rr.text = t.value; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-rr]"); if(!b) return;
  const v = b.dataset.rr, rr = s.ui.rr;
  if(v==="open"){ s.ui.rr = {id:b.dataset.v, text:REPLIES[b.dataset.v] ? REPLIES[b.dataset.v].body : "", err:"", busy:false}; render(true); const t = document.getElementById("rr-text"); if(t) t.focus(); return; }
  if(v==="close"){ s.ui.rr = null; render(true); return; }
  if(!rr || rr.busy) return;
  const body = v==="del" ? "" : rr.text.trim();
  if(v==="send" && !body){ rr.err = "Please write your reply first."; render(true); return; }
  rr.busy = true; rr.err = ""; render(true);
  const {data, error} = await rpc("reply_review", {p_review:rr.id, p_body:body});
  rr.busy = false;
  if(error){ rr.err = toolErr(error); render(true); return; }
  s.ui.rr = null; await loadReplies();
  toolNote(data==="deleted" ? "Reply deleted" : "Reply posted", data==="added" ? "Your reply is shown under the review, and the reviewer has been notified." : data==="updated" ? "Your reply was updated." : "Your reply was removed.");
  render(true);
});
render();
openLists();

// ---------- Bar of the Month: people who went vote with points; the winner is crowned on the 1st ----------
s.bom = null;
async function loadBom(){ if(!sb) return; const {data, error} = await sb.rpc("bom_standings"); if(error || !data) return false; s.bom = data; render(true); }
const monthName = m => new Date(m + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"});
const bomWins = k => ((s.bom && s.bom.winners) || []).filter(w=>w.v===k);
const boyWins = k => ((s.bom && s.bom.year_winners) || []).filter(w=>w.v===k);
// Two boards (dev note 16): restaurants and cafés have their own Restaurant of the Month, separate from bars (and tavernas)
const bomBoardOf = k => ["restaurant","cafe"].includes(kindOf(k)) ? "food" : "bar";
const bomB = () => s.bomB === "food" ? "food" : "bar";
const BOMT = {bar:{m:"Bar of the Month", y:"Bar of the Year", one:"bar", many:"bars"}, food:{m:"Restaurant of the Month", y:"Restaurant of the Year", one:"restaurant or café", many:"restaurants and cafés"}};
const xB = x => x.b || (bars[x.v] ? bomBoardOf(x.v) : "bar");
// Each board is per district (063): each district has its own winner, and everyone has 3 votes per district on each board
const bomLatest = (d, b) => { const w = ((s.bom && s.bom.winners) || []).filter(x=>bars[x.v] && (!b || xB(x)===b) && (!d || (x.d || bars[x.v].dist)===d)); if(!w.length) return []; const m = w.map(x=>x.m).sort().pop(); return w.filter(x=>x.m===m); };
const bomLeft = (d, b) => s.pp ? Math.max(0, 3 - (+((s.pp.votes_by || {})[(b==="food" ? "food:" : "") + d]) || 0)) : 0;
const bomW = () => s.pp ? (+s.pp.vote_weight || 1) : 1;
const fmtV = n => { n = +n || 0; return (Math.round(n * 10) / 10).toString(); };
const vWord = n => (+n === 1 ? "vote" : "votes");
// Rule since 22 Dec 2026 (migration 221): a place needs votes from at least 3 different people to win. x.p = people so far, never who.
const BOM_MIN = 3;
const bomRow = (x, i) => { const need = x.p == null ? 0 : Math.max(0, BOM_MIN - x.p);
  return `<li><span class="lb-rk">#${i+1}</span><span class="lb-nm"><button class="lnk" data-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button>${need ? `<br><span class="ach-m">Needs votes from ${need} more ${need===1 ? "person" : "people"} to be able to win</span>` : ""}</span><span class="lb-pt"><b>${fmtV(x.n)}</b> ${vWord(x.n)}</span></li>`; };
// You can only vote for a place where you've had a verified visit this month (Cyprus time)
const bomMonth = () => (s.bom && s.bom.month) || new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}).slice(0,7) + "-01";
const bomVoteable = () => { if(!s.pp) return []; const mo = bomMonth().slice(0,7); return [...new Set((s.pp.stamps || []).filter(x=>String(x.n || "").slice(0,7)===mo).map(x=>x.v))].filter(k=>bars[k] && !bars[k].test && s.owner[k]!=="verified"); };
const bomDist = () => { const v = bomVoteable()[0]; return s.bomD || [...(s.ldist || [])][0] || (s.dist && DISTS.includes(s.dist) ? s.dist : v ? bars[v].dist : DISTS[0]); };
function bomStrip(){
  const lw = bomLatest(null, "bar"), lf = bomLatest(null, "food");
  const line = (w, t) => w.length ? `${t} ${monthName(w[0].m)}: ${w.map(x=>`${esc(bars[x.v].name)} (${esc(x.d || bars[x.v].dist || "")})`).join(", ")}` : "";
  const txt = [line(lw, "Bars,"), line(lf, "Restaurants,")].filter(Boolean).join(" · ");
  return `<div class="card bom-strip"><span aria-hidden="true" style="font-size:24px">🏆</span><div style="flex:1"><b>Bar and Restaurant of the Month</b><br><span class="muted">${txt || "One bar and one restaurant for each district, crowned on the 1st of the month."}</span></div><button data-bom="open">Vote</button></div>`;
}
function bomBarCard(k){
  const b = bomBoardOf(k), T = BOMT[b], wins = bomWins(k), ywins = boyWins(k), canVote = s.pp && bomVoteable().includes(k), mine = s.pp && s.pp.my_votes && s.pp.my_votes[k], d = bars[k].dist, left = bomLeft(d, b);
  if(!wins.length && !ywins.length && !canVote) return "";
  return `<div class="card">${ywins.length ? `<p class="bom-win">👑 <b>${T.y} in ${esc(d || "its district")}</b> · ${ywins.map(w=>w.y).join(", ")}</p>` : ""}${wins.length ? `<p class="bom-win">🏆 <b>${T.m} in ${esc(d || "its district")}</b> · ${wins.map(w=>monthName(w.m)).join(", ")}</p><p class="muted">Voted for by people who went there.</p>` : ""}
    ${canVote ? `<p>${mine ? `Your votes for ${esc(bars[k].name)} this month count as ${fmtV(mine)}.` : `You’ve been here this month, so you can vote for ${esc(bars[k].name)} as ${esc(d)}’s ${T.m}.`}</p>${left > 0 ? `<button data-bom="vote" data-v="${esc(k)}">Vote (free)</button> <span class="ach-m">${left} of 3 ${esc(d)} ${b==="food" ? "restaurant " : ""}votes left this month · each counts ×${fmtV(bomW())}</span>` : `<p class="muted">You’ve used your 3 ${esc(d)} ${b==="food" ? "restaurant " : ""}votes this month. You get 3 new ones on the 1st.</p>`}` : ""}</div>`;
}
// Bar of the Year (072): every monthly vote also counts towards the year, per district and board; crowned on 1 January
function boyCard(dist, b){
  const d = s.bom; if(!d) return "";
  const T = BOMT[b], yr = d.year || new Date().getFullYear(), top = (d.year_top || []).filter(x=>bars[x.v] && x.d===dist && xB(x)===b);
  const last = (d.year_winners || []).filter(x=>x.d===dist && bars[x.v] && xB(x)===b), ly = last.length ? Math.max(...last.map(x=>x.y)) : null;
  return `<div class="card"><h3>👑 ${T.y} ${yr} in ${esc(dist)}</h3><p class="muted">Every ${T.m} vote counts towards ${T.y} too. The ${T.one} with the most votes over the whole year wins its district, crowned on 1 January. It needs votes from at least ${BOM_MIN} different people.</p>
    ${ly ? `<p><b>${ly} winner:</b> ${last.filter(x=>x.y===ly).map(x=>`<button class="lnk" data-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button>`).join(" and ")}</p>` : ""}
    ${top.length ? `<ol class="lb">${top.map(bomRow).join("")}</ol>` : `<p class="muted">No votes in ${esc(dist)} yet this year.</p>`}</div>`;
}
function openBom(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bom"; render(false); if(s.bom) loadBom(); if(s.acct && s.pp) loadPassport(false).then(()=>render(true)); } // the page loads what's missing itself
function bomView(){
  const d = s.bom, month = d && d.month ? monthName(d.month) : "this month", dist = bomDist(), b = bomB(), T = BOMT[b];
  const top = ((d && d.top) || []).filter(x=>bars[x.v] && (x.d || bars[x.v].dist)===dist && xB(x)===b);
  const lw = bomLatest(dist, b), mine = (s.pp && s.pp.my_votes) || {}, left = bomLeft(dist, b);
  const can = bomVoteable().filter(k=>bars[k].dist===dist && bomBoardOf(k)===b).sort((a,c)=>bars[a].name.localeCompare(bars[c].name));
  const voteRows = !s.acct ? `<p class="muted">Sign in, then check in at places you go to. You can vote for any ${T.one} where you’ve had a verified visit this month.</p><button data-acct="open">Sign in</button>`
    : !s.pp ? late("pp", loadPassport, "your votes")
    : !can.length ? `<p class="muted">You can vote for ${esc(dist)} ${T.many} where you’ve had a verified visit (check in, then “Confirm”) this month. You haven’t had one in ${esc(dist)} yet this month.</p>`
    : `<p>You have <b>${left} of 3</b> free ${esc(dist)} ${b==="food" ? "restaurant " : ""}votes left this month. You’re level ${levelOf(+s.pp.earned || 0).level}, so each of your votes counts <b>×${fmtV(bomW())}</b>.</p>
       <ul class="shop">${can.map(k=>`<li class="shop-row"><span class="shop-tx"><b>${esc(bars[k].name)}</b><span class="ach-m">${esc(bars[k].area || "")}${mine[k] ? ` · your votes count as ${fmtV(mine[k])}` : ""}</span></span><span class="shop-act">${left > 0 ? `<button data-bom="vote" data-v="${esc(k)}">Vote</button>` : ""}</span></li>`).join("")}</ul>
       ${left > 0 ? "" : `<p class="muted">You’ve used your 3 ${esc(dist)} ${b==="food" ? "restaurant " : ""}votes this month. You get 3 new ones on the 1st.</p>`}`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🏆 ${T.m}</h1>
    <div class="chips" role="group" aria-label="Which award"><button data-bomb="bar" class="${b==="bar"?"on":""}" aria-pressed="${b==="bar"}">🍻 Bars</button><button data-bomb="food" class="${b==="food"?"on":""}" aria-pressed="${b==="food"}">🍽️ Restaurants and cafés</button></div>
    <p class="muted">Every month each district crowns its own Bar of the Month and its own Restaurant of the Month, voted for by people who actually went. Tavernas count as bars here. You get 3 free votes per district for each award every month, and they count for more as your level goes up (×1 at first, ×2 from level 10, ×3 from level 20). The place with the most votes wins, as long as at least ${BOM_MIN} different people voted for it. You can only vote for places where you’ve had a verified visit this month, so the votes come from people who go there now. Winners are crowned on the 1st and show the award on their page. Votes are private: only the totals are shown.</p>
    <div class="chips mini" role="group" aria-label="District">${DISTS.map(x=>`<button data-bomd="${x}" class="${x===dist?"on":""}" aria-pressed="${x===dist}">${x}${s.ldist && s.ldist.has(x) ? " ♥" : ""}</button>`).join("")}</div>
    ${lw.length ? `<div class="card"><h3>Last winner in ${esc(dist)}</h3>${lw.map(x=>`<button class="card" data-bar="${esc(x.v)}"><b>${esc(bars[x.v].name)}</b><br><span class="muted">${monthName(x.m)} · ${fmtV(x.n)} ${vWord(x.n)}</span></button>`).join("")}</div>` : ""}
    <div class="card"><h3>${esc(dist)} votes so far for ${month}</h3>${!d ? late("bom", loadBom, "the votes") : top.length ? `<ol class="lb">${top.map(bomRow).join("")}</ol>` : `<p class="muted">No votes in ${esc(dist)} yet this month. Be the first!</p>`}</div>
    <div class="card"><h3>Your ${esc(dist)} votes</h3>${voteRows}</div>
    ${boyCard(dist, b)}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-bomb]"); if(!b) return; s.bomB = b.dataset.bomb; render(true); });
app.addEventListener("click", e=>{ const b = e.target.closest("[data-bomd]"); if(!b) return; s.bomD = b.dataset.bomd; render(true); });
const BOMERR = {not_visited:"You can only vote for bars where you’ve had a verified visit this month.", own_bar:"You can’t vote for a bar you run.", no_votes_left:"You’ve used your 3 free votes for that district this month. You get 3 new ones on the 1st."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-bom]"); if(!b) return;
  if(b.dataset.bom==="open"){ openBom(); return; }
  if(b.dataset.bom==="vote" && s.acct){
    b.disabled = true;
    const {data, error} = await sb.rpc("vote_bar", {p_venue:b.dataset.v});
    if(error){ const k = Object.keys(BOMERR).find(x=>(error.message || "").includes(x)); toolNote("Vote not counted", k ? BOMERR[k] : "Your vote couldn’t be counted. Please try again."); render(true); return; }
    await Promise.all([loadPassport(false), loadBom()]);
    toolNote("Vote counted", `Thanks! ${bars[b.dataset.v] ? esc(bars[b.dataset.v].name) : "That bar"} got your vote. ${data > 0 ? `You have ${data} vote${data===1?"":"s"} left this month.` : "That was your last vote this month."}`);
    render(true);
  }
});

// ---------- Points, levels and achievements for bars and acts (migration 042) ----------
// Customers earn these for the business: check-ins, verified visits, reviews, people going to shows, verified visits on a show night, followers.
const BIZ_NAMES = ["New Find","Discovered","Familiar","Favoured","Stellar","Heroic","Celebrated","Famous","Iconic","Legendary"];
// Monthly ones (and per-night ones) can be earned again and again; lifetime ones once (migration 056)
const BIZ_ACH = {
  venue: [["month","Busy nights (check-ins)", [["v_busy10","🔥","Busy Night","10 check-ins in one night","bronze"],["v_busy25","🎉","Packed House","25 check-ins in one night","silver"],["v_busy50","🚀","Rammed","50 check-ins in one night","gold"]]],
          ["month","Nights people stayed", [["vs_n10","🛋️","Crowd That Stayed","10 verified visits in one night (people who checked in and confirmed they stayed)","bronze"],["vs_n25","🌙","Nobody Left Early","25 verified visits in one night","silver"],["vs_n50","🔐","Lock-In","50 verified visits in one night","gold"]]],
          ["month","Verified visits in a month", [["vsm_50","⏳","Staying Power","50 verified visits in one month","bronze"],["vsm_200","🧲","Hard to Leave","200 verified visits in one month","silver"],["vsm_750","🏠","Second Home","750 verified visits in one month","gold"]]],
          ["month","Check-ins in a month", [["vm_ci100","📈","Good Month","100 check-ins in one month","bronze"],["vm_ci300","⭐","Great Month","300 check-ins in one month","silver"],["vm_ci1000","💥","Massive Month","1,000 check-ins in one month","gold"],["vm_ci1500","👑","Month of Legends","1,500 check-ins in one month (rammed every night)","legend"]]],
          ["month","Regulars in a month", [["v_reg10","🙋","Local Crowd","10 Regulars in one month","bronze"],["v_reg25","🍻","Familiar Faces","25 Regulars in one month","silver"],["v_reg50","🏡","Home From Home","50 Regulars in one month","gold"],["v_reg100","🏰","Local Institution","100 Regulars in one month","legend"]]],
          ["month","Buzz this month", [["vm_rev5","🗨️","Buzzing","5 reviews in one month","bronze"],["vm_rev20","📣","Talk of the Town","20 reviews in one month","silver"],["vm_fol10","✨","Rising Star","10 new followers in one month","bronze"],["vm_fol50","📈","Trending","50 new followers in one month","silver"]]],
          ["month","What’s on this month", [["vm_host8","🗓️","Busy Month","8 events of any kind in one month (quiz, pool, shows…)","bronze"],["vm_fullcal","📆","Full Calendar","Something on every single night of a month","gold"],["vm_show8","🎸","Live Every Weekend","8 shows with an act in one month","silver"],["vm_other8","🎱","Always Something On","8 events without an act in one month (quiz, pool, karaoke, parties…)","silver"],["vm_host20","🎭","A Show Every Night","20 shows with an act in one month","gold"]]],
          ["month","Bar of the Month and Year", [["v_bom","🏆","Bar of the Month","Win Bar of the Month in your district","gold"],["v_boy","👑","Bar of the Year","Win Bar of the Year in your district: the most Bar of the Month votes over the whole year","legend"]]],
          ["month","Leaderboards", [["vlb_d10","🔟","District Top Ten","Finish a month in the top 10 for points in your district","bronze"],["vlb_i10","🗺️","Island Top Ten","Finish a month in the top 10 for points on the whole island","silver"],["vlb_d3","🥉","District Podium","Finish a month in the top 3 for points in your district","silver"],["vlb_d1","🥇","District Champion","Finish a month top for points in your district","gold"],["vlb_i1","🏝️","Island Champion","Finish a month top for points on the whole island","legend"],["vlb_ci1","🚪","Busiest in the District","Most check-ins in your district in a month","silver"],["vlb_fol1","📈","Most Followed This Month","Most new followers in your district in a month","silver"]]],
          ["month","Sports nights", [["sp_crowd10","📺","Big Screen Crowd","10 fans watched one match here","silver"],["sp_crowd30","🏟️","Stadium Atmosphere","30 fans watched one match here","gold"],["spm_show8","📅","Fixture-Packed Month","Show 8 matches in one month","bronze"],["spm_fans50","⚽","Matchday Month","50 fans watched matches here in one month","silver"]]],
          ["life","Sports bar", [["sp_show1","📺","Game On","Show your first match","bronze"],["sp_show25","🍺","Sports Bar","Show 25 matches","silver"],["sp_show100","🏟️","Home of Sport","Show 100 matches","gold"],["sp_fans25","🙌","Fans Welcome","25 fans watched matches here","bronze"],["sp_fans100","🧲","Matchday Magnet","100 fans watched matches here","silver"],["sp_fans500","🏰","Fortress","500 fans watched matches here","gold"],["sp_loyal5","🧣","Supporters Club","5 fans have watched 3 or more matches here","silver"],["sp_loyal20","🔟","Twelfth Man","20 fans have watched 3 or more matches here","gold"]]],
          ["month","Deals", [["vdn_red10","⏰","Happy Hour Rush","10 deal codes used in one night","silver"],["vdm_red20","🍹","Deal of the Month","20 deal codes used in a month","bronze"],["vdm_red100","🛍️","Deal Rush","100 deal codes used in a month","silver"]]],
          ["life","Deals", [["vd_red1","🤝","Deal Done","A customer used one of your deal codes for the first time","bronze"],["vd_red50","🏷️","Bargain Spot","50 deal codes used","silver"],["vd_red250","💸","Deal Destination","250 deal codes used","gold"],["vd_red1000","🏝️","Island Bargain","1,000 deal codes used","legend"],
            ["vd_used5","🎟️","Offer Maker","5 different deals used by customers","bronze"],["vd_used25","🏭","Deal Factory","25 different deals used by customers","silver"],
            ["vd_weeks4","🍸","Happy Hour Hero","A weekly deal used in 4 different weeks","silver"],["vd_weeks12","🥂","Happy Hour Institution","A weekly deal used in 12 different weeks","gold"],
            ["vd_reg10","👑","Treat Your Regulars","Regulars used your Regulars-only deals 10 times","silver"]]],
          ["life","Getting started", [["v_verified","✅","Verified","The owner was verified. A one-off boost to get you going","bronze"]]],
          ["life","Loyal followers", [["vl_keep10","💛","Loyal Ten","10 people have followed you for a year or more","bronze"],["vl_keep50","🧡","Loyal Fifty","50 people have followed you for a year or more","silver"],["vl_keep100","❤️","Loyal Hundred","100 people have followed you for a year or more","gold"],["vl_keep3_10","🤞","Old Friends","10 people have followed you for 3 years or more","silver"],["vl_keep3_50","⚓","Through Thick and Thin","50 people have followed you for 3 years or more","gold"],["vl_keep3_100","♾️","Lifers","100 people have followed you for 3 years or more","legend"]]],
          ["life","Check-ins", [["v_ci100","💯","Hundred Club","100 check-ins","bronze"],["v_ci1000","🏛️","Thousand Nights","1,000 check-ins","silver"],["v_ci5000","🗿","Island Landmark","5,000 check-ins","gold"],["v_ci10000","👑","Cyprus Classic","10,000 check-ins","legend"]]],
          ["life","Verified visits", [["vs_100","🛎️","Worth Staying For","100 verified visits","bronze"],["vs_1000","🏨","A Place to Stay","1,000 verified visits","silver"],["vs_5000","🌴","Island Hangout","5,000 verified visits","gold"]]],
          ["life","Regulars", [["vl_reg100","🤝","Loyal Following","100 different people have been Regulars","silver"],["vl_reg500","🏘️","Community Hub","500 different people have been Regulars","gold"],["vl_reg1000","🏝️","Island Home","1,000 different people have been Regulars","legend"]]],
          ["life","Reviews and fans", [["v_rev10","💬","Talked About","10 reviews","bronze"],["v_rev50","📣","Word of Mouth","50 reviews","silver"],["v_rev250","💖","Much Loved","250 reviews","gold"],["v_fol25","❤️","Fan Club","25 followers","bronze"],["v_fol100","💞","Big Following","100 followers","silver"],["v_fol500","🌍","Island Favourite","500 followers","gold"],["v_fol1000","💫","Island Icon","1,000 followers","legend"]]],
          ["life","Shows hosted", [["vl_host25","🎤","The Stage Is Set","25 shows with an act","bronze"],["vl_host100","🎸","Live Music Venue","100 shows with an act","silver"],["vl_host500","🏟️","Island Stage","500 shows with an act","gold"]]],
          ["life","Leaderboard titles", [["vl_lb3","👑","Reigning Champion","District Champion in 3 different months","gold"],["vl_lb12","🏰","Dynasty","District Champion in 12 different months","legend"],["vl_pod6","🏅","Podium Regular","Finish in your district’s top 3 in six different months","gold"],["vl_d10x6","📊","Always in the Mix","Finish in your district’s top 10 in six different months","gold"]]],
          ["life","Bar of the Month and Year wins", [["v_bom3","🌟","Hall of Fame","Win Bar of the Month 3 times","gold"],["v_bom12","📅","A Year of Wins","Win Bar of the Month 12 times (a year’s worth)","gold"],["v_bom30","👑","Island Royalty","Win Bar of the Month 30 times","legend"],["v_boy3","🏰","Triple Crown","Win Bar of the Year 3 times","legend"]]]],
  act: [["month","Busy show nights", [["a_busy10","🔥","Busy Night","10 verified visits at the bar on one of your show nights","bronze"],["a_busy25","🎉","Packed House","25 verified visits on one show night","silver"],["a_busy50","🚀","Rammed","50 verified visits on one show night","gold"]]],
        ["month","Crowds at one show", [["a_show10","🎤","Full Room","10 people going to one show","bronze"],["a_show25","🎸","Packed Out","25 people going to one show","silver"],["a_show50","🌟","Headliner","50 people going to one show","gold"]]],
        ["month","Your month", [["am_going25","📅","Busy Month","25 people going to your shows in one month","bronze"],["a_month100","🗓️","Month of Gigs","100 people going in one month","silver"],["a_month250","🚌","On Tour","250 people going in one month","gold"],["am_att50","👏","Big Month","50 verified visits on your show nights in one month","silver"]]],
        ["month","Buzz this month", [["am_rev5","🗨️","Buzzing","5 reviews in one month","bronze"],["am_rev20","📣","Talk of the Town","20 reviews in one month","silver"],["am_fol10","✨","Rising Star","10 new followers in one month","bronze"],["am_fol50","📈","Trending","50 new followers in one month","silver"]]],
        ["month","Fans this month", [["am_fans5","🔁","Repeat Crowd","5 people came to 2 or more of your shows in one month","bronze"],["am_fans20","🫶","Loyal Crowd","20 people came to 2 or more of your shows in one month","silver"]]],
        ["month","Leaderboards", [["alb_i10","🔟","Top Ten Act","Finish a month in the island’s top 10 acts for points","bronze"],["alb_i3","🥉","Podium Act","Finish a month in the top 3 acts","silver"],["alb_i1","🥇","Act of the Month","Finish a month as the top act on the island","gold"],["alb_go1","👥","Biggest Crowds","Most people going to your shows in a month","silver"]]],
        ["month","Gigs this month", [["am_gig4","🎶","Weekly Slot","4 shows in one month","bronze"],["am_gig12","🥁","Gigging Machine","12 shows in one month","silver"]]],
        ["life","Getting started", [["a_verified","✅","Verified","The act was verified. A one-off boost to get you going","bronze"]]],
        ["life","Loyal followers", [["al_keep10","💛","Loyal Ten","10 people have followed you for a year or more","bronze"],["al_keep50","🧡","Loyal Fifty","50 people have followed you for a year or more","silver"],["al_keep100","❤️","Loyal Hundred","100 people have followed you for a year or more","gold"],["al_keep3_10","🤞","Old Friends","10 people have followed you for 3 years or more","silver"],["al_keep3_50","⚓","Through Thick and Thin","50 people have followed you for 3 years or more","gold"],["al_keep3_100","♾️","Lifers","100 people have followed you for 3 years or more","legend"]]],
        ["life","Live crowds", [["a_att50","👏","Crowd Pleaser","100 verified visits on your show nights","bronze"],["a_att500","👑","Island Famous","500 verified visits on your show nights","gold"],["a_att2000","🌋","Living Legend","2,000 verified visits on your show nights","legend"]]],
        ["life","Reviews and fans", [["a_rev10","💬","Talked About","10 reviews","bronze"],["a_rev50","📣","Word of Mouth","50 reviews","silver"],["a_rev250","💖","Much Loved","250 reviews","gold"],["a_fol25","❤️","Fan Club","25 followers","bronze"],["a_fol100","💞","Big Following","100 followers","silver"],["a_fol500","🌍","Island Favourite","500 followers","gold"],["a_fol1000","💫","Island Icon","1,000 followers","legend"]]],
        ["life","Superfans", [["al_super10","💜","Fan Base","10 people have seen you on 5 or more nights","silver"],["al_super50","🔥","Cult Following","50 superfans","gold"],["al_super250","🌋","Island Phenomenon","250 superfans","legend"]]],
        ["life","Leaderboard titles", [["al_lb3","📀","Chart Topper","Act of the Month 3 times","gold"],["al_lb12","🎖️","Island Headliner","Act of the Month 12 times","legend"],["al_i3x3","🏅","Podium Regular","Finish in the island’s top 3 acts in three different months","silver"],["al_i10x6","📊","Always on the Bill","Finish in the island’s top 10 acts in six different months","gold"]]],
        ["life","Shows played", [["al_gig10","🚐","On the Circuit","10 shows","bronze"],["al_gig50","🎙️","Seasoned Pro","50 shows","silver"],["al_gig200","🏝️","Island Veteran","200 shows","gold"]]]]
};
const BIZ_REPEAT = new Set();
const BIZ_ACH_BY = {}; for(const kind in BIZ_ACH) for(const [per, , list] of BIZ_ACH[kind]) for(const [code, icon, name, desc, tier] of list){ BIZ_ACH_BY[code] = {code, icon, name, desc, tier, per}; if(per==="month") BIZ_REPEAT.add(code); }
const BIZ_WAYS = {venue:[["Get verified as the owner (once)","25"],["Every year on the day you were verified: an anniversary gift to spend (not counted towards your level or leaderboards)","100"],["Someone checks in","1"],["They confirm they stayed (a verified visit)","+2"],["Someone reviews you","5"],["Someone says they’re going to one of your shows","1"],["…and they come, checked automatically during the show","+3"],["Someone watches a match you’re showing","2"],["Someone follows you","1"],["Someone adds you to their favourites","2"],["You unlock a repeatable achievement","10 to 100"],["You unlock a one-time (lifetime) achievement","25 to 250"]],
  act:[["Get verified as the owner (once)","25"],["Every year on the day you were verified: an anniversary gift to spend (not counted towards your level or leaderboards)","100"],["Someone says they’re going to your show","1"],["Someone checks in by hand while your show is on, or the app checks them automatically while it’s on (and their stay is verified)","2"],["…and they’d said they were going (kept their word)","+3"],["Someone reviews you","5"],["Someone follows you","1"],["Someone adds you to their favourites","2"],["You unlock a repeatable achievement","10 to 100"],["You unlock a one-time (lifetime) achievement","25 to 250"]]};
const bizLevelOf = (pts, kind) => levelCalc(pts, BIZ_NAMES, LV_BASE[kind] || LV_BASE.venue);
s.bizp = {};
async function loadBizProfile(kind, id){
  const key = kind + ":" + id; if(!sb) return;
  const old = s.bizp[key] = Object.assign(s.bizp[key] || {}, {loading:true, at:Date.now()});
  const {data, error} = await sb.rpc("biz_profile", {p_kind:kind, p_target:id});
  s.bizp[key] = {d: error ? old.d : data, err:!!error, at:Date.now()}; render(true); // what was already shown stays if a refresh fails
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-bizre]"); if(!b) return; const [kind, id] = b.dataset.bizre.split("|"); loadBizProfile(kind, id); render(true); });
// Highlighted shows (087): bought with business points, shown with an outline in the Events list
const HL = new Set();
async function loadHighlights(){ if(!sb) return; const {data, error} = await sb.from("event_highlights").select("event_id"); if(error) return; HL.clear(); (data || []).forEach(r=>HL.add(r.event_id)); render(true); }
function hlRow(e){
  if(HL.has(e.id)) return `<span class="muted">✨ Highlighted in the Events list until it’s over</span>`;
  return `<span class="chips"><button data-bx="hl" data-v="${e.id}">✨ Highlight it (100 points)</button></span>`;
}
// Thank your Regulars (087): send this month's and last month's Regulars bonus points from the bar's own points
s.thanks = {}; s.thanksLoading = {}; s.thanksForm = {};

/* ===== Set the venue's map pin (migration 194): owners and admins ===== */
// The pin is where people check in, so a wrong pin means customers in the bar get told they're too far away.
// "Set location" opens the place-the-pin map centred on the current pin; "Set location" there saves it.
// The old spot is kept on the server so event listings that still use the old address keep matching.
s.vloc = null; // {k, back:{...}, busy}
function vlocCard(k){
  const p = BPOS[k];
  return `<div class="card" style="border:1px solid var(--line);margin-top:12px;gap:6px"><h3>📍 Map pin</h3>
    <p><b>This is where people check in to ${esc(bars[k] ? bars[k].name : "your venue")}.</b> If the pin is in the wrong place, customers standing in your venue may be told they’re too far away to check in.</p>
    <p class="muted">Only move it if it’s wrong. Put the pin on your entrance. ${p ? `Now at ${(+p[1]).toFixed(5)}, ${(+p[0]).toFixed(5)}.` : "It isn’t on the map yet."}</p>
    <button data-vloc="${k}" style="align-self:flex-start">📍 Set location</button></div>`;
}
const VLOC_ERR = {not_in_cyprus:"That spot isn’t in Cyprus. Please move the pin onto your venue.", not_owner:"Only the venue’s owner can move its pin.", sign_in_required:"Please sign in again."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-vloc]");
  if(b){ const k = b.dataset.vloc, p = BPOS[k] || [s.user.lng, s.user.lat];
    s.vloc = {k, back:{tab:s.tab, view:s.view, id:s.id, manage:s.manage, dp:s.dp, dst:s.dst, stack:s.stack.slice()}};
    s.pinning = "venue"; s.view = null; s.tab = "map"; s.drawing = false; s.mv = {cx:wX(p[0]), cy:wY(p[1]), sc:BPOS[k] ? 1.2 : 0.3}; render(false); window.scrollTo(0, 0); return; }
  const m = e.target.closest("[data-pin]"); if(!m || s.pinning!=="venue" || !s.vloc) return;
  e.stopImmediatePropagation(); // the add-a-bar pin handler must not run
  const v = s.vloc, back = () => { Object.assign(s, {tab:v.back.tab, view:v.back.view, id:v.back.id, manage:v.back.manage, dp:v.back.dp, dst:v.back.dst, stack:v.back.stack}); s.pinning = false; s.mv = null; s.vloc = null; render(false); };
  if(m.dataset.pin!=="use"){ back(); return; }
  if(v.busy) return; v.busy = true;
  const lat = toLat(s.mv.cy), lng = toLng(s.mv.cx);
  const {data, error} = await sb.rpc("set_venue_location", {p_venue:v.k, p_lat:lat, p_lng:lng});
  v.busy = false;
  if(error){ toolNote("Location not saved", VLOC_ERR[(error.message || "").trim()] || "We couldn’t save the new location. Please try again."); render(true); return; }
  BPOS[v.k] = [lng, lat]; if(bars[v.k]) bars[v.k].noPin = false;
  back(); toolNote("Location saved", `The pin for ${bars[v.k] ? bars[v.k].name : "your venue"} has moved${data && +data.moved_m ? ` ${nTxt(+data.moved_m, "metre", "metres")}` : ""}. Check-ins now use the new spot. Event listings that use the old address still find you.`); render(true);
}, true);
