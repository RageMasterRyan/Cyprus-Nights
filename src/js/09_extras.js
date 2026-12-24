/* ===== Closed periods (088): a single closed day, or a close-and-return range, set by the owner ===== */
const clTxt = c => c.from===c.to ? `Closed on ${fmtLong(c.from)}` : `Closed from ${fmtLong(c.from)}, back open on ${fmtLong(addDays(c.to, 1))}`;
async function loadClosures(){
  if(!sb) return;
  const {data, error} = await allRows(()=>sb.from("closures").select("id,kind,target,from_date,to_date,note").gte("to_date", addDays(TODAY, -1)).order("from_date").order("id"));
  if(error) return;
  for(const k in CLOSED) delete CLOSED[k];
  (data || []).forEach(r=>{ (CLOSED[r.target] || (CLOSED[r.target] = [])).push({id:r.id, kind:r.kind, from:r.from_date, to:r.to_date, note:r.note || ""}); });
  render(true);
}
// Shown near the top of a bar's or taxi firm's page: closed today, or closed soon
function closureNotice(k){
  const list = (CLOSED[k] || []).filter(c=>c.to >= TODAY);
  if(!list.length) return "";
  const now = list.find(c=>c.from <= TODAY), soon = list.filter(c=>c !== now && c.from <= addDays(TODAY, 60));
  if(!now && !soon.length) return "";
  return `<div class="card closed-note" role="note"><h3>🚪 ${now ? (now.from===now.to ? "Closed today" : `Closed now, back open on ${fmtLong(addDays(now.to, 1))}`) : "Closed soon"}</h3>${now && now.note ? `<p>${esc(now.note)}</p>` : ""}
    ${soon.length ? `<ul class="cl-list">${soon.map(c=>`<li>${clTxt(c)}${c.note ? ` <span class="muted">· ${esc(c.note)}</span>` : ""}</li>`).join("")}</ul>` : ""}</div>`;
}
s.clf = {};
function closuresCard(kind, id){
  const key = kind + ":" + id, f = s.clf[key] || (s.clf[key] = {mode:"day", from:addDays(TODAY, 1), back:addDays(TODAY, 2), note:"", err:"", busy:false});
  const list = (CLOSED[id] || []).filter(c=>c.to >= TODAY);
  const to = f.mode==="day" ? f.from : (f.back ? addDays(f.back, -1) : "");
  const clash = kind==="venue" && f.from && to && to >= f.from ? events.filter(e=>e.bar===id && !e.cancelled && e.date>=f.from && e.date<=to) : [];
  const body = `<p class="muted">Closing for a day, a holiday or the winter? Add it here. On those days your ${kind==="venue" ? "bar" : "firm"} shows as closed on the map and your page, whatever your weekly hours say.${kind==="venue" ? " Followers are told when a closure starts within the next 30 days." : ""}</p>
    ${list.length ? `<h4 class="ach-g">Coming up</h4><ul class="cl-list">${list.map(c=>`<li><span>${clTxt(c)}${c.note ? ` <span class="muted">· ${esc(c.note)}</span>` : ""}</span> <button data-cl="del" data-v="${c.id}" aria-label="Remove: ${esc(clTxt(c))}">Remove</button></li>`).join("")}</ul>` : `<p class="muted">No closed days set.</p>`}
    <h4 class="ach-g">Add a closure</h4>
    <div class="seg" role="group" aria-label="Kind of closure"><button data-cl="mode" data-v="day" class="${f.mode==="day" ? "on" : ""}" aria-pressed="${f.mode==="day"}">One day</button><button data-cl="mode" data-v="range" class="${f.mode==="range" ? "on" : ""}" aria-pressed="${f.mode==="range"}">From a date until a return date</button></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div style="flex:1;min-width:140px"><label class="fl" for="cl-from">${f.mode==="day" ? "Closed on" : "Closed from"}</label><input type="date" id="cl-from" data-clf="from" value="${f.from}" min="${TODAY}" max="${addDays(TODAY, 730)}"></div>
    ${f.mode==="range" ? `<div style="flex:1;min-width:140px"><label class="fl" for="cl-back">Back open on</label><input type="date" id="cl-back" data-clf="back" value="${f.back}" min="${addDays(f.from || TODAY, 1)}" max="${addDays(TODAY, 1100)}"></div>` : ""}</div>
    <label class="fl" for="cl-note">Reason (optional)</label><input type="text" id="cl-note" data-clf="note" maxlength="120" value="${esc(f.note)}" placeholder="e.g. Closed for the winter, private party">
    ${clash.length ? `<p class="muted" role="note">⚠️ You have ${nTxt(clash.length, "show", "shows")} on those dates (${clash.slice(0, 3).map(e=>esc(e.title) + " on " + fmt(e.date)).join(", ")}${clash.length > 3 ? "…" : ""}). Cancel ${clash.length===1 ? "it" : "them"} under your shows so people going are told.</p>` : ""}
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}
    <button class="cta" data-cl="add" ${f.busy ? "disabled" : ""}>${f.busy ? "Saving…" : "Add this closure"}</button>`;
  return foldCard("dash:closed:" + key, `🚪 Closed days${list.length ? ` (${list.length})` : ""}`, false, body);
}
const CLERR = {not_owner:"Only the verified owner can change closed days.", bad_dates:"Please pick dates from today onwards. The return date must be after the closing date, and one closure can be up to a year.", bad_note:"Please keep the reason under 120 characters.", too_many:"You can have up to 20 closures coming up. Remove one first."};
const clKey = () => { const m = s.manage || ""; const i = m.indexOf(":"); if(i < 0) return null; const v = m.slice(0, i), id = m.slice(i + 1); return {kind:v==="bar" ? "venue" : v, id}; };
app.addEventListener("input", e=>{ const t = e.target; if(!t.dataset || !("clf" in t.dataset)) return; const k = clKey(); if(!k) return; const f = s.clf[k.kind + ":" + k.id]; if(!f) return; f[t.dataset.clf] = t.value; if(t.dataset.clf==="from" && f.back && f.back <= t.value) f.back = addDays(t.value, 1); if(t.dataset.clf!=="note") render(true); });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-cl]"); if(!b || !sb) return;
  const k = clKey(); if(!k) return; const f = s.clf[k.kind + ":" + k.id]; if(!f) return;
  const v = b.dataset.cl;
  if(v==="mode"){ f.mode = b.dataset.v; f.err = ""; render(true); return; }
  if(v==="del"){ if(!confirm("Remove this closure? You’ll show as open on those days again, by your weekly hours.")) return; b.disabled = true; const {error} = await sb.rpc("delete_closure", {p_id:b.dataset.v}); if(error){ toolNote("Not removed", CLERR[Object.keys(CLERR).find(x=>(error.message || "").includes(x))] || "That couldn’t be removed. Please try again."); render(true); return; } await loadClosures(); toolNote("Closure removed", "Those days show your normal hours again."); return; }
  if(v==="add"){
    const to = f.mode==="day" ? f.from : (f.back ? addDays(f.back, -1) : "");
    if(!f.from || !to || to < f.from){ f.err = f.mode==="day" ? "Please choose the day you’re closed." : "Please choose a return date after the closing date."; render(true); return; }
    f.busy = true; f.err = ""; render(true);
    const {error} = await sb.rpc("add_closure", {p_kind:k.kind, p_target:k.id, p_from:f.from, p_to:to, p_note:f.note.trim() || null});
    f.busy = false;
    if(error){ f.err = CLERR[Object.keys(CLERR).find(x=>(error.message || "").includes(x))] || "That couldn’t be saved. Please try again."; render(true); return; }
    s.clf[k.kind + ":" + k.id] = null; await loadClosures();
    toolNote("Closure added", (f.mode==="day" ? "You’ll show as closed on " + fmtLong(f.from) : "You’ll show as closed from " + fmtLong(f.from) + " until " + fmtLong(f.back)) + ".");
  }
});
/* ===== Import my Facebook events (bars) ===== */
s.fbi = {}; s.fbiAsk = null;
var FBI_CALL = body => sb.functions.invoke("fb-import", {body});
async function loadFbImport(k){
  const {data, error} = await sb.rpc("fb_import_status", {p_venue:k});
  s.fbi[k] = error ? {err:true} : (data || {connected:false}); render(true);
}
function fbImportCard(k){
  if(!fbPageOf("venue", k)) return "";
  const x = s.fbi[k];
  if(x===undefined){ if(sb){ s.fbi[k] = null; loadFbImport(k); } return ""; }
  if(x===null) return "";
  const page = fbPageOf("venue", k), pageTxt = esc(page.replace(/^https?:\/\/(www\.)?/,"").replace(/\/$/,""));
  let body;
  if(x.err) body = `<p class="muted">We couldn’t load this just now.</p>`;
  else if(!x.connected) body = `<p>Let Cyprus Nights read your official Facebook page (<a href="${esc(page)}" target="_blank" rel="noopener">${pageTxt}</a>) every Monday:</p>
    <ul><li><b>Facebook Events</b> you create are added here as shows automatically, marked “from the bar’s Facebook page”.</li>
    <li><b>Posts that look like a show</b> (“Live tonight…”) are checked by our team before they’re added.</li></ul>
    <p class="muted">You sign in with Facebook and allow Cyprus Nights to see your Pages and read their posts and events. We keep only a key for this one page, locked away on our server, use it only to read, never post, and you can stop at any time.</p>
    ${PROVIDERS.facebook ? `<button class="cta" data-fbi="connect" data-id="${esc(k)}"${s.fbBusy==="imp:"+k ? " disabled" : ""}>${s.fbBusy==="imp:"+k ? "Opening Facebook…" : "📘 Import my Facebook events"}</button>` : `<p class="muted">Facebook sign-in isn’t switched on yet, so this can’t be set up today.</p>`}`;
  else {
    const last = x.last_run_at ? new Date(x.last_run_at).toLocaleString("en-GB", {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"}) : null;
    body = `<p>✅ Reading <b>${esc(x.page_name || "your page")}</b> every Monday. ${nTxt(+x.total || 0, "show has", "shows have")} come from it so far.</p>
      <p class="muted">${last ? `Last checked ${last}${x.last_error ? "" : `: ${nTxt(+x.last_new || 0, "new event", "new events")} added${x.last_posts ? `, ${nTxt(+x.last_posts, "post", "posts")} sent to our team to check` : ""}.`}` : "Not checked yet."}</p>
      ${x.last_error ? `<p class="un-bad" role="alert">The last check didn’t work: Facebook said “${esc(x.last_error)}”. If you changed your Facebook password or removed Cyprus Nights from Facebook, connect it again.</p>` : ""}
      <div class="chips"><button data-fbi="run" data-id="${esc(k)}">🔄 Check now</button>
      ${x.last_error ? `<button data-fbi="connect" data-id="${esc(k)}">Connect again</button>` : ""}
      ${s.fbiAsk===k ? `<button class="cta" data-fbi="off" data-id="${esc(k)}">Yes, stop importing</button><button data-fbi="keep" data-id="${esc(k)}">Keep it</button>` : `<button data-fbi="ask" data-id="${esc(k)}">Stop importing</button>`}</div>
      <p class="muted">Stopping deletes our key for your page straight away. Shows already added stay; you can cancel them as normal.</p>`;
  }
  return foldCard("dash:fbi:" + k, "📘 Facebook events", !x.connected || !!x.last_error, body);
}
async function fbImportStart(k){
  if(!s.acct){ goLogin(); return; }
  s.fbBusy = "imp:" + k; render(true);
  if(s.ids===null || s.ids===undefined) await loadIdentities();
  const linked = Array.isArray(s.ids) && s.ids.some(x=>x.provider==="facebook");
  try{ sessionStorage.setItem("cn-fbimport", JSON.stringify({venue:k})); sessionStorage.setItem("cn-return", JSON.stringify({tab:s.tab, view:s.view, id:s.id})); if(!linked) sessionStorage.setItem("cn-linking", "facebook"); }catch(err){}
  const options = {scopes:"pages_show_list,pages_read_engagement", ...(IN_APP ? {redirectTo:APP_LOGIN, skipBrowserRedirect:true} : {redirectTo: location.origin + location.pathname})};
  const {data, error} = linked ? await sb.auth.signInWithOAuth({provider:"facebook", options}) : await sb.auth.linkIdentity({provider:"facebook", options});
  if(error || !data || !data.url){
    s.fbBusy = null; try{ sessionStorage.removeItem("cn-fbimport"); sessionStorage.removeItem("cn-linking"); }catch(err){}
    s.note = error && /manual linking/i.test(error.message) ? "linkOff" : "fbvErr"; render(true); return;
  }
  if(IN_APP){ try{ await window.Capacitor.Plugins.Browser.open({url:data.url}); }catch(err){ s.note = "fbvErr"; } s.fbBusy = null; render(true); }
  else location.assign(data.url);
}
async function fbImportFinish(token){
  let p = null; try{ p = JSON.parse(sessionStorage.getItem("cn-fbimport") || "null"); sessionStorage.removeItem("cn-fbimport"); }catch(err){}
  if(!p || !token) return;
  NOTES.fbiRes = ["Connecting your Facebook page…", "This takes a few seconds."]; s.note = "fbiRes"; render(true);
  const {data, error} = await FBI_CALL({action:"connect", venue:p.venue, token});
  if(error || !data){ NOTES.fbiRes = ["That didn’t work", "We couldn’t connect your Facebook page just now. Please try again."]; s.note = "fbiRes"; render(true); return; }
  if(data.ok){
    NOTES.fbiRes = ["Your Facebook page is connected 🎉", `We’ll read ${esc(data.page || "your page")} every Monday.${data.error ? "" : ` First check: ${nTxt(+data.added || 0, "new event", "new events")} added${data.posts ? `, and ${nTxt(+data.posts, "post", "posts")} sent to our team to check` : ""}.`}`];
    s.note = "fbiRes"; delete s.fbi[p.venue]; await reloadEvents(); render(true); return;
  }
  const msg = data.error==="not_set_up" ? "This needs one more setup step on our side (the Facebook app keys). Please try again later."
    : data.error==="no_match" ? `None of the Facebook Pages you manage${(data.pages || []).length ? ` (${data.pages.map(esc).join(", ")})` : ""} is the page we have for this bar. If our link is wrong, use “Report a problem” on the bar’s page.`
    : (FBV_MSG[data.error] || "Something went wrong. Please try again.");
  NOTES.fbiRes = ["Not connected", msg]; s.note = "fbiRes"; render(true);
}
// Back from Facebook with its key: hand it to whichever step asked for it
function fbTokenBack(token){
  if(!token) return;
  if(sessionStorage.getItem("cn-fbimport")) fbImportFinish(token);
  else if(sessionStorage.getItem("cn-fbverify")) fbVerifyFinish(token);
}
async function fbImportAct(a, k){
  if(a==="connect") return fbImportStart(k);
  if(a==="ask" || a==="keep"){ s.fbiAsk = a==="ask" ? k : null; render(true); return; }
  if(a==="off"){
    s.fbiAsk = null; const {error} = await sb.rpc("fb_import_off", {p_venue:k});
    NOTES.fbiRes = error ? ["That didn’t work", "Please try again."] : ["Stopped", "We’ve stopped reading your Facebook page and deleted our key for it."];
    s.note = "fbiRes"; delete s.fbi[k]; render(true); return;
  }
  if(a==="run"){
    const {error} = await sb.rpc("fb_import_run", {p_venue:k});
    NOTES.fbiRes = !error ? ["Checking now", "We’re reading your Facebook page. New events appear in a minute or two."]
      : /too_soon/.test(error.message) ? ["Just checked", "Your page was checked in the last few minutes. Please wait a moment before checking again."]
      : ["That didn’t work", "Please try again."];
    s.note = "fbiRes"; render(true);
    if(!error) setTimeout(()=>{ delete s.fbi[k]; reloadEvents().then(()=>render(true)); }, 45000);
  }
}
function thanksCard(k){
  const x = s.thanks[k];
  if(!x){ const key = "thanks:" + k, h = late(key, async ()=>{ const {data, error} = await sb.rpc("thanks_info", {p_venue:k}); if(error) return false; s.thanks[k] = data || {regulars:0}; }, "your Regulars");
    return LATE[key]==="failed" ? `<div class="card"><h3>💛 Thank your Regulars</h3>${h}</div>` : ""; }
  const f = s.thanksForm[k] || (s.thanksForm[k] = {each:10, msg:"", err:"", busy:false}), n = +x.regulars || 0, bp = bizP("venue", k), bal = bp ? +bp.balance || 0 : null;
  const next = x.next && new Date(x.next) > new Date() ? new Date(x.next).toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"short"}) : null;
  const body = !n ? `<p class="muted">You don’t have any Regulars yet. A Regular is someone with verified visits on 3 different nights, each within 30 days of the last, who keeps coming back at least once every 30 days. Once you have some, you can thank them here with bonus points.</p>`
    : next ? `<p>You thanked your Regulars recently. You can do it again on <b>${next}</b>.</p>`
    : `<p>Send your <b>${nTxt(n, "Regular", "Regulars")}</b> bonus points from your business points, with a short message.</p>
      <div class="chips" role="group" aria-label="Points for each Regular">${[5,10,25].map(v=>`<button data-bx="each" data-v="${v}" class="${f.each===v ? "on" : ""}" aria-pressed="${f.each===v}">+${v} each</button>`).join("")}</div>
      <label class="fl" for="thx-msg">Message (optional)</label><input type="text" id="thx-msg" data-thxmsg maxlength="140" value="${esc(f.msg)}" placeholder="e.g. Thanks for a brilliant December!">
      <p class="muted">Cost: <b>${f.each * n} points</b>${bal != null ? ` · you have ${bal.toLocaleString("en-GB")}` : ""}. Once a week at most. Your own account is never included.</p>
      ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-bx="thank" ${f.busy ? "disabled" : ""}>${f.busy ? "Sending…" : `🎁 Send thanks to ${nTxt(n, "Regular", "Regulars")}`}</button>`;
  return foldCard("dash:thanks:" + k, "🎁 Thank your Regulars", false, body);
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "thxmsg" in t.dataset && s.manage){ const k = s.manage.slice(s.manage.indexOf(":") + 1); if(s.thanksForm[k]) s.thanksForm[k].msg = t.value; } });
const BXERR = {not_enough_points:"There aren’t enough business points for that yet.", too_many:"You already have 3 highlighted shows coming up. Wait until one is over.", already_owned:"That show is already highlighted.", not_upcoming:"That show is over or cancelled.", not_owner:"Only the verified owner can do that.", too_soon:"You can thank your Regulars once a week.", no_regulars:"You don’t have any Regulars right now."};
const bxErr = e => { const k = Object.keys(BXERR).find(x=>((e && e.message) || "").includes(x)); return k ? BXERR[k] : "That didn’t work. Please try again."; };
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-bx]"); if(!b || !sb) return;
  const v = b.dataset.bx, i = (s.manage || "").indexOf(":"), mk = i > 0 ? s.manage.slice(i + 1) : null, mv = i > 0 ? s.manage.slice(0, i) : null;
  if(v==="hl"){
    const ev = events.find(x=>x.id===b.dataset.v); if(!ev) return;
    if(!confirm(`Highlight “${ev.title}” in the Events list until it’s over? This costs 100 business points.`)) return;
    b.disabled = true; const {error} = await sb.rpc("highlight_event", {p_event:ev.id});
    if(error){ toolNote("Not highlighted", bxErr(error)); render(true); return; }
    HL.add(ev.id); if(mv && mk) loadBizProfile(mv==="bar" ? "venue" : mv, mk); toolNote("Highlighted", "“" + ev.title + "” now stands out in the Events list until it’s over."); render(true); return;
  }
  if(!mk) return;
  const f = s.thanksForm[mk]; if(!f) return;
  if(v==="each"){ f.each = +b.dataset.v; render(true); return; }
  if(v==="thank"){
    const n = +(s.thanks[mk] || {}).regulars || 0;
    if(!confirm(`Send +${f.each} points to each of your ${n} Regulars? This costs ${f.each * n} business points.`)) return;
    f.busy = true; f.err = ""; render(true);
    const each = f.each, {data, error} = await sb.rpc("thank_regulars", {p_venue:mk, p_each:each, p_msg:f.msg.trim() || null});
    f.busy = false;
    if(error){ f.err = bxErr(error); render(true); return; }
    s.thanksForm[mk] = null; s.thanks[mk] = null; loadBizProfile("venue", mk);
    toolNote("Thanks sent", `${nTxt(data.people, "Regular", "Regulars")} got your thank-you and +${each} points each.`); render(true);
  }
});
function bizP(kind, id){
  const x = s.bizp[kind + ":" + id];
  if(!x || (!x.loading && Date.now() - x.at > 120000)) loadBizProfile(kind, id);
  return (x && x.d) || null;
}
// Public: banner ribbon, level and featured awards; every other award behind "All awards"
function bizLevelCard(kind, id){
  const d = bizP(kind, id); if(!d || !(+d.points)) return "";
  const lv = bizLevelOf(+d.points, kind), won = Object.keys(d.unlocked || {}).filter(c=>BIZ_ACH_BY[c]);
  const TR = {legend:4, gold:3, silver:2, bronze:1};
  let feat = (d.featured || []).filter(c=>(BIZ_ACH_BY[c] && won.includes(c)) || /^(lvl|bom|boy):/.test(c));
  if(!feat.length && won.length) feat = [won.slice().sort((x,y)=>TR[BIZ_ACH_BY[y].tier] - TR[BIZ_ACH_BY[x].tier])[0]];
  const rest = won.filter(c=>!feat.includes(c));
  const chip = c => { if(!BIZ_ACH_BY[c]){ const b = badgeInfo(c); return b ? `<li class="tag t-gold" title="${b.desc}"${biA("m", c)}><span aria-hidden="true">${b.icon}</span> ${b.name}</li>` : ""; } const a = BIZ_ACH_BY[c], r = (d.repeats || {})[c]; return `<li class="tag t-${a.tier}" title="${a.desc}${r ? ` (${r[0]} times, ${repWhen(c, r[1])})` : ""}"${biA("b", c, r)}><span aria-hidden="true">${a.icon}</span> ${a.name}${repTxt(c, d.repeats, true)}</li>`; };
  return `${bizBanner(d.banner, d.repeats || {}, false, kind)}<div class="card biz-lv"><p style="margin:0"><span class="ach-lvn" aria-hidden="true">${lv.level}</span> <b>Level ${lv.level}: ${lv.title}</b> <span class="muted">· ${d.points} points from people who go here</span></p>
    ${feat.length ? `<ul class="biz-won biz-feat">${feat.map(chip).join("")}</ul>` : ""}
    ${rest.length ? `<details class="ach-st"><summary>All awards (${won.length})</summary><ul class="biz-won">${rest.map(chip).join("")}</ul></details>` : ""}${won.length || feat.length ? `<p class="muted" style="font-size:12px;margin:6px 0 0">Tap an award to see what it’s for.</p>` : ""}${bizPtsHtml(kind, id)}</div>`;
}
// Achievement banners bought in the business shop
const BIZ_BANNERS = {
  flames:["🔥","Busy Night","v_busy10"], party:["🎉","Packed House","v_busy25"], rammed:["🚀","Rammed","v_busy50"], hundred:["💯","Hundred Club","v_ci100"], classic:["🏛️","Thousand Nights","v_ci1000"],
  talked:["💬","Talked About",null], fans:["❤️","Fan Club",null], bom:["🏆","Bar of the Month","v_bom"], hall:["🌟","Hall of Fame","v_bom3"],
  spot:["🎤","Full Room","a_show10"], head:["🌟","Headliner","a_show50"], week:["📅","Busy Month","am_going25"], tour:["🚌","On Tour","a_month250"],
  crowd:["👏","Crowd Pleaser","a_att50"], famous:["👑","Island Famous","a_att500"]
};
// How often a repeatable goal was hit and when last (e.g. "365× · last time yesterday"), so one lucky night can't look like every night
const BAN_ACH = {venue:{flames:"v_busy10", party:"v_busy25", rammed:"v_busy50", hundred:"v_ci100", classic:"v_ci1000", talked:"v_rev10", fans:"v_fol25", bom:"v_bom", hall:"v_bom3"},
  act:{flames:"a_busy10", party:"a_busy25", rammed:"a_busy50", spot:"a_show10", head:"a_show50", week:"am_going25", tour:"a_month250", crowd:"a_att50", famous:"a_att500", talked:"a_rev10", fans:"a_fol25"}};
