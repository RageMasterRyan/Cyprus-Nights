/* ===== Sign-in (Supabase Auth, Google) ===== */
// The database's address and publishable key are in src/early.js. That key is meant to be public: what it can read or change is
// limited by row-level security in the database.
// No lookup waits for ever: on a weak signal a phone can hang on to one for minutes, and the page would stay at "Loading…".
// The database has 20 seconds to start answering and 90 to finish (the big lists are slow on 2G). Pictures, videos and the
// web lookups run by our server functions can take longer, so those are left alone.
function sbFetch(url, opt){
  if(!window.AbortController || /\/(storage|functions)\/v1\//.test(String(url && url.url || url))) return fetch(url, opt);
  const c = new AbortController(), stop = ()=>c.abort(), sig = opt && opt.signal;
  let t = setTimeout(stop, 20000);
  if(sig){ if(sig.aborted) stop(); else sig.addEventListener("abort", stop); }
  return fetch(url, Object.assign({}, opt, {signal:c.signal})).then(r=>{ clearTimeout(t); t = setTimeout(stop, 90000); return r; }, err=>{ clearTimeout(t); throw err; });
}
const sb = window.supabase ? window.supabase.createClient(SB_URL, SB_KEY, {global:{fetch:sbFetch}}) : null;
const pubName = a => a ? (a.username || "") : ""; // the public display name (migration 039); real names stay private
function acctFrom(u){
  if(!u) return null;
  // Only the display name (username) is ever shown. We don't read a name or email from Google, Facebook or X.
  return {id:u.id, provider:(u.app_metadata || {}).provider || "google", name:"", sub:"", owner:{}, aown:{}, town:{}};
}
/* ----- reviews and claims, saved in Supabase ----- */
// A review's scores: only the six the app knows, and only as numbers. They're printed on the page, so nothing else may get through
// (the database refuses anything else too, migration 218).
const aspNums = a => { const o = {}; if(a && typeof a==="object") for(const [k] of ASP){ const v = +a[k]; if(v >= 1 && v <= 5) o[k] = Math.round(v*10)/10; } return Object.keys(o).length ? o : null; };
const revFromRow = x => { const mm = x.visit_minute==null ? 1200 : x.visit_minute, h = Math.floor(mm/60), m = mm%60;
  return {id:x.id, kind:x.kind, key:x.target_id, bar:x.venue_id, date:x.visit_date || String(x.created_at || "").slice(0,10), h, m, dur:x.visit_minutes || 60, auto:x.visit_auto===true, slot:slotOf(h),
    rating:+x.rating, aspects:aspNums(x.aspects), text:x.body || "", user:x.shown_as==="name" && x.author_name ? x.author_name : "A Cyprus Nights member", ts:Date.parse(x.created_at) || 0, edited:!!x.edited_at, rater:x.rater || null}; };
async function loadReviews(){
  if(!sb) return;
  // Every review, a thousand at a time (the database never sends more in one go; until 22 Dec 2026 anything older than the newest
  // 1,000 stopped counting). Oldest first, so one posted meanwhile can't shift the pages. Past 10,000 or so, add the ratings up in
  // the database instead of on the phone.
  const {data, error} = await allRows(()=>sb.from("reviews").select("*").order("created_at").order("id"));
  if(error){ console.error("reviews failed", error); return; }
  reviews.length = 0;
  data.reverse().forEach(x=>{ if(x.venue_id && !bars[x.venue_id]) return; if(x.kind==="act" && !acts.some(a=>a.id===x.target_id)) return; reviews.push(revFromRow(x)); });
  _ri.n = -1; await Promise.all([markMine(), loadReplies(), loadReviewBadges(), loadRevPhotos(), loadRevVideos()]); render(true);
}
// Marks which reviews are yours, so the app can stop you reviewing or claiming a profile you have reviewed. Only you can see this.
async function markMine(){
  const me = s.acct ? s.acct.id : null;
  if(!sb || !me){ reviews.forEach(r=>{ delete r.uid; }); return; }
  const {data} = await sb.rpc("my_reviews"); const ids = new Set((data || []).map(x=>x.id));
  reviews.forEach(r=>{ if(ids.has(r.id)) r.uid = me; else delete r.uid; });
}
async function loadClaims(){
  if(!sb || !s.acct) return;
  const a = s.acct, {data, error} = await sb.from("claims").select("kind,target_id,status");
  if(error || s.acct!==a){ if(error) console.error("claims failed", error); return; }
  for(const k in a.owner) delete a.owner[k]; for(const k in a.aown) delete a.aown[k]; for(const k in a.town) delete a.town[k];
  (data || []).forEach(c=>{ if(c.status==="rejected") return; (c.kind==="venue" ? a.owner : c.kind==="taxi" ? a.town : a.aown)[c.target_id] = c.status; });
}
// How a claimant can show they own the business (123)
const CLAIM_HOW = {in_person:["🤝", "Meet in person or show you at the business"], phone:["📞", "Call the phone number the business publishes (website, Google, signage)"], email:["✉️", "Email from the address on the business’s own website"], social:["📱", "A message from the business’s official Facebook or Instagram page"], other:["💬", "Something else (explain below)"]};
// Admin: make a code for a claimant, verify instantly with a delay + slide, copy the code
app.addEventListener("click", async e=>{
  const m = e.target.closest("[data-clmake]"), cp = e.target.closest("[data-clcopy]"); if(!(m || cp) || !isAdm()) return;
  if(cp){ try{ await navigator.clipboard.writeText(cp.dataset.clcopy); cp.textContent = "Copied ✓"; }catch(_){ cp.textContent = "Copy didn’t work: select it by hand"; } return; }
  const a = s.adm, c = a.claims && a.claims.find(x=>x.id===m.dataset.clmake); if(!c) return;
  a.busy = c.id; render(true);
  const {data, error} = await sb.rpc("admin_owner_code", {p_kind:c.kind, p_target:c.target_id, p_note:"Claim by " + c.claimant_name, p_replace:!!c.already_owned});
  a.busy = null;
  if(error){ a.msg = {text:"The code couldn’t be made. Please try again."}; render(true); return; }
  a.ccode = {id:c.id, code:data}; a.msg = {text:`Code made for ${esc(c.claimant_name)}. It also shows under Owner codes.`}; render(true);
});
app.addEventListener("input", e=>{ const r = e.target.closest && e.target.closest("[data-clslide]"); if(!r || +r.value < 98) return;
  r.disabled = true; const y = document.querySelector(`[data-adm="claim-approve-yes"][data-id="${r.dataset.clslide}"]`); if(y) y.click(); });
/* ===== Owner verification codes (member side): "I have a verification code" on a business page ===== */
const OCUSE = {bad_code:"That code isn’t right. Check it and try again; capitals, spaces and dashes don’t matter.", wrong_business:"That code is for a different business. Open the business it was made for and enter it there.",
  already_used:"That code has already been used. Ask us for a new one through ⚑ Report a problem.", expired:"That code has run out. Ask us for a new one through ⚑ Report a problem.",
  too_many_tries:"Too many tries. Please wait an hour and try again.", already:"You’re already the verified owner.",
  delete_reviews_first:"You’ve reviewed this business yourself. Owners can’t review their own business, so tap Claim first to remove your reviews, then enter the code.",
  beta_code_required:"You need a beta invite code first. Open your account page to enter it."};
app.addEventListener("toggle", e=>{ const d = e.target; if(d && d.matches && d.matches("details.ocu")) s.ocuOpen = d.open ? d.dataset.ocuKey : null; }, true);
app.addEventListener("input", e=>{ const f = e.target.closest("[data-ocu-in]"); if(!f) return; const id = f.id.slice(4), key = f.dataset.ocuIn + ":" + id;
  if(!s.ocu || s.ocu.key!==key) s.ocu = {key, code:"", err:null}; s.ocu.code = f.value; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-ocu]"); if(!b || !sb || !s.acct) return;
  const key = b.dataset.ocu, i = key.indexOf(":"), kind = key.slice(0, i), id = key.slice(i+1);
  const inp = document.getElementById("ocu-" + id), code = inp ? inp.value : "";
  s.ocu = {key, code, err:null, busy:true}; render(true);
  const {data, error} = await sb.rpc("use_owner_code", {p_kind:kind, p_target:id, p_code:code});
  const r = error ? (error.message || "").trim() : data;
  if(r!=="verified"){ s.ocu = {key, code, err:OCUSE[r] || "That didn’t work. Please check your connection and try again."}; render(true); return; }
  s.ocu = null;
  (kind==="venue" ? s.owner : kind==="taxi" ? s.town : s.aown)[id] = "verified";
  if(kind==="venue" && bars[id]) bars[id].claimedBy = s.acct.id; else if(kind==="taxi" && taxis[id]) taxis[id].claimedBy = s.acct.id; else ACT_CLAIMED[id] = s.acct.id;
  s.note = "ownCodeOk"; render(true); loadClaims();
});
/* ===== Claim pop-up: enter a code, or apply for one and say how we can check it's you ===== */
const CLAIM_APPLY_ERR = {too_many_claims:"You’ve asked to claim a lot of businesses. Please wait until we’ve checked them, or try again tomorrow.", declined_often:"We’ve turned this claim down a few times, so it can’t be sent again for 30 days. If something has changed, tell us through ⚑ Report a problem.", already_owner:"You’re already the verified owner.", need_how:"Please tick at least one way we can check it’s you.", need_note:"Please explain in the box how else we can check it’s you.", claimed_by_other:"Someone else is already the verified owner. If that’s wrong, tell us through ⚑ Report a problem.", beta_code_required:"You need a beta invite code first. Open your account page to enter it."};
function claimTargetName(kind, key){ return kind==="venue" ? (bars[key] ? bars[key].name : "this business") : kind==="taxi" ? (taxis[key] ? taxis[key].name : "this taxi firm") : ((acts.find(x=>x.id===key) || {}).name || "this act"); }
function claimFormHtml(){
  const c = s.claimF; if(!c || !s.acct) return "";
  const nm = esc(claimTargetName(c.kind, c.key)), what = c.kind==="act" ? "act" : c.kind==="taxi" ? "taxi firm" : "business";
  const st = (c.kind==="venue" ? s.owner : c.kind==="taxi" ? s.town : s.aown)[c.key], pending = st==="pending";
  const nrev = ownRevCount(c.kind, c.key);
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="clf-h"><div class="card">
    <h3 id="clf-h">Claim ${nm}</h3>
    <p class="muted">Only the real owner can run this ${what} on Cyprus Nights, so we check it’s you first.</p>
    <h4>1. Have a verification code?</h4>
    <p class="muted">If Cyprus Nights gave you a code for this ${what}, enter it to be verified straight away.</p>
    <label for="clf-code">Verification code</label><input id="clf-code" data-clf-in="code" value="${esc(c.code)}" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="OWNER-XXXXXX">
    ${c.codeErr ? `<p class="un-bad" role="alert">${esc(c.codeErr)}</p>` : ""}
    <button class="cta" data-clf="code" style="margin-top:8px"${c.busy ? " disabled" : ""}>${c.busy==="code" ? "Checking…" : "Verify me"}</button>
    ${pending ? `<p class="muted" style="margin-top:14px">Your request for a code is saved and waiting for us. We’ll be in touch.</p>` : `
    <h4 style="margin-top:18px">2. Need a code? Tell us how we can check it’s you</h4>
    <p class="muted">Tick every way that works for you. We’ll get in touch and give you a code once we’re sure.</p>
    <fieldset class="clf-how"><legend class="sr-only">Ways we can check it’s you</legend>
    ${Object.entries(CLAIM_HOW).map(([k,[ic,lbl]])=>`<label class="chk"><input type="checkbox" data-clf-how="${k}"${c.how.includes(k) ? " checked" : ""}> ${ic} ${esc(lbl)}</label>`).join("")}</fieldset>
    <label for="clf-note">Anything else we should know${c.how.includes("other") ? " (needed)" : " (optional)"}</label>
    <textarea id="clf-note" data-clf-in="note" rows="3" maxlength="600" placeholder="For example: I’m the manager, ask for me at the bar on Friday nights.">${esc(c.note)}</textarea>
    ${nrev ? `<label class="chk" style="margin-top:8px"><input type="checkbox" data-clf-purge${c.purge ? " checked" : ""}> Remove my ${nrev} review${nrev===1?"":"s"} of ${nm}. Owners can’t review their own ${what}, so this is needed to claim it.</label>` : ""}
    ${c.err ? `<p class="un-bad" role="alert">${esc(c.err)}</p>` : ""}
    <button class="cta" data-clf="apply" style="margin-top:8px"${c.busy ? " disabled" : ""}>${c.busy==="apply" ? "Sending…" : "Send my request"}</button>`}
    <button data-clf="close" style="margin-top:12px">Not now</button></div></div>`;
}
app.addEventListener("click", e=>{
  const b = e.target.closest('[data-own="claim"],[data-aown="claim"],[data-town="claim"]'); if(!b) return;
  const kind = b.dataset.own ? "venue" : b.dataset.aown ? "act" : "taxi";
  if(kind==="venue" && s.view!=="bar" || kind==="act" && s.view!=="act" || kind==="taxi" && s.view!=="taxi") return;
  e.stopImmediatePropagation(); e.preventDefault();
  if(!s.acct){ goLogin(); return; }
  if(claimedByOther(kind==="venue" ? "b" : kind==="act" ? "a" : "t", s.id)){ s.note = "claimedOther"; render(true); return; }
  s.claimF = {kind, key:s.id, how:[], note:"", code:"", purge:false, err:null, codeErr:null, busy:null}; render(true);
}, true);
app.addEventListener("input", e=>{ const c = s.claimF; if(!c) return; const f = e.target.closest("[data-clf-in]"); if(f) c[f.dataset.clfIn] = f.value; });
app.addEventListener("change", e=>{ const c = s.claimF; if(!c) return;
  const h = e.target.closest("[data-clf-how]"); if(h){ const k = h.dataset.clfHow; c.how = h.checked ? [...new Set([...c.how, k])] : c.how.filter(x=>x!==k); render(true); return; }
  if(e.target.closest("[data-clf-purge]")) c.purge = e.target.checked; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-clf]"); if(!b) return; const c = s.claimF; if(!c) return; const v = b.dataset.clf;
  if(v==="close"){ s.claimF = null; render(true); return; }
  if(!sb || !s.acct) return;
  if(v==="code"){
    c.busy = "code"; c.codeErr = null; render(true);
    const {data, error} = await sb.rpc("use_owner_code", {p_kind:c.kind, p_target:c.key, p_code:c.code});
    const r = error ? (error.message || "").trim() : data; c.busy = null;
    if(r!=="verified"){ c.codeErr = OCUSE[r] || "That didn’t work. Please check your connection and try again."; render(true); return; }
    (c.kind==="venue" ? s.owner : c.kind==="taxi" ? s.town : s.aown)[c.key] = "verified";
    if(c.kind==="venue" && bars[c.key]) bars[c.key].claimedBy = s.acct.id; else if(c.kind==="taxi" && taxis[c.key]) taxis[c.key].claimedBy = s.acct.id; else ACT_CLAIMED[c.key] = s.acct.id;
    s.claimF = null; s.note = "ownCodeOk"; render(true); loadClaims(); return;
  }
  if(v==="apply"){
    const nrev = ownRevCount(c.kind, c.key);
    if(!c.how.length && !c.note.trim()){ c.err = CLAIM_APPLY_ERR.need_how; render(true); return; }
    if(c.how.includes("other") && !c.note.trim()){ c.err = CLAIM_APPLY_ERR.need_note; render(true); return; }
    if(nrev && !c.purge){ c.err = "Please tick the box to remove your reviews first. Owners can’t review their own business."; render(true); return; }
    c.busy = "apply"; c.err = null; render(true);
    if(nrev){ const {error} = await sb.rpc("delete_my_reviews_for", {p_kind:c.kind, p_target:c.key}); if(error){ c.busy = null; c.err = "We couldn’t remove your reviews just now. Please try again."; render(true); return; } purgeOwnReviews(c.kind, c.key); }
    const {error} = await sb.rpc("apply_claim", {p_kind:c.kind, p_target:c.key, p_how:c.how, p_note:c.note});
    c.busy = null;
    if(error){ const m = (error.message || "").trim(); c.err = CLAIM_APPLY_ERR[m] || "That didn’t send. Please check your connection and try again."; if(nrev) await loadReviews(); render(true); return; }
    (c.kind==="venue" ? s.owner : c.kind==="taxi" ? s.town : s.aown)[c.key] = "pending";
    s.claimF = null; s.note = "claimSent"; render(true);
  }
});
const REVERR = {show_not_covered:"This stay doesn’t cover the show, so you can’t review it. It counts if you checked in by hand while the show was on, or the app checked you automatically while it was on.", beta_code_required:"Please enter your beta invite code first.", username_required:"Please choose a display name first (on your account page). Reviews always show your display name.", sign_in_required:"Please sign in again to leave a review.", own_profile:"You can’t review a profile you own or have claimed.", already_reviewed:"You’ve already left this review for this visit.", not_verified:"This visit hasn’t been verified, so it can’t be reviewed.", visit_expired:"Verified visits can only be reviewed for 7 days, and this one has expired.", act_not_on:"This act wasn’t on here on the night of your visit, so it can’t be reviewed.", bad_visit_date:"This visit was too long ago to review.", unknown_venue:"This venue isn’t in our database yet, so it can’t be reviewed.", unknown_act:"This act isn’t in our database yet, so it can’t be reviewed."};

/* ===== Notifications as pop-ups, with a celebration for good news ===== */
// Each unread notification pops up once on this phone; several that are waiting share one pop-up (s.vpop.group), with Close all and a
// way to the list, so nobody has to close them one after another. Good news gets sound, a buzz and confetti:
// hearts if it's about a favourite, crowns if you're a Regular there. Achievements already have their own pop-up.
const VPOP_GOOD = {gift:"big", plan_bonus:"big", new_deal:"deal", regular_perk:"deal", regular_thanks:"deal", bar_of_month:"big", biz_achievement:"big", claim_verified:"big", streak:"good", mission:"good", challenge:"good",
  new_follower:"good", member_follow:"good", plan_invite:"good", plan_joined:"good", new_show:"good", show_update:"good", show_reminder:"good", review_reply:"good", report_card:"good", taxi_recommended:"good", weekly_recap:"good", booking_reply:"good", act_added_own:"good"};
const VPOP_ICON = {gift:"🎁", plan_bonus:"🤝", new_deal:"🎉", regular_perk:"👑", regular_thanks:"👑", bar_of_month:"🏆", biz_achievement:"🏅", claim_verified:"✅", streak:"🔥", streak_frozen:"🧊", mission:"🎯", challenge:"🎯",
  new_follower:"💛", member_follow:"🤝", plan_invite:"🗓", plan_joined:"🗓", plan_updated:"🗓", plan_deleted:"🗓", new_show:"🎶", show_update:"🎶", show_reminder:"⏰", review_reply:"💬", report_card:"📊", taxi_recommended:"🚕",
  admin_message:"📣", going_cancelled:"😕", show_cancelled:"😕", deal_ended:"⌛", venue_closed:"🚪", claim_declined:"🏷", booking_request:"📩", booking_reply:"📩", new_report:"⚑", health:"🩺", safety_flag:"🛡"};
s.vpop = null; s.myRegs = new Set();
async function loadMyRegs(){ if(!sb || !s.acct){ s.myRegs = new Set(); return; } const {data, error} = await sb.rpc("my_regular_bars"); if(!error) s.myRegs = new Set(data || []); }
const vpopSeenKey = () => "cn-vpop-" + (s.acct ? s.acct.id : "");
function vpopSeen(){ try{ return new Set(JSON.parse(localStorage.getItem(vpopSeenKey()) || "[]")); }catch(err){ return new Set(); } }
function vpopMark(...ids){ const seen = vpopSeen(); ids.forEach(id=>{ seen.delete(id); seen.add(id); }); localStorage.setItem(vpopSeenKey(), JSON.stringify([...seen].slice(-300))); }
// Waiting to pop up, newest first
function vpopWaiting(){
  if(!s.acct || !s.vnotes.length) return []; const seen = vpopSeen();
  return s.vnotes.filter(n=>!seen.has(n.id) && n.kind!=="achievement" && Date.now() - Date.parse(n.created_at) < 14*864e5);
}
function vpopGroupHtml(){
  const first = n => /^(admin_message|show_cancelled|going_cancelled|venue_closed)$/.test(n.kind) ? 0 : 1; // what shouldn't be missed comes first
  const list = s.vnotes.filter(n=>s.vpop.group.includes(n.id)).sort((a, b)=>first(a) - first(b)), more = list.length - 5; if(!list.length) return "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="vpop-h"><div class="card ach-pop${list.some(n=>VPOP_GOOD[n.kind]) ? " vpop-good" : ""}">
    <h3 id="vpop-h">🔔 ${nTxt(list.length, "new notification", "new notifications")}</h3>
    <ul class="vpop-list">${list.slice(0, 5).map(n=>`<li>${/^\p{Extended_Pictographic}/u.test(n.body) ? "" : `<span aria-hidden="true">${VPOP_ICON[n.kind] || "🔔"}</span>`}<span>${n.kind==="admin_message" ? "<b>From the Cyprus Nights team:</b> " : ""}${esc(n.body)}</span></li>`).join("")}</ul>
    ${more > 0 ? `<p class="muted">and ${more} more</p>` : ""}
    <div class="chips"><button class="cta" data-vpop="list">See them all</button><button data-vpop="later">Close all</button></div>
    <p class="muted" style="margin-top:10px">They stay in your notifications until you’ve dealt with them.</p></div></div>`;
}
// The whole list, opened on the account page
function openNotes(){
  vpopMark(...vpopWaiting().map(n=>n.id)); s.vpop = null; s.achNew = null;
  if(s.view!=="acct") s.stack.push({tab:s.tab, view:s.view, id:s.id});
  s.view = "acct"; s.fold["acct:notes"] = true; render(false);
  const d = document.querySelector('details[data-fold="acct:notes"]'); if(d){ d.open = true; d.scrollIntoView({block:"start"}); const f = d.querySelector("summary"); if(f) f.focus(); }
}
function vpopHtml(){
  const n = s.vpop; if(!n) return ""; if(n.group) return vpopGroupHtml();
  const good = VPOP_GOOD[n.kind], fav = n.venue_id && s.favs.has("venue:" + n.venue_id) || n.act_id && s.favs.has("act:" + n.act_id), reg = n.venue_id && s.myRegs.has(n.venue_id);
  const tag = good && (fav || reg) ? `<p class="muted">${fav ? "💛 One of your favourites" : ""}${fav && reg ? " · " : ""}${reg ? "👑 You’re a Regular here" : ""}</p>` : "";
  const more = s.vnotes.length - 1;
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="vpop-h"><div class="card ach-pop${good ? " vpop-good" : ""}">
    <h3 id="vpop-h">${VPOP_ICON[n.kind] || "🔔"} ${n.kind==="admin_message" ? "From the Cyprus Nights team" : good ? "Good news!" : "Notification"}</h3>${tag}
    <p>${esc(n.body)}</p><div class="chips">${vnoteBtns(n)}<button data-vpop="later">Later</button></div>
    ${more > 0 ? `<p class="muted" style="margin-top:10px">You have ${more} more notification${more===1?"":"s"} on the map page.</p>` : ""}</div></div>`;
}
function vpopCelebrate(n){
  const good = VPOP_GOOD[n.kind]; if(!good){ fxBuzz("coin"); return; }
  const fav = n.venue_id && s.favs.has("venue:" + n.venue_id) || n.act_id && s.favs.has("act:" + n.act_id), reg = n.venue_id && s.myRegs.has(n.venue_id);
  const icons = [...(fav ? ["💛","❤️","💖"] : []), ...(reg ? ["👑"] : []), ...(n.kind==="new_deal" ? ["🎉","🍹"] : n.kind==="bar_of_month" ? ["🏆"] : [])];
  fx("achievement", {theme:reg ? "legend" : fav ? "stay" : "gold", icons:icons.length ? icons : [VPOP_ICON[n.kind] || "🎉"], big:good==="big" || (fav && reg)});
}
function vpopWatch(){
  if(s.vpop || !s.acct || s.welcome || document.querySelector(".modal")) return;
  const w = vpopWaiting(); if(!w.length) return;
  s.vpop = w.length===1 ? w[0] : {id:"group", kind:"group", group:w.map(n=>n.id)}; vpopMark(...w.map(n=>n.id)); render(true);
  setTimeout(()=>vpopCelebrate(w.find(n=>VPOP_GOOD[n.kind]==="big") || w.find(n=>VPOP_GOOD[n.kind]) || w[0]), 120); // one celebration for all of them
}
const vpopRender0 = render;
render = function(keep){ vpopRender0(keep); try{ vpopWatch(); }catch(err){} };
app.addEventListener("click", e=>{ const b = e.target.closest('[data-vpop="later"]'); if(!b) return; s.vpop = null; render(true); });
app.addEventListener("click", e=>{ if(e.target.closest('[data-vpop="list"]')) openNotes(); });
const PROVNAME = {google:"Google", facebook:"Facebook", twitter:"X"};
Object.assign(s, {acct:null});
const ownsBar = k => !!s.acct && !!s.owner[k];
const ownsAct = id => !!s.acct && !!s.aown[id];
const ownRevCount = (kind, key) => s.acct ? reviews.filter(x=>x.uid===s.acct.id && x.kind===kind && x.key===key).length : 0;
function purgeOwnReviews(kind, key){
  let n = 0;
  for(let i=reviews.length-1;i>=0;i--){ const x = reviews[i]; if(x.uid && s.acct && x.uid===s.acct.id && x.kind===kind && x.key===key){ reviews.splice(i,1); n++; } }
  _ri.n = -1;
  if(n){
    s.notes.push({id:"n"+Date.now().toString(36)+kind, to:"acct:"+s.acct.id, text:`${n} of your reviews of ${esc(kind==="venue" ? bars[key].name : acts.find(x=>x.id===key).name)} were removed because you claimed that profile. Biased reviews aren’t accepted, and you can’t review a profile you own.`});
  }
  return n;
}
const isBarClaimed = k => !!(bars[k] && bars[k].claimedBy);
const isActClaimed = id => !!ACT_CLAIMED[id];
const claimedByOther = (kind, id) => { const by = kind==="b" ? bars[id] && bars[id].claimedBy : kind==="t" ? taxis[id] && taxis[id].claimedBy : ACT_CLAIMED[id]; return !!by && (!s.acct || by!==s.acct.id); };
function setAcct(a){ if(!a || !s.acct || a.id !== s.acct.id){ s.beta = null; s.bc = null; s.ids = null; s.idsAsk = null; s.demo = undefined; s.demoF = null; s.pushAsk = "wait"; s.favSt = null; s.regs = {}; s.chals = {}; s.perks = {}; } s.acct = a; s.owner = a ? a.owner : {}; s.aown = a ? a.aown : {}; s.town = a ? a.town : {}; s.ed = null; s.cx = null; if(!a) s.reqs = []; }
function goLogin(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "login"; render(false); }
// The header keeps Get home and the account in view; everything else lives in the Menu so pages start near the top
const menuBtn = () => `<button class="hbtn menubtn${s.menuOpen ? " on" : ""}" data-hmenu aria-expanded="${!!s.menuOpen}" aria-controls="hmenu-panel"><span aria-hidden="true">${s.menuOpen ? "✕" : "☰"}</span> Menu</button>`;
const menuPanel = () => s.menuOpen ? `<div id="hmenu-panel" class="hmenu-panel" role="region" aria-label="Menu">${lbBtn()}${s.acct ? shopBtn() : ""}${IN_APP ? "" : appBtn()}${rpBtn()}${supBtn()}</div>` : "";
const acctBar = () => s.view==="login" ? savedNote() : betaBar() + `<div class="hdr"><div class="hdr-col">${ghBtn()}${menuBtn()}</div><div class="hdr-col">${s.acct ? `<button class="hbtn acctbtn${s.acct.username && s.acct.username.length>8 ? " nm-long" : ""}" data-acct="acct" aria-label="Your account${s.acct.username ? ": " + esc(s.acct.username) : ""}">${thumbSpan(s.acct.username || "?",24)}<span class="acct-nm${s.acct.username && s.acct.username.length>12 ? " nm-s" : s.acct.username && s.acct.username.length>8 ? " nm-m" : ""}">${s.acct.username ? nameFr(esc(s.acct.username), s.pp && s.pp.frame, s.pp && s.pp.style) : "My account"}</span></button>` : `<button class="hbtn" data-acct="open">Sign in</button>`}${bizBtn()}${admBtn()}${IN_APP ? appBtn() : ""}</div></div>` + menuPanel() + savedNote();
app.addEventListener("click", e=>{
  if(e.target.closest("[data-hmenu]")){ s.menuOpen = !s.menuOpen; render(true); return; }
}, true);
// Picking anything, or tapping anywhere else, closes the menu
document.addEventListener("click", e=>{
  if(!s.menuOpen || e.target.closest("[data-hmenu]")) return;
  s.menuOpen = false; setTimeout(()=>{ if(!s.menuOpen && document.getElementById("hmenu-panel")) render(true); }, 0);
}, true);
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.menuOpen){ s.menuOpen = false; render(true); const b = document.querySelector("[data-hmenu]"); if(b) b.focus(); } });
function loginView(){
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">Sign in</h1><p class="muted">Signing in only proves who you are. Whichever you choose shares your name (and email address, if it has one) with us, nothing else. Being a venue owner or a performer is a separate check after you sign in.</p>
  <button class="card" data-acct="google" style="min-height:56px"><b>Continue with Google</b></button>
  ${PROVIDERS.facebook ? `<button class="card" data-acct="facebook" style="min-height:56px"><b>Continue with Facebook</b></button>` : ""}
  ${PROVIDERS.twitter ? `<button class="card" data-acct="twitter" style="min-height:56px"><b>Continue with X</b></button>` : ""}`;
}
/* ===== Following bars and acts: a notification, with a link, when they add a show ===== */
s.follows = new Set();
var FCOUNT = {}; // "venue:id" or "act:id" -> how many people follow it (never who)
async function loadFollowerCounts(){
  const {data, error} = await allRows(()=>sb.rpc("follower_counts").order("kind").order("target_id"));
  if(error){ console.error("follower counts failed", error); return; }
  FCOUNT = {}; (data || []).forEach(r=>{ FCOUNT[r.kind + ":" + r.target_id] = Number(r.n); });
  if(s.view==="bar" || s.view==="act") render(true);
}
const fcText = key => { const n = FCOUNT[key] || 0; return n ? `<b>${n}</b> ${n===1 ? "follower" : "followers"}` : "No followers yet"; };
async function loadFollows(){
  if(!sb || !s.acct){ s.follows = new Set(); return; }
  const {data, error} = await sb.from("follows").select("kind,target_id"); if(error) return; // keep what's there: these lists are read again after a weak signal
  s.follows = new Set((data || []).map(f=>f.kind + ":" + f.target_id));
}
function followBtn(kind, id){
  const on = s.follows.has(kind + ":" + id), what = "this " + (kind==="venue" ? kindWord(id) : "act");
  return `<p class="muted" style="margin:10px 0 0">${fcText(kind + ":" + id)}</p><div class="chips" style="margin:6px 0 10px"><button data-follow="${kind}" data-id="${esc(id)}" class="${on ? "on" : "cta"}" aria-pressed="${on}">${on ? "✓ Following" : "＋ Follow"}</button><span class="muted">${on ? `You’ll get a notification when ${what} adds a show. Tap to unfollow.` : `Get a notification when ${what} adds a show.`}</span></div>`;
}
function followingCard(){
  const list = [...s.follows].map(f=>{ const i = f.indexOf(":"), kind = f.slice(0,i), id = f.slice(i+1); return {kind, id}; })
    .filter(f=>f.kind==="venue" ? bars[f.id] : acts.some(a=>a.id===f.id))
    .map(f=>({...f, name: f.kind==="venue" ? bars[f.id].name : acts.find(a=>a.id===f.id).name}))
    .sort((a,b)=>a.name.localeCompare(b.name));
  return `<div class="card"><h3>Following</h3>${list.length ? list.map(f=>`<div class="row" style="align-items:center;gap:10px"><button class="card" style="flex:1;margin:0" ${f.kind==="venue" ? `data-bar="${f.id}"` : `data-act="${f.id}"`}><b>${f.name}</b><br><span class="muted">${f.kind==="venue" ? kindLabel(f.id) + " · " + bars[f.id].area : "Act"}</span></button><button data-follow="${f.kind}" data-id="${esc(f.id)}" aria-pressed="true" aria-label="Unfollow ${esc(f.name)}" style="flex:none;height:auto;align-self:center">Unfollow</button></div>`).join("") : `<p class="muted">You’re not following anyone yet. Open a bar or an act and choose “Follow” to hear when they add a show.</p>`}</div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-follow]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  const kind = b.dataset.follow, id = b.dataset.id, key = kind + ":" + id, on = !s.follows.has(key);
  b.disabled = true;
  const {error} = await sb.rpc("set_follow", {p_kind:kind, p_target:id, p_on:on});
  if(error){ b.disabled = false; toolNote("Couldn’t update", "Something went wrong saving that. Please try again."); render(true); return; }
  if(on) s.follows.add(key); else s.follows.delete(key);
  FCOUNT[key] = Math.max(0, (FCOUNT[key] || 0) + (on ? 1 : -1));
  if(on && kind==="venue" && s.sq && !s.sq.complete) loadPassport(false).then(()=>render(true));
  render(true);
});
// Every box on the account page folds; only the calendar starts open
function acctFold(key, html, open){
  const m = /^\s*<div class="card"[^>]*><h3>([\s\S]*?)<\/h3>([\s\S]*)<\/div>\s*$/.exec(html || "");
  return m ? foldCard("acct:" + key, m[1], !!open, m[2]) : (html || "");
}
// Preferred "kind of night" tags: one tap = prefer (yellow), two = need (red), three = off.
// Saved with the account. Needs hide bars and shows that lack them (with a "Show them" switch); prefers only rank (For you, Plan my night).
s.prefs = new Set(); s.needs = new Set(); s.dislikes = new Set(); s.refuses = new Set(); s.ldist = new Set(); s.ddist = new Set(); s.pf = null; s.tfTouched = false;
async function loadPrefs(){
  if(!sb || !s.acct){ s.prefs = new Set(); s.needs = new Set(); s.dislikes = new Set(); s.refuses = new Set(); s.ldist = new Set(); s.ddist = new Set(); return; }
  const {data, error} = await sb.from("profiles").select("prefs,needs,dislikes,refuses,like_districts,dislike_districts,username,on_leaderboard,show_regular,journey_vis,collect_vis,points_vis,find_hist").eq("id", s.acct.id).maybeSingle();
  if(error) return;
  if(data && s.acct){ s.acct.username = data.username || ""; s.acct.onLb = data.on_leaderboard !== false; s.acct.showReg = !!data.show_regular; s.acct.journeyVis = data.journey_vis || "friends"; s.acct.collectVis = data.collect_vis || "public"; s.acct.pointsVis = data.points_vis || "friends"; s.acct.findHist = data.find_hist || {}; s.acct.needUsername = !data.username; }
  loadDemo();
  s.prefs = new Set((data && data.prefs) || []); s.needs = new Set((data && data.needs) || []);
  s.dislikes = new Set((data && data.dislikes) || []); s.refuses = new Set((data && data.refuses) || []);
  s.ldist = new Set((data && data.like_districts) || []); s.ddist = new Set((data && data.dislike_districts) || []);
  // Start on the member's own district (the first one they marked "like") instead of all of Cyprus, once per visit,
  // unless they have already picked a district themselves. Less to draw, and it's the area they care about.
  if(!s.distAuto && !s.distTouched && s.dist==="All"){ const d = DISTS.find(x=>s.ldist.has(x)); if(d){ s.dist = d; s.mv = null; s.limit = 40; } }
  s.distAuto = true;
}
// Each tag is one of: p = prefer, n = need, d = dislike, r = refuse, or off. Tapping goes round in that order.
const pfSaved = t => s.needs.has(t) ? "n" : s.prefs.has(t) ? "p" : s.dislikes.has(t) ? "d" : s.refuses.has(t) ? "r" : "";
const pfOf = t => s.pf ? (s.pf.m[t] || "") : pfSaved(t);
const dSaved = d => s.ldist.has(d) ? "l" : s.ddist.has(d) ? "x" : "";
const dOf = d => s.pf ? (s.pf.m["dist:" + d] || "") : dSaved(d);
const D_NEXT = {"":"l", l:"x", x:""}, D_WORD = {"":"off", l:"like", x:"dislike"};
function pfInit(){ const m = {}; s.prefs.forEach(x=>m[x] = "p"); s.needs.forEach(x=>m[x] = "n"); s.dislikes.forEach(x=>m[x] = "d"); s.refuses.forEach(x=>m[x] = "r"); s.ldist.forEach(d=>m["dist:"+d] = "l"); s.ddist.forEach(d=>m["dist:"+d] = "x"); s.pf = {m, busy:false, err:""}; }
const PF_NEXT = {"":"p", p:"n", n:"d", d:"r", r:""};
const PF_WORD = {"":"off", p:"prefer", n:"need", d:"dislike", r:"refuse"};
function prefsCard(){
  const chip = (t, l) => { const v = pfOf(t);
    return `<button data-pf="${t}" class="${v==="p" ? "on" : v==="n" ? "need" : v==="d" ? "dislike" : v==="r" ? "refuse" : ""}" aria-label="${l}: ${PF_WORD[v]}. Tap to change.">${v==="p" ? "✓ " : v==="n" ? "‼ Need: " : v==="d" ? "👎 " : v==="r" ? "⛔ Refuse: " : ""}${l}</button>`; };
  const all = TF_WHAT.concat(TF_STYLE, TF_PLACE), cnt = v => all.filter(t=>pfOf(t)===v).length, np = cnt("p"), nn = cnt("n"), nd = cnt("d"), nr = cnt("r");
  const changed = s.pf && (all.some(t=>pfOf(t)!==pfSaved(t)) || DISTS.some(d=>dOf(d)!==dSaved(d)));
  const count = s.prefs.size + s.needs.size + s.dislikes.size + s.refuses.size + s.ldist.size + s.ddist.size;
  const dchip = d => { const v = dOf(d); return `<button data-pfd="${d}" class="${v==="l" ? "on" : v==="x" ? "dislike" : ""}" aria-label="${d}: ${D_WORD[v]}. Tap to change.">${v==="l" ? "♥ " : v==="x" ? "👎 " : ""}${d}</button>`; };
  const nl = DISTS.filter(d=>dOf(d)==="l").length, nx = DISTS.filter(d=>dOf(d)==="x").length;
  return `<div class="card"><h3>Your kind of night${count ? ` (${count})` : ""}</h3><p class="muted">Each tap moves a tag on: ✓ prefer, ‼ need, 👎 dislike, ⛔ refuse, then off again.</p><ul class="muted" style="margin:0;padding-left:20px;line-height:1.5"><li><b>✓ Prefer:</b> bars with it come first under “For you” and in suggested nights. Nothing is hidden.</li><li><b>‼ Need:</b> bars and shows without it are hidden, such as places without wheelchair access.</li><li><b>👎 Dislike:</b> bars with it move down under “For you” and in suggested nights. Nothing is hidden.</li><li><b>⛔ Refuse:</b> bars with it are hidden and never suggested, such as a place with sports on TV.</li></ul><p class="muted">You can always show hidden places again. Only you can see these.</p>
    <p class="muted" style="margin:6px 0 0">What’s on</p><div class="chips" role="group" aria-label="What’s on">${TF_WHAT.map(t=>chip(t, TAG_V[t])).join("")}</div>
    <p class="muted" style="margin:6px 0 0">Music style</p><div class="chips" role="group" aria-label="Music style">${TF_STYLE.map(t=>chip(t, TAG_A[t])).join("")}</div>
    <p class="muted" style="margin:6px 0 0">The place</p><div class="chips" role="group" aria-label="The place">${TF_PLACE.map(t=>chip(t, TAG_V[t])).join("")}</div>
    <p class="muted" style="margin:10px 0 0"><b>Districts</b>: tap once for ♥ like, twice for 👎 dislike, a third time for off. Your weekly mission comes from a district you like, and never from one you dislike. Changes apply to next Monday’s mission, or to a swap.</p><div class="chips" role="group" aria-label="Districts">${DISTS.map(dchip).join("")}</div>
    <p class="muted" style="margin:8px 0 0" aria-live="polite">${np} preferred · ${nn} needed · ${nd} disliked · ${nr} refused · ${nl} district${nl===1?"":"s"} liked · ${nx} disliked</p>
    ${s.pf && s.pf.err ? `<p role="alert" style="color:var(--accent)">${s.pf.err}</p>` : ""}
    <div class="chips" style="margin-top:8px"><button class="cta" data-pf="__save" ${!changed || (s.pf && s.pf.busy) ? "disabled" : ""}>${s.pf && s.pf.busy ? "Saving…" : "Save my preferences"}</button>${np + nn + nd + nr + nl + nx ? `<button data-pf="__clear">Clear all</button>` : ""}</div></div>`;
}
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-pfd]"); if(!b) return; const d = b.dataset.pfd;
  if(!s.pf) pfInit();
  s.pf.m["dist:" + d] = D_NEXT[s.pf.m["dist:" + d] || ""]; s.pf.err = ""; render(true);
  const nb = app.querySelector(`[data-pfd="${d}"]`); if(nb) nb.focus();
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-pf]"); if(!b) return; const t = b.dataset.pf;
  if(!s.pf) pfInit();
  if(t==="__clear"){ s.pf.m = {}; render(true); return; }
  if(t!=="__save"){ s.pf.m[t] = PF_NEXT[s.pf.m[t] || ""]; s.pf.err = ""; render(true); const nb = app.querySelector(`[data-pf="${t}"]`); if(nb) nb.focus(); return; }
  if(!s.acct || s.pf.busy) return;
  s.pf.busy = true; render(true);
  const of = v => Object.keys(s.pf.m).filter(x=>s.pf.m[x]===v), prefs = of("p"), needs = of("n"), dislikes = of("d"), refuses = of("r");
  const like_districts = DISTS.filter(d=>s.pf.m["dist:"+d]==="l"), dislike_districts = DISTS.filter(d=>s.pf.m["dist:"+d]==="x");
  const {error} = await sb.from("profiles").update({prefs, needs, dislikes, refuses, like_districts, dislike_districts}).eq("id", s.acct.id);
  s.pf.busy = false;
  if(error){ s.pf.err = "Your preferences couldn’t be saved. Please try again."; render(true); return; }
  if(s.sq && !s.sq.complete) loadPassport(false).then(()=>render(true));
  s.prefs = new Set(prefs); s.needs = new Set(needs); s.dislikes = new Set(dislikes); s.refuses = new Set(refuses); s.ldist = new Set(like_districts); s.ddist = new Set(dislike_districts); s.pf = null; s.needsOff = false;
  toolNote("Preferences saved", needs.length || refuses.length ? "Places without what you need, or with something you refuse, are now hidden on the Bars and Events lists and in the planner. You can show them again there. Your likes and dislikes reorder “For you” and suggested nights." : prefs.length || dislikes.length ? "Your likes and dislikes now reorder bars under “For you” on the Bars tab, and shape “Plan my night for me”." : "Your preferences are cleared.");
  render(true);
});
function acctView(){
  const a = s.acct; if(!a) return `<button class="back" data-back>← Back</button><div class="card"><p>You’re signed out.</p><button data-acct="open">Sign in</button></div>`;
  const pend = Object.keys(a.owner).filter(k=>a.owner[k]==="pending").length + Object.keys(a.aown).filter(k=>a.aown[k]==="pending").length;
  return `<button class="back" data-back>← Back</button><div style="display:flex;gap:14px;align-items:center">${a.username ? thumbSpan(a.username, 72) : `<span class="thumb" style="width:72px;height:72px;font-size:36px;display:flex;align-items:center;justify-content:center" aria-hidden="true">🙂</span>`}<div><h1 style="font-size:24px">${a.username ? whoNm(a.username, {link:false}) : a.username==null && s.saved ? "Your account" : "Welcome!"}</h1>${a.username ? `<p class="muted">Your display name. <button class="lnk" data-un="change">Change it</button></p><p><button data-member="${esc(a.username)}" data-mas="stranger">👁 See how others see me</button></p>` : a.username==null && s.saved ? `<p class="muted">Your name and points will show once your signal is back.</p>` : `<p class="muted">Pick a display name. It’s what others see on reviews and leaderboards, never your real name.</p><p><button class="cta" data-un="pick">Pick your display name</button></p>`}<p class="muted">Signed in with ${PROVNAME[a.provider] || a.provider || "Google"}</p></div></div>
  ${ntHtml("acct:"+a.id)}
  ${acctFold("passport", passportCard())}
  ${acctFold("cal", myCalCard(), true)}
  ${acctFold("notes", vnotesHtml())}
  ${acctFold("plans", plansCard())}
  ${acctFold("nights", nightsCard())}
  ${acctFold("prefs", prefsCard())}
  ${demoCard()}
  ${acctFold("favs", favsCard())}
  ${acctFold("friends", friendsCard())}
  ${acctFold("following", followingCard())}
  <button class="drow setrow" data-acct="settings"><span><b>⚙️ Settings and privacy</b><span class="muted">Who sees what, notifications, sign-in methods, start again or delete your account</span></span><span class="chev" aria-hidden="true">›</span></button>
  <button class="drow setrow" data-ptshelp><span><b>❓ How points work</b><span class="muted">Points, levels, achievements, the shop, Regulars and Bar of the Month</span></span><span class="chev" aria-hidden="true">›</span></button>
  ${pend ? `<p class="muted">${pend} claim${pend===1?"":"s"} waiting for verification. Once approved, it appears under 💼 Management at the top of the page.</p>` : ""}
  <div class="chips">${outBtn("cta")}</div>`;
}
// Settings and privacy (22 Dec 2026): the account page was one very long list, so the privacy, notification,
// sign-in and danger-zone cards moved here. Fold keys stay "acct:*" so saved open/closed states and links still work.
function settingsView(){
  const a = s.acct; if(!a) return `<button class="back" data-back>← Back</button><div class="card"><p>You’re signed out.</p><button data-acct="open">Sign in</button></div>`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">⚙️ Settings and privacy</h1>
  <h2 class="dh2">Who can see what</h2>
  ${acctFold("journey", journeyPrivacyCard())}${acctFold("vis-collect", visCard("collect"))}${acctFold("vis-points", visCard("points"))}
  <h2 class="dh2">Notifications and look</h2>
  ${acctFold("push", pushCard())}
  ${acctFold("fx", fxCard())}
  <h2 class="dh2">Your account</h2>
  ${acctFold("links", idsCard())}
  ${acctFold("fresh", freshCard())}
  ${acctFold("delacc", delAccCard())}
  <p class="muted">Read how we use your data in the <a href="privacy.html" target="_blank" rel="noopener">privacy policy</a>.</p>
  <div class="chips">${outBtn("cta")}</div>
  <p class="muted" style="margin-top:14px">Lost your phone, or signed in somewhere you shouldn’t have? This signs you out everywhere, this device included.</p>
  <button data-acct="outall"${s.leaving ? " disabled" : ""}>Sign out on all my devices</button>`;
}
/* ===== Verify a claim instantly through the official Facebook page ===== */
// Facebook verification and the Facebook events import are hidden until their backend is finished (Meta app review).
// Everything stays built: set this to true to show them again.
var FB_TOOLS = false;
const fbPageOf = (kind, id) => { const x = kind==="venue" ? bars[id] : acts.find(a=>a.id===id); return ((x && x.links) || []).find(u=>/(^|\/\/|\.)(facebook\.com|fb\.com|fb\.me)\//i.test(u)) || ""; };
function fbVerifyHtml(kind, id){
  const page = fbPageOf(kind, id); if(!FB_TOOLS || !page || !PROVIDERS.facebook) return "";
  const busy = s.fbBusy===kind+":"+id;
  return `<div class="fbv"><p class="muted"><b>Or verify instantly with Facebook:</b> if you manage this ${kind==="venue" ? "business" : "act"}’s official Facebook page (<a href="${esc(page)}" target="_blank" rel="noopener">${esc(page.replace(/^https?:\/\/(www\.)?/,"").replace(/\/$/,""))}</a>), sign in with Facebook and allow Cyprus Nights to see the list of Pages you manage. If this page is one of them, you’re verified straight away. We only look at that list once and never post anything.</p>
    <button data-fbv="${kind}" data-id="${esc(id)}"${busy ? " disabled" : ""}>${busy ? "Opening Facebook…" : "📘 Verify with Facebook"}</button></div>`;
}
async function fbVerifyStart(kind, id){
  if(!s.acct){ goLogin(); return; }
  s.fbBusy = kind+":"+id; render(true);
  if(s.ids===null || s.ids===undefined) await loadIdentities();
  const linked = Array.isArray(s.ids) && s.ids.some(x=>x.provider==="facebook");
  try{ sessionStorage.setItem("cn-fbverify", JSON.stringify({kind, id})); sessionStorage.setItem("cn-return", JSON.stringify({tab:s.tab, view:s.view, id:s.id})); if(!linked) sessionStorage.setItem("cn-linking", "facebook"); }catch(err){}
  const options = {scopes:"pages_show_list", ...(IN_APP ? {redirectTo:APP_LOGIN, skipBrowserRedirect:true} : {redirectTo: location.origin + location.pathname})};
  const {data, error} = linked ? await sb.auth.signInWithOAuth({provider:"facebook", options}) : await sb.auth.linkIdentity({provider:"facebook", options});
  if(error || !data || !data.url){
    s.fbBusy = null; try{ sessionStorage.removeItem("cn-fbverify"); sessionStorage.removeItem("cn-linking"); }catch(err){}
    s.note = error && /manual linking/i.test(error.message) ? "linkOff" : "fbvErr"; render(true); return;
  }
  if(IN_APP){ try{ await window.Capacitor.Plugins.Browser.open({url:data.url}); }catch(err){ s.note = "fbvErr"; } s.fbBusy = null; render(true); }
  else location.assign(data.url);
}
const FBV_MSG = {
  no_fb_page:"We don’t have a Facebook page saved for this profile, so we can’t check it this way. Your claim can still be verified by our team.",
  fb_token:"Facebook didn’t let us check your Pages this time. Please try again.",
  not_your_facebook:"The Facebook account you used isn’t the one connected to your Cyprus Nights account. Please try again with the same Facebook account.",
  no_permission:"We couldn’t see your Pages. Facebook needs you to allow Cyprus Nights to see the Pages you manage. Please try again and leave that box ticked.",
  fb_failed:"Facebook didn’t answer properly. Please try again in a few minutes.",
  claimed_by_other:"Someone else is already verified for this profile. If you think that’s wrong, use “Report a problem”.",
  delete_reviews_first:"You’ve reviewed this profile, so you need to delete your reviews of it first (tap Claim to see how).",
};
var FBV_CALL = body => sb.functions.invoke("fb-verify", {body});
// Back from Facebook with its access token: ask our server to check the Pages
async function fbVerifyFinish(token){
  let p = null; try{ p = JSON.parse(sessionStorage.getItem("cn-fbverify") || "null"); sessionStorage.removeItem("cn-fbverify"); }catch(err){}
  if(!p || !token) return;
  const nm = p.kind==="venue" ? (bars[p.id] ? unesc(bars[p.id].name) : "this business") : ((acts.find(a=>a.id===p.id) || {}).name ? unesc(acts.find(a=>a.id===p.id).name) : "this act");
  const {data, error} = await FBV_CALL({kind:p.kind, id:p.id, token});
  if(error || !data){ NOTES.fbvRes = ["That didn’t work", "We couldn’t check your Facebook Pages just now. Please try again."]; s.note = "fbvRes"; render(true); return; }
  if(data.ok){
    NOTES.fbvRes = ["You’re verified 🎉", `You manage ${esc(data.page || "its Facebook page")}, so you’re now verified for ${esc(nm)}. Your owner tools are unlocked under 💼 Management.`];
    s.note = "fbvRes"; await loadClaims(); render(true); return;
  }
  const msg = data.error==="no_match"
    ? `None of the Facebook Pages you manage${(data.pages || []).length ? ` (${data.pages.map(esc).join(", ")})` : ""} is the page we have for ${esc(nm)}. If our link is wrong, use “Report a problem” on its page, or wait for our team to verify your claim.`
    : (FBV_MSG[data.error] || "Something went wrong. Please try again.");
  NOTES.fbvRes = ["Not verified yet", msg]; s.note = "fbvRes"; render(true);
}
/* ===== Connected accounts: one Cyprus Nights account, signed in with any of Google, Facebook or X ===== */
s.ids = null; s.idsBusy = null; s.idsAsk = null;
async function loadIdentities(){
  if(!sb || !s.acct) return;
  const {data, error} = await sb.auth.getUserIdentities();
  if(error){ if(!/session missing/i.test(error.message)) console.error("identities failed", error); s.ids = false; render(true); return; }
  s.ids = (data && data.identities) || []; render(true);
}
function idsCard(){
  if(s.ids===null){ loadIdentities(); return `<div class="card"><h3>🔗 Connected accounts</h3><p class="muted">Loading…</p></div>`; }
  if(s.ids===false) return `<div class="card"><h3>🔗 Connected accounts</h3><p class="muted">We couldn’t load your connected accounts just now. Please try again later.</p></div>`;
  const one = s.ids.length <= 1;
  const row = p => {
    const id = s.ids.find(x=>x.provider===p), nm = PROVIDER_NAME[p];
    if(id){
      const who = id.identity_data && (id.identity_data.email || id.identity_data.user_name || id.identity_data.preferred_username);
      const ask = s.idsAsk===p;
      return `<li><b>${nm}</b>: ✅ connected${who ? ` <span class="muted">(${esc(who)})</span>` : ""}
        ${one ? `<span class="muted"> · your only sign-in, so it can’t be removed</span>` : ask
          ? `<div class="chips"><button class="cta" data-ids="unlink" data-p="${p}">Yes, remove ${nm}</button><button data-ids="noask">Keep it</button></div>`
          : ` <button class="lnk" data-ids="ask" data-p="${p}">Remove</button>`}</li>`;
    }
    return `<li><b>${nm}</b>: not connected ${PROVIDERS[p] ? `<button data-ids="link" data-p="${p}"${s.idsBusy===p ? " disabled" : ""}>${s.idsBusy===p ? `Opening ${nm}…` : `Connect ${nm}`}</button>` : `<span class="muted">· not available yet</span>`}</li>`;
  };
  return `<div class="card"><h3>🔗 Connected accounts</h3>
    <p class="muted">Connect more than one so you can sign in with any of them and always reach the same account, points and history. Connecting only proves the accounts are yours; we never post anything or see your passwords.</p>
    <ul class="ids">${["google","facebook","twitter"].map(row).join("")}</ul></div>`;
}
async function linkProvider(p){
  s.idsBusy = p; render(true);
  try{ sessionStorage.setItem("cn-return", JSON.stringify({tab:s.tab, view:s.view, id:s.id})); sessionStorage.setItem("cn-linking", p); }catch(err){}
  const {data, error} = await sb.auth.linkIdentity({provider:p, options: IN_APP ? {redirectTo:APP_LOGIN, skipBrowserRedirect:true} : {redirectTo: location.origin + location.pathname}});
  if(error || !data || !data.url){
    s.idsBusy = null; try{ sessionStorage.removeItem("cn-linking"); }catch(err){}
    s.note = error && /manual linking/i.test(error.message) ? "linkOff" : "linkErr"; render(true); return;
  }
  if(IN_APP){ try{ await window.Capacitor.Plugins.Browser.open({url:data.url}); }catch(err){ s.note = "linkErr"; } s.idsBusy = null; render(true); }
  else location.assign(data.url);
}
async function unlinkProvider(p){
  const id = (s.ids || []).find(x=>x.provider===p); s.idsAsk = null;
  if(!id || s.ids.length <= 1){ render(true); return; }
  const {error} = await sb.auth.unlinkIdentity(id);
  if(error){ s.note = "linkErr"; render(true); return; }
  NOTES.linkGone = ["Removed", `${PROVIDER_NAME[p]} is no longer connected. You can still sign in with your other connected accounts.`];
  s.note = "linkGone"; s.ids = null; render(true);
}
// Coming back from connecting an account (or from a sign-in that failed): show what happened
function linkResult(err){
  let p = null; try{ p = sessionStorage.getItem("cn-linking"); sessionStorage.removeItem("cn-linking"); }catch(e){}
  if(err){
    NOTES.linkFail = [p ? `${PROVIDER_NAME[p] || "That account"} wasn’t connected` : "That didn’t work",
      /already linked|already exists|already been registered/i.test(err) ? "That account is already used by a different Cyprus Nights account. Sign in with it, or ask us to merge the two (use Report a problem)." : "Something went wrong or it was cancelled. Please try again."];
    s.note = "linkFail"; s.ids = null; return true;
  }
  if(p){ NOTES.linkOk = ["Connected", `${PROVIDER_NAME[p]} is now connected. You can sign in with it any time and reach this same account.`]; s.note = "linkOk"; s.ids = null; return true; }
  return false;
}
{ const h = new URLSearchParams((location.hash || "").slice(1) || location.search.slice(1)), e = h.get("error_description");
  if(e){ linkResult(e) || (s.note = "signinErr"); try{ history.replaceState(null, "", location.pathname); }catch(err){} } }
// Which sign-in options are switched on in Supabase (Facebook and X appear once the owner turns them on)
var PROVIDERS = {google:true};
const PROVIDER_NAME = {google:"Google", facebook:"Facebook", twitter:"X"};
async function loadProviders(){
  try{ const r = await fetch(SB_URL + "/auth/v1/settings", {headers:{apikey:SB_KEY}}), j = await r.json();
    if(j && j.external){ PROVIDERS = {google:!!j.external.google, facebook:!!j.external.facebook, twitter:!!j.external.twitter}; if(s.view==="login") render(true); } }catch(err){}
}
if(sb) loadProviders();
async function googleSignIn(btn, provider){
  provider = provider || "google";
  if(!sb){ s.note = "signinErr"; render(true); return; }
  if(btn){ btn.disabled = true; btn.innerHTML = `<b>Opening ${PROVIDER_NAME[provider]}…</b>`; }
  try {
    const r = await fetch(SB_URL + "/auth/v1/settings", {headers:{apikey:SB_KEY}}), j = await r.json();
    if(!j.external || !j.external[provider]){ s.note = "signinOff"; render(true); return; }
  } catch(err){ s.note = "signinErr"; render(true); return; }
  // Sign-in leaves the page, so remember where to come back to.
  const back = s.stack[s.stack.length-1] || {tab:s.tab, view:null, id:null};
  try { sessionStorage.setItem("cn-return", JSON.stringify(back)); } catch(err) {}
  if(IN_APP){
    // Inside the phone app Google refuses sign-in in the app's own window, so it opens in the phone's browser and comes back by a link
    const {data, error} = await sb.auth.signInWithOAuth({provider, options:{redirectTo:APP_LOGIN, skipBrowserRedirect:true}});
    if(error || !data || !data.url){ s.note = "signinErr"; render(true); return; }
    try{ await window.Capacitor.Plugins.Browser.open({url:data.url}); }catch(err){ s.note = "signinErr"; render(true); }
    render(true);
    return;
  }
  const {error} = await sb.auth.signInWithOAuth({provider, options:{redirectTo: location.origin + location.pathname}});
  if(error){ s.note = "signinErr"; render(true); }
}
// Phone app (Capacitor): the sign-in link (Google, Facebook or X) comes back here
if(IN_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.App){
  window.Capacitor.Plugins.App.addListener("appUrlOpen", async ({url})=>{
    if(!url || !url.startsWith(APP_LOGIN)) return;
    try{ await window.Capacitor.Plugins.Browser.close(); }catch(err){}
    const q = new URLSearchParams((url.split("#")[1] || url.split("?")[1] || ""));
    if(q.get("error_description")){ linkResult(q.get("error_description")) || (s.note = "signinErr"); render(true); return; }
    let res;
    if(q.get("access_token") && q.get("refresh_token")) res = await sb.auth.setSession({access_token:q.get("access_token"), refresh_token:q.get("refresh_token")});
    else if(q.get("code")) res = await sb.auth.exchangeCodeForSession(q.get("code"));
    if(!res || res.error){ s.note = "signinErr"; render(true); return; }
    const ptok = q.get("provider_token") || (res.data && res.data.session && res.data.session.provider_token);
    afterSignIn(); render(false);
    if(ptok) fbTokenBack(ptok);
  });
}
function afterSignIn(){
  let p = null; try { p = JSON.parse(sessionStorage.getItem("cn-return") || "null"); sessionStorage.removeItem("cn-return"); } catch(err) {}
  if(!p) return false;
  s.stack = []; s.tab = p.tab || s.tab;
  if(p.view==="plan"){ s.plan = readDraft() || newPlan(null); s.pq = ""; s.planMsg = null; }
  const ok = !p.view || p.view==="plan" || (p.view==="bar" ? !!bars[p.id] : p.view==="act" ? acts.some(x=>x.id===p.id) : p.view==="taxi" ? !!taxis[p.id] : p.view==="show" || p.view==="add" || p.view==="addact" || p.view==="splan" || p.view==="search");
  s.view = ok ? p.view : null; s.id = ok ? p.id : null;
  if(!linkResult(null)){ NOTES.ownerSaved = ["Signed in", s.acct && s.acct.username ? `You’re signed in as ${esc(s.acct.username)}.` : "You’re signed in."]; s.note = "ownerSaved"; }
  return true;
}
// Everything that belongs to the signed-in person
const loadMine = () => Promise.all([once("blocks", loadBlocks), markMine(), loadClaims(), loadVNotes(), loadMyRegs(), loadBeta(), loadAdminFlag(), loadReqs(), loadFollows(), loadVisits(), loadReminders(), loadGoing(), loadFavs(), loadMyCal(), loadPlans(), loadJoined(), loadPrefs(), once("pp", loadPassport), loadMission(), loadCollection(), dealsAs==="guest" ? loadDeals() : null]);
/* ===== Signing out (22 Dec 2026) =====
   The next person to use this phone or computer must find nothing of the last one. signOutGo() stops any tracking, tells the
   database this device no longer gets the account's notifications, ends the sign-in, deletes what the app saved here for that
   person (MINE) and opens the app afresh: a new page can't show what was left in memory, or an answer that was still on its way.
   Kept on purpose: the device's own choices (map filters, sounds, where the "You" marker was left) and the public lists.
   "Sign out" is for this device only, so signing out on a computer doesn't stop the phone tracking your night; Settings has "Sign out
   on all my devices" for a lost phone.
   A sign-in that ends by itself (signed out from another device, account removed) opens the app afresh too, but keeps MINE in case the
   same person signs in again, as a tracked night may have parts that weren't sent yet. If someone else signs in, ownThings() clears it. */
const MINE = ["cn-track", "cn-tlog", "cn-night", "cn-nightq", "cn-nightok", "cn-plan-draft", "cn-who"];
const forgetMine = () => { try{ MINE.forEach(k=>localStorage.removeItem(k)); }catch(e){} s.night = null; s.track = null; };
function ownThings(uid){ // someone signed in: what's saved here is theirs, or it goes
  try{ const was = localStorage.getItem("cn-who"); if(was && was!==uid) forgetMine(); localStorage.setItem("cn-who", uid); }catch(e){}
}
// The phone app's location watchers live outside the page. Left running, every reload would add another one: more battery, and a
// "checking your visit" notification that never goes away. The new page starts its own.
async function watchersOff(){
  const ids = [trackWatch, nightWatch].filter(x=>x!==null); trackWatch = nightWatch = nightWatchFine = null;
  if(trackTimer){ clearInterval(trackTimer); trackTimer = null; } if(nightTimer){ clearInterval(nightTimer); nightTimer = null; }
  followPause();
  if(BGL) await Promise.all(ids.map(id=>Promise.resolve(BGL.removeWatcher({id})).catch(()=>{})));
}
const reloadApp = async() => { await Promise.race([watchersOff().catch(()=>{}), after(1500)]); location.reload(); };
const BYE = {ended:["You’ve been signed out", "Your sign-in on this device has ended. Sign in again to carry on where you left off."],
  all:["Signed out everywhere", "This device is signed out now. Any others are signed out within an hour."],
  some:["Signed out on this device", "We couldn’t sign out your other devices because the connection dropped. Sign in again and tap “Sign out on all my devices” once more."],
  deleted:["Account deleted", "Your Cyprus Nights account and everything in it have been deleted."]};
try{ const b = BYE[sessionStorage.getItem("cn-bye")]; sessionStorage.removeItem("cn-bye"); if(b) toolNote(...b); }catch(e){}
function openAfresh(bye){
  try{ sessionStorage.clear(); if(bye) sessionStorage.setItem("cn-bye", bye); }catch(e){}
  location.replace(location.pathname);
}
const outBtn = cls => `<button${cls ? ` class="${cls}"` : ""} data-acct="out"${s.leaving ? " disabled" : ""}>${s.leaving ? "Signing out…" : "Sign out"}</button>`;
// o.all: on every device. o.gone: the account was just deleted, so there's nothing left to tell the database.
async function signOutGo(o = {}){
  if(s.leaving) return; s.leaving = true; s.nm = null; render(true);
  const soon = (job, ms) => Promise.race([Promise.resolve().then(job).catch(err=>{ console.error("signing out", err); }), after(ms)]);
  if(o.all){ const r = await soon(()=>sb.rpc("my_visits"), 8000); // is there a connection? Nothing is stopped until we know there is
    if(!r || (r.error && netErr(r.error))){ s.leaving = false; toolNote("That didn’t work", "We couldn’t reach Cyprus Nights to sign out your other devices. Please check your connection and try again."); render(true); return; } }
  const uid = s.acct && s.acct.id;
  if(s.night && !o.gone) await soon(()=>nightEnd("stopped"), 8000);
  if(s.track && !o.gone) await soon(()=>sb.rpc("set_visit_auto", {p_visit:s.track.visit, p_on:false}), 4000); // a verified stay ends here; one that isn't can be confirmed by hand later
  await soon(watchersOff, 1500);
  if(!o.gone) await soon(pushUnlink, 4000);
  const done = sb && await soon(()=>sb.auth.signOut({scope:o.all ? "global" : "local"}), 6000); // "local" works without a connection too
  forgetMine();
  try{ Object.keys(localStorage).filter(k=>k.startsWith(SB_TOKEN) || (o.gone && uid && k.includes(uid))).forEach(k=>localStorage.removeItem(k)); }catch(e){}
  openAfresh(o.gone ? "deleted" : !o.all ? "" : done && !done.error ? "all" : "some");
}
if(sb) sb.auth.onAuthStateChange((ev, session) => {
  const u = session ? session.user : null;
  if(s.leaving) return; // signOutGo opens the app afresh by itself
  if(session && session.provider_token && (sessionStorage.getItem("cn-fbverify") || sessionStorage.getItem("cn-fbimport"))){ const tok = session.provider_token; setTimeout(()=>fbTokenBack(tok), 300); }
  if((s.acct ? s.acct.id : null) === (u ? u.id : null)) return;
  if(s.acct){ s.leaving = true; setTimeout(async()=>{ await Promise.race([watchersOff().catch(()=>{}), after(1500)]); openAfresh(u ? "" : "ended"); }, 0); return; }
  setTimeout(() => { // run outside the auth callback, as the Supabase docs advise
    ownThings(u.id); setAcct(acctFrom(u)); afterSignIn(); render(false);
    Promise.all([welcomeAfterLogin(), loadMine(), syncPush().then(()=>{ if(s.pushAsk==="wait") s.pushAsk = "show"; })]).then(()=>{ if(localStorage.getItem("cn-welcome-go")){ localStorage.removeItem("cn-welcome-go"); s.wantPassport = true; } if(s.wantPassport){ s.wantPassport = false; openPassport(); } render(true); });
  }, 0);
});
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-acct]"); if(!t) return; const v = t.dataset.acct;
  if(v==="open") goLogin();
  else if(v==="google" || v==="facebook" || v==="twitter") googleSignIn(t, v);
  else if(v==="settings"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "settings"; render(false); syncPush().then(()=>{ if(s.view==="settings") render(true); }); }
  else if(v==="acct"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "acct"; render(false); syncPush().then(()=>{ if(s.view==="acct") render(true); }); } // check the device again, in case notifications were allowed or blocked elsewhere
  else if(v==="out"){ if(s.night || s.track){ s.nm = {step:"signout"}; render(true); } else signOutGo(); }
  else if(v==="outnow") signOutGo(); // tracking stops too, they said yes
  else if(v==="outall") signOutGo({all:true});
});
Object.assign(NOTES, {needName:["Choose a display name first", "Reviews always show your display name, never your real name. Choose one on your account page (tap My account at the top), then come back to write your review."], ownReview:["You can’t review your own profile", "You’ve claimed this business, so you can’t review it. Reviews from owners and performers would be biased, so they aren’t accepted."], claimedOther:["Already claimed", "Another account has already claimed this profile. Disputes with proof of ownership will be possible later."]});

