/* ===== Add business: pick a public place from OpenStreetMap ===== */
// Search uses Photon (OpenStreetMap data). The add-venue edge function looks the place
// up again on OpenStreetMap, so the type (bar, restaurant...) can't be faked here.
const AUTO_KINDS = ["bar","pub","nightclub","biergarten"];
const KIND_NAMES = {bar:"Bar", pub:"Pub", nightclub:"Nightclub", biergarten:"Beer garden", restaurant:"Restaurant", cafe:"Café", fast_food:"Fast food", kiosk:"Kiosk", hotel:"Hotel", ice_cream:"Ice cream shop", food_court:"Food court", casino:"Casino", theatre:"Theatre", events_venue:"Events venue", music_venue:"Music venue", bakery:"Bakery", convenience:"Shop", supermarket:"Supermarket"};
const kindName = v => KIND_NAMES[v] || (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g," ") : "Place");
s.ab = {q:"", res:null, state:"idle", sel:null, busy:false, msg:null, subs:null, mode:"search", pf:{name:"", kind:"", website:""}, pin:null, err:""};
const PIN_KINDS = [["bar","Bar"],["pub","Pub"],["nightclub","Nightclub"],["restaurant","Restaurant"],["cafe","Café"],["other","Something else"]];
let abTimer = 0, abSeq = 0;
async function abSearch(q){
  const seq = ++abSeq, ab = s.ab;
  if(q.trim().length<3){ ab.res = null; ab.state = "idle"; abPaint(); return; }
  ab.state = "searching"; abPaint();
  try{
    const u = new URL("https://photon.komoot.io/api/");
    u.search = new URLSearchParams({q, limit:"12", lang:"en", bbox:"32.2,34.55,34.6,35.7", lat:String(s.user.lat), lon:String(s.user.lng)}).toString();
    const r = await fetch(u); if(!r.ok) throw new Error(r.status);
    const j = await r.json(); if(seq!==abSeq) return;
    ab.res = (j.features || []).map(f=>({p:f.properties || {}, c:f.geometry && f.geometry.coordinates})).filter(x=>x.p.name && x.p.osm_id && /^[NWR]$/.test(x.p.osm_type || "") && (x.p.countrycode || "").toUpperCase()==="CY")
      .map(({p,c})=>({ref:p.osm_type + p.osm_id, name:p.name, key:p.osm_key, kind:p.osm_value, where:[[p.housenumber, p.street].filter(Boolean).join(" "), p.district || p.locality || p.city || p.county].filter(Boolean).join(", ")}));
    ab.state = "done";
  }catch(err){ if(seq!==abSeq) return; ab.res = null; ab.state = "error"; }
  abPaint();
}
const abResultsHtml = () => {
  const ab = s.ab;
  if(ab.state==="searching") return `<p class="muted" role="status">Searching…</p>`;
  if(ab.state==="error") return `<p class="muted" role="status">Search isn’t available right now. Please try again in a moment.</p>`;
  if(!ab.res) return `<p class="muted">Type at least 3 letters of the place’s name.</p>`;
  if(!ab.res.length) return `<p class="muted" role="status">No places found with that name. Try a shorter or different spelling.</p>`;
  return `<p class="sr-only" role="status">${ab.res.length} places found</p>` + ab.res.map((x,i)=>`<button class="card" data-abpick="${i}" style="text-align:left;width:100%"><b>${esc(x.name)}</b><br><span class="muted">${esc(kindName(x.kind))}${x.where ? " · " + esc(x.where) : ""}</span></button>`).join("");
};
function abPaint(){ const el = document.getElementById("abres"); if(el) el.innerHTML = abResultsHtml(); }
async function loadMySubs(){
  if(!sb || !s.acct) return;
  const {data} = await sb.from("venue_submissions").select("name,category,status,venue_id,created_at").order("created_at", {ascending:false}).limit(20);
  s.ab.subs = data || [];
}
// Dev note 4: the person suggesting can fill in what they know. Where OpenStreetMap already has a detail, that one is kept.
// What they type is marked in Admin as entered by them, so it gets double-checked.
const exBlank = () => ({website:"", phone:"", hours:"", facebook:"", instagram:"", bio:""});
const exFields = (pin) => { const x = s.ab.ex || (s.ab.ex = exBlank()), f = (k, label, type, ph, extra) => `<label class="fl" for="abx-${k}">${label}</label><input id="abx-${k}" type="${type}" data-abx="${k}" value="${esc(x[k])}" placeholder="${ph}" autocomplete="off" ${extra || ""}>`;
  return `<details class="abx"${Object.values(x).some(Boolean) ? " open" : ""}><summary><b>Fill in what you know (optional)</b></summary>
    <p class="muted">${pin ? "" : "We fill in what we can from OpenStreetMap, but it’s often missing opening hours or contact details. "}Anything you add here helps it get approved sooner: a suggestion with missing details is less likely to be approved. We check everything before it goes live.</p>
    ${pin ? "" : f("website", "Website", "url", "https://", 'inputmode="url" maxlength="300"')}
    ${f("phone", "Phone", "tel", "+357 …", 'inputmode="tel" maxlength="40"')}
    ${f("hours", "Opening hours", "text", "For example: every day 18:00 to 02:00, closed Mondays", 'maxlength="200"')}
    ${f("facebook", "Facebook page", "url", "https://facebook.com/…", 'inputmode="url" maxlength="300"')}
    ${f("instagram", "Instagram", "url", "https://instagram.com/…", 'inputmode="url" maxlength="300"')}
    <label class="fl" for="abx-bio">A few words about it</label><textarea id="abx-bio" data-abx="bio" rows="3" maxlength="1000" placeholder="What’s it like? Live music, sports, cocktails…">${esc(x.bio)}</textarea></details>`; };
const exBody = () => { const x = s.ab.ex || exBlank(), u = v => v.trim() && !/^https?:\/\//i.test(v.trim()) ? "https://" + v.trim() : v.trim();
  return {website:u(x.website), phone:x.phone.trim(), hours:x.hours.trim(), bio:x.bio.trim(), links:[u(x.facebook), u(x.instagram)].filter(Boolean)}; };
app.addEventListener("input", e=>{ const k = e.target.dataset && e.target.dataset.abx; if(k){ (s.ab.ex || (s.ab.ex = exBlank()))[k] = e.target.value; } });
const SUBSTATE = {pending:"Waiting for review", approved:"On the map", rejected:"Not added"};
function addView(){
  const back = `<button class="back" data-back>← Back</button>`, intro = `<div><h1>Add business</h1><p class="muted">Add a bar you like, or your own. Find it by name and pick it from the list of public places on OpenStreetMap.</p></div>`;
  if(!s.acct) return back + intro + `<div class="card"><p>Please sign in to add a business.</p><button class="cta" data-acct="open">Sign in</button></div>`;
  const ab = s.ab, x = ab.sel;
  const msg = ab.msg && !ab.msg.err ? `<div class="card" role="status" style="border-color:var(--accent)"><p>${ab.msg.text}</p>${ab.msg.bar && bars[ab.msg.bar] ? `<button data-bar="${ab.msg.bar}">Open ${esc(bars[ab.msg.bar].name)}</button>` : ""}</div>` : "";
  const pick = x ? `<div class="card"><h3>${esc(x.name)}</h3><p class="muted">${esc(kindName(x.kind))}${x.where ? " · " + esc(x.where) : ""}</p><p class="muted">We check every suggestion before it goes on the map.</p>${exFields(false)}${ab.msg && ab.msg.err ? `<p role="alert" class="tag">${ab.msg.text}</p>` : ""}<div class="chips"><button class="cta" data-abadd ${ab.busy?"disabled":""}>${ab.busy ? "Adding…" : "Add to Cyprus Nights"}</button><button data-abcancel>Choose another</button></div></div>` : "";
  const pf = ab.pf, pinForm = `<div class="card"><h3>Drop a pin</h3><p class="muted">For places that aren’t on OpenStreetMap. Places added with a pin are always checked before they go on the map.</p>
    <label for="pfname">Name of the place</label><input id="pfname" data-pf="name" autocomplete="off" value="${esc(pf.name)}">
    <label for="pfkind">What kind of place is it?</label><select id="pfkind" data-pf="kind"><option value="">Choose…</option>${PIN_KINDS.map(k=>`<option value="${k[0]}" ${pf.kind===k[0]?"selected":""}>${k[1]}</option>`).join("")}</select>
    <label for="pfweb">Website (optional)</label><input id="pfweb" type="url" data-pf="website" placeholder="https://" autocomplete="off" value="${esc(pf.website)}">
    ${exFields(true)}
    <p style="margin-top:12px">${ab.pin ? `<b>Pin placed.</b> <span class="muted">${ab.pin.lat.toFixed(5)}, ${ab.pin.lng.toFixed(5)}</span>` : `<span class="muted">No pin placed yet.</span>`}</p>
    <div class="chips"><button data-abpin="place">${ab.pin ? "Move the pin" : "Place the pin on the map"}</button></div>
    ${ab.err ? `<p role="alert" class="tag">${ab.err}</p>` : ""}
    <div class="chips"><button class="cta" data-abpin="send" ${ab.busy?"disabled":""}>${ab.busy ? "Sending…" : "Send for review"}</button><button data-abpin="back">Search instead</button></div></div>`;
  const search = x ? "" : ab.mode==="pin" ? pinForm : `<div class="card"><label for="abq">Name of the place</label><input type="search" id="abq" autocomplete="off" placeholder="For example, The Rose Pub" value="${esc(ab.q)}"><div id="abres" aria-live="polite">${abResultsHtml()}</div><p class="muted">Results are public places from OpenStreetMap, nearest to the blue map marker first. </p><button class="lnk" data-abpin="start">Can’t find it? Drop a pin instead</button></div>`;
  const subs = ab.subs && ab.subs.length ? `<div class="card"><h3>Places you’ve added</h3>${ab.subs.map(r=>`<div class="row"><span>${r.venue_id && bars[r.venue_id] ? `<button class="lnk" data-bar="${r.venue_id}">${esc(r.name)}</button>` : esc(r.name)}<br><span class="muted">${SUBSTATE[r.status] || r.status}</span></span></div>`).join("")}</div>` : "";
  return back + intro + msg + pick + search + subs + `<p class="muted">Map data © OpenStreetMap contributors. Search by Photon.</p>`;
}
const ADDERR = {sign_in_required:"Please sign in again to add a business.", too_many:"You’ve added a lot of places today. Please try again tomorrow.", not_found:"OpenStreetMap couldn’t find that place any more. Please search again.", outside_cyprus:"That place isn’t in Cyprus.", no_name:"That place has no name on OpenStreetMap, so it can’t be added.", osm_unavailable:"OpenStreetMap isn’t answering right now. Please try again in a moment."};
async function abSubmit(){
  const ab = s.ab, x = ab.sel; if(!x || ab.busy) return;
  if(!sb || !s.acct){ goLogin(); return; }
  ab.busy = true; render(true);
  let out = null, code = "";
  try{
    const {data, error} = await sb.functions.invoke("add-venue", {body:{osm_ref:x.ref, extra:exBody()}});
    if(error){ try{ code = ((await error.context.json()) || {}).error || ""; }catch(e2){} } else out = data;
  }catch(err){}
  ab.busy = false;
  if(!out){ ab.msg = {err:true, text: ADDERR[code] || "Something went wrong and the place wasn’t added. Please try again."}; render(true); return; }
  const nm = esc(out.name || x.name);
  if(out.venue_id && !bars[out.venue_id]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", out.venue_id).maybeSingle(); if(v) addVenueRow(v); }
  ab.msg = out.status==="approved" ? {text:`Thanks! ${nm} is now on the map.`, bar:out.venue_id}
    : out.status==="exists" ? {text:`${nm} is already on Cyprus Nights.`, bar:out.venue_id}
    : out.status==="already" ? {text:`You’ve already added ${nm}. It’s waiting for review.`}
    : out.status==="rejected" ? {text:`${nm} was reviewed and wasn’t added.`}
    : {text:`Thanks! We’ll check ${nm} and fill in anything missing, like its opening hours, before it goes on the map. You’ll get a notification when it’s added.`};
  ab.sel = null; ab.q = ""; ab.res = null; ab.state = "idle"; ab.ex = exBlank();
  await Promise.all([loadMySubs(), loadVNotes()]);
  render(true);
}
const PINERR = {bad_name:"Please enter the place’s name.", bad_kind:"Please choose what kind of place it is.", bad_website:"That website address doesn’t look right. It should start with https://", outside_cyprus:"The pin needs to be in Cyprus."};
async function abSendPin(){
  const ab = s.ab, pf = ab.pf;
  ab.err = pf.name.trim().length<2 ? PINERR.bad_name : !pf.kind ? PINERR.bad_kind : !ab.pin ? "Please place the pin on the map." : pf.website.trim() && !/^https?:\/\/\S+\.\S+$/i.test(pf.website.trim()) ? PINERR.bad_website : "";
  if(ab.err){ render(true); return; }
  if(!sb || !s.acct){ goLogin(); return; }
  ab.busy = true; render(true);
  let out = null, code = "";
  try{
    const {data, error} = await sb.functions.invoke("add-venue", {body:{pin:{name:pf.name.trim(), kind:pf.kind, website:pf.website.trim(), lat:ab.pin.lat, lng:ab.pin.lng}, extra:exBody()}});
    if(error){ try{ code = ((await error.context.json()) || {}).error || ""; }catch(e2){} } else out = data;
  }catch(err){}
  ab.busy = false;
  if(!out){ ab.err = PINERR[code] || ADDERR[code] || "Something went wrong and the place wasn’t sent. Please try again."; render(true); return; }
  const nm = esc(out.name || pf.name);
  if(out.venue_id && !bars[out.venue_id]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", out.venue_id).maybeSingle(); if(v) addVenueRow(v); }
  ab.msg = out.status==="exists" ? {text:`${nm} is already on Cyprus Nights.`, bar:out.venue_id}
    : out.status==="already" ? {text:`You’ve already sent ${nm}. It’s waiting for review.`}
    : {text:`Thanks! ${nm} is waiting for review. Places added with a pin are always checked before they go on the map.`};
  ab.mode = "search"; ab.pf = {name:"", kind:"", website:""}; ab.ex = exBlank(); ab.pin = null; ab.err = ""; ab.q = ""; ab.res = null; ab.state = "idle";
  await loadMySubs(); render(true);
}
app.addEventListener("input", e=>{ const f = e.target.dataset && e.target.dataset.pf; if(f){ s.ab.pf[f] = e.target.value; } });
app.addEventListener("change", e=>{ const f = e.target.dataset && e.target.dataset.pf; if(f){ s.ab.pf[f] = e.target.value; } });
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-abpin]"), m = e.target.closest("[data-pin]");
  if(b){
    const v = b.dataset.abpin, ab = s.ab;
    if(v==="start"){ ab.mode = "pin"; ab.msg = null; ab.err = ""; if(!ab.pf.name) ab.pf.name = ab.q.trim(); render(true); setTimeout(()=>{ const n = document.getElementById("pfname"); if(n) n.focus(); }, 0); }
    else if(v==="back"){ ab.mode = "search"; ab.err = ""; render(true); }
    else if(v==="send") abSendPin();
    else if(v==="place"){ // go to the map with a pin in the middle; start where the pin was, or at the blue marker
      const at = ab.pin || {lat:s.user.lat, lng:s.user.lng};
      s.pinning = true; s.view = null; s.tab = "map"; s.drawing = false; s.mv = {cx:wX(at.lng), cy:wY(at.lat), sc:ab.pin ? 0.8 : 0.3};
      render(false);
    }
    return;
  }
  if(m && s.pinning){
    if(m.dataset.pin==="use"){ s.ab.pin = {lat:toLat(s.mv.cy), lng:toLng(s.mv.cx)}; s.ab.err = ""; }
    s.pinning = false; s.view = "add"; s.mv = null; render(false);
  }
});
app.addEventListener("input", e=>{
  if(e.target.id!=="abq") return;
  s.ab.q = e.target.value; s.ab.msg = null;
  clearTimeout(abTimer); abTimer = setTimeout(()=>abSearch(s.ab.q), 450);
});
app.addEventListener("click", e=>{
  if(e.target.closest("[data-add]")){ s.ab.msg = null; s.ab.sel = null; if(s.acct && !s.ab.subs) loadMySubs().then(()=>{ if(s.view==="add") render(true); }); return; }
  const pk = e.target.closest("[data-abpick]");
  if(pk && s.ab.res){ s.ab.sel = s.ab.res[+pk.dataset.abpick]; s.ab.msg = null; render(true); return; }
  if(e.target.closest("[data-abcancel]")){ s.ab.sel = null; render(true); setTimeout(()=>{ const q = document.getElementById("abq"); if(q) q.focus(); }, 0); return; }
  if(e.target.closest("[data-abadd]")) abSubmit();
});

/* ===== Add an act: an application that an admin approves before the act is listed ===== */
s.aa = null;
const aaBlank = () => ({name:"", descr:"", bio:"", slot:"", dist:s.dist && DISTS.includes(s.dist) ? s.dist : "Paphos", bar:"", pic:"", own:"", err:"", busy:false, done:null});
// Loads one act (for example one an admin has just approved) into the Acts list
async function loadActRow(id){
  if(!sb || acts.some(a=>a.id===id)) return;
  const {data} = await sb.from("acts").select(ACT_COLS).eq("id", id).maybeSingle();
  if(data && !acts.some(a=>a.id===id)) acts.push(actEntry(data));
}
function addActView(){
  const f = s.aa || (s.aa = aaBlank()), back = `<button class="back" data-back>← Back</button><h1 style="font-size:26px">Add an act</h1>`;
  if(!s.acct) return back + `<div class="card"><p>Please sign in to add an act. It helps us keep the listings real.</p><button class="cta" data-acct="open">Sign in</button></div>`;
  if(f.done) return back + `<div class="card" role="status" style="border-color:var(--accent)"><h3>Thanks, ${esc(f.done)} has been sent for review</h3><p>An admin will check it soon. You’ll get a notification when it’s approved or declined.</p><div class="chips"><button data-aa="again">Add another act</button><button data-back>Back to Acts</button></div></div>`;
  const pic = f.pic ? `<span class="thumb" style="width:88px;height:88px;background:url(${f.pic}) center/cover"></span>` : thumbSpan(f.name.trim() || "?", 88);
  return back + `<p class="muted">Tell us about a performer who isn’t listed yet. An admin checks every new act before it appears under Acts.</p>
  <div class="card">
    <fieldset style="border:0;padding:0;margin:0"><legend class="fl">Whose act is this?</legend>
    <div class="chips"><button data-aa="own" data-v="yes" class="${f.own==="yes"?"on":""}" aria-pressed="${f.own==="yes"}">It’s my act</button><button data-aa="own" data-v="no" class="${f.own==="no"?"on":""}" aria-pressed="${f.own==="no"}">I’ve seen this act</button></div>
    <p class="muted">${f.own==="yes" ? "Once it’s approved, we’ll ask you to claim the profile. After the usual verification you can manage it and add shows." : f.own==="no" ? "The performer can claim the profile later." : "Choose one."}</p></fieldset>
    <label class="fl" for="aa-name">Act name</label><input type="text" id="aa-name" data-aaf="name" value="${esc(f.name)}" maxlength="60" placeholder="e.g. Emma Siobhan">
    <label class="fl" for="aa-descr">What they do (one line)</label><input type="text" id="aa-descr" data-aaf="descr" value="${esc(f.descr)}" maxlength="80" placeholder="e.g. Amy Winehouse tribute">
    <label class="fl" for="aa-bio">Bio (optional)</label><textarea id="aa-bio" data-aaf="bio" rows="5" maxlength="500" placeholder="Tell people about the act">${esc(f.bio)}</textarea>
    <label class="fl" for="aa-slot">Regular slot (optional)</label><input type="text" id="aa-slot" data-aaf="slot" value="${esc(f.slot)}" maxlength="80" placeholder="e.g. Every Friday from 9pm">
    <label class="fl" for="aa-dist">District of the bar they usually play</label><select id="aa-dist" data-aaf="dist">${DISTS.map(d=>`<option value="${d}" ${f.dist===d?"selected":""}>${d}</option>`).join("")}</select>
    <label class="fl" for="aa-bar">Bar they usually play (optional)</label><select id="aa-bar" data-aaf="bar"><option value="">No usual bar</option>${BAR_KEYS.filter(k=>bars[k].dist===f.dist).sort((x,y)=>bars[x].name.localeCompare(bars[y].name)).map(k=>`<option value="${k}" ${f.bar===k?"selected":""}>${bars[k].name}</option>`).join("")}</select>
    <label class="fl">Profile picture (optional)</label><div style="display:flex;gap:12px;align-items:center">${pic}<div><input type="file" accept="image/*" data-aapic aria-label="Choose a profile picture for the act">${f.pic ? `<button data-aa="rmpic">Remove picture</button>` : ""}</div></div>
    <p class="muted">The picture is shown publicly if the act is approved. Only add a picture you have permission to use.</p>
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}
    <button class="cta" data-aa="send" style="margin-top:12px" ${f.busy ? "disabled" : ""}>${f.busy ? "Sending…" : "Send for review"}</button>
  </div>`;
}
const AAERR = {already_sent:"You’ve already sent this act. It’s waiting for review.", too_many:"You have 5 acts waiting for review. Please wait until they’re checked.", unknown_venue:"That bar isn’t in our database."};
async function sendAct(){
  const f = s.aa; if(!f || f.busy) return;
  if(!f.own){ f.err = "Please say whether this is your act."; render(true); return; }
  if(!f.name.trim()){ f.err = "Please enter the act’s name."; render(true); return; }
  if(!f.descr.trim()){ f.err = "Please describe what they do in one line."; render(true); return; }
  f.busy = true; f.err = ""; render(true);
  let pic = "";
  if(f.pic){
    try{ pic = await uploadPic("actsub/" + s.acct.id, f.pic); }
    catch(err){ console.error("upload failed", err); f.busy = false; f.err = picErr(err, "the picture", ", so nothing was sent"); render(true); return; }
  }
  const {error} = await rpc("submit_act", {p_name:f.name.trim(), p_descr:f.descr.trim(), p_bio:f.bio.trim(), p_slot:f.slot.trim(), p_home_venue:f.bar || null, p_pic_url:pic || null, p_is_own:f.own==="yes"});
  f.busy = false;
  if(error){ f.err = AAERR[(error.message || "").trim()] || toolErr(error); render(true); return; }
  f.done = f.name.trim(); render(true);
}
app.addEventListener("click", e=>{
  if(e.target.closest("[data-addact]")){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "addact"; if(!s.aa || s.aa.done) s.aa = aaBlank(); render(false); return; }
  const b = e.target.closest("[data-aa]"); if(!b || s.view!=="addact" || !s.aa) return;
  const f = s.aa, v = b.dataset.aa;
  if(v==="own"){ f.own = b.dataset.v; f.err = ""; }
  else if(v==="rmpic") f.pic = "";
  else if(v==="again") s.aa = aaBlank();
  else if(v==="send"){ sendAct(); return; }
  render(true);
});
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset || !("aaf" in t.dataset) || !s.aa) return;
  s.aa[t.dataset.aaf] = t.value;
  if(t.dataset.aaf==="dist"){ s.aa.bar = ""; render(true); }
  else if(t.dataset.aaf==="name" && !s.aa.pic){ const th = t.closest(".card").querySelector(".thumb"); if(th) th.textContent = initials(t.value.trim() || "?"); }
});
app.addEventListener("change", e=>{
  const t = e.target; if(!t.dataset || !("aapic" in t.dataset) || !t.files || !t.files[0] || !s.aa) return;
  const rd = new FileReader();
  rd.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"), n = 256, m = Math.min(im.width, im.height); c.width = c.height = n; c.getContext("2d").drawImage(im, (im.width-m)/2, (im.height-m)/2, m, m, 0, 0, n, n); if(s.aa){ s.aa.pic = c.toDataURL("image/jpeg", .82); render(true); } }; im.src = rd.result; };
  rd.readAsDataURL(t.files[0]);
});