const repCode = (b, kind) => (BAN_ACH[kind || "venue"] || {})[b] || BAN_ACH.act[b];
function repWhen(code, d){
  if(!d) return "";
  if(/^(a_week|weekend_|grand_tour)/.test(code)) return "last: week of " + new Date(d + "T12:00").toLocaleDateString("en-GB", {day:"numeric", month:"short"});
  if(/^(a_month|v_bom|vm_|am_|v_reg|m_|many_hats|vlb_|alb_|lb_m)/.test(code)) return "last: " + new Date(d + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"});
  const word = d===TODAY ? "tonight" : d===addDays(TODAY, -1) ? "yesterday" : d===addDays(TODAY, 1) ? "tomorrow" : new Date(d + "T12:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
  return (d > TODAY ? "next: " : "last time ") + word;
}
const repTxt = (code, reps, short) => { const r = reps && code && reps[code]; if(!r || !r[0]) return ""; return short ? ` ×${r[0]}` : ` · ${r[0]}× · ${repWhen(code, r[1])}`; };
const bizBanner = (b, reps, mini, kind) => { if(!BIZ_BANNERS[b]) return ""; const c = repCode(b, kind), r = reps && reps[c];
  return `<div class="bban${mini ? " mini" : ""} bban-${b}"${biA("ban", b, r, kind)}><span aria-hidden="true">${BIZ_BANNERS[b][0]}</span> ${BIZ_BANNERS[b][1]}${r ? `<span class="bban-rep">${timesTxt(c, r[0])} · ${repWhen(c, r[1])}</span>` : ""}</div>`; };
// "Hit 12 times" for repeatable goals; milestones say how far past the goal it is ("Reached 7 times over")
const MILESTONE = /^$/;
const timesTxt = (code, n) => MILESTONE.test(code) ? `${n}× over` : `Hit ${n} time${n===1?"":"s"}`;
s.bflair = {};
async function loadBizFlair(){ if(!sb) return; const {data, error} = await sb.rpc("biz_flair_all"); if(!error && data){ s.bflair = data; render(true); } }
function bizListFlair(kind, id){
  const f = s.bflair[kind + ":" + id]; if(!f) return "";
  const lv = bizLevelOf(+f.p || 0, kind), feat = (f.f || []).filter(c=>BIZ_ACH_BY[c]), featX = (f.f || []).filter(c=>!BIZ_ACH_BY[c] && badgeInfo(c));
  return `<span class="biz-lf">${f.b && BIZ_BANNERS[f.b] ? `<span class="bban mini bban-${f.b}"><span aria-hidden="true">${BIZ_BANNERS[f.b][0]}</span> ${BIZ_BANNERS[f.b][1]}${repTxt(repCode(f.b, kind), f.r)}</span>` : ""}<span class="tag">Level ${lv.level}: ${lv.title}</span>${feat.map(c=>`<span class="tag t-${BIZ_ACH_BY[c].tier}"><span aria-hidden="true">${BIZ_ACH_BY[c].icon}</span> ${BIZ_ACH_BY[c].name}${repTxt(c, f.r, true)}</span>`).join("")}${featX.map(c=>{ const x = badgeInfo(c); return `<span class="tag t-gold"><span aria-hidden="true">${x.icon}</span> ${x.name}</span>`; }).join("")}</span>`;
}
// The business points shop, in the owner's dashboard
const BIZ_SLOTS = [["slot:2","Second featured award",300],["slot:3","Third featured award",600],["slot:4","Fourth featured award",1000],["slot:5","Fifth featured award",2500]];
const BIZ_BAN_PRICE = {venue:{flames:150, party:300, rammed:600, hundred:200, classic:800, talked:150, fans:150, bom:500, hall:1500}, act:{flames:150, party:300, rammed:600, spot:150, head:600, week:200, tour:800, crowd:300, famous:1500, talked:150, fans:150}};
const banAch = (kind, b) => BAN_ACH[kind][b];
// part "show": the card that picks which achievements, collectable badges and banner show on the public page
// (owner, 21 Dec 2026: it was hidden inside the shop). Anything else: the shop itself.
function bizShopCard(kind, id, part){
  const d = bizP(kind, id); if(!d) return "";
  if(!d.can_buy) return part==="show" ? foldCard("dash:bizshow:" + kind, "🎖️ What’s shown on the page", true, `<p class="muted">The verified owner of this ${kind==="venue" ? "bar" : "act"} chooses which achievements and collectable badges show on its page. Until then, its hardest achievement is shown by itself.</p>`) : "";
  const bal = +d.balance || 0, owned = d.owned || [], has = it => owned.includes(it), won = d.unlocked || {};
  const slots = 1 + owned.filter(x=>x.startsWith("slot:")).length;
  const unl = Object.keys(won).filter(c=>BIZ_ACH_BY[c]);
  const chosen = (d.chosen && d.chosen.length ? d.chosen : d.featured || []).filter(c=>won[c] || /^(lvl|bom|boy):/.test(c));
  const extraB = bizBadgeChoices(kind, id, d);
  const buy = (it, name, price) => (price = bizPriceOv(kind, it, price), bal >= price) ? `<button data-bshop="buy" data-v="${it}" data-p="${price}" data-n="${esc(name)}">Buy for ${price} points</button>` : `<button disabled aria-disabled="true">${price} points</button><span class="ach-m">${price - bal} more needed</span>`;
  const slotRows = BIZ_SLOTS.map(([it, name, price], i)=>`<li class="shop-row"><span class="shop-pv" aria-hidden="true">🎖️</span><span class="shop-tx"><b>${name}</b><span class="ach-m">Shows one more award on your page and in the ${kind==="venue" ? "Bars" : "Acts"} list</span></span><span class="shop-act">${has(it) ? `<span class="tag">✓ Yours</span>` : i && !has(BIZ_SLOTS[i-1][0]) ? `<span class="ach-m">Buy the slot before first</span>` : buy(it, name, price)}</span></li>`).join("");
  const banRows = Object.keys(BIZ_BAN_PRICE[kind]).map(b=>{ const it = "ban:" + b, price = BIZ_BAN_PRICE[kind][b], need = banAch(kind, b), ok = won[need];
    return `<li class="shop-row"><span class="shop-pv">${bizBanner(b, null, true, kind)}</span><span class="shop-tx"><b>${BIZ_BANNERS[b][1]} banner</b><span class="ach-m">${ok ? "You’ve unlocked " + BIZ_ACH_BY[need].name : "Unlock " + BIZ_ACH_BY[need].name + " first (" + (BIZ_ACH_BY[need].desc[0].toLowerCase() + BIZ_ACH_BY[need].desc.slice(1)) + ")"}</span></span><span class="shop-act">${has(it) ? (d.banner===b ? `<span class="tag">✓ Showing</span>` : `<span class="tag">✓ Yours</span>`) : ok ? buy(it, BIZ_BANNERS[b][1] + " banner", price) : `<span class="tag">🔒 ${price} points</span>`}</span></li>`; }).join("");
  const opts = sel => `<option value="">None</option>` + unl.map(c=>`<option value="${c}"${c===sel?" selected":""}>${BIZ_ACH_BY[c].icon} ${BIZ_ACH_BY[c].name}</option>`).join("") + extraB.map(c=>{ const b = badgeInfo(c); return `<option value="${c}"${c===sel?" selected":""}>${b.icon} ${b.name}</option>`; }).join("");
  const ownBans = owned.filter(x=>x.startsWith("ban:")).map(x=>x.slice(4)).filter(b=>BIZ_BANNERS[b]);
  const show = `<div class="ach-badge">${unl.length || extraB.length ? Array.from({length:slots}, (_, i)=>`<label for="bfe${i}"><b>Featured award ${i+1}</b></label><select id="bfe${i}" data-bfe>${opts(chosen[i] || "")}</select>`).join("") : `<p class="muted">Unlock an achievement to feature it here.</p>`}
    ${ownBans.length ? `<label for="bban-sel"><b>Banner</b></label><select id="bban-sel" data-bban><option value="">No banner</option>${ownBans.map(b=>`<option value="${b}"${b===d.banner?" selected":""}>${BIZ_BANNERS[b][0]} ${BIZ_BANNERS[b][1]}</option>`).join("")}</select>` : ""}
    ${unl.length || extraB.length || ownBans.length ? `<button class="cta" data-bshop="save">Save what’s shown</button>` : ""}</div>`;
  if(part==="show") return foldCard("dash:bizshow:" + kind, "🎖️ What’s shown on your page", true, `<p class="muted">Pick which achievements and collectable badges sit next to your name on your page and in the ${kind==="venue" ? "Bars" : "Acts"} list. You get ${slots===1 ? "1 spot" : slots + " spots"}${slots < 5 ? "; buy more in the shop below" : ""}. If you don’t choose, your hardest achievement is shown.</p>` + show.replace("Unlock an achievement to feature it here.", "Nothing to show yet. When you unlock an achievement or win a collectable badge (like Bar of the Month), pick it here."));
  const dsl = 5 + owned.filter(x=>x.startsWith("dslot:")).length, nx = dsl + 1, nxp = 50 * (nx - 4);
  const dealSlots = kind!=="venue" ? "" : `<h4 class="ach-g">Deal slots</h4><p class="muted">You can run up to <b>${dsl} deals</b> at once (running or coming up). Buy one more slot at a time, up to 20. Each slot costs a little more than the last.</p><ul class="shop"><li class="shop-row"><span class="shop-pv" aria-hidden="true">🏷️</span><span class="shop-tx"><b>${nx <= 20 ? `Deal slot ${nx}` : "All 20 deal slots"}</b><span class="ach-m">${nx <= 20 ? `Run ${nx} deals at once. Yours for good.${nx < 20 ? ` The one after costs ${50 * (nx - 3)} points.` : " This is the last one."}` : "You have the most deal slots there are."}</span></span><span class="shop-act">${nx <= 20 ? buy("dslot:" + nx, "deal slot " + nx, nxp) : `<span class="tag">✓ 20 of 20</span>`}</span></li></ul>`;
  const hlInfo = `<h4 class="ach-g">Highlight a show</h4><p class="muted">Make one upcoming ${kind==="venue" ? "show or event" : "show"} stand out in the Events list with a glowing outline and a “✨ Highlighted” label, until it’s over. 100 points each, up to 3 at a time. It changes how it looks, not where it’s listed. Use the ✨ button next to a show under “Coming up in the next 7 days”.</p>`;
  return foldCard("dash:bizshop:" + kind, `🛍 Shop (${bal.toLocaleString("en-GB")} points to spend)`, false, `
    <p class="muted">Spend the points your customers earn you. Spending never lowers your level. Points have no cash value.</p>
    <h4 class="ach-g">Featured award slots</h4><p class="muted">You get 1 free. If you don’t choose, your hardest award is shown.</p><ul class="shop">${slotRows}</ul>
    <h4 class="ach-g">Achievement banners</h4><p class="muted">A banner shows on your page and on your card in the ${kind==="venue" ? "Bars" : "Acts"} list. Each one needs its achievement first.</p><ul class="shop">${banRows}</ul>${dealSlots}${hlInfo}
    <h4 class="ach-g">Your name and tagline</h4><p class="muted">The same name colours, frames and tagline members can buy, for your ${kind==="venue" ? "bar" : "act"}’s name on your page and on the leaderboard. Tap a section to open it.</p>${bizLookHtml(kind, id, d, bal, buy)}`);
}
const BSHOPERR = {not_enough_points:"You don’t have enough points for that yet.", already_owned:"You already have that.", needs_previous_slot:"Buy the slot before it first.", needs_achievement:"Unlock that achievement first.", not_owner:"Only the verified owner can spend these points.", not_enough_slots:"You’ve chosen more awards than you have slots.", not_unlocked:"You can only feature awards you’ve unlocked.", banner_not_owned:"You don’t own that banner yet."};
const bshopErr = e => { const k = Object.keys(BSHOPERR).find(x=>((e && e.message) || "").includes(x)); return k ? BSHOPERR[k] : "That didn’t work. Please try again."; };
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-bshop]"); if(!b || !s.manage) return;
  const i = s.manage.indexOf(":"), v = s.manage.slice(0, i), id = s.manage.slice(i + 1), kind = v==="bar" ? "venue" : v;
  if(kind!=="venue" && kind!=="act") return;
  if(b.dataset.bshop==="buy"){
    if(!confirm(`Buy the ${b.dataset.n} for ${b.dataset.p} points?`)) return;
    b.disabled = true;
    const {error} = await sb.rpc("biz_buy", {p_kind:kind, p_target:id, p_item:b.dataset.v});
    if(error){ toolNote("Not bought", bshopErr(error)); render(true); return; }
    await Promise.all([loadBizProfile(kind, id), loadBizFlair()]);
    toolNote("Bought!", b.dataset.v.startsWith("ban:") ? "Your banner is now on your page and your list card." : "Choose your extra featured award under “What’s shown on your page”.");
    render(true); return;
  }
  if(b.dataset.bshop==="save"){
    const featured = [...document.querySelectorAll("[data-bfe]")].map(x=>x.value).filter(Boolean);
    const sel = document.querySelector("[data-bban]"), banner = sel ? (sel.value || null) : (bizP(kind, id) || {}).banner || null;
    const {error} = await sb.rpc("biz_set_flair", {p_kind:kind, p_target:id, p_featured:featured, p_banner:banner});
    if(error){ toolNote("Not saved", bshopErr(error)); return; }
    await Promise.all([loadBizProfile(kind, id), loadBizFlair()]);
    toolNote("Saved", "Your page and list card now show your choice."); render(true);
  }
});
function bizTile(a, d){
  const un = d.unlocked && d.unlocked[a.code], pr = (d.progress && d.progress[a.code]) || [0, 1];
  const pct = Math.round(100 * Math.min(pr[0], pr[1]) / pr[1]), t = ACH_TIER[a.tier];
  const when = un ? new Date(un).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"}) : "";
  const rp = d.repeats && d.repeats[a.code];
  return `<li class="ach ${un ? "ach-on t-" + a.tier : "ach-off"}"><span class="ach-ic" aria-hidden="true">${un ? a.icon : "🔒"}</span>
    <span class="ach-tx"><b>${a.name}</b><span class="ach-d">${a.desc}</span><span class="ach-m">${t.word} · ${achPts(a)} points · ${un ? "Unlocked " + when : "Locked"}${BIZ_REPEAT.has(a.code) ? " · 🔁 earned again and again" : ""}</span>${rp ? `<span class="ach-m"><b>${timesTxt(a.code, rp[0])}</b> · ${repWhen(a.code, rp[1])}</span>` : ""}
    ${un ? "" : `<span class="ach-bar" role="progressbar" aria-label="${a.name} progress" aria-valuemin="0" aria-valuemax="${pr[1]}" aria-valuenow="${Math.min(pr[0], pr[1])}"><span style="width:${pct}%"></span></span><span class="ach-m">${Math.min(pr[0], pr[1]).toLocaleString("en-GB")} of ${pr[1].toLocaleString("en-GB")}${a.code.startsWith("v_busy") || a.code.startsWith("a_show") || a.code.startsWith("a_week") || a.code.startsWith("a_month") ? " (your best so far)" : BIZ_REPEAT.has(a.code) && !/^(v_busy|a_busy|a_show)/.test(a.code) ? " (your best month so far)" : ""}</span>`}</span></li>`;
}
// Owner dashboard: level progress, how points are earned and the achievement grid with progress
function bizAchCard(kind, id){
  const d = bizP(kind, id);
  if(!d){ const x = s.bizp[kind + ":" + id] || {}; return `<div class="card"><h3>🏅 Level and achievements</h3>${x.err && !x.loading ? `<p>This couldn’t be loaded. Please check your connection.</p><button data-bizre="${kind}|${esc(id)}">Try again</button>` : `<p class="muted" role="status">Loading…</p>`}</div>`; }
  const pts = +d.points || 0, lv = bizLevelOf(pts, kind), pct = lv.next ? Math.round(100 * (pts - lv.from) / (lv.next[0] - lv.from)) : 100;
  const won = Object.keys(d.unlocked || {}).filter(c=>BIZ_ACH_BY[c]).length, total = Object.keys(BIZ_ACH_BY).filter(c=>c[0]===(kind==="venue" ? "v" : "a")).length;
  return foldCard("dash:bizach:" + kind, `🏅 Level ${lv.level}: ${lv.title}`, false, `
    <div class="ach-lvl"><span class="ach-lvn" aria-hidden="true">${lv.level}</span><div style="flex:1"><b>${pts.toLocaleString("en-GB")} points</b>${d.week ? ` <span class="muted">(+${d.week} in the last 7 days)</span>` : ""}
      <span class="ach-bar" role="progressbar" aria-label="Progress to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></span>
      <span class="ach-m">${(lv.next[0] - pts).toLocaleString("en-GB")} more to reach Level ${lv.level + 1}: ${lv.next[1]}</span></div></div>
    <p class="muted">Your level and awards show on your public page. They grow from what your customers do, never from your own visits, so they show people this is a place${kind==="act" ? " (and an act)" : ""} worth going to.</p>
    <details class="ach-st"><summary>How you earn points</summary><ul style="padding-left:18px;margin:8px 0">${waysOv("earn_" + kind, BIZ_WAYS[kind]).map(([w,n])=>`<li>${w}${n ? `: <b>${n}</b>` : ""}</li>`).join("")}</ul><p class="muted">Each person counts once per night for check-ins and once per show for going.</p></details>
    ${foldBox("bach-all-" + kind, true, `<h3 class="ach-sec">🏆 Achievements <span class="muted ach-cnt">${won} of ${total}</span></h3>`, achSections(BIZ_ACH[kind], x=>bizTile(BIZ_ACH_BY[x[0]], d), c=>!!(d.unlocked || {})[c], "bach-" + kind, {month:"Earned again and again: busy nights and single shows every time they happen, monthly awards every month, Bar of the Year every year. The count shows how often.", life:"Earned once, for your all-time totals."}), "ach-top")}`);
}