/* ===== Check-in and review flow ===== */
function tick(){
  const v = s.view==="bar" && s.acct && openVisit(s.id), el = document.getElementById("ci-count");
  if(!v || !el) return;
  if(Date.now()-v.start >= VISIT_WAIT){ render(true); return; }
  el.textContent = countdown(v);
}
setInterval(tick, 1000);
function rfHtml(){
  const f = s.rf; if(!f) return "";
  const b = bars[f.k], rate = (key,label) => `<div><p>${label}</p><div style="display:flex;gap:6px">${[1,2,3,4,5].map(v=>`<button data-rev="rate" data-asp="${key}" data-val="${v}" class="${f.r[key]===v?"on":""}" style="flex:1;padding:0" aria-label="${label} ${v} out of 5">${v}</button>`).join("")}</div></div>`;
  const pn = pubName(s.acct), asBox = `<p class="muted" style="margin-top:12px">Your review will show your display name, <b>${esc(pn)}</b>, and nothing else about you.</p>`, textBox = `<label class="muted" for="rtext">In your own words (optional)</label><textarea id="rtext" data-rtext rows="4" placeholder="Tell people about your visit">${esc(f.text)}</textarea>${asBox}`;
  const lim = !featOn("review_photos") ? 0 : ownsItem("photos:4") ? 4 : ownsItem("photos:1") ? 1 : 0, pics = f.pics || [];
  const photoBox = !featOn("review_photos") ? "" : lim ? `<div class="rf-ph"><p style="margin:12px 0 6px"><b>📷 Photos</b> <span class="muted">(${lim===1 ? "1 photo" : "up to 4"})</span></p>${pics.length ? `<span class="rph">${pics.map((u,i)=>`<span class="rph-i"><img src="${u}" alt="Photo ${i+1} you’re adding"><button class="lnk" data-rev="unpic" data-i="${i}" aria-label="Remove photo ${i+1}">Remove</button></span>`).join("")}</span>` : ""}${pics.length < lim ? `<label class="fl" for="rf-pics">${pics.length ? "Add another photo" : lim===1 ? "Add a photo" : "Add photos"}</label><input type="file" id="rf-pics" data-revpics accept="image/jpeg,image/png,image/webp" ${lim>1 ? "multiple" : ""}>` : ""}<p class="muted">Photos show with your review for everyone to see. Please only post photos of the place and the night, not of people who haven’t agreed.</p></div>`
    : `<p class="muted" style="margin-top:12px">📷 Want to add photos? Unlock photo uploads in the points shop: 250 points for one photo per review, then 1,000 points for up to 4.</p>`;
  const vd = f.video;
  const videoBox = ownsItem("video") ? `<div class="rf-ph"><p style="margin:12px 0 6px"><b>🎬 Video</b> <span class="muted">(1 video, up to 20 seconds)</span></p>${f.vbusy !== undefined ? `<p class="muted" id="rf-vbusy" role="status" aria-live="polite">Making your video smaller to upload… ${f.vbusy}%</p>` : vd ? `<span class="rvd"><video src="${vd.url}" controls playsinline preload="metadata" aria-label="The video you’re adding"></video><span class="muted">${vd.secs.toFixed(1)} seconds</span><button class="lnk" data-rev="unvid" aria-label="Remove the video">Remove</button></span>` : `<label class="fl" for="rf-vid">Add a video</label><input type="file" id="rf-vid" data-revvid accept="video/mp4,video/quicktime,video/webm">`}<p class="muted">Up to 20 seconds. Big videos are made smaller on your phone before they upload (this takes as long as the video). Videos show with your review for everyone to see; please only film the place and the night, not people who haven’t agreed.</p></div>` : "";
  let body;
  const v = s.visits.find(x=>x.id===f.vid), vTxt = v ? `${dayTxt(v.start)}, ${hm(v.start)}–${hm(v.conf)}` : "";
  if(f.step==="visit"){
    const rv = reviewable(f.k);
    body = `<h3>Which visit are you reviewing?</h3><p class="muted">${b.name}. These are your verified visits. Each one can be reviewed for 7 days.</p>${rv.length ? rv.map(x=>`<button class="card" data-rev="visit" data-id="${x.id}" style="text-align:left"><b>${dayTxt(x.start)}, ${hm(x.start)}–${hm(x.conf)}</b><br><span class="muted">Review by ${dayTxt(x.exp)}${x.venueDone ? " · venue already reviewed" : ""}</span></button>`).join("") : `<p>You don’t have a verified visit here left to review.</p>`}<button data-rev="close">Cancel</button>`;
  }
  else if(f.step==="choose") body = `<h3>What would you like to review?</h3><p class="muted">${b.name} · your visit on ${vTxt}</p>${f.gb ? `<p class="tag" role="status">🤝 This visit was on your plan “${esc(f.gb.plan)}” and ${f.gb.attendees} of you made it here, so your review gets the group bonus: +${f.gb.pct}% points.</p>` : ""}${v && v.venueDone ? (myVenueRev(f.k) ? `<button data-revedit="${esc(myVenueRev(f.k).id)}">✏️ Edit your venue review</button><p class="muted">You’ve reviewed the venue for this visit. You can change it for 7 days after posting.</p>` : `<button disabled>Venue (already reviewed for this visit)</button>`) : `<button class="cta" data-rev="venue">Venue</button>`}<button class="cta" data-rev="ent">Entertainment</button><button data-rev="vback">Back</button>`;
  else if(f.step==="ent"){
    const ta = v ? visitActs(v).filter(a=>!v.actsDone.includes(a)) : [];
    const missed = v ? visitActsOn(v).filter(a=>!visitActs(v).includes(a)) : [];
    if(!ta.length && missed.length) body = `<h3>Entertainment</h3><p>${esc(missed.map(a=>acts.find(x=>x.id===a).name).join(" and "))} ${missed.length > 1 ? "were" : "was"} on at ${b.name} that night, but this stay doesn’t cover the show, so you can’t review it.</p><p class="muted">${v.auto ? "The app didn’t see you at the bar while the show was on." : "You checked in by hand before the show started, so this stay doesn’t count for it."} To review a show, check in while it’s on, or use automatic checking in the Android app and stay while it’s on.</p><button class="cta" data-rev="back">Back</button><button data-rev="close">Close</button>`;
    else if(!ta.length) body = `<h3>Entertainment</h3><p>${v && visitActs(v).length ? "You’ve already reviewed the entertainment for this visit." : `There was no scheduled entertainment at ${b.name} on the night of your visit, so there’s nothing to review. You can only review shows you were here for.`}</p><button class="cta" data-rev="back">Back</button><button data-rev="close">Close</button>`;
    else body = `<h3>Rate the entertainment</h3><p class="muted">Acts on at ${b.name} on the night of your visit</p><div class="chips">${ta.map(a=>`<button data-rev="pickact" data-id="${a}" class="${f.act===a?"on":""}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>${rate("show","Overall rating of the act")}${textBox}${photoBox}${videoBox}${f.err ? `<p role="alert" class="tag">${f.err}</p>` : ""}<button class="cta" data-rev="submit">Submit review</button><button data-rev="back">Back</button>`;
  } else body = `<h3>Rate the venue</h3><p class="muted">${b.name}. Rate each part of your visit from 1 to 5.</p>${ASP.map(a=>rate(a[0],a[1])).join("")}${textBox}${photoBox}${videoBox}${f.err ? `<p role="alert" class="tag">${f.err}</p>` : ""}<button class="cta" data-rev="submit">Submit review</button><button data-rev="back">Back</button>`;
  return `<div class="modal" id="rfm" role="dialog" aria-modal="true" aria-label="Leave a review"><div class="card" id="rfc" style="max-height:88vh;overflow:auto">${body}</div></div>`;
}
// Does a review of this visit get a plan's group bonus? (143)
async function loadGroupBonus(f){
  const vis = s.visits.find(x=>x.id===f.vid); if(!vis || !sb || !s.acct) return;
  const night = new Date(vis.start - 6*3600e3).toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"});
  const {data, error} = await sb.rpc("my_group_bonus", {p_venue:f.k, p_date:night});
  if(!error && data && data.pct && s.rf===f && f.vid===vis.id){ f.gb = data; redrawRF(); }
}
function redrawRF(){
  const old = document.getElementById("rfm"); if(!old){ render(true); return; }
  const top = document.getElementById("rfc").scrollTop;
  old.outerHTML = rfHtml();
  const nc = document.getElementById("rfc"); if(nc) nc.scrollTop = top;
}
app.addEventListener("click", e=>{
  const fi = e.target.closest("[data-fbi]");
  if(fi){ fbImportAct(fi.dataset.fbi, fi.dataset.id); return; }
  const fv = e.target.closest("[data-fbv]");
  if(fv){ fbVerifyStart(fv.dataset.fbv, fv.dataset.id); return; }
  const ib = e.target.closest("[data-ids]");
  if(ib){ const a = ib.dataset.ids, p = ib.dataset.p;
    if(a==="link") linkProvider(p); else if(a==="unlink") unlinkProvider(p);
    else { s.idsAsk = a==="ask" ? p : null; render(true); }
    return; }
  const tl = e.target.closest("[data-tlog]");
  if(tl){ if(tl.dataset.tlog==="clear"){ try{ localStorage.removeItem("cn-tlog"); }catch(err){} } render(true); const d = document.getElementById("tlog"); if(d) d.open = true; return; }
  const c = e.target.closest("[data-ci]"), r = e.target.closest("[data-rev]"), p = e.target.closest("[data-ptab]");
  if(p){ s.ptab = p.dataset.ptab; render(true); return; }
  if(c){
    const k = s.id, act = c.dataset.ci;
    if(!s.acct){ goLogin(); return; }
    if(act==="cancel"){ s.ciChoice = null; render(true); return; }
    if(act==="cishowwait"){ s.ciShow = null; s.ciChoice = null; render(true); return; }
    if(act==="toauto"){ const v = openVisit(k); s.ciShow = null; render(true);
      if(v) trackBegin(v, k).then(ok=>{ if(ok){ NOTES.trackOn = ["Checking automatically", `We’ll confirm your stay at ${bars[k].name} by ourselves and keep checking you’re here during the show.`]; s.note = "trackOn"; } render(true); });
      return; }
    // Checking in or confirming by hand on a show night: explain first that it won't cover the show
    const byHand = act==="start" && (c.dataset.mode==="manual" || !CAN_TRACK);
    if(byHand && !c.dataset.sure && showsNotStarted(k).length){ s.ciShow = {k, act}; s.ciChoice = null; render(true); return; }
    s.ciShow = null;
    if(act==="checkout"){
      const v = s.visits.find(x=>x.bar===k && !x.left && (x.id===(s.track && s.track.visit) || !x.conf)); if(!v){ render(true); return; }
      if(!confirm(v.conf ? "Check out now? Your stay stays verified and ends now." : "Check out now? This check-in won’t count as a verified visit.")) return;
      c.disabled = true;
      sb.rpc("check_out", {p_visit:v.id}).then(({data, error})=>{
        if(error){ c.disabled = false; s.note = "visitErr"; render(true); return; }
        if(v.conf){ v.left = Date.now(); NOTES.checkedOut = ["Checked out", `Your stay at ${bars[k].name} is verified and ended at ${hm(Date.now())}${data && data.minutes ? `, after ${data.minutes} minutes` : ""}. You can still review it for 7 days.`]; }
        else { s.visits = s.visits.filter(x=>x!==v); NOTES.checkedOut = ["Checked out", `You’ve checked out of ${bars[k].name}. This check-in won’t count as a verified visit.`]; }
        if(s.track && s.track.visit===v.id) trackStop("user", "checkedOut"); else { s.note = "checkedOut"; render(true); }
      });
      return;
    }
    if(act==="manual" || act==="stop"){
      const t = s.track; if(!t){ render(true); return; }
      c.disabled = true;
      sb.rpc("set_visit_auto", {p_visit:t.visit, p_on:false}).then(({error})=>{
        const v = s.visits.find(x=>x.id===t.visit);
        if(act==="manual" && v) v.auto = false;
        if(act==="stop" && v){ v.left = Date.now(); NOTES.trackStopped = ["Stopped checking", "We’ve stopped checking your location. Your stay is still verified, and your review will show how long you stayed until now."]; }
        trackStop("user", error ? "visitErr" : act==="stop" ? "trackStopped" : null);
      });
      return;
    }
    if(act==="start" && CAN_TRACK && !c.dataset.mode){ s.ciChoice = k; render(true); return; }
    s.ciChoice = null;
    if(!BPOS[k]){ s.note = "locNone"; render(true); return; }
    if(!navigator.geolocation){ s.note = "locDenied"; render(true); return; }
    c.disabled = true; c.textContent = "Checking your location…";
    // The position goes to the server only to compare it with the venue's; it isn't stored anywhere.
    getFix(async p => {
      const pos = {p_lat:p.coords.latitude, p_lng:p.coords.longitude, p_acc:p.coords.accuracy || 0, p_mock:!!p.mock, p_device:DEVICE};
      if(act==="start"){
        const {data, error} = await sb.rpc("start_visit", {p_venue:k, ...pos});
        if(error) s.note = /not_here/.test(error.message) ? "locFar" : /too_many/.test(error.message) ? "visitMany" : /poor_accuracy/.test(error.message) ? "locPoor" : /beta_code_required/.test(error.message) ? "betaNeed" : /checkins_blocked/.test(error.message) ? "visitBlocked" : "visitErr";
        else { const row = (data || [])[0]; if(row && !s.visits.some(v=>v.id===row.id)) s.visits.unshift({id:row.id, bar:k, start:Date.parse(row.started_at), conf:0, exp:0, venueDone:false, actsDone:[]}); s.note = "checkin";
          const v = row && s.visits.find(x=>x.id===row.id);
          if(v && c.dataset.mode==="auto"){ if(await trackBegin(v, k)){ NOTES.trackOn = ["Checked in", `You’re checked in at ${bars[k].name}. We’ll confirm your stay automatically at about ${hm(v.start + VISIT_WAIT)}. You don’t need to do anything else.`]; s.note = "trackOn"; } } }
      } else {
        const v = openVisit(k); if(!v){ render(true); return; }
        const {data, error} = await sb.rpc("confirm_visit", {p_visit:v.id, ...pos});
        if(error){
          s.note = /not_here/.test(error.message) ? "visitLeft" : /too_late|unknown_visit/.test(error.message) ? "visitLate" : /too_soon/.test(error.message) ? "visitSoon" : /checkins_blocked/.test(error.message) ? "visitBlocked" : "visitErr";
          if(s.note==="visitLate") s.visits = s.visits.filter(x=>x!==v);
        } else {
          v.conf = Date.now(); v.exp = Date.parse(data);
          NOTES.visitOk = ["Thank you for taking part!", `Your visit to ${bars[k].name} is verified. You can leave a review for this visit any time in the next 7 days, until ${new Date(v.exp).toLocaleDateString("en-GB",{weekday:"long", day:"numeric", month:"long"})} at ${hm(v.exp)}. Tap “Write a review” on this page whenever you’re ready. Your location was only used for this check and hasn’t been stored. It’s also a new stamp in your Night Out Passport, worth 2 points (plus a 3-point bonus if it’s your first visit here).`];
          s.note = "visitOk"; Promise.all([loadPassport(), loadMission(), loadVNotes(), loadCollection()]).then(()=>{ if(s.view==="bar" && s.id) barExtras(s.id, true); render(true); });
        }
      }
      render(true);
    }, err => { s.note = err && err.code===1 ? "locDenied" : "locFail"; render(true); });
    return;
  }
  if(!r || s.view!=="bar") return;
  const f = s.rf, v = r.dataset.rev;
  if(v==="open"){ if(!s.acct){ goLogin(); return; } if(ownsBar(s.id)){ s.note = "ownReview"; render(true); return; } if(!s.acct.username){ s.note = "needName"; render(true); return; } s.rf = {k:s.id, step:"visit", vid:null, r:{}, text:"", act:null, as:"name", err:""}; render(true); return; }
  if(!f) return;
  if(v==="close"){ s.rf = null; render(true); }
  else if(v==="visit"){ f.vid = r.dataset.id; f.step = "choose"; f.r = {}; f.act = null; f.err = ""; f.gb = null; redrawRF(); loadGroupBonus(f); }
  else if(v==="vback"){ f.step = "visit"; f.err = ""; redrawRF(); }
  else if(v==="venue"){ f.step = "venue"; f.err = ""; redrawRF(); }
  else if(v==="ent"){ f.step = "ent"; f.err = ""; redrawRF(); }
  else if(v==="back"){ f.step = "choose"; f.err = ""; redrawRF(); }
  else if(v==="rate"){ f.r[r.dataset.asp] = +r.dataset.val; f.err = ""; redrawRF(); }
  else if(v==="pickact"){ f.act = r.dataset.id; f.err = ""; redrawRF(); }
  else if(v==="unpic"){ (f.pics || []).splice(+r.dataset.i, 1); redrawRF(); }
  else if(v==="unvid"){ if(f.video) URL.revokeObjectURL(f.video.url); f.video = null; redrawRF(); }
  else if(v==="submit"){
    if(f.busy) return;
    const vis = s.visits.find(x=>x.id===f.vid); if(!vis){ f.step = "visit"; redrawRF(); return; }
    const st = new Date(vis.start), dur = Math.min(720, Math.max(30, Math.ceil((vis.conf-vis.start)/60000)));
    let kind, target, rating, aspects = null;
    if(f.step==="venue"){
      if(ASP.some(a=>!f.r[a[0]])){ f.err = "Please rate every item from 1 to 5."; redrawRF(); return; }
      kind = "venue"; target = f.k; rating = Math.round(ASP.reduce((t,a)=>t+f.r[a[0]],0)/ASP.length*10)/10; aspects = {...f.r};
    } else {
      if(!f.act){ f.err = "Choose which act you saw."; redrawRF(); return; }
      if(!f.r.show){ f.err = "Please give the act a rating from 1 to 5."; redrawRF(); return; }
      kind = "act"; target = f.act; rating = f.r.show;
    }
    if(!sb || !s.acct){ goLogin(); return; }
    const text = (f.text || "").trim(), shown = "name";
    f.busy = true; r.disabled = true; r.textContent = "Saving…";
    sb.rpc("submit_visit_review", {p_visit:vis.id, p_kind:kind, p_target:target, p_rating:rating, p_aspects:aspects, p_body:text, p_shown_as:shown}).then(({data, error})=>{
      f.busy = false;
      if(error){ f.err = REVERR[(error.message || "").trim()] || "We couldn’t save your review. Please check your connection and try again."; redrawRF(); return; }
      if((f.pics || []).length) addRevPhotos(data, f.pics);
      if(f.video) addRevVideo(data, f.video);
      reviews.push({id:data, kind, key:target, bar:f.k, date:isoOf(st), h:st.getHours(), m:st.getMinutes(), dur, slot:slotOf(st.getHours()), rating, aspects, text, user:shown==="name" ? pubName(s.acct) : "A Cyprus Nights member", uid:s.acct.id, ts:Date.now(), mine:true});
      _ri.n = -1;
      if(kind==="venue") vis.venueDone = true; else vis.actsDone.push(target);
      s.rf = null; s.ptab = f.step==="ent" ? "schedule" : "reviews"; s.note = "reviewed";
      render(false); Promise.all([loadPassport(), loadMission(), loadVNotes(), loadCollection(), loadReviews()]).then(()=>{ if(s.view==="bar" && s.id) barExtras(s.id, true); render(true); });
    });
  }
});
// Uploads a review's photos to your own folder, then attaches them. The review is already saved, so a failure here only loses the photos.
async function addRevPhotos(rid, pics){
  try{
    const paths = [];
    for(const u of pics){
      const path = "review/" + s.acct.id + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2,8) + ".jpg";
      const {error} = await sb.storage.from("pics").upload(path, dataBlob(u), {contentType:"image/jpeg", upsert:false});
      if(error) throw error; paths.push(path);
    }
    const {error} = await sb.rpc("add_review_photos", {p_review:rid, p_paths:paths});
    if(error) throw error;
    await loadRevPhotos(); render(true);
  }catch(err){ console.error("review photos", err); toolNote("Photos not added", /row-level security/i.test((err && err.message) || "") ? "Your review is saved, but you’ve added a lot of photos, so these couldn’t be uploaded." : "Your review is saved, but its photos couldn’t be uploaded. Please check your connection."); }
}
// Uploads a review's video to your own folder in the review-video store, then attaches it
async function addRevVideo(rid, v){
  try{
    const ext = /quicktime/.test(v.file.type) ? "mov" : /webm/.test(v.file.type) ? "webm" : "mp4";
    const path = s.acct.id + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2,8) + "." + ext;
    toolNote("Uploading your video", "Your review is saved. The video is uploading now; keep the app open for a moment.");
    const {error} = await sb.storage.from("review-video").upload(path, v.file, {contentType:v.file.type || "video/mp4", upsert:false});
    if(error) throw error;
    const {error:e2} = await sb.rpc("add_review_video", {p_review:rid, p_path:path, p_seconds:Math.round(v.secs * 10) / 10});
    if(e2){ await sb.storage.from("review-video").remove([path]); throw e2; }
    URL.revokeObjectURL(v.url); await loadRevVideos(); toolNote("Video added", "Your video is up on your review."); render(true);
  }catch(err){ console.error("review video", err); toolNote("Video not added", /too_long/.test((err && err.message) || "") ? "Your review is saved, but the video is longer than 20 seconds." : /row-level security/i.test((err && err.message) || "") ? "Your review is saved, but you’ve added a lot of videos, so this one couldn’t be uploaded." : "Your review is saved, but the video couldn’t be uploaded. Please check your connection and try again."); }
}
// Reads a chosen video's length in the browser before it's uploaded
const videoSecs = file => new Promise((ok, bad)=>{ const u = URL.createObjectURL(file), v = document.createElement("video"); v.preload = "metadata"; v.muted = true;
  v.onloadedmetadata = () => { const d = v.duration; if(!isFinite(d)){ v.currentTime = 1e6; v.ontimeupdate = () => { v.ontimeupdate = null; ok([v.duration, u]); }; } else ok([d, u]); };
  v.onerror = () => { URL.revokeObjectURL(u); bad(new Error("unreadable")); }; v.src = u; });