/* ===== Notifications from the database: "X is now on the map. Is it your business?" ===== */
s.vnotes = [];
async function loadVNotes(){
  if(!sb || !s.acct){ s.vnotes = []; return; }
  const {data, error} = await sb.from("notifications").select("id,body,kind,venue_id,act_id,event_id,plan_id,member,created_at").eq("read", false).in("kind", ["gift","plan_bonus","sched_added","sched_removed","schedule_finds","safety_flag","health","cancel_check","account_notice","admin_message","achievement","streak","streak_frozen","bar_of_month","biz_achievement","show_update","review_reply","weekly_summary","new_report","deal_ended","new_deal","plan_joined","plan_updated","plan_deleted","plan_invite","member_follow","show_reminder","going_cancelled","new_show","new_follower","taxi_recommended","venue_added","claim_verified","claim_declined","booking_request","booking_reply","show_cancelled","act_added","act_added_own","act_declined","claim_removed","dispute_upheld","dispute_declined","regular_perk","regular_thanks","perk_used","venue_closed","report_card","friend_message"]).order("created_at", {ascending:false});
  if(error) return;
  s.vnotes = data || [];
  // Someone joined the plan you're looking at: re-read who's going straight away
  if(s.plan && s.plan.id && s.vnotes.some(n=>n.kind==="plan_joined" && n.plan_id===s.plan.id)) s.plan.shareAt = 0;
  for(const n of s.vnotes) if(/^act_added/.test(n.kind) && n.act_id) await loadActRow(n.act_id);
  // A claim removed after a dispute: re-read the profile so it shows as unclaimed
  for(const n of s.vnotes) if(n.kind==="claim_removed" || n.kind==="dispute_upheld"){ if(n.venue_id && bars[n.venue_id]) await refreshVenue(n.venue_id); if(n.act_id && acts.some(a=>a.id===n.act_id)) await refreshAct(n.act_id); }
  if(s.vnotes.some(n=>(n.kind==="new_show" || n.kind==="show_reminder" || n.kind==="show_update") && n.event_id && !events.some(e=>e._k===n.event_id))) await reloadEvents();
  for(const n of s.vnotes) if(n.venue_id && !bars[n.venue_id]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", n.venue_id).maybeSingle(); if(v) addVenueRow(v); }
}
const vnoteBtns = n => n.kind==="member_follow" && n.member && /friend request\.$/.test(n.body) && !/accepted/.test(n.body) ? `<button class="cta" data-vn="facc" data-id="${n.id}">✓ Accept</button><button data-vn="fdec" data-id="${n.id}">Decline</button>` : n.kind==="friend_message" ? `<button class="cta" data-vn="chat" data-id="${n.id}">💬 Read and reply</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="sport" ? `<button class="cta" data-vn="sports" data-id="${n.id}">📺 See where it’s on</button><button data-vn="ok" data-id="${n.id}">OK</button>` : vnoteBtns0(n);
const vnoteBtns0 = n => `${n.kind==="venue_added" ? `<button class="cta" data-vn="own" data-id="${n.id}">I’m the owner</button><button data-vn="no" data-id="${n.id}">Not my business</button>` : n.kind==="act_added_own" && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="aclaim" data-id="${n.id}">Claim ${acts.find(a=>a.id===n.act_id).name}</button><button data-vn="ok" data-id="${n.id}">Not now</button>` : n.kind==="act_added" && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">Open ${acts.find(a=>a.id===n.act_id).name}</button><button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="taxi_recommended" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_follower" || n.kind==="biz_achievement" ? `${n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">${n.kind==="new_follower" ? "See your followers" : "See your awards"}</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">${n.kind==="new_follower" ? "See your followers" : "See your awards"}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="going_cancelled" || n.kind==="deal_ended" || n.kind==="regular_perk" || n.kind==="regular_thanks" || n.kind==="perk_used" || n.kind==="venue_closed" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="review_reply" || n.kind==="weekly_summary" ? `${n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">${n.kind==="weekly_summary" ? "Open your dashboard" : "Open " + acts.find(a=>a.id===n.act_id).name}</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">${n.kind==="weekly_summary" ? "Open your dashboard" : "Open " + esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_show" || n.kind==="show_reminder" || n.kind==="show_update" ? `${events.some(e=>e._k===n.event_id) ? `<button class="cta" data-vn="show" data-id="${n.id}">See the show</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="plan_invite" && n.plan_id ? `<button class="cta" data-vn="fplan" data-id="${n.id}">Open the plan</button>` : n.kind==="plan_joined" || n.kind==="plan_updated" || n.kind==="plan_bonus" ? `${n.plan_id ? `<button class="cta" data-vn="plan" data-id="${n.id}">Open the plan</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_deal" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">See the deal</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="sched_added" ? `${n.event_id && events.some(e=>e._k===n.event_id) ? `<button class="cta" data-vn="show" data-id="${n.id}">See the show</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">See your page</button>` : n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">See your profile</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="sched_removed" && n.event_id ? `<button class="cta" data-sgone="cancel" data-ev="${n.event_id}" data-id="${n.id}">Cancel it in the app</button><button data-sgone="keep" data-ev="${n.event_id}" data-id="${n.id}">Keep it</button>` : n.kind==="schedule_finds" && isAdm() ? `<button class="cta" data-vn="sched" data-id="${n.id}">Open schedule check</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="report_card" ? `<button class="cta" data-vn="rcard" data-id="${n.id}">Open my report card</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="cancel_check" && isAdm() ? `<button class="cta" data-vn="cchk" data-id="${n.id}">Open schedule check</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="health" && isAdm() ? `<button class="cta" data-vn="apphealth" data-id="${n.id}">Open App health</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="safety_flag" && isAdm() ? `<button class="cta" data-vn="safety" data-id="${n.id}">Open safety checks</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="new_report" ? `${isAdm() ? `<button class="cta" data-vn="reports" data-id="${n.id}">Open reports</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="booking_request" ? `<button class="cta" data-vn="req" data-id="${n.id}">See the request</button><button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="bar_of_month" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="achievement" || (n.kind==="gift" && !n.venue_id && !n.act_id) || n.kind==="streak" || n.kind==="streak_frozen" || n.kind==="mission" || n.kind==="weekly_recap" || n.kind==="challenge" ? `<button class="cta" data-vn="passport" data-id="${n.id}">See my passport</button><button data-vn="ok" data-id="${n.id}">OK</button>` : `${n.kind==="claim_verified" && n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>`}`;
// Waiting for an answer, so "Clear all" leaves them in the list
const vnoteAsks = n => (n.kind==="member_follow" && /friend request\.$/.test(n.body) && !/accepted/.test(n.body)) || /^(venue_added|act_added_own|booking_request|plan_invite)$/.test(n.kind);
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-vnall]"); if(!b || b.disabled) return;
  const ids = s.vnotes.filter(n=>!vnoteAsks(n)).map(n=>n.id); b.disabled = true;
  const {error} = sb ? await sb.from("notifications").update({read:true}).in("id", ids) : {};
  if(error){ toolNote("Notifications not cleared", "Please check your connection and try again."); render(true); return; }
  s.vnotes = s.vnotes.filter(n=>!ids.includes(n.id)); render(true);
});
const vnotesHtml = () => s.acct && s.vnotes.length ? `<div class="card" style="border-color:var(--accent)"><h3>Notifications (${s.vnotes.length})</h3>${s.vnotes.filter(n=>!vnoteAsks(n)).length > 1 ? `<div class="chips" style="margin:6px 0 10px"><button data-vnall>Clear all</button></div>` : ""}${s.vnotes.map(n=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:8px"><span>${n.kind==="admin_message" ? `<b>📣 From the Cyprus Nights team</b><br>` : ""}${esc(n.body)}</span><span class="chips">${vnoteBtns(n)}</span></div>`).join("")}</div>` : "";
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-vn]"); if(!b) return;
  const n = s.vnotes.find(x=>x.id===b.dataset.id); if(!n) return;
  if(s.vpop && s.vpop.id===n.id) s.vpop = null;
  s.vnotes = s.vnotes.filter(x=>x!==n); s.vsrc = "notification";
  if(sb) await sb.from("notifications").update({read:true}).eq("id", n.id);
  // Business notifications open the right page of the owner's dashboard (dev note 26)
  const DASH_NOTE = {weekly_summary:["", ""], new_follower:["stats", "followers"], biz_achievement:["points", ""]};
  if(DASH_NOTE[n.kind] && (b.dataset.vn==="act" || b.dataset.vn==="open")){
    const kind = n.act_id && acts.some(a=>a.id===n.act_id) ? "act" : n.venue_id && bars[n.venue_id] ? "venue" : null, id = kind==="act" ? n.act_id : n.venue_id;
    if(kind && canManage(kind, id)){ if(n.kind==="new_follower") s.stp = 7; openBiz(kind, id, DASH_NOTE[n.kind][0], DASH_NOTE[n.kind][1]); return; }
  }
  if((b.dataset.vn==="act" || b.dataset.vn==="aclaim") && acts.some(a=>a.id===n.act_id)){
    s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "act"; s.id = n.act_id; render(false);
    if(b.dataset.vn==="aclaim"){ const c = document.querySelector('[data-aown="claim"]'); if(c) c.click(); }
    return;
  }
  if(b.dataset.vn==="passport"){ openPassport(); return; }
  if(b.dataset.vn==="sports"){ s.stack = []; s.view = null; s.tab = "sports"; s.ltab = "sports"; s.spt.when = "today"; s.spt.mine = !!s.acct; render(false); return; }
  if(b.dataset.vn==="chat"){ if(n.member) openChat(n.member); else render(true); return; }
  if(b.dataset.vn==="facc" || b.dataset.vn==="fdec"){
    const acc = b.dataset.vn==="facc", r = n.member ? await friendAct(acc ? "accept" : "decline", n.member) : null;
    if(r !== null && acc) toolNote("Friends", `You and ${n.member} are now friends.`);
    if(typeof loadFriends==="function") await loadFriends(); render(true); return;
  }
  if(b.dataset.vn==="show"){
    const ev = events.find(x=>x._k===n.event_id);
    if(ev){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "show"; s.id = ev._k; s.sd = {as:"", text:"", desc:null, err:""}; render(false); if(s.cm[ev.id]) loadComments(ev.id); return; }
  }
  if(b.dataset.vn==="req"){
    // A bar's request goes to the act; an act's request goes to the bar
    const toAct = n.act_id && s.aown[n.act_id]==="verified" && !(n.venue_id && s.owner[n.venue_id]==="verified");
    const view = toAct ? "act" : "bar", id = toAct ? n.act_id : n.venue_id;
    if((view==="bar" && bars[id]) || (view==="act" && acts.some(x=>x.id===id))){
      await loadReqs(); openBiz(toAct ? "act" : "venue", id, "req"); return;
    }
  }
  if(b.dataset.vn==="plan" && n.plan_id){ openMyPlan(n.plan_id); return; }
  if(b.dataset.vn==="fplan" && n.plan_id){ const {data} = await sb.rpc("friend_plan_link", {p_plan:n.plan_id}); if(data){ openShared(n.plan_id, data); return; } toolNote("Plan not available", "This plan isn’t shared any more, or you’re no longer friends with whoever made it."); render(true); return; }
  if(b.dataset.vn==="reports" && isAdm()){ openAdminReports(); return; }
  if(b.dataset.vn==="sched" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "sched"; s.adm.msg = null; render(false); loadAdminQueue(); loadSched(); return; }
  if(b.dataset.vn==="rcard"){
    const kind = n.act_id && acts.some(a=>a.id===n.act_id) ? "act" : n.venue_id && bars[n.venue_id] ? "venue" : null, id = kind==="act" ? n.act_id : n.venue_id;
    if(kind){ s.rcSel = s.rcSel || {}; s.rcSel[kind + ":" + id] = monthStart(-1); openBiz(kind, id, "promote"); setTimeout(()=>{ const el = document.getElementById("rcard"); if(el) el.scrollIntoView({block:"start"}); }, 400); return; }
  }
  if(b.dataset.vn==="cchk" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "sched"; s.adm.msg = null; render(false); loadAdminQueue(); loadSched(); return; }
  if(b.dataset.vn==="apphealth" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "apphealth"; s.adm.msg = null; s.adm.health = null; render(false); loadAdminQueue(); return; }
  if(b.dataset.vn==="safety" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "safety"; s.adm.msg = null; render(false); loadAdminQueue(); loadSafety(); return; }
  if(b.dataset.vn==="open" && bars[n.venue_id]){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = n.venue_id; render(false); return; }
  if(b.dataset.vn==="own" && n.venue_id && bars[n.venue_id]){
    s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = n.venue_id; render(false);
    const c = document.querySelector('[data-own="claim"]'); if(c) c.click();
    return;
  }
  render(true);
});
/* ===== Admin: only shown to accounts in the admins table (checked again by every admin function) ===== */
s.adm = {sub:"overview", ov:null, vsub:"venue", list:null, state:"idle", claims:null, cstate:"idle", nacts:null, astate:"idle", disputes:null, dstate:"idle", msg:null, confirm:null, busy:null};
// Admins also see the test bar and act (venues/acts.test_only, migration 026). The page may have loaded before sign-in, so fetch them now.
// How much is waiting in each Admin tab (migration 180): shown on the tabs and on the Admin button, refreshed every few minutes.
async function loadWaitCounts(){
  if(!sb || !s.acct || !s.acct.admin) return;
  const {data, error} = await sb.rpc("admin_waiting_counts"); if(error || !data) return;
  const before = JSON.stringify(s.adm.wc); s.adm.wc = data;
  if(before !== JSON.stringify(data)) waitBadges();
}
// Update the little numbers in place: a full redraw would close any section the admin has open.
function waitBadges(){
  const put = (btn, n) => { if(!btn) return; btn.querySelectorAll(".adm-n, .adm-n + .sr-only").forEach(x=>x.remove());
    if(n) btn.insertAdjacentHTML("beforeend", ` <span class="adm-n">${n}</span><span class="sr-only">${btn.matches("[data-admgo]") ? " things waiting" : " waiting"}</span>`); };
  document.querySelectorAll("button[data-adm-tab]").forEach(b=>put(b, admWaiting(b.dataset.admTab)));
  document.querySelectorAll("button[data-admgo]").forEach(b=>put(b, admWaitTotal()));
}
setInterval(()=>{ if(!document.hidden) loadWaitCounts(); }, 180000);
// The count for one tab: the list itself once it's loaded (so it drops the moment you deal with something), else the quick count.
function admWaiting(k){
  const a = s.adm, wc = a.wc || {}, len = x => x ? x.length : null;
  const live = {pending: a.list && a.list.filter(r=>!revIsLater(r)).length, claims: len(a.claims), acts: a.nacts && a.nacts.filter(r=>!revIsLater(r)).length,
    disputes: len(a.disputes), reports: len(a.reports), flags: len(a.flags), safety: a.safety ? a.safety.flags.length : null,
    sched: a.sched ? a.sched.acts.length + a.sched.gone.length + (a.lp ? (a.lp.review || []).length : 0) + (a.cchk ? a.cchk.length : 0) : null,
    health: s.hl.data && !s.hl.data.err ? s.hl.data.reminders_due.length + s.hl.data.sites_down.length : null,
    errors: len(a.errs), apphealth: a.health && a.health.items ? a.health.items.filter(x=>!x.hidden_until).length : null, merge: a.dupWaiting != null ? a.dupWaiting : null, muse: a.muse ? a.muse.holds.length + a.muse.runs.length : null}[k];
  return live != null ? live : (+wc[k] || 0);
}
const admWaitTotal = () => ["pending","claims","acts","disputes","reports","flags","safety","sched","muse","merge","health","errors","apphealth"].reduce((t, k)=>t + admWaiting(k), 0);
async function loadAdminFlag(){
  if(!sb || !s.acct){ return; }
  const {data, error} = await sb.rpc("is_admin"); if(error || !s.acct) return;
  s.acct.admin = data===true;
  if(!s.acct.admin && s.tab==="admin") s.tab = "map";
  if(s.acct.admin) loadWaitCounts();
  if(s.acct.admin && s.wantReports){ s.wantReports = false; openAdminReports(); }
}
function openAdminReports(){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "reports"; s.adm.msg = null; render(false); loadAdminQueue(); }
async function loadAdminQueue(){
  loadSafety();
  if(!sb || !s.acct || !s.acct.admin) return;
  s.adm.state = "loading";
  const {data, error} = await sb.rpc("admin_pending_submissions");
  if(error){ s.adm.state = "error"; s.adm.list = null; } else { s.adm.state = "ready"; s.adm.list = data || []; }
  s.adm.cstate = "loading";
  const cr = await sb.rpc("admin_pending_claims");
  if(cr.error){ s.adm.cstate = "error"; s.adm.claims = null; } else { s.adm.cstate = "ready"; s.adm.claims = cr.data || []; }
  s.adm.astate = "loading";
  const ar = await sb.rpc("admin_pending_acts");
  if(ar.error){ s.adm.astate = "error"; s.adm.nacts = null; } else { s.adm.astate = "ready"; s.adm.nacts = ar.data || []; }
  s.adm.dstate = "loading";
  const dr = await sb.rpc("admin_pending_disputes");
  if(dr.error){ s.adm.dstate = "error"; s.adm.disputes = null; } else { s.adm.dstate = "ready"; s.adm.disputes = dr.data || []; }
  await loadAdminReports();
  await Promise.all([loadOverview(), loadFlags(), loadWaitCounts()]);
  if(s.tab==="admin" && !s.view) render(true);
}
const catLabel = c => { const [k, v] = String(c || "").split("="); return kindName(v) + (k==="pin" ? " · dropped pin" : k ? " · OpenStreetMap" : ""); };
const osmLink = r => r.osm_ref ? `https://www.openstreetmap.org/${({N:"node",W:"way",R:"relation"})[r.osm_ref[0]]}/${r.osm_ref.slice(1)}` : `https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=19/${r.lat}/${r.lng}`;
function adminView(){
  const a = s.adm, n = a.list ? a.list.length : 0, cl = a.claims || [], nv = cl.filter(c=>c.kind==="venue").length, nt = cl.filter(c=>c.kind==="taxi").length, na = cl.length - nv - nt;
  // Every tab that has something waiting shows a number, and is also listed under "Needs you" wherever it normally lives.
  const groups = [["Needs you", [["overview","Overview"], ["pending","Suggested bars"], ["claims","Ownership claims"], ["acts","New acts"],
      ["disputes","Disputes"], ["reports","Problem reports"], ["flags","Flagged check-ins"], ["safety","Safety"], ["sched","Schedule check"], ["muse","🤖 Muse"], ["apphealth","🩺 App health"]]],
    ["People", [["members","Members"], ["beta","Beta invites"], ["owner","Owner codes"], ["message","Send a message"], ["banner","Banner"]]],
    ["Listings", [["bizadm","Bars and acts"], ["health","Listing health"], ["merge","Merge duplicates"], ["removed","🗑 Removed"], ["feeds","Calendar feeds"], ["fixtures","⚽ Fixtures"]]],
    ["App", [["settings","⚙️ Switches, prices and texts"], ["downloads","⬇️ Downloads"]]],
    ["Records", [["stats","📈 Stats"], ["devnotes","Dev notes"], ["everyone","👣 Everyone’s activity"], ["activity","Admin actions log"], ["errors","App errors"]]]];
  const tbtn = ([k, l]) => { const n = admWaiting(k);
    return `<button data-adm-tab="${k}" class="${a.sub===k ? "on" : ""}" aria-pressed="${a.sub===k}">${l}${n ? ` <span class="adm-n">${n}</span><span class="sr-only"> waiting</span>` : ""}</button>`; };
  const all = groups.flatMap(([, list])=>list);
  const busy = all.filter(([k])=>k==="overview" || admWaiting(k) > 0 || (a.sub===k && groups[0][1].some(([g])=>g===k))), waiting = busy.filter(([k])=>admWaiting(k) > 0).length;
  const allOpen = a.allTools || !busy.some(([k])=>k===a.sub);
  const tabs = `<nav class="adm-nav" aria-label="Admin sections"><div class="adm-grp"><span class="adm-gh" id="adm-gn">${waiting ? `Needs you (${waiting} ${waiting === 1 ? "section" : "sections"})` : "Nothing waiting 🎉"}</span><div class="seg seg-wrap" role="group" aria-labelledby="adm-gn">${busy.map(tbtn).join("")}</div></div>
    <details class="adm-all"${allOpen ? " open" : ""}><summary>☰ All admin tools</summary>${groups.map(([g, list], gi)=>`<div class="adm-grp"><span class="adm-gh" id="adm-g${gi}">${g}</span><div class="seg seg-wrap" role="group" aria-labelledby="adm-g${gi}">${list.map(tbtn).join("")}</div></div>`).join("")}</details></nav>`;
  const msg = a.msg ? `<div class="card" role="status" style="border-color:var(--accent)"><p>${a.msg.text}</p>${a.msg.bar && bars[a.msg.bar] ? `<button data-bar="${a.msg.bar}">Open ${esc(bars[a.msg.bar].name)}</button>` : ""}${a.msg.act && acts.some(x=>x.id===a.msg.act) ? `<button data-act="${a.msg.act}">Open ${acts.find(x=>x.id===a.msg.act).name}</button>` : ""}</div>` : "";
  const ADM_HELP = {apphealth:"A daily check of everything that can break quietly: new app errors, the scheduled jobs, the schedule check, calendar feeds, Muse’s uploads, tracked nights and free-plan space.", errors:"Things that broke on people’s phones or browsers in the last 30 days, grouped by message. No personal details are sent. Clear one once it’s fixed.", owner:"Verify a real owner with a one-time code. Phone the number on the business’s own website or sign, or hand the code over in person, then they type it on their page.", beta:"Invite friends to the closed beta. Each code can be used by as many people as you choose; share it as a link.", overview:"How the app is doing this week, and what’s waiting for you.", pending:"Bars that members suggested. Approve them to put them on the map.",
    claims:"People asking to run a bar, act or taxi profile. Check they’re genuine before approving.", acts:"New act profiles made by members, waiting for a look.",
    disputes:"Someone says a profile was claimed by the wrong person.", reports:"Problems people reported with the “Report a problem” link.",
    flags:"Check-ins that looked impossible (too far, too fast). They counted; decide whether they were genuine.", safety:"Accounts the daily check thinks are gaining points too fast, and everyone frozen or banned.",
    sched:"The two daily checks of bar websites, event listings and fixture lists: what they found, how much of what’s on we have, places to decide about, performer names to confirm, and shows that vanished.", settings:"Change how the app behaves without an upload: switch features off and on, change shop prices and achievement points, and edit the “How to earn points” lists and the tester guide note. Every change is in the activity log and can be undone.", downloads:"Download lists as spreadsheets (CSV files open in Excel, Google Sheets or Numbers).", stats:"How Cyprus Nights is doing: members, activity, businesses, points, the busiest bars and hours, growth and app health. Counts only, nobody is named.", devnotes:"Your own to-do list for the app: things to fix, change, add or remove, ideas and questions. Only admins see these. Copy a batch to paste to Claude.", bizadm:"Look up any bar or act: change or reset its points, re-check its achievements, change its owner, hide it or freeze it.", members:"Look someone up, pause their check-ins, freeze them or change their points.",
    message:"Send a notification to one member, everyone, or every owner.", banner:"A short message at the top of the app for everyone.",
    health:"Listings that may be out of date: broken websites, quiet bars, missing pictures and seasonal reminders.", merge:"Find shows, bars and acts listed twice, and fold a copy into the one you keep.",
    feeds:"Add a bar’s calendar so the daily check picks up its events.", fixtures:"Matches in the Sports tab. Changing a time moves every bar’s showing with it. “Cancelled” takes the match out of the Sports tab; bars’ showings stay until they remove them.", activity:"Who did what in Admin, newest first.", muse:"Changes Muse found that need a person: name, type and pin changes, merges the app wasn’t sure about, places run by owners, and whole files bigger than the safety limit. Everything else from Muse goes in by itself. Your decisions are passed back to Muse."};
  return head() + `<h2>Admin</h2>` + tabs + (ADM_HELP[a.sub] ? `<p class="muted adm-help">${ADM_HELP[a.sub]}</p>` : "") + msg + (a.sub==="apphealth" ? adminAppHealthHtml() : a.sub==="muse" ? adminMuseHtml() : a.sub==="everyone" ? everyoneHtml() : a.sub==="removed" ? adminRemovedHtml() : a.sub==="fixtures" ? adminFixturesCard() : a.sub==="message" ? adminMsgHtml() : a.sub==="beta" ? adminBetaHtml() : a.sub==="owner" ? adminOwnerHtml() : a.sub==="errors" ? adminErrorsHtml() : a.sub==="claims" ? adminClaimsHtml(nv, na, nt) : a.sub==="acts" ? adminActsHtml() : a.sub==="disputes" ? adminDisputesHtml() : a.sub==="reports" ? adminReportsHtml() : a.sub==="flags" ? adminFlagsHtml() : a.sub==="safety" ? adminSafetyHtml() : a.sub==="sched" ? adminSchedHtml() : a.sub==="overview" ? adminOverviewHtml() : a.sub==="activity" ? adminActivityHtml() : a.sub==="members" ? adminMembersHtml() : a.sub==="bizadm" ? adminBizToolsHtml() : a.sub==="devnotes" ? devNotesHtml() : a.sub==="stats" ? admStatsHtml() : a.sub==="settings" ? admSettingsHtml() : a.sub==="downloads" ? admDownloadsHtml() : a.sub==="merge" ? adminDupHtml() + adminMergeHtml() : a.sub==="health" ? adminHealthHtml() : a.sub==="feeds" ? adminFeedsHtml() : a.sub==="banner" ? adminBannerHtml() : adminBizHtml());
}
app.addEventListener("toggle", e=>{ const d = e.target; if(d && d.matches && d.matches("details.adm-all")) s.adm.allTools = d.open; }, true);
/* ===== Admin: send a message to one member, every member or every business owner (migration 067) ===== */
s.am = {aud:"member", name:"", body:"", busy:false, err:"", ok:"", confirm:false, log:null};
async function loadMsgLog(){ const {data, error} = await sb.rpc("admin_message_log"); s.am.log = error ? [] : data || []; if(s.tab==="admin") render(true); }
const AM_AUD = {member:"One member", all:"Every member", owners:"Every bar, act and taxi owner", district:"Members in one district", owners_district:"Bar owners in one district"};
const AM_ERR = {no_such_district:"There are no bars in that district.", no_such_member:"There’s no member with that display name.", bad_message:"The message needs between 3 and 500 characters.", not_admin:"Only admins can send messages."};
// ---- Beta invite codes ----
s.beta = null; // {required, ok} for the signed-in account
const savedInvite = () => { try{ return localStorage.getItem("cn-invite") || ""; }catch(e){ return ""; } };
const betaNeeded = () => !!(s.acct && s.beta && s.beta.required && !s.beta.ok && s.view!=="login");
async function loadBeta(){
  if(!sb || !s.acct){ s.beta = null; return; }
  const {data, error} = await sb.rpc("beta_status"); if(error) return; s.beta = data || null;
  if(betaNeeded()){ s.bc = s.bc || {val:savedInvite(), err:"", busy:false}; if(s.bc.val && !s.bc.tried){ s.bc.tried = true; await redeemBeta(); } }
  else if(s.beta && s.beta.ok){ try{ localStorage.removeItem("cn-invite"); }catch(e){} }
}
const BETA_ERR = {bad_code:"That code doesn’t match any invite. Check it with the friend who sent it.", code_used_up:"That invite has already been used up. Ask for a new one.",
  too_many_tries:"Too many tries. Please wait an hour and try again.", other:"That didn’t work just now. Please try again."};
async function redeemBeta(){
  const b = s.bc; if(!b || b.busy) return;
  if(!b.val.trim()){ b.err = "Please type your invite code."; render(true); return; }
  b.busy = true; b.err = ""; render(true);
  const {data, error} = await sb.rpc("redeem_beta_code", {p_code:b.val});
  b.busy = false;
  if(!error && data==="ok"){
    s.beta = {...s.beta, ok:true}; s.bc = null; try{ localStorage.removeItem("cn-invite"); }catch(e){}
    NOTES.betaIn = ["You’re in! 🎉", "Welcome to the Cyprus Nights beta. Everything is unlocked: check in at bars, leave reviews and earn points. If anything looks wrong, use ⚑ Report a problem at the top."]; s.note = "betaIn";
  } else b.err = BETA_ERR[data] || BETA_ERR.other;
  render(true);
}
function betaHtml(){
  if(!betaNeeded()) return "";
  const b = s.bc = s.bc || {val:savedInvite(), err:"", busy:false};
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="bc-h"><div class="card">
    <h3 id="bc-h">🎟️ Cyprus Nights is in beta</h3>
    <p>Right now Cyprus Nights is open to invited testers only. Enter the invite code a friend gave you to finish joining.</p>
    <label for="bc-in">Invite code</label>
    <input id="bc-in" data-bc-in value="${esc(b.val)}" placeholder="NIGHT-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20">
    ${b.err ? `<p role="alert" style="color:#FF8A80">${esc(b.err)}</p>` : ""}
    <div class="chips" style="margin-top:10px"><button class="cta" data-bc="go"${b.busy ? " disabled" : ""}>${b.busy ? "Checking…" : "Join the beta"}</button>${outBtn()}</div>
    <p class="muted" style="margin-top:10px">No code? You can still look around without signing in. Check-ins, reviews and points open up once you’re in.</p>
  </div></div>`;
}
app.addEventListener("input", e=>{ if(e.target.matches("[data-bc-in]") && s.bc){ s.bc.val = e.target.value; s.bc.err = ""; } });
app.addEventListener("keydown", e=>{ if(e.key==="Enter" && e.target.matches("[data-bc-in]")){ e.preventDefault(); redeemBeta(); } });
app.addEventListener("click", e=>{ if(e.target.closest('[data-bc="go"]')) redeemBeta(); });
function inviteBannerHtml(){
  if(s.acct) return "";
  const iv = savedInvite(); if(!iv) return "";
  return `<div class="card" role="region" aria-label="Your invite" style="border-color:var(--accent)"><p style="margin:0">🎟️ <b>You’ve been invited to the Cyprus Nights beta.</b> Sign in to join; your invite code <b>${esc(iv)}</b> is saved and will be used automatically.</p><div class="chips" style="margin-top:8px"><button class="cta" data-acct="open">Sign in to join</button></div></div>`;
}
// Admin → Beta invites
async function loadAdmBeta(){
  const {data, error} = await sb.rpc("admin_beta");
  s.adm.beta = error ? null : data; s.adm.betaErr = !!error; if(s.tab==="admin") render(true);
}
const inviteLink = c => `https://cyprusnights.com/?invite=${encodeURIComponent(c)}`;
function adminBetaHtml(){
  const a = s.adm, d = a.beta;
  if(a.betaErr) return `<p class="muted">The invite list couldn’t be loaded. Please try again.</p>`;
  if(!d) return `<p class="muted" role="status">Loading…</p>`;
  const f = a.bf = a.bf || {label:"", max:"1"};
  const sw = `<div class="card"><h3>Who can join</h3>
    <p>${d.required ? "🔒 <b>Invite needed.</b> New accounts must enter a code before they can check in, review, vote or claim a business. People who joined before codes started, and admins, are already in." : "🔓 <b>Open to everyone.</b> Anyone who signs in can use everything; codes aren’t asked for."}</p>
    <button data-bq="${d.required ? "open" : "close"}">${d.required ? "Open the app to everyone…" : "Turn invite codes back on"}</button>
    ${a.bconfirm ? `<div class="card" role="alert" style="margin-top:8px"><p>Open Cyprus Nights to everyone? Anyone who signs in will be able to use everything without a code. You can turn codes back on at any time.</p><div class="chips"><button class="cta" data-bq="open-yes">Yes, open it</button><button data-bq="no">Keep invite only</button></div></div>` : ""}
    <p class="muted">${d.members} ${+d.members===1 ? "person has" : "people have"} joined with a code so far.</p></div>`;
  const make = `<div class="card"><h3>Make an invite</h3>
    <label for="bf-l">Who is it for? <span class="muted">(only you see this)</span></label><input id="bf-l" data-bf="label" value="${esc(f.label)}" maxlength="60" placeholder="e.g. Sam from work">
    <label for="bf-m">How many people can use it?</label>
    <select id="bf-m" data-bf="max">${[["1","1 person"],["5","5 people"],["20","20 people"],["100","100 people"]].map(([v,l])=>`<option value="${v}"${f.max===v?" selected":""}>${l}</option>`).join("")}</select>
    <div class="chips" style="margin-top:10px"><button class="cta" data-bmake>Make invite code</button></div></div>`;
  const list = d.codes.length ? d.codes.map(c=>`<div class="card"${c.active ? "" : ` style="opacity:.6"`}><h3 style="font-family:monospace;letter-spacing:1px">${esc(c.code)}${c.active ? "" : ` <span class="tag">Turned off</span>`}${c.uses>=c.max ? ` <span class="tag">Used up</span>` : ""}</h3>
      ${c.label ? `<p>For: <b>${esc(c.label)}</b></p>` : ""}
      <p class="muted">Used ${c.uses} of ${c.max} · made ${safeWhen(c.at)}${c.who.length ? `<br>Joined: ${c.who.map(esc).join(", ")}` : ""}</p>
      <div class="chips">${c.active && c.uses<c.max ? `<button data-bshare="${esc(c.code)}">📤 Share invite</button><button data-bcopy="${esc(c.code)}">Copy link</button>` : ""}<button data-bset="${esc(c.code)}" data-on="${c.active ? "0" : "1"}">${c.active ? "Turn off" : "Turn back on"}</button></div></div>`).join("")
    : `<div class="card"><p>No invite codes yet. Make one above.</p></div>`;
  return sw + make + `<h3 style="margin-top:16px">Your invite codes</h3>` + list;
}
app.addEventListener("input", e=>{ const f = e.target.closest("[data-bf]"); if(f && s.adm.bf) s.adm.bf[f.dataset.bf] = f.value; });
app.addEventListener("change", e=>{ const f = e.target.closest("[data-bf]"); if(f && s.adm.bf) s.adm.bf[f.dataset.bf] = f.value; });
app.addEventListener("click", async e=>{
  if(!isAdm()) return;
  const q = e.target.closest("[data-bq]");
  if(q){ const v = q.dataset.bq;
    if(v==="open"){ s.adm.bconfirm = true; render(true); return; }
    if(v==="no"){ s.adm.bconfirm = false; render(true); return; }
    q.disabled = true; s.adm.bconfirm = false;
    const {error} = await sb.rpc("admin_beta_required", {p_on: v==="close"});
    s.adm.msg = error ? "That didn’t work. Please try again." : v==="close" ? "Invite codes are on again: new accounts need a code." : "Cyprus Nights is now open to everyone.";
    await loadAdmBeta(); if(s.acct) loadBeta(); return; }
  if(e.target.closest("[data-bmake]")){
    const f = s.adm.bf || {label:"", max:"1"};
    const {data, error} = await sb.rpc("admin_beta_make", {p_label:f.label, p_max:+f.max || 1});
    if(error){ s.adm.msg = "That didn’t work. Please try again."; render(true); return; }
    s.adm.bf = {label:"", max:"1"}; s.adm.msg = `New invite code: ${data}. Use 📤 Share invite to send it.`; await loadAdmBeta(); return; }
  const sh = e.target.closest("[data-bshare]");
  if(sh){ const c = sh.dataset.bshare, text = `You’re invited to try Cyprus Nights, the app for nights out in Cyprus 🌙 Your invite code is ${c}. Open this link and sign in to join (and there's a short tester guide at cyprusnights.com/testers.html):`;
    if(navigator.share){ try{ await navigator.share({title:"Cyprus Nights invite", text, url:inviteLink(c)}); }catch(err){} }
    else { try{ await navigator.clipboard.writeText(text + " " + inviteLink(c)); s.adm.msg = "Invite copied. Paste it into a message to your friend."; }catch(err){ s.adm.msg = `Send your friend this link: ${inviteLink(c)}`; } render(true); }
    return; }
  const cp = e.target.closest("[data-bcopy]");
  if(cp){ const l = inviteLink(cp.dataset.bcopy); try{ await navigator.clipboard.writeText(l); s.adm.msg = "Invite link copied."; }catch(err){ s.adm.msg = `Invite link: ${l}`; } render(true); return; }
  const st = e.target.closest("[data-bset]");
  if(st){ st.disabled = true; const {error} = await sb.rpc("admin_beta_set", {p_code:st.dataset.bset, p_active:st.dataset.on==="1"});
    s.adm.msg = error ? "That didn’t work. Please try again." : st.dataset.on==="1" ? "That code works again." : "That code is turned off. Anyone who already joined with it keeps their account.";
    await loadAdmBeta(); }
});
/* ===== Owner verification codes (admin side) ===== */
async function loadAdmOwner(){
  const {data, error} = await sb.rpc("admin_owner_codes");
  s.adm.oc = error ? null : data; s.adm.ocErr = !!error; if(s.tab==="admin") render(true);
}
const OC_KIND = {venue:"Bar", act:"Act", taxi:"Taxi firm"};
const ocName = (k, id) => k==="venue" ? (bars[id] && bars[id].name) : k==="taxi" ? (taxis[id] && taxis[id].name) : ((acts.find(x=>x.id===id) || {}).name);
function ocMatches(q){
  q = q.trim().toLowerCase(); if(q.length < 2) return [];
  const out = [];
  Object.keys(bars).forEach(id=>{ if((bars[id].name || "").toLowerCase().includes(q)) out.push(["venue", id, bars[id].name]); });
  acts.forEach(a=>{ if((a.name || "").toLowerCase().includes(q)) out.push(["act", a.id, a.name]); });
  Object.keys(taxis).forEach(id=>{ if((taxis[id].name || "").toLowerCase().includes(q)) out.push(["taxi", id, taxis[id].name]); });
  return out.slice(0, 8);
}
function adminOwnerHtml(){
  const a = s.adm, f = a.of = a.of || {q:"", pick:null, note:"", replace:false, made:null};
  const how = `<div class="card"><h3>How it works</h3><ol style="margin:0;padding-left:20px">
    <li>Find the business below and make a code. Each code works once, for that business only, and runs out after 14 days.</li>
    <li>Get it to the real owner in a way only they could receive it: phone the number on the business’s own website or sign, or hand it over in person.</li>
    <li>They sign in, open the business’s page and tap <b>I have a verification code</b>. The owner tools unlock straight away.</li></ol></div>`;
  let pick;
  if(f.made) pick = `<div class="card" role="status" style="border-color:var(--accent)"><h3>Code for ${esc(f.made.name)}</h3>
      <p style="font-family:monospace;font-size:1.5em;letter-spacing:2px;margin:6px 0">${esc(f.made.code)}</p>
      <p class="muted">Read or give this to the owner. They type it on ${esc(f.made.name)}’s page under “I have a verification code”. It works once and runs out in 14 days.</p>
      <div class="chips"><button data-oc="copy">Copy code</button><button data-oc="again">Make another code</button></div></div>`;
  else if(f.pick){ const [k, id] = f.pick, nm = ocName(k, id) || id;
    pick = `<div class="card"><h3>${esc(nm)} <span class="tag">${OC_KIND[k]}</span></h3>
      <label for="oc-note">How will you give them the code? <span class="muted">(optional, only you see this)</span></label>
      <input id="oc-note" data-ocin="note" value="${esc(f.note)}" maxlength="120" placeholder="e.g. Phoned the number on their website">
      ${f.replace ? `<div class="card" role="alert" style="margin-top:8px"><p>${esc(nm)} already has a verified owner. A new code lets someone else take it over, and the current owner will be told. Only do this if you’re sure the current owner is wrong.</p>
        <div class="chips"><button class="cta" data-oc="make-replace">Yes, make a takeover code</button><button data-oc="no-replace">Cancel</button></div></div>` : ""}
      ${f.err ? `<p class="un-bad" role="alert">${esc(f.err)}</p>` : ""}
      <div class="chips" style="margin-top:10px"><button class="cta" data-oc="make">Make verification code</button><button data-oc="clear">Choose a different business</button></div></div>`; }
  else { const m = ocMatches(f.q);
    pick = `<div class="card"><h3>Make a code</h3><label for="oc-q">Find the bar, act or taxi firm</label>
      <input id="oc-q" data-ocin="q" value="${esc(f.q)}" maxlength="60" placeholder="Start typing a name" autocomplete="off">
      ${f.q.trim().length>=2 ? (m.length ? `<div class="chips" style="margin-top:8px">${m.map(([k,id,nm])=>`<button data-ocpick="${k}:${esc(id)}">${esc(nm)} · ${OC_KIND[k]}</button>`).join("")}</div>` : `<p class="muted">Nothing matches “${esc(f.q.trim())}”.</p>`) : ""}</div>`; }
  const ST = {live:"Waiting to be used", used:"Used", cancelled:"Cancelled", expired:"Ran out"};
  const list = a.ocErr ? `<p class="muted">The list couldn’t be loaded. Please try again.</p>` : !a.oc ? `<p class="muted" role="status">Loading…</p>` : !a.oc.length ? `<div class="card"><p>No codes made yet.</p></div>` :
    a.oc.map(c=>`<div class="card"${c.state==="live" ? "" : ` style="opacity:.7"`}><h3 style="font-family:monospace;letter-spacing:1px">${esc(c.code)} <span class="tag">${ST[c.state] || c.state}</span></h3>
      <p>${esc(c.name || c.id)} <span class="muted">· ${OC_KIND[c.kind] || c.kind}</span></p>
      <p class="muted">Made ${safeWhen(c.at)}${c.note ? ` · ${esc(c.note)}` : ""}${c.state==="used" ? `<br>Used by ${esc(c.used_by || "a member")} ${safeWhen(c.used_at)}` : c.state==="live" ? `<br>Runs out ${safeWhen(c.expires)}` : ""}</p>
      ${c.state==="live" ? `<div class="chips"><button data-occancel="${esc(c.code)}">Cancel this code</button></div>` : ""}</div>`).join("");
  return how + pick + `<h3 style="margin-top:16px">Codes you’ve made</h3>` + list;
}
app.addEventListener("input", e=>{ const f = e.target.closest("[data-ocin]"); if(!f || !s.adm.of) return; s.adm.of[f.dataset.ocin] = f.value;
  if(f.dataset.ocin==="q"){ const pos = f.selectionStart; render(true); const n = document.getElementById("oc-q"); if(n){ n.focus(); try{ n.setSelectionRange(pos, pos); }catch(err){} } } });
const OCERR = {has_owner:null, unknown_profile:"That business couldn’t be found.", not_admin:"Only admins can make codes."};
app.addEventListener("click", async e=>{
  if(!isAdm() || s.tab!=="admin") return;
  const f = s.adm.of = s.adm.of || {q:"", pick:null, note:"", replace:false, made:null};
  const pk = e.target.closest("[data-ocpick]");
  if(pk){ const i = pk.dataset.ocpick.indexOf(":"); f.pick = [pk.dataset.ocpick.slice(0, i), pk.dataset.ocpick.slice(i+1)]; f.err = null; f.replace = false; render(true); return; }
  const cc = e.target.closest("[data-occancel]");
  if(cc){ cc.disabled = true; const {error} = await sb.rpc("admin_owner_code_cancel", {p_code:cc.dataset.occancel});
    s.adm.msg = error ? "That didn’t work. Please try again." : "That code is cancelled and can’t be used."; await loadAdmOwner(); return; }
  const b = e.target.closest("[data-oc]"); if(!b) return; const v = b.dataset.oc;
  if(v==="clear" || v==="again"){ s.adm.of = {q:"", pick:null, note:"", replace:false, made:null}; render(true); return; }
  if(v==="no-replace"){ f.replace = false; render(true); return; }
  if(v==="copy"){ try{ await navigator.clipboard.writeText(f.made.code); s.adm.msg = "Code copied."; }catch(err){ s.adm.msg = `The code is ${f.made.code}`; } render(true); return; }
  if(v==="make" || v==="make-replace"){ b.disabled = true;
    const [k, id] = f.pick, {data, error} = await sb.rpc("admin_owner_code", {p_kind:k, p_target:id, p_note:f.note, p_replace:v==="make-replace"});
    if(error){ const m = (error.message || "").trim(); if(m==="has_owner"){ f.replace = true; f.err = null; } else f.err = OCERR[m] || "That didn’t work. Please try again."; render(true); return; }
    s.adm.of = {q:"", pick:null, note:"", replace:false, made:{code:data, name:ocName(k, id) || id}}; await loadAdmOwner(); return; }
});
async function loadAdmErrors(){
  const {data, error} = await sb.rpc("admin_client_errors");
  s.adm.errs = error ? null : data; s.adm.errsErr = !!error; if(s.tab==="admin") render(true);
}
function adminErrorsHtml(){
  const a = s.adm;
  if(a.errsErr) return `<p class="muted">The error list couldn’t be loaded. Please try again.</p>`;
  if(!a.errs) return `<p class="muted" role="status">Loading…</p>`;
  if(!a.errs.length) return `<div class="card"><p>🎉 Nothing has broken in the last 30 days.</p></div>`;
  return `<div class="chips"><button data-errclr="__all">Clear all</button></div>` + a.errs.map(x=>`<div class="card"><h3 style="font-family:monospace;font-size:14px;word-break:break-word">${esc(x.msg)}</h3>
    <p class="muted">${x.n} time${x.n===1 ? "" : "s"} · ${x.people} signed-in ${x.people===1 ? "person" : "people"} · last ${safeWhen(x.last)}<br>Where: ${(x.places || []).filter(Boolean).map(esc).join(", ") || "unknown"} · On: ${(x.apps || []).filter(Boolean).map(esc).join(", ")}</p>
    ${x.stack ? `<details><summary>Technical details</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(x.stack)}</pre></details>` : ""}
    <div class="chips"><button data-errclr="${esc(x.msg)}">Fixed: clear it</button></div></div>`).join("");
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-errclr]"); if(!b || !isAdm()) return; b.disabled = true;
  const {error} = await sb.rpc("admin_client_errors_clear", {p_msg:b.dataset.errclr==="__all" ? null : b.dataset.errclr});
  s.adm.msg = error ? "That didn’t work. Please try again." : "Cleared."; await loadAdmErrors(); });