/* ===== Sounds, vibration and confetti =====
   Little rewards for checking in, verified visits, reviews, achievements and levelling up.
   Sounds are made on the fly with Web Audio (no sound files). Each person can turn sounds and vibration off on their account page.
   Confetti is skipped for people who ask their phone for reduced motion; it never blocks taps. */
const FX = {sound: localStorage.getItem("cn-sound")!=="off", buzz: localStorage.getItem("cn-buzz")!=="off"};
let FX_AC = null;
function fxAudio(){
  if(!FX_AC){ const C = window.AudioContext || window.webkitAudioContext; if(!C) return null; try{ FX_AC = new C(); }catch(err){ return null; } }
  if(FX_AC.state==="suspended") FX_AC.resume().catch(()=>{});
  return FX_AC;
}
// Phones only allow sound after a tap, so get the audio ready on the first one
document.addEventListener("pointerdown", ()=>{ if(FX.sound) fxAudio(); }, {once:true, capture:true});
function fxTone(f, at, dur, type, vol, f2){
  const c = fxAudio(); if(!c) return;
  const t0 = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type || "sine"; o.frequency.setValueAtTime(f, t0); if(f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
}
const fxSparkle = (from, n) => { for(let i = 0; i < n; i++) fxTone(1800 + Math.random() * 1600, from + i * 0.07 + Math.random() * 0.03, 0.12, "sine", 0.05); };
const FX_SOUND = {
  checkin: () => { fxTone(659, 0, 0.16, "sine", 0.16); fxTone(988, 0.1, 0.4, "sine", 0.16); },
  stay: () => { [523, 659, 784, 1047].forEach((f, i)=>fxTone(f, i * 0.09, i===3 ? 0.6 : 0.2, "triangle", 0.16)); fxSparkle(0.4, 4); },
  review: () => { fxTone(784, 0, 0.14, "triangle", 0.14); fxTone(1175, 0.1, 0.3, "triangle", 0.14); fxTone(1568, 0.24, 0.25, "sine", 0.08); },
  coin: () => { fxTone(988, 0, 0.07, "square", 0.05); fxTone(1319, 0.07, 0.25, "square", 0.05); },
  verified: () => FX_SOUND.achievement(),
  achievement: (big) => {
    const notes = big ? [392, 523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
    notes.forEach((f, i)=>{ const last = i===notes.length-1; fxTone(f, i * 0.11, last ? 0.9 : 0.18, "triangle", 0.17); fxTone(f / 2, i * 0.11, last ? 0.9 : 0.18, "sine", 0.06); });
    fxSparkle(notes.length * 0.11, big ? 10 : 6);
  },
  levelup: () => { fxTone(260, 0, 0.45, "sawtooth", 0.05, 1040); [523, 659, 784, 1047].forEach(f=>fxTone(f, 0.45, 1.1, "triangle", 0.11)); fxSparkle(0.5, 10); }
};
const FX_BUZZ = {checkin:[30], stay:[40,60,40], review:[30,40,30], coin:[20], verified:[60,40,60,40,120], achievement:[60,40,60,40,120], levelup:[80,50,80,50,200]};
function fxBuzz(kind){
  if(!FX.buzz) return; const pat = FX_BUZZ[kind] || [30];
  const H = IN_APP && window.Capacitor.Plugins.Haptics;
  if(H){ let at = 0; pat.forEach((d, i)=>{ if(i % 2===0) setTimeout(()=>{ try{ H.vibrate({duration:d}); }catch(err){} }, at); at += d; }); return; }
  try{ if(navigator.vibrate) navigator.vibrate(pat); }catch(err){}
}
const FX_COLORS = {bronze:["#CD7F32","#E8A86B","#8C5523","#F2A541","#FFF1DE"], silver:["#C0C6D0","#FFFFFF","#8A93A6","#B8D8FF","#E6ECF5"],
  gold:["#F2A541","#FFD95A","#FFF1B8","#E08A1E","#FFFFFF"], legend:["#B57BFF","#7B3FE4","#FF8AF0","#FFD95A","#6FE3FF"],
  stay:["#F2A541","#4FD1C5","#FFFFFF","#FF8AF0"], levelup:["#FFD95A","#B57BFF","#F2A541","#FFFFFF","#6FE3FF"]};
// One burst at a time, capped, emoji drawn once and reused (an achievement pop-up crashed a tester's phone, Dec 2026)
const FX_LOW = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
let fxBusy = false, fxLastBurst = 0;
const fxSprites = {};
function fxSprite(ic){
  if(fxSprites[ic]) return fxSprites[ic];
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  g.font = "48px serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ic, 32, 34);
  return fxSprites[ic] = c;
}
// look: a celebration from the points shop (BOOMS); left out, it's the one the member uses. Says false when the phone asks for less movement.
function fxConfetti(theme, icons, count, look){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) return false;
  const bm = BOOMS[look || lookOn("boom")];
  const now0 = performance.now();
  if(fxBusy || now0 - fxLastBurst < 1500) return true;
  fxBusy = true; fxLastBurst = now0;
  count = Math.min(count, FX_LOW ? 50 : 110);
  const cv = document.createElement("canvas"), W = innerWidth, H = innerHeight, dpr = FX_LOW ? 1 : Math.min(1.5, devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.setAttribute("aria-hidden", "true");
  cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.appendChild(cv); const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const mode = bm ? bm[5] || "burst" : "burst", big = mode==="orbit" || mode==="hole" || mode==="dragon" || mode==="ribbon" || mode==="reborn";
  const ics = bm ? [bm[6] || bm[1]] : (icons || []).filter(Boolean).slice(0, 3), maxIc = bm ? (FX_LOW ? 14 : 34) : FX_LOW ? 4 : 8;
  const cols = bm ? bm[4] : FX_COLORS[theme] || FX_COLORS.gold, P = [], many = mode==="three" ? [[.5,.34],[.2,.24],[.8,.22]] : [[.5,.38]], R = Math.random;
  const cx = W / 2, cy = H * 0.42, far = Math.min(W * 0.46, 260);
  let nIc = 0;
  for(let i = 0; i < count; i++){ const a = R() * Math.PI * 2, sp = 4 + R() * 9, ic = ics.length && nIc < maxIc && R() < (bm ? 0.4 : 0.12), at = many[i % many.length];
    if(ic) nIc++;
    const p = {x:W * at[0] + (R() - 0.5) * 40, y:H * at[1], vx:Math.cos(a) * sp, vy:Math.sin(a) * sp - 6, g:0.28, r:R() * 6, vr:(R() - 0.5) * 0.3,
      w:6 + R() * 6, h:4 + R() * 5, c:cols[i % cols.length], round:R() < 0.3, ic:ic ? fxSprite(ics[i % ics.length]) : null, a, q:R(), n:i / count};
    if(mode==="fall"){ p.x = R() * W; p.y = -20 - R() * H * 0.7; p.vx = (R() - 0.5) * 3; p.vy = 5 + R() * 5; p.g = 0.1; }
    if(mode==="rise"){ p.x = R() * W; p.y = H + 20 + R() * H * 0.6; p.vx = (R() - 0.5) * 2; p.vy = -7 - R() * 7; p.g = -0.08; }
    if(mode==="reborn"){ p.x = W * (0.08 + 0.84 * R()); p.y = H * (0.05 + 0.3 * R()); p.vx *= 0.25; p.vy *= 0.4; }
    P.push(p); }
  const t0 = performance.now(), life = (FX_LOW ? 2000 : 2600) * (big ? 1.45 : 1);
  const done = () => { cv.remove(); fxBusy = false; };
  const pic = (sp, x, y, size) => g.drawImage(sp, x - size / 2, y - size / 2, size, size);
  // Two short bolts, half a second apart: well under the three flashes a second that can harm people
  const bolts = [0.03, 0.24].map(at=>{ const pts = []; let x = W * (0.25 + R() * 0.5); for(let y = 0; y < H * 0.62; y += 26){ pts.push([x, y]); x += (R() - 0.5) * 60; } return [at, pts]; });
  (function step(now){
    const k = Math.max(0, (now - t0) / life);
    if(k >= 1 || document.hidden || !cv.isConnected){ done(); return; }
    g.clearRect(0, 0, W, H);
    const fade = k < 0.7 ? 1 : (1 - k) / 0.3; g.globalAlpha = fade;
    const hole = mode==="hole" ? Math.min(1, k * 5) * (k > 0.86 ? Math.max(0, (0.97 - k) / 0.11) : 1) * Math.min(64, W * 0.16) : 0;
    if(mode==="bolt") bolts.forEach(([at, pts])=>{ const d = (k - at) / 0.09; if(d < 0 || d > 1) return; g.globalAlpha = 1 - d; g.lineJoin = "round";
      [["#40C4FF", 9], ["#FFFFFF", 3]].forEach(([c, w])=>{ g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], n)=>n ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }); g.globalAlpha = fade; });
    if(mode==="ribbon") for(let row = 0; row < 3; row++){ // curtains of light (or waves) that sway across the screen
      const y0 = H * (0.2 + row * 0.13), tall = 120, gr = g.createLinearGradient(0, y0 - 80, 0, y0 + tall), c = cols[row % cols.length], c2 = cols[(row + 1) % cols.length];
      gr.addColorStop(0, c + "00"); gr.addColorStop(0.35, c + "CC"); gr.addColorStop(0.6, c2 + "88"); gr.addColorStop(1, c2 + "00");
      g.globalAlpha = fade * Math.min(1, k * 6) * 0.6; g.fillStyle = gr; g.beginPath(); const wv = x => y0 + Math.sin(x / 70 + k * 9 + row * 2) * 34;
      for(let x = -10; x <= W + 10; x += 14) x < 0 ? g.moveTo(x, wv(x) - 46) : g.lineTo(x, wv(x) - 46);
      for(let x = W + 10; x >= -10; x -= 14) g.lineTo(x, wv(x + 40) + 60);
      g.closePath(); g.fill(); g.globalAlpha = fade; }
    for(const p of P){
      if(mode==="ribbon"){ // glints that travel along the curtains
        const row = Math.floor(p.q * 3), x = ((p.n + k * 0.25) % 1) * (W + 60) - 30, y = H * (0.2 + row * 0.13) + Math.sin(x / 70 + k * 9 + row * 2) * 34;
        if(p.ic){ g.globalAlpha = fade * 0.9; pic(p.ic, x, y - 20, 24); continue; }
        g.fillStyle = p.c; g.beginPath(); g.arc(x, y - 30 * p.q, 2, 0, 7); g.fill(); continue; }
      if(mode==="orbit"){ // turning rings that grow, then fly outwards
        const out = k > 0.72 ? (k - 0.72) * 3.2 : 0, rad = far * (0.25 + 0.75 * p.q) * Math.min(1, k * 4) * (1 + out * 2), an = p.a + k * (9 - p.q * 5), x = cx + Math.cos(an) * rad, y = cy + Math.sin(an) * rad * 0.62;
        if(p.ic && !(bm===BOOMS.celestial)){ pic(p.ic, x, y, 24); continue; }
        g.fillStyle = bm===BOOMS.chroma ? `hsl(${(p.n * 360 + k * 720) % 360},95%,65%)` : p.c; g.beginPath(); g.arc(x, y, 1.5 + p.w / 4, 0, 7); g.fill(); continue; }
      if(mode==="hole"){ // everything spirals in, faster the closer it gets
        const z = Math.min(1, Math.max(0, (k - p.q * 0.35) / 0.5)); if(z >= 1) continue;
        const rad = Math.max(W, H) * 0.62 * Math.pow(1 - z, 1.6), an = p.a + z * z * 9, x = cx + Math.cos(an) * rad, y = cy + Math.sin(an) * rad;
        if(p.ic){ pic(p.ic, x, y, 26 * (1 - z * 0.8)); continue; }
        const b = an - 0.16 - z * 0.3, r2 = rad * 1.1; g.strokeStyle = p.c; g.lineWidth = 1 + 3 * (1 - z); g.beginPath(); g.moveTo(x, y); g.lineTo(cx + Math.cos(b) * r2, cy + Math.sin(b) * r2); g.stroke(); continue; }
      if(mode==="dragon"){ // fire that falls away behind the dragon
        const born = p.n * 0.75, d = k - born; if(d < 0) continue;
        const x = fxDragonX(born, W) - 20 + (p.q - 0.5) * 60 * d * 4, y = fxDragonY(born, H) + d * d * H * 1.6 + p.vy * d * 12; g.globalAlpha = Math.max(0, 1 - d * 2.2);
        if(p.ic){ pic(p.ic, x, y, 26); continue; } g.fillStyle = p.c; g.beginPath(); g.arc(x, y, p.w / 2, 0, 7); g.fill(); continue; }
      if(mode==="reborn") p.g = k < 0.4 ? 0.28 : -0.1 - p.q * 0.3;
      p.vy += p.g; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if(p.y > H + 40 && mode!=="rise" && mode!=="reborn") continue;
      if(mode==="reborn" && p.y > H - 10) p.y = H - 10;
      if(p.ic){ pic(p.ic, p.x, p.y, 28); continue; }
      g.fillStyle = p.c;
      if(p.round){ g.beginPath(); g.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2); g.fill(); }
      else { const hh = p.h * Math.abs(Math.cos(p.r * 2)) + 1; g.fillRect(p.x - p.w/2, p.y - hh/2, p.w, hh); } }
    g.globalAlpha = fade;
    if(bm===BOOMS.celestial) [["☀️", 0], ["🌙", Math.PI]].forEach(([ic, o])=>pic(fxSprite(ic), cx + Math.cos(k * 8 + o) * far * 0.8, cy + Math.sin(k * 8 + o) * far * 0.5, 54));
    if(mode==="dragon" && k < 0.8){ g.globalAlpha = 1; const x = fxDragonX(k, W); g.save(); g.translate(x, fxDragonY(k, H)); g.scale(-1, 1); g.drawImage(fxSprite("🐉"), -38, -38, 76, 76); g.restore(); }
    if(hole > 0.5){ g.globalAlpha = 1; const gl = g.createRadialGradient(cx, cy, hole * 0.9, cx, cy, hole * 2.3); gl.addColorStop(0, "rgba(255,154,60,.95)"); gl.addColorStop(0.3, "rgba(255,60,142,.6)"); gl.addColorStop(0.65, "rgba(123,44,255,.3)"); gl.addColorStop(1, "rgba(123,44,255,0)");
      g.fillStyle = gl; g.beginPath(); g.arc(cx, cy, hole * 2.3, 0, 7); g.fill();
      const ring = (a, b) => { g.strokeStyle = "#FFF7E0"; g.lineWidth = 3; g.beginPath(); g.ellipse(cx, cy, hole * 1.75, hole * 0.36, -0.3, a, b); g.stroke(); };
      ring(Math.PI, Math.PI * 2); g.fillStyle = "#000"; g.beginPath(); g.arc(cx, cy, hole, 0, 7); g.fill(); ring(0, Math.PI); }
    requestAnimationFrame(step);
  })(t0);
  return true;
}
const fxDragonX = (k, W) => -60 + (W + 120) * k / 0.8, fxDragonY = (k, H) => H * 0.3 + Math.sin(k * 11) * H * 0.07;
function fx(kind, opt){
  opt = opt || {};
  if(FX.sound && !document.hidden && FX_SOUND[kind]) try{ FX_SOUND[kind](opt.big); }catch(err){}
  fxBuzz(kind);
  if(kind==="achievement" || kind==="verified") fxConfetti(opt.theme || "gold", opt.icons, opt.big ? 220 : 140);
  else if(kind==="levelup") fxConfetti("levelup", ["⭐","🌙"], 240);
  else if(kind==="stay") fxConfetti("stay", ["🍻"], 90);
}
// Watch what the app shows and celebrate the good moments (works whichever button or background check caused them)
const FX_NOTES = {checkin:"checkin", trackOn:"checkin", visitOk:"stay", reviewed:"review", ownCodeOk:"verified", betaIn:"verified"};
let fxLastNote = null, fxLastAch = null, fxLevelSeen = null;
function fxWatch(){
  if(s.note!==fxLastNote){ fxLastNote = s.note; if(s.note && FX_NOTES[s.note]) fx(FX_NOTES[s.note]); }
  if(s.achNew && s.achNew!==fxLastAch && s.achNew.length){
    fxLastAch = s.achNew; const list = s.achNew.map(c=>ACH[c]).filter(Boolean), rank = {bronze:1, silver:2, gold:3, legend:4};
    const top = list.slice().sort((a, b)=>(rank[b.tier]||0) - (rank[a.tier]||0))[0] || {};
    setTimeout(()=>fx("achievement", {theme:top.tier, icons:list.map(a=>a.icon), big:top.tier==="legend" || list.length > 2}), 150);
  }
  if(s.acct && s.pp){ const lv = achScore().level, key = "cn-lvl-" + s.acct.id, was = +localStorage.getItem(key) || 0;
    if(lv > was){ localStorage.setItem(key, String(lv)); if(was && fxLevelSeen===s.acct.id){ const l = achScore();
        NOTES.levelUp = ["Level up! ⭐", `You’re now <b>Level ${l.level}: ${esc(l.title)}</b>. Keep going: ${l.next[0] - l.pts} more points to ${esc(l.next[1])}.`];
        setTimeout(()=>{ if(!s.note){ s.note = "levelUp"; render(true); } fx("levelup"); }, s.achNew ? 3200 : 300); } }
    fxLevelSeen = s.acct.id; }
}
const fxRender0 = render;
render = function(keep){ fxRender0(keep); try{ fxWatch(); }catch(err){} };
function fxCard(){
  const tg = (k, on, l) => `<button data-fxset="${k}" aria-pressed="${on}" class="${on ? "on" : ""}">${on ? "✓ " : ""}${l}: ${on ? "on" : "off"}</button>`;
  return `<div class="card"><h3>🔊 Sounds and vibration</h3><p class="muted">Little sounds, a buzz and confetti when you check in, verify a stay, review, unlock an achievement or level up.</p>
    <div class="chips">${tg("sound", FX.sound, "Sounds")}${tg("buzz", FX.buzz, "Vibration")}<button data-fxset="try">▶ Try it</button></div></div>`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-fxset]"); if(!b) return; const k = b.dataset.fxset;
  if(k==="try"){ fx("achievement", {theme:"gold", icons:["🏆","🍻"]}); return; }
  FX[k] = !FX[k]; localStorage.setItem(k==="sound" ? "cn-sound" : "cn-buzz", FX[k] ? "on" : "off"); if(k==="sound" && FX.sound) fx("coin"); render(true); });