/* Making review videos smaller on the phone before upload (dev note 29, 22 Dec 2026)
   Phone cameras record 20 seconds at 30-50 MB; the free plan has 1 GB of file storage in all. A video over VID_KEEP
   is replayed once into a canvas at most 720 px on its long side and recorded again at ~1.6 Mbit/s (about 4-5 MB for
   20 seconds), with its sound. It takes as long as the video plays, so the form shows progress. If the browser can't
   do it, the original is used when it is under the store's limit (VID_MAX, set on the review-video bucket too). */
const VID_KEEP = 6 * 1024 * 1024, VID_MAX = 15 * 1024 * 1024;
function shrinkVideo(file, secs, onPct){
  return new Promise((ok, bad)=>{
    if(!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return bad(new Error("unsupported"));
    const mime = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(m=>MediaRecorder.isTypeSupported(m));
    if(!mime) return bad(new Error("unsupported"));
    const u = URL.createObjectURL(file), v = document.createElement("video");
    v.src = u; v.playsInline = true; v.preload = "auto";
    v.onerror = ()=>{ URL.revokeObjectURL(u); bad(new Error("unreadable")); };
    v.onloadedmetadata = async ()=>{
      try{
        const k = Math.min(1, 720 / Math.max(v.videoWidth || 720, v.videoHeight || 720));
        const cv = document.createElement("canvas"); cv.width = Math.round((v.videoWidth || 720) * k / 2) * 2; cv.height = Math.round((v.videoHeight || 1280) * k / 2) * 2;
        const ctx = cv.getContext("2d"), st = cv.captureStream(30);
        let ac = null;
        try{ ac = new (window.AudioContext || window.webkitAudioContext)(); const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination(); src.connect(dst); dst.stream.getAudioTracks().forEach(tr=>st.addTrack(tr)); }catch(_){ ac = null; } // no sound track: still a video
        const rec = new MediaRecorder(st, {mimeType:mime, videoBitsPerSecond:1600000, audioBitsPerSecond:96000}), parts = [];
        rec.ondataavailable = e=>{ if(e.data && e.data.size) parts.push(e.data); };
        rec.onstop = ()=>{ URL.revokeObjectURL(u); if(ac) ac.close(); const type = mime.split(";")[0]; ok(new File(parts, "review." + (type==="video/mp4" ? "mp4" : "webm"), {type})); };
        let raf = 0; const draw = ()=>{ ctx.drawImage(v, 0, 0, cv.width, cv.height); onPct && onPct(Math.min(99, Math.round(100 * v.currentTime / (secs || v.duration || 20)))); if(!v.ended) raf = requestAnimationFrame(draw); };
        v.onended = ()=>{ cancelAnimationFrame(raf); setTimeout(()=>rec.stop(), 150); };
        rec.start(1000); await v.play(); draw();
      }catch(err){ URL.revokeObjectURL(u); bad(err); }
    };
  });
}
app.addEventListener("change", async e=>{
  const t = e.target; if(!t.dataset || !("revvid" in t.dataset) || !s.rf || !t.files || !t.files[0]) return;
  const f = s.rf; let file = t.files[0]; t.value = "";
  if(file.size > 200 * 1024 * 1024){ f.err = "That video is too big to use. Try a shorter clip."; redrawRF(); return; }
  let got = null; try{ got = await videoSecs(file); }catch(_){ got = null; }
  if(!got || !isFinite(got[0])){ if(got) URL.revokeObjectURL(got[1]); f.err = "That video couldn’t be read. Please try an MP4 or a video from your phone’s camera."; redrawRF(); return; }
  if(got[0] > 20.5){ URL.revokeObjectURL(got[1]); f.err = `That video is ${Math.round(got[0])} seconds long. Videos can be up to 20 seconds; trim it on your phone first.`; redrawRF(); return; }
  if(file.size > VID_KEEP){
    f.err = ""; f.vbusy = 0; redrawRF();
    try{
      const small = await shrinkVideo(file, got[0], pct=>{ if(f.vbusy !== pct){ f.vbusy = pct; const el = document.getElementById("rf-vbusy"); if(el) el.textContent = `Making your video smaller to upload… ${pct}%`; } });
      if(small && small.size > 0 && small.size < file.size){ URL.revokeObjectURL(got[1]); file = small; got[1] = URL.createObjectURL(small); }
    }catch(err){ console.warn("video shrink", err); }
    delete f.vbusy;
  }
  if(file.size > VID_MAX){ URL.revokeObjectURL(got[1]); f.err = "That video is still too big after making it smaller. Try recording at a lower quality, or a shorter clip."; }
  else { f.video = {file, url:got[1], secs:got[0]}; f.err = ""; }
  redrawRF();
});
// Videos on reviews (unlocked with points). Anyone can see them.
const REV_VIDEOS = {};
const videoUrl = path => sb ? sb.storage.from("review-video").getPublicUrl(path).data.publicUrl : "";
async function loadRevVideos(){
  if(!sb) return;
  const {data, error} = await allRows(()=>sb.from("review_videos").select("id,review_id,path,seconds").order("id"));
  if(error){ console.error("review videos failed", error); return; }
  for(const k in REV_VIDEOS) delete REV_VIDEOS[k];
  (data || []).forEach(x=>{ REV_VIDEOS[x.review_id] = x; });
}
const revVideoHtml = r => { const x = REV_VIDEOS[r.id]; if(!x) return "";
  const canDel = s.acct && (r.uid===s.acct.id || s.acct.admin);
  return `<span class="rvd"><video src="${esc(videoUrl(x.path))}" controls playsinline preload="metadata" aria-label="Video from this review, ${(+x.seconds).toFixed(0)} seconds"></video>${canDel ? `<button class="lnk" data-rvd="${x.id}" aria-label="Remove the video">Remove video</button>` : ""}</span><br>`; };
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-rvd]"); if(!b || !sb || !s.acct) return;
  if(!confirm("Remove this video from the review?")) return;
  b.disabled = true;
  const {data, error} = await sb.rpc("remove_review_video", {p_id:b.dataset.rvd});
  if(error){ toolNote("Not removed", "The video couldn’t be removed. Please try again."); b.disabled = false; return; }
  if(data) await sb.storage.from("review-video").remove([data]);
  await loadRevVideos(); render(true);
});
// Shrinks a photo in the browser so it uploads quickly (and stays under the 2 MB limit)
function shrinkPhoto(file){
  return new Promise((ok, bad)=>{
    const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => {
      for(const [side, q] of [[1600,.82],[1280,.72],[1000,.65]]){
        const k = Math.min(1, side/Math.max(im.width, im.height)), c = document.createElement("canvas");
        c.width = Math.round(im.width*k); c.height = Math.round(im.height*k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        const u = c.toDataURL("image/jpeg", q); if(u.length < 2.5e6){ ok(u); return; }
      }
      bad(new Error("too_big")); }; im.onerror = bad; im.src = rd.result; };
    rd.onerror = bad; rd.readAsDataURL(file);
  });
}
app.addEventListener("change", async e=>{
  const t = e.target; if(!t.dataset || !("revpics" in t.dataset) || !s.rf || !t.files) return;
  const f = s.rf, lim = !featOn("review_photos") ? 0 : ownsItem("photos:4") ? 4 : ownsItem("photos:1") ? 1 : 0; f.pics = f.pics || [];
  for(const file of [...t.files]){
    if(f.pics.length >= lim){ f.err = lim===1 ? "You can add 1 photo to each review." : "You can add up to 4 photos to each review."; break; }
    try{ f.pics.push(await shrinkPhoto(file)); f.err = ""; }catch(_){ f.err = "That photo couldn’t be read. Please try a JPEG or PNG."; }
  }
  redrawRF();
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-rph]"); if(!b || !sb || !s.acct) return;
  if(!confirm("Remove this photo from the review?")) return;
  b.disabled = true;
  const {data, error} = await sb.rpc("remove_review_photo", {p_id:b.dataset.rph});
  if(error){ toolNote("Not removed", "The photo couldn’t be removed. Please try again."); b.disabled = false; return; }
  if(data) await sb.storage.from("pics").remove([data]);
  await loadRevPhotos(); render(true);
});
/* ===== Beta label, feedback prompt and "Buy Cyprus Nights a pint" ===== */
// Your donation page. Leave it empty to hide the pint button everywhere.
const DONATE_URL = "https://buymeacoffee.com/CyprusNights";
const pintBtn = cls => DONATE_URL ? `<a class="${cls || "pintbtn"}" href="${DONATE_URL}" target="_blank" rel="noopener">🍺 Buy Cyprus Nights a pint</a>` : "";
const betaBar = () => `<div class="betabar"><span class="beta-tag" title="Cyprus Nights is new and still being built">Beta</span><span class="sr-only">Cyprus Nights is new and still being built.</span><span class="beta-links"><button class="lnk" data-rp="site" data-reason="suggestion">Tell us what you think</button><a class="lnk" href="testers.html">Tester guide</a></span></div>`;
// A one-off "how's it going?" prompt on the 4th day someone opens the app, then at most once a month if they say "later"
(function(){ try {
  const today = new Date().toISOString().slice(0, 10), days = JSON.parse(localStorage.getItem("cn-fb-days") || "[]");
  if(!days.includes(today)){ days.push(today); localStorage.setItem("cn-fb-days", JSON.stringify(days.slice(-10))); }
  const st = localStorage.getItem("cn-fb") || "", next = localStorage.getItem("cn-fb-next") || "";
  s.fbAsk = st!=="done" && days.length >= 4 && (!next || today >= next) && !location.search;
} catch(e){ s.fbAsk = false; } })();
const fbHtml = () => !s.fbAsk || s.welcome || s.un || s.rp || s.view==="login" || (s.acct && s.acct.needUsername) ? "" : `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="fb-h"><div class="card"><h3 id="fb-h">How’s Cyprus Nights so far?</h3>
  <p>You’re one of the first people using the app, so your thoughts really shape it. What’s great, what’s confusing, what’s missing? Even one line helps.</p>
  <div class="chips"><button class="cta" data-fb="give">Send feedback</button><button data-fb="later">Maybe later</button><button data-fb="never">Don’t ask again</button></div>
  ${DONATE_URL ? `<p class="muted" style="margin-top:12px">Enjoying it? It’s free and run by one person. ${pintBtn("lnk")}</p>` : ""}</div></div>`;
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-fb]"); if(!b) return; const v = b.dataset.fb;
  try { if(v==="later"){ const d = new Date(); d.setDate(d.getDate() + 30); localStorage.setItem("cn-fb-next", d.toISOString().slice(0, 10)); } else localStorage.setItem("cn-fb", "done"); } catch(err){}
  s.fbAsk = false; render(true);
  if(v==="give"){ const r = document.querySelector('.betabar [data-rp="site"]'); if(r) r.click(); }
});
const SITEFOOT = `<footer style="margin-top:32px;padding-top:16px;border-top:1px solid var(--line)"><p class="muted" style="display:flex;gap:0 16px;flex-wrap:wrap;align-items:center"><button class="lnk" data-wel="open" style="color:var(--accent-fg);font-weight:400;padding:0">How it works</button><a href="privacy.html" style="color:var(--accent-fg)">Privacy policy</a><a href="terms.html" style="color:var(--accent-fg)">Terms of service</a><button class="lnk" data-rp="site" style="color:var(--accent-fg);font-weight:400;padding:0">Report a problem</button><button class="lnk" data-rp="site" data-reason="suggestion" style="color:var(--accent-fg);font-weight:400;padding:0">Send feedback</button></p>${DONATE_URL ? `<p style="margin:10px 0 0">${pintBtn()}</p><p class="muted" style="margin:8px 0 0">Cyprus Nights is free and run by one person. A pint keeps it going; you get nothing in return but our thanks.</p>` : ""}</footer>`;
/* ===== Pages that load their own list =====
   late(key, load, what) is what such a page shows while it has no list yet. Drawing it starts the load, whether the page was just
   opened, reopened after a refresh or reached with Back. If the load fails or takes too long, the page says so with a "Try again"
   button instead of "Loading…" for ever, and tries again by itself when the connection comes back.
   load() keeps what it fetched in s and answers false when it couldn't. once() shares a load that is already on its way. */