function adminMsgHtml(){
  const m = s.am, many = m.aud!=="member";
  const log = m.log === null ? `<p class="muted" role="status">Loading…</p>` : !m.log.length ? `<p class="muted">Nothing sent yet.</p>` :
    m.log.map(x=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:2px"><span class="muted">${new Date(x.at).toLocaleString("en-GB", {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})} · ${x.audience==="member" ? "To " + esc(x.name || "") : esc(AM_AUD[x.audience] || x.audience) + (x.name && /district/.test(x.audience) ? ": " + esc(x.name) : "")} · ${nTxt(x.n, "person", "people")}${x.by ? " · by " + esc(x.by) : ""}</span><span>${esc(x.body)}</span></div>`).join("");
  return `<div class="card"><h3>Send a message</h3>
    <p class="muted">It arrives in the app’s notifications, marked “From the Cyprus Nights team”, and as a phone notification for anyone who allowed them. You can’t take it back once it’s sent.</p>
    <div class="chips" role="group" aria-label="Who gets it">${Object.entries(AM_AUD).map(([k,l])=>`<button data-am-aud="${k}" class="${m.aud===k?"on":""}" aria-pressed="${m.aud===k}">${l}</button>`).join("")}</div>
    ${m.aud==="district" || m.aud==="owners_district" ? `<label for="am-dist"><b>District</b></label><select id="am-dist" data-am-in="dist">${DISTS.map(d=>`<option value="${d}"${(m.dist || DISTS[0])===d ? " selected" : ""}>${d}</option>`).join("")}</select><p class="muted">${m.aud==="district" ? "Members who checked in there in the last 90 days, or who marked it as a district they like." : "Verified owners of bars in that district."}</p>` : ""}
    ${m.aud==="member" ? `<label for="am-name"><b>Their display name</b></label><input id="am-name" data-am-in="name" value="${esc(m.name)}" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20">` : ""}
    <label for="am-body"><b>Message</b></label><textarea id="am-body" data-am-in="body" rows="4" maxlength="500" aria-describedby="am-count">${esc(m.body)}</textarea>
    <p id="am-count" class="muted">${m.body.trim().length} of 500 characters</p>
    ${m.err ? `<p class="un-bad" role="alert">${esc(m.err)}</p>` : ""}${m.ok ? `<p class="un-ok" role="status">${esc(m.ok)}</p>` : ""}
    ${m.confirm ? `<p><b>Send this to ${m.aud==="all" ? "every member" : m.aud==="district" ? "members in " + esc(m.dist || DISTS[0]) : m.aud==="owners_district" ? "bar owners in " + esc(m.dist || DISTS[0]) : "every bar, act and taxi owner"}?</b></p><div class="chips"><button class="cta" data-am="send"${m.busy ? " disabled" : ""}>${m.busy ? "Sending…" : "Yes, send it"}</button><button data-am="cancel">Cancel</button></div>`
      : `<button class="cta" data-am="${many ? "ask" : "send"}"${m.busy ? " disabled" : ""}>${m.busy ? "Sending…" : "Send"}</button>`}
  </div><div class="card"><h3>Recently sent</h3>${log}</div>`;
}
app.addEventListener("input", e=>{ const i = e.target.closest("[data-am-in]"); if(!i) return; s.am[i.dataset.amIn] = i.value; s.am.ok = ""; s.am.err = ""; const c = document.getElementById("am-count"); if(c) c.textContent = s.am.body.trim().length + " of 500 characters"; });
app.addEventListener("click", async e=>{
  const au = e.target.closest("[data-am-aud]"); if(au){ s.am.aud = au.dataset.amAud; s.am.confirm = false; s.am.err = ""; s.am.ok = ""; render(true); return; }
  const b = e.target.closest("[data-am]"); if(!b) return;
  const m = s.am, v = b.dataset.am;
  if(v==="cancel"){ m.confirm = false; render(true); return; }
  if(m.body.trim().length < 3){ m.err = AM_ERR.bad_message; render(true); return; }
  if(m.aud==="member" && !m.name.trim()){ m.err = "Enter the member’s display name."; render(true); return; }
  if(v==="ask"){ m.confirm = true; m.err = ""; render(true); return; }
  m.busy = true; m.err = ""; render(true);
  const {data, error} = await sb.rpc("admin_send_message", {p_audience:m.aud, p_username:m.aud==="member" ? m.name.trim() : /district/.test(m.aud) ? (m.dist || DISTS[0]) : null, p_body:m.body.trim()});
  m.busy = false; m.confirm = false;
  if(error){ const k = Object.keys(AM_ERR).find(x=>(error.message || "").includes(x)); m.err = k ? AM_ERR[k] : "The message couldn’t be sent. Please try again."; render(true); return; }
  m.ok = `Sent to ${nTxt(+data || 0, "person", "people")}.`; m.body = ""; m.name = ""; render(true); loadMsgLog();
});
/* ===== Admin tools (migrations 077–078): activity log, members, merge duplicates, listing health, calendar feeds, banner ===== */
const admD = iso => iso ? new Date(iso).toLocaleString("en-GB", {day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit"}) : "";
const admDay = iso => iso ? new Date(iso + (String(iso).length===10 ? "T12:00:00" : "")).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"}) : "";
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
async function admCall(fn, args, fail){
  const {data, error} = await sb.rpc(fn, args || {});
  if(error){ toolNote("That didn’t work", fail || "Please try again in a moment."); render(true); return {error}; }
  return {data};
}

/* --- Activity log --- */
s.alog = {list:null, done:false, busy:false, err:false};
const ACT_VERB = {admin_approve_claim:"Approved an ownership claim", admin_decline_claim:"Turned down an ownership claim", admin_approve_act:"Approved a new act",
  admin_decline_act:"Turned down a new act", admin_approve_submission:"Approved a new bar", admin_decline_submission:"Turned down a new bar",
  admin_uphold_dispute:"Upheld an ownership dispute", admin_decline_dispute:"Turned down an ownership dispute", admin_review_flag:"Reviewed a flagged check-in",
  admin_safety_flag:"Answered a safety flag", admin_hold:"Changed a frozen account", resolve_report:"Answered a problem report", admin_act_decide:"Decided a performer name",
  admin_send_message:"Sent a message", admin_resolve:"Acted on a member’s check-ins", admin_run_schedule_check:"Ran the schedule check", admin_adjust_points:"Adjusted points",
  admin_freeze:"Froze an account", admin_merge:"Merged duplicate profiles", admin_dup_scan:"Checked for duplicates", admin_dup_decide:"Decided on a possible duplicate", admin_dup_undo:"Undid a merge", admin_reminder:"Changed a reminder", admin_run_site_check:"Checked every bar website",
  admin_feed_add:"Added a calendar feed", admin_set_setting:"Changed a setting", admin_undo:"Undid an action", admin_biz_points:"Changed business points", admin_biz_hide:"Hid or showed a profile", admin_biz_owner:"Changed an owner", admin_biz_points_reset:"Reset business points", admin_biz_fresh:"Started a business from zero", admin_feed:"Changed a calendar feed", admin_announce:"Put up a banner", admin_announce_end:"Took down a banner",
  edit_bar:"Edited a bar", add_bar:"Added a bar", delete_bar:"Deleted a bar", edit_act:"Edited an act", add_act:"Added an act", delete_act:"Deleted an act",
  edit_show:"Edited a show", add_show:"Added a show", delete_show:"Deleted a show", cancel_show:"Cancelled a show"};
async function loadActivity(fresh){
  const L = s.alog; if(L.busy) return;
  if(fresh){ L.list = null; L.done = false; L.err = false; }
  L.busy = true;
  const before = !fresh && L.list && L.list.length ? L.list[L.list.length - 1].id : null;
  const {data, error} = await sb.rpc("admin_activity", {p_before: before});
  L.busy = false;
  if(error){ L.err = true; if(!L.list) L.list = []; }
  else { L.list = (fresh || !L.list ? [] : L.list).concat(data || []); L.done = (data || []).length < 60; }
  if(s.tab==="admin" && !s.view) render(true);
}
function adminActivityHtml(){
  const L = s.alog;
  if(L.list===null) return `<p class="muted" role="status">Loading…</p>`;
  if(L.err && !L.list.length) return `<div class="card"><p>The activity log couldn’t be loaded. <button class="lnk" data-adm-tab="activity">Try again</button></p></div>`;
  if(!L.list.length) return `<div class="card"><p class="muted">Nothing recorded yet. Every change an admin makes will be listed here.</p></div>`;
  let day = "";
  const rows = L.list.map(x=>{
    const d = new Date(x.at).toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"});
    const h = d!==day ? `</ul><h4 class="alog-day">${d}</h4><ul class="alog">` : ""; day = d;
    const extra = x.args && x.args.changed ? ` (${esc([].concat(x.args.changed).join(", "))})` : "";
    const canUndo = UNDOABLE.has(x.action) && !x.undone && Date.now() - new Date(x.at).getTime() < 7 * 864e5;
    return h + `<li><span class="muted">${new Date(x.at).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"})}</span> <b>${esc(x.who)}</b>: ${esc(ACT_VERB[x.action] || x.action.replace(/_/g, " "))}${x.label ? ` · ${esc(x.label)}` : ""}${extra}${x.undone ? ` <span class="tag">↩ undone</span>` : ""}${canUndo ? ` <button class="lnk" data-undo="${x.id}">Undo</button>` : ""}</li>`;
  }).join("");
  return `<div class="card"><h3>Admin actions log</h3><p class="muted">Every change made by an admin, newest first: approvals, freezes, messages, edits to bars, acts and shows, and so on.</p>
    <ul class="alog">${rows}</ul>${L.done ? `<p class="muted">That’s everything.</p>` : `<button data-alog-more${L.busy ? " disabled" : ""}>${L.busy ? "Loading…" : "Show older"}</button>`}</div>`;
}


/* --- Bars and acts (migration 131): the same tools members have, for business profiles --- */
s.bz = {q:"", sel:null, amt:"", why:"", spend:false, err:"", confirm:null, owner:""};
const BZ_TXT = {
  reset:["Reset its points?", "Shop items are taken off and points the team added are removed. It keeps every point it earned from check-ins, stays, reviews, shows and followers, and its achievements are worked out again. The owner is told.", "Yes, reset its points"],
  fresh:["Start it from zero?", "All its points, achievements, shop items and banners are deleted for good. Its listing, shows, reviews and followers stay. The owner is told. This can’t be undone.", "Yes, start from zero"],
  rmowner:["Remove the owner?", "They lose access to the dashboard and owner tools. The profile stays, and someone can claim it again. They’re told.", "Yes, remove the owner"]};
function bzMatches(q){
  q = fold(q.trim()); if(q.length < 2) return [];
  const out = Object.entries(bars).filter(([id, b])=>fold(unesc(b.name)).includes(q)).slice(0, 12).map(([id, b])=>({kind:"venue", id, name:unesc(b.name), sub:b.area || "bar"}));
  return out.concat(acts.filter(a=>fold(unesc(a.name)).includes(q)).slice(0, 12).map(a=>({kind:"act", id:a.id, name:unesc(a.name), sub:"act"})));
}
async function bzOpen(kind, id){
  const Z = s.bz; Z.sel = "loading"; Z.err = ""; Z.confirm = null; render(true);
  const {data, error} = await sb.rpc("admin_biz", {p_kind:kind, p_target:id});
  Z.sel = error ? null : Object.assign({kind, id}, data);
  if(error) toolNote("That didn’t work", "The profile couldn’t be loaded. Please try again.");
  render(true);
}
function adminBizToolsHtml(){
  const Z = s.bz, m = Z.sel, res = bzMatches(Z.q);
  const search = `<div class="card"><h3>Find a bar or act</h3><p class="muted">Type at least 2 letters of its name.</p>
    <label for="bz-q" class="sr-only">Bar or act name</label><input id="bz-q" data-bz-in="q" value="${esc(Z.q)}" placeholder="e.g. Meeting" autocomplete="off" spellcheck="false">
    ${Z.q.trim().length < 2 ? "" : !res.length ? `<p class="muted" role="status">Nothing with a name like that.</p>` :
      `<ul class="mem-res" aria-label="Matching bars and acts">${res.map(x=>`<li><button data-bz-open="${x.kind}:${esc(x.id)}">${esc(x.name)}</button> <span class="muted">${x.kind==="venue" ? "🍻 " + esc(x.sub) : "🎤 act"}</span></li>`).join("")}</ul>`}</div>`;
  const addNew = `<div class="card"><h3>➕ Add a new bar or act</h3><p class="muted">Use the same form members use. As an admin, approve it straight away under <b>Suggested bars</b> or <b>New acts</b>, then open its dashboard here to add the logo, hours and everything else under <b>Edit your profile</b>.</p><div class="chips"><button data-add>🍻 Add a bar</button><button data-addact>🎤 Add an act</button></div></div>`;
  if(!m) return search + addNew;
  if(m==="loading") return search + `<p class="muted" role="status">Loading…</p>`;
  const n = x => (+x || 0).toLocaleString("en-GB"), held = m.hold, banned = held==="banned";
  const BZR = {adjust:"Adjusted by the team", grant:"Gift from the team (spending only)", achievement:"Achievement", spend:"Shop purchase", checkin:"Check-in", visit:"Verified visit", going:"Someone going", attend:"Show attended", review:"Review", follow:"New follower", favourite:"Added to favourites"};
  const conf = Z.confirm ? `<div class="card" role="alertdialog" aria-labelledby="bz-h" style="border-color:var(--accent)"><h4 id="bz-h">${BZ_TXT[Z.confirm][0]}</h4><p>${BZ_TXT[Z.confirm][1]}</p>
    <div class="chips"><button class="cta" data-bz-act="${Z.confirm}">${BZ_TXT[Z.confirm][2]}</button><button data-bz-act="noconfirm">Cancel</button></div></div>` : "";
  const pts = (m.recent || []).map(h=>`<li>${esc(BZR[h.r] || String(h.r).replace(/_/g, " "))}${/^admin:/.test(h.ref || "") ? " · " + esc(String(h.ref).split(":").slice(2).join(":")) : ""}: <b>${h.a > 0 ? "+" : ""}${h.a}</b> <span class="muted">${admDay(h.t)}</span></li>`).join("");
  const log = (m.log || []).map(x=>`<li><span class="muted">${admD(x.t)}</span> ${esc(ACT_VERB[x.a] || String(x.a).replace(/_/g, " "))}${x.l ? " · " + esc(x.l) : ""}</li>`).join("");
  return search + `<div class="card" aria-live="polite"><h3>${m.kind==="venue" ? "🍻" : "🎤"} ${esc(m.name || m.id)}${m.test ? ` <span class="tag">TEST</span>` : ""}</h3>
    <p>Level <b>${m.level}</b> · ${n(m.earned)} points earned · <b>${n(m.balance)}</b> to spend</p>
    <p>${m.followers || 0} followers · ${m.reviews || 0} reviews · ${m.achievements || 0} achievements · ${(m.owned || []).length} shop item${(m.owned || []).length===1 ? "" : "s"} · ${m.shows_30 || 0} shows in the last 30 days${m.district ? " · " + esc(m.district) : ""}</p>
    <p>👤 Owner: ${m.owner ? `<b>${esc(m.owner)}</b>` : `<span class="muted">nobody yet</span>`}${m.pending_claims ? ` · <span class="tag">${m.pending_claims} claim${m.pending_claims > 1 ? "s" : ""} waiting</span>` : ""}</p>
    ${held || m.hidden ? `<p>${held ? `<b>${banned ? "⛔ Banned" : "🧊 Frozen"}</b>` : ""}${held && m.hidden ? " · " : ""}${m.hidden ? "<b>🗑 Removed from the map</b> (kept in Admin → Removed; only its owner and admins can see it)" : ""}</p>` : `<p class="muted">Visible to everyone, no holds.</p>`}
    <div class="chips" role="group" aria-label="Profile actions">
      <button ${m.kind==="venue" ? "data-bar" : "data-act"}="${esc(m.id)}">👁 See its public page</button>
      <button data-biz="open" data-kind="${m.kind}" data-v="${esc(m.id)}">💼 Open its dashboard (as the owner sees it, with every tool)</button>
      <button data-rmv="${m.hidden ? "restore" : "remove"}" data-kind="${m.kind}" data-id="${esc(m.id)}"${s.rmv.busy ? " disabled" : ""}>${m.hidden ? "↩ Put it back on the map" : "🗑 Remove from the map"}</button>
      ${banned ? "" : held ? `<button data-bz-act="unfreeze">Unfreeze</button>` : `<button data-bz-act="freeze">Freeze it</button>`}
    </div>
    <p class="muted">Hiding takes it off the map, lists and search for everyone except its owner and admins. Freezing is silent: it carries on as normal, but points and achievements it earns are held until you unfreeze.</p></div>
  ${conf}
  <div class="card"><details open><summary><b>Points</b></summary>
    <p class="muted">Use a minus sign to take points off. The owner gets a notification with your reason.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><div><label for="bz-amt"><b>Points</b></label><input id="bz-amt" data-bz-in="amt" inputmode="numeric" value="${esc(Z.amt)}" style="width:110px" placeholder="e.g. 50"></div>
    <div style="flex:1;min-width:200px"><label for="bz-why"><b>Reason</b> (the owner sees this)</label><input id="bz-why" data-bz-in="why" maxlength="200" value="${esc(Z.why)}" placeholder="e.g. Check-ins that didn’t register on 9 Dec"></div></div>
    <fieldset class="chips" style="border:0;padding:0;margin:8px 0 0"><legend class="muted" style="padding:0">What are the points for?</legend>
      <label class="chip"><input type="radio" name="bz-kind" data-bz-kind="earned"${Z.spend ? "" : " checked"}> Earned: they count towards level and leaderboards</label>
      <label class="chip"><input type="radio" name="bz-kind" data-bz-kind="spend"${Z.spend ? " checked" : ""}> Just for spending in the shop</label></fieldset>
    ${Z.err ? `<p class="un-bad" role="alert">${esc(Z.err)}</p>` : ""}
    <div class="chips"><button class="cta" data-bz-act="adjust">Change its points</button><button data-bz-act="recheck">Re-check achievements</button>
      <button data-bz-act="ask:reset">Reset its points…</button><button data-bz-act="ask:fresh">Start from zero…</button></div></details></div>
  <div class="card"><details><summary><b>Owner</b></summary>
    ${m.owner ? `<p>Run by <b>${esc(m.owner)}</b>.</p><button data-bz-act="ask:rmowner">Remove the owner…</button>` : `<p class="muted">Nobody runs it yet.</p>`}
    <label for="bz-own"><b>${m.owner ? "Hand it to someone else" : "Make someone the owner"}</b> (display name)</label>
    <div class="row" style="gap:8px;flex-wrap:wrap"><input id="bz-own" data-bz-in="owner" value="${esc(Z.owner)}" placeholder="Display name" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:160px"><button data-bz-act="setowner">Make them the owner</button></div>
    <p class="muted">They’re verified straight away and get a notification.</p></details></div>
  <div class="card"><details><summary><b>Recent points</b> (latest 25)</summary>${pts ? `<ul>${pts}</ul>` : `<p class="muted">No points yet.</p>`}</details>
    <details><summary><b>Admin activity</b></summary>${log ? `<ul class="alog">${log}</ul>` : `<p class="muted">No admin changes yet.</p>`}</details></div>`;
}
app.addEventListener("input", e=>{ const i = e.target.closest("[data-bz-in]"); if(!i) return; s.bz[i.dataset.bzIn] = i.value; s.bz.err = ""; if(i.dataset.bzIn==="q"){ render(true); const q = document.getElementById("bz-q"); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } } });
app.addEventListener("change", e=>{ const k = e.target.closest("[data-bz-kind]"); if(k){ s.bz.spend = k.dataset.bzKind==="spend"; } });
app.addEventListener("click", async e=>{
  const o = e.target.closest("[data-bz-open]"); if(o){ const [k, ...rest] = o.dataset.bzOpen.split(":"); bzOpen(k, rest.join(":")); return; }
  const b = e.target.closest("[data-bz-act]"); if(!b) return;
  const Z = s.bz, m = Z.sel, v = b.dataset.bzAct; if(!m || m==="loading") return;
  if(v.startsWith("ask:")){ Z.confirm = v.slice(4); render(true); const c = document.getElementById("bz-h"); if(c) c.scrollIntoView({block:"center"}); return; }
  if(v==="noconfirm"){ Z.confirm = null; render(true); return; }
  const K = {p_kind:m.kind, p_target:m.id}; let r, note;
  b.disabled = true;
  if(v==="adjust"){
    const n = parseInt(String(Z.amt).replace(/[−–]/g, "-"), 10);
    if(!n || Math.abs(n) > 100000){ Z.err = "Enter a number of points, like 50 or −50 (up to 100,000)."; b.disabled = false; render(true); return; }
    if(Z.why.trim().length < 3){ Z.err = "Add a short reason. The owner will see it."; b.disabled = false; render(true); return; }
    r = await admCall("admin_biz_points", Object.assign({p_amount:n, p_reason:Z.why.trim(), p_spend_only:!!Z.spend && n > 0}, K));
    if(!r.error){ note = `${n > 0 ? "Added" : "Took off"} ${Math.abs(n)} points${Z.spend && n > 0 ? " (just for spending)" : ""}.`; Z.amt = ""; Z.why = ""; }
  }
  else if(v==="recheck"){ r = await admCall("admin_biz_recheck", K); if(!r.error) note = +r.data ? `Found ${r.data} achievement${+r.data > 1 ? "s" : ""} it had earned but not been given.` : "Nothing was missing."; }
  else if(v==="reset"){ r = await admCall("admin_biz_points_reset", K); if(!r.error) note = "Points reset. It keeps what it earned, and the owner has been told."; }
  else if(v==="fresh"){ r = await admCall("admin_biz_fresh", K); if(!r.error) note = "It starts again from zero, and the owner has been told."; }
  else if(v==="rmowner"){ r = await admCall("admin_biz_owner", Object.assign({p_action:"remove", p_name:null}, K)); if(!r.error) note = "The owner was removed and told."; }
  else if(v==="setowner"){
    if(Z.owner.trim().length < 2){ Z.err = ""; toolNote("Who should own it?", "Type their display name first."); b.disabled = false; render(true); return; }
    r = await admCall("admin_biz_owner", Object.assign({p_action:"set", p_name:Z.owner.trim()}, K), "Check the display name is right and try again.");
    if(!r.error){ note = `${Z.owner.trim()} now runs it and has been told.`; Z.owner = ""; }
  }
  else if(v==="freeze"){ r = await admCall("admin_freeze", K); if(!r.error) note = "Frozen. The owner won’t be told."; }
  else if(v==="unfreeze"){ r = await admCall("admin_hold", Object.assign({p_action:"unfreeze"}, K)); if(!r.error) note = "Unfrozen: anything held back now counts."; }
  Z.confirm = null;
  if(r && !r.error){ toolNote("Done", note || "Done."); bzOpen(m.kind, m.id); } else render(true);
});