/* ===== Phone app extras (only inside the Android app) =====
   Share sheet for links and pictures, saving downloads, camera for pictures, links that open the app, and a dark status bar. */
if(IN_APP && window.Capacitor.Plugins){
  const P = window.Capacitor.Plugins;
  const b64 = blob => new Promise((ok, no)=>{ const r = new FileReader(); r.onload = ()=>ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
  async function shareBlob(blob, name, title){
    const fsys = P.Filesystem, sh = P.Share; if(!fsys || !sh) throw new Error("no_share");
    const safe = (name || "cyprus-nights").replace(/[^\w.\-]+/g, "-");
    const w = await fsys.writeFile({path:safe, data:await b64(blob), directory:"CACHE"});
    await sh.share({title:title || "Cyprus Nights", files:[w.uri], dialogTitle:title || "Share"});
  }
  // The web share calls already in the app now open the phone's own share sheet
  if(P.Share){
    navigator.canShare = () => true;
    navigator.share = async d => {
      d = d || {};
      if(d.files && d.files.length) return shareBlob(d.files[0], d.files[0].name, d.title);
      return P.Share.share({title:d.title, text:d.text, url:d.url, dialogTitle:"Share"});
    };
  }
  // Downloads (calendar files, pictures, report cards) don't work inside the app, so hand them to the share sheet
  // ("Save to Files", Drive, WhatsApp, Calendar...). The app download itself opens in the browser.
  document.addEventListener("click", async e=>{
    const a = e.target.closest("a[download]"); if(!a) return;
    e.preventDefault();
    if(/\.apk(\?|$)/.test(a.getAttribute("href") || "")){ try{ await P.Browser.open({url:new URL(a.getAttribute("href"), location.href).href}); }catch(err){} return; }
    try{ const blob = await (await fetch(a.href)).blob(); await shareBlob(blob, a.getAttribute("download") || "cyprus-nights", "Save or share"); }
    catch(err){ if(!/cancel/i.test(String(err && err.message))){ NOTES.saveErr = ["That didn’t work", "We couldn’t save that file just now. Please try again."]; s.note = "saveErr"; render(true); } }
  }, true);
  // Picture boxes: offer "Take a photo" as well as "Choose from your photos"
  if(P.Camera) document.addEventListener("click", async e=>{
    const inp = e.target.closest('input[type="file"]'); if(!inp || !/^image/.test(inp.accept || "")) return;
    e.preventDefault();
    try{
      const ph = await P.Camera.getPhoto({source:"PROMPT", resultType:"uri", quality:85, correctOrientation:true,
        promptLabelHeader:"Add a picture", promptLabelPhoto:"Choose from your photos", promptLabelPicture:"Take a photo", promptLabelCancel:"Cancel"});
      const blob = await (await fetch(ph.webPath)).blob(), file = new File([blob], "photo." + (ph.format || "jpg"), {type:blob.type || "image/jpeg"});
      const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files; inp.dispatchEvent(new Event("change", {bubbles:true}));
    }catch(err){ /* closing the picker isn't an error */ }
  }, true);
  // Links to cyprusnights.com (invites, shows, shared plans) open here instead of in the browser
  if(P.App) P.App.addListener("appUrlOpen", ({url})=>{
    try{ const u = new URL(url); if(/(^|\.)cyprusnights\.com$/.test(u.hostname) && u.href!==location.href) location.href = u.pathname + u.search + u.hash; }catch(err){}
  });
  // Android back button: close whatever is open, then go up one level like the app's own Back buttons, and only
  // leave the app from the map. Without this, Back did nothing on most screens (dev note 26).
  if(P.App) P.App.addListener("backButton", ()=>{
    const m = document.querySelector(".modal");
    if(m){ document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
      setTimeout(()=>{ const st = document.querySelector(".modal"); if(!st) return; const c = [...st.querySelectorAll("button")].find(x=>/^(ok|close|cancel|not now|skip|later|maybe later|no thanks|done)\b/i.test(x.textContent.trim())); if(c) c.click(); }, 60); return; }
    if(s.menuOpen){ s.menuOpen = false; render(true); return; }
    if(typeof dashUp==="function" && dashUp()) return;
    const back = app.querySelector("[data-back]"); if(s.view && back){ back.click(); return; }
    if(s.view || s.tab!=="map"){ s.stack = []; s.view = null; s.id = null; s.manage = null; s.dp = ""; s.dst = ""; s.tab = "map"; render(false); return; }
    try { const r = P.App.minimizeApp(); if(r && r.catch) r.catch(()=>{}); } catch(_){}
  });
  if(P.StatusBar){ try{ P.StatusBar.setStyle({style:"DARK"}); P.StatusBar.setBackgroundColor({color:"#0B0A10"}); }catch(err){} }
}
/* ===== Offline message (website and app) =====
   Sits above the bottom bar (it used to cover it, so you couldn't change page) and can be closed. Not shown when the top of the
   page already says the lists come from the phone (savedNote, 01_map_data.js). */
let offHid = false;
function offlineBar(){
  let el = document.getElementById("offbar"); if(navigator.onLine) offHid = false;
  if(navigator.onLine || s.saved || DATA==="error" || offHid){ if(el) el.remove(); return; }
  if(el) return; el = document.createElement("div"); el.id = "offbar"; el.setAttribute("role", "status");
  el.innerHTML = `<p>📶 <b>You’re offline.</b> What’s already loaded still works. Check-ins, reviews and points need a signal.</p><button class="ann-x" aria-label="Hide this message">✕</button>`;
  el.querySelector("button").addEventListener("click", ()=>{ offHid = true; el.remove(); });
  document.body.appendChild(el);
}
addEventListener("online", offlineBar); addEventListener("offline", offlineBar); offlineBar();
/* ===== Error reports: when something breaks on someone's phone, admins see it (no personal details are sent) ===== */
const ERR_SENT = new Set();
function reportError(msg, stack){
  msg = String(msg || "").slice(0, 300); if(!sb || !msg || ERR_SENT.size >= 10 || ERR_SENT.has(msg)) return; ERR_SENT.add(msg);
  if(/ResizeObserver|Script error\.?$|extension:\/\//.test(msg)) return;
  sb.rpc("log_client_error", {p_msg:msg, p_stack:String(stack || "").slice(0, 1500), p_where:(s.view || s.tab || "") + "", p_app:IN_APP ? "android " + (APP_MINE || "?") : "web",
    p_ua:navigator.userAgent.slice(0, 200)}).then(()=>{}, ()=>{});
}
addEventListener("error", e=>reportError(e.message, e.error && e.error.stack));
addEventListener("unhandledrejection", e=>{ const r = e.reason || {}; reportError(r.message || String(r), r.stack); });

/* ===== Daily open count (migration 133): one tick per device per day, app or website, no personal details ===== */
// Browsers driven by a program (our own checks of the live site, some robots) say so in navigator.webdriver: they aren't visitors.
function logOpen(){
  if(!sb || navigator.webdriver) return; let dev, day = new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}) + (s.acct ? "+" : "");
  try{ dev = localStorage.getItem("cn-dev"); if(!dev){ dev = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("cn-dev", dev); }
    if(localStorage.getItem("cn-open")===day) return; localStorage.setItem("cn-open", day); }catch(_){ return; }
  sb.rpc("log_open", {p_device:dev, p_app:IN_APP}).then(()=>{}, ()=>{});
}
setTimeout(logOpen, 4000); setTimeout(logOpen, 20000);

/* ===== Directions: the address and the Directions button both ask before leaving for the maps app ===== */
app.addEventListener("click", e=>{
  const a = e.target.closest("[data-dirask]"); if(!a || a.dataset.go) return;
  e.preventDefault(); e.stopPropagation(); s.dirAsk = a.dataset.dirask; render(true);
  const go = document.querySelector('.modal [data-go="maps"]'); if(go) go.focus();
}, true);
app.addEventListener("click", e=>{ if(e.target.closest("[data-dirno]") || (s.dirAsk && e.target.closest('[data-go="maps"]'))){ setTimeout(()=>{ s.dirAsk = null; render(true); }, 0); } });
function dirAskHtml(){
  const k = s.dirAsk, b = bars[k], p = BPOS[k]; if(!b || !p) return "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="dir-h"><div class="card"><h3 id="dir-h">🧭 Directions to ${esc(b.name)}?</h3>
    <p>This opens your maps app with the route to ${esc(b.name)}${b.area ? `, ${esc(b.area)}` : ""}.</p>
    <div class="chips"><a class="cta" data-go="maps" data-tap="directions" data-tapfor="venue:${esc(k)}" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p[1]},${p[0]}" target="_blank" rel="noopener" style="text-decoration:none">Open maps</a><button data-dirno>Cancel</button></div></div></div>`;
}
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.dirAsk){ s.dirAsk = null; render(true); } });

