let MAXI = 0; // last day the heat map can show; set once shows load
const idxDate = i => isoOf(new Date(2026,10,29+i));
const idxOf = d => Math.round((new Date(d+"T12:00:00") - new Date("2026-11-29T12:00:00"))/86400000);
/* ===== Map: real vector data (Overture Maps) drawn on a canvas ===== */
const SHORT = {}; // short map labels, filled from venue names as they load
const BPOS = {}; // pin positions [lng, lat], from the database
const COSP = Math.cos(35*Math.PI/180);
const wX = lng => (lng-32)*1e5*COSP, wY = lat => -(lat-34)*1e5;
const toLng = X => 32 + X/COSP/1e5, toLat = Y => 34 - Y/1e5;
const PLACES = [["Nicosia",33.3823,35.1856],["Limassol",33.0226,34.6823],["Larnaca",33.6232,34.9229],["Paphos",32.4297,34.7754],["Polis",32.4259,35.0366],["Kyrenia",33.3190,35.3364],["Famagusta",33.9500,35.1250],["Ayia Napa",34.0120,34.9880]];
const AREAS = [["Kato Paphos",32.4090,34.7560],["Old Town",32.4205,34.7790],["Tombs of the Kings",32.4110,34.7700],["Chlorakas",32.3990,34.8020]];
const MAPD = {state:"idle", ocean:null, island:{}, paphos:{}, bpts:null, bstart:null, bbox:null, bn:0};
const ROADSTYLE = {f:["#38334C",1.5,.6,.5], v:["#3A364E",4,.8,.25], U:["#48435F",7,1,.1], R:["#4B4666",7,1,.08], p:["#4B4666",5,1,.2], "3":["#5E5880",9,1.2,.03], S:["#756F9B",11,1.3,.004], P:["#A28D6A",14,1.5,0], T:["#B8975A",16,1.7,0], M:["#D1A24C",18,2,0]};
const ROADORDER = ["f","v","U","R","p","3","S","P","T","M"];
function pathOf(lines){ const p = new Path2D(); for(const a of lines){ let x=0, y=0; for(let i=0;i<a.length;i+=2){ x += a[i]; y += a[i+1]; if(i) p.lineTo(x*COSP,-y); else p.moveTo(x*COSP,-y); } } return p; }
async function loadMap(){
  if(MAPD.state!=="idle") return;
  MAPD.state = "loading";
  try{
    const get = async n => { const r = await fetch("data/"+n); if(!r.ok) throw new Error(n); return r.json(); };
    // The coastline and main roads come first so the map shows quickly on slow phones; Paphos streets and buildings follow.
    const later = Promise.all(["roads_paphos.json","bld_paphos.json"].map(get));
    later.catch(()=>{});
    const [oc, ri] = await Promise.all(["ocean.json","roads_island.json"].map(get));
    const op = new Path2D(); let ex0=1e9, ey0=1e9, ex1=-1e9, ey1=-1e9;
    for(const r of oc){ let x=0, y=0; for(let i=0;i<r.length;i+=2){ x += r[i]; y += r[i+1]; if(i) op.lineTo(x*COSP,-y); else op.moveTo(x*COSP,-y); ex0 = Math.min(ex0,x*COSP); ex1 = Math.max(ex1,x*COSP); ey0 = Math.min(ey0,-y); ey1 = Math.max(ey1,-y); } op.closePath(); }
    MAPD.ocean = op; MAPD.ext = [ex0,ey0,ex1,ey1];
    const ig = {}, pg = {}, im = {m:"M", T:"T", p:"P", s:"S"};
    ri.forEach(([c,a])=>{ (ig[im[c]] = ig[im[c]] || []).push(a); });
    for(const c in ig) MAPD.island[c] = pathOf(ig[c]);
    MAPD.state = "ready"; drawMap();
    const [rp, bp] = await later;
    rp.forEach(([c,a])=>{ (pg[c] = pg[c] || []).push(a); });
    for(const c in pg) MAPD.paphos[c] = pathOf(pg[c]);
    let total = 0; bp.forEach(b=>{ total += b.length; });
    const pts = new Float32Array(total), st = new Uint32Array(bp.length+1), bb = new Float32Array(bp.length*4);
    let o = 0;
    bp.forEach((b,k)=>{
      st[k] = o; let x=0, y=0, x0=1e9, y0=1e9, x1=-1e9, y1=-1e9;
      for(let i=0;i<b.length;i+=2){ x += b[i]; y += b[i+1]; const X = x*COSP, Y = -y; pts[o++] = X; pts[o++] = Y; if(X<x0) x0=X; if(X>x1) x1=X; if(Y<y0) y0=Y; if(Y>y1) y1=Y; }
      bb[k*4] = x0; bb[k*4+1] = y0; bb[k*4+2] = x1; bb[k*4+3] = y1;
    });
    st[bp.length] = o; MAPD.bpts = pts; MAPD.bstart = st; MAPD.bbox = bb; MAPD.bn = bp.length;
    MAPD.state = "ready";
  }catch(err){ if(MAPD.state!=="ready") MAPD.state = "error"; }
  drawMap();
  const m = document.getElementById("mapstatus"); if(m) m.textContent = mapStatusText();
}
const mapStatusText = () => MAPD.state==="ready" ? "Real streets and buildings are loaded. Zoom in to see them." : MAPD.state==="error" ? "The map files couldn’t be loaded, so only the pins are shown." : "Loading streets and buildings…";
// ----- hours -----
const HM = (o,c) => [o*60, c*60];
const HRS = {}; // opening hours per weekday (index 0 is Sunday), from the database
const CLOSED = {}; // closed periods per bar or taxi firm (088), loaded from the database
const isoPrev = iso => { const d = new Date(iso+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()-1); return d.toISOString().slice(0,10); };
const closedOn = (k, iso) => (CLOSED[k] || []).some(c=>iso>=c.from && iso<=c.to);
function openState(k, iso, min){
  const w = HRS[k]; if(!w) return closedOn(k, iso) ? "closed" : "unknown";
  const d = new Date(iso+"T12:00:00").getDay(), a = w[d], p = w[(d+6)%7];
  if(a && min>=a[0] && min<a[1] && !closedOn(k, iso)) return "open";
  if(p && p[1]>1440 && min+1440<p[1] && !closedOn(k, isoPrev(iso))) return "open";
  return "closed";
}
const STATE_TXT = {open:"Open", closed:"Closed", unknown:"Opening hours not published"};
/* ===== Bars, acts and shows: all loaded from the Supabase database ===== */
const DISTS = ["Paphos","Limassol","Larnaca","Nicosia","Ayia Napa"];
const TIERN = {S:"Own website scanned", 1:"Headline venue, unverified", 2:"Active venue, unverified", 3:"Listing only. Facebook and Instagram pages aren’t read until Meta approves access"};
// Pictures are only shown from this project's public "pics" folder
const PIC_BASE = "https://wisabofypanacfgxlcmf.supabase.co/storage/v1/object/public/pics/";
// Pictures are either uploads in our storage, or a logo we imported from the bar's own website,
// kept in the app itself (logos/<id>.webp). An owner's upload replaces the logo in the database.
const picOk = u => typeof u==="string" && ((u.startsWith(PIC_BASE) && !/[()'"\s\\]/.test(u)) || /^logos\/[a-z0-9-]+\.webp$/.test(u));
// ----- profile links (website and social media) -----
const LINK_RE = /^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/[^\s<>"']*)?$/;
const cleanLinks = l => (Array.isArray(l) ? l : []).map(u=>typeof u==="string" ? u.trim().replace(/^http:\/\//i, "https://") : "").filter(u=>LINK_RE.test(u) && u.length<=300);
// What people type: add https:// when it's missing
const normLink = u => { u = u.trim(); if(!u) return ""; if(/^http:\/\//i.test(u)) u = "https://" + u.slice(7); else if(!/^https:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, ""); return u; };
const LINK_SITES = [[/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "Facebook"], [/(^|\.)instagram\.com$/, "Instagram"], [/(^|\.)tiktok\.com$/, "TikTok"], [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)(x\.com|twitter\.com)$/, "X (Twitter)"], [/(^|\.)spotify\.com$/, "Spotify"], [/(^|\.)soundcloud\.com$/, "SoundCloud"], [/(^|\.)(wa\.me|whatsapp\.com)$/, "WhatsApp"],
  [/(^|\.)linktr\.ee$/, "Linktree"], [/(^|\.)bandcamp\.com$/, "Bandcamp"], [/^music\.apple\.com$/, "Apple Music"], [/(^|\.)tripadvisor\.[a-z.]+$/, "Tripadvisor"],
  [/(^|\.)threads\.(net|com)$/, "Threads"], [/(^|\.)mixcloud\.com$/, "Mixcloud"], [/^(maps\.app\.goo\.gl|maps\.google\.[a-z.]+)$/, "Google Maps"], [/(^|\.)(t\.me|telegram\.me)$/, "Telegram"]];
// A link's label: the site's name for well-known sites, otherwise just the main address (e.g. themeetingbar.com)
const linkLabel = u => { let h = ""; try{ h = new URL(u).hostname.toLowerCase(); }catch(err){ return "Website"; } const m = LINK_SITES.find(x=>x[0].test(h)); return m ? m[1] : h.replace(/^www\./, ""); };
const linksCard = list => list && list.length ? `<div class="card"><h3>Links</h3><div class="chips links">${list.map(u=>`<a href="${esc(u)}" data-tap="link" target="_blank" rel="noopener nofollow ugc">${esc(linkLabel(u))}<span class="sr-only"> (opens in a new tab)</span></a>`).join("")}</div></div>` : "";
const VENUE_COLS = "id,kind,name,area,district,lat,lng,phone,website,bio,tier,source,level,hours,hours_lines,hours_note,booking_url,pic_url,banner_url,links,seed,claimed_by,tags,test_only";
// Text from the database is escaped once here, so the screens can show it as it is.
// A claimed venue's bio is the owner's own words and shows under "About"; otherwise it describes the listing.
function venueEntry(v){
  const lines = (v.hours_lines || []).filter(Boolean), claimed = !!v.claimed_by, bio = esc(v.bio || "");
  return {test:!!v.test_only, evOnly:v.kind==="event_venue", tags:v.tags || [], name:esc(v.name), area:esc(v.area || (v.district ? v.district + " district" : "Cyprus")), dist:v.district, seed:!!v.seed, tier:v.tier, phone:esc(v.phone || ""), site:v.website || "", claimedBy:v.claimed_by,
    level: (lines.length && /hours not published/i.test(v.level || "")) ? "Opening hours published" : (v.level || (lines.length ? "Opening hours published" : "Opening hours not published")), // older labels said "not published" before hours were found
    source: esc(v.source || "Public listing"),
    hours: lines.length ? lines.map(esc) : null, hoursNote: esc(v.hours_note || ""), book: /^https:\/\//.test(v.booking_url || "") ? esc(v.booking_url) : "",
    bio: claimed ? bio : "", phoneShown: claimed && !!v.phone, pic: picOk(v.pic_url) ? v.pic_url : "", banner: picOk(v.banner_url) ? v.banner_url : "", links: cleanLinks(v.links).length ? cleanLinks(v.links) : cleanLinks([v.website]),
    about: claimed ? "" : bio || (v.seed ? "Bar in " + v.district + ". Added from public listings and not yet confirmed by the venue. " + (TIERN[v.tier] ? TIERN[v.tier] + ". " : "") + "No entertainment schedule has been published in a form we can read yet." : "")};
}
// Turn a venues row into the app's bar entry (used at start-up and when someone adds a business)
function addVenueRow(v){
  const k = v.id;
  if(v.lat==null || v.lng==null || bars[k]) return false;
  bars[k] = Object.assign(venueEntry(v), {week:[], upcoming:[]});
  BAR_KEYS.push(k); BPOS[k] = [v.lng, v.lat]; SHORT[k] = shortName(v.name);
  if(v.hours) HRS[k] = v.hours;
  if(bars[k].pic) PICS[bars[k].name] = bars[k].pic;
  return true;
}
// Re-reads one venue after its owner changes it
async function refreshVenue(k){
  const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", k).maybeSingle(); if(!v || !bars[k]) return;
  delete PICS[bars[k].name]; Object.assign(bars[k], venueEntry(v)); SHORT[k] = shortName(v.name);
  if(v.hours) HRS[k] = v.hours; else delete HRS[k];
  if(bars[k].pic) PICS[bars[k].name] = bars[k].pic;
}
let DATA = "loading"; // loading, ready or error
const ACT_CLAIMED = {};
// Map labels: drop trailing descriptions such as "Live Music & Sports Bar" so pins stay readable
const shortName = n => { const m = n.match(/^(.{3,}?)\s+(Live Music|Sports Bar|Irish Bar|Bar &|Bar and|Lounge)(?=\s|$)/), x = m ? m[1] : n; return x.length>22 ? x.slice(0,21)+"…" : x; }; // drawn on the map canvas, so not escaped
const ACT_COLS = "id,name,descr,bio,slot,home_venue,pic_url,banner_url,links,claimed_by,tags,test_only";
function actEntry(a){
  if(a.claimed_by) ACT_CLAIMED[a.id] = a.claimed_by; else delete ACT_CLAIMED[a.id];
  const x = {id:a.id, test:!!a.test_only, tags:a.tags || [], name:esc(a.name), act:esc(a.descr || ""), bio:esc(a.bio || ""), slot:esc(a.slot || ""), bar:a.home_venue, pic:picOk(a.pic_url) ? a.pic_url : "", banner:picOk(a.banner_url) ? a.banner_url : "", links:cleanLinks(a.links)};
  if(x.pic) PICS[x.name] = x.pic;
  return x;
}
async function refreshAct(id){
  const {data:a} = await sb.from("acts").select(ACT_COLS).eq("id", id).maybeSingle(); const i = acts.findIndex(x=>x.id===id); if(!a || i<0) return;
  delete PICS[acts[i].name]; acts[i] = actEntry(a);
}
/* ===== Taxis (Transport tab): firms with their own website and phone number, at a taxi place on OpenStreetMap ===== */
const TAXI_COLS = "id,name,area,district,lat,lng,phone,website,bio,hours,hours_lines,hours_note,level,links,pic_url,banner_url,source,claimed_by";
const taxis = {}, TAXI_KEYS = [];
function taxiEntry(t){
  const lines = (t.hours_lines || []).filter(Boolean);
  return {name:esc(t.name), area:esc(t.area || (t.district ? t.district + " district" : "Cyprus")), dist:t.district, phone:esc(t.phone || ""), tel:(t.phone || "").replace(/[^+0-9]/g, ""), site:t.website || "",
    bio:esc(t.bio || ""), hours: lines.length ? lines.map(esc) : null, hoursNote:esc(t.hours_note || ""), level:esc(t.level || (lines.length ? "Opening hours published" : "Opening hours not published")),
    source:esc(t.source || "Public listing"), links:cleanLinks(t.links).length ? cleanLinks(t.links) : cleanLinks([t.website]), pic:picOk(t.pic_url) ? t.pic_url : "", banner:picOk(t.banner_url) ? t.banner_url : "", claimedBy:t.claimed_by};
}
function addTaxiRow(t){
  const k = t.id; if(t.lat==null || t.lng==null || taxis[k]) return;
  taxis[k] = taxiEntry(t); TAXI_KEYS.push(k); BPOS[k] = [t.lng, t.lat]; SHORT[k] = shortName(t.name);
  if(t.hours) HRS[k] = t.hours;
  if(taxis[k].pic) PICS[taxis[k].name] = taxis[k].pic;
}
async function refreshTaxi(k){
  const {data:t} = await sb.from("taxis").select(TAXI_COLS).eq("id", k).maybeSingle(); if(!t || !taxis[k]) return;
  delete PICS[taxis[k].name]; Object.assign(taxis[k], taxiEntry(t)); SHORT[k] = shortName(t.name);
  if(t.hours) HRS[k] = t.hours; else delete HRS[k];
  if(taxis[k].pic) PICS[taxis[k].name] = taxis[k].pic;
}
// Taxis in the chosen district (a drawn area keeps all of them, so you can still find a ride home)
const tvis = () => s.dist==="All" || s.dist==="Custom" ? TAXI_KEYS : TAXI_KEYS.filter(k=>taxis[k].dist===s.dist);
const nowIso = () => isoOf(new Date());
const nowMin = () => { const n = new Date(); return n.getHours()*60 + n.getMinutes(); };
const mTxt = m => m<1000 ? Math.round(m/10)*10 + " m" : (m/1000).toFixed(1) + " km";
const walkTxt = m => m<=1500 ? `about ${Math.max(1, Math.round(m/80))} min walk` : "too far to walk";
const TSTATE = {open:"Open", closed:"Closed", unknown:"Hours not published, phone to check"};
const ltHtml = st => st==="unknown" ? `<span class="lt q" aria-hidden="true">?</span>` : `<span class="lt ${st}" aria-hidden="true"></span>`;
function nearTaxi(k){
  const b = BPOS[k]; if(!b) return null; let best = null, bd = Infinity;
  TAXI_KEYS.forEach(t=>{ const d = distM(b[1], b[0], BPOS[t][1], BPOS[t][0]); if(d<bd){ bd = d; best = t; } });
  return best ? {k:best, m:bd} : null;
}
const taxiRow = (k, m, st, tail) => { const x = taxis[k]; return `<div class="card" style="flex-direction:row;align-items:center;gap:12px">${ltHtml(st)}<button class="lnk" data-taxi="${k}" style="flex:1;min-width:0;text-align:left"><b>${x.name}</b><br><span class="muted" style="font-weight:400">${mTxt(m)} away, ${walkTxt(m)} · ${TSTATE[st]}${tail || ""}${recN(k) ? `<br>👍 ${recTxt(k)}` : ""}</span></button>${x.tel ? `<a class="callbtn" href="tel:${x.tel}" data-tap="call" data-tapfor="taxi:${k}" aria-label="Call ${x.name}">Call</a>` : ""}</div>`; };
/* ===== Taxi recommendations: bar owners vouch for taxi firms; there are no public taxi ratings ===== */
var TREC = {}, BREC = {}; // taxi -> bars recommending it; bar -> taxis it recommends
async function loadTaxiRecs(){
  const {data, error} = await sb.rpc("taxi_recommendations");
  if(error){ console.error("taxi recommendations failed", error); return; }
  TREC = {}; BREC = {};
  (data || []).forEach(r=>{ if(!taxis[r.taxi_id] || !bars[r.venue_id]) return; (TREC[r.taxi_id] = TREC[r.taxi_id] || []).push(r.venue_id); (BREC[r.venue_id] = BREC[r.venue_id] || []).push(r.taxi_id); });
  if(DATA==="ready") render(true);
}
const recN = k => (TREC[k] || []).length;
const recTxt = k => { const n = recN(k); return n ? `Recommended by ${n} ${n===1 ? "bar" : "bars"}` : ""; };
const recBtn = (v, k) => { const on = (BREC[v] || []).includes(k); return `<button data-trec="${v}" data-taxi-id="${k}" class="${on ? "on" : ""}" aria-pressed="${on}">${on ? "✓ Recommended" : "Recommend"}</button>`; };
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-trec]"); if(!b) return;
  const v = b.dataset.trec, k = b.dataset.taxiId, on = !(BREC[v] || []).includes(k);
  b.disabled = true;
  const {error} = await sb.rpc("set_taxi_rec", {p_venue:v, p_taxi:k, p_on:on});
  if(error){
    const m = /own_taxi/.test(error.message) ? "You can’t recommend a taxi firm you run." : /too_many/.test(error.message) ? "A bar can recommend up to 30 taxi firms." : /not_owner/.test(error.message) ? "Only the bar’s verified owner can recommend taxis." : "Something went wrong saving that. Please try again.";
    toolNote("Couldn’t update", m); render(true); return;
  }
  if(on){ (TREC[k] = TREC[k] || []).push(v); (BREC[v] = BREC[v] || []).push(k); }
  else { TREC[k] = (TREC[k] || []).filter(x=>x!==v); BREC[v] = (BREC[v] || []).filter(x=>x!==k); }
  render(true);
});
// Taxis are shown open or closed at the heat map's chosen date and time, or right now on the plain map
const taxiWhen = () => s.mapMode==="heat" ? [idxDate(s.hidx), s.htime*30] : [nowIso(), nowMin()];
function taxiListHtml(){
  const [d, t] = taxiWhen(), ks = tvis().slice().sort((a,b)=>kmTo(a)-kmTo(b));
  if(!ks.length) return `<p class="muted">No verified taxis in this district yet. Try “All districts”.</p>`;
  const nOpen = ks.filter(k=>openState(k,d,t)==="open").length;
  return `<p class="muted">Nearest first, measured from the blue “You” marker. ${nOpen} of ${ks.length} open ${s.mapMode==="heat" ? `at ${hhmm(s.htime)} on ${fmtLong(d)}` : "right now"}.</p>` + ks.map(k=>taxiRow(k, kmTo(k)*1000, openState(k,d,t))).join("");
}
// A bar's own taxi recommendations, nearest first
function recTaxisCard(k){
  const rec = (BREC[k] || []).filter(x=>taxis[x] && BPOS[x]).map(x=>[x, BPOS[k] ? distM(BPOS[k][1],BPOS[k][0],BPOS[x][1],BPOS[x][0]) : 0]).sort((a,b)=>a[1]-b[1]);
  const own = s.owner[k]==="verified";
  return `<div class="card"><h3>Recommended taxis</h3>${rec.length ? `<p class="muted">Taxi firms ${esc(bars[k].name)} trusts to get you home.</p>` + rec.map(([x,m])=>(st=>taxiRow(x, m, st, st==="unknown" ? "" : " now"))(openState(x, nowIso(), nowMin()))).join("") : `<p class="muted">${esc(bars[k].name)} hasn’t recommended any taxis yet.${own ? " You can recommend taxi firms in your owner tools, under “Taxis”." : ""}</p>`}</div>`;
}
const nearTaxiCard = k => { const n = nearTaxi(k); if(!n) return ""; return `<div class="card"><h3>Nearest taxi</h3>${(st=>taxiRow(n.k, n.m, st, st==="unknown" ? "" : " now"))(openState(n.k, nowIso(), nowMin()))}<p class="muted">Plan your way home before you go. Never drink and drive.</p></div>`; };
function openTaxi(k){ s.stack.push({tab:s.tab,view:s.view,id:s.id}); s.view = "taxi"; s.id = k; render(false); }
// Who posted a show, shown after its time
const SRC_LABEL = {admin:"posted by Cyprus Nights", owner:"posted by the owner", act:"posted by the act", act_confirmed:"posted by the act, confirmed by the owner", bar_confirmed:"posted by the bar, confirmed by the act"};
const EV_COLS = "id,venue_id,act_ids,title,event_date,time_text,source,series_id,descr,pic_url,update_msg,update_at";
function setEvents(rows){
  events.length = 0;
  rows.forEach(e=>{
    if(!bars[e.venue_id]) return;
    const ids = (e.act_ids || []).filter(id=>acts.some(a=>a.id===id)), lab = SRC_LABEL[e.source];
    events.push({id:e.id, _k:e.id, oid:e.series_id || undefined, date:e.event_date, bar:e.venue_id, act: ids.length>1 ? ids : ids[0], title:esc(e.title), traw:e.time_text || "",
      time:esc(e.time_text || "Time not published") + (lab ? " · " + lab : ""), owner:!!lab, src:e.source || "", desc:esc(e.descr || ""), pic:picOk(e.pic_url) ? e.pic_url : "", upd:esc(e.update_msg || ""), updAt:e.update_at || ""});
  });
  const last = events.reduce((m,e)=>e.date>m ? e.date : m, TODAY);
  MAXI = Math.max(0, idxOf(last));
}
// Re-reads the public schedule after a change
async function reloadEvents(){
  const {data, error} = await sb.from("events").select(EV_COLS).order("event_date");
  if(!error && data) setEvents(data);
}
async function loadData(){
  if(!sb){ DATA = "error"; s.note = "venuesErr"; render(true); return; }
  try{
    const [vr, ar, er, tr] = await Promise.all([
      sb.from("venues").select(VENUE_COLS).order("seed").order("name"),
      sb.from("acts").select(ACT_COLS).order("name"),
      sb.from("events").select(EV_COLS).order("event_date"),
      sb.from("taxis").select(TAXI_COLS).order("name")
    ]);
    for(const r of [vr, ar, er]) if(r.error) throw r.error;
    vr.data.forEach(addVenueRow);
    ar.data.forEach(a=>{ acts.push(actEntry(a)); });
    setEvents(er.data);
    if(tr.error) console.error("taxis failed", tr.error); else tr.data.forEach(addTaxiRow); // the rest of the app still works without taxis
    loadFollowerCounts(); // numbers only; not needed for the rest of the page
    loadTaxiRecs();
    loadGoingCounts();
    loadDeals();
    loadBom();
    loadBizFlair();
    loadHighlights();
    loadClosures();
    loadFounders(); loadAppFlags();
    DATA = "ready"; s.hidx = Math.min(MAXI, Math.max(0, idxOf(TODAY))); // the heat map opens on today
    s.mv = null; // frame the map again now the bars are known (all districts by default)
  }catch(err){ console.error("loading data failed", err); DATA = "error"; s.note = "venuesErr"; }
  render(true);
  openDeepLink();
}
// Links such as ?bar=<id> (used by notifications) open that bar's page
function openDeepLink(){
  const q = new URLSearchParams(location.search), b = q.get("bar");
  const sh = q.get("show"), ev = sh && events.find(e=>e._k===sh);
  const a = q.get("act"), tx = q.get("taxi"), src = q.get("src");
  s.vsrc = src==="qr" ? "qr" : src==="push" ? "push" : "link";
  if(b && bars[b]){ s.stack = []; s.tab = "map"; s.view = "bar"; s.id = b; s.ptab = "schedule"; render(false);
    if(q.get("ci")==="1"){ s.ciHi = b; setTimeout(()=>{ s.ciHi = null; }, 8000);
      setTimeout(()=>{ const c = document.getElementById("cicard"); if(!c) return; c.scrollIntoView({block:"center"}); const btn = c.querySelector("button:not([disabled])"); if(btn) btn.focus({preventScroll:true}); }, 700); } }
  else if(sh){ s.stack = []; s.tab = "map"; s.view = "show"; s.id = ev ? ev._k : sh; s.sd = {as:"", text:"", desc:null, err:""}; render(false); if(ev) loadComments(ev.id); } // a show that's gone says so
  else if(a && acts.some(x=>x.id===a)){ s.stack = []; s.tab = "map"; s.view = "act"; s.id = a; s.atab = "schedule"; render(false); }
  else if(tx && taxis[tx]){ s.stack = []; s.tab = "map"; s.view = "taxi"; s.id = tx; render(false); }
  else if(q.get("plan") || q.get("myplan")){ s.stack = []; s.tab = "map"; s.view = "splan"; s.id = (q.get("plan") || q.get("myplan")) + "|" + (q.get("k") || ""); s.sp = null; render(false); }
  if(q.has("leaders")){ s.stack = []; s.tab = "map"; openLeaders(); }
  if(q.get("member")){ s.stack = []; s.tab = "map"; openMember(q.get("member")); }
  if(q.has("passport")){ if(s.acct) openPassport(); else s.wantPassport = true; }
  if(q.get("admin")==="reports"){ if(isAdm()) openAdminReports(); else s.wantReports = true; }
  if(!s.view) s.vsrc = null;
  if(["bar","show","act","taxi","plan","myplan","food","admin","src","passport","leaders","member"].some(x=>q.has(x))) history.replaceState(null, "", location.pathname);
}
// ----- state -----
const nowD = new Date();
Object.assign(s, {ot:{}, ed:null, notes:[], cx:null, owner:{}, aown:{}, town:{}, reqs:[], of:{kind:"weekly", day:"2", date:"", start:"", end:"", title:"", perf:"", perfSel:"", err:""}, af:{dist:"Paphos", bar:"", newbar:"", kind:"weekly", day:"2", date:"", start:"", end:"", title:"", err:""}, dist:"All", limit:40, tab:"map", mapMode:"heat", layers:{bars:true, taxis:false}, hmode:"bars", hidx:Math.max(0, idxOf(TODAY)), htime:nowD.getHours()*2 + (nowD.getMinutes()>=30?1:0), user:{lng:32.4126, lat:34.7570}, msort:"near", drawing:false, area:null, ci:{}, pc:{}, ptab:"schedule", rf:null, mv:null});
const inPoly = (X,Y,poly) => { let c = false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const a = poly[i], b = poly[j]; if((a[1]>Y)!==(b[1]>Y) && X < (b[0]-a[0])*(Y-a[1])/(b[1]-a[1]) + a[0]) c = !c; } return c; };
const inArea = k => s.dist!=="Custom" || !s.area || inPoly(wX(BPOS[k][0]), wY(BPOS[k][1]), s.area);
function kmTo(k){ const R = 6371, rad = Math.PI/180, a = s.user, b = BPOS[k], dl = (b[1]-a.lat)*rad, dg = (b[0]-a.lng)*rad; const h = Math.sin(dl/2)**2 + Math.cos(a.lat*rad)*Math.cos(b[1]*rad)*Math.sin(dg/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }
const kmTxt = k => { const d = kmTo(k); return d<1 ? Math.round(d*10)*100 + " m" : d.toFixed(1) + " km"; };
function ranks(){
  const list = vis().filter(inArea).map(k=>({k, g:agg(vRev(k))})).filter(x=>x.g).sort((a,b)=>b.g.avg-a.g.avg), pos = {};
  list.forEach((x,i)=>{ pos[x.k] = i+1; });
  return {pos, n:list.length};
}
// ----- thumbnails (placeholders for owner-uploaded pictures) -----
const initials = n => n.replace(/[^A-Za-z0-9 ]/g,"").split(" ").filter(w=>w && !/^(the|and|at|as)$/i.test(w)).slice(0,2).map(w=>w[0].toUpperCase()).join("");
const PICS = {};
// A profile's banner behind a link card (added to the card's own style), and at the top of the profile page
const bgCss = u => u ? `;background:linear-gradient(rgba(11,10,16,.55),rgba(11,10,16,.88)),url(${u}) center/cover` : "";
const bgCls = u => u ? " pbg" : "";
const bannerTop = (u, name) => u ? `<div class="banner pbanner" style="background:url(${u}) center/cover" role="img" aria-label="Banner picture for ${esc(unesc(name))}"></div>` : "";
const thumbStyle = (n,px) => PICS[n] ? `width:${px}px;height:${px}px;background:url(${PICS[n]}) center/cover` :  `width:${px}px;height:${px}px;background:hsl(${hashOf(n)%360} 35% 24%);font-size:${Math.round(px/3)}px`;
const thumbSpan = (n,px=56) => `<span class="thumb" aria-hidden="true" style="${thumbStyle(n,px)}">${PICS[n] ? "" : initials(n)}</span>`;
const thumbBtn = (n,px=88) => `<button class="thumb" data-note="media" aria-label="Photos from the verified owner. Not available yet." style="${thumbStyle(n,px)}">${PICS[n] ? "" : initials(n)}</button>`;
Object.assign(NOTES, {
  claimAct: ["Claiming an act profile", "Your claim is saved and waiting for verification. Verification isn’t ready yet. Once it is, performers will be verified before they can send shows to bars."],
  claimSent: ["Request sent", "Thanks! We’ve got your request and will check it’s you using the ways you chose. Once we’re sure, we’ll give you a verification code. Enter it here (Claim, then I have a verification code) to unlock the owner tools."],
  claimBar: ["Claiming a business", "Your claim is saved and waiting for verification. Verification isn’t ready yet. Once it is, we’ll send a one-time code to the phone number or email on your venue’s own website, and only then unlock the owner tools."],
  checkin: ["You’re checked in", "We’ve confirmed you’re here. In 30 minutes, come back to this page and tap “Confirm”, or tap “Remind me” to get a notification when it’s time. If you’re still there, your visit is verified and you can review it. Your location was only used for this check and hasn’t been stored."],
  visitLeft: ["You don’t seem to be here any more", "Your device says you’re not at this venue right now, so we can’t verify your visit. If you’re still inside, try again near the entrance or with Wi-Fi switched on. Your location hasn’t been stored."],
  visitMany: ["Too many check-ins", "You’ve checked in a lot today. Please try again tomorrow."],
  locPoor: ["Location not precise enough", "Your phone’s location is too rough to check you in (more than 250 metres out). Try stepping outside, or turn on precise location for this site, then try again."],
  visitBlocked: ["Check-ins are paused", "Check-ins are paused on your account after a check of some unusual check-ins. If you think that’s a mistake, please use Report a problem at the bottom of the page."],
  visitSoon: ["Not yet", "“Confirm” opens 30 minutes after you check in."],
  visitErr: ["Something went wrong", "We couldn’t save that. Please check your connection and try again."],
  visitLate: ["This check-in has run out", "“Confirm” has to be tapped within 6 hours of checking in. Check in again next time you’re here."],
  locFar: ["You don’t seem to be here", "Your device says you’re not at this venue right now, so you can’t check in. If you’re inside, try again near the entrance or with Wi-Fi switched on. Your location hasn’t been stored."],
  fbvErr: ["That didn’t work", "We couldn’t open Facebook just now. Please try again."],
  linkOff: ["Connecting accounts isn’t switched on yet", "This needs one more setup step on our side. Please try again later."],
  linkErr: ["That didn’t work", "We couldn’t connect or remove that account just now. Please try again."],
  locFail: ["We couldn’t find you just now", "Your phone didn’t give us a fresh location in time. Step outside or near a window if you can, check location is switched on, and try again."],
  locDenied: ["We couldn’t get your location", "Check in needs your device’s location to confirm you’re here. Please allow location for this site in your browser settings and try again. Your location is only used for this check and isn’t stored."],
  locNone: ["Check in isn’t available here yet", "We don’t have this venue’s exact position yet, so we can’t confirm you’re here."],
  signinOff: ["That sign-in option isn’t switched on yet", "Sign-in needs one more setup step before it works. Please try again later."],
  ownCodeOk: ["You’re verified 🎉", "The owner tools are open for you now, just below. Welcome to Cyprus Nights."],
  claimErr: ["Your claim wasn’t saved", "Something went wrong while saving your claim. Please check your connection and try again."],
  venuesErr: ["Bars and shows didn’t load", "We couldn’t reach the database, so bars, acts and shows can’t be shown right now. Please check your connection and reload the page."],
  signinErr: ["Sign-in didn’t work", "Something went wrong while connecting to Google. Please check your internet connection and try again."],
  locMapDenied: ["We couldn’t get your location", "Please allow location for this site in your browser settings and try again. You can also drag the blue marker to where you’ll be. Your location only moves the marker on this page and isn’t stored or sent anywhere."],
  locMapFail: ["We couldn’t get your location", "Your device didn’t give a position in time. Please try again, or drag the blue marker to where you’ll be."],
  locMapNone: ["Location isn’t available", "This browser can’t share your location. You can drag the blue marker to where you’ll be instead."],
  betaNeed: ["Invite code needed", "Cyprus Nights is in a closed beta. Enter your invite code to start checking in."],
  locOutside: ["You’re outside Cyprus right now", "“Use my location” only works when you’re in Cyprus. From outside Cyprus you can still use the map: drag the blue “You” marker to where you’ll be, and distances, the nearest bars and taxis all work from there."],
  media: ["Photos aren’t available yet", "The media service isn’t implemented yet. In the real app, this picture will come from the verified owner, and tapping it will open more of their pictures."],
  cloud: ["Cloud storage not yet implemented", "Cloud storage system not yet implemented. Photo and video uploads will work once it is."],
  revEdited: ["Review updated", "Your changes are saved, and the rating has been updated. The review now shows “(edited)”."],
  reviewed: ["Review added", "Thanks! Your review is saved. It’s at the top of the reviews, and the rating has been updated. You’ve also earned points for your Night Out Passport: 5 for a stay you confirmed by hand, and up to 20 for a long stay the app checked automatically."]
});
// ----- map drawing -----
// Ticketed-event venues (not bars) only appear with their events: never in the bar lists, open-now lights or night plans
const isBar = k => bars[k] && !bars[k].evOnly;
const vis = () => s.dist==="All" ? BAR_KEYS : s.dist==="Custom" ? (s.area ? BAR_KEYS.filter(k=>BPOS[k] && inPoly(wX(BPOS[k][0]), wY(BPOS[k][1]), s.area)) : []) : BAR_KEYS.filter(k=>bars[k].dist===s.dist);
const evCount = k => events.reduce((n,e)=>n+(e.bar===k ? 1 : 0), 0);
const moreBtn = n => n>s.limit ? `<button data-more>Show more (${n-s.limit} left)</button>` : "";
// Start drawing a custom area on the map. From a list, come back to that list once the area is drawn.
function startDraw(fromList){ s.custom = fromList; s.backTab = fromList ? s.tab : null; s.drawing = true; s.lasso = null; s.tab = "map"; s.mapMode = "heat"; s.hmode = "bars"; s.layers.bars = true; s.view = null; render(!fromList); }
app.addEventListener("click", e=>{ if(e.target.closest("[data-redraw]")) startDraw(true); });
const distChips = small => `<div class="chips${small ? " mini" : ""}" role="group" aria-label="District">${["All"].concat(DISTS,["Custom"]).map(d=>`<button data-dist="${d}" class="${s.dist===d?"on":""}" aria-pressed="${s.dist===d}">${d==="All"?(small ? "All" : "All districts"):d==="Custom"?(small ? "Draw an area" : "Custom area"):d}</button>`).join("")}</div>`;
const fitBars = (W,H) => {
  const ks = vis().filter(k=>BPOS[k]);
  if(s.dist!=="Paphos" && ks.length>3){
    const xs = ks.map(k=>wX(BPOS[k][0])).sort((a,b)=>a-b), ys = ks.map(k=>wY(BPOS[k][1])).sort((a,b)=>a-b), q = (a,f)=>a[Math.floor((a.length-1)*f)];
    const lo = s.dist=="All" ? 0 : .12, hi = 1 - lo; // all districts: fit every bar so no district is cut off
    const x0 = q(xs,lo)-400, x1 = q(xs,hi)+400, y0 = q(ys,lo)-400, y1 = q(ys,hi)+400;
    return {cx:(x0+x1)/2, cy:(y0+y1)/2, sc:Math.max(scMin(W)*1.3, Math.min(W/(x1-x0), H/(y1-y0)))};
  }
  return fitCore(W,H);
};
const fitCore = (W,H) => {
  // The main Paphos bars (not the bulk-imported listings); before anything loads, centre on Paphos town
  const pts = BAR_KEYS.filter(k=>bars[k].dist==="Paphos" && !bars[k].seed).map(k=>BPOS[k]), ps = pts.length ? pts : [[32.4297,34.7754]];
  const xs = ps.map(p=>wX(p[0])), ys = ps.map(p=>wY(p[1])), x0 = Math.min(...xs)-250, x1 = Math.max(...xs)+250, y0 = Math.min(...ys)-250, y1 = Math.max(...ys)+250;
  return {cx:(x0+x1)/2, cy:(y0+y1)/2, sc:Math.min(W/(x1-x0), H/(y1-y0))};
};
const SCMAX = 3;
const scMin = W => W/2.6e5;
// The map can't be dragged or zoomed out beyond a box around Cyprus
const MAPBOX = [wX(32.22), wY(35.72), wX(34.65), wY(34.52)];
function clampView(v, W, H){
  const hw = W/2/v.sc, hh = H/2/v.sc, [x0, y0, x1, y1] = MAPBOX;
  v.cx = x1-x0 <= 2*hw ? (x0+x1)/2 : Math.min(x1-hw, Math.max(x0+hw, v.cx));
  v.cy = y1-y0 <= 2*hh ? (y0+y1)/2 : Math.min(y1-hh, Math.max(y0+hh, v.cy));
}
function drawMap(){
  const cv = document.getElementById("mapcv"); if(!cv || !s.mv) return;
  clampView(s.mv, cv._w, cv._h);
  const ctx = cv.getContext("2d"), dpr = cv._dpr, W = cv._w, H = cv._h, v = s.mv, sc = v.sc, tx = W/2 - v.cx*sc, ty = H/2 - v.cy*sc;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle = MAPD.ocean ? "#12283A" : "#1B1924"; ctx.fillRect(0,0,W,H);
  const x0 = -tx/sc, x1 = (W-tx)/sc, y0 = -ty/sc, y1 = (H-ty)/sc;
  ctx.save();
  ctx.setTransform(dpr*sc,0,0,dpr*sc,dpr*tx,dpr*ty);
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  if(MAPD.ocean){ const e = MAPD.ext; ctx.fillStyle = "#1B1924"; ctx.fillRect(e[0],e[1],e[2]-e[0],e[3]-e[1]); ctx.fillStyle = "#12283A"; ctx.fill(MAPD.ocean,"evenodd"); ctx.strokeStyle = "#12283A"; ctx.lineWidth = 1.5/sc; ctx.stroke(MAPD.ocean); }
  if(MAPD.state==="ready"){
    ROADORDER.forEach(c=>{
      const st = ROADSTYLE[c], isl = MAPD.island[c], pap = MAPD.paphos[c];
      if(sc<st[3]) return;
      ctx.strokeStyle = st[0]; ctx.lineWidth = Math.max(st[2], st[1]/1.1*sc)/sc;
      if(pap && sc>=0.01) ctx.stroke(pap);
      if(isl && (!pap || sc<0.01)) ctx.stroke(isl);
    });
    if(sc>=0.15){
      const bp = new Path2D(), b = MAPD.bbox, st = MAPD.bstart, pts = MAPD.bpts;
      for(let k=0;k<MAPD.bn;k++){
        if(b[k*4+2]<x0 || b[k*4]>x1 || b[k*4+3]<y0 || b[k*4+1]>y1) continue;
        for(let i=st[k];i<st[k+1];i+=2){ if(i===st[k]) bp.moveTo(pts[i],pts[i+1]); else bp.lineTo(pts[i],pts[i+1]); }
        bp.closePath();
      }
      ctx.fillStyle = "#2D2940"; ctx.fill(bp); ctx.strokeStyle = "#433D5C"; ctx.lineWidth = 0.8/sc; ctx.stroke(bp);
    }
  }
  if(s.area && s.dist==="Custom" && !s.drawing){ ctx.beginPath(); s.area.forEach((p,i)=>i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1])); ctx.closePath(); ctx.fillStyle = "rgba(242,165,65,.13)"; ctx.fill(); ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2/sc; ctx.setLineDash([8/sc,6/sc]); ctx.stroke(); ctx.setLineDash([]); }
  if(s.lasso && s.lasso.length>1){ ctx.beginPath(); s.lasso.forEach((p,i)=>i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1])); ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2.5/sc; ctx.stroke(); }
  ctx.restore();
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if(sc<0.03){ ctx.font = "500 12px Inter,system-ui,sans-serif"; ctx.fillStyle = "#9A93AE"; PLACES.forEach(p=>{ const X = wX(p[1])*sc+tx, Y = wY(p[2])*sc+ty; if(X>0&&X<W&&Y>0&&Y<H){ ctx.fillText(p[0],X,Y); } }); }
  else if(sc<0.5){ ctx.font = "italic 500 11px Inter,system-ui,sans-serif"; ctx.fillStyle = "#8A839E"; AREAS.forEach(p=>{ const X = wX(p[1])*sc+tx, Y = wY(p[2])*sc+ty; if(X>0&&X<W&&Y>0&&Y<H) ctx.fillText(p[0],X,Y+26); }); }
  const heat = s.mapMode==="heat" && !s.pinning, d = idxDate(s.hidx), showBars = s.pinning || s.layers.bars, showTaxis = !s.pinning && s.layers.taxis;
  const P = k => [wX(BPOS[k][0])*sc+tx, wY(BPOS[k][1])*sc+ty];
  if(heat && showBars && s.hmode==="shows"){
    const rg = hRange(), cnt = {}; evIn(rg).forEach(e=>{ cnt[e.bar] = (cnt[e.bar]||0) + 1; });
    const mx = Math.max(1, ...vis().map(k=>cnt[k]||0)), per = Math.max(1, mx/4);
    vis().forEach(k=>{ const c = (cnt[k]||0)/per; if(!c) return; const [X,Y] = P(k), r = 26+14*Math.min(c,4), g = ctx.createRadialGradient(X,Y,0,X,Y,r); g.addColorStop(0,"rgba(255,90,54,.95)"); g.addColorStop(.5,"rgba(242,165,65,.45)"); g.addColorStop(1,"rgba(242,165,65,0)"); ctx.globalAlpha = Math.min(1,.45+.2*c); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X,Y,r,0,7); ctx.fill(); ctx.globalAlpha = 1; });
  }
  ctx.font = "700 12px Inter,system-ui,sans-serif";
  const lights = (heat && s.hmode==="bars") || !heat, pool = showBars ? (lights ? vis().filter(isBar) : vis()) : [];
  const order = lights ? pool.map(k=>[k, openState(k,d,s.htime*30)]).sort((x,y)=>({unknown:0,closed:1,open:2}[x[1]]-{unknown:0,closed:1,open:2}[y[1]])).map(x=>x[0])
    : heat ? pool : pool.slice().sort((x,y)=>(agg(vRev(x)) ? 1 : 0) - (agg(vRev(y)) ? 1 : 0)); // ratings map: unreviewed (green ?) drawn first, so rated pins sit on top
  order.forEach(k=>{
    const [X,Y] = P(k); if(X<-40||X>W+40||Y<-40||Y>H+40) return;
    let label = true; const g = heat ? null : agg(vRev(k));
    if(lights){
      const st = openState(k, d, s.htime*30), r = agg(vRev(k)), txt = r ? r.avg.toFixed(1) : "?";
      if(s.area && !inArea(k)){ ctx.fillStyle = "#4A455C"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X,Y,5,0,7); ctx.fill(); ctx.stroke(); label = sc>=0.4; }
      else if(st==="open"){ const gl = ctx.createRadialGradient(X,Y,0,X,Y,32); gl.addColorStop(0,"rgba(255,233,168,.95)"); gl.addColorStop(.4,"rgba(255,200,80,.45)"); gl.addColorStop(1,"rgba(255,200,80,0)"); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(X,Y,32,0,7); ctx.fill();
        ctx.fillStyle = "#FFE39A"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,r ? 13 : 11,0,7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#14121A"; ctx.font = "800 11px Inter,system-ui,sans-serif"; ctx.fillText(txt,X,Y+1); }
      else if(st==="closed"){ ctx.fillStyle = "#2B2838"; ctx.strokeStyle = "#6D6682"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,r ? 12 : 10,0,7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#A9A2BC"; ctx.font = "700 10px Inter,system-ui,sans-serif"; ctx.fillText(txt,X,Y+1); }
      else { ctx.globalAlpha = .75; ctx.fillStyle = "#8E5BD6"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,11,0,7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#fff"; ctx.font = "700 10px Inter,system-ui,sans-serif"; ctx.fillText(txt,X,Y+1); ctx.globalAlpha = 1; }
      ctx.font = "700 12px Inter,system-ui,sans-serif";
    } else if(heat){
      ctx.fillStyle = "#FFF4E0"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,6,0,7); ctx.fill(); ctx.stroke();
    } else if(s.area && !inArea(k)){
      ctx.fillStyle = "#4A455C"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X,Y,5,0,7); ctx.fill(); ctx.stroke(); label = sc>=0.4;
    } else if(g){ // average rating from verified in-app reviews
      ctx.fillStyle = "#F2A541"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,14,0,7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#14121A"; ctx.font = "700 11px Inter,system-ui,sans-serif"; ctx.fillText(g.avg.toFixed(1),X,Y+1); ctx.font = "700 12px Inter,system-ui,sans-serif";
    } else { // no verified in-app reviews yet
      ctx.fillStyle = "#3FBF7F"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,11,0,7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#0B0A10"; ctx.fillText("?",X,Y+1);
    }
    if(label && sc>=(g ? 0.1 : 0.4)){ ctx.font = "500 11px Inter,system-ui,sans-serif"; ctx.textAlign = "left"; ctx.lineWidth = 3; ctx.strokeStyle = "#0B0A10"; ctx.strokeText(SHORT[k],X+15,Y); ctx.fillStyle = "#F4F1EA"; ctx.fillText(SHORT[k],X+15,Y); ctx.textAlign = "center"; ctx.font = "700 12px Inter,system-ui,sans-serif"; }
  });
  if(showTaxis){ // taxis are squares, so they can't be mistaken for the round bar pins
    const [td, tt] = taxiWhen(), rr = (X,Y,h) => { ctx.beginPath(); ctx.roundRect(X-h,Y-h,2*h,2*h,4); };
    tvis().forEach(k=>{
      const [X,Y] = P(k); if(X<-40||X>W+40||Y<-40||Y>H+40) return;
      const st = openState(k, td, tt); // taxis glow green when open, so they never look like bars
      if(st==="open"){ const g = ctx.createRadialGradient(X,Y,0,X,Y,30); g.addColorStop(0,"rgba(170,255,200,.9)"); g.addColorStop(.4,"rgba(60,220,120,.45)"); g.addColorStop(1,"rgba(60,220,120,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X,Y,30,0,7); ctx.fill(); }
      ctx.lineWidth = 2; ctx.strokeStyle = st==="closed" ? "#3E7A5A" : "#0B0A10"; ctx.fillStyle = st==="open" ? "#3DDC84" : st==="closed" ? "#1F3329" : st==="plain" ? "#F4F1EA" : "#8E5BD6";
      rr(X,Y,10); ctx.fill(); ctx.stroke();
      ctx.font = "800 11px Inter,system-ui,sans-serif"; ctx.fillStyle = st==="open" || st==="plain" ? "#0B0A10" : st==="closed" ? "#7FBF9C" : "#fff"; ctx.fillText(st==="unknown" ? "?" : st==="plain" && recN(k) ? String(recN(k)) : "T", X, Y+1);
      if(sc>=0.1){ ctx.font = "500 11px Inter,system-ui,sans-serif"; ctx.textAlign = "left"; ctx.lineWidth = 3; ctx.strokeStyle = "#0B0A10"; ctx.strokeText(SHORT[k],X+15,Y); ctx.fillStyle = "#BFF5D4"; ctx.fillText(SHORT[k],X+15,Y); ctx.textAlign = "center"; }
    });
    ctx.font = "700 12px Inter,system-ui,sans-serif";
  }
  const U = s.pinning ? [-99,-99] : [wX(s.user.lng)*sc+tx, wY(s.user.lat)*sc+ty];
  ctx.fillStyle = "rgba(76,154,255,.25)"; ctx.beginPath(); ctx.arc(U[0],U[1],20,0,7); ctx.fill();
  ctx.fillStyle = "#4C9AFF"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(U[0],U[1],9,0,7); ctx.fill(); ctx.stroke();
  ctx.font = "700 11px Inter,system-ui,sans-serif"; ctx.lineWidth = 3; ctx.strokeStyle = "#0B0A10"; ctx.strokeText("You",U[0],U[1]-20); ctx.fillStyle = "#cfe3ff"; ctx.fillText("You",U[0],U[1]-20);
  if(s.pinning){ // the pin's point is the exact centre of the map
    const X = W/2, Y = H/2;
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(X, Y, 7, 3, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#F2A541"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X, Y); ctx.bezierCurveTo(X-4, Y-12, X-14, Y-18, X-14, Y-30); ctx.arc(X, Y-30, 14, Math.PI, 0); ctx.bezierCurveTo(X+14, Y-18, X+4, Y-12, X, Y); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#0B0A10"; ctx.beginPath(); ctx.arc(X, Y-30, 5, 0, 7); ctx.fill();
  }
  if(s.drawing){ ctx.font = "500 13px Inter,system-ui,sans-serif"; ctx.fillStyle = "rgba(11,10,16,.8)"; ctx.fillRect(W/2-120,10,240,28); ctx.fillStyle = "#F2A541"; ctx.fillText("Drag on the map to outline an area",W/2,24); }
}
let raf = 0;
const redraw = () => { if(!raf) raf = requestAnimationFrame(()=>{ raf = 0; drawMap(); }); };
function initMap(){
  const cv = document.getElementById("mapcv"); if(!cv) return;
  const r = cv.getBoundingClientRect(), W = Math.round(r.width), H = Math.max(380, Math.round(window.innerHeight*0.6)), dpr = window.devicePixelRatio || 1;
  cv.style.height = H + "px"; cv.width = W*dpr; cv.height = H*dpr; cv._w = W; cv._h = H; cv._dpr = dpr;
  if(!s.mv) s.mv = fitBars(W,H);
  attachMap(cv);
  drawMap();
  loadMap();
}
const screenToWorld = (cv,x,y) => { const r = cv.getBoundingClientRect(), v = s.mv; return [v.cx + (x-r.left-cv._w/2)/v.sc, v.cy + (y-r.top-cv._h/2)/v.sc]; };
const worldToScreen = (cv,X,Y) => { const v = s.mv; return [(X-v.cx)*v.sc + cv._w/2, (Y-v.cy)*v.sc + cv._h/2]; };
function zoomBy(cv, f, px, py){
  const v = s.mv, nsc = Math.min(SCMAX, Math.max(scMin(cv._w), v.sc*f)), q = screenToWorld(cv, cv.getBoundingClientRect().left+px, cv.getBoundingClientRect().top+py);
  v.cx = q[0] - (px-cv._w/2)/nsc; v.cy = q[1] - (py-cv._h/2)/nsc; v.sc = nsc; redraw();
}
function openBar(k){ s.stack.push({tab:s.tab,view:s.view,id:s.id}); s.view = "bar"; s.id = k; s.ptab = "schedule"; render(false); }
function attachMap(cv){
  const ptrs = new Map(); let mode = null, moved = 0, pinch = 0;
  const dist2 = () => { const a = [...ptrs.values()]; return Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y); };
  cv.addEventListener("pointerdown", e=>{
    cv.setPointerCapture(e.pointerId);
    const r = cv.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top;
    ptrs.set(e.pointerId, {x,y,sx:x,sy:y});
    if(ptrs.size===2){ mode = "pinch"; pinch = dist2(); return; }
    moved = 0;
    const u = worldToScreen(cv, wX(s.user.lng), wY(s.user.lat));
    if(s.drawing){ mode = "lasso"; s.lasso = [screenToWorld(cv,e.clientX,e.clientY)]; }
    else if(!s.pinning && Math.hypot(x-u[0], y-u[1])<26){ mode = "user"; }
    else mode = "pan";
  });
  cv.addEventListener("pointermove", e=>{
    const p = ptrs.get(e.pointerId); if(!p) return;
    const r = cv.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top, dx = x-p.x, dy = y-p.y;
    p.x = x; p.y = y; moved += Math.abs(dx)+Math.abs(dy);
    if(mode==="pinch" && ptrs.size===2){ const d = dist2(), a = [...ptrs.values()]; if(pinch) zoomBy(cv, d/pinch, (a[0].x+a[1].x)/2, (a[0].y+a[1].y)/2); pinch = d; }
    else if(mode==="pan"){ s.mv.cx -= dx/s.mv.sc; s.mv.cy -= dy/s.mv.sc; redraw(); }
    else if(mode==="user"){ const w = screenToWorld(cv,e.clientX,e.clientY); s.user = {lng:toLng(w[0]), lat:toLat(w[1])}; redraw(); }
    else if(mode==="lasso"){ s.lasso.push(screenToWorld(cv,e.clientX,e.clientY)); redraw(); }
  });
  const end = e=>{
    const p = ptrs.get(e.pointerId); if(!p) return;
    ptrs.delete(e.pointerId);
    if(mode==="pinch"){ if(ptrs.size<2){ mode = null; pinch = 0; } return; }
    if(mode==="lasso"){ if(s.lasso && s.lasso.length>=8){ s.area = s.lasso; s.drawing = false; s.dist = "Custom"; s.limit = 40; if(s.custom){ s.custom = false; s.tab = s.backTab || "bars"; window.scrollTo(0,0); } } s.lasso = null; mode = null; render(true); return; }
    if(mode==="user"){ mode = null; const l = document.getElementById("maplist"); if(l) l.innerHTML = mapListHtml(); const tl = document.getElementById("txlist"); if(tl) tl.innerHTML = taxiListHtml(); redraw(); return; }
    if(mode==="pan" && moved<8 && !s.pinning){
      let best = null, bd = 26;
      (s.layers.bars ? vis() : []).concat(s.layers.taxis ? tvis() : []).forEach(k=>{ const q = worldToScreen(cv, wX(BPOS[k][0]), wY(BPOS[k][1])), d = Math.hypot(p.x-q[0], p.y-q[1]) + (s.mapMode!=="heat" && bars[k] && !agg(vRev(k)) ? 8 : 0); if(d<bd){ bd = d; best = k; } }); // a rated pin drawn on top wins a tap over an unreviewed one under it
      mode = null; if(best){ if(taxis[best]) openTaxi(best); else openBar(best); return; }
    }
    mode = null;
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  cv.addEventListener("wheel", e=>{ e.preventDefault(); const r = cv.getBoundingClientRect(); zoomBy(cv, e.deltaY<0 ? 1.3 : 1/1.3, e.clientX-r.left, e.clientY-r.top); }, {passive:false});
}
window.addEventListener("resize", ()=>{ const cv = document.getElementById("mapcv"); if(cv){ initMap(); } });
const fmtLong = d => new Date(d+"T12:00:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"long",year:"numeric"});
const evOn = (d,k) => events.filter(e=>e.date===d && (!k || e.bar===k));
// The shows heat map covers a range of days: one day, a week or a month from the chosen date, or the visitor's own dates
// (for example their holiday). It opens on a month, so the first view shows the most going on.
const HRANGE = {day:["Day",1], week:["Week",7], month:["Month",30], custom:["Your dates",0]};
const hRange = () => {
  const r = s.layers.taxis ? "day" : s.hrange || "month"; // with taxis on, the map is about one night at a set time
  if(r==="custom"){ const a = s.hfrom || idxDate(s.hidx), b = s.hto || a; return a<=b ? [a,b] : [b,a]; }
  return [idxDate(s.hidx), idxDate(s.hidx + HRANGE[r][1] - 1)];
};
const evIn = ([a,b],k) => events.filter(e=>e.date>=a && e.date<=b && (!k || e.bar===k));
const fmtShort = d => new Date(d+"T12:00:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
const rangeTitle = ([a,b]) => a===b ? fmtLong(a) : `${fmtShort(a)}${a.slice(0,4)!==b.slice(0,4) ? " " + a.slice(0,4) : ""} to ${fmtShort(b)} ${b.slice(0,4)}`;
const rangeWord = ([a,b]) => a===b ? "on this day" : "in these dates";
function heatSummary(rg){
  const e = evIn(rg).filter(x=>vis().includes(x.bar)), n = new Set(e.map(x=>x.bar)).size;
  if(!e.length) return `No events published ${rangeWord(rg)}.`;
  const byD = {}; evIn(rg).forEach(x=>{ const dd = bars[x.bar] && bars[x.bar].dist; if(dd && (s.dist==="All" || s.dist==="Custom" || dd===s.dist)) byD[dd] = (byD[dd]||0) + 1; });
  const top = Object.entries(byD).sort((x,y)=>y[1]-x[1]).map(([dd,c])=>`${esc(dd)} ${c}`).join(" · ");
  return `${e.length} event${e.length===1?"":"s"} at ${n} venue${n===1?"":"s"}. Bigger and brighter means more events.${s.dist==="All" && top ? ` By district: ${top}.` : ""}`;
}
function heatList(rg){
  const many = rg[0]!==rg[1], ks = vis().filter(k=>evIn(rg,k).length).sort((x,y)=>evIn(rg,y).length - evIn(rg,x).length);
  if(!ks.length) return `<div class="card"><p class="muted">No events published ${rangeWord(rg)}.</p></div>`;
  return ks.slice(0,s.limit).map(k=>{ const es = evIn(rg,k).sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:0), shown = es.slice(0,6);
    return foldCard("hbar:" + k, `${esc(bars[k].name)} <span class="muted" style="font-weight:400">· ${es.length} event${es.length===1?"":"s"}</span>`, ks.length<=3, `<p class="evbar">🍻 Bar: <button class="lnk" data-bar="${k}">${esc(bars[k].name)}</button> <span class="muted">(opens the bar’s page)</span></p>${shown.map(e=>`<p class="${evCls(e).trim()}"${evBg(e)}><b>${many ? fmtShort(e.date)+", " : ""}${e.time}</b> · 🎟 Event: ${showLink(e)}</p>`).join("")}${es.length>shown.length ? `<p class="muted">and ${es.length-shown.length} more on the bar's page.</p>` : ""}<div class="chips"><button data-bar="${k}">Bar profile</button>${[...new Set(es.flatMap(actsOf))].slice(0,4).map(a=>{ const ac = acts.find(x=>x.id===a); return ac ? `<button data-act="${a}">${ac.name}</button>` : ""; }).join("")}</div>`); }).join("") + moreBtn(ks.length);
}
function lightsList(d,t){
  const ord = {open:0, unknown:1, closed:2}, all = vis().filter(isBar).map(k=>[k, openState(k,d,t*30)]).sort((a,b)=>ord[a[1]]-ord[b[1]]), nOpen = all.filter(x=>x[1]==='open').length;
  return `<p class="muted">${nOpen} open of ${all.length} venues at ${hhmm(t)}. The number in each light is the bar’s rating; ? means no reviews yet.</p>` + all.slice(0,s.limit).map(([k,st])=>{ const r = agg(vRev(k)); return `<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px"><span class="lt ${st==="unknown" ? "q" : st}">${r ? r.avg.toFixed(1) : "?"}</span><span><b>${bars[k].name}</b><br><span class="muted">${st==="open" ? "Open at "+hhmm(t) : st==="closed" ? "Closed at "+hhmm(t) : "Opening hours not published"} · ${r ? `rated ${r.avg.toFixed(1)} from ${r.n} review${r.n===1?"":"s"}` : "no reviews yet"}${BPOS[k] ? " · " + kmTxt(k) + " away" : ""}</span></span></button>`; }).join("") + moreBtn(all.length);
}
function updateHeat(){
  const d = idxDate(s.hidx), dl = document.getElementById("hdl"), sm = document.getElementById("hsum"), l = document.getElementById("hlist"), tl = document.getElementById("htl");
  const rgOn = s.hmode!=="bars" && s.layers.bars && !s.layers.taxis;
  if(dl) dl.textContent = rgOn ? rangeTitle(hRange()) : fmtLong(d) + (s.hmode==="bars" || s.layers.taxis ? ", " + hhmm(s.htime) : "");
  const di = document.getElementById("hd"); if(di && di.value!==d) di.value = d;
  const tx = document.getElementById("txlist"); if(tx) tx.innerHTML = taxiListHtml();
  if(sm && s.hmode!=="bars") sm.textContent = heatSummary(hRange());
  if(l && s.mapMode==="heat") l.innerHTML = s.hmode==="bars" ? lightsList(d,s.htime) : heatList(rgOn ? hRange() : [d,d]);
  if(tl) tl.textContent = hhmm(s.htime);
  redraw();
}
// A fresh position, never an old saved one. In the Android app this asks the phone's GPS directly
// (the built-in web viewer can return a location from hours ago); on the website it waits for a new reading.
// A random code for this install, sent with check-ins so the anti-cheat checks can spot one phone used by several accounts.
// It says nothing about the person and isn't used for anything else.
const DEVICE = (()=>{ try{ let d = localStorage.getItem("cn-dev"); if(!d){ d = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem("cn-dev", d); } return d; }catch(err){ return null; } })();
function getFix(ok, fail){
  let done = false, best = null, wid = null, nid = null, t1 = null, t2 = null;
  const BG = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins ? window.Capacitor.Plugins.BackgroundGeolocation : null;
  const end = (p, err) => { if(done) return; done = true; clearTimeout(t1); clearTimeout(t2);
    if(wid!==null) navigator.geolocation.clearWatch(wid);
    if(nid!==null) BG.removeWatcher({id:nid}).catch(()=>{});
    p ? ok(p) : fail(err || {code:3}); };
  const take = p => { if(done) return; if(!best || p.coords.accuracy < best.coords.accuracy) best = p; if(p.coords.accuracy <= 60) end(p); };
  t1 = setTimeout(()=>{ if(best) end(best); }, 8000);
  t2 = setTimeout(()=>end(best, {code:3}), 25000);
  if(BG){
    BG.addWatcher({requestPermissions:true, stale:false}, (loc, err)=>{
      if(err) return end(null, {code: err.code==="NOT_AUTHORIZED" ? 1 : 2});
      take({coords:{latitude:loc.latitude, longitude:loc.longitude, accuracy:loc.accuracy || 999}, mock:loc.simulated===true});
    }).then(id=>{ nid = id; if(done) BG.removeWatcher({id}).catch(()=>{}); }).catch(()=>end(null, {code:2}));
    return;
  }
  if(!navigator.geolocation) return end(null, {code:2});
  wid = navigator.geolocation.watchPosition(p=>{ if(Date.now() - p.timestamp > 30000) return; take(p); }, err=>{ if(err.code===1) end(null, err); }, {enableHighAccuracy:true, maximumAge:0, timeout:25000});
}
// "Use my location": move the blue marker to the device's position and centre the map on it.
// The position only moves the marker on this page; it isn't stored or sent anywhere.
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-locate]"); if(!b) return;
  if(!navigator.geolocation){ s.note = "locMapNone"; render(true); return; }
  b.disabled = true; b.innerHTML = `<span aria-hidden="true">📍</span> Finding you…`;
  getFix(p=>{
    const lat = p.coords.latitude, lng = p.coords.longitude;
    if(lat<34.4 || lat>35.8 || lng<32.1 || lng>34.7){ s.note = "locOutside"; render(true); return; }
    s.user = {lat, lng};
    // Fit the view around you and the three nearest bars on the map
    const cv = document.getElementById("mapcv"), near = (s.layers.bars ? vis() : []).concat(s.layers.taxis ? tvis() : []).filter(k=>BPOS[k]).sort((x,y)=>kmTo(x)-kmTo(y)).slice(0,3);
    const xs = [wX(lng)].concat(near.map(k=>wX(BPOS[k][0]))), ys = [wY(lat)].concat(near.map(k=>wY(BPOS[k][1])));
    const x0 = Math.min(...xs)-300, x1 = Math.max(...xs)+300, y0 = Math.min(...ys)-300, y1 = Math.max(...ys)+300;
    const W = cv ? cv._w : 360, H = cv ? cv._h : 500;
    s.mv = {cx:wX(lng), cy:wY(lat), sc:Math.max(scMin(W), Math.min(1, W/2/Math.max(wX(lng)-x0, x1-wX(lng)), H/2/Math.max(wY(lat)-y0, y1-wY(lat))))};
    render(true);
  }, err=>{ s.note = err.code===1 ? "locMapDenied" : "locMapFail"; render(true); });
});
function mapListHtml(){
  const rk = ranks();
  const keys = vis().slice().sort(s.msort==="rank" ? (a,b)=>(rk.pos[a]||99)-(rk.pos[b]||99) || kmTo(a)-kmTo(b) : (a,b)=>kmTo(a)-kmTo(b));
  return keys.slice(0,s.limit).map(k=>{ const g = agg(vRev(k)); return `<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(bars[k].name)}<span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${kmTxt(k)} away · ${g ? g.avg.toFixed(1)+" ("+g.n+")" : "no reviews"}${s.area && !inArea(k) ? " · outside your area" : ""}</span><br><span class="muted">${nextShow(k)}</span></span></button>`; }).join("") + moreBtn(keys.length);
}
// Map buttons sit on the map itself, like most map apps: zoom top right, "where am I" bottom left, framing bottom right
const mapCtl = () => `<div class="mctl tr"><button class="mbtn" data-zoom="in" aria-label="Zoom in" title="Zoom in">+</button><button class="mbtn" data-zoom="out" aria-label="Zoom out" title="Zoom out">−</button></div>
  <div class="mctl bl"><button class="mbtn txt" data-locate><span aria-hidden="true">📍</span> Use my location</button></div>
  <div class="mctl br"><button class="mbtn" data-zoom="me" aria-label="Centre on you" title="Centre on you"><span aria-hidden="true">◎</span></button><button class="mbtn" data-zoom="cyprus" aria-label="Show all of Cyprus" title="All of Cyprus"><span aria-hidden="true">⤢</span></button></div>`;
const mapCanvas = label => `<canvas id="mapcv" role="img" aria-label="${label}" style="display:block;width:100%;height:60vh;background:#1B1924;border-radius:16px;touch-action:none"></canvas>`;
const TAXI_KEY = when => !when ? `Square markers are taxi firms. Taxis aren’t rated by the public: the number is how many bars recommend the firm, and <b>T</b> means none yet. Switch to the heat map to see which ones are open. Every taxi here has its own website and phone number. Never drink and drive.` : `Square <b>T</b> markers are taxi firms: bright green when open ${when}, dark when closed. Every taxi here has its own website and phone number. Never drink and drive.`;
function mapView(){
  if(s.pinning) return `<h1 style="font-size:24px">Place the pin</h1><p class="muted">Move the map until the pin points at the place’s entrance. Zoom in to see the streets and buildings.</p>${mapCanvas("Map with a pin in the middle. Move the map to place it.")}<div class="chips"><button class="cta" data-pin="use">Use this spot</button><button data-pin="cancel">Cancel</button><button data-zoom="in" aria-label="Zoom in">+</button><button data-zoom="out" aria-label="Zoom out">−</button><button data-locate>Use my location</button></div><p class="muted" id="mapstatus">${mapStatusText()}</p>`;
  const heat = s.mapMode==="heat", hb = s.hmode==="bars", d = idxDate(s.hidx), L = s.layers;
  const seg = ""; // one map: open/closed lights carry each bar's rating (testers, Dec 2026)
  const layers = `<div class="chips" role="group" aria-label="What to show on the map"><span class="sr-only">Show:</span><button data-layer="bars" class="${L.bars?"on":""}" aria-pressed="${L.bars}">${L.bars?"✓ ":""}Bars</button><button data-layer="taxis" class="${L.taxis?"on":""}" aria-pressed="${L.taxis}">${L.taxis?"✓ ":""}Taxis</button></div>`;
  const sub = heat && L.bars ? `<div class="seg"><button data-hmode="shows" class="${hb?"":"on"}" aria-pressed="${!hb}">Events</button><button data-hmode="bars" class="${hb?"on":""}" aria-pressed="${hb}">Open bars</button></div>` : "";
  const timed = hb && L.bars || L.taxis, rgOn = L.bars && !hb && !L.taxis, hr = s.hrange || "month", rg = rgOn ? hRange() : [d,d], stepN = rgOn ? (HRANGE[hr][1] || 1) : 1, stepW = stepN===1 ? "day" : stepN===7 ? "week" : "30 days";
  const rangeSeg = rgOn ? `<div class="seg" role="group" aria-label="How many days to show">${Object.entries(HRANGE).map(([k,[lab]])=>`<button data-hrange="${k}" class="${hr===k?"on":""}" aria-pressed="${hr===k}">${lab}</button>`).join("")}</div>` : "";
  const datePick = rgOn && hr==="custom"
    ? `<p class="muted">Pick the dates you’re here, for example your holiday, to see where the most is going on.</p><div class="chips"><label class="muted" for="hf">From</label><input type="date" id="hf" data-hfrom value="${rg[0]}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"><label class="muted" for="hto">To</label><input type="date" id="hto" data-hto value="${rg[1]}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"></div>`
    : `<label class="muted" for="hd">${rgOn && stepN>1 ? "Starting" : "Date"}</label><div class="chips"><button data-hstep="${-stepN}" aria-label="Previous ${stepW}">‹</button><input type="date" id="hd" data-hdate value="${d}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"><button data-hstep="${stepN}" aria-label="Next ${stepW}">›</button></div>`;
  const when = heat ? `<div class="card"><h3 id="hdl">${rgOn ? rangeTitle(rg) : fmtLong(d) + (timed ? ", "+hhmm(s.htime) : "")}</h3>${L.bars && !hb ? `<p class="muted" id="hsum">${heatSummary(rg)}</p>` : ""}
    ${rangeSeg}${datePick}
    ${timed ? `<label class="muted" for="ht">Time: <b id="htl">${hhmm(s.htime)}</b></label><input type="range" id="ht" data-ht min="0" max="47" step="1" value="${s.htime}" style="width:100%;accent-color:var(--accent)">` : ""}<div class="chips"><button data-hnow>Right now</button></div></div>` : "";
  const area = !L.bars || !hb ? "" : s.drawing ? `<div class="chips"><button data-area="cancel">Cancel drawing</button></div><p class="muted"><b>Drag on the map to outline your area.</b></p>` : s.dist==="Custom" && s.area ? `<div class="chips"><button data-area="redraw">Redraw area</button><button data-area="clear">Clear area</button></div>` : "";
  const key = [L.bars ? (heat ? (hb ? `Round lights are bars: lit when open, dark when closed. The number inside is the bar’s rating; ? means no reviews yet.` : `Glows show bars with events ${L.taxis ? "on this day" : (s.hrange||"month")==="day" ? "on this day" : "in the chosen dates"}. Bigger and brighter means more events.${L.taxis ? " Turn taxis off to see a week, a month or your own dates." : ""}`) : `Round pins are bars, showing their average rating from verified stays. A green <b>?</b> means no verified in-app reviews yet.${s.dist==="Custom" && s.area ? " Only bars inside your drawn area are shown." : ""}`) : "", L.taxis ? TAXI_KEY(heat ? "at the chosen time" : "") : "", !L.bars && !L.taxis ? "Turn on bars or taxis to see them on the map." : ""].filter(Boolean).map(x=>`<p class="muted">${x}</p>`).join("");
  const label = "Map of Cyprus" + (L.bars ? " with the bars marked" : "") + (L.taxis ? (L.bars ? " and" : " with") + " taxi firms marked" : "") + ". The same places are listed below.";
  const sorts = !heat && L.bars ? `<div class="chips"><button data-msort="near" class="${s.msort==="rank"?"":"on"}">Nearest</button><button data-msort="rank" class="${s.msort==="rank"?"on":""}">Best rated</button></div>` : "";
  const barList = !L.bars ? "" : hb ? foldCard("openlist", "List of bars, open ones first", false, `<div id="hlist" style="display:flex;flex-direction:column;gap:12px">${lightsList(d,s.htime)}</div>`) : `<div id="hlist">${heatList(rgOn ? rg : [d,d])}</div>`;
  const taxiList = L.taxis ? foldCard("taxilist", "Taxis nearest to you", true, `<div id="txlist" style="display:flex;flex-direction:column;gap:12px">${taxiListHtml()}</div>`) : "";
  return head() + seg + `<div class="mapctl">${sub}${layers}</div>` + area + key + `<div class="mapwrap">${mapCanvas(label)}${mapCtl()}</div>` + distChips(true) + (s.drawing ? "" : `<div class="chips"><button data-lb="area">🏅 Leaderboards for ${esc(lbAreaName())}</button></div>`) + when
    + `<p class="muted" id="mapstatus">${mapStatusText()}</p><details class="maphelp"><summary>How to use the map</summary><p class="muted">Drag to move, pinch or scroll to zoom, tap a pin to open it. ◎ centres the map on you and ⤢ shows all of Cyprus. Tap “Use my location” to put the blue “You” marker where you are, or drag it to plan where you’ll be. Your location isn’t stored. Positions are approximate, so don’t use this map for navigation.</p></details><p class="muted mapcredit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL) and © Overture Maps Foundation</p>`
    + taxiList + sorts + barList + (L.bars ? openPlansHtml() + addPromptHtml() : "");
}
app.addEventListener("click", e=>{
  const z = e.target.closest("[data-zoom]"), m = e.target.closest("[data-mmode]"), hm = e.target.closest("[data-hmode]"), st = e.target.closest("[data-hstep]"), ar = e.target.closest("[data-area]"), ms = e.target.closest("[data-msort]"), hn = e.target.closest("[data-hnow]"), cv = document.getElementById("mapcv");
  if(z && cv){
    if(z.dataset.zoom==="in") zoomBy(cv,1.6,cv._w/2,cv._h/2);
    else if(z.dataset.zoom==="out") zoomBy(cv,1/1.6,cv._w/2,cv._h/2);
    else if(z.dataset.zoom==="me"){ s.mv = {cx:wX(s.user.lng), cy:wY(s.user.lat), sc:Math.max(s.mv.sc, 0.4)}; redraw(); }
    else { s.mv = {cx:wX(33.35), cy:wY(35.05), sc:scMin(cv._w)*1.3}; redraw(); }
  } else if(m){ s.mapMode = m.dataset.mmode; s.drawing = false; s.custom = false; render(true); }
  else if(e.target.closest("[data-layer]")){ const l = e.target.closest("[data-layer]").dataset.layer; s.layers[l] = !s.layers[l]; if(l==="bars" && !s.layers.bars){ s.drawing = false; s.custom = false; } render(true); }
  else if(hm){ s.hmode = hm.dataset.hmode; render(true); }
  else if(e.target.closest("[data-hrange]")){ const r = e.target.closest("[data-hrange]").dataset.hrange; if(r==="custom" && (s.hrange||"month")!=="custom"){ const [a,b] = hRange(); s.hfrom = a; s.hto = b; } s.hrange = r; s.limit = 40; render(true); }
  else if(st){ s.hidx = Math.min(MAXI, Math.max(0, s.hidx + +st.dataset.hstep)); render(true); }
  else if(hn){ const n = new Date(); s.hidx = Math.min(MAXI, Math.max(0, idxOf(isoOf(n)))); s.htime = n.getHours()*2 + (n.getMinutes()>=30?1:0); render(true); }
  else if(ar){ const a = ar.dataset.area; if(a==="redraw"){ startDraw(false); return; } if(a==="cancel"){ s.drawing = false; s.custom = false; } else if(a==="clear"){ s.area = null; s.drawing = false; s.custom = false; if(s.dist==="Custom") s.dist = "All"; } render(true); }
  else if(ms){ s.msort = ms.dataset.msort; render(true); }
  else if(e.target.closest("[data-dist]")){
    const nd = e.target.closest("[data-dist]").dataset.dist;
    if(nd==="Custom"){ s.limit = 40; if(s.area){ s.dist = "Custom"; s.drawing = false; s.custom = false; render(true); } else startDraw(s.tab!=="map" || !!s.view); return; }
    s.dist = nd; s.limit = 40; s.mv = null; s.drawing = false; s.custom = false; // a drawn area is kept, so "Custom area" brings it back
    if(s.dist==="Paphos") s.user = {lng:32.4126, lat:34.7570};
    else if(s.dist!=="All"){ const ks = vis().filter(k=>BPOS[k]).sort((a,b)=>BPOS[a][0]-BPOS[b][0]), c = ks[Math.floor(ks.length/2)]; if(c) s.user = {lng:BPOS[c][0], lat:BPOS[c][1]}; }
    render(true);
    if(s.view==="leaders"){ s.lb.data = null; render(true); loadLeaders(); }
  }
  else if(e.target.closest("[data-more]")){ s.limit += 40; render(true); }
});
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset) return;
  if("hdate" in t.dataset){ if(!t.value) return; const i = idxOf(t.value); s.hidx = Math.min(MAXI, Math.max(0, i)); render(true); }
  else if("ht" in t.dataset){ s.htime = +t.value; updateHeat(); }
  else if("hfrom" in t.dataset || "hto" in t.dataset){ if(!t.value) return; s["hfrom" in t.dataset ? "hfrom" : "hto"] = t.value; s.limit = 40; updateHeat(); const h = document.getElementById("hdl"); if(h) h.textContent = rangeTitle(hRange()); }
  else if("rtext" in t.dataset && s.rf){ s.rf.text = t.value; }
});
/* ===== Venue list, thumbnails, tabs ===== */
function head(){ return `<div class="logo-space" aria-hidden="true"></div><div><h1 class="sr-only">Cyprus Nights</h1>${annHtml()}${inviteBannerHtml()}${pushAskHtml()}${vnotesHtml()}${DATA==="loading" ? `<p class="muted" role="status">Loading bars and shows…</p>` : ""}</div>
  ${searchBtn()}<div class="seg" role="group" aria-label="Main sections"><button data-go="map" class="${s.tab==="map"?"on":""}" aria-pressed="${s.tab==="map"}">Map</button><button data-go="list" class="${LIST_TABS.includes(s.tab)?"on":""}" aria-pressed="${LIST_TABS.includes(s.tab)}">List</button></div>
  ${LIST_TABS.includes(s.tab) ? `<div class="seg seg-sub" role="group" aria-label="List">${[["bars","Bars"],["tonight","Events"],["acts","Acts"]].map(([k,l])=>`<button data-go="${k}" class="${s.tab===k?"on":""}" aria-pressed="${s.tab===k}">${l}</button>`).join("")}</div>` : ""}`; }
const LIST_TABS = ["bars","tonight","acts"];
const vCard = (k,extra) => `<button class="card${bgCls(bars[k].banner)}" data-bar="${k}" style="flex-direction:row;gap:12px;align-items:flex-start${bgCss(bars[k].banner)}">${thumbSpan(bars[k].name,64)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><span style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><h2 style="font-size:18px">${bars[k].name}</h2><span class="tag">${winTag(k)}</span></span><span class="muted">${bars[k].area}${s.sort==="near" ? " · "+kmTxt(k)+" away" : ""}</span><span class="tag">${bars[k].level}</span>${bizListFlair("venue", k)}${extra}<span class="muted">${hoursLine(k)}</span></span></button>`;
function venueRows(){
  let keys = vis().filter(k=>isBar(k) && barOk(k));
  const needHid = needsOn() ? vis().filter(k=>!barHasNeeds(k)).length : 0;
  const val = k => { const a = winScore(k); return a ? a.avg + a.n/1e4 : -1; };
  const F = s.sort==="fit" && hasTaste() ? fitSort(keys) : null;
  if(s.sort==="near") keys.sort((a,b)=>kmTo(a)-kmTo(b));
  else if(!F) keys.sort((x,y)=>(val(y)-val(x)) || (evCount(y)-evCount(x))); // unrated bars: fullest schedule first
  const fitNote = F ? `<p class="muted">Bars with everything you need come first, then those with the most of what you like.</p>` : "";
  return `<p class="muted">${keys.length} venues${s.dist==="All" ? "" : s.dist==="Custom" ? " in your drawn area" : " in the "+s.dist+" district"}.</p>${s.dist==="Custom" ? `<div class="chips"><button data-redraw>Redraw area on the map</button></div>` : ""}` + needNote(needHid, "bars") + fitNote + keys.slice(0,s.limit).map(k=>vCard(k,`${F ? `<span>${fitLine(F[k])}</span>` : ""}${dealsOn(k, TODAY).length ? `<span>🍹 Deal today: ${esc(dealsOn(k, TODAY)[0].title)}</span>` : ""}<span>${nextShow(k)}</span>`)).join("") + moreBtn(keys.length);
}
function barsList(){
  const mode = s.sort==="near" ? "near" : s.sort==="fit" && hasTaste() ? "fit" : "rating";
  const chips = [["rating","Best rated"],["near","Nearest to you"],["fit","For you"]].map(c=>`<button data-sort="${c[0]}" class="${mode===c[0]?"on":""}" aria-pressed="${mode===c[0]}">${c[1]}</button>`).join("");
  return head() + distChips(true) + tfHtml("bars") + dualSlider() + `<div class="chips" role="group" aria-label="Sort bars" style="margin:4px 0 10px"><span class="muted" style="align-self:center">Sort:</span>${chips}</div>${bomStrip()}<div id="list">${venueRows()}</div><div class="card" style="margin-top:12px"><h3>Don’t see a bar?</h3><p class="muted">Add a bar or venue that isn’t listed yet. An admin checks every new business before it appears.</p><button class="cta" data-add>Add business</button></div>`;
}
function actsList(){
  const mode = s.asort==="soonest" ? "soonest" : "rating";
  const chips = [["rating","Verified and best rated"],["soonest","Starting soonest"]].map(c=>`<button data-asort="${c[0]}" class="${mode===c[0]?"on":""}">${c[1]}</button>`).join("");
  const startMin = t => { const m = /(\d{1,2})(?::(\d{2}))?\s?(am|pm)/i.exec(t||""); if(!m) return 1440; let h = +m[1]%12; if(m[3].toLowerCase()==="pm") h += 12; return h*60 + (+m[2]||0); };
  const key = e => e.date + " " + String(startMin(e.time)).padStart(4,"0");
  const cmp = (x,y) => x<y ? -1 : x>y ? 1 : 0;
  const nextEv = a => events.filter(e=>actsOf(e).includes(a.id) && e.date>=TODAY).sort((x,y)=>cmp(key(x),key(y)))[0];
  const rows = acts.map(a=>({a, g:agg(aRev(a.id)), n:nextEv(a)}));
  // Default order: verified acts first; within each group, rated acts by rating (more reviews first on a tie), then the rest A to Z
  const byName = (x,y) => plain(x.a.name).localeCompare(plain(y.a.name), "en", {sensitivity:"base"});
  const byRating = (x,y) => (x.g ? 0 : 1) - (y.g ? 0 : 1) || (x.g && y.g ? (y.g.avg - x.g.avg) || (y.g.n - x.g.n) : 0) || byName(x,y);
  rows.sort(mode==="soonest" ? (x,y)=>cmp(x.n?key(x.n):"9", y.n?key(y.n):"9") || byName(x,y) : (x,y)=>(isActClaimed(y.a.id) - isActClaimed(x.a.id)) || byRating(x,y));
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
const reviewHtml = r => `<div class="row"><span><b>${fmtR(r.rating)}/5</b> · ${revName(r)}${revBadge(r)}${r.mine ? ` <span class="tag">just added</span>` : ""}${r.edited ? ` <span class="muted">(edited)</span>` : ""}${revEditable(r) ? ` <button class="lnk" data-revedit="${esc(r.id)}">✏️ Edit</button>` : ""}<br>${r.text ? esc(r.text) : `<span class="muted">(no written review)</span>`}<br>${revPhotosHtml(r)}${revVideoHtml(r)}${r.aspects ? `<span class="muted">${ASP.filter(a=>r.aspects[a[0]]).map(a=>a[1]+" "+r.aspects[a[0]]).join(" · ")}</span><br>` : ""}<span class="muted">Visited ${fmt(r.date)} · ${r.auto ? `Stay checked automatically · Stayed ${durTxt(r.dur)}, arrived ${pad(r.h)}:${pad(r.m)}` : `Stay confirmed by hand · Stayed at least 30 minutes, arrived ${pad(r.h)}:${pad(r.m)}`}</span>${replyHtml(r)}</span></div>`;
const newest = (x,y) => x.date<y.date ? 1 : x.date>y.date ? -1 : (y.ts||0)-(x.ts||0);
function profileRevs(k){
  const all = vRev(k).slice().sort(newest), shown = all.filter(inWin);
  return `<p class="muted">Showing ${shown.length} of ${all.length} reviews</p>` + (shown.length ? shown.slice(0,12).map(reviewHtml).join("") : `<p class="muted">No reviews from visits in this time window.</p>`);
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
  const match = e => kind==="b" ? e.bar===pid : actsOf(e).includes(pid);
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
const actOpts = sel => `<option value="">No performer</option>` + acts.slice().sort((x,y)=>x.name.localeCompare(y.name)).map(x=>`<option value="${x.id}" ${sel===x.id?"selected":""}>${esc(x.name)}</option>`).join("") + `<option value="__new" ${sel==="__new"?"selected":""}>New act…</option>`;
const barOpts = (sel, dist) => `<option value="">Choose a bar…</option>` + BAR_KEYS.filter(k=>bars[k].dist===dist).sort((x,y)=>bars[x].name.localeCompare(bars[y].name)).map(k=>`<option value="${k}" ${sel===k?"selected":""}>${esc(bars[k].name)}</option>`).join("") + `<option value="__new" ${sel==="__new"?"selected":""}>New bar…</option>`;
const pad2 = v => String(v).padStart(2,"0");
const tshort = v => pad2(Math.floor(v/60)%24) + ":" + pad2(v%60);
const tlab = v => tshort(v) + (v>=1440 ? " (next day)" : "");
const gridOpts = (from, to, sel, extra) => { const vs = []; for(let v=from; v<=to; v+=15) vs.push(v); if(sel!=="" && sel!=="late" && !vs.includes(+sel)) vs.push(+sel); vs.sort((a,b)=>a-b); return vs.map(v=>`<option value="${v}" ${String(sel)===String(v)?"selected":""}>${tlab(v)}</option>`).join(""); };
const startOpts = sel => `<option value="">Select a time…</option>` + gridOpts(0,1425,sel);
const endOpts = sel => `<option value="" ${sel===""?"selected":""}>No end time</option><option value="late" ${sel==="late"?"selected":""}>Until late</option>` + gridOpts(15,1800,sel);
const timeText = f => f.start==="" ? "" : f.end==="" ? tshort(+f.start) : f.end==="late" ? tshort(+f.start)+" till late" : tshort(+f.start)+"–"+tshort(+f.end);
const unesc = x => String(x||"").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&amp;/g,"&");
function whenFields(f, p){
  const wk = f.kind==="weekly", at = p==="own" ? "of" : "af";
  return `<div class="chips"><button data-${p}="kind" data-v="weekly" class="${wk?"on":""}">Every week</button><button data-${p}="kind" data-v="once" class="${wk?"":"on"}">One date</button></div>
  ${wk ? `<label class="fl" for="${p}-day">Day</label><select id="${p}-day" data-${at}="day">${DAYS.map(d=>`<option value="${d[0]}" ${f.day===d[0]?"selected":""}>${d[1]}</option>`).join("")}</select>` : `<label class="fl" for="${p}-date">Date</label><input type="date" id="${p}-date" data-${at}="date" value="${f.date}" min="${TODAY}" max="${idxDate(MAXI)}">`}
  <label class="fl" for="${p}-start">Start time</label><select id="${p}-start" data-${at}="start">${startOpts(f.start)}</select>
  <label class="fl" for="${p}-end">End time (optional)</label><select id="${p}-end" data-${at}="end">${endOpts(f.end)}</select>`;
}
const titleField = (id, at, val, ph, hint) => `<label class="fl" for="${id}">Event title <span class="tag">shown to the public</span></label><input type="text" id="${id}" data-${at}="title" value="${esc(val)}" placeholder="${esc(ph)}" maxlength="80"><p class="muted">${hint}</p><p class="muted" id="ev-prev" aria-live="polite"></p>`;

// Every tool below saves through a database function that checks who you are and applies the rules.
const TOOLERR = {reason_required:"Please say why the show is cancelled (10 to 300 characters).", sign_in_required:"Please sign in again.", not_owner:"Only the verified owner can do this.", not_allowed:"You can’t change this show.", bad_title:"Please enter the event title.", bad_time:"Please choose a start time.", bad_day:"Please choose a day.", bad_date:"Please pick a date from today onwards.", bad_name:"Please enter a name.", too_long:"Some of the text is too long.", bad_link:"The booking link must start with https://", bad_picture:"That picture couldn’t be saved.", bad_hours:"Please check the opening hours.", already_answered:"This request has already been answered.", too_late:"This date has already passed.", unknown_act:"That act isn’t in our database.", unknown_venue:"That bar isn’t in our database.", bad_venue:"Please enter the bar’s name.", bad_body:"Please write a comment first.", bad_kind:"Please choose every week or one date.", too_soon:"You sent an update a few minutes ago. Please wait 10 minutes before sending another.", bad_message:"Please write an update of 3 to 140 characters.", show_over:"This show has already happened.", unknown_show:"This show is no longer scheduled.", unknown_review:"This review has been removed.", bad_request:"Please check the dates and try again."};
const toolErr = err => TOOLERR[((err && err.message) || "").trim()] || "Something went wrong and nothing was saved. Please check your connection and try again.";
const rpc = (name, args) => sb ? sb.rpc(name, args) : Promise.resolve({error:{message:"offline"}});
const whenArgs = f => ({p_recurrence:f.kind, p_weekday:f.kind==="weekly" ? +f.day : null, p_date:f.kind==="once" ? f.date : null});
const plural = (n, w) => n + " " + w + (n===1 ? "" : "s");
// Pictures are resized in the browser, then uploaded to the profile's or show's own folder
const dataBlob = u => { const bin = atob(u.split(",")[1]), a = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i] = bin.charCodeAt(i); return new Blob([a], {type:"image/jpeg"}); };
async function uploadPic(folder, dataUrl){
  const path = folder + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2,6) + ".jpg";
  const {error} = await sb.storage.from("pics").upload(path, dataBlob(dataUrl), {contentType:"image/jpeg", upsert:false});
  if(error) throw error;
  return sb.storage.from("pics").getPublicUrl(path).data.publicUrl;
}
// Booking requests you sent or received (the database only shows you your own)
async function loadReqs(){
  if(!sb || !s.acct){ s.reqs = []; return; }
  const {data, error} = await sb.from("booking_requests").select("id,from_side,act_id,venue_id,venue_name_text,recurrence,weekday,event_date,time_text,title,status,auto,created_at").order("created_at");
  if(error){ console.error("requests failed", error); return; }
  s.reqs = (data || []).map(r=>{ const a = acts.find(x=>x.id===r.act_id);
    return {id:r.id, from:r.from_side, act:r.act_id, actName:a ? a.name : "An act", bar:r.venue_id || "", barName:r.venue_id && bars[r.venue_id] ? bars[r.venue_id].name : esc(r.venue_name_text || "A bar"),
      kind:r.recurrence, day:String(r.weekday==null ? "" : r.weekday), date:r.event_date || "", time:esc(r.time_text), title:esc(r.title), status:r.status, auto:r.auto}; });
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
    out.push(lab + " " + (x ? tshort(x[0])+"–"+tshort(x[1]) : "closed")); i = j+1;
  }
  return out;
}
const otState = key => s.ot[key] || (s.ot[key] = {open:false, tab:"req"});
const prevHtml = () => {
  if(s.view==="bar"){ const f = s.of, t = timeText(f), perf = f.perfSel==="__new" ? f.perf.trim() : ""; const title = f.title.trim(); return title ? `Will be published as: <b>${esc(perf ? title+" with "+perf : title)}</b>${t ? " · "+t : ""}` : "Enter the title above. This is the headline people will see."; }
  if(s.view==="act"){ const f = s.af, t = timeText(f), a = acts.find(x=>x.id===s.id), title = f.title.trim() || a.act; return `Will be published as: <b>${esc(title)}</b>${t ? " · "+t : ""}`; }
  return "";
};
const updPrev = () => { const el = document.getElementById("ev-prev"); if(el) el.innerHTML = prevHtml(); };
function toolsShell(key, id, label, count, tabs, body, leaveAttr){
  const o = otState(key);
  return `<div class="card" id="${id}"><button class="otb" data-ot="toggle" aria-expanded="${o.open}" style="display:flex;justify-content:space-between;align-items:center;width:100%;min-height:44px"><b>${label}</b><span>${count ? `<span class="tag">${count}</span> ` : ""}${o.open ? "▴" : "▾"}</span></button>
  ${o.open ? `<div class="seg" role="tablist" style="flex-wrap:wrap">${tabs.map(t=>`<button role="tab" data-otab="${t[0]}" class="${o.tab===t[0]?"on":""}">${t[1]}</button>`).join("")}</div>${body}` : ""}</div>`;
}
function reqRows(list, nameKey, ok, no){ return list.length ? list.map(r=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:8px"><span><b>${esc(r[nameKey])}</b> · ${whenText(r)} · ${r.time}<br>${r.title}</span><div class="chips"><button class="cta" data-${ok[0]}="ok" data-v="${r.id}">Confirm</button><button data-${no[0]}="no" data-v="${r.id}">Decline</button></div></div>`).join("") : `<p class="muted">No requests waiting.</p>`; }
function editForm(key, kind){
  const e = s.ed; if(!e || e.key!==key) return "";
  const pic = e.pic ? `<span class="thumb" style="width:88px;height:88px;background:url(${e.pic}) center/cover"></span>` : thumbSpan(e.name||"?",88);
  let h = `<div class="card" style="border:0;padding:0"><p class="muted">Changes only apply when you press Save.</p>
  <label class="fl">Profile picture</label><div style="display:flex;gap:12px;align-items:center">${pic}<div><input type="file" accept="image/*" data-edpic aria-label="Choose a profile picture">${e.pic ? `<button data-ed="rmpic">Remove picture</button>` : ""}</div></div>
  <label class="fl">Banner picture</label>${e.banner ? `<div class="banner pbanner" style="background:url(${e.banner}) center/cover" role="img" aria-label="Banner preview"></div>` : `<p class="muted">No banner yet.</p>`}<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px"><input type="file" accept="image/*" data-edbanner aria-label="Choose a banner picture">${e.banner ? `<button data-ed="rmbanner">Remove banner</button>` : ""}</div>
  <p class="muted">The banner is a wide picture shown at the top of your profile${kind==="taxi" ? "" : `, behind links to it, and behind your shows unless a show has its own picture${kind==="bar" ? " or the performer has one" : ""}`}. Pictures are public once you save.</p>
  <label class="fl" for="ed-name">Name</label><input type="text" id="ed-name" data-ed="name" value="${esc(e.name)}" maxlength="60">`;
  if(kind==="bar" || kind==="taxi") h += `<label class="fl" for="ed-area">Location (shown under the name)</label><input type="text" id="ed-area" data-ed="area" value="${esc(e.area)}" maxlength="80"><label class="fl" for="ed-phone">Phone</label><input type="text" id="ed-phone" data-ed="phone" value="${esc(e.phone)}" maxlength="30" inputmode="tel">${kind==="bar" ? `<label class="fl" for="ed-book">Booking link (optional)</label><input type="url" id="ed-book" data-ed="book" value="${esc(e.book)}" maxlength="300" placeholder="https://wa.me/357…"><p class="muted">Shown as a “Book a table” link. It must start with https://</p>` : `<p class="muted">Shown with a Call button. Use the number customers should ring for a taxi.</p>`}`;
  else h += `<label class="fl" for="ed-desc">What you do (one line under your name)</label><input type="text" id="ed-desc" data-ed="desc" value="${esc(e.desc)}" maxlength="80">`;
  h += `<label class="fl" for="ed-bio">Bio</label><textarea id="ed-bio" data-ed="bio" rows="5" maxlength="500" placeholder="Tell people about ${kind==="bar" ? "your bar" : kind==="taxi" ? "your taxi firm" : "your act"}">${esc(e.bio)}</textarea>`;
  if(kind==="bar" || kind==="taxi"){
    h += `<label class="fl" for="ed-hon">Opening hours</label><select id="ed-hon" data-ed="hon"><option value="0" ${e.hon==="0"?"selected":""}>Don’t publish opening hours</option><option value="1" ${e.hon==="1"?"selected":""}>Publish opening hours</option></select>`;
    if(e.hon==="1") h += DORDER.map(d=>{ const r = e.hrs[d]; return `<div style="display:grid;grid-template-columns:44px 1fr;gap:6px 10px;align-items:center;margin-top:8px"><b>${DS[d]}</b><select data-edh="${d}:m" aria-label="${DS[d]} open or closed"><option value="open" ${r.m==="open"?"selected":""}>Open</option><option value="closed" ${r.m==="closed"?"selected":""}>Closed</option></select>${r.m==="open" ? `<span class="muted">From</span><select data-edh="${d}:o" aria-label="${DS[d]} opens">${gridOpts(0,1425,String(r.o))}</select><span class="muted">Until</span><select data-edh="${d}:c" aria-label="${DS[d]} closes">${gridOpts(15,1800,String(r.c))}</select>` : ""}</div>`; }).join("") + `<div class="chips" style="margin-top:8px"><button data-ed="hrsall">Copy Monday to every day</button></div>`;
  }
  h += `<label class="fl" id="ed-links-lab">Links to your website and social media</label><p class="muted">Paste the address of each page, for example your Facebook or Instagram page. People see the site’s name, like “Facebook”, not the full address.</p>
  ${e.links.map((u,i)=>`<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="url" data-edl="${i}" value="${esc(u)}" maxlength="300" placeholder="https://facebook.com/…" aria-label="Link ${i+1}" style="flex:1;min-width:0"><button data-ed="rmlink" data-v="${i}" aria-label="Remove link ${i+1}">Remove</button></div><p class="muted" id="edl-lab-${i}" aria-live="polite">${u.trim() ? "Shown as: " + esc(linkLabel(normLink(u))) : ""}</p>`).join("")}
  ${e.links.length<10 ? `<button data-ed="addlink" style="margin-top:4px">Add a link</button>` : ""}`;
  h += `${e.err ? `<p role="alert" style="color:var(--accent)">${e.err}</p>` : ""}<div class="chips" style="margin-top:12px"><button class="cta" data-ed="save" ${e.busy ? "disabled" : ""}>${e.busy ? "Saving…" : "Save changes"}</button><button data-ed="discard">Discard changes</button></div></div>`;
  return h;
}
function startEdit(key, kind, id){
  if(kind==="taxi"){
    const b = taxis[id], arr = HRS[id], hrs = {};
    DORDER.forEach(d=>{ const x = arr ? arr[d] : null; hrs[d] = x ? {m:"open", o:x[0], c:x[1]} : {m: arr ? "closed" : "open", o:0, c:1440}; });
    s.ed = {key, kind, name:unesc(b.name), area:unesc(b.area), phone:unesc(b.phone||""), bio:unesc(b.bio||""), book:"", hon:arr ? "1" : "0", hrs, pic:b.pic||"", banner:b.banner||"", links:b.links.length ? b.links.slice() : [""], err:""};
    return;
  }
  if(kind==="bar"){
    const b = bars[id], arr = HRS[id], hrs = {};
    DORDER.forEach(d=>{ const x = arr ? arr[d] : null; hrs[d] = x ? {m:"open", o:x[0], c:x[1]} : {m: arr ? "closed" : "open", o:1080, c:1500}; });
    s.ed = {key, kind, name:unesc(b.name), area:unesc(b.area), phone:unesc(b.phone||""), bio:unesc(b.bio||""), book:unesc(b.book||""), hon:arr ? "1" : "0", hrs, pic:b.pic||"", banner:b.banner||"", links:b.links.length ? b.links.slice() : [""], err:""};
  } else {
    const a = acts.find(x=>x.id===id);
    s.ed = {key, kind, name:unesc(a.name), desc:unesc(a.act), bio:unesc(a.bio||""), pic:a.pic||"", banner:a.banner||"", links:a.links.length ? a.links.slice() : [""], err:""};
  }
}
async function saveEdit(){
  const e = s.ed; if(!e || e.busy) return; const name = e.name.trim(), id = e.key.slice(2);
  if(!name){ e.err = "Please enter a name."; render(true); return; }
  let arr = null;
  if((e.kind==="bar" || e.kind==="taxi") && e.hon==="1"){ arr = [null,null,null,null,null,null,null]; for(const d of DORDER){ const r = e.hrs[d]; if(r.m==="open"){ if(+r.c<=+r.o){ e.err = DS[d]+": closing time must be after opening time."; render(true); return; } arr[d] = [+r.o, +r.c]; } } }
  if(e.kind==="bar" && e.book.trim() && !/^https:\/\//.test(e.book.trim())){ e.err = TOOLERR.bad_link; render(true); return; }
  const links = e.links.map(normLink).filter(Boolean), badLink = e.links.find(u=>{ const x = normLink(u); return x && (!LINK_RE.test(x) || x.length>300); });
  if(badLink){ e.err = `“${esc(badLink.trim())}” doesn’t look like a web address. Please check it, or remove it.`; render(true); return; }
  e.busy = true; e.err = ""; render(true);
  let pic = e.pic;
  if(pic && pic.startsWith("data:")){
    try{ pic = await uploadPic((e.kind==="bar" ? "venue/" : e.kind==="taxi" ? "taxi/" : "act/") + id, pic); }
    catch(err){ console.error("upload failed", err); e.busy = false; e.err = "The picture couldn’t be uploaded, so nothing was saved. Please try again or choose another picture."; render(true); return; }
  }
  let banner = e.banner;
  if(banner && banner.startsWith("data:")){
    try{ banner = await uploadPic((e.kind==="bar" ? "venue/" : e.kind==="taxi" ? "taxi/" : "act/") + id, banner); }
    catch(err){ console.error("upload failed", err); e.busy = false; e.err = "The banner couldn’t be uploaded, so nothing was saved. Please try again or choose another picture."; render(true); return; }
  }
  const {error} = e.kind==="taxi"
    ? await rpc("save_taxi_profile", {p_id:id, p_name:name, p_area:e.area.trim(), p_phone:e.phone.trim(), p_bio:e.bio.trim(), p_publish_hours:!!arr, p_hours:arr, p_hours_lines:arr ? hoursLines(arr) : null, p_pic_url:pic || null, p_banner_url:banner || ""})
    : e.kind==="bar"
    ? await rpc("save_venue_profile", {p_id:id, p_name:name, p_area:e.area.trim(), p_phone:e.phone.trim(), p_bio:e.bio.trim(), p_publish_hours:!!arr, p_hours:arr, p_hours_lines:arr ? hoursLines(arr) : null, p_booking_url:e.book.trim(), p_pic_url:pic || null, p_banner_url:banner || ""})
    : await rpc("save_act_profile", {p_id:id, p_name:name, p_descr:e.desc.trim(), p_bio:e.bio.trim(), p_pic_url:pic || null, p_banner_url:banner || ""});
  const lr = error ? null : await rpc("save_profile_links", {p_kind:e.kind==="bar" ? "venue" : e.kind==="taxi" ? "taxi" : "act", p_id:id, p_links:links});
  e.busy = false;
  if(error || lr.error){ e.err = toolErr(error || lr.error); render(true); return; }
  if(e.kind==="bar") await refreshVenue(id); else if(e.kind==="taxi") await refreshTaxi(id); else { await refreshAct(id); await loadReqs(); }
  if(s.ed===e) s.ed = null;
  toolNote("Profile saved", "Your changes are saved and live on the public profile.");
  render(true);
}
const telOf = p => String(p || "").replace(/[^\d+]/g, "");
function getThereCard(k){
  const b = bars[k], p = BPOS[k];
  const dir = p ? `<a class="callbtn" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p[1]},${p[0]}" target="_blank" rel="noopener" data-tap="directions" data-dirask="${esc(k)}">🧭 Directions<span class="sr-only"> (asks before opening your maps app)</span></a>` : "";
  const call = b.phoneShown && telOf(b.phone) ? `<a class="callbtn" href="tel:${telOf(b.phone)}" data-tap="call">📞 Call ${b.phone}</a>` : "";
  const book = b.book ? `<a class="callbtn" href="${b.book}" target="_blank" rel="noopener" data-tap="book">💬 Book a table on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>` : "";
  return dir || call || book ? `<div class="card"><h3>Get there</h3><div class="chips">${dir}${call}${book}</div></div>` : "";
}
const bioCard = b => b.bio ? `<div class="card"><h3>About</h3>${b.bio ? `<p>${b.bio.replace(/\n/g,"<br>")}</p>` : ""}</div>` : "";
const actBio = a => a.bio ? `<div class="card"><h3>About</h3><p>${a.bio.replace(/\n/g,"<br>")}</p></div>` : "";
// Shown instead of the claim box on profiles someone else has claimed and been verified for
const verifiedBadge = title => `<p class="verified" title="${title}"><span aria-hidden="true">✓</span> <b>Verified</b><span class="sr-only">. ${title}.</span></p>`;
// Admins get the owner tools on every profile, marked as admin access (they still aren't the owner for reviews or comments)
const isAdm = () => !!(s.acct && s.acct.admin);
const ADMNOTE = `<p class="muted">You’re using these tools as an admin. Shows you post are marked “posted by Cyprus Nights”.</p>`;
function ownerCard(k){
  const adm = isAdm() && s.owner[k]!=="verified", st = adm ? "verified" : s.owner[k];
  const badge = adm && claimedByOther("b",k) ? verifiedBadge("This business is claimed and verified by its owner") : "";
  if(st!=="verified" && claimedByOther("b",k)) return verifiedBadge("This business is claimed and verified by its owner");
  if(st!=="verified") return `<div class="card"><h3>Own this business?</h3><p class="muted">Verified owners can post their own schedule here. It is shown as posted by the owner and replaces older automatic listings.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-own="claim">🔑 I have a verification code</button>` : `<button data-own="claim">${s.acct ? "Claim this business" : "Sign in to claim this business"}</button>`}${fbVerifyHtml("venue", k)}</div>`;
  const key = "b:"+k, o = otState(key), f = s.of;
  const reqs = s.reqs.filter(r=>r.bar===k && r.from!=="bar" && r.status==="pending"), sent = s.reqs.filter(r=>r.bar===k && r.from==="bar").slice().reverse();
  const tabs = [["req","Requests"+(reqs.length ? " ("+reqs.length+")" : "")],["add","Add a show"],["shows","Shows"],["deals","Deals"],["stats","Your stats"],["tags","Tags"],["taxis","Taxis"],["edit","Edit profile"]];
  let body = "";
  if(o.tab==="req") body = `<p class="muted">Only you can see these. A show goes on the public schedule once you confirm it.</p>${reqRows(reqs,"actName",["req"],["req"])}<h3 style="margin-top:16px">Requests you sent to acts</h3><p class="muted">Acts that have claimed their profile must confirm a show before it goes public. Unclaimed acts are added straight away, so they don’t appear here.</p>${sent.length ? sent.map(r=>`<div class="row"><span><b>${esc(r.actName)}</b> · ${whenText(r)} · ${r.time}<br>${r.title}<br><span class="muted">${{pending:"Waiting for the act to confirm", confirmed:"Confirmed, now public", declined:"Declined by the act", cancelled:"Cancelled"}[r.status]}</span></span></div>`).join("") : `<p class="muted">None sent.</p>`}`;
  else if(o.tab==="add") body = `<p class="muted">${adm ? "" : "Shows you add are marked as posted by the owner. "}A weekly slot replaces automatic listings for that day.</p>${whenFields(f,"own")}${titleField("of-title","of",f.title,"e.g. Quiz night","This becomes the published event title, exactly as you type it. Keep it short and clear.")}
  <label class="fl" for="of-sel">Performer (optional)</label><select id="of-sel" data-of="perfSel">${actOpts(f.perfSel)}</select>
  ${f.perfSel==="__new" ? `<label class="fl" for="of-perf">New act’s name</label><input type="text" id="of-perf" data-of="perf" value="${esc(f.perf)}" placeholder="Name of the act" maxlength="60">` : ""}
  ${addPicHtml("of", f)}
  ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-own="add" style="margin-top:12px" ${s.tbusy ? "disabled" : ""}>${s.tbusy ? "Saving…" : "Publish to the schedule"}</button>`;
  else if(o.tab==="shows"){ const list = series(e=>e.bar===k); body = `<p class="muted">Every upcoming show at your bar, whatever its source. Cancelling overrides other sources.</p>` + (list.length ? list.map(sr=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${sr.when}</b> · ${sr.time}<br>${sr.title}${sr.acts.length ? `<br><span class="muted">With ${esc(actNames(sr.acts))}</span>` : ""}</span>${showTools(sr)}${cxHtml(sr, sr.acts.length ? esc(actNames(sr.acts))+" will be notified." : "")}</div>`).join("") : `<p class="muted">No upcoming shows.</p>`); }
  else if(o.tab==="deals") body = dealsTab(k);
  else if(o.tab==="stats") body = insightsHtml("venue", k);
  else if(o.tab==="tags") body = tagsTab("venue", k);
  else if(o.tab==="taxis"){
    const ks = TAXI_KEYS.filter(x=>taxis[x] && BPOS[x]).map(x=>[x, BPOS[k] ? distM(BPOS[k][1],BPOS[k][0],BPOS[x][1],BPOS[x][0]) : 0]).sort((a,b)=>a[1]-b[1]);
    body = `<p class="muted">Recommend taxi firms you trust to get your customers home. Taxis can’t be rated by the public, so each taxi shows how many bars recommend it, and your bar page lists the ones you recommend.</p>${adm ? `<p class="muted">Only the bar’s verified owner can recommend taxis, so these buttons are off for admins.</p>` : ""}`
      + ks.map(([x,m])=>`<div class="row" style="align-items:center;gap:10px"><button class="lnk" data-taxi="${x}" style="flex:1;min-width:0;text-align:left"><b>${taxis[x].name}</b><br><span class="muted" style="font-weight:400">${mTxt(m)} away${recN(x) ? " · " + recTxt(x) : ""}</span></button>${adm ? "" : recBtn(k, x)}</div>`).join("");
  }
  else { if(!s.ed || s.ed.key!==key) startEdit(key,"bar",k); body = editForm(key,"bar"); }
  return badge + toolsShell(key, "ownercard", adm ? "Owner tools (admin)" : "Owner tools", reqs.length || "", tabs, (adm ? ADMNOTE : "") + body, 'data-own="leave"');
}
function actOwnerCard(id){
  const adm = isAdm() && s.aown[id]!=="verified", st = adm ? "verified" : s.aown[id], a = acts.find(x=>x.id===id);
  const badge = adm && claimedByOther("a",id) ? verifiedBadge("This act profile is claimed and verified by the act") : "";
  if(st!=="verified" && claimedByOther("a",id)) return verifiedBadge("This act profile is claimed and verified by the act");
  if(st!=="verified") return `<div class="card"><h3>Are you this act?</h3><p class="muted">Verified acts can send shows to the bars they play. The bar owner confirms each one before it appears publicly.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-aown="claim">🔑 I have a verification code</button>` : `<button data-aown="claim">${s.acct ? "Claim this act profile" : "Sign in to claim this act profile"}</button>`}${fbVerifyHtml("act", id)}</div>`;
  const key = "a:"+id, o = otState(key), f = s.af;
  const mine = s.reqs.filter(r=>r.act===id && !(r.from==="bar" && r.status==="pending")).slice().reverse(), inc = s.reqs.filter(r=>r.act===id && r.from==="bar" && r.status==="pending");
  const stat = {cancelled:"Cancelled", pending:"Waiting for the bar owner", confirmed:"Confirmed, now public", declined:"Declined by the bar owner", unlisted:"Bar isn’t listed yet, so nobody can confirm it"};
  const tabs = [["req","Requests"+(inc.length ? " ("+inc.length+")" : "")],["add","Add a show"],["shows","Shows"],["stats","Your stats"],["tags","Tags"],["edit","Edit profile"]];
  let body = "";
  if(o.tab==="req") body = `<p class="muted">Only you can see these. A show goes on the public schedule once you confirm it.</p>${reqRows(inc,"barName",["areq"],["areq"])}<h3 style="margin-top:16px">Your requests</h3>${mine.length ? mine.map(r=>`<div class="row"><span><b>${whenText(r)}</b> · ${r.time}<br>${r.title}<br><span class="muted">${esc(r.barName)} · ${r.auto ? "Published straight away, the bar hasn’t been claimed" : r.from==="bar" ? ({confirmed:"You confirmed this, now public", declined:"You declined this", cancelled:"Cancelled"}[r.status]) : stat[r.status]}</span></span></div>`).join("") : `<p class="muted">No requests sent yet.</p>`}`;
  else if(o.tab==="add") body = `<p class="muted">If the bar has an owner, they must confirm first. If nobody has claimed the bar, it goes public straight away.</p>
  <label class="fl" for="af-dist">District</label><select id="af-dist" data-af="dist">${DISTS.map(d=>`<option value="${d}" ${f.dist===d?"selected":""}>${d}</option>`).join("")}</select>
  <label class="fl" for="af-bar">Bar in ${f.dist}</label><select id="af-bar" data-af="bar">${barOpts(f.bar, f.dist)}</select>
  ${f.bar==="__new" ? `<label class="fl" for="af-nb">New bar’s name</label><input type="text" id="af-nb" data-af="newbar" value="${esc(f.newbar)}" placeholder="Name of the bar" maxlength="60"><p class="muted">If the bar isn’t listed, the owner can’t confirm yet. We’ll keep your request. You can also add the bar to the map with “Add business”.</p>` : ""}
  ${whenFields(f,"aown")}${titleField("af-title","af",f.title,a.act,"This becomes the published event title. Leave it blank to use your profile line shown here.")}
  ${addPicHtml("af", f)}
  ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-aown="add" style="margin-top:12px" ${s.tbusy ? "disabled" : ""}>${s.tbusy ? "Sending…" : "Send to the bar"}</button>`;
  else if(o.tab==="shows"){ const list = series(e=>actsOf(e).includes(id)); body = `<p class="muted">Public shows you’re booked on. Cancelling removes it for you and the bar, and tells the bar.</p>` + (list.length ? list.map(sr=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${sr.when}</b> · ${sr.time}<br>${sr.title}<br><span class="muted">${bars[sr.bar].name}</span></span>${showTools(sr)}${cxHtml(sr, bars[sr.bar].name+" will be notified.")}</div>`).join("") : `<p class="muted">No public shows yet.</p>`); }
  else if(o.tab==="stats") body = insightsHtml("act", id);
  else if(o.tab==="tags") body = tagsTab("act", id);
  else { if(!s.ed || s.ed.key!==key) startEdit(key,"act",id); body = editForm(key,"act"); }
  return badge + toolsShell(key, "actowner", adm ? "Act tools (admin)" : "Act tools", inc.length || "", tabs, (adm ? ADMNOTE : "") + body, 'data-aown="leave"');
}
const validWhen = f => { if(f.start==="") return "Please choose a start time."; if(f.end!=="" && f.end!=="late" && +f.end<=+f.start) return "The end time must be after the start time."; return f.kind==="once" && (!f.date || f.date<TODAY || f.date>idxDate(MAXI)) ? "Please pick a date from today onwards." : ""; };
const setHrs = (d, fld, v) => { const r = s.ed.hrs[d]; r[fld] = fld==="m" ? v : +v; };
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset) return;
  if("of" in t.dataset){ s.of[t.dataset.of] = t.value; if(t.dataset.of==="perfSel") render(true); else updPrev(); }
  else if("af" in t.dataset){ s.af[t.dataset.af] = t.value; if(t.dataset.af==="dist"){ s.af.bar = ""; s.af.err = ""; } if(t.dataset.af==="bar" || t.dataset.af==="dist") render(true); else updPrev(); }
  else if("ed" in t.dataset && s.ed && t.tagName!=="BUTTON"){ s.ed[t.dataset.ed] = t.value; if(t.dataset.ed==="hon") render(true); }
  else if("edl" in t.dataset && s.ed){ const i = +t.dataset.edl; s.ed.links[i] = t.value; const l = document.getElementById("edl-lab-"+i); if(l) l.textContent = t.value.trim() ? "Shown as: " + linkLabel(normLink(t.value)) : ""; }
  else if("edh" in t.dataset && s.ed){ const [d,f] = t.dataset.edh.split(":"); setHrs(d,f,t.value); if(f==="m") render(true); }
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
    if(v==="claim"){ if(!s.acct){ goLogin(); return; } if(claimedByOther("b",k)) s.note = "claimedOther"; else if(ownRevCount("venue",k)){ s.cc = {kind:"venue", key:k}; render(true); return; } else { doClaim("venue", k); return; } }
    else if(v==="kind"){ f.kind = o.dataset.v; f.err = ""; }
    else if(v==="add"){
      const time = timeText(f), title = f.title.trim(), perf = f.perf.trim(), sel = f.perfSel;
      if(!title){ f.err = "Please enter the event title. It is published exactly as written."; render(true); return; }
      if(sel==="__new" && !perf){ f.err = "Please enter the new act’s name."; render(true); return; }
      const bad = validWhen(f); if(bad){ f.err = bad; render(true); return; }
      if(s.tbusy) return;
      const actId = sel && sel!=="__new" ? sel : "";
      s.tbusy = true; f.err = ""; render(true);
      const {data, error} = await rpc("owner_post_show", Object.assign({p_venue:k, p_act:actId || null, p_title:sel==="__new" ? title+" with "+perf : title, p_time:time}, whenArgs(f)));
      s.tbusy = false;
      if(error){ f.err = toolErr(error); render(true); return; }
      const xd = (f.descr || "").trim(), xp = f.pic || "";
      Object.assign(f, {start:"", end:"", title:"", perf:"", perfSel:"", err:"", descr:"", pic:""});
      const extra = data.status==="sent" ? (xd || xp ? " You can add the picture and description on the show page once it’s confirmed." : "") : await attachDetails(data.ids, xd, xp);
      if(data.status==="sent"){
        await loadReqs();
        toolNote("Sent to the act", `${acts.find(x=>x.id===actId).name} has claimed their profile, so they need to confirm this show. It stays private until they do. We’ve sent them a notification.${extra}`);
      } else {
        await reloadEvents();
        toolNote("Schedule updated", `Added ${plural(data.added, "show")} to ${bars[k].name}.${actId ? " This act hasn’t claimed their profile, so no confirmation was needed." : ""}${data.removed ? " Replaced "+plural(data.removed, "automatic listing")+" for that day." : ""}${extra} Check the calendar and the heat map.`);
      }
    }
    render(true); return;
  }
  if(q && s.view==="bar"){ const r = s.reqs.find(x=>x.id===q.dataset.v); if(r) respond(r, q.dataset.req==="ok"); return; }
  if(ar && s.view==="act"){ const r = s.reqs.find(x=>x.id===ar.dataset.v); if(r) respond(r, ar.dataset.areq==="ok"); return; }
  if(ao && s.view==="act"){
    const id = s.id, v = ao.dataset.aown, f = s.af, a = acts.find(x=>x.id===id);
    if(v==="claim"){ if(!s.acct){ goLogin(); return; } if(claimedByOther("a",id)) s.note = "claimedOther"; else if(ownRevCount("act",id)){ s.cc = {kind:"act", key:id}; render(true); return; } else { doClaim("act", id); return; } }
    else if(v==="kind"){ f.kind = ao.dataset.v; f.err = ""; }
    else if(v==="add"){
      const time = timeText(f), nb = f.newbar.trim();
      if(!f.bar){ f.err = "Please choose a bar from the list, or New bar."; render(true); return; }
      if(f.bar==="__new" && !nb){ f.err = "Please enter the bar’s name."; render(true); return; }
      const bad = validWhen(f); if(bad){ f.err = bad; render(true); return; }
      if(s.tbusy) return;
      const listed = f.bar!=="__new", bar = f.bar;
      s.tbusy = true; f.err = ""; render(true);
      const {data, error} = await rpc("act_post_show", Object.assign({p_act:id, p_venue:listed ? bar : null, p_venue_name:listed ? null : nb + " (" + f.dist + ")", p_title:f.title.trim() || unesc(a.act) || unesc(a.name), p_time:time}, whenArgs(f)));
      s.tbusy = false;
      if(error){ f.err = toolErr(error); render(true); return; }
      const xd = (f.descr || "").trim(), xp = f.pic || "";
      Object.assign(f, {start:"", end:"", title:"", newbar:"", err:"", descr:"", pic:""});
      const extra = data.status==="published" ? await attachDetails(data.ids, xd, xp) : xd || xp ? " You can add the picture and description on the show page once it’s confirmed." : "";
      await Promise.all([loadReqs(), data.status==="published" ? reloadEvents() : null]);
      if(data.status==="published") toolNote("Show added", `${bars[bar].name} hasn’t been claimed by an owner, so no confirmation was needed. ${plural(data.added, "show")} ${data.added===1 ? "is" : "are"} now on the public schedule.${extra}`);
      else if(data.status==="sent") toolNote("Sent", `Your show was sent to the owner of ${bars[bar].name}. It stays private until they confirm it. We’ve sent them a notification.${extra}`);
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
  else if(v==="hrsall" && s.ed){ const m = s.ed.hrs[1]; DORDER.forEach(d=>{ s.ed.hrs[d] = Object.assign({}, m); }); }
  render(true);
});
(function(){ let last = ""; new MutationObserver(()=>{ const el = document.getElementById("ev-prev"); if(!el) { last = ""; return; } const h = prevHtml(); if(el.dataset.p!==h){ el.dataset.p = h; el.innerHTML = h; } }).observe(app, {childList:true, subtree:true}); })();
/* ===== Profiles continued ===== */
/* ===== Verified stays: check in, then "Confirm" 30 minutes later. A verified stay can be reviewed for 7 days. ===== */
s.visits = [];
const VISIT_WAIT = 30*60000, VISIT_LIMIT = 6*3600000;
async function loadVisits(){
  if(!sb || !s.acct){ s.visits = []; return; }
  const {data, error} = await sb.rpc("my_visits");
  if(!error) s.visits = (data || []).map(v=>({id:v.id, bar:v.venue_id, start:Date.parse(v.started_at), conf:v.confirmed_at ? Date.parse(v.confirmed_at) : 0, exp:v.expires_at ? Date.parse(v.expires_at) : 0, venueDone:!!v.venue_reviewed, actsDone:v.acts_reviewed || []}));
  if(!error && IN_APP){
    const tr = await sb.rpc("my_visit_tracking");
    if(!tr.error) for(const x of tr.data || []){ const v = s.visits.find(y=>y.id===x.id); if(v){ v.auto = !!x.auto; v.left = x.left_at ? Date.parse(x.left_at) : 0; v.close = x.close_at ? Date.parse(x.close_at) : 0; } }
    if(!s.track || trackWatch===null) trackResume();
  }
}
const openVisit = k => s.visits.find(v=>v.bar===k && !v.conf && Date.now()-v.start < VISIT_LIMIT);
const hm = ms => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const dayTxt = ms => new Date(ms).toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
// The visit's night: the date it started, or the day before if it started after midnight but before 6am
const visitDate = v => { const d = new Date(v.start - (new Date(v.start).getHours() < 6 ? 86400000 : 0)); return isoOf(d); };
const visitActs = v => [...new Set(events.filter(e=>e.bar===v.bar && (e.date===isoOf(new Date(v.start)) || e.date===visitDate(v))).flatMap(actsOf))].filter(a=>!ownsAct(a) && acts.some(x=>x.id===a));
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
  const {data} = await sb.rpc("my_reminders"); s.rem = {};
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
    const reg = swReg || await navigator.serviceWorker.ready, sub = reg && await reg.pushManager.getSubscription();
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
  if(PUSH_OK && !(IOS && !STANDALONE)) return `<button data-remind="${v.id}" style="margin-top:8px">🔔 Remind me in 30 minutes</button>`;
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
  if(!s.acct) body = `<button class="cta" data-ci="start">Sign in to check in</button><p class="muted">Check in when you arrive to verify you’re here, then confirm you stayed 30 minutes later. That verifies your visit, so you can review it.</p>`;
  else if(s.ciChoice===k && !ov) body = ciChoiceHtml(k);
  else if(ov && ov.auto && s.track && s.track.visit===ov.id) body = `<button disabled>Checking automatically</button><p class="muted">Checked in at ${hm(ov.start)}. We’ll confirm your stay at about ${hm(ov.start + VISIT_WAIT)} without you needing to tap anything. Keep your phone with you.</p><button data-ci="manual">Confirm by hand instead</button>`;
  else if(tv) body = `<p>✅ Your stay is verified. We’re checking until you leave or the bar closes${tv.close ? ` at ${hm(tv.close)}` : ""}, then we’ll stop by ourselves.</p><button data-ci="stop">Stop checking now</button>`;
  else if(ov && Date.now()-ov.start < VISIT_WAIT) body = `<button disabled>Confirm in <span id="ci-count">${countdown(ov)}</span></button><p class="muted">Checked in at ${hm(ov.start)}. In 30 minutes, tap “Confirm” and we’ll check your location again to confirm you stayed. That verifies your visit.</p>${remindHtml(ov)}`;
  else if(ov) body = `<button class="cta" data-ci="confirm">Confirm</button><p class="muted">Checked in at ${hm(ov.start)}. Tap “Confirm” and we’ll check your location again to confirm you stayed, which verifies your visit. You can confirm until ${hm(ov.start + VISIT_LIMIT)}.</p>`;
  else body = `<button class="cta" data-ci="start">Check in</button><p class="muted">Tap “Check in” to verify you’re here. Your location is only used for this check, and isn’t stored.</p>`;
  const rev = rv.length ? `<button data-rev="open" style="margin-top:8px">Write a review</button><p class="muted">You have ${rv.length===1 ? "a verified stay" : rv.length + " verified stays"} here you can review. ${rv.length===1 ? `You can review it until ${dayTxt(rv[0].exp)}.` : "Each can be reviewed for 7 days."}</p>` : "";
  return `<div class="card${s.ciHi===k ? " ci-hi" : ""}" id="cicard"><h3>${tv ? "Checking your stay" : ov ? "Confirm you stayed" : "Are you here?"}</h3>${body}${rev}</div>`;
}
/* ===== Automatic stay tracking (phone app only, migration 094). After a Check in, the app confirms the stay at 30 minutes,
   then checks every 30 minutes, and whenever the phone moves away, until the person leaves or the bar closes. ===== */
const BGL = IN_APP && window.Capacitor.Plugins ? window.Capacitor.Plugins.BackgroundGeolocation : null;
const CAN_TRACK = !!BGL;
const TRACK_EVERY = 25*60000;  // a "still here" check at least this often (the server ends a visit after 50 minutes without one)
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
  if(trackWatch===null){
    tlog("Started watching location (" + ((bars[t.bar] || {}).name || t.bar) + ")");
    try{
      trackWatch = await BGL.addWatcher({backgroundTitle:"Checking your visit to " + plain((bars[t.bar] || {}).name || "the bar"),
        backgroundMessage:"Stops by itself when you leave or the bar closes. Tap to open Cyprus Nights.", requestPermissions:true, stale:false, distanceFilter:20},
        (loc, err)=>{
          if(err){ tlog("Location error: " + (err.code || "") + " " + (err.message || "")); if(err.code==="NOT_AUTHORIZED") trackStop("denied"); else console.error("tracking", err); return; }
          trackLoc = {lat:loc.latitude, lng:loc.longitude, acc:loc.accuracy || 0, at:Date.now(), mock:loc.simulated===true};
          const bp = BPOS[t.bar];
          if(bp && Date.now() - tlogLastLoc > 5*60000){ tlogLastLoc = Date.now(); tlog(`Location: ${Math.round(distM(trackLoc.lat, trackLoc.lng, bp[0], bp[1]))} m from the bar (accuracy ${Math.round(trackLoc.acc)} m)`); }
          trackTick();
        });
    }catch(err){ tlog("Couldn't start watching: " + (err && err.message)); console.error("tracking failed to start", err); trackStop("failed"); return; }
  }
  if(!trackTimer) trackTimer = setInterval(trackTick, 60000);
}
async function trackTick(){
  const t = s.track; if(!t || !trackLoc || trackBusy) return;
  const now = Date.now(), b = BPOS[t.bar]; if(!b) return;
  const far = distM(trackLoc.lat, trackLoc.lng, b[0], b[1]) > CHECKIN_M + Math.min(trackLoc.acc, 100);
  if(far && !trackFarSince) tlog(`Looks like you've moved away (${Math.round(distM(trackLoc.lat, trackLoc.lng, b[0], b[1]))} m). Checking again in 2 minutes`);
  if(!far && trackFarSince) tlog("Back near the bar");
  trackFarSince = far ? (trackFarSince || now) : 0;
  const args = {p_visit:t.visit, p_lat:trackLoc.lat, p_lng:trackLoc.lng, p_acc:trackLoc.acc, p_mock:!!trackLoc.mock, p_device:DEVICE};
  trackBusy = true;
  try{
    if(!t.conf){
      if(now - t.start < VISIT_WAIT + 20000) return;
      try{
        const exp = await nativeRpc("confirm_visit", args);
        t.conf = now; t.ping = now; saveTrack(); tlog("✅ Stay verified automatically (30 minutes)");
        const v = s.visits.find(x=>x.id===t.visit); if(v){ v.conf = now; v.exp = Date.parse(exp); }
        NOTES.visitOk = ["Thank you for taking part!", `Your stay at ${bars[t.bar].name} is verified. We’ll keep checking until you leave or the bar closes, then stop by themselves, and your review will show how long you stayed. You can review this visit for the next 7 days.`];
        s.note = "visitOk"; Promise.all([loadPassport(), loadMission(), loadVNotes(), loadCollection()]).then(()=>render(true)); render(true);
      }catch(err){
        tlog("Verify at 30 minutes failed: " + err.message);
        if(/not_here/.test(err.message)){ NOTES.trackGone = ["You’d left before 30 minutes", "We couldn’t verify this stay because you weren’t at the bar 30 minutes after checking in."]; trackStop("gone", "trackGone"); }
        else if(/too_late|unknown_visit|checkins_blocked/.test(err.message)) trackStop("gone");
        else console.error("confirm failed", err);
      }
      return;
    }
    // After the stay is confirmed: a check every 25 minutes, when the phone has been away for 2 minutes, or at closing time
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
  if(why==="denied"){ NOTES.trackDenied = ["Location is off for Cyprus Nights", "Automatic checking needs location permission. You can still confirm your stay by hand: tap Confirm 30 minutes after checking in."]; note = "trackDenied"; }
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
const ciChoiceHtml = k => `<div class="cxbox" id="cichoice"><h3>How should we confirm your stay?</h3>
  <button class="cta" data-ci="start" data-mode="auto">📍 Check automatically</button>
  <p class="muted">The app checks you’re still here, so you don’t need to come back and tap. It confirms your stay after 30 minutes, then checks every 30 minutes until you leave or ${esc(plain(bars[k].name))} closes, and then stops by itself. Your review will show how long you stayed. While it’s checking, your phone shows a notification. Your phone will ask to let Cyprus Nights use your location and show notifications.</p>
  <button data-ci="start" data-mode="manual">✋ I’ll confirm by hand</button>
  <p class="muted">Tap Confirm 30 minutes after checking in. Your review will say you stayed at least 30 minutes.</p>
  <button data-ci="cancel">Not now</button></div>`;

const CHECKIN_M = 150; // how close you must be to the venue's map position, in metres (plus the device's own accuracy, up to 100 m)
const distM = (la1, lo1, la2, lo2) => { const R = 6371000, r = Math.PI/180, a = Math.sin((la2-la1)*r/2)**2 + Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2; return 2*R*Math.asin(Math.sqrt(a)); };
const TESTNOTE = `<p class="card" role="note" style="border:2px dashed var(--accent);flex-direction:row;gap:8px"><span aria-hidden="true">🧪</span><span><b>Test profile.</b> This isn’t a real business. The Cyprus Nights team uses it to try out the app, so its shows, deals and reviews are test data. Its owner gets every notification and confirmation step, even for things they did themselves.</span></p>`;
function barView(k){
  if(inDash("bar", k)) return dashView("venue", k);
  barExtras(k);
  const b = bars[k], all = agg(vRev(k)), tab = s.ptab==="reviews" ? "reviews" : "schedule";
  return `<button class="back" data-back>← Back</button>${manageCard("venue", k)}${missionBanner(k)}${b.test ? TESTNOTE : ""}${bannerTop(b.banner, b.name)}${closureNotice(k)}
  <div style="display:flex;gap:14px;align-items:center">${thumbBtn(b.name,88)}<div><h1 style="font-size:26px">${bizNm("venue", k, b.name)}</h1>${bizTag("venue", k)}<p>${BPOS[k] ? `<button class="lnk muted" data-dirask="${esc(k)}" aria-label="${esc(b.area)}: get directions"><span aria-hidden="true">📍</span> ${b.area}</button>` : `<span class="muted">${b.area}</span>`}</p><p><span class="tag" style="font-size:20px">${all ? all.avg.toFixed(1) : "–"}</span> ${all ? `<button class="lnk muted" data-allrev="venue|${esc(k)}">from ${all.n}${all.n===1 ? " review" : " reviews"} ›</button>` : `<span class="muted">no reviews yet</span>`}</p></div></div>
  ${profileActions("venue", k, b.name)}${tagsRow("venue", k)}
  ${bizLevelCard("venue", k)}
  ${dealsCard(k)}${perksCard(k)}
  ${bomBarCard(k)}
  ${ciCard(k)}${tlogCard()}${nudgeCard(k)}${challengeCard(k)}${regularsCard(k)}
  ${canManage("venue", k) ? "" : ownerCard(k)}
  ${getThereCard(k)}
  ${bioCard(b)}
  ${linksCard(b.links)}
  ${recTaxisCard(k)}
  ${nearTaxiCard(k)}
  <div class="seg"><button data-ptab="schedule" class="${tab==="schedule"?"on":""}">Schedule</button><button data-ptab="reviews" class="${tab==="reviews"?"on":""}">Reviews</button></div>
  ${tab==="schedule" ? pcalHtml("b:"+k) + hoursCard(b) + barSched(k) : profileRatings(k)}
  <p class="muted">${b.level}. Source: ${b.source}${events.some(e=>e.bar===k && e.owner) ? ". Shows marked “posted by the owner” or “posted by the act” come from verified profiles." : ""}</p>${reportHtml("venue", k, b.name)}${disputeHtml("venue", k)}`;
}
function actView(id){
  if(inDash("act", id)) return dashView("act", id);
  const a = acts.find(x=>x.id===id), b = bars[a.bar], tab = s.atab==="reviews" ? "reviews" : "schedule", g = agg(aRev(id));
  return `<button class="back" data-back>← Back</button>${manageCard("act", id)}${a.test ? TESTNOTE : ""}${bannerTop(a.banner, a.name)}
  <div style="display:flex;gap:14px;align-items:center">${thumbBtn(a.name,88)}<div><h1 style="font-size:26px">${bizNm("act", id, a.name)}</h1>${bizTag("act", id)}<p>${a.act}</p><p><span class="tag" style="font-size:20px">${g ? g.avg.toFixed(1) : "–"}</span> ${g ? `<button class="lnk muted" data-allrev="act|${esc(id)}">from ${g.n}${g.n===1 ? " review" : " reviews"} ›</button>` : `<span class="muted">no reviews yet</span>`}</p></div></div>
  ${profileActions("act", id, a.name)}${tagsRow("act", id)}
  ${bizLevelCard("act", id)}
  ${canManage("act", id) ? "" : actOwnerCard(id)}
  ${actBio(a)}
  ${linksCard(a.links)}
  ${b ? `<div class="card"><h3>Plays at</h3><button class="card${bgCls(b.banner)}" data-bar="${a.bar}" style="${bgCss(b.banner).slice(1)}"><h3>${b.name}</h3><p class="muted">${whenOf(a)}</p></button></div>` : ""}
  <div class="seg"><button data-atab="schedule" class="${tab==="schedule"?"on":""}">Schedule</button><button data-atab="reviews" class="${tab==="reviews"?"on":""}">Reviews</button></div>
  ${tab==="reviews" ? actRatingsCard(a.id) : pcalHtml("a:"+a.id) + foldCard("a:"+a.id+":sched", "Schedule", true, `${a.slot?`<p class="muted">Regular slot: ${a.slot}</p>`:""}${showsHtml(a.id)}`)}${reportHtml("act", id, a.name)}${disputeHtml("act", id)}`;
}
function taxiOwnerCard(k){
  const adm = isAdm() && s.town[k]!=="verified", st = adm ? "verified" : s.town[k];
  const badge = adm && claimedByOther("t",k) ? verifiedBadge("This taxi profile is claimed and verified by its owner") : "";
  if(st!=="verified" && claimedByOther("t",k)) return verifiedBadge("This taxi profile is claimed and verified by its owner");
  if(st!=="verified") return `<div class="card"><h3>Run this taxi firm?</h3><p class="muted">Verified owners can keep the phone number, opening hours, pictures and links up to date here.</p>${st==="pending" ? `<p class="muted">Your claim is saved and waiting for verification.</p><button data-town="claim">🔑 I have a verification code</button>` : `<button data-town="claim">${s.acct ? "Claim this taxi profile" : "Sign in to claim this taxi profile"}</button>`}</div>`;
  const key = "t:"+k, o = otState(key); if(o.tab!=="stats") o.tab = "edit";
  let body;
  if(o.tab==="stats") body = insightsHtml("taxi", k); else { if(!s.ed || s.ed.key!==key) startEdit(key,"taxi",k); body = editForm(key,"taxi"); }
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
  ${near.length ? `<div class="card"><h3>Bars within a short walk</h3>${near.map(([b,m])=>`<button class="lnk" data-bar="${b}" style="display:block">${bars[b].name}<span class="muted" style="font-weight:400"> · ${mTxt(m)}, ${walkTxt(m)}</span></button>`).join("")}</div>` : ""}
  <p class="muted">${x.level}. Source: ${x.source}. Position is approximate. Not for navigation.</p>${reportHtml("taxi", k, x.name)}${disputeHtml("taxi", k)}`;
}
Object.assign(NOTES, {claimTaxi: ["Claiming a taxi profile", "Your claim is saved and waiting for verification. An admin will check it with the phone number or email on your firm’s own website before the owner tools are unlocked."]});
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-town]"); if(!b || s.view!=="taxi") return;
  if(!s.acct){ goLogin(); return; }
  if(claimedByOther("t", s.id)){ s.note = "claimedOther"; render(true); return; }
  doClaim("taxi", s.id);
});
/* ===== Collapsible sections (native details/summary, open state kept between re-renders) ===== */
s.fold = {};
const foldCard = (key, title, openByDefault, body) => { const o = key in s.fold ? s.fold[key] : openByDefault;
  return `<details class="card fold" data-fold="${key}" ${o ? "open" : ""}><summary><h3>${title}</h3><span class="chev" aria-hidden="true">▾</span></summary>${body}</details>`; };
app.addEventListener("toggle", e=>{ const d = e.target; if(d && d.dataset && "fold" in d.dataset && d.isConnected) s.fold[d.dataset.fold] = d.open; }, true);
// A plain collapsible block (not a card) whose open state is kept between re-renders
const foldBox = (key, openByDefault, summary, body, cls) => { const o = key in s.fold ? s.fold[key] : openByDefault;
  return `<details class="foldbox ${cls || ""}" data-fold="${key}" ${o ? "open" : ""}><summary>${summary}<span class="chev" aria-hidden="true">▾</span></summary>${body}</details>`; };
// Achievements as collapsible sections and categories, with how many are unlocked in each
function achSections(groups, tile, isOn, keyPre, subs){
  return [["month","🔁 Repeatable", subs.month],["life","🏛️ Lifetime", subs.life]].map(([per, h, sub])=>{
    const gs = groups.filter(g=>g[0]===per), all = gs.flatMap(g=>g[2]), won = all.filter(x=>isOn(x[0])).length;
    return foldBox(keyPre + "-" + per, true, `<h3 class="ach-sec">${h} <span class="muted ach-cnt">${won} of ${all.length}</span></h3>`, `<p class="muted">${sub}</p>`
      + gs.map(([, g, list])=>foldBox(keyPre + "-" + per + "-" + g, false, `<h4 class="ach-g">${g} <span class="muted ach-cnt">${list.filter(x=>isOn(x[0])).length} of ${list.length}</span></h4>`, `<ul class="ach-grid">${list.map(tile).join("")}</ul>`, "ach-cat")).join(""), "ach-per");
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
  s.cm[id] = error ? [] : (data || []);
  if(s.view==="show") render(true);
}
function mayPost(e){
  const out = [];
  if(s.owner[e.bar]==="verified") out.push({v:"bar:"+e.bar, kind:"venue", id:e.bar, name:bars[e.bar].name, role:"Venue owner"});
  actsOf(e).forEach(id => { if(s.aown[id]==="verified"){ const a = acts.find(x=>x.id===id); if(a) out.push({v:"act:"+id, kind:"act", id, name:a.name, role:"Performer"}); } });
  return out;
}
const cmWhen = t => new Date(t).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
function showView(key){
  const e = events.find(x=>x._k===key), back = `<button class="back" data-back>← Back</button>`;
  if(!e) return back + `<div class="card"><h2>This show is no longer scheduled</h2><p class="muted">It may have been cancelled by the venue or the performer.</p></div>`;
  const b = bars[e.bar], who = actsOf(e), st = e.date<TODAY ? "Past show" : e.date===TODAY ? "Today" : "Upcoming";
  const can = mayPost(e), sd = s.sd, cms = s.cm[e.id];
  if(sd.desc===null) sd.desc = unesc(e.desc);
  if(!can.some(c=>c.v===sd.as)) sd.as = can[0] ? can[0].v : "";
  const banner = evPic(e) ? `<div class="banner" style="background:url(${evPic(e)}) center/cover" role="img" aria-label="Picture for ${esc(unesc(e.title))}"></div>` : ""; // no picture (and no bar logo): show nothing rather than a big empty box
  const notes = !cms ? `<p class="muted">Loading comments…</p>` : cms.length ? cms.map(n=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:4px"><span><b>${esc(n.author_name)}</b> <span class="tag">${n.as_kind==="venue" ? "Venue owner" : "Performer"}</span> <span class="muted">${cmWhen(n.created_at)}</span></span><span>${esc(n.body).replace(/\n/g,"<br>")}</span>${s.acct && n.user_id===s.acct.id ? `<button data-shw="del" data-v="${n.id}">Delete my comment</button>` : ""}</div>`).join("") : `<p class="muted">No comments yet.</p>`;
  const manage = can.length || isAdm() ? `<div class="card"><h3>Manage this show</h3>${!can.length ? ADMNOTE : ""}${e.date>=TODAY ? updSection(e) : ""}
    <label class="fl">Picture</label><div style="display:flex;gap:10px;flex-wrap:wrap"><input type="file" accept="image/*" data-shpic aria-label="Choose a picture for this show">${e.pic ? `<button data-shw="rmpic">Remove picture</button>` : ""}</div><p class="muted">The picture is saved straight away and shown publicly for this date. Without one, the performer’s banner or profile picture is used, or else the bar’s.</p>
    <label class="fl" for="sh-desc">About this show</label><textarea id="sh-desc" data-shd="desc" rows="4" maxlength="600" placeholder="What can people expect?">${esc(sd.desc)}</textarea><button class="cta" data-shw="savedesc" style="margin-top:8px" ${sd.busy ? "disabled" : ""}>Save</button>
    ${can.length ? `<label class="fl" for="sh-as">Post a comment as</label><select id="sh-as" data-shd="as">${can.map(c=>`<option value="${c.v}" ${sd.as===c.v?"selected":""}>${esc(c.name)} (${c.role})</option>`).join("")}</select>
    <textarea id="sh-text" data-shd="text" rows="3" maxlength="500" aria-label="Comment" placeholder="e.g. Doors at 8, requests welcome" style="margin-top:8px">${esc(sd.text)}</textarea>${sd.err ? `<p role="alert" style="color:var(--accent)">${sd.err}</p>` : ""}<button class="cta" data-shw="post" style="margin-top:8px" ${sd.busy ? "disabled" : ""}>Post comment</button>` : sd.err ? `<p role="alert" style="color:var(--accent)">${sd.err}</p>` : ""}</div>` : `<p class="muted">The venue owner and performers can add a picture, details and comments here once they’re verified.</p>`;
  return `${back}${banner}<p class="tag" style="margin-top:12px">${st}</p><h1 style="font-size:26px">${e.title}</h1>
  <div class="card"><h3>Details</h3><p><b>${fmt(e.date)}</b> · ${e.time}</p><p><button class="lnk" data-bar="${e.bar}">${b.name}</button><br><span class="muted">${b.area}</span></p>${who.length ? `<div class="chips">${who.map(a=>`<button data-act="${a}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>` : ""}${e.desc ? `<p style="margin-top:10px">${e.desc.replace(/\n/g,"<br>")}</p>` : `<p class="muted" style="margin-top:10px">${showSource(e, b)}</p>`}${e.upd ? `<p role="note" style="margin-top:10px;padding:10px 12px;border:2px solid var(--accent);border-radius:12px"><span aria-hidden="true">📣</span> <b>Update:</b> ${e.upd}${e.updAt ? ` <span class="muted">(${cmWhen(e.updAt)})</span>` : ""}</p>` : ""}${e.date<TODAY ? `<p class="muted">How it went: ${howItWent(e)}</p>` : ""}<div class="chips" style="margin-top:10px">${goingBtn(e)}${myCalBtn(e)}${planShowBtn(e)}${shareBtn("show", e._k)}${calBtn(e)}</div>${!evPast(e) ? `<p class="muted">“Going” reminds you an hour before it starts, and only the number going is shown, never who. “My calendar” saves it privately to the calendar on your account page. “Export” copies it to your phone’s own calendar.</p>` : ""}</div>
  <div class="card"><h3>Comments from the venue and performers</h3><p class="muted">Only the venue owner and performers can post here. Everyone can read.</p>${notes}</div>${manage}${e.id ? reportHtml("show", e.id, e.title) : ""}`;
}
// Shows with no description say where their details came from instead
function showSource(e, b){
  const s0 = e.src || "", site = /^https?:\/\//.test(b.site || "") ? ` (<a href="${esc(b.site)}" target="_blank" rel="noopener">${esc(b.site.replace(/^https?:\/\/(www\.)?/,"").replace(/\/$/,""))}</a>)` : "";
  const from = s0==="venue website" ? `${b.name}’s own website${site}`
    : s0==="facebook page" ? `${b.name}’s Facebook page`
    : s0==="owner" || s0==="bar_confirmed" ? `${b.name}, posted in the app by the bar`
    : s0==="act" || s0==="act_confirmed" ? `the act, posted in the app${s0==="act_confirmed" ? " and confirmed by the bar" : ""}`
    : s0==="admin" ? "the Cyprus Nights team"
    : s0 ? esc(s0) : "a public listing";
  return `No description yet. These details come from ${from}. Check with the venue before you go.`;
}
// Saves the show's description and picture; reloads the schedule so every list shows the change
async function saveShow(ev, desc, pic){
  const {error} = await rpc("save_show_details", {p_event:ev.id, p_descr:desc, p_pic_url:pic || null});
  if(error){ s.sd.err = toolErr(error); return false; }
  await reloadEvents(); return true;
}
app.addEventListener("click", async e=>{
  const t = e.target.closest("[data-show]");
  if(t){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "show"; s.id = t.dataset.show; s.sd = {as:"", text:"", desc:null, err:""}; const ev = events.find(x=>x._k===s.id); render(false); if(ev) loadComments(ev.id); return; }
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
    catch(err){ console.error("upload failed", err); s.sd.err = "The picture couldn’t be uploaded. Please try again or choose another picture."; }
    s.sd.busy = false; if(s.view==="show") render(true);
  }; im.src = rd.result; };
  rd.readAsDataURL(t.files[0]);
});

/* ===== Sign-in (Supabase Auth, Google) ===== */
// The publishable key is meant to be public: what it can read or change is limited by row-level security in the database.
const SB_URL = "https://wisabofypanacfgxlcmf.supabase.co", SB_KEY = "sb_publishable_rnl0rl80fLXWqsY_6PmlfQ_7H6kMAmU";
const sb = window.supabase ? window.supabase.createClient(SB_URL, SB_KEY) : null;
const pubName = a => a ? (a.username || "") : ""; // the public display name (migration 039); real names stay private
function acctFrom(u){
  if(!u) return null;
  // Only the display name (username) is ever shown. We don't read a name or email from Google, Facebook or X.
  return {id:u.id, provider:(u.app_metadata || {}).provider || "google", name:"", sub:"", owner:{}, aown:{}, town:{}};
}
/* ----- reviews and claims, saved in Supabase ----- */
const revFromRow = x => { const mm = x.visit_minute==null ? 1200 : x.visit_minute, h = Math.floor(mm/60), m = mm%60;
  return {id:x.id, kind:x.kind, key:x.target_id, bar:x.venue_id, date:x.visit_date || String(x.created_at || "").slice(0,10), h, m, dur:x.visit_minutes || 60, auto:x.visit_auto===true, slot:slotOf(h),
    rating:+x.rating, aspects:x.aspects || null, text:x.body || "", user:x.shown_as==="name" && x.author_name ? x.author_name : "A Cyprus Nights member", ts:Date.parse(x.created_at) || 0, edited:!!x.edited_at}; };
async function loadReviews(){
  if(!sb) return;
  const {data, error} = await sb.from("reviews").select("*").order("created_at", {ascending:false}).limit(5000);
  if(error){ console.error("reviews failed", error); return; }
  reviews.length = 0;
  data.forEach(x=>{ if(x.venue_id && !bars[x.venue_id]) return; if(x.kind==="act" && !acts.some(a=>a.id===x.target_id)) return; reviews.push(revFromRow(x)); });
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
const CLAIMERR = {claimed_by_other:"claimedOther"};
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
function ownCodeHtml(kind, id){
  if(!s.acct) return "";
  const key = kind + ":" + id, o = s.ocu && s.ocu.key===key ? s.ocu : null;
  return `<details class="ocu" data-ocu-key="${esc(key)}" style="margin-top:10px"${o || s.ocuOpen===key ? " open" : ""}><summary>I have a verification code</summary>
    <p class="muted">If Cyprus Nights gave you a code for this ${kind==="act" ? "act" : "business"}, enter it here to be verified straight away.</p>
    <label for="ocu-${esc(id)}">Verification code</label><input id="ocu-${esc(id)}" data-ocu-in="${kind}" value="${o ? esc(o.code) : ""}" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="OWNER-XXXXXX">
    ${o && o.err ? `<p class="un-bad" role="alert">${esc(o.err)}</p>` : ""}
    <button class="cta" data-ocu="${kind}:${esc(id)}" style="margin-top:8px"${o && o.busy ? " disabled" : ""}>${o && o.busy ? "Checking…" : "Verify me"}</button></details>`;
}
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
const CLAIM_APPLY_ERR = {need_how:"Please tick at least one way we can check it’s you.", need_note:"Please explain in the box how else we can check it’s you.", claimed_by_other:"Someone else is already the verified owner. If that’s wrong, tell us through ⚑ Report a problem.", beta_code_required:"You need a beta invite code first. Open your account page to enter it."};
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
async function doClaim(kind, key, purge){
  if(!sb || !s.acct){ goLogin(); return; }
  if(purge){ const {error} = await sb.rpc("delete_my_reviews_for", {p_kind:kind, p_target:key}); if(error){ s.note = "claimErr"; render(true); return; } }
  const {error} = await sb.rpc("claim_profile", {p_kind:kind, p_target:key});
  if(error){ s.note = CLAIMERR[(error.message || "").trim()] || "claimErr"; if(purge) await loadReviews(); render(true); return; }
  (kind==="venue" ? s.owner : kind==="taxi" ? s.town : s.aown)[key] = "pending";
  if(purge){ purgeOwnReviews(kind, key); s.note = "reviewsRemoved"; } else s.note = kind==="venue" ? "claimBar" : kind==="taxi" ? "claimTaxi" : "claimAct";
  render(true);
}
const REVERR = {beta_code_required:"Please enter your beta invite code first.", username_required:"Please choose a display name first (on your account page). Reviews always show your display name.", sign_in_required:"Please sign in again to leave a review.", own_profile:"You can’t review a profile you own or have claimed.", already_reviewed:"You’ve already left this review for this visit.", not_verified:"This visit hasn’t been verified, so it can’t be reviewed.", visit_expired:"Verified stays can only be reviewed for 7 days, and this one has expired.", act_not_on:"This act wasn’t on here on the night of your visit, so it can’t be reviewed.", bad_visit_date:"This visit was too long ago to review.", unknown_venue:"This venue isn’t in our database yet, so it can’t be reviewed.", unknown_act:"This act isn’t in our database yet, so it can’t be reviewed."};

/* ===== Notifications as pop-ups, with a celebration for good news ===== */
// Each unread notification pops up once on this phone. Good news gets sound, a buzz and confetti:
// hearts if it's about a favourite, crowns if you're a Regular there. Achievements already have their own pop-up.
const VPOP_GOOD = {new_deal:"deal", regular_perk:"deal", regular_thanks:"deal", bar_of_month:"big", biz_achievement:"big", claim_verified:"big", streak:"good", mission:"good", challenge:"good",
  new_follower:"good", plan_invite:"good", plan_joined:"good", new_show:"good", show_update:"good", show_reminder:"good", review_reply:"good", report_card:"good", taxi_recommended:"good", weekly_recap:"good", booking_reply:"good", act_added_own:"good"};
const VPOP_ICON = {new_deal:"🎉", regular_perk:"👑", regular_thanks:"👑", bar_of_month:"🏆", biz_achievement:"🏅", claim_verified:"✅", streak:"🔥", streak_frozen:"🧊", mission:"🎯", challenge:"🎯",
  new_follower:"💛", plan_invite:"🗓", plan_joined:"🗓", plan_updated:"🗓", plan_deleted:"🗓", new_show:"🎶", show_update:"🎶", show_reminder:"⏰", review_reply:"💬", report_card:"📊", taxi_recommended:"🚕",
  admin_message:"📣", going_cancelled:"😕", show_cancelled:"😕", deal_ended:"⌛", venue_closed:"🚪", claim_declined:"🏷", booking_request:"📩", booking_reply:"📩", new_report:"⚑", safety_flag:"🛡"};
s.vpop = null; s.myRegs = new Set();
async function loadMyRegs(){ if(!sb || !s.acct){ s.myRegs = new Set(); return; } const {data, error} = await sb.rpc("my_regular_bars"); if(!error) s.myRegs = new Set(data || []); }
const vpopSeenKey = () => "cn-vpop-" + (s.acct ? s.acct.id : "");
function vpopSeen(){ try{ return new Set(JSON.parse(localStorage.getItem(vpopSeenKey()) || "[]")); }catch(err){ return new Set(); } }
function vpopMark(id){ const seen = vpopSeen(); seen.add(id); localStorage.setItem(vpopSeenKey(), JSON.stringify([...seen].slice(-300))); }
function vpopNext(){
  if(!s.acct || s.vpop || !s.vnotes.length) return null; const seen = vpopSeen();
  return s.vnotes.slice().reverse().find(n=>!seen.has(n.id) && n.kind!=="achievement" && Date.now() - Date.parse(n.created_at) < 14*864e5) || null;
}
function vpopHtml(){
  const n = s.vpop; if(!n) return "";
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
  const n = vpopNext(); if(!n) return;
  s.vpop = n; vpopMark(n.id); render(true); setTimeout(()=>vpopCelebrate(n), 120);
}
const vpopRender0 = render;
render = function(keep){ vpopRender0(keep); try{ vpopWatch(); }catch(err){} };
app.addEventListener("click", e=>{ const b = e.target.closest('[data-vpop="later"]'); if(!b) return; s.vpop = null; render(true); });
const PROVNAME = {google:"Google", facebook:"Facebook", twitter:"X"};
Object.assign(s, {acct:null, cc:null});
app.addEventListener("input", e=>{ const t = e.target; if(!t.dataset || !("cslide" in t.dataset) || +t.value<98 || !s.cc) return; const c = s.cc; s.cc = null; render(true); doClaim(c.kind, c.key, true); });
app.addEventListener("change", e=>{ const t = e.target; if(t.dataset && "cslide" in t.dataset && +t.value<98) t.value = 0; });
app.addEventListener("click", e=>{ if(e.target.closest("[data-cc]")){ s.cc = null; render(true); } });
const ownsBar = k => !!s.acct && !!s.owner[k];
const ownsAct = id => !!s.acct && !!s.aown[id];
const ownRevCount = (kind, key) => s.acct ? reviews.filter(x=>x.uid===s.acct.id && x.kind===kind && x.key===key).length : 0;
function ccHtml(){
  const c = s.cc; if(!c || !s.acct) return ""; const n = ownRevCount(c.kind,c.key), nm = c.kind==="venue" ? bars[c.key].name : acts.find(x=>x.id===c.key).name;
  return `<div class="modal" role="dialog" aria-modal="true" aria-label="Delete your reviews to claim"><div class="card"><h3>Delete your reviews to claim ${nm}</h3><p>You’ve left ${n} review${n===1?"":"s"} for ${nm}. To claim it you must delete ${n===1?"it":"all of them"} first. Reviews from people connected to a profile are biased, so they aren’t accepted, and you can’t review a profile you own.</p><p class="muted">This can’t be undone. If you don’t want to delete ${n===1?"it":"them"}, keep your review${n===1?"":"s"} and don’t claim the profile.</p><div class="slidebox"><span>Slide to delete my reviews and continue</span><input type="range" class="slide" min="0" max="100" value="0" data-cslide aria-label="Slide to delete my reviews and continue claiming"></div><button data-cc="cancel">Keep my reviews, don’t claim</button></div></div>`;
}
function purgeOwnReviews(kind, key){
  let n = 0;
  for(let i=reviews.length-1;i>=0;i--){ const x = reviews[i]; if(x.uid && s.acct && x.uid===s.acct.id && x.kind===kind && x.key===key){ reviews.splice(i,1); n++; } }
  _ri.n = -1;
  if(n){
    NOTES.reviewsRemoved = ["Your earlier reviews were removed", `You had left ${n} review${n===1?"":"s"} for ${esc(kind==="venue" ? bars[key].name : acts.find(x=>x.id===key).name)}, and ${n===1?"it has":"they have"} been removed. Reviews from people connected to a profile are biased, so they aren’t accepted. You can’t review a profile you own.<br><br><span class=\"muted\">${kind==="venue" ? NOTES.claimBar[1] : NOTES.claimAct[1]}</span>`];
    s.notes.push({id:"n"+Date.now().toString(36)+kind, to:"acct:"+s.acct.id, text:`${n} of your reviews of ${esc(kind==="venue" ? bars[key].name : acts.find(x=>x.id===key).name)} were removed because you claimed that profile. Biased reviews aren’t accepted, and you can’t review a profile you own.`});
  }
  return n;
}
const isBarClaimed = k => !!(bars[k] && bars[k].claimedBy);
const isActClaimed = id => !!ACT_CLAIMED[id];
const claimedByOther = (kind, id) => { const by = kind==="b" ? bars[id] && bars[id].claimedBy : kind==="t" ? taxis[id] && taxis[id].claimedBy : ACT_CLAIMED[id]; return !!by && (!s.acct || by!==s.acct.id); };
function setAcct(a){ if(!a || !s.acct || a.id !== s.acct.id){ s.beta = null; s.bc = null; s.ids = null; s.idsAsk = null; s.demo = undefined; s.demoF = null; s.pushAsk = "wait"; s.favSt = null; } s.acct = a; s.owner = a ? a.owner : {}; s.aown = a ? a.aown : {}; s.town = a ? a.town : {}; s.ed = null; s.cx = null; if(!a) s.reqs = []; }
function goLogin(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "login"; render(false); }
// The header keeps Get home and the account in view; everything else lives in the Menu so pages start near the top
const menuBtn = () => `<button class="hbtn menubtn${s.menuOpen ? " on" : ""}" data-hmenu aria-expanded="${!!s.menuOpen}" aria-controls="hmenu-panel"><span aria-hidden="true">${s.menuOpen ? "✕" : "☰"}</span> Menu</button>`;
const menuPanel = () => s.menuOpen ? `<div id="hmenu-panel" class="hmenu-panel" role="region" aria-label="Menu">${lbBtn()}${s.acct ? shopBtn() : ""}${IN_APP ? "" : appBtn()}${rpBtn()}${supBtn()}</div>` : "";
const acctBar = () => s.view==="login" ? "" : betaBar() + `<div class="hdr"><div class="hdr-col">${ghBtn()}${mapBtn()}${menuBtn()}</div><div class="hdr-col">${s.acct ? `<button class="hbtn acctbtn${s.acct.username && s.acct.username.length>8 ? " nm-long" : ""}" data-acct="acct" aria-label="Your account${s.acct.username ? ": " + esc(s.acct.username) : ""}">${thumbSpan(s.acct.username || "?",24)}<span class="acct-nm${s.acct.username && s.acct.username.length>12 ? " nm-s" : s.acct.username && s.acct.username.length>8 ? " nm-m" : ""}">${s.acct.username ? nameFr(esc(s.acct.username), s.pp && s.pp.frame, s.pp && s.pp.style) : "My account"}</span></button>` : `<button class="hbtn" data-acct="open">Sign in</button>`}${bizBtn()}${admBtn()}${IN_APP ? appBtn() : ""}</div></div>` + menuPanel();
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
  const {data, error} = await sb.rpc("follower_counts");
  if(error){ console.error("follower counts failed", error); return; }
  FCOUNT = {}; (data || []).forEach(r=>{ FCOUNT[r.kind + ":" + r.target_id] = Number(r.n); });
  if(s.view==="bar" || s.view==="act") render(true);
}
const fcText = key => { const n = FCOUNT[key] || 0; return n ? `<b>${n}</b> ${n===1 ? "follower" : "followers"}` : "No followers yet"; };
async function loadFollows(){
  if(!sb || !s.acct){ s.follows = new Set(); return; }
  const {data} = await sb.from("follows").select("kind,target_id");
  s.follows = new Set((data || []).map(f=>f.kind + ":" + f.target_id));
}
function followBtn(kind, id){
  const on = s.follows.has(kind + ":" + id), what = kind==="venue" ? "this bar" : "this act";
  return `<p class="muted" style="margin:10px 0 0">${fcText(kind + ":" + id)}</p><div class="chips" style="margin:6px 0 10px"><button data-follow="${kind}" data-id="${esc(id)}" class="${on ? "on" : "cta"}" aria-pressed="${on}">${on ? "✓ Following" : "＋ Follow"}</button><span class="muted">${on ? `You’ll get a notification when ${what} adds a show. Tap to unfollow.` : `Get a notification when ${what} adds a show.`}</span></div>`;
}
function followingCard(){
  const list = [...s.follows].map(f=>{ const i = f.indexOf(":"), kind = f.slice(0,i), id = f.slice(i+1); return {kind, id}; })
    .filter(f=>f.kind==="venue" ? bars[f.id] : acts.some(a=>a.id===f.id))
    .map(f=>({...f, name: f.kind==="venue" ? bars[f.id].name : acts.find(a=>a.id===f.id).name}))
    .sort((a,b)=>a.name.localeCompare(b.name));
  return `<div class="card"><h3>Following</h3>${list.length ? list.map(f=>`<div class="row" style="align-items:center;gap:10px"><button class="card" style="flex:1;margin:0" ${f.kind==="venue" ? `data-bar="${f.id}"` : `data-act="${f.id}"`}><b>${f.name}</b><br><span class="muted">${f.kind==="venue" ? "Bar · " + bars[f.id].area : "Act"}</span></button><button data-follow="${f.kind}" data-id="${esc(f.id)}" aria-pressed="true" aria-label="Unfollow ${esc(f.name)}" style="flex:none;height:auto;align-self:center">Unfollow</button></div>`).join("") : `<p class="muted">You’re not following anyone yet. Open a bar or an act and choose “Follow” to hear when they add a show.</p>`}</div>`;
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
  const {data} = await sb.from("profiles").select("prefs,needs,dislikes,refuses,like_districts,dislike_districts,username,on_leaderboard,show_regular,journey_vis").eq("id", s.acct.id).maybeSingle();
  if(data && s.acct){ s.acct.username = data.username || ""; s.acct.onLb = data.on_leaderboard !== false; s.acct.showReg = !!data.show_regular; s.acct.journeyVis = data.journey_vis || "friends"; s.acct.needUsername = !data.username; }
  loadDemo();
  s.prefs = new Set((data && data.prefs) || []); s.needs = new Set((data && data.needs) || []);
  s.dislikes = new Set((data && data.dislikes) || []); s.refuses = new Set((data && data.refuses) || []);
  s.ldist = new Set((data && data.like_districts) || []); s.ddist = new Set((data && data.dislike_districts) || []);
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
  return `<button class="back" data-back>← Back</button><div style="display:flex;gap:14px;align-items:center">${a.username ? thumbSpan(a.username, 72) : `<span class="thumb" style="width:72px;height:72px;font-size:36px;display:flex;align-items:center;justify-content:center" aria-hidden="true">🙂</span>`}<div><h1 style="font-size:24px">${a.username ? whoNm(a.username, {link:false}) : "Welcome!"}</h1>${a.username ? `<p class="muted">Your display name. <button class="lnk" data-un="change">Change it</button></p><p><button data-member="${esc(a.username)}" data-mas="stranger">👁 See how others see me</button></p>` : `<p class="muted">Pick a display name. It’s what others see on reviews and leaderboards, never your real name.</p><p><button class="cta" data-un="pick">Pick your display name</button></p>`}<p class="muted">Signed in with ${PROVNAME[a.provider] || a.provider || "Google"}</p></div></div>
  ${ntHtml("acct:"+a.id)}
  ${acctFold("passport", passportCard())}
  ${acctFold("cal", myCalCard(), true)}
  ${acctFold("notes", vnotesHtml())}
  ${acctFold("plans", plansCard())}
  ${acctFold("joined", joinedCard())}
  ${acctFold("prefs", prefsCard())}
  ${demoCard()}
  ${acctFold("favs", favsCard())}
  ${acctFold("friends", friendsCard())}
  ${acctFold("journey", journeyPrivacyCard())}
  ${acctFold("following", followingCard())}
  ${acctFold("push", pushCard())}
  ${acctFold("fx", fxCard())}
  ${acctFold("links", idsCard())}
  ${pend ? `<p class="muted">${pend} claim${pend===1?"":"s"} waiting for verification. Once approved, it appears under 💼 Management at the top of the page.</p>` : ""}
  <div class="chips"><button class="cta" data-acct="out">Sign out</button></div>`;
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
  if(!linkResult(null)){ NOTES.ownerSaved = ["Signed in", s.acct.username ? `You’re signed in as ${esc(s.acct.username)}.` : "You’re signed in."]; s.note = "ownerSaved"; }
  return true;
}
if(sb) sb.auth.onAuthStateChange((ev, session) => {
  const u = session ? session.user : null;
  if(session && session.provider_token && (sessionStorage.getItem("cn-fbverify") || sessionStorage.getItem("cn-fbimport"))){ const tok = session.provider_token; setTimeout(()=>fbTokenBack(tok), 300); }
  if((s.acct ? s.acct.id : null) === (u ? u.id : null)) return;
  setTimeout(() => { // run outside the auth callback, as the Supabase docs advise
    setAcct(acctFrom(u));
    if(u) afterSignIn(); else if(s.view==="acct"){ s.view = null; s.stack = []; }
    if(!u && s.tab==="admin") s.tab = "map";
    render(false);
    Promise.all([welcomeAfterLogin(), markMine(), loadClaims(), loadVNotes(), loadMyRegs(), loadBeta(), loadAdminFlag(), loadReqs(), loadFollows(), loadVisits(), loadReminders(), loadGoing(), loadFavs(), loadMyCal(), loadPlans(), loadJoined(), loadPrefs(), syncPush().then(()=>{ if(s.pushAsk==="wait") s.pushAsk = "show"; }), loadPassport(), loadMission(), loadCollection()]).then(()=>{ if(localStorage.getItem("cn-welcome-go")){ localStorage.removeItem("cn-welcome-go"); s.wantPassport = true; } if(s.wantPassport){ s.wantPassport = false; openPassport(); } render(true); });
  }, 0);
});
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-acct]"); if(!t) return; const v = t.dataset.acct;
  if(v==="open") goLogin();
  else if(v==="google" || v==="facebook" || v==="twitter") googleSignIn(t, v);
  else if(v==="acct"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "acct"; render(false); syncPush().then(()=>{ if(s.view==="acct") render(true); }); } // check the device again, in case notifications were allowed or blocked elsewhere
  else if(v==="out"){ t.disabled = true; pushUnlink().finally(()=>{ setAcct(null); s.stack = []; s.view = null; render(false); if(sb) sb.auth.signOut(); }); } // this device stops getting this account's notifications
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
  const lim = ownsItem("photos:4") ? 4 : ownsItem("photos:1") ? 1 : 0, pics = f.pics || [];
  const photoBox = lim ? `<div class="rf-ph"><p style="margin:12px 0 6px"><b>📷 Photos</b> <span class="muted">(${lim===1 ? "1 photo" : "up to 4"})</span></p>${pics.length ? `<span class="rph">${pics.map((u,i)=>`<span class="rph-i"><img src="${u}" alt="Photo ${i+1} you’re adding"><button class="lnk" data-rev="unpic" data-i="${i}" aria-label="Remove photo ${i+1}">Remove</button></span>`).join("")}</span>` : ""}${pics.length < lim ? `<label class="fl" for="rf-pics">${pics.length ? "Add another photo" : lim===1 ? "Add a photo" : "Add photos"}</label><input type="file" id="rf-pics" data-revpics accept="image/jpeg,image/png,image/webp" ${lim>1 ? "multiple" : ""}>` : ""}<p class="muted">Photos show with your review for everyone to see. Please only post photos of the place and the night, not of people who haven’t agreed.</p></div>`
    : `<p class="muted" style="margin-top:12px">📷 Want to add photos? Unlock photo uploads in the points shop: 250 points for one photo per review, then 1,000 points for up to 4.</p>`;
  const vd = f.video;
  const videoBox = ownsItem("video") ? `<div class="rf-ph"><p style="margin:12px 0 6px"><b>🎬 Video</b> <span class="muted">(1 video, up to 20 seconds)</span></p>${vd ? `<span class="rvd"><video src="${vd.url}" controls playsinline preload="metadata" aria-label="The video you’re adding"></video><span class="muted">${vd.secs.toFixed(1)} seconds</span><button class="lnk" data-rev="unvid" aria-label="Remove the video">Remove</button></span>` : `<label class="fl" for="rf-vid">Add a video</label><input type="file" id="rf-vid" data-revvid accept="video/mp4,video/quicktime,video/webm">`}<p class="muted">Up to 20 seconds and 50 MB. If your phone’s video is too big, record at a lower quality (1080p rather than 4K). Videos show with your review for everyone to see; please only film the place and the night, not people who haven’t agreed.</p></div>` : "";
  let body;
  const v = s.visits.find(x=>x.id===f.vid), vTxt = v ? `${dayTxt(v.start)}, ${hm(v.start)}–${hm(v.conf)}` : "";
  if(f.step==="visit"){
    const rv = reviewable(f.k);
    body = `<h3>Which visit are you reviewing?</h3><p class="muted">${b.name}. These are your verified stays. Each one can be reviewed for 7 days.</p>${rv.length ? rv.map(x=>`<button class="card" data-rev="visit" data-id="${x.id}" style="text-align:left"><b>${dayTxt(x.start)}, ${hm(x.start)}–${hm(x.conf)}</b><br><span class="muted">Review by ${dayTxt(x.exp)}${x.venueDone ? " · venue already reviewed" : ""}</span></button>`).join("") : `<p>You don’t have a verified stay here left to review.</p>`}<button data-rev="close">Cancel</button>`;
  }
  else if(f.step==="choose") body = `<h3>What would you like to review?</h3><p class="muted">${b.name} · your visit on ${vTxt}</p>${v && v.venueDone ? (myVenueRev(f.k) ? `<button data-revedit="${esc(myVenueRev(f.k).id)}">✏️ Edit your venue review</button><p class="muted">You’ve reviewed the venue for this visit. You can change it for 7 days after posting.</p>` : `<button disabled>Venue (already reviewed for this visit)</button>`) : `<button class="cta" data-rev="venue">Venue</button>`}<button class="cta" data-rev="ent">Entertainment</button><button data-rev="vback">Back</button>`;
  else if(f.step==="ent"){
    const ta = v ? visitActs(v).filter(a=>!v.actsDone.includes(a)) : [];
    if(!ta.length) body = `<h3>Entertainment</h3><p>${v && visitActs(v).length ? "You’ve already reviewed the entertainment for this visit." : `There was no scheduled entertainment at ${b.name} on the night of your visit, so there’s nothing to review. You can only review shows you were here for.`}</p><button class="cta" data-rev="back">Back</button><button data-rev="close">Close</button>`;
    else body = `<h3>Rate the entertainment</h3><p class="muted">Acts on at ${b.name} on the night of your visit</p><div class="chips">${ta.map(a=>`<button data-rev="pickact" data-id="${a}" class="${f.act===a?"on":""}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>${rate("show","Overall rating of the act")}${textBox}${photoBox}${videoBox}${f.err ? `<p role="alert" class="tag">${f.err}</p>` : ""}<button class="cta" data-rev="submit">Submit review</button><button data-rev="back">Back</button>`;
  } else body = `<h3>Rate the venue</h3><p class="muted">${b.name}. Rate each part of your visit from 1 to 5.</p>${ASP.map(a=>rate(a[0],a[1])).join("")}${textBox}${photoBox}${videoBox}${f.err ? `<p role="alert" class="tag">${f.err}</p>` : ""}<button class="cta" data-rev="submit">Submit review</button><button data-rev="back">Back</button>`;
  return `<div class="modal" id="rfm" role="dialog" aria-modal="true" aria-label="Leave a review"><div class="card" id="rfc" style="max-height:88vh;overflow:auto">${body}</div></div>`;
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
  else if(v==="visit"){ f.vid = r.dataset.id; f.step = "choose"; f.r = {}; f.act = null; f.err = ""; redrawRF(); }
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
      render(false); Promise.all([loadPassport(), loadMission(), loadVNotes(), loadCollection()]).then(()=>{ if(s.view==="bar" && s.id) barExtras(s.id, true); render(true); });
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
  }catch(err){ console.error("review photos", err); toolNote("Photos not added", "Your review is saved, but its photos couldn’t be uploaded. Please check your connection."); }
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
  }catch(err){ console.error("review video", err); toolNote("Video not added", /too_long/.test((err && err.message) || "") ? "Your review is saved, but the video is longer than 20 seconds." : "Your review is saved, but the video couldn’t be uploaded. Please check your connection; videos need to be under 50 MB."); }
}
// Reads a chosen video's length in the browser before it's uploaded
const videoSecs = file => new Promise((ok, bad)=>{ const u = URL.createObjectURL(file), v = document.createElement("video"); v.preload = "metadata"; v.muted = true;
  v.onloadedmetadata = () => { const d = v.duration; if(!isFinite(d)){ v.currentTime = 1e6; v.ontimeupdate = () => { v.ontimeupdate = null; ok([v.duration, u]); }; } else ok([d, u]); };
  v.onerror = () => { URL.revokeObjectURL(u); bad(new Error("unreadable")); }; v.src = u; });
app.addEventListener("change", async e=>{
  const t = e.target; if(!t.dataset || !("revvid" in t.dataset) || !s.rf || !t.files || !t.files[0]) return;
  const f = s.rf, file = t.files[0];
  if(file.size > 50 * 1024 * 1024){ f.err = "That video is bigger than 50 MB. Try recording at a lower quality, or a shorter clip."; redrawRF(); return; }
  let got = null; try{ got = await videoSecs(file); }catch(_){ got = null; }
  if(!got || !isFinite(got[0])){ if(got) URL.revokeObjectURL(got[1]); f.err = "That video couldn’t be read. Please try an MP4 or a video from your phone’s camera."; }
  else if(got[0] > 20.5){ URL.revokeObjectURL(got[1]); f.err = `That video is ${Math.round(got[0])} seconds long. Videos can be up to 20 seconds; trim it on your phone first.`; }
  else { f.video = {file, url:got[1], secs:got[0]}; f.err = ""; }
  t.value = ""; redrawRF();
});
// Videos on reviews (unlocked with points). Anyone can see them.
const REV_VIDEOS = {};
const videoUrl = path => sb ? sb.storage.from("review-video").getPublicUrl(path).data.publicUrl : "";
async function loadRevVideos(){
  if(!sb) return;
  const {data, error} = await sb.from("review_videos").select("id,review_id,path,seconds");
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
  const f = s.rf, lim = ownsItem("photos:4") ? 4 : ownsItem("photos:1") ? 1 : 0; f.pics = f.pics || [];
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
const SCROLL_AT = {}; const pageKey = () => [s.tab, s.view || "", s.id || ""].join("|");
function render(keep){
  if(!keep && pageKey._last) SCROLL_AT[pageKey._last] = scrollY; // remember where you were on the page you’re leaving, for Back
  rpTrail();
  if(s.tab==="list") s.tab = s.ltab || "bars";
  if(LIST_TABS.includes(s.tab)) s.ltab = s.tab;
  if(s.tab==="cal"){ s.tab = "tonight"; s.tn.cal = true; } // the calendar now lives in the Events list
  document.body.classList.toggle("inner", !!s.view || !!s.pinning);
  // Keep the box you're typing in (and the phone keyboard) through background refreshes
  const ae = document.activeElement, keepF = (keep || pageKey()===pageKey._last) && ae && ae.id && app.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) ? {id:ae.id, v:ae.value, a:ae.selectionStart, b:ae.selectionEnd} : null;
  app.innerHTML = acctBar() + (s.view==="review" ? reviewView() : s.view==="leaders" ? leadersView() : s.view==="getapp" ? getAppView() : s.view==="shoppick" ? shopPickView() : s.view==="hof" ? hofView() : s.view==="shop" ? shopView() : s.view==="member" ? memberView() : s.view==="bom" ? bomView() : s.view==="add" ? addView() : s.view==="addact" ? addActView() : s.view==="bar" ? barView(s.id) : s.view==="act" ? actView(s.id) : s.view==="taxi" ? taxiView(s.id) : s.view==="show" ? showView(s.id) : s.view==="plan" ? planView() : s.view==="myplan" ? myPlanView() : s.view==="search" ? searchView() : s.view==="splan" ? sharedPlanView() : s.view==="login" ? loginView() : s.view==="acct" ? acctView() : s.view==="biz" ? bizPicker() : s.tab==="tonight" ? tonightView() : s.tab==="bars" ? barsList() : s.tab==="cal" ? calView() : s.tab==="acts" ? actsList() : s.tab==="admin" && s.acct && s.acct.admin ? adminView() : mapView()) + SITEFOOT + rfHtml() + ghHtml() + rpHtml() + noteHtml() + ccHtml() + claimFormHtml() + vpopHtml() + kyHtml() + achHtml() + achShareHtml() + rcShareHtml() + fbHtml() + (s.dirAsk ? dirAskHtml() : "") + (s.revEdit ? revEditHtml() : s.allRev ? allRevHtml() : "") + welcomeHtml() + betaHtml() + unHtml() + demoHtml();
  if(!keep){ const back = s._back && SCROLL_AT[pageKey()]; window.scrollTo(0, back || 0); } s._back = false; pageKey._last = pageKey();
  if(keepF){ const el = document.getElementById(keepF.id); if(el){ if(el.value!==keepF.v && el.type!=="file") el.value = keepF.v; try{ el.focus({preventScroll:true}); if(keepF.a!=null && el.setSelectionRange) el.setSelectionRange(keepF.a, keepF.b); }catch(_){} } }
  if(s.tab==="map" && !s.view) initMap();
  if(!keep && typeof logViewOnce==="function") logViewOnce();
}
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
const SUBSTATE = {pending:"Waiting for review", approved:"On the map", rejected:"Not added"};
function addView(){
  const back = `<button class="back" data-back>← Back</button>`, intro = `<div><h1>Add business</h1><p class="muted">Add a bar you like, or your own. Find it by name and pick it from the list of public places on OpenStreetMap.</p></div>`;
  if(!s.acct) return back + intro + `<div class="card"><p>Please sign in to add a business.</p><button class="cta" data-acct="open">Sign in</button></div>`;
  const ab = s.ab, x = ab.sel;
  const msg = ab.msg && !ab.msg.err ? `<div class="card" role="status" style="border-color:var(--accent)"><p>${ab.msg.text}</p>${ab.msg.bar && bars[ab.msg.bar] ? `<button data-bar="${ab.msg.bar}">Open ${esc(bars[ab.msg.bar].name)}</button>` : ""}</div>` : "";
  const pick = x ? `<div class="card"><h3>${esc(x.name)}</h3><p class="muted">${esc(kindName(x.kind))}${x.where ? " · " + esc(x.where) : ""}</p><p class="muted">${AUTO_KINDS.includes(x.kind) && x.key==="amenity" ? "Bars, pubs and nightclubs go on the map straight away." : "Only bars, pubs and nightclubs go on the map straight away for now, so this will wait for review."}</p>${ab.msg && ab.msg.err ? `<p role="alert" class="tag">${ab.msg.text}</p>` : ""}<div class="chips"><button class="cta" data-abadd ${ab.busy?"disabled":""}>${ab.busy ? "Adding…" : "Add to Cyprus Nights"}</button><button data-abcancel>Choose another</button></div></div>` : "";
  const pf = ab.pf, pinForm = `<div class="card"><h3>Drop a pin</h3><p class="muted">For places that aren’t on OpenStreetMap. Places added with a pin are always checked before they go on the map.</p>
    <label for="pfname">Name of the place</label><input id="pfname" data-pf="name" autocomplete="off" value="${esc(pf.name)}">
    <label for="pfkind">What kind of place is it?</label><select id="pfkind" data-pf="kind"><option value="">Choose…</option>${PIN_KINDS.map(k=>`<option value="${k[0]}" ${pf.kind===k[0]?"selected":""}>${k[1]}</option>`).join("")}</select>
    <label for="pfweb">Website (optional)</label><input id="pfweb" type="url" data-pf="website" placeholder="https://" autocomplete="off" value="${esc(pf.website)}">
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
    const {data, error} = await sb.functions.invoke("add-venue", {body:{osm_ref:x.ref}});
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
  ab.sel = null; ab.q = ""; ab.res = null; ab.state = "idle";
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
    const {data, error} = await sb.functions.invoke("add-venue", {body:{pin:{name:pf.name.trim(), kind:pf.kind, website:pf.website.trim(), lat:ab.pin.lat, lng:ab.pin.lng}}});
    if(error){ try{ code = ((await error.context.json()) || {}).error || ""; }catch(e2){} } else out = data;
  }catch(err){}
  ab.busy = false;
  if(!out){ ab.err = PINERR[code] || ADDERR[code] || "Something went wrong and the place wasn’t sent. Please try again."; render(true); return; }
  const nm = esc(out.name || pf.name);
  if(out.venue_id && !bars[out.venue_id]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", out.venue_id).maybeSingle(); if(v) addVenueRow(v); }
  ab.msg = out.status==="exists" ? {text:`${nm} is already on Cyprus Nights.`, bar:out.venue_id}
    : out.status==="already" ? {text:`You’ve already sent ${nm}. It’s waiting for review.`}
    : {text:`Thanks! ${nm} is waiting for review. Places added with a pin are always checked before they go on the map.`};
  ab.mode = "search"; ab.pf = {name:"", kind:"", website:""}; ab.pin = null; ab.err = ""; ab.q = ""; ab.res = null; ab.state = "idle";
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
    catch(err){ console.error("upload failed", err); f.busy = false; f.err = "The picture couldn’t be uploaded, so nothing was sent. Please try again or choose another picture."; render(true); return; }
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
  const {data} = await sb.from("notifications").select("id,body,kind,venue_id,act_id,event_id,plan_id,created_at").eq("read", false).in("kind", ["sched_added","sched_removed","schedule_finds","safety_flag","cancel_check","account_notice","admin_message","achievement","streak","streak_frozen","bar_of_month","biz_achievement","show_update","review_reply","weekly_summary","new_report","deal_ended","new_deal","plan_joined","plan_updated","plan_deleted","plan_invite","member_follow","show_reminder","going_cancelled","new_show","new_follower","taxi_recommended","venue_added","claim_verified","claim_declined","booking_request","booking_reply","show_cancelled","act_added","act_added_own","act_declined","claim_removed","dispute_upheld","dispute_declined","regular_perk","regular_thanks","perk_used","venue_closed","report_card"]).order("created_at", {ascending:false});
  s.vnotes = data || [];
  for(const n of s.vnotes) if(/^act_added/.test(n.kind) && n.act_id) await loadActRow(n.act_id);
  // A claim removed after a dispute: re-read the profile so it shows as unclaimed
  for(const n of s.vnotes) if(n.kind==="claim_removed" || n.kind==="dispute_upheld"){ if(n.venue_id && bars[n.venue_id]) await refreshVenue(n.venue_id); if(n.act_id && acts.some(a=>a.id===n.act_id)) await refreshAct(n.act_id); }
  if(s.vnotes.some(n=>(n.kind==="new_show" || n.kind==="show_reminder" || n.kind==="show_update") && n.event_id && !events.some(e=>e._k===n.event_id))) await reloadEvents();
  for(const n of s.vnotes) if(n.venue_id && !bars[n.venue_id]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", n.venue_id).maybeSingle(); if(v) addVenueRow(v); }
}
const vnoteBtns = n => `${n.kind==="venue_added" ? `<button class="cta" data-vn="own" data-id="${n.id}">I’m the owner</button><button data-vn="no" data-id="${n.id}">Not my business</button>` : n.kind==="act_added_own" && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="aclaim" data-id="${n.id}">Claim ${acts.find(a=>a.id===n.act_id).name}</button><button data-vn="ok" data-id="${n.id}">Not now</button>` : n.kind==="act_added" && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">Open ${acts.find(a=>a.id===n.act_id).name}</button><button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="taxi_recommended" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_follower" || n.kind==="biz_achievement" ? `${n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">Open ${acts.find(a=>a.id===n.act_id).name}</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="going_cancelled" || n.kind==="deal_ended" || n.kind==="regular_perk" || n.kind==="regular_thanks" || n.kind==="perk_used" || n.kind==="venue_closed" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="review_reply" || n.kind==="weekly_summary" ? `${n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">${n.kind==="weekly_summary" ? "Open your dashboard" : "Open " + acts.find(a=>a.id===n.act_id).name}</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">${n.kind==="weekly_summary" ? "Open your dashboard" : "Open " + esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_show" || n.kind==="show_reminder" || n.kind==="show_update" ? `${events.some(e=>e._k===n.event_id) ? `<button class="cta" data-vn="show" data-id="${n.id}">See the show</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="plan_invite" && n.plan_id ? `<button class="cta" data-vn="fplan" data-id="${n.id}">Open the plan</button>` : n.kind==="plan_joined" || n.kind==="plan_updated" ? `${n.plan_id ? `<button class="cta" data-vn="plan" data-id="${n.id}">Open the plan</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="new_deal" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">See the deal</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="sched_added" ? `${n.event_id && events.some(e=>e._k===n.event_id) ? `<button class="cta" data-vn="show" data-id="${n.id}">See the show</button>` : n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">See your page</button>` : n.act_id && acts.some(a=>a.id===n.act_id) ? `<button class="cta" data-vn="act" data-id="${n.id}">See your profile</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="sched_removed" && n.event_id ? `<button class="cta" data-sgone="cancel" data-ev="${n.event_id}" data-id="${n.id}">Cancel it in the app</button><button data-sgone="keep" data-ev="${n.event_id}" data-id="${n.id}">Keep it</button>` : n.kind==="schedule_finds" && isAdm() ? `<button class="cta" data-vn="sched" data-id="${n.id}">Open schedule check</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="report_card" ? `<button class="cta" data-vn="rcard" data-id="${n.id}">Open my report card</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="cancel_check" && isAdm() ? `<button class="cta" data-vn="cchk" data-id="${n.id}">Open schedule check</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="safety_flag" && isAdm() ? `<button class="cta" data-vn="safety" data-id="${n.id}">Open safety checks</button><button data-vn="ok" data-id="${n.id}">Later</button>` : n.kind==="new_report" ? `${isAdm() ? `<button class="cta" data-vn="reports" data-id="${n.id}">Open reports</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="booking_request" ? `<button class="cta" data-vn="req" data-id="${n.id}">See the request</button><button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="bar_of_month" ? `${n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>` : n.kind==="achievement" || n.kind==="streak" || n.kind==="streak_frozen" || n.kind==="mission" || n.kind==="weekly_recap" || n.kind==="challenge" ? `<button class="cta" data-vn="passport" data-id="${n.id}">See my passport</button><button data-vn="ok" data-id="${n.id}">OK</button>` : `${n.kind==="claim_verified" && n.venue_id && bars[n.venue_id] ? `<button class="cta" data-vn="open" data-id="${n.id}">Open ${esc(bars[n.venue_id].name)}</button>` : ""}<button data-vn="ok" data-id="${n.id}">OK</button>`}`;
const vnotesHtml = () => s.acct && s.vnotes.length ? `<div class="card" style="border-color:var(--accent)"><h3>Notifications (${s.vnotes.length})</h3>${s.vnotes.map(n=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:8px"><span>${n.kind==="admin_message" ? `<b>📣 From the Cyprus Nights team</b><br>` : ""}${esc(n.body)}</span><span class="chips">${vnoteBtns(n)}</span></div>`).join("")}</div>` : "";
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-vn]"); if(!b) return;
  const n = s.vnotes.find(x=>x.id===b.dataset.id); if(!n) return;
  if(s.vpop && s.vpop.id===n.id) s.vpop = null;
  s.vnotes = s.vnotes.filter(x=>x!==n); s.vsrc = "notification";
  if(sb) await sb.from("notifications").update({read:true}).eq("id", n.id);
  if((b.dataset.vn==="act" || b.dataset.vn==="aclaim") && acts.some(a=>a.id===n.act_id)){
    s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "act"; s.id = n.act_id; render(false);
    if(b.dataset.vn==="aclaim"){ const c = document.querySelector('[data-aown="claim"]'); if(c) c.click(); }
    return;
  }
  if(b.dataset.vn==="passport"){ openPassport(); return; }
  if(b.dataset.vn==="show"){
    const ev = events.find(x=>x._k===n.event_id);
    if(ev){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "show"; s.id = ev._k; s.sd = {as:"", text:"", desc:null, err:""}; render(false); loadComments(ev.id); return; }
  }
  if(b.dataset.vn==="req"){
    // A bar's request goes to the act; an act's request goes to the bar
    const toAct = n.act_id && s.aown[n.act_id]==="verified" && !(n.venue_id && s.owner[n.venue_id]==="verified");
    const view = toAct ? "act" : "bar", id = toAct ? n.act_id : n.venue_id;
    if((view==="bar" && bars[id]) || (view==="act" && acts.some(x=>x.id===id))){
      await loadReqs(); Object.assign(otState((toAct ? "a:" : "b:") + id), {open:true, tab:"req"});
      s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = view; s.id = id; render(false); return;
    }
  }
  if(b.dataset.vn==="plan" && n.plan_id){ openMyPlan(n.plan_id); return; }
  if(b.dataset.vn==="fplan" && n.plan_id){ const {data} = await sb.rpc("friend_plan_link", {p_plan:n.plan_id}); if(data){ openShared(n.plan_id, data); return; } toolNote("Plan not available", "This plan isn’t shared any more, or you’re no longer friends with whoever made it."); render(true); return; }
  if(b.dataset.vn==="reports" && isAdm()){ openAdminReports(); return; }
  if(b.dataset.vn==="sched" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "sched"; s.adm.msg = null; render(false); loadAdminQueue(); loadSched(); return; }
  if(b.dataset.vn==="rcard"){
    const kind = n.act_id && acts.some(a=>a.id===n.act_id) ? "act" : n.venue_id && bars[n.venue_id] ? "venue" : null, id = kind==="act" ? n.act_id : n.venue_id;
    if(kind){ s.rcSel = s.rcSel || {}; s.rcSel[kind + ":" + id] = monthStart(-1); openBiz(kind, id); openTool("stats"); setTimeout(()=>{ const el = document.getElementById("rcard"); if(el) el.scrollIntoView({block:"start"}); }, 400); return; }
  }
  if(b.dataset.vn==="cchk" && isAdm()){ s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.sub = "sched"; s.adm.msg = null; render(false); loadAdminQueue(); loadSched(); return; }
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
async function loadAdminFlag(){
  if(!sb || !s.acct){ return; }
  const {data} = await sb.rpc("is_admin");
  s.acct.admin = data===true;
  if(!s.acct.admin && s.tab==="admin") s.tab = "map";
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
  await Promise.all([loadOverview(), loadFlags()]);
  if(s.tab==="admin" && !s.view) render(true);
}
const catLabel = c => { const [k, v] = String(c || "").split("="); return kindName(v) + (k==="pin" ? " · dropped pin" : k ? " · OpenStreetMap" : ""); };
const osmLink = r => r.osm_ref ? `https://www.openstreetmap.org/${({N:"node",W:"way",R:"relation"})[r.osm_ref[0]]}/${r.osm_ref.slice(1)}` : `https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=19/${r.lat}/${r.lng}`;
function adminView(){
  const a = s.adm, n = a.list ? a.list.length : 0, cl = a.claims || [], nv = cl.filter(c=>c.kind==="venue").length, nt = cl.filter(c=>c.kind==="taxi").length, na = cl.length - nv - nt;
  const cnt = x => x ? ` (${x})` : "", sc = a.sched ? a.sched.acts.length + a.sched.gone.length : 0, hd = s.hl.data && !s.hl.data.err ? s.hl.data.reminders_due.length + s.hl.data.sites_down.length : 0;
  const groups = [["Needs you", [["overview","Overview"], ["pending","Suggested bars" + cnt(n && a.list.filter(r=>!revIsLater(r)).length)], ["claims","Ownership claims" + cnt(cl.length)], ["acts","New acts" + cnt(a.nacts && a.nacts.filter(r=>!revIsLater(r)).length)],
      ["disputes","Disputes" + cnt(a.disputes && a.disputes.length)], ["reports","Problem reports" + cnt(a.reports && a.reports.length)], ["flags","Flagged check-ins" + cnt(a.flags && a.flags.length)],
      ["safety","Safety" + cnt(a.safety && a.safety.flags.length)], ["sched","Schedule check" + cnt(sc)]]],
    ["People", [["members","Members"], ["beta","Beta invites"], ["owner","Owner codes"], ["message","Send a message"], ["banner","Banner"]]],
    ["Listings", [["health","Listing health" + cnt(hd)], ["merge","Merge duplicates"], ["feeds","Calendar feeds"]]],
    ["Records", [["activity","Activity log"], ["errors","App errors" + cnt(a.errs && a.errs.length)]]]];
  // Tidy menu: only sections that need you right now are shown up top; everything else sits in "All admin tools"
  const tbtn = ([k, l]) => `<button data-adm-tab="${k}" class="${a.sub===k ? "on" : ""}" aria-pressed="${a.sub===k}">${l}</button>`;
  const busy = groups[0][1].filter(([k, l])=>k==="overview" || /\(\d+\)$/.test(l) || a.sub===k), waiting = busy.filter(([k, l])=>/\(\d+\)$/.test(l)).length;
  const allOpen = a.allTools || !busy.some(([k])=>k===a.sub);
  const tabs = `<nav class="adm-nav" aria-label="Admin sections"><div class="adm-grp"><span class="adm-gh" id="adm-gn">${waiting ? `Needs you (${waiting})` : "Nothing waiting 🎉"}</span><div class="seg seg-wrap" role="group" aria-labelledby="adm-gn">${busy.map(tbtn).join("")}</div></div>
    <details class="adm-all"${allOpen ? " open" : ""}><summary>☰ All admin tools</summary>${groups.map(([g, list], gi)=>`<div class="adm-grp"><span class="adm-gh" id="adm-g${gi}">${g}</span><div class="seg seg-wrap" role="group" aria-labelledby="adm-g${gi}">${list.map(tbtn).join("")}</div></div>`).join("")}</details></nav>`;
  const msg = a.msg ? `<div class="card" role="status" style="border-color:var(--accent)"><p>${a.msg.text}</p>${a.msg.bar && bars[a.msg.bar] ? `<button data-bar="${a.msg.bar}">Open ${esc(bars[a.msg.bar].name)}</button>` : ""}${a.msg.act && acts.some(x=>x.id===a.msg.act) ? `<button data-act="${a.msg.act}">Open ${acts.find(x=>x.id===a.msg.act).name}</button>` : ""}</div>` : "";
  const ADM_HELP = {errors:"Things that broke on people’s phones or browsers in the last 30 days, grouped by message. No personal details are sent. Clear one once it’s fixed.", owner:"Verify a real owner with a one-time code. Phone the number on the business’s own website or sign, or hand the code over in person, then they type it on their page.", beta:"Invite friends to the closed beta. Each code can be used by as many people as you choose; share it as a link.", overview:"How the app is doing this week, and what’s waiting for you.", pending:"Bars that members suggested. Approve them to put them on the map.",
    claims:"People asking to run a bar, act or taxi profile. Check they’re genuine before approving.", acts:"New act profiles made by members, waiting for a look.",
    disputes:"Someone says a profile was claimed by the wrong person.", reports:"Problems people reported with the “Report a problem” link.",
    flags:"Check-ins that looked impossible (too far, too fast). They counted; decide whether they were genuine.", safety:"Accounts the daily check thinks are gaining points too fast, and everyone frozen or banned.",
    sched:"The weekly check of bar websites: performer names to confirm, and shows that vanished.", members:"Look someone up, pause their check-ins, freeze them or change their points.",
    message:"Send a notification to one member, everyone, or every owner.", banner:"A short message at the top of the app for everyone.",
    health:"Listings that may be out of date: broken websites, quiet bars, missing pictures and seasonal reminders.", merge:"Fold a duplicate bar or act into the one you keep.",
    feeds:"Add a bar’s calendar so the weekly check picks up its events.", activity:"Who did what in Admin, newest first."};
  return head() + `<h2>Admin</h2>` + tabs + (ADM_HELP[a.sub] ? `<p class="muted adm-help">${ADM_HELP[a.sub]}</p>` : "") + msg + (a.sub==="message" ? adminMsgHtml() : a.sub==="beta" ? adminBetaHtml() : a.sub==="owner" ? adminOwnerHtml() : a.sub==="errors" ? adminErrorsHtml() : a.sub==="claims" ? adminClaimsHtml(nv, na, nt) : a.sub==="acts" ? adminActsHtml() : a.sub==="disputes" ? adminDisputesHtml() : a.sub==="reports" ? adminReportsHtml() : a.sub==="flags" ? adminFlagsHtml() : a.sub==="safety" ? adminSafetyHtml() : a.sub==="sched" ? adminSchedHtml() : a.sub==="overview" ? adminOverviewHtml() : a.sub==="activity" ? adminActivityHtml() : a.sub==="members" ? adminMembersHtml() : a.sub==="merge" ? adminMergeHtml() : a.sub==="health" ? adminHealthHtml() : a.sub==="feeds" ? adminFeedsHtml() : a.sub==="banner" ? adminBannerHtml() : adminBizHtml());
}
app.addEventListener("toggle", e=>{ const d = e.target; if(d && d.matches && d.matches("details.adm-all")) s.adm.allTools = d.open; }, true);
/* ===== Admin: send a message to one member, every member or every business owner (migration 067) ===== */
s.am = {aud:"member", name:"", body:"", busy:false, err:"", ok:"", confirm:false, log:null};
async function loadMsgLog(){ const {data, error} = await sb.rpc("admin_message_log"); s.am.log = error ? [] : data || []; if(s.tab==="admin") render(true); }
const AM_AUD = {member:"One member", all:"Every member", owners:"Every bar, act and taxi owner"};
const AM_ERR = {no_such_member:"There’s no member with that display name.", bad_message:"The message needs between 3 and 500 characters.", not_admin:"Only admins can send messages."};
// ---- Beta invite codes ----
s.beta = null; // {required, ok} for the signed-in account
const savedInvite = () => { try{ return localStorage.getItem("cn-invite") || ""; }catch(e){ return ""; } };
const betaNeeded = () => !!(s.acct && s.beta && s.beta.required && !s.beta.ok && s.view!=="login");
async function loadBeta(){
  if(!sb || !s.acct){ s.beta = null; return; }
  const {data} = await sb.rpc("beta_status"); s.beta = data || null;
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
    <div class="chips" style="margin-top:10px"><button class="cta" data-bc="go"${b.busy ? " disabled" : ""}>${b.busy ? "Checking…" : "Join the beta"}</button><button data-acct="out">Sign out</button></div>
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
    m.log.map(x=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:2px"><span class="muted">${new Date(x.at).toLocaleString("en-GB", {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})} · ${x.audience==="member" ? "To " + esc(x.name || "") : esc(AM_AUD[x.audience] || x.audience)} · ${nTxt(x.n, "person", "people")}${x.by ? " · by " + esc(x.by) : ""}</span><span>${esc(x.body)}</span></div>`).join("");
  return `<div class="card"><h3>Send a message</h3>
    <p class="muted">It arrives in the app’s notifications, marked “From the Cyprus Nights team”, and as a phone notification for anyone who allowed them. You can’t take it back once it’s sent.</p>
    <div class="chips" role="group" aria-label="Who gets it">${Object.entries(AM_AUD).map(([k,l])=>`<button data-am-aud="${k}" class="${m.aud===k?"on":""}" aria-pressed="${m.aud===k}">${l}</button>`).join("")}</div>
    ${m.aud==="member" ? `<label for="am-name"><b>Their display name</b></label><input id="am-name" data-am-in="name" value="${esc(m.name)}" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20">` : ""}
    <label for="am-body"><b>Message</b></label><textarea id="am-body" data-am-in="body" rows="4" maxlength="500" aria-describedby="am-count">${esc(m.body)}</textarea>
    <p id="am-count" class="muted">${m.body.trim().length} of 500 characters</p>
    ${m.err ? `<p class="un-bad" role="alert">${esc(m.err)}</p>` : ""}${m.ok ? `<p class="un-ok" role="status">${esc(m.ok)}</p>` : ""}
    ${m.confirm ? `<p><b>Send this to ${m.aud==="all" ? "every member" : "every bar, act and taxi owner"}?</b></p><div class="chips"><button class="cta" data-am="send"${m.busy ? " disabled" : ""}>${m.busy ? "Sending…" : "Yes, send it"}</button><button data-am="cancel">Cancel</button></div>`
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
  const {data, error} = await sb.rpc("admin_send_message", {p_audience:m.aud, p_username:m.aud==="member" ? m.name.trim() : null, p_body:m.body.trim()});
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
  admin_freeze:"Froze an account", admin_merge:"Merged duplicate profiles", admin_reminder:"Changed a reminder", admin_run_site_check:"Checked every bar website",
  admin_feed_add:"Added a calendar feed", admin_feed:"Changed a calendar feed", admin_announce:"Put up a banner", admin_announce_end:"Took down a banner",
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
    return h + `<li><span class="muted">${new Date(x.at).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"})}</span> <b>${esc(x.who)}</b>: ${esc(ACT_VERB[x.action] || x.action.replace(/_/g, " "))}${x.label ? ` · ${esc(x.label)}` : ""}${extra}</li>`;
  }).join("");
  return `<div class="card"><h3>Activity log</h3><p class="muted">Every change made by an admin, newest first: approvals, freezes, messages, edits to bars, acts and shows, and so on.</p>
    <ul class="alog">${rows}</ul>${L.done ? `<p class="muted">That’s everything.</p>` : `<button data-alog-more${L.busy ? " disabled" : ""}>${L.busy ? "Loading…" : "Show older"}</button>`}</div>`;
}

/* --- Members --- */
s.mem = {q:"", res:null, busy:false, sel:null, amt:"", why:"", err:"", confirmBan:false};
// Ban, restore and reset (migration 100): ban moves everything into a locked store; restore puts it back; reset deletes it
const BAN_TXT = {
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
  return search + `<div class="card" aria-live="polite"><h3>${esc(m.name || "Member")}</h3>
    <p>Level <b>${m.level}</b> · ${(+m.earned).toLocaleString("en-GB")} points earned · <b>${(+m.balance).toLocaleString("en-GB")}</b> to spend · joined ${admDay(m.joined)}</p>
    ${held || m.paused ? `<p><b>${memStatus(m)}</b>${held && m.paused ? " · " : ""}${m.paused ? "<b>⏸ Check-ins paused</b>" : ""}</p>` : `<p class="muted">No holds on this account.</p>`}
    ${m.on_board===false ? `<p class="muted">Hidden from the leaderboard.</p>` : ""}
    <p>🔗 Signs in with: ${(m.connected || []).length ? m.connected.map(c=>`<b>${esc(PROVIDER_NAME[c.provider] || c.provider)}</b> <span class="muted">(since ${admDay(c.since)})</span>`).join(", ") : `<span class="muted">unknown</span>`}</p>
    <div class="chips" role="group" aria-label="Account actions">
      ${m.paused ? `<button data-mem-act="unblock">Turn check-ins back on</button>` : `<button data-mem-act="block">Pause check-ins</button>`}
      ${banned ? "" : !held ? `<button data-mem-act="freeze">Freeze account</button>` : `<button data-mem-act="unfreeze">Unfreeze</button>`}
      ${banned ? `<button data-mem-act="ask:restore">Unban and restore everything…</button><button data-mem-act="ask:reset">Unban and reset to zero…</button>` : `<button data-mem-act="ask:ban">Ban and remove everything…</button>`}
    </div>
    ${banned ? banSummaryHtml(m) : ""}
    ${M.confirm ? banConfirmHtml(M.confirm, m) : ""}
    <p class="muted">Pausing stops new check-ins and tells them. Freezing is silent: they carry on as normal, but nothing they earn counts until you unfreeze. <b>Banning</b> hides everything they’ve ever done (check-ins, stays, reviews and photos, points, votes, follows) everywhere in the app, takes back points and achievements bars and acts got because of them, and turns their check-ins off. Nothing is deleted: you can unban and restore it all exactly as it was, or unban and reset the account to zero.</p></div>
  <div class="card"><h3>Their reports</h3><p class="muted">${m.reports_muted ? "🔇 Their reports are <b>muted</b>: they’re still saved, but you’re not notified and they don’t appear in the open list. They aren’t told." : "Members can send as many reports as they like. If someone is flooding you, mute their reports. They won’t be told."}</p>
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
  M.sel = error ? null : data; M.vault = null; if(error) toolNote("That didn’t work", "The member couldn’t be loaded. Please try again.");
  render(true);
  if(data && data.hold && data.hold.status==="banned"){ const b = await sb.rpc("admin_ban_summary", {p_user:id}); M.vault = b.error ? {visits:"?", reviews:"?", points:0, votes:"?", follows:"?"} : b.data; render(true); }
}

/* --- Merge duplicates --- */
s.mg = {kind:"venue", keep:"", drop:"", prev:null, busy:false};
function mgOptions(kind, sel){
  const list = kind==="venue" ? Object.entries(bars).map(([id, b])=>[id, b.name + (b.district ? " · " + b.district : "") + (b.test ? " (test)" : "")])
    : acts.map(a=>[a.id, a.name + (a.test ? " (test)" : "")]);
  return `<option value="">Choose…</option>` + list.sort((a, b)=>a[1].localeCompare(b[1])).map(([id, l])=>`<option value="${esc(id)}"${id===sel ? " selected" : ""}>${esc(l)} [${esc(id)}]</option>`).join("");
}
function adminMergeHtml(){
  const g = s.mg, p = g.prev, what = g.kind==="venue" ? "bar" : "act";
  const name = id => g.kind==="venue" ? (bars[id] || {}).name : (acts.find(a=>a.id===id) || {}).name;
  return `<div class="card"><h3>Merge duplicates</h3>
    <p class="muted">When the same ${what} is listed twice, keep one and fold the other into it. Its shows, followers, reviews, check-ins, points and achievements move to the one you keep, any missing details (picture, website, phone, tags, hours) are copied across, and the spare is removed.${g.kind==="act" ? " The spare name is remembered, so the schedule check links it to the kept act in future." : ""} This can’t be undone.</p>
    <div class="chips" role="group" aria-label="What to merge"><button data-mg-kind="venue" class="${g.kind==="venue" ? "on" : ""}" aria-pressed="${g.kind==="venue"}">Bars</button><button data-mg-kind="act" class="${g.kind==="act" ? "on" : ""}" aria-pressed="${g.kind==="act"}">Acts</button></div>
    <label for="mg-keep"><b>Keep this ${what}</b></label><select id="mg-keep" data-mg-sel="keep">${mgOptions(g.kind, g.keep)}</select>
    <label for="mg-drop"><b>Fold this spare ${what} into it</b></label><select id="mg-drop" data-mg-sel="drop">${mgOptions(g.kind, g.drop)}</select>
    ${!p ? `<p><button class="cta" data-mg="check"${!g.keep || !g.drop || g.keep===g.drop || g.busy ? " disabled" : ""}>Check what would move</button></p>` :
      `<div class="card" style="margin-top:10px" role="status"><p><b>${esc(name(g.drop) || g.drop)}</b> will be folded into <b>${esc(name(g.keep) || g.keep)}</b>. Moving across:</p>
       <ul><li>${nTxt(+p.events, "show", "shows")}</li><li>${nTxt(+p.followers, "follower", "followers")}</li><li>${nTxt(+p.reviews, "review", "reviews")}</li>${g.kind==="venue" ? `<li>${nTxt(+p.visits, "check-in", "check-ins")}</li>` : ""}<li>${(+p.points).toLocaleString("en-GB")} business points</li></ul>
       ${p.keep_claimed && p.drop_claimed ? `<p class="un-bad">Both are claimed. They can only be merged if the same person runs both.</p>` : p.drop_claimed ? `<p>The spare is claimed: its owner will run the kept ${what}.</p>` : ""}
       <div class="chips"><button class="cta" data-mg="go"${g.busy ? " disabled" : ""}>${g.busy ? "Merging…" : "Yes, merge them"}</button><button data-mg="cancel">Cancel</button></div></div>`}
  </div>`;
}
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
      ${f.last_run ? `<p class="muted">Last weekly check ${admD(f.last_run)}: ${f.last_error ? "couldn’t be read (" + esc(f.last_error) + ")" : nTxt(+f.last_new || 0, "new event", "new events") + " added"}.</p>` : ""}
      <div class="chips">${f.enabled ? `<button data-fd="off" data-id="${f.id}">Switch off</button>` : `<button class="cta" data-fd="on" data-id="${f.id}"${f.test!=="ok" ? " disabled" : ""}>Switch on</button>`}
      <button data-fd="test" data-id="${f.id}">Test again</button><button data-fd="delete" data-id="${f.id}">Remove</button></div></div>`;
  }).join("");
  return `<div class="card"><h3>Calendar feeds</h3>
    <p class="muted">If a bar publishes its events as a calendar, paste the link here and the weekly schedule check will add its events, just like the five bars it already reads. It works with:</p>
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
  const g = e.target.closest("[data-mg-sel]"); if(g){ s.mg[g.dataset.mgSel] = g.value; s.mg.prev = null; render(true); return; }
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
  const mk = e.target.closest("[data-mg-kind]"); if(mk){ s.mg = {kind:mk.dataset.mgKind, keep:"", drop:"", prev:null, busy:false}; render(true); return; }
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
      toolNote("Merged", `Everything now sits under ${data.name}.`);
      if(kind==="venue"){ delete bars[drop]; const bi = BAR_KEYS.indexOf(drop); if(bi >= 0) BAR_KEYS.splice(bi, 1); const {data:vr} = await sb.from("venues").select(VENUE_COLS).eq("id", kept).maybeSingle(); if(vr && bars[kept]) Object.assign(bars[kept], venueEntry(vr)); }
      else { const {data:ar} = await sb.from("acts").select(ACT_COLS).order("name"); if(ar){ acts.length = 0; ar.forEach(x=>acts.push(actEntry(x))); } }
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
  if(/^24\/7$/.test(txt)){ ord.forEach(d=>hrs[d] = {m:"open", o:0, c:1440}); return hrs; }
  let any = false;
  for(const rule of txt.split(";").map(x=>x.trim()).filter(Boolean)){
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)+)?\s*(.*)$/.exec(rule); if(!m) return null;
    let days = [];
    if(m[1]) for(const part of m[1].split(",").filter(Boolean)){ const [a, b] = part.split("-"); if(!(a in D)) return null;
      if(b){ if(!(b in D)) return null; let i = ord.indexOf(D[a]); const j = ord.indexOf(D[b]); for(let k=0; k<7; k++){ days.push(ord[i]); if(i===j) break; i = (i+1)%7; } } else days.push(D[a]); }
    else days = ord.slice();
    const rest = m[2].trim();
    if(/^(off|closed)$/i.test(rest)){ days.forEach(d=>hrs[d] = {m:"closed", o:1080, c:1500}); any = true; continue; }
    const ts = [...rest.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)]; if(!ts.length || rest.replace(/[\d:\s,\-]/g,"")) return null;
    const o = +ts[0][1]*60 + +ts[0][2], last = ts[ts.length-1]; let c = +last[3]*60 + +last[4]; if(c <= o) c += 1440;
    const q = v => Math.round(v/15)*15;
    days.forEach(d=>hrs[d] = {m:"open", o:q(o), c:Math.min(q(c), 1800)}); any = true;
  }
  if(!any) return null;
  ord.forEach(d=>{ if(!hrs[d]) hrs[d] = {m:"closed", o:1080, c:1500}; });
  return hrs;
}
function revForm(kind, r){
  const links = (Array.isArray(r.links) ? r.links : []).slice();
  if(kind==="venue"){
    const hrs = {}, arr = Array.isArray(r.hours) && r.hours.length===7 ? r.hours : null;
    DORDER.forEach(d=>{ const x = arr ? arr[d] : null; hrs[d] = x ? {m:"open", o:x[0], c:x[1]} : {m: arr ? "closed" : "open", o:1080, c:1500}; });
    const fromOsm = !arr && osmHours(r.hours_text);
    return {name:r.name || "", address:r.address || "", district:r.district || "", lat:r.lat, lng:r.lng, coords:r.lat!=null ? `${(+r.lat).toFixed(5)}, ${(+r.lng).toFixed(5)}` : "",
      website:r.website || "", phone:r.phone || "", links:links.length ? links : [""], tags:(r.tags || []).slice(), bio:r.bio || "", pic:r.pic_url || "",
      hon: arr || fromOsm ? "1" : "0", hrs: fromOsm || hrs, osm:r.hours_text || "", osmFilled:!!fromOsm};
  }
  return {name:r.name || "", descr:r.descr || "", bio:r.bio || "", phone:r.phone || "", links:links.length ? links : [""], tags:(r.tags || []).slice(), pic:r.pic_url || ""};
}
function revHoursArr(f){
  if(f.hon!=="1") return null;
  const arr = [null,null,null,null,null,null,null]; let open = false;
  for(const d of DORDER){ const r = f.hrs[d]; if(r.m==="open"){ if(+r.c <= +r.o) return null; arr[d] = [+r.o, +r.c]; open = true; } }
  return open ? arr : null;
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
function revField(key, checks, inner){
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
    h += revField("hours", ck, `<label class="fl" for="rv-hon">Opening hours</label>${f.osm ? `<p class="muted">OpenStreetMap says: <b>${esc(f.osm)}</b>${f.osmFilled ? " (filled in below; please check)" : ""}</p>` : ""}
      <select id="rv-hon" data-rvi="hon"><option value="0" ${f.hon==="0" ? "selected" : ""}>Not filled in yet</option><option value="1" ${f.hon==="1" ? "selected" : ""}>Fill in the hours</option></select>
      ${f.hon==="1" ? DORDER.map(d=>{ const r = f.hrs[d]; return `<div style="display:grid;grid-template-columns:44px 1fr;gap:6px 10px;align-items:center;margin-top:8px"><b>${DS[d]}</b><select data-rvh="${d}:m" aria-label="${DS[d]} open or closed"><option value="open" ${r.m==="open" ? "selected" : ""}>Open</option><option value="closed" ${r.m==="closed" ? "selected" : ""}>Closed</option></select>${r.m==="open" ? `<span class="muted">From</span><select data-rvh="${d}:o" aria-label="${DS[d]} opens">${gridOpts(0, 1425, String(r.o))}</select><span class="muted">Until</span><select data-rvh="${d}:c" aria-label="${DS[d]} closes">${gridOpts(15, 1800, String(r.c))}</select>` : ""}</div>`; }).join("") + `<div class="chips" style="margin-top:8px"><button data-rv="hrsall">Copy Monday to every day</button></div>` : ""}`);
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
  if("rvh" in t.dataset){ const [d, k] = t.dataset.rvh.split(":"); R.f.hrs[d][k] = t.value; R.dirty = true; render(true); return; }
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
  if(v==="hrsall"){ const m = f.hrs[1]; DORDER.forEach(d=>f.hrs[d] = {...m}); R.dirty = true; render(true); return; }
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
  const at = e.target.closest("[data-adm-tab]"); if(at){ s.adm.sub = at.dataset.admTab; s.adm.msg = null; s.adm.confirm = null; if(s.adm.sub==="flags") loadFlags(); if(s.adm.sub==="beta") loadAdmBeta(); if(s.adm.sub==="owner") loadAdmOwner(); if(s.adm.sub==="errors") loadAdmErrors(); if(s.adm.sub==="safety") loadSafety(); if(s.adm.sub==="sched") loadSched(); if(s.adm.sub==="message") loadMsgLog(); if(s.adm.sub==="overview") loadOverview(); if(s.adm.sub==="activity") loadActivity(true); if(s.adm.sub==="health") loadHealth(); if(s.adm.sub==="feeds"){ s.fd.polls = 0; loadFeeds(); } if(s.adm.sub==="banner") loadBanners(); render(true); return; }
  const vt = e.target.closest("[data-adm-vtab]"); if(vt){ s.adm.vsub = vt.dataset.admVtab; s.adm.msg = null; s.adm.confirm = null; render(true); }
});
/* ===== Going out: start times, sharing, calendar, going, favourites, Tonight and Get home safe ===== */
// A show's start, read from its time text the same way the database does for reminders (see 022_going_favourites.sql).
// Times before 6am belong to the night before. Shows are in Cyprus time, wherever the phone is.
const CY_TZ = "Asia/Nicosia";
function cyUTC(iso, h, m){ // Cyprus wall-clock time -> epoch ms
  const guess = Date.UTC(+iso.slice(0,4), +iso.slice(5,7)-1, +iso.slice(8,10), h, m);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {timeZone:CY_TZ, hourCycle:"h23", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"}).formatToParts(new Date(guess)).map(x=>[x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month-1, +p.day, +p.hour, +p.minute);
  return guess - (shown - guess);
}
const addDays = (iso, n) => { const d = new Date(iso+"T12:00:00"); d.setDate(d.getDate()+n); return isoOf(d); };
function startHM(e){
  const t = (e.traw || "").toLowerCase(); let r;
  if((r = /(\d{1,2})(?::(\d{2}))?\s*(?:[–-]\s*\d{1,2}(?::\d{2})?\s*)?(am|pm)/.exec(t)) && +r[1]>=1 && +r[1]<=12) return [+r[1]%12 + (r[3]==="pm" ? 12 : 0), +(r[2] || 0)];
  if((r = /(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/.exec(t))) return [+r[1], +r[2]];
  return null;
}
function startOf(e){ const hm = startHM(e); if(!hm) return null; return cyUTC(hm[0]<6 ? addDays(e.date, 1) : e.date, hm[0], hm[1]); }
// "Tonight" runs until 6am, so at 2am it still means the shows from the evening before
const nightOf = () => { const n = new Date(); return n.getHours()<6 ? addDays(isoOf(n), -1) : isoOf(n); };
const evPast = e => e.date < nightOf();
const plain = x => unesc(String(x || ""));
const siteUrl = q => location.origin + location.pathname + (q ? "?" + q : "");

// ----- sharing: the phone's own share sheet, or copy the link where there isn't one -----
async function shareIt(title, text, url){
  if(navigator.share){ try { await navigator.share({title, text, url}); } catch(err) {} return; } // closing the share sheet isn't an error
  try { await navigator.clipboard.writeText(text + "\n" + url); toolNote("Link copied", "The link is copied. Paste it into WhatsApp or anywhere else to share it."); }
  catch(err){ toolNote("Share this link", `Copy this link to share it:<br><input readonly value="${esc(url)}" aria-label="Link to share" style="width:100%;margin-top:8px" onfocus="this.select()">`); }
  render(true);
}
const shareBtn = (kind, id, label) => `<button data-share="${kind}" data-id="${esc(id)}">↗ ${label || "Share"}</button>`;
function shareData(kind, id){
  if(kind==="show"){ const e = events.find(x=>x._k===id); if(!e) return null; const b = bars[e.bar];
    return [plain(e.title), `${plain(e.title)} at ${plain(b.name)}, ${fmtLong(e.date)} · ${plain(e.traw || "time not published")}`, siteUrl("show=" + encodeURIComponent(e.id))]; }
  if(kind==="bar"){ const b = bars[id]; if(!b) return null; const n = events.filter(e=>e.bar===id && !evPast(e)).sort((x,y)=>x.date<y.date ? -1 : 1)[0];
    return [plain(b.name), `${plain(b.name)}, ${plain(b.area)}${n ? `. Next show: ${plain(n.title)}, ${fmt(n.date)}` : ""}`, siteUrl("bar=" + encodeURIComponent(id))]; }
  if(kind==="act"){ const a = acts.find(x=>x.id===id); if(!a) return null;
    return [plain(a.name), `${plain(a.name)}: ${plain(a.act)}`, siteUrl("act=" + encodeURIComponent(id))]; }
  if(kind==="taxi"){ const x = taxis[id]; if(!x) return null;
    return [plain(x.name), `${plain(x.name)}, taxi in ${plain(x.area)}${x.phone ? `. Phone ${x.phone}` : ""}`, siteUrl("taxi=" + encodeURIComponent(id))]; }
  return null;
}
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-share]"); if(!b) return;
  const d = shareData(b.dataset.share, b.dataset.id); if(d) shareIt(d[0], d[1] + " — on Cyprus Nights", d[2]);
});

// ----- add to calendar: a calendar file (Apple, Outlook, most phones) or a Google Calendar link -----
const icsEsc = x => String(x).replace(/[\\;,]/g, c=>"\\"+c).replace(/\n/g, "\\n");
const utcStamp = ms => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
function calTimes(e){
  const st = startOf(e);
  if(st) return {timed:true, a:utcStamp(st), b:utcStamp(st + 3*3600000)}; // no end time is published, so 3 hours is assumed
  return {timed:false, a:e.date.replace(/-/g, ""), b:addDays(e.date, 1).replace(/-/g, "")};
}
function icsEvent(e){
  const b = bars[e.bar], c = calTimes(e), where = `${plain(b.name)}, ${plain(b.area)}`;
  const details = `${plain(e.traw || "Time not published")}. Check the bar before you go: ${siteUrl("show=" + encodeURIComponent(e.id))}`;
  const when = c.timed ? `DTSTART:${c.a}\r\nDTEND:${c.b}` : `DTSTART;VALUE=DATE:${c.a}\r\nDTEND;VALUE=DATE:${c.b}`;
  return `BEGIN:VEVENT\r\nUID:${e.id}@cyprus-nights\r\nDTSTAMP:${utcStamp(Date.now())}\r\n${when}\r\nSUMMARY:${icsEsc(plain(e.title))}\r\nLOCATION:${icsEsc(where)}\r\nDESCRIPTION:${icsEsc(details)}\r\nEND:VEVENT\r\n`;
}
const icsWrap = body => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Cyprus Nights//EN\r\nX-WR-CALNAME:Cyprus Nights\r\n${body}END:VCALENDAR\r\n`;
function calFor(e){
  const b = bars[e.bar], c = calTimes(e), title = plain(e.title), where = `${plain(b.name)}, ${plain(b.area)}`;
  const details = `${plain(e.traw || "Time not published")}. Check the bar before you go: ${siteUrl("show=" + encodeURIComponent(e.id))}`;
  const ics = icsWrap(icsEvent(e));
  const g = "https://calendar.google.com/calendar/render?" + new URLSearchParams({action:"TEMPLATE", text:title, dates:c.a + "/" + c.b, location:where, details}).toString();
  return {ics:"data:text/calendar;charset=utf-8," + encodeURIComponent(ics), g, timed:c.timed};
}
const calBtn = e => evPast(e) ? "" : `<button data-cal="${evKey(e)}">📤 Export to calendar</button>`;
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-cal]"); if(!b) return;
  const ev = events.find(x=>x._k===b.dataset.cal); if(!ev) return;
  const c = calFor(ev);
  toolNote("Export to your phone’s calendar", `<span style="display:flex;flex-direction:column;gap:10px;margin-top:8px"><a class="callbtn" href="${c.ics}" download="cyprus-nights-show.ics">iPhone, Outlook and other calendars</a><a class="callbtn" href="${esc(c.g)}" target="_blank" rel="noopener">Google Calendar</a></span><span class="muted" style="display:block;margin-top:10px">${c.timed ? "We’ve put it in for 3 hours, as shows don’t publish an end time." : "No start time is published, so it’s added as an all-day event."} Plans change, so check the bar’s page on the day.</span>`);
  render(true);
});

// ----- going: anyone can see how many are going, only you can see that you are -----
var GOING = {}; // show id -> how many people are going
s.going = new Map(); // your shows: show id -> reminder time
async function loadGoingCounts(){
  if(!sb) return;
  const {data, error} = await sb.rpc("going_counts");
  if(error){ console.error("going counts failed", error); return; }
  GOING = {}; (data || []).forEach(r=>{ GOING[r.event_id] = Number(r.n); });
  if(DATA==="ready") render(true);
}
async function loadGoing(){
  if(!sb || !s.acct){ s.going = new Map(); return; }
  const {data} = await sb.from("going").select("event_id,remind_at");
  s.going = new Map((data || []).map(g=>[g.event_id, g.remind_at]));
}
const goingTxt = e => { const n = GOING[e.id] || 0; return n ? `${n} going` : ""; };
function goingBtn(e){
  const n = GOING[e.id] || 0, on = s.going.has(e.id);
  if(evPast(e)) return n ? `<span class="muted">${n} went</span>` : "";
  return `<button data-going="${e.id}" class="${on ? "on" : "cta"}" aria-pressed="${on}">${on ? "✓ Going" : "＋ Going"}</button>${n ? `<span class="muted">${n} going</span>` : ""}`;
}
const GOINGERR = {show_over:"This show has already finished.", unknown_show:"This show isn’t scheduled any more.", too_many:"You can mark up to 200 shows as going. Remove some old ones first."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-going]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  const id = b.dataset.going, on = !s.going.has(id), ev = events.find(x=>x.id===id);
  b.disabled = true;
  const {data, error} = await sb.rpc("set_going", {p_event:id, p_on:on});
  if(error){ const k = Object.keys(GOINGERR).find(x=>(error.message || "").includes(x)); toolNote("Couldn’t update", k ? GOINGERR[k] : "Something went wrong saving that. Please try again."); render(true); return; }
  if(on){
    s.going.set(id, data && data.remind_at); GOING[id] = (GOING[id] || 0) + 1;
    const r = data && data.remind_at ? new Date(data.remind_at) : null;
    const when = r ? `at ${hm(r)}${isoOf(r)!==nightOf() ? " on " + dayTxt(r) : ""}` : "";
    const push = !PUSH_OK || (IOS && !STANDALONE) ? "" : notePerm()==="granted" ? " It will come to this phone too." : ` <button class="lnk" data-going-push>Get it on this phone too</button>`;
    toolNote("You’re going!", r ? `We’ll remind you ${when}, an hour before it starts${startOf(ev || {}) ? "" : " (the start time isn’t clear, so we’ll remind you at 6pm)"}. If the show is cancelled, we’ll let you know.${push}` : `It starts soon, so there’s no reminder. Have a great night!`);
  } else { s.going.delete(id); GOING[id] = Math.max(0, (GOING[id] || 0) - 1); }
  render(true);
});
app.addEventListener("click", async e=>{
  if(!e.target.closest("[data-going-push]")) return;
  s.note = null; render(true);
  try{ await enablePush(); NOTES.pushOnOk = ["Notifications are on", "Your reminder will come to this phone. You’ll also get a notification here for everything else that appears in your Cyprus Nights notifications. You can turn them off on your account page."]; s.note = "pushOnOk"; }
  catch(err){ s.note = err && err.message==="denied" ? "pushDenied" : "pushErr"; }
  render(true);
});

// ----- favourites: your own saved bars and acts, private to you -----
s.favs = new Set();
async function loadFavs(){
  if(!sb || !s.acct){ s.favs = new Set(); return; }
  const {data} = await sb.from("favourites").select("kind,target_id");
  s.favs = new Set((data || []).map(f=>f.kind + ":" + f.target_id));
}
function favBtn(kind, id, name){
  const on = s.favs.has(kind + ":" + id);
  return `<button data-fav="${kind}" data-id="${esc(id)}" class="${on ? "on" : ""}" aria-pressed="${on}" aria-label="${on ? "Remove " + esc(plain(name)) + " from your favourites" : "Save " + esc(plain(name)) + " to your favourites"}">${on ? "♥ Favourite" : "♡ Favourite"}</button>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-fav]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  const kind = b.dataset.fav, id = b.dataset.id, key = kind + ":" + id, on = !s.favs.has(key);
  b.disabled = true;
  const {error} = await sb.rpc("set_favourite", {p_kind:kind, p_target:id, p_on:on});
  if(error){ toolNote("Couldn’t update", /too_many/.test(error.message) ? "You can save up to 500 favourites." : "Something went wrong saving that. Please try again."); render(true); return; }
  if(on) s.favs.add(key); else s.favs.delete(key);
  render(true);
});
const isFavShow = e => s.favs.has("venue:" + e.bar) || actsOf(e).some(a=>s.favs.has("act:" + a));
// The row under a bar or act name: follow count, follow, favourite and share
const profileActions = (kind, id, name) => followBtn(kind, id) + `<div class="chips" style="margin:0 0 10px">${favBtn(kind, id, name)}${shareBtn(kind==="venue" ? "bar" : "act", id)}</div>`;

// ----- My calendar: shows you save, private to you, on your account page (shows you're going to are in it too) -----
s.mycal = new Set(); // show ids you added
s.mc = {mi:null, day:null};
async function loadMyCal(){
  if(!sb || !s.acct){ s.mycal = new Set(); return; }
  const {data} = await sb.from("my_calendar").select("event_id");
  s.mycal = new Set((data || []).map(r=>r.event_id));
}
const inMyCal = e => s.mycal.has(e.id) || s.going.has(e.id);
function myCalBtn(e){
  if(evPast(e) && !s.mycal.has(e.id)) return "";
  const on = s.mycal.has(e.id);
  return `<button data-mycal="${e.id}" class="${on ? "on" : ""}" aria-pressed="${on}">${on ? "✓ In my calendar" : "＋ My calendar"}</button>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mycal]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  const id = b.dataset.mycal, on = !s.mycal.has(id);
  b.disabled = true;
  const {error} = await sb.rpc("set_my_calendar", {p_event:id, p_on:on});
  if(error){ toolNote("Couldn’t update", /too_many/.test(error.message) ? "Your calendar can hold up to 500 shows. Remove some old ones first." : /unknown_show/.test(error.message) ? "This show isn’t scheduled any more." : "Something went wrong saving that. Please try again."); render(true); return; }
  if(on){ s.mycal.add(id); const ev = events.find(x=>x.id===id); if(ev){ s.mc.day = ev.date; s.mc.mi = null; } } else s.mycal.delete(id);
  render(true);
});
const evOrder = (x,y) => (startOf(x) || Date.parse(x.date)) - (startOf(y) || Date.parse(y.date));
function myCalRow(e){
  const tags = [s.going.has(e.id) ? "Going" : "", evPast(e) ? "Past" : ""].filter(Boolean).map(x=>`<span class="tag">${x}</span>`).join(" ");
  return `<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${fmt(e.date)}</b> · ${showLink(e)} ${tags}<br><span class="muted">${bars[e.bar].name} · ${e.time}</span></span><span class="chips">${goingBtn(e)}${myCalBtn(e)}${calBtn(e)}</span></div>`;
}
function myCalCard(){
  const mine = events.filter(inMyCal), up = mine.filter(e=>!evPast(e)).sort(evOrder), mi = myCalMi();
  const y = Math.floor(mi/12), m = mi%12, first = new Date(y, m, 1), lead = (first.getDay()+6)%7, n = new Date(y, m+1, 0).getDate();
  let cells = "";
  for(let i=0;i<lead;i++) cells += "<span></span>";
  for(let d=1; d<=n; d++){
    const id = `${y}-${pad(m+1)}-${pad(d)}`, has = mine.filter(e=>e.date===id).length;
    cells += `<button class="day ${id===s.mc.day ? "sel" : ""}" data-mcday="${id}" aria-label="${fmtLong(id)}${has ? ", " + has + (has===1 ? " show" : " shows") : ""}">${d}${has ? `<i>${has}</i>` : ""}</button>`;
  }
  const dayList = s.mc.day ? mine.filter(e=>e.date===s.mc.day).sort(evOrder) : null;
  const list = dayList ? `<h3 style="margin-top:12px">${fmtLong(s.mc.day)}</h3>${dayList.length ? dayList.map(myCalRow).join("") : `<p class="muted">Nothing in your calendar on this day.</p>`}<button class="lnk" data-mcday="">Show everything coming up</button>`
    : `<h3 style="margin-top:12px">Coming up</h3>${up.length ? up.map(myCalRow).join("") : `<p class="muted">Nothing yet. Tap “＋ My calendar” on any show to save it here. Shows you tap “Going” on are added too, with a reminder an hour before.</p>`}`;
  return `<div class="card"><h3>My calendar</h3><p class="muted">Only you can see your calendar.</p>
    <div class="nav"><button data-mcmonth="-1" aria-label="Previous month">‹</button><h2 style="font-size:18px">${first.toLocaleString("en-GB",{month:"long",year:"numeric"})}</h2><button data-mcmonth="1" aria-label="Next month">›</button></div>
    <div class="grid"><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>${cells}</div>
    ${list}${up.length ? `<div class="chips" style="margin-top:10px"><button data-mcexport>📤 Export my calendar</button></div><p class="muted">Copies all ${up.length} upcoming ${up.length===1 ? "show" : "shows"} into your phone’s calendar. Shows added later aren’t copied automatically, so export again after adding more.</p>` : ""}</div>`;
}
app.addEventListener("click", e=>{
  const d = e.target.closest("[data-mcday]"), mo = e.target.closest("[data-mcmonth]");
  if(d){ s.mc.day = d.dataset.mcday || null; s.mc.mi = null; render(true); return; }
  if(mo){ s.mc.mi = myCalMi() + +mo.dataset.mcmonth; render(true); return; }
  if(e.target.closest("[data-mcexport]")){
    const up = events.filter(x=>inMyCal(x) && !evPast(x)).sort(evOrder);
    const href = "data:text/calendar;charset=utf-8," + encodeURIComponent(icsWrap(up.map(icsEvent).join("")));
    toolNote("Export my calendar", `<span style="display:flex;flex-direction:column;gap:10px;margin-top:8px"><a class="callbtn" href="${href}" download="cyprus-nights-my-calendar.ics">Download for iPhone, Outlook and Google Calendar</a></span><span class="muted" style="display:block;margin-top:10px">Open the file to add all ${up.length} ${up.length===1 ? "show" : "shows"} to your phone’s calendar. For Google Calendar on a computer, use Settings → Import. Shows without a published start time are added as all-day events.</span>`);
    render(true);
  }
});
// The month the My calendar grid shows: the one you moved to, else the chosen day's, else your next show's (or this month)
const monthIdx = iso => +iso.slice(0,4)*12 + (+iso.slice(5,7)-1);
function myCalMi(){
  if(s.mc.mi!=null) return s.mc.mi;
  if(s.mc.day) return monthIdx(s.mc.day);
  const next = events.filter(e=>inMyCal(e) && !evPast(e)).sort(evOrder)[0];
  return Math.max(monthIdx(TODAY), next ? monthIdx(next.date) : 0);
}
function favsCard(){
  const list = [...s.favs].map(f=>{ const i = f.indexOf(":"); return {kind:f.slice(0,i), id:f.slice(i+1)}; })
    .filter(f=>f.kind==="venue" ? bars[f.id] : acts.some(a=>a.id===f.id))
    .map(f=>({...f, name: f.kind==="venue" ? bars[f.id].name : acts.find(a=>a.id===f.id).name}))
    .sort((a,b)=>plain(a.name).localeCompare(plain(b.name)));
  return `<div class="card"><h3>Favourites</h3>${list.length ? list.map(f=>`<button class="card" ${f.kind==="venue" ? `data-bar="${f.id}"` : `data-act="${f.id}"`}><b>♥ ${f.name}</b><br><span class="muted">${f.kind==="venue" ? "Bar · " + bars[f.id].area : "Act"}</span></button>`).join("") + `<p class="muted">Only you can see your favourites. On “Tonight”, choose “♥ Favourites” to see just their shows.</p>` : `<p class="muted">None yet. Tap “♡ Favourite” on a bar or act to keep it here. Only you can see your favourites.</p>`}</div>`;
}

// ----- Tonight: what's on, soonest first, and which bars are open now -----
s.tn = {date:null, fav:false}; // date null means tonight
function tonightCard(e){
  const b = bars[e.bar], st = startOf(e), ago = st ? Date.now() - st : -1;
  const badge = ago>=0 && ago<3*3600000 ? `<span class="tag">On now</span> ` : "";
  return `<div class="card${evCls(e)}"${evBg(e)}><p>${badge}${HL.has(e.id) ? `<span class="tag">✨ Highlighted</span> ` : ""}<b>${e.time}</b></p><h3>${showLink(e)}</h3><p><button class="lnk" data-bar="${e.bar}">${b.name}</button> <span class="muted">· ${b.area}${BPOS[e.bar] && s.user ? " · " + kmTxt(e.bar) + " away" : ""}</span></p>${actsOf(e).length ? `<div class="chips">${actsOf(e).map(a=>`<button data-act="${a}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>` : ""}<div class="chips">${goingBtn(e)}${myCalBtn(e)}${shareBtn("show", e._k)}${calBtn(e)}</div></div>`;
}
const GETHOME_CARD = () => `<div class="card"><h3>Getting home</h3><p class="muted">Plan your way home before you go out. Never drink and drive.</p><button class="ghbtn" data-gh="open" style="align-self:flex-start">${GH_ICON}<span>Get home safe</span></button></div>`;
// The Shows tab has two views: one day (with filters) or a month calendar
const tnViewSeg = () => `<div class="seg" role="group" aria-label="How to show the shows"><button data-tnview="day" class="${s.tn.cal ? "" : "on"}" aria-pressed="${!s.tn.cal}">One day</button><button data-tnview="month" class="${s.tn.cal ? "on" : ""}" aria-pressed="${!!s.tn.cal}">Month calendar</button></div>`;
function tonightView(){
  if(s.tn.cal) return head() + tnViewSeg() + distChips(true) + calView(true) + GETHOME_CARD();
  const T = s.tn, night = nightOf(), d = T.date && T.date>night ? T.date : night, isTonight = d===night, here = new Set(vis());
  const dayWord = isTonight ? "tonight" : d===addDays(night, 1) ? "tomorrow" : "on " + fmtLong(d);
  const last = events.reduce((m,e)=>e.date>m ? e.date : m, night);
  let list = events.filter(e=>e.date===d && here.has(e.bar));
  if(T.fav) list = list.filter(isFavShow);
  const needHid = needsOn() ? list.filter(e=>!showHasNeeds(e)).length : 0;
  if(needsOn()) list = list.filter(showHasNeeds);
  const unfiltered = list.length; list = list.filter(tfShowOk);
  const key = e => startOf(e) || Infinity, km = e => BPOS[e.bar] && s.user ? kmTo(e.bar) : 999;
  list.sort((x,y)=>(key(x) - key(y)) || (km(x) - km(y)));
  const seg = `<div class="card"><h3>${isTonight ? "Tonight, " : d===addDays(night, 1) ? "Tomorrow, " : ""}${fmtLong(d)}</h3><label class="muted" for="tn-date">Choose a date</label><div class="chips"><button data-tnstep="-1" aria-label="Previous day" ${isTonight ? "disabled" : ""}>‹</button><input type="date" id="tn-date" data-tndate value="${d}" min="${night}" max="${last}" style="flex:1;min-width:0"><button data-tnstep="1" aria-label="Next day" ${d>=last ? "disabled" : ""}>›</button></div><div class="chips">${isTonight ? "" : `<button data-tnstep="0">Back to tonight</button>`}<button class="cta" data-plannight="${d}">🗓 Plan this night</button></div></div>`;
  const favChip = `<div class="chips"><button data-tnfav class="${T.fav ? "on" : ""}" aria-pressed="${T.fav}">${T.fav ? "♥ Favourites only" : "♡ Favourites only"}</button></div>`;
  const where = s.dist==="All" ? "across Cyprus" : s.dist==="Custom" ? "in your drawn area" : "in " + s.dist;
  const empty = T.fav && !s.favs.size ? `You haven’t saved any favourites yet. Tap “♡ Favourite” on a bar or act to see their shows here.` : `No shows published ${where}${T.fav ? " at your favourites" : ""} ${dayWord} yet. Bars that publish ahead show up here.`;
  const shows = list.length ? `<p class="muted">${list.length} ${list.length===1 ? "show" : "shows"} ${where}, ${fmtLong(d)}. Soonest first, then nearest to the blue “You” marker on the map.</p>` + list.map(tonightCard).join("") : `<div class="card"><p class="muted">${empty}</p></div>`;
  let open = "";
  if(isTonight && !T.fav){
    const ks = vis().filter(k=>BPOS[k] && openState(k, nowIso(), nowMin())==="open" && barOk(k)).sort((a,b)=>kmTo(a)-kmTo(b));
    open = foldCard("tn:open", `Bars open now (${ks.length})`, false, ks.length ? `<p class="muted">Nearest first. Only bars that publish their hours are included.</p>` + ks.slice(0, 30).map(k=>`<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(bars[k].name)}<span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area} · ${kmTxt(k)} away</span></span></button>`).join("") : `<p class="muted">No bars ${where} with published hours are open right now.</p>`);
  }
  const fnote = s.tf.size && unfiltered>list.length ? `<p class="muted">${unfiltered - list.length} more ${unfiltered - list.length===1 ? "show doesn’t" : "shows don’t"} match your filters.</p>` : "";
  return head() + tnViewSeg() + distChips(true) + seg + favChip + tfHtml("tn") + needNote(needHid, "shows") + shows + fnote + tnDealsHtml(d) + openPlansHtml() + open + GETHOME_CARD();
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "tndate" in t.dataset && t.value){ s.tn.date = t.value>nightOf() ? t.value : null; render(true); } });
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-tnstep]"); if(t){ const n = +t.dataset.tnstep, cur = s.tn.date && s.tn.date>nightOf() ? s.tn.date : nightOf(); s.tn.date = n ? addDays(cur, n) : null; if(s.tn.date && s.tn.date<=nightOf()) s.tn.date = null; render(true); return; }
  const tv = e.target.closest("[data-tnview]"); if(tv){ s.tn.cal = tv.dataset.tnview==="month"; render(true); return; }
  if(e.target.closest("[data-tnfav]")){ if(!s.acct && !s.tn.fav){ goLogin(); return; } s.tn.fav = !s.tn.fav; render(true); }
});

// ----- Get home safe: always one tap away -----
s.gh = null; // {pos:{lat,lng}|null, busy, err}
const GH_ICON = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent-fg);flex:none"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>`;
const ghBtn = () => `<button class="ghbtn" data-gh="open" aria-label="Get home safe: taxis, Bolt, sharing your location and emergency numbers">${GH_ICON}<span>Get home</span></button>`;
function ghTaxis(pos){
  const ks = TAXI_KEYS.filter(k=>BPOS[k]).map(k=>({k, m:distM(pos.lat, pos.lng, BPOS[k][1], BPOS[k][0]), st:openState(k, nowIso(), nowMin())}));
  const rank = x => x.st==="open" ? 0 : x.st==="unknown" ? 1 : 2;
  return ks.filter(x=>x.st!=="closed" && x.m<=30000).sort((a,b)=>rank(a)-rank(b) || a.m-b.m).slice(0, 4); // firms come to you, but not from the other end of the island
}
function ghHtml(){
  const g = s.gh; if(!g) return "";
  const pos = g.pos || s.user, list = pos ? ghTaxis(pos) : [];
  const recs = s.view==="bar" && (BREC[s.id] || []).filter(x=>taxis[x]);
  const taxisHtml = list.length ? list.map(x=>{ const t = taxis[x.k]; return `<div class="card" style="flex-direction:row;align-items:center;gap:12px">${ltHtml(x.st)}<button class="lnk" data-taxi="${x.k}" style="flex:1;min-width:0;text-align:left"><b>${t.name}</b><br><span class="muted" style="font-weight:400">${mTxt(x.m)} away · ${x.st==="open" ? "Open now" : "Hours not published, phone to check"}${recN(x.k) ? `<br>👍 ${recTxt(x.k)}` : ""}</span></button>${t.tel ? `<a class="callbtn" href="tel:${t.tel}" data-tap="call" data-tapfor="taxi:${x.k}" aria-label="Call ${t.name}">Call</a>` : ""}</div>`; }).join("") : `<p class="muted">None of the taxi firms we list near ${g.pos ? "you" : "the “You” marker"} are open right now. Ask the bar staff to call you a taxi.</p>`;
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="gh-h"><div class="card" style="max-height:88vh;overflow:auto;max-width:480px">
    <h2 id="gh-h" tabindex="-1" style="font-size:22px;outline:none">Get home safe</h2>
    <h3 style="margin-top:12px">Taxis open now</h3><p class="muted">${g.pos ? "Nearest to where you are now." : "Nearest to the blue “You” marker on the map."} Phone first if hours aren’t published.</p>
    ${g.pos ? "" : `<button data-gh="locate" ${g.busy==="locate" ? "disabled" : ""}>${g.busy==="locate" ? "Finding you…" : "Use where I am now"}</button>`}
    ${taxisHtml}
    ${recs && recs.length ? `<p class="muted">${bars[s.id].name} also recommends ${recs.map(x=>`<button class="lnk" data-taxi="${x}">${taxis[x].name}</button>`).join(", ")}.</p>` : ""}
    <h3 style="margin-top:16px">Bolt</h3><p class="muted">Bolt works in Nicosia, Limassol, Larnaca and Paphos, with fewer cars outside the towns. It opens the Bolt app if you have it, or the app store if you don’t.</p>
    <div class="chips"><button data-gh="bolt" class="cta">Open Bolt</button><a class="callbtn" href="${BOLT.store()}" target="_blank" rel="noopener">${BOLT.storeName()}</a></div>
    <h3 style="margin-top:16px">Tell a friend where you are</h3><p class="muted">Sends a map link of where you are right now, using your phone’s share menu (WhatsApp, Messages…). We don’t keep it.</p>
    <button data-gh="share" ${g.busy==="share" ? "disabled" : ""}>${g.busy==="share" ? "Finding you…" : "📍 Share my location"}</button>
    ${g.err ? `<p role="alert" style="color:var(--accent)">${g.err}</p>` : ""}
    <h3 style="margin-top:16px">Emergency</h3><a class="callbtn" href="tel:112" style="border-color:#E5484D">Call 112 (police, ambulance, fire)</a><p class="muted">112 works from any phone in Cyprus, free, in English and Greek.</p>
    <p style="margin-top:12px"><b>Never drink and drive.</b> <span class="muted">Stick with your friends, keep your phone charged, and drink some water before bed.</span></p>
    <button class="cta" data-gh="close" style="margin-top:12px;width:100%">Close</button></div></div>`;
}
function ghLocate(then){
  if(!navigator.geolocation){ s.gh.err = "This phone can’t share its location with the app."; s.gh.busy = null; render(true); return; }
  getFix(p=>{ if(!s.gh) return; s.gh.pos = {lat:p.coords.latitude, lng:p.coords.longitude}; s.gh.busy = null; s.gh.err = ""; then ? then() : render(true); },
    err=>{ if(!s.gh) return; s.gh.busy = null; s.gh.err = err.code===1 ? "Location is turned off for this site. You can allow it in your browser’s settings." : "We couldn’t find your location. Please try again."; render(true); },
  );
}
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-gh]"); if(!b) return;
  const v = b.dataset.gh;
  if(v==="open"){ s.gh = {pos:null, busy:null, err:""}; render(true); const h = document.getElementById("gh-h"); if(h) h.focus(); return; } // starts at the top, for screen readers too
  if(!s.gh) return;
  if(v==="close"){ s.gh = null; render(true); return; }
  if(v==="bolt"){ BOLT.open(); return; }
  if(v==="locate"){ s.gh.busy = "locate"; s.gh.err = ""; render(true); ghLocate(); return; }
  if(v==="share"){ s.gh.busy = "share"; s.gh.err = ""; render(true);
    ghLocate(()=>{ const p = s.gh.pos, url = `https://maps.google.com/?q=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`; render(true); shareIt("Where I am", "I’m here right now:", url); }); }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.gh){ s.gh = null; render(true); } });
// Bolt has no official web link into its app. Its old name's link (taxify://) still opens it.
// Android: Chrome opens the app, or the Play Store page if it isn't installed. iPhone: try the app, then the App Store if the page is still showing.
const ANDROID = /Android/i.test(navigator.userAgent);
const BOLT = {
  play:"https://play.google.com/store/apps/details?id=ee.mtakso.client",
  apple:"https://apps.apple.com/app/id675033630",
  web:"https://bolt.eu/en-cy/rides/",
  store(){ return ANDROID ? this.play : IOS ? this.apple : this.web; },
  storeName(){ return ANDROID ? "Get it on Google Play" : IOS ? "Get it on the App Store" : "Bolt’s website"; },
  open(){
    if(ANDROID){ location.href = "intent://#Intent;scheme=taxify;package=ee.mtakso.client;S.browser_fallback_url=" + encodeURIComponent(this.play) + ";end"; return; }
    if(!IOS){ window.open(this.web, "_blank", "noopener"); return; }
    const t = setTimeout(()=>{ if(!document.hidden) location.href = this.apple; }, 1500); // the app didn't open
    document.addEventListener("visibilitychange", ()=>{ if(document.hidden) clearTimeout(t); }, {once:true});
    location.href = "taxify://";
  }
};
// Leaving the panel for a taxi or bar page closes it
app.addEventListener("click", e=>{ if(s.gh && e.target.closest(".modal [data-taxi], .modal [data-bar]")) s.gh = null; }, true);

/* ===== Night planner: pick a date, add stops (shows or bars) with arrival times, choose a taxi home, save to your account ===== */
// A plan is {id, name, date, stops:[{bar, ev, time:"HH:MM"}], taxi}. Saved plans are private (table night_plans, migration 024).
// An unsaved plan is kept on this device, so it survives signing in (which leaves the page) and reloads.
const PLAN_MAX = 10, PLAN_DRAFT = "cn-plan-draft";
s.plans = []; // your saved plans
async function loadPlans(){
  if(!sb || !s.acct){ s.plans = []; return; }
  const {data} = await sb.from("night_plans").select("id,name,plan_date,stops,taxi_id,updated_at,theme,visibility").order("plan_date", {ascending:false});
  s.plans = (data || []).map(r=>({id:r.id, name:r.name, date:r.plan_date, stops:(r.stops || []).map(x=>({bar:x.bar, ev:x.ev || null, time:x.time})), taxi:r.taxi_id || null, theme:PLAN_THEMES[r.theme] ? r.theme : null, vis:r.visibility || "invite"}));
}
// Who can see a plan without being sent the link (117)
const PVIS = {invite:["🔗 Invite only", "Only people you send it to can open it."], friends:["🤝 Friends", "Your friends can find it in Open plans and join."], public:["🌍 Everyone", "Anyone can find it in Open plans and join."]};
function planVisCard(x){
  const v = x.vis || "invite";
  return `<div class="card"><h3>👀 Who can see this plan</h3><div class="chips" role="radiogroup" aria-label="Who can see this plan">${Object.entries(PVIS).map(([k, [l]])=>`<button role="radio" aria-checked="${v===k}" class="${v===k ? "on" : ""}" data-pvis="${k}">${v===k ? "✓ " : ""}${l}</button>`).join("")}</div>
    <p class="muted" style="margin-bottom:0">${PVIS[v][1]} People who join see your display name and the stops.</p></div>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-pvis]"); if(!b || s.view!=="myplan" || !sb) return;
  const x = s.plans.find(z=>z.id===s.id); if(!x) return; const old = x.vis, v = b.dataset.pvis; if(v===old) return;
  x.vis = v; render(true);
  const {error} = await sb.rpc("set_plan_visibility", {p_id:x.id, p_vis:v});
  if(error){ x.vis = old; toolNote("Couldn’t save", "Something went wrong saving that. Please try again."); } else OPENP.at = 0;
  render(true); });
// Open plans: upcoming plans shared with friends or everyone, listed in What's on
const OPENP = {at:0, rows:null, busy:false};
function loadOpenPlans(){
  if(!sb || OPENP.busy || Date.now() - OPENP.at < 120000) return;
  OPENP.busy = true; sb.rpc("open_plans").then(({data})=>{ OPENP.busy = false; OPENP.at = Date.now(); OPENP.rows = data || []; render(true); });
}
function openPlansHtml(){
  loadOpenPlans(); const r = (OPENP.rows || []).filter(p=>!p.mine);
  if(!r.length) return "";
  return foldCard("openplans", `🗓 Open plans (${r.length})`, false, `<p class="muted">Nights out that members have opened up to ${s.acct ? "their friends or " : ""}everyone. Tap one to see the stops and join.</p>${r.map(p=>`<button class="card" data-openplan="${esc(p.id)}" style="gap:4px"><b>${esc(p.name)}</b><span class="muted">${fmtLong(p.date)} · by ${esc(p.owner || "a member")} · ${p.stops===1 ? "1 stop" : p.stops + " stops"}${p.first ? ", starting at " + esc(p.first) : ""} · ${p.going} going${p.in ? " · ✓ you’re in" : ""}${p.visibility==="friends" ? " · 🤝 friends" : ""}</span></button>`).join("")}`);
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-openplan]"); if(!b) return; openShared(b.dataset.openplan, ""); });
const minsOf = t => { const [h, m] = t.split(":").map(Number); return (h<6 ? h+24 : h)*60 + m; }; // the night runs past midnight
const hhmmOf = n => pad(Math.floor(n/60)%24) + ":" + pad(n%60);
const planDefaultName = d => "Night out, " + fmt(d);
function newPlan(date){ const d = date && date>=nightOf() ? date : nightOf(); return {id:null, name:planDefaultName(d), date:d, stops:[], taxi:null, autoName:true, dirty:false}; }
const sortStops = p => p.stops.sort((a,b)=>minsOf(a.time)-minsOf(b.time));
function keepDraft(){ const p = s.plan; if(!p) return; p.dirty = true; try{ localStorage.setItem(PLAN_DRAFT, JSON.stringify(p)); }catch(err){} }
function dropDraft(){ try{ localStorage.removeItem(PLAN_DRAFT); }catch(err){} }
function readDraft(){ try{ const p = JSON.parse(localStorage.getItem(PLAN_DRAFT) || "null"); return p && Array.isArray(p.stops) ? p : null; }catch(err){ return null; } }
function sharePlan(p){
  const lines = p.stops.filter(x=>bars[x.bar]).map((x,i)=>{ const ev = x.ev && events.find(z=>z.id===x.ev); return `${i+1}. ${x.time} ${plain(bars[x.bar].name)}${ev ? ` – ${plain(ev.title)}` : ""}`; });
  const tx2 = p.taxi && taxis[p.taxi];
  shareIt(plain(p.name), `${plain(p.name)} – ${fmtLong(p.date)}\n${lines.join("\n")}${tx2 ? `\nHome: ${plain(tx2.name)}${tx2.phone ? " " + tx2.phone : ""}` : ""}\nPlanned on Cyprus Nights`, siteUrl(p.stops[0] ? "bar=" + encodeURIComponent(p.stops[0].bar) : ""));
}
// A saved plan's own page: what's planned, with Edit, Share and Delete
function showMyPlan(id){
  const x = s.plans.find(z=>z.id===id); if(!x) return;
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "myplan"; s.id = id; s.plan = {...JSON.parse(JSON.stringify(x)), autoName:false, dirty:false}; s.planMsg = null; render(false); scrollTo(0,0);
}
function myPlanView(){
  const x = s.plans.find(z=>z.id===s.id), back = `<button class="back" data-back>← Back</button>`;
  if(!x) return back + `<div class="card"><p>This plan isn’t there any more. It may have been deleted.</p></div>`;
  if(!s.plan || s.plan.id!==x.id || s.plan.dirty) s.plan = {...JSON.parse(JSON.stringify(x)), autoName:false, dirty:false};
  const p = s.plan, night = nightOf(), past = x.date < night, stops = x.stops.filter(z=>bars[z.bar]);
  const when = `${fmtLong(x.date)}${x.date===night ? " (tonight)" : past ? " (past)" : ""}`;
  const stopsHtml = stops.length ? `<ol class="mp-stops">${stops.map(z=>{ const ev = z.ev && events.find(e=>e.id===z.ev), b = bars[z.bar];
      return `<li><span class="mp-time">${esc(z.time || "")}</span><span><button class="lnk" data-bar="${z.bar}">${b.name}</button> <span class="muted">${b.area}</span>${ev ? `<br><button class="lnk" data-show="${evKey(ev)}">🎤 ${ev.title}</button>${s.going && s.going.has(ev.id) ? ` <span class="tag">Going</span>` : ""}` : ""}</span></li>`; }).join("")}</ol>` : `<p class="muted">No stops yet. Tap Edit to add some.</p>`;
  const tx = x.taxi && taxis[x.taxi];
  const home = tx ? `<div class="card"><h3>🚕 Home with</h3><p><button class="lnk" data-taxi="${x.taxi}">${tx.name}</button>${tx.phone ? ` · <a href="tel:${esc(tx.phone)}">Call ${esc(tx.phone)}</a>` : ""}</p></div>` : `<div class="card"><h3>🚕 Getting home</h3><p class="muted">No taxi chosen yet. Tap Edit to pick one.</p></div>`;
  const notGoing = past ? [] : stops.map(z=>z.ev && events.find(e=>e.id===z.ev)).filter(e=>e && !evPast(e) && !(s.going && s.going.has(e.id)));
  const ownThemes = Object.keys(PLAN_THEMES).filter(k=>ownsItem("theme:" + k));
  const themePick = `<div class="card"><h3>🎨 Theme</h3>${ownThemes.length ? `<label for="mp-theme" class="sr-only">Plan theme</label><select id="mp-theme" data-mptheme><option value="">No theme</option>${ownThemes.map(k=>`<option value="${k}"${x.theme===k ? " selected" : ""}>${PLAN_THEMES[k][1]} ${PLAN_THEMES[k][0]}</option>`).join("")}</select><p class="muted">Friends see the theme when they open your invite.</p>` : `<p class="muted">Dress up this plan with a theme, like Beach night or Birthday. Themes are 30 points each in the <button class="lnk" data-shop="open">points shop</button>.</p>`}</div>`;
  return back + `<div class="${x.theme ? "pth pth-" + x.theme : ""}"><p class="tag">${x.theme ? PLAN_THEMES[x.theme][1] + " " : ""}Your plan</p><h1 style="font-size:26px">${esc(x.name)}</h1><p class="muted">${when} · ${stops.length===1 ? "1 stop" : stops.length + " stops"}</p></div>
    <div class="card"><div class="chips"><button class="cta" data-mp="edit">✏️ Edit</button>${stops.length ? `<button data-mp="share">↗ Share</button>` : ""}${notGoing.length ? `<button data-mp="going">＋ Going to ${notGoing.length===1 ? "this show" : `all ${notGoing.length} shows`}</button>` : ""}<button data-mp="del">🗑 Delete</button></div>${past ? `<p class="muted">This night has passed. Tap Edit and pick a new date to reuse the plan.</p>` : ""}</div>
    <div class="card"><h3>The night</h3>${stopsHtml}</div>${home}${past ? "" : planVisCard(x)}${planFriendsHtml(p)}${themePick}`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mp]"); if(!b || s.view!=="myplan") return;
  const x = s.plans.find(z=>z.id===s.id); if(!x) return; const v = b.dataset.mp;
  if(v==="edit"){ openPlanner({...JSON.parse(JSON.stringify(x)), autoName:false, dirty:false}); return; }
  if(v==="share"){ sharePlan(x); return; }
  if(v==="going"){
    b.disabled = true; let n = 0;
    for(const ev of x.stops.map(z=>z.ev && events.find(q=>q.id===z.ev)).filter(q=>q && !evPast(q) && !s.going.has(q.id))){
      const {data, error} = await sb.rpc("set_going", {p_event:ev.id, p_on:true});
      if(!error){ s.going.set(ev.id, data && data.remind_at); GOING[ev.id] = (GOING[ev.id] || 0) + 1; n++; }
    }
    toolNote(n ? "You’re going!" : "Couldn’t update", n ? `You’re going to ${n===1 ? "1 show" : n + " shows"}. We’ll remind you an hour before each one starts.` : "Something went wrong. Please try again.");
    render(true); return;
  }
  if(v==="del"){
    if(!confirm(`Delete “${plain(x.name)}”? This can’t be undone.`)) return;
    b.disabled = true;
    const {error} = await sb.rpc("delete_plan", {p_id:x.id});
    if(error){ toolNote("Couldn’t delete", "We couldn’t delete the plan. Please try again."); render(true); return; }
    s.plans = s.plans.filter(z=>z.id!==x.id); s.plan = null;
    const bk = s.stack.pop(); if(bk){ s.tab = bk.tab; s.view = bk.view; s.id = bk.id; } else s.view = null;
    toolNote("Plan deleted", `“${esc(x.name)}” was deleted.`); render(false);
  }
});
function openPlanner(plan){
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "plan"; s.id = null;
  s.plan = plan; s.pq = ""; s.planMsg = null; render(false);
}
// The start of a show as "HH:MM" in Cyprus time, for its arrival time
function showHHMM(e){ const hm = startHM(e); return hm ? pad(hm[0]) + ":" + pad(hm[1]) : null; }
function addStop(bar, ev){
  const p = s.plan; if(!p || !bars[bar]) return;
  if(p.stops.length>=PLAN_MAX){ s.planMsg = `A plan can have up to ${PLAN_MAX} stops.`; return; }
  const e = ev && events.find(x=>x.id===ev), last = p.stops[p.stops.length-1];
  const time = (e && showHHMM(e)) || (last ? hhmmOf(Math.min(minsOf(last.time) + 90, 29*60 + 59)) : "20:00");
  p.stops.push({bar, ev: e ? e.id : null, time}); sortStops(p); s.planMsg = null; keepDraft();
}
// Open or closed at the planned time (after midnight counts as the next day's early hours)
function stopOpen(p, st){ const m = minsOf(st.time); return openState(st.bar, m>=1440 ? addDays(p.date, 1) : p.date, m % 1440); }
const legTxt = m => m<=1500 ? `${mTxt(m)}, ${walkTxt(m)}` : `${mTxt(m)}, too far to walk: take a taxi`;
const barPos = k => BPOS[k] ? {lat:BPOS[k][1], lng:BPOS[k][0]} : null;
function stopHtml(p, st, i){
  const b = bars[st.bar], shows = events.filter(e=>e.bar===st.bar && e.date===p.date).sort(evOrder), e = st.ev && events.find(x=>x.id===st.ev);
  const prev = p.stops[i-1], a = prev && barPos(prev.bar), c = barPos(st.bar);
  const leg = a && c && prev.bar!==st.bar ? `<p class="muted" style="margin:0 0 6px">↓ From ${bars[prev.bar].name}: ${legTxt(distM(a.lat, a.lng, c.lat, c.lng))}</p>` : "";
  const o = stopOpen(p, st), openTxt = o==="open" ? `Open at ${st.time} by its published hours` : o==="closed" ? `<b>Closed at ${st.time}</b> by its published hours. Pick another time or check with the bar.` : "Opening hours not published";
  const showSel = shows.length ? `<label class="muted" for="ps-${i}">Show</label><select id="ps-${i}" data-pshow="${i}"><option value="">No particular show</option>${shows.map(x=>`<option value="${x.id}" ${x.id===st.ev ? "selected" : ""}>${esc(plain(x.title))}, ${esc(plain(x.traw || "time not published"))}</option>`).join("")}</select>`
    : st.ev && !e ? `<p class="muted">The show you picked isn’t scheduled any more.</p>` : `<p class="muted">No shows published here on this date.</p>`;
  return `${leg}<div class="card" style="gap:8px"><div style="display:flex;gap:10px;align-items:center"><span class="tag" style="font-size:18px">${i+1}</span><button class="lnk" data-bar="${st.bar}" style="flex:1;text-align:left"><b>${b.name}</b><br><span class="muted" style="font-weight:400">${b.area}</span></button></div>
    <div style="display:flex;gap:10px;align-items:center"><label class="muted" for="pt-${i}">Arrive at</label><input type="time" id="pt-${i}" data-ptime="${i}" value="${st.time}" style="flex:1;min-width:0"></div>
    ${showSel}<p class="muted" style="margin:0">${openTxt}</p>${e ? `<p style="margin:0">🎵 ${showLink(e)} <span class="muted">· ${e.time}</span></p>` : ""}
    <div class="chips"><button data-pdel="${i}" aria-label="Remove ${esc(plain(b.name))} from the plan">Remove</button></div></div>`;
}
// Suggestions for the next stop: that night's shows, then your favourite bars, nearest to the last stop first
function planFrom(p){ const l = p.stops[p.stops.length-1]; return (l && barPos(l.bar)) || s.user; }
function planSuggest(p){
  const from = planFrom(p), km = k => BPOS[k] ? distM(from.lat, from.lng, BPOS[k][1], BPOS[k][0]) : 1e9, have = new Set(p.stops.map(x=>x.ev).filter(Boolean));
  const shows = events.filter(e=>e.date===p.date && !have.has(e.id) && showOk(e)).sort((a,b)=>km(a.bar)-km(b.bar)).slice(0, 12);
  const favs = [...s.favs].filter(f=>f.startsWith("venue:")).map(f=>f.slice(6)).filter(k=>bars[k] && !p.stops.some(x=>x.bar===k)).sort((a,b)=>km(a)-km(b)).slice(0, 8);
  return {shows, favs, km};
}
// Bars for the next stop: nearest to the last stop (or the "You" marker) first; typing narrows the list
s.pqn = 15;
function planSearchHtml(){
  const q = fold(s.pq || "").trim(), p = s.plan, from = planFrom(p), words = q.split(/\s+/).filter(Boolean);
  const km = k => BPOS[k] ? distM(from.lat, from.lng, BPOS[k][1], BPOS[k][0]) : 1e12;
  const all = BAR_KEYS.filter(k=>!words.length || words.every(w=>fold(bars[k].name + " " + bars[k].area).includes(w))).sort((a,b)=>km(a)-km(b)), hits = all.slice(0, s.pqn);
  if(!hits.length) return `<p class="muted">No bars match “${esc(s.pq.trim())}”. Try fewer letters or another spelling.</p>`;
  return `<p class="muted">${words.length ? `${all.length} ${all.length===1 ? "bar matches" : "bars match"}, nearest` : "Nearest"} to ${p.stops.length ? "your last stop" : "the blue “You” marker on the map"} first.</p>` + hits.map(k=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area}${BPOS[k] ? " · " + mTxt(distM(from.lat, from.lng, BPOS[k][1], BPOS[k][0])) : ""}</span></span>${p.stops.some(x=>x.bar===k) ? `<span class="muted" style="flex:none">In your plan</span>` : `<button data-padd="${k}" style="flex:none">＋ Add</button>`}</div>`).join("") + (all.length>hits.length ? `<button data-pqmore style="margin-top:8px">Show more bars (${all.length - hits.length} more)</button>` : "");
}
app.addEventListener("click", e=>{ if(e.target.closest("[data-pqmore]")){ s.pqn += 15; const r = document.getElementById("pl-res"); if(r) r.innerHTML = planSearchHtml(); } });
function planTaxiHtml(p){
  const last = p.stops[p.stops.length-1]; if(!last) return `<p class="muted">Add a stop first, and we’ll suggest taxis near your last one.</p>`;
  const c = barPos(last.bar); if(!c) return "";
  const lm = minsOf(last.time) + 120, iso = lm>=1440 ? addDays(p.date, 1) : p.date, t = lm % 1440;
  const rec = (BREC[last.bar] || []).filter(k=>taxis[k] && BPOS[k]);
  const near = TAXI_KEYS.filter(k=>BPOS[k] && !rec.includes(k)).map(k=>[k, distM(c.lat, c.lng, BPOS[k][1], BPOS[k][0])]).filter(x=>x[1]<=30000).sort((a,b)=>a[1]-b[1]).slice(0, 3).map(x=>x[0]);
  const list = rec.concat(near); if(p.taxi && taxis[p.taxi] && !list.includes(p.taxi)) list.unshift(p.taxi);
  if(!list.length) return `<p class="muted">We don’t list a taxi firm near ${bars[last.bar].name} yet. Bolt works in the main towns, or ask the bar to call you a taxi.</p>`;
  return `<p class="muted">Near your last stop, ${bars[last.bar].name}. “Open” is checked about 2 hours after you arrive there (${hhmmOf(lm)}).</p>` + list.map(k=>{ const x = taxis[k], st = openState(k, iso, t), on = p.taxi===k, m = distM(c.lat, c.lng, BPOS[k][1], BPOS[k][0]);
    return `<div class="card" style="flex-direction:row;align-items:center;gap:12px">${ltHtml(st)}<span style="flex:1;min-width:0"><button class="lnk" data-taxi="${k}" style="text-align:left"><b>${x.name}</b></button><br><span class="muted">${mTxt(m)} away · ${st==="open" ? "Open then" : st==="closed" ? "Closed then" : "Hours not published"}${rec.includes(k) ? ` · 👍 ${esc(plain(bars[last.bar].name))} recommends` : ""}</span></span><button data-ptaxi="${k}" class="${on ? "on" : ""}" aria-pressed="${on}" style="flex:none">${on ? "✓ Chosen" : "Choose"}</button></div>`; }).join("") + (p.taxi && taxis[p.taxi] && taxis[p.taxi].tel ? `<a class="callbtn" href="tel:${taxis[p.taxi].tel}">Call ${taxis[p.taxi].name}</a>` : "");
}
function planView(){
  const p = s.plan; if(!p) return `<button class="back" data-back>← Back</button><div class="card"><p>This plan isn’t open any more.</p></div>`;
  const night = nightOf(), sg = planSuggest(p), past = p.date < night, evs = p.stops.map(x=>x.ev && events.find(e=>e.id===x.ev)).filter(e=>e && !evPast(e));
  const notGoing = evs.filter(e=>!s.going.has(e.id));
  const head = `<button class="back" data-back>← Back</button><h1 style="font-size:26px">${p.id ? "Your plan" : "Plan a night"}</h1><p class="muted">Pick a night, add the places you want to go in order, and choose a taxi home. ${s.acct ? "Save it to find it again under “My plans” on your account page." : "Sign in to save it to your account."}</p>`;
  const top = `<div class="card"><label class="muted" for="pl-name">Name</label><input id="pl-name" data-pname maxlength="80" value="${esc(p.name)}">
    <label class="muted" for="pl-date" style="margin-top:8px">Date</label><div class="chips"><button data-pstep="-1" aria-label="Previous day" ${p.date<=night ? "disabled" : ""}>‹</button><input type="date" id="pl-date" data-pdate value="${p.date}" min="${past ? p.date : night}" style="flex:1;min-width:0"><button data-pstep="1" aria-label="Next day">›</button></div>
    <p class="muted" style="margin:0">${fmtLong(p.date)}${p.date===night ? " (tonight)" : ""}${past ? ". This night has passed. You can still look at it, or pick a new date to reuse it." : ""}</p></div>`;
  const stops = `<h2 style="font-size:20px;margin-top:8px">Your night</h2>${p.stops.length ? p.stops.map((st,i)=>stopHtml(p, st, i)).join("") + `<p class="muted">Stops are kept in order of arrival time. Times after midnight count as the same night.</p>` : `<div class="card"><p class="muted">No stops yet. Add a show or a bar below.</p></div>`}${s.planMsg ? `<p role="alert" style="color:var(--accent)">${s.planMsg}</p>` : ""}`;
  const add = p.stops.length>=PLAN_MAX ? `<div class="card"><p class="muted">That’s the most stops a plan can have (${PLAN_MAX}).</p></div>` : `<div class="card"><h3>Add a stop</h3>
    ${foldCard("pl:shows", `Shows on ${fmt(p.date)} (${sg.shows.length})`, true, tfHtml("plan", true) + (sg.shows.length ? `<p class="muted">Nearest to ${p.stops.length ? "your last stop" : "the blue “You” marker on the map"} first.</p>` + sg.shows.map(e=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${e.title}</b><br><span class="muted">${bars[e.bar].name} · ${e.time}${BPOS[e.bar] ? " · " + mTxt(sg.km(e.bar)) : ""}</span></span><button data-padd="${e.bar}" data-pev="${e.id}" style="flex:none">＋ Add</button></div>`).join("") : `<p class="muted">${s.tf.size ? "No shows match your filter on this date." : "No shows published for this date yet. You can still add bars."}</p>`))}
    ${sg.favs.length ? foldCard("pl:favs", "Your favourite bars", false, sg.favs.map(k=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>♥ ${bars[k].name}</b><br><span class="muted">${bars[k].area}${BPOS[k] ? " · " + mTxt(sg.km(k)) : ""}</span></span><button data-padd="${k}" style="flex:none">＋ Add</button></div>`).join("")) : ""}
    ${foldCard("pl:bars", "Bars, nearest first", true, `<label class="sr-only" for="pl-q">Search bars</label><input id="pl-q" data-pq type="search" placeholder="🔍 Search bars by name or area" value="${esc(s.pq || "")}" autocomplete="off"><div id="pl-res">${planSearchHtml()}</div>`)}</div>`;
  const lastSt = p.stops[p.stops.length-1], lp = lastSt && barPos(lastSt.bar), lm2 = lastSt ? minsOf(lastSt.time) + 120 : 0;
  const home = `<h2 style="font-size:20px;margin-top:8px">Getting home</h2><div class="card">${planTaxiHtml(p)}<p class="muted">Never drink and drive. On the night, “Get home” at the top of every page finds taxis open near you.</p></div>`;
  const acts = `<div class="card"><div class="chips"><button class="cta" data-plan="save">${s.acct ? (p.id ? "Save changes" : "Save plan") : "Sign in to save"}</button>${p.stops.length ? `<button data-plan="share">↗ Share plan</button>` : ""}${s.acct && notGoing.length ? `<button data-plan="going">＋ Going to ${notGoing.length===1 ? "this show" : `all ${notGoing.length} shows`}</button>` : ""}${p.id ? `<button data-plan="new">＋ New plan</button><button data-plan="del">Delete plan</button>` : p.stops.length ? `<button data-plan="new">Start again</button>` : ""}</div>
    ${p.dirty && p.id ? `<p class="muted">You have changes that aren’t saved yet.</p>` : !p.id && p.stops.length && s.acct ? `<p class="muted">This plan isn’t saved yet.</p>` : ""}${s.acct && notGoing.length ? `<p class="muted">“Going” reminds you an hour before each show.</p>` : ""}</div>`;
  return head + top + autoPlanCard(p) + stops + add + home + acts + planFriendsHtml(p);
}
// Changes inside the planner
app.addEventListener("input", e=>{
  const t = e.target, p = s.plan; if(!p || s.view!=="plan" || !t.dataset) return;
  if("pname" in t.dataset){ p.name = t.value; p.autoName = false; keepDraft(); }
  else if("pq" in t.dataset){ s.pq = t.value; s.pqn = 15; const r = document.getElementById("pl-res"); if(r) r.innerHTML = planSearchHtml(); }
});
app.addEventListener("change", e=>{
  const t = e.target, p = s.plan; if(!p || s.view!=="plan" || !t.dataset) return;
  if("pdate" in t.dataset && t.value){ setPlanDate(p, t.value); render(true); }
  else if("ptime" in t.dataset && t.value){ p.stops[+t.dataset.ptime].time = t.value.slice(0,5); sortStops(p); keepDraft(); render(true); }
  else if("pshow" in t.dataset){ const st = p.stops[+t.dataset.pshow], ev = t.value && events.find(x=>x.id===t.value); st.ev = ev ? ev.id : null; if(ev && showHHMM(ev)) st.time = showHHMM(ev); sortStops(p); keepDraft(); render(true); }
});
// Changing the date keeps the bars but drops shows that aren't on the new date
function setPlanDate(p, d){
  if(d===p.date) return;
  p.date = d; if(p.autoName) p.name = planDefaultName(d);
  p.stops.forEach(st=>{ if(st.ev){ const e = events.find(x=>x.id===st.ev); if(!e || e.date!==d){ const same = e && events.find(x=>x.bar===st.bar && x.date===d && x.title===e.title); st.ev = same ? same.id : null; } } });
  keepDraft();
}
const PLANERR = {bad_name:"Please give your plan a name (up to 80 characters).", bad_stops:"One of the stops couldn’t be saved. Please check the times and try again.", bad_date:"Please choose a date within the next year.", bad_taxi:"That taxi firm isn’t listed any more. Please choose another.", too_many:"You can keep up to 100 plans. Delete some old ones first.", not_found:"This plan was deleted, perhaps on another device. Save it again as a new plan.", sign_in_required:"Please sign in again to save your plan."};
app.addEventListener("click", async e=>{
  if(s.view!=="plan" || !s.plan) return;
  const p = s.plan, t = e.target;
  const add = t.closest("[data-padd]"); if(add){ addStop(add.dataset.padd, add.dataset.pev || null); render(true); return; }
  const del = t.closest("[data-pdel]"); if(del){ p.stops.splice(+del.dataset.pdel, 1); keepDraft(); render(true); return; }
  const tx = t.closest("[data-ptaxi]"); if(tx){ p.taxi = p.taxi===tx.dataset.ptaxi ? null : tx.dataset.ptaxi; keepDraft(); render(true); return; }
  const st = t.closest("[data-pstep]"); if(st){ const d = addDays(p.date, +st.dataset.pstep); if(d>=nightOf()) setPlanDate(p, d); render(true); return; }
  const b = t.closest("[data-plan]"); if(!b) return;
  const v = b.dataset.plan;
  if(v==="save"){
    if(!s.acct){ keepDraft(); goLogin(); return; }
    const name = (p.name || "").trim() || planDefaultName(p.date);
    b.disabled = true; b.textContent = "Saving…";
    const {data, error} = await sb.rpc("save_plan", {p_id:p.id, p_name:name, p_date:p.date, p_stops:p.stops.map(x=>({bar:x.bar, ev:x.ev, time:x.time})), p_taxi:p.taxi});
    if(error){ const k = Object.keys(PLANERR).find(x=>(error.message || "").includes(x)); s.planMsg = k ? PLANERR[k] : "We couldn’t save your plan. Please check your connection and try again."; if(k==="not_found") p.id = null; render(true); return; }
    p.id = data; p.name = name; p.dirty = false; dropDraft(); await loadPlans();
    toolNote("Plan saved", `“${esc(name)}” is saved. You’ll find it under “My plans” on your account page.`); render(true); return;
  }
  if(v==="share"){ sharePlan(p); return; }
  if(v==="going"){
    b.disabled = true; let n = 0;
    for(const ev of p.stops.map(x=>x.ev && events.find(z=>z.id===x.ev)).filter(z=>z && !evPast(z) && !s.going.has(z.id))){
      const {data, error} = await sb.rpc("set_going", {p_event:ev.id, p_on:true});
      if(!error){ s.going.set(ev.id, data && data.remind_at); GOING[ev.id] = (GOING[ev.id] || 0) + 1; n++; }
    }
    toolNote(n ? "You’re going!" : "Couldn’t update", n ? `You’re going to ${n===1 ? "1 show" : n + " shows"}. We’ll remind you an hour before each one starts.` : "Something went wrong. Please try again.");
    render(true); return;
  }
  if(v==="auto"){
    if(!hasTaste()){ s.ky = true; render(true); return; }
    if(p.stops.length && !confirm("Replace the stops in this plan with a suggestion?")) return;
    const r = autoPlan(p); s.planMsg = r.msg || (r.ok ? "Here’s a night that suits you. Change the times, swap bars or pick another taxi below, then save it." : null);
    render(true); return;
  }
  if(v==="new"){ if(p.dirty && p.stops.length && !confirm("Start a new plan? Changes you haven’t saved will be lost.")) return; s.plan = newPlan(p.date>=nightOf() ? p.date : null); s.pq = ""; s.planMsg = null; dropDraft(); render(true); return; }
  if(v==="del"){
    if(!confirm(`Delete “${plain(p.name)}”? This can’t be undone.`)) return;
    b.disabled = true;
    const {error} = await sb.rpc("delete_plan", {p_id:p.id});
    if(error){ s.planMsg = "We couldn’t delete the plan. Please try again."; render(true); return; }
    s.plans = s.plans.filter(x=>x.id!==p.id); dropDraft(); s.plan = null;
    const back = s.stack.pop(); if(back){ s.tab = back.tab; s.view = back.view; s.id = back.id; } else s.view = null;
    toolNote("Plan deleted", `“${esc(p.name)}” was deleted.`); render(false);
  }
});
/* ===== Personal fit, from "Your kind of night" on the account page =====
   A "need" must be there, a "prefer" only ranks a bar higher.
   Place tags (sea view, wheelchair access...) are about the bar itself.
   What's-on tags (karaoke, rock...) can come from the bar's own tags or from its shows. */
const hasTaste = () => !!(s.acct && (s.prefs.size || s.needs.size || s.dislikes.size || s.refuses.size));
const tagName = t => (TAG_V[t] || TAG_A[t] || t).replace(/^\W+\s*/u, "");
function hasTag(k, t, date){
  const tags = bars[k].tags || [];
  if(TF_PLACE.includes(t)) return tags.includes(t);
  if(!TF_STYLE.includes(t) && tags.includes(t)) return true;
  const end = addDays(TODAY, 30);
  return events.some(e=>e.bar===k && (date ? e.date===date : e.date>=TODAY && e.date<=end) && showMatches(e, t));
}
function fitOf(k, date){
  return {miss:[...s.needs].filter(t=>!hasTag(k, t, date)), likes:[...s.prefs].filter(t=>hasTag(k, t, date)),
    dis:[...s.dislikes].filter(t=>hasTag(k, t, date)), bad:[...s.refuses].filter(t=>hasTag(k, t, date))};
}
function fitLine(f){
  const likes = f.likes.length ? `${f.likes.length} of your likes: ${f.likes.map(tagName).join(", ")}` : "";
  const dis = f.dis.length ? `👎 You dislike: ${f.dis.map(tagName).join(", ")}` : "";
  if(f.bad.length) return `⛔ Has something you refuse: ${f.bad.map(tagName).join(", ")}`;
  if(f.miss.length) return `✗ Missing what you need: ${f.miss.map(tagName).join(", ")}`;
  const parts = [s.needs.size ? "✓ Has everything you need" : "", likes ? (s.needs.size ? "" : "♥ ") + likes : "", dis].filter(Boolean);
  return parts.length ? parts.join(" · ") : `<span class="muted">None of your likes listed here yet</span>`;
}
// Bars tab, "For you": places you refuse or that miss a need last, then likes minus dislikes, then rating
function fitSort(keys){
  const F = {}, val = k => { const a = winScore(k); return a ? a.avg + a.n/1e4 : -1; };
  keys.forEach(k=>F[k] = fitOf(k));
  const out = k => (F[k].bad.length ? 2 : 0) + (F[k].miss.length ? 1 : 0), net = k => F[k].likes.length - F[k].dis.length;
  keys.sort((a,b)=>out(a) - out(b) || net(b) - net(a) || val(b) - val(a) || evCount(b) - evCount(a));
  return F;
}

/* ===== "Plan my night for me": 1–3 bars near the "You" marker, in walking order, ending with a taxi =====
   Place needs must hold at every stop; what's-on needs (karaoke, rock...) at one stop or more. */
const WALK_MAX = 1500;
function autoPlan(p){
  const from = s.user, date = p.date, pNeeds = [...s.needs].filter(t=>TF_PLACE.includes(t)), wNeeds = [...s.needs].filter(t=>!TF_PLACE.includes(t));
  const near = (a, k) => BPOS[k] ? distM(a.lat, a.lng, BPOS[k][1], BPOS[k][0]) : 1e9;
  const rating = k => { const a = agg(vRev(k)); return a ? a.avg : 0; };
  const pool = BAR_KEYS.filter(k=>!bars[k].test && isBar(k) && BPOS[k] && near(from, k)<=12000 && pNeeds.every(t=>hasTag(k, t, date)) && ![...s.refuses].some(t=>hasTag(k, t)));
  const showScore = e => wNeeds.concat([...s.prefs]).filter(t=>showMatches(e, t)).length - [...s.dislikes].filter(t=>showMatches(e, t)).length;
  // The best show at a bar that night, starting no earlier than a given time
  const showAt = (k, after) => events.filter(e=>e.bar===k && e.date===date && showHHMM(e) && minsOf(showHHMM(e))>=after)
    .sort((a,b)=>(showScore(b) - showScore(a)) || minsOf(showHHMM(a)) - minsOf(showHHMM(b)))[0];
  const openAt = (k, m) => openState(k, m>=1440 ? addDays(date, 1) : date, m % 1440);
  const stops = [], used = new Set(), covered = new Set();
  let at = minsOf("20:00");
  while(stops.length<3){
    const last = stops.length ? barPos(stops[stops.length-1].bar) : null;
    let best = null;
    for(const k of pool){
      if(used.has(k) || (last && near(last, k)>WALK_MAX)) continue;
      const ev = showAt(k, stops.length ? at + 45 : at - 60), time = ev ? minsOf(showHHMM(ev)) : at;
      if(openAt(k, time)==="closed") continue;
      const f = fitOf(k, date), newNeeds = wNeeds.filter(t=>!covered.has(t) && hasTag(k, t, date)).length;
      const score = newNeeds*10 + f.likes.length*3 - f.dis.length*4 + (ev ? 4 : 0) + (openAt(k, time)==="open" ? 2 : 0) + rating(k) - (last ? near(last, k)/500 : near(from, k)/3000);
      if(!best || score>best.score) best = {k, ev, time, score};
    }
    if(!best) break;
    stops.push({bar:best.k, ev:best.ev ? best.ev.id : null, time:hhmmOf(Math.min(best.time, 29*60 + 59))});
    used.add(best.k); wNeeds.forEach(t=>{ if(hasTag(best.k, t, date)) covered.add(t); });
    at = best.time + 90;
  }
  if(!stops.length) return {ok:false, msg:`We couldn’t find a bar near the blue “You” marker${s.refuses.size ? " without anything you refuse" : ""}${pNeeds.length ? " that lists " + pNeeds.map(tagName).join(" and ") + " and is" : " that’s"} open that night. Move the marker on the map, or try another date.`};
  p.stops = stops; sortStops(p);
  // A taxi home: one the last bar recommends, else the nearest, open about two hours after the last arrival
  const lastSt = p.stops[p.stops.length-1], c = barPos(lastSt.bar), lm = minsOf(lastSt.time) + 120, iso = lm>=1440 ? addDays(date, 1) : date;
  const cand = (BREC[lastSt.bar] || []).filter(k=>taxis[k] && BPOS[k]).concat(TAXI_KEYS.filter(k=>BPOS[k]).sort((a,b)=>near(c, a)-near(c, b)).filter(k=>near(c, k)<=30000));
  p.taxi = cand.find(k=>openState(k, iso, lm % 1440)==="open") || cand.find(k=>openState(k, iso, lm % 1440)!=="closed") || null;
  const missed = wNeeds.filter(t=>!covered.has(t));
  keepDraft();
  return {ok:true, msg: missed.length ? `Here’s the closest match we found. None of the bars nearby has ${missed.map(tagName).join(" or ")} that night, so check other dates too.` : stops.length===1 ? "We found one bar that suits you, with no others within walking distance. You can add more stops below." : ""};
}
function autoPlanCard(p){
  const taste = hasTaste();
  return `<div class="card"><h3>✨ Plan my night for me</h3><p class="muted">We’ll pick up to 3 bars near the blue “You” marker on the map, within walking distance of each other, with shows on ${fmt(p.date)} where we can, and a taxi home. ${taste ? `They’ll have everything you <b>need</b> and as much as possible of what you <b>like</b>, from “Your kind of night” on your account page.` : `It works from what you like, so first tell us under “Your kind of night” on your account page.`} You can change anything afterwards.</p><div class="chips"><button class="cta" data-plan="auto">${p.stops.length ? "Replace my stops with a suggestion" : "Plan it for me"}</button></div></div>`;
}
// Suggestions need to know you: without any "Your kind of night" choices, explain instead of guessing
s.ky = false;
function kyHtml(){
  if(!s.ky) return "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ky-h"><div class="card"><h3 id="ky-h">We don’t know you well enough yet</h3><p>Cyprus Nights doesn’t know what kind of night you enjoy yet, so it can’t make suggestions for you.</p><p class="muted">${s.acct ? "Pick a few things you like (and anything you need, like wheelchair access) under “Your kind of night” on your account page. It only takes a minute, and you can change it any time." : "Sign in, then pick a few things you like (and anything you need, like wheelchair access) under “Your kind of night” on your account page. It only takes a minute."}</p><div class="chips"><button class="cta" data-ky="${s.acct ? "prefs" : "login"}" autofocus>${s.acct ? "Set my preferences" : "Sign in to set them"}</button><button data-ky="close">Not now</button></div></div></div>`;
}
// "For you" on the Bars tab asks first, before the shared sort buttons act
app.addEventListener("click", e=>{
  const b = e.target.closest('[data-sort="fit"]'); if(!b || hasTaste()) return;
  e.stopImmediatePropagation(); e.stopPropagation(); s.ky = true; render(true);
}, true);
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-ky]"); if(!b) return; const v = b.dataset.ky; s.ky = false;
  if(v==="login"){ goLogin(); return; }
  if(v==="prefs"){
    s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "acct"; s.fold["acct:prefs"] = true; render(false);
    const d = document.querySelector('details[data-fold="acct:prefs"]'); if(d){ d.scrollIntoView({block:"start"}); const f = d.querySelector("summary"); if(f) f.focus(); }
    return;
  }
  render(true);
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.ky){ s.ky = false; render(true); } });
/* ===== Night Out Passport: achievements (rules and progress live in the database, migration 036) ===== */
// Tier sets the points and the tile's look (also written in words, never colour alone)
const ACH_TIER = {bronze:{pts:10, word:"Bronze"}, silver:{pts:25, word:"Silver"}, gold:{pts:50, word:"Gold"}, legend:{pts:100, word:"Legendary"}};
// One-time (lifetime) achievements are worth more than repeatable ones
const LIFE_PTS = {bronze:25, silver:60, gold:125, legend:250};
const achPts = a => a && a.per==="life" ? LIFE_PTS[a.tier] : ACH_TIER[a.tier].pts;
// Monthly ones (per night, month, weekend or year) can be earned again and again; Lifetime ones once (migration 058)
const ACH_GROUPS = [
  ["month","Big nights", [
    ["triple","🎯","Triple Threat","Visit 3 bars in one night.","silver"],
    ["marathon","🏃","Marathon Night","Visit 5 bars in one night.","gold"]]],
  ["month","Your month", [
    ["m_visits4","🍻","Out and About","4 verified stays in one month.","bronze"],
    ["m_visits12","🎉","Big Month","12 verified stays in one month.","silver"],
    ["m_visits20","🪩","Party Month","20 verified stays in one month.","gold"],
    ["m_new3","🧭","Explorer","Try 3 bars you’ve never been to in one month.","bronze"],
    ["m_new8","🗺️","Trailfinder","Try 8 new bars in one month.","silver"],
    ["m_weekends","📅","Every Weekend","Go out on 4 different weekends (Friday to Sunday) in one month.","silver"],
    ["m_shows3","🎤","Gig-goer","Catch 3 shows in one month (a verified stay at the bar on a night an act plays).","bronze"],
    ["m_shows8","🎸","Music Lover","Catch 8 shows in one month.","silver"],
    ["m_rev3","✍️","Critic of the Month","Write 3 reviews in one month.","bronze"],
    ["m_rev10","📝","Prolific Critic","Write 10 reviews in one month.","silver"],
    ["m_stay90_3","🌙","Long Nights","Review 3 stays of 90 minutes or more in one month (stays the app checked automatically).","silver"],
    ["m_frnights4","🥂","Friends Month","Go out with friends on 4 nights in one month.","silver"]]],
  ["month","Seasonal (once a year)", [
    ["xmas","🎄","Christmas Crawl","Visit 3 different bars between 20 and 26 December.","silver"],
    ["countdown","🎆","Countdown","Go out on New Year’s Eve.","gold"],
    ["valentine","💘","Valentine’s Night","Go out on Valentine’s Day (14 February).","bronze"],
    ["halloween","🎃","Halloween Haunt","Go out on Halloween (31 October).","bronze"],
    ["summer","☀️","Summer Season","Visit 10 different bars between June and August.","gold"],
    ["epiphany","🕊️","Epiphany Night","Go out on Epiphany (Fota), 6 January.","silver"],
    ["birthday","🎂","Birthday Night","Go out on your birthday.","silver"]]],
  ["month","Leaderboard", [
    ["lb_m10","🔟","Top Ten","Finish a month in the top 10 of the people leaderboard.","silver"],
    ["lb_m3","🥉","On the Podium","Finish a month in the top 3.","gold"],
    ["lb_m1","🥇","Number One","Finish a month top of the leaderboard.","legend"]]],
  ["month","Hidden", [
    ["grand_tour","🚗","Grand Tour","Visit bars in all 5 districts in one Friday-to-Sunday weekend.","legend", true],
    ["many_hats","🎩","Many Hats","Be a Regular at 3 different bars in the same month.","gold", true]]],
  ["life","Getting out", [
    ["first_round","🍻","First Round","Verify your first visit to a bar.","bronze"],
    ["l_visits25","🙂","Familiar Face","25 verified stays.","silver"],
    ["l_visits100","🌃","Night Life","100 verified stays.","gold"],
    ["l_visits500","🌟","Living the Dream","500 verified stays.","legend"]]],
  ["life","Different bars", [
    ["bar_hopper","🗺️","Bar Hopper","Visit 10 different bars.","bronze"],
    ["connoisseur","🥃","Connoisseur","Visit 25 different bars.","silver"],
    ["legend","👑","Legend of the Night","Visit 50 different bars.","gold"],
    ["l_bars100","🌍","Been Everywhere","Visit 100 different bars.","legend"]]],
  ["life","Explorer", [
    ["local","🏠","Local Hero","Visit 10 different bars in one district.","silver"],
    ["l_local25","🏰","District Royalty","Visit 25 different bars in one district.","gold"],
    ["island","🏝️","Island Hopper","Visit a bar in every district.","legend"],
    ["regular","🍺","The Regular","Visit the same bar on 10 different nights.","silver"],
    ["l_regular50","🛋️","Part of the Furniture","Visit the same bar on 50 different nights.","gold"]]],
  ["life","Weekend streak", [
    ["weekend_4","📅","Weekend Warrior","Go out at least once a weekend, 4 weekends in a row.","silver"],
    ["weekend_12","🎟️","Season Ticket","Keep it going for 12 weekends in a row.","gold"],
    ["weekend_26","🔥","Half a Year of Weekends","Keep it going for 26 weekends in a row.","legend"]]],
  ["life","Shows", [
    ["l_shows10","🎶","Live Music Fan","Catch 10 shows (a verified stay at the bar on a night an act plays).","bronze"],
    ["l_shows50","🎤","Front Row","Catch 50 shows.","silver"],
    ["l_shows200","🏟️","Gig Legend","Catch 200 shows.","gold"],
    ["superfan","🎸","Superfan","See the same act play on 5 different nights.","gold"],
    ["l_superfan20","💜","Ultimate Fan","See the same act play on 20 different nights.","legend"],
    ["genre_explorer","🎼","Genre Explorer","See acts in 5 different music styles.","silver"],
    ["l_genres10","🎧","Eclectic Ears","See acts in 10 different music styles.","gold"]]],
  ["life","Reviews", [
    ["first_verdict","✍️","First Verdict","Write your first review.","bronze"],
    ["critic","⭐","Trusted Critic","Write 10 reviews.","silver"],
    ["voice","🎤","Voice of the Night","Write 25 reviews.","gold"],
    ["l_rev100","🏛️","Island Critic","Write 100 reviews.","legend"]]],
  ["life","Staying a while", [
    ["stayed_while","🛋️","Stayed a While","Review a stay of 90 minutes or more (a stay the app checked automatically).","silver"],
    ["l_stay90_10","🕰️","In No Rush","Review 10 stays of 90 minutes or more.","gold"],
    ["settled_in","🏡","Settled In","Review a stay of 3 hours or more (a stay the app checked automatically).","gold"],
    ["l_stay180_10","🔔","Closing Time Crew","Review 10 stays of 3 hours or more.","legend"]]],
  ["life","Friends", [
    ["first_friend","🤝","Plus One","Make your first friend on Cyprus Nights.","bronze"],
    ["l_friends10","👥","The Crew","Have 10 friends.","silver"],
    ["l_friends25","🦋","Social Butterfly","Have 25 friends.","gold"],
    ["with_friends","🍻","Out with Friends","Check in at the same bar on the same night as a friend.","bronze"],
    ["l_frnights10","🎉","Squad Goals","Go out with friends on 10 nights.","silver"],
    ["l_frnights50","💞","Inseparable","Go out with friends on 50 nights.","gold"]]],
  ["life","Leaderboard", [
    ["l_lb_m10","📊","Leaderboard Regular","Finish in the top 10 in 6 different months.","gold"],
    ["l_lb_m1","👑","Hall of Legends","Finish top of the leaderboard in 3 different months.","legend"]]],
  ["life","Hidden", [
    ["trailblazer","🧭","Trailblazer","Be the very first person to verify a visit at a bar.","silver", true],
    ["mission_master","🎯","Mission Master","Complete 4 weekly missions (visit and review).","gold", true]]]
];
const ACH_REPEAT = new Set();
const ACH = {}; for(const [per, , list] of ACH_GROUPS) for(const [code, icon, name, desc, tier, hidden] of list){ ACH[code] = {code, icon, name, desc, tier, hidden:!!hidden, per}; if(per==="month") ACH_REPEAT.add(code); }
// Levels have no cap. Level 1 to 2 costs one first night out; each level after costs 20% more than the one before.
// Visitors: 65 = full starter quest 35 + verified stay 2 + new-bar bonus 3 + review 5 + First Round 10 + First Verdict 10.
// Bars: 45 = a first busy night (10 people check in and verify 30, a review 5, Busy Night 10).
// Acts: 55 = 10 going 10 + 10 verified on the show night 20 + a review 5 + Busy Night 10 + Full Room 10.
// Levels 1-10 have names (visitors a noun, businesses the matching adjective); past 10: "Legend · 1st degree", "Legendary · 2nd degree"...
const ACH_NAMES = ["Newcomer","Explorer","Familiar Face","Crowd Favourite","Star","Hero","Celebrity","Famous Face","Icon","Legend"];
const LV_BASE = {member:65, venue:45, act:55};
const lvStart = (L, base) => Math.round(base * 5 * (1.2 ** (L - 1) - 1)); // points needed to reach level L
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th","st","nd","rd"][n % 10] || "th");
const lvName = (L, names) => L <= names.length ? names[L - 1] : `${names[names.length - 1]} · ${ordinal(L - names.length)} degree`;
function levelCalc(pts, names, base){
  pts = Math.max(0, +pts || 0); base = base || LV_BASE.member;
  let L = Math.floor(Math.log(pts / (base * 5) + 1) / Math.log(1.2)) + 1;
  while(lvStart(L + 1, base) <= pts) L++; while(L > 1 && lvStart(L, base) > pts) L--; // guard against rounding
  return {level:L, title:lvName(L, names), from:lvStart(L, base), next:[lvStart(L + 1, base), lvName(L + 1, names)]};
}
// How points are earned (the database gives them; see migration 037)
const PT_USES = [["Name colours and frames: from Stone and Driftwood up to the Majestic tier (Celestial, Dragonfire, Chromaflair, Infinity)", "15 to 11,250 points"], ["A tagline under your name", "300 points"], ["Beta Founder, a limited collectible sold only during the beta", "150 points"], ["Extra badge slots (second to fifth)", "60 / 150 / 400 / 900 points"], ["Swap your weekly mission (the first swap each week is free)", "5 points"], ["Choose your weekly mission from 3 bars", "15 points"], ["A streak freeze (keeps your weekend streak if you miss one weekend)", "20 points"], ["A plan theme", "25 points"], ["Pin a review to your trophy page", "40 points"], ["A passport cover (Gold is for Level 10 and up)", "100 / 250 points"], ["Achievement banners", "50 to 120 points"], ["Review photos / more review photos", "250 / 1,000 points"], ["Review videos (up to 20 seconds), after the beta", "2,500 points"], ["Change your display name", "500 points"]];
const PT_WAYS = [["Starter quest: each of the 5 first steps", "5"], ["Finishing the whole starter quest", "+10 bonus"], ["Verified stay (check in, then “Confirm”)", "2"], ["First visit to a bar you haven’t been to before", "+3 bonus"], ["Review after a verified stay confirmed by hand", "5"], ["Review after a stay the app checked automatically", "6 (under 1 hour), 8 (1 hour+), 10 (1½ hours+), 14 (2 hours+), 20 (3 hours+)"], ["This week’s mission: verified stay at your mission bar", "+15 bonus"], ["This week’s mission: review that visit", "+15 bonus"], ["First ever review of a bar or an act", "+10 bonus"], ["First review of a show (an act’s night at a bar)", "+5 bonus"], ["Be a Regular at a bar (3 nights there, each within 30 days of the last)", "+10 each bar, each month you keep it up"], ["District collection: 3 of a district’s 5 featured bars this month", "+15"], ["Island collection: a featured bar in every district this month", "+50"], ["Finish a challenge set by a bar", "the bar’s reward"], ["A thank-you from a bar to its Regulars", "the bar’s gift"], ["A problem report our team fixes", "5"], ["Repeatable achievement (monthly, seasonal, big nights)", "10 to 100, more for harder ones"], ["One-time (lifetime) achievement", "25 to 250, more for harder ones"]];
function ptLabel(h){
  const bar = k => bars[k] ? bars[k].name : "a bar";
  if(/^mission_swap:/.test(h.f)) return "Swapped your weekly mission";
  if(h.r==="starter") return h.f==="starter:all" ? "Starter quest complete" : "Starter quest: " + ((SQ_STEPS.find(x=>"starter:" + x[0]===h.f) || [0, "a first step"])[1]).toLowerCase();
  if(h.r==="grant") return "From Cyprus Nights, to spend: " + ((h.f || "").split(":").slice(2).join(":") || "gift");
  if(h.r==="adjust") return /^admin:/.test(h.f || "") ? "Adjusted by Cyprus Nights: " + (h.f.split(":").slice(2).join(":") || "correction") : "Points removed after a check of unusual check-ins";
  if(h.r==="regular") return "Regular at " + bar(h.f.split(":")[0]);
  if(h.r==="collection"){ const [sc, m] = h.f.includes(":") ? h.f.split(":") : ["all", h.f]; return (sc==="all" ? "Island collection: " : sc + " collection: ") + new Date(m + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"}); }
  if(h.r==="challenge") return "Bar challenge complete";
  if(h.r==="gift"){ const v = (h.f || "").split(":")[1]; return "Thanks from " + bar(v) + " to its Regulars"; }
  if(/^mission_pick:/.test(h.f || "")) return "Picked your weekly mission from 3 bars";
  if(/^name:/.test(h.f || "")) return "Bought the " + ((NAME_STYLES[h.f.slice(5)] || ["name colour"])[0]).toLowerCase();
  if(/^theme:/.test(h.f || "")) return "Bought a plan theme: " + ((PLAN_THEMES[h.f.slice(6)] || ["theme"])[0]);
  if(/^cover:/.test(h.f || "")) return "Bought a passport cover: " + ((COVERS[h.f.slice(6)] || ["cover"])[0]);
  if(h.f==="pin") return "Bought review pinning";
  if(/^founder/.test(h.f || "")) return "Bought the Beta Founder collectible";
  if(/^frame:/.test(h.f || "")) return "Bought the " + (FRAMES[h.f.split(":")[1]] || "frame");
  if(/^video/.test(h.f || "")) return "Unlocked review videos";
  if(/^photos:/.test(h.f || "")) return h.f==="photos:4" ? "Unlocked more review photos" : "Unlocked review photos";
  if(/^ban:/.test(h.f || "")) return "Bought a banner: " + ((MEMBER_BANNERS[h.f.slice(4)] || [0, "achievement"])[1]);
  if(h.r==="mission") return /^visit:/.test(h.f) ? "Weekly mission: visit" : "Weekly mission: review";
  if(h.r==="first_review") return /^show:/.test(h.f) ? "First review of a show" : /^act:/.test(h.f) ? "First review of an act" : "First review of a bar";
  return h.r==="visit" ? "Verified stay: " + bar(h.f.split(":")[0]) : h.r==="new_bar" ? "New bar bonus: " + bar(h.f) : h.r==="review" ? "Review" : h.r==="report" ? "Problem report fixed" : h.r==="achievement" ? "Achievement: " + (ACH[h.f] ? ACH[h.f].name : "unlocked") : /^username:/.test(h.f) ? "Changed display name" : /^freeze/.test(h.f) ? "Bought a streak freeze" : /^frame:/.test(h.f) ? "Bought the " + ((SHOP_ITEMS.find(x=>h.f.startsWith(x[0]+":")) || [0,"a"])[1]) : /^slot:/.test(h.f) ? "Bought a badge slot" : /^vote:/.test(h.f) ? "Bar of the Month vote: " + bar(h.f.split(":")[1]) : /^boost:/.test(h.f) ? "Bar of the Month boost: " + bar(h.f.split(":")[1]) : "Points spent";
}
s.pp = null; s.achNew = null;
async function loadPassport(celebrate){
  if(!sb || !s.acct){ s.pp = null; return; }
  if(!s.sq || !s.sq.complete){
    const sq = await sb.rpc("starter_quest");
    if(!sq.error && sq.data){ if(sq.data.complete && (!s.sq || !s.sq.complete) && ((s.mission && s.mission.locked) || (s.coll && s.coll.locked))) Promise.all([loadMission(), loadCollection()]).then(()=>render(true)); s.sq = sq.data; if(sq.data.new > 0 && !s.note) toolNote(sq.data.complete ? "Starter quest complete!" : "Starter quest", sq.data.complete ? `+${sq.data.new} points. You’ve done all five first steps. Welcome to Cyprus Nights!` : `+${sq.data.new} points for your first steps. Keep going: see the Starter quest in your Night Out Passport.`); }
  }
  const {data, error} = await sb.rpc("my_passport");
  if(error || !data) return;
  s.pp = data;
  // Celebrate unlocks this phone hasn't shown yet (only recent ones, so a new phone doesn't replay old wins)
  const key = "cn-ach-seen-" + s.acct.id, seen = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  const fresh = Object.keys(data.unlocked || {}).filter(c=>ACH[c] && !seen.has(c) && Date.now() - Date.parse(data.unlocked[c]) < 7*864e5);
  Object.keys(data.unlocked || {}).forEach(c=>seen.add(c));
  localStorage.setItem(key, JSON.stringify([...seen]));
  if(celebrate !== false && fresh.length) s.achNew = fresh;
}
const levelOf = pts => levelCalc(pts, ACH_NAMES);
// Badges people chose to show next to their name on reviews (only reviews posted with a name)
const REV_BADGE = {}, REV_STYLE = {};
async function loadReviewBadges(){
  if(!sb) return;
  const [{data}, st] = await Promise.all([sb.rpc("review_flair"), sb.rpc("review_name_styles")]);
  for(const k in REV_STYLE) delete REV_STYLE[k];
  ((st && !st.error && st.data) || []).forEach(x=>{ if(NAME_STYLES[x.style]) REV_STYLE[x.review_id] = x.style; });
  for(const k in REV_BADGE) delete REV_BADGE[k];
  (data || []).forEach(x=>{ REV_BADGE[x.review_id] = {code:ACH[x.badge] ? x.badge : null, extra:(x.badges || []).filter(c=>badgeInfo(c)), frame:FRAMES[x.frame] ? x.frame : null, earned:x.earned, reps:x.reps || {}, regular:!!x.regular, name:x.name || "", banner:MEMBER_BANNERS[x.banner] ? x.banner : null}; });
}
// Frames bought with points, shown around a display name. Decorative only: the name itself carries the meaning.
const STYLE_CAT = [{"id": "stone", "n": "stone", "f": "stone", "label": "Stone", "tier": "everyday", "anim": 0, "price": 15, "fprice": 20, "d": "Speckled grey stone. Everyone starts somewhere"}, {"id": "wood", "n": "wood", "f": "wood", "label": "Driftwood", "tier": "everyday", "anim": 0, "price": 15, "fprice": 20, "d": "Wood grain you can actually see"}, {"id": "seaglass", "n": "seaglass", "f": "seaglass", "label": "Sea glass", "tier": "everyday", "anim": 0, "price": 20, "fprice": 25, "d": "Frosted aqua glass, washed up on a Cyprus beach"}, {"id": "bronze", "n": "bronze", "f": "bronze", "label": "Bronze", "tier": "everyday", "anim": 0, "price": 30, "fprice": 40, "d": "Shiny bronze, like a third-place medal"}, {"id": "chalk", "n": "chalk", "f": "chalk", "label": "Chalkboard", "tier": "everyday", "anim": 0, "price": 30, "fprice": 40, "d": "Hand-written chalk on a pub specials board"}, {"id": "sunset", "n": "sunset", "f": "sunset", "label": "Sunset", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "An orange-to-pink fade"}, {"id": "neon", "n": "neon", "f": "neon", "label": "Neon", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "A bright neon glow"}, {"id": "candy", "n": "candy", "f": "candy", "label": "Candy", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "Pink and blue, like a fairground"}, {"id": "silver", "n": "silver", "f": "silver", "label": "Silver", "tier": "metal", "anim": 0, "price": 60, "fprice": 75, "d": "Bright silver"}, {"id": "gold", "n": "gold", "f": "gold", "label": "Gold", "tier": "metal", "anim": 0, "price": 100, "fprice": 125, "d": "Warm gold"}, {"id": "pearl", "n": "pearl", "f": "pearl", "label": "Pearl", "tier": "metal", "anim": 0, "price": 150, "fprice": 190, "d": "Soft pearly white with a hint of colour"}, {"id": "platinum", "n": "platinum", "f": "platinum", "label": "Platinum", "tier": "metal", "anim": 0, "price": 200, "fprice": 250, "d": "Cool, rare platinum"}, {"id": "amethyst", "n": "amethyst", "f": "amethyst", "label": "Amethyst", "tier": "gem", "anim": 0, "price": 250, "fprice": 310, "d": "Deep purple gemstone"}, {"id": "sapphire", "n": "sapphire", "f": "sapphire", "label": "Sapphire", "tier": "gem", "anim": 0, "price": 350, "fprice": 440, "d": "Rich royal-blue sapphire"}, {"id": "emerald", "n": "emerald", "f": "emerald", "label": "Emerald", "tier": "gem", "anim": 0, "price": 350, "fprice": 440, "d": "Vivid emerald green"}, {"id": "ruby", "n": "ruby", "f": "ruby", "label": "Ruby", "tier": "gem", "anim": 0, "price": 400, "fprice": 500, "d": "Blood-red ruby"}, {"id": "majestic", "n": "glow", "f": "legend", "label": "Majestic purple", "tier": "anim", "anim": 1, "price": 450, "fprice": 560, "d": "A slow purple glow"}, {"id": "ocean", "n": "ocean", "f": "ocean", "label": "Ocean", "tier": "anim", "anim": 1, "price": 500, "fprice": 625, "d": "Waves of blue rolling through"}, {"id": "ember", "n": "ember", "f": "ember", "label": "Embers", "tier": "anim", "anim": 1, "price": 550, "fprice": 690, "d": "Glowing embers that pulse softly"}, {"id": "fire", "n": "fire", "f": "fire", "label": "Fire", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Flickering flames"}, {"id": "ice", "n": "ice", "f": "ice", "label": "Ice", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Frosted and glowing"}, {"id": "leaves", "n": "leaves", "f": "leaves", "label": "Leaves", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Green, with leaves blowing in the breeze"}, {"id": "lightning", "n": "lightning", "f": "lightning", "label": "Lightning", "tier": "anim", "anim": 2, "price": 1000, "fprice": 1250, "d": "Flashes like a storm"}, {"id": "sparkle", "n": "sparkle", "f": "sparkle", "label": "Sparkling gold", "tier": "anim", "anim": 2, "price": 1300, "fprice": 1625, "d": "Gold that shines and twinkles"}, {"id": "diamond", "n": "diamond", "f": "diamond", "label": "Diamond", "tier": "anim", "anim": 3, "price": 1800, "fprice": 2250, "d": "Bright white with a glint of light"}, {"id": "aurora", "n": "aurora", "f": "aurora", "label": "Aurora", "tier": "magic", "anim": 2, "price": 2200, "fprice": 2750, "d": "The colours of the northern lights, always moving"}, {"id": "galaxy", "n": "galaxy", "f": "galaxy", "label": "Galaxy", "tier": "magic", "anim": 3, "price": 2700, "fprice": 3375, "d": "A night sky with drifting stars"}, {"id": "arcane", "n": "arcane", "f": "arcane", "label": "Arcane", "tier": "magic", "anim": 3, "price": 3200, "fprice": 4000, "d": "Purple magic with arcane missiles flying around"}, {"id": "phoenix", "n": "phoenix", "f": "phoenix", "label": "Phoenix", "tier": "magic", "anim": 3, "price": 3800, "fprice": 4750, "d": "Flames that rise and are reborn, with sparks flying up"}, {"id": "celestial", "n": "celestial", "f": "celestial", "label": "Celestial", "tier": "majestic", "anim": 3, "price": 4500, "fprice": 5625, "d": "A golden sun and silver moon circling your name"}, {"id": "dragon", "n": "dragon", "f": "dragon", "label": "Dragonfire", "tier": "majestic", "anim": 3, "price": 5500, "fprice": 6875, "d": "Shimmering dragon scales and a sweep of dragon fire"}, {"id": "chroma", "n": "chroma", "f": "chroma", "label": "Chromaflair", "tier": "majestic", "anim": 3, "price": 7000, "fprice": 8750, "d": "Every colour at once, endlessly shifting, with stars in orbit"}, {"id": "infinity", "n": "infinity", "f": "infinity", "label": "Infinity", "tier": "majestic", "anim": 3, "price": 9000, "fprice": 11250, "d": "A black hole: a spinning ring of fire with light being pulled in. The rarest thing in Cyprus Nights"}];
// One catalogue for name colours and frames (108). Prices match public._style_catalog(); frames cost a quarter more.
const STYLE_TIERS = [["everyday","🪨 Everyday","Simple looks for your first few points."],["bright","🎨 Bright colours","Fun, loud colours."],["metal","🥈 Precious metals","Silver, gold, pearl and platinum."],["gem","💎 Gemstones","Rare stones that say you’ve been around."],["anim","✨ Animated","These move. The more they move, the rarer they are."],["magic","🔮 Magical","Spells, stars and fire birds."],["majestic","👑 Majestic","Things that can’t exist in real life. The rarest looks in Cyprus Nights."]];
const MOTION = ["", "Gentle movement", "Lively movement", "Full animation"];
const FRAMES = Object.fromEntries(STYLE_CAT.map(c=>[c.f, c.label + " frame"]));
const FRAME_INFO = Object.fromEntries(STYLE_CAT.map(c=>[c.f, c.d]));
const ANIMATED = STYLE_CAT.filter(c=>c.anim).flatMap(c=>[c.f, c.n]);
// Beta Founders (090): members who bought the limited Beta Founder collectible
const FOUNDERS = new Set();
async function loadFounders(){ if(!sb) return; const {data} = await sb.rpc("beta_founders"); FOUNDERS.clear(); (data || []).forEach(n=>FOUNDERS.add(typeof n==="string" ? n : n.beta_founders)); }
const founderTag = n => n && FOUNDERS.has(n) ? ` <span class="tag beta-founder" title="Bought the limited Beta Founder collectible during the beta">🌱 Beta Founder</span>` : "";
// Achievement banners for visitors (migration 060): bought with points once the achievement is unlocked
const MEMBER_BANNERS = {triple:["🎯","Triple Threat","triple",50], marathon:["🏃","Marathon Night","marathon",80],
  party:["🪩","Party Month","m_visits20",80], explorer:["🗺️","Trailfinder","m_new8",50], xmas:["🎄","Christmas Crawl","xmas",50], countdown:["🎆","Countdown","countdown",80],
  trail:["🧭","Trailblazer","trailblazer",50], critic:["⭐","Trusted Critic","critic",50], voice:["🎤","Voice of the Night","voice",80], superfan:["🎸","Superfan","superfan",80],
  season:["🎟️","Season Ticket","weekend_12",80], legend:["👑","Legend of the Night","legend",80], island:["🏝️","Island Hopper","island",120], dream:["🌟","Living the Dream","l_visits500",120]};
const memberBanner = (k, reps, mini) => { const b = MEMBER_BANNERS[k]; if(!b) return ""; const r = reps && reps[b[2]];
  return `<div class="bban${mini ? " mini" : ""} mb-${k}"><span aria-hidden="true">${b[0]}</span> ${b[1]}${r ? `<span class="bban-rep">${mini ? "×" + r[0] : timesTxt(b[2], r[0]) + " · " + repWhen(b[2], r[1])}</span>` : ""}</div>`; };
// Name colours bought with points (087). Decorative only: the name itself carries the meaning.
const NAME_STYLES = Object.fromEntries(STYLE_CAT.map(c=>[c.n, [c.label + (c.id==="majestic" ? "" : " name"), c.price, c.d]]));
const nameSt = (html, st) => st && NAME_STYLES[st] ? `<span class="ns ns-${st}">${html}</span>` : html;
const nameFr = (html, fr, st) => { const h = nameSt(html, st); return fr && FRAMES[fr] ? `<span class="fr fr-${fr}" title="${FRAMES[fr]}">${h}</span>` : h; };
const repTitle = (c, reps) => { const r = reps && reps[c]; return r ? ` (${timesTxt(c, r[0]).toLowerCase()}, ${repWhen(c, r[1])})` : ""; };
const extraBadges = (list, reps) => (list || []).map(c=>[c, badgeInfo(c)]).filter(x=>x[1]).map(([c, b])=>` <span class="tag rbadge" title="${b.name}: ${b.desc}${ACH[c] ? repTitle(c, reps) : ""}"><span aria-hidden="true">${b.icon}</span><span class="sr-only">${b.name}${ACH[c] ? repTitle(c, reps) : ""}</span>${ACH[c] ? repTxt(c, reps, true) : /^lvl:/.test(c) ? `<span aria-hidden="true">${c.slice(4)}</span>` : ""}</span>`).join("");
const revName = r => { const b = REV_BADGE[r.id]; if(!b || r.user==="A Cyprus Nights member") return esc(r.user);
  const nm = nameFr(esc(r.user), b.frame, REV_STYLE[r.id]) + founderTag(b.name), reg = b.regular ? ` <span class="tag" title="Visited on 3 or more nights that month">👑 Regular</span>` : "";
  return (b.name ? `<button class="lnk" data-member="${esc(b.name)}" aria-label="See ${esc(b.name)}’s trophies">${nm}</button>` : nm) + tagLn(b.name) + reg + (b.banner ? " " + memberBanner(b.banner, b.reps, true) : ""); };
const revBadge = r => { const b = REV_BADGE[r.id]; if(!b || r.user==="A Cyprus Nights member" || (!b.code && !(b.extra || []).length)) return ""; const a = b.code && ACH[b.code], l = levelOf(b.earned);
  return (a ? ` <span class="tag rbadge" title="${a.name}: ${a.desc}${repTitle(b.code, b.reps)}">${a.icon} ${a.name}${repTxt(b.code, b.reps, true)} · Level ${l.level}</span>` : ` <span class="tag rbadge">Level ${l.level}</span>`) + extraBadges(b.extra, b.reps); };
function achScore(){
  const pts = (s.pp && +s.pp.earned) || 0; // levels follow points earned, so spending points later never lowers a level
  return Object.assign({pts}, levelOf(pts));
}
function achTile(a, big){
  const un = s.pp && s.pp.unlocked && s.pp.unlocked[a.code], pr = (s.pp && s.pp.progress && s.pp.progress[a.code]) || [0, 1];
  const pct = Math.round(100 * Math.min(pr[0], pr[1]) / pr[1]), t = ACH_TIER[a.tier];
  const when = un ? new Date(un).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"}) : "";
  if(a.code==="birthday" && !un && !(s.demo && s.demo.birth_date)) return `<li class="ach ach-off ach-na"><span class="ach-ic" aria-hidden="true">🚫</span><span class="ach-tx"><b>${a.name}</b><span class="ach-d">${a.desc}</span><span class="ach-m"><b>Unavailable:</b> we don’t know your birthday. Add your date of birth under “About you” on your account page to make this one possible. It’s optional and private.</span><span class="ach-m">${t.word} · ${t.pts} points · 🔁 every year</span></span></li>`;
  if(a.hidden && !un) return `<li class="ach ach-off ach-hid"><span class="ach-ic" aria-hidden="true">❔</span><span class="ach-tx"><b>Hidden achievement</b><span class="ach-d">Keep exploring to discover it.</span><span class="ach-m">${t.word} · ${t.pts} points</span></span></li>`;
  return `<li class="ach ${un ? "ach-on t-" + a.tier : "ach-off"}${big ? " big" : ""}">
    <span class="ach-ic" aria-hidden="true">${un ? a.icon : "🔒"}</span>
    <span class="ach-tx"><b>${a.name}</b><span class="ach-d">${a.desc}</span>
    <span class="ach-m">${t.word} · ${achPts(a)} points · ${un ? "Unlocked " + when : "Locked"}${ACH_REPEAT.has(a.code) ? " · 🔁 again and again" : ""}</span>${un && s.pp && s.pp.repeats && s.pp.repeats[a.code] ? `<span class="ach-m"><b>${timesTxt(a.code, s.pp.repeats[a.code][0])}</b> · ${repWhen(a.code, s.pp.repeats[a.code][1])}</span>` : ""}
    ${un && !big ? `<button class="lnk ach-sh" data-achshare="${a.code}" aria-label="Share ${a.name}">Share</button>` : ""}${un || big ? "" : `<span class="ach-bar" role="progressbar" aria-label="${a.name} progress" aria-valuemin="0" aria-valuemax="${pr[1]}" aria-valuenow="${pr[0]}"><span style="width:${pct}%"></span></span><span class="ach-m">${pr[0]} of ${pr[1]}</span>`}</span></li>`;
}
// Weekly mission (046_missions.sql): one bar a week, +15 for a verified stay there and +15 for reviewing it.
s.mission = null; s.missionErr = "";
async function loadMission(){
  if(!sb || !s.acct){ s.mission = null; return; }
  const {data, error} = await sb.rpc("my_mission");
  if(!error) s.mission = data || null;
}
const mDay = d => new Date(d + "T12:00:00").toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"short"});
function missionCard(){
  const m = s.mission; if(!m) return "";
  if(m.locked) return `<div class="mission"><h4>🔒 Weekly missions</h4><p>Finish the starter quest above to unlock weekly missions: a bar picked for you each week, with up to <b>+30 bonus points</b>.</p></div>`;
  const likeHint = !(m.likes || []).length ? `<p class="muted" style="margin:6px 0 0">Tip: choose districts you like under “Your kind of night” to get missions near you. Until then missions come from any district you haven’t disliked.</p>` : "";
  if(m.none) return `<div class="mission"><h4>🎯 This week’s mission</h4><p>We couldn’t find a bar that fits your districts and the things you refuse this week. Try liking more districts under “Your kind of night”.</p></div>`;
  const b = bars[m.venue_id], name = b ? esc(b.name) : "your mission bar";
  if(m.visited_at && m.reviewed_at) return `<div class="mission done"><h4>✅ Mission complete!</h4><p>You visited and reviewed ${name} this week and earned <b>+30 bonus points</b>. A new mission arrives on Monday.</p></div>`;
  const step = (done, txt) => `<li>${done ? "✓" : "○"} ${txt}${done ? " <span class=\"muted\">(done)</span>" : ""}</li>`;
  return `<div class="mission"><h4>🎯 This week’s mission <span class="muted" style="font-weight:400">· ends ${mDay(m.ends)}</span></h4>
    <p>Visit <b>${name}</b>${m.district ? ` in ${esc(m.district)}` : ""}.</p>
    <ul class="mission-steps">${step(!!m.visited_at, `Check in, then tap “Confirm” 30 minutes later: <b>+${m.bonus_visit} bonus points</b>`)}${step(!!m.reviewed_at, `Review that visit (within 7 days): <b>+${m.bonus_review} bonus points</b>`)}</ul>
    ${s.missionErr ? `<p role="alert" style="color:var(--accent)">${s.missionErr}</p>` : ""}
    ${!m.visited_at && (m.options || []).length ? `<div class="mission-pick"><p><b>Pick this week’s bar:</b></p><div class="chips">${m.options.filter(v=>bars[v]).map(v=>`<button data-mission="choose" data-v="${esc(v)}">${esc(bars[v].name)}${bars[v].area ? ` <span class="muted">· ${esc(bars[v].area)}</span>` : ""}</button>`).join("")}</div></div>` : ""}
    <div class="chips">${b ? `<button class="cta" data-mission="open">Open ${name}</button>` : ""}${!m.visited_at && !(m.options || []).length ? `<button data-mission="pick">🎯 Choose from 3 bars (${m.pick_cost || 15} points)</button>` : ""}${!m.visited_at ? `<button data-mission="swap">${m.swap_cost ? `Swap for another bar (${m.swap_cost} points)` : "Swap for another bar (free)"}</button>` : ""}</div>
    ${!m.visited_at ? `<p class="muted" style="margin:4px 0 0">${m.swap_cost ? `You’ve used this week’s free swap. Each extra swap costs ${m.swap_cost} points${m.points != null ? ` (you have ${m.points})` : ""}.` : "Your first swap each week is free. After that, each swap costs 5 points."} You can swap until you’ve visited.</p>` : ""}${likeHint}</div>`;
}
function missionBanner(k){
  const m = s.mission; if(!m || m.none || m.locked || m.venue_id!==k || m.reviewed_at) return "";
  return `<div class="mission"><h4>🎯 This is your mission this week</h4><p>${m.visited_at ? `Visit done, nice one! Review this visit within 7 days for <b>+${m.bonus_review} bonus points</b>.` : `Check in here and tap “Confirm” 30 minutes later for <b>+${m.bonus_visit} bonus points</b>, then review the visit for <b>+${m.bonus_review} more</b>. Ends ${mDay(m.ends)}.`}</p></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mission]"); if(!b || !s.mission) return;
  if(b.dataset.mission==="open"){ openBar(s.mission.venue_id); return; }
  if(b.dataset.mission==="pick"){
    const c = s.mission.pick_cost || 15;
    if(!confirm(`See 3 bars that fit you and pick this week’s mission? This costs ${c} points.`)) return;
    b.disabled = true; s.missionErr = "";
    const {data, error} = await sb.rpc("mission_choices");
    if(error) s.missionErr = /not_enough_points/.test(error.message) ? `You need ${c} points to choose your mission. Verified stays and reviews earn points.` : /nothing_else|no_options/.test(error.message) ? "There aren’t other bars that fit your districts right now." : /already_visited/.test(error.message) ? "You’ve already visited your mission bar this week." : "That didn’t work. Please try again.";
    else { s.mission = data; loadPassport(false).then(()=>render(true)); }
    render(true); return;
  }
  if(b.dataset.mission==="choose"){
    b.disabled = true; s.missionErr = "";
    const {data, error} = await sb.rpc("choose_mission", {p_venue:b.dataset.v});
    if(error) s.missionErr = "That bar couldn’t be chosen. Please try again.";
    else { s.mission = data; toolNote("Mission chosen", "This week’s mission is " + (bars[data.venue_id] ? bars[data.venue_id].name : "set") + ". Have a great night!"); }
    render(true); return;
  }
  if(b.dataset.mission==="swap"){
    const c = s.mission.swap_cost || 0;
    if(!confirm(c ? `Swap this week’s mission for another bar? This swap costs ${c} points.` : "Swap this week’s mission for another bar? Your first swap this week is free; after that, each swap costs 5 points.")) return;
    b.disabled = true; s.missionErr = "";
    const {data, error} = await sb.rpc("swap_mission");
    if(error){ s.missionErr = /nothing_else/.test(error.message) ? "There’s no other bar that fits your districts right now." : /not_enough_points/.test(error.message) ? `You need ${s.mission.swap_cost || 5} points to swap again. Verified stays and reviews earn points.` : /already_visited/.test(error.message) ? "You’ve already visited your mission bar this week, so it can’t be swapped." : "That didn’t work. Please try again."; }
    else { s.mission = data; if(c) loadPassport(false).then(()=>render(true)); toolNote("Mission swapped", "Your new mission bar is " + (bars[data.venue_id] ? bars[data.venue_id].name : "ready") + "."); }
    render(true);
  }
});
// Per-bar extras: regulars (048) and bar challenges (049), fetched once per bar page visit
s.regs = {}; s.chals = {}; s.perks = {}; s.xLoading = {};
function barExtras(k, force){
  if(!sb || (!force && (s.xLoading[k] || (s.regs[k] && s.chals[k])))) return;
  s.xLoading[k] = true;
  Promise.all([sb.rpc("bar_regulars", {p_venue:k}), sb.rpc("bar_challenges", {p_venue:k}), sb.rpc("bar_perks", {p_venue:k})]).then(([a, c, pk])=>{
    s.perks[k] = (pk && !pk.error && pk.data) || {count:0, deals:[]};
    s.regs[k] = (a && !a.error && a.data) || {count:0, last_month:0, names:[]};
    s.chals[k] = (c && !c.error && c.data) || {running:[], past:[]};
    s.xLoading[k] = false;
    if((s.view==="bar" || s.view==="dash") && s.id===k) render(true);
  });
}
const shortDay = d => new Date(d).toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
// "This visit counts towards…": progress shown where it matters, on the bar's own page
function nudgeCard(k){
  if(!s.acct || !s.pp) return "";
  const st = s.pp.stamps || [], pr = s.pp.progress || {}, un = s.pp.unlocked || {}, lines = [];
  const visited = st.some(x=>x.v===k), tonight = nightOf(), tonightHere = st.some(x=>x.v===k && x.n===tonight);
  const next = codes => codes.find(c=>!un[c] && pr[c]);
  if(!visited){
    lines.push(`New bar for you: <b>+3 bonus points</b> on your first verified stay.`);
    const c = next(["bar_hopper","connoisseur","legend"]); if(c) lines.push(`Counts towards <b>${ACH[c].name}</b>: ${pr[c][0]} of ${pr[c][1]} bars so far.`);
  }
  if(!tonightHere){
    const n = new Set(st.filter(x=>x.n===tonight).map(x=>x.v)).size;
    if(n >= 1){ const c = next(["triple","marathon"]); if(c) lines.push(n + 1 >= pr[c][1] ? `One more bar tonight unlocks <b>${ACH[c].name}</b>!` : `Bar ${n + 1} tonight: counts towards <b>${ACH[c].name}</b> (${n} of ${pr[c][1]} so far).`); }
  }
  const r = s.regs[k];
  if(r && !r.me && r.my_nights != null && !tonightHere) lines.push(r.my_nights >= 2 ? `One more night here within 30 days makes you a <b>👑 Regular</b> (+10 points).` : `${r.my_nights} of 3 nights here to become a <b>👑 Regular</b> (each within 30 days of the last).`);
  const co = s.coll;
  if(co && !co.locked) collSets(co).filter(x=>x.venues.includes(k) && !x.collected && !(x.visited || []).includes(k)).forEach(x=>lines.push(x.scope==="all"
    ? `Featured in this month’s <b>🏝️ island collection</b>: ${x.have} of ${x.needed} districts covered${(x.visited || []).some(v=>bars[v] && bars[v].dist===bars[k].dist) ? " (you already have " + esc(bars[k].dist) + ")" : ""}.`
    : `Featured in this month’s <b>🎟 ${esc(x.scope)} collection</b>: ${x.have} of ${x.needed} collected.`));
  if(!lines.length) return "";
  return `<div class="card nudge"><h3>🎯 A verified stay here counts towards</h3><ul>${lines.slice(0, 5).map(l=>`<li>${l}</li>`).join("")}</ul></div>`;
}
function challengeCard(k){
  const c = s.chals[k]; if(!c || !(c.running || []).length) return "";
  return `<div class="card"><h3>🏁 Challenge${c.running.length > 1 ? "s" : ""} from ${esc(bars[k].name)}</h3>${c.running.map(x=>{
    const left = Math.max(0, x.places - x.done);
    return `<div class="chal"><p><b>Visit on ${x.nights} different nights by ${shortDay(x.ends_at)}: +${x.reward} points</b>, paid for by the bar.</p>
      <p class="muted">${left ? `${left} of ${x.places} place${x.places===1?"":"s"} left.` : "All places have been taken."}${s.acct ? (x.me_done ? " ✓ You’ve finished this one!" : ` You: ${Math.min(x.my_nights || 0, x.nights)} of ${x.nights} nights.`) : " Sign in and check in to take part."}</p></div>`; }).join("")}
    <p class="muted" style="margin:6px 0 0">Nights count when you check in and tap “Confirm” 30 minutes later.</p></div>`;
}
function regularsCard(k){
  const r = s.regs[k]; if(!r) return "";
  if(!r.count && !r.me) return "";
  const until = r.my_until ? new Date(r.my_until + "T12:00").toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"}) : "";
  return `<div class="card"><h3>👑 Regulars: ${r.count}</h3>
    <p class="muted">A Regular has verified stays here on 3 different nights, each within 30 days of the last, and keeps coming back at least once every 30 days.</p>
    ${r.me ? `<p>You’re a Regular here!${until ? ` Check in again by <b>${until}</b> to stay one.` : ""}</p>` : ""}
    ${(r.names || []).length ? `<p>${r.names.map(n=>whoNm(n, {nolevel:true})).join(", ")}${r.count > r.names.length ? ` and ${r.count - r.names.length} more` : ""}</p>` : ""}
    ${s.acct ? `<p class="muted">Only Regulars who choose to are listed by name. <button class="lnk" data-showreg="${s.acct.showReg ? "off" : "on"}">${s.acct.showReg ? "Stop listing my name" : "List my name when I’m a Regular"}</button></p>` : ""}</div>`;
}
// Perks for Regulars (051): secret deals only the bar's Regulars see, each with a one-time code
function perksCard(k){
  const p = s.perks[k]; if(!p || !(p.ongoing || []).length) return "";
  const locked = !p.regular && !p.owner;
  return `<div class="card"><h3>👑 Perks for Regulars</h3><p class="muted">${p.owner && !p.regular ? "Everyone can see these. Your Regulars show their live Regular pass to get them, every visit." : p.regular ? "You’re a Regular here, so these are yours every visit. Show your Regular pass to the staff." : `Ongoing perks for ${esc(bars[k].name)}’s Regulars, every visit. <b>Become a Regular</b> by verifying stays here on 3 different nights in a month.`}</p>
    <ul class="perklist">${p.ongoing.map(x=>`<li><b>${esc(x.title)}</b>${x.details ? `<br><span class="muted">${esc(x.details)}</span>` : ""}${locked ? `<br><span class="muted"><span aria-hidden="true">🔒</span> For Regulars only</span>` : ""}</li>`).join("")}</ul>
    ${p.regular ? `<button class="cta" data-rpass="${k}">👑 Show my Regular pass</button>` : ""}</div>${s.ui.pass===k ? regPassHtml(k) : ""}`;
}
// The live Regular pass: a ticking clock and moving shine, so staff can tell it isn't a screenshot
function regPassHtml(k){
  const p = s.perks[k] || {};
  return `<div class="passwrap" role="dialog" aria-modal="true" aria-labelledby="pass-h"><div class="pass"><p class="pass-crown" aria-hidden="true">👑</p><h2 id="pass-h">Regular at ${esc(bars[k].name)}</h2>
    <p class="pass-name">${esc(p.name || (s.acct && s.acct.username) || "")}</p><p class="pass-clock" id="pass-clock" aria-live="off">${passClock()}</p>
    <p class="muted">Show this to the staff. The clock ticks and the card shimmers, so a screenshot won’t work.</p>
    <ul class="perklist">${(p.ongoing || []).map(x=>`<li><b>${esc(x.title)}</b></li>`).join("")}</ul><button class="cta" data-rpass="close">Done</button></div></div>`;
}
const passClock = () => new Date().toLocaleString("en-GB", {timeZone:"Asia/Nicosia", weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit", second:"2-digit"});
setInterval(()=>{ const el = document.getElementById("pass-clock"); if(el) el.textContent = passClock(); }, 1000);
app.addEventListener("click", e=>{ const b = e.target.closest("[data-rpass]"); if(!b) return; s.ui.pass = b.dataset.rpass==="close" ? null : b.dataset.rpass; render(true); if(s.ui.pass){ const c = document.querySelector('[data-rpass="close"]'); if(c) c.focus(); } });
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.ui.pass){ s.ui.pass = null; render(true); } });
// Owner tool: ongoing perks for Regulars (086)
s.op = {id:null, title:"", details:"", err:"", busy:false};
function ongoingPerksTool(k){
  const list = ((s.perks[k] || {}).ongoing) || [], f = s.op;
  return `<h3 style="margin-top:16px">👑 Perks for Regulars</h3><p class="muted">Ongoing benefits your Regulars get every visit, like “10% off drinks”. No codes: a Regular shows their live Regular pass, with a ticking clock so a screenshot won’t work. You can change them any time. Up to 5.</p>
    ${list.length ? list.map(x=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${esc(x.title)}</b>${x.details ? `<br><span class="muted">${esc(x.details)}</span>` : ""}</span><button data-opa="edit" data-v="${x.id}">Change</button><button data-opa="del" data-v="${x.id}">Remove</button></div>`).join("") : `<p class="muted">No perks yet.</p>`}
    ${f.id || list.length < 5 ? `<label class="fl" for="op-t">${f.id ? "Change the perk" : "New perk"}</label><input type="text" id="op-t" data-op="title" maxlength="60" value="${esc(f.title)}" placeholder="e.g. 10% off all drinks">
    <label class="fl" for="op-d">Details (optional)</label><input type="text" id="op-d" data-op="details" maxlength="200" value="${esc(f.details)}" placeholder="e.g. Every night, not with other offers">
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<div class="chips"><button class="cta" data-opa="save" data-v="${k}" ${f.busy ? "disabled" : ""}>${f.id ? "Save change" : "Add perk"}</button>${f.id ? `<button data-opa="cancel">Cancel</button>` : ""}</div>` : ""}`;
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "op" in t.dataset){ s.op[t.dataset.op] = t.value; s.op.err = ""; } });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-opa]"); if(!b) return; const f = s.op, a = b.dataset.opa, k = s.id;
  if(a==="cancel"){ s.op = {id:null, title:"", details:"", err:"", busy:false}; render(true); return; }
  if(a==="edit"){ const x = (((s.perks[k] || {}).ongoing) || []).find(z=>z.id===b.dataset.v); if(x) s.op = {id:x.id, title:x.title, details:x.details || "", err:"", busy:false}; render(true); const el = document.getElementById("op-t"); if(el) el.focus(); return; }
  if(a==="del"){ if(!confirm("Remove this perk? Your Regulars won’t see it any more.")) return; b.disabled = true; const {error} = await sb.rpc("delete_regular_perk", {p_id:b.dataset.v}); if(error) toolNote("Couldn’t remove it", toolErr(error)); barExtras(k, true); render(true); return; }
  if(a==="save"){
    if(f.title.trim().length<3){ f.err = "Please give the perk a short title (3 to 60 characters)."; render(true); return; }
    f.busy = true; render(true);
    const {error} = await sb.rpc("save_regular_perk", {p_venue:b.dataset.v, p_id:f.id, p_title:f.title.trim(), p_details:f.details.trim()});
    f.busy = false;
    if(error){ f.err = (error.message || "").includes("too_many") ? "You can have up to 5 perks. Remove one first." : "That couldn’t be saved. Please try again."; render(true); return; }
    s.op = {id:null, title:"", details:"", err:"", busy:false}; barExtras(b.dataset.v, true); toolNote("Saved", "Your Regulars can see it now on your page."); render(true);
  }
});
const PERK_ERR = {no_perk:"That deal has ended.", not_started:"That deal hasn’t started yet.", not_regular:"This perk is for Regulars only. Verify stays here on 3 different nights, each within 30 days of the last, to become one.", unknown_code:"That code isn’t one of your deal codes. Check it and try again.", perk_ended:"That deal has ended, so the code can’t be used any more.", not_owner:"Only the bar’s owner can check codes."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-perk]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  b.disabled = true;
  const {data, error} = await sb.rpc("claim_perk", {p_deal:b.dataset.perk});
  if(error){ const x = Object.keys(PERK_ERR).find(z=>(error.message || "").includes(z)); toolNote("No code yet", x ? PERK_ERR[x] : "That didn’t work. Please try again."); }
  else toolNote("Your one-time code", `Your code is <b class="perk-code">${esc(String(data || ""))}</b>. Show it to the staff to get the deal. It works once, and it stays on the bar’s page under the deal.`);
  await barExtras(b.dataset.v, true); render(true);
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-showreg]"); if(!b || !s.acct) return;
  const on = b.dataset.showreg==="on"; b.disabled = true;
  const {error} = await sb.rpc("set_show_regular", {p_on:on});
  if(error){ toolNote("Not saved", "That couldn’t be saved. Please try again."); render(true); return; }
  s.acct.showReg = on; if(s.id) barExtras(s.id, true);
  toolNote(on ? "Your name will be listed" : "Your name won’t be listed", on ? "When you’re a Regular at a bar, your display name appears on its page. You can change this any time." : "Bars will only show how many Regulars they have, not your name.");
  render(true);
});
// Monthly collections (062): one per district (visit 3 of its 5 featured bars, +15) and one for the island (a featured bar in every district, +50)
s.coll = null;
async function loadCollection(){
  if(!sb || !s.acct){ s.coll = null; return; }
  const {data, error} = await sb.rpc("current_collection");
  if(!error) s.coll = data || null;
}
const collName = (m, sc) => sc && sc!=="all" ? `🎟 ${esc(sc)} · ${monthName(m)}` : `🏝️ Island · ${monthName(m)}`;
const collSets = c => (c && c.sets) || (c && (c.venues || []).length ? [{scope:"all", venues:c.venues, needed:c.needed, reward:50, have:(c.visited || []).length, visited:c.visited, collected:c.collected}] : []);
function collectionCard(){
  const c = s.coll, sets = collSets(c); if(!sets.length) return "";
  if(c.locked) return `<div class="mission coll"><h4>🔒 Monthly collections</h4><p>Finish the starter quest to unlock monthly collections: one for each district and one for the whole island, each with a collectible you can only earn that month and bonus points.</p></div>`;
  const ends = new Date(c.ends + "T12:00").toLocaleDateString("en-GB", {day:"numeric", month:"short"});
  const liked = [...(s.ldist || [])];
  const list = x => { const vis = new Set(x.visited || []); return `<ul class="coll-list">${x.venues.filter(v=>bars[v]).map(v=>`<li>${vis.has(v) ? "✓" : "○"} <button class="lnk" data-ach-bar="${esc(v)}">${esc(bars[v].name)}</button>${x.scope==="all" ? ` <span class="muted">${esc(bars[v].dist || "")}</span>` : ""}</li>`).join("")}</ul>`; };
  const isle = sets.find(x=>x.scope==="all"), dists = sets.filter(x=>x.scope!=="all").sort((a,b)=>(liked.includes(b.scope) - liked.includes(a.scope)) || a.scope.localeCompare(b.scope));
  const isleHtml = isle ? `<details class="coll-set" data-fold="coll-isle" ${("coll-isle" in s.fold ? s.fold["coll-isle"] : !isle.collected) ? "open" : ""}><summary><b>🏝️ Island collection</b> <span class="muted">${isle.collected ? "✓ Collected" : `${isle.have} of ${isle.needed} districts`}</span> <span class="tag">+${isle.reward} points</span></summary>${isle.collected ? `<p><b>✓ Collected!</b> You’ve earned the ${monthName(c.month)} island collectible.</p>` : `<p>Verify a visit at one of these featured bars in <b>every district</b> this month. You’ve covered ${isle.have} of ${isle.needed} districts.</p>`}${list(isle)}</details>` : "";
  const distHtml = dists.map(x=>`<details class="coll-set"${x.collected ? "" : liked.includes(x.scope) ? " open" : ""}><summary><b>🎟 ${esc(x.scope)}</b> <span class="muted">${x.collected ? "✓ Collected" : `${x.have} of ${x.needed}`}</span> <span class="tag">+${x.reward} points</span>${liked.includes(x.scope) ? ` <span class="muted">♥ your district</span>` : ""}</summary>${x.collected ? `<p><b>✓ Collected!</b> You’ve earned the ${esc(x.scope)} ${monthName(c.month)} collectible.</p>` : `<p>Verify visits at any <b>${x.needed}</b> of these ${esc(x.scope)} bars this month.</p>`}${list(x)}</details>`).join("");
  const mine = c.mine_all || (c.mine || []).map(m=>({month:m, scope:"all"}));
  return `<div class="mission coll">${foldBox("coll-all", true, `<h4>🎟 ${monthName(c.month)} collections <span class="muted" style="font-weight:400">· end ${ends}</span></h4>`, `
    <p class="muted">Six collections this month: one for each district and one for the whole island. Collectibles can’t be bought, and once the month ends they’re gone.</p>
    ${isleHtml}${distHtml}
    ${mine.length ? `<p class="muted" style="margin:8px 0 0">Your collectibles: ${mine.map(x=>collName(x.month, x.scope)).join(" · ")}</p>` : ""}`)}</div>`;
}
// Starter quest (050): five first steps that teach the app, checked on the server
s.sq = null;
const SQ_STEPS = [["name","Choose your display name"],["prefs","Set your preferences under “Your kind of night”"],["follow","Follow a bar"],["visit","Verify your first visit (check in, then “Confirm” 30 minutes later)"],["review","Write your first review"]];
function starterCard(){
  const q = s.sq; if(!q || q.complete) return "";
  const done = new Set((q.steps || []).filter(x=>x.done).map(x=>x.k));
  return `<div class="mission"><h4>🚀 Starter quest <span class="muted" style="font-weight:400">· ${done.size} of 5 done</span></h4>
    <p>Your first steps on Cyprus Nights: <b>+5 points</b> each, and <b>+10 more</b> when you’ve done all five. Finishing it also unlocks weekly missions and monthly collections.</p>
    <ul class="mission-steps">${SQ_STEPS.map(([k, txt])=>`<li>${done.has(k) ? "✓" : "○"} ${txt}${done.has(k) ? ` <span class="muted">(done)</span>` : ""}</li>`).join("")}</ul></div>`;
}
function passportCard(){
  if(!s.acct) return "";
  if(!s.pp) return `<div class="card"><h3>🏆 Night Out Passport</h3><p class="muted">Loading your achievements…</p></div>`;
  const sc = achScore(), un = Object.keys(s.pp.unlocked || {}).filter(c=>ACH[c] && !ACH[c].hidden).length, total = Object.keys(ACH).filter(c=>!ACH[c].hidden).length;
  const hidAll = Object.keys(ACH).filter(c=>ACH[c].hidden), hidFound = hidAll.filter(c=>s.pp.unlocked && s.pp.unlocked[c]).length;
  const st = s.pp.stamps || [], lvlPct = sc.next ? Math.round(100 * (sc.pts - sc.from) / (sc.next[0] - sc.from)) : 100;
  const nights = new Set(st.map(x=>x.n)).size, barsN = new Set(st.map(x=>x.v)).size;
  return `<div class="card${COVERS[s.pp.cover] ? " cov cov-" + s.pp.cover : ""}"><h3>🏆 Night Out Passport</h3>
    <div class="ach-lvl"><span class="ach-lvn" aria-hidden="true">${sc.level}</span><div style="flex:1"><b>Level ${sc.level}: ${sc.title}</b>
      <span class="ach-bar" role="progressbar" aria-label="Progress to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${lvlPct}"><span style="width:${lvlPct}%"></span></span>
      <span class="ach-m">${sc.pts} points earned · ${(sc.next[0] - sc.pts).toLocaleString("en-GB")} more to reach Level ${sc.level + 1}: ${sc.next[1]}</span></div>
      <div class="ach-pts"><b>${+s.pp.points || 0}</b><span>points</span></div></div>
    <div class="chips"><button data-lb="open">🏅 See the leaderboard</button><button data-lb="friends">👥 Friends</button></div>
    ${starterCard()}
    ${missionCard()}
    ${collectionCard()}
    ${streakLine()}
    ${badgePicker()}
    <div class="chips"><button class="cta" data-shop="open">🛍 Points shop: spend your ${+s.pp.points || 0} points</button></div>
    <details class="ach-st"><summary>How to earn and use points</summary><ul style="padding-left:18px;margin:8px 0">${PT_WAYS.map(([w,n])=>`<li>${w}: <b>${n}</b></li>`).join("")}</ul><p><b>Using points</b></p><ul style="padding-left:18px;margin:8px 0">${PT_USES.map(([w,n])=>`<li>${w}: <b>${n}</b></li>`).join("")}</ul><p class="muted">More ways to use points are coming. Spending points never lowers your level or your leaderboard place.</p></details>
    ${(s.pp.history || []).length ? `<details class="ach-st"><summary>Points history</summary><ul style="padding-left:18px;margin:8px 0">${s.pp.history.map(h=>`<li>${esc(ptLabel(h))}: <b>${h.a > 0 ? "+" : ""}${h.a}</b> <span class="muted">${new Date(h.t).toLocaleDateString("en-GB",{day:"numeric", month:"short"})}</span></li>`).join("")}</ul></details>` : ""}
    <p class="muted">${un} of ${total} achievements unlocked · ${hidFound} of ${hidAll.length} hidden ones found · ${barsN} bar${barsN===1?"":"s"} over ${nights} night${nights===1?"":"s"}. Every verified stay (check in, then “Confirm”) adds a stamp and earns points, and every review counts too.</p>
    ${foldBox("ach-all", true, `<h3 class="ach-sec">🏆 Achievements <span class="muted ach-cnt">${un} of ${total}</span></h3>`, achSections(ACH_GROUPS, x=>achTile(ACH[x[0]]), c=>!!(s.pp.unlocked || {})[c], "pp", {month:"Earned again and again: some every big night, some every month, some every season or year. The count shows how often.", life:"Earned once, for your all-time totals."}), "ach-top")}
    <details class="ach-st"><summary>Your stamps (${st.length})</summary>
      ${st.length ? `<ul style="padding-left:18px;margin:8px 0">${st.map(x=>`<li>${bars[x.v] ? `<button class="lnk" data-ach-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button>` : "A bar no longer listed"} · ${new Date(x.n + "T12:00").toLocaleDateString("en-GB",{weekday:"short", day:"numeric", month:"short", year:"numeric"})}</li>`).join("")}</ul>
      <p class="muted">Only you can see your stamps. Deleting them keeps the achievements you’ve already unlocked.</p><button data-ach="clear">Delete my stamps</button>` : `<p class="muted">No stamps yet. Check in at a bar, then tap “Confirm” 30 minutes later.</p>`}
    </details></div>`;
}
function streakLine(){
  const n = +s.pp.streak || 0; if(n < 1) return "";
  return `<p class="ach-streak">🔥 <b>Weekend streak: ${n} weekend${n===1?"":"s"} in a row.</b> ${s.pp.streak_done ? "This weekend is done. See you next weekend!" : "Go out this weekend to keep it going."}</p>`;
}
function badgePicker(){
  const un = Object.keys(s.pp.unlocked || {}).filter(c=>ACH[c]); if(!un.length) return "";
  const cur = s.pp.badge && ACH[s.pp.badge] ? s.pp.badge : "";
  return `<div class="ach-badge"><label for="ach-badge-sel"><b>Badge on your reviews</b></label>
    <select id="ach-badge-sel" data-ach-badge><option value="">No badge</option>${un.map(c=>`<option value="${c}"${c===cur?" selected":""}>${ACH[c].icon} ${ACH[c].name}${repTxt(c, s.pp.repeats, true)}</option>`).join("")}</select>
    ${extraPickers(un, cur)}
    <span class="ach-m">Shown with your level next to your name on the leaderboard and on your reviews .</span></div>`;
}
const ownsItem = it => s.pp && (s.pp.owned || []).includes(it);
const badgeSlots = () => ["slot:2","slot:3","slot:4","slot:5"].filter(ownsItem).length; // extra slots on top of the first badge
function extraPickers(un, cur){
  const n = badgeSlots(); if(!n) return "";
  if(s.myCols===undefined){ s.myCols = null; loadMyCols(); }
  const ch = myBadgeChoices(), have = (s.pp.badges || []).filter(c=>badgeInfo(c));
  const WORD = ["Second","Third","Fourth","Fifth"];
  return Array.from({length:n}, (_, i)=>`<label for="ach-badge-x${i}"><b>${WORD[i]} badge</b></label>
    <select id="ach-badge-x${i}" data-ach-badgex="${i}"><option value="">No badge</option>${ch.map(c=>{ const b = badgeInfo(c); return `<option value="${c}"${c===have[i]?" selected":""}>${b.icon} ${b.name}${ACH[c] ? repTxt(c, s.pp.repeats, true) : ""}</option>`; }).join("")}</select>`).join("") + `<span class="ach-m">Extra badges can be achievements, level badges or collectibles.</span>`;
}
// The points shop: everything here is cosmetic or a convenience, and is paid for only with points earned in the app
const SHOP_ITEMS = STYLE_CAT.map(c=>["frame:" + c.f, c.label + " frame", c.fprice]);
function shopView(){
  const back = `<button class="back" data-back>← Back</button>`;
  if(!s.acct) return back + `<div class="card"><p>Please sign in to use the points shop.</p></div>`;
  if(!s.pp) return back + `<h1 style="font-size:26px">🛍 Points shop</h1><p class="muted">Loading your points…</p>`;
  const pts = +s.pp.points || 0, me = esc(s.acct.username || "You"), wear = s.pp.frame, fz = +s.pp.freezes || 0;
  const buyBtn = (it, name, price, extra) => pts >= price ? `<button data-shop="buy" data-v="${it}" data-p="${price}" data-n="${esc(name)}">Buy for ${price} points</button>` : `<button disabled aria-disabled="true">${price} points</button><span class="ach-m">${price - pts} more needed</span>`;
  const frRow = ([it, name, price])=>{ const f = it.slice(6), own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv">${nameFr(me, f)}</span><span class="shop-tx"><b>${name}</b>${motionTag(f)}${FRAME_INFO[f] ? `<span class="ach-m">${FRAME_INFO[f]}</span>` : ""}</span><span class="shop-act">${own ? (wear===f ? `<span class="tag">✓ Wearing</span><button data-shop="wear" data-v="">Take off</button>` : `<button data-shop="wear" data-v="${f}">Wear it</button>`) : buyBtn(it, name, price)}</span></li>`; };
  const frAll = SHOP_ITEMS.filter(x=>x[0].startsWith("frame:"));
  const frames = frAll.filter(x=>!ANIMATED.includes(x[0].slice(6))).map(frRow).join(""), framesA = frAll.filter(x=>ANIMATED.includes(x[0].slice(6))).map(frRow).join("");
  const SLOT_W = {"slot:2":"two","slot:3":"three","slot:4":"four","slot:5":"five"};
  const slots = [["slot:2","Second badge slot",60],["slot:3","Third badge slot",150],["slot:4","Fourth badge slot",400],["slot:5","Fifth badge slot",900]].map(([it, name, price], i, arr)=>`<li class="shop-row"><span class="shop-pv" aria-hidden="true">🎖️</span><span class="shop-tx"><b>${name}</b><span class="ach-m">Show ${SLOT_W[it]} badges next to your name: achievements, level badges or collectibles</span></span><span class="shop-act">${ownsItem(it) ? `<span class="tag">✓ Yours</span>` : i && !ownsItem(arr[i-1][0]) ? `<span class="ach-m">Buy the ${arr[i-1][1].toLowerCase()} first</span>` : buyBtn(it, name, price)}</span></li>`).join("");
  const freeze = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">🧊</span><span class="shop-tx"><b>Streak freeze</b><span class="ach-m">Miss a weekend and your streak carries on. Used automatically on Monday morning. You have ${fz} of 2 ready.</span></span><span class="shop-act">${fz >= 2 ? `<span class="tag">2 ready (the most you can hold)</span>` : buyBtn("freeze", "Streak freeze", 20)}</span></li>`;
  const photos = [["photos:1","Review photos",250,"Add a photo to each review you write"],["photos:4","More review photos",1000,"Add up to 4 photos to each review"]].map(([it, name, price, d])=>`<li class="shop-row"><span class="shop-pv" aria-hidden="true">${it==="photos:1" ? "📷" : "🖼️"}</span><span class="shop-tx"><b>${name}</b><span class="ach-m">${d}. Yours for good.</span></span><span class="shop-act">${ownsItem(it) ? `<span class="tag">✓ Unlocked</span>` : it==="photos:4" && !ownsItem("photos:1") ? `<button disabled aria-disabled="true">🔒 ${price} points</button><span class="ach-m">Unlock Review photos first</span>` : buyBtn(it, name, price)}</span></li>`).join("");
  const video = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">🎬</span><span class="shop-tx"><b>Review videos</b><span class="ach-m">Add one video, up to 20 seconds, to each review you write. Yours for good.</span></span><span class="shop-act">${ownsItem("video") ? `<span class="tag">✓ Unlocked</span>` : `<button disabled aria-disabled="true">2500 points</button><span class="ach-m">Not available during the beta: our test database isn’t big enough to store videos yet. It will open after the beta.</span>`}</span></li>`;
  const un = s.pp.unlocked || {}, wearB = s.pp.banner;
  const banners = Object.entries(MEMBER_BANNERS).map(([k, [icon, name, code, price]])=>{ const it = "ban:" + k, own = ownsItem(it), a = ACH[code];
    return `<li class="shop-row"><span class="shop-pv shop-ban">${memberBanner(k, s.pp.repeats, true)}</span><span class="shop-tx"><b>${name} banner</b><span class="ach-m">Needs the ${a ? a.name : name} achievement${a && !a.hidden ? `: ${a.desc}` : ""}</span></span><span class="shop-act">${own
      ? (wearB===k ? `<span class="tag">✓ Showing</span><button data-shop="banner" data-v="">Take it down</button>` : `<button data-shop="banner" data-v="${k}">Show it</button>`)
      : un[code] ? buyBtn(it, name + " banner", price) : `<button disabled aria-disabled="true">🔒 ${price} points</button><span class="ach-m">Unlock ${a && a.hidden ? "a hidden achievement" : (a ? a.name : name)} first</span>`}</span></li>`; }).join("");
  const lvl = achScore().level, wearS = s.pp.style, wearC = s.pp.cover;
  const nmRow = ([k, [name, price, d]])=>{ const it = "name:" + k, own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv">${nameSt(me, k)}</span><span class="shop-tx"><b>${name}</b>${motionTag(k)}<span class="ach-m">${d}. Shows on your account button, the leaderboard, your trophy page and your reviews.</span></span><span class="shop-act">${own ? (wearS===k ? `<span class="tag">✓ Using</span><button data-shop="style" data-v="">Turn it off</button>` : `<button data-shop="style" data-v="${k}">Use it</button>`) : buyBtn(it, name, price)}</span></li>`; };
  const names = Object.entries(NAME_STYLES).filter(([k])=>!ANIMATED.includes(k)).map(nmRow).join(""), namesA = Object.entries(NAME_STYLES).filter(([k])=>ANIMATED.includes(k)).map(nmRow).join("");
  const covers = Object.entries(COVERS).map(([k, [name, price, d, need]])=>{ const it = "cover:" + k, own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv"><span class="cov-sw cov-${k}" aria-hidden="true"></span></span><span class="shop-tx"><b>${name} cover</b><span class="ach-m">${d}${need ? ` · for Level ${need} and up` : ""}</span></span><span class="shop-act">${own ? (wearC===k ? `<span class="tag">✓ On your passport</span><button data-shop="cover" data-v="">Take it off</button>` : `<button data-shop="cover" data-v="${k}">Use it</button>`) : need && lvl < need ? `<button disabled aria-disabled="true">🔒 ${price} points</button><span class="ach-m">Reach Level ${need} first (you’re Level ${lvl})</span>` : buyBtn(it, name + " cover", price)}</span></li>`; }).join("");
  const themes = Object.entries(PLAN_THEMES).map(([k, [name, icon, d]])=>{ const it = "theme:" + k, own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv"><span class="pt-sw pth-${k}" aria-hidden="true">${icon}</span></span><span class="shop-tx"><b>${name} theme</b><span class="ach-m">${d}</span></span><span class="shop-act">${own ? `<span class="tag">✓ Yours</span><span class="ach-m">Choose it on any of your plans</span>` : buyBtn(it, name + " plan theme", 25)}</span></li>`; }).join("");
  const nr = s.namedRevs, pinSel = s.pp.pinned_review || "";
  const pin = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">📌</span><span class="shop-tx"><b>Pin a review</b><span class="ach-m">Put your favourite review at the top of your trophy page. It stays where it is on the bar’s page, so ratings aren’t affected. Only reviews posted with your name can be pinned.</span>
    ${ownsItem("pin") ? (!nr ? `<span class="ach-m">Loading your reviews…</span>` : !nr.length ? `<span class="ach-m">You haven’t posted a review with your name yet.</span>` : `<label for="pin-sel"><b>Pinned review</b></label><select id="pin-sel" data-pinrev><option value="">Nothing pinned</option>${nr.map(r=>`<option value="${r.id}"${r.id===pinSel ? " selected" : ""}>${esc(revTargetName(r))} · ${"★".repeat(r.rating || 0)}${r.body ? " · " + esc(r.body.slice(0, 50)) : ""}</option>`).join("")}</select>`) : ""}</span>
    <span class="shop-act">${ownsItem("pin") ? `<span class="tag">✓ Yours</span>` : buyBtn("pin", "review pinning", 40)}</span></li>`;
  const pick = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">🎯</span><span class="shop-tx"><b>Choose your mission</b><span class="ach-m">Instead of a random swap, see 3 bars that fit you and pick one. Use it on your weekly mission card in your passport: 15 points each time.</span></span><span class="shop-act"><button data-shop="passport">Open my passport</button></span></li>`;
  const limited = LIMITED.map(([it, icon, name, price, d, flag])=>{ const open = !!(APP_FLAGS[flag]);
    return `<li class="shop-row"><span class="shop-pv" aria-hidden="true">${icon}</span><span class="shop-tx"><b>${name}</b><span class="ach-m">${d}</span><span class="ach-m"><b>${open ? "Limited: only until the beta ends, then never sold again." : "No longer available."}</b></span></span><span class="shop-act">${ownsItem(it) ? `<span class="tag">✓ Yours for good</span>` : open ? buyBtn(it, name, price) : `<button disabled aria-disabled="true">Sold out</button>`}</span></li>`; }).join("");
  const tl = s.pp.tagline != null ? s.pp.tagline : (TAGLINES[s.acct.username] || ""), tEd = s.tlEdit != null ? s.tlEdit : tl, tProb = tagProblem(tEd);
  const tagline = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">✍️</span><span class="shop-tx"><b>Tagline</b><span class="ach-m">One line of your own under your name, wherever it shows: the leaderboard, plans, reviews and your trophy page. Up to 60 characters. No links, and nothing rude: we check every word.</span>
    ${ownsItem("tagline") ? `<label for="tl-in"><b>Your tagline</b></label><input id="tl-in" maxlength="60" autocomplete="off" value="${esc(tEd)}" data-tlin placeholder="e.g. Here for the karaoke"><span class="ach-m" aria-live="polite">${tProb ? TL_ERR[tProb] : `${60 - tEd.length} characters left`}</span>
      <span class="shop-act"><button class="cta" data-shop="tagline" ${tProb ? "disabled" : ""}>Save tagline</button>${tl ? `<button data-shop="tagline-off">Remove it</button>` : ""}</span>
      ${tEd && !tProb ? `<span class="ach-m">Preview: ${nameFr(me, wear, s.pp.style)}<span class="tagln">${esc(tEd)}</span></span>` : ""}` : ""}</span>
    <span class="shop-act">${ownsItem("tagline") ? `<span class="tag">✓ Yours</span>` : buyBtn("tagline", "tagline", 300)}</span></li>`;
  const byTier = tk => STYLE_CAT.filter(c=>c.tier===tk);
  const tiers = STYLE_TIERS.map(([tk, title, d])=>{ const cs = byTier(tk), lo = Math.min(...cs.map(c=>c.price)), hi = Math.max(...cs.map(c=>c.fprice));
    return foldCard("shop:t:" + tk, `${title} <span class="muted">· ${lo.toLocaleString("en-GB")} to ${hi.toLocaleString("en-GB")} points</span>`, false,
      `<p class="muted">${d}</p><h4 class="ach-g">Name colours</h4><ul class="shop">${cs.map(c=>nmRow([c.n, NAME_STYLES[c.n]])).join("")}</ul><h4 class="ach-g">Frames around your name</h4><ul class="shop">${cs.map(c=>frRow(["frame:" + c.f, FRAMES[c.f], c.fprice])).join("")}</ul>`); }).join("");
  return back + `<h1 style="font-size:26px">🛍 Points shop</h1>
    <div class="card"><p style="margin:0"><b style="font-size:22px">${pts}</b> points to spend <span class="muted">· Level ${lvl}</span></p><p class="muted" style="margin:6px 0 0">Spend points on extras. Spending never lowers your level or your leaderboard place, and nothing here changes rankings or votes. Points have no cash value. Earn more with verified stays, reviews and missions. Tap a section to open it.</p></div>
    <h2 class="ach-g" style="margin-top:14px">Your name</h2>
    ${foldCard("shop:tagline", "✍️ Tagline · 300 points", false, `<ul class="shop">${tagline}</ul>`)}
    ${tiers}
    <h2 class="ach-g" style="margin-top:14px">Everything else</h2>
    ${foldCard("shop:limited", "🌱 Limited collectibles", true, `<p class="muted">One-time buys, only sold for a limited time. Once they’re gone, they’re gone.</p><ul class="shop">${limited}</ul>`)}
    ${foldCard("shop:show", "🎖️ Banners and badges", false, `<h4 class="ach-g">Achievement banners</h4><p class="muted">Show off an achievement with a banner on your trophy page, on the leaderboard and on your reviews. One at a time; it shows how often you’ve earned it.</p><ul class="shop">${banners}</ul>
      <h4 class="ach-g">Badge slots</h4><p class="muted">Badges can be achievements, level badges (you get one at Level 3, 5, 8, 10 and more) or collectibles. Choose them in your passport.</p><ul class="shop">${slots}</ul><h4 class="ach-g">Your trophy page</h4><ul class="shop">${pin}</ul>`)}
    ${foldCard("shop:covers", "📘 Passport covers", false, `<p class="muted">A design for the top of your Night Out Passport and your trophy page.</p><ul class="shop">${covers}</ul>`)}
    ${foldCard("shop:nights", "🌙 Nights out", false, `<h4 class="ach-g">Plan themes</h4><p class="muted">Dress up a night plan. Friends see the theme when they open your invite. 25 points each, yours for good.</p><ul class="shop">${themes}</ul>
      <h4 class="ach-g">Missions and streaks</h4><ul class="shop">${pick}${freeze}</ul>`)}
    ${foldCard("shop:media", "📷 Review media", false, `<p class="muted">One-time unlocks: photos and videos on reviews are for members who’ve played along.</p><ul class="shop">${photos}${video}</ul>`)}`;
}
// Limited collectibles (090): [item, icon, name, price, description, app flag that keeps it on sale]
const LIMITED = [["founder","🌱","Beta Founder",150,"Show you were here from the start: a Beta Founder tag next to your name on reviews, the leaderboard and your trophy page.","beta"]];
const APP_FLAGS = {};
async function loadAppFlags(){ if(!sb) return; const {data} = await sb.from("app_flags").select("key,on_"); (data || []).forEach(x=>APP_FLAGS[x.key] = x.on_); if(s.view==="shop") render(true); }
const PLAN_THEMES = {beach:["Beach night","🏖️","Sand and sea colours"], xmas:["Christmas","🎄","Red, green and a sprinkle of snow"], birthday:["Birthday","🎂","Balloons and party colours"], neon:["Neon","🪩","Bright club colours"]};
const COVERS = {aegean:["Aegean",100,"Deep sea blues"], sunset:["Sunset",100,"Orange and pink, like a Paphos sunset"], midnight:["Midnight",100,"Dark sky and stars"], gold:["Gold",250,"Shining gold",10]};
const actNm = id => { const a = acts.find(x=>x.id===id); return a ? a.name : "an act"; };
const revTargetName = r => r.kind==="act" ? actNm(r.target) : (bars[r.target] ? bars[r.target].name : "a bar");
async function loadNamedRevs(){ if(!sb || !s.acct) return; const {data} = await sb.rpc("my_named_reviews"); s.namedRevs = data || []; if(s.view==="shop") render(true); }
// Owners choose which shop: their own points, or one of their businesses' points
function shopPickView(){
  const pts = s.pp ? +s.pp.points || 0 : null;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">🛍 Points shop</h1><p class="muted">Which points do you want to spend?</p>
    <button class="card" data-shop="mine" style="flex-direction:row;align-items:center;gap:12px;width:100%;text-align:left"><span aria-hidden="true" style="font-size:28px">🙋</span><span><b>My points shop</b><br><span class="muted">Your own points${pts != null ? ` (${pts} to spend)` : ""}: name colours, frames, banners and more</span></span></button>
    ${myBiz().filter(x=>x.kind!=="taxi").map(x=>`<button class="card" data-shop="biz" data-kind="${x.kind}" data-v="${esc(x.id)}" style="flex-direction:row;align-items:center;gap:12px;width:100%;text-align:left">${thumbSpan(x.name)}<span><b>${esc(x.name)}: Business shop</b><br><span class="muted">${x.kind==="venue" ? "Bar" : "Act"} business points: badges, highlights${x.kind==="venue" ? ", deal slots" : ""} and more</span></span></button>`).join("")}`;
}
function openShop(){
  if(!s.acct){ goLogin(); return; }
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "shop"; render(false);
  if(!s.pp) loadPassport(false).then(()=>{ if(s.view==="shop") render(true); });
  if(ownsItem("pin") || !s.pp) loadNamedRevs();
}
app.addEventListener("change", async e=>{
  const sel = e.target.closest("[data-pinrev]"); if(!sel || !s.acct || !s.pp) return;
  const {error} = await sb.rpc("set_pinned_review", {p_review:sel.value || null});
  if(error){ toolNote("Not saved", "That review couldn’t be pinned. Please try again."); sel.value = s.pp.pinned_review || ""; return; }
  s.pp.pinned_review = sel.value || null; toolNote(sel.value ? "Pinned" : "Unpinned", sel.value ? "That review is now at the top of your trophy page." : "Nothing is pinned on your trophy page now.");
});
app.addEventListener("change", async e=>{
  const sel = e.target.closest("[data-mptheme]"); if(!sel || !s.acct) return;
  const x = s.plans.find(z=>z.id===s.id); if(!x) return;
  const {error} = await sb.rpc("set_plan_theme", {p_id:x.id, p_theme:sel.value || null});
  if(error){ toolNote("Not saved", "The theme couldn’t be changed. Please try again."); sel.value = x.theme || ""; return; }
  x.theme = sel.value || null; if(s.plan && s.plan.id===x.id) s.plan.theme = x.theme; render(true);
});
const SHOPERR = {not_available:"That isn’t available during the beta.", no_longer_available:"That collectible is no longer sold.", needs_level_10:"The gold cover is for Level 10 and up.", needs_achievement:"Unlock that achievement first.", not_enough_points:"You don’t have enough points for that yet.", already_owned:"You already have that.", needs_slot_2:"Buy the second badge slot first.", needs_photos_1:"Unlock Review photos first.", freeze_limit:"You can hold up to 2 streak freezes at a time."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-shop]"); if(!b) return;
  if(b.dataset.shop==="open"){ if(myBiz().some(x=>x.kind!=="taxi")){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "shoppick"; render(false); } else openShop(); return; }
  if(b.dataset.shop==="mine"){ if(s.view==="shoppick") s.view = s.stack.pop().view; openShop(); return; }
  if(b.dataset.shop==="biz"){ const kind = b.dataset.kind, key = "dash:bizshop:" + kind; if(s.view==="shoppick") s.stack.pop();
    s.fold[key] = true; openBiz(kind, b.dataset.v);
    setTimeout(()=>{ const el = document.querySelector(`[data-fold="${key}"]`); if(el) el.scrollIntoView({block:"start"}); }, 60); return; }
  if(!s.acct || !s.pp) return;
  if(b.dataset.shop==="passport"){ s.view = "acct"; s.fold["acct:passport"] = true; render(false); return; }
  if(b.dataset.shop==="style" || b.dataset.shop==="cover"){
    const col = b.dataset.shop==="style" ? "name_style" : "cover", v = b.dataset.v || null, {error} = await sb.from("profiles").update({[col]:v}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "That couldn’t be changed. Please try again."); return; }
    s.pp[b.dataset.shop] = v; if(col==="name_style") await loadReviewBadges(); render(true); return;
  }
  if(b.dataset.shop==="buy"){
    if(!confirm(`Buy the ${b.dataset.n} for ${b.dataset.p} points?`)) return;
    b.disabled = true;
    const {error} = await sb.rpc("buy_item", {p_item:b.dataset.v});
    if(error){ const k = Object.keys(SHOPERR).find(x=>(error.message || "").includes(x)); toolNote("Not bought", k ? SHOPERR[k] : "That couldn’t be bought. Please try again."); render(true); return; }
    await loadPassport(false); await loadReviewBadges(); if(b.dataset.v==="pin") loadNamedRevs(); if(b.dataset.v==="founder") await loadFounders();
    toolNote("Bought!", b.dataset.v==="founder" ? "Welcome, Beta Founder! Your tag now shows next to your name." : b.dataset.v.startsWith("frame:") ? "Your new frame is on. You can change it any time in the points shop." : b.dataset.v.startsWith("ban:") ? "Your banner is up on your trophy page, the leaderboard and your named reviews." : b.dataset.v==="freeze" ? "Your streak freeze is ready. If you miss a weekend, it’s used automatically." : b.dataset.v.startsWith("name:") ? "Your new name colour is on. You can switch it off any time here." : b.dataset.v.startsWith("cover:") ? "Your new cover is on your passport and trophy page." : b.dataset.v.startsWith("theme:") ? "Open any of your plans and choose the theme under “Theme”." : b.dataset.v==="pin" ? "Choose the review to pin just below." : b.dataset.v==="video" ? "You can now add a video of up to 20 seconds to each review you write." : b.dataset.v.startsWith("photos:") ? (b.dataset.v==="photos:4" ? "You can now add up to 4 photos to each review you write." : "You can now add a photo to each review you write.") : "Pick your extra badge under “Badge on your reviews”.");
    render(true); return;
  }
  if(b.dataset.shop==="banner"){
    const banner = b.dataset.v || null, {error} = await sb.from("profiles").update({banner}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "Your banner couldn’t be changed. Please try again."); return; }
    s.pp.banner = banner; await loadReviewBadges(); render(true); return;
  }
  if(b.dataset.shop==="wear"){
    const frame = b.dataset.v || null, {error} = await sb.from("profiles").update({frame}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "Your frame couldn’t be changed. Please try again."); return; }
    s.pp.frame = frame; await loadReviewBadges(); render(true);
  }
});
app.addEventListener("change", async e=>{
  const sel = e.target.closest("[data-ach-badge]"); if(!sel || !s.acct || !s.pp) return;
  const badge = sel.value || null;
  const {error} = await sb.from("profiles").update({badge}).eq("id", s.acct.id);
  if(error){ toolNote("Not saved", "Your badge couldn’t be saved. Please try again."); sel.value = s.pp.badge || ""; return; }
  s.pp.badge = badge; await loadReviewBadges(); render(true);
});
app.addEventListener("change", async e=>{
  const sel = e.target.closest("[data-ach-badgex]"); if(!sel || !s.acct || !s.pp) return;
  const picks = [...document.querySelectorAll("[data-ach-badgex]")].map(x=>x.value).filter(Boolean);
  const badges = [...new Set(picks)];
  const {error} = await sb.from("profiles").update({badges}).eq("id", s.acct.id);
  if(error){ toolNote("Not saved", "Your badges couldn’t be saved. Please try again."); render(true); return; }
  s.pp.badges = badges; await loadReviewBadges(); render(true);
});
// The "Achievement unlocked!" pop-up
function achHtml(){
  if(!s.achNew || !s.achNew.length) return "";
  const list = s.achNew.map(c=>ACH[c]).filter(Boolean);
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ach-h"><div class="card ach-pop"><p class="ach-burst" aria-hidden="true">🏆</p><h3 id="ach-h">${list.length===1 ? "Achievement unlocked!" : list.length + " achievements unlocked!"}</h3>
    <ul class="ach-grid one">${list.map(a=>achTile(a, true)).join("")}</ul>
    <p><b>+${list.reduce((n,a)=>n + achPts(a), 0)} points</b></p>
    <p class="muted">You’re level ${achScore().level}: ${achScore().title}.</p>
    <div class="chips"><button class="cta" data-ach="see">See my passport</button><button data-achshare="${list[0].code}">Share it</button><button data-ach="close">Nice!</button></div></div></div>`;
}
function openPassport(){
  if(!s.acct){ s.wantPassport = true; goLogin(); return; }
  s.achNew = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "acct"; s.fold["acct:passport"] = true; render(false);
  const d = document.querySelector('details[data-fold="acct:passport"]'); if(d){ d.scrollIntoView({block:"start"}); const f = d.querySelector("summary"); if(f) f.focus(); }
  loadPassport(false).then(()=>render(true));
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-ach],[data-ach-bar]"); if(!b) return;
  if(b.dataset.achBar){ if(bars[b.dataset.achBar]){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bar"; s.id = b.dataset.achBar; s.ptab = "schedule"; render(false); } return; }
  const v = b.dataset.ach;
  if(v==="close"){ s.achNew = null; render(true); return; }
  if(v==="see"){ openPassport(); return; }
  if(v==="clear"){
    if(!confirm("Delete all your stamps? Your unlocked achievements stay, but progress towards the rest starts again. This can’t be undone.")) return;
    const {error} = await sb.from("stamps").delete().eq("user_id", s.acct.id);
    if(error){ toolNote("Not deleted", "Your stamps couldn’t be deleted. Please try again."); return; }
    await loadPassport(false); render(true);
  }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.achNew){ s.achNew = null; render(true); } });
/* ===== Display names: unique, chosen by everyone, used for anything public (migration 039) ===== */
/* ===== About you (private): age range, gender, where you live. Only group totals reach bar and act owners' stats (migration 066) ===== */
const DEMO_Q = {
  age_band:["Age", [["18-24","18 to 24"],["25-34","25 to 34"],["35-44","35 to 44"],["45-54","45 to 54"],["55-64","55 to 64"],["65+","65 or over"],["na","Prefer not to say"]]],
  gender:["Gender", [["woman","Woman"],["man","Man"],["nonbinary","Non-binary"],["self","I describe myself another way"],["na","Prefer not to say"]]],
  lives:["Where do you live?", [["Ayia Napa","In Cyprus: Ayia Napa area (Ayia Napa, Protaras, Paralimni)"],["Larnaca","In Cyprus: Larnaca district"],["Limassol","In Cyprus: Limassol district"],["Nicosia","In Cyprus: Nicosia district"],["Paphos","In Cyprus: Paphos district"],["visitor","I’m visiting Cyprus"],["na","Prefer not to say"]]],
  from_country:["Where are you visiting from?", [["uk","United Kingdom"],["greece","Greece"],["russia","Russia"],["ukraine","Ukraine"],["israel","Israel"],["germany","Germany"],["poland","Poland"],["scandinavia","Scandinavia"],["other_eu","Another EU country"],["other","Somewhere else"],["na","Prefer not to say"]]]};
const demoLbl = (q, v) => q==="lives" && v==="visitor" ? "Visiting from abroad" : v==="few" ? "Smaller groups (fewer than 3 people each)" : ((DEMO_Q[q][1].find(x=>x[0]===v) || [0, v])[1]).replace(/^In Cyprus: /, "");
const DEMO_WHY = "These answers are private. Nobody else ever sees them, not other members and not bar or act owners. Owners only see totals for groups of at least 5 people, such as “40% aged 25 to 34”, so they know who their audience is. Every question has “Prefer not to say”.";
s.demo = undefined; s.demoF = null; // undefined: not loaded; null: not answered yet
async function loadDemo(){
  if(!sb || !s.acct) return;
  const {data, error} = await sb.rpc("my_demographics");
  if(error) return; // stays undefined, so no box is forced on anyone if loading fails
  s.demo = data || null; render(true);
}
function demoForm(f, id){
  const sel = q => `<label for="${id}-${q}"><b>${DEMO_Q[q][0]}</b></label><select id="${id}-${q}" data-demo-q="${q}"><option value=""${f[q] ? "" : " selected"} disabled>Choose…</option>${DEMO_Q[q][1].map(([v,l])=>`<option value="${v}"${f[q]===v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  const max = new Date(Date.now() - 18*365.25*864e5).toISOString().slice(0,10);
  const dob = `<label for="${id}-birth_date"><b>Date of birth</b> <span class="muted">(optional)</span></label><input type="date" id="${id}-birth_date" data-demo-q="birth_date" min="1900-01-01" max="${max}" value="${esc(f.birth_date || "")}" aria-describedby="${id}-dob-h"><p class="muted" id="${id}-dob-h" style="margin:2px 0 8px">If you add it, your age range fills in by itself and you can earn the 🎂 Birthday Night achievement. Like your other answers, it’s private.${f.birth_date ? ` <button class="lnk" data-demo-nodob>Remove my date of birth</button>` : ""}</p>`;
  return `<div class="demo-f">${dob}${f.birth_date ? `<p><b>Age:</b> ${(DEMO_Q.age_band[1].find(x=>x[0]===f.age_band) || [0, "–"])[1]} <span class="muted">(from your date of birth)</span></p>` : sel("age_band")}${sel("gender")}${sel("lives")}${f.lives==="visitor" ? sel("from_country") : ""}</div>`;
}
// Age range from a date of birth, the same way the server works it out (null if under 18 or not a date)
function demoBand(d){ if(!d) return null; const b = new Date(d + "T12:00"), n = new Date(); if(isNaN(b)) return null;
  let a = n.getFullYear() - b.getFullYear(); if(n.getMonth() < b.getMonth() || (n.getMonth()===b.getMonth() && n.getDate() < b.getDate())) a--;
  return a < 18 ? null : a < 25 ? "18-24" : a < 35 ? "25-34" : a < 45 ? "35-44" : a < 55 ? "45-54" : a < 65 ? "55-64" : "65+"; }
app.addEventListener("click", e=>{ if(!e.target.closest("[data-demo-nodob]") || !s.demoF) return; s.demoF.birth_date = ""; s.demoF.saved = false; render(true); });
const demoDone = f => f.age_band && f.gender && f.lives && (f.lives!=="visitor" || f.from_country);
function demoHtml(){
  if(!s.acct || s.acct.needUsername || s.un || s.demo !== null || s.view==="acct") return "";
  const f = s.demoF || (s.demoF = {age_band:"", gender:"", lives:"", from_country:"", busy:false, err:""});
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="demo-h"><div class="card" style="max-height:88vh;overflow:auto">
    <h3 id="demo-h">A few questions about you</h3>
    <p>This helps bars and acts understand who comes to see them. ${DEMO_WHY}</p>
    ${demoForm(f, "dm")}
    ${f.err ? `<p class="un-bad" role="alert">${esc(f.err)}</p>` : ""}
    <div class="chips"><button class="cta" data-demo="save"${f.busy || !demoDone(f) ? " disabled" : ""}>${f.busy ? "Saving…" : "Save"}</button><button data-acct="out">Sign out</button></div>
    <p class="muted">You can change these any time under “About you” on your account page.</p>
  </div></div>`;
}
function demoCard(){
  if(!s.acct || s.demo === undefined) return "";
  const f = s.demoF || (s.demoF = Object.assign({from_country:"", busy:false, err:""}, s.demo || {age_band:"", gender:"", lives:""}));
  return foldCard("acct:demo", "🔒 About you (private)", false, `<p class="muted">${DEMO_WHY}</p>${demoForm(f, "da")}
    ${f.err ? `<p class="un-bad" role="alert">${esc(f.err)}</p>` : ""}${f.saved ? `<p class="un-ok" role="status">Saved.</p>` : ""}
    <button class="cta" data-demo="save"${f.busy || !demoDone(f) ? " disabled" : ""}>${f.busy ? "Saving…" : "Save"}</button>`);
}
app.addEventListener("change", e=>{
  const q = e.target.closest("[data-demo-q]"); if(!q || !s.demoF) return;
  s.demoF[q.dataset.demoQ] = q.value; s.demoF.saved = false; s.demoF.err = "";
  if(q.dataset.demoQ==="lives" && q.value!=="visitor") s.demoF.from_country = "";
  if(q.dataset.demoQ==="birth_date"){ const b = demoBand(q.value); if(q.value && !b){ s.demoF.birth_date = ""; s.demoF.err = "You need to be 18 or over to use Cyprus Nights. Please check the date."; } else if(b) s.demoF.age_band = b; }
  render(true);
});
app.addEventListener("click", async e=>{
  const b = e.target.closest('[data-demo="save"]'); if(!b || !s.demoF || !demoDone(s.demoF)) return;
  const f = s.demoF; f.busy = true; f.err = ""; render(true);
  const {error} = await sb.rpc("set_demographics", {p_age:f.age_band, p_gender:f.gender, p_lives:f.lives, p_from:f.lives==="visitor" ? f.from_country : null, p_birth:f.birth_date || null});
  f.busy = false;
  if(error){ f.err = /too_young|bad_birth/.test(error.message || "") ? "Please check your date of birth. You need to be 18 or over." : "That couldn’t be saved. Please try again."; render(true); return; }
  s.demo = {age_band:f.age_band, gender:f.gender, lives:f.lives, from_country:f.lives==="visitor" ? f.from_country : null, birth_date:f.birth_date || null};
  if(f.birth_date && typeof loadPassport==="function") loadPassport();
  f.saved = s.view==="acct"; render(true);
});
s.un = null; // the "choose / change your display name" box: {val, status, busy, err, change}
const UN_MSG = {too_short:"At least 3 characters, please.", too_long:"20 characters at most, please.", bad_start:"Start with a letter.",
  bad_chars:"Use only letters, numbers and underscores (_), with no spaces.", reserved:"That name isn’t available. Please choose another.",
  taken:"Someone already has that name. Try another.", not_enough_points:"Changing your display name costs 500 points, and you don’t have enough yet. Verified stays and reviews earn points.", ok:"✓ That name is available."};
function unSuggest(){
  const W = ["Night", "Moon", "Neon", "Sunset", "Harbour", "Cocktail", "Disco", "Encore", "Starlight", "Midnight"], N = ["Owl", "Rover", "Dancer", "Fox", "Wanderer", "Hopper", "Spark", "Tide"];
  let b = W[Math.floor(Math.random() * W.length)] + N[Math.floor(Math.random() * N.length)];
  return (b.slice(0,1).toUpperCase() + b.slice(1)).slice(0, 14) + "_" + (10 + Math.floor(Math.random() * 90));
}
function unOpen(change){ s.un = {val: change ? (s.acct.username || "") : unSuggest(), status:"", busy:false, err:"", change:!!change}; render(true); unCheck(); const i = document.getElementById("un-in"); if(i){ i.focus(); i.select(); } }
function unHtml(){
  if(!s.acct){ s.un = null; return ""; }
  if(betaNeeded()) return ""; // the invite code comes first
  if(!s.un && s.acct.needUsername){ s.un = {val:unSuggest(), status:"", busy:false, err:"", change:false}; setTimeout(unCheck, 0); }
  if(!s.un) return "";
  const u = s.un, st = u.err || (u.status ? UN_MSG[u.status] || "" : "");
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="un-h"><div class="card">
    <h3 id="un-h">${u.change ? "Change your display name" : "Choose your display name"}</h3>
    <p>${u.change ? "This is the name everyone sees." : "Before you carry on, pick the name people will see on Cyprus Nights."} It’s shown on your reviews, on night plans you share and on the leaderboard. Your Google name stays private.</p>
    <label for="un-in"><b>Display name</b></label>
    <input id="un-in" data-un-in maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(u.val)}" aria-describedby="un-st un-rules">
    <p id="un-st" class="${u.status==="ok" && !u.err ? "un-ok" : "un-bad"}" aria-live="polite">${esc(st)}</p>
    <p id="un-rules" class="muted">3 to 20 letters, numbers or underscores, starting with a letter. It must be unique. ${u.change ? "" : "Choosing it now is free; changing it later costs 5 points."}</p>
    ${u.change ? `<p class="un-cost">Changing your display name costs <b>500 points</b>${s.pp ? `. You have <b>${+s.pp.points || 0}</b>.` : "."} Changing only capital letters is free.</p>` : ""}
    <div class="chips"><button class="cta" data-un="save"${u.busy ? " disabled" : ""}>${u.busy ? "Saving…" : "Save display name"}</button>${u.change ? `<button data-un="cancel">Cancel</button>` : `<button data-un="new">Suggest another</button><button data-acct="out">Sign out</button>`}</div>
  </div></div>`;
}
let _unT = 0;
async function unCheck(){
  const u = s.un; if(!u || !sb) return;
  const v = u.val.trim(), my = ++_unT;
  const {data} = await sb.rpc("username_status", {p_name:v});
  if(my !== _unT || s.un !== u) return;
  u.status = s.acct.username && v.toLowerCase() === s.acct.username.toLowerCase() && u.change ? "" : (data || "");
  const el = document.getElementById("un-st");
  if(el){ el.textContent = u.err || UN_MSG[u.status] || ""; el.className = u.status==="ok" ? "un-ok" : "un-bad"; }
}
app.addEventListener("input", e=>{
  if(!e.target.matches("[data-un-in]") || !s.un) return;
  s.un.val = e.target.value; s.un.err = ""; s.un.status = "";
  const el = document.getElementById("un-st"); if(el) el.textContent = "";
  clearTimeout(unCheck._t); unCheck._t = setTimeout(unCheck, 350);
});
app.addEventListener("keydown", e=>{ if(e.key==="Enter" && e.target.matches("[data-un-in]")){ e.preventDefault(); const b = document.querySelector('[data-un="save"]'); if(b) b.click(); } });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-un]"); if(!b) return;
  const v = b.dataset.un;
  if(v==="change"){ unOpen(true); return; }
  if(v==="pick"){ unOpen(false); return; }
  if(v==="cancel"){ s.un = null; render(true); return; }
  if(v==="new"){ s.un.val = unSuggest(); s.un.err = ""; s.un.status = ""; render(true); unCheck(); return; }
  if(v==="save"){
    const u = s.un; if(!u || u.busy) return;
    u.busy = true; render(true);
    const {data, error} = await sb.rpc("set_username", {p_name:u.val.trim()});
    u.busy = false;
    if(error){ const code = (error.message || "").trim(); u.err = UN_MSG[code] || "Your display name couldn’t be saved. Please try again."; render(true); const i = document.getElementById("un-in"); if(i) i.focus(); return; }
    const first = !s.acct.username;
    s.acct.username = data; s.acct.needUsername = false; s.un = null;
    toolNote(first ? `Welcome, ${data}!` : "Display name changed", first ? "That’s the name people will see on Cyprus Nights. You can change it from your account page." : `Everyone now sees you as ${data}, including on your earlier reviews posted with your name.`);
    render(true); loadReviews(); Promise.all([loadPassport(false), loadMission(), loadVNotes(), loadCollection()]).then(()=>{ if(s.view==="bar" && s.id) barExtras(s.id, true); render(true); });
  }
});

/* ===== Leaderboard: points earned, display names only ===== */
s.lb = {kind:"member", period:"all", who:"all", metric:{venue:"points", act:"points"}, data:null, loading:false};
// Bars and acts leaderboards (063): every tracked stat, this month or all time, for the bars in the map's district or drawn area
const LB_METRICS = {
  venue:[["points","Points this month","Points earned"],["checkins","Check-ins",""],["visits","Verified stays",""],["followers","New followers","Followers"],["regulars","Regulars",""],["reviews","Reviews",""],["rating","Rating","Rating"],["going","People going to shows",""],["shows","Shows hosted (with an act)",""],["events","Events hosted (any kind)",""],["views","Profile views",""],["favourites","Favourites",""],["bom","Bar of the Month votes","Bar of the Month wins"]],
  act:[["points","Points this month","Points earned"],["going","People going to shows",""],["visits","Verified stays on show nights",""],["followers","New followers","Followers"],["fans","Repeat crowd",""],["reviews","Reviews",""],["rating","Rating",""],["shows","Shows played",""],["views","Profile views",""],["favourites","Favourites",""]]};
const lbMetricName = (kind, m, period) => { const x = LB_METRICS[kind].find(y=>y[0]===m) || LB_METRICS[kind][0]; return period==="all" && x[2] ? x[2] : x[1]; };
const lbArea = () => s.dist==="All" || !s.dist ? null : vis().filter(k=>bars[k] && !bars[k].test);
const lbAreaName = () => s.dist==="Custom" ? `your drawn area (${(lbArea() || []).length} bars)` : s.dist && s.dist!=="All" ? s.dist : "all of Cyprus";
async function loadLeaders(){
  if(!sb) return;
  const lb = s.lb, key = JSON.stringify([lb.kind, lb.period, lb.who, lb.kind==="member" ? "" : lb.metric[lb.kind], lb.kind==="member" ? "" : lbArea()]); lb.key = key; lb.loading = true;
  const done = (data) => { if(s.lb.key !== key) return; lb.loading = false; lb.data = data; render(true); };
  if(lb.kind==="member" && lb.who==="friends"){
    if(!s.acct){ done({rows:[], friends:true}); return; }
    const {data, error} = await sb.rpc("friends_board", {p_period:lb.period});
    done(error ? {err:true} : {friends:true, rows:(data || []).map(r=>({...r, badges:[], reps:{}}))}); return;
  }
  if(lb.kind==="member"){ const {data, error} = await sb.rpc("leaderboard", {p_period:lb.period}); done(error ? {err:true} : data); return; }
  const {data, error} = await sb.rpc("biz_leaderboard", {p_kind:lb.kind, p_metric:lb.metric[lb.kind], p_period:lb.period, p_venues:lbArea()});
  done(error ? {err:true} : data);
}
function openLeaders(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "leaders"; s.lb.data = null; render(false); loadLeaders(); }
// Public trophy page (049): level, frame, badges, achievements and collectibles; never which bars
s.member = null;
function openMember(name){
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.member = {name, data:null}; render(false);
  sb.rpc("public_profile", {p_name:name}).then(({data, error})=>{ if(s.member && s.member.name===name){ s.member.data = error ? {err:true} : data; render(true); } });
  sb.rpc("member_follow_state", {p_name:name}).then(({data})=>{ if(s.member && s.member.name===name){ s.member.fs = data || null; render(true); } });
  sb.rpc("member_journey", {p_name:name}).then(({data})=>{ if(s.member && s.member.name===name){ s.member.jr = data || null; render(true); } });
}
// A member's journey: the bars they've checked in at, if they share it with you (117)
const JVIS = {public:["🌍 Everyone", "anyone can see it"], friends:["🤝 Friends only", "only your friends can see it"], private:["🔒 Just me", "nobody else can see it"]};
function journeyCard(m, d){
  let j = m.jr; if(!j || j.missing) return "";
  if(d.me && m.as && m.as!=="me"){ const see = j.vis==="public" || (j.vis==="friends" && m.as==="friend"); j = see ? {...j, me:false} : {vis:j.vis, hidden:true}; }
  if(j.hidden) return `<div class="card"><h3>🧭 Journey</h3><p class="muted">${esc(d.name)} ${j.vis==="friends" ? "only shares their journey with friends." : "keeps their journey private."}</p></div>`;
  const st = j.stops || [], nights = [...new Set(st.map(x=>x.night))];
  const day = n => new Date(n + "T12:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short", year:"numeric"});
  return foldCard("mjourney", `🧭 Journey <span class="muted">· ${st.length} check-in${st.length===1?"":"s"}</span>`, true,
    `${j.me ? `<p class="muted">You share this with: <b>${JVIS[j.vis][0]}</b>. Change it on your account page.</p>` : ""}${!st.length ? `<p class="muted">No check-ins yet.</p>` :
    `<ul class="jr">${nights.slice(0, 40).map(n=>`<li><b>${day(n)}</b>: ${st.filter(x=>x.night===n).map(x=>bars[x.venue] ? `<button class="lnk" data-bar="${esc(x.venue)}">${esc(x.name)}</button>` : esc(x.name)).join(" → ")}</li>`).join("")}</ul>${nights.length > 40 ? `<p class="muted">Showing the latest 40 nights.</p>` : ""}`}`);
}
function journeyPrivacyCard(){
  const v = (s.acct && s.acct.journeyVis) || "friends";
  return `<div class="card"><h3>🧭 Who sees your journey</h3><p class="muted">Your journey is the list of bars you’ve checked in at, shown on your trophy page. Choose who can see it.</p>
    <div class="chips" role="radiogroup" aria-label="Who sees your journey">${Object.entries(JVIS).map(([k, [l, why]])=>`<button role="radio" aria-checked="${v===k}" class="${v===k ? "on" : ""}" data-jvis="${k}" title="${why}">${v===k ? "✓ " : ""}${l}</button>`).join("")}</div>
    <p class="muted" style="margin-bottom:0">Right now ${JVIS[v][1]}.${s.acct && s.acct.username ? ` <button class="lnk" data-member="${esc(s.acct.username)}">See your trophy page</button>` : ""}</p></div>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-jvis]"); if(!b || !sb || !s.acct) return; const v = b.dataset.jvis, old = s.acct.journeyVis;
  s.acct.journeyVis = v; render(true);
  const {error} = await sb.rpc("set_journey_vis", {p_vis:v});
  if(error){ s.acct.journeyVis = old; toolNote("Couldn’t save", "Something went wrong saving that. Please try again."); render(true); } });
app.addEventListener("click", e=>{ const b = e.target.closest("[data-member]"); if(!b) return; e.preventDefault(); openMember(b.dataset.member); if(b.dataset.mas && s.member) s.member.as = b.dataset.mas; });
// Your own trophy page can be previewed as a stranger or a friend sees it
app.addEventListener("click", e=>{ const b = e.target.closest("[data-mas]"); if(!b || b.closest("[data-member]") || !s.member) return; s.member.as = b.dataset.mas; render(true); });
const FR_ERR = {username_required:"Choose your display name first.", no_such_member:"We couldn’t find that member.", not_yourself:"That’s you!", too_many_requests:"You’ve sent a lot of friend requests today. Try again tomorrow.", no_request:"That request is no longer waiting."};
async function friendAct(act, name){
  if(!s.acct){ goLogin(); return null; }
  const fn = act==="add" ? "friend_request" : act==="remove" || act==="cancel" ? "friend_remove" : "friend_respond";
  const args = fn==="friend_respond" ? {p_name:name, p_accept:act==="accept"} : {p_name:name};
  const {data, error} = await sb.rpc(fn, args);
  if(error){ const c = Object.keys(FR_ERR).find(k=>(error.message||"").includes(k)); toolNote("Friends", c ? FR_ERR[c] : "Something went wrong. Please try again."); return null; }
  s.frRev = null; return data;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mfriend]"); if(!b || !s.member) return;
  const act = b.dataset.mfriend, name = s.member.name;
  if(act==="remove" && !b.dataset.sure){ b.dataset.sure = "1"; b.textContent = "Tap again to remove"; return; }
  b.disabled = true; await friendAct(act, name);
  const {data} = await sb.rpc("member_follow_state", {p_name:name}); if(s.member && s.member.name===name) s.member.fs = data || null;
  render(true);
});
function friendBtns(m, d){
  if(d.me && m.as==="friend") return `<p>🤝 <b>You’re friends</b></p>`;
  if(d.me && m.as==="stranger") return `<button class="cta" disabled>👋 Add friend</button>`;
  if(d.me) return "";
  const f = m.fs || {}, n = esc(d.name);
  if(f.friend) return `<p>🤝 <b>You’re friends</b> <button class="lnk muted" data-mfriend="remove">Remove friend</button></p>`;
  if(f.incoming) return `<p><b>${n} sent you a friend request.</b></p><div class="row" style="gap:8px"><button class="cta" data-mfriend="accept">✓ Accept</button><button data-mfriend="decline">Decline</button></div>`;
  if(f.sent) return `<p>⏳ Friend request sent <button class="lnk muted" data-mfriend="cancel">Cancel request</button></p>`;
  return `<button class="cta" data-mfriend="add">👋 Add friend</button>`;
}
function memberView(){
  const m = s.member, d = m && m.data, back = `<button class="back" data-back>← Back</button>`;
  if(!d) return back + `<p class="muted">Loading ${esc(m ? m.name : "")}’s trophies…</p>`;
  if(d.err || d.missing) return back + `<div class="card"><p>We couldn’t find that member.</p></div>`;
  if(d.hidden) return back + `<div class="card"><h1 style="font-size:24px">${esc(d.name)}</h1><p class="muted">${esc(d.name)} keeps their trophies private.</p></div>`;
  const as = d.me ? (m.as || "me") : null;
  const asBar = d.me ? `<div class="card" role="group" aria-label="See your page as"><p style="margin:0 0 6px"><b>👁 See how others see your page</b></p><div class="seg">${[["me","Me"],["friend","A friend"],["stranger","A stranger"]].map(([k, lbl])=>`<button data-mas="${k}" class="${as===k ? "on" : ""}" aria-pressed="${as===k}">${lbl}</button>`).join("")}</div>${as!=="me" ? `<p class="muted" style="margin:6px 0 0">This is exactly what ${as==="friend" ? "a friend" : "someone who isn’t your friend"} sees. Change who sees your journey, or hide from the leaderboard, on your account page.</p>` : ""}</div>` : "";
  if(as && as!=="me" && s.acct && s.acct.onLb===false) return back + asBar + `<div class="card"><h1 style="font-size:24px">${esc(d.name)}</h1><p class="muted">${esc(d.name)} keeps their trophies private.</p></div>`;
  const l = levelOf(d.earned), un = Object.keys(d.unlocked || {}).filter(c=>ACH[c]), a = d.badge && ACH[d.badge];
  const shown = un.slice().sort((x, y)=>(achPts(ACH[y]) - achPts(ACH[x])) || (ACH[x].name < ACH[y].name ? -1 : 1));
  const since = d.since ? new Date(d.since).toLocaleDateString("en-GB", {month:"long", year:"numeric"}) : "";
  const pr = d.pinned, prName = pr ? (pr.kind==="act" ? actNm(pr.target) : (bars[pr.venue || pr.target] ? bars[pr.venue || pr.target].name : "a bar")) : "";
  const pinned = pr ? `<div class="card pinrev"><h3>📌 Pinned review</h3><p><b>${esc(prName)}</b> · <span aria-label="${pr.rating} out of 5 stars">${"★".repeat(pr.rating || 0)}${"☆".repeat(5 - (pr.rating || 0))}</span>${pr.date ? ` <span class="muted">· ${new Date(pr.date + "T12:00").toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"})}</span>` : ""}</p>${pr.body ? `<p>“${esc(pr.body)}”</p>` : ""}</div>` : "";
  return back + asBar + `<div class="card${COVERS[d.cover] ? " cov cov-" + d.cover : ""}">${d.banner ? memberBanner(d.banner, d.reps) : ""}<h1 style="font-size:26px">${nameFr(esc(d.name), d.frame, d.style)}${founderTag(d.name)}</h1>${d.tagline ? `<p class="tagln" style="margin-top:-4px">${esc(d.tagline)}</p>` : ""}
    <p><b>Level ${l.level}: ${l.title}</b> · ${(+d.earned || 0).toLocaleString("en-GB")} points earned${since ? ` · member since ${since}` : ""}</p>
    ${a || (d.badges || []).length ? `<p>${a ? `${a.icon} ${a.name}${repTxt(d.badge, d.reps, true)}` : ""}${extraBadges(d.badges, d.reps)}</p>` : ""}
    <p class="muted">${d.bars} bar${d.bars===1?"":"s"} visited${d.regular_at ? ` · a 👑 Regular at ${d.regular_at} bar${d.regular_at===1?"":"s"}` : ""} · ${un.length} achievement${un.length===1?"":"s"}</p>
    ${(d.collectibles || []).length ? `<p>${d.collectibles.map(c=>typeof c==="string" ? collName(c, "all") : collName(c.month, c.scope)).join(" · ")}</p>` : ""}
    ${m.fs ? `<p class="muted">🤝 ${m.fs.friends} friend${m.fs.friends===1?"":"s"}</p>` : ""}
    ${friendBtns(m, d)}
    ${!d.me && s.acct ? reportHtml("member", d.name, d.name) : ""}
    <p class="muted" style="margin-top:6px">${d.me && as==="me" ? "This is how others see your page. Your journey only shows to the people you choose on your account page." : "Friends need to accept each other. Friends appear on your Friends leaderboard, can send each other night plans, see plans shared with friends, and hear when the other unlocks an achievement. Members choose whether anyone can see their journey."}</p></div>
    ${pinned}${journeyCard(m, d)}${shown.length ? `<div class="card"><h3>Achievements</h3><ul class="ach-grid">${shown.map(c=>{ const x = ACH[c], tt = ACH_TIER[x.tier], rp = d.reps && d.reps[c];
      return `<li class="ach ach-on t-${x.tier}"><span class="ach-ic" aria-hidden="true">${x.icon}</span><span class="ach-tx"><b>${x.name}</b><span class="ach-d">${x.desc}</span><span class="ach-m">${tt.word}${rp ? ` · ${timesTxt(c, rp[0])}` : ""}</span></span></li>`; }).join("")}</ul></div>` : `<div class="card"><p class="muted">No achievements yet.</p></div>`}`;
}
function bizLbRows(){
  const lb = s.lb, d = lb.data, kind = lb.kind, m = lb.metric[kind], medal = r => r===1 ? "🥇" : r===2 ? "🥈" : r===3 ? "🥉" : "#" + r;
  if(!d) return `<p class="muted">Loading…</p>`;
  if(d.err) return `<p class="muted">The leaderboard couldn’t be loaded. Please try again.</p>`;
  const rows = (d.rows || []).filter(r=>kind==="venue" ? bars[r.id] : acts.some(a=>a.id===r.id));
  if(!rows.length) return `<p class="muted">Nothing to rank ${lb.period==="month" ? "this month" : "yet"} for ${esc(lbAreaName())}.${m==="rating" ? " A rating needs at least 3 reviews." : ""}</p>`;
  // Points: all time shows points earned, this month points gained; the level always sits next to the name
  const val = r => m==="rating" ? `★ ${(+r.n).toFixed(1)}` : m==="points" ? lbPts(lb.period, +r.n, bizLevelOf(+r.n, kind)) : `<b>${(+r.n).toLocaleString("en-GB")}</b>`;
  return `<ol class="lb">${rows.map(r=>{ const a = kind==="act" && acts.find(x=>x.id===r.id), mine = canManage(kind, r.id);
    return `<li class="${mine ? "lb-me" : ""}"><span class="lb-rk" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><span class="lb-nm"><b><button class="lnk" ${kind==="venue" ? `data-bar="${esc(r.id)}">${bizNm("venue", r.id, esc(bars[r.id].name))}` : `data-act="${esc(r.id)}">${bizNm("act", r.id, esc(a.name))}`}</button></b>${bizTag(kind, r.id, true)}${mine ? ` <span class="tag">yours</span>` : ""}<span class="ach-m">${[kind==="venue" ? esc(bars[r.id].dist || "") : "", (lv=>`Level ${lv.level}: ${lv.title}`)(bizLevelOf(m==="points" && lb.period==="all" ? +r.n : +((s.bflair || {})[kind + ":" + r.id] || {}).p || 0, kind))].filter(Boolean).join(" · ")}</span></span><span class="lb-pt">${val(r)}</span></li>`; }).join("")}</ol>
    ${d.total > rows.length ? `<p class="muted">Showing the top ${rows.length} of ${d.total}.</p>` : ""}`;
}
const lbPts = (period, n, lv) => period==="all"
  ? `<b>${n.toLocaleString("en-GB")}</b><span class="lb-sub">points earned</span>`
  : `<b>+${n.toLocaleString("en-GB")}</b><span class="lb-sub">points this month</span>`;
function memberLbRows(){
  const lb = s.lb, d = lb.data, medal = r => r===1 ? "🥇" : r===2 ? "🥈" : r===3 ? "🥉" : "#" + r;
  const hidden = s.acct && s.acct.onLb === false;
  const rows = !d ? `<p class="muted">Loading…</p>` : d.err ? `<p class="muted">The leaderboard couldn’t be loaded. Please try again.</p>` : d.friends && d.rows.length <= 1 ? `<p class="muted">You haven’t added any friends yet. Open someone’s trophy page and tap 👋 Add friend. Once they accept, they’ll show here, ranked by points this month.</p>` : !d.rows.length ? `<p class="muted">No one has earned points ${lb.period==="month" ? "this month" : ""} yet. Check in at a bar to be first!</p>` :
    `<ol class="lb">${d.rows.map(r=>{ const a = r.badge && ACH[r.badge], l = levelOf(r.earned);
      return `<li class="${r.me ? "lb-me" : ""}"><span class="lb-rk" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><span class="lb-nm"><b><button class="lnk" data-member="${esc(r.name)}" aria-label="See ${esc(r.name)}’s trophies">${nameFr(esc(r.name), r.frame, r.style)}</button></b>${founderTag(r.name)}${tagLn(r.name)}${r.me ? " <span class=\"tag\">you</span>" : ""}${r.banner && MEMBER_BANNERS[r.banner] ? " " + memberBanner(r.banner, r.reps, true) : ""}${extraBadges(r.badges, r.reps)}<span class="ach-m">${a ? a.icon + " " + a.name + repTxt(r.badge, r.reps, true) + " · " : ""}Level ${l.level}: ${l.title}</span></span><span class="lb-pt">${lbPts(lb.period, +r.points, l)}</span></li>`; }).join("")}</ol>`;
  const me = d && d.me && !d.rows.some(r=>r.me) ? `<p class="lb-mine">You’re <b>#${d.me.rank}</b>${lb.period==="all" ? ` with <b>${(+d.me.points).toLocaleString("en-GB")}</b> points earned (Level ${levelOf(d.me.points).level})` : ` with <b>${d.me.points}</b> points this month`}.</p>` : "";
  return {rows, me, hidden};
}
// Hall of Fame (090): earned, never bought. #1 on the island-wide points leaderboard in 3 separate months.
function hofView(){
  const h = s.hof, mo = d => new Date(String(d).slice(0, 10) + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"});
  const ago = d => { if(!d) return "No check-ins yet"; const days = Math.floor((Date.now() - new Date(d)) / 864e5);
    return "Last checked in " + (days <= 0 ? "today" : days===1 ? "yesterday" : days < 30 ? days + " days ago" : "on " + new Date(d).toLocaleDateString("en-GB", {day:"numeric", month:"long", year:"numeric"})); };
  const list = !h ? `<p class="muted">Loading…</p>` : h.err ? `<p class="muted">The Hall of Fame couldn’t be loaded. Please try again.</p>` : !h.length
    ? `<p class="muted">Nobody is in the Hall of Fame yet. It takes finishing <b>#1 on the island-wide points leaderboard in 3 separate months</b>, so the first names will take a while. Could it be you?</p>`
    : `<ol class="lb">${h.map(r=>`<li><span class="lb-rk" aria-hidden="true">🏛</span><span class="lb-nm"><b><button class="lnk" data-member="${esc(r.name)}" aria-label="See ${esc(r.name)}’s trophies">${nameFr(esc(r.name), r.frame, r.style)}</button></b>${founderTag(r.name)}${tagLn(r.name)}<span class="ach-m">${r.entries > 1 ? `Entry ${r.entry} of ${r.entries}: in the Hall of Fame ${r.entries} times` : "Hall of Fame entry"} · got in ${mo(r.entered)}</span><span class="ach-m">#1 in ${r.wins} months · ${r.toward_next ? `${r.toward_next} of 3 wins towards the next entry` : "0 of 3 wins towards the next entry"} · ${ago(r.last_checkin)}</span></span></li>`).join("")}</ol>`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🏛 Hall of Fame</h1>
    <div class="card"><p style="margin-top:0">The Hall of Fame can’t be bought with points. The only way in is to finish <b>#1 on the island-wide points leaderboard in 3 separate months</b>. Once you’re in, you stay in. Then the count starts again: every 3 more wins earns another entry, and every entry comes with its own badge. 2nd and 3rd place earn a badge too, but don’t count as wins.</p>
    <p class="muted" style="margin-bottom:0">Sorted by who went out most recently. It shows when each member last checked in, never where.</p></div>
    <div class="card">${list}</div>`;
}
function leadersView(){
  const lb = s.lb, d = lb.data, kind = lb.kind;
  const tab = (k, l) => `<button data-lbk="${k}" class="${kind===k?"on":""}" aria-pressed="${kind===k}">${l}</button>`;
  const per = `<div class="chips" role="group" aria-label="Period"><button data-lb="month" class="${lb.period==="month"?"on":""}" aria-pressed="${lb.period==="month"}">This month</button><button data-lb="all" class="${lb.period==="all"?"on":""}" aria-pressed="${lb.period==="all"}">All time</button></div>`;
  let body;
  if(kind==="member"){
    const {rows, me, hidden} = memberLbRows();
    body = `${per}${s.acct ? `<div class="chips mini" role="group" aria-label="Who"><button data-lb="everyone" class="${lb.who!=="friends"?"on":""}" aria-pressed="${lb.who!=="friends"}">Everyone</button><button data-lb="friendsTab" class="${lb.who==="friends"?"on":""}" aria-pressed="${lb.who==="friends"}">👥 Friends</button></div>` : ""}
    <p class="muted">Points earned from verified stays, reviews, fixed problem reports and achievements. Only display names are shown, never where anyone went.${d && d.total ? ` ${d.total} ${d.total===1?"person":"people"} on the board.` : ""} At the end of each month the top 10 earn leaderboard achievements.</p>
    <div class="card">${rows}${me}</div>
    ${s.acct ? `<div class="card"><p>${hidden ? "You’re hidden from the leaderboard. Your points still count." : `You appear as <b>${esc(s.acct.username || "")}</b>.`}</p><button data-lb="${hidden ? "show" : "hide"}">${hidden ? "Show me on the leaderboard" : "Hide me from the leaderboard"}</button></div>` : `<p class="muted">Sign in, choose a display name and check in at bars to join.</p>`}`;
  } else {
    const m = lb.metric[kind];
    body = `${per}<label class="fl" for="lb-metric">Ranked by</label><select id="lb-metric" data-lbm>${LB_METRICS[kind].map(x=>`<option value="${x[0]}" ${x[0]===m?"selected":""}>${lbMetricName(kind, x[0], lb.period)}</option>`).join("")}</select>
    <div class="card lb-area"><p>📍 Showing ${kind==="venue" ? "bars" : "acts that played at bars"} in <b>${esc(lbAreaName())}</b>${lb.period==="month" ? " this month" : ""}.</p>${distChips(true)}<p class="muted">The same area as the map. Pick a district, or tap Custom to draw an area.</p></div>
    <div class="card">${bizLbRows()}</div>
    <p class="muted">${kind==="venue" ? "Test profiles aren’t ranked. At the end of each month, the top bars in each district earn leaderboard achievements: District Champion and District Podium for points, plus the busiest and most followed bar in each district." : "Test profiles aren’t ranked. At the end of each month the top acts on the island earn leaderboard achievements: Act of the Month, Podium Act and Top Ten Act for points, plus Biggest Crowds for people going."}</p>`;
  }
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🏅 Leaderboards</h1>
    <p><button data-lb="hof">🏛 Hall of Fame</button></p>
    <div class="chips" role="group" aria-label="Leaderboard">${tab("member","People")}${tab("venue","Bars")}${tab("act","Acts")}</div>${body}`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-lb]"); if(!b) return;
  const v = b.dataset.lb;
  if(v==="open"){ openLeaders(); return; }
  if(v==="hof"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "hof"; s.hof = null; render(false);
    const {data, error} = await sb.rpc("hall_of_fame"); s.hof = error ? {err:true} : (data || []); if(s.view==="hof") render(true); return; }
  if(v==="month" || v==="all"){ s.lb.period = v; s.lb.data = null; render(true); loadLeaders(); return; }
  if(v==="friendsTab" || v==="everyone"){ s.lb.who = v==="friendsTab" ? "friends" : "all"; s.lb.data = null; render(true); loadLeaders(); return; }
  if(v==="friends"){ s.lb.kind = "member"; s.lb.who = "friends"; openLeaders(); return; }
  if(v==="area"){ s.lb.kind = "venue"; openLeaders(); return; }
  if((v==="hide" || v==="show") && s.acct){
    const on = v==="show", {error} = await sb.from("profiles").update({on_leaderboard:on}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "That couldn’t be saved. Please try again."); return; }
    s.acct.onLb = on; s.lb.data = null; render(true); loadLeaders();
  }
});
app.addEventListener("click", e=>{ const b = e.target.closest("[data-lbk]"); if(!b) return; s.lb.kind = b.dataset.lbk; s.lb.data = null; render(true); loadLeaders(); });
app.addEventListener("change", e=>{ const t = e.target; if(!t.dataset || !("lbm" in t.dataset)) return; s.lb.metric[s.lb.kind] = t.value; s.lb.data = null; render(true); loadLeaders(); });
// "My plans" on the account page
function plansCard(){
  const night = nightOf(), up = s.plans.filter(x=>x.date>=night).sort((a,b)=>a.date<b.date ? -1 : 1), old = s.plans.filter(x=>x.date<night);
  const row = x => `<button class="card" data-planopen="${x.id}"><b>${esc(x.name)}</b><br><span class="muted">${fmtLong(x.date)}${x.date===night ? " (tonight)" : ""} · ${x.stops.length ? x.stops.filter(z=>bars[z.bar]).map(z=>bars[z.bar].name).join(" → ") : "no stops yet"}${x.taxi && taxis[x.taxi] ? " → 🚕 " + taxis[x.taxi].name : ""}</span></button>`;
  return `<div class="card"><h3>My plans</h3>${up.length ? up.map(row).join("") : `<p class="muted">${s.plans.length ? "No plans coming up." : "No plans yet. Plan a night out: pick a date, add shows and bars, and choose a taxi home."}</p>`}
    <div class="chips"><button class="cta" data-planopen="new">＋ Plan a night</button></div>${old.length ? foldCard("acct:oldplans", `Past plans (${old.length})`, false, old.map(row).join("") + `<p class="muted">Open a past plan and pick a new date to reuse it.</p>`) : ""}<p class="muted">Only you can see your plans.</p></div>`;
}
// Opening the planner: from "My plans", from the Events list, or with a show already added
app.addEventListener("click", e=>{
  const o = e.target.closest("[data-planopen]"); if(o){
    const id = o.dataset.planopen;
    if(id==="new"){ const d = readDraft(); openPlanner(d && !d.id && d.date>=nightOf() ? d : newPlan(null)); return; }
    showMyPlan(id);
    return;
  }
  const n = e.target.closest("[data-plannight]"); if(n){ const d = readDraft(), date = n.dataset.plannight; openPlanner(d && !d.id && d.date===date ? d : newPlan(date)); return; }
  const a = e.target.closest("[data-planshow]"); if(a){
    const ev = events.find(x=>x.id===a.dataset.planshow); if(!ev) return;
    const d = readDraft(), p = d && !d.id && d.date===ev.date ? d : newPlan(ev.date);
    if(p.date!==ev.date){ p.date = ev.date; p.name = planDefaultName(ev.date); }
    openPlanner(p); if(!p.stops.some(x=>x.ev===ev.id)) addStop(ev.bar, ev.id); render(true);
  }
});
const planShowBtn = e => evPast(e) ? "" : `<button data-planshow="${e.id}">🗓 Add to a plan</button>`;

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
  return ({map:"map", bars:"bars", tonight:s.tn && s.tn.cal ? "calendar" : "shows", acts:"acts", cal:"calendar"})[p.tab] || "other";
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
async function loadInsights(kind, id){
  const key = kind + ":" + id; s.ins[key] = {state:"loading"};
  const {data, error} = await sb.rpc("my_insights", {p_kind:kind, p_target:id});
  s.ins[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()};
  render(true);
}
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
async function loadOwnerStats(kind, id, days){
  const key = kind + ":" + id + ":" + days; s.ost[key] = {state:"loading"};
  const {data, error} = await sb.rpc("owner_stats", {p_kind:kind, p_target:id, p_days:days});
  s.ost[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()};
  render(true);
}
// Who the audience is: group totals from members' private "About you" answers (migration 066)
s.aud = {}; s.audW = "visitors";
async function loadAudience(kind, id, days){
  const key = kind + ":" + id + ":" + days; s.aud[key] = {state:"loading"};
  const {data, error} = await sb.rpc("audience_stats", {p_kind:kind, p_target:id, p_days:days});
  s.aud[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()}; render(true);
}
function audienceHtml(kind, id, days){
  const key = kind + ":" + id + ":" + days, a = s.aud[key];
  if(!a || (a.state==="ready" && Date.now() - a.at > 120000)){ if(!a || a.state!=="loading") loadAudience(kind, id, days); }
  const groups = kind==="act" ? [["visitors","Verified stays on your show nights"],["going","Going to your shows"],["followers","Followers"]] : [["visitors","People with a verified stay"],["followers","Followers"]];
  const w = groups.some(g=>g[0]===s.audW) ? s.audW : "visitors";
  const chips = `<div class="chips" role="group" aria-label="Which people">${groups.map(([k,l])=>`<button data-audw="${k}" class="${w===k?"on":""}" aria-pressed="${w===k}">${l}</button>`).join("")}</div>`;
  const intro = `<p class="muted">From members’ private “About you” answers. You only ever see totals for groups of at least 5 people who answered, never who anyone is. ${w==="followers" ? "Everyone following you now." : `People from the last ${days} days.`}</p>`;
  let body;
  if(!a || a.state==="loading") body = `<p class="muted" role="status">Loading…</p>`;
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
function insightsHtml(kind, id){
  const days = s.stp || 7, okey = kind + ":" + id + ":" + days, o = s.ost[okey];
  if(!o || (o.state==="ready" && Date.now() - o.at > 120000)){ if(!o || o.state!=="loading") loadOwnerStats(kind, id, days); }
  const chips = `<div class="chips" role="group" aria-label="Period">${[7,30,90].map(n=>`<button data-stp="${n}" aria-pressed="${n===days}" class="${n===days ? "on" : ""}">Last ${n} days</button>`).join("")}</div>`;
  const head = `<p class="muted">Only you can see these numbers. They never say who looked, followed, tapped or is going.</p>${chips}`;
  if(!o || o.state==="loading") return head + `<p class="muted" role="status">Loading your stats…</p>`;
  if(o.state==="error") return head + `<p class="muted">Your stats couldn’t be loaded.</p><button data-ins="reload">Try again</button>`;
  const d = o.d, x = s.ins[kind + ":" + id], snap = x && x.state==="ready" ? x.d : null;
  if(!x || (x.state==="ready" && Date.now() - x.at > 120000)){ if(!x || x.state!=="loading") loadInsights(kind, id); }
  const tile = (big, label, sub) => `<div class="itile"><b>${big}</b><span>${label}</span>${sub ? `<span class="muted">${sub}</span>` : ""}</div>`;
  const what = kind==="venue" ? "bars" : kind==="act" ? "acts" : "taxis";
  const rank = d.rank && d.views ? `<p class="card" style="flex-direction:row;gap:10px;align-items:center;margin:10px 0"><span aria-hidden="true" style="font-size:24px">🏆</span><span><b>#${d.rank} of ${d.rank_of} ${what}${kind==="venue" ? " in " + esc(d.rank_area) : ""}</b> for profile views in the last ${days} days.${d.rank===1 ? " Nobody had more." : ""}</span></p>` : "";
  // Every number and chart has a key, so owners can star it and see it under "Your favourite stats" at the top
  const T = [], S = [];
  const addT = (key, big, label, sub) => T.push([key, tile(big, label, sub)]);
  const sec = (key, title, body, empty) => S.push([key, title, body || `<p class="muted">${empty}</p>`]);
  addT("views", d.views, "profile views", perTrend(d.views, d.views_prev, days));
  addT("taps", d.taps, d.taps===1 ? "tap on your buttons" : "taps on your buttons", perTrend(d.taps, d.taps_prev, days));
  if(kind==="venue" && d.checkins!=null){ addT("checkins", d.checkins, d.checkins===1 ? "check-in" : "check-ins", `People who checked in to say they were here. ${perTrend(d.checkins, d.checkins_prev, days)}`);
    addT("stays", d.stays, d.stays===1 ? "verified stay" : "verified stays", `Checked in, then confirmed they stayed at least 30 minutes.${d.checkins ? ` That’s ${Math.round(100 * Math.min(d.stays, d.checkins) / d.checkins)}% of check-ins.` : ""} ${perTrend(d.stays, d.stays_prev, days)}`); }
  if(kind==="act" && d.stays!=null) addT("stays", d.stays, d.stays===1 ? "verified stay on your show nights" : "verified stays on your show nights", `People who checked in at the bar and confirmed they stayed. ${perTrend(d.stays, d.stays_prev, days)}`);
  if(kind==="venue" && d.deal_used!=null) addT("deal_used", d.deal_used, d.deal_used===1 ? "deal redeemed" : "deals redeemed", `One-time codes your staff checked. ${nTxt(d.deal_codes || 0, "code", "codes")} given out in this period. ${perTrend(d.deal_used, d.deal_used_prev, days)}`);
  if(kind!=="taxi"){ addT("followers", "+" + d.followers_new, d.followers_new===1 ? "new follower" : "new followers", `${nTxt(d.followers, "follower", "followers")} in total. ${perTrend(d.followers_new, d.followers_prev, days)}`);
    addT("going", d.going, (d.going===1 ? "person" : "people") + " said they’re going to your shows", perTrend(d.going, d.going_prev, days));
    addT("favourites", "+" + d.favourites_new, "saved you as a favourite", `${d.favourites} in total`);
    addT("calendars", d.calendars, d.calendars===1 ? "show added to someone’s calendar" : "shows added to people’s calendars", ""); }
  if(snap && kind==="venue") addT("plans", snap.plans, snap.plans===1 ? "upcoming night plan includes you" : "upcoming night plans include you", "");
  if(snap && kind==="taxi"){ addT("plans", snap.plans, snap.plans===1 ? "upcoming night plan gets home with you" : "upcoming night plans get home with you", ""); addT("recommended", snap.recommended, snap.recommended===1 ? "bar recommends you" : "bars recommend you", ""); }
  const src = hbars(Object.entries(d.sources || {}).map(([k,n])=>({label:SRC_LBL[k] || SRC_LBL.other, n})), "Where visitors found you");
  const taps = hbars(Object.entries(d.actions || {}).map(([k,n])=>({label:TAP_LBL[k] || k, n})), "What visitors tapped");
  const early = new Date(Date.now() - (days-1)*864e5).toISOString().slice(0,10) < STATS_FROM ? `<p class="muted">Counted from ${fmt(STATS_FROM)}, when these numbers started.</p>` : "";
  // "When…" sections: day of week and time of day, for views, check-ins and verified stays
  const whenSec = (key, title, wd, hrs, noun, tip, empty) => {
    const dayRows = DOW.map((l,i)=>({label:l, n:+((wd || {})[i+1] || 0)}));
    const hourRows = HOUR_BANDS.map(([l,hs])=>({label:l, n:hs.reduce((a,h)=>a + +((hrs || {})[String(h).padStart(2,"0")] || 0), 0)}));
    const busyDay = dayRows.reduce((a,b)=>b.n>a.n ? b : a), busyHour = hourRows.reduce((a,b)=>b.n>a.n ? b : a);
    sec(key, title, busyDay.n ? `<p>Most ${noun} come on <b>${busyDay.label}</b>${busyHour.n ? `, mostly in the <b>${busyHour.label.toLowerCase()}</b>` : ""}.${tip ? " " + tip : ""}</p>` + hbars(dayRows, `${title}: by day of the week`, {keepOrder:true, keepZero:true}) + (busyHour.n ? hbars(hourRows, `${title}: by time of day`, {keepOrder:true, keepZero:true}) : "") : "", empty);
  };
  sec("views_chart", `Profile views, last ${days} days`, d.views ? viewsChart(d.daily || [], `last ${days} days`) : "", "No views yet in this period. Sharing your profile or your QR code is the quickest way to get some.");
  if(kind!=="taxi") S.push(["audience", null, audienceHtml(kind, id, days)]);
  sec("sources", "Where visitors found you", src ? src + early : "", "Nothing to show yet.");
  sec("tapped", "What visitors tapped", taps, kind==="venue" ? "Nobody has tapped Directions, Call, Book or your links yet in this period." : "Nobody has tapped your links or Share yet in this period.");
  whenSec("when_views", "When people look at you", d.weekdays, d.hours, "views", "Posting a show or a deal just before then gets it seen by the most people.", "Not enough views yet to tell.");
  if(kind==="venue" && d.ci_hours){ whenSec("when_checkins", "When people check in", d.ci_weekdays, d.ci_hours, "check-ins", "", "No check-ins in this period yet.");
    whenSec("when_stays", "When people confirm they stayed", d.st_weekdays, d.st_hours, "verified stays", "That’s 30 minutes or more after they checked in.", "No verified stays in this period yet."); }
  if(kind==="act" && d.st_hours) whenSec("when_stays", "When people confirm they stayed at your shows", d.st_weekdays, d.st_hours, "verified stays", "", "No verified stays on your show nights in this period yet.");
  if(kind==="venue" && d.deal_list) sec("deals", "Your deals", d.deal_list.length ? `<p class="muted">Codes given out and used in this period. Each person gets one code per deal, and each code works once.</p>` + d.deal_list.map(x=>`<div class="row"><span>${x.regulars ? "👑 " : "🍹 "}${esc(x.title)}</span><span class="muted" style="flex:none">${x.used} used of ${nTxt(x.given, "code", "codes")}</span></div>`).join("") : "", "No deal codes given out in this period. Post a deal and people can get a one-time code to show your staff.");
  if(kind!=="taxi"){ S.unshift(["report_card", "📋 Monthly report card", `<div id="rcard">${reportCardHtml(kind, id)}</div>`]); staySection(kind, id, days, sec); plusSections(kind, id, days, sec); }
  if(kind!=="taxi") sec("cancels", "📅 Cancelled shows", relBody(kind, id), "");
  if(kind!=="taxi") sec("past_shows", "Your recent shows", d.past_shows && d.past_shows.length ? d.past_shows.map(e=>`<div class="row"><span><b>${fmt(e.date)}</b> · ${esc(e.title)}</span><span class="muted" style="flex:none">${nTxt(e.going, "person", "people")} going</span></div>`).join("") : "", `No shows in the last ${days} days.`);
  if(kind!=="taxi" && snap) sec("next_shows", "Your next shows", snap.shows && snap.shows.length ? `<p class="muted">The next 30 days. “Going” people get a reminder an hour before.</p>` + snap.shows.map(e=>`<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>${fmt(e.date)}</b> · ${esc(e.title)}</span><span class="muted">${nTxt(e.going, "person", "people")} going · in ${nTxt(e.calendars, "calendar", "calendars")} · in ${nTxt(e.plans, "plan", "plans")}</span></div>`).join("") : "", "No shows in the next 30 days. Add one and people can mark themselves as going.");
  const favs = favStats(), isFav = k => favs.includes(k);
  const star = (k, what) => `<button class="favstar" data-favstat="${k}" aria-pressed="${isFav(k)}" aria-label="${isFav(k) ? "Remove" : "Add"} ${esc(what)} ${isFav(k) ? "from" : "to"} your favourite stats" title="${isFav(k) ? "Remove from" : "Add to"} favourites"><span aria-hidden="true">${isFav(k) ? "★" : "☆"}</span></button>`;
  const tileOut = ([k, h]) => `<div class="itile-w">${h}${star(k, h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60))}</div>`;
  const secOut = ([k, title, body]) => title ? `<div class="stsec"><h3 style="margin-top:16px;display:flex;align-items:center;gap:6px"><span style="flex:1">${title}</span>${star(k, title)}</h3>${body}</div>` : `<div class="stsec">${body.replace(/<h3 style="margin-top:16px">([^<]*)<\/h3>/, (m, tt)=>`<h3 style="margin-top:16px;display:flex;align-items:center;gap:6px"><span style="flex:1">${tt}</span>${star(k, tt)}</h3>`)}</div>`;
  const favT = T.filter(x=>isFav(x[0])), favS = S.filter(x=>isFav(x[0]));
  const favHtml = `<div class="card favstats"><h3>★ Your favourite stats</h3>${favT.length || favS.length ? (favT.length ? `<div class="itiles">${favT.map(tileOut).join("")}</div>` : "") + favS.map(secOut).join("") : `<p class="muted">Tap the ☆ on any number or chart below to keep it here at the top.</p>`}</div>`;
  return head + favHtml + rank + `<div class="itiles">${T.filter(x=>!isFav(x[0])).map(tileOut).join("")}</div>
    ${S.filter(x=>!isFav(x[0])).map(secOut).join("")}
    <p class="muted" style="margin-top:12px">Each visitor counts once per visit to the app, and each button once per visit. Your own visits aren’t counted.</p>`;
}
// Favourite stats: kept on the owner's account (084), so they follow them to any phone
s.favSt = null;
function favStats(){
  if(s.favSt===null && sb && s.acct){ s.favSt = []; sb.rpc("my_fav_stats").then(({data, error})=>{ if(!error && Array.isArray(data)){ s.favSt = data; render(true); } }); }
  return s.favSt || [];
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-favstat]"); if(!b || !s.acct) return;
  const k = b.dataset.favstat, cur = favStats(), next = cur.includes(k) ? cur.filter(x=>x!==k) : cur.concat(k);
  s.favSt = next; render(true);
  const {data, error} = await sb.rpc("set_fav_stats", {p_keys:next});
  if(error){ s.favSt = cur; toolNote("Not saved", "Your favourite stats couldn’t be saved. Please try again."); render(true); } else if(Array.isArray(data)){ s.favSt = data; }
});
app.addEventListener("click", e=>{ const p = e.target.closest("[data-stp]"); if(p){ s.stp = +p.dataset.stp; render(true); return; } if(e.target.closest("[data-ins]")){ const kind = s.view==="bar" ? "venue" : s.view==="taxi" ? "taxi" : "act"; delete s.ins[kind + ":" + s.id]; delete s.ost[kind + ":" + s.id + ":" + (s.stp || 7)]; render(true); } });

/* ===== More owner stats (093): which shows work, customer flow, loyalty, deals, reviews, district, plans; acts: pull, best bars, fans ===== */
s.oip = {}; s.rc = {};
async function loadOip(kind, id, days){
  const key = kind + ":" + id + ":" + days; s.oip[key] = {state:"loading"};
  const {data, error} = await sb.rpc("owner_insights_plus", {p_kind:kind, p_id:id, p_days:days});
  s.oip[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()};
  render(true);
}
const vName = id => bars[id] ? esc(plain(bars[id].name)) : "Another bar";
const avgTxt = v => v==null ? "–" : fmtV(v);
function plusSections(kind, id, days, sec){
  const key = kind + ":" + id + ":" + days, o = s.oip[key];
  if(!o || (o.state==="ready" && Date.now() - o.at > 120000)){ if(!o || o.state!=="loading") loadOip(kind, id, days); }
  if(!o || o.state!=="ready"){ sec("more_loading", "More stats", o && o.state==="error" ? `<p class="muted">These stats couldn’t be loaded.</p>` : `<p class="muted" role="status">Loading…</p>`, ""); return; }
  const d = o.d, row = (l, r) => `<div class="row"><span>${l}</span><span class="muted" style="flex:none;text-align:right">${r}</span></div>`;
  const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
  // Views turning into actions
  const f = d.funnel || {};
  sec("funnel", "From looking to going", f.views ? `<p class="muted">What happened after people looked at your page in the last ${days} days.</p>` +
    hbars([{label:"Looked at your page", n:+f.views}, {label:"Followed you", n:+f.follows}, {label:"Said they’re going to a show", n:+f.going}, {label:kind==="venue" ? "Verified a stay" : "Verified a stay at your shows", n:+f.stays}], "From looking to going", {keepOrder:true, keepZero:true}) +
    `<p>${pct(f.follows, f.views)} of views led to a follow, and ${pct(f.going, f.views)} to someone saying they’re going.</p>` : "", `No page views in the last ${days} days yet.`);
  // Bookings
  const b = d.bookings || {}, bt = (+b.sent || 0) + (+b.received || 0);
  sec("bookings", "Booking requests", bt ? row("Sent by you", b.sent) + row(kind==="venue" ? "Sent to you by acts" : "Sent to you by bars", b.received) + row("Confirmed", b.confirmed) + row("Declined", b.declined) + row("Still waiting", b.pending) + row("Cancelled", b.cancelled) +
    row("How long you take to answer", b.my_hours==null ? "Not enough answers yet" : fmtV(b.my_hours) + " hours on average") + row(kind==="venue" ? "How long acts take to answer you" : "How long bars take to answer you", b.their_hours==null ? "Not enough answers yet" : fmtV(b.their_hours) + " hours on average") +
    `<p class="muted">Answer times are counted from 11 December 2026, when we started recording them.</p>` : "", `No booking requests in the last ${days} days.`);
  if(kind==="venue"){
    const se = d.shows_effect || {};
    sec("shows_effect", "Which nights bring people in", (se.act_nights || se.event_nights) ? `<p class="muted">Average verified stays per night in the last ${days} days.</p>` +
      row(`🎤 Nights with an act (${se.act_nights})`, avgTxt(se.act_avg) + " a night") + row(`🎱 Nights with an event but no act (${se.event_nights})`, avgTxt(se.event_avg) + " a night") + row(`Nights with nothing on (${se.plain_nights})`, avgTxt(se.plain_avg) + " a night") +
      ((d.top_acts || []).length ? `<h4>Your acts, last 12 months</h4>` + d.top_acts.map(a=>row(`${esc(a.name)} · ${nTxt(a.shows, "show", "shows")}`, `${avgTxt(a.stays)} stays · ${avgTxt(a.going)} going, on average`)).join("") : "") +
      ((d.top_kinds || []).length ? `<h4>By kind of act</h4>` + d.top_kinds.map(k=>row(`${esc(TAG_A[k.tag] || k.tag)} · ${nTxt(k.nights, "night", "nights")}`, avgTxt(k.stays) + " stays a night")).join("") : "") : "", `No shows or events in the last ${days} days.`);
    const fl = d.flow || {};
    sec("flow", "Where your customers go before and after", fl.people ? `<p class="muted">From verified stays in the last 12 months. A bar only shows when 3 or more of your customers went there the same night, so nobody can be picked out.</p>` +
      `<p>${nTxt(fl.with_other, "person", "people")} of ${fl.people} also verified a stay at another bar the same night.</p>` +
      ((fl.before || []).length ? `<h4>Before coming to you</h4>` + fl.before.map(x=>row(vName(x.id), nTxt(x.n, "person", "people"))).join("") : "") +
      ((fl.after || []).length ? `<h4>After leaving you</h4>` + fl.after.map(x=>row(vName(x.id), nTxt(x.n, "person", "people"))).join("") : "") +
      (!(fl.before || []).length && !(fl.after || []).length ? `<p class="muted">No other bar has 3 or more of your customers yet.</p>` : "") : "", "No verified stays in the last 12 months yet.");
    const ly = d.loyalty || {};
    sec("loyalty", "New and returning customers", ly.people || ly.cohort ? (ly.people ? `<p>In the last ${days} days, <b>${ly.new}</b> ${ly.new===1 ? "was a first visit" : "were first visits"} and <b>${ly.returning}</b> ${ly.returning===1 ? "was someone coming back" : "were people coming back"}.</p>` + hbars([{label:"First time", n:+ly.new}, {label:"Coming back", n:+ly.returning}], "New and returning", {keepOrder:true, keepZero:true}) : "") +
      (ly.cohort ? `<p>Of the ${nTxt(ly.cohort, "person", "people")} whose first visit was 1–4 months ago, <b>${ly.came_back}</b> (${pct(ly.came_back, ly.cohort)}) came back within 30 days.</p>` : "") : "", `No verified stays in the last ${days} days yet.`);
    const de = d.deal_effect || [];
    sec("deal_effect", "Did your deals work?", de.length ? `<p class="muted">Verified stays per day during each deal’s hours, against the same days and hours in the 4 weeks before it started. Other things change too, like the weather, so treat it as a guide.</p>` +
      de.map(x=>{ const up = x.before ? Math.round(100 * (x.during - x.before) / x.before) : null;
        return row(`🍹 ${esc(x.title)} · ${nTxt(x.days, "day", "days")} · ${nTxt(x.used, "code used", "codes used")}`, `${fmtV(x.during)} a day vs ${fmtV(x.before)} before${up==null ? "" : up>0 ? ` · <b>up ${up}%</b>` : up<0 ? ` · down ${-up}%` : " · no change"}`); }).join("") : "", `No deals ran in the last ${days} days.`);
    const rt = d.review_talk || {}, asp = Object.entries(rt.aspects || {}), ASP = {atmosphere:"Atmosphere", music:"Music", drinks:"Drinks", service:"Service", price:"Price", clean:"Cleanliness"};
    sec("review_talk", "What your reviews say", rt.count ? `<p class="muted">From ${nTxt(rt.count, "review", "reviews")} in the last 12 months.</p>` +
      (asp.length ? `<h4>Scores out of 5</h4>` + asp.sort((a,b)=>b[1]-a[1]).map(([k,v])=>row(ASP[k] || esc(k), fmtV(v))).join("") : "") +
      (Object.keys(rt.by_day || {}).length ? `<h4>Rating by night of the visit</h4>` + [1,2,3,4,5,6,0].filter(i=>rt.by_day[i]).map(i=>row(DOW[(i+6)%7], `${fmtV(rt.by_day[i].avg)} ★ from ${nTxt(rt.by_day[i].n, "review", "reviews")}`)).join("") : "") +
      ((rt.words || []).length ? `<h4>Words people use most</h4><p>${rt.words.map(w=>`<span style="display:inline-block;margin:2px;padding:2px 8px;border:1px solid var(--line, #444);border-radius:999px">${esc(w.w)} <span class="muted">×${w.n}</span></span>`).join(" ")}</p>` : "") : "", "No reviews in the last 12 months yet.");
    const di = d.district || {};
    sec("district", `You and other bars in ${esc(di.name || "your district")}`, di.bars ? `<p class="muted">Compared with the average of ${di.bars} bars in ${esc(di.name)}. Other bars are never named.</p>` +
      row(`Verified stays, last ${days} days`, `You: <b>${di.my_stays}</b> · average: ${avgTxt(di.stays_avg)}`) +
      row("Rating, last 12 months", `You: <b>${di.my_rating==null ? "no reviews" : fmtV(di.my_rating)}</b> · average: ${di.rating_avg==null ? "–" : fmtV(di.rating_avg)}`) +
      row(`People going per show, last ${days} days`, `You: <b>${avgTxt(di.my_going)}</b> · average: ${avgTxt(di.going_avg)}`) : "", "Not enough bars in your district to compare yet.");
    const pl = d.plans || {};
    sec("plan_pos", "Where you sit in people’s night plans", pl.plans ? `<p>${nTxt(pl.plans, "night plan", "night plans")} made in the last ${days} days include you.</p>` +
      hbars([{label:"First stop", n:+pl.first}, {label:"In the middle", n:+pl.middle}, {label:"Last stop", n:+pl.last}, {label:"The only stop", n:+pl.only}], "Where you sit in night plans", {keepOrder:true, keepZero:true}) : "", `No night plans made in the last ${days} days include you yet.`);
  } else {
    const p = d.pull || {};
    sec("pull", "How many people you bring in", p.shows ? `<p>At your ${nTxt(p.shows, "show", "shows")} in the last ${days} days, an average of <b>${avgTxt(p.stays)}</b> ${+p.stays===1 ? "person" : "people"} verified a stay and <b>${avgTxt(p.going)}</b> said they were going.</p>` +
      `<p>On other nights at the same bars, the average was <b>${avgTxt(p.base)}</b> verified stays.${p.base!=null && p.stays!=null && +p.stays > +p.base ? " That’s the difference you make." : ""}</p>` : "", `No shows in the last ${days} days.`);
    sec("best_bars", "Your best bars", (d.best_bars || []).length ? `<p class="muted">Last 12 months, averages per show.</p>` + d.best_bars.map(x=>row(`${vName(x.id)} · ${nTxt(x.shows, "show", "shows")}`, `${avgTxt(x.stays)} stays · ${avgTxt(x.going)} going${x.rating!=null ? ` · ${fmtV(x.rating)} ★` : ""}`)).join("") : "", "No shows in the last 12 months yet.");
    const fa = d.fans || {};
    sec("fans", "Fans who follow you around", fa.people ? `<p class="muted">People who verified a stay at your shows in the last 12 months. Never named.</p>` +
      row("Came to at least one show", fa.people) + row("Came to 2 or more", fa.repeat) + row("Followed you to 2 or more bars", fa.multi_bar) + row("Superfans: 5 or more shows", fa.super) : "", "No verified stays at your shows in the last 12 months yet.");
  }
}
/* ===== How long people stay (094): automatic stays only ===== */
s.stay = {};
async function loadStay(kind, id, days){
  const key = kind + ":" + id + ":" + days; s.stay[key] = {state:"loading"};
  const {data, error} = await sb.rpc("stay_stats", {p_kind:kind, p_id:id, p_days:days});
  s.stay[key] = error ? {state:"error"} : {state:"ready", d:data, at:Date.now()};
  render(true);
}
function staySection(kind, id, days, sec){
  const key = kind + ":" + id + ":" + days, o = s.stay[key];
  if(!o || (o.state==="ready" && Date.now() - o.at > 120000)){ if(!o || o.state!=="loading") loadStay(kind, id, days); }
  if(!o || o.state!=="ready"){ sec("stay_len", "⏱ How long people stay", o && o.state==="error" ? `<p class="muted">This couldn’t be loaded.</p>` : `<p class="muted" role="status">Loading…</p>`, ""); return; }
  const d = o.d, row = (l, r) => `<div class="row"><span>${l}</span><span class="muted" style="flex:none;text-align:right">${r}</span></div>`;
  const note = `<p class="muted">From people who let the Cyprus Nights phone app check their stay automatically: ${d.auto} of your ${nTxt(d.stays, "verified stay", "verified stays")} in the last ${days} days${d.stays ? ` (${Math.round(100 * d.auto / d.stays)}%)` : ""}. Stays confirmed by hand only tell us people stayed at least 30 minutes, so they aren’t counted here.</p>`;
  const b = d.bands || {}, DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  sec("stay_len", "⏱ How long people stay", d.auto ? note + `<p>On average people stay <b>${durTxt(d.avg)}</b>${d.median!=null ? `, and half stay longer than ${durTxt(d.median)}` : ""}.</p>` +
    hbars([{label:"Under 1 hour", n:+b.under1}, {label:"1 to 2 hours", n:+b.h1_2}, {label:"2 to 3 hours", n:+b.h2_3}, {label:"3 hours or more", n:+b.h3plus}], "How long people stay", {keepOrder:true, keepZero:true}) +
    (Object.keys(d.by_day || {}).length ? `<h4>By night of the week</h4>` + [1,2,3,4,5,6,0].filter(i=>d.by_day[i]).map(i=>row(DAYS[i], `${durTxt(d.by_day[i].avg)} on average · ${nTxt(d.by_day[i].n, "stay", "stays")}`)).join("") : "") +
    (kind==="venue" && (d.show_n || d.plain_n) ? `<h4>Show nights and other nights</h4>` + row(`🎤 Nights with an act (${nTxt(d.show_n, "stay", "stays")})`, d.show_avg!=null ? durTxt(d.show_avg) : "–") + row(`Other nights (${nTxt(d.plain_n, "stay", "stays")})`, d.plain_avg!=null ? durTxt(d.plain_avg) : "–") : "") +
    (kind==="act" && (d.by_bar || []).length ? `<h4>At each bar on your show nights</h4>` + d.by_bar.map(x=>row(`${vName(x.id)} · ${nTxt(x.n, "stay", "stays")}`, durTxt(x.avg))).join("") : "")
    : "", `No automatic stays in the last ${days} days yet. This fills up as people use the Cyprus Nights phone app and let it check their stay automatically.`);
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
  sea_view:"🌊 Sea view", outdoor:"🌿 Outdoor seating", happy_hour:"🍹 Happy hour", cocktails:"🍸 Cocktails", craft_beer:"🍺 Craft beer", food:"🍽 Serves food", pool_darts:"🎱 Pool or darts", lgbtq:"🏳️‍🌈 LGBTQ+ friendly", wheelchair:"♿ Wheelchair access"};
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
const APP_DL = "/app/cyprus-nights.apk";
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
  const dl = `<a class="cta" href="${APP_DL}" download="cyprus-nights.apk" style="display:inline-block;text-decoration:none;margin-top:8px">⬇️ Download for Android (version ${esc(ver)}${esc(size)})</a>`;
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
  s.stack = []; s.view = null; s.id = null; s.manage = null; s.pinning = null; s.tab = "map"; render(false); });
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
/* ===== First-time welcome: three short screens, ending at the starter quest ===== */
s.welcome = !localStorage.getItem("cn-welcomed") && !location.search ? {step:0, dists:[]} : null;
function welcomeHtml(){
  const w = s.welcome; if(!w) return "";
  const dots = `<p class="muted" style="margin:0" aria-hidden="true">${[0,1,2].map(i=>i===w.step ? "●" : "○").join(" ")}</p><p class="sr-only">Step ${w.step + 1} of 3</p>`;
  const body = w.step===0 ? `<h3 id="wel-h" tabindex="-1">Welcome to Cyprus Nights 🌙</h3><p>Bars, live music and what’s on tonight, all over Cyprus.</p>
      <ul class="wel-l"><li><span aria-hidden="true">🗺️</span> <b>Map</b>: see which bars are open and how they’re rated.</li><li><span aria-hidden="true">📋</span> <b>List</b>: bars, events and acts, with ratings only from people who were really there.</li><li><span aria-hidden="true">🏠</span> <b>Get home</b>: taxis open right now, whenever you need one.</li></ul>`
    : w.step===1 ? `<h3 id="wel-h" tabindex="-1">How check-ins work</h3>
      <ol class="wel-l"><li>At a bar, tap <b>Check in</b>.</li><li>30 minutes later, tap <b>Confirm</b>. That makes it a verified stay.${IN_APP ? " Or let the app check for you automatically." : ""}</li><li>Verified stays earn points, stamps and achievements, and let you review the bar within 7 days.</li></ol>
      <p class="muted">Your location is only used to check you’re at the bar. It’s never stored. Only people with a verified stay can leave a review, so ratings stay honest.</p>`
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
function adminOverviewHtml(){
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
      <div class="ov-grid">${tile("New accounts", w.signups)}${tile("Active people", w.active, "made a verified stay or earned points")}${tile("Check-ins", w.checkins)}${tile("Verified stays", w.visits, "checked in, then confirmed they stayed")}
      ${tile("Reviews", w.reviews)}${tile("Follows", w.follows)}${tile("“Going” taps", w.going)}${tile("Profile views", w.views)}</div>
      <p class="muted" style="margin-top:8px">${num(o.accounts)} accounts in total · ${num(o.push)} with phone notifications on.</p></div>
    <div class="card"><h3>Busiest bars this week</h3>${top.length ? `<div style="overflow-x:auto"><table class="ov-tb"><caption class="sr-only">The 5 busiest bars in the last 7 days</caption>
      <thead><tr><th scope="col">Bar</th><th scope="col">Verified stays</th><th scope="col">Check-ins</th><th scope="col">Reviews</th><th scope="col">Views</th></tr></thead>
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
  sb.rpc("admin_cancel_checks").then(cc=>{ s.adm.cchk = cc && !cc.error ? cc.data || [] : []; if(s.tab==="admin" && s.adm.sched) render(true); }); // separate, so the rest never waits for it
  const {data, error} = await sb.rpc("admin_schedule_review");
  s.adm.sched = error ? null : data; s.adm.schedErr = !!error; if(s.tab==="admin") render(true);
}
const schedDay = x => new Date(x + "T12:00:00").toLocaleDateString("en-GB",{weekday:"short", day:"numeric", month:"short"});
function adminSchedHtml(){
  const a = s.adm, d = a.sched;
  const intro = `<p class="muted">Every Monday morning (or when you tap Run the check now) the app reads the published schedules of five bars (The Meeting Bar, Du Soleil, Bor Dello, Moondog’s and Aura). New events go into the app straight away, and their pages say the details came from the bar’s own website. The bar’s owner and any linked act’s owner are told what was added. Performer names it recognises are linked to their act profiles. Names it isn’t sure about wait here for you. If a show it added disappears from the website, the bar’s owner is asked whether to cancel it, or you are, while the bar is unclaimed.</p>`;
  if(a.schedErr) return intro + `<p class="muted">This couldn’t be loaded. Please try again.</p>`;
  if(!d) return intro + `<p class="muted" role="status">Loading…</p>`;
  const L = d.last, R = L && L.report && L.report.bars;
  const when = x => new Date(x).toLocaleString("en-GB",{weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"});
  const running = a.schedRun || (L && !L.finished && Date.now() - new Date(L.started) < 180000);
  const last = `<div class="card"><h3>Last check</h3>${!L ? `<p class="muted">The check hasn’t run yet.</p>` : running ? `<p role="status">Checking the websites now. This takes about a minute…</p>`
      : `<p>${when(L.finished || L.started)}${L.manual ? " (run by an admin)" : " (weekly)"}: ${L.report ? `${L.report.new} new event${L.report.new===1?"":"s"} added.` : "it didn’t report back."}</p>`
        + (R ? `<ul>${Object.entries(R).map(([k,v])=>`<li>${esc(k)}: ${v.error ? `<b>couldn’t be read</b> (${esc(v.error)})` : `${v.read} listed, ${v.new} new`}</li>`).join("")}</ul>` : "")}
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
  return intro + last + (FB_TOOLS ? fbHtml : "") + `<h3>Cancelled shows to check</h3><p class="muted">If our check added a show that was never real, mark it as our mistake and the cancellation won’t count towards anyone’s schedule reliability.</p>` + cchk + `<h3 style="margin-top:16px">Performer names to confirm</h3>` + actCards + `<h3 style="margin-top:16px">Gone from a website</h3>` + gone + `<h3 style="margin-top:16px">Added in the last two weeks</h3>` + added;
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
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-actq]"); if(!b || !isAdm()) return;
  const q = b.dataset.q; let action = b.dataset.actq, act = b.dataset.act || null;
  if(action==="pick"){ const sel = app.querySelector(`[data-actsel="${q}"]`); act = sel && sel.value; if(!act){ toolNote("Choose an act first", "Pick the act from the list, then tap Link."); return; } action = "link"; }
  if(action==="new" && !confirm("Create a new act profile with this name? It appears under Acts straight away, and its shows are linked to it.")) return;
  b.disabled = true;
  const {error} = await sb.rpc("admin_act_decide", {p_id:q, p_action:action, p_act:act});
  if(error) toolNote("That didn’t work", toolErr(error));
  else toolNote(action==="notact" ? "Noted" : "Linked", action==="notact" ? "It won’t be asked about again." : action==="new" ? "The new act profile is listed under Acts, and its shows are linked. Next time this name appears it’s linked automatically." : "Its shows are linked. Next time this name appears it’s linked automatically.");
  if(!error && action!=="notact"){ if(action==="new"){ const {data:ar} = await sb.from("acts").select(ACT_COLS).order("name"); if(ar){ acts.length = 0; ar.forEach(x=>acts.push(actEntry(x))); } } await reloadEvents(); }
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
const SAFE_WHY = {fast_points:"Gaining points unusually fast", many_visits:"Lots of verified stays", new_accounts:"Check-ins mostly from brand-new accounts"};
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
  const intro = `<p class="muted">Every night the app checks for members, bars and acts gaining points unusually fast: more than 300 points or 8 verified stays in 24 hours for a member; for a bar or act, more than 60 points from customers in 24 hours and over 5 times its usual daily amount, or most check-ins coming from accounts less than a week old. <b>Dismiss</b> clears the flag. <b>Freeze</b> lets the account carry on as normal, but nothing it does counts on the records until you unfreeze it or ban it.</p>`;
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
  const ha = a.hoursAlerts && a.hoursAlerts.length ? `<div class="card" style="border-color:var(--accent)"><h3>🕐 Still there after closing (${a.hoursAlerts.length})</h3><p class="muted">Someone with automatic checking was still at these bars after the closing time we list. The hours may be wrong (or it was a late lock-in). Open the bar to check or edit its hours.</p>${a.hoursAlerts.map(h=>`<div class="row" style="flex-direction:column;align-items:flex-start;gap:6px"><span><b>${esc(h.name)}</b> <span class="muted">${esc(h.area || "")}</span><br><span class="muted">Listed closing ${new Date(h.close).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})} · seen there after it ${h.times===1 ? "once" : h.times + " times"}, last on ${new Date(h.last).toLocaleString("en-GB",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</span></span><div class="chips"><button data-bar="${esc(h.venue)}">Open the bar</button><button class="cta" data-hral="fixed" data-v="${esc(h.venue)}">Hours updated</button><button data-hral="dismissed" data-v="${esc(h.venue)}">Hours are right</button></div></div>`).join("")}</div>` : "";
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
const fold = x => plain(String(x || "")).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
s.srq = "";
function openSearch(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "search"; s.id = null; render(false); const i = document.getElementById("sr-q"); if(i) i.focus(); }
function searchResults(){
  const q = fold(s.srq).trim(); if(q.length<2) return `<p class="muted">Type at least 2 letters. You can search by name, town or area, or what’s on, like “karaoke” or “quiz”.</p>`;
  const words = q.split(/\s+/), hit = (...xs) => { const h = xs.map(fold).join(" "); return words.every(w=>h.includes(w)); };
  const near = k => BPOS[k] && s.user ? kmTo(k) : 999;
  const bs = BAR_KEYS.filter(k=>hit(bars[k].name, bars[k].area, bars[k].dist, (bars[k].tags || []).map(t=>TAG_V[t]).join(" "))).sort((a,b)=>near(a)-near(b)).slice(0, 12);
  const as = acts.filter(a=>hit(a.name, a.act, (a.tags || []).map(t=>TAG_A[t]).join(" "))).slice(0, 10);
  const evs = events.filter(e=>!evPast(e) && hit(e.title, bars[e.bar] ? bars[e.bar].name : "", bars[e.bar] ? bars[e.bar].area : "", actsOf(e).map(id=>(acts.find(a=>a.id===id) || {}).name).join(" "))).sort(evOrder).slice(0, 15);
  const ts = TAXI_KEYS.filter(k=>taxis[k] && hit(taxis[k].name, taxis[k].area, taxis[k].dist, "taxi")).slice(0, 8);
  const sec = (title, n, rows) => n ? `<h2 style="font-size:18px;margin-top:12px">${title} (${n})</h2>` + rows : "";
  const row = (attr, name, sub) => `<button class="card" ${attr} style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(name)}<span style="flex:1;min-width:0;text-align:left"><b>${name}</b><br><span class="muted">${sub}</span></span></button>`;
  const out = sec("Bars", bs.length, bs.map(k=>row(`data-bar="${k}"`, bars[k].name, bars[k].area + (BPOS[k] && s.user ? " · " + kmTxt(k) + " away" : ""))).join(""))
    + sec("Acts", as.length, as.map(a=>row(`data-act="${a.id}"`, a.name, a.act)).join(""))
    + sec("Shows coming up", evs.length, evs.map(e=>row(`data-show="${evKey(e)}"`, e.title, `${fmt(e.date)} · ${e.time} · ${bars[e.bar] ? bars[e.bar].name : ""}`)).join(""))
    + sec("Taxis", ts.length, ts.map(k=>row(`data-taxi="${k}"`, taxis[k].name, taxis[k].area)).join(""));
  return out ? out + addPromptHtml("Not what you were looking for?") : `<p class="muted">Nothing matches “${esc(s.srq.trim())}”. Try fewer letters, or another spelling: many places have Greek and English names.</p>` + addPromptHtml("Is it missing from Cyprus Nights?");
}
// One clear way in for anyone whose bar or act isn't listed yet (it goes to Admin → Suggested bars / New acts)
const addPromptHtml = (lead) => `<div class="card addprompt"><h3>➕ ${lead || "Can’t find a bar or act?"}</h3><p class="muted">Tell us about it, whether it’s your own business or a place you love. We check every suggestion before it appears.</p><div class="chips"><button class="cta" data-add>🍻 Suggest a bar</button><button data-addact>🎤 Suggest an act</button></div></div>`;
const searchView = () => `<button class="back" data-back>← Back</button><h1 style="font-size:26px">Search</h1>
  <label class="sr-only" for="sr-q">Search bars, acts, shows and taxis</label><input type="search" id="sr-q" data-sq value="${esc(s.srq)}" placeholder="Bar, act, show, town…" autocomplete="off" enterkeyhint="search">
  <div id="sr-res" aria-live="polite">${searchResults()}</div>`;
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "sq" in t.dataset){ s.srq = t.value; const r = document.getElementById("sr-res"); if(r) r.innerHTML = searchResults(); } });
app.addEventListener("click", e=>{ if(e.target.closest("[data-search]")) openSearch(); });
const searchBtn = () => `<button class="searchbtn" data-search><span aria-hidden="true">🔍</span> Search bars, acts, shows and taxis</button>`;

/* ===== Deals and happy hours: owners post short offers; followers hear about at most one a day per bar (deals, migration 025) ===== */
const DEALS = {}; // venue id -> [deal]
async function loadDeals(){
  if(!sb) return;
  const {data, error} = await sb.from("deals").select("id,venue_id,title,details,from_date,to_date,start_time,end_time").gte("to_date", TODAY).order("from_date");
  if(error) return;
  for(const k in DEALS) delete DEALS[k];
  (data || []).forEach(d=>{ (DEALS[d.venue_id] = DEALS[d.venue_id] || []).push(d); });
  render(true);
}
const dealOn = (d, day) => d.from_date<=day && d.to_date>=day;
const dealsOn = (k, day) => (DEALS[k] || []).filter(d=>dealOn(d, day));
function dealWhen(d){
  const t = d.start_time ? `${d.start_time}–${d.end_time}` : "all day";
  if(d.from_date===d.to_date) return `${d.from_date===TODAY ? "Today" : fmt(d.from_date)}, ${t}`;
  return `${d.from_date<=TODAY ? "Every day until" : fmt(d.from_date) + " to"} ${fmt(d.to_date)}, ${t}`;
}
const dealRow = d => `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>🍹 ${esc(d.title)}</b></span><span class="muted">${dealWhen(d)}</span>${d.details ? `<span>${esc(d.details)}</span>` : ""}</div>`;
function dealCode(k, d){
  const o = (((s.perks[k] || {}).open) || []).find(x=>x.id===d.id) || {};
  const stats = o.claimed != null ? `<span class="muted">As the owner: ${o.claimed} code${o.claimed===1?"":"s"} given out · ${o.redeemed} used</span>` : "";
  return dealCodeMine(k, d, o) + stats;
}
function dealCodeMine(k, d, o){
  if(o.code) return `<span class="perk-code" aria-label="Your code is ${o.code.split("").join(" ")}">${o.code}</span><span class="muted">${o.used ? `Used ${new Date(o.used).toLocaleDateString("en-GB",{day:"numeric", month:"short"})}. Each code works once.` : "Show this code to the staff to get the deal. It works once."}</span>`;
  if(d.from_date > TODAY) return `<span class="muted">Starts ${shortDay(d.from_date)}. Come back then for your one-time code.</span>`;
  return `<button class="cta" data-perk="${d.id}" data-v="${k}" style="align-self:flex-start">${s.acct ? "Get my one-time code" : "Sign in to get your one-time code"}</button>`;
}
function regDealRow(k, d){
  const p = s.perks[k] || {}, locked = !p.regular;
  const base = `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>👑 ${esc(d.title)}</b> <span class="tag">Regulars only</span></span><span class="muted">${dealWhen({from_date:d.from, to_date:d.to, start_time:d.start, end_time:d.end})}</span>${d.details ? `<span>${esc(d.details)}</span>` : ""}`;
  const stats = p.owner ? `<span class="muted">As the owner: ${d.claimed} code${d.claimed===1?"":"s"} given out · ${d.redeemed} used</span>` : "";
  const tail = locked ? `<span class="muted"><span aria-hidden="true">🔒</span> Only ${esc(bars[k].name)}’s Regulars can get a code. Verify stays here on 3 different nights, each within 30 days of the last, to become one.</span>`
    : d.code ? `<span class="perk-code" aria-label="Your code is ${d.code.split("").join(" ")}">${d.code}</span><span class="muted">${d.used ? `Used ${new Date(d.used).toLocaleDateString("en-GB",{day:"numeric", month:"short"})}. Each code works once.` : "Show this code to the staff to get the deal. It works once."}</span>`
    : d.from > TODAY ? `<span class="muted">Starts ${shortDay(d.from)}.</span>` : `<button class="cta" data-perk="${d.id}" data-v="${k}" style="align-self:flex-start">Get my one-time code</button>`;
  return base + tail + stats + `</div>`;
}
const dealsCard = k => { barExtras(k); const pub = DEALS[k] || [], regs = ((s.perks[k] || {}).deals) || []; if(!pub.length && !regs.length) return "";
  return `<div class="card"><h3>Deals</h3>${pub.map(d=>dealRow(d).replace(/<\/div>$/, dealCode(k, d) + "</div>")).join("")}${regs.map(d=>regDealRow(k, d)).join("")}<p class="muted">Each deal works once per person, with a one-time code: get yours here and show it to the staff. Posted by the bar, so check with them if you’re not sure.</p></div>`; };
s.dl = {title:"", details:"", from:"", to:"", timed:false, start:"18:00", end:"20:00", err:"", busy:false};
const DLERR = {bad_title:"Please give the deal a short title (3 to 80 characters).", bad_dates:"Please pick dates from today, no longer than 30 days, starting within the next 60 days.", bad_times:"Please give a start and end time that are different.", too_many:"You’ve used all your deal slots. End a deal first, or buy another slot in the Business shop on your dashboard."};
function dealsTab(k){
  const f = s.dl; if(!f.from) f.from = TODAY; if(!f.to || f.to<f.from) f.to = f.from;
  const mine = DEALS[k] || []; barExtras(k); const perks = ((s.perks[k] || {}).deals || []);
  return `<p class="muted">Post a short offer, like “2-for-1 cocktails 6–8pm”. It shows on your page and in the Events list. Each person gets a one-time code to show your staff, so every deal is used once per person. People who follow you get a notification, at most once a day.</p>
    <label class="fl" for="dl-t">Deal</label><input type="text" id="dl-t" data-dl="title" maxlength="80" value="${esc(f.title)}" placeholder="e.g. 2-for-1 cocktails">
    <label class="fl" for="dl-d">Details (optional)</label><textarea id="dl-d" data-dl="details" rows="2" maxlength="300" placeholder="e.g. House cocktails only, at the bar">${esc(f.details)}</textarea>
    <div style="display:flex;gap:10px"><div style="flex:1"><label class="fl" for="dl-f">From</label><input type="date" id="dl-f" data-dl="from" value="${f.from}" min="${TODAY}" max="${addDays(TODAY, 60)}"></div><div style="flex:1"><label class="fl" for="dl-u">Until</label><input type="date" id="dl-u" data-dl="to" value="${f.to}" min="${f.from}" max="${addDays(f.from, 30)}"></div></div>
    <label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="checkbox" data-dl="timed" ${f.timed ? "checked" : ""} style="width:22px;height:22px">Only at certain times each day</label>
    <label class="row" style="gap:10px;align-items:center;cursor:pointer"><input type="checkbox" data-dl="regs" ${f.regs ? "checked" : ""} style="width:22px;height:22px">👑 Only for my Regulars (each Regular gets a one-time code)</label>
    ${f.timed ? `<div style="display:flex;gap:10px"><div style="flex:1"><label class="fl" for="dl-s">From</label><input type="time" id="dl-s" data-dl="start" value="${f.start}"></div><div style="flex:1"><label class="fl" for="dl-e">Until</label><input type="time" id="dl-e" data-dl="end" value="${f.end}"></div></div>` : ""}
    ${f.err ? `<p role="alert" style="color:var(--accent)">${f.err}</p>` : ""}<button class="cta" data-dla="post" data-v="${k}" style="margin-top:10px" ${f.busy ? "disabled" : ""}>${f.busy ? "Posting…" : "Post deal"}</button>
    <h3 style="margin-top:16px">Your deals</h3>${mine.length || perks.length ? mine.map(d=>{ const o = (((s.perks[k] || {}).open) || []).find(x=>x.id===d.id); return `<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${esc(d.title)}</b><br><span class="muted">${dealWhen(d)}${o && o.claimed != null ? ` · ${o.claimed} code${o.claimed===1?"":"s"} given out, ${o.redeemed} used` : ""}</span></span><button data-dla="end" data-v="${d.id}">End it now</button></div>`; }).join("")
      + perks.map(d=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>👑 ${esc(d.title)}</b><br><span class="muted">Regulars-only deal · ${dealWhen({from_date:d.from, to_date:d.to, start_time:d.start, end_time:d.end})} · ${d.claimed} code${d.claimed===1?"":"s"} given out, ${d.redeemed} used</span></span><button data-dla="end" data-v="${d.id}">End it now</button></div>`).join("") : `<p class="muted">No deals running.</p>`}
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
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "dl" in t.dataset){ const f = s.dl, n = t.dataset.dl; f[n] = n==="timed" || n==="regs" ? t.checked : t.value; f.err = ""; if(n==="timed" || n==="from") render(true); } });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-dla]"); if(!b) return; const f = s.dl;
  if(b.dataset.dla==="end"){ if(!confirm("End this deal now? It disappears from your page, and your followers are told it’s no longer on.")) return; b.disabled = true; const {error} = await sb.rpc("end_deal", {p_id:b.dataset.v}); if(error){ toolNote("Couldn’t end the deal", toolErr(error)); render(true); return; } await loadDeals(); toolNote("Deal ended", "It’s no longer on your page. If it was running or still to come, your followers have been told it isn’t on any more."); render(true); return; }
  if(f.busy) return; const k = b.dataset.v;
  if(f.title.trim().length<3){ f.err = DLERR.bad_title; render(true); return; }
  f.busy = true; render(true);
  const regs = !!f.regs;
  const {error} = await sb.rpc("post_deal", {p_venue:k, p_title:f.title.trim(), p_details:f.details.trim(), p_from:f.from, p_to:f.to, p_start:f.timed ? f.start : null, p_end:f.timed ? f.end : null, p_regulars:regs});
  f.busy = false;
  if(error){ const x = Object.keys(DLERR).find(z=>(error.message || "").includes(z)); f.err = x ? DLERR[x] : toolErr(error); render(true); return; }
  s.dl = {title:"", details:"", from:"", to:"", timed:false, start:"18:00", end:"20:00", err:"", busy:false};
  if(regs){ toolNote("Perk posted", "Your Regulars can now see it on your page and get a one-time code each. Your current Regulars have been told."); barExtras(k, true); render(true); return; }
  toolNote("Deal posted", "Your deal is live on your page and in the Events list. Your followers have been told, unless you posted another deal in the last 24 hours."); await loadDeals(); render(true);
});
// "Deals" on the Events list, for the chosen night
function tnDealsHtml(d){
  const here = new Set(vis().filter(barOk)), list = Object.keys(DEALS).filter(k=>here.has(k) && bars[k]).flatMap(k=>dealsOn(k, d).map(x=>[k, x]));
  if(!list.length) return "";
  list.sort((a,b)=>(BPOS[a[0]] && s.user ? kmTo(a[0]) : 999) - (BPOS[b[0]] && s.user ? kmTo(b[0]) : 999));
  return foldCard("tn:deals", `Deals (${list.length})`, true, list.map(([k,x])=>`<button class="card" data-bar="${k}" style="gap:4px"><b>🍹 ${esc(x.title)}</b><span class="muted">${bars[k].name} · ${x.start_time ? x.start_time + "–" + x.end_time : "all day"}</span>${x.details ? `<span>${esc(x.details)}</span>` : ""}</button>`).join(""));
}

/* ===== Plans with friends: the owner shares a link; friends open it, tap "I'm in", and hear about changes ===== */
s.sp = null; // the shared plan being looked at: {id, k, state, d, busy, err}
s.joined = [];
async function loadJoined(){ if(!sb || !s.acct){ s.joined = []; return; } const {data} = await sb.rpc("my_joined_plans"); s.joined = data || []; }
function openShared(id, k){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "splan"; s.id = id + "|" + (k || ""); s.sp = null; render(false); }
async function loadShared(){
  const [id, k] = s.id.split("|"); s.sp = {id, k, state:"loading"};
  const {data, error} = await sb.rpc("get_shared_plan", {p_id:id, p_token:k || null});
  if(s.view!=="splan" || !s.id.startsWith(id)) return;
  s.sp = error ? {id, k, state:"gone"} : {id, k, state:"ready", d:data};
  if(!error) for(const st of (data.stops || [])) if(st.bar && !bars[st.bar]){ const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", st.bar).maybeSingle(); if(v) addVenueRow(v); }
  render(true);
}
function sharedPlanView(){
  const back = `<button class="back" data-back>← Back</button>`;
  if(!s.sp || s.sp.id!==s.id.split("|")[0]){ loadShared(); return back + `<p class="muted" role="status">Loading the plan…</p>`; }
  const sp = s.sp; if(sp.state==="loading") return back + `<p class="muted" role="status">Loading the plan…</p>`;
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
    <div class="card">${act}${sp.err ? `<p role="alert" style="color:var(--accent)">${sp.err}</p>` : ""}</div>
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
  if(!p || !p.id || p.shareState) return; p.shareState = "loading";
  const {data} = await sb.rpc("get_shared_plan", {p_id:p.id, p_token:null});
  p.shareState = "ready"; p.shared = !!(data && data.shared); p.members = data ? data.members || [] : [];
  if(s.plan===p && s.view==="plan") render(true);
}
// Who's going on a plan: display names only (usernames), never real names
function whoGoingCard(owner, members, meOwner){
  const me = s.acct && s.acct.username, rows = [[owner || "A Cyprus Nights member", "planner"]].concat(members.map(n=>[n || "A Cyprus Nights member", ""]));
  return `<div class="card"><h3>Who’s going (${rows.length})</h3><ul class="whogo">${rows.map(([n, r], i)=>`<li>${thumbSpan(n, 28)}<span><b>${whoNm(n)}</b>${r ? ` <span class="muted">· planner</span>` : ""}${tagLn(n)}${(i===0 ? meOwner : !meOwner && me && n===me) ? ` <span class="muted">· you</span>` : ""}</span></li>`).join("")}</ul><p class="muted">Shown by display name only.</p></div>`;
}
function planFriendsHtml(p){
  if(!s.acct) return "";
  if(!p.id) return `<div class="card"><h3>Friends</h3><p class="muted">Save your plan first, then you can invite friends to it with a link.</p></div>`;
  if(!p.shareState){ loadPlanShare(p); return ""; } if(p.shareState==="loading") return "";
  const m = p.members || [];
  return whoGoingCard(s.acct.username, m, true) + `<div class="card"><h3>Invite friends</h3><p class="muted">${p.shared ? "Anyone with your link can see this plan and tap “I’m in”. They hear about changes to the date, stops and taxi." : "Send friends a link to this plan. They can tap “I’m in” and will hear about any changes."}</p>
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
function joinedCard(){
  if(!s.joined.length) return "";
  const night = nightOf(), up = s.joined.filter(x=>x.plan_date>=night).sort((a,b)=>a.plan_date<b.plan_date ? -1 : 1);
  return `<div class="card"><h3>Plans you’ve joined</h3>${up.length ? up.map(x=>`<button class="card" data-spopen="${x.id}"><b>${esc(x.name)}</b><br><span class="muted">${fmtLong(x.plan_date)} · planned by ${esc(x.owner || "a friend")}</span></button>`).join("") : `<p class="muted">None coming up.</p>`}</div>`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-spopen]"); if(b) openShared(b.dataset.spopen, ""); });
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
  return foldCard("dash:regs", `👑 Your Regulars (${r.count})`, false, `<p><b>${r.count}</b> Regular${r.count===1?"":"s"} right now</p><p class="muted">A Regular has verified stays here on 3 different nights, each within 30 days of the last. They stop being a Regular if they don’t check in for 30 days. You only see how many, plus the display names of Regulars who chose to be listed${(r.names || []).length ? `: ${r.names.map(esc).join(", ")}` : ""}. A challenge is a good way to turn visitors into Regulars.</p>`);
}
s.chf = {nights:3, reward:20, places:20, days:30, busy:false, err:""};
function chalToolCard(id){
  barExtras(id); const c = s.chals[id], f = s.chf; if(!c) return foldCard("dash:chal", "🏁 Challenges", false, `<p class="muted">Loading…</p>`);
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
function dashView(kind, id){
  const name = kind==="venue" ? bars[id].name : kind==="act" ? acts.find(a=>a.id===id).name : taxis[id].name;
  const test = kind==="venue" ? bars[id].test : kind==="act" ? acts.find(a=>a.id===id).test : false, own = ownsIt(kind, id);
  const key = (kind==="venue" ? "b:" : kind==="act" ? "a:" : "t:") + id; otState(key).open = true;
  const tools = kind==="venue" ? ownerCard(id) : kind==="act" ? actOwnerCard(id) : taxiOwnerCard(id);
  return `<button class="back" data-back>← Back</button>${test ? TESTNOTE : ""}<p class="muted" style="margin:4px 0 0">${own ? "💼 Your dashboard" : "🛠 Admin tools"} · only you can see this page</p><h1 style="font-size:26px">${name}</h1>
    <div class="chips" style="margin:8px 0 4px"><button class="cta" data-biz="stats">📊 Stats</button><button data-biz="public">👁 See ${own ? "your" : "the"} public page</button>${own && kind!=="taxi" ? `<button data-tour="start">🧭 Take the tour</button>` : ""}${own && myBiz().length>1 ? `<button data-biz="switch">Switch business</button>` : ""}</div>
    ${own ? bizCard(kind, id) : ""}${kind==="venue" ? regDashCard(id) : ""}${kind==="taxi" ? "" : bizAchCard(kind, id) + bizShopCard(kind, id)}${kind==="venue" && own ? chalToolCard(id) + thanksCard(id) : ""}${kind==="venue" ? posterCard(id) : ""}${kind==="venue" ? (FB_TOOLS ? fbImportCard(id) : "") : ""}${kind==="taxi" || kind==="venue" ? closuresCard(kind, id) : ""}${tools}${own && kind!=="taxi" ? tourHtml(kind, id) : ""}`;
}
const shopBtn = () => `<button class="hbtn shopbtn" data-shop="open"><span aria-hidden="true">🛍</span> Points shop</button>`;
const lbBtn = () => `<button class="hbtn lbbtn" data-lb="open"><span aria-hidden="true">🏅</span> Leaderboards</button>`;
const bizBtn = () => myBiz().length ? `<button class="hbtn" data-biz="go" aria-label="Management: your business dashboard"><span aria-hidden="true">💼</span> Management</button>` : "";
// Admin is a header button for admins only (it used to be a third tab)
const admBtn = () => s.acct && s.acct.admin ? `<button class="hbtn${s.tab==="admin" && !s.view ? " on" : ""}" data-admgo aria-label="Admin tools"><span aria-hidden="true">🛠</span> Admin</button>` : "";
app.addEventListener("click", e=>{ if(!e.target.closest("[data-admgo]") || !isAdm()) return; s.stack = []; s.view = null; s.id = null; s.tab = "admin"; s.adm.msg = null; render(false); loadAdminQueue(); });
const bizMatch = (kind, id) => kind==="venue" ? e=>e.bar===id : e=>actsOf(e).includes(id);
const bizWeek = (kind, id) => events.filter(e=>e.date>=TODAY && e.date<=addDays(TODAY, 6) && bizMatch(kind, id)(e)).sort((x,y)=>x.date<y.date ? -1 : x.date>y.date ? 1 : 0);
const bizReqs = (kind, id) => s.reqs.filter(r=>r.status==="pending" && (kind==="venue" ? r.bar===id && r.from!=="bar" : r.act===id && r.from==="bar"));
const REPLIES = {};
const unreplied = (kind, id) => (kind==="venue" ? vRev(id) : aRev(id)).filter(r=>r.id && !REPLIES[r.id] && r.date>=addDays(TODAY, -30));
function insReady(kind, id){
  const x = s.ins[kind + ":" + id];
  if(!x || (x.state==="ready" && Date.now() - x.at > 120000)){ if(!x || x.state!=="loading") loadInsights(kind, id); return null; }
  return x.state==="ready" ? x.d : null;
}
const trendTxt = (now, prev, unit) => !now && !prev ? "" : now>prev ? `↑ ${now-prev} more than the week before` : now<prev ? `↓ ${prev-now} fewer than the week before` : "same as the week before";
function bizCard(kind, id){
  if(kind==="taxi" || !ownsIt(kind, id)) return "";
  const week = bizWeek(kind, id), reqs = bizReqs(kind, id), rv = unreplied(kind, id), d = insReady(kind, id);
  const goingOf = e => { const x = d && (d.shows || []).find(z=>z.id===e.id); return x ? x.going : null; };
  const todo = [];
  if(reqs.length) todo.push([`<b>${nTxt(reqs.length, "booking request", "booking requests")}</b> waiting for your answer.`, `<button class="cta" data-biz="req">See ${reqs.length===1 ? "it" : "them"}</button>`]);
  if(kind==="venue"){
    const empty = []; for(let i=0;i<7;i++){ const day = addDays(TODAY, i); if(!week.some(e=>e.date===day)) empty.push(day); }
    if(empty.length) todo.push([`${empty.length===7 ? "No shows in the next 7 nights." : `No show on ${empty.length===1 ? "1 night" : empty.length + " nights"} this week: ${empty.map(x=>fmt(x).split(" ").slice(0,2).join(" ")).join(", ")}.`}`, `<button data-biz="add">Add a show</button>`]);
  } else if(!week.length) todo.push(["No gigs in the next 7 days.", `<button data-biz="add">Add a show</button>`]);
  if(rv.length) todo.push([`<b>${nTxt(rv.length, "review", "reviews")}</b> from the last 30 days without a reply.`, `<button data-biz="reviews">Reply</button>`]);
  const todoHtml = todo.length ? todo.map(t=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1">${t[0]}</span>${t[1]}</div>`).join("") : `<p><span aria-hidden="true">✓</span> Nothing needs your attention right now.</p>`;
  const stats = !d ? `<p class="muted" role="status">Loading your numbers…</p>` : `<p>${nTxt(d.views_7, "profile view", "profile views")} in the last 7 days${d.views_prev || d.views_7 ? ` <span class="muted">(${trendTxt(d.views_7, d.views_prev)})</span>` : ""}<br>
    ${nTxt(d.followers, "follower", "followers")}${d.followers_7 ? ` <span class="muted">(+${d.followers_7} this week)</span>` : ""} · ${nTxt(d.going_7 || 0, "person", "people")} said they’re going this week</p><button class="lnk" data-biz="stats" style="align-self:flex-start">See all your stats</button>`;
  const u = s.ui.upd;
  const weekHtml = week.length ? week.map(e=>{ const g = goingOf(e), canUpd = e.date<=addDays(TODAY, 1);
    return `<div class="row" style="flex-direction:column;align-items:stretch;gap:6px"><span><b>${e.date===TODAY ? "Tonight" : fmt(e.date)}</b> · ${e.time}<br>${showLink(e)}${kind==="act" ? `<br><span class="muted">${bars[e.bar].name}</span>` : ""}<br><span class="muted">${g==null ? "" : nTxt(g, "person", "people") + " going"}${e.upd ? `${g==null ? "" : " · "}Update posted: “${e.upd}”` : ""}</span></span>
    ${u && u.ev===e.id ? updForm(e) : canUpd ? `<span class="chips"><button data-biz="upd" data-v="${e.id}">📣 Post an update</button></span>` : ""}${hlRow(e)}</div>`; }).join("") : `<p class="muted">Nothing on in the next 7 days.</p>`;
  const quick = `<div class="chips"><button class="cta" data-biz="add">＋ Add a show</button>${kind==="venue" ? `<button data-biz="deals">Post a deal</button>` : ""}<button data-biz="share">Share this week</button><button data-biz="tools">All tools</button></div>`;
  return `<div class="card" id="bizdash" style="border:2px solid var(--accent)">${quick}
    <h3 style="margin-top:6px">Needs your attention</h3>${todoHtml}
    <h3 style="margin-top:6px">This week</h3>${stats}
    <h3 style="margin-top:6px">Coming up in the next 7 days</h3><p class="muted">“Post an update” tells everyone going, or with the show in their calendar, about a change such as a later start. It’s for tonight’s and tomorrow’s shows.</p>${weekHtml}
    ${s.ui.shimg && s.ui.shimg.key===kind+":"+id ? shimgHtml() : ""}</div>`;
}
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
    list.map(b=>`<button class="card" data-biz="pick" data-kind="${b.kind}" data-v="${esc(b.id)}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(b.name)}<span><b>${b.name}</b><br><span class="muted">${b.kind==="venue" ? "Bar" : b.kind==="act" ? "Act" : "Taxi"}${bizReqs(b.kind, b.id).length ? " · " + nTxt(bizReqs(b.kind, b.id).length, "request", "requests") + " waiting" : ""}</span></span></button>`).join("") + addPromptHtml("Run another bar or act?");
}
function openBiz(kind, id){
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = VIEW_OF[kind]; s.id = id; s.manage = s.view + ":" + id;
  render(false);
}
const bizKindHere = () => s.view==="bar" ? "venue" : s.view==="act" ? "act" : s.view==="taxi" ? "taxi" : null;
function openTool(tab){
  const kind = bizKindHere(); if(!kind) return;
  const key = (kind==="venue" ? "b:" : kind==="act" ? "a:" : "t:") + s.id; Object.assign(otState(key), {open:true, tab}); if(tab!=="edit") s.ed = null;
  render(true); const el = document.getElementById(kind==="venue" ? "ownercard" : kind==="act" ? "actowner" : "taxiowner"); if(el) el.scrollIntoView({block:"start"});
}
app.addEventListener("input", e=>{ const t = e.target; if(t.dataset && "updt" in t.dataset && s.ui.upd) s.ui.upd.text = t.value; });
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-biz]"); if(!b) return;
  const v = b.dataset.biz;
  if(v==="go"){ const l = myBiz(); if(l.length===1) openBiz(l[0].kind, l[0].id); else { s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "biz"; render(false); } return; }
  if(v==="pick"){ s.stack.pop(); s.view = null; openBiz(b.dataset.kind, b.dataset.v); return; }
  if(v==="upd" || v==="updx" || v==="updsend") return bizUpd(b, v);
  if(v==="manage"){ s.manage = VIEW_OF[b.dataset.kind] + ":" + b.dataset.v; render(false); return; }
  if(v==="public"){ s.manage = null; render(false); return; }
  if(v==="switch"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "biz"; render(false); return; }
  const kind = bizKindHere(); if(!kind) return;
  if(["req","add","stats","deals","tools","shows"].includes(v)){ openTool(v==="tools" ? "shows" : v); return; }
  if(v==="reviews"){ s.manage = null; if(kind==="venue") s.ptab = "reviews"; else s.atab = "reviews"; render(true); const el = document.querySelector(kind==="venue" ? '[data-ptab="reviews"]' : '[data-atab="reviews"]'); if(el) el.scrollIntoView({block:"start"}); return; }
  if(v==="share"){ s.ui.shimg = {key:kind + ":" + s.id, kind, id:s.id, fmt:"story", url:null, busy:true}; render(true); makeShareImg(); const el = document.getElementById("shimg"); if(el){ el.scrollIntoView({behavior:"smooth", block:"start"}); const h = el.querySelector("h3"); if(h){ h.tabIndex = -1; h.focus({preventScroll:true}); } } return; }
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
      const sub = [e.traw ? plain(e.traw) : "", st.kind==="act" ? plain(bars[e.bar].name) : ""].filter(Boolean).join(" · ");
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
function editBox(sr){
  const se = s.ui.se, one = se.scope==="one" || sr.es.length===1;
  return `<div class="cxbox"><p><b>Edit “${sr.title}”</b></p>
  ${sr.es.length>1 ? `<div class="chips" role="group" aria-label="Which dates"><button data-st="scope" data-v="all" aria-pressed="${!one}" class="${one ? "" : "on"}">All ${sr.es.length} dates</button><button data-st="scope" data-v="one" aria-pressed="${one}" class="${one ? "on" : ""}">Only ${fmt(sr.es[0].date)}</button></div>` : ""}
  <label class="fl" for="se-title">Event title</label><input type="text" id="se-title" data-se="title" value="${esc(se.title)}" maxlength="80">
  ${one ? `<label class="fl" for="se-date">Date</label><input type="date" id="se-date" data-se="date" value="${se.date}" min="${TODAY}" max="${addDays(TODAY, 400)}">` : ""}
  <label class="fl" for="se-start">Start time</label><select id="se-start" data-se="start"><option value="" ${se.start==="" ? "selected" : ""}>Keep: ${esc(sr.es[0].traw || "not published")}</option>${gridOpts(0,1425,se.start)}</select>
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
  ${cp.dates.length ? `<div class="chips" aria-label="Dates to copy to">${cp.dates.map(d=>`<button data-st="cprm" data-v="${d}" aria-label="Remove ${fmt(d)}">${fmt(d)} ✕</button>`).join("")}</div>` : `<p class="muted">No dates picked yet.</p>`}
  ${cp.err ? `<p role="alert" style="color:var(--accent)">${cp.err}</p>` : ""}
  <span class="chips"><button class="cta" data-st="cpgo" data-v="${sr.oid}" ${cp.busy || !cp.dates.length ? "disabled" : ""}>${cp.busy ? "Copying…" : cp.dates.length ? `Copy to ${nTxt(cp.dates.length, "date", "dates")}` : "Copy"}</button><button data-st="close">Cancel</button></span></div>`;
}
const srByOid = oid => series(()=>true).find(x=>x.oid===oid);
app.addEventListener("input", e=>{ const t = e.target; if(!t.dataset) return;
  if("se" in t.dataset && s.ui.se){ s.ui.se[t.dataset.se] = t.value; if(t.dataset.se==="start") render(true); }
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
  const {data, error} = await sb.from("review_photos").select("id,review_id,path,position").order("position");
  if(error){ console.error("review photos failed", error); return; }
  for(const k in REV_PHOTOS) delete REV_PHOTOS[k];
  (data || []).forEach(x=>{ (REV_PHOTOS[x.review_id] = REV_PHOTOS[x.review_id] || []).push(x); });
}
const revPhotosHtml = r => { const ph = REV_PHOTOS[r.id]; if(!ph || !ph.length) return "";
  const canDel = s.acct && (r.uid===s.acct.id || s.acct.admin);
  return `<span class="rph">${ph.map((x,i)=>`<span class="rph-i"><a href="${esc(photoUrl(x.path))}" target="_blank" rel="noopener"><img src="${esc(photoUrl(x.path))}" alt="Photo ${i+1} from this review" loading="lazy"></a>${canDel ? `<button class="lnk" data-rph="${x.id}" aria-label="Remove photo ${i+1}">Remove</button>` : ""}</span>`).join("")}</span><br>`; };
async function loadReplies(){
  if(!sb) return;
  const {data, error} = await sb.from("review_replies").select("review_id,body,as_name,updated_at");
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
loadData().then(loadReviews);

// ---------- Bar of the Month: people who went vote with points; the winner is crowned on the 1st ----------
s.bom = null;
async function loadBom(){ if(!sb) return; const {data, error} = await sb.rpc("bom_standings"); if(!error && data){ s.bom = data; render(true); } }
const monthName = m => new Date(m + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"});
const bomWins = k => ((s.bom && s.bom.winners) || []).filter(w=>w.v===k);
const boyWins = k => ((s.bom && s.bom.year_winners) || []).filter(w=>w.v===k);
// Bar of the Month is per district (063): each district has its own winner, and everyone has 3 votes per district
const bomLatest = d => { const w = ((s.bom && s.bom.winners) || []).filter(x=>!d || (x.d || (bars[x.v] && bars[x.v].dist))===d); if(!w.length) return []; const m = w.map(x=>x.m).sort().pop(); return w.filter(x=>x.m===m && bars[x.v]); };
const bomLeft = d => s.pp ? Math.max(0, 3 - (+((s.pp.votes_by || {})[d]) || 0)) : 0;
const bomW = () => s.pp ? (+s.pp.vote_weight || 1) : 1;
const fmtV = n => { n = +n || 0; return (Math.round(n * 10) / 10).toString(); };
const vWord = n => (+n === 1 ? "vote" : "votes");
// You can only vote for a bar where you've had a verified stay this month (Cyprus time)
const bomMonth = () => (s.bom && s.bom.month) || new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}).slice(0,7) + "-01";
const bomVoteable = () => { if(!s.pp) return []; const mo = bomMonth().slice(0,7); return [...new Set((s.pp.stamps || []).filter(x=>String(x.n || "").slice(0,7)===mo).map(x=>x.v))].filter(k=>bars[k] && !bars[k].test && s.owner[k]!=="verified"); };
const bomDist = () => { const v = bomVoteable()[0]; return s.bomD || [...(s.ldist || [])][0] || (s.dist && DISTS.includes(s.dist) ? s.dist : v ? bars[v].dist : DISTS[0]); };
function bomStrip(){
  const lw = bomLatest();
  return `<div class="card bom-strip"><span aria-hidden="true" style="font-size:24px">🏆</span><div style="flex:1"><b>Bar of the Month</b><br><span class="muted">${lw.length ? `${monthName(lw[0].m)}: ${lw.map(x=>`${esc(bars[x.v].name)} (${esc(x.d || bars[x.v].dist || "")})`).join(", ")}` : "One winner for each district, crowned on the 1st of the month."}</span></div><button data-bom="open">Vote</button></div>`;
}
function bomBarCard(k){
  const wins = bomWins(k), ywins = boyWins(k), canVote = s.pp && bomVoteable().includes(k), mine = s.pp && s.pp.my_votes && s.pp.my_votes[k], d = bars[k].dist, left = bomLeft(d);
  if(!wins.length && !ywins.length && !canVote) return "";
  return `<div class="card">${ywins.length ? `<p class="bom-win">👑 <b>Bar of the Year in ${esc(d || "its district")}</b> · ${ywins.map(w=>w.y).join(", ")}</p>` : ""}${wins.length ? `<p class="bom-win">🏆 <b>Bar of the Month in ${esc(d || "its district")}</b> · ${wins.map(w=>monthName(w.m)).join(", ")}</p><p class="muted">Voted for by people who went there.</p>` : ""}
    ${canVote ? `<p>${mine ? `Your votes for ${esc(bars[k].name)} this month count as ${fmtV(mine)}.` : `You’ve been here this month, so you can vote for ${esc(bars[k].name)} as ${esc(d)}’s Bar of the Month.`}</p>${left > 0 ? `<button data-bom="vote" data-v="${esc(k)}">Vote (free)</button> <span class="ach-m">${left} of 3 ${esc(d)} votes left this month · each counts ×${fmtV(bomW())}</span>` : `<p class="muted">You’ve used your 3 ${esc(d)} votes this month. You get 3 new ones on the 1st.</p>`}` : ""}</div>`;
}
// Bar of the Year (072): every Bar of the Month vote also counts towards the year, per district; crowned on 1 January
function boyCard(dist){
  const d = s.bom; if(!d) return "";
  const yr = d.year || new Date().getFullYear(), top = (d.year_top || []).filter(x=>bars[x.v] && x.d===dist);
  const last = (d.year_winners || []).filter(x=>x.d===dist && bars[x.v]), ly = last.length ? Math.max(...last.map(x=>x.y)) : null;
  return `<div class="card"><h3>👑 Bar of the Year ${yr} in ${esc(dist)}</h3><p class="muted">Every Bar of the Month vote counts towards Bar of the Year too. The bar with the most votes over the whole year wins its district, crowned on 1 January.</p>
    ${ly ? `<p><b>${ly} winner:</b> ${last.filter(x=>x.y===ly).map(x=>`<button class="lnk" data-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button>`).join(" and ")}</p>` : ""}
    ${top.length ? `<ol class="lb">${top.map((x,i)=>`<li><span class="lb-rk">#${i+1}</span><span class="lb-nm"><button class="lnk" data-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button></span><span class="lb-pt"><b>${fmtV(x.n)}</b> ${vWord(x.n)}</span></li>`).join("")}</ol>` : `<p class="muted">No votes in ${esc(dist)} yet this year.</p>`}</div>`;
}
function openBom(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "bom"; render(false); loadBom(); if(s.acct) loadPassport(false).then(()=>render(true)); }
function bomView(){
  const d = s.bom, month = d && d.month ? monthName(d.month) : "this month", dist = bomDist();
  const top = ((d && d.top) || []).filter(x=>bars[x.v] && (x.d || bars[x.v].dist)===dist);
  const lw = bomLatest(dist), mine = (s.pp && s.pp.my_votes) || {}, left = bomLeft(dist);
  const can = bomVoteable().filter(k=>bars[k].dist===dist).sort((a,b)=>bars[a].name.localeCompare(bars[b].name));
  const voteRows = !s.acct ? `<p class="muted">Sign in, then check in at bars you go to. You can vote for any bar where you’ve had a verified stay this month.</p><button data-acct="open">Sign in</button>`
    : !s.pp ? `<p class="muted">Loading…</p>`
    : !can.length ? `<p class="muted">You can vote for ${esc(dist)} bars where you’ve had a verified stay (check in, then “Confirm”) this month. You haven’t had one in ${esc(dist)} yet this month.</p>`
    : `<p>You have <b>${left} of 3</b> free ${esc(dist)} votes left this month. You’re level ${levelOf(+s.pp.earned || 0).level}, so each of your votes counts <b>×${fmtV(bomW())}</b>.</p>
       <ul class="shop">${can.map(k=>`<li class="shop-row"><span class="shop-tx"><b>${esc(bars[k].name)}</b><span class="ach-m">${esc(bars[k].area || "")}${mine[k] ? ` · your votes count as ${fmtV(mine[k])}` : ""}</span></span><span class="shop-act">${left > 0 ? `<button data-bom="vote" data-v="${esc(k)}">Vote</button>` : ""}</span></li>`).join("")}</ul>
       ${left > 0 ? "" : `<p class="muted">You’ve used your 3 ${esc(dist)} votes this month. You get 3 new ones on the 1st.</p>`}`;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🏆 Bar of the Month</h1>
    <p class="muted">Every month each district crowns its own Bar of the Month, voted for by people who actually went. You get 3 free votes per district each month, and they count for more as your level goes up (×1 at first, ×2 from level 10, ×3 from level 20). The bar with the most votes wins. You can only vote for bars where you’ve had a verified stay this month, so the votes come from people who go there now. Winners are crowned on the 1st and show the award on their page. Votes are private: only the totals are shown.</p>
    <div class="chips mini" role="group" aria-label="District">${DISTS.map(x=>`<button data-bomd="${x}" class="${x===dist?"on":""}" aria-pressed="${x===dist}">${x}${s.ldist && s.ldist.has(x) ? " ♥" : ""}</button>`).join("")}</div>
    ${lw.length ? `<div class="card"><h3>Last winner in ${esc(dist)}</h3>${lw.map(x=>`<button class="card" data-bar="${esc(x.v)}"><b>${esc(bars[x.v].name)}</b><br><span class="muted">${monthName(x.m)} · ${fmtV(x.n)} ${vWord(x.n)}</span></button>`).join("")}</div>` : ""}
    <div class="card"><h3>${esc(dist)} votes so far for ${month}</h3>${!d ? `<p class="muted">Loading…</p>` : top.length ? `<ol class="lb">${top.map((x,i)=>`<li><span class="lb-rk">#${i+1}</span><span class="lb-nm"><button class="lnk" data-bar="${esc(x.v)}">${esc(bars[x.v].name)}</button></span><span class="lb-pt"><b>${fmtV(x.n)}</b> ${vWord(x.n)}</span></li>`).join("")}</ol>` : `<p class="muted">No votes in ${esc(dist)} yet this month. Be the first!</p>`}</div>
    <div class="card"><h3>Your ${esc(dist)} votes</h3>${voteRows}</div>
    ${boyCard(dist)}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-bomd]"); if(!b) return; s.bomD = b.dataset.bomd; render(true); });
const BOMERR = {not_visited:"You can only vote for bars where you’ve had a verified stay this month.", own_bar:"You can’t vote for a bar you run.", no_votes_left:"You’ve used your 3 free votes for that district this month. You get 3 new ones on the 1st."};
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
// Customers earn these for the business: check-ins, verified stays, reviews, people going to shows, verified stays on a show night, followers.
const BIZ_NAMES = ["New Find","Discovered","Familiar","Favoured","Stellar","Heroic","Celebrated","Famous","Iconic","Legendary"];
// Monthly ones (and per-night ones) can be earned again and again; lifetime ones once (migration 056)
const BIZ_ACH = {
  venue: [["month","Busy nights (check-ins)", [["v_busy10","🔥","Busy Night","10 check-ins in one night","bronze"],["v_busy25","🎉","Packed House","25 check-ins in one night","silver"],["v_busy50","🚀","Rammed","50 check-ins in one night","gold"]]],
          ["month","Nights people stayed", [["vs_n10","🛋️","Crowd That Stayed","10 verified stays in one night (people who checked in and confirmed they stayed)","bronze"],["vs_n25","🌙","Nobody Left Early","25 verified stays in one night","silver"],["vs_n50","🔐","Lock-In","50 verified stays in one night","gold"]]],
          ["month","Verified stays in a month", [["vsm_50","⏳","Staying Power","50 verified stays in one month","bronze"],["vsm_200","🧲","Hard to Leave","200 verified stays in one month","silver"],["vsm_750","🏠","Second Home","750 verified stays in one month","gold"]]],
          ["month","Check-ins in a month", [["vm_ci100","📈","Good Month","100 check-ins in one month","bronze"],["vm_ci300","⭐","Great Month","300 check-ins in one month","silver"],["vm_ci1000","💥","Massive Month","1,000 check-ins in one month","gold"],["vm_ci1500","👑","Month of Legends","1,500 check-ins in one month (rammed every night)","legend"]]],
          ["month","Regulars in a month", [["v_reg10","🙋","Local Crowd","10 Regulars in one month","bronze"],["v_reg25","🍻","Familiar Faces","25 Regulars in one month","silver"],["v_reg50","🏡","Home From Home","50 Regulars in one month","gold"],["v_reg100","🏰","Local Institution","100 Regulars in one month","legend"]]],
          ["month","Buzz this month", [["vm_rev5","🗨️","Buzzing","5 reviews in one month","bronze"],["vm_rev20","📣","Talk of the Town","20 reviews in one month","silver"],["vm_fol10","✨","Rising Star","10 new followers in one month","bronze"],["vm_fol50","📈","Trending","50 new followers in one month","silver"]]],
          ["month","What’s on this month", [["vm_host8","🗓️","Full Calendar","8 events of any kind in one month (quiz, pool, shows…)","bronze"],["vm_show8","🎸","Live Every Weekend","8 shows with an act in one month","silver"],["vm_other8","🎱","Always Something On","8 events without an act in one month (quiz, pool, karaoke, parties…)","silver"],["vm_host20","🎭","A Show Every Night","20 shows with an act in one month","gold"]]],
          ["month","Bar of the Month and Year", [["v_bom","🏆","Bar of the Month","Win Bar of the Month in your district","gold"],["v_boy","👑","Bar of the Year","Win Bar of the Year in your district: the most Bar of the Month votes over the whole year","legend"]]],
          ["month","Leaderboards", [["vlb_d3","🥉","District Podium","Finish a month in the top 3 for points in your district","silver"],["vlb_d1","🥇","District Champion","Finish a month top for points in your district","gold"],["vlb_i1","🏝️","Island Champion","Finish a month top for points on the whole island","legend"],["vlb_ci1","🚪","Busiest in the District","Most check-ins in your district in a month","silver"],["vlb_fol1","📈","Most Followed This Month","Most new followers in your district in a month","silver"]]],
          ["life","Check-ins", [["v_ci100","💯","Hundred Club","100 check-ins","bronze"],["v_ci1000","🏛️","Thousand Nights","1,000 check-ins","silver"],["v_ci5000","🗿","Island Landmark","5,000 check-ins","gold"],["v_ci10000","👑","Cyprus Classic","10,000 check-ins","legend"]]],
          ["life","Verified stays", [["vs_100","🛎️","Worth Staying For","100 verified stays","bronze"],["vs_1000","🏨","A Place to Stay","1,000 verified stays","silver"],["vs_5000","🌴","Island Hangout","5,000 verified stays","gold"]]],
          ["life","Regulars", [["vl_reg100","🤝","Loyal Following","100 different people have been Regulars","silver"],["vl_reg500","🏘️","Community Hub","500 different people have been Regulars","gold"],["vl_reg1000","🏝️","Island Home","1,000 different people have been Regulars","legend"]]],
          ["life","Reviews and fans", [["v_rev10","💬","Talked About","10 reviews","bronze"],["v_rev50","📣","Word of Mouth","50 reviews","silver"],["v_rev250","💖","Much Loved","250 reviews","gold"],["v_fol25","❤️","Fan Club","25 followers","bronze"],["v_fol100","💞","Big Following","100 followers","silver"],["v_fol500","🌍","Island Favourite","500 followers","gold"],["v_fol1000","💫","Island Icon","1,000 followers","legend"]]],
          ["life","Shows hosted", [["vl_host25","🎤","The Stage Is Set","25 shows with an act","bronze"],["vl_host100","🎸","Live Music Venue","100 shows with an act","silver"],["vl_host500","🏟️","Island Stage","500 shows with an act","gold"]]],
          ["life","Leaderboard titles", [["vl_lb3","👑","Reigning Champion","District Champion in 3 different months","gold"],["vl_lb12","🏰","Dynasty","District Champion in 12 different months","legend"]]],
          ["life","Bar of the Month and Year wins", [["v_bom3","🌟","Hall of Fame","Win Bar of the Month 3 times","gold"],["v_bom12","📅","A Year of Wins","Win Bar of the Month 12 times (a year’s worth)","gold"],["v_bom30","👑","Island Royalty","Win Bar of the Month 30 times","legend"],["v_boy3","🏰","Triple Crown","Win Bar of the Year 3 times","legend"]]]],
  act: [["month","Busy show nights", [["a_busy10","🔥","Busy Night","10 verified stays at the bar on one of your show nights","bronze"],["a_busy25","🎉","Packed House","25 verified stays on one show night","silver"],["a_busy50","🚀","Rammed","50 verified stays on one show night","gold"]]],
        ["month","Crowds at one show", [["a_show10","🎤","Full Room","10 people going to one show","bronze"],["a_show25","🎸","Packed Out","25 people going to one show","silver"],["a_show50","🌟","Headliner","50 people going to one show","gold"]]],
        ["month","Your month", [["am_going25","📅","Busy Month","25 people going to your shows in one month","bronze"],["a_month100","🗓️","Month of Gigs","100 people going in one month","silver"],["a_month250","🚌","On Tour","250 people going in one month","gold"],["am_att50","👏","Big Month","50 verified stays on your show nights in one month","silver"]]],
        ["month","Buzz this month", [["am_rev5","🗨️","Buzzing","5 reviews in one month","bronze"],["am_rev20","📣","Talk of the Town","20 reviews in one month","silver"],["am_fol10","✨","Rising Star","10 new followers in one month","bronze"],["am_fol50","📈","Trending","50 new followers in one month","silver"]]],
        ["month","Fans this month", [["am_fans5","🔁","Repeat Crowd","5 people came to 2 or more of your shows in one month","bronze"],["am_fans20","🫶","Loyal Crowd","20 people came to 2 or more of your shows in one month","silver"]]],
        ["month","Leaderboards", [["alb_i10","🔟","Top Ten Act","Finish a month in the island’s top 10 acts for points","bronze"],["alb_i3","🥉","Podium Act","Finish a month in the top 3 acts","silver"],["alb_i1","🥇","Act of the Month","Finish a month as the top act on the island","gold"],["alb_go1","👥","Biggest Crowds","Most people going to your shows in a month","silver"]]],
        ["month","Gigs this month", [["am_gig4","🎶","Weekly Slot","4 shows in one month","bronze"],["am_gig12","🥁","Gigging Machine","12 shows in one month","silver"]]],
        ["life","Live crowds", [["a_att50","👏","Crowd Pleaser","100 verified stays on your show nights","bronze"],["a_att500","👑","Island Famous","500 verified stays on your show nights","gold"],["a_att2000","🌋","Living Legend","2,000 verified stays on your show nights","legend"]]],
        ["life","Reviews and fans", [["a_rev10","💬","Talked About","10 reviews","bronze"],["a_rev50","📣","Word of Mouth","50 reviews","silver"],["a_rev250","💖","Much Loved","250 reviews","gold"],["a_fol25","❤️","Fan Club","25 followers","bronze"],["a_fol100","💞","Big Following","100 followers","silver"],["a_fol500","🌍","Island Favourite","500 followers","gold"],["a_fol1000","💫","Island Icon","1,000 followers","legend"]]],
        ["life","Superfans", [["al_super10","💜","Fan Base","10 people have seen you on 5 or more nights","silver"],["al_super50","🔥","Cult Following","50 superfans","gold"],["al_super250","🌋","Island Phenomenon","250 superfans","legend"]]],
        ["life","Leaderboard titles", [["al_lb3","📀","Chart Topper","Act of the Month 3 times","gold"],["al_lb12","🎖️","Island Headliner","Act of the Month 12 times","legend"]]],
        ["life","Shows played", [["al_gig10","🚐","On the Circuit","10 shows","bronze"],["al_gig50","🎙️","Seasoned Pro","50 shows","silver"],["al_gig200","🏝️","Island Veteran","200 shows","gold"]]]]
};
const BIZ_REPEAT = new Set();
const BIZ_ACH_BY = {}; for(const kind in BIZ_ACH) for(const [per, , list] of BIZ_ACH[kind]) for(const [code, icon, name, desc, tier] of list){ BIZ_ACH_BY[code] = {code, icon, name, desc, tier, per}; if(per==="month") BIZ_REPEAT.add(code); }
const BIZ_WAYS = {venue:[["Someone checks in","1"],["They confirm they stayed (a verified stay)","+2"],["Someone reviews you","5"],["Someone says they’re going to one of your shows","1"],["Someone follows you","1"],["Someone adds you to their favourites","2"],["You unlock a repeatable achievement","10 to 100"],["You unlock a one-time (lifetime) achievement","25 to 250"]],
  act:[["Someone says they’re going to your show","1"],["Someone has a verified stay at the bar on your show night","2"],["Someone reviews you","5"],["Someone follows you","1"],["Someone adds you to their favourites","2"],["You unlock a repeatable achievement","10 to 100"],["You unlock a one-time (lifetime) achievement","25 to 250"]]};
const bizLevelOf = (pts, kind) => levelCalc(pts, BIZ_NAMES, LV_BASE[kind] || LV_BASE.venue);
s.bizp = {};
async function loadBizProfile(kind, id){
  const key = kind + ":" + id; if(!sb) return;
  s.bizp[key] = Object.assign(s.bizp[key] || {}, {loading:true, at:Date.now()});
  const {data, error} = await sb.rpc("biz_profile", {p_kind:kind, p_target:id});
  s.bizp[key] = {d: error ? null : data, at:Date.now()}; render(true);
}
// Highlighted shows (087): bought with business points, shown with an outline in the Events list
const HL = new Set();
async function loadHighlights(){ if(!sb) return; const {data, error} = await sb.from("event_highlights").select("event_id"); if(error) return; HL.clear(); (data || []).forEach(r=>HL.add(r.event_id)); render(true); }
function hlRow(e){
  if(HL.has(e.id)) return `<span class="muted">✨ Highlighted in the Events list until it’s over</span>`;
  return `<span class="chips"><button data-bx="hl" data-v="${e.id}">✨ Highlight it (100 points)</button></span>`;
}
// Thank your Regulars (087): send this month's and last month's Regulars bonus points from the bar's own points
s.thanks = {}; s.thanksLoading = {}; s.thanksForm = {};
/* ===== Closed periods (088): a single closed day, or a close-and-return range, set by the owner ===== */
const clTxt = c => c.from===c.to ? `Closed on ${fmtLong(c.from)}` : `Closed from ${fmtLong(c.from)}, back open on ${fmtLong(addDays(c.to, 1))}`;
async function loadClosures(){
  if(!sb) return;
  const {data, error} = await sb.from("closures").select("id,kind,target,from_date,to_date,note").gte("to_date", addDays(TODAY, -1)).order("from_date");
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
  if(!x){ if(sb && !s.thanksLoading[k]){ s.thanksLoading[k] = true; sb.rpc("thanks_info", {p_venue:k}).then(({data})=>{ s.thanks[k] = data || {regulars:0}; s.thanksLoading[k] = false; render(true); }); } return ""; }
  const f = s.thanksForm[k] || (s.thanksForm[k] = {each:10, msg:"", err:"", busy:false}), n = +x.regulars || 0, bp = bizP("venue", k), bal = bp ? +bp.balance || 0 : null;
  const next = x.next && new Date(x.next) > new Date() ? new Date(x.next).toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"short"}) : null;
  const body = !n ? `<p class="muted">You don’t have any Regulars yet. A Regular is someone with verified stays on 3 different nights, each within 30 days of the last, who keeps coming back at least once every 30 days. Once you have some, you can thank them here with bonus points.</p>`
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
  if(!x || (!x.loading && Date.now() - x.at > 120000)){ loadBizProfile(kind, id); return null; }
  return x.d || null;
}
// Public: banner ribbon, level and featured awards; every other award behind "All awards"
function bizLevelCard(kind, id){
  const d = bizP(kind, id); if(!d || !(+d.points)) return "";
  const lv = bizLevelOf(+d.points, kind), won = Object.keys(d.unlocked || {}).filter(c=>BIZ_ACH_BY[c]);
  const TR = {legend:4, gold:3, silver:2, bronze:1};
  let feat = (d.featured || []).filter(c=>(BIZ_ACH_BY[c] && won.includes(c)) || /^(lvl|bom|boy):/.test(c));
  if(!feat.length && won.length) feat = [won.slice().sort((x,y)=>TR[BIZ_ACH_BY[y].tier] - TR[BIZ_ACH_BY[x].tier])[0]];
  const rest = won.filter(c=>!feat.includes(c));
  const chip = c => { if(!BIZ_ACH_BY[c]){ const b = badgeInfo(c); return b ? `<li class="tag t-gold" title="${b.desc}"><span aria-hidden="true">${b.icon}</span> ${b.name}</li>` : ""; } const a = BIZ_ACH_BY[c], r = (d.repeats || {})[c]; return `<li class="tag t-${a.tier}" title="${a.desc}${r ? ` (${r[0]} times, ${repWhen(c, r[1])})` : ""}"><span aria-hidden="true">${a.icon}</span> ${a.name}${repTxt(c, d.repeats, true)}</li>`; };
  return `${bizBanner(d.banner, d.repeats || {}, false, kind)}<div class="card biz-lv"><p style="margin:0"><span class="ach-lvn" aria-hidden="true">${lv.level}</span> <b>Level ${lv.level}: ${lv.title}</b> <span class="muted">· ${d.points} points from people who go here</span></p>
    ${feat.length ? `<ul class="biz-won biz-feat">${feat.map(chip).join("")}</ul>` : ""}
    ${rest.length ? `<details class="ach-st"><summary>All awards (${won.length})</summary><ul class="biz-won">${rest.map(chip).join("")}</ul></details>` : ""}</div>`;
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
  return `<div class="bban${mini ? " mini" : ""} bban-${b}"><span aria-hidden="true">${BIZ_BANNERS[b][0]}</span> ${BIZ_BANNERS[b][1]}${r ? `<span class="bban-rep">${timesTxt(c, r[0])} · ${repWhen(c, r[1])}</span>` : ""}</div>`; };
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
function bizShopCard(kind, id){
  const d = bizP(kind, id); if(!d || !d.can_buy) return "";
  const bal = +d.balance || 0, owned = d.owned || [], has = it => owned.includes(it), won = d.unlocked || {};
  const slots = 1 + owned.filter(x=>x.startsWith("slot:")).length;
  const unl = Object.keys(won).filter(c=>BIZ_ACH_BY[c]);
  const chosen = (d.chosen && d.chosen.length ? d.chosen : d.featured || []).filter(c=>won[c] || /^(lvl|bom|boy):/.test(c));
  const extraB = bizBadgeChoices(kind, id, d);
  const buy = (it, name, price) => bal >= price ? `<button data-bshop="buy" data-v="${it}" data-p="${price}" data-n="${esc(name)}">Buy for ${price} points</button>` : `<button disabled aria-disabled="true">${price} points</button><span class="ach-m">${price - bal} more needed</span>`;
  const slotRows = BIZ_SLOTS.map(([it, name, price], i)=>`<li class="shop-row"><span class="shop-pv" aria-hidden="true">🎖️</span><span class="shop-tx"><b>${name}</b><span class="ach-m">Shows one more award on your page and in the ${kind==="venue" ? "Bars" : "Acts"} list</span></span><span class="shop-act">${has(it) ? `<span class="tag">✓ Yours</span>` : i && !has(BIZ_SLOTS[i-1][0]) ? `<span class="ach-m">Buy the slot before first</span>` : buy(it, name, price)}</span></li>`).join("");
  const banRows = Object.keys(BIZ_BAN_PRICE[kind]).map(b=>{ const it = "ban:" + b, price = BIZ_BAN_PRICE[kind][b], need = banAch(kind, b), ok = won[need];
    return `<li class="shop-row"><span class="shop-pv">${bizBanner(b, null, true, kind)}</span><span class="shop-tx"><b>${BIZ_BANNERS[b][1]} banner</b><span class="ach-m">${ok ? "You’ve unlocked " + BIZ_ACH_BY[need].name : "Unlock " + BIZ_ACH_BY[need].name + " first (" + (BIZ_ACH_BY[need].desc[0].toLowerCase() + BIZ_ACH_BY[need].desc.slice(1)) + ")"}</span></span><span class="shop-act">${has(it) ? (d.banner===b ? `<span class="tag">✓ Showing</span>` : `<span class="tag">✓ Yours</span>`) : ok ? buy(it, BIZ_BANNERS[b][1] + " banner", price) : `<span class="tag">🔒 ${price} points</span>`}</span></li>`; }).join("");
  const opts = sel => `<option value="">None</option>` + unl.map(c=>`<option value="${c}"${c===sel?" selected":""}>${BIZ_ACH_BY[c].icon} ${BIZ_ACH_BY[c].name}</option>`).join("") + extraB.map(c=>{ const b = badgeInfo(c); return `<option value="${c}"${c===sel?" selected":""}>${b.icon} ${b.name}</option>`; }).join("");
  const ownBans = owned.filter(x=>x.startsWith("ban:")).map(x=>x.slice(4)).filter(b=>BIZ_BANNERS[b]);
  const show = `<div class="ach-badge">${unl.length || extraB.length ? Array.from({length:slots}, (_, i)=>`<label for="bfe${i}"><b>Featured award ${i+1}</b></label><select id="bfe${i}" data-bfe>${opts(chosen[i] || "")}</select>`).join("") : `<p class="muted">Unlock an achievement to feature it here.</p>`}
    ${ownBans.length ? `<label for="bban-sel"><b>Banner</b></label><select id="bban-sel" data-bban><option value="">No banner</option>${ownBans.map(b=>`<option value="${b}"${b===d.banner?" selected":""}>${BIZ_BANNERS[b][0]} ${BIZ_BANNERS[b][1]}</option>`).join("")}</select>` : ""}
    ${unl.length || ownBans.length ? `<button class="cta" data-bshop="save">Save what’s shown</button>` : ""}</div>`;
  const dsl = 5 + owned.filter(x=>x.startsWith("dslot:")).length, nx = dsl + 1, nxp = 50 * (nx - 4);
  const dealSlots = kind!=="venue" ? "" : `<h4 class="ach-g">Deal slots</h4><p class="muted">You can run up to <b>${dsl} deals</b> at once (running or coming up). Buy one more slot at a time, up to 20. Each slot costs a little more than the last.</p><ul class="shop"><li class="shop-row"><span class="shop-pv" aria-hidden="true">🏷️</span><span class="shop-tx"><b>${nx <= 20 ? `Deal slot ${nx}` : "All 20 deal slots"}</b><span class="ach-m">${nx <= 20 ? `Run ${nx} deals at once. Yours for good.${nx < 20 ? ` The one after costs ${50 * (nx - 3)} points.` : " This is the last one."}` : "You have the most deal slots there are."}</span></span><span class="shop-act">${nx <= 20 ? buy("dslot:" + nx, "deal slot " + nx, nxp) : `<span class="tag">✓ 20 of 20</span>`}</span></li></ul>`;
  const hlInfo = `<h4 class="ach-g">Highlight a show</h4><p class="muted">Make one upcoming ${kind==="venue" ? "show or event" : "show"} stand out in the Events list with a glowing outline and a “✨ Highlighted” label, until it’s over. 100 points each, up to 3 at a time. It changes how it looks, not where it’s listed. Use the ✨ button next to a show under “Coming up in the next 7 days”.</p>`;
  return foldCard("dash:bizshop:" + kind, `🛍 Business shop (${bal.toLocaleString("en-GB")} points to spend)`, false, `
    <p class="muted">Spend the points your customers earn you. Spending never lowers your level. Points have no cash value.</p>
    <h4 class="ach-g">What’s shown on your page</h4>${show}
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
  if(!d) return `<div class="card"><h3>🏅 Level and achievements</h3><p class="muted" role="status">Loading…</p></div>`;
  const pts = +d.points || 0, lv = bizLevelOf(pts, kind), pct = lv.next ? Math.round(100 * (pts - lv.from) / (lv.next[0] - lv.from)) : 100;
  const won = Object.keys(d.unlocked || {}).filter(c=>BIZ_ACH_BY[c]).length, total = Object.keys(BIZ_ACH_BY).filter(c=>c[0]===(kind==="venue" ? "v" : "a")).length;
  return foldCard("dash:bizach:" + kind, `🏅 Level ${lv.level}: ${lv.title}`, true, `
    <div class="ach-lvl"><span class="ach-lvn" aria-hidden="true">${lv.level}</span><div style="flex:1"><b>${pts.toLocaleString("en-GB")} points</b>${d.week ? ` <span class="muted">(+${d.week} in the last 7 days)</span>` : ""}
      <span class="ach-bar" role="progressbar" aria-label="Progress to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></span>
      <span class="ach-m">${(lv.next[0] - pts).toLocaleString("en-GB")} more to reach Level ${lv.level + 1}: ${lv.next[1]}</span></div></div>
    <p class="muted">Your level and awards show on your public page. They grow from what your customers do, never from your own visits, so they show people this is a place${kind==="act" ? " (and an act)" : ""} worth going to.</p>
    <details class="ach-st"><summary>How you earn points</summary><ul style="padding-left:18px;margin:8px 0">${BIZ_WAYS[kind].map(([w,n])=>`<li>${w}: <b>${n}</b></li>`).join("")}</ul><p class="muted">Each person counts once per night for check-ins and once per show for going.</p></details>
    ${foldBox("bach-all-" + kind, true, `<h3 class="ach-sec">🏆 Achievements <span class="muted ach-cnt">${won} of ${total}</span></h3>`, achSections(BIZ_ACH[kind], x=>bizTile(BIZ_ACH_BY[x[0]], d), c=>!!(d.unlocked || {})[c], "bach-" + kind, {month:"Earned again and again: busy nights and single shows every time they happen, monthly awards every month, Bar of the Year every year. The count shows how often.", life:"Earned once, for your all-time totals."}), "ach-top")}`);
}

/* ===== Sounds, vibration and confetti =====
   Little rewards for checking in, verified stays, reviews, achievements and levelling up.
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
function fxConfetti(theme, icons, count){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = document.createElement("canvas"), W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute("aria-hidden", "true");
  cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.appendChild(cv); const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const cols = FX_COLORS[theme] || FX_COLORS.gold, P = [];
  for(let i = 0; i < count; i++){ const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 9, ic = icons && icons.length && Math.random() < 0.12;
    P.push({x:W/2 + (Math.random() - 0.5) * 40, y:H * 0.38, vx:Math.cos(a) * sp, vy:Math.sin(a) * sp - 6, r:Math.random() * 6, vr:(Math.random() - 0.5) * 0.3,
      w:6 + Math.random() * 6, h:4 + Math.random() * 5, c:cols[i % cols.length], round:Math.random() < 0.3, ic:ic ? icons[i % icons.length] : null}); }
  const t0 = performance.now(), life = 2800;
  (function step(now){
    const k = (now - t0) / life; g.clearRect(0, 0, W, H);
    if(k >= 1){ cv.remove(); return; }
    g.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
    P.forEach(p=>{ p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r);
      if(p.ic){ g.font = "22px serif"; g.textAlign = "center"; g.fillText(p.ic, 0, 0); }
      else { g.fillStyle = p.c; if(p.round){ g.beginPath(); g.arc(0, 0, p.w / 2, 0, Math.PI * 2); g.fill(); } else g.fillRect(-p.w/2, -p.h/2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); }
      g.restore(); });
    requestAnimationFrame(step);
  })(t0);
}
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
  if(P.StatusBar){ try{ P.StatusBar.setStyle({style:"DARK"}); P.StatusBar.setBackgroundColor({color:"#0B0A10"}); }catch(err){} }
}
/* ===== Offline message (website and app) ===== */
function offlineBar(){
  let el = document.getElementById("offbar");
  if(navigator.onLine){ if(el) el.remove(); return; }
  if(el) return; el = document.createElement("div"); el.id = "offbar"; el.setAttribute("role", "status");
  el.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:9998;background:#2a1f3d;color:#fff;border:1px solid #F2A541;border-radius:14px;padding:10px 14px;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.5)";
  el.innerHTML = "📶 <b>You’re offline.</b> No signal here? Things you’ve already opened still show. Check-ins, reviews and points will work again once you’re back online.";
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
  const {data} = await sb.rpc("friend_review_ids");
  s.frRev = new Set((data || []).map(x=>typeof x==="string" ? x : x.friend_review_ids));
}
function allRevHtml(){
  const a = s.allRev, isV = a.kind==="venue", name = isV ? (bars[a.key]||{}).name : (acts.find(x=>x.id===a.key)||{}).name;
  const list = (isV ? vRev(a.key) : aRev(a.key)).slice().sort(newest), fr = a.who==="friends";
  let body;
  if(fr && !s.acct) body = `<p class="muted">Sign in to see reviews from your friends.</p>`;
  else if(fr && !s.frRev) body = `<p class="muted">Loading your friends’ reviews…</p>`;
  else { const rows = fr ? list.filter(r=>s.frRev.has(r.id)) : list;
    body = rows.length ? `<p class="muted">${rows.length} ${rows.length===1 ? "review" : "reviews"}, newest first.</p>` + rows.map(reviewHtml).join("")
      : `<p class="muted">${fr ? "None of your friends have reviewed here yet. Add friends from their trophy page (tap a name on the leaderboard)." : "No reviews yet."}</p>`; }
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
  if(w && s.allRev){ s.allRev.who = w.dataset.arwho; if(s.allRev.who==="friends" && !s.frRev && s.acct){ render(true); await loadFriendRevs(); } render(true); return; }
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
async function loadFriends(){ if(!sb || !s.acct){ s.friends = null; return; } const {data, error} = await sb.rpc("my_friends"); s.friends = error ? {friends:[], incoming:[], sent:[]} : data; render(true); }
function friendsCard(){
  if(!s.acct) return "";
  const f = s.friends; if(!f){ loadFriends(); s.friends = {loading:true}; }
  if(!f || f.loading) return `<div class="card"><h3>🤝 Friends</h3><p class="muted">Loading…</p></div>`;
  const inc = f.incoming || [], fr = f.friends || [], sent = f.sent || [];
  const nm = x => `<button class="lnk" data-member="${esc(x.name)}">${nameFr(esc(x.name), x.frame, x.style)}</button>`;
  return `<div class="card"><h3>🤝 Friends${inc.length ? ` (${inc.length} new request${inc.length===1?"":"s"})` : ` (${fr.length})`}</h3>
    ${inc.length ? `<h4>Friend requests</h4>${inc.map(x=>`<div class="row"><span><b>${whoNm(x.name)}</b> wants to be friends</span><span class="chips"><button class="cta" data-frq="accept" data-n="${esc(x.name)}">✓ Accept</button><button data-frq="decline" data-n="${esc(x.name)}">Decline</button></span></div>`).join("")}` : ""}
    ${fr.length ? `<h4>Your friends</h4><p>${fr.map(nm).join(" · ")}</p>` : `<p class="muted">No friends yet. Open someone’s trophy page (tap their name on the leaderboard or a review) and tap 👋 Add friend. They need to accept.</p>`}
    ${sent.length ? `<p class="muted">Waiting for: ${sent.map(x=>whoNm(x.name, {nolevel:true})).join(", ")}</p>` : ""}
    <label for="fr-add"><b>Add a friend by display name</b></label><div class="row" style="gap:8px"><input id="fr-add" autocomplete="off" maxlength="30" placeholder="Their display name"><button data-frq="add">Send request</button></div>
    <p class="muted">Friends see each other on the Friends leaderboard and can send each other night plans. Nobody sees where you go.</p></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-frq]"); if(!b) return;
  const act = b.dataset.frq, name = act==="add" ? (document.getElementById("fr-add")||{}).value || "" : b.dataset.n;
  if(!name.trim()) return; b.disabled = true;
  const r = await friendAct(act, name.trim());
  if(r && act==="add") toolNote("Friends", r==="friends" ? `You and ${name.trim()} are now friends.` : `Friend request sent to ${name.trim()}. They’ll see it in their notifications.`);
  await loadFriends();
});
function planSendHtml(p){
  const fr = s.friends && s.friends.friends; if(!s.friends){ loadFriends(); return ""; }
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
  return out;
}
async function loadMyCols(){ if(!sb || !s.acct || !s.acct.username) return; const {data} = await sb.rpc("public_profile", {p_name:s.acct.username}); s.myCols = (data && data.collectibles) || []; s.myLb = (data && data.lb) || []; s.myHof = +(data && data.hof) || 0; render(true); }

/* ===== Business looks (108): name colours, frames and a tagline for bars and acts, at 10 times the member price ===== */
s.bwins = {};
async function loadBizWins(id, kind){
  kind = kind || "venue"; const key = kind==="venue" ? id : kind + ":" + id;
  if(!sb || s.bwins[key]) return; s.bwins[key] = [];
  const none = Promise.resolve({data:[]});
  const [m, y, l] = await Promise.all([kind==="venue" ? sb.from("bom_winners").select("month").eq("venue_id", id) : none, kind==="venue" ? sb.from("boy_winners").select("year").eq("venue_id", id) : none,
    sb.from("lb_awards").select("code,month").eq("kind", kind).eq("target", id)]);
  s.bwins[key] = [...((m.data || []).map(x=>"bom:" + String(x.month).slice(0, 7))), ...((y.data || []).map(x=>"boy:" + x.year)),
    ...((l.data || []).filter(x=>/^(d1|i1|ci1|fol1|go1)(_p[23])?$/.test(x.code)).sort((a,b)=>a.month<b.month?1:-1).map(x=>"lb:" + x.code + ":" + String(x.month).slice(0, 7)))]; render(true);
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
  const tiers = STYLE_TIERS.map(([tk, title])=>{ const cs = STYLE_CAT.filter(c=>c.tier===tk);
    return foldCard("dash:blook:" + tk, `${title} <span class="muted">· ${(Math.min(...cs.map(c=>c.price))*10).toLocaleString("en-GB")} to ${(Math.max(...cs.map(c=>c.fprice))*10).toLocaleString("en-GB")} points</span>`, false,
      `<h4 class="ach-g">Name colours</h4><ul class="shop">${cs.map(c=>row("name:" + c.n, NAME_STYLES[c.n][0], c.price*10, nameSt(nm, c.n), "style", c.n, f.st)).join("")}</ul><h4 class="ach-g">Frames</h4><ul class="shop">${cs.map(c=>row("frame:" + c.f, FRAMES[c.f], c.fprice*10, nameFr(nm, c.f), "frame", c.f, f.fr)).join("")}</ul>`); }).join("");
  return foldCard("dash:blook:tagline", "✍️ Tagline · 3,000 points", false, tag) + tiers;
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
    const steps = ["📍  Tap Check in to say you’re here", "⏱  Stay 30 minutes and confirm", "⭐  Earn points, unlock perks and become a Regular"];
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
    w.document.write(`<!DOCTYPE html><title>Cyprus Nights poster</title><style>@page{size:${st.fmt==="a5" ? "A5" : "A6"};margin:0}html,body{margin:0}img{width:100%;height:auto;display:block}</style><img src="${st.url}" alt="${esc(f.label)}" onload="setTimeout(()=>{focus();print()},200)">`);
    w.document.close();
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
    if(["add","deals","stats"].includes(go)){ openTool(go); return; }
    if(go==="share"){ s.ui.shimg = {key:kind + ":" + id, kind, id, fmt:"story", url:null, busy:true}; render(true); makeShareImg(); return; }
    if(go==="poster") s.fold["poster:" + id] = true;
    render(true);
    const el = go==="poster" ? document.querySelector(`[data-fold="poster:${CSS.escape(id)}"]`) : (document.querySelector("[data-bshop]") || {closest:()=>null}).closest(".card, details");
    if(el) el.scrollIntoView({block:"start"});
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
const SHUT_SEL = '[data-vpop="later"],[data-clf="close"],[data-shut],[data-arclose],[data-reclose],[data-dirno],[data-ach="close"],[data-achsh="close"],[data-gh="close"],[data-ky="close"],[data-rcsh="close"],[data-rp="close"],[data-fb="later"],[data-tour="done"],[data-un="cancel"],[data-cc="cancel"],[data-rev="close"],[data-wel="skip"],[data-wel="done"]';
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
