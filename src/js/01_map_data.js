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
const MAPD = {state:"idle", ocean:null, island:{}, reg:{}};
// Close-up streets and buildings, one file pair per town area, fetched only when you zoom in there
const REGIONS = {paphos:[32.31,34.70,32.53,34.91], limassol:[32.97,34.635,33.14,34.735], larnaca:[33.575,34.875,33.665,34.965], nicosia:[33.30,35.115,33.42,35.20], ayianapa:[33.92,34.965,34.09,35.06]};
const regBox = r => { const [w,s,e,n] = REGIONS[r]; return [wX(w), wY(n), wX(e), wY(s)]; }; // world x0,y0,x1,y1
const ROADSTYLE = {f:["#38334C",1.5,.6,.5], v:["#3A364E",4,.8,.25], U:["#48435F",7,1,.1], R:["#4B4666",7,1,.08], p:["#4B4666",5,1,.2], "3":["#5E5880",9,1.2,.03], S:["#756F9B",11,1.3,.004], P:["#A28D6A",14,1.5,0], T:["#B8975A",16,1.7,0], M:["#D1A24C",18,2,0]};
const ROADORDER = ["f","v","U","R","p","3","S","P","T","M"];
function pathOf(lines){ const p = new Path2D(); for(const a of lines){ let x=0, y=0; for(let i=0;i<a.length;i+=2){ x += a[i]; y += a[i+1]; if(i) p.lineTo(x*COSP,-y); else p.moveTo(x*COSP,-y); } } return p; }
async function loadMap(){
  if(MAPD.state!=="idle") return;
  MAPD.state = "loading";
  try{
    const get = async n => { const r = await fetch("data/"+n); if(!r.ok) throw new Error(n); return r.json(); };
    const [oc, ri] = await Promise.all(["ocean.json","roads_island.json"].map(get));
    const op = new Path2D(); let ex0=1e9, ey0=1e9, ex1=-1e9, ey1=-1e9;
    for(const r of oc){ let x=0, y=0; for(let i=0;i<r.length;i+=2){ x += r[i]; y += r[i+1]; if(i) op.lineTo(x*COSP,-y); else op.moveTo(x*COSP,-y); ex0 = Math.min(ex0,x*COSP); ex1 = Math.max(ex1,x*COSP); ey0 = Math.min(ey0,-y); ey1 = Math.max(ey1,-y); } op.closePath(); }
    MAPD.ocean = op; MAPD.ext = [ex0,ey0,ex1,ey1];
    const ig = {}, im = {m:"M", T:"T", p:"P", s:"S"};
    ri.forEach(([c,a])=>{ (ig[im[c]] = ig[im[c]] || []).push(a); });
    for(const c in ig) MAPD.island[c] = pathOf(ig[c]);
    MAPD.state = "ready";
  }catch(err){ if(MAPD.state!=="ready") MAPD.state = "error"; }
  drawMap();
  const m = document.getElementById("mapstatus"); if(m) m.textContent = mapStatusText();
}
const mapFile = async n => { const r = await fetch("data/"+n); if(!r.ok) throw new Error(n); return r.json(); };
async function loadRegion(name){
  const R = MAPD.reg[name] = {state:"loading", roads:{}, bn:0, bld:""};
  try{
    const pg = {}; (await mapFile("roads_"+name+".json")).forEach(([c,a])=>{ (pg[c] = pg[c] || []).push(a); });
    for(const c in pg) R.roads[c] = pathOf(pg[c]);
    R.state = "ready";
  }catch(err){ R.state = "error"; }
  drawMap();
}
// The buildings are the biggest files, so they wait until you're close enough to see them (BLD_SC)
const BLD_SC = 0.15;
async function loadBuildings(R, name){
  R.bld = "loading";
  try{
    const bp = await mapFile("bld_"+name+".json");
    let total = 0; bp.forEach(b=>{ total += b.length; });
    const pts = new Float32Array(total), st = new Uint32Array(bp.length+1), bb = new Float32Array(bp.length*4);
    let o = 0;
    bp.forEach((b,k)=>{
      st[k] = o; let x=0, y=0, x0=1e9, y0=1e9, x1=-1e9, y1=-1e9;
      for(let i=0;i<b.length;i+=2){ x += b[i]; y += b[i+1]; const X = x*COSP, Y = -y; pts[o++] = X; pts[o++] = Y; if(X<x0) x0=X; if(X>x1) x1=X; if(Y<y0) y0=Y; if(Y>y1) y1=Y; }
      bb[k*4] = x0; bb[k*4+1] = y0; bb[k*4+2] = x1; bb[k*4+3] = y1;
    });
    st[bp.length] = o; Object.assign(R, {bpts:pts, bstart:st, bbox:bb, bn:bp.length, bld:"ready"});
  }catch(err){ R.bld = "error"; }
  drawMap();
}
const mapStatusText = () => MAPD.state==="ready" ? "Real streets and buildings are loaded. Zoom in to see them." : MAPD.state==="error" ? "The map files couldn’t be loaded, so only the pins are shown." : "Loading streets and buildings…";
// ----- hours -----
const HRS = {}; // opening hours per weekday (index 0 is Sunday)
// A day is null (closed), [open, close] (one opening) or [[o,c],[o2,c2],…] (split day, e.g. lunch and evening).
// Minutes from that day's midnight; close may pass 1440. Always read days through dayRanges().
const dayRanges = x => !Array.isArray(x) || !x.length ? [] : Array.isArray(x[0]) ? x.filter(r=>Array.isArray(r) && r.length===2) : x.length===2 ? [x] : [];
// Hours from the database: a list of 7 days, or nothing. Anything else is ignored: one bad row must never stop the map for everyone.
const weekOf = h => Array.isArray(h) && h.length===7 ? h : null;
const dayStore = rs => !rs.length ? null : rs.length===1 ? [rs[0][0], rs[0][1]] : rs.map(r=>[r[0], r[1]]); // HRS: from the database
const CLOSED = {}; // closed periods per bar or taxi firm (088), loaded from the database
const isoPrev = iso => { const d = new Date(iso+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()-1); return d.toISOString().slice(0,10); };
const closedOn = (k, iso) => (CLOSED[k] || []).some(c=>iso>=c.from && iso<=c.to);
function openState(k, iso, min){
  const w = HRS[k]; if(!w) return closedOn(k, iso) ? "closed" : "unknown";
  const d = new Date(iso+"T12:00:00").getDay();
  if(!closedOn(k, iso) && dayRanges(w[d]).some(a=>min>=a[0] && min<a[1])) return "open";
  if(!closedOn(k, isoPrev(iso)) && dayRanges(w[(d+6)%7]).some(p=>p[1]>1440 && min+1440<p[1])) return "open";
  return "closed";
}
const STATE_TXT = {open:"Open", closed:"Closed", unknown:"Opening hours not published"};
/* ===== Bars, acts and shows: all loaded from the Supabase database ===== */
const DISTS = ["Paphos","Limassol","Larnaca","Nicosia","Ayia Napa"];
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
// Text from the database is escaped once here, so the screens can show it as it is.
// bio = the owner's own words, once a place is claimed; about = the description we found for a place nobody has claimed yet.
// Both show under "About" (aboutCard). A place with neither says what kind of place it is, never "Bar in …" for a restaurant.
// bioDb is exactly what the database holds (not escaped: never print it without esc()), for the profile editor.
function venueEntry(v){
  const lines = (v.hours_lines || []).filter(Boolean), claimed = !!v.claimed_by;
  return {test:!!v.test_only, evOnly:v.kind==="event_venue", kind:KINDS[v.kind] ? v.kind : "bar", tags:v.kind==="hotel" && !(v.tags || []).includes("hotel_bar") ? (v.tags || []).concat("hotel_bar") : (v.tags || []), name:esc(v.name), area:esc(v.area || (v.district ? v.district + " district" : "Cyprus")), dist:v.district, seed:!!v.seed, phone:esc(v.phone || ""), site:v.website || "", claimedBy:v.claimed_by,
    source: esc(v.source || ""), // as the database has it; people read srcTxt(source)
    hours: lines.length ? lines.map(esc) : null, hoursNote: esc(v.hours_note || ""), book: /^https:\/\//.test(v.booking_url || "") ? esc(v.booking_url) : "",
    ...bioEntry(v.bio, claimed), phoneShown: claimed && !!v.phone, pic: picOk(v.pic_url) ? v.pic_url : "", banner: picOk(v.banner_url) ? v.banner_url : "", links: cleanLinks(v.links).length ? cleanLinks(v.links) : cleanLinks([v.website])};
}
function bioEntry(bio, claimed){ const t = esc((bio || "").trim()); return {bio:claimed ? t : "", about:claimed ? "" : t, bioDb:bio===undefined ? null : bio || ""}; }
const putBio = (k, bio) => { if(bars[k] && bars[k].bioDb===null) Object.assign(bars[k], bioEntry(bio, !!bars[k].claimedBy)); };
// One place's description, for a page or form that's opened before all of them are here
async function loadBio(k){
  const {data, error} = await sb.from("venues").select("id,bio").eq("id", k).maybeSingle(); if(error) return false;
  putBio(k, data ? data.bio : null);
}
// All of them, after the lists are on screen, and into the copy on the phone. If it fails, each page asks for its own (loadBio) and
// the next open tries again. A place that isn't in the answer (hidden from this person) stays "not here yet".
function wantBios(n = 0, wait = 20000){ // after a failure: three more times, a bit later each time
  if(BAR_KEYS.some(k=>bars[k].bioDb===null)) once("bios", ()=>loadBios()).then(r=>{ if(r===false && n < 3) setTimeout(()=>wantBios(n + 1, wait), wait * (n + 1)); });
}
async function loadBios(){
  // The website's copy may only fill in lists that came from there: it can be hours old, and what changed since came with its description
  const f = readyAt ? await readyFile("bios.json") : null; let all = f && f.bios && Date.parse(f.at) >= readyAt ? new Map(Object.entries(f.bios)) : null; readyAt = 0;
  if(!all){
    const {data, error} = await allRows(()=>sb.from("venues").select("id,bio").order("seed").order("name").order("id"), 3); if(error) return false;
    all = new Map(data.map(r=>[r.id, r.bio]));
  }
  all.forEach((bio, k)=>putBio(k, bio));
  const c = await catGet();
  // Newer lists may have replaced these places meanwhile, and wantBios got this same download as its answer: they need them too
  const again = ()=>all.forEach((bio, k)=>{ if(bars[k] && bars[k].bioDb===null) putBio(k, bio); });
  again(); if(!c || c.ver!==CAT_VER || !c.venues) return;
  for(const r of Object.values(c.venues)) if(r.bio===undefined && all.has(r.id)) r.bio = all.get(r.id);
  await catPut(c); again();
}
// Where a listing's details come from, in words for visitors. The database keeps its own wording ("Muse discovery list (checked
// 2026-12-14)", "own website, read 9 Dec 2026") because the import goes by it, and nobody outside the team knows what Muse is.
const srcTxt = src => { const x = String(src || "").replace(/^Muse discovery list/i, "public listings").replace(/^own website/i, "its own website").replace(/^open map data/i, "open maps (OpenStreetMap)")
    .replace(/\s*\(checked (\d{4}-\d\d-\d\d)\)/g, (m, d)=>", checked " + new Date(d + "T12:00:00").toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"})).replace(/[,;] read (?=\d)/g, ", checked ").replace(/\.$/, "");
  return x || "public listings"; };
// Kinds of place on the map. Bars are the core; tavernas, restaurants and cafés can be switched on and off.
// Each kind has its own light colour and a word in every list, so the colour is never the only clue.
const KINDS = {bar:{many:"Bars", one:"Bar", word:"bar", fill:"#FFE39A", glow:"255,200,80", ring:"#6D6682"},
  taverna:{many:"Tavernas", one:"Taverna", word:"taverna", fill:"#A9D3FF", glow:"110,175,255", ring:"#4F6E95"},
  restaurant:{many:"Restaurants", one:"Restaurant", word:"restaurant", fill:"#FF7F6B", glow:"255,95,75", ring:"#9A4A40"},
  cafe:{many:"Cafés", one:"Café", word:"café", fill:"#FFFFFF", glow:"230,230,240", ring:"#8A8698"},
  event_venue:{many:"Other venues", one:"Venue for shows (theatre, hall or similar)", word:"venue", fill:"#9FE3C8", glow:"110,215,170", ring:"#4E8270"}};
// No Hotels tab (owner, 18 Dec 2026: too few markers, and they were all hotels with bars). Hotels are bars tagged
// "hotel_bar" (migration 188 converts them in the database, and venueEntry below does the same for any old row).
// Map markers (22 Dec 2026): unrated places show an icon for their kind instead of "?"; rated ones show "4.3★"; ♪ = show tonight
const KIND_ICON = {bar:"🍺", taverna:"🫒", restaurant:"🍴", cafe:"☕", event_venue:"🎤"};
function mkInner(ctx, k, X, Y, r, txtCol, big){
  if(r){ ctx.fillStyle = txtCol; ctx.font = (big ? "800 " : "700 ") + "10px Inter,system-ui,sans-serif"; ctx.fillText(r.avg.toFixed(1) + "★", X, Y+1); }
  else { ctx.font = "12px system-ui,'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif"; ctx.fillText(kindIcon(k), X, Y+1); }
}
function mkShow(ctx, X, Y, rr){
  ctx.fillStyle = "#8E5BD6"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X+rr-2, Y-rr+2, 7, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.font = "800 9px Inter,system-ui,sans-serif"; ctx.fillText("♪", X+rr-2, Y-rr+3);
}
const kindOf = k => (bars[k] && KINDS[bars[k].kind]) ? bars[k].kind : "bar";
// A hotel bar is a bar tagged "hotel_bar"; its page says "🏨 Hotel bar".
const isHotelBar = k => !!(bars[k] && (bars[k].tags || []).includes("hotel_bar"));
// Wineries (tag "winery", 22 Dec 2026) count as bars everywhere too; pages, lists and the map just say what they are.
const isWinery = k => !!(bars[k] && (bars[k].tags || []).includes("winery"));
// One place's kind inside a sentence ("when this restaurant adds a show") and as a label ("Restaurant"): never call a café a bar.
const kindWord = k => isHotelBar(k) ? "hotel bar" : isWinery(k) ? "winery" : KINDS[kindOf(k)].word;
const kindLabel = k => { const w = kindWord(k); return w[0].toUpperCase() + w.slice(1); };
const kindIcon = k => isWinery(k) ? "🍇" : KIND_ICON[kindOf(k)] || "🍺";
const kindOn = k => { if(!bars[k]) return true; return (s.kinds || {})[kindOf(k)] !== false; };
// "Open now" leaves out places that haven't published any opening hours (owner, 19 Dec 2026); they stay everywhere else.
const hasHours = k => !!(HRS[k] && HRS[k].some(d=>dayRanges(d).length));
// "bars" when only bars are shown, otherwise "places"
const placeWord = (one) => { const on = Object.keys(KINDS).filter(x=>(s.kinds || {})[x] !== false); return on.length===1 ? (one ? KINDS[on[0]].one.toLowerCase() : KINDS[on[0]].many.toLowerCase()) : (one ? "place" : "places"); };
// Turn a venues row into the app's bar entry (used at start-up and when someone adds a business)
function addVenueRow(v){
  const k = v.id;
  if(bars[k]) return false;
  // A place of any kind can be waiting for its map pin. It's listed, with its shows, and says "not on the map yet"; it's just
  // never drawn, and you can't check in there. (Until 22 Dec 2026 bars, tavernas, restaurants and cafés without a pin were
  // left out completely, which hid 10 upcoming shows.)
  const noPin = v.lat==null || v.lng==null;
  bars[k] = Object.assign(venueEntry(v), {week:[], upcoming:[], noPin, removed:!!v.hidden});
  // Removed by an admin: kept so its page still opens for admins (and its owner), but off the map, lists and search
  if(!v.hidden) BAR_KEYS.push(k); if(!noPin) BPOS[k] = [v.lng, v.lat]; SHORT[k] = shortName(v.name);
  if(weekOf(v.hours)) HRS[k] = v.hours;
  if(bars[k].pic) PICS[bars[k].name] = bars[k].pic;
  return true;
}
// Re-reads one venue after its owner changes it
async function refreshVenue(k){
  const {data:v} = await sb.from("venues").select(VENUE_COLS).eq("id", k).maybeSingle(); if(!v || !bars[k]) return;
  delete PICS[bars[k].name]; Object.assign(bars[k], venueEntry(v)); SHORT[k] = shortName(v.name);
  if(weekOf(v.hours)) HRS[k] = v.hours; else delete HRS[k];
  if(bars[k].pic) PICS[bars[k].name] = bars[k].pic;
}
let DATA = "loading"; // loading, ready or error
const ACT_CLAIMED = {};
// Map labels: drop trailing descriptions such as "Live Music & Sports Bar" so pins stay readable
const shortName = n => { const m = n.match(/^(.{3,}?)\s+(Live Music|Sports Bar|Irish Bar|Bar &|Bar and|Lounge)(?=\s|$)/), x = m ? m[1] : n; return x.length>22 ? x.slice(0,21)+"…" : x; }; // drawn on the map canvas, so not escaped
function actEntry(a){
  if(a.claimed_by) ACT_CLAIMED[a.id] = a.claimed_by; else delete ACT_CLAIMED[a.id];
  const x = {id:a.id, test:!!a.test_only, tags:a.tags || [], name:esc(a.name), act:esc(a.descr || ""), bio:esc(a.bio || ""), slot:esc(a.slot || ""), bar:a.home_venue, removed:!!a.hidden, pic:picOk(a.pic_url) ? a.pic_url : "", banner:picOk(a.banner_url) ? a.banner_url : "", links:cleanLinks(a.links)};
  if(x.pic) PICS[x.name] = x.pic;
  return x;
}
async function refreshAct(id){
  const {data:a} = await sb.from("acts").select(ACT_COLS).eq("id", id).maybeSingle(); const i = acts.findIndex(x=>x.id===id); if(!a || i<0) return;
  delete PICS[acts[i].name]; acts[i] = actEntry(a);
}
/* ===== Taxis (Transport tab): firms with their own website and phone number, at a taxi place on OpenStreetMap ===== */
const taxis = {}, TAXI_KEYS = [];
function taxiEntry(t){
  const lines = (t.hours_lines || []).filter(Boolean);
  return {name:esc(t.name), area:esc(t.area || (t.district ? t.district + " district" : "Cyprus")), dist:t.district, phone:esc(t.phone || ""), tel:(t.phone || "").replace(/[^+0-9]/g, ""), site:t.website || "",
    bio:esc(t.bio || ""), hours: lines.length ? lines.map(esc) : null, hoursNote:esc(t.hours_note || ""),
    source:esc(t.source || ""), links:cleanLinks(t.links).length ? cleanLinks(t.links) : cleanLinks([t.website]), pic:picOk(t.pic_url) ? t.pic_url : "", banner:picOk(t.banner_url) ? t.banner_url : "", claimedBy:t.claimed_by};
}
function addTaxiRow(t){
  const k = t.id; if(t.lat==null || t.lng==null || taxis[k]) return;
  taxis[k] = taxiEntry(t); TAXI_KEYS.push(k); BPOS[k] = [t.lng, t.lat]; SHORT[k] = shortName(t.name);
  if(weekOf(t.hours)) HRS[k] = t.hours;
  if(taxis[k].pic) PICS[taxis[k].name] = taxis[k].pic;
}
async function refreshTaxi(k){
  const {data:t} = await sb.from("taxis").select(TAXI_COLS).eq("id", k).maybeSingle(); if(!t || !taxis[k]) return;
  delete PICS[taxis[k].name]; Object.assign(taxis[k], taxiEntry(t)); SHORT[k] = shortName(t.name);
  if(weekOf(t.hours)) HRS[k] = t.hours; else delete HRS[k];
  if(taxis[k].pic) PICS[taxis[k].name] = taxis[k].pic;
}
// Taxis in the chosen district (a drawn area keeps all of them, so you can still find a ride home)
const tvis = () => s.dist==="All" || s.dist==="Custom" ? TAXI_KEYS : TAXI_KEYS.filter(k=>taxis[k].dist===s.dist);
const nowIso = () => isoOf(cyNow());
const nowMin = () => { const n = cyNow(); return n.getHours()*60 + n.getMinutes(); };
const mTxt = m => m<1000 ? Math.round(m/10)*10 + " m" : (m/1000).toFixed(1) + " km";
const walkTxt = m => m<=1500 ? `about ${Math.max(1, Math.round(m/80))} min walk` : "too far to walk";
const TSTATE = {open:"Open", closed:"Closed", unknown:"Hours not published, phone to check"};
const ltHtml = st => st==="unknown" ? `<span class="lt q" aria-hidden="true">?</span>` : `<span class="lt ${st}" aria-hidden="true"></span>`;
function nearTaxi(k){
  const b = BPOS[k]; if(!b) return null; let best = null, bd = Infinity;
  TAXI_KEYS.forEach(t=>{ const d = distM(b[1], b[0], BPOS[t][1], BPOS[t][0]); if(d<bd){ bd = d; best = t; } });
  return best ? {k:best, m:bd} : null;
}
const taxiRow = (k, m, st, tail) => { const x = taxis[k]; return `<div class="card" style="flex-direction:row;align-items:center;gap:12px">${ltHtml(st)}<button class="lnk" data-taxi="${k}" style="flex:1;min-width:0;text-align:left"><b>${x.name}</b><br><span class="muted" style="font-weight:400">${m==null ? x.area : `${mTxt(m)} away, ${walkTxt(m)}`} · ${TSTATE[st]}${tail || ""}${recN(k) ? `<br>👍 ${recTxt(k)}` : ""}</span></button>${x.tel ? `<a class="callbtn" href="tel:${x.tel}" data-tap="call" data-tapfor="taxi:${k}" aria-label="Call ${x.name}">Call</a>` : ""}</div>`; };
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
  const [d, t] = taxiWhen(), st = {}, rank = {open:0, unknown:1, closed:2}, ks = tvis().slice(); ks.forEach(k=>{ st[k] = openState(k,d,t); });
  ks.sort(s.youSet ? (a,b)=>kmTo(a)-kmTo(b) : (a,b)=>rank[st[a]]-rank[st[b]] || recN(b)-recN(a) || AZ(taxis[a].name, taxis[b].name));
  if(!ks.length) return `<p class="muted">No verified taxis in this district yet. Try “All districts”.</p>`;
  const nOpen = ks.filter(k=>st[k]==="open").length;
  return `<p class="muted">${s.youSet ? "Nearest first, measured from the blue “You” marker." : "Open ones first."} ${nOpen} of ${ks.length} open ${s.mapMode==="heat" ? `at ${hhmm(s.htime)} on ${fmtLong(d)}` : "right now"}.${nearBtn()}</p>` + ks.map(k=>taxiRow(k, s.youSet ? kmTo(k)*1000 : null, st[k])).join("");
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
// A start between midnight and 6am belongs to the night of the listed date (the database's _show_start has the same rule), so
// "00:30" on 31 December is the party after midnight. "31 Dec, 00:30" alone reads like the night before, so the time says it.
function lateStart(t){ const hm = startHM({traw:t}); return !!hm && hm[0]<6; }
function timeTxt(t){
  if(!t || /midnight/i.test(t) || !lateStart(t)) return t || "";
  const hm = startHM({traw:t}); return t + (hm[0]===0 && hm[1]===0 ? " (midnight)" : " (after midnight)");
}
function setEvents(rows){
  events.length = 0;
  rows.forEach(e=>{
    if(!bars[e.venue_id]) return;
    const ids = (e.act_ids || []).filter(id=>acts.some(a=>a.id===id)), lab = SRC_LABEL[e.source];
    events.push({id:e.id, _k:e.id, oid:e.series_id || undefined, date:e.event_date, bar:e.venue_id, act: ids.length>1 ? ids : ids[0], title:esc(e.title), traw:e.time_text || "",
      time:esc(timeTxt(e.time_text) || "Time not published") + (lab ? " · " + lab : ""), owner:!!lab, src:e.source || "", srcUrl:/^https?:\/\/\S+$/.test(e.source_url || "") ? e.source_url : "", desc:esc(e.descr || ""), pic:picOk(e.pic_url) ? e.pic_url : "", upd:esc(e.update_msg || ""), updAt:e.update_at || "", fx:e.fixture_id || null});
  });
  const last = events.reduce((m,e)=>e.date>m ? e.date : m, nowIso());
  MAXI = Math.max(0, idxOf(last));
}
// The database hands back at most 1,000 rows per request, so long lists are read in pages
// Reads every row, 1000 at a time. A page that fails is tried twice more (after 1.5 s, then 4 s): when the database is
// briefly busy (a big import or update), a request can be stopped at its 8-second limit, and a short wait is usually
// enough. Without this, one busy moment showed visitors the "couldn't load" message (seen 19 Dec 2026).
// first: how many pages to ask for at the same time, for lists known to be long (one after the other, the places alone took
// 3 seconds on a phone, 24 Dec 2026). Guessing too low only means the rest follow one by one; too high costs one empty answer.
async function allRows(make, first = 1){
  const out = [], page = async i => {
    let r = await make().range(i, i + 999);
    for(const wait of [1500, 4000]){
      if(!r.error) break;
      await new Promise(res=>setTimeout(res, wait));
      r = await make().range(i, i + 999);
    }
    return r;
  };
  for(let i = 0, n = first; ; i += n * 1000, n = 1){
    for(const r of await Promise.all(Array.from({length:n}, (_, k)=>page(i + k * 1000)))){
      if(r.error) return {data:null, error:Object.assign(r.error, {busy:srvBusy(r.error, r.status)})};
      const rows = r.data || []; out.push(...rows); if(rows.length < 1000) return {data:out, error:null};
    }
  }
}
// Re-reads every act (after an admin adds, links or merges one)
async function reloadActs(){
  const {data} = await allRows(()=>sb.from("acts").select(ACT_COLS).order("name").order("id"));
  if(data){ acts.length = 0; data.forEach(x=>acts.push(actEntry(x))); }
}
// Re-reads the public schedule after a change
async function reloadEvents(){
  const {data, error} = await allRows(()=>sb.from("events").select(EV_COLS).order("event_date").order("id"));
  if(!error && data) setEvents(data);
}
/* ===== Keeping the lists on the phone (dev note 28, migration 210) =====
   The bar, act, show and taxi lists are ~3 MB. Instead of downloading them on every open, the phone keeps a copy
   (IndexedDB) and asks catalog_changes(since) for just the rows that changed, were deleted or became hidden.
   Everything is downloaded again when: the column lists change (CAT_VER), a different person is signed in
   (hidden places differ for owners and admins), the copy is older than 14 days, or the server says "full".
   "since" is moved back 10 minutes to cover a change that was being saved while we last read.

   A weak signal (22 Dec 2026): if the newest lists haven't arrived after 3 seconds, the copy on the phone is shown, whatever
   its age, with a line on every page saying when it was saved (savedNote). The newest lists are put in as soon as they arrive,
   and the app keeps trying until they do. The copy is never thrown away because of the connection: before this, a bar with
   no signal meant a 27-second wait, "Bars and shows didn't load" and an empty app the next time too.

   A busy database (23 Dec 2026) is treated the same way: see catBusy. */
const CAT_TABLES = ["venues", "acts", "events", "taxis"];
function catDb(){
  return new Promise((ok, no)=>{
    if(!window.indexedDB) return no(new Error("no indexedDB"));
    const r = indexedDB.open("cn-catalog", 1);
    r.onupgradeneeded = ()=>r.result.createObjectStore("c");
    r.onsuccess = ()=>ok(r.result); r.onerror = ()=>no(r.error);
  });
}
async function catGet(){
  try{ const db = await catDb(); return await new Promise(ok=>{ const q = db.transaction("c").objectStore("c").get("all"); q.onsuccess = ()=>ok(q.result || null); q.onerror = ()=>ok(null); }); }catch(e){ return null; }
}
async function catPut(v){
  try{ const db = await catDb(); db.transaction("c", "readwrite").objectStore("c").put(v, "all"); localStorage.setItem("cn-cat", v ? CAT_VER : ""); }catch(e){} // cn-cat: see src/early.js
}
function catClear(){ catPut(null); }
const catCmp = (a, b) => a==null ? (b==null ? 0 : 1) : b==null ? -1 : a < b ? -1 : a > b ? 1 : 0;
const CAT_ORDER = {
  venues:(a, b)=>catCmp(a.seed, b.seed) || catCmp(a.name, b.name) || catCmp(a.id, b.id),
  acts:(a, b)=>catCmp(a.name, b.name) || catCmp(a.id, b.id),
  events:(a, b)=>catCmp(a.event_date, b.event_date) || catCmp(a.id, b.id),
  taxis:(a, b)=>catCmp(a.name, b.name) || catCmp(a.id, b.id)
};
// pub: only what everyone may see (someone else's copy can hold places hidden from this person)
const catOut = (c, pub) => Object.fromEntries(CAT_TABLES.map(t=>[t, {data:Object.values(c[t] || {}).filter(r=>!(pub && r.hidden)).sort(CAT_ORDER[t]), error:null}]));
const after = (ms, v) => new Promise(ok=>setTimeout(()=>ok(v), ms));
// Who is signed in. Renewing a sign-in needs a connection, so if that's slow the sign-in saved on the phone is read instead.
async function catUid(){
  const asked = sb.auth.getSession().then(r=>r.error ? null : r.data.session ? r.data.session.user.id : "", ()=>null);
  const uid = await Promise.race([asked, after(3000, null)]);
  if(uid!==null) return uid;
  try{ return JSON.parse(localStorage.getItem(SB_TOKEN)).user.id || ""; }catch(e){ return ""; }
}
// The database answered that it couldn't cope (its own time limit, too many at once), or something in front of it did
const srvBusy = (err, status) => status >= 500 || !!(err && (err.busy || /^(57|53|08|PGRST00)/.test(err.code || "")));
// How many times in a row it was too busy to say what changed. Downloading everything instead (3 MB) would keep it busy and would
// most likely fail too, so the lists on screen stay and the app asks again. The third time everything is downloaded after all,
// in case it's only this one question that can't be answered.
let catBusy = 0;
// The newest lists: only the changes when there's a recent copy (c), otherwise everything. Fails if the database can't be reached.
async function catNewest(uid, c){
  if(c && c.uid===uid && Date.now() - Date.parse(c.at) < 14 * 864e5){
    const {data, error, status} = await sb.rpc("catalog_changes", {p_since:new Date(Date.parse(c.at) - 10 * 60e3).toISOString()}), busy = !!error && srvBusy(error, status);
    if(error && (netErr(error) || (busy && ++catBusy < 3))) throw Object.assign(error, {busy});
    catBusy = 0;
    if(!error && data && data.now && !data.full){
      for(const t of CAT_TABLES){
        const m = c[t] || (c[t] = {});
        for(const r of (data[t] || [])) m[r.id] = r;
        for(const id of ((data.gone || {})[t] || [])) delete m[id];
      }
      c.at = data.now; delete c.site; catPut(c);
      return catOut(c);
    }
  }
  readyAt = 0;
  const [t0, venues, acts, events, taxis] = await Promise.all([
    sb.rpc("catalog_changes", {p_since:null}).then(r=>r.error ? null : (r.data || {}).now || null, ()=>null),
    allRows(()=>sb.from("venues").select(VENUE_FIRST).order("seed").order("name").order("id"), 3),
    allRows(()=>sb.from("acts").select(ACT_COLS).order("name").order("id")),
    allRows(()=>sb.from("events").select(EV_COLS).order("event_date").order("id"), 3),
    allRows(()=>sb.from("taxis").select(TAXI_COLS).order("name").order("id"))
  ]);
  const out = {venues, acts, events, taxis};
  for(const r of [venues, acts, events]) if(r.error) throw r.error; // the rest of the app still works without taxis
  if(t0 && !taxis.error){
    const v = {ver:CAT_VER, uid, at:t0};
    for(const t of CAT_TABLES) v[t] = Object.fromEntries(out[t].data.map(r=>[r.id, r]));
    catPut(v);
  }
  return out;
}
// The ready-made copy of the public lists on the website (tools/make_lists.mjs: at every upload and twice a day), in the same shape as
// the copy on the phone. A first visit starts from it and asks the database only for what changed since, so it's quicker, and many new
// visitors at once hardly touch the database. null: there isn't a usable one, so everything comes from the database.
let readyAt = 0; // when the copy in use was made, while its descriptions are still to come
async function readyFile(name, early){
  const get = async()=>{ const r = await (early || fetch("data/" + name)); return r.ok ? r.json() : null; };
  return Promise.race([get().catch(()=>null), after(60000, null)]);
}
async function readyLists(){
  const early = EARLY; EARLY = null;
  const f = await readyFile("lists.json", early);
  if(!f || f.ver!==CAT_VER || !(Date.now() - Date.parse(f.at) < 14 * 864e5)) return null;
  try{
    const c = {ver:f.ver, uid:"", at:f.at, site:true};
    for(const t of CAT_TABLES){ const k = Object.keys(f[t]); c[t] = Object.fromEntries(f[t].id.map((id, i)=>[id, Object.fromEntries(k.map(x=>[x, f[t][x][i]]))])); }
    readyAt = Date.parse(f.at); catPut(c); return c; // saved now, so a busy database is only ever asked for what changed
  }catch(e){ console.error("the ready-made lists can't be read", e); return null; }
}
// The lists to show now. If they had to come from the phone, "saved" says from when, and "later" brings the newest ones.
async function catalogRows(){
  const [uid, got] = await Promise.all([catUid(), catGet()]); let c = got && got.ver===CAT_VER && got.at && got.venues ? got : null;
  if(!c && uid==="") c = await readyLists();
  const newest = catNewest(uid, c);
  if(!c) return newest;
  // The website's copy is only hours old, so it's shown at once and what changed slips in a moment later (no note unless that takes
  // over 3 seconds). A link to a page waits for the changes: it may be for something added since.
  if(c.site && !location.search){ const at = c.at; setTimeout(()=>{ if(s.saved && s.saved.quiet){ s.saved.quiet = false; render(true); } }, 3000); return Object.assign(catOut(c), {saved:at, site:true, quiet:true, later:newest}); }
  return await Promise.race([newest.catch(()=>null), after(navigator.onLine ? 3000 : 0, null)]) || Object.assign(catOut(c, c.uid!==uid), {saved:c.at, site:!!c.site, later:newest});
}
// Puts the lists in the app. Used again when newer ones arrive, so whatever was there is replaced. A row that can't be read is
// skipped, so one bad row can never empty the whole app.
function showLists(cr){
  [...Object.values(bars), ...acts, ...Object.values(taxis)].forEach(x=>{ if(x.pic) delete PICS[x.name]; });
  for(const o of [bars, taxis, BPOS, HRS, SHORT]) for(const k in o) delete o[k];
  for(const l of [BAR_KEYS, TAXI_KEYS, acts]) l.length = 0;
  const each = (t, put) => { if(cr[t].error) console.error(t + " failed", cr[t].error); else cr[t].data.forEach(r=>{ try{ put(r); }catch(err){ console.error("Skipped a row in " + t, r && r.id, err); } }); };
  each("venues", addVenueRow);
  each("acts", a=>{ acts.push(actEntry(a)); });
  setEvents(cr.events.data);
  each("taxis", addTaxiRow);
  if(Object.values(bars).some(b=>b.bioDb===null)) setTimeout(wantBios); // after these are drawn
}
// Everything else that's public. The app works without these, so they arrive in the background.
// fresh: ask again even if an earlier request is still waiting (it may be stuck)
function loadRest(fresh){
  const get = (key, load) => fresh ? load() : once(key, load);
  loadFollowerCounts(); loadTaxiRecs(); loadGoingCounts(); get("deals", loadDeals); loadBom(); loadBizFlair(); loadHighlights();
  loadClosures(); loadFounders(); loadAppFlags(); get("fix", loadFixtures);
}
async function loadData(){
  if(!sb){ DATA = "error"; render(true); return false; }
  DATA = "loading"; let cr; s.slow = false; s.srvBusy = false;
  const slow = setTimeout(()=>{ if(DATA==="loading"){ s.slow = true; render(true); } }, 8000);
  try{ cr = await catalogRows(); }catch(err){ console.error("loading data failed", err); s.srvBusy = srvBusy(err); }
  clearTimeout(slow);
  if(cr) try{ showLists(cr); }catch(err){ console.error("the lists couldn't be shown", err); catClear(); cr = null; } // a bad saved copy must not break every open
  if(!cr){ DATA = "error"; render(true); return false; } // savedNote offers "Try again"
  loadRest();
  DATA = "ready"; s.hNow = true; mapClock(); // the map opens on now
  s.mv = null; // frame the map again now the bars are known (all districts by default)
  s.saved = cr.saved ? {at:cr.saved, site:cr.site, quiet:cr.quiet, busy:true} : null;
  if(cr.later){ newerLists(cr.later); offlineBar(); }
  render(true);
  if(!ptrRestore()) openDeepLink();
  return true;
}
const openLists = () => loadData().then(ok=>{ if(ok) loadReviews(); });
// The newest lists, arriving while the saved ones are on screen (again: an earlier try failed, so everything else is asked for again too).
// Two tries can be on their way at once, because one that got stuck takes 20 seconds to give up: the first to arrive is used.
let catTries = 0;
async function newerLists(p, again){
  let cr = null; catTries++;
  try{ cr = await p; }catch(err){ console.error("the newest lists couldn't be loaded", err); s.srvBusy = srvBusy(err); }
  catTries--;
  if(!s.saved) return; // the other try got there first
  if(cr){ showLists(cr); s.saved = null; offlineBar(); if(again){ loadRest(true); loadReviews(); if(s.acct) loadMine(); } } else if(!catTries) s.saved.busy = s.saved.quiet = false;
  render(true);
}
// Tried again from the button, when the phone is back online, when the app comes back on screen, and once a minute (12_sports.js)
function retryLists(now){
  if(DATA==="error"){ openLists(); render(true); return; }
  if(!s.saved || catTries >= (now ? 2 : 1)) return;
  newerLists(Promise.all([catUid(), catGet()]).then(([uid, c])=>catNewest(uid, c && c.ver===CAT_VER && c.at ? c : null)), true);
}
app.addEventListener("click", e=>{ if(!e.target.closest("[data-savedre]")) return; if(s.saved) s.saved.busy = true; retryLists(true); render(true); });
addEventListener("online", ()=>{
  retryLists(true);
  if(MAPD.state==="error"){ MAPD.state = "idle"; loadMap(); } // the map's own files
  for(const r in MAPD.reg) if(MAPD.reg[r].state==="error") delete MAPD.reg[r]; else if(MAPD.reg[r].bld==="error") MAPD.reg[r].bld = "";
  drawMap();
});
const savedWhen = iso => { const d = new Date(iso), t = d.toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"}), day = isoOf(d);
  return (day===isoOf(new Date()) ? "today" : day===isoOf(new Date(Date.now() - 864e5)) ? "yesterday" : "on " + d.toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"})) + " at " + t; };
// At the top of every page (acctBar): what's on screen was saved earlier, or nothing could be loaded
function savedNote(){
  const busy = s.srvBusy && navigator.onLine; // it's us, not their connection
  if(DATA==="error") return `<div class="ann" role="alert"><p>⚠️ <b>Places and shows couldn’t be loaded.</b> ${busy ? "Cyprus Nights is very busy. We’ll try again in a minute." : "Please check your connection."}<br><button class="lnk" data-savedre>Try again</button></p></div>`;
  if(!s.saved || s.saved.quiet) return "";
  return `<div class="ann" role="status"><p>${busy ? "⏳" : "📶"} <b>${busy ? "Cyprus Nights is very busy." : navigator.onLine ? "Weak signal." : "You’re offline."}</b> ${s.saved.site ? "Showing the bars and shows as they were" : "Showing what your phone saved"} ${savedWhen(s.saved.at)}. ${s.saved.busy ? "Looking for the newest…" : `Ratings and deals may be missing. <button class="lnk" data-savedre>Try again</button>`}</p></div>`;
}
/* ===== Pull down to refresh =====
   At the very top of a page, dragging down and letting go reloads everything (new shows, opening hours and so on)
   and comes back to the same page. Not on the map itself, in pop-ups or while typing. */
const PTR_GO = 90;
// Remember the page someone is on, so a reload brings them back to it (y: how far down the page they were)
function savePlace(y){
  try{ sessionStorage.setItem("cn-ptr", JSON.stringify({tab:s.tab, view:s.view, id:s.id, stack:s.stack, manage:s.manage || null, dp:s.dp || "", dst:s.dst || "", stp:s.stp || null, dist:s.distTouched && s.dist!=="Custom" ? s.dist : null, y:y || 0})); }catch(e){}
}
function ptrRestore(){
  let p = null; try{ p = JSON.parse(sessionStorage.getItem("cn-ptr") || "null"); sessionStorage.removeItem("cn-ptr"); }catch(e){}
  if(!p || location.search) return false;
  const ok = !p.view || (p.view==="bar" ? !!bars[p.id] : p.view==="act" ? acts.some(x=>x.id===p.id) : p.view==="taxi" ? !!taxis[p.id] : p.view==="show" ? events.some(e=>e._k===p.id) : !["review","myplan","splan"].includes(p.view));
  if(!ok) return false;
  s.tab = p.tab || "map"; s.view = p.view || null; s.id = p.id || null; s.stack = Array.isArray(p.stack) ? p.stack : [];
  // Owners stay on the same dashboard page (canManage is checked again when the page is drawn)
  if(p.manage && p.manage===s.view + ":" + s.id){ s.manage = p.manage; s.dp = p.dp || ""; s.dst = p.dst || ""; if(p.stp) s.stp = p.stp; }
  if(p.dist==="All" || DISTS.includes(p.dist)){ s.dist = p.dist; s.distTouched = true; } // the district they had picked
  render(false); if(p.y) window.scrollTo(0, p.y); return true;
}
(function ptrSetup(){
  const bar = document.createElement("div"); bar.id = "ptr"; bar.setAttribute("aria-live", "polite"); document.body.appendChild(bar);
  let y0 = null, dy = 0;
  const blocked = el => !!(el.closest && el.closest(".modal,canvas,.mapwrap,input,textarea,select,[contenteditable],.hscroll"));
  const show = (txt, h) => { bar.textContent = txt; bar.style.transform = `translateY(${Math.min(h, 120) - 60}px)`; bar.classList.toggle("on", h > 8); };
  document.addEventListener("touchstart", e=>{
    y0 = (window.scrollY <= 0 && e.touches.length===1 && !blocked(e.target) && DATA==="ready") ? e.touches[0].clientY : null; dy = 0;
  }, {passive:true});
  document.addEventListener("touchmove", e=>{
    if(y0===null) return;
    dy = (e.touches[0].clientY - y0) * 0.5;
    if(dy <= 0 || window.scrollY > 0){ show("", 0); return; }
    show(dy >= PTR_GO ? "↻ Let go to refresh" : "↓ Pull down to refresh", dy);
  }, {passive:true});
  document.addEventListener("touchend", ()=>{
    if(y0===null) return; y0 = null;
    if(dy < PTR_GO){ show("", 0); return; }
    show("Refreshing…", PTR_GO);
    savePlace(); reloadApp();
  });
})();
// Links such as ?bar=<id> (used by notifications) open that bar's page
function openDeepLink(){
  const q = new URLSearchParams(location.search), b = q.get("bar");
  const sh = q.get("show"), ev = sh && events.find(e=>e._k===sh);
  const a = q.get("act"), tx = q.get("taxi"), src = q.get("src"); // one that isn't in the lists: see goneView() in 03_account.js
  s.vsrc = src==="qr" ? "qr" : src==="push" ? "push" : "link";
  if(b){ s.stack = []; s.tab = "map"; s.view = "bar"; s.id = b; s.ptab = "schedule"; render(false);
    if(q.get("ci")==="1"){ s.ciHi = s.id; setTimeout(()=>{ s.ciHi = null; }, 8000);
      const toCheckIn = n => setTimeout(()=>{ const c = document.getElementById("cicard"); if(!c){ if(n) toCheckIn(n - 1); return; } c.scrollIntoView({block:"center"}); const btn = c.querySelector("button:not([disabled])"); if(btn) btn.focus({preventScroll:true}); }, 700);
      toCheckIn(8); } } // a merged bar takes a moment longer
  else if(sh){ s.stack = []; s.tab = "map"; s.view = "show"; s.id = ev ? ev._k : sh; s.sd = {as:"", text:"", desc:null, err:""}; render(false); } // a show that's gone says so
  else if(a){ s.stack = []; s.tab = "map"; s.view = "act"; s.id = a; s.atab = "schedule"; render(false); }
  else if(tx){ s.stack = []; s.tab = "map"; s.view = "taxi"; s.id = tx; render(false); }
  else if(q.get("plan") || q.get("myplan")){ s.stack = []; s.tab = "map"; s.view = "splan"; s.id = (q.get("plan") || q.get("myplan")) + "|" + (q.get("k") || ""); s.sp = null; render(false); }
  if(q.has("leaders")){ s.stack = []; s.tab = "map"; openLeaders(); }
  if(q.has("find")){ s.stack = []; s.tab = "tonight"; openFind(); }
  if(q.has("events")){ // ?events, or with a district: ?events=Paphos, ?events=ayia-napa
    const low = t => t.toLowerCase().replace(/[^a-z]/g, ""), d = DISTS.find(x=>low(x)===low(q.get("events")));
    s.stack = []; s.view = null; s.tab = "tonight"; s.ltab = "tonight"; s.day = nightOf(); s.limit = 40;
    if(d){ s.dist = d; s.distTouched = true; s.mv = null; }
    render(false); }
  if(q.has("sports")){ s.stack = []; s.view = null; s.tab = "sports"; s.ltab = "sports"; if(q.get("sports")) openFixture(q.get("sports")); else render(false); }
  if(q.get("member")){ s.stack = []; s.tab = "map"; openMember(q.get("member")); }
  if(q.get("chat")){ openChat(q.get("chat")); }
  if(q.has("passport")){ if(s.acct) openPassport(); else s.wantPassport = true; }
  if(q.get("admin")==="reports"){ if(isAdm()) openAdminReports(); else s.wantReports = true; }
  if(!s.view) s.vsrc = null;
  if(["bar","show","act","taxi","plan","myplan","food","admin","src","passport","leaders","member","events"].some(x=>q.has(x))) history.replaceState(null, "", location.pathname);
}
// ----- state -----
const nowD = cyNow();
Object.assign(s, {ot:{}, ed:null, notes:[], cx:null, owner:{}, aown:{}, town:{}, reqs:[], of:{kind:"weekly", day:"2", date:"", start:"", end:"", title:"", perf:"", perfSel:"", acts:[], err:""}, af:{dist:"Paphos", bar:"", newbar:"", more:[], kind:"weekly", day:"2", date:"", start:"", end:"", title:"", err:""}, dist:"All", limit:40, tab:"map", mapMode:"heat", layers:{bars:true, taxis:false}, kinds:Object.assign({bar:true, taverna:true, restaurant:false, cafe:false, event_venue:true}, (()=>{ try{ return JSON.parse(localStorage.getItem("cn-kinds")) || {}; }catch(e){ return {}; } })()), hmode:"bars", hNow:true, hidx:Math.max(0, idxOf(nowIso())), htime:nowD.getHours()*2 + (nowD.getMinutes()>=30?1:0), user:{lng:32.4126, lat:34.7570}, msort:"near", drawing:false, area:null, ci:{}, pc:{}, ptab:"schedule", rf:null, mv:null});
const inPoly = (X,Y,poly) => { let c = false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const a = poly[i], b = poly[j]; if((a[1]>Y)!==(b[1]>Y) && X < (b[0]-a[0])*(Y-a[1])/(b[1]-a[1]) + a[0]) c = !c; } return c; };
const inArea = k => s.dist!=="Custom" || !s.area || !!BPOS[k] && inPoly(wX(BPOS[k][0]), wY(BPOS[k][1]), s.area);
/* The blue "You" marker stays where the person last left it (dragged, or "Use my location"), even months later.
   Kept only on this phone or computer (localStorage "cn-you"); never sent to us.
   Distances are only real once they've put it somewhere (s.youSet). Until then it waits at a made-up spot, which used to make every
   list say "2 km away" from a place the person had never been. Now kmTo() treats every place as equally far, nothing shows a
   distance, and lists use another order and offer to find where you are (nearSort, nearBtn). */
const saveYou = () => { try{ localStorage.setItem("cn-you", JSON.stringify(s.user)); }catch(err){} };
const inCyprus = (lat, lng) => lat>34.4 && lat<35.8 && lng>32.1 && lng<34.7;
const setYou = (lat, lng) => { s.user = {lat, lng}; s.youSet = true; saveYou(); };
const youFrom = p => { const {latitude:a, longitude:b} = p.coords; if(!s.youSet && inCyprus(a, b)) setYou(a, b); }; // the first real position we get places a marker nobody has placed
try{ const y = JSON.parse(localStorage.getItem("cn-you") || "null"); if(y && inCyprus(+y.lat, +y.lng)){ s.user = {lat:+y.lat, lng:+y.lng}; s.youSet = true; } }catch(err){}
const kmTo = k => s.youSet && BPOS[k] ? distM(s.user.lat, s.user.lng, BPOS[k][1], BPOS[k][0])/1000 : 9999;
const kmTxt = k => { const d = kmTo(k); return d<1 ? Math.round(d*10)*100 + " m" : d.toFixed(1) + " km"; };
const awayTxt = k => !BPOS[k] ? "not on the map yet" : s.youSet ? kmTxt(k) + " away" : ""; // for lists that can include places without a pin
const awayBit = k => { const t = awayTxt(k); return t ? " · " + t : ""; };
const AZ = new Intl.Collator("en", {sensitivity:"base", numeric:true}).compare;
// Places in a list: nearest first or, while we don't know where you are, best rated first and then A to Z
const NEAR_ELSE = "rated places first, then A to Z";
function nearSort(ks){
  const v = new Map(ks.map(k=>{ const r = s.youSet ? null : agg(vRev(k)); return [k, s.youSet ? kmTo(k) : r ? -r.avg : 0]; }));
  return ks.sort((a,b)=>(v.get(a) - v.get(b)) || AZ(bars[a].name, bars[b].name));
}
// The first n places by a number (a distance), then A to Z
const topBy = (ks, num, n) => ks.map(k=>[num(k), k]).sort((a,b)=>(a[0] - b[0]) || AZ(bars[a[1]].name, bars[b[1]].name)).slice(0, n).map(x=>x[1]);
const nearBtn = () => s.youSet ? "" : ` <button class="lnk" data-locate="list">📍 Show the nearest first</button>`;
// The middle of a district: halfway along its places both ways, so it lands where most of them are
const midOf = xs => xs.sort((a,b)=>a-b)[xs.length>>1];
function distMid(d){
  if(d==="Paphos") return {lng:32.4126, lat:34.7570}; // Kato Paphos, where the bars are, rather than the old town
  const ps = BAR_KEYS.filter(k=>bars[k].dist===d && BPOS[k]).map(k=>BPOS[k]);
  return ps.length ? {lng:midOf(ps.map(q=>q[0])), lat:midOf(ps.map(q=>q[1]))} : null;
}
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
// At the top of a profile: tap the picture to see it full size. Without a picture it's just the initials, nothing to tap.
const thumbBtn = (n,px=88) => PICS[n] ? `<button class="thumb" data-pic aria-label="See the picture full size" style="${thumbStyle(n,px)}"></button>` : thumbSpan(n,px);
app.addEventListener("click", e=>{
  if(!e.target.closest("[data-pic]")) return;
  const x = s.view==="bar" ? bars[s.id] : s.view==="act" ? acts.find(a=>a.id===s.id) : null; if(!x || !PICS[x.name]) return;
  toolNote(x.name, `<img src="${esc(PICS[x.name])}" alt="${esc(unesc(x.name))}" style="display:block;max-width:100%;max-height:60vh;margin:0 auto;border-radius:14px">`); render(true);
});
Object.assign(NOTES, {
  claimSent: ["Request sent", "Thanks! We’ve got your request and will check it’s you using the ways you chose. Once we’re sure, we’ll give you a verification code. Enter it here (Claim, then I have a verification code) to unlock the owner tools."],
  checkin: ["You’re checked in", "We’ve confirmed you’re here. In 15 minutes, come back to this page and tap “Confirm”, or tap “Remind me” to get a notification when it’s time. If you’re still there, your visit is verified and you can review it. Your location was only used for this check and hasn’t been stored."],
  visitLeft: ["You don’t seem to be here any more", "Your device says you’re not at this venue right now, so we can’t verify your visit. If you’re still inside, try again near the entrance or with Wi-Fi switched on. Your location hasn’t been stored."],
  visitMany: ["Too many check-ins", "You’ve checked in a lot today. Please try again tomorrow."],
  locPoor: ["Location not precise enough", "Your phone’s location is too rough to check you in (more than 100 metres out). Try stepping outside, or turn on precise location for this site, then try again."],
  visitBlocked: ["Check-ins are paused", "Check-ins are paused on your account after a check of some unusual check-ins. If you think that’s a mistake, please use Report a problem at the bottom of the page."],
  visitSoon: ["Not yet", "“Confirm” opens 15 minutes after you check in."],
  visitErr: ["Something went wrong", "We couldn’t save that. Please check your connection and try again."],
  visitLate: ["This check-in has run out", "“Confirm” has to be tapped within 6 hours of checking in. Check in again next time you’re here."],
  locFar: ["You don’t seem to be here", "Your device says you’re not at this venue right now, so you can’t check in. You need to be at the place itself (within about 40 to 80 metres of its pin, depending on how precise your phone is). If you’re inside, try again near the entrance or with Wi-Fi switched on. Your location hasn’t been stored."],
  fbvErr: ["That didn’t work", "We couldn’t open Facebook just now. Please try again."],
  linkOff: ["Connecting accounts isn’t switched on yet", "This needs one more setup step on our side. Please try again later."],
  linkErr: ["That didn’t work", "We couldn’t connect or remove that account just now. Please try again."],
  locFail: ["We couldn’t find you just now", "Your phone didn’t give us a fresh location in time. Step outside or near a window if you can, check location is switched on, and try again."],
  locDenied: ["We couldn’t get your location", "Check in needs your device’s location to confirm you’re here. Please allow location for this site in your browser settings and try again. Your location is only used for this check and isn’t stored."],
  locNone: ["Check in isn’t available here yet", "We don’t have this venue’s exact position yet, so we can’t confirm you’re here."],
  signinOff: ["That sign-in option isn’t switched on yet", "Sign-in needs one more setup step before it works. Please try again later."],
  ownCodeOk: ["You’re verified 🎉", "The owner tools are open for you now, just below. Welcome to Cyprus Nights."],
  signinErr: ["Sign-in didn’t work", "Something went wrong while connecting to Google. Please check your internet connection and try again."],
  locMapDenied: ["We couldn’t get your location", "Please allow location for this site in your browser settings and try again. You can also drag the blue marker on the map to where you’ll be. Your location only moves that marker: it stays on this device and isn’t sent to us."],
  locMapFail: ["We couldn’t get your location", "Your device didn’t give a position in time. Please try again, or drag the blue marker to where you’ll be."],
  locMapNone: ["Location isn’t available", "This browser can’t share your location. You can drag the blue marker to where you’ll be instead."],
  betaNeed: ["Invite code needed", "Cyprus Nights is in a closed beta. Enter your invite code to start checking in."],
  locOutside: ["You’re outside Cyprus right now", "“Use my location” only works when you’re in Cyprus. From outside Cyprus you can still use the map: drag the blue “You” marker to where you’ll be, and distances, the nearest bars and taxis all work from there."],
  revEdited: ["Review updated", "Your changes are saved, and the rating has been updated. The review now shows “(edited)”."],
  reviewed: ["Review added", "Thanks! Your review is saved. It’s at the top of the reviews, and the rating has been updated. You’ve also earned points for your Night Out Passport: 5 for a stay you confirmed by hand, and up to 20 for a long stay the app checked automatically."]
});
// ----- map drawing -----
// Ticketed-event venues (not bars) only appear with their events: never in the bar lists, open-now lights or night plans
const isBar = k => bars[k] && !bars[k].evOnly;
const visAll = () => s.dist==="All" ? BAR_KEYS : s.dist==="Custom" ? (s.area ? BAR_KEYS.filter(k=>BPOS[k] && inPoly(wX(BPOS[k][0]), wY(BPOS[k][1]), s.area)) : []) : BAR_KEYS.filter(k=>bars[k].dist===s.dist);
// vis() is called many times in one redraw (once per show in places), and each call used to filter all ~2,700
// places again. The answer is kept until the current piece of work ends (queueMicrotask) and only reused while
// the district, drawn area, place types and number of places are unchanged, so it can never go stale.
// Treat the returned array as read-only (it may be BAR_KEYS itself). visSet() is the same list for quick lookups.
let _visC = null;
const visKey = () => s.dist + "|" + (s.area ? s.area.length + ":" + s.area[0] : "") + "|" + JSON.stringify(s.kinds || {}) + "|" + BAR_KEYS.length;
const visCached = () => {
  const key = visKey();
  if(_visC && _visC.key===key) return _visC;
  const a = visAll(), list = Object.values(s.kinds || {}).every(Boolean) ? a : a.filter(kindOn);
  if(!_visC) queueMicrotask(()=>{ _visC = null; });
  return _visC = {key, list, set:null};
};
const vis = () => visCached().list;
// The Events, Deals and Sports lists have no place-type buttons of their own, so they must not follow the map's (restaurants and
// cafés start switched off there): that silently left out every show, deal and match at those places. They use the district only.
const inDist = () => new Set(visAll());
const visSet = () => { const c = visCached(); return c.set || (c.set = new Set(c.list)); };
// How many shows a place has. Used inside sorts of every place, so the counts are worked out once per piece of work.
let _ecC = null;
const evCount = k => {
  if(!_ecC || _ecC.ev!==events || _ecC.n!==events.length){
    if(!_ecC) queueMicrotask(()=>{ _ecC = null; });
    const m = new Map(); for(const e of events) m.set(e.bar, (m.get(e.bar) || 0) + 1);
    _ecC = {ev:events, n:events.length, m};
  }
  return _ecC.m.get(k) || 0;
};
const moreBtn = n => n>s.limit ? `<button data-more>Show more (${n-s.limit} left)</button>` : "";
// Start drawing a custom area on the map. From a list, come back to that list once the area is drawn.
// Map filter buttons wear their light's colour: filled when on, outlined when off (the ✓ says it in words too)
const TAXI_FILL = "#3DDC84", TAXI_K = {fill:TAXI_FILL, glow:"60,220,120", ring:"#3E7A5A"};
const kindBtnCss = (c, on) => on ? `background:${c}!important;border-color:${c};color:#0B0A10!important` : `border-color:${c}`;
function startDraw(fromList){ s.custom = fromList; s.backTab = fromList ? s.tab : null; s.drawing = true; s.lasso = null; s.tab = "map"; s.mapMode = "heat"; s.hmode = "bars"; s.layers.bars = true; s.view = null; render(!fromList); }
app.addEventListener("click", e=>{ if(e.target.closest("[data-redraw]")) startDraw(true); });
const distChips = small => `<div class="chips${small ? " mini" : ""}" role="group" aria-label="District">${["All"].concat(DISTS,["Custom"]).map(d=>`<button data-dist="${d}" class="${s.dist===d?"on":""}" aria-pressed="${s.dist===d}">${d==="All"?(small ? "All" : "All districts"):d==="Custom"?(small ? "Draw an area" : "Custom area"):d}</button>`).join("")}</div>`;
const islandView = W => ({cx:wX(33.35), cy:wY(35.05), sc:scMin(W)*1.3});
const fitBars = (W,H) => {
  // Before the places have loaded, show the whole island. Starting close up made every first visit download Paphos's streets
  // and buildings (850 KB, a third of the visit) and then move away from them.
  if(!BAR_KEYS.length) return islandView(W);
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
  // The main Paphos bars (not the bulk-imported listings)
  const pts = BAR_KEYS.filter(k=>BPOS[k] && bars[k].dist==="Paphos" && !bars[k].seed).map(k=>BPOS[k]), ps = pts.length ? pts : [[32.4297,34.7754]];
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
// One pre-drawn glow picture per kind of place, reused for every lit pin (drawing thousands of gradients was slow on phones)
// Names on the map are drawn last, most important first (open now, then rated, then the rest). Each name tries the
// spots right next to its pin and takes the first that covers no other name and no map button. If none is free, the
// name waits until you zoom in, and a line under the map says how many are hidden (owner, 21 Dec 2026: the old
// rule "show every name even if they overlap" turned busy town centres into an unreadable pile).
// Pins that would sit on top of each other are grouped into one numbered circle; tapping it zooms in (CLU).
// A coarse grid of the boxes already placed keeps this quick with hundreds of names.
let LBL = [], MK = [], CLU = [];
function drawLabels(ctx, W, H){
  ctx.font = "500 11px Inter,system-ui,sans-serif"; ctx.textAlign = "left"; ctx.lineWidth = 3; ctx.strokeStyle = "#0B0A10";
  const G = 64, grid = new Map(), key = (gx, gy) => gx * 4096 + gy;
  const cells = (r, f) => { for(let gx = Math.floor(r[0] / G); gx <= Math.floor((r[0] + r[2]) / G); gx++) for(let gy = Math.floor(r[1] / G); gy <= Math.floor((r[1] + r[3]) / G); gy++) f(key(gx, gy)); };
  const add = r => cells(r, k=>{ let c = grid.get(k); if(!c) grid.set(k, c = []); c.push(r); });
  const hit = (a, b) => a[0] < b[0]+b[2] && b[0] < a[0]+a[2] && a[1] < b[1]+b[3] && b[1] < a[1]+a[3];
  const cost = (r, X, Y) => { if(r[0] < 0 || r[1] < 0 || r[0] + r[2] > W || r[1] + r[3] > H) return 1e6; let n = 0; const seen = new Set();
    cells(r, k=>{ const c = grid.get(k); if(c) for(const b of c) if(!seen.has(b) && hit(b, r)){ seen.add(b); n += b[4] ? 100 : 1; } }); return n; }; // covering a name is far worse than covering a marker
  MK.forEach(([mx, my])=>add([mx - 12, my - 12, 24, 24]));
  // the map's own buttons (zoom, location, full screen) sit over the canvas: keep names out from under them
  const cv = document.getElementById("mapcv"), cr = cv && cv.getBoundingClientRect();
  if(cr && cv.parentElement) cv.parentElement.querySelectorAll("button").forEach(b=>{ const r = b.getBoundingClientRect();
    if(r.width && r.right > cr.left && r.left < cr.right && r.bottom > cr.top && r.top < cr.bottom) add([r.left - cr.left - 4, r.top - cr.top - 4, r.width + 8, r.height + 8, 1]); });
  let hidden = 0;
  LBL.sort((a, b)=>b[4] - a[4]).forEach(([X, Y, t, col])=>{
    if(X < 0 || X > W || Y < 0 || Y > H) return;
    const w = ctx.measureText(t).width + 4, h = 16;
    const near = [[X + 14, Y - 8], [X - 14 - w, Y - 8], [X - w/2, Y - 30], [X - w/2, Y + 14], [X + 10, Y - 26], [X - 10 - w, Y - 26], [X + 10, Y + 10], [X - 10 - w, Y + 10]];
    let best = null, bc = Infinity;
    for(const p of near){
      const r = [p[0], p[1], w, h];
      let c = cost(r, X, Y); if(hit([X - 12, Y - 12, 24, 24], r)) c -= 1; // its own marker doesn't count
      if(c < bc){ bc = c; best = p; if(c <= 0) break; }
    }
    if(!best || bc >= 2){ hidden++; return; } // would cover another name, a map button, or several pins: wait for a closer zoom
    const r = [best[0], best[1], w, h, 1]; add(r);
    ctx.strokeText(t, r[0] + 1, r[1] + 8); ctx.fillStyle = col; ctx.fillText(t, r[0] + 1, r[1] + 8);
  });
  const hint = document.getElementById("lblhid");
  if(hint){ const n = CLU.length, msg = [hidden ? `Zoom in to see all names (${hidden} hidden here)` : "", n ? "Tap a numbered circle to zoom in on the places inside it." : ""].filter(Boolean).join(". ");
    if(hint.textContent !== msg) hint.textContent = msg; }
  ctx.textAlign = "center"; ctx.font = "700 12px Inter,system-ui,sans-serif";
}
// One pre-drawn glow picture per kind of place, reused for every lit pin (drawing thousands of gradients was slow on phones)
function glowSprite(K){
  if(K._spr) return K._spr;
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,"rgba(255,255,255,.9)"); g.addColorStop(.4,"rgba(" + K.glow + ",.45)"); g.addColorStop(1,"rgba(" + K.glow + ",0)");
  x.fillStyle = g; x.beginPath(); x.arc(64,64,64,0,7); x.fill(); return K._spr = c;
}
// The member's own marker from the points shop. It's only rebuilt when the look changes, so its movement doesn't start over while the map is dragged.
function youLayer(on, x, y){
  const el = document.getElementById("youlay"); if(!el) return;
  const m = on ? lookOn("mark") : null, p = on ? lookOn("pic") : null, key = on ? m + "/" + p : "";
  if((el.dataset.k || "")!==key){ el.dataset.k = key; el.innerHTML = on ? markerHtml(m, p) : ""; }
  if(on) el.firstElementChild.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
}
function drawMap(){
  const cv = document.getElementById("mapcv"); if(!cv || !cv._w) return;
  clampView(mapV(cv), cv._w, cv._h);
  const ctx = cv.getContext("2d"), dpr = cv._dpr, W = cv._w, H = cv._h, v = s.mv, sc = v.sc, tx = W/2 - v.cx*sc, ty = H/2 - v.cy*sc;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle = MAPD.ocean ? "#12283A" : "#1B1924"; ctx.fillRect(0,0,W,H);
  const x0 = -tx/sc, x1 = (W-tx)/sc, y0 = -ty/sc, y1 = (H-ty)/sc;
  ctx.save();
  ctx.setTransform(dpr*sc,0,0,dpr*sc,dpr*tx,dpr*ty);
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  if(MAPD.ocean){ const e = MAPD.ext; ctx.fillStyle = "#1B1924"; ctx.fillRect(e[0],e[1],e[2]-e[0],e[3]-e[1]); ctx.fillStyle = "#12283A"; ctx.fill(MAPD.ocean,"evenodd"); ctx.strokeStyle = "#12283A"; ctx.lineWidth = 1.5/sc; ctx.stroke(MAPD.ocean); }
  if(MAPD.state==="ready"){
    // Town areas in view: fetch their close-up streets once zoomed in, and draw the ones that have arrived
    const near = sc>=0.01 ? Object.keys(REGIONS).filter(r=>{ const b = regBox(r); return !(b[2]<x0 || b[0]>x1 || b[3]<y0 || b[1]>y1); }) : [];
    near.forEach(r=>{ if(!MAPD.reg[r]) loadRegion(r); if(sc>=BLD_SC && !MAPD.reg[r].bld) loadBuildings(MAPD.reg[r], r); });
    const here = near.filter(r=>MAPD.reg[r].state==="ready").map(r=>MAPD.reg[r]);
    const covered = near.some(r=>{ const b = regBox(r); return MAPD.reg[r].state==="ready" && b[0]<=x0 && b[2]>=x1 && b[1]<=y0 && b[3]>=y1; });
    ROADORDER.forEach(c=>{
      const st = ROADSTYLE[c], isl = MAPD.island[c];
      if(sc<st[3]) return;
      ctx.strokeStyle = st[0]; ctx.lineWidth = Math.max(st[2], st[1]/1.1*sc)/sc;
      here.forEach(R=>{ if(R.roads[c]) ctx.stroke(R.roads[c]); });
      if(isl && !covered) ctx.stroke(isl);
    });
    if(sc>=BLD_SC && here.length){
      const bp = new Path2D();
      here.filter(R=>R.bn).forEach(R=>{ const b = R.bbox, st = R.bstart, pts = R.bpts;
        for(let k=0;k<R.bn;k++){
          if(b[k*4+2]<x0 || b[k*4]>x1 || b[k*4+3]<y0 || b[k*4+1]>y1) continue;
          for(let i=st[k];i<st[k+1];i+=2){ if(i===st[k]) bp.moveTo(pts[i],pts[i+1]); else bp.lineTo(pts[i],pts[i+1]); }
          bp.closePath();
        }
      });
      ctx.fillStyle = "#2D2940"; ctx.fill(bp); ctx.strokeStyle = "#433D5C"; ctx.lineWidth = 0.8/sc; ctx.stroke(bp);
    }
  }
  if(s.area && s.dist==="Custom" && !s.drawing){ ctx.beginPath(); s.area.forEach((p,i)=>i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1])); ctx.closePath(); ctx.fillStyle = "rgba(242,165,65,.13)"; ctx.fill(); ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2/sc; ctx.setLineDash([8/sc,6/sc]); ctx.stroke(); ctx.setLineDash([]); }
  if(s.lasso && s.lasso.length>1){ ctx.beginPath(); s.lasso.forEach((p,i)=>i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1])); ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2.5/sc; ctx.stroke(); }
  nightOverlay(ctx, sc); // Track my night: a night's route, or a friend sharing their night (13_night.js)
  ctx.restore();
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if(sc<0.03){ ctx.font = "500 12px Inter,system-ui,sans-serif"; ctx.fillStyle = "#9A93AE"; PLACES.forEach(p=>{ const X = wX(p[1])*sc+tx, Y = wY(p[2])*sc+ty; if(X>0&&X<W&&Y>0&&Y<H){ ctx.fillText(p[0],X,Y); } }); }
  else if(sc<0.5){ ctx.font = "italic 500 11px Inter,system-ui,sans-serif"; ctx.fillStyle = "#8A839E"; AREAS.forEach(p=>{ const X = wX(p[1])*sc+tx, Y = wY(p[2])*sc+ty; if(X>0&&X<W&&Y>0&&Y<H) ctx.fillText(p[0],X,Y+26); }); }
  const heat = s.mapMode==="heat" && !s.pinning, d = idxDate(s.hidx), showBars = s.pinning || s.layers.bars, showTaxis = !s.pinning && s.layers.taxis;
  const P = k => [wX(BPOS[k][0])*sc+tx, wY(BPOS[k][1])*sc+ty];
  LBL = []; MK = [];
  const evCnt = {}; // events view: how many shows each place has in the chosen dates (dev note 24)
  if(!BUSY_ON && s.hmode==="busy") s.hmode = "bars";
  const busy = BUSY_ON && heat && showBars && s.hmode==="busy";
  if(busy){
    vis().filter(k=>BPOS[k] && BUSY[k]).forEach(k=>{ evCnt[k] = BUSY[k]; const [X,Y] = P(k), r = 22+12*BUSY[k], g = ctx.createRadialGradient(X,Y,0,X,Y,r); g.addColorStop(0,"rgba(255,80,160,.9)"); g.addColorStop(.5,"rgba(255,80,160,.35)"); g.addColorStop(1,"rgba(255,80,160,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X,Y,r,0,7); ctx.fill(); });
  }
  if(heat && showBars && s.hmode==="shows"){
    const rg = hRange(), cnt = evCnt; evIn(rg).forEach(e=>{ cnt[e.bar] = (cnt[e.bar]||0) + 1; });
    const mx = Math.max(1, ...vis().map(k=>cnt[k]||0)), per = Math.max(1, mx/4);
    vis().filter(k=>BPOS[k]).forEach(k=>{ const c = (cnt[k]||0)/per; if(!c) return; const [X,Y] = P(k), r = 26+14*Math.min(c,4), g = ctx.createRadialGradient(X,Y,0,X,Y,r); g.addColorStop(0,"rgba(255,90,54,.95)"); g.addColorStop(.5,"rgba(242,165,65,.45)"); g.addColorStop(1,"rgba(242,165,65,0)"); ctx.globalAlpha = Math.min(1,.45+.2*c); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X,Y,r,0,7); ctx.fill(); ctx.globalAlpha = 1; });
  }
  ctx.font = "700 12px Inter,system-ui,sans-serif";
  const showNight = new Set(events.filter(e=>e.date===d).map(e=>e.bar));
  const lstate = k => bars[k].evOnly ? (showNight.has(k) ? "open" : "closed") : openState(k, d, s.htime*30); // other venues (theatres, halls) light up on nights they have a show
  const lights = (heat && s.hmode==="bars") || !heat, pool = showBars ? (lights ? vis().filter(k=>(isBar(k) && (!heat || hasHours(k))) || showNight.has(k)) : vis()).filter(k=>BPOS[k]) : [];
  const order = lights ? pool.map(k=>[k, lstate(k)]).sort((x,y)=>({unknown:0,closed:1,open:2}[x[1]]-{unknown:0,closed:1,open:2}[y[1]])).map(x=>x[0])
    : heat ? pool : pool.slice().sort((x,y)=>(agg(vRev(x)) ? 1 : 0) - (agg(vRev(y)) ? 1 : 0)); // ratings map: unreviewed (green ?) drawn first, so rated pins sit on top
  let inView = order.filter(k=>{ const [X,Y] = P(k); return !(X<-40||X>W+40||Y<-40||Y>H+40); });
  if(heat && !lights){
    const none = new Path2D(); inView.filter(k=>!evCnt[k]).forEach(k=>{ const [X,Y] = P(k); none.moveTo(X + 2.5, Y); none.arc(X, Y, 2.5, 0, 7); });
    ctx.fillStyle = "rgba(200,190,220,.35)"; ctx.fill(none);
    // markers that would overlap merge into one showing their combined number of events, so no number hides under another
    const cl = [];
    inView.filter(k=>evCnt[k]).sort((x,y)=>evCnt[y] - evCnt[x]).forEach(k=>{
      const [X,Y] = P(k), c = cl.find(q=>Math.hypot(q.X - X, q.Y - Y) < 24);
      if(c){ c.n = busy ? Math.max(c.n, evCnt[k]) : c.n + evCnt[k]; c.ks.push(k); } else cl.push({X, Y, n:evCnt[k], ks:[k]});
    });
    cl.sort((a,b)=>a.n - b.n).forEach(c=>{
      const txt = busy ? "▲".repeat(c.n) : c.n > 99 ? "99+" : String(c.n), rr = busy ? 9 + 3*c.n : c.ks.length > 1 ? (c.n > 9 ? 15 : 13) : (c.n > 9 ? 13 : 11);
      ctx.fillStyle = busy ? "#FFD1E8" : "#FFF4E0"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.X,c.Y,rr,0,7); ctx.fill(); ctx.stroke();
      if(c.ks.length > 1){ ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.X,c.Y,rr+3,0,7); ctx.stroke(); } // a ring means several places
      ctx.fillStyle = "#14121A"; ctx.font = busy ? "800 8px Inter,system-ui,sans-serif" : "800 11px Inter,system-ui,sans-serif"; ctx.fillText(txt, c.X, c.Y+1);
      MK.push([c.X, c.Y]); if(sc>=0.1) LBL.push([c.X + (c.ks.length > 1 ? 4 : 0), c.Y, c.ks.length > 1 ? c.ks.length + " places" : busy ? SHORT[c.ks[0]] + " · " + BUSYW[c.n] : SHORT[c.ks[0]], "#F4F1EA", c.n]);
    });
    ctx.font = "700 12px Inter,system-ui,sans-serif";
    inView = [];
  }
  const dense = inView.length > 250; // zoomed out over many places: small dots batched by colour, no numbers
  if(lights && dense){
    const groups = {}, glows = [], add = (col, X, Y, r) => { (groups[col] = groups[col] || new Path2D()).moveTo(X + r, Y); groups[col].arc(X, Y, r, 0, 7); };
    inView.forEach(k=>{
      const [X,Y] = P(k), st = lstate(k), K = KINDS[kindOf(k)];
      if(s.area && !inArea(k)) add("#4A455C", X, Y, 2.5);
      else if(st==="open"){ add(K.fill, X, Y, 4.5); glows.push([X, Y, K]); }
      else add(st==="closed" ? K.ring : "#8E5BD6", X, Y, 3.5);
    });
    if(glows.length <= 500) glows.forEach(([X,Y,K])=>ctx.drawImage(glowSprite(K), X-14, Y-14, 28, 28)); // the glow is the slow part, so only when there are few
    Object.entries(groups).forEach(([col, path])=>{ ctx.fillStyle = col; ctx.fill(path); });
  }
  // Pins closer than about one pin's width are grouped into one numbered circle, unless fully zoomed in
  // (then places in the same building stay separate and their names find room around them).
  CLU = [];
  // Taxis join the same numbered circles as places (22 Dec 2026), so a taxi never sits on top of a cluster
  const txIn = showTaxis && !(lights && dense) ? tvis().filter(k=>BPOS[k]).filter(k=>{ const [X,Y] = P(k); return !(X<-40||X>W+40||Y<-40||Y>H+40); }) : [];
  let txGrouped = new Set();
  if(!(lights && dense) && sc < SCMAX * 0.8 && inView.length + txIn.length > 1){
    const pr = k => taxis[k] && !bars[k] ? 0.2 : lights ? ({open:3, unknown:1, closed:0}[lstate(k)] || 0) + (agg(vRev(k)) ? 0.5 : 0) : heat ? 0 : (agg(vRev(k)) ? 1 : 0);
    const keep = [];
    inView.concat(txIn).sort((x,y)=>pr(y) - pr(x)).forEach(k=>{ const [X,Y] = P(k), c = keep.find(q=>Math.hypot(q.X - X, q.Y - Y) < 34);
      if(c) c.ks.push(k); else keep.push({X, Y, ks:[k]}); });
    CLU = keep.filter(c=>c.ks.length > 1);
    const grouped = new Set(CLU.flatMap(c=>c.ks)); inView = inView.filter(k=>!grouped.has(k)); txGrouped = grouped;
  }
  const night0 = (()=>{ try{ return curNight(); }catch(e){ return TODAY; } })(), showTonight = new Set(events.filter(e=>e.date===night0 && !e.cancelled).map(e=>e.bar));
  (lights && dense ? [] : inView).forEach(k=>{
    const [X,Y] = P(k);
    let label = true; const g = heat ? null : agg(vRev(k));
    if(lights){
      const st = lstate(k), r = agg(vRev(k));
      if(s.area && !inArea(k)){ ctx.fillStyle = "#4A455C"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X,Y,5,0,7); ctx.fill(); ctx.stroke(); label = sc>=0.4; }
      else if(st==="open"){ const K = KINDS[kindOf(k)]; ctx.drawImage(glowSprite(K), X-32, Y-32, 64, 64);
        ctx.fillStyle = K.fill; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,r ? 15 : 12,0,7); ctx.fill(); ctx.stroke(); mkInner(ctx, k, X, Y, r, "#14121A", true); if(showTonight.has(k)) mkShow(ctx, X, Y, r ? 15 : 12); }
      else if(st==="closed"){ ctx.fillStyle = "#2B2838"; ctx.strokeStyle = KINDS[kindOf(k)].ring; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,r ? 14 : 11,0,7); ctx.fill(); ctx.stroke(); ctx.globalAlpha = .6; mkInner(ctx, k, X, Y, r, "#A9A2BC"); ctx.globalAlpha = 1; if(showTonight.has(k)) mkShow(ctx, X, Y, r ? 14 : 11); }
      else { ctx.globalAlpha = .75; ctx.fillStyle = "#8E5BD6"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,r ? 14 : 12,0,7); ctx.fill(); ctx.stroke(); mkInner(ctx, k, X, Y, r, "#fff"); ctx.globalAlpha = 1; if(showTonight.has(k)) mkShow(ctx, X, Y, r ? 14 : 12); }
      ctx.font = "700 12px Inter,system-ui,sans-serif";
    } else if(heat){
      const n = evCnt[k], txt = n > 99 ? "99+" : String(n), rr = n > 9 ? 13 : 11;
      ctx.fillStyle = "#FFF4E0"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,rr,0,7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#14121A"; ctx.font = "800 11px Inter,system-ui,sans-serif"; ctx.fillText(txt, X, Y+1); ctx.font = "700 12px Inter,system-ui,sans-serif";
    } else if(s.area && !inArea(k)){
      ctx.fillStyle = "#4A455C"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X,Y,5,0,7); ctx.fill(); ctx.stroke(); label = sc>=0.4;
    } else if(g){ // average rating from verified in-app reviews
      ctx.fillStyle = "#F2A541"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,15,0,7); ctx.fill(); ctx.stroke(); mkInner(ctx, k, X, Y, g, "#14121A", true); ctx.font = "700 12px Inter,system-ui,sans-serif";
    } else { // no verified in-app reviews yet
      ctx.fillStyle = "#3FBF7F"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,12,0,7); ctx.fill(); ctx.stroke(); mkInner(ctx, k, X, Y, null, "#0B0A10"); ctx.font = "700 12px Inter,system-ui,sans-serif";
    }
    MK.push([X, Y]); if(label && sc>=(g ? 0.1 : 0.4)) LBL.push([X, Y, SHORT[k], "#F4F1EA", heat && !lights ? evCnt[k] || 0 : (lights && lstate(k)==="open" ? 2 : 1) + (g || (lights && agg(vRev(k))) ? 0.5 : 0)]);
  });
  CLU.forEach(c=>{
    const n = c.ks.length, txt = n > 99 ? "99+" : String(n), anyOpen = lights && c.ks.some(k=>bars[k] && lstate(k)==="open"), rr = n > 9 ? 16 : 14;
    if(anyOpen) ctx.drawImage(glowSprite(KINDS[kindOf(c.ks.find(k=>bars[k] && lstate(k)==="open"))]), c.X-32, c.Y-32, 64, 64);
    ctx.fillStyle = "#F4F1EA"; ctx.strokeStyle = "#0B0A10"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.X,c.Y,rr,0,7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#F2A541"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.X,c.Y,rr+3,0,7); ctx.stroke(); // the ring says "several places"
    ctx.fillStyle = "#14121A"; ctx.font = "800 12px Inter,system-ui,sans-serif"; ctx.fillText(txt, c.X, c.Y+1);
    MK.push([c.X, c.Y]);
  });
  ctx.font = "700 12px Inter,system-ui,sans-serif";
  if(showTaxis){ // taxis are green round lights like the places; the list and key say “taxi” in words
    const [td, tt] = taxiWhen(), rr = (X,Y,h) => { ctx.beginPath(); ctx.roundRect(X-h,Y-h,2*h,2*h,4); };
    tvis().forEach(k=>{
      if(txGrouped.has(k)) return; // drawn inside a numbered circle
      const [X,Y] = P(k); if(X<-40||X>W+40||Y<-40||Y>H+40) return;
      const st = openState(k, td, tt), n = recN(k); // round lights like the places, in taxi green; T or the number of recommendations
      if(st==="open"){ ctx.drawImage(glowSprite(TAXI_K), X-32, Y-32, 64, 64); ctx.fillStyle = TAXI_FILL; ctx.strokeStyle = "#0B0A10"; }
      else if(st==="closed"){ ctx.fillStyle = "#1F3329"; ctx.strokeStyle = TAXI_K.ring; }
      else { ctx.fillStyle = st==="plain" ? TAXI_FILL : "#2E8F5C"; ctx.strokeStyle = "#0B0A10"; } // hours unknown: a softer green
      ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X,Y,12,0,7); ctx.fill(); ctx.stroke();
      if(st==="closed") ctx.globalAlpha = .6; ctx.font = "12px system-ui,'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif"; ctx.fillText("🚕", X, Y+1); ctx.globalAlpha = 1;
      if(n){ ctx.fillStyle = "#14121A"; ctx.strokeStyle = TAXI_FILL; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X+10, Y-10, 7, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#BFF5D4"; ctx.font = "800 9px Inter,system-ui,sans-serif"; ctx.fillText(n > 9 ? "9+" : String(n), X+10, Y-9); } // how many bars recommend them
      MK.push([X, Y]); if(sc>=0.1) LBL.push([X, Y, SHORT[k], "#BFF5D4", st==="open" ? 2 : 1]);
    });
    ctx.font = "700 12px Inter,system-ui,sans-serif";
  }
  drawLabels(ctx, W, H);
  if(!s.pinning){ // The blue marker. Until someone has placed it, it's hollow and asks to be moved instead of claiming to be them.
    const X = wX(s.user.lng)*sc+tx, Y = wY(s.user.lat)*sc+ty, on = s.youSet, txt = on ? "You" : "Drag me to where you are";
    ctx.fillStyle = on ? "rgba(76,154,255,.25)" : "rgba(76,154,255,.15)"; ctx.beginPath(); ctx.arc(X,Y,20,0,7); ctx.fill();
    const mk = on && (lookOn("mark") || lookOn("pic")), lY = Y - (mk ? 26 : 20); // a marker from the points shop goes on top of the map (youLayer), so it can move
    if(!mk){ ctx.fillStyle = on ? "#4C9AFF" : "#14121A"; ctx.strokeStyle = on ? "#fff" : "#8FC0FF"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(X,Y,9,0,7); ctx.fill(); ctx.stroke(); }
    youLayer(mk, X, Y);
    ctx.font = "700 11px Inter,system-ui,sans-serif"; const tw = ctx.measureText(txt).width/2 + 6, tX = X>-20 && X<W+20 ? Math.max(tw, Math.min(W-tw, X)) : X;
    ctx.lineWidth = 3; ctx.strokeStyle = "#0B0A10"; ctx.strokeText(txt,tX,lY); ctx.fillStyle = "#cfe3ff"; ctx.fillText(txt,tX,lY);
  }
  else youLayer(false);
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
  mapV(cv);
  attachMap(cv);
  drawMap();
  loadMap();
}
// The part of the map on screen. s.mv is empty for a moment whenever the map has to be framed again (the lists have just loaded, or
// the district changed), and someone can be pinching or dragging in that moment, so nothing below may use s.mv without asking for it here.
function mapV(cv){
  if(!s.mv){
    if(!s.youSet) s.user = distMid(s.dist) || s.user; // a "You" marker nobody has placed waits in the middle of the district; a placed one stays put
    s.mv = fitBars(cv._w, cv._h);
  }
  return s.mv;
}
const screenToWorld = (cv,x,y) => { const r = cv.getBoundingClientRect(), v = mapV(cv); return [v.cx + (x-r.left-cv._w/2)/v.sc, v.cy + (y-r.top-cv._h/2)/v.sc]; };
const worldToScreen = (cv,X,Y) => { const v = mapV(cv); return [(X-v.cx)*v.sc + cv._w/2, (Y-v.cy)*v.sc + cv._h/2]; };
function zoomBy(cv, f, px, py){
  const v = mapV(cv), nsc = Math.min(SCMAX, Math.max(scMin(cv._w), v.sc*f)), q = screenToWorld(cv, cv.getBoundingClientRect().left+px, cv.getBoundingClientRect().top+py);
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
    else if(mode==="pan"){ const v = mapV(cv); v.cx -= dx/v.sc; v.cy -= dy/v.sc; redraw(); }
    else if(mode==="user"){ const w = screenToWorld(cv,e.clientX,e.clientY); s.user = {lng:toLng(w[0]), lat:toLat(w[1])}; redraw(); }
    else if(mode==="lasso"){ s.lasso.push(screenToWorld(cv,e.clientX,e.clientY)); redraw(); }
  });
  const end = e=>{
    const p = ptrs.get(e.pointerId); if(!p) return;
    ptrs.delete(e.pointerId);
    if(mode==="pinch"){ if(ptrs.size<2){ mode = null; pinch = 0; } return; }
    if(mode==="lasso"){ if(s.lasso && s.lasso.length>=8){ s.area = s.lasso; s.drawing = false; s.dist = "Custom"; s.limit = 40; if(s.custom){ s.custom = false; s.tab = s.backTab || "bars"; window.scrollTo(0,0); } } s.lasso = null; mode = null; render(true); return; }
    if(mode==="user"){ mode = null; if(moved<8 && !s.youSet) return; // a tap isn't a move
      const first = !s.youSet; if(s.follow) followStop(); s.youSet = true; saveYou();
      if(first || s.mapMode!=="heat") render(true); else updateHeat(); return; }
    if(mode==="pan" && moved<8 && !s.pinning){
      const cq = CLU.find(c=>Math.hypot(p.x - c.X, p.y - c.Y) < 22);
      if(cq){ mode = null; zoomBy(cv, 3, cq.X, cq.Y); return; }
      let best = null, bd = 26;
      (s.layers.bars ? vis() : []).concat(s.layers.taxis ? tvis() : []).filter(k=>BPOS[k]).forEach(k=>{ const q = worldToScreen(cv, wX(BPOS[k][0]), wY(BPOS[k][1])), d = Math.hypot(p.x-q[0], p.y-q[1]) + (s.mapMode!=="heat" && bars[k] && !agg(vRev(k)) ? 8 : 0); if(d<bd){ bd = d; best = k; } }); // a rated pin drawn on top wins a tap over an unreviewed one under it
      mode = null; if(best){ if(taxis[best]) openTaxi(best); else openBar(best); return; }
    }
    mode = null;
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  cv.addEventListener("wheel", e=>{ e.preventDefault(); const r = cv.getBoundingClientRect(); zoomBy(cv, e.deltaY<0 ? 1.3 : 1/1.3, e.clientX-r.left, e.clientY-r.top); }, {passive:false});
}
window.addEventListener("resize", ()=>{ const cv = document.getElementById("mapcv"); if(cv){ initMap(); } });
const fmtLong = remember(d => new Date(d+"T12:00:00").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"long",year:"numeric"}));
// The shows heat map covers a range of days: one day, a week or a month from the chosen date, or the visitor's own dates
// (for example their holiday). It opens on a month, so the first view shows the most going on.
const HRANGE = {day:["Day",1], week:["Week",7], month:["Month",30], custom:["Your dates",0]};
const hRange = () => {
  const r = s.layers.taxis ? "day" : s.hrange || "month"; // with taxis on, the map is about one night at a set time
  const d = hDay();
  if(r==="custom"){ const a = s.hfrom || d, b = s.hto || a; return a<=b ? [a,b] : [b,a]; }
  return [d, addDays(d, HRANGE[r][1] - 1)];
};
// The first day the events map covers. Until someone picks a date it starts from the night we're in,
// so after midnight last night's shows are still there. ("Open now" goes by the calendar date, s.hidx, because it has a time too.)
const hShows = () => s.hmode==="shows" && s.layers.bars && !s.layers.taxis;
const hDay = () => s.hNow ? TODAY : idxDate(s.hidx);
// A day someone picked stays put; picking the day we're in keeps following the clock
const hPick = i => { s.hidx = Math.min(MAXI, Math.max(0, i)); s.hNow = idxDate(s.hidx)===(hShows() ? TODAY : nowIso()); };
// Shows between two dates, optionally at one place. Match showings live in the Sports tab, so they're left out.
// The events list was walked once per place (2,700 places x 1,300 shows on every redraw of the events map),
// so shows in a date range are grouped by place once and kept until the current piece of work ends.
// Copies are returned, so a caller that sorts its list can't disturb the kept one.
let _evC = null;
const evGroup = (a, b) => {
  const key = a + "|" + b + "|" + events.length;
  if(_evC && _evC.ev===events && _evC.key===key) return _evC;
  const all = [], by = new Map();
  for(const e of events) if(e.date>=a && e.date<=b && !e.fx){ all.push(e); const l = by.get(e.bar); if(l) l.push(e); else by.set(e.bar, [e]); }
  if(!_evC) queueMicrotask(()=>{ _evC = null; });
  return _evC = {ev:events, key, all, by};
};
const evIn = ([a,b],k) => { const g = evGroup(a, b); return k ? (g.by.get(k) || []).slice() : g.all.slice(); };
const evInCount = ([a,b],k) => (evGroup(a, b).by.get(k) || []).length;
const fmtShort = fmt;
const rangeTitle = ([a,b]) => a===b ? fmtLong(a) : `${fmtShort(a)}${a.slice(0,4)!==b.slice(0,4) ? " " + a.slice(0,4) : ""} to ${fmtShort(b)} ${b.slice(0,4)}`;
const rangeWord = ([a,b]) => a===b ? "on this day" : "in these dates";
function heatSummary(rg){
  const vs = visSet(), e = evIn(rg).filter(x=>vs.has(x.bar)), n = new Set(e.map(x=>x.bar)).size;
  if(!e.length) return `No events published ${rangeWord(rg)}.`;
  const byD = {}; evIn(rg).forEach(x=>{ const dd = bars[x.bar] && bars[x.bar].dist; if(dd && (s.dist==="All" || s.dist==="Custom" || dd===s.dist)) byD[dd] = (byD[dd]||0) + 1; });
  const top = Object.entries(byD).sort((x,y)=>y[1]-x[1]).map(([dd,c])=>`${esc(dd)} ${c}`).join(" · ");
  return `${e.length} event${e.length===1?"":"s"} at ${n} venue${n===1?"":"s"}. Bigger and brighter means more events.${s.dist==="All" && top ? ` By district: ${top}.` : ""}`;
}
// Busy now (dev note 3): a rough level for each place from check-ins in the last 2 hours. Never who, never an exact count.
// Switched off for now (owner, 18 Dec 2026): the button is hidden and nothing is fetched. Set to true to bring it back.
const BUSY_ON = false;
let BUSY = {}, busyAt = 0;
const BUSYW = ["", "A few people in", "Busy", "Packed"];
async function loadBusy(force){
  if(!BUSY_ON || !sb || (!force && Date.now() - busyAt < 55000)) return;
  busyAt = Date.now(); const {data, error} = await sb.rpc("busy_now");
  if(!error && data){ BUSY = data; if(s.tab==="map" && s.hmode==="busy") updateHeat(); }
}
// The map's date and time follow the Cyprus clock while the page stays open, until someone picks another day (s.hNow off)
// or moves the time slider (s.htimeSet; a time chosen for today is dropped when the day changes).
function mapClock(){
  if(!s.hNow) return false;
  const n = cyNow(), t = n.getHours()*2 + (n.getMinutes()>=30 ? 1 : 0), i = Math.min(MAXI, Math.max(0, idxOf(isoOf(n))));
  if(i===s.hidx && (s.htimeSet || t===s.htime)) return false;
  s.hidx = i; s.htime = t; s.htimeSet = false; return true;
}
setInterval(()=>{ if(!document.hidden && mapClock() && s.tab==="map" && !s.view && s.mapMode==="heat") render(true); }, 60000);
if(BUSY_ON) setInterval(()=>{ if(s.tab==="map" && s.mapMode==="heat" && s.hmode==="busy" && !document.hidden) loadBusy(); }, 60000);
function busyList(){
  const near = k => BPOS[k] ? kmTo(k) : 1e9, all = vis().filter(k=>BUSY[k]).sort((a,b)=>(BUSY[b] - BUSY[a]) || (near(a) - near(b)));
  if(!busyAt) return `<p class="muted">Loading…</p>`;
  if(!all.length) return `<p class="muted">No one has checked in here in the last 2 hours. Check back later, or switch to Open now.</p>`;
  return `<p class="muted">${all.length} ${all.length===1 ? "place has" : "places have"} had check-ins in the last 2 hours, busiest first.</p>` + all.slice(0,s.limit).map(k=>`<button class="card" data-bar="${k}"><b>${esc(bars[k].name)}</b><span class="muted">${"▲".repeat(BUSY[k])} ${BUSYW[BUSY[k]]} · ${esc(bars[k].area || bars[k].dist || "")}${BPOS[k] && s.me ? ` · ${kmTo(k).toFixed(1)} km` : ""}</span></button>`).join("");
}
function heatList(rg){
  const many = rg[0]!==rg[1], ks = vis().filter(k=>evInCount(rg,k)).sort((x,y)=>(!!bars[x].noPin - !!bars[y].noPin) || evInCount(rg,y) - evInCount(rg,x)); // places not on the map yet go last
  if(!ks.length) return `<div class="card"><p class="muted">No events published ${rangeWord(rg)}.</p></div>`;
  return ks.slice(0,s.limit).map(k=>{ const es = evIn(rg,k).sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:0), shown = es.slice(0,6);
    return foldCard("hbar:" + k, `${esc(bars[k].name)} <span class="muted" style="font-weight:400">· ${es.length} event${es.length===1?"":"s"}${bars[k].noPin ? " · not on the map yet" : ""}</span>`, ks.length<=3, `<p class="evbar"><span aria-hidden="true">${kindIcon(k)}</span> ${kindLabel(k)}: <button class="lnk" data-bar="${k}">${esc(bars[k].name)}</button> <span class="muted">(opens its page)</span></p>${shown.map(e=>`<p class="${evCls(e).trim()}"${evBg(e)}><b>${many ? fmtShort(e.date)+", " : ""}${e.time}</b> · 🎟 Event: ${showLink(e)}</p>`).join("")}${es.length>shown.length ? `<p class="muted">and ${es.length-shown.length} more on its page.</p>` : ""}<div class="chips"><button data-bar="${k}">${kindLabel(k)} profile</button>${[...new Set(es.flatMap(actsOf))].slice(0,4).map(a=>{ const ac = acts.find(x=>x.id===a); return ac ? `<button data-act="${a}">${ac.name}</button>` : ""; }).join("")}</div>`); }).join("") + moreBtn(ks.length);
}
function lightsList(d,t){
  // Only bars open at the chosen time, nearest first (closed ones and ones without hours are left out)
  const total = vis().filter(k=>isBar(k) && hasHours(k)).length, w = placeWord();
  const all = nearSort(vis().filter(k=>isBar(k) && openState(k,d,t*30)==="open")).map(k=>[k, "open"]);
  if(!all.length) return `<p class="muted">None of the ${total} ${w} here are open at ${hhmm(t)}. Try another time.</p>`;
  return `<p class="muted">${all.length} of ${total} ${w} open at ${hhmm(t)}, ${s.youSet ? "nearest first" : NEAR_ELSE}.${nearBtn()} The number in a light is the rating (★). Places without one aren’t reviewed yet and show an icon for the kind of place. ♪ means a show tonight.</p>` + all.slice(0,s.limit).map(([k,st])=>{ const r = agg(vRev(k)); return `<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px"><span class="lt ${st==="unknown" ? "q" : st}" aria-hidden="true">${r ? r.avg.toFixed(1) : kindIcon(k)}</span><span><b>${bars[k].name}</b>${kindWord(k)!=="bar" ? ` <span class="muted">· ${kindLabel(k)}</span>` : ""}<br><span class="muted">${st==="open" ? "Open at "+hhmm(t) : st==="closed" ? "Closed at "+hhmm(t) : "Opening hours not published"} · ${r ? `rated ${r.avg.toFixed(1)} from ${r.n} review${r.n===1?"":"s"}` : "no reviews yet"}${awayBit(k)}</span></span></button>`; }).join("") + moreBtn(all.length);
}
function updateHeat(){
  const rgOn = hShows(), d = rgOn ? hDay() : idxDate(s.hidx), dl = document.getElementById("hdl"), sm = document.getElementById("hsum"), l = document.getElementById("hlist"), tl = document.getElementById("htl");
  if(dl && s.hmode==="busy"){ dl.textContent = "Busy now: the last 2 hours"; }
  else if(dl) dl.textContent = rgOn ? rangeTitle(hRange()) : fmtLong(d) + (s.hmode==="bars" || s.layers.taxis ? ", " + hhmm(s.htime) : "");
  const di = document.getElementById("hd"); if(di && di.value!==d) di.value = d;
  const tx = document.getElementById("txlist"); if(tx) tx.innerHTML = taxiListHtml();
  if(sm && s.hmode==="shows") sm.textContent = heatSummary(hRange());
  if(l && s.mapMode==="heat") l.innerHTML = s.hmode==="busy" ? busyList() : s.hmode==="bars" ? lightsList(d,s.htime) : heatList(rgOn ? hRange() : [d,d]);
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
    if(p) youFrom(p);
    p ? ok(p) : fail(err || {code:3}); };
  const take = p => { if(done) return; if(!best || p.coords.accuracy < best.coords.accuracy) best = p; if(p.coords.accuracy <= 60) end(p); };
  t1 = setTimeout(()=>{ if(best) end(best); }, 8000);
  t2 = setTimeout(()=>end(best, {code:3}), 25000);
  if(BG){
    // In the app the native bridge hands back the watcher id straight away (not a promise), so wrap it either way.
    let w; try { w = BG.addWatcher({requestPermissions:true, stale:false}, (loc, err)=>{
      if(err) return end(null, {code: err.code==="NOT_AUTHORIZED" ? 1 : 2});
      take({coords:{latitude:loc.latitude, longitude:loc.longitude, accuracy:loc.accuracy || 999}, mock:loc.simulated===true});
    }); } catch(err){ return end(null, {code:2}); }
    Promise.resolve(w).then(id=>{ nid = id; if(done) BG.removeWatcher({id}).catch(()=>{}); }).catch(()=>end(null, {code:2}));
    return;
  }
  if(!navigator.geolocation) return end(null, {code:2});
  wid = navigator.geolocation.watchPosition(p=>{ if(Date.now() - p.timestamp > 30000) return; take(p); }, err=>{ if(err.code===1) end(null, err); }, {enableHighAccuracy:true, maximumAge:0, timeout:25000});
}
/* Live follow (owner, 21 Dec 2026): after "Use my location" finds you, the blue "You" marker keeps following the
   phone while the map is open, until they tap "Stop", drag the marker somewhere else, or leave the page in the background
   (it picks up again when they come back). Positions only move the marker on this device; nothing is sent. */