/* ===== All reviews list, friends filter, edit your own review within 7 days (107) ===== */
s.allRev = null; s.revEdit = null; s.frRev = null;
function revEditable(r){ return !!(s.acct && r && r.uid===s.acct.id && r.ts && Date.now() - r.ts < 7*864e5); }
function myVenueRev(k){ return s.acct ? reviews.filter(r=>r.kind==="venue" && r.key===k && revEditable(r)).sort((x,y)=>y.ts-x.ts)[0] : null; }
async function loadFriendRevs(){
  if(!sb || !s.acct){ s.frRev = new Set(); return; }
  const {data, error} = await sb.rpc("friend_review_ids"); if(error) return false;
  s.frRev = new Set((data || []).map(x=>typeof x==="string" ? x : x.friend_review_ids));
}
function allRevHtml(){
  const a = s.allRev, isV = a.kind==="venue", name = isV ? (bars[a.key]||{}).name : (acts.find(x=>x.id===a.key)||{}).name;
  const list = (isV ? vRev(a.key) : aRev(a.key)).slice().sort(newest), fr = a.who==="friends";
  let body;
  if(fr && !s.acct) body = `<p class="muted">Sign in to see reviews from your friends.</p>`;
  else if(fr && !s.frRev) body = late("frev", loadFriendRevs, "your friends’ reviews");
  else { const all = fr ? list.filter(r=>s.frRev.has(r.id)) : list, rows = all.filter(r=>!revBlk(r)), note = blkNote(all.length - rows.length);
    body = rows.length ? `<p class="muted">${rows.length} ${rows.length===1 ? "review" : "reviews"}, newest first.</p>` + note + rows.map(reviewHtml).join("")
      : note || `<p class="muted">${fr ? "None of your friends have reviewed here yet. Add friends from their trophy page (tap a name on the leaderboard)." : "No reviews yet."}</p>`; }
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ar-h"><div class="card" style="max-height:86vh;overflow:auto">
    <h3 id="ar-h">⭐ Reviews of ${esc(name || "")}</h3>
    <div class="seg" role="group" aria-label="Whose reviews"><button data-arwho="all" aria-pressed="${!fr}" class="${fr ? "" : "on"}">Everyone</button><button data-arwho="friends" aria-pressed="${fr}" class="${fr ? "on" : ""}">👥 Friends only</button></div>
    ${body}<button class="cta" data-arclose style="margin-top:10px">Close</button></div></div>`;
}
function revEditHtml(){
  const e = s.revEdit, r = reviews.find(x=>x.id===e.id); if(!r){ s.revEdit = null; return ""; }
  const isV = r.kind==="venue", name = isV ? (bars[r.key]||{}).name : (acts.find(x=>x.id===r.key)||{}).name;
  const sel = (id, lab, val) => `<label for="${id}"><b>${lab}</b></label><select id="${id}" data-reved="${id}">${[5,4,3,2,1].map(n=>`<option value="${n}" ${+val===n ? "selected" : ""}>${n} ${"★".repeat(n)}</option>`).join("")}</select>`;
  const left = Math.max(0, Math.ceil((r.ts + 7*864e5 - Date.now()) / 864e5));
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="re-h"><div class="card" style="max-height:86vh;overflow:auto">
    <h3 id="re-h">✏️ Edit your review of ${esc(name || "")}</h3>
    <p class="muted">You can change this review for ${left} more ${left===1 ? "day" : "days"}. After that it’s fixed.</p>
    ${isV ? ASP.map(([k,l])=>sel("re-"+k, l, e.asp[k])).join("") : sel("re-rating", "Rating", e.rating)}
    <label for="re-text"><b>Your review</b> <span class="muted">(optional)</span></label>
    <textarea id="re-text" rows="5" maxlength="2000" data-reved="re-text">${esc(e.text)}</textarea>
    ${e.err ? `<p role="alert" style="color:var(--bad,#ff8a8a)">${esc(e.err)}</p>` : ""}
    <div class="row" style="gap:8px"><button class="cta" data-resave ${e.busy ? "disabled" : ""}>${e.busy ? "Saving…" : "Save changes"}</button><button data-reclose>Cancel</button></div></div></div>`;
}
const RE_ERR = {edit_window_over:"This review is more than 7 days old, so it can’t be changed any more.", not_yours:"You can only edit your own reviews.", bad_rating:"Please choose a rating from 1 to 5.", sign_in_required:"Please sign in again and try once more."};
document.addEventListener("input", e=>{
  const el = e.target.closest("[data-reved]"); if(!el || !s.revEdit) return;
  const k = el.dataset.reved;
  if(k==="re-text") s.revEdit.text = el.value; else if(k==="re-rating") s.revEdit.rating = +el.value; else s.revEdit.asp[k.slice(3)] = +el.value;
});
document.addEventListener("change", e=>{ const el = e.target.closest("select[data-reved]"); if(el) el.dispatchEvent(new Event("input", {bubbles:true})); });
document.addEventListener("click", async e=>{
  const ar = e.target.closest("[data-allrev]");
  if(ar){ const [kind, key] = ar.dataset.allrev.split("|"); s.allRev = {kind, key, who:"all"}; render(true); return; }
  const w = e.target.closest("[data-arwho]");
  if(w && s.allRev){ s.allRev.who = w.dataset.arwho; render(true); return; }
  if(e.target.closest("[data-arclose]")){ s.allRev = null; render(true); return; }
  const ed = e.target.closest("[data-revedit]");
  if(ed){ const r = reviews.find(x=>x.id===ed.dataset.revedit); if(!r || !revEditable(r)) return;
    const asp = {}; ASP.forEach(([k])=>{ asp[k] = Math.round((r.aspects && r.aspects[k]) || r.rating); });
    s.rf = null; s.revEdit = {id:r.id, asp, rating:Math.round(r.rating), text:r.text || "", busy:false, err:""}; render(true); return; }
  if(e.target.closest("[data-reclose]")){ s.revEdit = null; render(true); return; }
  if(e.target.closest("[data-resave]") && s.revEdit && !s.revEdit.busy){
    const ed2 = s.revEdit, r = reviews.find(x=>x.id===ed2.id); if(!r) return;
    const isV = r.kind==="venue", vals = ASP.map(([k])=>ed2.asp[k]);
    const rating = isV ? Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*10)/10 : ed2.rating;
    ed2.busy = true; ed2.err = ""; render(true);
    const {error} = await sb.rpc("edit_my_review", {p_review:r.id, p_rating:rating, p_aspects:isV ? ed2.asp : null, p_body:ed2.text});
    ed2.busy = false;
    if(error){ const code = Object.keys(RE_ERR).find(c=>(error.message||"").includes(c)); ed2.err = code ? RE_ERR[code] : "That didn’t save. Please try again."; render(true); return; }
    r.rating = rating; if(isV) r.aspects = {...ed2.asp}; r.text = ed2.text.trim(); r.edited = true; _ri.n = -1;
    s.revEdit = null; s.note = "revEdited"; render(true);
  }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && (s.revEdit || s.allRev)){ s.revEdit = null; s.allRev = null; render(true); } });

/* ===== Friends (107): requests must be accepted; friends can send each other plans ===== */
s.friends = null;
async function loadFriends(){ if(!sb || !s.acct){ s.friends = null; return; } const {data, error} = await sb.rpc("my_friends"); if(error) return false; s.friends = data || {friends:[], incoming:[], sent:[]}; render(true); }
function friendsCard(){
  if(!s.acct) return "";
  const f = s.friends; if(!f) return `<div class="card"><h3>🤝 Friends</h3>${late("friends", loadFriends, "your friends")}</div>`;
  const inc = f.incoming || [], fr = f.friends || [], sent = f.sent || [];
  const nm = x => `<button class="lnk" data-member="${esc(x.name)}">${nameFr(esc(x.name), x.frame, x.style)}</button>`;
  return `<div class="card"><h3>🤝 Friends${inc.length ? ` (${inc.length} new request${inc.length===1?"":"s"})` : ` (${fr.length})`}</h3>
    ${inc.length ? `<h4>Friend requests</h4>${inc.map(x=>`<div class="row"><span><b>${whoNm(x.name)}</b> wants to be friends</span><span class="chips"><button class="cta" data-frq="accept" data-n="${esc(x.name)}">✓ Accept</button><button data-frq="decline" data-n="${esc(x.name)}">Decline</button></span></div>`).join("")}` : ""}
    ${fr.length ? `<h4>Your friends</h4><ul class="fr-list">${fr.map(x=>`<li>${nm(x)} <button class="fr-msg" data-chat="${esc(x.name)}" aria-label="Message ${esc(x.name)}">💬 Message</button></li>`).join("")}</ul>` : `<p class="muted">No friends yet. Open someone’s trophy page (tap their name on the leaderboard or a review) and tap 👋 Add friend. They need to accept.</p>`}
    ${sent.length ? `<p class="muted">Waiting for: ${sent.map(x=>whoNm(x.name, {nolevel:true})).join(", ")}</p>` : ""}
    <label for="fr-add"><b>Add a friend by display name</b></label><div class="row" style="gap:8px"><input id="fr-add" autocomplete="off" maxlength="30" placeholder="Their display name"><button data-frq="add">Send request</button></div>
    ${convoHtml()}${blocksHtml()}
    <p class="muted">Friends see each other on the Friends leaderboard and can send each other messages and night plans. Nobody sees where you go unless you share your journey.</p></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-frq]"); if(!b) return;
  const act = b.dataset.frq, name = act==="add" ? (document.getElementById("fr-add")||{}).value || "" : b.dataset.n;
  if(!name.trim()) return; b.disabled = true;
  const r = await friendAct(act, name.trim());
  if(r && act==="add") toolNote("Friends", r==="friends" ? `You and ${name.trim()} are now friends.` : `Friend request sent to ${name.trim()}. They’ll see it in their notifications.`);
  await loadFriends();
});
/* ===== Blocking a member (22 Dec 2026, migration 226) =====
   The database keeps the two apart both ways: no friendship, requests, messages, trophies, journey, plans or live location. This part
   has the buttons, the list in the Friends card, and leaves out the reviews a blocked person posted under their name (ratings don't
   change, and an owner still sees every review of their own place in their dashboard). Nobody is told they were blocked. */
s.blocks = null; s.blkAsk = null; // the people you've blocked [{name, at}]; the one you're being asked about
const BLK_WHAT = "You’re not friends, and neither of you sees the other’s trophies, journey or plans. You don’t get their friend requests or messages, or see reviews they post under their name. They aren’t told.";
async function loadBlocks(){ if(!sb || !s.acct){ s.blocks = null; return; } const {data, error} = await sb.rpc("my_blocks"); if(error) return false; s.blocks = data || []; }
const isBlk = n => !!n && (s.blocks || []).some(x=>x.name.toLowerCase()===String(n).toLowerCase());
const revBlk = r => !!(s.blocks && s.blocks.length) && (isBlk(r.user) || isBlk((REV_BADGE[r.id] || {}).name));
const blkNote = n => n ? `<p class="muted">🚫 Not shown: ${nTxt(n, "review", "reviews")} by someone you’ve blocked. The rating still counts ${n===1 ? "it" : "them"}.</p>` : "";
const blockBtn = n => s.blkAsk!==n ? `<div><button class="lnk muted" data-blk="ask" data-n="${esc(n)}">🚫 Block ${esc(n)}</button></div>`
  : `<div class="cxbox" role="alertdialog" aria-label="Block ${esc(n)}?"><p><b>Block ${esc(n)}?</b></p><p>They won’t be told. You’ll stop being friends, neither of you will see the other’s trophies, journey or plans, and you won’t get their friend requests or messages or see reviews they post under their name.${s.night && s.night.share ? " If you gave them the private link to your night, stop sharing it too." : ""} You can unblock them at any time.</p>
    <div class="chips" style="margin-top:8px"><button class="cta" data-blk="yes" data-n="${esc(n)}">Yes, block</button><button data-blk="no">Cancel</button></div></div>`;
function blocksHtml(){
  if(!s.blocks){ const h = late("blocks", loadBlocks, "the people you’ve blocked"); return LATE.blocks==="failed" ? h : ""; }
  if(!s.blocks.length) return "";
  return foldBox("blocks", false, `🚫 People you’ve blocked (${s.blocks.length})`, `<ul class="fr-list">${s.blocks.map(x=>`<li><button class="lnk" data-member="${esc(x.name)}">${esc(x.name)}</button><button class="fr-msg" data-blk="un" data-n="${esc(x.name)}" aria-label="Unblock ${esc(x.name)}">Unblock</button></li>`).join("")}</ul><p class="muted">Only you can see this list.</p>`);
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-blk]"); if(!b) return; const v = b.dataset.blk, n = b.dataset.n, on = v==="yes";
  if(v==="ask" || v==="no"){ s.blkAsk = v==="ask" ? n : null; render(true); const y = v==="ask" && document.querySelector('[data-blk="yes"]'); if(y) y.focus(); return; }
  if(!sb || !s.acct || b.disabled) return; b.disabled = true;
  const {error} = await sb.rpc("member_block", {p_name:n, p_on:on});
  if(error){ toolNote(on ? "Not blocked" : "Not unblocked", /no_such_member/.test(error.message) ? "We couldn’t find that member." : "That didn’t work. Please check your connection and try again."); render(true); return; }
  s.blocks = (s.blocks || []).filter(x=>x.name.toLowerCase()!==n.toLowerCase()).concat(on ? [{name:n, at:new Date().toISOString()}] : []);
  s.blkAsk = null; if(s.chat && s.chat.name===n) s.chat = null;
  s.friends = s.convos = s.frRev = null; s.vnotes = (s.vnotes || []).filter(x=>!(on && x.member===n)); // read again without them
  if(s.night && s.night.friends) s.night.friends = s.night.friends.filter(x=>(x.name || x)!==n);
  if(s.member && s.member.name.toLowerCase()===n.toLowerCase()) s.member = null; // the page loads again as it is now
  toolNote(on ? `${esc(n)} is blocked` : `${esc(n)} is unblocked`, on ? "They won’t be told. You can unblock them at any time: they’re listed under Friends on your account page." : "You can see each other again. You aren’t friends any more, so send a friend request if you’d like to be.");
  render(true);
});
function planSendHtml(p){
  if(!s.friends){ const h = late("friends", loadFriends, "your friends"); return LATE.friends==="failed" ? h : ""; }
  const fr = s.friends.friends;
  if(!fr || !fr.length) return `<p class="muted" style="margin-top:8px">Add friends on your account page to send them this plan straight to their notifications.</p>`;
  return `<div style="margin-top:10px"><label for="pf-sel"><b>Send to a friend</b></label><div class="row" style="gap:8px"><select id="pf-sel">${fr.map(x=>`<option>${esc(x.name)}</option>`).join("")}</select><button data-pfsend>📨 Send</button></div></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-pfsend]"); if(!b || !s.plan || !s.plan.id) return;
  if(s.plan.dirty){ toolNote("Save first", "Please save your changes first, so your friend sees the latest plan."); render(true); return; }
  const name = (document.getElementById("pf-sel")||{}).value; if(!name) return; b.disabled = true;
  const {error} = await sb.rpc("send_plan_to_friend", {p_plan:s.plan.id, p_name:name});
  if(error) toolNote("Couldn’t send", /not_friends/.test(error.message) ? "You can only send plans to friends." : "Something went wrong. Please try again.");
  else { s.plan.shared = true; toolNote("Plan sent", `${name} has been sent your plan. They can open it from their notifications and tap “I’m in”.`); }
  render(true);
});

/* ===== Shop extras (108): motion labels, taglines, level badges and collectibles in badge slots ===== */
const MOTION_BY = {}; STYLE_CAT.forEach(c=>{ MOTION_BY[c.n] = c.anim; MOTION_BY[c.f] = c.anim; });
function motionTag(k){ const m = MOTION_BY[k]; return m ? ` <span class="tag">✨ ${MOTION[m]}</span>` : ""; }
const TAGLINES = {};
async function loadTaglines(){ if(!sb) return; const {data} = await sb.rpc("taglines"); Object.keys(TAGLINES).forEach(k=>delete TAGLINES[k]); Object.assign(TAGLINES, data || {}); render(true); }
setTimeout(loadTaglines, 0);
function tagLn(name){ const t = name && TAGLINES[name]; return t ? `<span class="tagln">${esc(t)}</span>` : ""; }
const TL_ERR = {too_short:"A bit longer, please (at least 2 characters).", too_long:"That’s over 60 characters.", one_line:"Keep it to one line.", no_links:"No links, web addresses or @handles, please.", not_allowed:"That has a word we don’t allow. Please try something else.", tagline_not_owned:"Unlock the tagline in the points shop first."};
// A quick check while typing; the server does the real check
function tagProblem(v){
  const t = (v || "").trim(); if(!t) return null; if(t.length < 2) return "too_short"; if(t.length > 60) return "too_long";
  const n = t.toLowerCase().replace(/[013457@$!|]/g, ch=>({"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","@":"a","$":"s","!":"i","|":"i"})[ch]);
  if(/(https?|www\.|\.(com|net|org|cy|io|co|uk|me|app|ly)\b|@[a-z0-9_]{2,})/.test(n)) return "no_links";
  const sq = n.replace(/[^a-z]/g, ""), sq1 = sq.replace(/(.)\1+/g, "$1");
  if(/(f[^a-z ]+c?k|sh[^a-z ]+t|c[^a-z ]+nt|b[^a-z ]+tch)/.test(n) || /(fuck|fuk|shit|cunt|nigg|whore|slut|bitch|pussy|porn|wank|twat|retard)/.test(sq) || /(fuck|shit|cunt|niger|niga|whore|slut|bitch)/.test(sq1)) return "not_allowed";
  return null;
}
document.addEventListener("input", e=>{ const el = e.target.closest("[data-tlin]"); if(!el) return; s.tlEdit = el.value; const pos = el.selectionStart; render(true); const n = document.getElementById("tl-in"); if(n){ n.focus(); try{ n.setSelectionRange(pos, pos); }catch(_){} } });
app.addEventListener("click", async e=>{
  const b = e.target.closest('[data-shop="tagline"],[data-shop="tagline-off"]'); if(!b || !s.acct) return;
  const off = b.dataset.shop==="tagline-off", val = off ? "" : (s.tlEdit != null ? s.tlEdit : (TAGLINES[s.acct.username] || ""));
  b.disabled = true;
  const {data, error} = await sb.rpc("set_tagline", {p_text:val});
  if(error){ const c = Object.keys(TL_ERR).find(k=>(error.message || "").includes(k)); toolNote("Tagline not saved", c ? TL_ERR[c] : "That didn’t save. Please try again."); render(true); return; }
  if(s.pp) s.pp.tagline = data || ""; s.tlEdit = null;
  if(data) TAGLINES[s.acct.username] = data; else delete TAGLINES[s.acct.username];
  toolNote(off ? "Tagline removed" : "Tagline saved", off ? "Your tagline is gone. You can add a new one any time." : "Your tagline now shows under your name."); render(true);
});
// Badges beyond achievements: level badges, collectibles, Beta Founder (members); level, Bar of the Month and Bar of the Year (bars and acts)
const LEVEL_BADGES = [3,5,8,10,12,15,20,25,30,40,50,75,100];
const lvlIcon = n => n >= 50 ? "🏆" : n >= 30 ? "👑" : n >= 20 ? "💫" : n >= 10 ? "🌟" : "⭐";
function badgeInfo(c){
  if(!c) return null;
  if(ACH[c]) return {icon:ACH[c].icon, name:ACH[c].name, desc:ACH[c].desc};
  let m;
  if((m = /^lvl:(\d+)$/.exec(c))) return {icon:lvlIcon(+m[1]), name:`Level ${m[1]}`, desc:`Reached Level ${m[1]}`};
  if((m = /^col:(\d{4}-\d{2})-\d{2}\|(.+)$/.exec(c))) return {icon:m[2]==="all" ? "🏝️" : "🎟", name:`${m[2]==="all" ? "Island" : m[2]} collection · ${MONTHS[+m[1].slice(5)-1]} ${m[1].slice(0,4)}`, desc:"A monthly collectible"};
  if(c==="founder") return {icon:"🌱", name:"Beta Founder", desc:"Here from the start"};
  if((m = /^bday:(\d{4})$/.exec(c))) return {icon:"🎂", name:`Birthday ${m[1]}`, desc:`A birthday gift from Cyprus Nights in ${m[1]}`};
  if((m = /^anniv:(\d+)$/.exec(c))) return {icon:"🎉", name:`${m[1]} year${+m[1]===1 ? "" : "s"} on Cyprus Nights`, desc:`Celebrated ${m[1]} year${+m[1]===1 ? "" : "s"} on Cyprus Nights`};
  if((m = /^hof:(\d+)$/.exec(c))) return {icon:"🏛", name:`Hall of Fame${+m[1] > 1 ? " · entry " + m[1] : ""}`, desc:`Into the Hall of Fame${+m[1] > 1 ? " for the " + ordinal(+m[1]) + " time" : ""}`};
  if((m = /^lb:([a-z]+1)(?:_p([23]))?:(\d{4})-(\d{2})$/.exec(c))){
    const place = m[2] ? +m[2] : 1, when = MONTHS[+m[4]-1] + " " + m[3];
    const board = {m1:"Points leaderboard", d1:"District points", i1:"Island points", ci1:"District check-ins", fol1:"District new followers", go1:"Most people going"}[m[1]] || "Leaderboard";
    return {icon:["🥇","🥈","🥉"][place-1], name:`${place===1 ? "1st" : place===2 ? "2nd" : "3rd"} · ${board} · ${when}`, desc:`Finished ${place===1 ? "1st" : place===2 ? "2nd" : "3rd"} on the ${board.toLowerCase().replace(/ leaderboard$/, "")} leaderboard for ${when}`};
  }
  if((m = /^bom:(\d{4})-(\d{2})$/.exec(c))) return {icon:"🏆", name:`Bar of the Month · ${MONTHS[+m[2]-1]} ${m[1]}`, desc:`Voted Bar of the Month for ${MONTHS[+m[2]-1]} ${m[1]}`};
  if((m = /^boy:(\d{4})$/.exec(c))) return {icon:"👑", name:`Bar of the Year ${m[1]}`, desc:`Voted Bar of the Year ${m[1]}`};
  if(typeof BIZ_ACH_BY!=="undefined" && BIZ_ACH_BY[c]) return {icon:BIZ_ACH_BY[c].icon, name:BIZ_ACH_BY[c].name, desc:BIZ_ACH_BY[c].desc};
  return null;
}
// The badges you can put in your extra slots
function myBadgeChoices(){
  const pp = s.pp || {}, out = [];
  Object.keys(pp.unlocked || {}).filter(c=>ACH[c]).forEach(c=>out.push(c));
  const lv = achScore().level; LEVEL_BADGES.filter(n=>n <= lv).forEach(n=>out.push("lvl:" + n));
  (s.myCols || []).forEach(c=>out.push("col:" + String(c.month).slice(0,10) + "|" + c.scope));
  if(ownsItem("founder")) out.push("founder");
  (s.myLb || []).forEach(c=>out.push("lb:" + c));
  for(let i = 1; i <= (s.myHof || 0); i++) out.push("hof:" + i);
  (s.myGifts || []).forEach(y=>out.push("bday:" + y));
  return out;
}
async function loadMyCols(){ if(!sb || !s.acct || !s.acct.username) return; const me = s.acct.id, gone = () => !s.acct || s.acct.id!==me;
  const {data} = await sb.rpc("public_profile", {p_name:s.acct.username}); if(gone()) return; s.myCols = (data && data.collectibles) || []; s.myLb = (data && data.lb) || []; s.myHof = +(data && data.hof) || 0;
  const {data:g} = await sb.from("gifts").select("year").eq("kind", "member").eq("target", me).eq("occasion", "birthday"); if(gone()) return; s.myGifts = (g || []).map(x=>x.year).sort((a,b)=>b-a); render(true); }

