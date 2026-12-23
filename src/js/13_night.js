/* ===== Track my night (dev note 27, migration 213, plan docs/plans/TRACK_MY_NIGHT.md; built 22 Dec 2026) =====
   Phone app only (needs the background-location plugin). "🌙 Track my night" on the map asks when to stop, then:
   * records the route: a point when the phone has moved NIGHT_MOVE_M metres or every NIGHT_IDLE_MS while still,
     kept in a queue on the phone (survives no signal) and sent in batches every NIGHT_FLUSH_MS (fewer wake-ups, less
     battery). Points rougher than 100 m are not recorded. The server keeps them (night_points) until the night ends,
     then packs them into ~5 KB.
   * checks in automatically after NIGHT_AUTO_MS inside a place's check-in range (same rule and server function as a
     normal check-in, start_visit), marks it via='track', then the normal automatic stay checks take over
     (verify at 15 minutes, check out on leaving). Points still only come with a verified visit. Unverified ones show
     as "Auto checked in" on the night page.
   * one location watcher feeds both this and the stay checks (trackLoc/trackTick in 02_profiles.js), so there is one
     "tracking" notification. It asks for every location update (distanceFilter 0) only while a stay is being
     checked (a still phone must still report, see trackRun), otherwise only after 10 m of movement.
   * stops by itself at the stop time (phone and server, _night_finish), notifies 15 minutes before ("Extend?") and
     the next morning ("See your night").
   * optional sharing: chosen friends (friend_nights) and/or a private link (public/night.html) while live.
   Privacy rules are in the migration header; the first-use screen must stay true to them. */
const NIGHT_MOVE_M = 15, NIGHT_IDLE_MS = 5*60e3, NIGHT_FLUSH_MS = 90e3, NIGHT_AUTO_MS = 5*60e3;
const NIGHT_LN_SOON = 7101, NIGHT_LN_SEE = 7102, NIGHT_LN_IN = 7103;
let nightWatch = null, nightWatchFine = null, nightTimer = null, nightLast = null, nightCand = null, nightBusy = false, nightFlushAt = 0, nightCiBusy = false;
s.night = (()=>{ try{ return JSON.parse(localStorage.getItem("cn-night") || "null"); }catch(e){ return null; } })();
s.nm = null;
const nightSave = () => { try{ if(s.night) localStorage.setItem("cn-night", JSON.stringify(s.night)); else localStorage.removeItem("cn-night"); }catch(e){} };
const nightQ = () => { try{ return JSON.parse(localStorage.getItem("cn-nightq") || "[]"); }catch(e){ return []; } };
const nightQPut = q => { try{ localStorage.setItem("cn-nightq", JSON.stringify(q.slice(-3000))); }catch(e){} };
const NIGHT_SHARE_URL = tok => location.origin + "/night.html#" + tok;
const dayLong = ms => new Date(ms).toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"});