/* --- Development notes (migration 132): the owner's own to-do list, with tags, status and urgency --- */
const DN_TAGS = [["fix","🐞 Fix"], ["change","🔧 Change"], ["add","➕ Add"], ["remove","➖ Remove"], ["idea","💡 Idea"], ["question","❓ Question"], ["other","📝 Other"]];
const DN_TAG = Object.fromEntries(DN_TAGS), DN_URG = {3:"🔴 Urgent", 2:"🟠 Soon", 1:"🟢 Some time"}, DN_ST = {todo:"To do", doing:"Doing", done:"Done"};
s.dn = {list:null, tag:"all", show:"open", form:null, copied:false};
const dnBlank = () => ({id:null, body:"", tag:"fix", status:"todo", urgency:2, link_kind:"", link_id:"", link_label:"", q:"", err:""});
async function loadDevNotes(){ const {data, error} = await sb.rpc("admin_dev_notes"); s.dn.list = error ? [] : data || []; if(s.tab==="admin") render(true); }
const dnShown = () => (s.dn.list || []).filter(n=>(s.dn.tag==="all" || n.tag===s.dn.tag) && (s.dn.show==="all" || (s.dn.show==="open" ? n.status!=="done" : n.status==="done")));
function dnLinkMatches(f){
  const q = fold(f.q.trim()); if(q.length < 2 || f.link_kind==="member") return [];
  return f.link_kind==="act" ? acts.filter(a=>fold(unesc(a.name)).includes(q)).slice(0, 8).map(a=>[a.id, unesc(a.name)])
    : Object.entries(bars).filter(([id, b])=>fold(unesc(b.name)).includes(q)).slice(0, 8).map(([id, b])=>[id, unesc(b.name)]);
}
function dnFormHtml(){
  const f = s.dn.form; if(!f) return "";
  const m = dnLinkMatches(f);
  return `<div class="card" style="border-color:var(--accent)"><h3>${f.id ? "Edit note" : "New note"}</h3>
    <label for="dn-body"><b>Note</b></label><textarea id="dn-body" data-dn-in="body" rows="4" maxlength="2000" placeholder="What needs doing, and anything that helps, e.g. which page and what you tapped">${esc(f.body)}</textarea>
    <fieldset class="chips" style="border:0;padding:0;margin:8px 0 0"><legend><b>Tag</b></legend>${DN_TAGS.map(([k, l])=>`<label class="chip"><input type="radio" name="dn-tag" data-dn-set="tag" value="${k}"${f.tag===k ? " checked" : ""}> ${l}</label>`).join("")}</fieldset>
    <fieldset class="chips" style="border:0;padding:0;margin:8px 0 0"><legend><b>How urgent?</b></legend>${[3,2,1].map(u=>`<label class="chip"><input type="radio" name="dn-urg" data-dn-set="urgency" value="${u}"${+f.urgency===u ? " checked" : ""}> ${DN_URG[u]}</label>`).join("")}</fieldset>
    <fieldset class="chips" style="border:0;padding:0;margin:8px 0 0"><legend><b>Status</b></legend>${Object.entries(DN_ST).map(([k, l])=>`<label class="chip"><input type="radio" name="dn-st" data-dn-set="status" value="${k}"${f.status===k ? " checked" : ""}> ${l}</label>`).join("")}</fieldset>
    <label for="dn-lk" style="margin-top:8px;display:block"><b>About</b> (optional)</label>
    <select id="dn-lk" data-dn-in="link_kind"><option value="">Nothing in particular</option><option value="venue"${f.link_kind==="venue" ? " selected" : ""}>A bar</option><option value="act"${f.link_kind==="act" ? " selected" : ""}>An act</option><option value="member"${f.link_kind==="member" ? " selected" : ""}>A member</option></select>
    ${!f.link_kind ? "" : f.link_id ? `<p>🔗 <b>${esc(f.link_label || f.link_id)}</b> <button class="lnk" data-dn="unlink">Change</button></p>` :
      f.link_kind==="member" ? `<label for="dn-q" class="sr-only">Member's display name</label><div class="row" style="gap:8px"><input id="dn-q" data-dn-in="q" value="${esc(f.q)}" placeholder="Their display name" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1"><button data-dn="linkmem">Link</button></div>`
      : `<label for="dn-q" class="sr-only">Name</label><input id="dn-q" data-dn-in="q" value="${esc(f.q)}" placeholder="Type part of the name" autocomplete="off" spellcheck="false">${m.length ? `<ul class="mem-res">${m.map(([id, n])=>`<li><button data-dn="link" data-id="${esc(id)}" data-n="${esc(n)}">${esc(n)}</button></li>`).join("")}</ul>` : ""}`}
    ${f.err ? `<p class="un-bad" role="alert">${esc(f.err)}</p>` : ""}
    <div class="chips" style="margin-top:8px"><button class="cta" data-dn="save">Save note</button><button data-dn="cancel">Cancel</button>${f.id ? `<button data-dn="delask">Delete…</button>` : ""}</div>
    ${f.delask ? `<p role="alert">Delete this note for good? <button class="cta" data-dn="del">Yes, delete it</button> <button data-dn="nodel">Keep it</button></p>` : ""}</div>`;
}
function dnCopyText(){
  const list = dnShown(); if(!list.length) return "";
  return "Cyprus Nights development notes (" + list.length + "):\n\n" + list.map((n, i)=>`${i + 1}. [${DN_TAG[n.tag].replace(/^\S+ /, "")}, ${DN_URG[n.urgency].replace(/^\S+ /, "")}, ${DN_ST[n.status]}]${n.link_label ? " About " + ({venue:"bar", act:"act", member:"member"}[n.link_kind] || "") + " “" + n.link_label + "”:" : ""} ${n.body}`).join("\n\n");
}
function devNotesHtml(){
  const D = s.dn; if(D.list===null) return `<p class="muted" role="status">Loading…</p>`;
  const all = D.list, open = all.filter(n=>n.status!=="done"), list = dnShown();
  const cnt = k => all.filter(n=>n.status!=="done" && (k==="all" || n.tag===k)).length;
  const row = n => `<li class="dn-row${n.status==="done" ? " dn-done" : ""}"><div><span class="tag">${DN_TAG[n.tag]}</span> <span class="tag">${DN_URG[n.urgency]}</span> <span class="tag">${DN_ST[n.status]}</span>
      ${n.link_label ? ` <button class="lnk" ${n.link_kind==="venue" ? `data-bar="${esc(n.link_id)}"` : n.link_kind==="act" ? `data-act="${esc(n.link_id)}"` : `data-dn="openmem" data-n="${esc(n.link_label)}"`}>🔗 ${esc(n.link_label)}</button>` : ""}</div>
    <p style="white-space:pre-wrap;margin:6px 0">${esc(n.body)}</p>
    <p class="muted" style="margin:0">${n.by ? esc(n.by) + " · " : ""}${admD(n.at)}${n.upd && n.upd!==n.at ? " · changed " + admD(n.upd) : ""}</p>
    <div class="chips">${n.status!=="doing" && n.status!=="done" ? `<button data-dn="st" data-id="${n.id}" data-v="doing">Start it</button>` : ""}${n.status!=="done" ? `<button data-dn="st" data-id="${n.id}" data-v="done">✓ Done</button>` : `<button data-dn="st" data-id="${n.id}" data-v="todo">Reopen</button>`}<button data-dn="edit" data-id="${n.id}">Edit</button></div></li>`;
  return `<div class="card"><div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><h3 style="margin:0">Dev notes <span class="muted" style="font-weight:400">(${open.length} open)</span></h3>
      ${D.form ? "" : `<button class="cta" data-dn="new">＋ New note</button>`}</div></div>
    ${dnFormHtml()}
    <div class="card"><div class="seg seg-wrap" role="group" aria-label="Filter by tag"><button data-dn="tag" data-v="all" class="${D.tag==="all" ? "on" : ""}" aria-pressed="${D.tag==="all"}">All (${cnt("all")})</button>${DN_TAGS.map(([k, l])=>`<button data-dn="tag" data-v="${k}" class="${D.tag===k ? "on" : ""}" aria-pressed="${D.tag===k}">${l} (${cnt(k)})</button>`).join("")}</div>
      <div class="seg" role="group" aria-label="Which notes" style="margin-top:6px">${[["open","Open"], ["done","Done"], ["all","Everything"]].map(([k, l])=>`<button data-dn="show" data-v="${k}" class="${D.show===k ? "on" : ""}" aria-pressed="${D.show===k}">${l}</button>`).join("")}</div>
      ${list.length ? `<div class="chips" style="margin-top:8px"><button data-dn="copy">📋 Copy ${list.length===1 ? "this note" : "these " + list.length + " notes"} for Claude</button>${D.copied ? `<span role="status">Copied! Paste it into your chat with Claude.</span>` : ""}</div>` : ""}
      ${D.copyFallback ? `<label for="dn-copy" class="muted">Your phone didn’t allow copying, so here’s the text to copy by hand:</label><textarea id="dn-copy" rows="6" readonly>${esc(D.copyFallback)}</textarea>` : ""}
      ${list.length ? `<ul class="dn-list">${list.map(row).join("")}</ul>` : `<p class="muted">${all.length ? "No notes match." : "No notes yet. Tap “New note” to add the first."}</p>`}</div>`;
}
app.addEventListener("input", e=>{ const i = e.target.closest("[data-dn-in]"); if(!i || !s.dn.form) return; const f = s.dn.form, k = i.dataset.dnIn; f[k] = i.value; f.err = "";
  if(k==="link_kind"){ f.link_id = ""; f.link_label = ""; f.q = ""; render(true); }
  else if(k==="q" && f.link_kind!=="member"){ render(true); const q = document.getElementById("dn-q"); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } } });
app.addEventListener("change", e=>{ const r = e.target.closest("[data-dn-set]"); if(r && s.dn.form){ s.dn.form[r.dataset.dnSet] = r.dataset.dnSet==="urgency" ? +r.value : r.value; } });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-dn]"); if(!b) return;
  const D = s.dn, v = b.dataset.dn, f = D.form;
  if(v==="new"){ D.form = dnBlank(); render(true); const t = document.getElementById("dn-body"); if(t) t.focus(); return; }
  if(v==="cancel"){ D.form = null; render(true); return; }
  if(v==="tag" || v==="show"){ D[v] = b.dataset.v; D.copied = false; D.copyFallback = null; render(true); return; }
  if(v==="edit"){ const n = D.list.find(x=>String(x.id)===b.dataset.id); if(n){ D.form = Object.assign(dnBlank(), n, {link_kind:n.link_kind || "", link_id:n.link_id || "", link_label:n.link_label || ""}); render(true); scrollTo(0, 0); } return; }
  if(v==="link" && f){ f.link_id = b.dataset.id; f.link_label = b.dataset.n; render(true); return; }
  if(v==="linkmem" && f){ if(f.q.trim().length < 2) return; f.link_id = f.q.trim(); f.link_label = f.q.trim(); render(true); return; }
  if(v==="unlink" && f){ f.link_id = ""; f.link_label = ""; render(true); return; }
  if(v==="delask" && f){ f.delask = true; render(true); return; }
  if(v==="nodel" && f){ f.delask = false; render(true); return; }
  if(v==="openmem"){ s.adm.sub = "members"; s.mem.q = b.dataset.n; render(true); const {data} = await sb.rpc("admin_member_search", {p_q:b.dataset.n}); s.mem.res = data || []; const hit = (data || []).find(x=>x.name.toLowerCase()===b.dataset.n.toLowerCase()); if(hit) admOpenMember(hit.id); else render(true); return; }
  if(v==="copy"){ const txt = dnCopyText(); D.copied = false; D.copyFallback = null;
    try{ await navigator.clipboard.writeText(txt); D.copied = true; }catch(_){ D.copyFallback = txt; }
    render(true); return; }
  if(v==="st"){ b.disabled = true; const r = await admCall("admin_dev_note_status", {p_id:+b.dataset.id, p_status:b.dataset.v}); if(!r.error) loadDevNotes(); return; }
  if(v==="del" && f){ const r = await admCall("admin_dev_note_delete", {p_id:f.id}); if(!r.error){ D.form = null; toolNote("Deleted", "The note is gone."); loadDevNotes(); } return; }
  if(v==="save" && f){
    if(!f.body.trim()){ f.err = "Write the note first."; render(true); return; }
    b.disabled = true;
    const r = await admCall("admin_dev_note_save", {p_id:f.id, p_body:f.body.trim(), p_tag:f.tag, p_status:f.status, p_urgency:+f.urgency,
      p_link_kind:f.link_kind && f.link_id ? f.link_kind : null, p_link_id:f.link_id || null, p_link_label:f.link_label || null});
    if(!r.error){ D.form = null; loadDevNotes(); }
  }
});


/* --- Stats (migration 133) --- */
s.ast = {days:30, d:null, busy:false, err:false};
async function loadAdmStats(){ const A = s.ast; A.busy = true; A.err = false; render(true);
  const {data, error} = await sb.rpc("admin_stats", {p_days:A.days}); A.busy = false; A.err = !!error; A.d = error ? A.d : data; if(s.tab==="admin") render(true); }
function astBars(rows, label, val, max){ max = max || Math.max(1, ...rows.map(val));
  return `<ul class="ast-bars">${rows.map(r=>`<li><span class="ast-l">${label(r)}</span><span class="ast-t" aria-hidden="true"><span style="width:${Math.max(2, Math.round(val(r) / max * 100))}%"></span></span><b>${val(r)}</b></li>`).join("")}</ul>`; }
function astTrend(tr, key, title){
  const max = Math.max(1, ...tr.map(x=>x[key])), W = 300, H = 70, bw = W / tr.length;
  const total = tr.reduce((a, x)=>a + x[key], 0), best = tr.reduce((a, x)=>x[key] > a[key] ? x : a, tr[0]);
  const lbl = d => new Date(d + "T12:00:00").toLocaleDateString("en-GB", {day:"numeric", month:"short"});
  return `<figure class="ast-fig"><figcaption><b>${title}</b>, last 30 days: ${total} in all${total ? `, most on ${lbl(best.day)} (${best[key]})` : ""}.</figcaption>
    <svg viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="${title} per day for the last 30 days. ${total} in all." style="width:100%;height:auto;display:block">
      <line x1="0" y1="${H}" x2="${W}" y2="${H}" stroke="rgba(255,255,255,.25)" stroke-width="1"/>
      ${tr.map((x, i)=>{ const h = x[key] ? Math.max(2, x[key] / max * (H - 4)) : 0; return h ? `<rect x="${(i * bw + 1).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--accent)"><title>${lbl(x.day)}: ${x[key]}</title></rect>` : ""; }).join("")}
      <text x="0" y="${H + 12}" font-size="10" fill="currentColor" opacity=".7">${lbl(tr[0].day)}</text><text x="${W}" y="${H + 12}" font-size="10" fill="currentColor" opacity=".7" text-anchor="end">Today</text></svg>
    <details><summary class="muted">Show as a table</summary><table class="ast-tbl"><thead><tr><th scope="col">Day</th><th scope="col">${title}</th></tr></thead><tbody>${tr.slice().reverse().map(x=>`<tr><td>${lbl(x.day)}</td><td>${x[key]}</td></tr>`).join("")}</tbody></table></details></figure>`;
}
function admStatsHtml(){
  const A = s.ast, d = A.d;
  const per = `<div class="seg" role="group" aria-label="Period">${[[7,"7 days"],[30,"30 days"],[90,"90 days"],[365,"A year"]].map(([n, l])=>`<button data-ast="${n}" class="${A.days===n ? "on" : ""}" aria-pressed="${A.days===n}">${l}</button>`).join("")}</div>`;
  if(!d) return `<div class="card">${per}<p class="muted" role="status">${A.err ? "The stats couldn’t be loaded. <button class='lnk' data-ast='" + A.days + "'>Try again</button>" : "Loading…"}</p></div>`;
  const n = x => (+x || 0).toLocaleString("en-GB"), P = d.people, Ac = d.activity, B = d.business, Pt = d.points, Dv = d.devices, Hl = d.health;
  const tile = (v, l, sub) => `<div class="ast-tile"><b>${n(v)}</b><span>${l}</span>${sub ? `<span class="muted">${sub}</span>` : ""}</div>`;
  const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
  const per1 = A.days===365 ? "this year" : `last ${A.days} days`;
  const hrs = Object.entries(d.hours || {}).map(([h, c])=>({h:+h, c})).sort((a, b)=>((a.h + 18) % 24) - ((b.h + 18) % 24));
  return `<div class="card">${per}<p class="muted" style="margin:6px 0 0">Numbers marked “${per1}” follow this choice. ${A.busy ? "Updating…" : ""}</p></div>
  ${Dv.week==null ? "" : foldCard("ast:visitors", "👀 Visitors", true, `<div class="ast-grid">${tile(Dv.today, "today")}${tile(Dv.week, "last 7 days")}${tile(Dv.new_7, "new", "first visit in the last 7 days")}${tile(Dv.ret_7, "returning", "had visited before that")}${tile(Dv.all_time, "in all", Dv.since ? "since " + fmtLong(Dv.since) : "")}</div>
    <p class="muted">A visitor is one phone or browser, signed in or not, on the website or the Android app. Someone who uses two counts twice. Up to 24 December some of our own test visits were counted too.</p>`)}
  ${foldCard("ast:people", "👥 People", true, `<div class="ast-grid">${tile(P.members, "members", `${n(P.named)} with a display name`)}${tile(P.new, "new members", per1)}${tile(P.active_1, "active today", "checked in, earned points or messaged")}${tile(P.active_7, "active this week")}${tile(P.active_30, "active this month")}${tile(P.push, "with notifications on", pct(P.push, P.members) + " of members")}</div>`)}
  ${foldCard("ast:activity", "📍 Activity", true, `<div class="ast-grid">${tile(Ac.checkins, "check-ins", per1)}${tile(Ac.stays, "verified visits", pct(Ac.stays, Ac.checkins) + " of check-ins")}${tile(Ac.auto_stays, "stays tracked by the app")}${tile(Ac.reviews, "reviews", per1)}${tile(Ac.messages, "friend messages", per1)}${tile(Ac.views, "profile views", per1)}</div>`)}
  ${foldCard("ast:trend", "📈 Growth", true, (d.trend && d.trend.length ? astTrend(d.trend, "checkins", "Check-ins") + astTrend(d.trend, "signups", "New members") + astTrend(d.trend, "devices", "Phones and computers that opened the app") : "") +
    `<div class="ast-grid">${tile(Dv.app_7, "opened the Android app", "last 7 days")}${tile(Dv.web_7, "opened the website", "last 7 days")}${tile(Dv.today, "opened it today")}${tile(d.beta.used, "joined with a beta code", n(d.beta.codes) + " codes still open")}</div>${Dv.since ? "" : `<p class="muted">Counting app and website opens starts after your next upload, one tick per phone or computer per day.</p>`}`)}
  ${foldCard("ast:biz", "💼 Businesses", false, `<div class="ast-grid">${tile(B.bars, "bars on the map")}${tile(B.acts, "acts")}${tile(B.owned_bars, "bars with a verified owner", pct(B.owned_bars, B.bars))}${tile(B.owned_acts, "acts run by the act")}${tile(B.owners, "verified owners")}${tile(B.claims_waiting, "claims waiting")}${tile(B.shows_ahead, "shows in the next 30 days")}</div>`)}
  ${foldCard("ast:points", "🪙 Points", false, `<div class="ast-grid">${tile(Pt.given, "member points earned", per1)}${tile(Pt.spent, "member points spent", pct(Pt.spent, Pt.given) + " of what was earned")}${tile(Pt.biz_given, "business points earned", per1)}${tile(Pt.biz_spent, "business points spent")}</div>`)}
  ${foldCard("ast:where", "🍻 Busiest bars and districts", false, `<h4>Bars with the most check-ins (${per1})</h4>${d.top_bars.length ? astBars(d.top_bars, r=>esc(r.name) + ` <span class="muted">${esc(r.district || "")}</span>`, r=>r.n) : `<p class="muted">No check-ins yet.</p>`}
    <h4>Districts</h4>${d.districts.length ? astBars(d.districts, r=>esc(r.district), r=>r.n) : `<p class="muted">No check-ins yet.</p>`}
    <h4>When people check in (Cyprus time)</h4>${hrs.length ? astBars(hrs, r=>String(r.h).padStart(2, "0") + ":00", r=>r.c) : `<p class="muted">No check-ins yet.</p>`}`)}
  ${foldCard("ast:health", "🩺 Health", true, `<div class="ast-grid">${tile(Hl.errors_7, "app errors", "last 7 days")}${tile(Hl.reports_open, "open problem reports")}${tile(Hl.flags_open, "frozen or banned accounts")}</div>
    <div class="chips">${Hl.errors_7 ? `<button data-adm-tab="errors">See the errors</button>` : ""}${Hl.reports_open ? `<button data-adm-tab="reports">See the reports</button>` : ""}<button data-adm-tab="safety">Safety</button></div>`)}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-ast]"); if(!b) return; s.ast.days = +b.dataset.ast; loadAdmStats(); });


/* --- Undo (migration 134) --- */
const UNDOABLE = new Set(["admin_adjust_points", "admin_biz_points", "admin_biz_hide", "admin_freeze", "admin_set_setting"]);
const UNDO_ERR = {already_undone:"That was already undone.", too_old:"Only changes from the last 7 days can be undone.", cant_undo:"That kind of change can’t be undone here.", not_held:"It isn’t frozen any more."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-undo]"); if(!b) return;
  if(b.dataset.sure!=="1"){ b.dataset.sure = "1"; b.textContent = "Sure? Tap again to undo"; return; }
  b.disabled = true;
  const {error} = await sb.rpc("admin_undo", {p_id:+b.dataset.undo});
  if(error){ const k = Object.keys(UNDO_ERR).find(x=>(error.message || "").includes(x)); toolNote("Not undone", k ? UNDO_ERR[k] : "That didn’t work. Please try again."); render(true); return; }
  toolNote("Undone", "That change has been reversed. If it was about points, the person was told about the correction.");
  if(s.bz && s.bz.sel && s.bz.sel.id) bzOpen(s.bz.sel.kind, s.bz.sel.id);
  loadActivity(true); loadSettings();
});
/* --- Settings without an upload (migration 134) --- */
const FEATS = [["messages","💬 Messages between friends","Friends can send each other messages."], ["shop","🛍 Points shop","Members and businesses can buy things with points."],
  ["review_photos","📷 Review photos","Members who unlocked it can add photos to reviews."], ["leaderboards","🏅 Leaderboards","The Leaderboards button in the menu."]];
const TEXTS = [["earn_member","How members earn points"], ["earn_venue","How bars earn points"], ["earn_act","How acts earn points"]];
s.aset = {feats:{}, prices:null, q:"", which:"member", draft:{}, err:"", ach:"", achPts:"", texts:null};
async function loadAdmSettings(){ const A = s.aset; await loadSettings();
  if(!A.prices){ const {data} = await sb.rpc("admin_price_list"); A.prices = data || {member:[], business:[]}; }
  A.texts = A.texts || Object.assign({}, SETTINGS.texts || {});
  if(s.tab==="admin") render(true); }
async function admSaveSetting(key, value, note){
  const r = await admCall("admin_set_setting", {p_key:key, p_value:value});
  if(!r.error){ SETTINGS[key] = value; if(key==="features") s.aset.feats = {}; applySettings(); toolNote("Saved", note || "The change is live for everyone. You can undo it from the activity log."); render(true); }
}
function admSettingsHtml(){
  const A = s.aset, F = SETTINGS.features || {};
  const feats = FEATS.map(([k, l, d])=>`<label class="adm-set-row"><input type="checkbox" data-aset-feat="${k}"${A.feats[k] ?? F[k]!==false ? " checked" : ""}> <span><b>${l}</b><br><span class="muted">${d}</span></span></label>`).join("");
  const which = A.which, ovKey = which==="member" ? "prices" : "biz_prices", ov = SETTINGS[ovKey] || {}, list = A.prices ? A.prices[which] || [] : null;
  const q = A.q.trim().toLowerCase(), shown = !list ? [] : list.filter(x=>!q || x.item.toLowerCase().includes(q)).slice(0, 40);
  const priceRows = !list ? `<p class="muted" role="status">Loading…</p>` : shown.map(x=>{ const cur = ov[x.item]; return `<div class="adm-set-row"><span style="flex:1;min-width:140px"><code>${esc(x.item)}</code> <span class="muted">built-in ${x.price}</span>${cur!=null ? ` <span class="tag">now ${cur}</span>` : ""}</span>
      <label class="sr-only" for="pr-${esc(x.item)}">New price for ${esc(x.item)}</label><input type="number" min="0" max="1000000" id="pr-${esc(x.item)}" data-aset-price="${esc(x.item)}" value="${A.draft[ovKey + ":" + x.item] ?? (cur ?? "")}" placeholder="${x.price}">
      ${cur!=null ? `<button class="lnk" data-aset-unprice="${esc(x.item)}">Back to ${x.price}</button>` : ""}</div>`; }).join("") + (list.length > shown.length ? `<p class="muted">Showing ${shown.length} of ${list.length}. Type part of an item name to find others.</p>` : "");
  const achOv = SETTINGS.achv_points || {}, achList = Object.values(ACH);
  const achRows = Object.keys(achOv).map(c=>`<li>${ACH[c] ? esc(ACH[c].name) : esc(c)}: <b>${achOv[c]}</b> points <button class="lnk" data-aset-unach="${esc(c)}">Back to normal</button></li>`).join("");
  return `${foldCard("aset:feat", "🔌 Feature switches", true, `<p class="muted">Turning something off hides it in the app straight away and the database refuses it too. Nothing is deleted: turn it back on and everything is still there.</p>${feats}<button class="cta" data-aset="feats">Save switches</button>`)}
  ${foldCard("aset:prices", "💰 Shop prices", false, `<div class="seg" role="group" aria-label="Which shop"><button data-aset-which="member" class="${which==="member" ? "on" : ""}" aria-pressed="${which==="member"}">Members’ shop</button><button data-aset-which="business" class="${which==="business" ? "on" : ""}" aria-pressed="${which==="business"}">Business shop</button></div>
    <p class="muted">Leave a box empty to keep the built-in price. Business items start with <code>venue:</code> or <code>act:</code>. Things already bought aren’t affected.</p>
    <label for="aset-q" class="sr-only">Find an item</label><input id="aset-q" data-aset-in="q" value="${esc(A.q)}" placeholder="Find an item, e.g. gold, frame, slot, ban" autocomplete="off" spellcheck="false">
    ${priceRows}<button class="cta" data-aset="prices">Save prices</button>`)}
  ${foldCard("aset:ach", "🏆 Achievement points", false, `<p class="muted">Points a member gets for unlocking an achievement. Points already given out don’t change.</p>
    ${achRows ? `<ul>${achRows}</ul>` : `<p class="muted">All achievements use their normal points.</p>`}
    <div class="adm-set-row"><label class="sr-only" for="aset-ach">Achievement</label><select id="aset-ach" data-aset-in="ach"><option value="">Choose an achievement…</option>${achList.map(a=>`<option value="${a.code}"${A.ach===a.code ? " selected" : ""}>${esc(a.name)} (${achPts(a)} now)</option>`).join("")}</select>
    <label class="sr-only" for="aset-achp">Points</label><input id="aset-achp" type="number" min="0" max="10000" data-aset-in="achPts" value="${esc(A.achPts)}" placeholder="Points"><button data-aset="ach">Set points</button></div>`)}
  ${foldCard("aset:texts", "📝 Texts", false, `<p class="muted">Replace the “How to earn points” lists. Put one line per way to earn, with the points after a colon, for example <code>Check in at a bar: 2</code>. Leave a box empty to use the built-in list. The tester note shows at the top of the tester guide page.</p>
    ${A.texts ? TEXTS.map(([k, l])=>`<label for="tx-${k}"><b>${l}</b></label><textarea id="tx-${k}" rows="5" data-aset-text="${k}" style="width:100%;box-sizing:border-box">${esc(A.texts[k] || "")}</textarea>`).join("")
      + `<label for="tx-tester_note"><b>Note at the top of the tester guide</b></label><textarea id="tx-tester_note" rows="3" maxlength="600" data-aset-text="tester_note" style="width:100%;box-sizing:border-box">${esc(A.texts.tester_note || "")}</textarea>` : `<p class="muted">Loading…</p>`}
    <button class="cta" data-aset="texts">Save texts</button>`)}`;
}
app.addEventListener("input", e=>{ const t = e.target, A = s.aset;
  if(t.dataset.asetIn){ A[t.dataset.asetIn] = t.value; if(t.dataset.asetIn==="q"){ render(true); const q = document.getElementById("aset-q"); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } } return; }
  if(t.dataset.asetFeat){ A.feats[t.dataset.asetFeat] = t.checked; return; } // kept until saved, so a redraw in between can't undo a tick
  if(t.dataset.asetPrice!=null){ A.draft[(A.which==="member" ? "prices" : "biz_prices") + ":" + t.dataset.asetPrice] = t.value; return; }
  if(t.dataset.asetText && A.texts){ A.texts[t.dataset.asetText] = t.value; } });
app.addEventListener("click", e=>{
  const A = s.aset, w = e.target.closest("[data-aset-which]"); if(w){ A.which = w.dataset.asetWhich; render(true); return; }
  const up = e.target.closest("[data-aset-unprice]"); if(up){ const k = A.which==="member" ? "prices" : "biz_prices", v = Object.assign({}, SETTINGS[k]); delete v[up.dataset.asetUnprice]; delete A.draft[k + ":" + up.dataset.asetUnprice]; admSaveSetting(k, v); return; }
  const ua = e.target.closest("[data-aset-unach]"); if(ua){ const v = Object.assign({}, SETTINGS.achv_points); delete v[ua.dataset.asetUnach]; admSaveSetting("achv_points", v); return; }
  const b = e.target.closest("[data-aset]"); if(!b) return; const v = b.dataset.aset;
  if(v==="feats"){ const f = {}; document.querySelectorAll("[data-aset-feat]").forEach(c=>{ if(!c.checked) f[c.dataset.asetFeat] = false; }); admSaveSetting("features", f, Object.keys(f).length ? "Switched off: " + Object.keys(f).map(k=>FEATS.find(x=>x[0]===k)[1].replace(/^\S+ /, "")).join(", ") + ". It’s live for everyone now." : "Everything is switched on."); return; }
  if(v==="prices"){ const k = A.which==="member" ? "prices" : "biz_prices", out = Object.assign({}, SETTINGS[k]);
    for(const [dk, val] of Object.entries(A.draft)){ if(!dk.startsWith(k + ":")) continue; const it = dk.slice(k.length + 1), n = String(val).trim();
      if(n==="") delete out[it]; else if(/^\d+$/.test(n) && +n <= 1000000) out[it] = +n; else { toolNote("Check the prices", "Prices must be whole numbers of points."); render(true); return; } }
    Object.keys(A.draft).filter(x=>x.startsWith(k + ":")).forEach(x=>delete A.draft[x]); admSaveSetting(k, out, "New prices are live in the shop now."); return; }
  if(v==="ach"){ const n = String(A.achPts).trim(); if(!A.ach || !/^\d+$/.test(n) || +n > 10000){ toolNote("Choose an achievement and points", "Pick an achievement and enter a whole number of points (up to 10,000)."); render(true); return; }
    admSaveSetting("achv_points", Object.assign({}, SETTINGS.achv_points, {[A.ach]:+n}), "From now on that achievement gives " + n + " points."); A.ach = ""; A.achPts = ""; return; }
  if(v==="texts"){ const out = {}; Object.entries(A.texts || {}).forEach(([k, x])=>{ if(String(x || "").trim()) out[k] = String(x).trim().slice(0, 2000); }); admSaveSetting("texts", out, "The texts are updated for everyone."); }
});
/* --- Downloads (migration 134): lists as CSV files --- */
const DL_KINDS = [["members","👥 Members","Display name, join date, beta code, points, check-ins, stays, reviews and any hold. No emails or real names."], ["bars","🍻 Bars","Every bar with its district, contact details, owner and counts."], ["acts","🎤 Acts","Every act with its owner, followers, reviews and upcoming shows."], ["reports","⚑ Problem reports","Every report with who sent it and what happened to it."]];
const csvCell = v => { if(v==null) return ""; const t = typeof v==="object" ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? "'" : "") + t.replace(/"/g, '""')}"` : t; };
function toCsv(rows){ if(!rows.length) return ""; const cols = Object.keys(rows[0]); return [cols.join(",")].concat(rows.map(r=>cols.map(c=>csvCell(r[c])).join(","))).join("\r\n"); }
function admDownloadsHtml(){ return `<div class="card"><h3>Download a list</h3><p class="muted">Files are made on your phone or computer and saved to its Downloads. Keep them private: they include display names.</p>
  ${DL_KINDS.map(([k, l, d])=>`<div class="adm-set-row"><button data-export="${k}">${l}</button><span class="muted" style="flex:1;min-width:180px">${d}</span></div>`).join("")}</div>`; }
app.addEventListener("click", async e=>{
  const b = e.target.closest("button[data-export]"); if(!b) return; b.disabled = true; const old = b.textContent; b.textContent = "Preparing…"; // was data-dl, which clashed with the Deals form
  const r = await admCall("admin_export", {p_what:b.dataset.export}); b.disabled = false; b.textContent = old; if(r.error) return;
  const rows = r.data || []; if(!rows.length){ toolNote("Nothing to download", "That list is empty."); render(true); return; }
  const blob = new Blob(["﻿" + toCsv(rows)], {type:"text/csv;charset=utf-8"}), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `cyprus-nights-${b.dataset.export}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
  toolNote("Downloaded", `${rows.length} rows saved as a spreadsheet file.`); render(true);
});

/* --- Members --- */
s.mem = {q:"", res:null, busy:false, sel:null, amt:"", why:"", err:"", confirmBan:false};
// Ban, restore and reset (migration 100): ban moves everything into a locked store; restore puts it back; reset deletes it
const BAN_TXT = {
  ptsreset:["Reset their points?", "Every shop item is taken off and refunded, points the team added (adjustments and gifts) are removed, and they keep every point they earned from check-ins, stays, reviews, achievements and missions. Their display name, check-ins and reviews stay. They get a notification.", "Yes, reset their points"],
  fresh:["Give them a fresh start?", "Their account becomes brand new: check-ins, stays, reviews and photos, points, achievements, votes, follows, friends, plans and shop items are deleted for good, and points bars and acts got because of them are taken back. They stay signed in and keep their display name, settings and any business they run. This can’t be undone.", "Yes, start them from zero"],
  ban:["Ban and remove everything?", "Everything they’ve done disappears from the app straight away and their check-ins are turned off. They get a short notice. You can undo this later.", "Yes, ban them"],
  restore:["Unban and restore everything?", "Their account works again and everything comes back exactly as it was: check-ins, reviews, points, achievements, votes and follows, plus the points bars and acts got from them.", "Yes, unban and restore"],
  reset:["Unban and reset to zero?", "Their account works again, but everything held by the ban is deleted for good: check-ins, reviews, points, achievements, plans and shop items. Their display name and settings stay. This can’t be undone.", "Yes, unban and reset"]};
const banConfirmHtml = (v, m) => `<div class="card" role="alertdialog" aria-labelledby="ban-h" style="border-color:var(--accent)"><h4 id="ban-h">${BAN_TXT[v][0]}</h4><p>${BAN_TXT[v][1]}</p>
  ${v==="ban" ? `<label for="ban-why"><b>Reason</b> (only admins see this)</label><input id="ban-why" data-mem-in="banWhy" maxlength="300" value="${esc(s.mem.banWhy || "")}" placeholder="e.g. Spoofed location at 6 bars on 12 Dec">` : ""}
  <div class="chips"><button class="cta" data-mem-act="${v}">${BAN_TXT[v][2]}</button><button data-mem-act="noconfirm">Cancel</button></div></div>`;
const banSummaryHtml = m => { const b = s.mem.vault; if(!b) return `<p class="muted" role="status">Loading what the ban is holding…</p>`;
  return `<p>🔒 The ban is holding: <b>${b.visits}</b> check-ins, <b>${b.reviews}</b> reviews, <b>${(+b.points).toLocaleString("en-GB")}</b> points, <b>${b.votes}</b> votes and <b>${b.follows}</b> follows${b.biz_achievements ? `, plus <b>${b.biz_achievements}</b> bar or act achievements they caused` : ""}.${b.reason ? ` <span class="muted">Reason: ${esc(b.reason)}</span>` : ""}</p>`; };
