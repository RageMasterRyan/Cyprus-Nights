/* ===== Going out: start times, sharing, calendar, going, favourites, Tonight and Get home safe ===== */
// A show's start, read from its time text the same way the database does for reminders (see 022_going_favourites.sql).
// Times before 6am belong to the night before. Shows are in Cyprus time, wherever the phone is.
const CY_TZ = "Asia/Nicosia";
const cyUTCof = remember(guess => { // how far Cyprus is from UTC changes twice a year, so the browser is asked, once for each time
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {timeZone:CY_TZ, hourCycle:"h23", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"}).formatToParts(new Date(guess)).map(x=>[x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month-1, +p.day, +p.hour, +p.minute);
  return guess - (shown - guess);
});
const cyUTC = (iso, h, m) => cyUTCof(Date.UTC(+iso.slice(0,4), +iso.slice(5,7)-1, +iso.slice(8,10), h, m)); // Cyprus wall-clock time -> epoch ms
const addDays = (iso, n) => { const d = new Date(iso+"T12:00:00"); d.setDate(d.getDate()+n); return isoOf(d); };
const cyDate = remember(ms => new Date(ms).toLocaleDateString("en-CA", {timeZone:CY_TZ})); // the calendar day in Cyprus at that moment
function startHM(e){
  const t = (e.traw || "").toLowerCase(); let r;
  if((r = /(\d{1,2})(?::(\d{2}))?\s*(?:[–-]\s*\d{1,2}(?::\d{2})?\s*)?(am|pm)/.exec(t)) && +r[1]>=1 && +r[1]<=12) return [+r[1]%12 + (r[3]==="pm" ? 12 : 0), +(r[2] || 0)];
  if((r = /(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/.exec(t))) return [+r[1], +r[2]];
  return null;
}
function startOf(e){ const hm = startHM(e); if(!hm) return null; return cyUTC(hm[0]<6 ? addDays(e.date, 1) : e.date, hm[0], hm[1]); }
// When a show ends: the end of a published range ("21:00–23:30", "9pm-11pm"), else 3 hours after the start
// (the same 3 hours the "On now" badge and calendar files use). Null when there is no start time: those stay listed all night.
function endOf(e){
  const st = startOf(e); if(!st) return null;
  const t = (e.traw || "").toLowerCase(); let r, h = null, m = 0;
  if((r = /\d(?::\d{2})?\s*(?:am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/.exec(t)) && +r[1]>=1 && +r[1]<=12){ h = +r[1]%12 + (r[3]==="pm" ? 12 : 0); m = +(r[2] || 0); }
  else if((r = /(?:[01]?\d|2[0-3])[:.][0-5]\d\s*[–-]\s*([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/.exec(t))){ h = +r[1]; m = +r[2]; }
  if(h===null) return st + 3*3600000;
  let end = cyUTC(cyDate(st), h, m); // same Cyprus day as the start
  while(end <= st) end += 24*3600000; // "22:00–02:00" ends the next morning
  return end;
}
const evOver = e => { const en = endOf(e); return !!en && en <= Date.now(); };
// "Tonight" runs until 6am, so at 2am it still means the shows from the evening before
const nightOf = nightIso;
const evPast = e => e.date < nightOf();
const plain = x => unesc(String(x || ""));
const siteUrl = q => location.origin + location.pathname + (q ? "?" + q : "");

// ----- sharing: the phone's own share sheet, or copy the link where there isn't one -----
async function shareIt(title, text, url){
  if(navigator.share){ try { await navigator.share({title, text, url}); } catch(err) {} return; } // closing the share sheet isn't an error
  try { await navigator.clipboard.writeText(text + "\n" + url); toolNote("Link copied", "The link is copied. Paste it into WhatsApp or anywhere else to share it."); }
  catch(err){ toolNote("Share this link", `Copy this link to share it:<br><input readonly value="${esc(url)}" aria-label="Link to share" style="width:100%;margin-top:8px" data-selall>`); }
  render(true);
}
// Links to copy: tapping one selects all of it. (Not an onfocus attribute: the security policy blocks code written into the HTML.)
document.addEventListener("focusin", e=>{ if(e.target.matches && e.target.matches("input[data-selall]")) e.target.select(); });
document.addEventListener("click", e=>{ if(e.target.matches && e.target.matches("input[data-selall]")) e.target.select(); });
const shareBtn = (kind, id, label) => `<button data-share="${kind}" data-id="${esc(id)}">↗ ${label || "Share"}</button>`;
function shareData(kind, id){
  if(kind==="show"){ const e = events.find(x=>x._k===id); if(!e) return null; const b = bars[e.bar];
    return [plain(e.title), `${plain(e.title)} at ${plain(b.name)}, ${fmtLong(e.date)} · ${plain(timeTxt(e.traw) || "time not published")}`, siteUrl("show=" + encodeURIComponent(e.id))]; }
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
  const {data, error} = await allRows(()=>sb.rpc("going_counts").order("event_id"));
  if(error){ console.error("going counts failed", error); return; }
  GOING = {}; (data || []).forEach(r=>{ GOING[r.event_id] = Number(r.n); });
  if(DATA==="ready") render(true);
}
async function loadGoing(){
  if(!sb || !s.acct){ s.going = new Map(); return; }
  const {data, error} = await sb.from("going").select("event_id,remind_at"); if(error) return;
  s.going = new Map((data || []).map(g=>[g.event_id, g.remind_at]));
}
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
    toolNote("You’re going!", r ? `We’ll remind you ${when}, an hour before it starts${startOf(ev || {}) ? "" : " (the start time isn’t clear, so we’ll remind you at 6pm)"}. If the show moves or is cancelled, we’ll let you know.${push}` : `It starts soon, so there’s no reminder. Have a great night!`);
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
  const {data, error} = await sb.from("favourites").select("kind,target_id"); if(error) return;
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
  const {data, error} = await sb.from("my_calendar").select("event_id"); if(error) return;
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
  return `<div class="card"><h3>Favourites</h3>${list.length ? list.map(f=>`<button class="card" ${f.kind==="venue" ? `data-bar="${f.id}"` : `data-act="${f.id}"`}><b>♥ ${f.name}</b><br><span class="muted">${f.kind==="venue" ? kindLabel(f.id) + " · " + bars[f.id].area : "Act"}</span></button>`).join("") + `<p class="muted">Only you can see your favourites. On “Tonight”, choose “♥ Favourites” to see just their shows.</p>` : `<p class="muted">None yet. Tap “♡ Favourite” on a bar or act to keep it here. Only you can see your favourites.</p>`}</div>`;
}

// ----- Tonight: what's on, soonest first, and which bars are open now -----
s.tn = {fav:false}; s.day = nightOf(); // the calendar opens on tonight (after midnight that is still last night)
function tonightCard(e){
  const b = bars[e.bar], st = startOf(e), ago = st ? Date.now() - st : -1;
  const badge = ago>=0 && ago<3*3600000 ? `<span class="tag">On now</span> ` : "";
  return `<div class="card${evCls(e)}"${evBg(e)}><p>${badge}${HL.has(e.id) ? `<span class="tag">✨ Highlighted</span> ` : ""}<b>${e.time}</b></p><h3>${showLink(e)}</h3><p><button class="lnk" data-bar="${e.bar}">${b.name}</button> <span class="muted">· ${b.area}${b.noPin ? " · 📍 not on the map yet" : awayBit(e.bar)}</span></p>${actsOf(e).length ? `<div class="chips">${actsOf(e).map(a=>`<button data-act="${a}">${acts.find(x=>x.id===a).name}</button>`).join("")}</div>` : ""}<div class="chips">${goingBtn(e)}${myCalBtn(e)}${shareBtn("show", e._k)}${calBtn(e)}</div></div>`;
}
const GETHOME_CARD = () => `<div class="card"><h3>Getting home</h3><p class="muted">Plan your way home before you go out. Never drink and drive.</p><button class="ghbtn" data-gh="open" style="align-self:flex-start">${GH_ICON}<span>Get home safe</span></button></div>`;
// Event type chips and sorting for the Events list (dev notes 9 and 18). One type at a time, so "just football" is one tap.
const ETYPES = [["live_music","🎵","Live music"],["dj","🎧","DJ"],["quiz","❓","Quiz"],["football","⚽","Football"],["sport","🏆","Other sport"],
  ["karaoke","🎤","Karaoke"],["comedy","😂","Comedy"],["dancing","💃","Dancing"],["theatre","🎭","Theatre & shows"],["games","🎱","Pool, bingo & games"],["market","🎄","Markets & festive"]];
const ET_RX = {
  football:/football|soccer|premier league|champions league|conference league|europa league|uefa|la liga|serie a|bundesliga|\bfc\b|\bepl\b|world cup|fa cup/i,
  sport:/rugby|six nations|\bf1\b|formula 1|grand prix|\bufc\b|\bmma\b|boxing|cricket|tennis|wimbledon|\bnfl\b|super bowl|snooker|golf|nba\b|darts championship|world darts/i,
  theatre:/theatre|theater|musical|ballet|opera|cinema|film|circus|magic show|drag|cabaret|candlelight|pantomime|panto\b|stand[- ]?up|concert hall|orchestra/i,
  games:/\bpool\b|darts|bingo|poker|card game|game night|board game|bowling/i,
  market:/market|bazaar|christmas village|craft|pop-up shop|fair\b|santa|festive/i };
const SCREENING_RX = /^showing:|screening|on the big screen|live on (the )?screens?|\blive sport/i;
const etTitle = (e, t) => {
  const x = e.title || "";
  if(t==="football") return ET_RX.football.test(x) || (SCREENING_RX.test(x) && /\bvs?\.?\b/i.test(x) && !ET_RX.sport.test(x));
  if(t==="sport") return ET_RX.sport.test(x.replace(/boxing day/ig, ""));
  if(ET_RX[t]) return ET_RX[t].test(x);
  if(t==="live_music" && (etTitle(e, "football") || etTitle(e, "sport"))) return false; // "live screening" isn't live music
  return TAG_RX[t] ? TAG_RX[t].test(x) : false;
};
function evType(e, t){
  if(etTitle(e, t)) return true;
  if(["football","sport","theatre","games","market"].includes(t)) return false;
  const at = actTags(e);
  if((ACT_HAS[t] || []).some(x=>at.includes(x))) return true;
  // nothing in the title or the act says what it is: fall back to what the bar says it hosts
  return !at.length && !ETYPES.some(([k])=>etTitle(e, k)) && ((bars[e.bar] || {}).tags || []).includes(t);
}
s.etype = null; s.tnSort = "soon";
const etypeOk = e => !s.etype || evType(e, s.etype);
const etypeHtml = () => `<div class="card"><h3 id="et-l" style="margin:0">What kind of event?</h3><div class="chips" role="group" aria-labelledby="et-l"><button data-etype="" class="${s.etype ? "" : "on"}" aria-pressed="${!s.etype}">All events</button>${ETYPES.map(([k, i, l])=>`<button data-etype="${k}" class="${s.etype===k ? "on" : ""}" aria-pressed="${s.etype===k}"><span aria-hidden="true">${i}</span> ${l}</button>`).join("")}</div><p class="muted" style="margin:4px 0 0">Picks one kind. We read the show title and the act, so a few may be missed or misfiled.</p>${s.etype==="football" || s.etype==="sport" ? `<p style="margin:6px 0 0">📺 Matches on TV have their own list, by league. <button class="lnk" data-go="sports">Open Sports ›</button></p>` : ""}</div>`;
const tnSortHtml = () => `<div class="chips" role="group" aria-label="Sort the shows"><span class="muted">Sort:</span>${[["soon","Soonest"],["act","Best-rated act"],["venue","Best-rated venue"]].map(([k, l])=>`<button data-tnsort="${k}" class="${s.tnSort===k ? "on" : ""}" aria-pressed="${s.tnSort===k}">${l}</button>`).join("")}</div>`;
const evActRating = e => { const r = actsOf(e).map(a=>agg(aRev(a))).filter(Boolean).map(g=>g.avg); return r.length ? Math.max(...r) : -1; };
const evVenueRating = e => { const g = agg(vRev(e.bar)); return g ? g.avg : -1; };
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-etype]"); if(t){ s.etype = t.dataset.etype || null; render(true); return; }
  const o = e.target.closest("[data-tnsort]"); if(o){ s.tnSort = o.dataset.tnsort; render(true); }
});
// The Shows tab is one month calendar; the chosen day's shows (with filters) sit underneath it.
// s.day (the calendar's selected day) is the single source of truth for the date.
function tonightView(){
  const T = s.tn, night = nightOf();
  if(!s.day) s.day = night;
  if(s.day<night) return head() + distChips(true) + etypeHtml() + calView(true) + GETHOME_CARD(); // past days: what happened
  const d = s.day, isTonight = d===night, here = inDist();
  const dayWord = isTonight ? "tonight" : d===addDays(night, 1) ? "tomorrow" : "on " + fmtLong(d);
  const last = events.reduce((m,e)=>e.date>m ? e.date : m, night);
  let list = events.filter(e=>e.date===d && here.has(e.bar) && !e.fx && etypeOk(e)); // match showings are in the Sports tab
  // Tonight hides shows that have already finished (owner's request); one tap brings them back.
  const overN = isTonight ? list.filter(evOver).length : 0;
  if(overN && !T.over) list = list.filter(e=>!evOver(e));
  if(T.fav) list = list.filter(isFavShow);
  const needHid = needsOn() ? list.filter(e=>!showHasNeeds(e)).length : 0;
  if(needsOn()) list = list.filter(showHasNeeds);
  const unfiltered = list.length; list = list.filter(tfShowOk);
  const key = e => startOf(e) || Infinity, km = e => kmTo(e.bar);
  const np = e => bars[e.bar].noPin ? 1 : 0; // shows at places not on the map yet go to the bottom
  const rate = s.tnSort==="act" ? evActRating : s.tnSort==="venue" ? evVenueRating : null;
  list.sort((x,y)=>(np(x) - np(y)) || (rate ? rate(y) - rate(x) : 0) || (key(x) - key(y)) || (km(x) - km(y)));
  const short = new Date(d + "T12:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
  const seg = `<div class="card" style="gap:8px"><div class="row" style="align-items:center;gap:8px;justify-content:space-between">
    <button data-tnstep="-1" aria-label="Day before" ${isTonight ? "disabled" : ""} style="min-width:48px">‹</button>
    <h3 style="margin:0;text-align:center;flex:1">${isTonight ? "Tonight · " : d===addDays(night, 1) ? "Tomorrow · " : ""}${short}</h3>
    <button data-tnstep="1" aria-label="Day after" ${d>=last ? "disabled" : ""} style="min-width:48px">›</button></div>
    <div class="chips" style="justify-content:center"><button data-tncal aria-expanded="${!!s.tnCal}">📅 ${s.tnCal ? "Hide calendar" : "Pick a date"}</button>${isTonight ? "" : `<button data-tnstep="0">Back to tonight</button>`}</div>
    ${s.tnCal ? calView(true, true) : ""}</div>`;
  const favChip = `<div class="chips"><button data-tnfav class="${T.fav ? "on" : ""}" aria-pressed="${T.fav}">${T.fav ? "♥ Favourites only" : "♡ Favourites only"}</button></div>`;
  const where = s.dist==="All" ? "across Cyprus" : s.dist==="Custom" ? "in your drawn area" : "in " + s.dist;
  const etName = s.etype ? ETYPES.find(x=>x[0]===s.etype)[2].toLowerCase() : "";
  const empty = s.etype && !T.fav ? `No ${etName} events ${where} ${dayWord} yet. Try another day (the calendar numbers show days with ${etName}), or tap “All events”.` : T.fav && !s.favs.size ? `You haven’t saved any favourites yet. Tap “♡ Favourite” on a bar or act to see their shows here.` : `No shows published ${where}${T.fav ? " at your favourites" : ""} ${dayWord} yet. Bars that publish ahead show up here.`;
  const shows = list.length ? `<p class="muted"><b>${list.length} ${list.length===1 ? "show" : "shows"} ${where} ${dayWord}</b>, ${s.tnSort==="act" ? "best-rated act first" : s.tnSort==="venue" ? "best-rated venue first" : "soonest first"}.</p>` + list.map(tonightCard).join("") : `<div class="card"><p class="muted">${empty}</p></div>`;
  let open = "";
  if(isTonight && !T.fav){
    const ks = nearSort(vis().filter(k=>BPOS[k] && openState(k, nowIso(), nowMin())==="open" && barOk(k)));
    open = foldCard("tn:open", `Bars open now (${ks.length})`, false, ks.length ? `<p class="muted">${s.youSet ? "Nearest first." : NEAR_ELSE[0].toUpperCase() + NEAR_ELSE.slice(1) + "." + nearBtn()} Only bars that publish their hours are included.</p>` + ks.slice(0, 30).map(k=>`<button class="card" data-bar="${k}" style="flex-direction:row;align-items:center;gap:12px">${thumbSpan(bars[k].name)}<span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area}${awayBit(k)}</span></span></button>`).join("") : `<p class="muted">No bars ${where} with published hours are open right now.</p>`);
  }
  const fnote = s.tf.size && unfiltered>list.length ? `<p class="muted">${unfiltered - list.length} more ${unfiltered - list.length===1 ? "show doesn’t" : "shows don’t"} match your filters.</p>` : "";
  // Simple on purpose (owner's request): district, date, then the shows. Everything else is folded away or below the list.
  const on = [s.etype && etName, T.fav && "favourites", s.tnSort!=="soon" && (s.tnSort==="act" ? "best-rated act" : "best-rated venue"), s.tf.size && nTxt(s.tf.size, "filter", "filters")].filter(Boolean);
  const more = foldCard("tn:more", `Filter and sort${on.length ? ` <span class="tag">${on.join(" · ")}</span>` : ""}`, false, etypeHtml() + favChip + tnSortHtml() + tfHtml("tn"));
  const overBtn = overN ? `<p class="muted">${T.over ? "Including" : "Hiding"} ${nTxt(overN, "show", "shows")} that ${overN===1 ? "has" : "have"} already finished tonight. <button class="lnk" data-tnover aria-pressed="${!!T.over}">${T.over ? "Hide them" : "Show them"}</button></p>` : "";
  return head() + distChips(true) + seg + more + needNote(needHid, "shows") + shows + overBtn + fnote
    + `<div class="chips" style="margin-top:12px"><button class="cta" data-plannight="${d}">🗓 Plan this night</button><button data-findnight>🧭 Find my night</button></div><p class="muted">Not sure? Find my night asks a few quick questions and narrows it down.</p>`
    + tnDealsHtml(d) + openPlansHtml() + open + GETHOME_CARD();
}
// picking a day in the calendar folds it away again, so the shows come straight into view
app.addEventListener("click", e=>{ if(s.tab!=="tonight" || s.view) return; if(e.target.closest("[data-tncal]")){ s.tnCal = !s.tnCal; render(true); return; } if(e.target.closest("[data-day]")) s.tnCal = false; }, true);
app.addEventListener("click", e=>{
  const t = e.target.closest("[data-tnstep]"); if(t){ const n = +t.dataset.tnstep, night = nightOf(), cur = s.day && s.day>night ? s.day : night; s.day = n ? addDays(cur, n) : night; if(s.day<night) s.day = night; const y = +s.day.slice(0,4), m = +s.day.slice(5,7)-1; s.mi = Math.min(MAX, Math.max(MIN, y*12+m)); render(true); return; }
  if(e.target.closest("[data-tnover]")){ s.tn.over = !s.tn.over; render(true); return; }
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
// Where to look for a taxi from: where you are now, the blue marker, or the bar whose page is open. Without any of those, the
// chosen district's firms are listed; with no district either, it asks.
function ghFrom(){
  const g = s.gh, b = s.view==="bar" && BPOS[s.id];
  if(g.pos) return {pos:g.pos, near:"you", txt:"Nearest to where you are now."};
  if(s.youSet) return {pos:s.user, near:"the “You” marker", txt:"Nearest to the blue “You” marker on the map."};
  if(b) return {pos:{lat:b[1], lng:b[0]}, near:bars[s.id].name, txt:`Nearest to ${bars[s.id].name}.`};
  return DISTS.includes(s.dist) ? {near:s.dist, txt:`Firms in the ${s.dist} district.`} : null;
}
const ghDist = d => { const rank = {open:0, unknown:1};
  return TAXI_KEYS.filter(k=>taxis[k].dist===d).map(k=>({k, m:null, st:openState(k, nowIso(), nowMin())})).filter(x=>x.st!=="closed").sort((a,b)=>rank[a.st]-rank[b.st] || recN(b.k)-recN(a.k) || AZ(taxis[a.k].name, taxis[b.k].name)).slice(0, 5); };
function ghHtml(){
  const g = s.gh; if(!g) return "";
  const from = ghFrom(), list = !from ? [] : from.pos ? ghTaxis(from.pos) : ghDist(s.dist);
  const recs = s.view==="bar" && (BREC[s.id] || []).filter(x=>taxis[x]);
  const taxisHtml = list.length ? list.map(x=>{ const t = taxis[x.k]; return `<div class="card" style="flex-direction:row;align-items:center;gap:12px">${ltHtml(x.st)}<button class="lnk" data-taxi="${x.k}" style="flex:1;min-width:0;text-align:left"><b>${t.name}</b><br><span class="muted" style="font-weight:400">${x.m==null ? t.area : mTxt(x.m) + " away"} · ${x.st==="open" ? "Open now" : "Hours not published, phone to check"}${recN(x.k) ? `<br>👍 ${recTxt(x.k)}` : ""}</span></button>${t.tel ? `<a class="callbtn" href="tel:${t.tel}" data-tap="call" data-tapfor="taxi:${x.k}" aria-label="Call ${t.name}">Call</a>` : ""}</div>`; }).join("") : from ? `<p class="muted">None of the taxi firms we list near ${from.near} are open right now. Ask the bar staff to call you a taxi.</p>` : "";
  const pick = !g.pos && !(from && from.pos) ? `<div class="chips" role="group" aria-label="Pick your district">${DISTS.map(d=>`<button data-dist="${d}" class="${s.dist===d ? "on" : ""}" aria-pressed="${s.dist===d}">${d}</button>`).join("")}</div>` : "";
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="gh-h"><div class="card" style="max-height:88vh;overflow:auto;max-width:480px">
    <h2 id="gh-h" tabindex="-1" style="font-size:22px;outline:none">Get home safe</h2>
    <h3 style="margin-top:12px">Taxis open now</h3><p class="muted">${from ? from.txt + " Phone first if hours aren’t published." : "Use where you are now, or pick your district, to see the taxis near you."}</p>
    ${g.pos ? "" : `<button data-gh="locate"${from ? "" : ' class="cta"'} ${g.busy==="locate" ? "disabled" : ""}>${g.busy==="locate" ? "Finding you…" : "📍 Use where I am now"}</button>`}${pick}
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
  const {data, error} = await sb.from("night_plans").select("id,name,plan_date,stops,taxi_id,updated_at,theme,visibility").order("plan_date", {ascending:false}); if(error) return;
  s.plans = (data || []).map(r=>({id:r.id, name:r.name, date:r.plan_date, stops:(r.stops || []).map(x=>({bar:x.bar, ev:x.ev || null, time:x.time})), taxi:r.taxi_id || null, theme:PLAN_THEMES[r.theme] ? r.theme : null, vis:r.visibility || "invite"}));
}
// Who can see a plan without being sent the link (117)
const PVIS = {invite:["🔗 Invite only", "Only people you invite can open it. It shows on your profile only to them."], friends:["🤝 Friends", "Your friends see it on your profile and in Open plans, and can join."], public:["🌍 Everyone", "Anyone can see it on your profile and in Open plans, and join."]};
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
    ${planWhoHtml(p)}<div class="card"><h3>The night</h3>${stopsHtml}</div>${home}${past ? "" : planVisCard(x)}${planFriendsHtml(p, true)}${themePick}`;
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
  const showSel = shows.length ? `<label class="muted" for="ps-${i}">Show</label><select id="ps-${i}" data-pshow="${i}"><option value="">No particular show</option>${shows.map(x=>`<option value="${x.id}" ${x.id===st.ev ? "selected" : ""}>${esc(plain(x.title))}, ${esc(plain(timeTxt(x.traw) || "time not published"))}</option>`).join("")}</select>`
    : st.ev && !e ? `<p class="muted">The show you picked isn’t scheduled any more.</p>` : `<p class="muted">No shows published here on this date.</p>`;
  return `${leg}<div class="card" style="gap:8px"><div style="display:flex;gap:10px;align-items:center"><span class="tag" style="font-size:18px">${i+1}</span><button class="lnk" data-bar="${st.bar}" style="flex:1;text-align:left"><b>${b.name}</b><br><span class="muted" style="font-weight:400">${b.area}</span></button></div>
    <div style="display:flex;gap:10px;align-items:center"><label class="muted" for="pt-${i}">Arrive at</label><input type="time" id="pt-${i}" data-ptime="${i}" value="${st.time}" style="flex:1;min-width:0"></div>
    ${showSel}<p class="muted" style="margin:0">${openTxt}</p>${e ? `<p style="margin:0">🎵 ${showLink(e)} <span class="muted">· ${e.time}</span></p>` : ""}
    <div class="chips"><button data-pdel="${i}" aria-label="Remove ${esc(plain(b.name))} from the plan">Remove</button></div></div>`;
}
// Suggestions for the next stop: that night's shows, then your favourite bars, nearest to the last stop first
// From the last stop, or the blue marker once it's been placed. null: we don't know, so the chosen district's places are listed without distances.
function planFrom(p){ const l = p.stops[p.stops.length-1]; return (l && barPos(l.bar)) || (s.youSet ? s.user : null); }
const planOrder = p => planFrom(p) ? `Nearest to ${p.stops.length ? "your last stop" : "the blue “You” marker on the map"} first.` : "";
function planSuggest(p){
  const from = planFrom(p), here = from ? null : inDist(), km = k => from && BPOS[k] ? distM(from.lat, from.lng, BPOS[k][1], BPOS[k][0]) : 1e9, have = new Set(p.stops.map(x=>x.ev).filter(Boolean));
  const shows = events.filter(e=>e.date===p.date && !have.has(e.id) && (!here || here.has(e.bar)) && !evPast(e) && showOk(e)).sort((a,b)=>(km(a.bar)-km(b.bar)) || evOrder(a, b)).slice(0, 12);
  const favs = [...s.favs].filter(f=>f.startsWith("venue:")).map(f=>f.slice(6)).filter(k=>bars[k] && !p.stops.some(x=>x.bar===k)).sort((a,b)=>km(a)-km(b)).slice(0, 8);
  return {shows, favs, away:k=>from && BPOS[k] ? " · " + mTxt(km(k)) : ""};
}
// Bars for the next stop: nearest to the last stop (or the "You" marker) first; typing narrows the list
s.pqn = 15;
function planSearchHtml(){
  const q = fold(s.pq || "").trim(), p = s.plan, from = planFrom(p), words = q.split(/\s+/).filter(Boolean);
  const km = k => from && BPOS[k] ? distM(from.lat, from.lng, BPOS[k][1], BPOS[k][0]) : 1e12, here = from || words.length ? null : inDist();
  const all = BAR_KEYS.filter(k=>words.length ? words.every(w=>fold(bars[k].name + " " + bars[k].area).includes(w)) : !here || here.has(k)), hits = topBy(all, km, s.pqn);
  if(!hits.length) return `<p class="muted">No bars match “${esc(s.pq.trim())}”. Try fewer letters or another spelling.</p>`;
  return `<p class="muted">${words.length ? `${all.length} ${all.length===1 ? "bar matches" : "bars match"}. ` : ""}${planOrder(p) || "A to Z." + nearBtn()}</p>` + hits.map(k=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${bars[k].name}</b><br><span class="muted">${bars[k].area}${from && BPOS[k] ? " · " + mTxt(km(k)) : ""}</span></span>${p.stops.some(x=>x.bar===k) ? `<span class="muted" style="flex:none">In your plan</span>` : `<button data-padd="${k}" style="flex:none">＋ Add</button>`}</div>`).join("") + (all.length>hits.length ? `<button data-pqmore style="margin-top:8px">Show more bars (${all.length - hits.length} more)</button>` : "");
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
  const stops = `<h2 style="font-size:20px;margin-top:8px">Your night</h2>${p.stops.length ? p.stops.map((st,i)=>stopHtml(p, st, i)).join("") + `<p class="muted">Stops are kept in order of arrival time. Times after midnight count as the same night.</p>` : `<div class="card"><p class="muted">No stops yet. Add a show or a bar below.</p></div>`}${s.planMsg ? `<p role="alert" style="color:var(--accent)">${s.planMsg}</p>` : ""}${s.clash && s.clash.from==="save" ? clashHtml(s.clash) : ""}${0 ? "" : ""}`;
  const add = p.stops.length>=PLAN_MAX ? `<div class="card"><p class="muted">That’s the most stops a plan can have (${PLAN_MAX}).</p></div>` : `<div class="card"><h3>Add a stop</h3>
    ${foldCard("pl:shows", `Shows on ${fmt(p.date)} (${sg.shows.length})`, true, tfHtml("plan", true) + (sg.shows.length ? `<p class="muted">${planOrder(p) || (DISTS.includes(s.dist) ? `In ${s.dist}, soonest first.` : "Soonest first.") + nearBtn()}</p>` + sg.shows.map(e=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>${e.title}</b><br><span class="muted">${bars[e.bar].name} · ${e.time}${sg.away(e.bar)}</span></span><button data-padd="${e.bar}" data-pev="${e.id}" style="flex:none">＋ Add</button></div>`).join("") : `<p class="muted">${s.tf.size ? "No shows match your filter on this date." : "No shows published for this date yet. You can still add bars."}</p>`))}
    ${sg.favs.length ? foldCard("pl:favs", "Your favourite bars", false, sg.favs.map(k=>`<div class="row" style="align-items:center;gap:10px"><span style="flex:1;min-width:0"><b>♥ ${bars[k].name}</b><br><span class="muted">${bars[k].area}${sg.away(k)}</span></span><button data-padd="${k}" style="flex:none">＋ Add</button></div>`).join("")) : ""}
    ${foldCard("pl:bars", planFrom(p) ? "Bars, nearest first" : "Bars", true, `<label class="sr-only" for="pl-q">Search bars</label><input id="pl-q" data-pq type="search" placeholder="🔍 Search bars by name or area" value="${esc(s.pq || "")}" autocomplete="off"><div id="pl-res">${planSearchHtml()}</div>`)}</div>`;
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
    if(error && /plan_clash/.test(error.message || "")){ b.disabled = false; b.textContent = "Save plan"; await openClash("save", p.date, p.id); return; }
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
  if(t==="sports" && events.some(e=>e.bar===k && e.fx && (date ? e.date===date : e.date>=TODAY && e.date<=end))) return true; // a match it's showing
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
   Place needs must hold at every stop; what's-on needs (karaoke, rock...) at one stop or more.
   It starts from the blue marker or, if that hasn't been placed, the middle of the chosen district; with neither it asks. */
const WALK_MAX = 1500;
const autoFrom = () => { const mid = !s.youSet && DISTS.includes(s.dist) && distMid(s.dist); return s.youSet ? {at:s.user, txt:"near the blue “You” marker on the map"} : mid ? {at:mid, txt:"in the middle of " + s.dist} : null; };
function autoPlan(p){
  const start = autoFrom(); if(!start) return {ok:false, msg:"Tell us where you’ll be first: use your location or pick a district."};
  const from = start.at, date = p.date, pNeeds = [...s.needs].filter(t=>TF_PLACE.includes(t)), wNeeds = [...s.needs].filter(t=>!TF_PLACE.includes(t));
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
  if(!stops.length) return {ok:false, msg:`We couldn’t find a bar ${start.txt}${s.refuses.size ? " without anything you refuse" : ""}${pNeeds.length ? " that lists " + pNeeds.map(tagName).join(" and ") + " and is" : " that’s"} open that night. Try another ${s.youSet ? "spot on the map" : "district"} or another date.`};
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
  const taste = hasTaste(), start = autoFrom();
  const where = start && s.youSet ? "" : `<p class="muted">${start ? "Not there? Pick another district or use your location." : "First, where will you be?"}</p><div class="chips" role="group" aria-label="Where the night starts"><button data-locate="list">📍 Use my location</button>${DISTS.map(d=>`<button data-dist="${d}" class="${s.dist===d ? "on" : ""}" aria-pressed="${s.dist===d}">${d}</button>`).join("")}</div>`;
  return `<div class="card"><h3>✨ Plan my night for me</h3><p class="muted">We’ll pick up to 3 bars ${start ? start.txt : "near you"}, within walking distance of each other, with shows on ${fmt(p.date)} where we can, and a taxi home. ${taste ? `They’ll have everything you <b>need</b> and as much as possible of what you <b>like</b>, from “Your kind of night” on your account page.` : `It works from what you like, so first tell us under “Your kind of night” on your account page.`} You can change anything afterwards.</p>${where}<div class="chips"><button class="cta" data-plan="auto">${p.stops.length ? "Replace my stops with a suggestion" : "Plan it for me"}</button></div></div>`;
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