const FLY = {}, LATE = {};
const once = (key, load) => FLY[key] || (FLY[key] = Promise.resolve().then(load).catch(err=>{ console.error(key + " couldn't be loaded", err); return false; }).finally(()=>{ delete FLY[key]; }));
function late(key, load, what){
  if(LATE[key]==="loaded") LATE[key] = "failed"; // it answered, but there's still nothing to show: don't ask again and again
  if(LATE[key]==="failed") return `<div role="alert"><p>⚠️ ${what[0].toUpperCase() + what.slice(1)} couldn’t be loaded. Please check your connection.</p><button data-late="${esc(key)}">Try again</button></div>`;
  if(!LATE[key]){ LATE[key] = "busy"; once(key, load).then(ok=>{ LATE[key] = ok===false ? "failed" : "loaded"; render(true); if(LATE[key]==="loaded") delete LATE[key]; }); }
  return `<p class="muted" role="status">Loading ${what}…</p>`;
}
/* ----- A page that isn't in the lists: a link, QR code or notification for a place, act or taxi that was merged into another one,
   taken off, or never there. The database remembers the first two (find_moved, migration 223): a merged one opens the page that was
   kept, anything else says plainly that it isn't listed. ----- */
const MISSING = {bar:k=>!bars[k], act:id=>!acts.some(a=>a.id===id), taxi:k=>!taxis[k]}, MOVED = {};
const pageGone = () => !!MISSING[s.view] && MISSING[s.view](s.id);
function followMove(){ // before a page is drawn: go to the kept page when we know there is one
  const r = pageGone() && MOVED[s.view + "|" + s.id]; if(!r || !r.to || MISSING[s.view](r.to)) return;
  const now = (s.view==="bar" ? bars[r.to] : s.view==="taxi" ? taxis[r.to] : acts.find(a=>a.id===r.to)).name;
  if(s.ciHi===s.id) s.ciHi = r.to;
  s.id = r.to; setTimeout(logViewOnce);
  if(r.name && fold(r.name)!==fold(now)) toolNote("It has a new page", `“${esc(r.name)}” is listed as <b>${now}</b> now, so we’ve opened that page.`);
}
function goneView(){
  const key = s.view + "|" + s.id, r = MOVED[key], kind = s.view==="bar" ? "venue" : s.view, what = {bar:"place", act:"act", taxi:"taxi firm"}[s.view], back = `<button class="back" data-back>← Back</button>`;
  if(!r) return back + late("gone:" + key, async()=>{ const {data, error} = await sb.rpc("find_moved", {p_kind:kind, p_id:String(s.id)}); if(error) return false; MOVED[key] = data || {}; }, "this page");
  return back + `<div class="card"><h1 style="font-size:22px;margin:0">${r.name ? `${esc(r.name)} isn’t listed any more` : `We can’t find this ${what}`}</h1>
    <p>${r.name ? (s.view==="act" ? "Acts are listed while they have shows, so it may come back when there’s a new one." : `This ${what} was taken off Cyprus Nights. It may have closed.`) : "The link may be incomplete, or it may have been taken off Cyprus Nights."}</p>
    <div class="chips"><button class="cta" data-search>🔍 Search</button><button data-go="map">Go to the map</button></div></div>`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-late]"); if(b){ delete LATE[b.dataset.late]; render(true); } });