/* ===== Business looks (108): name colours, frames and a tagline for bars and acts, at 10 times the member price ===== */
s.bwins = {};
async function loadBizWins(id, kind){
  kind = kind || "venue"; const key = kind==="venue" ? id : kind + ":" + id;
  if(!sb || s.bwins[key]) return; s.bwins[key] = [];
  const none = Promise.resolve({data:[]});
  const [m, y, l] = await Promise.all([kind==="venue" ? sb.from("bom_winners").select("month").eq("venue_id", id) : none, kind==="venue" ? sb.from("boy_winners").select("year").eq("venue_id", id) : none,
    sb.from("lb_awards").select("code,month").eq("kind", kind).eq("target", id)]);
  const {data:gf} = await sb.from("gifts").select("n").eq("kind", kind).eq("target", id).eq("occasion", "anniversary");
  s.bwins[key] = [...((m.data || []).map(x=>"bom:" + String(x.month).slice(0, 7))), ...((y.data || []).map(x=>"boy:" + x.year)),
    ...((l.data || []).filter(x=>/^(d1|i1|ci1|fol1|go1)(_p[23])?$/.test(x.code)).sort((a,b)=>a.month<b.month?1:-1).map(x=>"lb:" + x.code + ":" + String(x.month).slice(0, 7))), ...((gf || []).map(x=>"anniv:" + x.n))]; render(true);
}
function bizBadgeChoices(kind, id, d){
  const lv = bizLevelOf(+d.points || 0, kind).level, out = LEVEL_BADGES.filter(n=>n <= lv).map(n=>"lvl:" + n);
  const key = kind==="venue" ? id : kind + ":" + id;
  if(!s.bwins[key]) loadBizWins(id, kind); out.push(...(s.bwins[key] || []));
  return out;
}
const bizFl = (kind, id) => (s.bflair || {})[kind + ":" + id] || {};
function bizNm(kind, id, html){ const f = bizFl(kind, id); return f.fr || f.st ? nameFr(html, FRAMES[f.fr] ? f.fr : null, NAME_STYLES[f.st] ? f.st : null) : html; }
function bizTag(kind, id, inline){ const tl = bizFl(kind, id).tl; return tl ? (inline ? `<span class="tagln">${esc(tl)}</span>` : `<p class="tagln" style="margin:-2px 0 4px">${esc(tl)}</p>`) : ""; }
function bizLookHtml(kind, id, d, bal, buy){
  const owned = d.owned || [], has = it => owned.includes(it), f = bizFl(kind, id), name = kind==="venue" ? (bars[id] || {}).name : actNm(id), nm = esc(name || "");
  const tlKey = kind + ":" + id, tEd = (s.btl || {})[tlKey] != null ? s.btl[tlKey] : (f.tl || ""), tProb = tagProblem(tEd);
  const tag = `<ul class="shop"><li class="shop-row"><span class="shop-pv" aria-hidden="true">✍️</span><span class="shop-tx"><b>Tagline</b><span class="ach-m">One line under your name on your page and on the leaderboard, up to 60 characters. No links, nothing rude.</span>
    ${has("tagline") ? `<label for="btl-in"><b>Your tagline</b></label><input id="btl-in" maxlength="60" autocomplete="off" value="${esc(tEd)}" data-btlin="${esc(tlKey)}" placeholder="e.g. Live music every Friday"><span class="ach-m" aria-live="polite">${tProb ? TL_ERR[tProb] : `${60 - tEd.length} characters left`}</span>
      <span class="shop-act"><button class="cta" data-bshop="look" data-what="tagline" ${tProb ? "disabled" : ""}>Save tagline</button>${f.tl ? `<button data-bshop="look" data-what="tagline" data-v="">Remove it</button>` : ""}</span>` : ""}</span>
    <span class="shop-act">${has("tagline") ? `<span class="tag">✓ Yours</span>` : buy("tagline", "tagline", 3000)}</span></li></ul>`;
  const row = (it, label, price, pv, what, val, cur) => `<li class="shop-row"><span class="shop-pv">${pv}</span><span class="shop-tx"><b>${label}</b>${motionTag(val)}</span><span class="shop-act">${has(it) ? (cur===val ? `<span class="tag">✓ Using</span><button data-bshop="look" data-what="${what}" data-v="">Take it off</button>` : `<button data-bshop="look" data-what="${what}" data-v="${val}">Use it</button>`) : buy(it, label, price)}</span></li>`;
  const cs = STYLE_CAT.slice().sort((a, b)=>a.price - b.price), yours = pre => { const n = owned.filter(x=>x.startsWith(pre)).length; return n ? ` <span class="muted">· ${n} yours</span>` : ""; };
  const looks = foldCard("dash:blook:names", "🎨 Name colours" + yours("name:"), false, `<ul class="shop">${cs.map(c=>row("name:" + c.n, NAME_STYLES[c.n][0], c.price*10, nameSt(nm, c.n), "style", c.n, f.st)).join("")}</ul>`)
    + foldCard("dash:blook:frames", "🖼️ Frames around the name" + yours("frame:"), false, `<ul class="shop">${cs.map(c=>row("frame:" + c.f, FRAMES[c.f], c.fprice*10, nameFr(nm, c.f), "frame", c.f, f.fr)).join("")}</ul>`);
  return foldCard("dash:blook:tagline", "✍️ Tagline · 3,000 points", false, tag) + looks;
}
document.addEventListener("input", e=>{ const el = e.target.closest("[data-btlin]"); if(!el) return; (s.btl = s.btl || {})[el.dataset.btlin] = el.value; const pos = el.selectionStart; render(true); const n = document.getElementById("btl-in"); if(n){ n.focus(); try{ n.setSelectionRange(pos, pos); }catch(_){} } });
app.addEventListener("click", async e=>{
  const b = e.target.closest('[data-bshop="look"]'); if(!b || !s.manage) return;
  const i = s.manage.indexOf(":"), v = s.manage.slice(0, i), id = s.manage.slice(i + 1), kind = v==="bar" ? "venue" : v, what = b.dataset.what;
  const key = kind + ":" + id, val = what==="tagline" && !("v" in b.dataset) ? ((s.btl || {})[key] != null ? s.btl[key] : (bizFl(kind, id).tl || "")) : (b.dataset.v || "");
  b.disabled = true;
  const {error} = await sb.rpc("biz_set_look", {p_kind:kind, p_target:id, p_what:what, p_val:val});
  if(error){ const c = Object.keys(TL_ERR).find(k=>(error.message || "").includes(k)); toolNote("Not saved", c ? TL_ERR[c] : bshopErr(error)); render(true); return; }
  if(s.btl) delete s.btl[key];
  await loadBizFlair(); toolNote("Saved", what==="tagline" ? (val ? "Your tagline now shows under your name." : "Your tagline is gone.") : "Your page now shows your new look."); render(true);
});

/* ===== Check-in posters (bars): a printable A5 poster and a table card with a QR code that opens the bar's page
   ready to check in (?bar=<id>&src=qr&ci=1). Made on the phone; nothing is uploaded. ===== */
s.poster = {};
const POSTER_FMT = {a5:{w:1748, h:2480, label:"A5 poster", file:"poster-a5"}, card:{w:1240, h:1748, label:"Table card (A6)", file:"table-card-a6"}};
function posterCard(id){
  const st = s.poster[id] || {fmt:"a5"}, f = POSTER_FMT[st.fmt];
  const chips = Object.entries(POSTER_FMT).map(([k, v])=>`<button data-postfmt="${k}" aria-pressed="${st.fmt===k}" class="${st.fmt===k ? "on" : ""}">${v.label}</button>`).join("");
  const out = st.err ? `<p role="alert" style="color:var(--accent)">${st.err}</p>` : st.busy ? `<p class="muted" role="status">Making your poster…</p>`
    : st.url ? `<img src="${st.url}" alt="Preview of the ${f.label.toLowerCase()} for ${esc(bars[id].name)}, with a QR code to check in" style="width:100%;max-width:260px;align-self:center;border-radius:8px;margin:8px 0">
      <div class="chips"><span class="links"><a class="cta" href="${st.url}" download="cyprus-nights-${f.file}.png" style="text-decoration:none">⬇️ Download</a></span>${IN_APP ? "" : `<button data-poster="print">🖨 Print</button>`}</div>` : "";
  return `<details class="card foldbox" data-fold="poster:${esc(id)}" ${s.fold["poster:" + id] ? "open" : ""}><summary><h3 style="display:inline">🪧 Check-in posters</h3></summary>
    <p class="muted">Put one by the door or the bar, and table cards on the tables. Scanning the QR code opens your page on Cyprus Nights, ready to check in, so customers earn points, unlock your perks and become your Regulars.</p>
    <div class="chips" role="group" aria-label="Poster size">${chips}</div>
    <button class="cta" data-poster="make" style="margin-top:8px">Make the ${f.label.toLowerCase()}</button>${out}
    <p class="muted" style="margin-bottom:0">Print it on normal paper at 100% size (A5 or A6). It works in colour or black and white.</p></details>`;
}
async function makePoster(id){
  const st = s.poster[id];
  try{
    await loadQR();
    const f = POSTER_FMT[st.fmt], W = f.w, H = f.h, k = W / 1240, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"), L = 100*k, R = W - 100*k, name = plain(bars[id].name);
    const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#22143a"); bg.addColorStop(.55, "#0B0A10"); bg.addColorStop(1, "#2b1809");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const ctr = (txt, y) => { const w = x.measureText(txt).width; x.fillText(txt, (W - w)/2, y); };
    let y = 150*k;
    x.fillStyle = "#F2A541"; x.font = `800 ${64*k}px ${FONT}`; ctr("CYPRUS NIGHTS", y);
    y += 150*k; x.fillStyle = "#F4F1EA"; x.font = `800 ${110*k}px ${FONT}`; ctr("Check in here", y);
    x.fillStyle = "#B8B2C4"; x.font = `600 ${58*k}px ${FONT}`;
    for(const ln of wrapText(x, name, R - L, 2)){ y += 90*k; ctr(ln, y); }
    const url = siteUrl("bar=" + encodeURIComponent(id) + "&src=qr&ci=1"), qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const qs = Math.min(W - 2*L, H * .38), qx = (W - qs)/2, qy = y + 70*k, n = qr.getModuleCount(), pad = qs*.07, cell = (qs - pad*2)/n;
    x.fillStyle = "#FFFFFF"; x.beginPath(); x.roundRect(qx, qy, qs, qs, 40*k); x.fill(); x.fillStyle = "#0B0A10";
    for(let r=0;r<n;r++) for(let q=0;q<n;q++) if(qr.isDark(r, q)) x.fillRect(qx + pad + q*cell, qy + pad + r*cell, Math.ceil(cell), Math.ceil(cell));
    y = qy + qs + 110*k;
    x.fillStyle = "#F4F1EA"; x.font = `700 ${50*k}px ${FONT}`; ctr("Scan with your phone camera", y);
    const steps = ["📍  Tap Check in to say you’re here", "⏱  Stay 15 minutes and confirm", "⭐  Earn points, unlock perks and become a Regular"];
    x.font = `500 ${40*k}px ${FONT}`; x.fillStyle = "#D9D4E4";
    for(const sp of steps){ y += 76*k; if(y > H - 160*k) break; ctr(sp, y); }
    x.fillStyle = "#F2A541"; x.font = `700 ${44*k}px ${FONT}`; ctr("cyprusnights.com", H - 90*k);
    const blob = await new Promise(ok=>c.toBlob(ok, "image/png"));
    if(s.poster[id]!==st) return;
    if(st.url) URL.revokeObjectURL(st.url);
    st.url = URL.createObjectURL(blob);
  }catch(err){ console.error("poster failed", err); st.err = "The poster couldn’t be made. Please check your connection and try again."; }
  st.busy = false; render(true);
}
app.addEventListener("click", e=>{
  const fb = e.target.closest("[data-postfmt]"), pb = e.target.closest("[data-poster]");
  if(!fb && !pb) return;
  const id = s.id; if(!bars[id]) return;
  const st = s.poster[id] = s.poster[id] || {fmt:"a5"};
  if(fb){ if(st.url) URL.revokeObjectURL(st.url); s.poster[id] = {fmt:fb.dataset.postfmt}; render(true); return; }
  if(pb.dataset.poster==="make"){ st.busy = true; st.err = ""; render(true); makePoster(id); return; }
  if(pb.dataset.poster==="print" && st.url){
    const w = window.open("", "_blank"); if(!w) return;
    const f = POSTER_FMT[st.fmt];
    w.document.write(`<!DOCTYPE html><title>Cyprus Nights poster</title><style>@page{size:${st.fmt==="a5" ? "A5" : "A6"};margin:0}html,body{margin:0}img{width:100%;height:auto;display:block}</style><img src="${st.url}" alt="${esc(f.label)}">`);
    w.document.close();
    const im = w.document.querySelector("img"), go = () => setTimeout(()=>{ w.focus(); w.print(); }, 200); // the new window follows this page's security policy, so no onload attribute in its HTML
    if(im.complete) go(); else im.addEventListener("load", go, {once:true});
  }
});

/* ===== Welcome tour for new owners: the first time an owner opens their dashboard, a short step-by-step tour
   shows what brings people in. It can be taken again from the dashboard's "Take the tour" button. ===== */