const memStatus = m => m.hold ? (m.hold.status==="banned" ? "⛔ Banned" : "🧊 Frozen since " + admDay(m.hold.since)) : "";
function adminMembersHtml(){
  const M = s.mem, m = M.sel;
  const search = `<div class="card"><h3>Find a member</h3><p class="muted">Search by display name. You’ll see their level, points, recent check-ins and reviews, and the businesses they run.</p>
    <form data-mem-form class="row" style="gap:8px;flex-wrap:wrap"><label for="mem-q" class="sr-only">Display name</label><input id="mem-q" value="${esc(M.q)}" placeholder="Display name" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:160px">
    <button class="cta" type="submit"${M.busy ? " disabled" : ""}>${M.busy ? "Searching…" : "Search"}</button></form>
    ${M.res===null ? "" : !M.res.length ? `<p class="muted" role="status">No member with a display name like that.</p>` :
      `<ul class="mem-res" aria-label="Matching members">${M.res.map(x=>`<li><button data-mem-open="${esc(x.id)}">${esc(x.name)}</button> <span class="muted">level ${x.level} · joined ${admDay(x.joined)}${x.held ? " · " + (x.held==="banned" ? "banned" : "frozen") : ""}</span></li>`).join("")}</ul>`}</div>`;
  if(!m) return search;
  if(m==="loading") return search + `<p class="muted" role="status">Loading…</p>`;
  const hist = (m.history || []).map(h=>`<li>${esc(ptLabel(h))}: <b>${h.a > 0 ? "+" : ""}${h.a}</b> <span class="muted">${admDay(h.t)}</span></li>`).join("");
  const visits = (m.visits || []).map(v=>`<li>${bars[v.venue] ? `<button class="lnk" data-bar="${esc(v.venue)}">${esc(v.name || v.venue)}</button>` : esc(v.name || v.venue)} <span class="muted">${admD(v.at)} · ${v.ok ? "verified" : "not confirmed"}</span></li>`).join("");
  const revs = (m.reviews || []).map(r=>`<li>${esc(r.name)} <span class="muted">${r.rating ? (+r.rating).toFixed(1) + "★ · " : ""}${admDay(r.at)}</span></li>`).join("");
  const owns = (m.owns || []).map(o=>`<li><button class="lnk" ${o.kind==="venue" ? `data-bar` : o.kind==="act" ? `data-act` : `data-taxi`}="${esc(o.id)}">${esc(o.name)}</button> <span class="muted">${o.kind==="venue" ? "bar" : o.kind}</span></li>`).join("");
  const held = m.hold, banned = held && held.status==="banned";
  return search + `<div class="card" aria-live="polite"><h3>${esc(m.name || "Member")}${residTag("members", m._uid)}</h3>
    ${m.name ? `<p><button data-member="${esc(m.name)}">👁 See their trophy page as others see it</button> <button data-nadm="${esc(m.name)}">🌙 Tracked nights</button></p><p class="muted">Opening tracked nights is recorded in the admin log. Only do it to fix a problem, answer their request, or for anonymous stats.</p><p class="muted">For privacy, admins can’t sign in as a member or see their private screens, only what others can see plus the details on this card.</p>` : ""}
    <p>Level <b>${m.level}</b> · ${(+m.earned).toLocaleString("en-GB")} points earned · <b>${(+m.balance).toLocaleString("en-GB")}</b> to spend · joined ${admDay(m.joined)}</p>
    ${held || m.paused ? `<p><b>${memStatus(m)}</b>${held && m.paused ? " · " : ""}${m.paused ? "<b>⏸ Check-ins paused</b>" : ""}</p>` : `<p class="muted">No holds on this account.</p>`}
    ${m.on_board===false ? `<p class="muted">Hidden from the leaderboard.</p>` : ""}
    <p>🔗 Signs in with: ${(m.connected || []).length ? m.connected.map(c=>`<b>${esc(PROVIDER_NAME[c.provider] || c.provider)}</b> <span class="muted">(since ${admDay(c.since)})</span>`).join(", ") : `<span class="muted">unknown</span>`}</p>
    <div class="chips" role="group" aria-label="Account actions">
      ${m.paused ? `<button data-mem-act="unblock">Turn check-ins back on</button>` : `<button data-mem-act="block">Pause check-ins</button>`}
      ${banned ? "" : !held ? `<button data-mem-act="freeze">Freeze account</button>` : `<button data-mem-act="unfreeze">Unfreeze</button>`}
      ${banned ? `<button data-mem-act="ask:restore">Unban and restore everything…</button><button data-mem-act="ask:reset">Unban and reset to zero…</button>` : `<button data-mem-act="ask:ban">Ban and remove everything…</button>`}
      <button data-mem-act="ask:ptsreset">Reset their points…</button>
      ${held ? "" : `<button data-mem-act="ask:fresh">Fresh start (wipe everything, no ban)…</button>`}
    </div>
    ${banned ? banSummaryHtml(m) : ""}
    ${M.confirm ? banConfirmHtml(M.confirm, m) : ""}
    <p class="muted">Pausing stops new check-ins and tells them. Freezing is silent: they carry on as normal, but nothing they earn counts until you unfreeze. <b>Banning</b> hides everything they’ve ever done (check-ins, stays, reviews and photos, points, votes, follows) everywhere in the app, takes back points and achievements bars and acts got because of them, and turns their check-ins off. Nothing is deleted: you can unban and restore it all exactly as it was, or unban and reset the account to zero.</p></div>
  <div class="card"><h3>Their reports</h3><p class="muted">${m.reports_muted ? "🔇 Their reports are <b>muted</b>: they’re still saved, but you’re not notified and they don’t appear in the open list. They aren’t told." : "A member can send up to 10 reports an hour and 30 a day. If someone keeps flooding you, mute their reports. They won’t be told."}${+m.blocked_by ? ` <b>🚫 Blocked by ${nTxt(+m.blocked_by, "member", "members")}.</b>` : ""}</p>
    <button data-mem-mute="${m.reports_muted ? "off" : "on"}">${m.reports_muted ? "Unmute their reports" : "Mute their reports"}</button></div>
  <div class="card"><h3>Add or take off points</h3>
    <p class="muted">Use a minus sign to take points off (for example −20). They get a notification with your reason, and it shows in their points history as “Adjusted by Cyprus Nights”.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><div><label for="mem-amt"><b>Points</b></label><input id="mem-amt" data-mem-in="amt" inputmode="numeric" value="${esc(M.amt)}" style="width:110px" placeholder="e.g. 20"></div>
    <div style="flex:1;min-width:200px"><label for="mem-why"><b>Reason</b> (they’ll see this)</label><input id="mem-why" data-mem-in="why" maxlength="200" value="${esc(M.why)}" placeholder="e.g. Check-in that didn’t register on 9 Dec"></div></div>
    <fieldset class="chips" style="border:0;padding:0;margin:8px 0 0"><legend class="muted" style="padding:0">What are the points for?</legend>
      <label class="chip"><input type="radio" name="mem-kind" data-mem-kind="earned"${M.spend ? "" : " checked"}> Earned: they count towards level and leaderboards</label>
      <label class="chip"><input type="radio" name="mem-kind" data-mem-kind="spend"${M.spend ? " checked" : ""}> Just for spending in the shop</label></fieldset>
    ${M.err ? `<p class="un-bad" role="alert">${esc(M.err)}</p>` : ""}
    <button class="cta" data-mem-act="adjust">Change their points</button></div>
  ${owns ? `<div class="card"><h3>Runs</h3><ul>${owns}</ul></div>` : ""}
  <div class="card"><details${hist ? " open" : ""}><summary><b>Points history</b> (latest 30)</summary>${hist ? `<ul>${hist}</ul>` : `<p class="muted">No points yet.</p>`}</details></div>
  <div class="card"><details><summary><b>Recent check-ins</b> (${(m.visits || []).length})</summary>${visits ? `<ul>${visits}</ul>` : `<p class="muted">None yet.</p>`}</details>
    <details><summary><b>Reviews</b> (${(m.reviews || []).length})</summary>${revs ? `<ul>${revs}</ul>` : `<p class="muted">None yet.</p>`}</details></div>`;
}
async function admOpenMember(id){
  const M = s.mem; M.sel = "loading"; M.err = ""; M.confirm = null; M.banWhy = ""; render(true);
  const {data, error} = await sb.rpc("admin_member", {p_user:id});
  M.sel = error ? null : data; if(M.sel) M.sel._uid = id; M.vault = null; if(error) toolNote("That didn’t work", "The member couldn’t be loaded. Please try again.");
  render(true);
  if(data && data.hold && data.hold.status==="banned"){ const b = await sb.rpc("admin_ban_summary", {p_user:id}); M.vault = b.error ? {visits:"?", reviews:"?", points:0, votes:"?", follows:"?"} : b.data; render(true); }
}

/* --- Merge duplicates --- */
s.mg = {kind:"venue", keep:"", drop:"", prev:null, busy:false};
/* Type-ahead suggestions drawn by the app (the phone's own suggestion box showed see-through on Android).
   An input with data-ta="venue" or "act" gets "Name · District [id]" values (read by mgPick); data-ta="lf" gets
   "Name (area)" values (read by the listing-place picker). Picking one fills the input and fires "change". */
function taItems(kind){
  if(kind==="act") return acts.filter(a=>!a.removed).map(a=>unesc(a.name) + (a.test ? " (test)" : "") + " [" + a.id + "]");
  if(kind==="lf") return lfBars().map(b=>unesc(b.label));
  return Object.entries(bars).map(([id, b])=>unesc(b.name) + (b.district ? " · " + b.district : "") + (b.test ? " (test)" : "") + " [" + id + "]");
}
let taSeq = 0;
function taShow(inp){
  const q = inp.value.trim().toLowerCase(); let box = inp.nextElementSibling && inp.nextElementSibling.classList.contains("ta-list") ? inp.nextElementSibling : null;
  if(q.length < 2){ if(box) box.remove(); inp.setAttribute("aria-expanded", "false"); return; }
  const all = taItems(inp.dataset.ta), hits = all.filter(x=>x.toLowerCase().includes(q)).sort((a, b)=>(b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)) || a.localeCompare(b)).slice(0, 8);
  if(!box){ box = document.createElement("div"); box.className = "ta-list"; box.setAttribute("role", "listbox"); box.id = "ta-" + (++taSeq); inp.after(box); inp.setAttribute("aria-controls", box.id); }
  box.innerHTML = hits.length ? hits.map(x=>`<button type="button" role="option" data-ta-pick="${esc(x)}">${esc(x.replace(/ \[[^\]]+\]$/, ""))}</button>`).join("") : `<p class="muted" style="margin:6px 10px">No matches.</p>`;
  inp.setAttribute("aria-expanded", "true");
}
app.addEventListener("input", e=>{ const t = e.target.closest("[data-ta]"); if(t) taShow(t); });
app.addEventListener("mousedown", e=>{ if(e.target.closest("[data-ta-pick]")) e.preventDefault(); }); // keep the typing box focused
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-ta-pick]"); if(!b) return;
  const box = b.closest(".ta-list"), inp = box && box.previousElementSibling; if(!inp) return;
  inp.value = b.dataset.taPick; box.remove(); inp.setAttribute("aria-expanded", "false");
  inp.dispatchEvent(new Event("change", {bubbles:true}));
});
// Type to search (owner, 19 Dec 2026): a long drop-down took ages to scroll. Each suggestion ends with "[id]".
function mgLabel(kind, id){
  if(!id) return "";
  const x = kind==="venue" ? bars[id] : acts.find(a=>a.id===id);
  return x ? (kind==="venue" ? x.name + (x.district ? " · " + x.district : "") : x.name) + (x.test ? " (test)" : "") + " [" + id + "]" : "";
}
function mgPick(kind, typed){
  const m = /\[([^\]]+)\]\s*$/.exec(typed || ""), id = m && m[1];
  return id && (kind==="venue" ? bars[id] : acts.some(a=>a.id===id)) ? id : "";
}
function adminMergeHtml(){
  if(s.mg.kind==="show") return `<div class="card"><h3>Merge duplicates</h3>
    <div class="chips" role="group" aria-label="What to merge"><button data-mg-kind="venue" aria-pressed="false">Bars</button><button data-mg-kind="act" aria-pressed="false">Acts</button><button data-mg-kind="show" class="on" aria-pressed="true">Shows</button></div>
    ${shmMergeHtml(false)}</div>`;
  const g = s.mg, p = g.prev, what = g.kind==="venue" ? "bar" : "act";
  const name = id => g.kind==="venue" ? (bars[id] || {}).name : (acts.find(a=>a.id===id) || {}).name;
  return `<div class="card"><h3>Merge duplicates</h3>
    <p class="muted">When the same ${what} is listed twice, keep one and fold the other into it. Its shows, followers, reviews, check-ins, points and achievements move to the one you keep, any missing details (picture, website, phone, tags, hours) are copied across, and the spare is removed.${g.kind==="act" ? " The spare name is remembered, so the schedule check links it to the kept act in future." : ""} This can’t be undone.</p>
    <div class="chips" role="group" aria-label="What to merge"><button data-mg-kind="venue" class="${g.kind==="venue" ? "on" : ""}" aria-pressed="${g.kind==="venue"}">Bars</button><button data-mg-kind="act" class="${g.kind==="act" ? "on" : ""}" aria-pressed="${g.kind==="act"}">Acts</button><button data-mg-kind="show" class="${g.kind==="show" ? "on" : ""}" aria-pressed="${g.kind==="show"}">Shows</button></div>
    <label for="mg-keep"><b>Keep this ${what}</b></label><input id="mg-keep" data-mg-sel="keep" data-ta="${g.kind}" role="combobox" aria-autocomplete="list" autocomplete="off" placeholder="Start typing a name" value="${esc(mgLabel(g.kind, g.keep))}">
    <label for="mg-drop"><b>Fold this spare ${what} into it</b></label><input id="mg-drop" data-mg-sel="drop" data-ta="${g.kind}" role="combobox" aria-autocomplete="list" autocomplete="off" placeholder="Start typing a name" value="${esc(mgLabel(g.kind, g.drop))}">
    ${(g.keepTyped && !g.keep) || (g.dropTyped && !g.drop) ? `<p class="un-bad" role="alert">Pick a name from the suggestions as you type, so we know exactly which ${what} you mean.</p>` : ""}
    ${!p ? `<p><button class="cta" data-mg="check"${!g.keep || !g.drop || g.keep===g.drop || g.busy ? " disabled" : ""}>Check what would move</button></p>` :
      `<div class="card" style="margin-top:10px" role="status"><p><b>${esc(name(g.drop) || g.drop)}</b> will be folded into <b>${esc(name(g.keep) || g.keep)}</b>. Moving across:</p>
       <ul><li>${nTxt(+p.events, "show", "shows")}</li><li>${nTxt(+p.followers, "follower", "followers")}</li><li>${nTxt(+p.reviews, "review", "reviews")}</li>${g.kind==="venue" ? `<li>${nTxt(+p.visits, "check-in", "check-ins")}</li>` : ""}<li>${(+p.points).toLocaleString("en-GB")} business points</li></ul>
       ${p.keep_claimed && p.drop_claimed ? `<p class="un-bad">Both are claimed. They can only be merged if the same person runs both.</p>` : p.drop_claimed ? `<p>The spare is claimed: its owner will run the kept ${what}.</p>` : ""}
       <div class="chips"><button class="cta" data-mg="go"${g.busy ? " disabled" : ""}>${g.busy ? "Merging…" : "Yes, merge them"}</button><button data-mg="cancel">Cancel</button></div></div>`}
  </div>`;
}
/* --- Shows: find, merge and remove one by hand (merge tool "Shows" and the admin box on every show page) --- */
s.shm = {keep:null, drop:null, res:{keep:[], drop:[]}, busy:false, why:"", note:""};
const shmLbl = x => x ? `${esc(x.title)} · ${admDay(x.date)}${x.venue ? " · " + esc(x.venue) : ""}${x.cancelled ? " (cancelled)" : ""}` : "";
function shmSlotHtml(slot, label){
  const H = s.shm, x = H[slot];
  if(x) return `<p><b>${label}</b><br>${shmLbl(x)} <button class="lnk" data-shm-clear="${slot}">Change</button></p>`;
  return `<label for="shm-${slot}"><b>${label}</b></label><input id="shm-${slot}" data-shm-q="${slot}" autocomplete="off" placeholder="Type part of the show name or the place" value="${esc((H.q || {})[slot] || "")}">
    <div id="shm-res-${slot}" aria-live="polite">${shmResHtml(slot)}</div>`;
}
function shmResHtml(slot){
  const r = s.shm.res[slot] || [];
  return r.length ? `<ul class="hl-list">${r.map(x=>`<li><button class="lnk" data-shm-pick="${slot}" data-id="${esc(x.id)}">${shmLbl(x)}</button></li>`).join("")}</ul>` : "";
}
function shmMergeHtml(onShow){
  const H = s.shm, ok = H.keep && H.drop && H.keep.id!==H.drop.id;
  return `${onShow ? "" : `<p class="muted">When the same show is listed twice, keep one and fold the other into it. People going, calendars, comments, highlights and points move to the one you keep, any missing details (acts, description, picture, time) are copied across, and the spare is deleted. It’s noted in the duplicate history.</p>`}
    ${onShow ? `<p><b>Keep this show</b><br>${shmLbl(H.keep)}</p>` : shmSlotHtml("keep", "Keep this show")}
    ${shmSlotHtml("drop", onShow ? "Fold this other show into it" : "Fold this spare show into it")}
    ${H.keep && H.drop && H.keep.id===H.drop.id ? `<p class="un-bad" role="alert">Choose two different shows.</p>` : ""}
    <p><button class="cta" data-shm="merge"${!ok || H.busy ? " disabled" : ""}>${H.busy ? "Merging…" : "Merge them"}</button></p>`;
}
function adminShowBoxHtml(e){
  if(!isAdm() || !e.id) return "";
  if(!s.shm.keep || s.shm.keep.id!==e.id){ s.shm = {keep:{id:e.id, title:unesc(e.title), date:e.date, venue:(bars[e.bar] || {}).name}, drop:null, res:{keep:[], drop:[]}, busy:false, why:"", note:""}; }
  const H = s.shm, W = H.why, hasAct = actsOf(e).length > 0;
  const opt = (v, t, d) => `<label class="row" style="gap:8px;align-items:flex-start"><input type="radio" name="shm-why" data-shm-why="${v}"${W===v ? " checked" : ""}><span><b>${t}</b><br><span class="muted">${d}</span></span></label>`;
  return `<div class="card"><h3>🛠 Admin: merge or remove this show</h3>${ADMNOTE}
    <details${H.mopen || s.shm.drop ? " open" : ""}><summary data-shm-sum="mopen"><b>Merge with another show</b></summary>${shmMergeHtml(true)}</details>
    <details${W || H.ropen ? " open" : ""}><summary data-shm-sum="ropen"><b>Remove this show</b></summary><p class="muted">Why is it going?</p>
      <fieldset style="border:0;padding:0;margin:0"><legend class="sr-only">Why is this show being removed?</legend>
      ${opt("venue", "The bar cancelled it", "Shown as cancelled. People going are told, and it counts as a cancellation by the bar.")}
      ${hasAct ? opt("act", "The act cancelled it", "Shown as cancelled. People going are told, and it counts as a cancellation by " + esc((acts.find(a=>a.id===actsOf(e)[0]) || {}).name || "the act") + ".") : ""}
      ${opt("other", "Other (wrong or not a real show)", "Deleted and not counted as a cancellation for anyone. Imports won’t add it again.")}</fieldset>
      ${W==="venue" || W==="act" ? `<label for="shm-note"><b>Reason to show people</b> (optional)</label><input id="shm-note" data-shm-note maxlength="300" value="${esc(H.note)}" placeholder="e.g. The singer is unwell">` : W==="other" ? `<label for="shm-note"><b>Note for the admin log</b> (optional)</label><input id="shm-note" data-shm-note maxlength="300" value="${esc(H.note)}" placeholder="e.g. Listing had the wrong date">` : ""}
      <p><button class="cta" data-shm="remove"${!W || H.busy || (W!=="other" && e.cancelled) ? " disabled" : ""}>Remove this show</button></p>
      ${W && W!=="other" && e.cancelled ? `<p class="muted">This show is already cancelled.</p>` : ""}</details></div>`;
}
let shmT = null;
app.addEventListener("input", e=>{
  const q = e.target.closest("[data-shm-q]");
  if(q){ const slot = q.dataset.shmQ, v = q.value.trim(); s.shm.q = s.shm.q || {}; s.shm.q[slot] = q.value; clearTimeout(shmT);
    shmT = setTimeout(async ()=>{ const {data} = v.length < 2 ? {data:[]} : await sb.rpc("admin_show_search", {q:v}); s.shm.res[slot] = data || [];
      const box = document.getElementById("shm-res-" + slot); if(box) box.innerHTML = shmResHtml(slot) || (v.length >= 2 ? `<p class="muted">No shows found.</p>` : ""); }, 300); return; }
  const n = e.target.closest("[data-shm-note]"); if(n){ s.shm.note = n.value; return; }
});
app.addEventListener("click", async e=>{
  const pk = e.target.closest("[data-shm-pick]");
  if(pk){ const slot = pk.dataset.shmPick; s.shm[slot] = (s.shm.res[slot] || []).find(x=>x.id===pk.dataset.id) || null; s.shm.res[slot] = []; render(true); return; }
  const sm = e.target.closest("[data-shm-sum]"); if(sm){ s.shm[sm.dataset.shmSum] = !sm.parentElement.open; return; }
  const cl = e.target.closest("[data-shm-clear]"); if(cl){ s.shm[cl.dataset.shmClear] = null; render(true); return; }
  const wy = e.target.closest("[data-shm-why]"); if(wy){ s.shm.why = wy.dataset.shmWhy; render(true); return; }
  const b = e.target.closest("[data-shm]"); if(!b) return;
  const H = s.shm; if(H.busy) return;
  if(b.dataset.shm==="merge"){
    if(!H.keep || !H.drop || H.keep.id===H.drop.id) return;
    if(!confirm(`Fold “${H.drop.title}” into “${H.keep.title}”? The spare show is deleted.`)) return;
    H.busy = true; render(true);
    const {data, error} = await sb.rpc("admin_show_merge", {p_keep:H.keep.id, p_drop:H.drop.id});
    H.busy = false;
    if(error){ toolNote("They weren’t merged", /same_show/.test(error.message || "") ? "Choose two different shows." : /not_found/.test(error.message || "") ? "One of the shows no longer exists." : "Please try again in a moment."); render(true); return; }
    const onShow = s.view==="show"; s.shm = {keep:onShow ? H.keep : null, drop:null, res:{keep:[], drop:[]}, busy:false, why:"", note:""};
    toolNote("Merged", `Everything now sits under ${esc(data.kept)}.`);
    await reloadEvents(); loadWaitCounts && loadWaitCounts(); render(true); return;
  }
  if(b.dataset.shm==="remove"){
    const ev = events.find(x=>x._k===s.id); if(!ev || !H.why) return;
    const msg = H.why==="other" ? "Delete this show? It won’t count as a cancellation for anyone." : `Mark this show as cancelled by the ${H.why==="act" ? "act" : "bar"}? People going will be told.`;
    if(!confirm(msg)) return;
    H.busy = true; render(true);
    const {error} = await sb.rpc("admin_show_remove", {p_event:ev.id, p_why:H.why, p_note:H.note.trim() || null});
    H.busy = false;
    if(error){ toolNote("It wasn’t removed", /already_cancelled/.test(error.message || "") ? "This show is already cancelled." : "Please try again in a moment."); render(true); return; }
    const why = H.why; s.shm = {keep:null, drop:null, res:{keep:[], drop:[]}, busy:false, why:"", note:""};
    toolNote(why==="other" ? "Show removed" : "Show cancelled", why==="other" ? "It’s gone and won’t be imported again." : "It now shows as cancelled and people going have been told.");
    await reloadEvents(); render(true);
  }
});
const MG_ERR = {both_claimed:"Both profiles are run by different people, so they can’t be merged.", test_mismatch:"One is a test profile and the other isn’t.", same_profile:"Choose two different profiles.", no_such_profile:"One of them no longer exists."};