window.addEventListener("online", ()=>{ const f = Object.keys(LATE).filter(k=>LATE[k]==="failed"); if(f.length){ f.forEach(k=>delete LATE[k]); render(true); } });
// The database answers with a code when it says no; no code means it couldn't be reached
const netErr = err => !(err && err.code);
// Each page remembers its scroll position for Back; dashboard pages count as separate pages (dev note 26)
const SCROLL_AT = {}; const pageKey = () => [s.tab, s.view || "", s.id || "", s.manage && s.manage===s.view + ":" + s.id ? "d/" + (s.dp || "") + "/" + (s.dst || "") : ""].join("|");
function render(keep){
  followMove();
  if(!keep && pageKey._last) SCROLL_AT[pageKey._last] = scrollY; // remember where you were on the page you’re leaving, for Back
  if(!keep) for(const k in LATE) if(LATE[k]==="failed") delete LATE[k]; // opening a page always tries again
  rpTrail();
  if(s.tab==="list") s.tab = s.ltab || "bars";
  if(LIST_TABS.includes(s.tab)) s.ltab = s.tab;
  if(s.tab==="cal"){ s.tab = "tonight"; } // the calendar now lives in the Events list
  document.body.classList.toggle("inner", !!s.view || !!s.pinning); document.body.classList.toggle("hasbot", s.view!=="login" && !s.pinning);
  // Keep the box you're typing in (and the phone keyboard) through background refreshes. What you typed since the last redraw wins (v isn't d);
  // if you haven't typed since, the box shows what the app put there now, so a message you've just sent leaves the box.
  const ae = document.activeElement, keepF = (keep || pageKey()===pageKey._last) && ae && ae.id && app.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) ? {id:ae.id, v:ae.value, d:ae.defaultValue, a:ae.selectionStart, b:ae.selectionEnd} : null;
  app.innerHTML = acctBar() + (pageGone() ? goneView() : s.view==="settings" ? settingsView() : s.view==="ptshelp" ? ptsHelpView() : s.view==="review" ? reviewView() : s.view==="leaders" ? leadersView() : s.view==="getapp" ? getAppView() : s.view==="nights" ? nightsView() : s.view==="night" ? nightView(s.id) : s.view==="shoppick" ? shopPickView() : s.view==="hof" ? hofView() : s.view==="find" ? findView() : s.view==="fixture" ? fixtureView(s.id) : s.view==="shop" ? shopView() : s.view==="member" ? memberView(s.id) : s.view==="bom" ? bomView() : s.view==="add" ? addView() : s.view==="addact" ? addActView() : s.view==="bar" ? barView(s.id) : s.view==="act" ? actView(s.id) : s.view==="taxi" ? taxiView(s.id) : s.view==="show" ? showView(s.id) : s.view==="plan" ? planView() : s.view==="myplan" ? myPlanView() : s.view==="search" ? searchView() : s.view==="splan" ? sharedPlanView() : s.view==="login" ? loginView() : s.view==="acct" ? acctView() : s.view==="biz" ? bizPicker() : s.tab==="tonight" ? tonightView() : s.tab==="sports" ? sportsView() : s.tab==="deals" ? dealsListView() : s.tab==="bars" ? barsList() : s.tab==="cal" ? calView() : s.tab==="acts" ? actsList() : s.tab==="admin" && s.acct && s.acct.admin ? adminView() : mapView()) + SITEFOOT + rfHtml() + ghHtml() + rpHtml() + noteHtml() + claimFormHtml() + vpopHtml() + kyHtml() + achHtml() + achShareHtml() + rcShareHtml() + fbHtml() + (s.mci ? mciHtml() : "") + (s.nm ? nightHtml() : "") + (s.dirAsk ? dirAskHtml() : "") + (s.revEdit ? revEditHtml() : s.allRev ? allRevHtml() : "") + (s.chat ? chatHtml() : "") + (s.bi ? biHtml() : "") + welcomeHtml() + betaHtml() + unHtml() + demoHtml() + botNav();
  if(!keep){ const back = s._back && SCROLL_AT[pageKey()]; window.scrollTo(0, back || 0); } s._back = false; pageKey._last = pageKey();
  if(keepF){ const el = document.getElementById(keepF.id); if(el){ if(el.value!==keepF.v && keepF.v!==keepF.d && el.type!=="file") el.value = keepF.v; try{ el.focus({preventScroll:true}); if(keepF.a!=null && el.setSelectionRange) el.setSelectionRange(keepF.a, keepF.b); }catch(_){} } }
  if(s.tab==="map" && !s.view) initMap();
  if(!keep && typeof logViewOnce==="function") logViewOnce();
}

