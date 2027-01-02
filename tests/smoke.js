// Automatic checks run before every upload (see .github/workflows/pages.yml) and by hand: `node tests/smoke.js`.
// They load the built app (public/) in a phone-sized browser against the REAL database, signed out, the way a
// visitor sees it, and walk through the main journeys. Anything that would write to the database is stubbed,
// so running the checks never changes real data. A failed check stops the upload.
// Quick mode: `ONLY=review node tests/smoke.js` runs only the checks whose name contains "review" (any case;
// several words separated by commas). FULLERR=1 prints whole error messages.
// Faster: `PART=1/4 node tests/smoke.js` runs the first quarter of the checks, so the four parts can run at the same time.
const fs = require("fs"), path = require("path");
const H = require("./harness");
const { serve, chromium, devices, READ_RPC, FAKE_RPC, SENT, blocked, THIS_MONTH_DAY, must } = H;
const PART = (process.env.PART || "").split("/").map(Number), TOTAL = (fs.readFileSync(__filename, "utf8").match(/await check\("/g) || []).length;
const ONLY = (process.env.ONLY || "").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);

(async()=>{
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const results = [];
  let page, errors = [], skipped = 0, at = 0;

  async function fresh(url = base){
    if(page) await page.context().close();
    errors.length = 0;
    page = await H.openPage(browser, url, { welcome: !!fresh.welcome, errors });
  }
  const { text, openMenu, signIn, calm, tap, pick, until } = H.helpers(()=>page);

  async function check(name, fn){
    const i = at++; if(PART[1] && Math.min(PART[1] - 1, Math.floor(i * PART[1] / TOTAL)) !== PART[0] - 1){ skipped++; return; }
    if(ONLY.length && !ONLY.some(w=>name.toLowerCase().includes(w))){ skipped++; return; }
    if(!page) await fresh(); // in quick mode the first check run may not open the app itself
    await page.settle(); // nothing left over from the check before is still on its way
    const t0 = Date.now();
    try{
      await fn();
      if(errors.length) throw new Error(errors.join(" | "));
      if(blocked.length) throw new Error("tried to write to the database without a stand-in answer: " + blocked.splice(0).join(", ") + " (add it to FAKE_RPC or READ_RPC in tests/smoke.js)");
      results.push([true, name]); console.log("PASS  " + name + (process.env.TIMES ? `  (${((Date.now()-t0)/1000).toFixed(1)} s)` : ""));
    }catch(e){
      results.push([false, name]); console.log("FAIL  " + name + "\n      " + (process.env.FULLERR ? String(e.message || e).slice(0, 1500) : String(e.message || e).split("\n").slice(0, 4).join(" / ").slice(0, 600)));
      errors.length = 0; blocked.length = 0;
    }
  }

  await check("The app loads for a signed-out visitor, with bars, acts, shows and taxis from the database", async()=>{
    await fresh();
    const n = await page.evaluate(()=>({ bars: BAR_KEYS.length, acts: acts.length, shows: events.length, taxis: TAXI_KEYS.length }));
    must(n.bars >= 50, `only ${n.bars} bars loaded`); must(n.acts >= 5, `only ${n.acts} acts loaded`);
    must(n.shows >= 20, `only ${n.shows} shows loaded`); must(n.taxis >= 5, `only ${n.taxis} taxi firms loaded`);
  });

  await check("Map: one map with open lights carrying ratings, date and time controls, events by bar, and the bars and taxis toggles", async()=>{
    must(await page.$("canvas"), "no map canvas");
    must(!(await page.$('[data-mmode]')), "the separate Ratings map should be gone");
    must(await page.evaluate(()=>s.hmode==="bars"), "the map should open on the Open now view");
    must(await page.waitForFunction(()=>{ const b = document.querySelector('[data-pkind="bar"]'); return b && /rgb\(255, 227, 154\)/.test(getComputedStyle(b).backgroundColor); }, null, {timeout:5000}).then(()=>true, ()=>false), "the Bars button should wear the bar light's colour");
    await page.click('[data-hmode="bars"]'); await page.waitForTimeout(200);
    must(await page.$('details[data-fold="openlist"]:not([open])'), "the list of bars under the map should start folded");
    must(await page.$("#hd") && await page.$("#ht"), "heat map date or time control missing");
    await page.click('[data-hstep="1"]'); await page.click("[data-hnow]");
    await page.click('[data-hmode="shows"]'); await page.waitForTimeout(150);
    must(await page.$('[data-hrange="month"].on'), "shows heat map doesn't open on a month");
    await page.click('[data-hrange="week"]'); await page.click('[data-hstep="7"]');
    await page.click('[data-hrange="custom"]'); must(await page.$("#hf") && await page.$("#hto"), "your-dates pickers missing");
    await page.fill("#hf", await page.$eval("#hf", x=>x.min)); must(/event|No events/.test(await page.textContent("#hsum")), "range summary missing");
    await page.click('[data-hrange="month"]');
    await page.click('[data-layer="taxis"]'); must(!(await page.$("[data-hrange]")), "range buttons should hide with taxis on"); await page.click('[data-layer="taxis"]');
    await page.click('[data-hrange="month"]'); await page.waitForTimeout(150);
    const evl = await page.$('#hlist details[data-fold^="hbar:"]');
    if(evl) must(/(Bar|Hotel bar|Winery|Taverna|Restaurant|Café|Venue):/.test(await evl.textContent()) && /🎟 Event:/.test(await evl.textContent()), "events list should label the place's link (with its kind) and the event link separately");
    await page.click('[data-hmode="bars"]');
  });

  await check("Main page has two tabs, Map and List; List holds Bars, Events, Deals, Sports and Acts in that order; Leaderboards is in the header", async()=>{
    await page.click('button[data-go="map"]'); await page.waitForTimeout(200);
    const main = await page.$$eval('.seg:not(.seg-sub) button[data-go]', b=>b.map(x=>x.textContent));
    must(JSON.stringify(main)===JSON.stringify(["Map","List"]), "main tabs are " + JSON.stringify(main));
    must(!(await page.$('.seg-sub')), "the list's tabs show on the map");
    await page.click('button[data-go="list"]'); await page.waitForTimeout(200);
    const sub = await page.$$eval('.seg-sub button', b=>b.map(x=>x.textContent));
    must(JSON.stringify(sub)===JSON.stringify(["Bars","Events","Deals","Sports","Acts"]), "list tabs are " + JSON.stringify(sub));
    must(await page.$("[data-hmenu]") && !(await page.$("#hmenu-panel")), "the header should have a closed Menu button");
    await openMenu(); must(await page.$('#hmenu-panel button[data-lb="open"]'), "no Leaderboards button in the menu");
    await page.keyboard.press("Escape"); await page.waitForTimeout(100); must(!(await page.$("#hmenu-panel")), "Escape should close the menu");
    await page.click('button[data-go="acts"]'); await page.click('button[data-go="map"]'); await page.click('button[data-go="list"]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.tab==="acts"), "List didn't reopen the last list tab");
  });

  for(const [tab, label] of [["tonight", "Events"], ["bars", "Bars"], ["acts", "Acts"]]){
    await check(`The ${label} list shows its entries`, async()=>{
      await page.click('button[data-go="list"]'); await page.click(`button[data-go="${tab}"]`); await page.waitForTimeout(250);
      must((await page.$$("[data-bar], [data-act], [data-show]")).length > 0, `nothing listed on the ${label} tab`);
    });
  }

  await check("The Events list: district and date first, then the shows; the calendar opens from Pick a date", async()=>{
    await page.click('button[data-go="list"]'); await page.click('button[data-go="tonight"]'); await page.waitForTimeout(250);
    must(!(await page.$('[data-tnview]')), "the old One day / Month calendar switch is still there");
    must(!(await page.$(".day")), "the month calendar should be hidden until Pick a date is tapped");
    must(await page.evaluate(()=>{ const app = document.getElementById("app"), f = app.querySelector("[data-tncal]"), c = app.querySelector("[data-going], .card [data-ev]") || app.querySelector("[data-fold='tn:more']");
      const etype = app.querySelector("[data-etype]"); return !!f && (!etype || etype.closest("details:not([open])")); }), "the event type buttons should be folded away under Filter and sort");
    await page.click("[data-tncal]"); await page.waitForTimeout(200);
    must((await page.$$(".day i")).length > 0, "no days with shows marked on the month calendar");
    const d = await page.evaluate(()=>{ const e = events.find(x=>x.date>nightOf()); return e && e.date; });
    if(d){ await page.click(`.day[data-day="${d}"]`); await page.waitForTimeout(250);
      must(/Plan this night/.test(await text()), "picking a day doesn't show that day's list with Plan this night"); }
  });

  await check("A bar page opens with its name, Follow button, nearest taxi and the footer report link", async()=>{
    await page.evaluate(()=>openBar(BAR_KEYS.find(k=>!bars[k].test)));
    const t = await text();
    must(await page.$("[data-follow]"), "no Follow button");
    must(/Nearest taxi/i.test(t), "no Nearest taxi section");
    must(await page.$('footer [data-rp="site"]'), "no Report a problem link in the footer");
  });

  await check("Every place is called what it is (a restaurant, a winery…), and no working notes show anywhere", async()=>{
    await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive");
    await fresh();
    const r = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}}); // the report form asks guests to sign in first
      const find = f => BAR_KEYS.find(k=>!bars[k].claimedBy && !bars[k].test && f(k)), only = kd => find(k=>kindOf(k)===kd && kindWord(k)===KINDS[kd].word), out = [];
      for(const [label, word, k] of [["Restaurant", "restaurant", only("restaurant")], ["Café", "café", only("cafe")], ["Taverna", "taverna", only("taverna")], ["Venue for shows", "venue", only("event_venue")], ["🏨 Hotel bar", "hotel bar", find(isHotelBar)], ["🍇 Winery", "winery", find(isWinery)]]){
        if(!k){ out.push("there's no " + word + " to look at"); continue; }
        s.view = "bar"; s.id = k; s.ptab = null; s.stack = []; render(false); const t = app.innerText, about = aboutCard(k), bit = [k, word].join(", ");
        if(!t.includes(label)) out.push(bit + ": the page doesn't say " + label);
        if(!t.includes("Report this " + word) || /Report this bar/.test(t)) out.push(bit + ": the report button doesn't say " + word);
        if(!/These details come from [\p{L}\d]/u.test(t) || /Muse discovery/i.test(t)) out.push(bit + ": the page doesn't say plainly where its details come from");
        if(!bars[k].about && !/There’s no description yet/.test(about)) out.push(bit + ": an empty description isn't said plainly");
        document.querySelector('.rp-pbtn[data-kind="venue"]').click(); const f = document.querySelector('.modal[aria-labelledby="rp-h"]'); if(!f || !f.innerText.includes("The " + word + " doesn’t see who reported it")) out.push(bit + ": the report form doesn't call it a " + word); s.rp = null; render(true);
      }
      // Every place, act and show we list: no "\\n" printed as two characters, no notes to ourselves, and nothing but a bar called "Bar in …"
      const junk = /\\n|Muse discovery/i;
      const texts = [...BAR_KEYS.map(k=>[k, bars[k].name + " " + bars[k].about + bars[k].bio + " " + srcTxt(bars[k].source)]), ...TAXI_KEYS.map(k=>[k, taxis[k].name + " " + srcTxt(taxis[k].source)]), ...acts.map(a=>[a.id, [a.name, a.act, a.bio, a.slot].join(" ")]), ...events.map(e=>[e.id, e.title + " " + e.desc])];
      const bad = texts.filter(([, t])=>junk.test(t)).map(x=>x[0]), called = BAR_KEYS.filter(k=>kindWord(k)!=="bar" && !isHotelBar(k) && /^Bar in /.test(bars[k].about));
      if(bad.length) out.push(bad.length + " texts still hold working notes, e.g. " + bad.slice(0, 4).join(", "));
      if(called.length) out.push(called.length + " places that aren't bars are described as “Bar in …”, e.g. " + called.slice(0, 4).join(", "));
      setAcct(null); s.view = null; s.tab = "map"; render(false); return {out, n:texts.length, wineries:BAR_KEYS.filter(isWinery).length}; });
    must(!r.out.length, r.out.join("; ")); must(r.n > 3000 && r.wineries > 10, "too little to check: " + JSON.stringify(r));
    // Search knows the kinds too
    await page.evaluate(()=>openSearch()); await page.fill("#sr-q", "winery"); await page.waitForTimeout(250);
    must(await page.evaluate(()=>{ const c = [...document.querySelectorAll("#sr-res [data-bar]")]; return c.length > 5 && c.slice(0, 5).every(x=>/Winery ·/.test(x.innerText)); }), "searching for “winery” doesn't list the wineries as wineries");
    // An owner isn't offered the two tags that say what kind of place it is; the team is
    const chips = await page.evaluate(()=>{ const k = BAR_KEYS.find(isWinery), n = h => [...h.matchAll(/data-tg="(\w+)"/g)].map(x=>x[1]), was = s.acct; s.srq = ""; s.tg = null; const own = n(tagsTab("venue", k)); setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", isAdmin:true, owner:{}, aown:{}, town:{}}); s.tg = null; const adm = isAdm() ? n(tagsTab("venue", k)) : null; setAcct(was); s.tg = null; s.view = null; s.stack = []; render(false); return {own, adm}; });
    must(chips.own.length > 10 && !chips.own.includes("winery") && !chips.own.includes("hotel_bar") && (!chips.adm || chips.adm.includes("winery")), "the tag list offers owners the wrong tags: " + JSON.stringify(chips));
  });

  await check("A start after midnight belongs to the night before: said next to the time, sorted last, and explained in the show forms", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      const out = {}, k = BAR_KEYS.find(x=>!bars[x].test && kindOf(x)==="bar"), a = acts.filter(x=>!x.test).slice(0, 2).map(x=>x.id), n = curNight(), keep = events.slice(), row = (id, t, act, title) => ({id, venue_id:k, act_ids:act ? [act] : [], title, event_date:n, time_text:t, source:"owner"});
      out.said = ["00:30", "12:30am", "00:00", "5:59", "01:00–04:00"].map(timeTxt).join(" | "); out.plain = ["06:00", "21:00–01:00", "9pm", "1:30–3:30pm, tickets €35", "Midnight till late", "12am", "", null].map(timeTxt).join(" | ");
      setEvents([row("t1", "00:30", a[0], "The late one"), row("t2", "21:00", a[1], "The early one")]);
      out.list = events.filter(e=>e.bar===k).sort(evOrder).map(e=>e.id).join();
      out.time = events.find(e=>e.id==="t1").time;
      // "Starting soonest" on the Acts page used to read am/pm times only
      s.view = null; s.tab = "acts"; s.asort = "soonest"; render(false); out.acts = [...document.querySelectorAll("[data-act]")].slice(0, 2).map(x=>x.dataset.act).join()===[a[1], a[0]].join();
      s.asort = "rating";
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{[k]:"verified"}, aown:{}, town:{}});
      s.view = "bar"; s.id = k; s.stack = [{tab:"map", view:null, id:null}]; s.tour = null; localStorage.setItem("cn-tour:venue:" + k, "1"); render(false); openTool("");
      const h = app.innerHTML; out.home = h.indexOf("The early one") > 0 && h.indexOf("The early one") < h.indexOf("The late one");
      openTool("add"); const late = () => document.getElementById("ev-late").textContent, set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("input", {bubbles:true})); };
      Object.assign(s.of, {kind:"once", date:"2027-12-31", start:"", end:"", title:"New Year party"}); render(true); out.none = late();
      set("own-start", "30"); out.once = late(); out.prev = document.getElementById("ev-prev").textContent; set("own-start", "1320"); out.gone = late();
      Object.assign(s.of, {kind:"weekly", day:"6", start:"60"}); render(true); out.weekly = late();
      Object.assign(s.of, {kind:"weekly", day:"5", start:"", end:"", title:""});
      // The show editor: the line follows the date without redrawing the form, so typing a date isn't broken off
      const sr = series(e=>e.bar===k).find(x=>x.es[0].id==="t1"); s.ui.se = {oid:sr.oid, title:"The late one", date:n, start:"", end:"", scope:"all", err:"", busy:false}; const box = document.createElement("div"); box.innerHTML = editBox(sr); app.appendChild(box);
      const l = document.getElementById("se-late"); out.ed = l.textContent.includes(fmt(addDays(n, 1))); const d = document.getElementById("se-date"); d.value = addDays(n, 3); d.dispatchEvent(new Event("input", {bubbles:true}));
      out.edDate = document.getElementById("se-date")===d && document.getElementById("se-late").textContent.includes(fmt(addDays(n, 4)));
      s.ui.se = null; events.length = 0; keep.forEach(e=>events.push(e)); setAcct(null); s.owner = {}; s.manage = null; s.dp = ""; s.view = null; s.stack = []; s.tab = "map"; render(false); return out; });
    must(r.said==="00:30 (after midnight) | 12:30am (after midnight) | 00:00 (midnight) | 5:59 (after midnight) | 01:00–04:00 (after midnight)", "a start after midnight isn't marked: " + r.said);
    must(r.plain==="06:00 | 21:00–01:00 | 9pm | 1:30–3:30pm, tickets €35 | Midnight till late | 12am (midnight) |  | ", "an ordinary start was marked: " + r.plain);
    must(r.list==="t2,t1" && /^00:30 \(after midnight\)/.test(r.time) && r.acts && r.home, "the after-midnight show isn't last, or not marked: " + JSON.stringify(r));
    must(!r.none && !r.gone && /this starts on Sat 1 Jan at 00:30/.test(r.once) && /00:30 \(after midnight\)/.test(r.prev) && /this starts on Sunday at 01:00/.test(r.weekly), "the form doesn't say which day a start after midnight is: " + JSON.stringify(r));
    must(r.ed && r.edDate, "the show editor's line doesn't follow the date: " + JSON.stringify(r));
  });

  await check("An act page, a taxi page and a show page open", async()=>{
    await page.evaluate(()=>{ s.view = "act"; s.id = acts.find(a=>!a.test).id; render(false); });
    must(await page.$("[data-follow]"), "act page has no Follow button");
    await page.evaluate(()=>openTaxi(TAXI_KEYS[0])); must(/Call/i.test(await text()), "taxi page has no Call button");
    await page.evaluate(()=>{ const e = events.find(x=>!evPast(x)); s.view = "show"; s.id = e._k; s.sd = { as: "", text: "", desc: null, err: "" }; render(false); });
    must(await page.$("[data-going]"), "show page has no Going button");
  });

  await check("Search finds bars", async()=>{
    await page.evaluate(()=>openSearch()); await page.fill("#sr-q", "pub"); await page.waitForTimeout(200);
    must((await page.$$("#app [data-bar], [data-bar]")).length > 0, "search for “pub” found no bars");
    // Signed in with an unfinished Starter Quest (testers' report: search couldn't be typed in and locked the screen)
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.sq = {complete:false, steps:[]}; render(false); openSearch(); });
    await page.fill("#sr-q", "pub"); await page.waitForTimeout(200);
    must((await page.$$("[data-bar]")).length > 0 && await page.evaluate(()=>!!s.sq && s.sq.complete===false), "search broke, or overwrote the Starter Quest, for a signed-in member");
    await page.evaluate(()=>{ s.sq = null; s.srq = ""; });
    // Nothing found: a clear way to suggest a missing bar or act
    await page.fill("#sr-q", "zzqqxx"); await page.waitForTimeout(200);
    must(/Is it missing from Cyprus Nights\?/.test(await text()), "an empty search didn't offer to suggest a bar or act");
    await page.click("#sr-res [data-add]"); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.view==="add"), "Suggest a bar from search didn't open the add form");
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "map"; render(false); });
    must(await page.$("[data-addact]") && await page.$(".addprompt [data-add]"), "the map page has no Suggest a bar / act card");
    await page.evaluate(()=>{ s.srq = ""; });
  });

  await check("Typing in search survives a background refresh (testers' report: search box lost what you typed)", async()=>{
    await page.evaluate(()=>openSearch()); await page.fill("#sr-q", ""); await page.click("#sr-q"); await page.keyboard.type("me");
    await page.evaluate(()=>{ render(true); render(); });
    await page.keyboard.type("et"); await page.waitForTimeout(150);
    const st = await page.evaluate(()=>({v:(document.getElementById("sr-q") || {}).value, f:document.activeElement && document.activeElement.id}));
    must(st.v==="meet" && st.f==="sr-q", "after a refresh the search box had “" + st.v + "” and focus on " + st.f);
  });

  await check("Pop-ups close when you tap outside them and have a ✕ at the top", async()=>{
    await page.evaluate(()=>{ s.view = null; s.tab = "map"; s.rp = null; render(false); });
    await page.click('[data-rp="site"]'); await page.waitForTimeout(250);
    must(await page.$(".modal .mx"), "the report form has no ✕ at the top");
    await page.mouse.click(5, 5); await page.waitForTimeout(250);
    must(!(await page.$(".modal")), "tapping outside didn't close the report form");
  });

  await check("Plan a night: nearest bars list, bar search, adding a stop and the show filter", async()=>{
    await page.evaluate(()=>{ s.view = null; s.tab = "tonight"; render(false); });
    await page.click("[data-plannight]"); await page.waitForTimeout(200);
    must((await page.$$("#pl-res [data-padd]")).length >= 10, "planner bar list is short or missing");
    await page.fill("#pl-q", "bar"); await page.waitForTimeout(150);
    await page.click("#pl-res [data-padd]"); await page.waitForTimeout(200);
    must(/Arrive|arrive/.test(await text()), "adding a bar didn't create a stop");
    must(await page.$('details[data-fold="pl:shows"] details[data-fold="tf:plan"]'), "the show filter isn't inside the Shows section");
  });
  await check("Plan my night for me and For you: explain without preferences, suggest with them", async()=>{
    // Without any preferences, both explain instead of suggesting
    await page.evaluate(()=>{ s.plan.stops = []; s.youSet = false; s.dist = "All"; render(true); });
    await page.click('[data-plan="auto"]'); await page.waitForTimeout(150);
    must(/know you well enough/.test(await text()) && await page.evaluate(()=>s.plan.stops.length===0), "Plan my night didn't explain it needs your preferences");
    await page.click('[data-ky="close"]'); await page.waitForTimeout(100);
    must(!(await page.$('[data-ky]')), "the message didn't close");
    // With some preferences it plans a night
    await page.evaluate(()=>{ s.acct = {id:"smoke", name:"Smoke test"}; s.prefs = new Set(["cocktails"]); s.needs = new Set(); render(true); });
    await page.click('[data-plan="auto"]'); await page.waitForTimeout(200);
    must(/Tell us where you’ll be first/.test(await text()) && await page.evaluate(()=>!s.plan.stops.length), "with no location and no district it should ask where, not guess");
    await page.click('.card [data-dist="Paphos"]'); await page.click('[data-plan="auto"]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.plan.stops.length>=1 && !!s.plan.taxi && s.plan.stops.every(x=>bars[x.bar].dist==="Paphos")), "no stops or no taxi were suggested in the chosen district");
    await page.evaluate(()=>{ s.view = null; s.tab = "bars"; s.dist = "All"; render(false); });
    await page.click('[data-sort="fit"]'); await page.waitForTimeout(150);
    must(/of your likes/.test(await text()), "For you didn't rank bars by your likes");
    await page.evaluate(()=>{ s.acct = null; s.prefs = new Set(); s.sort = "rating"; render(false); });
    await page.click('[data-sort="fit"]'); await page.waitForTimeout(150);
    must(/know you well enough/.test(await text()) && /Sign in to set them/.test(await text()), "For you didn't explain it needs your preferences");
    await page.click('[data-ky="close"]');
  });

  await check("Weekly mission, district preferences and first-review bonuses", async()=>{
    const k = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}});
      const k = Object.keys(bars).find(x=>!bars[x].test);
      s.pp = {unlocked:{}, progress:{}, stamps:[], points:5, earned:5, history:[{a:15, r:"mission", f:"visit:2026-12-07", t:new Date().toISOString()}, {a:10, r:"first_review", f:"venue:"+k, t:new Date().toISOString()}]};
      s.mission = {week:"2026-12-07", ends:"2026-12-13", venue_id:k, district:bars[k].district, swapped:false, visited_at:null, reviewed_at:null, bonus_visit:15, bonus_review:15, likes:[]};
      s.view = "acct"; s.fold["acct:passport"] = true; s.fold["acct:prefs"] = true; render(false); return k;
    });
    let t = await text();
    must(/This week’s mission/.test(t) && /\+15 bonus points/.test(t) && /Swap for another bar \(free\)/.test(t) && /choose districts you like/.test(t), "the mission card didn't show its steps, swap button and tip");
    const html = await page.content();
    must(/Weekly mission: visit/.test(html) && /First review of a bar/.test(html) && /First ever review of a bar or an act/.test(html), "mission and first-review points aren't labelled");
    await page.click('[data-pfd="Paphos"]'); await page.waitForTimeout(100);
    must(/♥ Paphos/.test(await text()), "tapping a district once didn't mark it liked");
    await page.click('[data-pfd="Paphos"]'); await page.waitForTimeout(100);
    must(await page.evaluate(()=>s.pf.m["dist:Paphos"]==="x"), "tapping a district twice didn't mark it disliked");
    must(await page.evaluate(()=>!document.querySelector('[data-pf="__save"]').disabled), "changing a district didn't enable Save");
    page.once("dialog", d=>d.accept());
    await page.click('[data-mission="swap"]'); await page.waitForTimeout(700);
    must(await page.evaluate(()=>s.mission.swapped && /5 points/.test(document.querySelector('[data-mission="swap"]').textContent)), "after the free swap, the next swap didn't say it costs 5 points");
    await page.evaluate(k=>{ s.mission.venue_id = k; s.view = null; s.stack = []; openBar(k); }, k); await page.waitForTimeout(200);
    must(/This is your mission this week/.test(await text()), "the mission bar's page didn't show the mission banner");
    await page.evaluate(()=>{ s.mission.visited_at = s.mission.reviewed_at = new Date().toISOString(); s.view = "acct"; render(false); });
    must(/Mission complete!/.test(await text()), "a finished mission didn't say it was complete");
    await page.evaluate(()=>{ setAcct(null); s.pp = null; s.mission = null; s.pf = null; s.note = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });
  await check("Progress nudges, Regulars, bar challenges, collections, hidden achievements and trophy pages", async()=>{
    const k = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}}); s.acct.username = "SmokeTester";
      const bk = Object.keys(bars).filter(x=>!bars[x].test && bars[x].kind==="bar"), k = bk[0], k2 = bk[1]; // bar achievements count bars only (migration 186)
      s.pp = {unlocked:{trailblazer:new Date().toISOString()}, progress:{bar_hopper:[3,5], triple:[1,3]}, stamps:[{v:k2, n:nightOf(), h:21}], points:5, earned:5, history:[{a:10, r:"regular", f:k+":2026-12-01", t:new Date().toISOString()}]};
      const d = bars[k].dist || "Paphos";
      s.coll = {month:"2026-12-01", ends:"2026-12-31", locked:false, sets:[{scope:"all", venues:[k], needed:5, reward:50, have:0, visited:[], collected:false}, {scope:d, venues:[k], needed:3, reward:15, have:1, visited:[], collected:false}], mine_all:[{month:"2026-11-01", scope:"all"}, {month:"2026-11-01", scope:"Limassol"}]};
      s.regs[k] = {count:4, last_month:2, names:["NightHawk"], me:false, my_nights:2};
      s.chals[k] = {running:[{id:"c1", nights:3, reward:20, places:50, done:12, ends_at:new Date(Date.now()+864e6).toISOString(), active:true, my_nights:1, me_done:false}], past:[]};
      s.view = null; s.stack = []; openBar(k); return k;
    });
    let t = await text();
    must(/counts towards/.test(t) && /\+3 bonus points/.test(t) && /Bar Hopper/.test(t) && /Bar 2 tonight: counts towards/.test(t) && /One more night here within 30 days makes you a/.test(t) && /collection/.test(t), "the bar page didn't show progress nudges");
    const tav = await page.evaluate(()=>{ const t = Object.keys(bars).find(x=>!bars[x].test && bars[x].kind==="taverna"); if(!t) return "none";
      s.pp.progress = Object.assign({}, s.pp.progress, {tav1:[0,1]}); s.view = null; s.stack = []; openBar(t); return document.body.innerText; });
    must(tav==="none" || (/New taverna for you/.test(tav) && /Meze Night/.test(tav) && !/Bar Hopper/.test(tav)), "a taverna page counted towards bar achievements");
    await page.evaluate(()=>{ s.view = null; s.stack = []; openBar(Object.keys(bars).filter(x=>!bars[x].test && bars[x].kind==="bar")[0]); });
    must(/Visit on 3 different nights/.test(t) && /\+20 points/.test(t) && /38 of 50 places left/.test(t) && /You: 1 of 3 nights/.test(t), "the bar challenge card is missing or wrong");
    must(/Regulars: 4/.test(t) && /NightHawk/.test(t) && /each within 30 days/.test(t), "the Regulars card is missing or wrong");
    await page.evaluate(()=>{ s.view = "acct"; s.fold["acct:passport"] = true; render(false); document.querySelectorAll("details.foldbox").forEach(d=>s.fold[d.dataset.fold] = true); render(true); });
    t = await text();
    must(/How to unlock it is a secret/.test(t) && /Old Haunt/.test(t) && !/Go back to a bar a year/.test(t) && /Trailblazer/.test(t) && /1 of 8 hidden ones found/.test(t), "hidden achievements didn't show as ??? tiles, or a found one wasn't revealed");
    // reveal a secret for half its points
    FAKE_RPC.reveal_hidden = 62;
    must(/Reveal the secret for 62 points/.test(t) || /Reveal for 62 points/.test(t), "the reveal button for Old Haunt (half of 125) is missing");
    await page.evaluate(()=>{ s.pp.points = 500; render(true); });
    await page.click('[data-reveal="ask"][data-v="old_haunt"]'); await page.waitForTimeout(100);
    must(/Spend 62 points to reveal this secret\?/.test(await text()), "revealing didn't ask to confirm");
    await page.click('[data-reveal="go"][data-v="old_haunt"]'); await page.waitForTimeout(400);
    t = await text();
    must(/Old Haunt/.test(t) && /Secret revealed/.test(t) && JSON.parse(SENT.reveal_hidden).p_code==="old_haunt", "the secret wasn't revealed after paying");
    must(/December 2026 collections/.test(t) && /Island collection/.test(t) && /0 of 5 districts/.test(t) && /1 of 3/.test(t) && /Limassol · November 2026/.test(t), "the monthly collections card is missing or wrong");
    await page.evaluate(()=>{ s.member = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.id = "NightHawk"; s.member = {name:"NightHawk", data:{name:"NightHawk", earned:150, frame:"gold", badge:"trailblazer", badges:[], unlocked:{trailblazer:"2026-12-01", first_round:"2026-11-01"}, reps:{}, collectibles:[{month:"2026-11-01", scope:"all"}, {month:"2026-11-01", scope:"Paphos"}], regular_at:2, bars:9, since:"2026-10-01"}}; render(false); });
    t = await text();
    must(/NightHawk/.test(t) && /Level 3: Familiar Face/.test(t) && /9 bars visited/.test(t) && /Regular at 2 bars/.test(t) && /choose whether anyone can see their journey/.test(t) && /First Round/.test(t), "the trophy page didn't show level, achievements and counts");
    await page.evaluate(()=>{ s.member.data = {hidden:true, name:"Shy"}; render(false); });
    must(/keeps their trophies private/.test(await text()), "a hidden member's trophy page didn't stay private");
    await page.evaluate(()=>{ setAcct(null); s.pp = null; s.coll = null; s.regs = {}; s.chals = {}; s.member = null; s.note = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Bar owners can set up a challenge from their dashboard", async()=>{
    const ok = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{[TBAR]:"verified"}, aown:{}, town:{}});
      bars[TBAR].claimedBy = s.acct.id;
      s.regs[TBAR] = {count:3, last_month:1, names:[], me:false, my_nights:0};
      s.chals[TBAR] = {running:[], past:[], reserved:0, available:600};
      return typeof chalToolCard==="function" ? chalToolCard(TBAR) : "";
    });
    must(/Start a challenge/.test(ok) && /Cost: up to <b>400<\/b>/.test(ok) && /600/.test(ok), "the challenge tool didn't show the form, cost and available points");
    const low = await page.evaluate(()=>{ s.chals[TBAR].available = 100; return chalToolCard(TBAR); });
    must(/disabled/.test(low) && /You need 300 more business points/.test(low), "the challenge tool didn't stop a challenge the bar can't afford");
    const reg = await page.evaluate(()=>regDashCard(TBAR));
    must(/Your Regulars/.test(reg) && /<b>3<\/b> Regulars right now/.test(reg), "the owner's Regulars count is missing");
    await page.evaluate(()=>{ setAcct(null); s.regs = {}; s.chals = {}; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Night Out Passport: achievements, points and the unlock pop-up", async()=>{
    await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}});
      const now = new Date().toISOString();
      s.pp = {unlocked:{first_round:now, triple:now}, progress:{first_round:[1,1], triple:[3,3], bar_hopper:[3,5]}, stamps:[{v:Object.keys(bars)[0], n:"2026-12-04", h:21}], points:47, earned:47, history:[{a:25, r:"achievement", f:"triple", t:now}]};
      s.achNew = ["triple"]; render(true);
    });
    must(/Achievement unlocked!/.test(await text()) && /Triple Threat/.test(await text()), "the unlock pop-up didn't show");
    await page.click('[data-ach="see"]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.view==="acct" && !s.achNew), "See my passport didn't open the account page");
    await page.evaluate(()=>{ document.querySelectorAll("details.foldbox").forEach(d=>s.fold[d.dataset.fold] = true); render(true); });
    const t = await text();
    must(/Night Out Passport/.test(t) && /2 of \d+ achievements/.test(t) && /47/.test(t) && /Level 1: Newcomer/.test(t), "the passport didn't show achievements, points and level");
    must(await page.evaluate(()=>document.querySelectorAll(".ach.ach-on").length===2), "unlocked tiles aren't marked");
    must(/Weekend streak: 2 weekends/.test(t) && !!(await page.$("[data-ach-badge]")) && /Christmas Crawl/.test(t), "streak, badge choice or seasonal achievements are missing");
    const shown = await page.evaluate(()=>{ const r = reviews[0]; if(!r) return "no reviews"; REV_BADGE[r.id] = {code:"triple", earned:80}; const named = reviewHtml({...r, user:"Sam"}), anon = reviewHtml({...r, user:"A Cyprus Nights member"}); delete REV_BADGE[r.id]; return /Triple Threat · Level 2/.test(named) && !/Triple Threat/.test(anon) ? "ok" : "bad"; });
    must(shown==="ok" || shown==="no reviews", "the review badge didn't show on a named review, or showed on an anonymous one");
    // stamp book: every check-in, verified ones stamped green, remove explains it only leaves the journey
    await page.evaluate(()=>{ s.pp.book = [{id:"st1", v:TBAR, t:"2026-12-04T19:30:00Z", ok:true}, {id:"st2", v:TBAR, t:"2026-12-05T20:10:00Z", ok:false}]; s.fold.stamps = true; render(true); });
    let st = await text();
    must(/Your stamps/.test(st) && /2 · 1 verified/.test(st) && /✓ VERIFIED/.test(st) && /Verified visit/.test(st) && /Checked in/.test(st) && /21:30/.test(st), "the stamp book didn't show both stamps with time and the verified mark: " + st.slice(st.indexOf("Your stamps"), st.indexOf("Your stamps")+300));
    await page.click('[data-stamp="ask"][data-v="st2"]'); await page.waitForTimeout(100);
    must(/won’t be seen by anyone you let see your journey/.test(await text()), "removing a stamp didn't explain what it does");
    await page.click('[data-stamp="go"][data-v="st2"]'); await page.waitForTimeout(300);
    must(JSON.parse(SENT.hide_stamp).p_visit==="st2" && await page.evaluate(()=>s.pp.book.length===1), "the stamp wasn't removed");
    await page.evaluate(()=>{ s.note = null; });
    await page.evaluate(()=>{ s.acct = null; s.pp = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Points shop, frames, extra badges and Bar of the Month", async()=>{
    const bk = await page.evaluate(()=>TBAR);
    await page.evaluate(bk=>{
      localStorage.setItem("cn-lvl-00000000-0000-0000-0000-0000000000aa", "999"); // no "Level up!" message in this check
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}}); s.acct.username = "SmokeTester";
      const now = new Date().toISOString();
      s.pp = {unlocked:{first_round:now, triple:now}, progress:{}, stamps:[{v:bk, n:new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}).slice(0,8) + "01", h:21}], points:80, earned:120, history:[{a:-25, r:"spend", f:"frame:gold:1765400000", t:now}, {a:-3, r:"spend", f:"vote:"+bk+":1765400001", t:now}],
        streak:0, badge:"triple", badges:["first_round"], frame:"gold", owned:["frame:gold","slot:2"], freezes:1, votes_left:2, votes_by:{[bars[bk].dist]:1}, my_votes:{[bk]:1}};
      s.view = "acct"; render(false);
    }, bk);
    must(!/Buy for 25 points/.test(await text()) && !!(await page.$('[data-shop="open"].cta')), "the passport should link to the points shop instead of containing it");
    await openMenu(); must(!!(await page.$('#hmenu-panel .shopbtn')), "signed-in members should have a Points shop button in the menu"); await page.keyboard.press("Escape");
    must(/Beta/.test(await page.textContent(".betabar")) && !!(await page.$('.betabar [data-rp="site"][data-reason="suggestion"]')) && /Send feedback/.test(await page.textContent("footer")), "the Beta label or the feedback links are missing");
    await page.evaluate(()=>{ const d = document.querySelector('[data-fold="acct:passport"]'); if(d) d.open = true; }); await page.click('[data-shop="open"].cta'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>{ const kids = k => [...document.querySelectorAll(`details[data-fold="shop:${k}"] details[data-fold]`)].map(d=>d.dataset.fold.slice(5) + (d.open ? "!" : "")).join();
      return kids("cosmetics")==="names,frames,banners,marks,booms,inks,covers,themes,limited" && kids("additions")==="media,profile,slots,nights"; }), "the shop isn't split by type into folded sections under Cosmetics and Account additions");
    await page.evaluate(()=>{ ["names","frames","banners","marks","booms","inks","covers","themes","limited","media","profile","slots","nights"].forEach(k=>s.fold["shop:" + k] = true); render(true); });
    const t = await page.evaluate(()=>app.textContent); // rows further down aren't drawn yet (content-visibility), so innerText leaves them out
    must(/Points shop/.test(t) && /Wearing/.test(t) && /Sunset frame/.test(t) && /Buy for 60 points/.test(t) && /Stone name/.test(t) && /Infinity frame/.test(t) && /Full animation/.test(t) && /Tagline/.test(t), "the points shop page didn't show the tiered names and frames");
    must(/Third badge slot/.test(t) && /You have 1 of 2 ready/.test(t), "badge slots or streak freezes are missing from the shop");
    must(/Gold name/.test(t) && /Majestic purple/.test(t) && /Arcane frame/.test(t) && /Limited collectibles/.test(t) && /Beta Founder/.test(t) && /Beach night theme/.test(t) && /Pin a review/.test(t) && /Midnight cover/.test(t) && /Reach Level 10 first/.test(t) && /Choose your mission/.test(t) && /Photos and videos on reviews/.test(t) && /Review videos/.test(t) && /2500 points/.test(t), "name colours, plan themes, pinning, covers (gold locked below Level 10) or mission choice are missing: " + t.slice(0, 300));
    // Looks (267): map markers, celebrations and stamp styles
    must(/Street cat/.test(t) && /Fireworks/.test(t) && /swallows everything/.test(t), "the new map markers, celebrations or stamp styles are missing from the shop");
    must(await page.evaluate(()=>["mark","boom","ink"].every(k=>STYLE_CAT.every(c=>document.querySelector(`.shop-row [data-v="${k}:${c.n}"]`) || [...document.querySelectorAll(`details[data-fold="shop:${k}s"] .shop-row b`)].some(b=>b.textContent===c.label)))), "a theme that names and frames have is missing from the markers, celebrations or stamps");
    if(process.env.SHOT) for(const k of ["names","marks","booms","inks","media"]){ await page.evaluate(k=>{ document.querySelectorAll('details[data-fold^="shop:"]').forEach(d=>{ d.open = ["shop:cosmetics","shop:additions","shop:" + k].includes(d.dataset.fold); }); document.querySelector(`details[data-fold="shop:${k}"]`).scrollIntoView({block:"center"}); }, k); await page.waitForTimeout(250); await page.screenshot({path:process.env.SHOT + k + ".png"}); }
    await page.evaluate(()=>{ ["marks","booms","inks"].forEach(k=>s.fold["shop:" + k] = true); s.pp.owned.push("mark:infinity", "mark:stone", "pic:cat", "boom:infinity", "ink:gold"); s.pp.looks = ["mark:stone", "pic:cat"]; render(true); });
    await tap('[data-shop="look"][data-v="mark:infinity"][data-on="1"]'); await until(()=>lookOn("mark")==="infinity");
    must(SENT.set_look && JSON.parse(SENT.set_look).p_item==="mark:infinity" && JSON.parse(SENT.set_look).p_on===true && await page.evaluate(()=>s.pp.looks.join()==="pic:cat,mark:infinity" && /fr-infinity">🐈/.test(markerHtml(lookOn("mark"), lookOn("pic")))), "choosing a map marker didn't replace the one before");
    await tap('[data-shop="look"][data-v="ink:gold"][data-on="1"]'); await until(()=>lookOn("ink")==="gold");
    must(await page.evaluate(()=>{ const was = s.pp.book; s.pp.book = [{id:"x1", v:Object.keys(bars)[0], t:new Date().toISOString(), ok:true}]; const h = stampBook(); s.pp.book = was; return /class="stp stp-ok fr fr-gold"/.test(h) && inkCls("x\"><b>")==="" && !/<b>/.test(markerHtml("x\"><b>", "<b>")); }), "the stamps don't take the chosen style");
    await tap('[data-shop="look"][data-v="mark:infinity"][data-on="0"]'); await until(()=>lookOn("mark")===null);
    const boom = await page.evaluate(()=>{ fxLastBurst = 0; fxBusy = false; document.querySelector('[data-shop="try"][data-v="infinity"]').click(); const n = [...document.querySelectorAll("body > canvas")].length; return [n, matchMedia("(prefers-reduced-motion: reduce)").matches, s.note]; });
    must(boom[1] ? /no confetti|less movement/i.test(await text()) : boom[0] > 0, "trying a celebration did nothing: " + JSON.stringify(boom));
    await page.evaluate(()=>{ s.note = null; render(true); });
    const pick = await page.evaluate(()=>{ const k = Object.keys(bars).find(x=>!bars[x].test) || Object.keys(bars)[0], was = s.owner[k]; s.owner[k] = "verified";
      const h = shopPickView(), ch = chalToolCard(k), rg = (s.regs[k] = s.regs[k] || {count:0, last_month:0, names:[]}, regDashCard(k)); if(was===undefined) delete s.owner[k]; else s.owner[k] = was;
      return [/My points shop/.test(h) && /Business shop/.test(h) && /data-shop="biz"/.test(h), /<details[^>]*data-fold="dash:chal"/.test(ch), /<details[^>]*data-fold="dash:regs"/.test(rg)]; });
    must(pick[0], "owners aren't offered a choice between their points shop and their business shop");
    const home = await page.evaluate(()=>{ const was = [s.view, s.tab, s.stack.slice(), s.id]; s.stack = [{tab:"map"}, {tab:"bars", view:"bar"}]; s.view = "shop"; render(true);
      const btn = document.querySelector('.botnav [data-go="map"]'); if(!btn) return "no button"; btn.click(); const ok = !s.view && s.tab==="map" && !s.stack.length && !!document.querySelector('.botnav [data-go="map"].on');
      s.view = was[0]; s.tab = was[1]; s.stack = was[2]; s.id = was[3]; render(true); return ok; });
    const cal = await page.evaluate(()=>{ const k = Object.keys(bars)[0], a = acts[0]; return [/<details[^>]*data-fold="b:[^"]*:cal"/.test(pcalHtml("b:" + k)), /<details[^>]*data-fold="a:[^"]*:cal"/.test(pcalHtml("a:" + a.id))]; });
    const rel = await page.evaluate(()=>{ const k = Object.keys(bars)[0];
      s.rel["venue:" + k] = {total:20, late:2, by_you:1, by_them:1, unknown:0, last_minute:1, avg_notice_days:2.5, partners:[{id:"a1", name:"DJ Test", shows:5, by_you:0, by_them:1}], list:[{id:"x1", title:"Quiz night", date:TODAY, venue:k, created_at:new Date(Date.now()-864e5*9).toISOString(), cancelled_at:new Date().toISOString(), side:"them", as:"act", who:"DJ Test", reason:"The DJ is ill tonight."}]};
      const h = relBody("venue", k); delete s.rel["venue:" + k];
      s.cx = {oid:"o1", t0:Date.now() - 9000, scope:"all", reason:""}; const sr = {oid:"o1", title:"Quiz", es:[{date:TODAY}]}; const c1 = cxHtml(sr, ""); s.cx.reason = "Closed for a private party"; const c2 = cxHtml(sr, ""); s.cx = null;
      s.adm.cchk = [{id:"e1", title:"Live band", date:TODAY, venue_name:"Bar", as:"venue", who:"Bar", reason:"Band cancelled", url:""}]; const was = s.adm.sched; s.adm.sched = {last:null, acts:[], gone:[], added:[]}; const a = adminSchedHtml(); s.adm.sched = was; s.adm.cchk = [];
      return [/90%/.test(h) && /By act you booked/.test(h) && /DJ is ill/.test(h) && /DJ Test<\/b> \(act\)/.test(h) && /less than 24 hours/.test(h),
        /Why is it cancelled/.test(c1) && /Write a reason to confirm/.test(c1) && !/data-slide/.test(c1) && /data-slide/.test(c2),
        /Cancelled shows to check/.test(a) && /data-cchk="err"/.test(a) && /Our mistake/.test(a)]; });
    const plus = await page.evaluate(async ([FAKE_OIP, FAKE_RC])=>{ const k = Object.keys(bars).find(x=>!bars[x].test) || Object.keys(bars)[0];
      s.oip["venue:" + k + ":30"] = {state:"ready", at:Date.now(), d:FAKE_OIP}; const S = []; plusSections("venue", k, 30, (key, title, body, empty)=>S.push([key, title, body || empty]));
      s.rc["venue:" + k + ":" + monthStart(-1)] = {state:"ready", at:Date.now(), d:FAKE_RC}; const rc = reportCardHtml("venue", k);
      const keys = S.map(x=>x[0]).join(","), all = S.map(x=>x[2]).join(" ");
      return [keys, /up 50%/.test(all) && /DJ Test/.test(all) && /came back within 30 days/.test(all) && /friendly/.test(all) && /average of 40 bars/.test(all) && /3.5 hours/.test(all),
        /Best night/.test(rc) && /#2 of 40 for points in Paphos/.test(rc) && /data-rcshare/.test(rc)]; }, [FAKE_RPC.owner_insights_plus, FAKE_RPC.report_card]);
    const stay = await page.evaluate(async (ST)=>{ const k = Object.keys(bars).find(x=>!bars[x].test) || Object.keys(bars)[0];
      s.stay["venue:" + k + ":30"] = {state:"ready", at:Date.now(), d:ST}; const S = []; staySection("venue", k, 30, (key, title, body, empty)=>S.push(body || empty));
      const ra = reviewHtml({id:"r1", kind:"venue", key:k, bar:k, date:TODAY, h:21, m:40, dur:135, auto:true, rating:4, aspects:null, text:"Good", user:"Anon", ts:0});
      const rm = reviewHtml({id:"r2", kind:"venue", key:k, bar:k, date:TODAY, h:21, m:40, dur:45, auto:false, rating:4, aspects:null, text:"Good", user:"Anon", ts:0});
      return [/2 h 15 min/.test(S[0]) && /4 of your 10 verified visits/.test(S[0]) && /Show nights/.test(S[0]),
        /Stay checked automatically · Stayed 2 h 15 min, arrived 21:40/.test(ra), /Stay confirmed by hand · Stayed at least 15 minutes, arrived 21:40/.test(rm) && !/45 min/.test(rm), CAN_TRACK===false]; }, FAKE_RPC.stay_stats);
    must(stay[0], "owner stats don't show how long people stay from automatic visits");
    const bps = await page.evaluate(()=>{ const k = Object.keys(bars).find(x=>!bars[x].test) || Object.keys(bars)[0];
      const D = {upcoming_plans:2, upcoming_people:5, past_plans:4, past_people:10, turned_up:7, first:2, middle:1, last:1, only:0, moving_on:3, auto_moving_on:4, stayed_longer:2, stayed_longer_mins:45, ended_here:1, next_bars:[{name:"Bar Two", plans:2}], days:30};
      s.bps["venue:" + k + ":30"] = {state:"ready", at:Date.now(), d:D}; const S = []; planSection("venue", k, 30, (key, title, body, empty)=>S.push([key, body || empty]));
      s.bps["act:a1:30"] = {state:"ready", at:Date.now(), d:D}; const A = []; planSection("act", "a1", 30, (key, title, body, empty)=>A.push(body || empty));
      const ways = PT_WAYS.map(x=>x.join(" ")).join(" ");
      return [S[0][0]==="plan_pos" && /7 · 70%/.test(S[0][1]) && /2 of 4 · 45 min extra/.test(S[0][1]) && /Stayed with you instead of going on/.test(S[0][1]) && /Bar Two/.test(S[0][1]) && /First stop/.test(S[0][1]),
        /Stayed on after your show/.test(A[0]) && !/First stop/.test(A[0]), /Each stop counts on its own/.test(ways) && /\+1, up to \+8/.test(ways), /each stop counts on its own/.test(planBonusNote())]; });
    must(bps[0] && bps[1], "owner stats don't show the night plans section (turn-up, stayed longer, plans ended here)");
    must(bps[2] && bps[3], "the group bonus per stop or stay-time points aren't explained");
    must(stay[1] && stay[2], "reviews don't say whether the stay was checked automatically or by hand");
    must(stay[3], "the website thinks it can track stays automatically");
    must(/funnel,bookings,shows_effect,flow,loyalty,deal_effect,review_talk,district/.test(plus[0]), "the new owner stats sections are missing (" + plus[0] + ")");
    must(plus[1], "the new owner stats don't show their numbers");
    must(plus[2], "the monthly report card doesn't show its numbers or the share button");
    must(rel[0], "owner stats don't show cancellations: who, why, and per act");
    must(rel[1], "cancelling a show doesn't require a reason");
    must(rel[2], "admins can't mark a cancelled website-check show as our mistake");
    must(cal[0] && cal[1], "the Calendar on bar and act pages can't be folded on its own");
    must(home===true, "the Map button in the bottom bar didn't take you straight back to the map (" + home + ")");
    must(pick[1] && pick[2], "the Challenges and Your Regulars boxes on the dashboard can't be folded");
    await page.click('[data-back]'); await page.waitForTimeout(200);
    must(!!(await page.$("[data-ach-badgex]")), "the extra badge choice is missing from the passport");
    const html = await page.content(); must(/Bought the Gold frame/.test(html) && /Bar of the Month vote/.test(html), "points history doesn't explain what points were spent on");
    must(await page.evaluate(()=>!!document.querySelector(".fr.fr-gold")), "the frame isn't shown around your name");
    const shown = await page.evaluate(()=>{ const r = reviews[0]; if(!r) return "no reviews"; REV_BADGE[r.id] = {code:"triple", extra:["first_round"], frame:"neon", earned:80, reps:{triple:[40, "2026-12-05"], first_round:[120, "2026-12-05"]}}; const h = reviewHtml({...r, user:"Sam"}), a = reviewHtml({...r, user:"A Cyprus Nights member"}); delete REV_BADGE[r.id]; return /fr-neon/.test(h) && /First Round/.test(h) && /Triple Threat ×40/.test(h) && /×120/.test(h) && !/fr-neon/.test(a) ? "ok" : "bad"; });
    must(shown==="ok" || shown==="no reviews", "frames and extra badges didn't show on a named review, or showed on an anonymous one");
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "bars"; render(false); });
    must(/Bar and Restaurant of the Month/.test(await text()), "the Bars tab has no Bar of the Month card");
    await tap('[data-bom="open"]'); await until(()=>!!document.querySelector('[data-bom="vote"]'), "the Bar of the Month page has no vote button");
    const b = await text();
    must(/votes so far/i.test(b) && /2 of 3/.test(b) && !!(await page.$('[data-bom="vote"]')), "the Bar of the Month page didn't show votes and a vote button");
    await tap('[data-bom="vote"]'); await until(()=>/Vote counted/.test(document.body.innerText), "voting didn't confirm");
    const vst = await page.evaluate(()=>JSON.stringify({note:s.note, n:NOTES.ownerSaved, view:s.view, btn:!!document.querySelector("[data-bom=vote]")}));
    must(/Vote counted/.test(await text()), "voting didn't confirm " + vst);
    must(!/Boost/.test(await text()) && /counts ×/.test(await text()), "the Bar of the Month page should show the vote weight and no paid boosts");
    await page.waitForFunction(()=>/Bar of the Year \d{4} in/.test(document.body.innerText), null, {timeout:8000}).catch(()=>{});
    must(/Bar of the Year \d{4} in/.test(await text()), "the Bar of the Month page should show the Bar of the Year race");
    await page.evaluate(()=>{ setAcct(null); s.pp = null; s.view = null; s.stack = []; s.tab = "map"; s.note = null; render(false); });
  });

  await check("Levels have no cap: a first night out reaches level 2, each level needs 20% more, then degrees", async()=>{
    const r = await page.evaluate(()=>[levelOf(64).level, levelOf(65).level, levelOf(143).level, levelOf(1352).title, levelOf(1687).title, levelOf(2090).title,
      bizLevelOf(44, "venue").level, bizLevelOf(45, "venue").level, bizLevelOf(54, "act").level, bizLevelOf(55, "act").level, bizLevelOf(936, "venue").title, bizLevelOf(1168, "venue").title, bizLevelOf(475981, "venue").title, bizLevelOf(475981, "venue").next[0] - 475981]);
    must(JSON.stringify(r)===JSON.stringify([1,2,3,"Legend","Legend · 1st degree","Legend · 2nd degree",1,2,1,2,"Legendary","Legendary · 1st degree","Legendary · 33rd degree",95241]), "levels are wrong: " + JSON.stringify(r));
  });

  await check("Admins can message one member, every member or every owner; members see it in notifications", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.view = null; s.stack = []; s.tab = "admin"; s.adm.allTools = true; render(false); });
    await page.waitForTimeout(300); const cover = await page.evaluate(()=>{ const b = document.querySelector("[data-adm-tab=message]"); if(!b) return "no tab"; b.scrollIntoView({block:"center"}); const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2); return el && (b.contains(el) ? "ok" : el.outerHTML.slice(0,160)); });
    must(cover==="ok", "the Send a message tab is covered: " + cover);
    await page.click('[data-adm-tab="message"]'); await page.waitForTimeout(400);
    must(/Send a message/.test(await text()) && /Earlier test message/.test(await text()), "the admin message tab or its log is missing");
    await page.click('[data-am-aud="all"]'); await page.fill('#am-body', 'Free entry at all bars tonight'); await page.click('[data-am="ask"]');
    must(/Send this to every member\?/.test(await text()), "sending to everyone didn't ask to confirm");
    await page.click('[data-am="send"]'); await page.waitForTimeout(500);
    must(/Sent to 3 people/.test(await text()), "the send didn't confirm");
    const n = await page.evaluate(()=>{ s.vnotes = [{id:"n1", kind:"admin_message", body:"Hello from the team"}]; return vnotesHtml(); });
    must(/From the Cyprus Nights team/.test(n) && /Hello from the team/.test(n) && /data-vn="ok"/.test(n), "the member's notification is wrong");
    await page.click('[data-adm-tab="safety"]'); await page.waitForTimeout(500);
    const sf = await text();
    must(/FastFred/.test(sf) && /Gaining points unusually fast/.test(sf) && /Speedy Bar/.test(sf) && /85 points held back/.test(sf) && !!(await page.$('[data-safe="freeze"]')) && !!(await page.$('[data-hold="ban"]')), "the Safety tab is missing flags or frozen accounts");
    must(/Bars linked to banned accounts/.test(sf) && /Ethers/.test(sf) && /3 banned voters/.test(sf) && !!(await page.$('details [data-bar="v1138"]')), "the Safety tab doesn't list bars linked to banned accounts");
    const sn = await page.evaluate(()=>{ s.vnotes = [{id:"n2", kind:"safety_flag", body:"Daily safety check"}]; return vnotesHtml(); });
    must(/Open safety checks/.test(sn), "the safety notification has no button for admins");
    await page.click('[data-adm-tab="sched"]'); await page.waitForSelector('[data-sgone="cancel"]', {timeout:8000}).catch(()=>{}); await page.waitForTimeout(200);
    const sc = await text();
    must(/MANIC MIKE/.test(sc) && /Is this Ms Debonairs/.test(sc) && /no longer on the bar’s website/.test(sc) && /Chris Andre/.test(sc) && /straight away/.test(sc)
      && !!(await page.$('[data-actq="new"]')) && !!(await page.$('[data-actq="notact"]')) && !!(await page.$('[data-actsel="q1"]')) && !!(await page.$('[data-sgone="cancel"]')), "the Schedule check tab is missing acts to confirm, gone shows or buttons");
    must(/The app has 81% of the shows that other event sites list for this week: 180 of 222/.test(sc) && /154 \(82%\)/.test(sc) && /joined 9 by itself, and it asked you about 1/.test(sc), "the weekly score is missing or wrong");
    must(/104 \(52%\)/.test(await page.evaluate(()=>[...document.querySelectorAll(".ov-tb")].map(t=>t.textContent).join(" "))) && await page.evaluate(()=>[...document.querySelectorAll(".card details")].some(d=>/14 \(10%\)/.test(d.textContent) && /68 older copies aren’t in this table/.test(d.textContent))), "the earlier weeks or the sources of copies are missing");
    must(/Last check/.test(sc) && /6 new events added/.test(sc) && /couldn’t be read/.test(sc) && !!(await page.$('[data-schedrun]')), "the Schedule check tab doesn't show the last run or the Run button");
    await page.click('[data-schedrun]'); await page.waitForTimeout(400);
    must(/Checking now/.test(await text()), "Run the check now didn't confirm");
    await page.evaluate(()=>{ s.adm.schedRun = false; s.note = null; render(true); });
    await page.click('[data-actq="link"][data-q="q2"]');
    await page.waitForFunction(()=>/Linked/.test(document.body.innerText), null, {timeout:4000}).catch(()=>{});
    { const lt = await text(); must(/Linked/.test(lt), "linking an act didn't confirm: " + lt.slice(0, 600)); }
    const scn = await page.evaluate(()=>{ s.vnotes = [{id:"n3", kind:"schedule_finds", body:"Weekly schedule check"}, {id:"n4", kind:"sched_removed", event_id:"e9", body:"“Karaoke” is no longer on The Meeting Bar’s website."}, {id:"n5", kind:"sched_added", venue_id:"meeting", body:"Cyprus Nights found 2 new shows on your website"}]; return vnotesHtml(); });
    must(/Open schedule check/.test(scn) && /data-sgone="cancel" data-ev="e9"/.test(scn) && /Keep it/.test(scn) && /See your page/.test(scn), "the schedule notifications have no buttons");
    await page.evaluate(()=>{ s.vnotes = []; setAcct(null); s.tab = "map"; render(false); });
  });

  await check("Admin can remove a bar from the map (kept in Removed, can be put back); hotels; Open now skips places without hours", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.stack = []; });
    const k = await page.evaluate(()=>TBAR);
    await page.evaluate(k=>{ openBar(k); }, k); await page.waitForTimeout(200);
    must(/Admin: remove this place from the map/.test(await text()), "admins should see “remove from the map” on a bar page");
    await page.click("details.card summary:has-text('Admin: remove')"); await page.fill("#rmv-note", "Closed for good"); await page.click('[data-rmv="remove"]'); await page.waitForTimeout(300);
    must(SENT.admin_remove_profile && /Closed for good/.test(SENT.admin_remove_profile), "the reason should be sent with the removal");
    must(await page.evaluate(k=>!BAR_KEYS.includes(k) && !!bars[k] && bars[k].removed, k), "a removed bar should leave the map and lists but its page should still open for admins");
    must(/Removed from the map/.test(await page.evaluate(()=>{ s.note = null; render(true); return document.body.innerText; })) && !!(await page.$('[data-rmv="restore"]')), "a removed bar's page should say so and offer “Put it back”");
    must(/Removed from the map/.test(await page.evaluate(()=>NOTES.ownerSaved.join(" "))), "removing should confirm with a note");
    await page.evaluate(()=>{ s.note = null; render(true); });
    await page.click('[data-rmv="restore"]'); await page.waitForTimeout(300); await page.evaluate(()=>{ s.note = null; render(true); });
    must(await page.evaluate(k=>BAR_KEYS.includes(k) && !bars[k].removed, k), "“Put it back” should return the bar to the map");
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "removed"; render(false); }); await page.waitForTimeout(600);
    let t = await text();
    must(/Old Closed Bar/.test(t) && /Closed for good/.test(t) && /Removed \(1\)/.test(t) && /Put back \(1\)/.test(t), "Admin → Removed should list removed places with the reason");
    await page.click('[data-rml="back"]'); await page.waitForTimeout(150); t = await text();
    must(/Quiet Bar/.test(t) && /Removed automatically: no opening hours/.test(t), "automatic removals should be marked as such");
    const h = await page.evaluate(()=>{ const out = {}; out.chip = !!document.querySelector || true; s.tab = "map"; s.view = null; render(false);
      out.noHotelChip = !document.querySelector('[data-pkind="hotel"]') && !KINDS.hotel; // hotels are bars now (migration 188)
      out.oldHotelRow = venueEntry({id:"h1", name:"Old Hotel", kind:"hotel", tags:[]}); out.oldHotelRow = out.oldHotelRow.kind==="bar" && out.oldHotelRow.tags.includes("hotel_bar");
      const k = BAR_KEYS.find(x=>isBar(x)); const keep = [HRS[k], bars[k].tags]; delete HRS[k]; out.noHours = !hasHours(k);
      s.kinds = {bar:true, taverna:false}; bars[k].tags = ["hotel_bar"]; out.hotelBarShown = kindOn(k); s.kinds = {bar:false}; out.plainHidden = !kindOn(k);
      HRS[k] = keep[0]; bars[k].tags = keep[1]; s.kinds = {}; return out; });
    must(h.noHotelChip && h.oldHotelRow && h.noHours && h.hotelBarShown && h.plainHidden, "there should be no Hotels tab, hotels should show as hotel bars under Bars, and places without hours count as having none: " + JSON.stringify(h));
    await page.evaluate(()=>{ s.tab = "admin"; s.adm.sub = "overview"; render(false); });
  });
  await check("Admin tools: grouped menu, activity log, members, merge, listing health, calendar feeds and the banner", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "overview"; s.adm.allTools = undefined; render(false); });
    await page.waitForTimeout(300);
    must(await page.evaluate(()=>!document.querySelector("details.adm-all").open), "All admin tools should start folded on the overview");
    await page.click("details.adm-all summary"); await page.waitForTimeout(200);
    const nav = await text();
    must(/Needs you/i.test(nav) && /People/i.test(nav) && /Listings/i.test(nav) && /Records/i.test(nav) && /Ownership claims/.test(nav) && /Merge duplicates/.test(nav), "the admin menu isn't grouped");
    const badge = await page.evaluate(()=>{ s.adm.wc = {merge:3}; s.dup = s.dup || {}; render(true);
      const top = document.querySelector(".adm-grp .seg"), m = top && top.querySelector('[data-adm-tab="merge"] .adm-n'), ab = document.querySelector("[data-admgo] .adm-n");
      return {m: m && m.textContent, ab: ab && ab.textContent}; });
    must(badge.m === "3" && badge.ab && +badge.ab >= 3, "merges waiting should show a number on the Merge tab under Needs you and on the Admin button: " + JSON.stringify(badge));
    const calm = () => page.evaluate(()=>{ if(s.pushAsk==="show" || s.fbAsk){ s.pushAsk = "off"; s.fbAsk = false; render(true); } });
    const tab = async k => { await calm(); await page.click(`[data-adm-tab="${k}"]`); await page.waitForTimeout(450); await page.evaluate(()=>{ s.note = null; render(true); }); await calm(); return text(); };
    let t = await tab("activity");
    must(/Merged duplicate profiles · ZZ Drop merged into ZZ Keep/.test(t) && /Edited a bar · The Meeting Bar \(hours\)/.test(t), "the activity log is wrong");
    t = await tab("merge"); await page.waitForTimeout(300); t = await text();
    must(/Waiting for you \(3\)/.test(t) && /Pub quiz night/.test(t) && /Check for duplicate shows/.test(t), "the duplicate checker list is missing");
    must(/Act in two places/.test(t) && /Looks fine/.test(t) && /Same place: keep The Meeting Bar/.test(t) && !(await page.$('[data-dupd="merge"][data-keep="e3"]')), "an act in two places should offer “Looks fine” and “Same place” (merge the venues), never a show merge");
    await page.click('[data-dupd="pick"][data-keep="e3"]'); await page.waitForTimeout(150);
    must(!!(await page.$('[data-dupd="merge_venues"][data-keep="e3"]')) && /Yes, merge the venues/.test(await text()), "“Same place” should ask to confirm merging the venues");
    await page.click('[data-dupd="cancel"]'); await page.waitForTimeout(100);
    await page.click('[data-dupd="pick"][data-keep="e1"]'); await calm();
    must(/Keep this one and fold the other into it\?/.test(await text()), "picking which duplicate to keep doesn't ask to confirm");
    await page.click('[data-dupd="merge"]'); await page.waitForTimeout(400);
    must(/"p_keep":"e1"/.test(SENT.admin_dup_decide || "") && /"p_action":"merge"/.test(SENT.admin_dup_decide || ""), "merging a duplicate isn't sent");
    await page.evaluate(()=>{ s.note = null; render(true); });
    // the same show listed on two days: each day with its sources, and pressing the right one takes the other off
    t = await text();
    must(/Same show, two dates · 2 sources say Sat 9 Jan, 1 says Sun 10 Jan/.test(t) && /Listed by info\.cy \(source\), onradar\.events \(source\)/.test(t) && /Listed by Some <b>Map(?! \()/.test(t) && !(await page.$('a[href^="javascript"]')) && /1 person going/.test(t),
      "two dates for one show: the card should give each day with its sources, linked only when that's a web address: " + t.slice(t.indexOf("Same show, two dates"), t.indexOf("Same show, two dates") + 500));
    await tap('[data-dupd="pick"][data-keep="e5"]');
    await until(()=>/Take Sun,? 10 Jan off\? Anyone who saved it is moved to Sat,? 9 Jan and gets a message/.test(document.body.innerText), "picking the right day doesn't say what happens to the other one");
    await tap('[data-dupd="merge"][data-keep="e5"]');
    await until(()=>/The other day is off, and 1 person who had saved it has been told/.test(document.body.innerText), "correcting a date isn't confirmed");
    must(/"p_id":9/.test(SENT.admin_dup_decide || "") && /"p_action":"merge"/.test(SENT.admin_dup_decide) && /"p_keep":"e5"/.test(SENT.admin_dup_decide), "the right day isn't sent: " + SENT.admin_dup_decide);
    await page.evaluate(()=>{ s.note = null; render(true); });
    await until(()=>!!document.querySelector('[data-dupd="not_dup"][data-id="9"]'), "the list isn't loaded again after an answer");
    await tap('[data-dupd="not_dup"][data-id="9"]');
    for(let i = 0; i < 40 && !/"p_action":"not_dup"/.test(SENT.admin_dup_decide || ""); i++) await page.waitForTimeout(100);
    must(/"p_id":9/.test(SENT.admin_dup_decide || "") && /"p_action":"not_dup"/.test(SENT.admin_dup_decide), "“It’s on both days” isn't sent: " + SENT.admin_dup_decide);
    const lately = await page.evaluate(()=>[...document.querySelectorAll("details")].find(d=>/Merged lately/.test(d.querySelector("summary").textContent)).textContent);
    must(/Rembetiko night · 2 Jan · 21:00 into Live Greek music at The Meeting Bar/.test(lately) && /same place and start time/.test(lately) && /Two different shows at Rialto Theatre: Matinee and Evening show/.test(lately)
      && /Wrong day taken off at Castle Club: Zed live · Sun 3 Jan\. It’s on Sat,? 2 Jan\./.test(lately) && /On both days at Rialto Theatre: Cinderella, Sat,? 2 Jan and Sun,? 3 Jan/.test(lately)
      && await page.evaluate(()=>document.querySelectorAll("[data-dupundo]").length)===2, "Merged lately should say what was merged, where and why, with Undo only where that's possible: " + lately.slice(0, 600));
    await page.evaluate(()=>{ [...document.querySelectorAll("details")].find(d=>/Merged lately/.test(d.querySelector("summary").textContent)).open = true; });
    page.once("dialog", d=>d.accept()); await tap('[data-dupundo="5"]'); await until(()=>/is its own show again at The Meeting Bar/.test(document.body.innerText), "undoing a merge doesn't confirm");
    must(/"p_id":5/.test(SENT.admin_dup_undo || ""), "undoing a merge isn't sent: " + SENT.admin_dup_undo);
    await page.evaluate(()=>{ s.note = null; render(true); });
    t = await tab("muse"); await page.waitForTimeout(300); t = await text();
    must(/Whole file waiting: daily-2026-12-21/.test(t) && /safety limit/.test(t) && /Let it all in/.test(t) && /Rename The Old Pub/.test(t) && /Held because: Name, type and pin/.test(t)
      && /Fold Mousio Bar into Mouseio Cafe/.test(t) && /Muse’s last files/.test(t), "Admin → Muse should list the held file and the held changes: " + t.slice(0, 600));
    await page.fill("#mzn-12", "Different places"); await page.click('[data-mz="12"][data-ok="0"]'); await page.waitForTimeout(400);
    must(/"p_id":12/.test(SENT.admin_muse_decide || "") && /"p_ok":false/.test(SENT.admin_muse_decide || "") && /Different places/.test(SENT.admin_muse_decide || ""), "turning down a held Muse change (with a note) isn't sent: " + SENT.admin_muse_decide);
    t = await tab("members");
    await page.fill("#mem-q", "Night"); await calm(); await tap('[data-mem-form] button[type=submit]');
    await until(()=>/NightOwl2/.test(document.body.innerText) && /frozen/.test(document.body.innerText), "member search results are missing");
    await calm(); await page.click('[data-mem-open="m1"]'); await page.waitForTimeout(400);
    t = await text();
    must(/Level 3/.test(t) && /95 to spend/.test(t) && /Adjusted by Cyprus Nights: Missed check-in/.test(t) && /Pause check-ins/.test(t) && /Freeze account/.test(t) && /Runs/.test(t), "the member page is wrong: " + t.slice(0, 900));
    await page.fill("#mem-amt", "-5"); await calm(); await page.click('[data-mem-act="adjust"]'); await page.waitForTimeout(200);
    must(/Add a short reason/.test(await text()), "adjusting without a reason should ask for one");
    await page.fill("#mem-why", "Duplicate check-in"); await calm(); await page.click('[data-mem-act="adjust"]'); await page.waitForTimeout(500);
    must(/Took off 5 points\. They now have 102 to spend/.test(await text()), "adjusting points didn't confirm");
    await page.evaluate(()=>{ s.note = null; render(true); });
    FAKE_RPC.admin_points_reset = { before: -5840, after: 55, purchases: 3, admin_points: 2, items: 3 };
    await calm(); await page.click('[data-mem-act="ask:ptsreset"]'); await page.waitForTimeout(200);
    must(/Reset their points\?/.test(await text()) && !!(await page.$('[data-mem-act="ask:fresh"]')), "the points reset confirmation or the fresh start button is missing");
    await calm(); await page.click('[data-mem-act="ptsreset"]'); await page.waitForTimeout(500);
    must(/They went from -5,840 to 55 points: 3 purchases refunded, 2 team adjustments removed, 3 shop items taken off/.test(await text()) && SENT.admin_points_reset, "the points reset didn't confirm");
    await page.evaluate(()=>{ s.note = null; render(true); });
    await calm(); await page.click('[data-mem-act="ask:ban"]'); await page.waitForTimeout(200);
    must(/Ban and remove everything\?/.test(await text()) && !!(await page.$("#ban-why")), "the ban confirmation didn't show");
    await page.fill("#ban-why", "Spoofed location"); await calm(); await page.click('[data-mem-act="ban"]'); await page.waitForTimeout(500);
    must(/Removed from the app: 4 check-ins, 1 reviews and 120 points, and 1 bar or act achievements/.test(await text()) && SENT.admin_ban_member && JSON.parse(SENT.admin_ban_member).p_reason==="Spoofed location", "banning didn't confirm or didn't send the reason");
    await page.evaluate(()=>{ s.note = null; s.mem.sel = Object.assign({}, s.mem.sel, {hold:{status:"banned", since:"2026-12-11T10:00:00Z"}}); s.mem.vault = {visits:4, reviews:1, points:120, votes:2, follows:3, biz_achievements:1, reason:"Spoofed location"}; render(true); });
    t = await text();
    must(/The ban is holding: 4 check-ins, 1 reviews, 120 points/.test(t) && !!(await page.$('[data-mem-act="ask:restore"]')) && !!(await page.$('[data-mem-act="ask:reset"]')) && !(await page.$('[data-mem-act="ask:ban"]')), "a banned member should offer restore and reset");
    await calm(); await page.click('[data-mem-act="ask:reset"]'); await page.waitForTimeout(200);
    must(/can’t be undone/.test(await text()), "the reset confirmation should warn that it can't be undone");
    await calm(); await page.click('[data-mem-act="noconfirm"]');
    await page.evaluate(()=>{ s.note = null; render(true); });
    t = await tab("merge");
    await page.fill("#mg-keep", await page.evaluate(()=>mgLabel("venue","meeting"))); await page.dispatchEvent("#mg-keep", "change"); await page.waitForTimeout(150);
    const other = await page.evaluate(()=>Object.keys(bars).find(k=>k!=="meeting"));
    await page.fill("#mg-drop", await page.evaluate(o=>mgLabel("venue",o), other)); await page.dispatchEvent("#mg-drop", "change"); await page.waitForTimeout(150);
    await calm(); await page.click('[data-mg="check"]'); await page.waitForTimeout(400);
    t = await text();
    must(/3 shows/.test(t) && /2 followers/.test(t) && /4 check-ins/.test(t) && !!(await page.$('[data-mg="go"]')), "the merge preview is wrong");
    await calm(); await page.click('[data-mg="cancel"]');
    t = await tab("health");
    must(/Switch to summer hours/.test(t) && /Done for this year/.test(t) && /answered 404/.test(t) && /failed 2 times in a row/.test(t) && /Bars with no events in 60 days/.test(t), "listing health is wrong: " + [/Switch to summer hours/, /Done for this year/, /answered 404/, /failed 2 times in a row/, /Bars with no events in 60 days/].map(r=>r.test(t)).join(","));
    t = await tab("feeds");
    must(/Read .*2 upcoming events/.test(t) && /Switch on/.test(t) && /Google Calendar/.test(t), "the calendar feeds tab is wrong");
    await calm(); await page.click('[data-fd="add"]'); await page.waitForTimeout(200);
    must(/Choose a bar first/.test(await text()), "adding a feed without a bar should say so");
    t = await tab("banner");
    must(/No banner is showing/.test(t), "the banner tab is wrong");
    await page.fill("#ban-body", "Free entry at all bars tonight"); await calm(); await page.click('[data-ban="ask"]'); await page.waitForTimeout(200);
    must(/Show this to everyone\?/.test(await text()), "putting up a banner didn't ask to confirm");
    await calm(); await page.click('[data-ban="go"]'); await page.waitForTimeout(500);
    must(/Banner is up/.test(await text()), "the banner didn't confirm");
    const ban = await page.evaluate(()=>{ s.note = null; s.ann = {id:77, body:"Free entry at all bars tonight", link:null}; s.tab = "map"; render(true); return !!document.querySelector("[data-ann-hide]") && /Free entry at all bars tonight/.test(document.body.innerText); });
    must(ban, "the banner doesn't show at the top of the page");
    // click straight away: the app re-checks the real banner every so often and could take this test one away first
    await page.evaluate(()=>{ s.ann = {id:77, body:"Free entry at all bars tonight", link:null}; render(true); document.querySelector("[data-ann-hide]").click(); }); await page.waitForTimeout(200);
    must(!/Free entry at all bars tonight/.test(await text()), "hiding the banner didn't work");
    await page.evaluate(()=>{ s.ann = null; try { localStorage.removeItem("cn-ann-hide"); } catch(e){} setAcct(null); s.tab = "map"; s.adm.sub = "overview"; render(false); });
  });
  await check("Listing places: unsure shows are rejected; a place rejected 20 times can be linked, added with map numbers or rejected with a reason", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.note = null; s.pushAsk = "off"; s.fbAsk = false; s.view = null; s.tab = "admin"; render(false); });
    await page.waitForTimeout(300); await page.evaluate(()=>{ s.note = null; render(true); });
    await page.evaluate(()=>{ s.adm.sub = "sched"; loadSched(); }); await page.waitForTimeout(700); await page.evaluate(()=>{ s.note = null; render(true); });
    let t = await text();
    must(/Places from public listings/.test(t) && /The Sunken Garden, Nicosia/.test(t) && /22 shows rejected/.test(t), "the place to review is missing: " + t.slice(0, 400));
    must(/Rejected automatically/.test(t) && /Places you or Muse rejected/.test(t), "the rejected lists are missing");
    must(/Muse looked into it: A public garden with a market once a year/.test(t), "what Muse found out about the place isn't shown");
    await page.evaluate(()=>document.querySelectorAll(".lp-card details").forEach(d=>d.open = true));
    await page.fill('.lp-card [data-lp-in="r"]', "Public garden, not a venue"); await page.click('.lp-card [data-lp="reject"]'); await page.waitForTimeout(400);
    must(/"p_action":"reject"/.test(SENT.admin_listing_place_decide || "") && /Public garden/.test(SENT.admin_listing_place_decide || ""), "rejecting a place isn't sent");
    await page.evaluate(()=>{ s.note = null; render(true); document.querySelectorAll(".lp-card details").forEach(d=>d.open = true); });
    await page.fill('.lp-card [data-lp-in="c"]', "https://www.google.com/maps/@35.17123,33.36456,17z"); await page.click('.lp-card [data-lp="new"]'); await page.waitForTimeout(400);
    must(/"p_action":"new"/.test(SENT.admin_listing_place_decide || "") && /"p_lat":35.17123/.test(SENT.admin_listing_place_decide || "") && /"p_lng":33.36456/.test(SENT.admin_listing_place_decide || ""), "adding a place doesn't send the pasted map numbers: " + SENT.admin_listing_place_decide);
    await page.evaluate(()=>{ s.note = null; s.view = null; s.tab = "map"; setAcct(null); render(false); });
  });
  await check("Admin show tools: merge or remove a show from its page, and Shows in the merge tool", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.note = null; s.pushAsk = "off"; s.fbAsk = false;
      const ev = events.find(x=>x.id && x.date >= TODAY); s.tab = "tonight"; s.view = "show"; s.id = ev._k; s.sd = {as:"", text:"", desc:null, err:""}; render(false); });
    await page.waitForTimeout(300);
    let t = await text();
    must(/Admin: merge or remove this show/.test(t) && /Merge with another show/.test(t) && /Remove this show/.test(t), "the admin box is missing on the show page");
    await page.click('[data-shm-sum="mopen"]'); await page.waitForTimeout(150);
    await page.fill("#shm-drop", "quiz"); await page.waitForTimeout(700);
    await page.click('[data-shm-pick="drop"]'); await page.waitForTimeout(200);
    page.once("dialog", d=>d.accept()); await page.click('[data-shm="merge"]'); await page.waitForTimeout(400);
    must(/"p_drop":"e-spare"/.test(SENT.admin_show_merge || ""), "merging two shows isn't sent: " + SENT.admin_show_merge);
    await page.evaluate(()=>{ s.note = null; render(true); });
    if(!(await page.evaluate(()=>document.querySelector('[data-shm-sum="ropen"]').parentElement.open))) await page.click('[data-shm-sum="ropen"]');
    await page.waitForTimeout(150); await tap('[data-shm-why="other"]'); await page.waitForTimeout(150);
    must(/won’t count|Deleted and not counted/.test(await text()), "the remove reasons are missing");
    page.once("dialog", d=>d.accept()); await page.click('[data-shm="remove"]'); await page.waitForTimeout(400);
    must(/"p_why":"other"/.test(SENT.admin_show_remove || ""), "removing a show isn't sent: " + SENT.admin_show_remove);
    await page.evaluate(()=>{ s.view = null; s.tab = "admin"; s.adm.sub = "merge"; s.note = null; render(false); });
    await page.waitForTimeout(400); await page.evaluate(()=>{ s.note = null; render(true); });
    await page.click('[data-mg-kind="show"]'); await page.waitForTimeout(300);
    must(/Keep this show/.test(await text()) && !!(await page.$("#shm-keep")), "the merge tool has no Shows search");
    const two = await page.evaluate(()=>{ const ks = BAR_KEYS.filter(k=>bars[k] && !bars[k].test).slice(0, 2); s.note = null; s.tab = "map"; openBar(ks[0]); return ks; });
    await page.waitForTimeout(300);
    must(/Admin: merge with another place/.test(await text()), "bar pages need the admin merge box at the bottom");
    await page.click("[data-pgm-sum]"); await page.waitForTimeout(100);
    await page.evaluate(k=>{ const el = document.getElementById("pgm-other"); el.value = mgLabel("venue", k); el.dispatchEvent(new Event("change", {bubbles:true})); }, two[1]);
    await page.waitForTimeout(200); await page.click('[data-mg="check"]'); await page.waitForTimeout(400);
    must(new RegExp('"p_keep":"' + two[0] + '"').test(SENT.admin_merge_preview || "") && new RegExp('"p_drop":"' + two[1] + '"').test(SENT.admin_merge_preview || ""), "the bar page merge should keep this bar: " + SENT.admin_merge_preview);
    must(/Yes, merge them/.test(await text()), "the merge preview isn't shown on the bar page");
  });

  await check("About you: a private form everyone answers once, and owners see only group totals", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-demo", name:"Demo Person", username:"DemoPerson", owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = null; s.demoF = null; s.view = null; s.tab = "map"; render(false); });
    must(/A few questions about you/.test(await text()) && /Prefer not to say/.test(await page.content()), "the About you box didn't appear");
    must(await page.$eval('[data-demo="save"]', b=>b.disabled), "Save should wait until every question is answered");
    await page.selectOption('#dm-age_band', '25-34'); await page.selectOption('#dm-gender', 'na'); await page.selectOption('#dm-lives', 'visitor');
    must(await page.$('#dm-from_country'), "visitors weren't asked where they're from");
    await page.selectOption('#dm-from_country', 'uk'); await page.click('[data-demo="save"]'); await page.waitForTimeout(400);
    must(await page.evaluate(()=>s.demo && s.demo.from_country==="uk") && !/A few questions about you/.test(await text()), "the answers didn't save or the box didn't close");
    const html = await page.evaluate(d=>{ s.aud["venue:meeting:7"] = {state:"ready", at:Date.now(), d}; return audienceHtml("venue", "meeting", 7) + "||" + (s.audW = "followers", audienceHtml("venue", "meeting", 7)); }, FAKE_RPC.audience_stats).catch(e=>String(e));
    must(/Who your audience is/.test(html) && /25 to 34/.test(html) && /Smaller groups/.test(html) && /United Kingdom/.test(html) && /at least 5 people have answered/.test(html), "the owner's audience section is wrong: " + html.slice(0, 200));
    await page.evaluate(()=>{ s.audW = "visitors"; setAcct(null); s.demo = undefined; render(false); });
  });

  await check("Bars and acts: level card on the public page, achievements in the owner's dashboard", async()=>{
    await page.evaluate(()=>{ s.bizp["venue:meeting"] = {d:{points:64, level:2, unlocked:{v_busy10:new Date().toISOString()}}, at:Date.now()}; s.view = "bar"; s.id = "meeting"; s.stack = []; render(false); });
    const t = await text();
    must(/Level 2: Discovered/.test(t) && /Busy Night/.test(t), "the bar's page didn't show its level and award");
    await page.evaluate(()=>{ s.bizp["act:test-act"] = {d:{points:20, level:1, unlocked:{}, progress:{a_show10:[4,10]}, by:{going:[4,4]}, week:4}, at:Date.now()}; });
    const html = await page.evaluate(()=>bizAchCard("act", "test-act"));
    must(/Level 1: New Find/.test(html) && /Full Room/.test(html) && /4 of 10/.test(html) && /35 more to reach Level 2/.test(html), "the owner's achievement card didn't show progress");
    await page.evaluate(()=>{ s.bizp["act:test-act"].d = Object.assign(s.bizp["act:test-act"].d, {can_buy:true, balance:320, owned:["slot:2"], unlocked:{a_show10:new Date().toISOString()}, featured:["a_show10"], banner:null}); });
    const shop = await page.evaluate(()=>bizShopCard("act", "test-act")), shw = await page.evaluate(()=>bizShopCard("act", "test-act", "show"));
    must(/Shop \(320 points to spend/.test(shop) && /Third featured award/.test(shop) && /Buy for 150 points/.test(shop) && /Unlock Headliner first/.test(shop) && !/Featured award 2/.test(shop), "the business shop didn't show slots and banners (or still holds the featured choices)");
    must(/What’s shown on your page/.test(shw) && /Featured award 2/.test(shw) && /Save what’s shown/.test(shw), "the 'What’s shown on your page' card is missing its choices");
    const shwNo = await page.evaluate(()=>{ const d = s.bizp["act:test-act"].d, was = d.can_buy; d.can_buy = false; const h = bizShopCard("act", "test-act", "show"); d.can_buy = was; return h; });
    must(/verified owner of this act chooses/.test(shwNo), "someone who isn't the owner isn't told who chooses what's shown");
    const vshop = await page.evaluate(()=>{ s.bizp["venue:meeting"] = {d:{points:200, level:3, can_buy:true, balance:900, owned:["dslot:6","dslot:7"], unlocked:{}}, at:Date.now()}; return bizShopCard("venue", "meeting"); });
    must(/up to <b>7 deals<\/b>/.test(vshop) && /Deal slot 8/.test(vshop) && /Buy for 200 points/.test(vshop) && /The one after costs 250 points/.test(vshop) && /Highlight a show/.test(vshop), "deal slots (rising price) or highlight info are missing from the bar's business shop");
    const thx = await page.evaluate(()=>{ s.manage = "bar:meeting"; s.thanks.meeting = {regulars:4, slots:7}; s.fold["dash:thanks:meeting"] = true; const h = thanksCard("meeting"); s.thanks.meeting = {regulars:4, next:new Date(Date.now()+3*864e5).toISOString()}; const h2 = thanksCard("meeting"); s.manage = null; return h + "||" + h2; });
    must(/Thank your Regulars/.test(thx) && /4 Regulars/.test(thx) && /Cost: <b>40 points/.test(thx) && /You can do it again on/.test(thx), "the thank-your-Regulars tool is wrong: " + thx.slice(0, 200));
    const cl = await page.evaluate(()=>{ const k = "meeting", d1 = addDays(TODAY, 1), w = HRS[k];
      CLOSED[k] = [{id:"c1", kind:"venue", from:TODAY, to:addDays(TODAY, 2), note:"Staff holiday"}, {id:"c2", kind:"venue", from:addDays(TODAY, 10), to:addDays(TODAY, 10), note:""}];
      const shut = [0,1,2,3,4,5,6].every(i=>{ const iso = addDays(TODAY, i % 3); return openState(k, iso, 22*60)==="closed"; });
      const notice = closureNotice(k);
      s.manage = "bar:meeting"; s.fold["dash:closed:venue:meeting"] = true; const tool = closuresCard("venue", "meeting"); s.manage = null;
      delete CLOSED[k]; const back = !w || [0,1,2,3,4,5,6].some(i=>openState(k, addDays(TODAY, i), 22*60)==="open");
      return JSON.stringify({shut, back, notice:/Closed now, back open on/.test(notice) && /Staff holiday/.test(notice) && /Closed on/.test(notice), tool:/Closed days \(2\)/.test(tool) && /One day/.test(tool) && /until a return date/.test(tool) && /Remove/.test(tool)}); });
    must(cl===JSON.stringify({shut:true, back:true, notice:true, tool:true}), "closed days don't close the bar, or the notice or owner tool is wrong: " + cl);
    const hl = await page.evaluate(()=>{ const e = events.find(x=>x.date>=TODAY); if(!e) return "none"; const a = hlRow(e); HL.add(e.id); const c = tonightCard(e); HL.delete(e.id); return /Highlight it \(100 points\)/.test(a) && /evhl/.test(c) && /✨ Highlighted/.test(c) ? "ok" : "bad"; });
    must(hl==="ok" || hl==="none", "highlighting a show didn't show the button, or the outline and label in the Events list");
    const s_ = await page.evaluate(()=>{ s.bflair["venue:meeting"] = {p:200, f:["v_busy10"], b:"flames", r:{v_busy10:[365, addDays(TODAY, -1)]}}; return bizListFlair("venue", "meeting"); });
    const actBan = await page.evaluate(()=>bizBanner("rammed", {a_busy50:[50, addDays(TODAY, -1)]}, false, "act"));
    must(/Rammed/.test(actBan) && /Hit 50 times · last time yesterday/.test(actBan), "an act's Rammed banner doesn't show how often it was hit");
    must(/bban-flames/.test(s_) && /Level 4: Favoured/.test(s_) && /Busy Night/.test(s_) && /365× · last time yesterday/.test(s_) && /×365/.test(s_), "list cards don't show level, banner, featured award and how often it was hit");
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Display name: everyone must choose one, and the leaderboard shows display names only", async()=>{
    await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke Test", owner:{}, aown:{}, town:{}}); s.acct.needUsername = true; render(true); });
    await page.waitForTimeout(300);
    must(/Choose your display name/.test(await text()) && !!(await page.$("#un-in")), "signing in without a display name didn't ask for one");
    await page.fill("#un-in", "SmokeTester"); await page.click('[data-un="save"]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>s.acct.username==="SmokeTester" && !document.querySelector("#un-h")), "saving the display name didn't work");
    await page.evaluate(()=>{ document.querySelectorAll(".modal").forEach(m=>{ const b = m.querySelector("button"); if(b) b.click(); }); s.view = null; render(false); openLeaders(); });
    await page.waitForTimeout(1500);
    const t = await text();
    must(/Leaderboard/.test(t) && /Only display names are shown/.test(t) && /This month/.test(t), "the leaderboard didn't open");
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Get home opens with taxis, Bolt and 112", async()=>{
    await page.click('[data-gh="open"]'); await page.waitForTimeout(300);
    const t = await text();
    must(/Call 112/.test(t), "no Call 112"); must(/Bolt/.test(t), "no Bolt button");
    await page.keyboard.press("Escape"); await page.evaluate(()=>{ s.gh = null; render(true); });
  });

  await check("Report a problem from the footer: form, checks and sending", async()=>{
    await page.click('footer [data-rp="site"]'); await page.waitForTimeout(150);
    await page.click('[data-rp="send"]'); must(await page.$("[role=alert]"), "sending an empty report gave no error message");
    await page.check('[data-rpr][value="bug"]'); await page.fill("#rp-d", "Automatic check, please ignore");
    await page.click('[data-rp="send"]'); await page.waitForTimeout(250);
    must(/Thanks/.test(await text()), "no thank-you message after sending");
    await page.click('[data-rp="close"]');
  });

  await check("Report a problem from the header: richer details for the admins, shown to the person first", async()=>{
    await page.evaluate(()=>{ s.view = null; s.tab = "bars"; render(false); });
    await openMenu(); must(await page.$('.rpbtn[data-rp="site"]'), "no Report a problem button in the menu");
    await page.click('.rpbtn[data-rp="site"]'); await page.waitForSelector(".rp-what");
    must(await page.$('[data-rpr][value="check_in"]') && await page.$('[data-rpr][value="account"]'), "the new reasons are missing");
    await page.click(".rp-what summary"); const t = await text();
    must(/Recent screens/.test(t) && /Location permission/.test(t) && /Bars list/.test(t), "the details we send aren't shown");
    await page.check('[data-rpr][value="check_in"]'); await page.fill("#rp-d", "Automatic check, please ignore");
    await page.click('[data-rp="send"]'); await page.waitForFunction(()=>/Thanks/.test(document.body.innerText));
    const body = JSON.parse(SENT.submit_report || "{}");
    must(body.p_reason==="check_in" && body.p_context && body.p_context.page==="Bars list" && Array.isArray(body.p_context.recent_screens) && !("lat" in body.p_context), "the report didn't carry the right details");
    await page.click('[data-rp="close"]');
  });

  await check("Suggested bars: Review page marks missing details red or yellow, fills OpenStreetMap hours, and approves only when ready", async()=>{
    FAKE_RPC.admin_review_save = null; FAKE_RPC.admin_approve_submission = "pin-test1"; FAKE_RPC.admin_review_later = null;
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "pending";
      s.adm.state = "ready"; s.adm.list = [{id:"sub-1", name:"Test Taverna", category:"amenity=restaurant", address:"", district:"Paphos", lat:null, lng:null, website:null, hours_text:"Mo-Fr 10:00-23:00; Sa,Su 12:00-02:00", osm_ref:"N1", created_at:new Date().toISOString(), submitted_by_name:"Tester", phone:null, links:[], tags:[], hours:null, hours_lines:null, bio:null, pic_url:null, later_until:null},
        {id:"sub-2", name:"Later Bar", category:"pin=bar", district:"Paphos", lat:34.8, lng:32.4, created_at:new Date().toISOString(), submitted_by_name:"Tester", links:[], tags:[], later_until:new Date(Date.now()+86400000*3).toISOString()}]; render(false); });
    await page.waitForTimeout(200);
    must(/🔴 2 needed/.test(await text()) && await page.$('[data-rev="open"][data-id="sub-1"]'), "the list card doesn't show what's needed or a Review button");
    must(await page.$('details[data-fold="adm:later:venue"]'), "left-for-later suggestions aren't kept apart");
    await page.click('[data-rev="open"][data-id="sub-1"]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.view==="review"), "Review didn't open the review page");
    must(await page.evaluate(()=>s.rev.f.hon==="1" && s.rev.f.hrs[1].o===600 && s.rev.f.hrs[1].c===1380 && s.rev.f.hrs[6].c===1560), "OpenStreetMap hours weren't filled in");
    must((await page.$$(".rv-need")).length===2 && (await page.$$(".rv-help")).length>=3, "red or yellow marks are wrong");
    must(await page.$('[data-rv="approve"][disabled]'), "Approve should wait until the red fields are filled");
    await page.fill("#rv-coords", "https://www.google.com/maps/@34.80436,32.40109,17z"); await page.dispatchEvent("#rv-coords", "change");
    await page.fill("#rv-phone", "+357 26 000000"); await page.dispatchEvent("#rv-phone", "change"); await page.waitForTimeout(150);
    must(!(await page.$(".rv-need")) && !(await page.$('[data-rv="approve"][disabled]')), "filling location and phone didn't clear the red marks");
    await page.click('[data-rv="approve"]');
    // approving saves, approves and then looks up the new bar, so wait for it to finish (slower on GitHub)
    await page.waitForFunction(()=>s.view!=="review", null, { timeout: 15000 }).catch(()=>{}); await page.waitForTimeout(200);
    const saved = JSON.parse(SENT.admin_review_save || "{}");
    must(saved.p_kind==="venue" && saved.p_data.lat===34.80436 && saved.p_data.hours.length===7 && saved.p_data.phone, "changes weren't saved before approving: " + SENT.admin_review_save);
    must(await page.evaluate(()=>s.view!=="review" && !s.adm.list.some(x=>x.id==="sub-1")), "approving didn't return to the list");
    await page.evaluate(()=>{ s.adm.list = []; s.tab = "map"; s.adm.sub = "overview"; setAcct(null); render(false); });
  });

  await check("Report this bar: clear button on the profile, bar reasons, and asks when it happened", async()=>{
    await signIn();
    await page.evaluate(()=>{ s.view = "bar"; s.id = "meeting"; s.stack = []; render(false); });
    must(await page.$('.rp-pbtn[data-kind="venue"]'), "no Report this bar button on the bar page");
    await page.click('.rp-pbtn[data-kind="venue"]'); await page.waitForSelector("#rp-h");
    for(const v of ["not_open","deal_not_honoured","show_didnt_happen","profanity"]) must(await page.$(`[data-rpr][value="${v}"]`), "missing reason " + v);
    await page.check('[data-rpr][value="not_open"]'); await page.waitForTimeout(100);
    must(/When was this/.test(await page.textContent('label[for="rp-d"]')), "doesn't ask when it happened");
    await page.fill("#rp-d", "Automatic check, please ignore");
    await page.click('[data-rp="send"]'); await page.waitForFunction(()=>/Thanks/.test(document.body.innerText));
    const body = JSON.parse(SENT.submit_report || "{}");
    must(body.p_kind==="venue" && body.p_target==="meeting" && body.p_reason==="not_open", "the report wasn't sent right: " + SENT.submit_report);
    await page.click('[data-rp="close"]');
  });

  await check("Plans: a member's visible plans show on their page, and joined plans sit in My plans marked Joined", async()=>{
    await signIn();
    const out = await page.evaluate(()=>{
      const d = {name:"Pal", earned:10, unlocked:{}, bars:0, badges:[]};
      s.id = "Pal"; s.member = {name:"Pal", data:d, plans:[{id:"pl-1", name:"Friday crawl", date:addDays(nightOf(), 2), visibility:"friends", stops:3, first:"Test bar", going:2, in:false}]};
      const page = memberView("Pal");
      s.joined = [{id:"pl-2", name:"Pal's night", plan_date:addDays(nightOf(), 1), stops:[], taxi_id:null, owner:"Pal", visibility:"friends"}];
      const mine = plansCard(); s.member = null; s.joined = [];
      return {page:/Plans coming up/.test(page) && /Friday crawl/.test(page) && /data-spopen="pl-1"/.test(page), mine:/Pal’s night|Pal's night/.test(mine) && /🤝 Joined/.test(mine) && /planned by Pal/.test(mine)};
    });
    must(out.page, "the member's plan should show on their page");
    must(out.mine, "a joined plan should be in My plans, marked Joined");
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("Plans: one plan a night (pick which to keep) and the group bonus is explained", async()=>{
    await signIn();
    const out = await page.evaluate(()=>{
      s.clash = {from:"join", date:addDays(nightOf(), 2), list:[{id:"pl-x", name:"Saturday crawl", own:false, owner:"Pal"}]};
      const h = clashHtml(s.clash); s.clash = null;
      return {clash:/already have a plan that night/.test(h) && /Leave “Saturday crawl” and join this plan/.test(h) && /data-clash="keep"/.test(h),
        bonus:/Group bonus/.test(whoGoingCard("Me", ["Pal"], true)), ways:PT_WAYS.some(w=>/Group bonus/.test(w[0]))};
    });
    must(out.clash, "the clash chooser should offer to leave the other plan or keep it");
    must(out.bonus && out.ways, "the group bonus should be explained on the plan and in How to earn points");
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("Map: Check in button finds where you are and asks to confirm; guests are asked to sign in free; Use my location follows you", async()=>{
    await page.evaluate(()=>{ setAcct(null); s.mci = null; s.view = null; s.tab = "map"; render(false); });
    await tap('[data-mci="start"]'); await page.waitForTimeout(100);
    let t = await page.evaluate(()=>(document.querySelector(".modal [data-mci]") || {closest:()=>({innerText:""})}).closest(".modal").innerText);
    must(/Check in for free/.test(t) && /Sign in free/.test(t), "a guest should be asked to sign in free: " + t);
    await tap('[data-mci="close"]');
    await signIn();
    const k = await page.evaluate(()=>{ const ks = Object.keys(bars).filter(k=>BPOS[k] && !bars[k].removed); const k = ks[0], [lng, lat] = BPOS[k];
      window._gf = getFix; getFix = ok => ok({coords:{latitude:lat + 0.0001, longitude:lng, accuracy:15}}); s.visits = []; s.view = null; s.tab = "map"; render(false); return k; });
    await page.waitForTimeout(400);
    await tap('[data-mci="start"]'); await page.waitForTimeout(100);
    t = await page.evaluate(()=>(document.querySelector(".modal [data-mci]") || {closest:()=>({innerText:""})}).closest(".modal").innerText);
    const nm = await page.evaluate(k=>plain(bars[k].name), k);
    must(t.includes("Check in at " + nm) && /Confirm/.test(t), "the popup should ask to check in at the nearest place: " + t);
    await tap('[data-mci="go"]'); await page.waitForTimeout(400);
    const after = await page.evaluate(()=>({view:s.view, id:s.id, modal:!!document.querySelector(".modal [data-mci]")}));
    must(SENT.start_visit && after.view==="bar" && after.id===k && !after.modal, "Confirm should check in and open the bar: " + JSON.stringify(after));
    await page.evaluate(()=>{ getFix = ok => ok({coords:{latitude:34.95, longitude:32.6, accuracy:15}}); s.visits = []; s.note = null; s.view = null; s.tab = "map"; render(false); });
    await tap('[data-mci="start"]'); await page.waitForTimeout(100);
    t = await page.evaluate(()=>(document.querySelector(".modal [data-mci]") || {closest:()=>({innerText:""})}).closest(".modal").innerText);
    must(/No place close enough/.test(t), "far from everywhere should say so: " + t);
    await tap('[data-mci="close"]');
    const f = await page.evaluate(()=>{ s.follow = true; render(true); const on = !!document.querySelector('[data-locate="stop"]'); followStop(); render(true); return on && !!document.querySelector("[data-locate]:not([data-locate=stop])") || [on, s.tab, s.view, document.querySelectorAll("[data-locate]").length].join(); });
    if(f!==true) console.log("follow:", f);
    must(f===true, "Use my location should switch to 'Following you · Stop' and back");
    await page.evaluate(()=>{ getFix = window._gf; s.visits = []; setAcct(null); s.view = null; s.tab = "map"; render(false); });
    delete SENT.start_visit;
  });

  await check("Track my night: guest and website popups, start and stop, a night's page with auto check-ins, deleting with a warning", async()=>{
    const modal = ()=>page.evaluate(()=>{ const m = document.querySelector(".modal [data-night]"); return m ? m.closest(".modal").innerText : ""; });
    await page.evaluate(()=>{ setAcct(null); s.nm = null; s.view = null; s.tab = "map"; render(false); });
    must(!(await page.$('.mapwrap [data-night="open"]')), "guests shouldn't see Track my night on the map (simpler map for first visits)");
    await page.evaluate(()=>{ s.nm = {step:"guest"}; render(true); }); await page.waitForTimeout(100);
    let t = await modal(); must(/Sign in free/.test(t) && /free/.test(t), "a guest should be asked to sign in free: " + t);
    await tap('[data-night="close"]');
    await signIn();
    must(!!(await page.$('.mapwrap [data-night="open"]')), "members should see Track my night on the map");
    await tap('[data-night="open"]'); await page.waitForTimeout(100);
    t = await modal(); must(/Get the app/.test(t), "on the website it should point to the app: " + t);
    await page.evaluate(()=>{ s.nm = {step:"consent"}; render(true); });
    t = await modal(); must(/Who sees it/.test(t) && /Cyprus Nights team/.test(t) && /delete/.test(t) && /can’t be undone/.test(t), "the first-use screen should explain who sees it and deleting: " + t);
    await tap('[data-night="agree"]'); await page.waitForTimeout(300);
    t = await modal(); must(/Stop tracking at/.test(t) && /Start tracking/.test(t), "agreeing should ask for the stop time: " + t);
    // Whatever the time of day, the time filled in first must be one that can be chosen (10 minutes to 18 hours ahead)
    const wrong = await page.evaluate(()=>{ const out = []; for(let q = 0; q < 288; q++){ const now = new Date(2026, 11, 23, 0, q * 5).getTime(), t = nightFirst(now), at = nightAt(t, now); if(!at || at < now + 10*60e3 || at > now + 18*3600e3) out.push(hm(now) + " suggests " + t); } return out; });
    must(!wrong.length, "the suggested stop time can't be chosen: " + wrong.slice(0, 5).join(", "));
    must(await page.evaluate(()=>!!nightAt(document.getElementById("nm-time").value)), "the stop time filled in should be one that can be chosen");
    if(await page.$("[data-nm-pick]")) await tap("[data-nm-pick]"); // the first choice there is now; which ones are offered depends on the time of day
    await tap('[data-night="start"]'); await page.waitForTimeout(500);
    must(/p_stop_at/.test(SENT.night_start || ""), "Start should send the stop time");
    t = await modal(); must(/Tracking your night/.test(t) && /Stop now/.test(t) && /Change the stop time/.test(t) && /private link/.test(t), "tracking should show change, stop and sharing: " + t);
    must(/Tracking until/.test(await text()), "the map button should say tracking until the stop time");
    await tap('[data-night="linkon"]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>/night\.html#tok-test/.test(document.querySelector('.modal input[readonly]').value)), "the private link should be shown");
    await tap('[data-night="stop"]'); await page.waitForTimeout(500);
    t = await modal(); must(/Your night is saved/.test(t) && !(await page.evaluate(()=>!!s.night)), "Stop should end tracking: " + t);
    await tap('[data-night="night"]'); await page.waitForTimeout(600);
    t = await text();
    must(/Your night/.test(t) && /Verified visit/.test(t) && /Auto checked in/.test(t) && /not verified, so no points/.test(t) && /Review this visit/.test(t), "the night page should list the stops with auto check-ins marked: " + t.slice(0, 600));
    must(!!(await page.$('svg[aria-label^="Your route"]')), "the night page should draw the route");
    await tap('[data-ndel="one"]'); await page.waitForTimeout(100);
    must(/This can’t be undone/.test(await text()) && /gone for good/.test(await text()), "deleting should warn it can't be undone");
    await tap('[data-ndel="yes"]'); await page.waitForTimeout(600);
    must(SENT.night_delete && await page.evaluate(()=>s.view==="nights"), "confirming should delete and go to the list");
    await tap('[data-ndel="all"]'); await page.waitForTimeout(100);
    must(/Delete all your tracked nights/.test(await text()), "Delete all should ask first");
    await tap('[data-ndel="no"]');
    await page.evaluate(()=>{ s.night = null; nightSave(); s.nm = null; s.note = null; s.stack = []; setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("New layout: bottom bar, Settings and privacy page, How points work, Admin waiting list", async()=>{
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.tab = "map"; render(false); });
    must(!!(await page.$('.botnav [data-go="tonight"]')) && !!(await page.$('.botnav [data-acct="open"]')), "guests should see the bottom bar with Sign in");
    await tap('.botnav [data-go="deals"]'); await page.waitForTimeout(150);
    must(await page.evaluate(()=>s.tab==="deals" && !!document.querySelector('.botnav [data-go="deals"][aria-current="page"]')), "the bottom bar should open Deals and mark it");
    await signIn();
    await tap('.botnav [data-acct="acct"]'); await page.waitForTimeout(200);
    must(!!(await page.$('[data-acct="settings"]')) && !(await page.$('details[data-fold="acct:delacc"]')), "the account page should link to Settings and no longer hold the danger zone");
    await tap('[data-acct="settings"]'); await page.waitForTimeout(200);
    let t = await text(); must(/Settings and privacy/.test(t) && !!(await page.$('details[data-fold="acct:delacc"]')) && !!(await page.$('details[data-fold="acct:fresh"]')), "Settings and privacy should hold delete and start again");
    await tap('[data-back]'); await page.waitForTimeout(150);
    await tap('[data-ptshelp]'); await page.waitForTimeout(150);
    t = await text(); must(/How points work/.test(t) && /verified visit/.test(t) && /Bars earn/.test(t), "the points help page is missing");
    // The numbers here must say what the database really pays (_stay_pts, _regular_on, _sport_tick)
    must(/every full 30 minutes after the first 30/.test(t) && !/every full 15 minutes/.test(t), "a long stay earns 1 point per full 30 minutes after the first 30");
    must(/each within 30 days of the last/.test(t) && !/in a calendar month/.test(t), "the Regulars rule on this page is the old one");
    must(/Watching a match at a bar/.test(t) && /Someone watches a match you’re showing/.test(t), "points for watching matches are missing");
    await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Admin", admin:true, owner:{}, aown:{}, town:{}}); s.acct.admin = true; s.tab = "admin"; s.view = null; s.adm.sub = "overview"; s.adm.wc = {claims:2}; render(false); });
    await page.waitForTimeout(400);
    t = await text(); must(/Waiting for you/.test(t) && /ownership claims to approve/.test(t), "Admin overview should list what's waiting: " + t.slice(0, 600));
    await page.evaluate(()=>{ setAcct(null); s.tab = "map"; s.adm.sub = null; s.adm.wc = null; render(false); });
  });

  await check("A place's picture opens full size; without a picture there's nothing to tap", async()=>{
    await calm();
    const [pic, none] = await page.evaluate(()=>[BAR_KEYS.find(k=>bars[k].pic), BAR_KEYS.find(k=>!bars[k].pic && !bars[k].noPin)]);
    await page.evaluate(k=>{ s.tab = "bars"; s.view = "bar"; s.id = k; render(false); }, pic);
    await tap("[data-pic]");
    must(await page.evaluate(()=>{ const i = document.querySelector(".modal img"); return !!i && i.getAttribute("src")===PICS[bars[s.id].name] && !!i.alt; }), "tapping the picture should show it bigger");
    must(!/isn’t implemented|aren’t available yet/.test(await text()), "the old “photos aren't available yet” message is back");
    await tap('.modal [data-note=""]');
    await page.evaluate(k=>{ s.view = "bar"; s.id = k; render(false); }, none);
    must(!(await page.$("[data-pic]")) && !!(await page.$(".thumb")), "a place without a picture should only show its initials");
    await page.evaluate(()=>{ s.view = null; s.tab = "map"; render(false); });
  });

  await check("Delete my account: warns, waits, needs DELETE typed, then deletes and signs out", async()=>{
    await signIn();
    await page.evaluate(()=>{ s.delacc = null; s.view = "settings"; s.fold["acct:delacc"] = true; render(false); });
    must(!!(await page.$('[data-delacc="ask"]')), "the account page should have Delete my account");
    await tap('[data-delacc="ask"]'); await page.waitForTimeout(100);
    let t = await text(); must(/can’t be undone/.test(t) && /confirm in/.test(t), "it should warn and make you wait: " + t.slice(-600));
    await page.evaluate(()=>{ s.delacc.t0 = Date.now() - 11000; render(true); });
    must(await page.$eval('[data-delacc="go"]', b=>b.disabled), "the delete button should wait for DELETE to be typed");
    await page.fill("#delacc-in", "delete");
    must(!(await page.$eval('[data-delacc="go"]', b=>b.disabled)), "typing DELETE should allow it");
    // pictures that storage leaves behind stop the deletion: "everything is deleted" must be true
    FAKE_RPC.my_account_files = {pics:["review/x/a.jpg"], videos:[]};
    await page.evaluate(()=>{ window.__rm = []; Object.defineProperty(sb, "storage", {configurable:true, value:{from:b=>({remove:async f=>{ window.__rm.push(b + ":" + f.join()); return {data:[], error:null}; }})}}); });
    delete SENT.delete_my_account; await page.evaluate(()=>delAccGo());
    must(SENT.delete_my_account===undefined && /hasn’t been deleted/.test(await text()) && (await page.evaluate(()=>window.__rm.length))===2, "the account was deleted although its pictures couldn't be");
    FAKE_RPC.my_account_files = {pics:[], videos:[]};
    delete SENT.delete_my_account;
    await tap('[data-delacc="go"]'); await page.waitForTimeout(3500);
    must(/DELETE/.test(SENT.delete_my_account || "") && await page.evaluate(()=>!s.acct), "it should delete and sign out: " + SENT.delete_my_account);
    await page.evaluate(()=>{ s.note = null; s.view = null; s.tab = "map"; render(false); });
  });

  await check("Admin → App health: problems, hidden items, Check now and hiding", async()=>{
    await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Admin", admin:true, owner:{}, aown:{}, town:{}}); s.acct.admin = true; s.tab = "admin"; s.view = null; s.adm.sub = "apphealth"; s.adm.health = null; render(false); });
    await page.waitForTimeout(800);
    const t = await text();
    must(/Problem: 2 new kinds of app error/.test(t) && /Hidden for now \(1\)/.test(t) && /41 MB/.test(t) && /Check now/.test(t), "the health page should list the problem, the hidden item and the space: " + t.slice(0, 900));
    delete SENT.admin_health;
    await tap('[data-hcheck]'); await page.waitForTimeout(500);
    must(/"p_run":true/.test(SENT.admin_health || ""), "Check now should run a fresh check");
    await tap('[data-hhide="errors_new"]'); await page.waitForTimeout(400);
    must(/errors_new/.test(SENT.admin_health_hide || "") && /"p_days":7/.test(SENT.admin_health_hide || ""), "Hide for 7 days should be sent");
    await page.evaluate(()=>{ setAcct(null); s.tab = "map"; s.adm.sub = null; render(false); });
  });

  await check("Show nights: checking in by hand before the show warns and offers to wait; during the show it counts", async()=>{
    await signIn();
    const k = await page.evaluate(()=>Object.keys(bars)[0]);
    const hm = d => String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0");
    const soon = await page.evaluate(()=>{ const d = new Date(Date.now()+40*60000); return String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0"); });
    const aid = await page.evaluate(([k, tm])=>{ const a = acts[0].id; events.push({id:"ev-show-t", _k:"ev-show-t", date:nightOf(), bar:k, act:a, title:"Test show", traw:tm, time:tm, src:"", desc:"", pic:"", upd:"", updAt:""});
      s.visits = []; s.ciShow = null; s.view = "bar"; s.id = k; render(false); return a; }, [k, soon]);
    await tap('[data-ci="start"][data-mode="manual"], [data-ci="start"]'); await page.waitForTimeout(150);
    let c = await page.evaluate(()=>(document.querySelector("#cishow")||{}).innerText || "");
    must(/show here tonight/.test(c) && /won’t count for the show/.test(c) && /while the show is on/.test(c), "no warning before checking in by hand ahead of the show: " + c);
    must(!!(await page.$('#cishow [data-ci="start"][data-sure]')) && !!(await page.$('#cishow [data-ci="cishowwait"]')), "the warning needs 'anyway' and 'wait' buttons");
    await tap('[data-ci="cishowwait"]'); await page.waitForTimeout(100);
    must(!(await page.$("#cishow")) && !SENT.start_visit, "Wait should close the warning without checking in");
    const during = await page.evaluate(k=>{ const e = events.find(e=>e.id==="ev-show-t"); const d = new Date(Date.now()-30*60000);
      e.time = e.traw = String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0"); return showsNotStarted(k).length; }, k);
    must(during===0, "checking in while the show is on shouldn't warn");
    const r = await page.evaluate(([k, a])=>{ const v = {id:"v-show", bar:k, start:Date.now()-60*60000, conf:Date.now()-20*60000, exp:Date.now()+6*864e5, venueDone:false, actsDone:[], auto:false, showActs:[], actsOn:[a]};
      s.ciShow = null; s.visits = [v]; return {can:visitActs(v).length, on:visitActsOn(v).length}; }, [k, aid]);
    must(r.can===0 && r.on===1, "a stay the server says doesn't cover the show shouldn't be able to review the act: " + JSON.stringify(r));
    await page.evaluate(()=>{ events.splice(events.findIndex(e=>e.id==="ev-show-t"), 1); s.visits = []; s.ciShow = null; setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("Check-in card: Are you here?, then Confirm you stayed with a Confirm button", async()=>{
    await signIn();
    const k = await page.evaluate(()=>Object.keys(bars)[0]);
    await page.evaluate(k=>{ s.visits = []; s.view = "bar"; s.id = k; render(false); }, k);
    const card = ()=>page.evaluate(()=>(document.querySelector("#cicard")||{}).innerText || "");
    let t = await card(); must(/Are you here\?/i.test(t) && !/Been here/i.test(t), "the card should ask Are you here?");
    await page.evaluate(k=>{ s.visits = [{id:"v1", bar:k, start:Date.now()-5*60000, conf:0}]; render(true); }, k);
    t = await card(); must(/Confirm you stayed/i.test(t) && /Confirm in \d\d:\d\d/i.test(t) && !/Still here/i.test(t), "waiting state should say Confirm in mm:ss");
    await page.evaluate(k=>{ s.visits = [{id:"v1", bar:k, start:Date.now()-40*60000, conf:0}]; render(true); }, k);
    must(await page.$('[data-ci="confirm"]') && (await page.textContent('[data-ci="confirm"]')).trim()==="Confirm", "the confirm button should say Confirm");
    // Check out before confirming: asks, calls check_out, and the card goes back to "Are you here?" (migration 189)
    must(await page.$('[data-ci="checkout"]'), "an open check-in should have a Check out button");
    page.once("dialog", d=>d.accept()); await page.click('[data-ci="checkout"]'); await page.waitForTimeout(300);
    must(SENT.check_out && /v1/.test(SENT.check_out) && await page.evaluate(()=>!s.visits.length && /Checked out/.test(NOTES.checkedOut[0])), "Check out should end the check-in");
    await page.evaluate(()=>{ s.note = null; render(true); });
    t = await card(); must(/Are you here\?/i.test(t), "after checking out the card should offer Check in again");
    await page.evaluate(()=>{ s.visits = []; setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("Notifications prompt: shown to signed-in people with notifications off, with Not now and Don't show again", async()=>{
    await signIn(); await page.evaluate(()=>{ s.pushOn = false; s.pushAsk = "show"; s.view = null; s.tab = "map"; localStorage.removeItem(pushAskKey()); render(false); });
    must(await page.$(".pushask") && /Turn on notifications\?/i.test(await text()), "the notifications prompt didn't show");
    await page.click('[data-pask="later"]'); must(!(await page.$(".pushask")), "Not now didn't hide the prompt");
    await page.evaluate(()=>{ s.pushAsk = "show"; render(true); }); await page.click('[data-pask="never"]');
    must(await page.evaluate(()=>!!localStorage.getItem(pushAskKey())), "Don't show again wasn't remembered");
    await page.evaluate(()=>{ s.pushAsk = "show"; render(true); }); must(!(await page.$(".pushask")), "the prompt came back after Don't show again");
    await page.evaluate(()=>{ localStorage.removeItem(pushAskKey()); s.pushAsk = "wait"; setAcct(null); render(false); });
  });

  await check("Optional date of birth fills the age range; Birthday Night is unavailable without it; Epiphany Night exists", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-dob", name:"Dob Person", username:"DobPerson", owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"25-34", gender:"na", lives:"paphos", from_country:null, birth_date:null}; s.demoF = null; s.view = "acct"; s.fold["acct:demo"] = true; render(false); });
    must(await page.$("#da-birth_date"), "no optional date of birth field");
    await page.fill("#da-birth_date", "1990-05-20"); await page.dispatchEvent("#da-birth_date", "change"); await page.waitForTimeout(100);
    must(await page.evaluate(()=>s.demoF.age_band===demoBand("1990-05-20") && !document.querySelector("#da-age_band")), "the age range didn't follow the date of birth");
    const html = await page.evaluate(()=>{ s.demo.birth_date = null; s.pp = s.pp || {unlocked:{}, progress:{}}; return achTile(ACH.birthday) + "||" + (s.demo.birth_date = "1990-05-20", achTile(ACH.birthday)) + "||" + achTile(ACH.epiphany); });
    const [a, b, c] = html.split("||");
    must(/Unavailable/.test(a) && /date of birth/.test(a) && !/Unavailable/.test(b) && /Epiphany Night/.test(c), "Birthday Night or Epiphany Night tiles are wrong");
    await page.evaluate(()=>{ s.demo = undefined; s.demoF = null; setAcct(null); s.view = null; s.tab = "map"; render(false); });
  });

  await check("Signing out while the passport is still loading: what arrives late is dropped", async()=>{
    const r = await page.evaluate(async()=>{ setAcct({id:"u-late", name:"T", username:"Tester", owner:{}, aown:{}, town:{}}); s.pp = null; s.myCols = null; s.sq = null;
      const wait = [loadPassport(), loadMyCols()]; setAcct(null); s.view = null; s.tab = "map"; render(false); await Promise.all(wait); return [s.pp, s.myCols, s.sq]; });
    must(r.every(x=>!x), "a passport that arrived after signing out was kept: " + JSON.stringify(r).slice(0, 200));
  });

  await check("Connected accounts: see which sign-ins are linked, connect another, and never remove the last one", async()=>{
    const r = await page.evaluate(async()=>{ const wait=ms=>new Promise(x=>setTimeout(x,ms));
      let ids=[{provider:"google", identity_data:{email:"me@example.com"}}];
      const g0 = sb.auth.getUserIdentities, u0 = sb.auth.unlinkIdentity, l0 = sb.auth.linkIdentity, p0 = PROVIDERS;
      sb.auth.getUserIdentities = async()=>({data:{identities:ids}}); sb.auth.unlinkIdentity = async(i)=>{ ids = ids.filter(x=>x!==i); return {error:null}; };
      sb.auth.linkIdentity = async()=>({data:{url:null}, error:{message:"Manual linking is disabled"}});
      PROVIDERS = {google:true, facebook:true, twitter:false};
      setAcct({id:"u-ids", name:"T", username:"Tester", owner:{}, aown:{}, town:{}}); s.acct.needUsername=false; s.demo={age_band:"na",gender:"na",lives:"na"}; s.pushAsk="off"; s.note=null; s.un=null; s.achNew=null;
      s.view="settings"; render(false); await wait(200);
      const box = ()=>{ const h=[...document.querySelectorAll('summary,h3')].find(x=>/Connected accounts/.test(x.textContent)); const d=h&&(h.closest('details')||h.closest('.card')); if(d && d.tagName==="DETAILS") d.open=true; return d ? d.textContent : ""; };
      const out = {one:box()};
      document.querySelector('[data-ids="link"][data-p="facebook"]').click(); await wait(150); out.off = s.note; s.note=null;
      ids.push({provider:"facebook", identity_data:{}}); s.ids=null; render(true); await wait(150);
      document.querySelector('[data-ids="ask"][data-p="google"]').click(); await wait(80);
      document.querySelector('[data-ids="unlink"][data-p="google"]').click(); await wait(200); out.after = box(); out.note = s.note;
      sb.auth.getUserIdentities = g0; sb.auth.unlinkIdentity = u0; sb.auth.linkIdentity = l0; PROVIDERS = p0; s.note = null; s.view = null; setAcct(null); render(false);
      return out; });
    must(/Google: ✅ connected/.test(r.one) && /can’t be removed/.test(r.one) && /Connect Facebook/.test(r.one) && /X: not connected · not available yet/.test(r.one), "the connected accounts box is wrong: " + r.one.slice(0,300));
    must(r.off==="linkOff", "connecting without manual linking switched on should explain it");
    must(r.note==="linkGone" && /Connect Google/.test(r.after) && /Facebook: ✅ connected/.test(r.after) && /can’t be removed/.test(r.after), "removing a sign-in didn't work: " + r.after.slice(0,300));
  });

  await check("Import my Facebook events: the owner's card shows the connected page, and admins see posts that may be shows", async()=>{
    const r = await page.evaluate(async()=>{ const wait=ms=>new Promise(x=>setTimeout(x,ms));
      FB_TOOLS = true; // hidden for now, but still built and tested
      const k = BAR_KEYS.find(x=>fbPageOf("venue", x) && !bars[x].test);
      setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername=false; s.demo={age_band:"na",gender:"na",lives:"na"}; s.pushAsk="off"; s.note=null; s.un=null; s.achNew=null; s.fbi = {};
      s.view="bar"; s.id=k; s.manage = "bar:" + k; s.dp = "profile"; s.dst = ""; render(false); await wait(400); // the card lives in the dashboard's Profile area
      const h = [...document.querySelectorAll('summary,h3')].find(x=>/Facebook events/.test(x.textContent)); const d = h && h.closest('details'); if(d) d.open = true;
      const out = {card: d ? d.textContent : (h ? h.closest('.card').textContent : "")};
      s.fbi[k] = {connected:false}; render(true); await wait(50);
      out.off = (document.querySelector('[data-fbi="connect"]') || {}).textContent || (/Facebook sign-in isn’t switched on/.test(document.body.textContent) ? "OFFNOTE" : "");
      s.manage = null; s.dp = ""; s.view = null; s.tab = "admin"; render(false); await wait(200);
      const tb = document.querySelector('[data-adm-tab="sched"]'); if(tb) tb.click(); await wait(800);
      out.admin = document.body.textContent;
      FB_TOOLS = false; out.adminHidden = !/Facebook posts that may be shows/.test(adminSchedHtml()); out.adminShown = (FB_TOOLS = true, /Facebook posts that may be shows/.test(adminSchedHtml())); FB_TOOLS = false;
      s.tab = "map"; setAcct(null); render(false);
      return out; });
    must(/Reading The Meeting Bar Paphos every Monday/.test(r.card) && /5 shows have come from it/.test(r.card) && /Check now/.test(r.card) && /Stop importing/.test(r.card), "the Facebook events card is wrong: " + r.card.slice(0,300));
    must(/Import my Facebook events/.test(r.off) || r.off==="OFFNOTE", "the not-connected card should offer to connect (or explain Facebook is off)");
    must(/Facebook posts that may be shows/.test(r.admin) && /Live tonight: The Crazy Cowboy/.test(r.admin), "admins should see Facebook posts that may be shows");
    must(r.adminHidden && r.adminShown, "Facebook posts should be hidden while the Facebook tools are switched off (and shown when on)");
  });

  await check("Verify with Facebook: shown on claimable profiles with a Facebook page, and explains each result", async()=>{
    const r = await page.evaluate(async()=>{ const wait=ms=>new Promise(x=>setTimeout(x,ms));
      const p0 = PROVIDERS, inv = FBV_CALL, lc = loadClaims; PROVIDERS = {google:true, facebook:true, twitter:false}; FB_TOOLS = true;
      const k = BAR_KEYS.find(x=>fbPageOf("venue", x) && !bars[x].claimedBy && !bars[x].test);
      setAcct({id:"u-fb", name:"T", username:"Tester", owner:{}, aown:{}, town:{}}); s.acct.needUsername=false; s.demo={age_band:"na",gender:"na",lives:"na"}; s.pushAsk="off"; s.note=null; s.un=null; s.achNew=null;
      s.view="bar"; s.id=k; render(false); await wait(150);
      const out = {btn: !!document.querySelector('[data-fbv="venue"]'), text: (document.querySelector('.fbv') || {}).textContent || ""};
      loadClaims = async()=>{};
      FBV_CALL = async(b)=>({data:{error:"no_match", pages:["My Other Page"]}, error:null});
      sessionStorage.setItem("cn-fbverify", JSON.stringify({kind:"venue", id:k})); await fbVerifyFinish("tok"); out.miss = NOTES.fbvRes.join(" | ");
      FBV_CALL = async(b)=>{ out.sent = b; return {data:{ok:true, status:"verified", page:"The Page"}, error:null}; };
      sessionStorage.setItem("cn-fbverify", JSON.stringify({kind:"venue", id:k})); await fbVerifyFinish("tok"); out.ok = NOTES.fbvRes.join(" | ");
      PROVIDERS = {google:true, facebook:false, twitter:false}; render(true); out.hiddenWhenOff = !document.querySelector('[data-fbv]');
      PROVIDERS = {google:true, facebook:true, twitter:false}; FB_TOOLS = false; render(true); out.hiddenWhenOff = out.hiddenWhenOff && !document.querySelector('[data-fbv]');
      PROVIDERS = p0; FBV_CALL = inv; loadClaims = lc; s.note = null; s.view = null; setAcct(null); render(false);
      return out; });
    must(r.btn && /Verify with Facebook/.test(r.text) && /facebook\.com/.test(r.text), "the Verify with Facebook button is missing");
    must(/My Other Page/.test(r.miss) && /Not verified yet/.test(r.miss), "a non-matching page should be explained: " + r.miss);
    must(/You’re verified/.test(r.ok) && r.sent && r.sent.token==="tok" && r.sent.kind==="venue", "a matching page should verify: " + r.ok);
    must(r.hiddenWhenOff, "the button must not show while Facebook sign-in is switched off");
  });

  await check("A saved plan opens its own page with Edit, Share and Delete", async()=>{
    await signIn();
    await page.evaluate(()=>{ const k = Object.keys(bars)[0], tk = Object.keys(taxis)[0]; s.plans = [{id:"p-test", name:"Test night out", date:addDays(nightOf(), 2), stops:[{bar:k, ev:null, time:"21:00"}], taxi:tk}]; s.fold["acct:plans"] = true; s.view = "acct"; s.stack = []; render(false); });
    await page.click('[data-planopen="p-test"]'); await page.waitForTimeout(150);
    const t = await text();
    must(await page.evaluate(()=>s.view==="myplan") && /Test night out/.test(t) && /21:00/.test(t) && /Home with/i.test(t), "the plan page did not open: " + JSON.stringify(await page.evaluate(()=>[s.view, s.id, document.body.innerText.slice(0,400)])));
    must(await page.$('[data-mp="edit"]') && await page.$('[data-mp="share"]') && await page.$('[data-mp="del"]'), "the plan page needs Edit, Share and Delete");
    const who = await page.evaluate(()=>whoGoingCard("NightHawk99", ["PaphosPete", null], true));
    must(/Who’s going \(3\)/.test(who) && /NightHawk99/.test(who) && /planner/.test(who) && /PaphosPete/.test(who) && /A Cyprus Nights member/.test(who) && /display name only/.test(who), "the plan's Who's going list is wrong");
    await page.click('[data-mp="edit"]'); must(await page.evaluate(()=>s.view==="plan" && s.plan && s.plan.id==="p-test"), "Edit didn't open the planner");
    await page.click("[data-back]"); must(await page.evaluate(()=>s.view==="myplan"), "Back from the planner didn't return to the plan page");
    await page.evaluate(()=>{ s.plans = []; s.plan = null; setAcct(null); s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Signed in: Follow and Going buttons respond", async()=>{
    await signIn();
    await page.evaluate(()=>openBar(BAR_KEYS.find(k=>!bars[k].test)));
    await page.click("[data-follow]"); await page.waitForTimeout(250);
    must(/Following|Unfollow/.test(await text()), "Follow didn't change to Following");
    await page.evaluate(()=>{ const e = (events.find(x=>!evPast(x) && x.date > TODAY) || events.find(x=>!evPast(x))); s.view = "show"; s.id = e._k; s.sd = { as: "", text: "", desc: null, err: "" }; render(false); });
    await page.click("[data-going]"); await page.waitForTimeout(250);
    must(/✓ Going/.test(await text()), "Going didn't change to ✓ Going");
  });

  await check("A link to a bar (?bar=...) opens that bar", async()=>{
    const id = await page.evaluate(()=>BAR_KEYS.find(k=>!bars[k].test));
    await fresh(base + "?bar=" + encodeURIComponent(id));
    must(await page.evaluate(id=>s.view==="bar" && s.id===id, id), "the bar link didn't open the bar page");
  });

  await check("A link to the events list (?events, ?events=Paphos) opens it on tonight, in that district", async()=>{
    const at = () => page.evaluate(()=>({tab:s.tab, view:s.view || null, dist:s.dist, today:s.day===nightOf(), search:location.search}));
    for(const [q, d] of [["?events", null], ["?events=limassol", "Limassol"], ["?events=Ayia-Napa", "Ayia Napa"], ["?events=nowhere", null]]){
      await fresh(base + q); const r = await at();
      must(r.tab==="tonight" && !r.view && r.today && (!d || r.dist===d), q + " opened " + JSON.stringify(r));
      must(r.search==="", q + " stays in the address, so a refresh would come back here from any page");
    }
  });

  await check("The test bar is labelled as a test profile", async()=>{
    const has = await page.evaluate(()=>!!bars["test-bar"]);
    if(!has) return; // removed one day: nothing to check
    await page.evaluate(()=>openBar("test-bar"));
    must(/Test profile/.test(await text()), "the test bar has no Test profile note");
  });

  await check("Owner dashboard and stats: open for the bar's verified owner, and visitors can't see them", async()=>{
    const id = await page.evaluate(()=>BAR_KEYS.find(k=>!bars[k].test));
    await page.evaluate(id=>{ setAcct({ id: "00000000-0000-0000-0000-0000000000aa", name: "Test owner", owner: {[id]: "verified"}, aown: {}, town: {} }); s.view = null; render(false); }, id);
    await page.click('[data-biz="go"]'); await page.waitForTimeout(300);
    must(await page.evaluate(id=>s.view==="bar" && s.id===id && s.manage==="bar:" + id && !s.dp && !!document.querySelector('nav[aria-label="Your tools"] .dtool'), id), "My business didn't open the owner's dashboard home");
    // First visit: the welcome tour opens, steps forward and back, "Show me" opens the right tool, and it doesn't come back once done
    must(/Step 1 of 7/.test(await text()) && /Welcome to your dashboard/.test(await text()), "the owner welcome tour didn't open on the first visit");
    await page.click('[data-tour="next"]'); await page.waitForTimeout(150);
    must(/Step 2 of 7/.test(await text()) && /Add your shows/.test(await text()), "the tour's Next button didn't move on");
    await page.click('[data-tour="go"]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>!s.tour && s.dp==="shows" && !!document.querySelector('details[data-fold="dash:venue:add"][open]') && !!document.getElementById("of-title") && localStorage.getItem("cn-tour:venue:" + s.id)==="1"), "the tour's Show me didn't open Add a show and finish the tour");
    await page.click('button.back[data-dp=""]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>!s.dp && !!document.querySelector(".dtools")), "← Dashboard didn't go back to the dashboard home");
    await page.click('[data-tour="start"]'); await page.waitForTimeout(150);
    must(/Step 1 of 7/.test(await text()), "Take the tour didn't start it again");
    await page.click('[data-tour="done"]'); await page.waitForTimeout(150);
    must(await page.evaluate(()=>!document.getElementById("tour-h")), "Skip the tour didn't close it");
    // Home: tonight, what needs doing, this week's numbers, and one button per area (not one long page of every tool)
    const dt = await text();
    must(/Tonight/.test(dt) && /Needs your attention/.test(dt) && /This week/.test(dt) && /See all your stats/.test(dt), "the dashboard home is missing Tonight, Needs your attention or This week");
    const areas = await page.evaluate(()=>[...document.querySelectorAll(".dtool[data-dp]")].map(b=>b.dataset.dp).join(","));
    must(areas==="shows,req,deals,sports,stats,regs,points,promote,profile" && !(await page.$("#ownercard")) && !(await page.$('details[data-fold="dash:venue:shows"]')), "the dashboard home isn't a short page of area buttons: " + areas);
    must(await page.evaluate(()=>{ const b = document.querySelectorAll(".dfacts-b .dfact"); return b.length===4 && /\b1 person here now/.test(b[0].textContent); }), "Tonight doesn't show people here, check-ins, stays and going");
    // An area: one kind of task per page, with a way back
    await page.click('.dtool[data-dp="shows"]'); await page.waitForTimeout(250);
    must(await page.evaluate(()=>s.dp==="shows" && /Shows/.test(document.querySelector("h1").textContent) && !!document.querySelector('details[data-fold="dash:venue:shows"]') && document.activeElement===document.getElementById("app").querySelector("h1")), "the Shows area didn't open on its own page with the heading focused");
    await page.click('button.back[data-dp=""]'); await page.waitForTimeout(200);
    // Stats: key numbers you can tap, insights in groups
    await page.click('.dtool[data-dp="stats"]'); await page.waitForTimeout(500);
    const st = await text();
    must(/Where visitors found you/.test(st) && /What visitors tapped/.test(st) && /Your customers/.test(st) && /How people find you/.test(st), "the stats page is missing its groups");
    must(/8\s*check-ins/.test(st) && /6\s*verified visits/.test(st) && /75% of check-ins/.test(st), "the stats page doesn't show check-ins and verified visits separately");
    must(/When people check in/.test(st) && /Busiest: Fridays/.test(st) && /When people confirm they stayed/.test(st), "the stats page doesn't show when check-ins and verified visits happen");
    must(/3\s*deal codes used/.test(st) && /3 of 4 codes used/.test(st), "the stats page doesn't show deal codes used");
    must(await page.evaluate(()=>document.querySelectorAll(".dtiles .dtile[data-dst]").length >= 8), "the key numbers aren't buttons");
    // Every number opens its own page: when and what, never who
    await page.click('.dtile[data-dst="checkins"]'); await page.waitForTimeout(500);
    const ci = await text();
    must(/Every check-in/.test(ci) && /never who/.test(ci) && /First visit/.test(ci) && /Quiz night/.test(ci) && /Night by night/.test(ci) && !!(await page.$("table.dgrid")) && /"p_what":"checkins"/.test(SENT.owner_detail || ""), "the Check-ins page doesn't list each check-in with its night, time and show");
    must(await page.evaluate(()=>{ const h = [...document.querySelectorAll("h4.drec-h")].map(x=>x.textContent); return h.length===3 && /· 1 check-in, 1 stayed$/.test(h[0]) && /· 1 check-in, 0 stayed$/.test(h[1]); }), "check-ins aren't grouped by night with how many stayed");
    await page.click('.dfav[data-favstat="checkins"]'); await page.waitForTimeout(250);
    must(JSON.parse(SENT.set_fav_stats || "{}").p_keys.join()==="checkins" && /In your favourites/.test(await text()), "the ☆ on a stat's page didn't save it as a favourite");
    await page.click('button.back[data-dst=""]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>s.dp==="stats" && !s.dst), "← Your stats didn't go back to the stats page");
    await page.click('.drow[data-dst="when_checkins"]'); await page.waitForTimeout(300);
    must(/Most check-ins come on/.test(await text()) && /Fridays/.test(await text()), "an insight row didn't open its own page");
    await page.click('.dfav[data-favstat="when_checkins"]'); await page.waitForTimeout(250);
    await page.click('button.back[data-dst=""]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>{ const c = [...document.querySelectorAll(".card")].find(c=>/Your favourite stats/.test((c.querySelector("h3") || {}).textContent || "")); return !!c && /check-ins/.test(c.textContent) && /When people check in/.test(c.textContent); }) && JSON.parse(SENT.set_fav_stats || "{}").p_keys.length===2, "starring stats didn't pin them at the top of the stats page");
    await page.click('[data-stp="30"]'); await page.waitForTimeout(400);
    must(await page.evaluate(()=>s.stp===30 && !!document.querySelector('[data-stp="30"][aria-pressed="true"]')) && /"p_days":30/.test(SENT.owner_stats || ""), "the 30-day period didn't switch");
    // The Android back button goes up one level at a time: a stat's page → stats → home
    await page.evaluate(()=>{ s.dst = "views"; render(false); dashUp(); });
    must(await page.evaluate(()=>s.dp==="stats" && !s.dst), "back from a stat's page didn't go to the stats page");
    await page.evaluate(()=>dashUp());
    must(await page.evaluate(()=>!s.dp && /Your favourite stats/.test(document.getElementById("app").innerText)), "back from the stats page didn't go home, or home doesn't show favourite stats");
    await page.evaluate(()=>{ s.stp = 7; s.favSt = []; });
    await signIn(); await page.evaluate(id=>openBar(id), id);
    must(await page.evaluate(()=>!document.querySelector(".dtools") && !document.querySelector('[data-biz="go"]') && !document.querySelector("[data-dst]")), "a visitor can see the dashboard");
  });

  await check("Starter quest, show achievements, sharing, Regulars perks, friends and suspicious check-ins", async()=>{
    await signIn();
    await page.evaluate(()=>openPassport()); await page.waitForTimeout(700);
    let t = await page.content();
    must(/Starter quest/.test(t) && /Follow a bar/.test(t), "the passport has no starter quest");
    must(/Genre Explorer/.test(t) && /Superfan/.test(t), "the Shows achievements are missing");
    await page.evaluate(()=>document.querySelector("[data-achshare]").click()); await page.waitForTimeout(2500);
    must(await page.evaluate(()=>!!document.querySelector('[aria-labelledby="achsh-h"] img')), "sharing an achievement didn't make a picture");
    await page.click('[data-achsh="close"]');
    const id = await page.evaluate(()=>BAR_KEYS.find(k=>!bars[k].test));
    await page.evaluate(id=>openBar(id), id);
    await page.waitForFunction(()=>/Perks for Regulars/.test(app.innerText) && /Regulars only/.test(app.innerText), null, {timeout:8000}).catch(()=>{});
    must(/Perks for Regulars/.test(await text()) && /10% off drinks/.test(await text()) && /Regulars only/.test(await text()), "a Regular doesn't see the perks card and the Regulars-only deal");
    await page.click("[data-rpass]"); await page.waitForSelector("#pass-clock", {timeout:5000}).catch(()=>{});
    const c1 = await page.textContent("#pass-clock").catch(()=>null);
    const ticked = c1 !== null && await page.waitForFunction(c=>{ const el = document.getElementById("pass-clock"); return el && el.textContent !== c; }, c1, {timeout:5000}).then(()=>true).catch(()=>false);
    must(/Regular at/.test(await text()) && /Tester/.test(await text()), "the Regular pass didn't open with the member's name");
    must(ticked, "the Regular pass clock didn't tick (first reading: " + c1 + ")");
    await page.click('[data-rpass="close"]'); await page.waitForTimeout(200);
    must(!(await page.$(".passwrap")), "the Regular pass didn't close");
    const lockedHtml = await page.evaluate(()=>{ const k = Object.keys(s.perks).find(x=>(s.perks[x].ongoing || []).length) || Object.keys(s.perks)[0]; const p = s.perks[k], was = p.regular; p.regular = false; const h = perksCard(k) + dealsCard(k); p.regular = was; return h; });
    must(/Free shot for Regulars/.test(lockedHtml) && /10% off drinks/.test(lockedHtml) && /Become a Regular/.test(lockedHtml) && /For Regulars only/.test(lockedHtml) && /Only .* Regulars can get a code/.test(lockedHtml) && !/data-perk=/.test(lockedHtml) && !/data-rpass/.test(lockedHtml), "people who aren't Regulars can't see the Regulars' perks clearly");
    await page.click("[data-perk]"); await page.waitForTimeout(300);
    must(/Your code is/.test(await text()) && /K7M2QX/.test(await text()), "getting a deal code didn't show the code straight away");
    await page.evaluate(()=>{ s.note = ""; render(true); });
    must(await page.evaluate(id=>dealsTab(id).includes("Check a deal code") && dealsTab(id).includes("Add perk") && dealsTab(id).includes("10% off drinks"), id), "the owner's deals tab has no deal code checker");
    const dc = await page.evaluate(id=>{ DEALS[id] = [{id:"dd1", venue_id:id, title:"2-for-1 cocktails", details:"", from_date:TODAY, to_date:TODAY, start_time:null, end_time:null}];
      const p = s.perks[id] || (s.perks[id] = {count:0, deals:[]}); p.open = []; const a = dealsCard(id); p.open = [{id:"dd1", code:"AB12CD", used:null}]; const b = dealsCard(id); delete DEALS[id]; return [a, b]; }, id);
    must(/one-time code/.test(dc[0]) && /data-perk="dd1"/.test(dc[0]), "an everyday deal has no Get my one-time code button");
    must(/AB12CD/.test(dc[1]) && /works once/.test(dc[1]), "an everyday deal doesn't show the person's code");
    await page.evaluate(()=>{ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.id = "Someone"; s.member = {name:"Someone", data:{name:"Someone", earned:10, bars:1, unlocked:{}, badges:[], reps:{}}, fs:{friend:false, sent:false, incoming:false, friends:0}}; render(false); });
    await page.click('[data-mfriend="add"]'); await page.waitForTimeout(300);
    must(SENT.friend_request && /Someone/.test(SENT.friend_request), "Add friend didn't send a friend request");
    must(/Friend request sent/.test(await text()), "Add friend on a trophy page didn't change to Friend request sent");
    must(await page.evaluate(()=>{ s.member.fs = {friend:false, sent:false, incoming:true, friends:0}; render(true); return !!document.querySelector('[data-mfriend="accept"]'); }), "an incoming friend request has no Accept button");
    await page.evaluate(()=>{ s.lb.kind = "member"; s.lb.who = "friends"; openLeaders(); }); await page.waitForTimeout(400);
    must(/haven’t added any friends yet/.test(await text()), "the Friends leaderboard has no empty message");
    const adm = await page.evaluate(()=>{ s.adm.flags = [{user:"u1", name:"Tester", blocked:false, balance:5, week:5, flags:[{id:"f1", reason:"impossible_travel", detail:"Checked in far away", bar:"A bar", at:"2026-12-10T20:00:00Z"}]}]; return adminFlagsHtml(); });
    must(/Impossible travel/.test(adm) && /Not genuine: undo it/.test(adm) && /Genuine</.test(adm) && /Pause their check-ins/.test(adm), "the admin check-ins list is incomplete");
  });

  await check("First-time welcome (3 steps, districts) and the admin overview", async()=>{
    fresh.welcome = true; await fresh(); fresh.welcome = false;
    must(/Welcome to Cyprus Nights/.test(await text()), "the welcome didn't show on a first visit");
    await page.click('[data-wel="next"]'); await page.waitForTimeout(200);
    must(/How check-ins work/.test(await text()), "welcome step 2 missing");
    await page.click('[data-wel="next"]'); await page.waitForTimeout(200);
    await page.click('[data-weld="Paphos"]'); await page.waitForTimeout(200);
    must(await page.$('[data-weld="Paphos"][aria-pressed="true"]'), "picking a district in the welcome didn't work");
    await page.click('[data-wel="done"]'); await page.waitForTimeout(300);
    must(!(await page.$('[aria-labelledby="wel-h"]')), "the welcome didn't close");
    must(await page.evaluate(()=>localStorage.getItem("cn-welcomed")==="1" && s.dist==="Paphos"), "finishing the welcome didn't remember it or pick the district");
    const html = await page.evaluate(o=>{ s.adm.ov = o; return adminOverviewHtml(); }, FAKE_RPC.admin_overview);
    must(/The last 7 days/.test(html) && /The Meeting Bar/.test(html) && /▲ up from 8 last week/.test(html) && /Points/.test(html), "the admin overview is incomplete");
  });

  await check("Beta invites: invite link, code screen after sign-in, and Admin → Beta invites", async()=>{
    await fresh(base + "?invite=NIGHT-AB3CD");
    must(await page.evaluate(()=>localStorage.getItem("cn-invite")==="NIGHT-AB3CD" && !/invite=/.test(location.search)), "the invite link wasn't saved or the address wasn't tidied");
    must(/You’ve been invited to the Cyprus Nights beta/.test(await text()) && /NIGHT-AB3CD/.test(await text()), "the invite banner didn't show for a signed-out visitor");
    await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"", owner:{}, aown:{}, town:{}}); s.acct.username = ""; s.acct.needUsername = true; s.beta = {required:true, ok:false}; render(false); });
    let t1 = await text();
    must(/Cyprus Nights is in beta/.test(t1) && !/Choose your display name/.test(t1), "the code screen didn't show first, before the display name");
    must(await page.$eval('#bc-in', el=>el.value)==="NIGHT-AB3CD", "the saved invite code wasn't filled in");
    await page.click('[data-bc="go"]'); await page.waitForTimeout(400);
    t1 = await text();
    must(!/Cyprus Nights is in beta/.test(t1) && /You’re in!/.test(t1), "joining with the code didn't work");
    must(JSON.parse(SENT.redeem_beta_code).p_code==="NIGHT-AB3CD", "the code wasn't sent");
    must(await page.evaluate(()=>!localStorage.getItem("cn-invite")), "the used invite wasn't forgotten");
    const h = await page.evaluate(d=>{ s.adm.beta = d; s.adm.betaErr = false; return adminBetaHtml(); }, FAKE_RPC.admin_beta);
    must(/Invite needed/.test(h) && /NIGHT-AB3CD/.test(h) && /Sam from work/.test(h) && /Used 2 of 5/.test(h) && /SamTheMan/.test(h) && /data-bshare="NIGHT-AB3CD"/.test(h) && /Turned off/.test(h) && !/data-bshare="NIGHT-ZZ9ZZ"/.test(h), "Admin → Beta invites is missing something");
  });

  await check("New notifications pop up once, with confetti for good news and a favourite/Regular tag", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      loadVNotes = async()=>{}; const k = Object.keys(bars)[0];
      setAcct({id:"00000000-0000-0000-0000-0000000000ac", name:"Popper", owner:{}, aown:{}, town:{}}); s.acct.username = "Popper"; s.beta = {required:true, ok:true};
      localStorage.removeItem("cn-vpop-" + s.acct.id); let confetti = 0; const f0 = fx; fx = (kind, o)=>{ if(kind==="achievement") confetti++; };
      s.favs = new Set(["venue:" + k]); s.myRegs = new Set([k]);
      s.vnotes = [{id:"n1", kind:"new_deal", body:"Happy hour: 2 for 1 cocktails tonight", venue_id:k, created_at:new Date().toISOString()}];
      s.view = null; s.tab = "map"; s.note = null; render(false); await new Promise(r=>setTimeout(r, 400));
      const t1 = document.body.innerText, open1 = !!s.vpop;
      document.querySelector('[data-vpop="later"]').click(); render(true); const reopen = !!s.vpop;
      fx = f0; return {open1, good:/Good news!/.test(t1) && /2 for 1 cocktails/.test(t1), tag:/One of your favourites/.test(t1) && /You’re a Regular here/.test(t1), confetti, reopen, still:s.vnotes.length};
    });
    must(r.open1 && r.good, "a new deal didn't pop up as good news: " + JSON.stringify(r));
    must(r.tag && r.confetti===1, "the pop-up didn't show the favourite/Regular tag or celebrate once: " + JSON.stringify(r));
    must(!r.reopen && r.still===1, "Later should close it without marking it read, and it shouldn't pop up again: " + JSON.stringify(r));
  });

  await check("Several notifications share one pop-up: Close all, See them all, and Clear all in the list", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      loadVNotes = async()=>{}; const w = ms=>new Promise(r=>setTimeout(r, ms)), key = "cn-vpop-00000000-0000-0000-0000-0000000000ad", at = new Date().toISOString(), out = {};
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Many", owner:{}, aown:{}, town:{}}); s.acct.username = "ManyTest"; s.beta = {required:true, ok:true};
      localStorage.removeItem(key); let n = 0; const f0 = fx; fx = k=>{ if(k==="achievement") n++; };
      const mk = ()=>[...Array(6)].map((_, i)=>({id:"g" + i, kind:"friend_achievement", body:"Pal unlocked number " + i + " <b>x</b>", created_at:at})).concat({id:"gd", kind:"new_deal", body:"Two for one", created_at:at}, {id:"gm", kind:"admin_message", body:"Please read this", created_at:at}, {id:"gf", kind:"member_follow", member:"Pal", body:"👋 Pal sent you a friend request.", created_at:at});
      const pop = ()=>document.querySelector(".modal .ach-pop");
      s.vnotes = mk(); s.view = null; s.stack = []; s.tab = "map"; s.note = null; render(false); await w(400);
      out.one = !!pop() && /9 new notifications/.test(pop().textContent) && /and 4 more/.test(pop().textContent) && pop().querySelectorAll("li").length===5 && /Please read this/.test(pop().querySelector("li").textContent) && !pop().querySelector("li b + b") && /<b>x/.test(pop().textContent); out.fx = n;
      pop().querySelector('.chips [data-vpop="later"]').click(); render(true); await w(200); out.closed = !pop() && !s.vpop && s.vnotes.length===9;
      localStorage.removeItem(key); render(true); await w(200); pop().querySelector('[data-vpop="list"]').click(); await w(200);
      const d = document.querySelector('details[data-fold="acct:notes"]'); out.list = !pop() && s.view==="acct" && !!d && d.open && /Pal unlocked number 5/.test(d.textContent);
      // the achievement pop-up in front of them closes them as well
      localStorage.removeItem(key); s.pp = Object.assign({}, s.pp, {unlocked:{first_round:at, triple:at}, progress:{}, stamps:[]}); s.achNew = ["first_round", "triple"]; render(true); await w(200);
      out.ach = /2 achievements unlocked/.test(pop().textContent) && /You also have 9 new notifications/.test(pop().textContent) && !!pop().querySelector('[data-vpop="list"]');
      [...pop().querySelectorAll('[data-ach="close"]')].pop().click(); render(true); await w(200); out.achAll = !pop();
      // clear the list
      const from = sb.from; let ids = null; sb.from = t=>t==="notifications" ? {update:()=>({in:async(c, v)=>{ ids = v; return {error:null}; }})} : from.call(sb, t);
      try{ document.querySelector("[data-vnall]").click(); await w(200); } finally { sb.from = from; fx = f0; }
      out.cleared = ids && ids.length===8 && s.vnotes.length===1 && s.vnotes[0].id==="gf"; s.achNew = null; s.pp = null; return out;
    });
    must(r.one && r.fx===1, "several notifications should share one pop-up, with the team's message first and one celebration: " + JSON.stringify(r));
    must(r.closed && r.list, "Close all or See them all doesn't work: " + JSON.stringify(r));
    must(r.ach && r.achAll, "closing the achievement pop-up should close what's waiting behind it: " + JSON.stringify(r));
    must(r.cleared, "Clear all should clear everything except the friend request: " + JSON.stringify(r));
  });

  await check("A friend request pops up once, without replaying on redraws, and can be accepted from the pop-up", async()=>{
    FAKE_RPC.friend_respond = "friends";
    await fresh();
    const r = await page.evaluate(async()=>{
      loadVNotes = async()=>{}; const w = ms=>new Promise(r=>setTimeout(r, ms));
      setAcct({id:"00000000-0000-0000-0000-0000000000ae", name:"Fr", owner:{}, aown:{}, town:{}}); s.acct.username = "FrTest"; s.beta = {required:true, ok:true};
      localStorage.removeItem("cn-vpop-" + s.acct.id);
      s.vnotes = [{id:"nf1", kind:"member_follow", member:"Pal", body:"👋 Pal sent you a friend request.", created_at:new Date().toISOString()}];
      s.view = null; s.tab = "map"; s.note = null; render(false); await w(100);
      const c1 = document.querySelector(".modal .ach-pop");
      for(let i = 0; i < 5; i++){ render(true); await w(120); }
      const c2 = document.querySelector(".modal .ach-pop");
      return {open:!!c2 && /Pal sent you a friend request/.test(c2.textContent), still:getComputedStyle(c2).animationName==="none" || c2.style.animation==="none",
        btns:!!document.querySelector('.modal [data-vn="facc"]') && !!document.querySelector('.modal [data-vn="fdec"]'), icon:/🤝/.test(c2.textContent), first:!!c1};
    });
    must(r.first && r.open && r.btns && r.icon, "the friend request pop-up is wrong: " + JSON.stringify(r));
    must(r.still, "the pop-up replayed its opening animation on a redraw");
    await page.evaluate(()=>{ const f0 = sb.from.bind(sb); sb.from = n=>n==="notifications" ? {update:()=>({eq:async()=>({error:null})})} : f0(n); });
    await page.click('.modal [data-vn="facc"]'); await page.waitForTimeout(400);
    const sv = JSON.parse(SENT.friend_respond || "{}");
    must(sv.p_name==="Pal" && sv.p_accept===true, "Accept wasn't sent: " + SENT.friend_respond);
    must(/You and Pal are now friends/.test(await text()), "no confirmation after accepting");
  });

  await check("Your plan's page shows who's going near the top, and picks up someone joining", async()=>{
    FAKE_RPC.get_shared_plan = {id:"p-who", shared:true, members:[], owner:"WhoTest", is_owner:true, is_member:false, visibility:"invite"};
    await fresh();
    await page.evaluate(()=>{ const k = Object.keys(bars)[0];
      setAcct({id:"00000000-0000-0000-0000-0000000000af", name:"W", owner:{}, aown:{}, town:{}}); s.acct.username = "WhoTest"; s.beta = {required:true, ok:true};
      s.plans = [{id:"p-who", name:"Who night", date:addDays(nightOf(), 2), stops:[{bar:k, ev:null, time:"21:00"}], taxi:null, vis:"invite"}];
      s.view = "acct"; s.stack = []; render(false); showMyPlan("p-who"); });
    await page.waitForTimeout(700);
    let t = await text();
    must(/Who’s going \(1\)/.test(t) && t.indexOf("Who’s going") < t.indexOf("The night"), "Who's going should be above The night");
    FAKE_RPC.get_shared_plan = {...FAKE_RPC.get_shared_plan, members:["Pal"]};
    await page.evaluate(()=>{ s.plan.shareAt = 0; render(true); }); await page.waitForTimeout(700);
    t = await text();
    must(/Who’s going \(2\)/.test(t) && /Pal/.test(t), "a new member didn't show up after refreshing");
  });

  await check("Birthday and anniversary gifts: a celebration pop-up and dated badges", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      loadVNotes = async()=>{}; let confetti = 0; const f0 = fx; fx = (kind)=>{ if(kind==="achievement") confetti++; };
      setAcct({id:"00000000-0000-0000-0000-0000000000b1", name:"G", owner:{}, aown:{}, town:{}}); s.acct.username = "Gifty"; s.beta = {required:true, ok:true};
      localStorage.removeItem("cn-vpop-" + s.acct.id);
      s.vnotes = [{id:"ng1", kind:"gift", body:"🎂 Happy birthday, Gifty! Here’s a gift of 50 points from Cyprus Nights, and your Birthday 2026 badge.", created_at:new Date().toISOString()}];
      s.view = null; s.tab = "map"; s.note = null; render(false); await new Promise(r=>setTimeout(r, 400));
      const t1 = document.body.innerText; fx = f0;
      s.myGifts = [2026];
      return {pop:/Good news!/.test(t1) && /Happy birthday, Gifty/.test(t1) && /🎁/.test(t1), passport:!!document.querySelector('.modal [data-vn="passport"]'), confetti,
        bday:(badgeInfo("bday:2026") || {}).name, anniv:(badgeInfo("anniv:2") || {}).name, one:(badgeInfo("anniv:1") || {}).name, pick:myBadgeChoices().includes("bday:2026"), first:(()=>{ s.pp = s.pp || {}; s.pp.unlocked = {}; s.pp.owned = []; s.myCols = []; const h = badgePicker(); return /<select id="ach-badge-sel"[^]*value="bday:2026"/.test(h) && /Your collectibles:[^]*Birthday 2026/.test(h); })()};
    });
    must(r.pop && r.passport && r.confetti===1, "the birthday gift didn't pop up as a celebration: " + JSON.stringify(r));
    must(r.bday==="Birthday 2026" && r.anniv==="2 years on Cyprus Nights" && r.one==="1 year on Cyprus Nights" && r.pick, "gift badges are wrong: " + JSON.stringify(r));
    must(r.first, "the birthday badge can't be chosen for the free first badge slot, or isn't listed with your collectibles");
  });

  await check("Map: the open bars list shows only open bars, nearest first", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      const d = nowIso(), tm = Math.floor(nowMin()/30), html = lightsList(d, tm), box = document.createElement("div"); box.innerHTML = html;
      const ks = [...box.querySelectorAll("[data-bar]")].map(b=>b.dataset.bar);
      const allOpen = ks.every(k=>openState(k, d, tm*30)==="open"), dist = ks.filter(k=>BPOS[k]).map(k=>kmTo(k));
      return {n:ks.length, allOpen, sorted:dist.every((x,i)=>!i || dist[i-1] <= x), closedText:/Closed at|hours not published/.test(box.textContent)};
    });
    must(r.allOpen && r.sorted && !r.closedText, "the open bars list is wrong: " + JSON.stringify(r));
  });

  await check("See how others see me: your trophy page previewed as a friend and as a stranger", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.acct.username = "MeMyself"; s.acct.onLb = true; s.beta = {required:true, ok:true};
      s.view = "acct"; s.stack = []; render(false); const btn = !!document.querySelector('[data-member="MeMyself"][data-mas]');
      const k = Object.keys(bars)[0];
      s.view = "member"; s.id = "MeMyself"; s.member = {name:"MeMyself", data:{name:"MeMyself", me:true, earned:120, bars:1, unlocked:{}, badges:[]}, fs:{friends:2}, jr:{vis:"friends", me:true, stops:[{night:"2026-12-10", venue:k, name:bars[k].name}]}};
      render(false); const out = {btn};
      const view = as=>{ document.querySelector(`[data-mas="${as}"]`).click(); return document.body.innerText; };
      const tf = view("friend"), ts = view("stranger"), tm = view("me");
      out.friend = tf.includes(bars[k].name) && /You’re friends/.test(tf);
      out.stranger = !ts.includes("→") && /only shares their journey with friends/.test(ts) && /Add friend/.test(ts);
      out.me = /You share this with/.test(tm);
      s.acct.onLb = false; const th = view("stranger"); out.hidden = /keeps their trophies private/.test(th); s.acct.onLb = true;
      return out; });
    must(r.btn, "the account page has no “See how others see me” button");
    must(r.friend && r.stranger && r.me && r.hidden, "the friend/stranger preview didn't match what they'd see: " + JSON.stringify(r));
  });

  await check("Collectibles and points history on profiles, who sees them, and a bar's points history", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.acct.username = "MeMyself"; s.acct.onLb = true; s.beta = {required:true, ok:true};
      const sc = {me:true, collect_vis:"public", points_vis:"friends", collect:{monthly:[{month:"2026-11-01", scope:"Paphos", at:"2026-11-20T20:00:00Z"}], limited:[{item:"founder", at:"2026-12-01T10:00:00Z"}], gifts:[{occasion:"birthday", year:2026, at:"2026-12-12T22:00:00Z"}]},
        points:{earned:120, by:[{reason:"visit", pts:80, n:40}, {reason:"review", pts:40, n:8}], recent:[{reason:"visit", pts:2, at:"2026-12-10T21:00:00Z"}]}};
      s.view = "member"; s.id = "MeMyself"; s.member = {name:"MeMyself", data:{name:"MeMyself", me:true, earned:120, bars:1, unlocked:{}, badges:[]}, fs:{friends:2}, jr:{vis:"friends", me:true, stops:[]}, sc};
      s.fold.mpoints = true; render(false);
      const out = {}, t = document.body.innerText;
      out.cards = /Collectibles · 3/.test(t) && /Beta Founder/.test(t) && /Birthday 2026/.test(t) && /Paphos · November 2026/.test(t) && /Points history · 120 earned/.test(t) && /Verified visits/.test(t) && /40 times/.test(t);
      document.querySelector('[data-mas="stranger"]').click(); const ts = document.body.innerText;
      out.stranger = /Beta Founder/.test(ts) && /only shares their points history with friends/.test(ts);
      document.querySelector('[data-mas="me"]').click();
      s.member.sc = {...sc, me:false, collect:null, collect_vis:"private"}; render(false);
      out.hidden = /keeps their collectibles private/.test(document.body.innerText);
      s.member = null; s.view = "settings"; s.stack = []; s.fold["acct:vis-points"] = true; render(false);
      out.setting = /Who sees your points history/.test(document.body.innerText);
      document.querySelector('[data-pvis="points:public"]').click(); await new Promise(r=>setTimeout(r, 300));
      out.saved = s.acct.pointsVis==="public";
      return out; });
    must(r.cards, "the collectibles or points history card is missing or wrong: " + JSON.stringify(r));
    must(r.stranger && r.hidden, "collectibles or points history didn't follow the privacy setting: " + JSON.stringify(r));
    must(r.setting && r.saved && JSON.parse(SENT.set_profile_vis).p_what==="points", "the account page setting for points history didn't save");
    const k = await page.evaluate(()=>{ const k = Object.keys(bars)[0]; s.bph["venue:" + k] = {by:[{reason:"checkin", pts:12, n:12}, {reason:"follow", pts:3, n:3}], recent:[{reason:"follow", pts:1, at:"2026-12-11T19:00:00Z"}]};
      return document.body.innerText.length >= 0 && bizPtsHtml("venue", k); });
    must(/How these points were earned/.test(k) && /Check-ins/.test(k) && /New followers/.test(k), "a bar's points history didn't show");
    const fl = await page.evaluate(()=>{ const k = Object.keys(bars)[0]; s.ofl["venue:" + k] = {total:2, y1:1, y3:0, rows:[{at:"2025-06-01T19:00:00Z", name:"NightHawk"}, {at:"2026-12-10T19:00:00Z", name:null}]}; return followersListCard("venue", k); });
    must(/2 people follow you/.test(fl) && /<b>1<\/b> for a year or more/.test(fl) && /data-member="NightHawk"/.test(fl) && /A member/.test(fl) && /since 1 Jun 2025/.test(fl), "the owner's list of followers is missing or wrong");
    const ach = await page.evaluate(()=>!!ACH.loyal_fan && !!ACH.ride_or_die && !!BIZ_ACH_BY.vl_keep10 && !!BIZ_ACH_BY.al_keep3_100);
    must(ach, "the loyalty achievements are missing from the app");
    const ev = await page.evaluate(async()=>{ s.tab = "admin"; await loadEvery(true); return everyoneHtml(); });
    must(/Everyone’s activity/.test(ev) && /NightHawk<\/b> verified a stay at <b>Test Bar<\/b> · 95 min · checked by the app/.test(ev) && /unfollowed <b>Test Act<\/b> \(had followed since 2 Jan 2026\)/.test(ev) && /Check-ins <span class="muted">2<\/span>/.test(ev), "the admin's everyone's activity log is missing or wrong");
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Find my night: each answer narrows the list, picks are remembered, one-tap after a few uses", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      const out = {}; s.tab = "tonight"; s.view = null; render(false);
      out.entry = !!document.querySelector("[data-findnight]");
      document.querySelector("[data-findnight]").click();
      const n = () => fnMatches(s.fn.a).length, all = n();
      out.page = /Find my night/.test(document.body.innerText) && /Want food\?/.test(document.body.innerText) && /place(s)? fit/.test(document.body.innerText);
      const d = Object.keys(bars).map(k=>bars[k].dist).find(Boolean);
      document.querySelector(`[data-fn="dist:${d}"]`).click(); const afterDist = n();
      out.narrow = afterDist <= all && fnMatches(s.fn.a).every(k=>bars[k].dist===d);
      document.querySelector('[data-fn="food:yes"]').click();
      out.food = fnMatches(s.fn.a).every(k=>["restaurant","taverna","cafe"].includes(kindOf(k)) || (bars[k].tags || []).includes("food")) && n() <= afterDist;
      document.querySelector('[data-fnclear="food"]').click(); out.any = n()===afterDist;
      out.guestTip = /Sign in and the app will learn/.test(document.body.innerText);
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.acct.findHist = {uses:4, ans:{dist:{[d]:3}, food:{yes:4}, extras:{outdoor:1}}, picks:{}};
      render(true); out.usualBtn = !!document.querySelector("[data-fnusual]");
      document.querySelector("[data-fnusual]").click(); out.usual = s.fn.a.dist===d && s.fn.a.food==="yes" && !s.fn.a.extras;
      document.querySelector('[data-fn="food:yes"]').click();
      const pick = document.querySelector("[data-fnpick]"); out.pickable = !!pick;
      if(pick){ const k = pick.dataset.fnpick; pick.click(); await new Promise(r=>setTimeout(r, 300)); out.opened = s.view==="bar" && s.id===k; }
      return out; });
    must(r.entry && r.page, "the Find my night button or page is missing: " + JSON.stringify(r));
    must(r.narrow && r.food && r.any, "answers didn't narrow (or 'Any' didn't widen) the list: " + JSON.stringify(r));
    must(r.guestTip && r.usualBtn && r.usual, "the one-tap 'Find a night for you' didn't use the member's usual answers: " + JSON.stringify(r));
    must(r.pickable && r.opened && JSON.parse(SENT.record_find).p_pick, "picking a place didn't open it or wasn't remembered: " + JSON.stringify(r));
    await page.evaluate(()=>{ setAcct(null); s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Deals, shows and bar pages have buttons to contact the bar", async()=>{
    const r = await page.evaluate(()=>{
      const k = Object.keys(bars).find(x=>bars[x].phone && bars[x].links.length && !bars[x].claimedBy), none = Object.keys(bars).find(x=>!bars[x].phone && !bars[x].links.length), tel = 'href="tel:' + telOf(bars[k].phone) + '"', was = DEALS[k], acct = s.acct, dist = s.dist, dlw = s.dlw, ok = DEALSOK;
      s.acct = {id:"test-member", owner:{}, aown:{}}; s.dist = "All"; s.dlw = "today"; DEALSOK = "member";
      DEALS[k] = [{id:"ct1", source:"listing", venue_id:k, title:"Two <b>for one", details:"", from_date:TODAY, to_date:TODAY, start_time:null, end_time:null, source_url:"https://example.com/x", source_label:"their page"}];
      const list = dealsListView(), tn = tnDealsHtml(TODAY), card = dealsCard(k), there = getThereCard(k);
      const box = document.createElement("div"); box.innerHTML = list; const nested = box.querySelectorAll("button a, button button").length, opens = !!box.querySelector(`button[data-bar="${CSS.escape(k)}"]`);
      if(was) DEALS[k] = was; else delete DEALS[k]; s.acct = acct; s.dist = dist; s.dlw = dlw; DEALSOK = ok;
      const e = events.find(x=>x._k && !evPast(x) && !x.fx && bars[x.bar] && bars[x.bar].phone);
      return {list:list.includes(tel), tn:tn.includes(tel), card:card.includes(tel), there:there.includes(tel) && there.includes(bars[k].phone), nested, opens, raw:list.includes("Two <b>for"), empty:contactBtns(none), show:e && e._k, tel2:e && telOf(bars[e.bar].phone)};
    });
    must(r.list && r.tn && r.card && r.there, "a Call button is missing: " + JSON.stringify(r));
    must(!r.nested && r.opens && !r.raw, "the deal rows are wrong: " + JSON.stringify(r));
    must(r.empty==="", "a place without contact details has an empty row of buttons");
    if(r.show){ await page.evaluate(x=>{ showView; s.stack = []; s.view = "show"; s.id = x; render(false); }, r.show); must(await page.$(`#app a[href="tel:${r.tel2}"]`), "the show's page has no Call button"); await page.evaluate(()=>{ s.view = null; render(false); }); }
  });
  await check("An act's page lists upcoming shows first, with past ones folded away, newest first", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      const a = acts[0], k = Object.keys(bars)[0], keep = events.slice(), put = l=>{ events.length = 0; for(const e of l) events.push(e); }, out = {}, mk = (d, i)=>({id:"zz" + i, _k:"zz" + i, bar:k, act:a.id, acts:[a.id], title:"Show " + i, date:addDays(TODAY, d), time:"21:00", start:"21:00"});
      const at = ()=>[...document.querySelectorAll('[data-fold="a:' + a.id + ':up"] [data-show]')].map(x=>x.textContent).join(), past = ()=>document.querySelector('[data-fold="a:' + a.id + ':past"]');
      try{
        put([mk(20, "later"), mk(0, "tonight"), ...[...Array(10)].map((_, i)=>mk(i - 10, "p" + i))]);
        s.view = "act"; s.id = a.id; s.stack = []; s.atab = "schedule"; render(false); await new Promise(r=>setTimeout(r, 200));
        out.up = at(); out.shut = !!past() && !past().open; out.past = [...past().querySelectorAll("[data-show]")].map(x=>x.textContent).join();
        past().open = true; await new Promise(r=>setTimeout(r, 50)); past().querySelector("[data-dmore]").click(); await new Promise(r=>setTimeout(r, 100)); out.more = past().querySelectorAll("[data-show]").length;
        put(events.slice(2)); render(true); out.none = /No upcoming shows published yet/.test(document.querySelector('[data-fold="a:' + a.id + ':up"]').textContent);
      } finally { put(keep); s.view = null; render(false); }
      return out;
    });
    must(r.up==="Show tonight,Show later", "upcoming shows are wrong: " + JSON.stringify(r));
    must(r.shut && /^Show p9,Show p8/.test(r.past) && r.past.split(",").length===8 && r.more===10, "past shows should be folded away, newest first: " + JSON.stringify(r));
    must(r.none, "an act with only past shows should say nothing is coming up");
  });

  await check("Sports: own tab sorted by places showing, match page, follow a team, owner picks matches, Find my night match step", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      const out = {}; for(let i = 0; i < 40 && !FIX.length; i++) await new Promise(r=>setTimeout(r, 250));
      out.fix = FIX.length; out.showings = events.filter(e=>e.fx).length;
      s.dist = "All"; s.tab = "sports"; s.view = null; s.spt.when = "all"; s.spt.sport = ""; render(false);
      const txt = document.body.innerText; out.tab = /Sports on TV/.test(txt) && !!document.querySelector('[data-go="sports"].on');
      // leagues and the matches in them: most places showing first
      const here = new Set(vis()), pinned = id => events.filter(e=>e.fx===id && here.has(e.bar)).length;
      const all = new Set(inDist()), n = id => fxShows(id).filter(e=>all.has(e.bar)).length; // places without a pin count too
      out.noPin = FIX.filter(f=>pinned(f.id)!==n(f.id)).map(f=>[f.title, pinned(f.id), n(f.id)]).slice(0, 5);
      out.said = [...document.querySelectorAll("[data-fixture]")].every(b=>{ const m = /Showing at (\d+) place/.exec(b.textContent); return (m ? +m[1] : 0)===n(b.dataset.fixture); });
      const groups = [...document.querySelectorAll("[data-fold^='sp:']")].filter(x=>x.dataset.fold!=="sp:season");
      out.leagues = groups.length;
      const tot = groups.map(g=>{ const body = g.closest(".card") || g.parentElement; return [...body.querySelectorAll("[data-fixture]")].map(b=>n(b.dataset.fixture)); });
      out.inOrder = tot.every(xs=>xs.every((v, i)=>i===0 || xs[i-1] >= v));
      // the Events list leaves match showings out
      const sh = events.find(e=>e.fx && e.date>=nightOf());
      if(sh){ s.tab = "tonight"; s.day = sh.date; render(false); out.notInEvents = !document.querySelector(`#app [data-show="${evKey(sh)}"]`); }
      // a match page
      if(sh){ s.tab = "sports"; render(false); openFixture(sh.fx); const t2 = document.body.innerText;
        out.match = [/Where it’s showing|Where it was shown/i.test(t2), !!document.querySelector(`[data-going="${sh.id}"]`), !!document.querySelector(`[data-planshow="${sh.id}"]`), /Points for watching/.test(t2)].join();
        setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.spt.season = null; await loadMySports(true); render(true);
        const f = FIX.find(x=>x.id===sh.fx), team = [f.home, f.away, f.competition].find(t=>t && t!=="Liverpool"), b = document.querySelector(`[data-spfollow="${CSS.escape(team)}"]`);
        out.followBtn = !!b; if(b){ b.click(); await new Promise(r=>setTimeout(r, 400)); out.followed = s.spt.teams.has(team) && !!document.querySelector(`[data-spfollow="${CSS.escape(team)}"][aria-pressed="true"]`); }
        s.view = null; s.stack = []; s.tab = "sports"; render(false); out.season = /Your season/.test(document.body.innerText);
        // Find my night: Sports on TV → Which match? → only bars showing it
        const d = sh.date, when = d===nightOf() ? "tonight" : d===addDays(nightOf(), 1) ? "tomorrow" : d===addDays(nightOf(), 2) ? "day2" : null;
        // (it offers the 12 shown at the most places, and on Boxing Day 47 are on, so any one match needn't be there)
        if(when){ openFind(); s.fn.a = {when, what:"sports"}; render(true); const opts = [...document.querySelectorAll('[data-fn^="match:"]')], fx = opts.length && opts[0].dataset.fn.slice(6);
          const on = {}; events.forEach(e=>{ if(e.fx && e.date===d && bars[e.bar]) on[e.fx] = (on[e.fx] || 0) + 1; });
          out.fnStep = opts.length===Math.min(12, Object.keys(on).length) && on[fx]===Math.max(...Object.values(on));
          if(fx){ opts[0].click(); out.fnNarrow = fnMatches(s.fn.a).length > 0 && fnMatches(s.fn.a).every(k=>events.some(e=>e.bar===k && e.fx===fx)); } }
        else out.fnStep = out.fnNarrow = "skipped";
      }
      // the owner's Sports area
      const k = sh ? sh.bar : Object.keys(bars)[0]; s.owner = {[k]:"verified"}; s.view = "bar"; s.id = k; s.manage = "bar:" + k; s.dp = "sports"; s.stack = [{tab:"map", view:null, id:null}]; render(false);
      await new Promise(r=>setTimeout(r, 500)); render(true);
      const t3 = document.body.innerText; out.dash = /Pick the matches you’re showing/.test(t3) && /On match nights you average/.test(t3) && /Add a match we haven’t listed/.test(t3);
      const box = document.querySelector('[data-sppick="11111111-1111-4111-8111-111111111111"]'); out.tick = !!box;
      if(box){ box.click(); await new Promise(r=>setTimeout(r, 100)); document.querySelector("[data-spsave]").click(); await new Promise(r=>setTimeout(r, 500)); }
      out.remove = !!document.querySelector('[data-sprm="33333333-3333-4333-8333-333333333333"]');
      out.rules = /Matches you always show/.test(document.body.innerText) && /All live sport we list/.test(document.body.innerText) && !!document.querySelector('[data-srule="Premier League"]:checked');
      const dr = document.querySelector('[data-srule="PDC World Darts Championship"]'); if(dr){ dr.click(); await new Promise(r=>setTimeout(r, 500)); out.ruleClicked = true; }
      out.ach = !!ACH.kick_off && !!ACH.hat_trick && !!BIZ_ACH_BY.sp_show1 && !!BIZ_ACH_BY.sp_crowd30 && !!PTS_KIND.match && !!BIZ_PTS_KIND.match_fan;
      s.acct.admin = true; s.tab = "admin"; s.view = null; s.adm.sub = "fixtures"; render(false); out.admin = !!document.querySelector('[data-afx="new"]') && document.querySelectorAll('[data-afx="edit"]').length > 0;
      return out; });
    must(r.fix > 0 && r.showings > 0, "no fixtures or showings were loaded: " + JSON.stringify(r));
    must(r.tab && r.leagues > 0 && r.inOrder && r.said, "the Sports tab is missing or not sorted by places showing: " + JSON.stringify(r));
    must(r.notInEvents, "a match showing appeared in the Events list: " + JSON.stringify(r));
    must(r.match==="true,true,true,true" && r.followBtn && r.followed && r.season, "the match page, following a team or Your season didn't work: " + JSON.stringify(r));
    must(r.fnStep && r.fnNarrow, "Find my night's 'Which match?' step didn't narrow to bars showing it: " + JSON.stringify(r));
    must(r.dash && r.tick && r.remove && JSON.parse(SENT.owner_add_showings || "{}").p_fixtures[0]==="11111111-1111-4111-8111-111111111111", "the owner's Sports area didn't save the ticked match: " + JSON.stringify(r) + " " + SENT.owner_add_showings);
    must(r.rules && r.ruleClicked && /PDC/.test(SENT.owner_set_showing_rule || ""), "the owner's 'Matches you always show' card didn't show or save: " + JSON.stringify(r));
    must(r.ach && r.admin, "sports achievements, points labels or Admin → Fixtures are missing: " + JSON.stringify(r));
    must(blocked.some(b=>/fan_teams/.test(b)), "following a team didn't try to save it");
    for(let i = blocked.length - 1; i >= 0; i--) if(/fan_teams/.test(blocked[i])) blocked.splice(i, 1); // the expected save, stopped by the harness
    await page.evaluate(()=>{ setAcct(null); s.owner = {}; s.manage = null; s.dp = ""; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Split opening hours: a day can have up to 3 openings; open/closed, hours text, editor and OpenStreetMap all follow", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      const out = {}, k = Object.keys(bars)[0], keep = HRS[k];
      HRS[k] = [null, [[720, 900], [1080, 1560]], null, null, null, null, null]; // Monday 12:00-15:00 and 18:00-02:00
      const mon = "2026-12-14", tue = "2026-12-15";
      out.open = [openState(k, mon, 780), openState(k, mon, 1000), openState(k, mon, 1200), openState(k, tue, 60), openState(k, tue, 150)].join();
      out.lines = hoursLines(HRS[k]).find(l=>/^Mon/.test(l));
      startEdit("b:" + k, "bar", k); const h = s.ed.hrs;
      out.loaded = h[1].o===720 && h[1].c===900 && h[1].x.length===1 && h[1].x[0][1]===1560;
      const div = document.createElement("div"); div.innerHTML = hrsRows(h, "edh", 'data-ed="hrsall"'); app.appendChild(div);
      out.closedNoAdd = !div.querySelector('[data-hx="edh:2:add"]'); h[2] = {m:"open", o:600, c:840, x:[]}; div.innerHTML = hrsRows(h, "edh", ""); out.addBtn = !!div.querySelector('[data-hx="edh:2:add"]'); div.querySelector('[data-hx="edh:2:add"]').click();
      out.added = h[2].x.length===1 && h[2].x[0][0] >= 900;
      out.saved = JSON.stringify(hrsToArr(h).arr[1]) + "|" + JSON.stringify(hrsToArr(h).arr[0]);
      h[1].x[0][0] = 850; out.err = hrsToArr(h).err || "";
      const o = osmHours("Mo-Fr 12:00-15:00,18:00-23:00; Sa 18:00-02:00"); out.osm = o && o[1].x.length===1 && o[1].x[0][0]===1080 && o[6].x.length===0 && o[6].c===1560;
      HRS[k] = keep; s.ed = null; div.remove(); return out; });
    must(r.open==="open,closed,open,open,closed", "split days don't open and close at the right times: " + r.open);
    must(r.lines==="Mon 12:00–15:00, 18:00–02:00" || /Mon 12.*15.*, 18.*02/.test(r.lines || ""), "the hours text doesn't list both openings: " + r.lines);
    must(r.loaded && r.closedNoAdd && r.addBtn && r.added, "the hours editor doesn't load or add a second opening: " + JSON.stringify(r));
    must(r.saved==="[[720,900],[1080,1560]]|null", "split hours don't save in the right shape: " + r.saved);
    must(/Mon: opening 2 must start after opening 1 ends/.test(r.err), "overlapping openings weren't stopped: " + r.err);
    must(r.osm, "OpenStreetMap split hours weren't read: " + JSON.stringify(r));
  });

  await check("Shows with several acts: owner and act forms add and remove performers and send them all", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      const out = {}, k = Object.keys(bars).find(x=>!bars[x].test), [a1, a2, a3] = acts.filter(a=>!a.test).slice(0, 3).map(a=>a.id);
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{[k]:"verified"}, aown:{[a1]:"verified"}, town:{}});
      s.view = "bar"; s.id = k; s.stack = [{tab:"map", view:null, id:null}]; render(false); openTool("add");
      const pick = (attr, v) => { const sel = document.getElementById(attr + "-addact"); sel.value = v; sel.dispatchEvent(new Event("change", {bubbles:true})); };
      out.picker = !!document.getElementById("of-addact"); if(!out.picker){ const m = document.body.innerText.slice(0, 300); return Object.assign(out, {m}); }
      pick("of", a1); pick("of", a2); pick("of", a3); out.three = s.of.acts.join()===[a1, a2, a3].join() && document.querySelectorAll('[data-actrm^="of:"]').length===3;
      document.querySelector(`[data-actrm="of:${a2}"]`).click(); out.removed = s.of.acts.join()===[a1, a3].join();
      Object.assign(s.of, {kind:"once", date:addDays(TODAY, 2), start:"1200", end:"", title:"Smoke double bill"}); render(true);
      document.querySelector('[data-own="add"]').click(); for(let i = 0; i < 30 && s.note!=="ownerSaved"; i++) await new Promise(r=>setTimeout(r, 200));
      out.cleared = s.of.acts.length===0; out.note = (NOTES.ownerSaved || [])[1] || "";
      s.view = "act"; s.id = a1; s.note = null; s.manage = null; s.stack = [{tab:"map", view:null, id:null}]; render(false); openTool("add");
      out.actPicker = !!document.getElementById("af-addact") && !document.querySelector(`#af-addact option[value="${a1}"]`);
      if(out.actPicker){ pick("af", a2); Object.assign(s.af, {dist:bars[k].dist, bar:k, kind:"once", date:addDays(TODAY, 2), start:"1200"}); render(true);
        document.querySelector('[data-aown="add"]').click(); await new Promise(r=>setTimeout(r, 600)); out.afCleared = s.af.more.length===0; }
      out.a = [a1, a2, a3]; return out; });
    must(r.picker && r.three && r.removed, "the owner's performer picker didn't add or remove acts: " + JSON.stringify(r));
    const sent = JSON.parse(SENT.owner_post_show || "{}");
    must(sent.p_act===r.a[0] && JSON.stringify(sent.p_more)===JSON.stringify([r.a[2]]) && r.cleared && /asked to join/.test(r.note), "the owner's show wasn't sent with all its acts: " + SENT.owner_post_show + " " + JSON.stringify(r));
    const sa = JSON.parse(SENT.act_post_show || "{}");
    must(r.actPicker && r.afCleared && JSON.stringify(sa.p_more)===JSON.stringify([r.a[1]]), "the act's form didn't send the other act: " + SENT.act_post_show + " " + JSON.stringify(r));
    await page.evaluate(()=>{ setAcct(null); s.owner = {}; s.aown = {}; s.note = null; s.manage = null; s.dp = ""; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Owner verification codes: enter a code on a business page, and Admin → Owner codes", async()=>{
    await fresh();
    const k = await page.evaluate(()=>{ loadClaims = async()=>{}; /* the real one would read this pretend account's claims from the live database */ const k = Object.keys(bars).find(x=>!bars[x].claimedBy); setAcct({id:"00000000-0000-0000-0000-0000000000ab", name:"Tester", owner:{}, aown:{}, town:{}}); s.acct.username = "Tester"; s.beta = {required:true, ok:true}; s.view = "bar"; s.id = k; s.stack = []; render(false); return k; });
    await page.click('[data-own="claim"]'); await page.waitForTimeout(300);
    must(/I have a verification code|Have a verification code\?/.test(await text()) && /Need a code\? Tell us how/.test(await text()), "the claim pop-up didn't open with both a code box and the apply form");
    await page.click('[data-clf="apply"]'); await page.waitForTimeout(200);
    must(/tick at least one way/.test(await text()), "applying with nothing ticked wasn't stopped");
    await page.check('[data-clf-how="phone"]'); await page.check('[data-clf-how="other"]'); await page.click('[data-clf="apply"]'); await page.waitForTimeout(200);
    must(/explain in the box/.test(await text()), "Something else without a note wasn't stopped");
    await page.fill('#clf-note', "I'm the manager"); FAKE_RPC.apply_claim = "pending"; await page.click('[data-clf="apply"]'); await page.waitForTimeout(500);
    const ap = JSON.parse(SENT.apply_claim || "{}");
    must(ap.p_target===k && ap.p_how.join()==="phone,other" && ap.p_note==="I'm the manager", "the request wasn't sent with the chosen ways: " + SENT.apply_claim);
    must(/Request sent/.test(await text()) && await page.evaluate(k=>s.owner[k]==="pending" && !s.claimF, k), "sending didn't mark the claim as waiting");
    await page.evaluate(()=>{ s.note = null; render(true); });
    await page.click('[data-own="claim"]'); await page.waitForTimeout(300);
    await page.fill('[data-clf-in="code"]', "owner-wrong1");
    await page.click('[data-clf="code"]'); await page.waitForTimeout(500);
    must(/That code isn’t right/.test(await text()), "a wrong code didn't show a friendly message");
    must(JSON.parse(SENT.use_owner_code).p_target===k && JSON.parse(SENT.use_owner_code).p_kind==="venue", "the code wasn't sent for this bar");
    FAKE_RPC.use_owner_code = "verified";
    await page.fill('[data-clf-in="code"]', "OWNER-K7QPMX"); await page.click('[data-clf="code"]'); await page.waitForTimeout(600);
    const t2 = await text();
    must(/You’re verified/.test(t2) && await page.evaluate(k=>s.owner[k]==="verified" && bars[k].claimedBy===s.acct.id, k), "a right code didn't verify the owner");
    must(!/I have a verification code/.test(t2) && !/Own this business\?/.test(t2), "the claim box should go away after verifying");
    FAKE_RPC.use_owner_code = "bad_code";
    await page.evaluate(()=>{ s.note = null; s.acct.admin = true; s.tab = "admin"; s.view = null; s.adm.sub = "owner"; s.adm.oc = null; render(false); loadAdmOwner(); });
    await page.waitForTimeout(600);
    let t = await text();
    must(/How it works/.test(t) && /OWNER-AB3CDE/.test(t) && /Waiting to be used/.test(t) && /Used by SamTheMan/.test(t), "Admin → Owner codes didn't list the codes");
    const nm = await page.evaluate(k=>bars[k].name, k);
    await page.fill('#oc-q', nm.slice(0, 5)); await page.waitForTimeout(300);
    await page.click(`[data-ocpick="venue:${k}"]`); await page.fill('#oc-note', "Phoned them");
    await page.click('[data-oc="make"]'); await page.waitForTimeout(600);
    must(/OWNER-K7QPMX/.test(await text()), "making a code didn't show it");
    must(JSON.parse(SENT.admin_owner_code).p_target===k && JSON.parse(SENT.admin_owner_code).p_note==="Phoned them", "the code wasn't made for the chosen bar");
  });

  await check("Get the app: header button for signed-in visitors opens the install guide", async()=>{
    await fresh();
    must(!(await page.$('[data-getapp]')), "Get the app shouldn't show before signing in");
    await page.evaluate(()=>{ s.note = null; setAcct({id:"00000000-0000-0000-0000-0000000000ac", name:"T", owner:{}, aown:{}, town:{}}); s.acct.username = "Tester"; s.acct.needUsername = false; s.beta = {required:true, ok:true}; s.pushAsk = "off"; s.demo = {age_band:"na",gender:"na",lives:"na"}; render(false); });
    await openMenu(); await page.click('[data-getapp]'); await until(()=>/Get the Cyprus Nights app/.test(document.body.innerText) && /version \d/.test(document.body.innerText), "the install guide didn't open with its version");
    const t = await text();
    must(/Get the Cyprus Nights app/.test(t) && /Google Play/.test(t) && /Install anyway/.test(t) && /Uninstall it first, just this once/.test(t) && /test almost everything right here on the website/.test(t), "the install guide is incomplete");
    const latest = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "public", "app", "latest.json"), "utf8")).versionName; // not a fixed number, so a new app version doesn't break this check
    must(t.includes("version " + latest), "the guide should name the latest version from latest.json (" + latest + ")");
    must(await page.$eval('a[href$="cyprus-nights.apk"]', a=>a.hasAttribute("download")), "the download link is missing");
  });

  await check("Celebrations: confetti and a Level up message, and the sounds setting", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{ const wait = ms=>new Promise(x=>setTimeout(x, ms));
      localStorage.removeItem("cn-lvl-00000000-0000-0000-0000-0000000000ad");
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"T", owner:{}, aown:{}, town:{}}); s.acct.username = "Tester"; s.acct.needUsername = false; s.beta = {required:true, ok:true}; s.pushAsk = "off"; s.demo = {age_band:"na",gender:"na",lives:"na"};
      s.pp = {unlocked:{}, progress:{}, stamps:[], points:0, earned:0, history:[], badges:[], owned:[]}; render(true);
      fxBusy = false; fxLastBurst = 0; s.pp = Object.assign({}, s.pp, {earned:400}); render(true); await wait(500);
      const out = {lvl:s.note==="levelUp" && /Level up/.test(document.body.textContent), canvas:!!document.querySelector("canvas[aria-hidden]")};
      s.note = null; document.querySelectorAll("canvas[aria-hidden]").forEach(c=>c.remove()); fxBusy = false; fxLastBurst = 0;
      s.achNew = ["triple"]; render(true); await wait(400); out.ach = !!document.querySelector("canvas[aria-hidden]");
      document.querySelectorAll("canvas[aria-hidden]").forEach(c=>c.remove()); fxBusy = false; fxLastBurst = 0;
      fxConfetti("gold", ["🏆","🤝"], 500); fxConfetti("gold", ["🏆"], 500); out.one = document.querySelectorAll("canvas[aria-hidden]").length <= 1;
      s.achNew = null; s.view = "settings"; render(false); return out; });
    must(r.one, "two confetti bursts ran at the same time");
    must(r.lvl, "levelling up didn't show the Level up message");
    must(r.canvas && r.ach, "confetti didn't appear");
    must(/Sounds and vibration/.test(await text()), "the account page is missing the sounds setting");
    await page.evaluate(()=>{ s.fold = s.fold || {}; s.fold["acct:fx"] = true; render(true); });
    await page.click('[data-fxset="sound"]');
    must(await page.evaluate(()=>localStorage.getItem("cn-sound")==="off" && FX.sound===false), "turning sounds off didn't stick");
    await page.click('[data-fxset="sound"]');
  });

  await check("Leaderboards for people, bars and acts, linked to the map's area; Bar of the Month per district", async()=>{
    await fresh();
    await page.evaluate(()=>{ s.dist = "Paphos"; s.view = null; s.tab = "map"; render(false); });
    const loaded = msg => until(()=>!!s.lb.data, msg);
    await tap('[data-lb="area"]'); await loaded("the bars leaderboard didn't load");
    let t = await text();
    must(/Leaderboards/.test(t) && /Ranked by/.test(t) && /Showing bars and tavernas in Paphos/.test(t), "the bars leaderboard didn't open for the map's district");
    must(!/couldn’t be loaded/.test(t), "the bars leaderboard failed to load");
    await pick('[data-lbm]', 'followers'); await loaded("changing the stat didn't reload the leaderboard");
    must(await page.evaluate(()=>s.lb.metric.venue==="followers" && !s.lb.data.err), "changing the stat gave an error");
    await tap('[data-lb="all"]'); await loaded("All time didn't load");
    must(/Followers/.test(await text()) && await page.evaluate(()=>s.lb.period==="all"), "All time didn't work");
    await tap('[data-lbk="act"]'); await loaded("the acts leaderboard didn't load");
    t = await text();
    must(/acts that played at bars in/.test(t) && !/couldn’t be loaded/.test(t), "the acts leaderboard didn't load");
    await tap('[data-lbk="member"]'); await loaded("the people leaderboard didn't load");
    must(/Points earned from verified visits/.test(await text()), "the people leaderboard is missing");
    const bom = await page.evaluate(()=>{ s.bom = {month:"2026-12-01", top:[], winners:[{m:"2026-11-01", v:TBAR, n:4, d:"Paphos"}]}; s.bomD = "Paphos"; return bomView(); });
    must(/Last winner in Paphos/.test(bom) && /3 free votes per district/.test(bom), "Bar of the Month isn't per district");
  });

  await check("Messages between friends: list, history, send and the notification", async()=>{
    // Every step waits for what it should bring: the page redraws whenever a list arrives, so fixed waits miss now and then
    const says = (re, msg)=>until(q=>new RegExp(q).test(document.body.innerText), msg, re);
    await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}}); s.acct.username = "SmokeTester";
      s.friends = {friends:[{name:"Pal"}], incoming:[], sent:[]}; s.convos = null; s.view = "acct"; s.fold["acct:friends"] = true; render(false); });
    await until(()=>{ const t = document.body.innerText; return /💬 Message/.test(t) && /Messages/.test(t) && /1 new/.test(t) && /Out tonight\?/.test(t); }, "the friends card didn't show the message button and conversations");
    await tap('.fr-msg[data-chat="Pal"]');
    await until(()=>{ const t = document.body.innerText; return /Out tonight\?/.test(t) && /Meeting Bar at 9/.test(t) && !!document.getElementById("chat-in"); }, "the chat didn't open with its history");
    await page.fill("#chat-in", "See you there"); await page.press("#chat-in", "Enter"); // the box keeps the focus, and has to be empty afterwards
    await until(()=>/See you there/.test(document.querySelector(".chat-log")?.innerText || "") && document.getElementById("chat-in").value==="", "sending a message didn't work");
    must(JSON.parse(SENT.send_friend_message).p_body==="See you there", "the message sent isn't the one typed");
    await tap('[data-chatdel="ask"][data-v="1"]'); await says("Delete for you\\?", "deleting a message didn't ask first");
    await tap('[data-chatdel="go"][data-v="1"]');
    await until(()=>!/Out tonight\?/.test(document.querySelector(".chat-log")?.innerText ?? "Out tonight?"), "a received message couldn't be deleted");
    must(JSON.parse(SENT.delete_friend_message).p_id===1, "the wrong message was deleted");
    await tap('[data-chatdel="askall"]'); await page.waitForSelector('[data-chatdel="all"]');
    await tap('[data-chatdel="all"]'); await says("No messages yet", "the whole chat couldn't be deleted");
    must(JSON.parse(SENT.delete_friend_chat).p_name==="Pal", "the wrong chat was deleted");
    await tap('.chat-card [data-chatclose]:not([data-member])'); await until(()=>!s.chat, "the chat didn't close");
    await page.evaluate(()=>{ s.vnotes = [{id:"nm1", kind:"friend_message", member:"Pal", body:"💬 Pal: Out tonight?"}]; s.view = null; render(false); });
    must(!!(await page.$('[data-vn="chat"][data-id="nm1"]')), "the message notification has no Read and reply button");
    await page.evaluate(()=>{ window.__from = sb.from; sb.from = n=>n==="notifications" ? {update:()=>({eq:async()=>({})})} : window.__from.call(sb, n); });
    await tap('[data-vn="chat"][data-id="nm1"]'); await until(()=>s.chat && s.chat.name==="Pal", "Read and reply didn't open the chat");
    await page.evaluate(()=>{ sb.from = window.__from; });
    await page.evaluate(()=>{ s.chat = null; s.vnotes = []; s.vpop = null; s.friends = null; s.convos = null; s.acct = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Blocking a member: asked first, their reviews left out, no friend button, listed under Friends, and undone", async()=>{
    const k = await page.evaluate(()=>{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{}, aown:{}, town:{}}); s.acct.username = "SmokeTester"; s.blocks = [];
      const k = BAR_KEYS.find(x=>!bars[x].test), rv = (id, user, text)=>({id, kind:"venue", key:k, bar:k, date:addDays(nightOf(), -3), h:21, m:0, dur:60, auto:true, slot:0, rating:4, aspects:null, text, user, ts:Date.now() - 864e5, edited:false, rater:id});
      window.__rev = reviews.length; reviews.push(rv("bl-1", "Pest", "Written by Pest"), rv("bl-2", "Pal", "Written by <i>Pal</i>")); _ri.n = -1;
      s.member = {name:"Pest", data:{name:"Pest", earned:10, bars:1, unlocked:{}, badges:[], reps:{}}, fs:{friend:true, friends:1}}; s.stack = [{tab:"map", view:null, id:null}]; s.view = "member"; s.id = "Pest"; s.friends = {friends:[{name:"Pest"}], incoming:[], sent:[]}; render(false); return k; });
    await page.click('[data-blk="ask"]'); await page.waitForTimeout(150);
    must(/Block Pest\?/.test(await text()) && /They won’t be told/.test(await text()) && !SENT.member_block, "Block didn't ask first and say what it does");
    await page.click('[data-blk="no"]'); await page.waitForTimeout(100);
    must(!(await page.$('[data-blk="yes"]')), "Cancel didn't close the question");
    await page.click('[data-blk="ask"]'); await page.click('[data-blk="yes"]'); await page.waitForTimeout(400);
    must(JSON.parse(SENT.member_block).p_name==="Pest" && JSON.parse(SENT.member_block).p_on===true, "the block wasn't sent");
    must(/Pest is blocked/.test(await text()), "no message after blocking");
    await page.evaluate(()=>{ s.note = ""; s.member = {name:"Pest", data:{name:"Pest", hidden:true}, fs:{blocked:true}}; render(true); });
    must(/You’ve blocked Pest/.test(await text()) && !!(await page.$('[data-blk="un"]')) && !(await page.$('[data-mfriend="add"]')), "a blocked member's page doesn't say so, or still offers to add them");
    const t = await page.evaluate(k=>{ s.view = "bar"; s.id = k; s.ptab = "reviews"; s.wd = null; s.t0 = 0; s.t1 = 48; render(false); const a = app.innerText; s.allRev = {kind:"venue", key:k, who:"all"}; const b = allRevHtml(); s.allRev = null; return [a, b, app.querySelector("#revlist i") ? 1 : 0]; }, k);
    must(!/Written by Pest/.test(t[0] + t[1]) && /Written by <i>Pal/.test(t[0]) && !t[2] && /Not shown: 1 review by someone you’ve blocked/.test(t[0]) && /Not shown: 1 review/.test(t[1]), "a blocked member's review still shows, or it isn't said that one is left out");
    const ap = await page.evaluate(()=>{ const a = acts.find(x=>!x.removed), k = BAR_KEYS.find(x=>!bars[x].test); reviews.forEach(r=>{ if(/^bl-/.test(r.id)){ r.kind = "act"; r.key = a.id; r.bar = k; } }); _ri.n = -1; const h = actRatingsCard(a.id); return h; });
    must(!/Written by Pest/.test(ap) && /Written by &lt;i&gt;Pal/.test(ap) && /Not shown: 1 review/.test(ap), "an act's reviews show a blocked member's, or print a review as page code");
    await page.evaluate(()=>{ reviews.length = window.__rev; _ri.n = -1; s.friends = {friends:[], incoming:[], sent:[]}; s.convos = []; s.view = "acct"; s.id = null; s.fold["acct:friends"] = true; s.fold.blocks = true; render(false); });
    must(/People you’ve blocked \(1\)/.test(await text()), "the Friends card doesn't list blocked people");
    await page.click('[data-blk="un"]'); await page.waitForTimeout(400);
    must(JSON.parse(SENT.member_block).p_on===false && /Pest is unblocked/.test(await text()) && await page.evaluate(()=>!s.blocks.length), "unblocking didn't work");
    await page.evaluate(()=>{ s.note = ""; s.member = null; s.vnotes = []; s.friends = null; s.convos = null; s.acct = null; s.blocks = null; s.ptab = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Tapping a badge, award or banner explains it", async()=>{
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "map"; render(false); });
    const r = await page.evaluate(async()=>{ const wait = ms=>new Promise(x=>setTimeout(x, ms)), out = {};
      const tryOne = async html=>{ const d = document.createElement("div"); d.innerHTML = html; document.body.appendChild(d); d.querySelector("[data-bi]").click(); await wait(150); const txt = (document.querySelector("#bi-h") || {}).textContent + " | " + ((document.querySelector("#bi-h") || {}).parentElement || {}).textContent; s.bi = null; render(true); d.remove(); return txt; };
      out.member = await tryOne(extraBadges(["triple"], {triple:[3, "2026-12-05"]}));
      out.biz = await tryOne(`<ul>${bizBanner("flames", {v_busy10:[12, "2026-12-05"]}, false, "venue")}</ul>`);
      const code = Object.keys(BIZ_ACH_BY)[0]; out.award = await tryOne(`<span class="tag"${biA("b", code, [2, "2026-12-01"])}>x</span>`);
      out.level = await tryOne(extraBadges(["lvl:5"], {}));
      return out; });
    must(/Triple Threat/.test(r.member) && /How it’s earned/.test(r.member) && /Earned 3 times/.test(r.member), "a member badge didn't explain itself: " + r.member);
    must(/Busy Night banner/.test(r.biz) && /Earned 12 times/.test(r.biz), "a banner didn't explain itself: " + r.biz);
    must(/How it’s earned/.test(r.award) && /Earned 2 times/.test(r.award), "a bar or act award didn't explain itself: " + r.award);
    must(/Level 5/.test(r.level) && /level badge/.test(r.level), "a level badge didn't explain itself: " + r.level);
  });

  await check("Admin: manage a bar or act (points, reset, owner, remove, freeze)", async()=>{
    FAKE_RPC.admin_biz = { kind:"venue", id:"meeting", name:"The Meeting Bar", district:"Paphos", hidden:false, test:false, owner:"BarBoss", owner_id:"o1", pending_claims:1,
      balance:340, earned:500, level:4, achievements:6, owned:["fr_gold"], hold:null, followers:12, reviews:5, shows_30:3,
      recent:[{a:50, r:"adjust", ref:"admin:x:Missed check-ins", t:"2026-12-10T10:00:00Z"}], log:[{t:"2026-12-10T10:00:00Z", l:"The Meeting Bar · +50 points", a:"admin_biz_points"}] };
    FAKE_RPC.admin_biz_points = 390; FAKE_RPC.admin_biz_recheck = 2; FAKE_RPC.admin_biz_hide = true; FAKE_RPC.admin_biz_owner = "set";
    await fresh();
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.pushAsk = "off"; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "bizadm"; render(false); });
    await page.waitForTimeout(300); await calm();
    if(!(await page.$("#bz-q"))) throw new Error("no search box: " + await page.evaluate(()=>{ try { return s.tab + " " + s.adm.sub + " " + adminBizToolsHtml().slice(0, 200); } catch(e){ return "ERR " + e.message; } }) + " / " + (await text()).slice(300, 900));
    await page.fill("#bz-q", "Meet"); await page.waitForTimeout(200);
    must(!!(await page.$('[data-bz-open="venue:meeting"]')), "searching for a bar didn't list it");
    await calm(); await page.click('[data-bz-open="venue:meeting"]'); await page.waitForTimeout(400);
    let t = await text();
    must(/Level 4/.test(t) && /340 to spend/.test(t) && /BarBoss/.test(t) && /1 claim waiting/.test(t) && /Adjusted by the team · Missed check-ins/.test(await page.content()) && /Remove from the map/.test(t) && /Freeze it/.test(t), "the bar's admin card is wrong: " + t.slice(t.indexOf("Find a bar"), t.indexOf("Find a bar") + 900));
    await page.fill("#bz-amt", "50"); await calm(); await page.click('[data-bz-act="adjust"]'); await page.waitForTimeout(200);
    must(/Add a short reason/.test(await text()), "adjusting without a reason should ask for one");
    await page.fill("#bz-why", "Missed check-ins"); await page.check('[data-bz-kind="spend"]'); await calm(); await page.click('[data-bz-act="adjust"]'); await page.waitForTimeout(500);
    must(SENT.admin_biz_points && JSON.parse(SENT.admin_biz_points).p_amount===50 && JSON.parse(SENT.admin_biz_points).p_spend_only===true && JSON.parse(SENT.admin_biz_points).p_kind==="venue", "the points change wasn't sent right");
    await page.evaluate(()=>{ s.note = null; render(true); }); await calm();
    await page.click('[data-bz-act="recheck"]'); await page.waitForTimeout(500);
    must(/Found 2 achievements/.test(await text()), "re-checking achievements didn't report");
    await page.evaluate(()=>{ s.note = null; render(true); }); await calm();
    await page.click('[data-bz-act="ask:fresh"]'); await page.waitForTimeout(200);
    must(/Start it from zero\?/.test(await text()) && /can’t be undone/.test(await text()), "the start-from-zero warning is missing");
    await calm(); await page.click('[data-bz-act="noconfirm"]'); await page.waitForTimeout(150);
    must(!(await page.$('[data-bz-act^="hide:"]')), "the old Hide it button is still there");
    await calm(); await page.click('[data-rmv="remove"]'); await page.waitForTimeout(500);
    must(SENT.admin_remove_profile && JSON.parse(SENT.admin_remove_profile).p_target, "removing from the admin profile tools wasn't sent");
    await page.evaluate(()=>{ s.note = null; render(true); }); await calm();
    await page.evaluate(()=>{ document.querySelectorAll("details").forEach(d=>d.open = true); });
    await page.fill("#bz-own", "EmmaSiobhan"); await calm(); await page.click('[data-bz-act="setowner"]'); await page.waitForTimeout(500);
    must(SENT.admin_biz_owner && JSON.parse(SENT.admin_biz_owner).p_action==="set" && JSON.parse(SENT.admin_biz_owner).p_name==="EmmaSiobhan", "setting the owner wasn't sent");
    await page.evaluate(()=>{ s.note = null; render(true); });
  });

  await check("Admin dev notes: add, filter by tag, mark done and copy for Claude", async()=>{
    FAKE_RPC.admin_dev_notes = [
      { id: 1, body: "Map pins overlap at Kato Paphos", tag: "fix", status: "todo", urgency: 3, link_kind: "venue", link_id: "meeting", link_label: "The Meeting Bar", by: "CyprusNights", at: "2026-12-11T10:00:00Z", upd: "2026-12-11T10:00:00Z" },
      { id: 2, body: "Badge for 100 reviews", tag: "idea", status: "todo", urgency: 1, by: "CyprusNights", at: "2026-12-10T10:00:00Z", upd: "2026-12-10T10:00:00Z" },
      { id: 3, body: "Old banner", tag: "remove", status: "done", urgency: 2, by: "CyprusNights", at: "2026-12-01T10:00:00Z", upd: "2026-12-02T10:00:00Z" }];
    FAKE_RPC.admin_dev_note_save = 4; FAKE_RPC.admin_dev_note_status = true;
    await fresh();
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.pushAsk = "off"; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "overview"; render(false); });
    await page.waitForTimeout(300); await calm();
    await page.evaluate(()=>{ document.querySelector("details.adm-all").open = true; });
    await page.click('[data-adm-tab="devnotes"]'); await page.waitForTimeout(500); await calm();
    let t = await text();
    must(/2 open/.test(t) && /Map pins overlap/.test(t) && /Badge for 100 reviews/.test(t) && !/Old banner/.test(t) && /The Meeting Bar/.test(t), "the open notes list is wrong");
    await page.click('[data-dn="tag"][data-v="idea"]'); await page.waitForTimeout(150);
    t = await text(); must(/Badge for 100 reviews/.test(t) && !/Map pins overlap/.test(t), "filtering by tag didn't work");
    await page.click('[data-dn="tag"][data-v="all"]'); await page.click('[data-dn="show"][data-v="done"]'); await page.waitForTimeout(150);
    must(/Old banner/.test(await text()), "the Done filter didn't show finished notes");
    await page.click('[data-dn="show"][data-v="open"]'); await page.waitForTimeout(150);
    await page.click('[data-dn="new"]'); await page.waitForTimeout(150);
    await page.click('[data-dn="save"]'); await page.waitForTimeout(150);
    must(/Write the note first/.test(await text()), "saving an empty note should ask for text");
    await page.fill("#dn-body", "Add an act photo gallery"); await page.check('[data-dn-set="tag"][value="add"]'); await page.check('[data-dn-set="urgency"][value="3"]');
    await page.selectOption("#dn-lk", "act"); await page.waitForTimeout(150);
    await page.fill("#dn-q", "a"); await page.waitForTimeout(100); await page.fill("#dn-q", await page.evaluate(()=>unesc(acts[0].name).slice(0, 4))); await page.waitForTimeout(200);
    await page.click('[data-dn="link"]'); await page.waitForTimeout(150);
    await page.click('[data-dn="save"]'); await page.waitForTimeout(400);
    const sv = JSON.parse(SENT.admin_dev_note_save || "{}");
    must(sv.p_body==="Add an act photo gallery" && sv.p_tag==="add" && sv.p_urgency===3 && sv.p_link_kind==="act" && !!sv.p_link_id, "the new note wasn't saved right: " + SENT.admin_dev_note_save);
    await page.click('[data-dn="st"][data-id="1"][data-v="done"]'); await page.waitForTimeout(300);
    must(JSON.parse(SENT.admin_dev_note_status || "{}").p_status==="done", "marking done wasn't sent");
    await page.evaluate(()=>{ s.dn.copied = false; navigator.clipboard.writeText = async txt=>{ window.__copied = txt; }; });
    await page.click('[data-dn="copy"]'); await page.waitForTimeout(200);
    const copied = await page.evaluate(()=>window.__copied || "");
    must(/development notes \(2\)/.test(copied) && /\[Fix, Urgent, To do\] About bar “The Meeting Bar”: Map pins overlap/.test(copied) && /Copied!/.test(await text()), "Copy for Claude gave the wrong text: " + copied);
  });

  await check("Admin stats: tiles, growth charts with tables, busiest bars and period switch", async()=>{
    const tr = []; for(let i = 29; i >= 0; i--){ const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); tr.push({day:d, signups:i===3 ? 2 : 0, checkins:i % 5 ? 1 : 3, devices:i < 2 ? 4 : 0}); }
    FAKE_RPC.admin_stats = { days:30, people:{members:40, named:38, new:12, beta_in:30, active_1:5, active_7:14, active_30:25, push:20},
      activity:{checkins:64, stays:40, auto_stays:12, reviews:9, messages:31, views:410}, business:{owners:6, owned_bars:4, owned_acts:2, claims_waiting:1, bars:106, acts:19, shows_ahead:113},
      points:{given:2150, spent:500, biz_given:900, biz_spent:120}, top_bars:[{name:"The Meeting Bar", district:"Paphos", n:22}, {name:"Baracas", district:"Paphos", n:9}],
      districts:[{district:"Paphos", n:50}, {district:"Limassol", n:14}], hours:{"21":10, "22":30, "0":12}, devices:{app_7:6, web_7:20, today:4, week:26, new_7:17, ret_7:9, all_time:131, since:"2026-12-12"},
      beta:{codes:3, used:30}, health:{errors_7:2, reports_open:1, flags_open:0}, trend:tr };
    await fresh();
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.pushAsk = "off"; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "overview"; render(false); });
    await page.waitForTimeout(300); await calm();
    await page.evaluate(()=>{ document.querySelector("details.adm-all").open = true; });
    await page.click('[data-adm-tab="stats"]'); await page.waitForTimeout(600); await calm();
    let t = await text();
    must(/40\s*members/.test(t) && /14\s*active this week/.test(t) && /63% of check-ins/.test(t) && /Check-ins, last 30 days: \d+ in all/.test(t) && /opened the Android app/.test(t) && /app errors/.test(t), "the stats page is missing numbers: " + t.slice(t.indexOf("People"), t.indexOf("People") + 600));
    must(/26\s*last 7 days/.test(t) && /17\s*new\b/.test(t) && /9\s*returning/.test(t) && /131\s*in all/.test(t) && t.indexOf("👀 Visitors") < t.indexOf("👥 People"), "the visitors aren't at the top of the stats: " + t.slice(t.indexOf("Visitors") - 200, t.indexOf("Visitors") + 500));
    if(process.env.SHOT) await (await page.$('details[data-fold="ast:visitors"]')).screenshot({path:process.env.SHOT});
    must(await page.evaluate(()=>document.querySelectorAll(".ast-fig svg[role=img]").length===3 && document.querySelectorAll(".ast-tbl").length===3), "the growth charts or their tables are missing");
    await page.evaluate(()=>{ document.querySelector('details[data-fold="ast:where"]').open = true; });
    must(/The Meeting Bar/.test(await text()) && /22:00/.test(await text()), "busiest bars or hours missing");
    await page.click('[data-ast="7"]'); await page.waitForTimeout(400);
    must(JSON.parse(SENT.admin_stats || "{}").p_days===7, "switching the period didn't reload the stats");
    // a browser driven by a program isn't a visitor; anyone else is, once a day
    const opens = auto => page.evaluate(auto=>{ Object.defineProperty(navigator, "webdriver", {value:auto, configurable:true}); localStorage.removeItem("cn-open");
      const real = sb.rpc, sent = []; sb.rpc = fn=>{ sent.push(fn); return Promise.resolve({}); }; try{ logOpen(); logOpen(); }finally{ sb.rpc = real; } return sent.join(); }, auto);
    must(await opens(true)==="" && await opens(false)==="log_open", "a test browser counts as a visitor, or a real one doesn't");
  });

  await check("Admin settings: feature switches, prices, achievement points, texts, downloads, undo and district messages", async()=>{
    FAKE_RPC.admin_price_list = { member:[{item:"tagline", price:300}, {item:"name:gold", price:150}], business:[{item:"venue:slot:2", price:300}] };
    FAKE_RPC.admin_set_setting = {};
    FAKE_RPC.admin_export = [{display_name:"Pal", joined:"2026-12-01", points_earned:55, hold:null}, {display_name:"=cmd", joined:"2026-12-02", points_earned:0, hold:"frozen"}];
    FAKE_RPC.admin_undo = "admin_set_setting"; FAKE_RPC.admin_send_message = 7;
    FAKE_RPC.admin_activity = [{id:91, at:new Date().toISOString(), who:"CyprusNights", action:"admin_set_setting", label:"Changed feature switches", args:{p_key:"features"}, undone:null},
      {id:90, at:new Date().toISOString(), who:"CyprusNights", action:"admin_approve_claim", label:"x", args:{}, undone:null}];
    await fresh();
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.pushAsk = "off"; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "overview"; render(false); });
    await page.waitForTimeout(300); await calm();
    await page.evaluate(()=>{ document.querySelector("details.adm-all").open = true; });
    await page.click('[data-adm-tab="settings"]'); await page.waitForTimeout(600); await calm();
    await page.uncheck('[data-aset-feat="messages"]'); await page.click('[data-aset="feats"]'); await page.waitForTimeout(400);
    let sv = JSON.parse(SENT.admin_set_setting || "{}");
    must(sv.p_key==="features" && sv.p_value.messages===false && !("shop" in sv.p_value), "switching messages off wasn't saved: " + SENT.admin_set_setting);
    must(await page.evaluate(()=>document.body.classList.contains("ft-off-messages") && !featOn("messages")), "the app didn't hide messages after switching them off");
    await page.evaluate(()=>{ s.note = null; render(true); document.querySelector('details[data-fold="aset:prices"]').open = true; });
    await page.fill('[data-aset-price="tagline"]', "450"); await page.click('[data-aset="prices"]'); await page.waitForTimeout(400);
    sv = JSON.parse(SENT.admin_set_setting || "{}");
    must(sv.p_key==="prices" && sv.p_value.tagline===450 && await page.evaluate(()=>priceOv("tagline", 300)===450), "the price change wasn't saved or used");
    await page.evaluate(()=>{ s.note = null; render(true); document.querySelector('details[data-fold="aset:ach"]').open = true; });
    await page.selectOption("#aset-ach", "triple"); await page.fill("#aset-achp", "40"); await page.click('[data-aset="ach"]'); await page.waitForTimeout(400);
    must(await page.evaluate(()=>achPts(ACH.triple)===40), "the achievement points override isn't used");
    await page.evaluate(()=>{ s.note = null; render(true); document.querySelector('details[data-fold="aset:texts"]').open = true; });
    await page.fill("#tx-earn_member", "Check in at a bar: 3\nWrite a review: 8"); await page.click('[data-aset="texts"]'); await page.waitForTimeout(400);
    must(await page.evaluate(()=>JSON.stringify(waysOv("earn_member", PT_WAYS))==='[["Check in at a bar","3"],["Write a review","8"]]'), "the earn-points text override isn't used");
    await page.evaluate(()=>{ s.note = null; s.adm.sub = "downloads"; render(true); window.__dl = null; const o = URL.createObjectURL; URL.createObjectURL = b=>{ b.text().then(x=>window.__dl = x); return o.call(URL, b); }; });
    await page.click('[data-export="members"]'); await page.waitForTimeout(600);
    const csv = await page.evaluate(()=>window.__dl || "");
    must(/display_name,joined,points_earned,hold/.test(csv) && /Pal,2026-12-01,55,/.test(csv) && /"'=cmd"/.test(csv), "the CSV download is wrong: " + csv);
    await page.evaluate(()=>{ s.note = null; s.adm.sub = "activity"; render(true); loadActivity(true); }); await page.waitForTimeout(500);
    must(!!(await page.$('[data-undo="91"]')) && !(await page.$('[data-undo="90"]')), "Undo should show only for changes that can be undone");
    await page.click('[data-undo="91"]'); await page.waitForTimeout(100); await page.click('[data-undo="91"]'); await page.waitForTimeout(400);
    must(JSON.parse(SENT.admin_undo || "{}").p_id===91, "undo wasn't sent");
    await page.evaluate(()=>{ s.note = null; s.adm.sub = "message"; render(true); });
    await page.click('[data-am-aud="district"]'); await page.waitForTimeout(150);
    await page.selectOption("#am-dist", "Limassol"); await page.fill("#am-body", "Quiz night tonight across Limassol"); await page.waitForTimeout(100);
    await page.click('[data-am="ask"]'); await page.waitForTimeout(150);
    must(/Send this to members in Limassol\?/.test(await text()), "the district message confirmation is wrong");
    await page.click('[data-am="send"]'); await page.waitForTimeout(400);
    sv = JSON.parse(SENT.admin_send_message || "{}");
    must(sv.p_audience==="district" && sv.p_username==="Limassol" && /Sent to 7 people/.test(await text()), "the district message wasn't sent right");
  });

  await check("Start again from zero: account page asks, waits, then a slide starts the account again", async()=>{
    FAKE_RPC.my_fresh_start = { visits: 2, reviews: 1, points: 55 };
    await fresh(); await signIn();
    await page.evaluate(()=>{ s.view = "settings"; s.stack = []; render(false); });
    await page.waitForTimeout(1500); await calm(); await page.click('details[data-fold="acct:fresh"] > summary'); await page.waitForTimeout(150);
    await page.click('[data-fresh="ask"]'); await page.waitForTimeout(150);
    must(/can’t be undone/.test(await text()) && !!(await page.$("#freshbtn[disabled]")) && !(await page.$("[data-freshslide]")), "it should warn and make you wait before the slide");
    await page.evaluate(()=>{ s.fresh.t0 = Date.now() - 11000; render(true); });
    must(!!(await page.$("[data-freshslide]")), "the slide didn't appear after the wait");
    const nav = page.waitForNavigation({ timeout: 8000 });
    await page.evaluate(()=>{ const r = document.querySelector("[data-freshslide]"); r.value = 100; r.dispatchEvent(new Event("input", {bubbles:true})); });
    await page.waitForTimeout(300);
    must(/Your account is brand new/.test(await text()) && SENT.my_fresh_start !== undefined, "the fresh start didn't run");
    await nav; await page.waitForFunction(()=>typeof DATA!=="undefined" && DATA==="ready", null, { timeout: 45000 });
  });

  await check("Automatic stay checking measures the distance to the right spot (not 300 km away)", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{
      const k = BAR_KEYS.find(x=>BPOS[x]), b = BPOS[k];
      s.track = {visit:"t", bar:k, start:Date.now(), conf:0, ping:0, close:0};
      trackLoc = {lat:b[1], lng:b[0] + 0.001, acc:10, at:Date.now(), mock:false}; // about 90 m east of the pin
      await trackTick(); const near = trackFarSince;
      trackLoc = {lat:b[1] + 0.01, lng:b[0], acc:10, at:Date.now(), mock:false}; // about 1.1 km north
      await trackTick(); const far = trackFarSince;
      s.track = null; trackLoc = null; trackFarSince = 0;
      return [near, far];
    });
    if(r[0]!==0) throw new Error("standing 90 m from the bar counted as having left");
    if(!r[1]) throw new Error("1 km away didn't count as having left");
  });
  await check("Guests are told how many deals there are, but the database never sends them what they are; signing in asks again", async()=>{
    const k = H.TBAR.key, day = await page.evaluate(()=>TODAY), end = await page.evaluate(()=>addDays(TODAY, 9));
    const slot = {venue_id:k, from_date:day, to_date:end, start_time:null, end_time:null, weekdays:null};
    const mine = ["my_visits", "my_reminders", "my_joined_plans"].filter(f=>!(f in FAKE_RPC)); mine.forEach(f=>{ FAKE_RPC[f] = []; }); // read when someone signs in
    FAKE_RPC.deals_teaser = [slot, {...slot, start_time:"03:01", end_time:"03:02"}];
    try{
      await fresh(); await until(()=>DEALSOK, "the deals never arrived");
      const g = await page.evaluate(k=>{ s.dist = "All"; s.tab = "deals"; s.view = null; render(false); const list = app.innerText; s.tab = "tonight"; render(false); const ev = app.innerText;
        return {as:DEALSOK, n:(DEALS[k] || []).length, places:Object.keys(DEALS).length, list, ev, card:dealsCard(k)}; }, k);
      must(g.as==="guest" && g.n===2 && g.places===1, "a guest's phone should get the number of deals from deals_teaser only: " + JSON.stringify([g.as, g.n, g.places]));
      must(/2 deals at 1 place here/.test(g.list) && /Sign in free to see the deals/.test(g.list), "the Deals list doesn't tell a guest how many deals there are");
      must(/Deals \(2\)/.test(g.ev) && /2 deals at 1 place here/.test(g.ev) && /Sign in free to see the deals/.test(g.ev), "Events doesn't tell a guest how many deals are on, or doesn't ask them to sign in");
      must(/has 2 deals/.test(g.card) && !/undefined|null/.test(g.list + g.ev + g.card), "a guest's bar page has the wrong number of deals, or prints a missing title");
      // signing in without the page opening afresh (the phone app): the text is asked for, and nothing half-known shows meanwhile
      const m = await page.evaluate(async([k, day, end])=>{
        const from = sb.from, sess = sb.auth.getSession; let go; const wait = new Promise(r=>go = r), q = {};
        ["select", "gte", "order"].forEach(f=>{ q[f] = ()=>q; }); q.range = async()=>{ await wait; return {data:[{id:"d1", venue_id:k, title:"Two for one", details:"", from_date:day, to_date:end, start_time:null, end_time:null, weekdays:null, source:"owner"}], error:null}; };
        sb.from = t=>t==="deals" ? q : from.call(sb, t); sb.auth.getSession = async()=>({data:{session:{user:{id:"x"}}}, error:null});
        try{ setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Test visitor", owner:{}, aown:{}, town:{}}); s.tab = "deals"; render(false); const before = app.innerText + dealsCard(k);
          const p = loadMine(); go(); await p; s.tab = "deals"; s.view = null; render(false); return {before, as:DEALSOK, after:app.innerText, card:dealsCard(k)}; }
        finally{ sb.from = from; sb.auth.getSession = sess; } }, [k, day, end]);
      must(/Loading the deals/.test(m.before) && !/undefined|null/.test(m.before), "right after signing in, the page shows deals it doesn't know yet: " + m.before.slice(-200));
      must(m.as==="member" && /Two for one/.test(m.after) && /Two for one/.test(m.card), "signing in didn't bring the full deals");
    } finally { [...mine, "deals_teaser"].forEach(f=>{ delete FAKE_RPC[f]; }); }
    errors.length = 0; await fresh();
  });
  await check("Deals: weekly repeats, the Deals list, deals from a published page, and the deal form doesn't set off Admin downloads", async()=>{
    await fresh();
    const k = await page.evaluate(()=>BAR_KEYS.find(x=>BPOS[x] && vis().includes(x)));
    const r = await page.evaluate(k=>{
      const dow = dowOf(TODAY), other = (dow + 3) % 7;
      for(const x of Object.keys(DEALS)) delete DEALS[x];   // the real database now has deals too; count only these test ones
      DEALS[k] = [
        {id:"w1", venue_id:k, title:"Happy hour", details:"", from_date:TODAY, to_date:addDays(TODAY, 365), start_time:"13:00", end_time:"17:00", weekdays:[dow], source:"owner"},
        {id:"w2", venue_id:k, title:"Quiz drinks", details:"", from_date:TODAY, to_date:addDays(TODAY, 365), start_time:null, end_time:null, weekdays:[other], source:"owner"},
        {id:"l1", venue_id:k, title:"Ladies night", details:"", from_date:TODAY, to_date:addDays(TODAY, 90), start_time:"21:00", end_time:"23:00", weekdays:[dow], source:"listing", source_url:"https://example.com/offers", source_label:"the bar’s website"}];
      const acct = s.acct; s.acct = null; s.tab = "deals"; s.view = null; render(false);
      const guest = document.getElementById("app").innerHTML, guestCard = dealsCard(k);
      // signed in: draw the list straight into a box, so no sign-in loading kicks off
      const box = document.createElement("div"); document.body.append(box);
      s.acct = acct || {id:"test-member"}; DEALSOK = "member"; box.innerHTML = dealsListView();
      const list = box.innerText, card = dealsCard(k);
      s.dlw = "week"; box.innerHTML = dealsListView(); const week = box.innerText; s.acct = acct; s.dlw = "today"; box.remove();
      return {guest, guestCard, on:dealOn(DEALS[k][0], TODAY), off:dealOn(DEALS[k][1], TODAY), when:dealWhen(DEALS[k][0]), list, week, card};
    }, k);
    must(/Sign in free to see the deals/.test(r.guest) && /free, always/.test(r.guest) && /data-acct="open"/.test(r.guest) && /2 deals/.test(r.guest) && !/Happy hour|Ladies night/.test(r.guest), "a guest should see a locked Deals screen with a count and a Sign in button, but no deal details");
    must(/has 3 deals/.test(r.guestCard) && /free/.test(r.guestCard) && /data-acct="open"/.test(r.guestCard) && !/Happy hour|Ladies night|data-perk/.test(r.guestCard), "a guest should see how many deals a bar has, but not what they are");
    must(r.on && !r.off, "a weekly deal isn't on only its own days");
    must(/^Every \w+, 13:00–17:00$/.test(r.when), "a weekly deal doesn't read like 'Every Thursday, 13:00–17:00': " + r.when);
    must(/Happy hour/.test(r.list) && /Ladies night/.test(r.list) && !/Quiz drinks/.test(r.list) && /From a published page/.test(r.list), "the Deals list for today is wrong");
    must(/Quiz drinks/.test(r.week), "Next 7 days doesn't include a deal later in the week");
    must(/href="https:\/\/example.com\/offers"/.test(r.card) && />Source</.test(r.card) && /check with them/.test(r.card) && !/data-perk="l1"/.test(r.card), "a deal from a published page should link its source and have no code button");
    must(/On again/.test(r.card) || /data-perk="w2"/.test(r.card) === false, "a weekly deal that isn't on today offers a code");
    // the owner's form: weekly, Thursday, and no Admin download set off by its fields
    await page.evaluate(k=>{ s.tab = "map"; s.view = null; s.dl = {title:"Happy hour", details:"", from:TODAY, to:"", timed:true, start:"13:00", end:"17:00", err:"", busy:false, weekly:false, days:[]};
      }, k);
    delete SENT.admin_export; delete SENT.post_deal;
    // draw the form and click inside it in one step, so a background redraw can't wipe it in between
    const tap = (sel) => page.evaluate(([k, sel])=>{ app.innerHTML = `<div id="dltest">${dealsTab(k)}</div>`; const el = document.querySelector(sel); if(!el) return false; el.click(); return true; }, [k, sel]);
    must(await tap('[data-dl="weekly"]'), "the deal form has no weekly box"); await page.waitForTimeout(100);
    must(!SENT.admin_export, "ticking a box on the deal form set off an Admin download");
    must(await page.evaluate(()=>s.dl.weekly), "ticking weekly didn't turn on the weekly repeat");
    must(await tap('button[data-dlday="4"]'), "the weekly repeat has no day buttons"); await page.waitForTimeout(100);
    must(await tap('[data-dla="post"]'), "the deal form has no Post button"); await page.waitForTimeout(400);
    const sent = JSON.parse(SENT.post_deal || "{}");
    must(JSON.stringify(sent.p_weekdays)==="[4]" && sent.p_start==="13:00" && sent.p_end==="17:00" && sent.p_to > sent.p_from, "posting a Thursday happy hour didn't send the day and times: " + SENT.post_deal);
    must(await page.evaluate(()=>/already on your page/.test(DLERR.same_deal || "")), "posting the same deal twice has no clear message");
    await page.evaluate(k=>{ delete DEALS[k]; s.tab = "map"; s.note = ""; render(false); }, k);
  });
  await check("Ratings: one person's several reviews of a place are averaged and count as one", async()=>{
    const r = await page.evaluate(()=>{ const a = agg([{id:"1", rater:"x", rating:5}, {id:"2", rater:"x", rating:1}, {id:"3", rater:"y", rating:4}, {id:"4", rating:2}]);
      const one = agg([{id:"1", rater:"x", rating:4}, {id:"2", rater:"x", rating:2}]); return {avg:a.avg, n:a.n, rv:a.reviews, txt:aggTxt(a), one:aggTxt(one), plain:aggTxt(agg([{id:"9", rating:3}]))}; });
    must(r.avg===3 && r.n===3 && r.rv===4, "the rating should be (3 + 4 + 2) / 3 people = 3: " + JSON.stringify(r));
    must(r.txt==="from 3 people (4 reviews)" && r.one==="from 1 person (2 reviews)" && r.plain==="from 1 review", "the rating wording is wrong: " + JSON.stringify(r));
  });
  await check("Venue owners can move their map pin, with a warning that it's where people check in", async()=>{
    await fresh();
    // read in the same step, because the page can redraw itself while its lists are still loading
    const [k, form] = await page.evaluate(()=>{ const k = BAR_KEYS.find(x=>BPOS[x] && !bars[x].test); startEdit("b:"+k, "bar", k); s.view = "bar"; s.id = k; app.innerHTML = `<div>${editForm("b:"+k, "bar")}</div>`; return [k, app.innerText]; /* "b:"+id is the key the real owner page uses */ });
    must(/where people check in/.test(form), "the profile editor doesn't warn that the pin is where people check in");
    delete SENT.set_venue_location;
    // the page can redraw itself after signing in, which drops the editor put in by hand above: put it back if so
    await page.evaluate(k=>{ if(!document.querySelector("[data-vloc]")) app.innerHTML = `<div>${editForm("b:"+k, "bar")}</div>`; document.querySelector("[data-vloc]").click(); }, k); await page.waitForTimeout(300);
    must(await page.evaluate(()=>s.pinning==="venue" && /Set location/.test(document.getElementById("app").innerText) && /This is where people check in/.test(document.getElementById("app").innerText)), "Set location didn't open the pin map");
    const want = await page.evaluate(()=>{ s.mv.cx += 0.001; return [toLat(s.mv.cy), toLng(s.mv.cx)]; });
    await page.evaluate(()=>document.querySelector('[data-pin="use"]').click()); await page.waitForTimeout(500);
    const sent = JSON.parse(SENT.set_venue_location || "{}");
    must(sent.p_venue===k && Math.abs(sent.p_lat - want[0]) < 1e-9 && Math.abs(sent.p_lng - want[1]) < 1e-9, "the new spot wasn't sent: " + SENT.set_venue_location);
    const r = await page.evaluate(k=>({pin:BPOS[k], pinning:s.pinning, view:s.view, id:s.id, t:document.getElementById("app").innerText}), k);
    must(Math.abs(r.pin[1] - want[0]) < 1e-9 && !r.pinning && r.view==="bar" && r.id===k && /Location saved/.test(r.t), "after saving, the pin didn't move or the page didn't come back: " + JSON.stringify({pin:r.pin, pinning:r.pinning, view:r.view}));
  });
  await check("The blue You marker stays where it was left, after a reload and a district change", async()=>{
    await fresh();
    await page.evaluate(()=>localStorage.setItem("cn-you", JSON.stringify({lat:34.9, lng:33.6})));
    await page.reload(); await page.waitForFunction(()=>typeof s!=="undefined" && s.user && typeof bars!=="undefined" && Object.keys(bars).length > 0, null, {timeout:45000});
    const u = await page.evaluate(()=>[s.user.lat, s.user.lng, !!s.youSet]);
    if(u[0]!==34.9 || u[1]!==33.6 || !u[2]) throw new Error("the saved marker position wasn't used: " + u);
    await page.evaluate(()=>{ const d = document.querySelector('[data-dist="Paphos"]'); if(d) d.click(); }); await calm();
    const v = await page.evaluate(()=>[s.user.lat, s.user.lng]);
    if(v[0]!==34.9 || v[1]!==33.6) throw new Error("picking a district moved a marker the person had placed: " + v);
  });
  await check("Pull down at the top of a page refreshes and comes back to the same page", async()=>{
    await fresh();
    const k = await page.evaluate(()=>{ const k = BAR_KEYS[0]; s.view = "bar"; s.id = k; s.stack = [{tab:"map", view:null, id:null}]; render(false); scrollTo(0,0); return k; });
    const fire = (type, y)=>page.evaluate(([type, y])=>{ const el = document.querySelector("#app h2, #app h1") || document.body;
      const t = new Touch({identifier:1, target:el, clientX:200, clientY:y});
      el.dispatchEvent(new TouchEvent(type, {touches: type==="touchend" ? [] : [t], changedTouches:[t], bubbles:true})); }, [type, y]);
    await fire("touchstart", 100); await fire("touchmove", 160);
    must(/Pull down to refresh/.test(await page.textContent("#ptr")), "the pull hint didn't show");
    await fire("touchmove", 330);
    must(/Let go to refresh/.test(await page.textContent("#ptr")), "the let-go hint didn't show");
    const nav = page.waitForNavigation(); await fire("touchend", 330); await nav;
    await page.waitForFunction(()=>typeof DATA!=="undefined" && DATA==="ready", null, { timeout: 45000 }); await page.waitForTimeout(400);
    const st = await page.evaluate(()=>[s.view, s.id, s.stack.length]);
    must(st[0]==="bar" && st[1]===k && st[2]===1, "after refreshing it didn't return to the same bar page: " + st.join(","));
  });

  // ---- 22 Dec 2026: the eight problems found in the full review. Each check is here so that problem can't come back unnoticed ----
  await check("Events, calendar and Deals include restaurants, cafés and places with no map pin, whatever is switched on on the map", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      const plainT = t => { const d = document.createElement("div"); d.innerHTML = t; return d.textContent; }, bad = [], day = nightOf(), out = {};
      // a hall with no pin yet and a restaurant, both with something on tonight
      addVenueRow({id:"zz-nopin", name:"ZZ No Pin Hall", area:"Tala", district:"Paphos", kind:"event_venue", lat:null, lng:null, hours:null, hours_lines:null, tags:[], links:null, tier:"C"});
      const rest = BAR_KEYS.find(k=>kindOf(k)==="restaurant" && bars[k].dist==="Paphos" && BPOS[k]);
      const like = events.find(e=>!e.fx && bars[e.bar]);
      for(const [id, bar, title] of [["zz1", "zz-nopin", "ZZ show at a hall with no pin"], ["zz2", rest, "ZZ show at a restaurant"]]) events.push({...like, id, _k:id, oid:undefined, date:day, bar, title, raw:"11:30pm", traw:"23:30", time:"11:30pm"});
      s.view = null; s.tab = "tonight"; s.day = day; s.limit = 5000;
      for(const dist of ["Paphos", "All"]) for(let i = 0; i < 3; i++){
        s.dist = dist; s.day = addDays(day, i); s.tnCal = true; if(s.tn) s.tn.over = true; render(false);
        const want = events.filter(e=>e.date===s.day && !e.fx && bars[e.bar] && !bars[e.bar].test && !bars[e.bar].removed && (dist==="All" || bars[e.bar].dist===dist));
        const txt = document.getElementById("app").textContent, gone = want.filter(e=>!txt.includes(plainT(e.title)));
        if(gone.length) bad.push(`${dist} ${s.day}: ${gone.length} of ${want.length} missing, such as “${gone[0].title}” (${gone[0].bar})`);
      }
      s.tnCal = false; s.dist = "Paphos"; s.view = "bar"; s.id = "zz-nopin"; render(false); out.page = document.getElementById("app").innerText;
      s.view = null; s.tab = "map"; render(false);
      return {...out, bad, rest};
    });
    must(r.rest, "no Paphos restaurant was found to test with");
    must(!r.bad.length, "shows are missing from the Events list: " + r.bad.join("; "));
    must(/ZZ No Pin Hall/.test(r.page) && /ZZ show at a hall with no pin/.test(r.page), "the page of a place with no map pin didn't open with its show");
  });
  await check("Hidden code can't run: review scores are cleaned, and the page refuses scripts that aren't ours", async()=>{
    const r = await page.evaluate(async()=>{
      window.__hit = []; const box = document.createElement("div"); document.body.append(box);
      box.innerHTML = `<img src="x:" onerror="__hit.push('picture')"><svg onload="__hit.push('drawing')"></svg><a id="zzjs" href="javascript:__hit.push('link')">x</a>`;
      document.getElementById("zzjs").click(); const sc = document.createElement("script"); sc.textContent = "__hit.push('script')"; document.body.append(sc);
      await new Promise(r=>setTimeout(r, 400)); box.remove(); sc.remove();
      const v = revFromRow({id:"00000000-0000-0000-0000-000000000001", kind:"venue", target_id:TBAR, venue_id:TBAR, rating:4, visit_date:nowIso(), created_at:new Date().toISOString(), body:"<b>hi</b>", shown_as:"name", author_name:"X",
        aspects:{music:"<img src=x onerror=1>", service:4, drinks:"3", price:99, evil:"<i>"}});
      return {ran:window.__hit, aspects:v.aspects, html:reviewHtml(v), policy:!!document.querySelector('meta[http-equiv="Content-Security-Policy"]')};
    });
    // the browser reports each refusal as an error on purpose
    const mine = /Content Security Policy|Refused to/i; errors.splice(0, errors.length, ...errors.filter(e=>!mine.test(e)));
    must(r.policy, "the page policy is missing from the page"); must(!r.ran.length, "planted code ran: " + r.ran.join(", "));
    must(!/<img|<i>|<b>hi/.test(r.html) && /Service 4/.test(r.html), "a review printed code, or lost its real scores: " + JSON.stringify(r.aspects));
  });
  await check("Every review counts, however many there are, and the same goes for photos, replies and matches", async()=>{
    const r = await page.evaluate(async()=>{
      const k = BAR_KEYS.find(x=>!bars[x].test), real = sb.from, rpcReal = sb.rpc, asked = {}, N = 2350, out = {};
      const id = i=>"00000000-0000-4000-8000-" + String(i).padStart(12, "0"), day = i=>new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString();
      const rows = {reviews:i=>({id:id(i), kind:"venue", target_id:k, venue_id:k, rating:i < 1350 ? 5 : 1, body:"", rater:"r" + i, visit_date:"2026-11-0" + (1 + i % 9), visit_minute:1260, visit_minutes:60, created_at:day(i)}),
        review_photos:i=>({id:id(i), review_id:id(i), path:"x", position:0}), review_replies:i=>({review_id:id(i), body:"Thanks", as_name:"Bar"}), review_flair:i=>({review_id:id(i), name:"", badges:[], reps:{}})};
      // the database's own habit: never more than 1,000 rows in one answer, whatever is asked for
      const fake = t=>{ const q = {}; ["select", "order", "gte", "lte", "eq", "in", "limit"].forEach(m=>{ q[m] = ()=>q; }); let a = 0, b = 999; q.range = (x, y)=>{ a = x; b = y; return q; };
        q.then = (ok, no)=>{ asked[t] = (asked[t] || 0) + 1; const l = []; for(let i = a; i <= Math.min(b, a + 999) && rows[t] && i < N; i++) l.push(rows[t](i)); return Promise.resolve({data:l, error:null}).then(ok, no); }; return q; };
      sb.from = t=>t in rows ? fake(t) : real.call(sb, t); sb.rpc = (f, a)=>f in rows ? fake(f) : rpcReal.call(sb, f, a);
      try{ await loadReviews(); const a = agg(vRev(k)); Object.assign(out, {n:vRev(k).length, avg:+a.avg.toFixed(2), newest:reviews[0].id===id(N - 1), photos:Object.keys(REV_PHOTOS).length, replies:Object.keys(REPLIES).length, badges:Object.keys(REV_BADGE).length, asked}); }
      finally{ sb.from = real; sb.rpc = rpcReal; }
      await loadReviews(); return out; });
    must(r.n===2350 && r.avg===3.3, "older reviews don't count: " + JSON.stringify(r)); // 1,350 fives and 1,000 ones; the newest 1,000 alone would say 1.0
    must(r.newest && r.photos===2350 && r.replies===2350 && r.badges===2350, "photos, replies or name badges stop at 1,000, or the order changed: " + JSON.stringify(r));
  });
  await check("One odd row can't stop the app: wrongly shaped opening hours are ignored, and a match's names print as plain text", async()=>{
    const r = await page.evaluate(async()=>{
      const out = {odd:[], marks:0}, id = "odd-hours", home = ()=>{ s.view = null; s.stack = []; s.tab = "map"; s.hmode = "bars"; s.dist = "All"; render(false); };
      const gone = ()=>{ [bars, taxis, HRS, BPOS, SHORT].forEach(o=>delete o[id]); [BAR_KEYS, TAXI_KEYS].forEach(l=>{ const i = l.indexOf(id); if(i >= 0) l.splice(i, 1); }); };
      const row = h=>({id, kind:"bar", name:"Odd Hours", district:"Paphos", area:"Paphos", lat:34.75, lng:32.42, hours:h}), week = [null,[600,1500],null,null,null,null,null];
      for(const h of [{a:1}, "abc", 5, [[540,1080]]]) for(const add of [addVenueRow, addTaxiRow]){
        try{ add(row(h)); home(); if(HRS[id] || openState(id, nowIso(), nowMin())!=="unknown") out.odd.push("kept " + JSON.stringify(h)); }catch(e){ out.odd.push(JSON.stringify(h) + " crashed: " + e.message); } gone(); }
      addVenueRow(row(week)); out.good = hasHours(id); gone();
      // a match somebody typed code into: the Sports tab, its page, a bar's page and the "Following" message
      for(let i = 0; i < 40 && !FIX.length; i++) await new Promise(r=>setTimeout(r, 250));
      const X = '<i data-odd="1">x</i>', sh = events.find(e=>e.fx && bars[e.bar] && FIX.some(f=>f.id===e.fx)), f = FIX.find(x=>x.id===sh.fx), was = Object.assign({}, f), look = w=>{ const n = document.querySelectorAll("[data-odd]").length; if(n) out.odd.push(w + ": " + n); };
      Object.assign(f, {competition:"Cup " + X, home:"A " + X, away:"B " + X, title:"A v B " + X, note:"Note " + X, kickoff:new Date(Date.now() + 36e5).toISOString()});
      s.tab = "sports"; s.view = null; s.dist = "All"; s.spt.when = "all"; s.spt.sport = ""; render(false); out.shown = app.innerText.includes("Cup <i"); look("Sports tab");
      openFixture(f.id); look("match page"); s.view = "bar"; s.id = sh.bar; render(false); look("bar page");
      toolNote("Following " + esc(f.home), ""); s.view = "fixture"; s.id = f.id; setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.spt.teams = new Set(); s.note = ""; render(false);
      const real = sb.from; sb.from = n=>n==="fan_teams" ? {insert:async()=>({}), delete:()=>({eq:async()=>({})})} : real.call(sb, n); await followTeam(f.home, true); look("Following message"); out.note = /Following A <i/.test(document.body.innerText); sb.from = real;
      Object.assign(f, was); s.note = ""; setAcct(null); s.spt.teams = null; home(); return out; });
    must(!r.odd.length, "odd data stopped the app or was printed as page code: " + r.odd.join("; ")); must(r.good && r.shown && r.note, "good hours were dropped, or the match's names don't show: " + JSON.stringify(r));
  });
  await check("Opening hours are on the right day: the stored week matches the written hours at every place", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      const D = ["sun","mon","tue","wed","thu","fri","sat"];
      const clock = t => { t = t.trim().toLowerCase(); if(t==="noon") return 720; if(t==="midnight") return 0; const m = t.match(/^(\d{1,2})(?::(\d\d))?(am|pm)?$/); return !m ? NaN : m[3] ? ((+m[1] % 12) + (m[3]==="pm" ? 12 : 0))*60 + +(m[2] || 0) : +m[1]*60 + +(m[2] || 0); };
      const week = lines => { const w = Array(7).fill(null);
        for(const l of lines){ const m = l.match(/^(Daily|(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:–(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))?) (.+)$/); if(!m) return null;
          const ds = []; if(m[1]==="Daily") ds.push(0,1,2,3,4,5,6); else { const [a, b] = m[1].toLowerCase().split("–"); let i = D.indexOf(a); const z = b ? D.indexOf(b) : i; for(;;){ ds.push(i); if(i===z) break; i = (i + 1) % 7; } }
          const v = m[2]==="closed" ? "closed" : m[2].split(", ").map(x=>{ const [o, c] = x.split("–").map(clock); return o + "-" + c % 1440; }).join(); if(/NaN/.test(v)) return null; ds.forEach(d=>{ w[d] = v; }); }
        return w.includes(null) ? null : w; };
      let read = 0; const wrong = [];
      for(const k of BAR_KEYS){ const b = bars[k]; if(!HRS[k] || !b.hours) continue; const w = week(b.hours.map(x=>unesc(String(x)))); if(!w) continue; read++;
        const st = HRS[k].map(d=>{ const rs = dayRanges(d); return !rs.length ? "closed" : rs.map(x=>x[0] % 1440 + "-" + x[1] % 1440).join(); }); if(st.join("|")!==w.join("|")) wrong.push(k); }
      return {read, wrong:wrong.length, eg:wrong.slice(0, 5), meeting:HRS.meeting && !wrong.includes("meeting")};
    });
    must(r.read > 1000, `only ${r.read} places' written hours could be read`);
    // one odd place shouldn't stop an upload (Admin's health check lists those); a whole import a day out must
    must(r.wrong <= r.read / 100, `${r.wrong} of ${r.read} places open on the wrong day, such as ${r.eg.join(", ")}`); must(r.meeting, "The Meeting Bar's hours are on the wrong day");
  });
  await check("Saving a place's profile in Admin sends only what was changed, so nothing else can be wiped", async()=>{
    await fresh(); await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive");
    const r = await page.evaluate(async()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Test visitor", admin:true, owner:{}, aown:{}, town:{}});
      const k = BAR_KEYS.find(x=>!bars[x].claimedBy && bars[x].bioDb.length > 60 && HRS[x]), box = document.createElement("div");
      startEdit("b:" + k, "bar", k); box.innerHTML = editForm("b:" + k, "bar"); const shown = box.querySelector("#ed-bio").value;
      s.ed.phone = "+357 26 000000"; await saveEdit(); s.note = null; return {k, shown, bio:bars[k].bioDb.replace(/\r\n?/g, "\n")};
    });
    must(r.shown===r.bio, "the form doesn't show the place's description, so saving could wipe it");
    const sent = JSON.parse(SENT.save_venue_profile || "{}"); delete SENT.save_venue_profile;
    must(sent.p_id===r.k && sent.p_phone==="+357 26 000000", "the changed phone number wasn't sent: " + JSON.stringify(sent));
    must(["p_name","p_area","p_bio","p_publish_hours","p_hours","p_booking_url"].every(f=>sent[f]===null), "fields nobody touched were sent too: " + JSON.stringify(sent));
    await page.evaluate(()=>{ s.ed = null; setAcct(null); render(false); });
  });
  await check("A place needs votes from 3 different people to be Bar of the Month, and the page says so", async()=>{
    const r = await page.evaluate(()=>[1, 2, 3].map(p=>bomRow({v:TBAR, n:9, p}, 0)));
    must(/2 more people/.test(r[0]) && /1 more person/.test(r[1]) && !/more/.test(r[2]), "the list doesn't say how many more people a place needs");
    await page.evaluate(()=>{ s.view = "bom"; render(false); }); must(/at least 3 different people/.test(await text()), "the Bar of the Month page doesn't explain the rule");
    await page.evaluate(()=>{ s.view = null; s.lb.kind = "venue"; s.lb.period = "month"; openLeaders(); }); await page.waitForTimeout(700);
    must(/only from what customers do/.test(await text()) && /at least 3 different customers/.test(await text()), "the places leaderboard doesn't explain what counts");
    await page.evaluate(()=>{ s.lb.kind = "member"; s.lb.period = "all"; s.view = null; s.stack = []; render(false); });
  });
  await check("Admin is told when the daily show check stops before it finishes", async()=>{
    const t = await page.evaluate(()=>{ const was = s.adm.sched; s.adm.sched = {added:[], gone:[], acts:[], last:{started:"2026-12-22T05:37:00Z", finished:"2026-12-22T05:42:00Z", manual:false, report:{new:13, cut_short:true}}}; let h = ""; try{ h = adminSchedHtml(); }catch(e){ h = "ERROR " + e.message; } s.adm.sched = was; return h; });
    must(/stopped before it finished/.test(t), "nothing says the last check was cut short: " + t.slice(0, 200));
    // two checks a day, the four before the last one, and the second look at shows that were turned down
    const u = await page.evaluate(()=>{ const was = s.adm.sched, bars = {"Lima Events (listing)":{read:80, new:3, rejected:12, listing:true, note:"4 more new events to read in the next checks"}, "Bor Dello":{read:9, new:0}};
      s.adm.sched = {added:[], gone:[], acts:[], last:{started:"2026-12-23T14:33:00Z", finished:"2026-12-23T14:34:00Z", manual:false, report:{new:3, mode:"later", bars, duplicates:{merged:1, waiting:2}, again:{new:2, had:1, said_no:0, places:["Pavilion Hall → The Pavilion"]}}},
        runs:[{started:"2026-12-23T05:37:00Z", finished:"2026-12-23T05:38:00Z", manual:false, report:{new:14, bars}}, {started:"2026-12-22T09:00:00Z", finished:"2026-12-22T09:01:00Z", manual:true, report:{new:1, cut_short:true}}]};
      let h = ""; try{ h = adminSchedHtml(); }catch(e){ h = "ERROR " + e.message; } s.adm.sched = was; const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " "); });
    must(/\(afternoon check\): 3 new events added\./.test(u) && /Lima Events \(listing\): 80 listed, 3 added, 12 rejected \(4 more new events to read/.test(u), "the last check should say it was the afternoon one, and what each site gave: " + u.slice(1500, 2600));
    must(/looked again at shows it had rejected: 2 new events added, 1 we already had\./.test(u) && /Pavilion Hall → The Pavilion/.test(u) && /1 copy merged, 2 waiting for you/.test(u), "the second look or the merged copies are missing: " + u.slice(1500, 2900));
    must(/Earlier checks \(2\)/.test(u) && /\(morning check\): 14 new events added/.test(u) && /\(run by an admin\): 1 new event added, stopped before it finished/.test(u), "the checks before the last one are missing: " + u.slice(1500, 3200));
  });
  await check("The map: a first visit doesn't fetch the town maps, and zooming while it's being framed again doesn't break it", async()=>{
    const got = []; page.on("response", r=>{ const m = r.url().match(/\/data\/(.+)$/); if(m) got.push(m[1]); });
    await page.reload(); await page.waitForFunction(()=>typeof DATA!=="undefined" && DATA==="ready" && MAPD.state==="ready", null, {timeout:45000}); await page.waitForTimeout(300);
    must(got.includes("ocean.json") && !got.some(f=>/paphos|limassol/.test(f)), "a first visit downloaded a town's streets or buildings: " + got.join(", "));
    const r = await page.evaluate(()=>{ const cv = document.getElementById("mapcv"), was = s.mv;
      const jobs = [()=>zoomBy(cv, 1.5, 100, 100), ()=>drawMap(), ()=>screenToWorld(cv, 50, 50), ()=>worldToScreen(cv, 0, 0)];
      const bad = jobs.map(f=>{ s.mv = null; try{ f(); return s.mv ? "" : "no view"; }catch(e){ return e.message; } }).filter(Boolean); s.mv = was; drawMap(); return bad; });
    must(!r.length, "the map broke while it was being framed: " + r.join(" | "));
  });
  await check("Nothing shows a distance until someone has shared where they are or moved the marker", async()=>{
    await page.evaluate(()=>localStorage.removeItem("cn-you")); await fresh(); await signIn();
    const away = ()=>page.evaluate(()=>{ const out = {}, was = s.fold, t = () => (app.innerText.match(/[\d.]+ k?m( away|$)/gm) || []).length;
      s.fold = {...was, openlist:true, taxilist:true, "tn:open":true}; s.layers.taxis = true; s.mapMode = "heat"; s.hmode = "bars"; s.hNow = false; s.htime = 42;
      const at = (n, f) => { s.view = null; s.gh = null; f(); render(false); out[n] = t(); };
      at("map", ()=>{ s.tab = "map"; }); at("events", ()=>{ s.tab = "tonight"; }); at("bars", ()=>{ s.tab = "bars"; s.sort = "near"; }); at("search", ()=>{ s.view = "search"; s.srq = "bar"; });
      at("home", ()=>{ s.tab = "map"; s.gh = {pos:null, busy:null, err:""}; }); at("plan", ()=>{ s.plan = newPlan(null); s.view = "plan"; });
      s.view = null; s.gh = null; s.plan = null; s.fold = was; s.sort = "rating"; s.srq = ""; s.layers.taxis = false; s.hNow = true; s.tab = "bars"; render(false); return out; });
    const none = await away(); must(Object.values(none).every(n=>n===0), "distances from a made-up place: " + JSON.stringify(none));
    await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({latitude:35.1720, longitude:33.3617, accuracy:20});
    await tap('[data-sort="near"]'); await until(()=>s.youSet && s.sort==="near", "“Nearest to you” didn't ask where the visitor is");
    must(await page.evaluate(()=>/Nicosia|Faneromeni|Tabakhane|m away/.test(document.querySelector("#list .card").innerText)), "the nearest place isn't first");
    const some = await away(); must(Object.values(some).every(n=>n>0), "distances are missing after sharing a location: " + JSON.stringify(some));
    await page.context().clearPermissions(); await page.evaluate(()=>{ localStorage.removeItem("cn-you"); setAcct(null); }); await fresh();
  });
  await check("Descriptions come after the map: the first download leaves them out, a page or form opened early gets its own, and the phone keeps them all", async()=>{
    const ctx = page.context(), asked = []; let hold = true, one = 0; const waiting = [];
    await page.evaluate(()=>new Promise(ok=>{ const r = indexedDB.open("cn-catalog", 1); r.onupgradeneeded = ()=>r.result.createObjectStore("c"); r.onsuccess = ()=>{ const t = r.result.transaction("c", "readwrite"); t.objectStore("c").clear(); t.oncomplete = ()=>{ r.result.close(); ok(); }; }; r.onerror = ok; }));
    const watch = r=>{ const u = decodeURIComponent(r.request().url()); if(/select=id,bio&/.test(u)){ if(/limit=1000/.test(u) && hold){ waiting.push(r); return; } if(/id=eq/.test(u)) one++; } else asked.push(u); return r.fallback(); };
    await ctx.route("**/rest/v1/venues?*", watch);
    try{
      await page.goto(base); await page.waitForFunction(()=>DATA==="ready", null, {timeout:20000});
      must(asked.length >= 3 && asked.every(u=>!/[=,]bio,/.test(u)), "the first download still holds the descriptions");
      must(await page.evaluate(()=>BAR_KEYS.length > 1000 && BAR_KEYS.every(k=>bars[k].bioDb===null)), "a missing description isn't told apart from an empty one");
      const k = await page.evaluate(()=>{ const k = BAR_KEYS.find(x=>!bars[x].claimedBy && HRS[x]); s.view = "bar"; s.id = k; render(false); return k; });
      must(!/There’s no description yet/.test(await text()), "a description that's still on its way is shown as missing");
      await until(k=>bars[k].bioDb!==null && !/Loading the description/.test(app.textContent), "the open page didn't get its own description", k); must(one===1, `one description should be asked for once, not ${one} times`);
      const f = await page.evaluate(()=>{ const k = BAR_KEYS.find(x=>bars[x].bioDb===null && HRS[x]); setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Test visitor", admin:true, owner:{}, aown:{}, town:{}}); s.ed = null; return bioLate(k); });
      must(/Loading the description/.test(f), "the profile form doesn't wait for the description");
      hold = false; await Promise.all(waiting.splice(0).map(r=>r.fallback().catch(()=>{})));
      await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the descriptions didn't arrive after the lists");
      await until(async()=>{ const c = await catGet(); return !!c && Object.values(c.venues).every(r=>r.bio!==undefined); }, "the phone didn't keep the descriptions");
      const n = asked.length; await page.goto(base); await page.waitForFunction(()=>DATA==="ready", null, {timeout:20000});
      must(await page.evaluate(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null) && BAR_KEYS.filter(k=>bars[k].bioDb.length > 40).length > 500) && asked.length===n, "the second open doesn't have the descriptions saved on the phone");
    } finally { await ctx.unroute("**/rest/v1/venues?*", watch); await page.evaluate(()=>{ s.view = null; setAcct(null); }); }
    await fresh();
  });
  await check("Descriptions aren't lost when newer lists arrive while they're being saved, and are asked for again after a failure", async()=>{
    await fresh(); await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive");
    const left = await page.evaluate(async()=>{ const get = catGet, gone = ()=>BAR_KEYS.forEach(k=>{ bars[k].bioDb = null; }), n = ()=>BAR_KEYS.filter(k=>bars[k].bioDb===null).length;
      let go; const hold = new Promise(ok=>{ go = ok; }); catGet = async()=>{ await hold; return get(); };
      try{ gone(); wantBios(); for(let i = 0; i < 200 && n(); i++) await after(50); if(n()) return "never came"; gone(); wantBios(); await after(50); go(); await (FLY.bios || 0); await after(50); return n(); } finally { go(); catGet = get; } });
    must(left===0, "descriptions missing after newer lists arrived: " + left);
    const again = await page.evaluate(async()=>{ const load = loadBios; let n = 0; loadBios = async()=>{ n++; return false; }; try{ bars[BAR_KEYS[0]].bioDb = null; wantBios(0, 20); await after(600); return n; } finally { loadBios = load; await load(); } });
    must(again===4, "after a failure the descriptions should be asked for three more times, not " + (again - 1));
    await fresh();
  });
  await check("A first visit starts from the website's ready-made lists and asks the database only for what changed; without them everything still comes", async()=>{
    await fresh(); await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive"); await until(async()=>{ const c = await catGet(); return !!c && Object.values(c.venues).every(r=>r.bio!==undefined); }, "the phone didn't keep the lists");
    // The two files as make_lists.mjs writes them, from the lists on this page: made an hour ago, when one place was still listed under another name
    const files = await page.evaluate(async()=>{ const c = await catGet(), col = rows=>Object.fromEntries(Object.keys(rows[0]).map(k=>[k, rows.map(r=>r[k])])), at = new Date(Date.now() - 36e5).toISOString(), v = Object.values(c.venues), old = v.find(r=>r.kind==="bar" && r.bio && !r.claimed_by);
      return {old, lists:{ver:CAT_VER, at, venues:col(v.map(r=>{ const {bio, ...x} = r; return r===old ? {...x, name:"Old name"} : x; })), acts:col(Object.values(c.acts)), events:col(Object.values(c.events)), taxis:col(Object.values(c.taxis))}, bios:{at, bios:Object.fromEntries(v.map(r=>[r.id, r===old ? "Old words" : r.bio]))}}; });
    const full = await page.evaluate(()=>[BAR_KEYS.length, events.length, acts.length, TAXI_KEYS.length].join()), none = {venues:[], acts:[], events:[], taxis:[], gone:{}};
    const visit = async(lists, o = {})=>{
      const c = await browser.newContext(), p = await c.newPage(), got = {db:0, since:[], file:0, first:false};
      if(!o.known) await c.addInitScript(()=>{ const f = window.fetch; window.fetch = function(u){ if(/lists\.json/.test(String(u)) && !document.querySelector("#app")) window.__early = true; return f.apply(this, arguments); }; });
      if(o.known) await c.addInitScript(()=>localStorage.setItem("cn-welcomed", "1"));
      await c.route("**/rest/v1/**", async r=>{ const q = r.request(), u = q.url(); if(q.method()==="GET" && /\/(venues|acts|events|taxis)\?.*limit=1000/.test(u)){ got.db++; const kept = H.listGet(q); return kept ? r.fulfill({status:200, contentType:"application/json", body:kept}) : r.fallback(); }
        if(/catalog_changes/.test(u)){ const t = JSON.parse(q.postData() || "{}").p_since; if(t){ got.since.push(t); return o.busy ? r.fulfill({status:500, contentType:"application/json", body:'{"code":"57014","message":"timeout"}'}) : r.fulfill({json:{...none, now:new Date().toISOString(), venues:[files.old]}}); } }
        return q.method()==="GET" || /catalog_changes/.test(u) ? r.fallback() : r.fulfill({status:200, contentType:"application/json", body:"null"}); });
      await c.route("**/data/lists.json", r=>{ got.file++; return lists ? r.fulfill({json:lists}) : r.fulfill({status:404, body:""}); }); await c.route("**/data/bios.json", r=>lists ? r.fulfill({json:files.bios}) : r.fulfill({status:404, body:""}));
      try{
        await p.goto(base); await p.waitForFunction(()=>DATA==="ready" && BAR_KEYS.every(k=>bars[k].bioDb!==null), null, {timeout:30000}).catch(async e=>{
          throw new Error((!lists ? "without the file" : lists!==files.lists ? "a file for another version" : o.busy ? "busy database" : o.known ? "been here before" : "first visit") + " got stuck: " + JSON.stringify([await p.evaluate(()=>[DATA, BAR_KEYS.length, BAR_KEYS.filter(k=>bars[k].bioDb===null).length, s.saved]).catch(x=>x.message), got])); });
        const early = await p.evaluate(()=>(document.querySelector(".ann") || {}).innerText || "");
        await p.waitForFunction(busy=>busy ? s.saved && /as they were/.test(app.innerText) && !s.saved.busy : !s.saved, !!o.busy, {timeout:15000}); got.flash = early;
        return Object.assign(got, await p.evaluate(id=>({n:[BAR_KEYS.length, events.length, acts.length, TAXI_KEYS.length].join(), early:!!window.__early, name:bars[id].name, about:bars[id].about, note:(document.querySelector(".ann") || {}).innerText || ""}), files.old.id));
      } finally { await c.close(); } };
    const [a, b, k, w, busy] = await Promise.all([visit(files.lists), visit(null), visit(files.lists, {known:true}), visit({...files.lists, ver:"older"}), visit(files.lists, {busy:true})]);
    must(a.n===full, `the ready-made lists aren't complete: ${a.n} instead of ${full}`); must(a.db===0 && a.since.length===1, `the lists were still read from the database ${a.db} times, and the changes were asked for ${a.since.length} times`);
    must(Date.parse(a.since[0]) < Date.parse(files.lists.at) && a.file===1 && a.early, "the file should be asked for once, before the app itself, and the changes from just before it was made: " + JSON.stringify([a.since, a.file, a.early]));
    must(a.name!=="Old name" && a.about && a.about!=="Old words", "something that changed since the file was made still shows as it was");
    must(!/Weak signal|very busy/.test(a.flash), "a first visit flashes a warning while the changes are on their way: " + a.flash);
    must(b.db >= 8 && b.n.split(",").every(x=>+x > 0), "without the file the lists don't come from the database: " + b.n); must(w.db >= 8 && w.n===b.n, "a file made for another version of the app was used");
    must(k.n===full && k.db===0 && k.file===1, "someone who has been here before but has no copy left doesn't get the ready-made lists");
    must(busy.n===full && busy.db===0 && /very busy.*as they were today|very busy.*as they were yesterday/s.test(busy.note), "when the database is busy a new visitor doesn't see the ready-made lists with a note: " + busy.note);
    await fresh();
  });
  await check("Weak signal: the lists saved on the phone show at once with a note, and the newest ones arrive by themselves", async()=>{
    await fresh(); await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive"); await page.waitForTimeout(500); // the copy is being saved
    const n = await page.evaluate(()=>[BAR_KEYS.length, events.length].join()); let down = true, news = null, whole = false;
    const lists = ()=>page.evaluate(()=>[...BAR_KEYS.map(k=>["place " + k, k]), ...events.map(e=>["show " + e.id, e.bar])]), was = await lists();
    page.on("response", async r=>{ if(/rpc\/catalog_changes/.test(r.url())) try{ const d = await r.json(); if(d.gone) news = d; }catch(e){} else if(/rest\/v1\/venues\?/.test(r.url()) && r.ok()) whole = true; });
    await page.context().route("**/rest/v1/**", r=>down ? r.abort().catch(()=>{}) : r.fallback().catch(()=>{}));
    const t0 = Date.now(); await page.goto(base + "?bar=" + H.TBAR.key); await page.waitForFunction(()=>DATA==="ready", null, {timeout:15000});
    must(Date.now() - t0 < 9000, "it took " + (Date.now() - t0) + " ms to show the saved lists");
    const r = await page.evaluate(()=>({n:[BAR_KEYS.length, events.length].join(), page:s.view + ":" + s.id, note:(document.querySelector(".ann") || {}).innerText || ""}));
    must(r.n===n, `the saved lists aren't complete: ${r.n} instead of ${n}`); must(r.page==="bar:" + H.TBAR.key, "the bar's page didn't open from the saved lists");
    must(/Weak signal\. Showing what your phone saved today at/.test(r.note), "nothing says the lists were saved earlier: " + r.note);
    await until(()=>/Try again/.test((document.querySelector(".ann") || {}).innerText || ""), "there's no Try again button while the signal is weak");
    await page.evaluate(()=>{ s.view = null; s.tab = "deals"; render(false); });
    must(!/No deals listed/.test(await text()), "the Deals page says there are no deals when they just couldn't be loaded");
    errors.length = 0; down = false; await tap("[data-savedre]");
    // The database has slow moments (23 Dec 2026: one answer took 15 seconds). The app gives a stuck request 20 seconds and tries again once a minute, so this waits as long.
    await page.waitForFunction(()=>!s.saved && !document.querySelector(".ann") && DEALSOK && FIXOK, null, {timeout:70000}).catch(()=>{ throw new Error("the newest lists weren't put in within a minute of the signal coming back"); });
    // The live lists can change while this runs (the show check adds shows twice a day), so what's different has to be what the database said is.
    const now = await lists(), had = new Set(was.map(x=>x[0])), has = new Set(now.map(x=>x[0])); must(news || whole, "the newest lists weren't asked for");
    must(now.length===has.size, "a place or show is listed twice after the newest lists arrived");
    if(!news) must(now.length > was.length * .98, `the lists shrank from ${was.length} to ${now.length} when everything was fetched again`); // too busy to say what changed, so the app fetched it all
    else {
    const gone = new Set([...(news.gone.venues || []).map(i=>"place " + i), ...(news.gone.events || []).map(i=>"show " + i)]), sent = new Set([...news.venues.map(x=>"place " + x.id), ...news.events.map(x=>"show " + x.id)]);
    const lost = was.filter(([i, k])=>!has.has(i) && !gone.has(i) && !gone.has("place " + k)), odd = now.filter(([i])=>!had.has(i) && !sent.has(i)), left = now.filter(([i])=>gone.has(i));
    must(!lost.length && !odd.length && !left.length, `places or shows were lost (${lost.length}), came from nowhere (${odd.length}) or stayed after they were removed (${left.length}) when the newest lists arrived`);
    must(news.events.every(x=>has.has("show " + x.id) || !has.has("place " + x.venue_id)), "a new show didn't arrive with the newest lists");
    }
    errors.length = 0; await fresh(); // the refused requests above are expected
  });
  await check("A busy database: the saved lists stay, the app says it's busy and asks again, and downloads everything only if that keeps failing", async()=>{
    await fresh(); await until(()=>BAR_KEYS.every(k=>bars[k].bioDb!==null), "the places' descriptions didn't arrive"); await page.waitForTimeout(500); // the copy is being saved
    const n = await page.evaluate(()=>[BAR_KEYS.length, events.length].join()); let busy = true, asked = 0, whole = 0;
    await page.context().route("**/rpc/catalog_changes*", r=>{ if(!JSON.parse(r.request().postData() || "{}").p_since) return r.fallback(); asked++;
      return busy ? r.fulfill({status:500, contentType:"application/json", body:JSON.stringify({code:"57014", details:null, hint:null, message:"canceling statement due to statement timeout"})}) : r.fallback(); });
    await page.context().route("**/rest/v1/venues?*", r=>{ whole++; return r.fallback(); });
    const open = async()=>{ await page.goto(base); await page.waitForFunction(()=>DATA==="ready", null, {timeout:15000}); };
    const says = ()=>until(()=>/Cyprus Nights is very busy\. Showing what your phone saved today at .*Try again/s.test((document.querySelector(".ann") || {}).innerText || ""), "nothing says that Cyprus Nights is busy and offers Try again");
    await open(); await says();
    must(await page.evaluate(()=>[BAR_KEYS.length, events.length].join())===n, "the saved lists aren't complete"); must(asked===1 && !whole, `one busy answer should leave it at that, but it asked ${asked} times and downloaded everything ${whole} times`);
    await tap("[data-savedre]"); await until(()=>s.saved && s.saved.busy===false && !catTries, "the second try didn't finish"); must(asked===2 && !whole, "the second busy answer made it download everything");
    busy = false; await tap("[data-savedre]"); await until(()=>!s.saved && !document.querySelector(".ann"), "the newest lists didn't arrive when it wasn't busy any more"); must(!whole, "it downloaded everything when it only needed the changes");
    // Still busy a third time in a row: perhaps only that one question fails, so everything is downloaded after all
    busy = true; asked = 0; await open(); await says(); await page.evaluate(()=>retryLists()); await until(()=>s.saved && !catTries, "the second try didn't finish"); must(!whole, "it gave up asking for the changes too soon");
    await tap("[data-savedre]"); await until(()=>!s.saved && !document.querySelector(".ann"), "after three busy answers in a row the lists weren't downloaded in full"); must(asked===3 && whole >= 1, `three tries and one full download were expected, not ${asked} and ${whole}`);
    must(await page.evaluate(()=>[BAR_KEYS.length > 1000, events.length > 300].join())==="true,true", "the lists aren't complete after downloading them in full");
    must(await page.evaluate(()=>[srvBusy({message:"<html>Bad gateway"}, 502), srvBusy({code:"PGRST003"}, 504), srvBusy({code:"", message:"TypeError: Failed to fetch"}, 0), srvBusy({code:"42501"}, 403), srvBusy({code:"PGRST202"}, 404)].join())==="true,true,false,false,false", "a busy database, no connection and a plain no aren't told apart");
    errors.length = 0; await fresh(); // the busy answers above are expected
  });
  await check("A page that can't be loaded says so and offers Try again, and Back works between two members", async()=>{
    await fresh(); await signIn(); let down = true;
    await page.context().route("**/rpc/leaderboard*", r=>down ? r.abort().catch(()=>{}) : r.fallback());
    await page.evaluate(()=>{ s.lb.data = null; openLeaders(); });
    await until(()=>/leaderboard couldn’t be loaded/.test(document.body.innerText), "a failed leaderboard doesn't say so");
    down = false; await tap("[data-late]"); await until(()=>!/couldn’t be loaded|Loading the leaderboard/.test(document.body.innerText), "Try again didn't load the leaderboard");
    errors.length = 0;
    await page.evaluate(()=>{ openMember("NightOwl"); }); await page.evaluate(()=>{ openMember("Pal"); }); await until(()=>s.member && s.member.name==="Pal", "the second member's page didn't open");
    await page.click("[data-back]"); await until(()=>s.member && s.member.name==="NightOwl" && s.id==="NightOwl", "Back didn't return to the first member");
    await page.evaluate(()=>{ s.view = null; s.stack = []; setAcct(null); render(false); });
  });
  await check("Signing out leaves nothing of the last person on the phone, and says so when a sign-in ends by itself", async()=>{
    const back = async why => { await page.waitForFunction(()=>window.__old!==true && typeof DATA!=="undefined" && DATA==="ready", null, {timeout:20000}).catch(()=>{ throw new Error("the app didn't open afresh " + why); }); await page.waitForTimeout(200); };
    const mine = () => page.evaluate(()=>Object.keys(localStorage).filter(k=>MINE.includes(k) || k.startsWith(SB_TOKEN)));
    const fill = () => page.evaluate(()=>{ window.__old = true; MINE.forEach(k=>localStorage.setItem(k, "[]")); localStorage.setItem("cn-who", s.acct.id); localStorage.setItem(SB_TOKEN + "-user", "x"); localStorage.setItem("cn-kinds", "{}"); localStorage.setItem("cn-you", '{"lat":34.76,"lng":32.42}'); });
    await signIn(); await fill();
    const ev = await page.evaluate(()=>{ const e = events.find(x=>x.date>=TODAY && !x.cancelled); s.going = new Set([e.id]); s.favs = new Set(["b:" + e.bar]); s.view = "acct"; render(false); return e.id; });
    await tap('[data-acct="out"]'); await back("after signing out");
    must((await mine()).length===0, "still on the phone after signing out: " + (await mine()).join(", "));
    must(await page.evaluate(id=>!s.acct && !(s.going && s.going.has(id)) && !(s.favs && s.favs.size) && localStorage.getItem("cn-kinds")==="{}" && /34.76/.test(localStorage.getItem("cn-you")), ev), "marks were left behind, or the phone's own settings were lost");
    // While we're checking a stay, it asks first
    await signIn(); await page.evaluate(k=>{ window.__old = true; s.track = {visit:"v-x", bar:k, start:Date.now(), conf:0}; s.view = "settings"; render(false); }, H.TBAR.key);
    await tap('.chips [data-acct="out"]'); must(/Sign out and stop tracking/.test(await text()) && await page.evaluate(()=>!!s.acct && window.__old===true), "it should ask before stopping the checks");
    await tap('.modal [data-night="close"]'); must(await page.evaluate(()=>!!s.acct && !s.nm), "“Stay signed in” didn't keep them signed in");
    await tap('.chips [data-acct="out"]'); await tap('[data-acct="outnow"]'); await back("after agreeing to stop");
    must(await page.evaluate(()=>!s.acct && !s.track), "still checking a stay after signing out");
    // The sign-in ended by itself: say so, and keep what the same person may still need; someone else signing in clears it
    await signIn(); await fill(); await page.evaluate(()=>{ sb.auth._notifyAllSubscribers("SIGNED_OUT", null); }); await back("when the sign-in ended");
    must(/You’ve been signed out/.test(await text()), "it doesn't say that the sign-in ended"); must((await mine()).includes("cn-nightq"), "a night's unsent parts were thrown away");
    must(await page.evaluate(()=>{ ownThings(localStorage.getItem("cn-who")); const same = !!localStorage.getItem("cn-nightq"); ownThings("someone-else"); return same && !localStorage.getItem("cn-nightq") && !localStorage.getItem("cn-tlog"); }), "someone else signing in should clear the last person's things, and the same person should keep them");
    await page.evaluate(()=>Object.keys(localStorage).filter(k=>MINE.includes(k) || k.startsWith(SB_TOKEN) || k==="cn-you" || k==="cn-kinds").forEach(k=>localStorage.removeItem(k))); await fresh();
  });
  await check("A link or QR code for a merged place opens the one that was kept; a removed one says so", async()=>{
    const taxi = await page.evaluate(()=>TAXI_KEYS[0]), act = await page.evaluate(()=>acts.find(a=>!a.removed).id);
    const answers = {"zz-merged":{to:H.TBAR.key, name:"The Old Name"}, "zz-taxi":{to:taxi, name:"Old Taxis"}, "zz-act":{to:act, name:""}, "zz-gone":{name:"Closed <b>Bar</b>"}}; let down = false;
    await page.context().route("**/rpc/find_moved", r=>down ? r.abort() : r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(answers[JSON.parse(r.request().postData()).p_id] || {})}));
    const open = async q => { await page.goto(base + "?" + q); await page.waitForFunction(()=>DATA==="ready" && !/Loading this page/.test(app.innerText), null, {timeout:15000}); await page.waitForTimeout(200); return page.evaluate(()=>({view:s.view, id:s.id, text:document.body.innerText})); };
    let p = await open("bar=zz-merged&ci=1&src=qr");
    must(p.view==="bar" && p.id===H.TBAR.key && /The Old Name” is listed as/.test(p.text), "the merged bar's link didn't open the kept one with a note: " + p.view + " " + p.id);
    must(await page.evaluate(()=>!!document.getElementById("cicard")), "the check-in card is missing after a merged bar's QR code");
    p = await open("taxi=zz-taxi"); must(p.view==="taxi" && p.id===taxi, "the merged taxi's link didn't open the kept one");
    p = await open("act=zz-act"); must(p.view==="act" && p.id===act && !/It has a new page/.test(p.text), "the merged act's link didn't open the kept one, or explained a name that didn't change");
    p = await open("bar=zz-gone"); must(/Closed <b>Bar<\/b> isn’t listed any more/.test(p.text) && /It may have closed/.test(p.text), "a removed bar's link doesn't say so");
    await page.click('.card [data-go="map"]'); must(await page.evaluate(()=>!s.view && s.tab==="map"), "“Go to the map” didn't work");
    p = await open("act=zz-never"); must(/We can’t find this act/.test(p.text), "an unknown act's link doesn't say so");
    down = true; p = await open("bar=zz-later"); must(/This page couldn’t be loaded/.test(p.text), "with no answer from the database it should offer to try again");
    down = false; answers["zz-later"] = {to:H.TBAR.key, name:"X"}; await tap("[data-late]"); await until(()=>bars[s.id], "Try again didn't open the page");
    await page.context().unroute("**/rpc/find_moved"); errors.length = 0; await fresh();
  });
  await check("A shared night link: draws its own map, tells no map company where they are, and shows nothing once stopped", async()=>{
    const ctx = await browser.newContext({viewport:{width:390, height:844}}), p = await ctx.newPage(), hosts = new Set(), bad = []; let live = true, down = false;
    p.on("request", q=>hosts.add(new URL(q.url()).host)); p.on("pageerror", e=>bad.push(e.message)); p.on("console", m=>{ if(m.type()==="error" && !down) bad.push(m.text()); });
    await ctx.route("**/rpc/night_public", r=>down ? r.abort() : r.fulfill({json:!live ? {live:false} : {live:true, name:"<b>Hawk</b>", lat:34.7576, lng:32.4163, acc:20, battery:64, place:null, at:new Date(Date.now() - 3*60e3).toISOString(),
      stop_at:new Date(Date.now() + 2*3600e3).toISOString(), near:[{n:"Test <i>bar", lat:34.7579, lng:32.4170, m:72}]}}));
    await p.goto(new URL("night.html#" + "t".repeat(32), base).href); await p.waitForFunction(()=>LAYERS.paphos && LAYERS.paphos.roads, null, {timeout:30000});
    const t = await p.innerText("main"), seen = await p.evaluate(()=>{ const c = document.getElementById("map"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, n = new Set(); for(let i=0;i<d.length;i+=40) n.add(d[i] + "," + d[i+1] + "," + d[i+2]); return n.size; });
    must(/Where <b>Hawk<\/b> is tonight/.test(t) && /Near Test <i>bar \(about 70 metres away\), Paphos/.test(t) && /Last updated 3 minutes ago/.test(t) && /64%/.test(t), "the page doesn't say where they are: " + t.slice(0, 200));
    must(seen > 8, "the map is blank");
    await p.click('[data-z="1.6"]'); await p.click("[data-c]");
    down = true; await p.evaluate(()=>load()); must(/couldn’t get an update/.test(await p.innerText("main")) && await p.isVisible("#map"), "with no signal it should keep the last place and say so");
    down = live = false; await p.evaluate(()=>load()); must(/isn’t showing anything now/.test(await p.innerText("main")) && !await p.isVisible("#map") && !await p.isVisible("#info"), "it still shows something after tracking stopped");
    const own = new URL(base).host, others = [...hosts].filter(h=>h!==own && !/\.supabase\.co$/.test(h)); must(!others.length, "the page contacted " + others.join());
    must(!bad.length, bad.join(" | ")); await ctx.close();
  });
  await check("A deal that runs past midnight still works at 1am, and stops when the night is over", async()=>{
    await signIn(); const day = await page.evaluate(()=>TODAY), at = t => page.clock.setSystemTime(new Date(`${t}Z`));
    const look = (d, on) => page.evaluate(([d, k])=>{ const next = addDays(d.from_date, 7), x = {id:"t1", venue_id:k, title:"Late test deal", details:"", weekdays:[dowOf(d.from_date)], to_date:next, source:"owner", ...d};
      DEALS[k] = [x]; s.perks[k] = {deals:[], open:[]}; const html = dealsCard(k); return [dealDay(x), dealNow(x), /Get my one-time code/.test(html), (/On again (\w+)/.exec(html) || [])[1] || ""].join(); }, [d, on || H.TBAR.key]);
    const late = {from_date:day, start_time:"22:00", end_time:"02:00"}, next = await page.evaluate(()=>addDays(TODAY, 1)), was = await page.evaluate(k=>JSON.stringify([DEALS[k] || null, s.perks[k] || null]), H.TBAR.key);
    const got = [];
    for(const [t, ds] of [[day + "T19:30:00", [late]], [day + "T20:30:00", [late]], [day + "T23:00:00", [late, {...late, start_time:"18:00", end_time:"20:00"}, {...late, start_time:null, end_time:null}]], [next + "T01:00:00", [late]], [next + "T05:00:00", [late]]]){
      await at(t); await page.waitForTimeout(1050); for(const d of ds) got.push(await look(d)); }
    // each answer: the day it counts for, "On now", a code can be had, and otherwise when it's on again
    must(got.slice(0, 6).join(" ")===["false", "true", "true", "false", "true", "false"].map(now=>`${day},${now},true,`).join(" "), "21:30, 22:30, 01:00 (three deals) and 03:00 gave " + JSON.stringify(got));
    must(/^,false,false,\w+$/.test(got[6]), "at 7am the deal should be over until next week: " + got[6]);
    await page.evaluate(([k, was])=>{ const [d, p] = JSON.parse(was); if(d) DEALS[k] = d; else delete DEALS[k]; if(p) s.perks[k] = p; else delete s.perks[k]; setAcct(null); }, [H.TBAR.key, was]);
    await page.clock.setSystemTime(new Date()); errors.length = 0; await fresh();
  });
  await check("An app left open overnight moves on to the new day, and comes back to the same page", async()=>{
    await fresh(); let version = null;
    await page.context().route("**/version.txt*", r=>version ? r.fulfill({status:200, contentType:"text/plain", body:version}) : r.abort());
    const seen = h=>page.evaluate(x=>{ Object.defineProperty(document, "hidden", {configurable:true, get:()=>x}); document.dispatchEvent(new Event("visibilitychange")); }, h);
    const [day, next] = await page.evaluate(()=>[TODAY, addDays(TODAY, 1)]);
    // 22:40 UTC is after midnight in Cyprus: still the same night
    await page.clock.setSystemTime(new Date(day + "T22:40:00Z")); await seen(true); await seen(false); await page.waitForTimeout(1100);
    must(await page.evaluate(()=>TODAY)===day, "the app's day changed at midnight instead of 6am");
    const past = await page.evaluate(()=>{ const e = events.find(x=>x.date===TODAY && !x.fx); if(!e) return ""; s.view = "show"; s.id = e._k; render(false); const t = document.body.innerText; s.view = null; render(false); return /Past show/.test(t) ? e.title : ""; });
    must(!past, "at 00:40 one of tonight's shows was called a past show: " + past);
    // Next morning, no connection: the dates move, nothing reloads
    await page.evaluate(()=>{ window.STILL = true; }); await seen(true); await page.clock.setSystemTime(new Date(next + "T06:30:00Z")); await seen(false); await page.waitForTimeout(400);
    must(await page.evaluate(()=>window.STILL && TODAY + s.day + idxDate(s.hidx))===next + next + next, "the dates didn't move on to the new day");
    // Connection back: it reloads by itself and comes back to the same page and district
    await page.evaluate(k=>{ s.dist = "Paphos"; s.distTouched = true; s.stack = [{tab:"map", view:null, id:null}]; s.view = "bar"; s.id = k; render(false); }, H.TBAR.key);
    version = "v1"; await seen(true); await seen(false);
    await page.waitForFunction(()=>!window.STILL && typeof DATA!=="undefined" && DATA==="ready", null, {timeout:45000}).catch(()=>{ throw new Error("the app didn't fetch the new day's shows"); });
    must(await page.evaluate(()=>[s.view, s.id, s.dist].join())===["bar", H.TBAR.key, "Paphos"].join(), "it didn't come back to the same page");
    errors.length = 0; await fresh();
  });

  await browser.close(); srv.close();
  const failed = results.filter(r=>!r[0]).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed.` + (skipped ? ` (${skipped} skipped by ${PART[1] ? "PART" : "ONLY"})` : ""));
  process.exit(failed ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