/* --- Listing health --- */
s.hl = {data:null, rem:{venue:"", month:"", note:""}, siteRun:false};
async function loadHealth(){ const {data, error} = await sb.rpc("admin_listing_health"); s.hl.data = error ? {err:true} : data; if(s.tab==="admin" && !s.view) render(true); }
function hlList(items, fn){ return items.length ? `<ul class="hl-list">${items.map(fn).join("")}</ul>` : `<p class="muted">Nothing here. 👍</p>`; }
const hlBar = (id, name) => bars[id] ? `<button class="lnk" data-bar="${esc(id)}">${esc(name)}</button>` : esc(name);
function adminHealthHtml(){
  const H = s.hl, d = H.data;
  if(!d) return `<p class="muted" role="status">Loading…</p>`;
  if(d.err) return `<div class="card"><p>Listing health couldn’t be loaded. <button class="lnk" data-adm-tab="health">Try again</button></p></div>`;
  const sec = (title, help, items, fn, open) => `<details class="card hl-sec"${open ? " open" : ""}><summary><b>${title}</b> <span class="hl-n">${items.length}</span></summary><p class="muted">${help}</p>${hlList(items, fn)}</details>`;
  const r = H.rem;
  return `<div class="card"><h3>Listing health</h3><p class="muted">Listings that may be out of date or incomplete. Tap a name to open it, then use “🛠 Admin tools” there to fix it.</p></div>
    <div class="card hl-sec"><h3>Reminders this month and next <span class="hl-n">${d.reminders_due.length}</span></h3>
      ${hlList(d.reminders_due, x=>`<li>${x.venue ? hlBar(x.venue, x.name) + ": " : ""}${esc(x.note)} <span class="muted">(${MONTHS[x.month - 1]})</span> <button data-rem="done" data-id="${x.id}">Done for this year</button></li>`)}
      <details><summary>All reminders (${d.reminders.length}) and add one</summary>
        ${hlList(d.reminders, x=>`<li><b>${MONTHS[x.month - 1]}</b>: ${x.venue ? esc(x.name || x.venue) + ": " : ""}${esc(x.note)}${x.done ? ` <span class="muted">(done ${x.done})</span>` : ""} <button class="lnk" data-rem="delete" data-id="${x.id}">Remove</button></li>`)}
        <h4>Add a reminder</h4><p class="muted">It shows here every year in the month before and the month itself, until you tick it off for that year.</p>
        <label for="rem-bar"><b>Bar</b> (optional)</label><select id="rem-bar" data-rem-in="venue"><option value="">None</option>${Object.entries(bars).sort((a, b)=>a[1].name.localeCompare(b[1].name)).map(([id, b])=>`<option value="${esc(id)}"${r.venue===id ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select>
        <label for="rem-month"><b>Month</b></label><select id="rem-month" data-rem-in="month"><option value="">Choose…</option>${MONTHS.map((m, i)=>`<option value="${i + 1}"${+r.month===i + 1 ? " selected" : ""}>${m}</option>`).join("")}</select>
        <label for="rem-note"><b>What to do</b></label><input id="rem-note" data-rem-in="note" maxlength="300" value="${esc(r.note)}" placeholder="e.g. Switch to summer opening hours">
        <p><button class="cta" data-rem="add">Add reminder</button></p></details></div>
    ${sec("Websites that don’t load", `Checked every Wednesday morning${d.sites_checked ? ", last on " + admD(d.sites_checked) : ""}. A site that fails twice in a row is probably gone or has moved. <button data-hl-sites${H.siteRun ? " disabled" : ""}>${H.siteRun ? "Checking… (about a minute)" : "Check every website now"}</button>`,
        d.sites_down, x=>`<li>${hlBar(x.id, x.name)} <span class="muted">${esc(x.url)} · ${esc(x.error || "didn’t load")}${x.fails > 1 ? ` · failed ${x.fails} times in a row` : " · failed once"}</span></li>`, d.sites_down.length > 0)}
    ${sec("Bars with no events in 60 days", "No shows or events in the last 60 days and none coming up. Worth checking their website or social pages, or adding a calendar feed.",
        d.quiet, x=>`<li>${hlBar(x.id, x.name)} <span class="muted">${esc(x.district || "")}${x.last ? " · last event " + admDay(x.last) : " · never had one"}</span></li>`)}
    ${sec("Missing a picture", "Bars and acts with no profile picture.", d.no_pic, x=>`<li>${x.kind==="venue" ? hlBar(x.id, x.name) : `<button class="lnk" data-act="${esc(x.id)}">${esc(x.name)}</button>`} <span class="muted">${x.kind==="venue" ? "bar" : "act"}</span></li>`)}
    ${sec("Opening hours not changed for a year", "Hours can drift, especially between summer and winter.", d.stale_hours, x=>`<li>${hlBar(x.id, x.name)} <span class="muted">since ${admDay(x.since)}</span></li>`)}
    ${sec("Acts with no shows in 90 days", "No shows in the last 90 days and none coming up.", d.acts_idle, x=>`<li><button class="lnk" data-act="${esc(x.id)}">${esc(x.name)}</button> <span class="muted">${x.last ? "last show " + admDay(x.last) : "never had one"}</span></li>`)}`;
}

/* --- Calendar feeds --- */
s.fd = {list:null, venue:"", url:"", busy:false, err:"", polls:0};
async function loadFeeds(){
  const {data, error} = await sb.rpc("admin_feeds"); s.fd.list = error ? [] : data || [];
  if(s.tab==="admin" && !s.view) render(true);
  if(s.fd.list.some(f=>f.test==="testing") && s.fd.polls < 10){ s.fd.polls++; setTimeout(()=>{ if(s.tab==="admin" && s.adm.sub==="feeds") loadFeeds(); }, 4000); }
}
const FD_ERR = {bad_url:"That doesn’t look like a web address. It should start with https://", no_such_profile:"Choose a bar first.", not_tested:"Test the feed first: it can only be switched on once it has been read."};
function adminFeedsHtml(){
  const F = s.fd;
  const list = F.list===null ? `<p class="muted" role="status">Loading…</p>` : !F.list.length ? `<p class="muted">No calendar feeds yet.</p>` : F.list.map(f=>{
    const pv = f.preview || {}, items = pv.items || [];
    const st = f.test==="testing" ? `<p role="status">⏳ Reading the feed…</p>` : f.test==="error" ? `<p class="un-bad">✗ Couldn’t read it: ${esc(f.test_error || "unknown problem")}</p>`
      : `<p class="un-ok">✓ Read ${admD(f.test_at)}: ${nTxt(+pv.count || 0, "upcoming event", "upcoming events")}${f.test_error ? ". " + esc(f.test_error) : ""}</p>`;
    return `<div class="card"><h4 style="margin:0">${hlBar(f.venue, f.name)} ${f.enabled ? `<span class="pill">On</span>` : `<span class="pill muted">Off</span>`}</h4>
      <p class="muted" style="word-break:break-all">${esc(f.url)} · ${f.kind==="tribe" ? "WordPress events" : "calendar file"}</p>${st}
      ${items.length ? `<details><summary>What it found (first ${items.length})</summary><ul>${items.map(x=>`<li>${admDay(x.date)}${x.time ? " · " + esc(x.time) : ""}: ${esc(x.title)}${x.acts && x.acts.length ? ` <span class="muted">(performers: ${esc(x.acts.join(", "))})</span>` : ""}</li>`).join("")}</ul></details>` : ""}
      ${f.last_run ? `<p class="muted">Last check ${admD(f.last_run)}: ${f.last_error ? "couldn’t be read (" + esc(f.last_error) + ")" : nTxt(+f.last_new || 0, "new event", "new events") + " added"}.</p>` : ""}
      <div class="chips">${f.enabled ? `<button data-fd="off" data-id="${f.id}">Switch off</button>` : `<button class="cta" data-fd="on" data-id="${f.id}"${f.test!=="ok" ? " disabled" : ""}>Switch on</button>`}
      <button data-fd="test" data-id="${f.id}">Test again</button><button data-fd="delete" data-id="${f.id}">Remove</button></div></div>`;
  }).join("");
  return `<div class="card"><h3>Calendar feeds</h3>
    <p class="muted">If a bar publishes its events as a calendar, paste the link here and the daily schedule check will add its events, just like the five bars it already reads. It works with:</p>
    <ul class="muted"><li>calendar subscription links ending in <b>.ics</b> (or starting <b>webcal://</b>), from Google, Apple, Outlook and most booking sites</li>
      <li>a public <b>Google Calendar</b> link (the page link is fine)</li><li>a WordPress site using “The Events Calendar” (paste the site’s <b>/events/</b> page)</li></ul>
    <p class="muted">You’ll see what it finds before you switch it on.</p>
    <label for="fd-bar"><b>Bar</b></label><select id="fd-bar" data-fd-in="venue"><option value="">Choose…</option>${Object.entries(bars).sort((a, b)=>a[1].name.localeCompare(b[1].name)).map(([id, b])=>`<option value="${esc(id)}"${F.venue===id ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select>
    <label for="fd-url"><b>Calendar link</b></label><input id="fd-url" data-fd-in="url" value="${esc(F.url)}" placeholder="https://…" autocomplete="off" autocapitalize="off" spellcheck="false">
    ${F.err ? `<p class="un-bad" role="alert">${esc(F.err)}</p>` : ""}
    <p><button class="cta" data-fd="add"${F.busy ? " disabled" : ""}>${F.busy ? "Adding…" : "Test this feed"}</button></p></div>${list}`;
}

/* --- Announcement banner --- */
s.ban = {list:null, body:"", link:"", hours:"24", busy:false, err:"", confirm:false};
async function loadBanners(){ const {data, error} = await sb.rpc("admin_announcements"); s.ban.list = error ? [] : data || []; if(s.tab==="admin" && !s.view) render(true); }
const BAN_LEN = [["6","6 hours"],["24","1 day"],["72","3 days"],["168","1 week"],["336","2 weeks"],["720","30 days"]];
const BAN_ERR = {bad_message:"The message needs between 3 and 200 characters.", bad_link:"The link must start with https://", bad_time:"Choose how long to show it."};
function adminBannerHtml(){
  const B = s.ban, live = (B.list || []).find(x=>x.live);
  return `<div class="card"><h3>Banner for everyone</h3>
    <p class="muted">A short message at the top of every page, for everyone (signed in or not), until it runs out or you take it down. People can hide it on their phone. Only one banner shows at a time: a new one replaces the old.</p>
    ${live ? `<div class="ann" style="position:static;margin:8px 0"><p>📣 ${esc(live.body)}</p></div><p>Showing until ${admD(live.ends)}. <button data-ban="end" data-id="${live.id}">Take it down now</button></p>` : `<p><b>No banner is showing.</b></p>`}
    <label for="ban-body"><b>Message</b></label><textarea id="ban-body" data-ban-in="body" rows="2" maxlength="200" aria-describedby="ban-count">${esc(B.body)}</textarea>
    <p id="ban-count" class="muted">${B.body.trim().length} of 200 characters</p>
    <label for="ban-link"><b>Link</b> (optional)</label><input id="ban-link" data-ban-in="link" value="${esc(B.link)}" placeholder="https://…" autocomplete="off" autocapitalize="off" spellcheck="false">
    <label for="ban-len"><b>Show it for</b></label><select id="ban-len" data-ban-in="hours">${BAN_LEN.map(([v, l])=>`<option value="${v}"${B.hours===v ? " selected" : ""}>${l}</option>`).join("")}</select>
    ${B.err ? `<p class="un-bad" role="alert">${esc(B.err)}</p>` : ""}
    ${B.confirm ? `<p><b>Show this to everyone${live ? ", replacing the current banner" : ""}?</b></p><div class="chips"><button class="cta" data-ban="go"${B.busy ? " disabled" : ""}>${B.busy ? "Putting it up…" : "Yes, put it up"}</button><button data-ban="cancel">Cancel</button></div>`
      : `<p><button class="cta" data-ban="ask">Put it up</button></p>`}</div>
    <div class="card"><h3>Earlier banners</h3>${B.list===null ? `<p class="muted" role="status">Loading…</p>` : !B.list.length ? `<p class="muted">None yet.</p>` :
      `<ul>${B.list.map(x=>`<li>${esc(x.body)} <span class="muted">· ${admD(x.starts)} to ${admD(x.ended || x.ends)}${x.live ? " · showing now" : ""}${x.by ? " · by " + esc(x.by) : ""}</span></li>`).join("")}</ul>`}</div>`;
}

/* Everyone: the banner at the top of the page */
s.ann = null;
async function loadAnn(){ try { const {data} = await sb.rpc("current_announcement"); s.ann = data || null; } catch(e){ s.ann = null; } render(true); }
// Signed-in people without notifications on this device are asked each time the app loads, unless they said "Don't show again"
s.pushAsk = "wait"; // "wait" until the device has been checked, then "show" or "hidden"
const pushAskKey = () => "cn-push-ask-off-" + (s.acct ? s.acct.id : "");
function pushAskHtml(){
  if(!s.acct || s.pushOn || s.pushAsk!=="show" || s.view==="login") return "";
  try { if(localStorage.getItem(pushAskKey())) return ""; } catch(e){}
  let body, on = "";
  if(PUSH_OK && !(IOS && !STANDALONE) && notePerm()!=="denied"){ body = "Get told on this phone when bars and acts you follow add shows, when a show you’re going to changes, and when it’s time to confirm your stay."; on = `<button class="cta" data-push="on">Turn on</button>`; }
  else if(NP && notePerm()==="denied") body = "Your phone is blocking notifications from Cyprus Nights. To get them, go to your phone’s Settings → Apps → Cyprus Nights → Notifications and turn them on.";
  else if(PUSH_OK && notePerm()==="denied") body = "Your browser is blocking notifications from Cyprus Nights. To get them, allow notifications for this site in your browser or phone settings, then reload the page.";
  else if(IOS && !STANDALONE) body = "On iPhone and iPad, notifications work once Cyprus Nights is on your Home Screen: tap Share, then “Add to Home Screen”, and open it from there.";
  else return "";
  return `<div class="card pushask" role="region" aria-label="Turn on notifications"><p style="margin:0"><b>🔔 Turn on notifications?</b> ${body}</p><div class="chips" style="margin-top:8px">${on}<button data-pask="later">Not now</button><button data-pask="never">Don’t show again</button></div></div>`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-pask]"); if(!b) return;
  if(b.dataset.pask==="never"){ try { localStorage.setItem(pushAskKey(), "1"); } catch(err){} }
  s.pushAsk = "hidden"; render(true); });
function annHtml(){
  const a = s.ann; if(!a || !a.body) return "";
  let hid = ""; try { hid = localStorage.getItem("cn-ann-hide") || ""; } catch(e){}
  if(hid===String(a.id)) return "";
  const link = a.link ? ` <a href="${esc(a.link)}"${/^https:/.test(a.link) ? ` target="_blank" rel="noopener"` : ""}>Find out more</a>` : "";
  return `<div class="ann" role="region" aria-label="Announcement from Cyprus Nights"><p>📣 ${esc(a.body)}${link}</p><button class="ann-x" data-ann-hide aria-label="Hide this announcement">✕</button></div>`;
}
setTimeout(loadAnn, 1500); setInterval(loadAnn, 15 * 60 * 1000);

app.addEventListener("input", e=>{
  const mi = e.target.closest("[data-mem-in]"); if(mi){ s.mem[mi.dataset.memIn] = mi.value; s.mem.err = ""; return; }
  const ri = e.target.closest("[data-rem-in]"); if(ri){ s.hl.rem[ri.dataset.remIn] = ri.value; return; }
  const fi = e.target.closest("[data-fd-in]"); if(fi){ s.fd[fi.dataset.fdIn] = fi.value; s.fd.err = ""; return; }
  const bi = e.target.closest("[data-ban-in]"); if(bi){ s.ban[bi.dataset.banIn] = bi.value; s.ban.err = ""; s.ban.confirm = false; const c = document.getElementById("ban-count"); if(c) c.textContent = s.ban.body.trim().length + " of 200 characters"; return; }
});
app.addEventListener("change", e=>{
  const po = e.target.closest("[data-pgm-other]");
  if(po){ const id = po.dataset.pgmOther, kind = po.dataset.kind, g = s.mg, kt = !(g.kind===kind && g.page===id) || g.keepThis!==false; pgmSet(kind, id, mgPick(kind, po.value), kt, !!po.value.trim()); render(true); return; }
  const g = e.target.closest("[data-mg-sel]"); if(g){ const k = g.dataset.mgSel; s.mg[k] = mgPick(s.mg.kind, g.value); s.mg[k + "Typed"] = !!g.value.trim(); s.mg.prev = null; render(true); return; }
  const ri = e.target.closest("[data-rem-in]"); if(ri){ s.hl.rem[ri.dataset.remIn] = ri.value; return; }
  const fi = e.target.closest("[data-fd-in]"); if(fi){ s.fd[fi.dataset.fdIn] = fi.value; return; }
  const bi = e.target.closest("[data-ban-in]"); if(bi){ s.ban[bi.dataset.banIn] = bi.value; return; }
});
app.addEventListener("submit", async e=>{
  const f = e.target.closest("[data-mem-form]"); if(!f) return; e.preventDefault();
  const M = s.mem; M.q = (document.getElementById("mem-q") || {}).value || ""; if(M.q.trim().length < 2){ M.res = []; render(true); return; }
  M.busy = true; render(true);
  const {data, error} = await sb.rpc("admin_member_search", {p_q:M.q.trim()});
  M.busy = false; M.res = error ? [] : data || []; M.sel = null;
  if(M.res.length===1) admOpenMember(M.res[0].id); else render(true);
});
app.addEventListener("click", async e=>{
  if(e.target.closest("[data-ann-hide]")){ try { localStorage.setItem("cn-ann-hide", String(s.ann && s.ann.id)); } catch(err){} render(true); return; }
  if(e.target.closest("[data-alog-more]")){ loadActivity(false); render(true); return; }
  const mo = e.target.closest("[data-mem-open]"); if(mo){ if(mo.dataset.admGoto){ s.adm.sub = "members"; scrollTo(0,0); } admOpenMember(mo.dataset.memOpen); return; }
  const ma = e.target.closest("[data-mem-act]");
  if(ma){
    const M = s.mem, m = M.sel, v = ma.dataset.memAct; if(!m || m==="loading") return;
    if(v.startsWith("ask:")){ M.confirm = v.slice(4); render(true); const c = document.getElementById("ban-h"); if(c) c.scrollIntoView({block:"center"}); return; }
    if(v==="noconfirm"){ M.confirm = null; render(true); return; }
    let r;
    if(v==="ban" || v==="restore" || v==="reset"){
      ma.disabled = true; ma.textContent = "Working…";
      r = await admCall("admin_ban_member", {p_user:m.id, p_action:v, p_reason:v==="ban" ? (M.banWhy || "").trim() || null : null});
      M.confirm = null;
      if(!r.error){ const d = r.data || {};
        toolNote({ban:"Banned", restore:"Unbanned and restored", reset:"Unbanned and reset"}[v],
          v==="ban" ? `Removed from the app: ${d.visits || 0} check-ins, ${d.reviews || 0} reviews and ${(+d.points || 0).toLocaleString("en-GB")} points${d.biz_achievements ? `, and ${d.biz_achievements} bar or act achievements they caused were taken back` : ""}. Check-ins are off and they’ve been told.`
          : v==="restore" ? "Everything they did is back exactly as it was, and they’ve been told." : "Their account works again from zero, and they’ve been told."); }
      admOpenMember(m.id); return;
    }
    if(v==="ptsreset" || v==="fresh"){
      ma.disabled = true; ma.textContent = "Working…";
      r = await admCall(v==="fresh" ? "admin_fresh_start" : "admin_points_reset", {p_user:m.id});
      M.confirm = null;
      if(!r.error){ const d = r.data || {};
        if(v==="fresh") toolNote("Fresh start done", `Removed ${d.visits || 0} check-ins, ${d.reviews || 0} reviews and ${(+d.points || 0).toLocaleString("en-GB")} points. They’ve been told.`);
        else toolNote("Points reset", `They went from ${(+d.before).toLocaleString("en-GB")} to ${(+d.after).toLocaleString("en-GB")} points: ${d.purchases || 0} purchases refunded, ${d.admin_points || 0} team adjustments removed, ${d.items || 0} shop items taken off. They’ve been told.`); }
      admOpenMember(m.id); return;
    }
    if(v==="block" || v==="unblock") r = await admCall("admin_resolve", {p_user:m.id, p_action:v, p_points:null});
    else if(v==="freeze") r = await admCall("admin_freeze", {p_kind:"member", p_target:m.id});
    else if(v==="unfreeze" || v==="ban") r = await admCall("admin_hold", {p_kind:"member", p_target:m.id, p_action:v==="ban" ? "ban" : "unfreeze"});
    else if(v==="adjust"){
      const n = parseInt(String(M.amt).replace(/[−–]/g, "-"), 10);
      if(!n || Math.abs(n) > 10000){ M.err = "Enter a number of points, like 20 or −20 (up to 10,000)."; render(true); return; }
      if(M.why.trim().length < 3){ M.err = "Add a short reason. They’ll see it."; render(true); return; }
      r = await admCall("admin_adjust_points", {p_user:m.id, p_amount:n, p_reason:M.why.trim(), p_spend_only:!!M.spend && n>0});
      if(!r.error){ M.amt = ""; M.why = ""; toolNote("Points changed", `${n > 0 ? "Added" : "Took off"} ${Math.abs(n)} points. They now have ${(+r.data).toLocaleString("en-GB")} to spend.`); }
    }
    if(r && !r.error){ if(v!=="adjust") toolNote("Done", {block:"Check-ins are paused and they’ve been told.", unblock:"Check-ins are back on and they’ve been told.", freeze:"The account is frozen. They won’t be told.", unfreeze:"Unfrozen: anything held back now counts."}[v]); admOpenMember(m.id); }
    return;
  }
  const pk = e.target.closest("[data-pgm-keep]");
  if(pk){ const id = pk.dataset.id, kind = pk.dataset.kind, g = s.mg, mine = g.kind===kind && g.page===id; pgmSet(kind, id, mine ? g.other || "" : "", pk.dataset.pgmKeep==="this", mine && g.otherTyped); render(true); return; }
  const mk = e.target.closest("[data-mg-kind]"); if(mk){ s.mg = {kind:mk.dataset.mgKind, keep:"", drop:"", prev:null, busy:false}; if(mk.dataset.mgKind==="show") s.shm = {keep:null, drop:null, res:{keep:[], drop:[]}, busy:false, why:"", note:""}; render(true); return; }
  const mb = e.target.closest("[data-mg]");
  if(mb){
    const g = s.mg, v = mb.dataset.mg;
    if(v==="cancel"){ g.prev = null; render(true); return; }
    if(v==="check"){ const r = await admCall("admin_merge_preview", {p_kind:g.kind, p_keep:g.keep, p_drop:g.drop}); if(!r.error){ g.prev = r.data; render(true); } return; }
    if(v==="go"){
      g.busy = true; render(true);
      const {data, error} = await sb.rpc("admin_merge", {p_kind:g.kind, p_keep:g.keep, p_drop:g.drop});
      g.busy = false;
      if(error){ const k = Object.keys(MG_ERR).find(x=>(error.message || "").includes(x)); toolNote("They weren’t merged", k ? MG_ERR[k] : "Please try again in a moment."); render(true); return; }
      const kept = g.keep, drop = g.drop, kind = g.kind; s.mg = {kind, keep:"", drop:"", prev:null, busy:false};
      toolNote("Merged", `Everything now sits under ${esc(data.name)}.`);
      if(kind==="venue"){ delete bars[drop]; const bi = BAR_KEYS.indexOf(drop); if(bi >= 0) BAR_KEYS.splice(bi, 1); const {data:vr} = await sb.from("venues").select(VENUE_COLS).eq("id", kept).maybeSingle(); if(vr && bars[kept]) Object.assign(bars[kept], venueEntry(vr)); }
      else { await reloadActs(); }
      if(kind==="act" && s.id===drop && acts.some(x=>x.id===kept)) s.id = kept;
      await reloadEvents(); render(true);
      if(kind==="venue" && bars[kept]) openBar(kept);
    }
    return;
  }
  const rm = e.target.closest("[data-rem]");
  if(rm){
    const v = rm.dataset.rem, R = s.hl.rem;
    if(v==="add"){
      if(!R.month || R.note.trim().length < 3){ toolNote("Almost there", "Choose a month and say what to do."); render(true); return; }
      const r = await admCall("admin_reminder", {p_action:"add", p_venue:R.venue || null, p_month:+R.month, p_note:R.note.trim()}); if(r.error) return;
      s.hl.rem = {venue:"", month:"", note:""};
    } else { const r = await admCall("admin_reminder", {p_action:v, p_id:+rm.dataset.id}); if(r.error) return; }
    loadHealth(); return;
  }
  if(e.target.closest("[data-hl-sites]")){
    const r = await admCall("admin_run_site_check"); if(r.error) return;
    s.hl.siteRun = true; render(true); setTimeout(()=>{ s.hl.siteRun = false; loadHealth(); }, 60000); return;
  }
  const fb = e.target.closest("[data-fd]");
  if(fb){
    const F = s.fd, v = fb.dataset.fd;
    if(v==="add"){
      if(!F.venue){ F.err = FD_ERR.no_such_profile; render(true); return; }
      F.busy = true; F.err = ""; render(true);
      const {error} = await sb.rpc("admin_feed_add", {p_venue:F.venue, p_url:F.url.trim()});
      F.busy = false;
      if(error){ const k = Object.keys(FD_ERR).find(x=>(error.message || "").includes(x)); F.err = k ? FD_ERR[k] : "The feed couldn’t be added. Please try again."; render(true); return; }
      F.url = ""; F.venue = ""; F.polls = 0; loadFeeds(); return;
    }
    const {error} = await sb.rpc("admin_feed", {p_id:fb.dataset.id, p_action:v});
    if(error){ const k = Object.keys(FD_ERR).find(x=>(error.message || "").includes(x)); toolNote("That didn’t work", k ? FD_ERR[k] : "Please try again in a moment."); render(true); return; }
    F.polls = 0; loadFeeds(); return;
  }
  const bb = e.target.closest("[data-ban]");
  if(bb){
    const B = s.ban, v = bb.dataset.ban;
    if(v==="cancel"){ B.confirm = false; render(true); return; }
    if(v==="end"){ const r = await admCall("admin_announce_end", {p_id:+bb.dataset.id}); if(!r.error){ loadBanners(); loadAnn(); } return; }
    if(B.body.trim().length < 3){ B.err = BAN_ERR.bad_message; render(true); return; }
    if(B.link.trim() && !/^https:\/\//i.test(B.link.trim())){ B.err = BAN_ERR.bad_link; render(true); return; }
    if(v==="ask"){ B.confirm = true; render(true); return; }
    B.busy = true; render(true);
    const {error} = await sb.rpc("admin_announce", {p_body:B.body.trim(), p_link:B.link.trim() || null, p_hours:+B.hours});
    B.busy = false; B.confirm = false;
    if(error){ const k = Object.keys(BAN_ERR).find(x=>(error.message || "").includes(x)); B.err = k ? BAN_ERR[k] : "The banner couldn’t be put up. Please try again."; render(true); return; }
    B.body = ""; B.link = ""; toolNote("Banner is up", "Everyone will see it at the top of the page."); loadBanners(); loadAnn(); return;
  }
});
function adminBizHtml(){
  const a = s.adm, n = a.list ? a.list.length : 0;
  if(a.state==="loading" || a.list===null && a.state!=="error") return `<p class="muted" role="status">Loading…</p>`;
  if(a.state==="error") return `<div class="card"><p>The review list couldn’t be loaded.</p><button data-adm="reload">Try again</button></div>`;
  if(!n) return `<div class="card"><p class="muted">Nothing is waiting for review.</p></div>`;
  return `<p class="muted">Every suggested bar waits here, whatever kind of place it is. Open <b>Review</b> to fill in what’s missing and approve it, or <b>Dismiss</b> it.</p>` + revListHtml("venue", a.list);
}
function adminClaimsHtml(nv, na, nt){
  const a = s.adm;
  const sub = `<div class="seg" role="group" aria-label="Verification type"><button data-adm-vtab="venue" class="${a.vsub==="venue"?"on":""}" aria-pressed="${a.vsub==="venue"}">Locations${nv ? " (" + nv + ")" : ""}</button><button data-adm-vtab="act" class="${a.vsub==="act"?"on":""}" aria-pressed="${a.vsub==="act"}">Acts${na ? " (" + na + ")" : ""}</button><button data-adm-vtab="taxi" class="${a.vsub==="taxi"?"on":""}" aria-pressed="${a.vsub==="taxi"}">Taxis${nt ? " (" + nt + ")" : ""}</button></div>`;
  if(a.cstate==="loading" || a.claims===null && a.cstate!=="error") return sub + `<p class="muted" role="status">Loading…</p>`;
  if(a.cstate==="error") return sub + `<div class="card"><p>The verification list couldn’t be loaded.</p><button data-adm="reload">Try again</button></div>`;
  const list = a.claims.filter(c=>c.kind===a.vsub);
  const intro = `<p class="muted">Approving makes this person the verified ${a.vsub==="venue" ? "owner, with the owner tools for that business" : a.vsub==="taxi" ? "owner, able to manage that taxi profile" : "act, able to manage that act profile"}. Check with the ${a.vsub==="act" ? "act" : "business, using the phone number or website it publishes,"} before approving.</p>`;
  if(!list.length) return sub + `<div class="card"><p class="muted">No ${a.vsub==="venue" ? "location" : a.vsub==="taxi" ? "taxi" : "act"} verifications are waiting.</p></div>`;
  return sub + intro + list.map(c=>{
    const busy = a.busy===c.id, conf = a.confirm && a.confirm.id===c.id ? a.confirm.what : "";
    const open = c.kind==="taxi" ? (taxis[c.target_id] ? `<button class="lnk" data-taxi="${c.target_id}">Open the profile</button>` : "") : c.kind==="venue" ? (bars[c.target_id] ? `<button class="lnk" data-bar="${c.target_id}">Open the profile</button>` : "") : (acts.some(x=>x.id===c.target_id) ? `<button class="lnk" data-act="${c.target_id}">Open the profile</button>` : "");
    return `<div class="card"><h3>${esc(c.target_name)}</h3>
      ${c.target_area ? `<p class="muted">${esc(c.target_area)}</p>` : ""}
      ${c.target_phone ? `<p>Published phone: <a href="tel:${esc(c.target_phone)}">${esc(c.target_phone)}</a></p>` : ""}
      ${c.target_website ? `<p>Website: <a href="${esc(c.target_website)}" target="_blank" rel="noopener">${esc(c.target_website)}</a></p>` : ""}
      <p>Claimed by <b>${esc(c.claimant_name)}</b>${c.claimant_email ? ` · <a href="mailto:${esc(c.claimant_email)}">${esc(c.claimant_email)}</a>` : ""}</p>
      <p class="muted">Sent on ${new Date(c.created_at).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}. ${open}</p>
      ${c.already_owned ? `<p class="tag">This profile already has a verified ${c.kind==="act" ? "account" : "owner"}.</p>` : ""}
      ${(c.proof_how || []).length || c.proof_note ? `<div class="card" style="background:rgba(255,255,255,.04)"><p style="margin:0"><b>How they say we can check it’s them:</b></p>${(c.proof_how || []).length ? `<ul>${c.proof_how.map(h=>`<li>${CLAIM_HOW[h] ? CLAIM_HOW[h][1] : esc(h)}</li>`).join("")}</ul>` : ""}${c.proof_note ? `<p style="margin:0">“${esc(c.proof_note).replace(/\n/g, "<br>")}”</p>` : ""}</div>` : `<p class="muted">They didn’t say how we can check (an older claim).</p>`}
      ${a.ccode && a.ccode.id===c.id ? `<div class="card" style="border-color:var(--accent)"><p style="margin:0">Code for ${esc(c.claimant_name)}: <b style="font-size:20px;letter-spacing:1px">${esc(a.ccode.code)}</b></p><p class="muted">Send it to them the way they chose above (call the published number, email, message the page…). They enter it in the Claim form on ${esc(c.target_name)}’s page and are verified straight away.</p><div class="chips"><button data-clcopy="${esc(a.ccode.code)}">Copy the code</button></div></div>` : ""}
      ${conf==="approve" ? `<p><b>Verify ${esc(c.claimant_name)} for ${esc(c.target_name)} right now?</b> Only do this if you’ve already checked it’s them (for example in person). They get the owner tools straight away.</p>
        <label for="clsl-${c.id}">${a.slideReady===c.id ? "Slide all the way to confirm" : "Wait a moment, then slide to confirm…"}</label><input type="range" id="clsl-${c.id}" class="slide" data-clslide="${c.id}" min="0" max="100" value="0" ${a.slideReady===c.id && !busy ? "" : "disabled"}>
        <div class="chips"><button data-adm="claim-no">Go back</button><button hidden data-adm="claim-approve-yes" data-id="${c.id}"></button></div>`
        : conf ? `<p><b>Decline this claim?</b> They’ll be told it wasn’t approved.</p><div class="chips"><button class="cta" data-adm="claim-decline-yes" data-id="${c.id}" ${busy?"disabled":""}>${busy ? "Saving…" : "Yes, decline"}</button><button data-adm="claim-no">Go back</button></div>`
        : `<div class="chips"><button class="cta" data-clmake="${c.id}" ${busy?"disabled":""}>🔑 Make them a code</button><button data-adm="claim-approve" data-id="${c.id}" ${busy?"disabled":""}>⚡ Verify now</button><button data-adm="claim-decline" data-id="${c.id}" ${busy?"disabled":""}>Decline</button></div>`}
    </div>`; }).join("");
}
function adminActsHtml(){
  const a = s.adm, list = a.nacts || [];
  if(a.astate==="loading" || a.nacts===null && a.astate!=="error") return `<p class="muted" role="status">Loading…</p>`;
  if(a.astate==="error") return `<div class="card"><p>The list of new acts couldn’t be loaded.</p><button data-adm="reload">Try again</button></div>`;
  if(!list.length) return `<div class="card"><p class="muted">No new acts are waiting.</p></div>`;
  return `<p class="muted">Approving adds the act to the Acts list. Nobody is verified by this: if the person said it’s their own act, they’re asked to claim it, and the claim then appears under Verifications.</p>` + revListHtml("act", list);
}
/* ===== Reviewing suggested bars and acts =====
   Every suggestion waits here. The admin opens Review, fills in what's missing (red = needed before it can go on
   the map, yellow = would help), then approves, declines, or leaves it for later. */
const RVERR = {missing_location:"It needs a place on the map before it can be approved.", missing_hours:"It needs opening hours before it can be approved.",
  missing_contact:"It needs a website, a social media link or a phone number before it can be approved.", bad_hours:"Some opening hours don’t look right: each closing time must be after the opening time.",
  outside_cyprus:"That map location isn’t in Cyprus.", not_pending:"That was already dealt with by someone else.", not_admin:"Your account isn’t an admin."};
const revIsLater = r => !!(r.later_until && new Date(r.later_until) > new Date());
// Read an OpenStreetMap opening_hours text into the hours editor's shape, for the usual simple forms
// ("Mo-Fr 10:00-23:00; Sa,Su 12:00-02:00", "24/7", "Mo off"). Anything it can't read is left for the admin.
function osmHours(txt){
  if(!txt) return null; txt = String(txt).trim();
  const D = {Su:0, Mo:1, Tu:2, We:3, Th:4, Fr:5, Sa:6}, hrs = {}, ord = [1,2,3,4,5,6,0];
  if(/^24\/7$/.test(txt)){ ord.forEach(d=>hrs[d] = {m:"open", o:0, c:1440, x:[]}); return hrs; }
  let any = false;
  for(const rule of txt.split(";").map(x=>x.trim()).filter(Boolean)){
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)+)?\s*(.*)$/.exec(rule); if(!m) return null;
    let days = [];
    if(m[1]) for(const part of m[1].split(",").filter(Boolean)){ const [a, b] = part.split("-"); if(!(a in D)) return null;
      if(b){ if(!(b in D)) return null; let i = ord.indexOf(D[a]); const j = ord.indexOf(D[b]); for(let k=0; k<7; k++){ days.push(ord[i]); if(i===j) break; i = (i+1)%7; } } else days.push(D[a]); }
    else days = ord.slice();
    const rest = m[2].trim();
    if(/^(off|closed)$/i.test(rest)){ days.forEach(d=>hrs[d] = {m:"closed", o:1080, c:1500, x:[]}); any = true; continue; }
    const ts = [...rest.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)]; if(!ts.length || rest.replace(/[\d:\s,\-]/g,"")) return null;
    const q = v => Math.round(v/15)*15, rs = [];
    for(const m2 of ts.slice(0, 3)){ const o = q(+m2[1]*60 + +m2[2]); let c = q(+m2[3]*60 + +m2[4]); if(c <= o) c += 1440; rs.push([o, Math.min(c, 1800)]); }
    const okR = rs.every((r,i)=>r[1]>r[0] && (!i || r[0]>=rs[i-1][1])) ? rs : [[rs[0][0], rs[rs.length-1][1] > rs[0][0] ? rs[rs.length-1][1] : rs[0][1]]];
    days.forEach(d=>hrs[d] = {m:"open", o:okR[0][0], c:okR[0][1], x:okR.slice(1).map(r=>r.slice())}); any = true;
  }
  if(!any) return null;
  ord.forEach(d=>{ if(!hrs[d]) hrs[d] = {m:"closed", o:1080, c:1500, x:[]}; });
  return hrs;
}
function revForm(kind, r){
  const links = (Array.isArray(r.links) ? r.links : []).slice();
  if(kind==="venue"){
    const arr = Array.isArray(r.hours) && r.hours.length===7 ? r.hours : null, hrs = hrsFromArr(arr, 1080, 1500);
    const fromOsm = !arr && osmHours(r.hours_text);
    return {name:r.name || "", address:r.address || "", district:r.district || "", lat:r.lat, lng:r.lng, coords:r.lat!=null ? `${(+r.lat).toFixed(5)}, ${(+r.lng).toFixed(5)}` : "",
      website:r.website || "", phone:r.phone || "", links:links.length ? links : [""], tags:(r.tags || []).slice(), bio:r.bio || "", pic:r.pic_url || "",
      hon: arr || fromOsm ? "1" : "0", hrs: fromOsm || hrs, osm:r.hours_text || "", osmFilled:!!fromOsm, uf:(r.user_filled || []).slice()};
  }
  return {name:r.name || "", descr:r.descr || "", bio:r.bio || "", phone:r.phone || "", links:links.length ? links : [""], tags:(r.tags || []).slice(), pic:r.pic_url || ""};
}
function revHoursArr(f){
  if(f.hon!=="1") return null;
  const hv = hrsToArr(f.hrs); return hv.err ? null : hv.arr;
}
function revChecks(kind, f){
  const contact = (f.website || "").trim() || (f.phone || "").trim() || f.links.some(u=>u.trim());
  const red = [], yel = [];
  if(kind==="venue"){
    if(f.lat==null || f.lng==null) red.push(["loc", "Place on the map"]);
    if(!revHoursArr(f)) red.push(["hours", "Opening hours"]);
    if(!contact) red.push(["contact", "A website, social media link or phone number"]);
    if(!f.address.trim()) yel.push(["address", "Address"]);
    if(!f.district) yel.push(["district", "District"]);
    if(contact && !((f.phone || "").trim() && f.links.some(u=>u.trim()))) yel.push(["contact", (f.phone || "").trim() ? "Social media links" : "Phone number"]);
    if(!f.tags.length) yel.push(["tags", "Tags (live music, sports and so on)"]);
    if(!f.bio.trim()) yel.push(["bio", "Description"]);
    if(!f.pic) yel.push(["pic", "Picture or logo"]);
  } else {
    if(!contact) red.push(["contact", "A website, social media link or phone number"]);
    if(!f.descr.trim()) yel.push(["descr", "One-line description"]);
    if(!f.tags.length) yel.push(["tags", "Music styles"]);
    if(!f.bio.trim()) yel.push(["bio", "Bio"]);
    if(!f.pic) yel.push(["pic", "Picture"]);
  }
  return {red, yel};
}
// The short summary on each card in the admin list
function revSummary(kind, r){
  const c = revChecks(kind, revForm(kind, r));
  return `<p class="rv-sum">${c.red.length ? `<span class="rv-pill rv-pill-red">🔴 ${c.red.length} needed</span>` : `<span class="rv-pill rv-pill-ok">✅ Ready to approve</span>`}${c.yel.length ? ` <span class="rv-pill rv-pill-yel">🟡 ${c.yel.length} would help</span>` : ""}</p>`;
}
function revListCard(kind, r){
  const a = s.adm, busy = a.busy===r.id, conf = kind==="venue" ? a.confirm===r.id : a.confirm && a.confirm.id===r.id && a.confirm.what==="decline";
  const sub = kind==="venue" ? `${esc(catLabel(r.category))}${r.district ? " · " + esc(r.district) : ""}` : (r.descr ? esc(r.descr) : "Act");
  const when = new Date(r.created_at).toLocaleDateString("en-GB", {day:"numeric", month:"short"});
  const yes = kind==="venue" ? "decline-yes" : "act-decline-yes", no = kind==="venue" ? "decline-no" : "act-decline-no";
  return `<div class="card"><h3>${esc(r.name)}</h3><p class="muted">${sub}</p>${revSummary(kind, r)}
    <p class="muted">Suggested by ${esc(r.submitted_by_name)} on ${when}${revIsLater(r) ? ` · back in the list on ${new Date(r.later_until).toLocaleDateString("en-GB", {day:"numeric", month:"short"})}` : ""}</p>
    ${conf ? `<p><b>Dismiss ${esc(r.name)}?</b> It won’t be added, and it leaves this list.</p><div class="chips"><button class="cta" data-adm="${yes}" data-id="${r.id}" ${busy ? "disabled" : ""}>${busy ? "Dismissing…" : "Yes, dismiss"}</button><button data-adm="${no}">Keep it</button></div>`
      : `<div class="chips"><button class="cta" data-rev="open" data-kind="${kind}" data-id="${r.id}">🔎 Review</button><button data-adm="${kind==="venue" ? "decline" : "act-decline"}" data-id="${r.id}">Dismiss</button></div>`}</div>`;
}
function revListHtml(kind, list){
  const now = list.filter(r=>!revIsLater(r)), later = list.filter(revIsLater);
  return now.map(r=>revListCard(kind, r)).join("") + (now.length ? "" : `<div class="card"><p class="muted">Nothing new is waiting.</p></div>`)
    + (later.length ? foldCard("adm:later:" + kind, `⏳ Left for later (${later.length})`, false, later.map(r=>revListCard(kind, r)).join("")) : "");
}
// One field on the review page, marked red (needed) or yellow (would help) while it's missing
// What the suggester typed in themselves (dev note 4), shown so the admin double-checks it
const UF_OF = {contact:["website","phone","links"], hours:["hours"], bio:["bio"]};
const UF_WORD = {website:"website", phone:"phone number", links:"social media links", hours:"opening hours", bio:"description"};
const ufNote = (key, uf) => { const k = (UF_OF[key] || []).filter(x=>(uf || []).includes(x)); return k.length ? `<p class="rv-uf">✍️ The ${k.map(x=>UF_WORD[x]).join(", ")} ${k.length===1 ? "was" : "were"} typed in by the person who suggested it, so ${k.length===1 ? "it" : "they"} could be wrong. Please check.</p>` : ""; };
function revField(key, checks, inner){
  const uf = s.rev && s.rev.f && s.rev.f.uf; inner = ufNote(key, uf) + inner;
  const red = checks.red.some(x=>x[0]===key), yel = !red && checks.yel.some(x=>x[0]===key);
  return `<div class="rv-f${red ? " rv-need" : yel ? " rv-help" : ""}">${red ? `<span class="rv-flag">🔴 Needed</span>` : yel ? `<span class="rv-flag">🟡 Would help</span>` : ""}${inner}</div>`;
}
const LATER_DAYS = [[1,"Tomorrow"],[3,"In 3 days"],[7,"In a week"],[14,"In 2 weeks"],[30,"In a month"]];
function reviewView(){
  const back = `<button class="back" data-back>← Back</button>`, R = s.rev;
  if(!R) return back + `<div class="card"><p>Nothing to review.</p></div>`;
  const row = (R.kind==="venue" ? s.adm.list : s.adm.nacts || []).find(x=>x.id===R.id);
  if(!row) return back + `<div class="card"><p>This suggestion has already been dealt with.</p></div>`;
  const f = R.f, ck = revChecks(R.kind, f), isV = R.kind==="venue";
  const inp = (k, label, v, extra) => `<label class="fl" for="rv-${k}">${label}</label><input type="text" id="rv-${k}" data-rvi="${k}" value="${esc(v)}" ${extra || ""}>`;
  const pic = f.pic ? `<span class="thumb" style="width:72px;height:72px;background:url(${esc(f.pic)}) center/cover" role="img" aria-label="Picture"></span>` : thumbSpan(f.name || "?", 72);
  let h = back + `<h1 style="font-size:26px">Review: ${esc(f.name)}</h1>
    <p class="muted">${isV ? `${esc(catLabel(row.category))} · ` : ""}Suggested by <b>${esc(row.submitted_by_name)}</b> on ${new Date(row.created_at).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"})}${!isV && row.is_own ? " · says it’s their own act" : ""}${!isV && row.submitted_by_email ? ` · <a href="mailto:${esc(row.submitted_by_email)}">${esc(row.submitted_by_email)}</a>` : ""}</p>
    ${isV && row.osm_ref ? `<p><a href="${osmLink(row)}" target="_blank" rel="noopener">See it on OpenStreetMap</a></p>` : ""}
    ${!isV && row.similar_act ? `<p class="tag">An act called ${esc(row.similar_act)} is already listed.</p>` : ""}
    <div class="card rv-key"><p style="margin:0"><b>${ck.red.length ? `🔴 Needed before it can go live: ${ck.red.map(x=>x[1].toLowerCase()).join(", ")}.` : "✅ Everything needed is filled in."}</b></p>${ck.yel.length ? `<p class="muted" style="margin:6px 0 0">🟡 Would help: ${ck.yel.map(x=>x[1].toLowerCase()).join(", ")}.</p>` : ""}</div>
    <div class="card">`;
  h += `<div class="rv-f"><div style="display:flex;gap:12px;align-items:center">${pic}<div style="flex:1;min-width:0">${inp("name", "Name", f.name, 'maxlength="120"')}</div></div></div>`;
  h += revField("pic", ck, `<label class="fl" for="rv-pic">${isV ? "Picture or logo" : "Picture"}</label><input type="file" id="rv-pic" accept="image/*" data-rvpic>${f.pic ? `<button data-rv="rmpic" style="margin-top:6px">Remove picture</button>` : ""}`);
  if(isV){
    h += revField("loc", ck, `<label class="fl" for="rv-coords">Place on the map</label><p class="muted">Type the position as “latitude, longitude”, or paste a Google Maps link.</p><input type="text" id="rv-coords" data-rvi="coords" value="${esc(f.coords)}" placeholder="34.80436, 32.40109" inputmode="decimal">${R.coordErr ? `<p role="alert" style="color:var(--accent)">${R.coordErr}</p>` : ""}${f.lat!=null ? `<p><a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" rel="noopener">Check this spot on Google Maps</a></p>` : ""}`);
    h += revField("address", ck, inp("address", "Address", f.address, 'maxlength="160"'));
    h += revField("district", ck, `<label class="fl" for="rv-district">District</label><select id="rv-district" data-rvi="district"><option value="">Choose…</option>${DISTS.map(d=>`<option ${f.district===d ? "selected" : ""}>${d}</option>`).join("")}</select>`);
    h += revField("hours", ck, `<label class="fl" for="rv-hon">Opening hours</label>${f.osm ? `<p class="muted">${(f.uf || []).includes("hours") ? "The person who suggested it says" : "OpenStreetMap says"}: <b>${esc(f.osm)}</b>${f.osmFilled ? " (filled in below; please check)" : ""}</p>` : ""}
      <select id="rv-hon" data-rvi="hon"><option value="0" ${f.hon==="0" ? "selected" : ""}>Not filled in yet</option><option value="1" ${f.hon==="1" ? "selected" : ""}>Fill in the hours</option></select>
      ${f.hon==="1" ? hrsRows(f.hrs, "rvh", `data-rv="hrsall"`) : ""}`);
  } else {
    h += revField("descr", ck, inp("descr", "One-line description (shown under the name)", f.descr, 'maxlength="200"'));
  }
  h += revField("contact", ck, `${isV ? inp("website", "Website", f.website, 'maxlength="300" inputmode="url" placeholder="https://…"') : ""}`
    + (isV ? "" : `<p class="muted" style="margin:0">Add at least one way to reach them: a website or social media link below, or a phone number.</p>`)
    + inp("phone", isV ? "Phone" : "Phone (only admins see this)", f.phone, 'maxlength="40" inputmode="tel"')
    + `<label class="fl">${isV ? "Social media links" : "Website and social media links"}</label>${f.links.map((u, i)=>`<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="url" data-rvl="${i}" value="${esc(u)}" maxlength="300" placeholder="https://facebook.com/…" aria-label="Link ${i+1}" style="flex:1;min-width:0"><button data-rv="rmlink" data-v="${i}" aria-label="Remove link ${i+1}">Remove</button></div>`).join("")}${f.links.length < 6 ? `<button data-rv="addlink" style="margin-top:6px">Add a link</button>` : ""}`);
  const vocab = isV ? TAG_V : TAG_A;
  h += revField("tags", ck, `<p class="fl" id="rv-tags-l">${isV ? "Tags" : "Music styles"}</p><div class="chips" role="group" aria-labelledby="rv-tags-l">${Object.keys(vocab).map(t=>`<button data-rvtag="${t}" aria-pressed="${f.tags.includes(t)}" class="${f.tags.includes(t) ? "on" : ""}">${vocab[t]}</button>`).join("")}</div>`);
  h += revField("bio", ck, `<label class="fl" for="rv-bio">${isV ? "Description" : "Bio"}</label><textarea id="rv-bio" data-rvi="bio" rows="4" maxlength="1000">${esc(f.bio)}</textarea>`);
  if(!isV && (row.slot || row.home_venue_name)) h += `<p class="muted">${row.slot ? `Regular slot: ${esc(row.slot)}. ` : ""}${row.home_venue_name ? `Usually plays at ${esc(row.home_venue_name)}.` : ""}</p>`;
  h += `</div>`;
  const later = revIsLater(row);
  h += `<div class="card">${R.err ? `<p role="alert" style="color:var(--accent)">${R.err}</p>` : ""}${R.msg ? `<p role="status">${R.msg}</p>` : ""}
    ${R.confirm==="decline" ? `<p><b>Decline ${esc(f.name)}?</b> It won’t be added${isV ? " to the map" : ""}, and ${esc(row.submitted_by_name)} ${isV ? "can see it wasn’t added" : "will be told"}.</p><div class="chips"><button class="cta" data-rv="decline-yes" ${R.busy ? "disabled" : ""}>${R.busy ? "Declining…" : "Yes, decline"}</button><button data-rv="decline-no">Keep it</button></div>`
    : R.confirm==="later" ? `<p id="rv-later-l"><b>Bring it back to the top of the list…</b></p><div class="chips" role="group" aria-labelledby="rv-later-l">${LATER_DAYS.map(([d, l])=>`<button data-rv="later-go" data-v="${d}">${l}</button>`).join("")}<button data-rv="later-no">Cancel</button></div>`
    : `<div class="chips"><button class="cta" data-rv="approve" ${R.busy || ck.red.length ? "disabled" : ""} aria-describedby="rv-why">${R.busy==="approve" ? "Approving…" : isV ? "✅ Approve and add to the map" : "✅ Approve and add to Acts"}</button>
      <button data-rv="save" ${R.busy ? "disabled" : ""}>${R.busy==="save" ? "Saving…" : "💾 Save changes"}</button>
      ${later ? `<button data-rv="later-go" data-v="0">Bring it back now</button>` : `<button data-rv="later">⏳ Leave for later</button>`}
      <button data-rv="decline">Decline</button></div>
      <p class="muted" id="rv-why">${ck.red.length ? "Fill in everything marked 🔴 Needed to approve it." : "Approving saves your changes and adds it straight away."}${R.dirty ? " You have unsaved changes." : ""}</p>`}</div>`;
  return h;
}
function revPayload(){
  const R = s.rev, f = R.f, links = f.links.map(normLink).filter(Boolean);
  if(R.kind==="venue"){
    const arr = revHoursArr(f);
    return {name:f.name.trim(), address:f.address.trim(), district:f.district, lat:f.lat, lng:f.lng, website:f.website.trim() ? normLink(f.website) : "",
      phone:f.phone.trim(), links, tags:f.tags, hours:arr, hours_lines:arr ? hoursLines(arr) : [], bio:f.bio.trim(), pic_url:f.pic};
  }
  return {name:f.name.trim(), descr:f.descr.trim(), bio:f.bio.trim(), phone:f.phone.trim(), links, tags:f.tags, pic_url:f.pic};
}
async function revSave(){
  const R = s.rev; let pic = R.f.pic;
  if(pic && pic.startsWith("data:")){
    try{ pic = await uploadPic("suggest/" + R.id, pic); R.f.pic = pic; }
    catch(err){ console.error("upload failed", err); return "The picture couldn’t be uploaded. Please try again or choose another picture."; }
  }
  const bad = R.f.links.concat(R.kind==="venue" ? [R.f.website] : []).map(normLink).find(x=>x && !LINK_RE.test(x));
  if(bad) return `“${esc(bad)}” doesn’t look like a web address. Links should start with https://`;
  const {error} = await sb.rpc("admin_review_save", {p_kind:R.kind, p_id:R.id, p_data:revPayload()});
  if(error) return RVERR[Object.keys(RVERR).find(k=>(error.message || "").includes(k))] || "Your changes couldn’t be saved. Please try again.";
  const row = (R.kind==="venue" ? s.adm.list : s.adm.nacts || []).find(x=>x.id===R.id), p = revPayload();
  if(row) Object.assign(row, p, {website:p.website || null, hours:p.hours}); R.dirty = false;
  return "";
}
function revOpen(kind, id){
  const row = (kind==="venue" ? s.adm.list : s.adm.nacts || []).find(x=>x.id===id); if(!row) return;
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "review";
  s.rev = {kind, id, f:revForm(kind, row), busy:null, err:"", msg:"", confirm:null, dirty:false};
  render(false); scrollTo(0, 0);
}
app.addEventListener("input", e=>{
  const t = e.target, R = s.rev; if(!R || s.view!=="review" || !t.dataset) return;
  if("rvi" in t.dataset){ const k = t.dataset.rvi; R.f[k] = t.value; R.dirty = true;
    if(k==="coords"){ const m = /@?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(t.value);
      if(m){ R.f.lat = +m[1]; R.f.lng = +m[2]; R.coordErr = ""; } else if(!t.value.trim()){ R.f.lat = null; R.f.lng = null; } }
    return; }
  if("rvl" in t.dataset){ R.f.links[+t.dataset.rvl] = t.value; R.dirty = true; }
});
// Re-draw when a field is finished with, so the red and yellow marks follow what's filled in
app.addEventListener("change", e=>{
  const t = e.target, R = s.rev; if(!R || s.view!=="review" || !t.dataset) return;
  if("rvh" in t.dataset){ hrsSet(R.f.hrs, t.dataset.rvh, t.value); R.dirty = true; render(true); return; }
  if("rvpic" in t.dataset && t.files && t.files[0]){
    const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"), n = 256, m = Math.min(im.width, im.height); c.width = c.height = n; c.getContext("2d").drawImage(im, (im.width-m)/2, (im.height-m)/2, m, m, 0, 0, n, n); if(s.rev){ s.rev.f.pic = c.toDataURL("image/jpeg", 0.85); s.rev.dirty = true; render(true); } }; im.src = rd.result; };
    rd.readAsDataURL(t.files[0]); return; }
  if("rvi" in t.dataset || "rvl" in t.dataset){
    if(t.dataset.rvi==="coords" && t.value.trim() && !/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.test(t.value)) R.coordErr = "That doesn’t look like a position. Try something like 34.80436, 32.40109.";
    render(true);
  }
});
app.addEventListener("click", async e=>{
  const o = e.target.closest('[data-rev="open"]'); if(o){ revOpen(o.dataset.kind, o.dataset.id); return; }
  const tg = e.target.closest("[data-rvtag]"); if(tg && s.rev){ const f = s.rev.f, t = tg.dataset.rvtag; f.tags = f.tags.includes(t) ? f.tags.filter(x=>x!==t) : f.tags.concat(t); s.rev.dirty = true; render(true); return; }
  const b = e.target.closest("[data-rv]"); if(!b || !s.rev || s.view!=="review") return;
  const R = s.rev, v = b.dataset.rv, f = R.f; R.err = ""; R.msg = "";
  if(v==="addlink"){ f.links.push(""); render(true); return; }
  if(v==="rmlink"){ f.links.splice(+b.dataset.v, 1); if(!f.links.length) f.links.push(""); R.dirty = true; render(true); return; }
  if(v==="rmpic"){ f.pic = ""; R.dirty = true; render(true); return; }
  if(v==="hrsall"){ const m = f.hrs[1]; DORDER.forEach(d=>f.hrs[d] = hrsCopy(m)); R.dirty = true; render(true); return; }
  if(v==="decline" || v==="later"){ R.confirm = v; render(true); return; }
  if(v==="decline-no" || v==="later-no"){ R.confirm = null; render(true); return; }
  if(R.busy) return;
  if(v==="save"){ R.busy = "save"; render(true); R.err = await revSave(); R.busy = null; if(!R.err) R.msg = "Saved."; render(true); return; }
  if(v==="later-go"){
    R.busy = "later"; render(true);
    if(R.dirty){ R.err = await revSave(); if(R.err){ R.busy = null; R.confirm = null; render(true); return; } }
    const days = +b.dataset.v, {error} = await sb.rpc("admin_review_later", {p_kind:R.kind, p_id:R.id, p_days:days});
    R.busy = null; R.confirm = null;
    if(error){ R.err = RVERR[Object.keys(RVERR).find(k=>(error.message || "").includes(k))] || "That didn’t work. Please try again."; render(true); return; }
    const row = (R.kind==="venue" ? s.adm.list : s.adm.nacts || []).find(x=>x.id===R.id);
    if(row) row.later_until = days ? new Date(Date.now() + days*86400000).toISOString() : null;
    s.adm.msg = {text: days ? `${esc(f.name)} is left for later. It’s under “Left for later” until then, with your changes saved.` : `${esc(f.name)} is back in the list.`};
    s.view = null; const p = s.stack.pop(); if(p){ s.tab = p.tab; s.view = p.view; s.id = p.id; } s.rev = null; render(false); return;
  }
  if(v==="decline-yes"){
    R.busy = "decline"; render(true);
    const {error} = await sb.rpc(R.kind==="venue" ? "admin_decline_submission" : "admin_decline_act", {p_id:R.id});
    R.busy = null; R.confirm = null;
    if(error){ R.err = RVERR[Object.keys(RVERR).find(k=>(error.message || "").includes(k))] || "That didn’t work. Please try again."; render(true); return; }
    if(R.kind==="venue") s.adm.list = s.adm.list.filter(x=>x.id!==R.id); else s.adm.nacts = s.adm.nacts.filter(x=>x.id!==R.id);
    s.adm.msg = {text:`${esc(f.name)} was declined.`};
    const p = s.stack.pop(); s.view = p ? p.view : null; if(p){ s.tab = p.tab; s.id = p.id; } s.rev = null; render(false); return;
  }
  if(v==="approve"){
    if(revChecks(R.kind, f).red.length) return;
    R.busy = "approve"; render(true);
    R.err = await revSave(); if(R.err){ R.busy = null; render(true); return; }
    const res = await sb.rpc(R.kind==="venue" ? "admin_approve_submission" : "admin_approve_act", {p_id:R.id});
    R.busy = null;
    if(res.error){ R.err = RVERR[Object.keys(RVERR).find(k=>(res.error.message || "").includes(k))] || "It couldn’t be approved. Please try again."; render(true); return; }
    if(R.kind==="venue"){
      const vid = res.data; s.adm.list = s.adm.list.filter(x=>x.id!==R.id);
      if(vid && !bars[vid]){ const {data:row} = await sb.from("venues").select(VENUE_COLS).eq("id", vid).maybeSingle(); if(row) addVenueRow(row); }
      s.adm.msg = {text:`${esc(f.name)} is now on the map. Whoever suggested it has been asked if it’s their business.`, bar:vid};
    } else {
      s.adm.nacts = s.adm.nacts.filter(x=>x.id!==R.id); await loadActRow(res.data);
      s.adm.msg = {text:`${esc(f.name)} is now listed under Acts, and whoever suggested it has been told.`, act:res.data};
    }
    const p = s.stack.pop(); s.view = p ? p.view : null; if(p){ s.tab = p.tab; s.id = p.id; } s.rev = null; render(false); return;
  }
});
const UPHOLD_WAIT = 10; // seconds before an admin can confirm removing a claim
function adminDisputesHtml(){
  const a = s.adm, list = a.disputes || [];
  if(a.dstate==="loading" || a.disputes===null && a.dstate!=="error") return `<p class="muted" role="status">Loading…</p>`;
  if(a.dstate==="error") return `<div class="card"><p>The list of disputes couldn’t be loaded.</p><button data-adm="reload">Try again</button></div>`;
  if(!list.length) return `<div class="card"><p class="muted">No disputes are waiting.</p></div>`;
  return `<p class="muted">Approving a dispute removes the claim completely. The account that claimed it loses the owner or act tools and has to claim again and be re-verified.</p>` + list.map(d=>{
    const busy = a.busy===d.id, c = a.confirm && a.confirm.id===d.id ? a.confirm : null;
    const open = d.kind==="taxi" ? (taxis[d.target_id] ? `<button class="lnk" data-taxi="${d.target_id}">Open the profile</button>` : "") : d.kind==="venue" ? (bars[d.target_id] ? `<button class="lnk" data-bar="${d.target_id}">Open the profile</button>` : "") : (acts.some(x=>x.id===d.target_id) ? `<button class="lnk" data-act="${d.target_id}">Open the profile</button>` : "");
    let act;
    if(c && c.what==="uphold"){
      const left = Math.max(0, Math.ceil((UPHOLD_WAIT*1000-(Date.now()-c.t0))/1000));
      act = `<div class="cxbox"><p><b>Remove the claim on ${esc(d.target_name)}?</b> ${esc(d.owner_name)} will lose access straight away and must claim it again to be re-verified. ${esc(d.disputer_name)} will be told.</p>
        ${busy ? `<p role="status">Removing…</p>` : left>0 ? `<button class="cxwait" disabled id="dspbtn">Confirm in ${left}</button>` : `<div class="slidebox"><span>Slide to remove the claim</span><input type="range" class="slide" min="0" max="100" value="0" data-dslide="${d.id}" aria-label="Slide to remove the claim on ${esc(d.target_name)}"></div>`}
        <button data-adm="claim-no">Go back</button></div>`;
    } else if(c && c.what==="decline") act = `<p><b>Decline this dispute?</b> The claim stays as it is, and ${esc(d.disputer_name)} will be told.</p><div class="chips"><button class="cta" data-adm="dsp-decline-yes" data-id="${d.id}" ${busy?"disabled":""}>${busy ? "Saving…" : "Yes, decline"}</button><button data-adm="claim-no">Go back</button></div>`;
    else act = `<div class="chips"><button class="cta" data-adm="dsp-uphold" data-id="${d.id}">Approve (remove the claim)</button><button data-adm="dsp-decline" data-id="${d.id}">Decline</button></div>`;
    return `<div class="card"><h3>${esc(d.target_name)} <span class="tag">${d.kind==="venue" ? "Location" : d.kind==="taxi" ? "Taxi" : "Act"}</span></h3>
      <p>Claimed by <b>${esc(d.owner_name)}</b>${d.owner_email ? ` · <a href="mailto:${esc(d.owner_email)}">${esc(d.owner_email)}</a>` : ""}</p>
      <p>Disputed by <b>${esc(d.disputer_name)}</b>${d.disputer_email ? ` · <a href="mailto:${esc(d.disputer_email)}">${esc(d.disputer_email)}</a>` : ""}</p>
      <p style="white-space:pre-wrap">“${esc(d.reason)}”</p>
      <p class="muted">Sent on ${new Date(d.created_at).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}. ${open}</p>
      ${d.owner_changed ? `<p class="tag">The verified account has changed since this dispute was sent.</p>` : ""}
      ${act}</div>`; }).join("");
}
async function upholdDispute(id){
  const a = s.adm, d = a.disputes && a.disputes.find(x=>x.id===id); if(!d || a.busy) return;
  a.busy = id; render(true);
  const res = await sb.rpc("admin_uphold_dispute", {p_id:id});
  a.busy = null; a.confirm = null;
  if(res.error){ a.msg = {text: ADMERR[(res.error.message || "").trim()] || "That didn’t work. Please try again."}; await loadAdminQueue(); render(true); return; }
  a.disputes = a.disputes.filter(x=>!(x.kind===d.kind && x.target_id===d.target_id));
  if(d.kind==="venue"){ if(bars[d.target_id]) await refreshVenue(d.target_id); } else if(d.kind==="taxi"){ if(taxis[d.target_id]) await refreshTaxi(d.target_id); } else await refreshAct(d.target_id);
  await loadClaims();
  a.msg = {text:`The claim on ${esc(d.target_name)} was removed. ${esc(d.owner_name)} and ${esc(d.disputer_name)} have been told.`};
  render(true);
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "dslide" in t.dataset && +t.value>=98 && s.acct && s.acct.admin && s.adm.confirm && s.adm.confirm.id===t.dataset.dslide) upholdDispute(t.dataset.dslide); });
app.addEventListener("change", e=>{ const t = e.target; if(t.dataset && "dslide" in t.dataset && +t.value<98) t.value = 0; });
setInterval(()=>{
  const c = s.adm.confirm; if(!c || c.what!=="uphold" || s.tab!=="admin") return;
  const left = Math.ceil((UPHOLD_WAIT*1000-(Date.now()-c.t0))/1000), b = document.getElementById("dspbtn");
  if(left>0){ if(b) b.textContent = "Confirm in " + left; } else if(b) render(true);
}, 250);
const CLAIMADMERR = {claimed_by_other:"Someone else is already verified for this profile.", unknown_profile:"That profile no longer exists."};
const ADMERR = {not_admin:"Your account isn’t an admin.", not_pending:"That was already dealt with by someone else."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-adm]"); if(!b || !s.acct || !s.acct.admin) return;
  const a = s.adm, v = b.dataset.adm, id = b.dataset.id, r = a.list && a.list.find(x=>x.id===id);
  if(v==="reload"){ loadAdminQueue(); render(true); return; }
  if(v==="decline"){ a.confirm = id; a.msg = null; render(true); return; }
  if(v==="decline-no" || v==="claim-no"){ a.confirm = null; render(true); return; }
  if(v==="claim-approve" || v==="claim-decline"){ a.confirm = {id, what: v.slice(6)}; a.msg = null; a.slideReady = null;
    if(v==="claim-approve") setTimeout(()=>{ if(a.confirm && a.confirm.id===id && a.confirm.what==="approve"){ a.slideReady = id; render(true); } }, 3000);
    render(true); return; }
  if(v==="dsp-uphold"){ a.confirm = {id, what:"uphold", t0:Date.now()}; a.msg = null; render(true); return; }
  if(v==="dsp-decline"){ a.confirm = {id, what:"decline"}; a.msg = null; render(true); return; }
  if(v==="dsp-decline-yes"){
    const d = a.disputes && a.disputes.find(x=>x.id===id); if(!d || a.busy) return;
    a.busy = id; render(true);
    const res = await sb.rpc("admin_decline_dispute", {p_id:id});
    a.busy = null; a.confirm = null;
    if(res.error){ a.msg = {text: ADMERR[(res.error.message || "").trim()] || "That didn’t work. Please try again."}; await loadAdminQueue(); render(true); return; }
    a.disputes = a.disputes.filter(x=>x.id!==id);
    a.msg = {text:`The dispute about ${esc(d.target_name)} was declined. The claim stays, and ${esc(d.disputer_name)} has been told.`};
    render(true); return;
  }
  if(v==="act-approve" || v==="act-decline"){ a.confirm = {id, what: v.slice(4)}; a.msg = null; render(true); return; }
  if(v==="act-approve-yes" || v==="act-decline-yes"){
    const r = a.nacts && a.nacts.find(x=>x.id===id); if(!r || a.busy) return;
    a.busy = id; render(true);
    const ok = v==="act-approve-yes", res = await sb.rpc(ok ? "admin_approve_act" : "admin_decline_act", {p_id:id});
    a.busy = null; a.confirm = null;
    if(res.error){ a.msg = {text: ADMERR[(res.error.message || "").trim()] || "That didn’t work. Please try again."}; await loadAdminQueue(); render(true); return; }
    a.nacts = a.nacts.filter(x=>x.id!==id);
    if(ok){ await loadActRow(res.data); a.msg = {text:`${esc(r.name)} is now listed under Acts, and ${esc(r.submitted_by_name)} has been told.${r.is_own ? " They’ve been asked to claim it, so their claim will appear under Verifications." : ""}`, act:res.data}; }
    else a.msg = {text:`${esc(r.name)} was declined, and ${esc(r.submitted_by_name)} has been told.`};
    render(true); return;
  }
  if(v==="claim-approve-yes" || v==="claim-decline-yes"){
    const c = a.claims && a.claims.find(x=>x.id===id); if(!c || a.busy) return;
    a.busy = id; render(true);
    const ok = v==="claim-approve-yes", res = await sb.rpc(ok ? "admin_approve_claim" : "admin_decline_claim", {p_id:id});
    a.busy = null; a.confirm = null;
    if(res.error){ a.msg = {text: CLAIMADMERR[(res.error.message || "").trim()] || ADMERR[(res.error.message || "").trim()] || "That didn’t work. Please try again."}; await loadAdminQueue(); render(true); return; }
    if(ok){ a.claims = a.claims.filter(x=>!(x.kind===c.kind && x.target_id===c.target_id)); const {data:row} = await sb.from(c.kind==="venue" ? "venues" : c.kind==="taxi" ? "taxis" : "acts").select("claimed_by").eq("id", c.target_id).maybeSingle(); if(row){ if(c.kind==="venue"){ if(bars[c.target_id]) bars[c.target_id].claimedBy = row.claimed_by; } else if(c.kind==="taxi"){ if(taxis[c.target_id]) taxis[c.target_id].claimedBy = row.claimed_by; } else ACT_CLAIMED[c.target_id] = row.claimed_by; } await loadClaims(); }
    else a.claims = a.claims.filter(x=>x.id!==id);
    a.msg = {text: ok ? `${esc(c.claimant_name)} is now verified for ${esc(c.target_name)}, and has been told.` : `The claim for ${esc(c.target_name)} was declined, and ${esc(c.claimant_name)} has been told.`};
    render(true); return;
  }
  if(!r || a.busy) return;
  a.busy = id; render(true);
  const res = v==="approve" ? await sb.rpc("admin_approve_submission", {p_id:id}) : await sb.rpc("admin_decline_submission", {p_id:id});
  a.busy = null; a.confirm = null;
  if(res.error){ a.msg = {text: ADMERR[(res.error.message || "").trim()] || "That didn’t work. Please try again."}; await loadAdminQueue(); render(true); return; }
  a.list = a.list.filter(x=>x.id!==id);
  if(v==="approve"){
    const vid = res.data;
    if(vid && !bars[vid]){ const {data:row} = await sb.from("venues").select(VENUE_COLS).eq("id", vid).maybeSingle(); if(row) addVenueRow(row); }
    a.msg = {text:`${esc(r.name)} is now on the map. Whoever added it has been asked if it’s their business.`, bar:vid};
  } else a.msg = {text:`${esc(r.name)} was declined and removed from the list.`};
  render(true);
});
app.addEventListener("click", e=>{
  const g = e.target.closest('[data-go="admin"]'); if(g){ s.adm.msg = null; loadAdminQueue(); return; }
  const at = e.target.closest("[data-adm-tab]"); if(at){ s.adm.sub = at.dataset.admTab; s.adm.msg = null; s.adm.confirm = null; if(s.adm.sub==="apphealth") s.adm.health = null; if(s.adm.sub==="everyone") loadEvery(true); if(s.adm.sub==="flags") loadFlags(); if(s.adm.sub==="beta") loadAdmBeta(); if(s.adm.sub==="owner") loadAdmOwner(); if(s.adm.sub==="errors") loadAdmErrors(); if(s.adm.sub==="safety") loadSafety(); if(s.adm.sub==="sched") loadSched(); if(s.adm.sub==="message") loadMsgLog(); if(s.adm.sub==="overview") loadOverview(); if(s.adm.sub==="activity") loadActivity(true); if(s.adm.sub==="devnotes") loadDevNotes(); if(s.adm.sub==="stats") loadAdmStats(); if(s.adm.sub==="settings") loadAdmSettings(); if(s.adm.sub==="health") loadHealth(); if(s.adm.sub==="feeds"){ s.fd.polls = 0; loadFeeds(); } if(s.adm.sub==="banner") loadBanners(); if(s.adm.sub==="merge") loadDups(); if(s.adm.sub==="muse") loadMuse(); loadWaitCounts(); render(true); return; }
  const vt = e.target.closest("[data-adm-vtab]"); if(vt){ s.adm.vsub = vt.dataset.admVtab; s.adm.msg = null; s.adm.confirm = null; render(true); }
});