/* ===== Bottom bar (22 Dec 2026): the main sections where phone users expect them. Map, What's on (the Events list),
   Sports, Deals and Me. Hidden while placing a pin and on the sign-in page. Uses the same data-go / data-acct
   buttons as the rest of the app, so nothing new handles the clicks. ===== */
function botNav(){
  if(s.view==="login" || s.pinning) return "";
  const me = s.view==="acct" || s.view==="settings" || s.view==="ptshelp";
  const on = k => !s.view && s.tab===k;
  const b = (attrs, on, icon, label, extra) => `<button ${attrs} class="${on ? "on" : ""}"${on ? ' aria-current="page"' : ""}><span class="bn-i" aria-hidden="true">${icon}</span><span class="bn-l">${label}</span>${extra || ""}</button>`;
  return `<nav class="botnav" aria-label="Main sections">${b('data-go="map"', on("map"), "🗺️", "Map")}${b('data-go="tonight"', on("tonight"), "🎶", "What’s on")}${b('data-go="sports"', on("sports"), "⚽", "Sports")}${b('data-go="deals"', on("deals"), "🍹", "Deals", s.acct ? "" : '<span class="sr-only"> (free account)</span>')}${s.acct ? b('data-acct="acct"', me, "👤", "Me") : b('data-acct="open"', false, "👤", "Sign in")}</nav>`;
}