let FOLW = null, followSaved = 0;
function followStart(){
  if(FOLW) return; FOLW = {wid:null, nid:null};
  const take = (lat, lng, acc) => { if(!s.follow || acc > 150 || !inCyprus(lat, lng)) return;
    s.user = {lat, lng}; s.youSet = true; if(Date.now() - followSaved > 30000){ followSaved = Date.now(); saveYou(); }
    if(s.tab==="map" && typeof redraw==="function") redraw(); };
  const BG = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins ? window.Capacitor.Plugins.BackgroundGeolocation : null;
  if(BG){ try{ const w = BG.addWatcher({requestPermissions:false, stale:false, distanceFilter:5}, (loc, err)=>{ if(!err && loc) take(loc.latitude, loc.longitude, loc.accuracy || 999); });
      Promise.resolve(w).then(id=>{ if(FOLW) FOLW.nid = id; else BG.removeWatcher({id}).catch(()=>{}); }).catch(()=>{}); }catch(err){} return; }
  if(navigator.geolocation) FOLW.wid = navigator.geolocation.watchPosition(p=>take(p.coords.latitude, p.coords.longitude, p.coords.accuracy || 999), ()=>{}, {enableHighAccuracy:true, maximumAge:5000, timeout:30000});
}
function followPause(){
  if(!FOLW) return; const f = FOLW; FOLW = null; saveYou();
  if(f.wid!==null && navigator.geolocation) navigator.geolocation.clearWatch(f.wid);
  const BG = window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins.BackgroundGeolocation : null;
  if(f.nid!==null && BG) BG.removeWatcher({id:f.nid}).catch(()=>{});
}
function followStop(){ s.follow = false; followPause(); }
document.addEventListener("visibilitychange", ()=>{ if(document.hidden) followPause(); else if(s.follow) followStart(); });
// Puts the blue marker where the device is, then runs then(). The position is remembered on this device only (setYou); it is never sent anywhere.
function locateMe(b, then){
  if(!navigator.geolocation){ s.note = "locMapNone"; render(true); return; }
  if(b){ b.disabled = true; b.innerHTML = `<span aria-hidden="true">📍</span> Finding you…`; }
  getFix(p=>{
    const lat = p.coords.latitude, lng = p.coords.longitude;
    if(!inCyprus(lat, lng)){ s.note = "locOutside"; render(true); return; }
    setYou(lat, lng); then(lat, lng); render(true);
  }, err=>{ s.note = err.code===1 ? "locMapDenied" : "locMapFail"; render(true); });
}
// "Use my location" on the map: the marker follows you and the map centres on it, with the three nearest places in view
function locateOnMap(lat, lng){
  s.follow = true; followStart();
  const cv = document.getElementById("mapcv"), near = (s.layers.bars ? vis() : []).concat(s.layers.taxis ? tvis() : []).filter(k=>BPOS[k]).sort((x,y)=>kmTo(x)-kmTo(y)).slice(0,3);
  const xs = [wX(lng)].concat(near.map(k=>wX(BPOS[k][0]))), ys = [wY(lat)].concat(near.map(k=>wY(BPOS[k][1])));
  const x0 = Math.min(...xs)-300, x1 = Math.max(...xs)+300, y0 = Math.min(...ys)-300, y1 = Math.max(...ys)+300;
  const W = cv ? cv._w : 360, H = cv ? cv._h : 500;
  s.mv = {cx:wX(lng), cy:wY(lat), sc:Math.max(scMin(W), Math.min(1, W/2/Math.max(wX(lng)-x0, x1-wX(lng)), H/2/Math.max(wY(lat)-y0, y1-wY(lat))))};
}
// data-locate: "" = on the map, "list" = only so a list can show the nearest first, "stop" = stop following
app.addEventListener("click", e=>{
  const b = e.target.closest("[data-locate]"); if(!b) return;
  if(b.dataset.locate==="stop"){ followStop(); render(true); return; }
  locateMe(b, b.dataset.locate==="list" ? ()=>{} : locateOnMap);
});
// "Nearest to you" on the Bars list needs a location first
app.addEventListener("click", e=>{
  const b = e.target.closest('[data-sort="near"]'); if(!b || s.youSet) return;
  e.stopImmediatePropagation(); e.stopPropagation(); locateMe(b, ()=>{ s.sort = "near"; });
}, true);
function mapListHtml(){
  const rk = ranks();
  const keys = vis().slice().sort(s.msort==="rank" ? (a,b)=>(rk.pos[a]||99)-(rk.pos[b]||99) || kmTo(a)-kmTo(b) : (a,b)=>kmTo(a)-kmTo(b));
  return keys.slice(0,s.limit).map(k=>{ const g = agg(vRev(k)); return `<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(bars[k].name)}<span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area}${awayBit(k)} · ${g ? g.avg.toFixed(1)+" ("+g.n+")" : "no reviews"}${s.area && !inArea(k) ? " · outside your area" : ""}</span><br><span class="muted">${nextShow(k)}</span></span></button>`; }).join("") + moreBtn(keys.length);
}
// Map buttons sit on the map itself, like most map apps: zoom top right, "where am I" bottom left, framing bottom right
const mapCtl = () => `<div class="mctl tr"><button class="mbtn" data-zoom="in" aria-label="Zoom in" title="Zoom in">+</button><button class="mbtn" data-zoom="out" aria-label="Zoom out" title="Zoom out">−</button></div>
  <div class="mctl tl">${mapCiBtn()}${s.acct ? nightBtn() : ""}${nightMapCtl()}</div>
  <div class="mctl bl">${s.follow ? `<button class="mbtn txt" data-locate="stop" aria-pressed="true"><span aria-hidden="true">📍</span> Following you · Stop</button>` : `<button class="mbtn txt" data-locate><span aria-hidden="true">📍</span> Use my location</button>`}</div>
  <div class="mctl br"><button class="mbtn" data-zoom="me" aria-label="Centre on you" title="Centre on you"><span aria-hidden="true">◎</span></button><button class="mbtn" data-zoom="cyprus" aria-label="Show all of Cyprus" title="All of Cyprus"><span aria-hidden="true">⤢</span></button></div>`;