// ---- Duplicate checker (Admin → Merge duplicates) ----
// Two buttons look for the same show listed twice at a bar on one night, or the same bar/act listed twice.
// Clear copies are merged by the database straight away; anything less certain waits here for a decision.
// The rules for shows are in migration 248 (_show_match): names compared by sound, one stage = one show per start time.
// Every decision is stored with the two names (so it counts for every date at that place) and with the two sources the
// copies came from: sources that are nearly always different need a closer match. A merge of two shows can be undone.
// The same show on two days in a row (migration 263) is always a question: `next` is true, and the answer is the right day, or both.
s.dup = {what:"shows", data:null, loading:false, busy:false, confirm:null, err:null};
function loadDups(){
  const d = s.dup; d.loading = true;
  sb.rpc("admin_dup_list", {p_what:d.what}).then(r=>{
    d.loading = false; d.err = r.error ? "The list couldn’t be loaded. Please try again." : null; if(!r.error) d.data = r.data;
    if(s.tab==="admin" && s.adm.sub==="merge") render(true);
    loadWaitCounts();
  });
}
const DUP_KIND = {show:"Show", venue:"Bar", act:"Act", overlap:"Two shows at once", act_clash:"Act in two places"};
const DUP_SHOWISH = k => k==="show" || k==="overlap" || k==="act_clash";
// One of the two days: who lists it, with a link to each page, and the button that says it's the right one.
function dupDayHtml(c, x, y){
  if(!x) return `<div class="dup-side"><p class="muted">No longer listed.</p></div>`;
  const conf = s.dup.confirm, sure = conf && conf.id===c.id && conf.keep===String(x.id), day = schedDay(x.date), off = y ? schedDay(y.date) : "the other day";
  const from = (x.sites || []).map(w=>esc(w.name) + (/^https?:\/\//i.test(w.url || "") ? ` (${srcLink(w.url)})` : "")).join(", ");
  const facts = [esc(x.time || ""), esc(x.where || ""), from ? "Listed by " + from : "", x.going ? nTxt(+x.going, "person going", "people going") : ""];
  const ev = events.find(e=>e.id===x.id);
  return `<div class="dup-side"><p><b>${day}</b><br>${esc(x.name)}</p><ul class="dup-facts">${facts.filter(Boolean).map(f=>`<li>${f}</li>`).join("")}</ul>
    ${ev ? `<button data-show="${evKey(ev)}">Open this show<span class="sr-only"> on ${day}</span></button>` : ""}
    ${sure ? `<p><b>Take ${off} off?</b> ${x.date < TODAY ? "Anyone who saved it gets a message, and it comes off their list." : `Anyone who saved it is moved to ${day} and gets a message.`}</p><div class="chips"><button class="cta" data-dupd="merge" data-id="${c.id}" data-keep="${esc(String(x.id))}"${s.dup.busy ? " disabled" : ""}>${s.dup.busy ? "Saving…" : `Yes, take ${off} off`}</button><button data-dupd="cancel">Cancel</button></div>`
      : `<button data-dupd="pick" data-id="${c.id}" data-keep="${esc(String(x.id))}">It’s on ${day}</button>`}</div>`;
}
function dupSideHtml(c, x, label){
  if(!x) return `<div class="dup-side"><p class="muted">${label}: no longer listed.</p></div>`;
  const conf = s.dup.confirm, sure = conf && conf.id===c.id && conf.keep===String(x.id);
  const facts = DUP_SHOWISH(c.kind)
    ? [admDay(x.date) + (x.time ? " · " + x.time : ""), x.where, (x.acts || []).length ? "With " + x.acts.join(", ") : "", "From " + (x.source || "unknown"), x.going ? nTxt(+x.going, "person going", "people going") : ""]
    : c.kind==="venue"
    ? [x.where, x.kind ? "Listed as " + String(x.kind).replace("_", " ") : "", "From " + x.source, x.owner ? "Has an owner" : "", nTxt(+x.shows, "show", "shows"), x.test ? "Test listing" : ""]
    : ["From " + x.source, x.owner ? "Has an owner" : "", nTxt(+x.shows, "show", "shows"), x.test ? "Test listing" : ""];
  const ev = DUP_SHOWISH(c.kind) ? events.find(e=>e.id===x.id) : null;
  return `<div class="dup-side"><p><span class="muted">${label}</span><br><b>${esc(x.name)}</b></p><ul class="dup-facts">${facts.filter(Boolean).map(f=>`<li>${esc(f)}</li>`).join("")}</ul>
    ${ev ? `<button data-show="${evKey(ev)}">Open this show</button>` : ""}
    ${c.kind==="act_clash" ? (x.venue ? (sure ? `<p><b>Are both places really ${esc(x.where || "this venue")}? The other venue and all its shows, reviews and followers move here.</b></p><div class="chips"><button class="cta" data-dupd="merge_venues" data-id="${c.id}" data-keep="${esc(String(x.id))}"${s.dup.busy ? " disabled" : ""}>${s.dup.busy ? "Merging…" : "Yes, merge the venues"}</button><button data-dupd="cancel">Cancel</button></div>`
      : `<button data-dupd="pick" data-id="${c.id}" data-keep="${esc(String(x.id))}">Same place: keep ${esc(x.where || "this venue")}</button>`) : "") : sure ? `<p><b>Keep this one and fold the other into it?</b></p><div class="chips"><button class="cta" data-dupd="merge" data-id="${c.id}" data-keep="${esc(String(x.id))}"${s.dup.busy ? " disabled" : ""}>${s.dup.busy ? "Merging…" : "Yes, merge"}</button><button data-dupd="cancel">Cancel</button></div>`
      : `<button data-dupd="pick" data-id="${c.id}" data-keep="${esc(String(x.id))}">Keep this one</button>`}</div>`;
}
// One line under "Merged lately". `was` is the name the kept show had before it took over the other one's details.
function dupDoneHtml(r){
  const showish = DUP_SHOWISH(r.kind), place = r.place ? ` at ${esc(r.place)}` : "", names = (r.names || []).filter(Boolean);
  const when = `${r.pair ? esc(r.pair) + " · " : ""}${admDay(String(r.at).slice(0, 10))}`;
  if(r.next && r.status==="not_dup") return `<li>On both days${place}: <b>${esc(names[0] || "?")}</b>${(r.days || []).length===2 ? `, ${r.days.map(schedDay).join(" and ")}` : ""} <span class="muted">· ${when}</span></li>`;
  if(r.next) return `<li>Wrong day taken off${place}: <b>${esc(r.dropped || "?")}</b>.${r.kept ? ` It’s on ${schedDay(r.kept.date)}.` : ""} <span class="muted">· ${when}</span>${
    r.undo ? ` <button class="lnk" data-dupundo="${r.id}"${s.dup.busy ? " disabled" : ""}>Undo<span class="sr-only">: ${esc(r.dropped || "this show")} is on that day too</span></button>` : ""}</li>`;
  if(r.status==="not_dup") return `<li>${showish && names.length===2 ? `Two different shows${place}: <b>${esc(names[0])}</b> and <b>${esc(names[1])}</b>`
    : `${r.kind==="act_clash" || r.kind==="overlap" ? "Marked fine" : "Not a duplicate"}: ${names.length===2 ? `<b>${esc(names[0])}</b> and <b>${esc(names[1])}</b>` : esc(r.reason || "")}`} <span class="muted">· ${when}</span></li>`;
  return `<li>${r.status==="auto_merged" ? "Merged automatically" : "Merged by an admin"}: <b>${esc(r.dropped || "?")}</b> into <b>${esc(r.was || (r.kept || {}).name || "?")}</b>${place} <span class="muted">· ${r.reason && r.status==="auto_merged" ? esc(r.reason) + " · " : ""}${when}</span>${
    r.undo ? ` <button class="lnk" data-dupundo="${r.id}"${s.dup.busy ? " disabled" : ""}>Undo<span class="sr-only">: ${esc(r.dropped || "this show")} is a different show</span></button>` : ""}</li>`;
}
function adminDupHtml(){
  const d = s.dup, data = d.data || {}, w = data.waiting || [], rec = data.recent || [], st = data.stats || [];
  const isShows = d.what==="shows";
  const weightTxt = (n, next) => n===1 ? (next ? "Nearly always a wrong date" : "Nearly always copies") : n===-1 ? (next ? "Nearly always on both days" : "Nearly always different") : "Mixed, or too early to say";
  return `<div class="card"><h3>Find duplicates</h3>
    <p class="muted">Clear copies are merged straight away and listed under “Merged lately”. Anything less certain waits here for you. For shows:</p>
    <ul class="muted"><li>A bar, café, restaurant or taverna has one stage, so two listings with the same start time there are one show, whatever they’re called. Theatres, hotels, malls and squares can have several things on at once, so there the names have to match too, or you’re asked.</li>
      <li>The bar’s own copy (from its owner, act or website) always wins. Between public listings, the one that has given us the most shows wins, and takes over details it was missing.</li>
      <li>You’re asked about two names at a place once. Your answer counts for every other date there.</li>
      <li>When two sites give one show different dates, a day apart, you’re always asked which is right.</li>
      <li>The check runs by itself after every show check (morning and afternoon) and as soon as Muse’s file arrives. A merge can be undone for 30 days, as long as the show isn’t over.</li></ul>
    <div class="chips"><button class="cta" data-dups="shows"${d.busy ? " disabled" : ""}>Check for duplicate shows</button><button class="cta" data-dups="places"${d.busy ? " disabled" : ""}>Check for duplicate bars and acts</button></div>
    <div class="chips" role="group" aria-label="Which list to show"><button data-dupw="shows" class="${isShows ? "on" : ""}" aria-pressed="${isShows}">Shows</button><button data-dupw="places" class="${!isShows ? "on" : ""}" aria-pressed="${!isShows}">Bars and acts</button></div>
    ${d.err ? `<p class="un-bad" role="alert">${esc(d.err)}</p>` : ""}
    ${d.loading && !d.data ? `<p class="muted">Loading…</p>` : ""}
    <h4>Waiting for you (${w.length}${w.length===80 ? "+" : ""})</h4>
    ${!w.length ? `<p class="muted">Nothing waiting. Press a button above to check again.</p>` : w.map(c=>`<div class="card dup-card">
      <p><b>${c.next ? "Same show, two dates" : DUP_KIND[c.kind]}</b> · ${esc(c.reason || "")} <span class="muted">· ${esc(c.pair || "")}</span></p>
      <div class="dup-pair">${c.next ? dupDayHtml(c, c.a, c.b) + dupDayHtml(c, c.b, c.a) : dupSideHtml(c, c.a, "First") + dupSideHtml(c, c.b, "Second")}</div>
      <div class="chips"><button data-dupd="not_dup" data-id="${c.id}"${d.busy ? " disabled" : ""}>${c.next ? "It’s on both days" : c.kind==="show" ? "Not a duplicate" : c.kind==="overlap" ? "Both shows are on" : "Looks fine"}</button></div>
      ${c.next ? `<p class="muted">Two sites give different dates for what looks like one show. Open a source or ask the place, then press the right day. The other day comes off and stays off, and you can undo that for 30 days.</p>` : c.kind==="act_clash" ? `<p class="muted">Open each show to fix or cancel the wrong one. Press “Looks fine” if the act really does both (for example a short set at each). If both places are really one venue listed twice, press “Same place” on the one to keep: the venues are merged, their shows move together and copies are merged.</p>` : c.kind==="overlap" || c.kind==="show" ? `<p class="muted">If this is one show listed twice, keep the better one and the other is folded into it. Your answer counts for every date with these two names.</p>` : ""}</div>`).join("")}
    <details class="adm-fold"><summary>Merged lately and marked “not a duplicate” (${rec.length})</summary>
      ${!rec.length ? `<p class="muted">Nothing yet.</p>` : `<ul>${rec.map(dupDoneHtml).join("")}</ul>`}</details>
    <details class="adm-fold"><summary>Where duplicates come from (${st.length})</summary>
      <p class="muted">Each row is a pair of sources two copies came from. After five decisions on a pair, the checker adjusts: when a pair is nearly always two different shows, you’re asked before those are merged.</p>
      ${!st.length ? `<p class="muted">Nothing yet.</p>` : `<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Sources</th><th scope="col">Merged by you</th><th scope="col">Merged automatically</th><th scope="col">Not duplicates</th><th scope="col">Waiting</th><th scope="col">Checker</th></tr></thead>
        <tbody>${st.map(x=>`<tr><th scope="row">${x.next ? "Two dates" : DUP_KIND[x.kind]}: ${esc(x.pair || "")}</th><td>${x.merged}</td><td>${x.auto}</td><td>${x.not_dup}</td><td>${x.waiting}</td><td>${weightTxt(x.weight, x.next)}</td></tr>`).join("")}</tbody></table></div>`}</details>
  </div>`;
}
async function dupRefresh(places){
  if(places){
    const {data:ids} = await allRows(()=>sb.from("venues").select("id").order("id"));
    if(ids){ const keep = new Set(ids.map(x=>x.id)); for(const k of Object.keys(bars)) if(!keep.has(k)){ delete bars[k]; const bi = BAR_KEYS.indexOf(k); if(bi >= 0) BAR_KEYS.splice(bi, 1); } }
    await reloadActs();
  }
  await reloadEvents();
}
const DUP_ERR = Object.assign({cannot_undo:"This merge can’t be undone any more.", show_over:"That show is over, so there’s nothing to put back.", cannot_merge:"Shows at two different places can’t be merged. Open the wrong one to fix it.", already_decided:"Someone already decided this one.", no_such_show:"One of the shows no longer exists."}, MG_ERR);
app.addEventListener("click", async e=>{
  if(!isAdm()) return;
  const d = s.dup;
  const tw = e.target.closest("[data-dupw]"); if(tw){ d.what = tw.dataset.dupw; d.data = null; d.confirm = null; render(true); loadDups(); return; }
  const sc = e.target.closest("[data-dups]");
  if(sc && !d.busy){
    d.busy = true; d.what = sc.dataset.dups; render(true);
    const {data, error} = await sb.rpc("admin_dup_scan", {p_what:d.what});
    d.busy = false;
    if(error){ toolNote("The check didn’t finish", "Please try again in a moment."); render(true); return; }
    toolNote("Check finished", `${nTxt(+data.merged, "copy was", "copies were")} merged. Found this time: ${nTxt(+data.flagged, "possible copy", "possible copies")}${data.overlaps!=null ? `, ${nTxt(+data.overlaps, "pair of shows at once", "pairs of shows at once")}, ${nTxt(+data.clashes, "act in two places", "acts in two places")}` : ""}${data.next_day!=null ? `, ${nTxt(+data.next_day, "show with two dates", "shows with two dates")}` : ""}. ${+data.waiting} waiting for you in total.`);
    if(+data.merged) await dupRefresh(d.what==="places");
    loadDups(); render(true); return;
  }
  const un = e.target.closest("[data-dupundo]");
  if(un){
    const r = d.data && (d.data.recent || []).find(x=>x.id===+un.dataset.dupundo);
    if(d.busy || !r || !confirm(r.next ? `Put “${r.dropped}” back? The app remembers that it’s on both days, and anyone who was moved gets their own day back.` : `Is “${r.dropped}” a show of its own? It goes back into What’s on, and the app remembers that these are two different shows.`)) return;
    d.busy = true; render(true);
    const {data, error} = await sb.rpc("admin_dup_undo", {p_id:r.id});
    d.busy = false;
    if(error){ const k = Object.keys(DUP_ERR).find(x=>(error.message || "").includes(x)); toolNote("That didn’t work", k ? DUP_ERR[k] : "Please try again in a moment."); }
    else { toolNote(r.next ? "On both days" : "Two shows again", `“${esc(data.title || r.dropped)}” is ${r.next ? "back" : "its own show again"}${data.venue ? ` at ${esc(data.venue)}` : ""}${data.date ? `, ${admDay(data.date)}` : ""}.`); await dupRefresh(false); }
    loadDups(); render(true); return;
  }
  const b = e.target.closest("[data-dupd]"); if(!b) return;
  const act = b.dataset.dupd;
  if(act==="cancel"){ d.confirm = null; render(true); return; }
  if(act==="pick"){ d.confirm = {id:+b.dataset.id, keep:b.dataset.keep}; render(true); return; }
  if(d.busy) return;
  d.busy = true; render(true);
  const {data, error} = await sb.rpc("admin_dup_decide", {p_id:+b.dataset.id, p_action:act==="merge" || act==="merge_venues" ? act : "not_dup", p_keep:act==="merge" || act==="merge_venues" ? b.dataset.keep : null});
  d.busy = false; d.confirm = null;
  if(error){ const k = Object.keys(DUP_ERR).find(x=>(error.message || "").includes(x)); toolNote("That didn’t work", k ? DUP_ERR[k] : "Please try again in a moment."); loadDups(); render(true); return; }
  const was = d.data && (d.data.waiting || []).find(x=>x.id===+b.dataset.id);
  if(d.data) d.data.waiting = (d.data.waiting || []).filter(x=>x.id!==+b.dataset.id);
  if(act==="merge"){
    await dupRefresh(d.what==="places");
    if(was && was.next) toolNote("Date corrected", +data.told ? `The other day is off, and ${nTxt(+data.told, "person who had saved it has", "people who had saved it have")} been told.` : "The other day is off. Nobody had saved it.");
    const more = +((data && data.scan) || {}).merged || 0; if(more) toolNote("Merged", `${nTxt(more, "more copy", "more copies")} on other dates merged too.`);
  }
  if(act==="merge_venues"){ await dupRefresh(true); const sc = (data && data.scan) || {}; toolNote("Venues merged", `${data && data.dropped ? esc(data.dropped) + " is now part of " + esc(data.venue || "the other venue") + "." : "The two venues are now one."} Its shows moved with it, and the show check ran again: ${nTxt(+sc.merged || 0, "copy", "copies")} merged.`); }
  loadDups(); render(true);
});

// ---- Remove from the map (owner, 19 Dec 2026) ----
// Never deletes: the profile is hidden (venues.hidden / acts.hidden) and listed in Admin → Removed, where it can be put back.
s.rmv = {note:"", busy:false};
s.rml = {data:null, loading:false, show:"open"};
const rmvIsRemoved = (kind, id) => kind==="venue" ? !!(bars[id] && bars[id].removed) : !!(acts.find(a=>a.id===id) || {}).removed;
function rmvLocal(kind, id, removed){
  if(kind==="venue"){ if(!bars[id]) return; bars[id].removed = removed; const i = BAR_KEYS.indexOf(id); if(removed && i >= 0) BAR_KEYS.splice(i, 1); if(!removed && i < 0) BAR_KEYS.push(id); }
  else { const a = acts.find(x=>x.id===id); if(a) a.removed = removed; }
}
function pgmSet(kind, page, other, keepThis, typed){
  s.mg = {kind, page, other, keepThis, otherTyped:typed, keep: keepThis ? page : other, drop: keepThis ? other : page, prev:null, busy:false};
}
// Bottom of every bar and act page (admins only): merge it with a duplicate, using the same checks as Admin → Merge duplicates.
function admMergeCard(kind, id){
  if(!isAdm() || rmvIsRemoved(kind, id)) return "";
  const g = s.mg, mine = g.kind===kind && g.page===id, what = kind==="venue" ? "place" : "act";
  const other = mine ? g.other || "" : "", keepThis = !mine || g.keepThis!==false;
  const name = x => kind==="venue" ? (bars[x] || {}).name : (acts.find(a=>a.id===x) || {}).name, p = mine && g.prev;
  return `<details class="card"${mine && (other || g.otherTyped) ? " open" : ""}><summary data-pgm-sum>🛠 Admin: merge with another ${what}</summary>
    <p class="muted">If this ${what} is listed twice, merge the two. Shows, followers, reviews, check-ins, points and achievements move to the one you keep, missing details are copied across, and the spare is removed.</p>
    <label for="pgm-other"><b>The other ${what}</b></label><input id="pgm-other" data-pgm-other="${esc(id)}" data-kind="${kind}" data-ta="${kind}" role="combobox" aria-autocomplete="list" autocomplete="off" placeholder="Start typing a name" value="${esc(mgLabel(kind, other))}">
    ${mine && g.otherTyped && !other ? `<p class="un-bad" role="alert">Pick a name from the suggestions as you type, so we know exactly which ${what} you mean.</p>` : ""}
    <fieldset style="border:0;padding:0;margin:8px 0"><legend><b>Which one stays?</b></legend>
      <label class="row" style="gap:8px"><input type="radio" name="pgm-keep" data-pgm-keep="this" data-id="${esc(id)}" data-kind="${kind}"${keepThis ? " checked" : ""}> This one (${name(id) || id})</label>
      <label class="row" style="gap:8px"><input type="radio" name="pgm-keep" data-pgm-keep="other" data-id="${esc(id)}" data-kind="${kind}"${!keepThis ? " checked" : ""}> The other one</label></fieldset>
    ${!p ? `<p><button class="cta" data-mg="check"${!other || g.busy ? " disabled" : ""}>Check what would move</button></p>` :
      `<div role="status"><p><b>${name(g.drop) || g.drop}</b> will be folded into <b>${name(g.keep) || g.keep}</b>: ${nTxt(+p.events, "show", "shows")}, ${nTxt(+p.followers, "follower", "followers")}, ${nTxt(+p.reviews, "review", "reviews")}${kind==="venue" ? ", " + nTxt(+p.visits, "check-in", "check-ins") : ""} and ${(+p.points).toLocaleString("en-GB")} business points move across.</p>
       ${p.keep_claimed && p.drop_claimed ? `<p class="un-bad">Both are claimed. They can only be merged if the same person runs both.</p>` : ""}
       <div class="chips"><button class="cta" data-mg="go"${g.busy ? " disabled" : ""}>${g.busy ? "Merging…" : "Yes, merge them"}</button><button data-mg="cancel">Cancel</button></div></div>`}</details>`;
}
function admRemoveCard(kind, id){
  if(!isAdm()) return "";
  const what = kind==="venue" ? "place" : "act", R = s.rmv;
  if(rmvIsRemoved(kind, id)) return `<div class="card" role="status" style="border-color:var(--accent)"><p><b>🗑 Removed from the map.</b> Only admins and its owner can see this page. It’s kept in Admin → Removed.</p>
    <div class="chips"><button class="cta" data-rmv="restore" data-kind="${kind}" data-id="${esc(id)}"${R.busy ? " disabled" : ""}>Put it back</button></div></div>`;
  // open state kept in s.rmv.open, so a background redraw doesn't fold it shut while you're typing
  return `<details class="card"${R.open===kind + ":" + id ? " open" : ""} data-rmv-box="${kind}:${esc(id)}"><summary>🛡 Admin: remove this ${what} from the map</summary>
    <p class="muted">Nothing is deleted. It comes off the map, lists and search for everyone except its owner and admins, and is kept in Admin → Removed so you can check it or put it back later.${kind==="venue" ? " Its shows stay listed." : ""}</p>
    <label for="rmv-note"><b>Why?</b> (optional, only admins see this)</label><input id="rmv-note" data-rmv-note maxlength="300" value="${esc(R.note)}" placeholder="e.g. Closed for good, or not a real bar">
    <div class="chips" style="margin-top:8px"><button class="cta" data-rmv="remove" data-kind="${kind}" data-id="${esc(id)}"${R.busy ? " disabled" : ""}>${R.busy ? "Removing…" : "Remove it from the map"}</button></div></details>`;
}
async function loadRemoved(){
  const L = s.rml; if(L.loading || !sb) return; L.loading = true;
  const {data, error} = await sb.rpc("admin_removed_list"); L.loading = false;
  L.data = error ? {err:true} : (data || []); if(s.adm && s.adm.sub==="removed") render(true);
}
function adminRemovedHtml(){
  const L = s.rml; if(!L.data){ loadRemoved(); return `<p class="muted" role="status">Loading…</p>`; }
  if(L.data.err) return `<div class="card"><p class="un-bad" role="alert">The list couldn’t be loaded.</p><button data-rml="reload">Try again</button></div>`;
  const open = L.data.filter(r=>!r.restored_at), back = L.data.filter(r=>r.restored_at), list = L.show==="back" ? back : open;
  const why = r => r.reason==="auto_no_hours" ? "Removed automatically: no opening hours" : r.reason==="auto_no_shows" ? "Removed automatically: never had a show" : "Removed by " + (r.by ? esc(r.by) : "an admin");
  const page = r => r.kind==="venue" ? (bars[r.target] ? `<button data-bar="${esc(r.target)}">Open its page</button>` : "") : (acts.some(a=>a.id===r.target) ? `<button data-act="${esc(r.target)}">Open its page</button>` : "");
  return `<div class="card"><h3>🗑 Removed bars, places and acts</h3>
    <p class="muted">Nothing here is deleted. These are off the map, lists and search, kept so you can check them against new finds later or put them back.</p>
    <div class="chips" role="group" aria-label="Which list"><button data-rml="open" class="${L.show!=="back" ? "on" : ""}" aria-pressed="${L.show!=="back"}">Removed (${open.length})</button><button data-rml="back" class="${L.show==="back" ? "on" : ""}" aria-pressed="${L.show==="back"}">Put back (${back.length})</button></div>
    ${!list.length ? `<p class="muted">Nothing here.</p>` : `<ul class="mem-res">${list.map(r=>`<li><b>${esc(r.name || r.target)}</b> <span class="muted">${r.kind==="venue" ? "🍻 place" : "🎤 act"}${r.district ? " · " + esc(r.district) : ""}</span><br>
      <span class="muted">${why(r)} · ${admDay(String(r.at).slice(0, 10))}${r.restored_at ? " · put back " + admDay(String(r.restored_at).slice(0, 10)) : ""}${r.gone ? " · merged or no longer in the database" : ""}</span>
      ${r.note ? `<br>“${esc(r.note)}”` : ""}
      <div class="chips">${page(r)}${!r.restored_at && !r.gone ? `<button data-rmv="restore" data-kind="${r.kind}" data-id="${esc(r.target)}">Put it back</button>` : ""}</div></li>`).join("")}</ul>`}</div>`;
}
app.addEventListener("input", e=>{ if(e.target.closest("[data-rmv-note]")) s.rmv.note = e.target.value; });
app.addEventListener("toggle", e=>{ const d = e.target; if(d.matches && d.matches("[data-rmv-box]")) s.rmv.open = d.open ? unesc(d.dataset.rmvBox) : null; }, true);
app.addEventListener("click", async e=>{
  const l = e.target.closest("[data-rml]"); if(l && isAdm()){ const v = l.dataset.rml; if(v==="reload"){ s.rml.data = null; } else s.rml.show = v; render(true); return; }
  const b = e.target.closest("[data-rmv]"); if(!b || !isAdm() || s.rmv.busy) return;
  const kind = b.dataset.kind, id = b.dataset.id, removing = b.dataset.rmv==="remove";
  s.rmv.busy = true; render(true);
  const {error} = removing ? await sb.rpc("admin_remove_profile", {p_kind:kind, p_target:id, p_note:s.rmv.note.trim() || null})
    : await sb.rpc("admin_restore_profile", {p_kind:kind, p_target:id});
  s.rmv.busy = false;
  if(error){ toolNote("That didn’t work", "Please try again in a moment."); render(true); return; }
  rmvLocal(kind, id, removing); s.rmv.note = ""; s.rml.data = null;
  if(s.bz.sel && s.bz.sel.id===id && s.bz.sel.kind===kind) bzOpen(kind, id);
  toolNote(removing ? "Removed from the map" : "Put back", removing ? "It’s kept in Admin → Removed. Nothing was deleted." : "It’s on the map, lists and search again.");
  render(true);
});

/* ===== Admin → Muse: changes from Muse's files that wait for a person (migration 199, tools/muse_auto.py) =====
   Each held change shows what it would do and why it was held. "Do it" re-runs it with the admin's say-so;
   "Don't" records the decision (with an optional note), which goes back to Muse in muse/app/decisions.json.
   A whole file over the safety limit is shown at the top: let it all in, or turn it all down. */
s.mz = {busy:null, note:{}};
async function loadMuse(){
  if(!sb) return;
  const {data, error} = await sb.rpc("admin_muse_queue");
  s.adm.muse = error ? {holds:[], runs:[], recent:[], err:true} : data;
  if(s.tab==="admin" && s.adm.sub==="muse") render(true); else waitBadges();
}
const MUSE_KIND = {venue_set:"Change a place", venue_merge:"Merge two places", venue_close:"Close a place for a while", venue_remove:"Take a place off the map",
  venue_feed:"Add a calendar feed", event_change:"Update a show", event_cancel:"Cancel a show", showing_add:"Add a match showing", showing_cancel:"Remove a match showing",
  fixture_status:"Change a match", deal_end:"End a deal", note:"Have a look"};
function adminMuseHtml(){
  const M = s.adm.muse;
  if(!M) return `<div class="card"><p>Loading…</p></div>`;
  if(M.err) return `<div class="card"><p>Muse’s list couldn’t be loaded. <button class="lnk" data-adm-tab="muse">Try again</button></p></div>`;
  const runs = M.runs.map(r=>`<div class="card"><h3>📦 Whole file waiting: ${esc(r.run_id)}</h3>
    <p>${esc(r.why || "")}</p><p class="muted">${r.adds} additions and ${r.items} changes. Nothing in it has gone in yet.</p>
    <p class="row"><button class="cta" data-mzrun="${esc(r.run_id)}" data-ok="1"${s.mz.busy ? " disabled" : ""}>Let it all in</button>
    <button data-mzrun="${esc(r.run_id)}" data-ok="0"${s.mz.busy ? " disabled" : ""}>Turn it all down</button></p></div>`).join("");
  const holds = M.holds.map(h=>{ const it = h.item || {}, st = it.set || {};
    const what = h.kind==="venue_merge" ? `Fold <b>${esc(h.drop_name || it.drop)}</b> into <b>${esc(h.place || it.keep)}</b>`
      : h.show ? `${esc(h.show)}` : h.place ? `<b>${esc(h.place)}</b>` : esc(h.target || "");
    const src = it.source_url || (st && st.source_url);
    const pin = st.lat != null ? ` <a href="https://www.google.com/maps?q=${+st.lat},${+st.lng}" target="_blank" rel="noopener">See the new pin</a>` : "";
    const busy = s.mz.busy===h.id;
    return `<div class="card"><p class="muted">${esc(MUSE_KIND[h.kind] || h.kind)} · from ${esc(h.run_id)}</p>
      <p>${what}</p><p>${esc(h.label)}${pin}</p>
      <p class="muted">Held because: ${esc(h.reason)}${src ? ` · <a href="${esc(src)}" target="_blank" rel="noopener">Source</a>` : ""}</p>
      <label class="sr-only" for="mzn-${h.id}">Note for Muse (optional)</label>
      <input id="mzn-${h.id}" data-mznote="${h.id}" placeholder="Note for Muse (optional)" maxlength="300" value="${esc(s.mz.note[h.id] || "")}">
      <p class="row"><button class="cta" data-mz="${h.id}" data-ok="1"${busy ? " disabled" : ""}>${busy ? "Working…" : "Do it"}</button>
      <button data-mz="${h.id}" data-ok="0"${busy ? " disabled" : ""}>Don’t</button></p></div>`; }).join("");
  const recent = M.recent.length ? `<details class="card"><summary>Muse’s last files</summary><ul>${M.recent.map(r=>`<li>${esc(r.run_id)}: ${r.status==="applied" ? "imported" : r.status==="held" ? "waiting for you" : "turned down"}${r.held ? ` (${r.held} held for you)` : ""}</li>`).join("")}</ul></details>` : "";
  return (runs || holds ? runs + holds : `<div class="card"><p>Nothing from Muse is waiting for you 🎉</p></div>`) + recent;
}
app.addEventListener("input", e=>{ const n = e.target.closest("[data-mznote]"); if(n) s.mz.note[n.dataset.mznote] = n.value; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mz], [data-mzrun]"); if(!b || !sb) return;
  const ok = b.dataset.ok==="1";
  if(b.dataset.mzrun){
    if(!confirm(ok ? "Let everything in this file in?" : "Turn down everything in this file?")) return;
    s.mz.busy = "run"; render(true);
    const {error} = await sb.rpc("admin_muse_run_decide", {p_run:b.dataset.mzrun, p_ok:ok});
    s.mz.busy = null; s.adm.msg = {text: error ? "That didn’t work: " + esc(error.message) : ok ? "Done: the file has gone in. Anything still unsure is listed below." : "Turned down. Nothing from that file went in."};
  } else {
    const id = +b.dataset.mz; s.mz.busy = id; render(true);
    const {data, error} = await sb.rpc("admin_muse_decide", {p_id:id, p_ok:ok, p_note:s.mz.note[id] || null});
    s.mz.busy = null; delete s.mz.note[id];
    const out = data && data.outcome || "";
    s.adm.msg = {text: error ? "That didn’t work: " + esc(error.message) : !ok ? "Noted. Muse will see you said no." : /^done/.test(out) ? "Done." : /^skip/.test(out) ? "Nothing to do: " + esc(out.slice(6)) : "That didn’t work: " + esc(out)};
  }
  await loadMuse(); loadWaitCounts();
});