function nightBtn(){
  if(s.night) return `<button class="mbtn txt" data-night="open" aria-pressed="true"><span aria-hidden="true">🌙</span> Tracking until ${hm(s.night.stop)}</button>`;
  return `<button class="mbtn txt" data-night="open"><span aria-hidden="true">🌙</span> Track my night</button>`;
}
// The stop-time choices: the next 01:00 to 07:00, and any time typed in. Returns ms, or null if out of range.
function nightAt(hhmm, now = Date.now()){
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); if(!m) return null;
  const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0);
  if(d.getTime() < now + 10*60e3) d.setDate(d.getDate() + 1);
  return d.getTime() > now + 18*3600e3 ? null : d.getTime();
}
const NIGHT_TIMES = ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"];
// The time filled in first: 06:00. For someone starting in the morning that's more than 18 hours away, so then the latest choice there is.
function nightFirst(now = Date.now()){
  const opts = NIGHT_TIMES.filter(t=>nightAt(t, now));
  return opts.includes("06:00") ? "06:00" : opts.pop() || hm(now + 8*3600e3);
}
function nightPicker(cur){
  const opts = NIGHT_TIMES.filter(t=>nightAt(t));
  const sel = s.nm.pick || (cur ? hm(cur) : nightFirst());
  return `<fieldset class="chips" style="border:0;padding:0;margin:0"><legend class="muted" style="padding:0;margin-bottom:6px">Stop tracking at</legend>
    ${opts.map(t=>`<label class="chip"><input type="radio" name="nm-t" data-nm-pick="${t}"${sel===t ? " checked" : ""}> ${t}</label>`).join("")}</fieldset>
    <label class="fl" for="nm-time">Or choose a time</label><input type="time" id="nm-time" data-nm-time value="${esc(sel)}" style="max-width:160px">`;
}
function nightHtml(){
  const m = s.nm, n = s.night, close = `<button data-night="close">${n ? "Close" : "Not now"}</button>`;
  let body;
  if(m.step==="web") body = `<h3 id="nm-h">🌙 Track your night with the app</h3><p>In the Cyprus Nights phone app you can track your night: it records where you go until a time you choose, checks you in and out of places by itself, and can share where you are with a friend or your partner. Tomorrow you get your night on a map, with the places you went to review.</p>
    <p class="muted">Tracking needs the app because a website can’t follow your location while your phone is in your pocket. You can see your tracked nights here on the website afterwards.</p>
    <button class="cta" data-getapp>📲 Get the app</button>${s.acct ? `<button data-night="list">See my tracked nights</button>` : ""}${close}`;
  else if(m.step==="guest") body = `<h3 id="nm-h">🌙 Track your night for free</h3><p>Sign in to track your night. It’s free: it records where you go, checks you in automatically so you earn points, and next day shows your night on a map.</p><button class="cta" data-night="login">Sign in free</button>${close}`;
  else if(m.step==="consent") body = `<h3 id="nm-h">Before you track your first night</h3>
    <ul style="margin:0;padding-left:20px;display:grid;gap:6px">
      <li><b>What we record:</b> your phone’s location while tracking is on, from when you start until the stop time you choose (or when you tap Stop). Nothing before or after.</li>
      <li><b>Where it’s kept:</b> on Cyprus Nights’ server, so you can see your night from a computer next day, even if you lose your phone.</li>
      <li><b>Who sees it:</b> only you, plus the friends or the private link you choose to share with, and only while you’re tracking. Bar owners never see it.</li>
      <li><b>The Cyprus Nights team</b> can see your tracked nights when needed to fix problems or answer your support requests, and to make anonymous stats. Every time we look is recorded. We never show or give them to anyone else.</li>
      <li><b>Anonymous stats:</b> we may use tracked nights for combined, anonymous figures (for example the busiest streets), never anything that shows one person’s movements.</li>
      <li><b>How long:</b> until you delete the night, or your account. You can delete any night, or all of them, at any time; deleting can’t be undone.</li>
      <li><b>Check-ins:</b> if you stay 5 minutes at a place, we check you in automatically. Points still need a verified visit (15 minutes).</li>
    </ul>
    <p class="muted">Tracking uses some battery: about as much as a map app running in the background. More in our <a href="privacy.html" target="_blank" rel="noopener">privacy page</a>.</p>
    <button class="cta" data-night="agree">I agree, carry on</button>${close}`;
  else if(m.step==="start") body = `<h3 id="nm-h">🌙 Track my night</h3><p class="muted">We’ll record where you go and check you in automatically, then stop by ourselves at the time you choose. You can change it or stop any time.</p>
    ${nightPicker(0)}${m.err ? `<p class="un-bad" role="alert">${esc(m.err)}</p>` : ""}
    <button class="cta" data-night="start"${m.busy ? " disabled" : ""}>${m.busy ? "Starting…" : "Start tracking"}</button>${close}`;
  else if(m.step==="signout") body = `<h3 id="nm-h">Sign out and stop tracking?</h3>
    <p>${n ? `You’re tracking your night until ${hm(n.stop)}. Signing out stops it, and anyone you’re sharing with won’t see where you are any more. Your night so far is saved in your account.` : s.track && s.track.conf ? `We’re checking how long you stay at ${(bars[s.track.bar] || {}).name || "the bar"}. Signing out ends your stay now. It’s still verified.` : `We’re waiting to verify your stay at ${(bars[(s.track || {}).bar] || {}).name || "the bar"}. Signing out stops that, so you’d need to sign in again while you’re still there and confirm it by hand.`}</p>
    <button class="cta" data-acct="outnow">Stop and sign out</button><button data-night="close">Stay signed in</button>`;
  else if(m.step==="live" && n){
    const fr = m.friends || null, sharedF = new Set((n.friends || []).map(x=>x.toLowerCase()));
    body = `<h3 id="nm-h">🌙 Tracking your night</h3><p>Started ${hm(n.start)} · stops by itself at <b>${hm(n.stop)}</b>${n.stop - Date.now() < 86400e3 && new Date(n.stop).getDate()!==new Date().getDate() ? " tomorrow" : ""}.</p>
    <details${m.change ? " open" : ""}><summary><b>Change the stop time</b></summary>${nightPicker(n.stop)}<button data-night="change"${m.busy ? " disabled" : ""}>Change the stop time</button></details>
    ${m.err ? `<p class="un-bad" role="alert">${esc(m.err)}</p>` : ""}
    <button class="cta" data-night="stop"${m.busy ? " disabled" : ""}>⏹ Stop now</button>
    <h4 style="margin:10px 0 0">Share where you are (optional)</h4>
    ${n.share ? `<p class="muted">Anyone with this link sees where you are, when it last updated, your battery and when tracking stops, until tracking stops. It shows nothing after that.</p>
       <input readonly value="${esc(NIGHT_SHARE_URL(n.share))}" aria-label="Your private link" data-selall>
       <div class="chips"><button data-night="sharelink">📤 Send the link</button><button data-night="copylink">Copy</button><button data-night="linkoff">Turn the link off</button></div>`
     : `<p class="muted">A private link for someone not on the app, like your partner. It only works while you’re tracking.</p><button data-night="linkon">🔗 Make a private link</button>`}
    <details><summary><b>Share with friends in the app</b>${(n.friends || []).length ? ` <span class="muted">(${n.friends.length})</span>` : ""}</summary>
      ${fr===null ? `<p class="muted">Loading your friends…</p>` : !fr.length ? `<p class="muted">You have no friends on Cyprus Nights yet. Add them from their trophy page.</p>`
        : `<fieldset style="border:0;padding:0;margin:0"><legend class="muted" style="padding:0">They see where you are on their map until tracking stops.</legend>${fr.map(f=>`<label class="chip" style="display:flex"><input type="checkbox" data-nm-fr="${esc(f)}"${sharedF.has(f.toLowerCase()) ? " checked" : ""}> ${esc(f)}</label>`).join("")}</fieldset><button data-night="friends">Save who can see</button>`}
    </details>
    <button data-night="see">See tonight so far</button>${close}`;
  }
  else if(m.step==="done") body = `<h3 id="nm-h">🌙 Your night is saved</h3><p>We’ve stopped tracking. Your route and the places you went are on your night’s page, where you can review them or delete the night.</p>
    ${m.id ? `<button class="cta" data-night="night" data-id="${esc(m.id)}">See your night</button>` : ""}${close}`;
  else { s.nm = null; return ""; }
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="nm-h"><div class="card" style="gap:8px;max-height:88vh;overflow:auto">${body}</div></div>`;
}

/* --- recording --- */
async function nightWatchMode(fine){
  if(!s.night || !BGL) return;
  if(nightWatch!==null && nightWatchFine===fine) return;
  if(nightWatch!==null){ try{ await BGL.removeWatcher({id:nightWatch}); }catch(e){} nightWatch = null; }
  if(trackWatch!==null){ try{ await BGL.removeWatcher({id:trackWatch}); }catch(e){} trackWatch = null; } // one watcher feeds both
  try{
    nightWatch = await BGL.addWatcher({backgroundTitle:"Tracking your night until " + hm(s.night.stop), backgroundMessage:"Stops by itself then. Tap to change it or stop.",
      requestPermissions:true, stale:false, distanceFilter:fine ? 0 : 10}, (loc, err)=>{
        if(err){ tlog("Night tracking location error: " + (err.code || "") + " " + (err.message || "")); if(err.code==="NOT_AUTHORIZED") nightEnd("denied"); return; }
        nightOnLoc(loc);
      });
    nightWatchFine = fine;
  }catch(err){ tlog("Couldn't start night tracking: " + (err && err.message)); nightWatch = null; }
}
async function nightRun(){
  if(!s.night || !BGL) return;
  await nightWatchMode(!!s.track);
  if(!nightTimer) nightTimer = setInterval(nightTick, 30e3);
}
function nightTick(){
  if(!s.night) return;
  if(Date.now() >= s.night.stop){ nightEnd("stop_time"); return; }
  if(Date.now() - nightFlushAt >= NIGHT_FLUSH_MS) nightFlush();
  if(s.track && trackLoc) trackTick();
}
function nightOnLoc(loc){
  if(!s.night) return;
  const p = {lat:loc.latitude, lng:loc.longitude, acc:loc.accuracy || 0, at:Date.now(), mock:loc.simulated===true};
  if(s.track){ trackLoc = p; trackTick(); }
  if(p.at >= s.night.stop){ nightEnd("stop_time"); return; }
  if(p.acc <= 100 && (!nightLast || distM(nightLast.lat, nightLast.lng, p.lat, p.lng) >= NIGHT_MOVE_M || p.at - nightLast.at >= NIGHT_IDLE_MS)){
    nightLast = p; const q = nightQ(); q.push({t:p.at, lat:+p.lat.toFixed(6), lng:+p.lng.toFixed(6), acc:Math.round(p.acc)}); nightQPut(q);
  }
  nightAuto(p);
  if(Date.now() - nightFlushAt >= NIGHT_FLUSH_MS) nightFlush();
}
async function nightBattery(){ try{ if(navigator.getBattery){ const b = await navigator.getBattery(); return Math.round(b.level * 100); } }catch(e){} return null; }
async function nightFlush(){
  if(!s.night || nightBusy) return;
  nightBusy = true; nightFlushAt = Date.now();
  try{
    const q = nightQ(), part = q.slice(0, 500);
    const r = await nativeRpc("night_push", {p_track:s.night.id, p_points:part, p_battery:await nightBattery()});
    nightQPut(nightQ().slice(part.length));
    if(r && r.stop_at && Date.parse(r.stop_at)!==s.night.stop){ s.night.stop = Date.parse(r.stop_at); nightSave(); nightNotify(); }
    if(r && r.status==="ended"){ nightBusy = false; nightEnd("server"); return; }
  }catch(err){ if(/unknown_night/.test(err && err.message)){ nightBusy = false; nightEnd("gone"); return; } tlog("Night upload failed (kept on the phone): " + (err && err.message)); }
  nightBusy = false;
}
// Automatic check-in: 5 minutes inside one place's check-in range, not already checked in there or being checked
function nightAuto(p){
  if(!s.acct || s.track || nightCiBusy || p.acc > CI_ACC_MAX){ nightCand = null; return; }
  const r = mciNear({coords:{latitude:p.lat, longitude:p.lng, accuracy:p.acc}});
  if(!r.ok.length){ nightCand = null; return; }
  const k = r.ok[0].k;
  if(s.visits.some(v=>v.bar===k && Date.now() - v.start < 3*3600e3)){ nightCand = null; return; }
  if(!nightCand || nightCand.k!==k){ nightCand = {k, since:p.at}; return; }
  if(p.at - nightCand.since >= NIGHT_AUTO_MS) nightCheckIn(k, p);
}
async function nightCheckIn(k, p){
  nightCiBusy = true; nightCand = null;
  try{
    const rows = await nativeRpc("start_visit", {p_venue:k, p_lat:p.lat, p_lng:p.lng, p_acc:p.acc, p_mock:!!p.mock, p_device:DEVICE});
    const row = (rows || [])[0]; if(!row) throw new Error("no visit");
    try{ await nativeRpc("night_mark_visit", {p_visit:row.id}); }catch(e){}
    if(!s.visits.some(v=>v.id===row.id)) s.visits.unshift({id:row.id, bar:k, start:Date.parse(row.started_at), conf:0, exp:0, venueDone:false, actsDone:[], via:"track"});
    const v = s.visits.find(x=>x.id===row.id);
    tlog("🌙 Checked in automatically at " + plain(bars[k].name));
    await trackBegin(v, k);
    nightLocal(NIGHT_LN_IN, "Checked in at " + plain(bars[k].name), "Track my night checked you in. Stay 15 minutes and your visit is verified.", {night:"bar", k}, Date.now() + 1000);
    render(true);
  }catch(err){ tlog("Automatic check-in didn't work: " + (err && err.message)); }
  nightCiBusy = false;
}

/* --- start, change, stop --- */
async function nightStart(stop){
  const m = s.nm; m.busy = true; m.err = ""; render(true);
  const {data, error} = await sb.rpc("night_start", {p_stop_at:new Date(stop).toISOString()});
  m.busy = false;
  if(error){
    if(/consent_required/.test(error.message)){ try{ localStorage.removeItem("cn-nightok"); }catch(e){} s.nm = {step:"consent", pick:m.pick}; }
    else m.err = /bad_stop_time/.test(error.message) ? "Please choose a stop time between 10 minutes and 18 hours from now." : /too_many/.test(error.message) ? "You’ve started a lot of nights today. Please try again tomorrow." : "Tracking couldn’t start. Please check your connection and try again.";
    render(true); return;
  }
  s.night = {id:data.id, start:Date.parse(data.started_at), stop:Date.parse(data.stop_at), share:data.share || null, friends:data.friends || []}; nightSave(); nightQPut([]);
  nightLast = null; nightCand = null;
  try{ const LN = window.Capacitor.Plugins.LocalNotifications; if(LN) await LN.requestPermissions(); }catch(e){}
  await nightRun(); nightNotify(); nightFriendsLoad();
  s.nm = {step:"live"}; render(true);
}
async function nightChange(stop){
  const m = s.nm, n = s.night; m.busy = true; m.err = ""; render(true);
  const {data, error} = await sb.rpc("night_set_stop", {p_track:n.id, p_stop_at:new Date(stop).toISOString()});
  m.busy = false;
  if(error){ m.err = /bad_stop_time/.test(error.message) ? "Please choose a stop time between 5 minutes and 18 hours from now." : "The stop time couldn’t be changed. Please try again."; render(true); return; }
  n.stop = Date.parse(data.stop_at); nightSave(); nightNotify();
  if(nightWatch!==null){ const f = nightWatchFine; nightWatchFine = null; nightWatchMode(f); } // the notification shows the new time
  m.change = false; toolNote("Stop time changed", "Tracking now stops at " + hm(n.stop) + "."); s.nm = {step:"live"}; render(true);
}
async function nightEnd(why){
  const n = s.night; if(!n) return;
  s.night = null; nightSave(); // first, so nothing else starts on it
  if(nightTimer){ clearInterval(nightTimer); nightTimer = null; }
  if(nightWatch!==null){ try{ await BGL.removeWatcher({id:nightWatch}); }catch(e){} nightWatch = null; nightWatchFine = null; }
  tlog("🌙 Night tracking stopped (" + why + ")");
  if(why!=="server" && why!=="gone"){
    s.night = n; await nightFlush(); s.night = null; // send what's left
    try{ if(why==="stopped" || why==="denied") await nativeRpc("night_stop", {p_track:n.id}); }catch(e){}
  }
  nightQPut([]); nightLast = null; nightCand = null;
  try{ const LN = window.Capacitor.Plugins.LocalNotifications; if(LN) await LN.cancel({notifications:[{id:NIGHT_LN_SOON}]}); }catch(e){}
  if(s.track) trackRun(); // a stay is still being checked: it needs its own watcher now
  if(why==="denied") NOTES.nightDenied = ["Location is off for Cyprus Nights", "Track my night needs location permission, set to “Allow all the time”. Turn it on in your phone’s settings for Cyprus Nights and try again."], s.note = "nightDenied";
  else if(why!=="gone" && !s.leaving) s.nm = {step:"done", id:n.id};
  render(true);
}
async function nightResume(){
  if(!s.night || !CAN_TRACK || !s.acct) return;
  if(Date.now() >= s.night.stop){ nightEnd("stop_time"); return; }
  if(nightWatch===null) nightRun();
}
// Local notifications: 15 minutes before the stop time, and next morning at 11:00 ("See your night")
function nightLocal(id, title, body, extra, at){
  try{ const LN = window.Capacitor.Plugins.LocalNotifications; if(!LN) return;
    LN.schedule({notifications:[{id, title, body, extra, schedule:{at:new Date(at), allowWhileIdle:true}}]}); }catch(e){}
}
async function nightNotify(){
  const n = s.night; if(!n || !IN_APP) return;
  try{ const LN = window.Capacitor.Plugins.LocalNotifications; if(LN) await LN.cancel({notifications:[{id:NIGHT_LN_SOON}, {id:NIGHT_LN_SEE}]}); }catch(e){}
  if(n.stop - 15*60e3 > Date.now()) nightLocal(NIGHT_LN_SOON, "Tracking stops at " + hm(n.stop), "Having a good night? Tap to change the stop time, or let it stop by itself.", {night:"live"}, n.stop - 15*60e3);
  const see = new Date(n.stop); if(see.getHours() >= 11) see.setDate(see.getDate() + 1); see.setHours(11, 0, 0, 0);
  nightLocal(NIGHT_LN_SEE, "See your night", "Your route and the places you went are ready. Tap to see them and leave reviews.", {night:"see", id:n.id}, see.getTime());
}
(function(){
  const LN = IN_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications; if(!LN || !LN.addListener) return;
  LN.addListener("localNotificationActionPerformed", a=>{
    const x = (a && a.notification && a.notification.extra) || {};
    if(x.night==="live" && s.night){ s.nm = {step:"live"}; nightFriendsLoad(); render(true); }
    else if(x.night==="see" && x.id){ s.nadm = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "night"; s.id = x.id; s.nd = null; render(false); }
    else if(x.night==="bar" && x.k && bars[x.k]){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = x.k; s.ptab = null; render(false); }
  });
})();
async function nightFriendsLoad(){
  if(!s.nm || s.nm.friends) return;
  const {data} = await sb.rpc("my_friends");
  if(s.nm){ s.nm.friends = ((data && data.friends) || []).map(f=>f.name); render(true); }
}

app.addEventListener("change", e=>{
  const t = e.target;
  if(t.dataset && "nmPick" in t.dataset && s.nm){ s.nm.pick = t.dataset.nmPick; const i = document.getElementById("nm-time"); if(i) i.value = s.nm.pick; }
  if(t.dataset && "nmTime" in t.dataset && s.nm){ s.nm.pick = t.value; document.querySelectorAll("[data-nm-pick]").forEach(r=>{ r.checked = r.dataset.nmPick===t.value; }); }
});
app.addEventListener("click", async e=>{
  const t = e.target.closest("[data-night]"); if(!t) return;
  const a = t.dataset.night, n = s.night, m = s.nm;
  const pickMs = () => { const v = (document.getElementById("nm-time") || {}).value || (m && m.pick) || nightFirst(); return nightAt(v); };
  if(a==="open"){
    if(!s.acct) s.nm = {step:"guest"};
    else if(!CAN_TRACK) s.nm = {step:"web"};
    else if(n){ s.nm = {step:"live"}; nightFriendsLoad(); }
    else s.nm = {step:(()=>{ try{ return localStorage.getItem("cn-nightok") ? "start" : "consent"; }catch(e){ return "consent"; } })()};
    render(true); return;
  }
  if(a==="close"){ s.nm = null; render(true); return; }
  if(a==="login"){ s.nm = null; goLogin(); return; }
  if(a==="list"){ s.nm = null; s.nadm = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "nights"; s.id = null; s.nl = null; render(false); return; }
  if(a==="night" || a==="see"){ const id = a==="see" ? n && n.id : t.dataset.id; s.nm = null; s.nadm = null; if(!id) { render(true); return; } s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "night"; s.id = id; s.nd = null; render(false); return; }
  if(a==="agree"){ const {error} = await sb.rpc("night_consent"); if(error){ toolNote("That didn’t work", "Please check your connection and try again."); s.nm = null; render(true); return; } try{ localStorage.setItem("cn-nightok", "1"); }catch(e){} s.nm = {step:"start", pick:m && m.pick}; render(true); return; }
  if(a==="start"){ const at = pickMs(); if(!at){ m.err = "Please choose a stop time between 10 minutes and 18 hours from now."; render(true); return; } nightStart(at); return; }
  if(!n) return;
  if(a==="change"){ const at = pickMs(); if(!at){ m.err = "Please choose a stop time between 5 minutes and 18 hours from now."; m.change = true; render(true); return; } nightChange(at); return; }
  if(a==="stop"){ m.busy = true; render(true); nightEnd("stopped"); return; }
  if(a==="linkon" || a==="linkoff"){
    const {data, error} = await sb.rpc("night_share_link", {p_track:n.id, p_on:a==="linkon"});
    if(error){ m.err = "The link couldn’t be changed. Please try again."; render(true); return; }
    n.share = data || null; nightSave(); render(true); return;
  }
  if(a==="copylink"){ try{ await navigator.clipboard.writeText(NIGHT_SHARE_URL(n.share)); toolNote("Link copied", "Paste it into a message to the person you want to share with."); }catch(err){} render(true); return; }
  if(a==="sharelink"){
    const url = NIGHT_SHARE_URL(n.share), text = "Here’s where I am tonight (live until " + hm(n.stop) + "):";
    try{ const SH = IN_APP && window.Capacitor.Plugins.Share; if(SH) await SH.share({title:"Where I am tonight", text, url}); else if(navigator.share) await navigator.share({title:"Where I am tonight", text, url}); else await navigator.clipboard.writeText(url); }catch(err){}
    return;
  }
  if(a==="friends"){
    const names = [...document.querySelectorAll("[data-nm-fr]")].filter(x=>x.checked).map(x=>x.dataset.nmFr);
    const {data, error} = await sb.rpc("night_share_friends", {p_track:n.id, p_names:names});
    if(error){ m.err = "That didn’t save. Please try again."; render(true); return; }
    n.friends = data.friends || []; nightSave(); toolNote("Saved", n.friends.length ? "Shared with " + n.friends.join(", ") + " until tracking stops." : "Not shared with any friends."); render(true);
  }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.nm){ s.nm = null; render(true); } });

/* --- friends sharing their night with me: shown on the map --- */
s.fnights = []; s.fpin = null;
async function loadFriendNights(){
  if(!sb || !s.acct) { s.fnights = []; return; }
  const {data, error} = await sb.rpc("friend_nights");
  const was = JSON.stringify(s.fnights); s.fnights = error ? [] : (data || []);
  if(s.fpin){ const f = s.fnights.find(x=>x.name===s.fpin.name); s.fpin = f && f.lat ? {name:f.name, lat:f.lat, lng:f.lng} : null; }
  if(JSON.stringify(s.fnights)!==was && s.tab==="map" && !s.view) render(true);
}
setInterval(()=>{ if(s.acct && document.visibilityState==="visible") loadFriendNights(); }, 120e3);
const agoTxt = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h " + (m % 60) + " min ago"; };
function friendNightsCard(){
  if(!s.fnights || !s.fnights.length) return "";
  return `<div class="card"><h3>🌙 Friends sharing their night</h3><ul>${s.fnights.map(f=>`<li><b>${esc(f.name)}</b>${f.place ? ` · at ${esc(f.place)}` : ""} <span class="muted">· ${f.at ? "updated " + agoTxt(Date.parse(f.at)) : "no location yet"} · until ${hm(Date.parse(f.stop_at))}${f.battery!=null ? ` · battery ${f.battery}%` : ""}</span>
    ${f.lat ? `<button class="lnk" data-fnight="${esc(f.name)}">Show on the map</button>` : ""}</li>`).join("")}</ul></div>`;
}
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-fnight]"); if(!t) return;
  const f = s.fnights.find(x=>x.name===t.dataset.fnight); if(!f || !f.lat) return;
  s.fpin = {name:f.name, lat:f.lat, lng:f.lng}; s.mv = {cx:wX(f.lng), cy:wY(f.lat), sc:2}; s.tab = "map"; s.view = null; render(false);
});

/* --- route drawn on the main map (night page → "Show on the map") --- */
s.nightRoute = null;
function nightOverlay(ctx, sc){
  const R = s.nightRoute;
  if(R && R.pts.length > 1){
    ctx.beginPath(); R.pts.forEach((p, i)=>{ const X = wX(p[1]), Y = wY(p[0]); if(i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
    ctx.strokeStyle = "rgba(179,136,255,.95)"; ctx.lineWidth = 4/sc; ctx.setLineDash([]); ctx.stroke();
    const a = R.pts[0], b = R.pts[R.pts.length - 1];
    [[a, "#7CE38B"], [b, "#FF6B6B"]].forEach(([p, c])=>{ ctx.beginPath(); ctx.arc(wX(p[1]), wY(p[0]), 7/sc, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 2/sc; ctx.strokeStyle = "#1B1924"; ctx.stroke(); });
  }
  if(s.fpin){ ctx.beginPath(); ctx.arc(wX(s.fpin.lng), wY(s.fpin.lat), 9/sc, 0, 7); ctx.fillStyle = "#B388FF"; ctx.fill(); ctx.lineWidth = 3/sc; ctx.strokeStyle = "#fff"; ctx.stroke(); }
}
function nightMapCtl(){
  if(s.nightRoute) return `<button class="mbtn txt" data-nroute="hide"><span aria-hidden="true">✕</span> Hide route (${esc(s.nightRoute.label)})</button>`;
  if(s.fpin) return `<button class="mbtn txt" data-nroute="hidef"><span aria-hidden="true">✕</span> Hide ${esc(s.fpin.name)}</button>`;
  return "";
}
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-nroute]"); if(!t) return;
  const a = t.dataset.nroute;
  if(a==="hide"){ s.nightRoute = null; render(true); return; }
  if(a==="hidef"){ s.fpin = null; render(true); return; }
  if(a==="show" && s.nd && s.nd.pts && s.nd.pts.length){
    const P = s.nd.pts, xs = P.map(p=>wX(p[1])), ys = P.map(p=>wY(p[0]));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const cv = document.getElementById("mapcv"), W = cv ? cv._w : 360, H = cv ? cv._h : 500;
    const sc = Math.max(0.05, Math.min(3, 0.8 * W / Math.max(200, Math.max(...xs) - Math.min(...xs)), 0.8 * H / Math.max(200, Math.max(...ys) - Math.min(...ys))));
    s.nightRoute = {pts:P, label:new Date(s.nd.start).toLocaleDateString("en-GB", {day:"numeric", month:"short"})};
    s.mv = {cx, cy, sc}; s.tab = "map"; s.view = null; s.stack = []; window.scrollTo(0, 0); render(false);
  }
});

/* --- pages: my tracked nights, one night --- */
// Unpacks the server's packed route ({o:[lat*1e5, lng*1e5, t], d:[[dlat, dlng, dt]...]}) or raw points into [lat, lng, t(s)]
function nightPts(d){
  if(d.points) return d.points.map(p=>[+p[0], +p[1], +p[2]]);
  const r = d.route; if(!r || !r.o) return [];
  let la = r.o[0], lo = r.o[1], t = r.o[2]; const out = [[la/1e5, lo/1e5, t]];
  for(const x of r.d || []){ la += x[0]; lo += x[1]; t += x[2]; out.push([la/1e5, lo/1e5, t]); }
  return out;
}
s.nl = null; s.nd = null; s.ndel = null; s.nadm = null;
async function loadNights(){
  const adm = s.nadm;
  const {data, error} = adm ? await sb.rpc("admin_nights", {p_username:adm}) : await sb.rpc("my_nights");
  if(error) return false;
  if(s.nadm===adm) s.nl = {rows:data || [], adm};
}
async function loadNight(id){
  const {data, error} = s.nadm ? await sb.rpc("admin_night", {p_track:id}) : await sb.rpc("night_detail", {p_track:id});
  if(error && netErr(error)) return false;
  if(error){ s.nd = {err:true, id}; return; }
  s.nd = {id, start:Date.parse(data.started_at), stop:Date.parse(data.stop_at), ended:data.ended_at ? Date.parse(data.ended_at) : 0, why:data.end_reason, stops:data.stops || [], pts:nightPts(data), n:data.n};
}
const NIGHT_WHY = {stopped:"when you stopped it", stop_time:"at the stop time you chose", quiet:"because your phone stopped sending its location", server:"at the stop time", denied:"because location permission was turned off"};
function nightsView(){
  if(!s.acct) return `<button class="back" data-back>← Back</button><div class="card"><p>Sign in to see your tracked nights.</p><button data-acct="open">Sign in</button></div>`;
  if(!s.nl) return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">🌙 ${s.nadm ? esc(s.nadm) + "’s tracked nights" : "Your tracked nights"}</h1>${late("nights:" + (s.nadm || ""), loadNights, s.nadm ? "the tracked nights" : "your nights")}`;
  const L = s.nl;
  const rows = !L.rows.length ? `<p class="muted">${s.nadm ? "No tracked nights." : "No tracked nights yet. In the phone app, tap “🌙 Track my night” on the map when you go out."}</p>`
    : `<ul class="list">${L.rows.map(r=>{ const st = Date.parse(r.started_at), en = r.ended_at ? Date.parse(r.ended_at) : 0;
      return `<li><button class="card" data-nopen="${esc(r.id)}" style="text-align:left;width:100%"><b>${dayLong(st)}</b><span class="muted">${hm(st)} – ${en ? hm(en) : "now (still tracking)"}${r.places!=null ? ` · ${r.places} place${r.places===1 ? "" : "s"}` : ""}</span></button></li>`; }).join("")}</ul>`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">🌙 ${s.nadm ? esc(s.nadm) + "’s tracked nights" : "Your tracked nights"}</h1>
    ${s.nadm ? `<p class="muted" role="note">Admin view. Every look is recorded in the admin log with your name. Only open a member’s nights to fix a problem, answer their request, or for anonymous stats.</p>` : `<p class="muted">Only you can see these. They’re kept until you delete them.</p>`}
    ${rows}
    ${!s.nadm && L.rows && L.rows.length ? nightDelAllHtml() : ""}`;
}
function nightDelAllHtml(){
  if(s.ndel==="all") return `<div class="card" role="alert"><h3>Delete all your tracked nights?</h3><p><b>This can’t be undone.</b> Once you confirm, every tracked night’s route is gone for good and we can’t get it back. Your check-ins, stays and reviews stay as they are.</p>
    <div class="chips"><button class="cta" data-ndel="all-yes">Yes, delete them all</button><button data-ndel="no">Keep them</button></div></div>`;
  return `<button data-ndel="all">🗑 Delete all my tracked nights</button>`;
}
function nightSvg(d){
  const P = d.pts; if(P.length < 2) return `<p class="muted">${d.ended ? "No route was recorded for this night." : "No route yet: it appears as you move."}</p>`;
  const xs = P.map(p=>wX(p[1])), ys = P.map(p=>wY(p[0]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = Math.max(x1 - x0, 50), h = Math.max(y1 - y0, 50);
  const W = 320, H = Math.round(Math.min(260, Math.max(140, W * h / w))), k = Math.min((W - 24) / w, (H - 24) / h);
  const X = x => (12 + (x - x0) * k + ((W - 24) - w * k) / 2).toFixed(1), Y = y => (12 + (y - y0) * k + ((H - 24) - h * k) / 2).toFixed(1);
  const stops = d.stops.filter(st=>BPOS[st.venue]).map((st, i)=>`<circle cx="${X(wX(BPOS[st.venue][0]))}" cy="${Y(wY(BPOS[st.venue][1]))}" r="7" fill="#F2A541" stroke="#1B1924" stroke-width="2"/><text x="${X(wX(BPOS[st.venue][0]))}" y="${(+Y(wY(BPOS[st.venue][1])) + 4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="#1B1924">${i + 1}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Your route: a line from where you started (green) to where tracking stopped (red), with the places you went numbered" style="width:100%;max-width:520px;background:#221F2E;border-radius:12px">
    <polyline points="${P.map(p=>X(wX(p[1])) + "," + Y(wY(p[0]))).join(" ")}" fill="none" stroke="#B388FF" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(xs[0])}" cy="${Y(ys[0])}" r="6" fill="#7CE38B"/><circle cx="${X(xs[xs.length - 1])}" cy="${Y(ys[ys.length - 1])}" r="6" fill="#FF6B6B"/>${stops}</svg>
    <p class="muted" style="margin:4px 0">Green: where you started. Red: where tracking ended. Numbers: the places below.</p>
    <button data-nroute="show">🗺 Show the route on the street map</button>`;
}
function nightView(id){
  if(!s.acct) return nightsView();
  if(!s.nd || s.nd.id!==id) return `<button class="back" data-back>← Back</button>${late("night:" + id, ()=>loadNight(id), "this night")}`;
  const d = s.nd;
  if(d.err) return `<button class="back" data-back>← Back</button><div class="card"><p>This night couldn’t be found. It may have been deleted.</p></div>`;
  const live = !d.ended && s.night && s.night.id===d.id;
  const stops = d.stops.length ? `<ol class="list" style="padding-left:0;list-style:none">${d.stops.map((st, i)=>{
      const a = Date.parse(st.start), l = st.left ? Date.parse(st.left) : 0, canRev = st.verified && !st.reviewed && st.expires && Date.parse(st.expires) > Date.now();
      const label = st.verified ? "✅ Verified visit" : st.auto ? "🌙 Auto checked in" : "Checked in";
      return `<li class="card" style="gap:4px"><b>${i + 1}. ${bars[st.venue] ? `<button class="lnk" data-bar="${esc(st.venue)}">${esc(st.name)}</button>` : esc(st.name)}</b>
        <span class="muted">${hm(a)}${l ? " – " + hm(l) + " (" + durTxt((l - a) / 60e3) + ")" : live ? " – now" : ""} · ${label}${!st.verified ? " (not verified, so no points)" : ""}</span>
        ${canRev && !s.nadm ? `<button data-bar="${esc(st.venue)}">⭐ Review this visit</button>` : st.reviewed ? `<span class="muted">You reviewed this visit.</span>` : ""}</li>`; }).join("")}</ol>`
    : `<p class="muted">No check-ins during this night.</p>`;
  const del = s.nadm ? "" : s.ndel===d.id ? `<div class="card" role="alert"><h3>Delete this night?</h3><p><b>This can’t be undone.</b> Once you confirm, this night’s route is gone for good and we can’t get it back. Your check-ins, stays and reviews stay as they are.</p>
      <div class="chips"><button class="cta" data-ndel="yes" data-id="${esc(d.id)}">Yes, delete this night</button><button data-ndel="no">Keep it</button></div></div>`
    : `<button data-ndel="one" data-id="${esc(d.id)}"${live ? " disabled" : ""}>🗑 Delete this night</button>${live ? `<p class="muted">Stop tracking first to delete this night.</p>` : ""}`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">🌙 ${s.nadm ? esc(s.nadm) + "’s night" : "Your night"}: ${dayLong(d.start)}</h1>
    ${s.nadm ? `<p class="muted" role="note">Admin view. This look has been recorded in the admin log.</p>` : ""}
    <p>${hm(d.start)} – ${d.ended ? hm(d.ended) + (NIGHT_WHY[d.why] ? ". Tracking ended " + NIGHT_WHY[d.why] : "") : live ? "now. Still tracking until " + hm(s.night.stop) : "now"}.</p>
    <div class="card"><h3>Route</h3>${nightSvg(d)}</div>
    <div class="card"><h3>Where you went</h3>${stops}</div>
    ${del}`;
}
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-nopen]");
  if(o){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "night"; s.id = o.dataset.nopen; s.nd = null; s.ndel = null; render(false); return; }
  const t = e.target.closest("[data-ndel]"); if(!t) return;
  const a = t.dataset.ndel;
  if(a==="no"){ s.ndel = null; render(true); return; }
  if(a==="all" || a==="one"){ s.ndel = a==="all" ? "all" : t.dataset.id; render(true); return; }
  if(a==="yes"){
    const {error} = await sb.rpc("night_delete", {p_track:t.dataset.id}); s.ndel = null;
    if(error){ toolNote("Not deleted", "That night couldn’t be deleted. Please try again."); render(true); return; }
    if(s.nightRoute) s.nightRoute = null;
    s.nd = null; s.nl = null; toolNote("Night deleted", "That night’s route is gone for good."); s.view = "nights"; s.id = null; render(false); return;
  }
  if(a==="all-yes"){
    const {data, error} = await sb.rpc("night_delete_all"); s.ndel = null;
    if(error){ toolNote("Not deleted", "Your nights couldn’t be deleted. Please try again."); render(true); return; }
    s.nightRoute = null; s.nl = null; s.nd = null; toolNote("All nights deleted", (data || 0) + " tracked night" + (data===1 ? "" : "s") + " deleted for good."); render(true);
  }
});
// Account page card
function nightsCard(){
  if(!s.acct) return "";
  return `<div class="card"><h3>🌙 Tracked nights</h3><p class="muted">${CAN_TRACK ? "Tap “🌙 Track my night” on the map when you go out." : "Track your night with the phone app; see the nights here afterwards, on any device."} Only you can see them, and you can delete them at any time.</p>
    <button data-night="list">See my tracked nights</button></div>`;
}
// Admin member page: open a member's nights (logged)
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-nadm]"); if(!t) return;
  s.nadm = t.dataset.nadm; s.nl = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "nights"; s.id = null; render(false);
});