const mapCanvas = label => `<canvas id="mapcv" role="img" aria-label="${label}" style="display:block;width:100%;height:60vh;background:#1B1924;border-radius:16px;touch-action:none"></canvas><div id="youlay" aria-hidden="true"></div>`;
const TAXI_KEY = when => !when ? `Green markers are taxi firms. Taxis aren’t rated by the public: each shows a 🚕, and the small number on it is how many bars recommend the firm. Switch to the heat map to see which ones are open. Every taxi here has its own website and phone number. Never drink and drive.` : `Green markers are taxi firms: lit up when open ${when}, dark when closed, and a softer green when we don’t know their hours. Each shows a 🚕, and the small number on it is how many bars recommend the firm. Every taxi here has its own website and phone number. Never drink and drive.`;
function mapView(){
  if(s.pinning) return (s.pinning==="venue" && s.vloc ? `<h1 style="font-size:24px">Move ${esc(bars[s.vloc.k] ? bars[s.vloc.k].name : "your venue")}’s pin</h1><p><b>This is where people check in.</b> <span class="muted">Move the map until the orange pin sits on your entrance, then tap “Set location”. Zoom in to see the streets and buildings.</span></p>` : `<h1 style="font-size:24px">Place the pin</h1><p class="muted">Move the map until the pin points at the place’s entrance. Zoom in to see the streets and buildings.</p>`)
    + `${mapCanvas("Map with a pin in the middle. Move the map to place it.")}<div class="chips"><button class="cta" data-pin="use">${s.pinning==="venue" ? "📍 Set location" : "Use this spot"}</button><button data-pin="cancel">Cancel</button><button data-zoom="in" aria-label="Zoom in">+</button><button data-zoom="out" aria-label="Zoom out">−</button><button data-locate>Use my location</button></div><p class="muted" id="mapstatus">${mapStatusText()}</p>`;
  const heat = s.mapMode==="heat", hb = s.hmode==="bars", hbz = BUSY_ON && s.hmode==="busy", d = idxDate(s.hidx), L = s.layers;
  if(heat && hbz && L.bars) loadBusy();
  const seg = ""; // one map: open/closed lights carry each bar's rating (testers, Dec 2026)
  const layers = `<div class="chips" role="group" aria-label="What to show on the map"><span class="sr-only">Show:</span>${Object.entries(KINDS).map(([x, K])=>{ const on = s.kinds[x] !== false; return `<button data-pkind="${x}" class="${on?"on":""}" aria-pressed="${on}" style="${kindBtnCss(K.fill, on)}">${on?"✓ ":`<span class="kdot" style="background:${K.fill}" aria-hidden="true"></span>`}${K.many}</button>`; }).join("")}<button data-layer="taxis" class="${L.taxis?"on":""}" aria-pressed="${L.taxis}" style="${kindBtnCss(TAXI_FILL, L.taxis)}">${L.taxis?"✓ ":`<span class="kdot" style="background:${TAXI_FILL}" aria-hidden="true"></span>`}Taxis</button></div>`;
  const sub = heat && L.bars ? `<div class="seg"><button data-hmode="shows" class="${hb||hbz?"":"on"}" aria-pressed="${!hb&&!hbz}">Events</button><button data-hmode="bars" class="${hb?"on":""}" aria-pressed="${hb}">Open now</button>${BUSY_ON ? `<button data-hmode="busy" class="${hbz?"on":""}" aria-pressed="${hbz}">Busy now</button>` : ""}</div>` : "";
  const timed = hb && L.bars || L.taxis, rgOn = L.bars && !hb && !hbz && !L.taxis, hr = s.hrange || "month", rg = rgOn ? hRange() : [d,d], stepN = rgOn ? (HRANGE[hr][1] || 1) : 1, stepW = stepN===1 ? "day" : stepN===7 ? "week" : "30 days";
  const rangeSeg = rgOn ? `<div class="seg" role="group" aria-label="How many days to show">${Object.entries(HRANGE).map(([k,[lab]])=>`<button data-hrange="${k}" class="${hr===k?"on":""}" aria-pressed="${hr===k}">${lab}</button>`).join("")}</div>` : "";
  const datePick = rgOn && hr==="custom"
    ? `<p class="muted">Pick the dates you’re here, for example your holiday, to see where the most is going on.</p><div class="chips"><label class="muted" for="hf">From</label><input type="date" id="hf" data-hfrom value="${rg[0]}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"><label class="muted" for="hto">To</label><input type="date" id="hto" data-hto value="${rg[1]}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"></div>`
    : `<label class="muted" for="hd">${rgOn && stepN>1 ? "Starting" : "Date"}</label><div class="chips"><button data-hstep="${-stepN}" aria-label="Previous ${stepW}">‹</button><input type="date" id="hd" data-hdate value="${rg[0]}" min="${idxDate(0)}" max="${idxDate(MAXI)}" style="flex:1;min-width:0"><button data-hstep="${stepN}" aria-label="Next ${stepW}">›</button></div>`;
  const when = heat && hbz && L.bars && !L.taxis ? `<div class="card"><h3 id="hdl">Busy now: the last 2 hours</h3><p class="muted">Pink glows show where people have checked in during the last 2 hours and haven’t left yet. ▲ means a few people, ▲▲ busy and ▲▲▲ packed. It only ever shows how busy a place is, never who is there. It updates every minute.</p><div class="chips"><button data-busyre>Refresh</button></div></div>`
    : heat ? `<div class="card"><h3 id="hdl">${rgOn ? rangeTitle(rg) : fmtLong(d) + (timed ? ", "+hhmm(s.htime) : "")}</h3>${L.bars && !hb && !hbz ? `<p class="muted" id="hsum">${heatSummary(rg)}</p>` : ""}
    ${rangeSeg}${datePick}
    ${timed ? `<label class="muted" for="ht">Time: <b id="htl">${hhmm(s.htime)}</b></label><input type="range" id="ht" data-ht min="0" max="47" step="1" value="${s.htime}" style="width:100%;accent-color:var(--accent)">` : ""}<div class="chips"><button data-hnow>Right now</button></div></div>` : "";
  const area = !L.bars || !hb ? "" : s.drawing ? `<div class="chips"><button data-area="cancel">Cancel drawing</button></div><p class="muted"><b>Drag on the map to outline your area.</b></p>` : s.dist==="Custom" && s.area ? `<div class="chips"><button data-area="redraw">Redraw area</button><button data-area="clear">Clear area</button></div>` : "";
  const key = [L.bars ? (heat ? (hbz ? `Pink glows show where people have checked in during the last 2 hours: ▲ a few people, ▲▲ busy, ▲▲▲ packed, and the name says it in words. Faint dots are places with no check-ins right now.` : hb ? `Round lights are places to go: lit when open, dark when closed. The light’s colour shows the kind of place (bar, taverna, restaurant, café or other venue), and the list below says it in words. Other venues, like theatres and halls, light up on nights they have a show. The number inside is the rating (★). Places not reviewed yet show an icon instead: 🍺 bar, 🫒 taverna, 🍴 restaurant, ☕ café, 🎤 other venue. A purple ♪ means there’s a show tonight.` : `Glows show places with events, and the number on each marker is how many events it has ${L.taxis ? "on this day" : (s.hrange||"month")==="day" ? "on this day" : "in the chosen dates"}: bigger and brighter means more. A ring round a marker means several places close together, added up. Faint dots are places with nothing on.${L.taxis ? " Turn taxis off to see a week, a month or your own dates." : ""}`) : `Round pins are bars, showing their average rating from verified visits. A green <b>?</b> means no verified in-app reviews yet.${s.dist==="Custom" && s.area ? " Only bars inside your drawn area are shown." : ""}`) : "", L.taxis ? TAXI_KEY(heat ? "at the chosen time" : "") : "", !L.bars && !L.taxis ? "Turn on bars or taxis to see them on the map." : ""].filter(Boolean).map(x=>`<p class="muted">${x}</p>`).join("");
  const label = "Map of Cyprus" + (L.bars ? " with the bars marked" : "") + (L.taxis ? (L.bars ? " and" : " with") + " taxi firms marked" : "") + ". The same places are listed below.";
  const sorts = !heat && L.bars ? `<div class="chips"><button data-msort="near" class="${s.msort==="rank"?"":"on"}">Nearest</button><button data-msort="rank" class="${s.msort==="rank"?"on":""}">Best rated</button></div>` : "";
  const barList = !L.bars ? "" : hbz ? foldCard("busylist", "Busy places, busiest first", true, `<div id="hlist" style="display:flex;flex-direction:column;gap:12px">${busyList()}</div>`) : hb ? foldCard("openlist", "Open " + placeWord() + (s.youSet ? ", nearest first" : ""), false, `<div id="hlist" style="display:flex;flex-direction:column;gap:12px">${lightsList(d,s.htime)}</div>`) : `<div id="hlist">${heatList(rgOn ? rg : [d,d])}</div>`;
  const taxiList = L.taxis ? foldCard("taxilist", s.youSet ? "Taxis nearest to you" : "Taxis", true, `<div id="txlist" style="display:flex;flex-direction:column;gap:12px">${taxiListHtml()}</div>`) : "";
  return head() + seg + `<div class="mapctl">${sub}${layers}</div>` + area + (key ? `<div class="card mapkey">${key}</div>` : "") + `<div class="mapwrap">${mapCanvas(label)}${mapCtl()}</div><p class="muted" id="lblhid" style="margin:4px 2px 0;font-size:13px"></p>` + friendNightsCard() + distChips(true) + (s.drawing ? "" : `<div class="chips"><button data-lb="area">🏅 Leaderboards for ${esc(lbAreaName())}</button></div>`) + when
    + `<p class="muted" id="mapstatus">${mapStatusText()}</p><details class="maphelp"><summary>How to use the map</summary><p class="muted">Drag to move, pinch or scroll to zoom, tap a pin to open it. ◎ centres the map on you and ⤢ shows all of Cyprus. Tap “Use my location” to put the blue “You” marker where you are, or drag it to plan where you’ll be: distances are measured from it. Your location stays on this device and isn’t sent to us. Positions are approximate, so don’t use this map for navigation.</p></details><p class="muted mapcredit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL) and © Overture Maps Foundation</p>`
    + taxiList + sorts + barList + (L.bars ? openPlansHtml() + addPromptHtml() : "");
}
app.addEventListener("click", e=>{
  const z = e.target.closest("[data-zoom]"), m = e.target.closest("[data-mmode]"), hm = e.target.closest("[data-hmode]"), st = e.target.closest("[data-hstep]"), ar = e.target.closest("[data-area]"), ms = e.target.closest("[data-msort]"), hn = e.target.closest("[data-hnow]"), cv = document.getElementById("mapcv");
  if(z && cv){
    if(z.dataset.zoom==="in") zoomBy(cv,1.6,cv._w/2,cv._h/2);
    else if(z.dataset.zoom==="out") zoomBy(cv,1/1.6,cv._w/2,cv._h/2);
    else if(z.dataset.zoom==="me" && !s.youSet){ const l = app.querySelector('[data-locate=""]'); if(l) l.click(); } // we don't know where that is yet, so ask
    else if(z.dataset.zoom==="me"){ s.mv = {cx:wX(s.user.lng), cy:wY(s.user.lat), sc:Math.max(mapV(cv).sc, 0.4)}; redraw(); }
    else { s.mv = islandView(cv._w); redraw(); }
  } else if(m){ s.mapMode = m.dataset.mmode; s.drawing = false; s.custom = false; render(true); }
  else if(e.target.closest("[data-pkind]")){ const x = e.target.closest("[data-pkind]").dataset.pkind; s.kinds[x] = s.kinds[x]===false; try{ localStorage.setItem("cn-kinds", JSON.stringify(s.kinds)); }catch(err){} s.layers.bars = Object.values(s.kinds).some(Boolean); if(!s.layers.bars){ s.drawing = false; s.custom = false; } render(true); }
  else if(e.target.closest("[data-layer]")){ const l = e.target.closest("[data-layer]").dataset.layer; s.layers[l] = !s.layers[l]; if(l==="bars" && !s.layers.bars){ s.drawing = false; s.custom = false; } render(true); }
  else if(e.target.closest("[data-busyre]")){ loadBusy(true); }
  else if(hm){ s.hmode = hm.dataset.hmode; render(true); if(s.hmode==="busy") loadBusy(true); }
  else if(e.target.closest("[data-hrange]")){ const r = e.target.closest("[data-hrange]").dataset.hrange; if(r==="custom" && (s.hrange||"month")!=="custom"){ const [a,b] = hRange(); s.hfrom = a; s.hto = b; } s.hrange = r; s.limit = 40; render(true); }
  else if(st){ hPick((hShows() ? idxOf(hDay()) : s.hidx) + +st.dataset.hstep); render(true); }
  else if(hn){ s.hNow = true; s.htimeSet = false; mapClock(); render(true); }
  else if(ar){ const a = ar.dataset.area; if(a==="redraw"){ startDraw(false); return; } if(a==="cancel"){ s.drawing = false; s.custom = false; } else if(a==="clear"){ s.area = null; s.drawing = false; s.custom = false; if(s.dist==="Custom") s.dist = "All"; } render(true); }
  else if(ms){ s.msort = ms.dataset.msort; render(true); }
  else if(e.target.closest("[data-dist]")){
    const nd = e.target.closest("[data-dist]").dataset.dist; s.distTouched = true;
    if(nd==="Custom"){ s.limit = 40; if(s.area){ s.dist = "Custom"; s.drawing = false; s.custom = false; render(true); } else startDraw(s.tab!=="map" || !!s.view); return; }
    s.dist = nd; s.limit = 40; s.mv = null; s.drawing = false; s.custom = false; // a drawn area is kept, so "Custom area" brings it back
    render(true);
    if(s.view==="leaders"){ s.lb.data = null; render(true); }
  }
  else if(e.target.closest("[data-more]")){ s.limit += 40; render(true); }
});
app.addEventListener("input", e=>{
  const t = e.target; if(!t.dataset) return;
  if("hdate" in t.dataset){ if(!t.value) return; hPick(idxOf(t.value)); render(true); }
  else if("ht" in t.dataset){ s.htimeSet = true; s.htime = +t.value; updateHeat(); }
  else if("hfrom" in t.dataset || "hto" in t.dataset){ if(!t.value) return; s["hfrom" in t.dataset ? "hfrom" : "hto"] = t.value; s.limit = 40; updateHeat(); const h = document.getElementById("hdl"); if(h) h.textContent = rangeTitle(hRange()); }
  else if("rtext" in t.dataset && s.rf){ s.rf.text = t.value; }
});