s.tour = null;
const TOUR_KEY = (kind, id) => "cn-tour:" + kind + ":" + id;
function tourSteps(kind){
  const v = kind==="venue";
  return [
    ["👋", "Welcome to your dashboard", `This page is only for you (and the Cyprus Nights team). Here’s a one-minute tour of the tools that bring people ${v ? "through your door" : "to your shows"}.<br><br>If you skip it or want to see it again later, tap <b>🧭 Take the tour</b> at the top of your dashboard.`, null],
    ["🎸", v ? "Add your shows" : "Add your shows and answer bookings", v ? "Add tonight’s band, quiz or DJ under <b>Add a show</b>. Everyone who follows your bar gets a notification, and the show appears on the map and in the Events list." : "Add your gigs under <b>Add a show</b>, and answer bars’ booking requests under <b>Requests</b>. Everyone who follows you gets a notification about each new show.", "add"],
    ...(v ? [["🎁", "Deals and perks for Regulars", "Post a deal with one-time codes, or a perk for your <b>Regulars</b> (people who keep coming back: 3 nights, each within 30 days of the last). Everyone can see them on your page, which gives people a reason to come back.", "deals"]] : []),
    ["📊", "Your stats", `See how many people view your page, when people check in and stay, which nights work best, and a monthly report card you can share.${v ? " Nobody is ever named." : ""}`, "stats"],
    v ? ["🪧", "Check-in posters", "Print a poster for the door and cards for the tables. Customers scan the QR code and check in, which earns them points and makes them your Regulars.", "poster"]
      : ["📸", "Share your week", "Make a “This week” picture of your upcoming shows for your Instagram story, with a QR code to your page.", "share"],
    ["🏅", "Points, levels and your shop", `Every check-in, stay, review and follower earns ${v ? "your bar" : "you"} points. Climb the levels, win the monthly leaderboards, and spend points on name colours, frames, banners and a tagline.`, "shop"],
    ["✅", "That’s the tour", "You can take it again any time from the <b>🧭 Take the tour</b> button at the top of your dashboard. Stuck? Tap <b>⚑ Report a problem</b> and we’ll help.", null]
  ];
}
function tourHtml(kind, id){
  let done = true; try{ done = !!localStorage.getItem(TOUR_KEY(kind, id)); }catch(_){}
  if(!s.tour && !done && !s.welcome) s.tour = {kind, id, i:0};
  const st = s.tour; if(!st || st.kind!==kind || st.id!==id) return "";
  const steps = tourSteps(kind), i = Math.min(st.i, steps.length - 1), [ic, title, text, go] = steps[i], last = i===steps.length - 1;
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="tour-h"><div class="card"><p class="muted" style="margin:0">Step ${i + 1} of ${steps.length}</p>
    <h3 id="tour-h"><span aria-hidden="true">${ic}</span> ${title}</h3><p>${text}</p>
    <div class="chips">${i ? `<button data-tour="back">‹ Back</button>` : ""}${go ? `<button data-tour="go" data-v="${go}">Show me</button>` : ""}<button class="cta" data-tour="${last ? "done" : "next"}">${last ? "Finish" : "Next ›"}</button></div>
    ${last ? "" : `<button class="lnk" data-tour="done" style="margin-top:6px">Skip the tour</button>`}</div></div>`;
}
function tourEnd(){ const st = s.tour; if(st){ try{ localStorage.setItem(TOUR_KEY(st.kind, st.id), "1"); }catch(_){} } s.tour = null; }
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-tour]"); if(!b) return;
  const v = b.dataset.tour, kind = bizKindHere();
  if(v==="start"){ if(kind) s.tour = {kind, id:s.id, i:0}; render(true); return; }
  const st = s.tour; if(!st) return;
  if(v==="next"){ st.i++; render(true); return; }
  if(v==="back"){ st.i = Math.max(0, st.i - 1); render(true); return; }
  if(v==="done"){ tourEnd(); render(true); return; }
  if(v==="go"){
    const go = b.dataset.v, id = st.id; tourEnd();
    // Each step's "Show me" opens the dashboard page where that tool lives (add, deals, stats, poster, shop)
    if(go==="share"){ openTool("promote"); s.ui.shimg = {key:kind + ":" + id, kind, id, fmt:"story", url:null, busy:true}; render(true); makeShareImg(); return; }
    openTool(go);
  }
});

app.addEventListener("change", e=>{ const k = e.target.closest && e.target.closest("[data-mem-kind]"); if(k && s.mem){ s.mem.spend = k.dataset.memKind==="spend"; } });

/* ===== Name looks everywhere: colour, frame and level next to any member's name (member_looks, migration 113) ===== */
const LOOKS = {}, LOOKS_WANT = new Set(); let looksTimer = 0;
function looksFetch(){
  looksTimer = 0; if(!sb || !LOOKS_WANT.size) return;
  const names = [...LOOKS_WANT].slice(0, 60); names.forEach(n=>{ LOOKS_WANT.delete(n); LOOKS[n] = LOOKS[n] || {}; });
  sb.rpc("member_looks", {p_names:names}).then(({data})=>{ if(data){ Object.assign(LOOKS, data); render(true); } });
}
function lookOf(n){ if(!n) return null; if(!(n in LOOKS)){ LOOKS_WANT.add(n); if(!looksTimer) looksTimer = setTimeout(looksFetch, 120); return null; } return LOOKS[n]; }
// A member's name in their colour and frame, with their level title; plain text until their looks arrive
function whoNm(n, opts){
  const L = lookOf(n), mine = s.acct && n===s.acct.username, fr = mine && s.pp ? s.pp.frame : L && L.frame, st = mine && s.pp ? s.pp.style : L && L.style;
  const lv = L && L.level ? lvName(L.level, ACH_NAMES) : null;
  const nm = nameFr(esc(n), FRAMES[fr] ? fr : null, NAME_STYLES[st] ? st : null);
  return (opts && opts.link === false ? nm : `<button class="lnk" data-member="${esc(n)}" aria-label="See ${esc(n)}’s trophies">${nm}</button>`) + founderTag(n) + (lv && !(opts && opts.nolevel) ? ` <span class="lvtag">Lv ${L.level} · ${esc(lv)}</span>` : "");
}

app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mem-mute]"); if(!b || !isAdm() || !s.mem || !s.mem.sel || !s.mem.sel.id) return;
  const on = b.dataset.memMute==="on", m = s.mem.sel; b.disabled = true;
  const {error} = await sb.rpc("admin_mute_reports", {p_user:m.id, p_mute:on});
  if(error){ toolNote("Couldn’t change that", "Please try again."); } else { m.reports_muted = on; toolNote(on ? "Reports muted" : "Reports unmuted", on ? `${esc(m.name)}’s reports will be saved quietly.` : `You’ll be notified about ${esc(m.name)}’s reports again.`); }
  render(true);
});

/* ===== Pop-ups: tap outside to close, and a ✕ at the top (testers' reports, Dec 2026) ===== */
// The pop-up's own close control: Close, Cancel, Not now, Maybe later, Skip… Pop-ups without one (must-answer ones) stay open.
const SHUT_SEL = '[data-vpop="later"],[data-chatclose],[data-clf="close"],[data-shut],[data-arclose],[data-reclose],[data-dirno],[data-ach="close"],[data-achsh="close"],[data-gh="close"],[data-ky="close"],[data-rcsh="close"],[data-rp="close"],[data-fb="later"],[data-tour="done"],[data-un="cancel"],[data-rev="close"],[data-wel="skip"],[data-wel="done"]';
function modalShut(m){ const c = m.querySelector(".card") || m; return [...c.querySelectorAll(SHUT_SEL)].filter(b=>!b.classList.contains("mx") && !b.disabled).pop(); }
document.addEventListener("click", e=>{
  const m = e.target.classList && e.target.classList.contains("modal") ? e.target : null; if(!m) return;
  const b = modalShut(m); if(b){ e.preventDefault(); b.click(); }
});
document.addEventListener("click", e=>{
  const x = e.target.closest && e.target.closest(".mx"); if(!x) return;
  const m = x.closest(".modal"), b = m && modalShut(m); if(b) b.click();
});
function decorateModals(){
  document.querySelectorAll(".modal").forEach(m=>{
    const c = m.querySelector(":scope > .card"); if(!c || c.querySelector(":scope > .mx") || !modalShut(m)) return;
    const x = document.createElement("button"); x.type = "button"; x.className = "mx"; x.setAttribute("aria-label", "Close"); x.textContent = "✕";
    c.style.position = c.style.position || "relative"; c.prepend(x);
  });
}
new MutationObserver(()=>decorateModals()).observe(document.body, {childList:true, subtree:true});

/* ===== Fresh start: a member wipes their own account back to brand new (124). Asks, waits 10 seconds, then a slide. ===== */
const FRESH_WAIT = 10;
function freshCard(){
  const F = s.fresh || {};
  const left = F.t0 ? Math.max(0, Math.ceil((FRESH_WAIT*1000 - (Date.now() - F.t0))/1000)) : 0;
  let body;
  if(F.done) body = `<p role="status"><b>Done.</b> Your account is brand new. Reloading…</p>`;
  else if(!F.t0) body = `<button data-fresh="ask">Start again from zero…</button>`;
  else body = `<div class="cxbox" role="alertdialog" aria-labelledby="fresh-h"><p id="fresh-h"><b>Are you sure? This can’t be undone.</b> Everything goes for good: your check-ins and verified visits, reviews and photos, points and level, achievements and badges, votes, follows, friends, plans and everything you bought in the shop. You stay signed in and keep your display name, your settings and any business you run.</p>
    ${F.busy ? `<p role="status">Starting again…</p>` : left > 0 ? `<button class="cxwait" disabled id="freshbtn">Read the warning: you can confirm in ${left}</button>` : `<div class="slidebox"><span>Slide to start again from zero</span><input type="range" class="slide" min="0" max="100" value="0" data-freshslide aria-label="Slide all the way to start again from zero"></div>`}
    ${F.err ? `<p class="un-bad" role="alert">${esc(F.err)}</p>` : ""}
    <button data-fresh="no">Keep everything</button></div>`;
  return `<div class="card"><h3>♻️ Start again from zero</h3><p class="muted">Want a clean slate? This wipes your account back to brand new, as if you’d just joined.</p>${body}</div>`;
}
async function freshGo(){
  const F = s.fresh; if(!F || F.busy || F.done) return;
  F.busy = true; F.err = ""; render(true);
  const {error} = await sb.rpc("my_fresh_start");
  if(!error) await Promise.race([dropFiles(p=>p.startsWith("review/")).catch(err=>console.error("old review pictures weren't removed", err)), after(20000)]);
  F.busy = false;
  if(error){ F.err = /on_hold/.test(error.message || "") ? "Your account is on hold, so this can’t be done right now. Please use Report a problem if you need help." : "That didn’t work. Please try again in a moment."; render(true); return; }
  F.done = true; render(true);
  setTimeout(()=>{ forgetMine(); reloadApp(); }, 2500);
}
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-fresh]"); if(!b) return;
  if(b.dataset.fresh==="ask") s.fresh = {t0: Date.now()};
  else s.fresh = null;
  render(true);
});
app.addEventListener("input", e=>{ if(e.target.dataset && "freshslide" in e.target.dataset && +e.target.value >= 98) freshGo(); });
app.addEventListener("change", e=>{ if(e.target.dataset && "freshslide" in e.target.dataset && +e.target.value < 98) e.target.value = 0; });
setInterval(()=>{
  const F = s.fresh; if(!F || !F.t0 || F.busy || F.done || s.view!=="acct") return;
  const left = Math.ceil((FRESH_WAIT*1000 - (Date.now() - F.t0))/1000), b = document.getElementById("freshbtn");
  if(left > 0){ if(b) b.textContent = "Read the warning: you can confirm in " + left; } else if(b) render(true);
}, 250);

/* ===== Messages between friends (129): each one arrives as a notification; both keep the history ===== */
s.chat = null; s.convos = null;
async function loadConvos(){ if(!sb || !s.acct){ s.convos = []; return; } const {data, error} = await sb.rpc("my_conversations"); if(error) return false; s.convos = data || []; render(true); }
function convoHtml(){
  if(!s.acct) return "";
  if(!s.convos){ const h = late("convos", loadConvos, "your messages"); return LATE.convos==="failed" ? h : ""; }
  const cv = s.convos;
  if(!cv.length) return "";
  const unread = cv.reduce((a, c)=>a + (+c.unread || 0), 0);
  return `<h4 class="fr-msgs-h">💬 Messages${unread ? ` <span class="tag">${unread} new</span>` : ""}</h4><ul class="fr-convos">${cv.map(c=>`<li><button class="fr-convo${c.unread ? " unread" : ""}" data-chat="${esc(c.name)}"><b>${esc(c.name)}</b>${c.unread ? ` <span class="tag">${c.unread} new</span>` : ""}<span class="muted">${c.me ? "You: " : ""}${esc(String(c.last || "").slice(0, 80))}</span><span class="muted fr-when">${chatWhen(c.t)}</span></button></li>`).join("")}</ul>`;
}
const chatWhen = t => { const d = new Date(t), today = new Date().toDateString()===d.toDateString();
  return d.toLocaleString("en-GB", today ? {hour:"2-digit", minute:"2-digit", timeZone:"Asia/Nicosia"} : {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit", timeZone:"Asia/Nicosia"}); };
async function openChat(name){
  if(!featOn("messages")){ toolNote("Messages are switched off", "Messages between friends are paused for now. Please try again later."); render(true); return; }
  if(!s.acct){ toolNote("Sign in first", "Sign in to read and send messages."); render(true); return; }
  s.chat = {name, loading:true, msgs:[], draft:""}; render(true);
  const {data, error} = await sb.rpc("my_chat", {p_name:name});
  if(!s.chat || s.chat.name!==name) return;
  if(error){ const gone = /no_such_member/.test(error.message); s.chat = {name, msgs:[], net:!gone, err: gone ? "We couldn’t find that member." : "Messages couldn’t be loaded. Please check your connection."}; }
  else s.chat = {name:data.name, friend:data.friend, msgs:data.msgs || [], draft:""};
  s.vnotes = (s.vnotes || []).filter(n=>!(n.kind==="friend_message" && n.member===s.chat.name));
  if(Array.isArray(s.convos)) s.convos.forEach(c=>{ if(c.name===s.chat.name) c.unread = 0; });
  render(true);
  const box = document.getElementById("chat-log"); if(box) box.scrollTop = box.scrollHeight;
}
function chatHtml(){
  const c = s.chat;
  const log = c.loading ? `<p class="muted" role="status">Loading…</p>` : c.err ? `<p class="un-bad" role="alert">${c.err}</p>${c.net ? `<button data-chat="${esc(c.name)}">Try again</button>` : ""}` : !c.msgs.length ? `<p class="muted">No messages yet. Say hello!</p>`
    : c.msgs.map(m=>`<div class="chat-m${m.me ? " me" : ""}"><span class="sr-only">${m.me ? "You" : esc(c.name)}:</span><span class="chat-b">${esc(m.body)}</span><span class="chat-t">${chatWhen(m.t)}${m.me && m.seen ? " · Seen" : ""} · ${c.delAsk===m.id
      ? `<b>Delete for you?</b> <button class="lnk" data-chatdel="go" data-v="${m.id}">Yes, delete</button> <button class="lnk" data-chatdel="no">Keep</button>`
      : `<button class="lnk chat-del" data-chatdel="ask" data-v="${m.id}" aria-label="Delete this message from ${m.me ? "you" : esc(c.name)}">Delete</button>`}</span></div>`).join("");
  const box = c.loading || c.err ? "" : c.friend===false ? `<p class="muted">You’re no longer friends, so you can read your old messages but can’t send new ones.</p>`
    : `<form class="chat-f" data-chatform><label for="chat-in" class="sr-only">Message to ${esc(c.name)}</label><textarea id="chat-in" maxlength="500" rows="2" placeholder="Write a message…">${esc(c.draft || "")}</textarea><button class="cta" type="submit"${c.sending ? " disabled" : ""}>Send</button></form>${c.sendErr ? `<p class="un-bad" role="alert">${c.sendErr}</p>` : ""}`;
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="chat-h"><div class="card chat-card">
    <h3 id="chat-h">💬 <button class="lnk" data-member="${esc(c.name)}" data-chatclose>${esc(c.name)}</button></h3>
    <div id="chat-log" class="chat-log" role="log" aria-live="polite">${log}</div>${box}
    <p class="muted" style="font-size:12px">Only you and ${esc(c.name)} can read these messages. They arrive as a notification. Deleting a message or the chat only removes it for you; ${esc(c.name)} keeps their copy until they delete it too.</p>
    ${c.msgs && c.msgs.length ? (c.delAll ? `<p role="alert"><b>Delete this whole chat for you?</b></p><div class="chips"><button class="danger" data-chatdel="all">Yes, delete the chat</button><button data-chatdel="no">Keep it</button></div>` : `<button class="lnk muted" data-chatdel="askall">🗑 Delete this chat</button>`) : ""}
    ${c.loading || c.err ? "" : blockBtn(c.name)}
    <button data-chatclose style="margin-top:6px">Close</button></div></div>`;
}
app.addEventListener("click", e=>{
  const o = e.target.closest("[data-chat]"); if(o){ openChat(o.dataset.chat); return; }
  if(e.target.closest("[data-chatclose]") && s.chat){ s.chat = null; s.convos = null; render(true); }
});
app.addEventListener("input", e=>{ if(e.target.id==="chat-in" && s.chat) s.chat.draft = e.target.value; });
app.addEventListener("keydown", e=>{ if(e.target.id==="chat-in" && e.key==="Enter" && !e.shiftKey){ e.preventDefault(); const f = e.target.closest("form"); if(f) f.requestSubmit(); } });
app.addEventListener("submit", async e=>{
  if(!e.target.matches("[data-chatform]") || !s.chat) return; e.preventDefault();
  const c = s.chat, txt = (c.draft || "").trim(); if(!txt || c.sending) return;
  c.sending = true; c.sendErr = ""; render(true);
  const {data, error} = await sb.rpc("send_friend_message", {p_name:c.name, p_body:txt});
  c.sending = false;
  if(error) c.sendErr = /not_friends/.test(error.message) ? "You can only message friends." : /too_many/.test(error.message) ? "You’ve sent a lot of messages in the last hour. Please wait a little." : /username_required/.test(error.message) ? "Pick a display name first." : "Your message didn’t send. Please try again.";
  else { c.msgs.push(data); c.draft = ""; }
  render(true);
  const box = document.getElementById("chat-log"); if(box) box.scrollTop = box.scrollHeight;
  const inp = document.getElementById("chat-in"); if(inp) inp.focus();
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.chat){ s.chat = null; s.convos = null; render(true); } });

app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-chatdel]"); if(!b || !s.chat) return;
  const c = s.chat, v = b.dataset.chatdel;
  if(v==="ask"){ c.delAsk = +b.dataset.v; c.delAll = false; render(true); return; }
  if(v==="askall"){ c.delAll = true; c.delAsk = null; render(true); return; }
  if(v==="no"){ c.delAsk = null; c.delAll = false; render(true); return; }
  b.disabled = true;
  if(v==="go"){
    const id = +b.dataset.v, {error} = await sb.rpc("delete_friend_message", {p_id:id});
    c.delAsk = null;
    if(error) c.sendErr = "That message couldn’t be deleted. Please try again."; else c.msgs = c.msgs.filter(m=>m.id!==id);
  }
  if(v==="all"){
    const {error} = await sb.rpc("delete_friend_chat", {p_name:c.name});
    c.delAll = false;
    if(error) c.sendErr = "The chat couldn’t be deleted. Please try again."; else c.msgs = [];
  }
  s.convos = null; render(true);
});

/* ===== Tap a badge, award or banner to see what it's for (testers' request, Dec 2026) ===== */
const biA = (t, code, rep, kind) => code ? ` data-bi="${t}" data-bic="${esc(code)}"${rep && rep[0] ? ` data-bir="${rep[0]}|${rep[1] || ""}"` : ""}${kind ? ` data-bik="${kind}"` : ""} role="button" tabindex="0"` : "";
s.bi = null;
function biInfo(x){
  const rep = x.rep, lines = [];
  let icon = "🏅", name = "", what = "", how = "", tier = "", per = "";
  if(x.t==="ban"){
    const B = BIZ_BANNERS[x.code]; if(!B) return null;
    const c = repCode(x.code, x.kind), a = c && (BIZ_ACH_BY[c] || ACH[c]);
    icon = B[0]; name = B[1] + " banner"; what = "A banner the owner chose from their points shop to show off an award they’ve earned.";
    if(a){ how = a.desc; tier = a.tier; per = a.per; }
  } else if(x.t==="b"){
    const a = BIZ_ACH_BY[x.code]; if(!a) return null;
    icon = a.icon; name = a.name; how = a.desc; tier = a.tier; per = a.per;
    what = a.per==="month" ? "A repeatable award for bars and acts: earned again every time they hit the goal." : "A lifetime award for bars and acts: earned once, for all-time totals.";
  } else {
    const a = ACH[x.code], b = badgeInfo(x.code); if(!b) return null;
    icon = b.icon; name = b.name;
    if(a){ how = a.desc; tier = a.tier; per = a.per; what = a.per==="month" ? "A repeatable achievement: members earn it again each time they hit the goal." : "A lifetime achievement: earned once, for all-time totals."; }
    else if(/^lvl:/.test(x.code)){ what = "A level badge. Levels go up with the points a member earns by going out, verifying stays and reviewing."; how = b.desc + "."; }
    else if(/^(bom|boy):/.test(x.code)){ what = "A collectible award from the members’ votes."; how = b.desc + "."; }
    else if(/^lb:/.test(x.code)){ what = "A collectible for a top 3 finish on a monthly leaderboard."; how = b.desc + "."; }
    else if(/^hof:/.test(x.code)){ what = "The Hall of Fame: 3 first places on the island-wide points leaderboard."; how = b.desc + "."; }
    else if(/^col:/.test(x.code)){ what = "A limited monthly collection: visit every bar in it that month."; how = b.desc + "."; }
    else if(/^bday:/.test(x.code)){ what = "A birthday gift: members who add their date of birth get points and this badge from Cyprus Nights on their birthday, every year."; how = b.desc + "."; }
    else if(/^anniv:/.test(x.code)){ what = "An anniversary gift: bars and acts get points and this badge every year on the day they were verified on Cyprus Nights."; how = b.desc + "."; }
    else if(x.code==="founder"){ what = "A limited collectible, only available during the beta."; how = "Bought during the Cyprus Nights beta, to show they were here from the start."; }
    else { what = "A collectible badge."; how = b.desc; }
  }
  if(tier && ACH_TIER[tier]) lines.push(ACH_TIER[tier].word + (per ? " · " + (per==="month" ? "repeatable" : "lifetime") : ""));
  if(rep && +rep[0]) lines.push(`Earned ${rep[0]} time${+rep[0]===1 ? "" : "s"}${rep[1] ? " · " + repWhen(x.code==="" ? "" : (x.t==="ban" ? repCode(x.code, x.kind) : x.code), rep[1]) : ""}`);
  return {icon, name, what, how, lines};
}
function biHtml(){
  const i = biInfo(s.bi); if(!i){ s.bi = null; return ""; }
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="bi-h"><div class="card ach-pop" style="text-align:center">
    <div style="font-size:48px;line-height:1.1" aria-hidden="true">${i.icon}</div><h3 id="bi-h">${esc(i.name)}</h3>
    ${i.lines.map(l=>`<p class="muted" style="margin:2px 0">${esc(l)}</p>`).join("")}
    ${i.how ? `<p><b>How it’s earned:</b> ${esc(i.how)}</p>` : ""}<p class="muted">${esc(i.what)}</p>
    <button class="cta" data-shut data-biclose>Got it</button></div></div>`;
}
function biOpen(el){ const r = el.dataset.bir ? el.dataset.bir.split("|") : null; s.bi = {t:el.dataset.bi, code:el.dataset.bic, kind:el.dataset.bik || "", rep:r}; render(true); const b = document.querySelector("[data-biclose]"); if(b) b.focus(); }
document.addEventListener("click", e=>{
  if(e.target.closest("[data-biclose]")){ s.bi = null; render(true); return; }
  const el = e.target.closest("[data-bi]"); if(!el || e.target.closest("a,button:not([data-bi])")) return;
  e.preventDefault(); biOpen(el);
});
document.addEventListener("keydown", e=>{
  if(e.key==="Escape" && s.bi){ s.bi = null; render(true); return; }
  const el = e.target.closest && e.target.closest("[data-bi]"); if(el && (e.key==="Enter" || e.key===" ")){ e.preventDefault(); biOpen(el); }
});

/* ===== Pop-ups bounce in once. A redraw rebuilds the pop-up, which used to replay its opening animation
   each time (it looked like the pop-up reopening). We remember when each pop-up first appeared and, on a redraw,
   carry on the animation from where it was, or skip it once it has finished. ===== */
const popSeenAt = new Map();
function popOnce(){
  const now = performance.now(), live = new Set();
  document.querySelectorAll(".modal .ach-pop").forEach(card=>{
    const m = card.closest(".modal"), h = card.querySelector("h3");
    const key = (m.getAttribute("aria-labelledby") || m.getAttribute("aria-label") || "") + "|" + (h ? h.textContent : "");
    live.add(key);
    if(!popSeenAt.has(key)){ popSeenAt.set(key, now); return; }
    const gone = now - popSeenAt.get(key);
    if(gone >= 450){ card.style.animation = "none"; m.style.animation = "none"; }
    else { card.style.animationDelay = "-" + Math.round(gone) + "ms"; m.style.animationDelay = "-" + Math.round(gone) + "ms"; }
  });
  for(const k of [...popSeenAt.keys()]) if(!live.has(k)) popSeenAt.delete(k);
}
const popOnceRender0 = render;
render = function(keep){ popOnceRender0(keep); try{ popOnce(); }catch(err){} };

/* ===== Delete my account (migration 215). Store rules need an in-app way; before this it was "ask us by Report a problem".
   Same pattern as Start again from zero: ask, wait 10 seconds, then type DELETE. The app first removes the person's own
   review photos and videos through the storage API (my_account_files; Supabase refuses deletes from SQL), then
   delete_my_account('DELETE') takes back points they gave, unclaims any business (the listing stays) and deletes the
   account, which takes everything else with it. Admins are refused on the server so the app always keeps one. ===== */
const DELACC_WAIT = 10;
function delAccCard(){
  if(!s.acct) return "";
  const D = s.delacc || {};
  const left = D.t0 ? Math.max(0, Math.ceil((DELACC_WAIT*1000 - (Date.now() - D.t0))/1000)) : 0;
  const biz = Object.keys(s.acct.owner || {}).length + Object.keys(s.acct.aown || {}).length + Object.keys(s.acct.town || {}).length;
  let body;
  if(D.done) body = `<p role="status"><b>Your account has been deleted.</b> Thank you for trying Cyprus Nights. Signing you out…</p>`;
  else if(s.acct.admin) body = `<p class="muted">You’re an admin, so this account can’t be deleted from here (the app must always have an admin). Remove yourself as an admin first.</p>`;
  else if(!D.t0) body = `<button data-delacc="ask">Delete my account…</button>`;
  else body = `<div class="cxbox" role="alertdialog" aria-labelledby="delacc-h"><p id="delacc-h"><b>Are you sure? This can’t be undone.</b> Your account and everything in it are deleted for good: your profile and name, check-ins and verified visits, reviews, photos and videos, points, achievements, friends, messages, plans, tracked nights and shop items. We can’t get any of it back.</p>
    ${biz ? `<p><b>Your business ${biz === 1 ? "page stays" : "pages stay"} on Cyprus Nights</b> without an owner, so customers can still find ${biz === 1 ? "it" : "them"}. You or a colleague can claim ${biz === 1 ? "it" : "them"} again later.</p>` : ""}
    <p class="muted">Just want a clean slate instead? Use “Start again from zero” above: it keeps your account.</p>
    ${D.busy ? `<p role="status">${esc(D.busy)}</p>` : left > 0 ? `<button class="cxwait" disabled id="delaccbtn">Read the warning: you can confirm in ${left}</button>`
      : `<label class="fl" for="delacc-in">Type <b>DELETE</b> to confirm</label><input id="delacc-in" autocomplete="off" autocapitalize="characters" value="${esc(D.typed || "")}" data-delacc-in style="max-width:200px">
         <button class="cta" data-delacc="go"${/^\s*delete\s*$/i.test(D.typed || "") ? "" : " disabled"} style="background:#C62828;border-color:#C62828;color:#fff">Delete my account for good</button>`}
    ${D.err ? `<p class="un-bad" role="alert">${esc(D.err)}</p>` : ""}
    <button data-delacc="no">Keep my account</button></div>`;
  return `<div class="card"><h3>🗑 Delete my account</h3><p class="muted">Removes your account and everything linked to it from Cyprus Nights.</p>${body}</div>`;
}
// Deletes the person's own pictures and videos. Storage doesn't say when it leaves a file behind, so afterwards we look again.
async function dropFiles(want){
  const left = async()=>{ const {data, error} = await sb.rpc("my_account_files"); if(error) throw error; const f = data || {}; return {pics:(f.pics || []).filter(want || (()=>true)), videos:f.videos || []}; };
  let f = await left();
  for(let i = 0; i < 2 && f.pics.length + f.videos.length; i++){
    if(f.pics.length) await sb.storage.from("pics").remove(f.pics);
    if(f.videos.length) await sb.storage.from("review-video").remove(f.videos);
    f = await left();
  }
  return !(f.pics.length + f.videos.length);
}
async function delAccGo(){
  const D = s.delacc; if(!D || D.busy || D.done) return;
  D.err = ""; D.busy = "Removing your photos and videos…"; render(true);
  if(!await dropFiles().catch(()=>false)){ D.busy = null; D.err = "Your photos and videos couldn’t all be removed, so your account hasn’t been deleted. Please check your connection and try again, or use Report a problem and we’ll do it for you."; render(true); return; }
  D.busy = "Deleting your account…"; render(true);
  const {error} = await sb.rpc("delete_my_account", {p_confirm:"DELETE"});
  D.busy = null;
  if(error){ const m = error.message || ""; D.err = /is_admin/.test(m) ? "Admins can’t delete their own account here." : "That didn’t work, and nothing was deleted from your account. Please try again, or use Report a problem and we’ll do it for you."; render(true); return; }
  D.done = true; render(true);
  catClear(); setTimeout(()=>signOutGo({gone:true}), 2500);
}
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-delacc]"); if(!b) return;
  const a = b.dataset.delacc;
  if(a==="ask") s.delacc = {t0: Date.now()};
  else if(a==="go"){ delAccGo(); return; }
  else s.delacc = null;
  render(true);
});
app.addEventListener("input", e=>{
  if(!e.target.dataset || !("delaccIn" in e.target.dataset) || !s.delacc) return;
  s.delacc.typed = e.target.value; const b = document.querySelector('[data-delacc="go"]'); if(b) b.disabled = !/^\s*delete\s*$/i.test(e.target.value);
});
setInterval(()=>{
  const D = s.delacc; if(!D || !D.t0 || D.busy || D.done || s.view!=="acct") return;
  const left = Math.ceil((DELACC_WAIT*1000 - (Date.now() - D.t0))/1000), b = document.getElementById("delaccbtn");
  if(left > 0){ if(b) b.textContent = "Read the warning: you can confirm in " + left; } else if(b) render(true);
}, 250);

/* ===== Admin → 🩺 App health (migration 215): the daily health check, "Check now", hide an item for 7 days ===== */
async function loadAdmHealth(run){
  if(run){ s.adm.health = Object.assign(s.adm.health || {}, {busy:true}); render(true); }
  const {data, error} = await sb.rpc("admin_health", {p_run:!!run});
  s.adm.health = error ? {err:true} : data; if(run) loadWaitCounts(); if(s.tab==="admin") render(true);
}
function adminAppHealthHtml(){
  const H = s.adm.health;
  if(!H){ loadAdmHealth(false); return `<p class="muted" role="status">Loading…</p>`; }
  if(H.err) return `<p class="muted">The health check couldn’t be loaded. Please try again.</p>`;
  const items = H.items || [], shown = items.filter(x=>!x.hidden_until), hidden = items.filter(x=>x.hidden_until);
  const when = H.at ? new Date(H.at).toLocaleString("en-GB", {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"}) : "never";
  const card = x => `<div class="card" style="gap:6px;border-color:${x.level==="problem" ? "#E57373" : "var(--line)"}"><h3>${x.level==="problem" ? "⚠️ Problem:" : "ℹ️ Worth a look:"} ${esc(x.title)}</h3><p>${esc(x.detail || "")}</p>
    <div class="chips">${x.tab ? `<button data-adm-tab="${esc(x.tab)}">Open ${esc({errors:"App errors", sched:"Schedule check", feeds:"Calendar feeds", muse:"Muse"}[x.tab] || x.tab)}</button>` : ""}
    ${x.hidden_until ? `<button data-hhide="${esc(x.key)}" data-days="0">Show it again</button><span class="muted">Hidden until ${new Date(x.hidden_until).toLocaleDateString("en-GB", {day:"numeric", month:"short"})}</span>` : `<button data-hhide="${esc(x.key)}" data-days="7">Hide for 7 days</button>`}</div></div>`;
  return `<div class="card"><p>Last checked <b>${esc(when)}</b>. It checks by itself every morning, and sends you a notification when something new goes wrong.</p>
      <button class="cta" data-hcheck${H.busy ? " disabled" : ""}>${H.busy ? "Checking…" : "🩺 Check now"}</button></div>
    ${shown.length ? shown.map(card).join("") : `<div class="card"><p>✅ <b>All good.</b> No new app errors, every scheduled job ran, the schedule check, calendar feeds and Muse are working, and there’s plenty of space.</p></div>`}
    ${hidden.length ? `<details><summary>Hidden for now (${hidden.length})</summary>${hidden.map(card).join("")}</details>` : ""}
    <div class="card"><h3>Free plan space</h3><p>Database: <b>${H.db_mb} MB</b> of 500 MB · Pictures and videos: <b>${H.files_mb} MB</b> of 1,000 MB · Accounts: <b>${H.users}</b></p>
      <p class="muted">You’ll get a warning here at 350 MB of database or 700 MB of pictures, well before anything stops working.</p></div>
    <p class="muted">GitHub emails you itself if a website upload or Muse’s upload fails, so those aren’t repeated here.</p>`;
}
app.addEventListener("click", async e=>{
  if(e.target.closest("[data-hcheck]")){ if(isAdm()) loadAdmHealth(true); return; }
  const b = e.target.closest("[data-hhide]"); if(!b || !isAdm()) return; b.disabled = true;
  const {error} = await sb.rpc("admin_health_hide", {p_key:b.dataset.hhide, p_days:+b.dataset.days});
  if(error){ s.adm.msg = {text:"That didn’t work. Please try again."}; render(true); return; }
  loadAdmHealth(false); loadWaitCounts();
});

/* ===== How points work (22 Dec 2026): one plain page for members and owners. The earning lists come from the same
   PT_WAYS / BIZ_WAYS lists the passport shows (admins can replace them in Admin → Switches, prices and texts). ===== */
function ptsHelpView(){
  const li = L => `<ul style="padding-left:18px;margin:8px 0">${L.map(([w, n])=>`<li>${w}${n ? `: <b>${n}</b>` : ""}</li>`).join("")}</ul>`;
  const sec = (t, body) => `<div class="card ph-sec"><h3>${t}</h3>${body}</div>`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">❓ How points work</h1>
  <p class="muted">Everything here is free. Points are just for fun and for unlocking extras: you can’t buy them with money.</p>
  ${sec("✅ Check-ins and verified visits", `<p>Tap <b>Check in</b> when you arrive at a bar. If you’re still there 15 minutes later, confirm it${IN_APP ? " (or let the app check for you)" : ""} and it becomes a <b>verified visit</b>. Most points, achievements and stamps come from verified visits, so a quick tap from down the road doesn’t count.</p>`)}
  ${sec("⭐ Ways to earn points", li(waysOv("earn_member", PT_WAYS)))}
  ${sec("📈 Levels", `<p>Your level comes from all the points you’ve ever earned. Spending points in the shop never lowers it. Each level needs a little more than the one before, and there’s no top level.</p>`)}
  ${sec("🏆 Achievements, stamps and collections", `<p><b>Achievements</b> are like video game trophies: visit new places, try different districts, stay out late, review shows and more. Some are hidden until you find them. Each one gives points.</p><p><b>Stamps</b> are your private record of every verified visit. Only you see them.</p><p><b>Collections</b> change every month: a set of featured bars is chosen, and visiting enough of them that month earns that month’s collectible. Once the month is over it can’t be earned any more. Collections start once you’ve finished the starter quest.</p>`)}
  ${sec("👑 Regulars and Bar of the Month", `<p>Have verified visits at the same bar on 3 different nights, each within 30 days of the last, and you’re one of its <b>Regulars</b>. You stay one while you go back at least once every 30 days. Bars can give their Regulars perks.</p><p>Each month you get votes for <b>Bar of the Month</b> in each district, for bars where you’ve had a verified visit. The winners are crowned on the 1st. A place needs votes from at least 3 different people to win.</p>`)}
  ${sec("🛍 Spending points", li(PT_USES) + `<p class="muted">Open the shop from ☰ Menu → Points shop.</p>`)}
  ${sec("🏅 Leaderboards", `<p>Leaderboards show who earned the most points this month and of all time. You can hide yourself from them on the leaderboard page.</p><p>For places and acts, the monthly board only counts what customers do: check-ins, visits, reviews, follows, favourites and going to shows. Points for listing shows count towards their level, not towards the monthly board or its awards.</p>`)}
  ${sec("💼 For bars and acts", `<p>Businesses have their own points and levels, earned from their customers. Points are never taken from members to pay a business.</p><h4>Bars earn</h4>${li(waysOv("earn_venue", BIZ_WAYS.venue))}<h4>Acts earn</h4>${li(waysOv("earn_act", BIZ_WAYS.act))}`)}`;
}
app.addEventListener("click", e=>{
  if(!e.target.closest("[data-ptshelp]")) return;
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "ptshelp"; render(false);
});
