// Automatic checks run before every upload (see .github/workflows/pages.yml) and by hand: `node tests/smoke.js`.
// They load the built app (public/) in a phone-sized browser against the REAL database, signed out, the way a
// visitor sees it, and walk through the main journeys. Anything that would write to the database is stubbed,
// so running the checks never changes real data. A failed check stops the upload.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium, devices } = require("playwright");

const ROOT = path.join(__dirname, "..", "public");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".bin": "application/octet-stream" };

function serve(){
  return new Promise(res=>{
    const srv = http.createServer((req, out)=>{
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if(p.endsWith("/")) p += "index.html";
      const f = path.join(ROOT, path.normalize(p));
      if(!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ out.writeHead(404); out.end(); return; }
      out.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(out);
    });
    srv.listen(0, "127.0.0.1", ()=>res(srv));
  });
}

// Every database write the checks could trigger is answered here instead of reaching Supabase
// Database functions that only read, and may reach the real database
const THIS_MONTH_DAY = new Date().toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"}).slice(0,8) + "01"; // a night in the current month, so Bar of the Month voting stays open in the test
const READ_RPC = ["member_looks", "open_plans", "my_regular_bars", "member_journey", "taglines", "beta_founders", "hall_of_fame", "current_announcement", "review_name_styles", "member_follow_state", "bar_regulars", "bar_challenges", "public_profile", "leaderboard", "review_flair", "bom_standings", "biz_profile", "biz_flair_all", "follower_counts", "taxi_recommendations", "going_counts", "is_admin", "deal_list", "get_shared_plan", "biz_leaderboard"];
const blocked = [];
const SENT = {}; // the last body sent to each stubbed function
const FAKE_RPC = { member_follow_state: {friend:false, sent:true, incoming:false, friends:0}, friend_request: "requested", friend_respond: "friends", friend_remove: "removed", my_friends: {friends:[], incoming:[], sent:[]}, friend_review_ids: [], edit_my_review: null, send_plan_to_friend: "tok", friend_plan_link: null, log_client_error: null, admin_client_errors: [], admin_client_errors_clear: null, use_owner_code: "bad_code", admin_owner_code: "OWNER-K7QPMX", admin_owner_code_cancel: null,
  admin_owner_codes: [{ code: "OWNER-AB3CDE", kind: "venue", id: "x", name: "Test Pub", note: "Phoned their website number", at: "2026-12-11T18:00:00Z", expires: "2026-12-25T18:00:00Z", used_by: null, used_at: null, cancelled: false, state: "live" },
    { code: "OWNER-ZZ9ZZZ", kind: "act", id: "y", name: "Test Band", note: null, at: "2026-12-01T18:00:00Z", expires: "2026-12-15T18:00:00Z", used_by: "SamTheMan", used_at: "2026-12-02T18:00:00Z", cancelled: false, state: "used" }],
  beta_status: { required: true, ok: true }, redeem_beta_code: "ok", admin_beta_make: "NIGHT-NEW22", admin_beta_set: null, admin_beta_required: null,
  admin_beta: { required: true, members: 2, codes: [{ code: "NIGHT-AB3CD", label: "Sam from work", max: 5, uses: 2, active: true, at: "2026-12-11T18:00:00Z", who: ["SamTheMan", "not named yet"] }, { code: "NIGHT-ZZ9ZZ", label: null, max: 1, uses: 1, active: false, at: "2026-12-10T18:00:00Z", who: ["OldPal"] }] },
  thanks_info: { regulars: 0, slots: 5 }, admin_activity: [{ id: 5, at: "2026-12-10T19:00:00Z", who: "Ryan", action: "admin_merge", label: "ZZ Drop merged into ZZ Keep", args: {} }, { id: 4, at: "2026-12-10T18:30:00Z", who: "Ryan", action: "edit_bar", label: "The Meeting Bar", args: { changed: ["hours"] } }],
  admin_member_search: [{ id: "m1", name: "NightOwl", level: 3, joined: "2026-12-01T10:00:00Z", held: null }, { id: "m2", name: "NightOwl2", level: 1, joined: "2026-12-02T10:00:00Z", held: "frozen" }],
  admin_member: { id: "m1", name: "NightOwl", joined: "2026-12-01T10:00:00Z", earned: 120, balance: 95, level: 3, on_board: true, hold: null, paused: false,
    history: [{ a: 7, r: "adjust", f: "admin:abc:Missed check-in", t: "2026-12-09T10:00:00Z" }], visits: [{ venue: "meeting", name: "The Meeting Bar", at: "2026-12-09T20:00:00Z", ok: true }], reviews: [], owns: [{ kind: "venue", id: "meeting", name: "The Meeting Bar" }] },
  admin_adjust_points: 102, admin_ban_member: { visits: 4, reviews: 1, points: 120, biz_achievements: 1, status: "banned" }, admin_ban_summary: { visits: 4, reviews: 1, points: 120, votes: 2, follows: 3, biz_achievements: 1, reason: "Spoofed location" }, admin_freeze: "frozen", admin_resolve: "blocked", admin_hold: "unfrozen",
  admin_merge_preview: { events: 3, followers: 2, reviews: 1, visits: 4, points: 10, keep_claimed: false, drop_claimed: false },
  admin_listing_health: { reminders_due: [{ id: 1, venue: "meeting", name: "The Meeting Bar", month: 5, note: "Switch to summer hours" }], reminders: [{ id: 1, venue: "meeting", name: "The Meeting Bar", month: 5, note: "Switch to summer hours", done: null }],
    sites_down: [{ id: "meeting", name: "The Meeting Bar", url: "https://example.com", status: 404, error: "answered 404", fails: 2, at: "2026-12-10T03:00:00Z" }], sites_checked: "2026-12-10T03:00:00Z",
    quiet: [{ id: "meeting", name: "The Meeting Bar", district: "Paphos", last: "2026-09-01" }], no_pic: [], stale_hours: [], acts_idle: [] },
  admin_reminder: "ok", admin_run_site_check: "started",
  admin_feeds: [{ id: "f1", venue: "meeting", name: "The Meeting Bar", url: "https://calendar.google.com/calendar/ical/x/public/basic.ics", kind: "ics", enabled: false, test: "ok", test_error: null,
    preview: { count: 2, items: [{ date: "2026-12-20", time: "9pm", title: "Quiz night", acts: [] }] }, test_at: "2026-12-10T19:00:00Z", last_run: null }],
  admin_feed_add: "f2", admin_feed: "ok", admin_announcements: [], admin_announce: 1, admin_announce_end: "ok",
  admin_send_message: 3, admin_message_log: [{ at: "2026-12-10T18:00:00Z", audience: "all", name: null, body: "Earlier test message", n: 3, by: "Ryan" }],
  my_demographics: { age_band: "25-34", gender: "na", lives: "Paphos", from_country: null }, set_demographics: true,
  audience_stats: { visitors: { people: 9, answered: 8, hidden: false, age_band: { "25-34": 4, "45-54": 3, few: 1 }, gender: { woman: 3, man: 4, few: 1 }, lives: { Paphos: 5, visitor: 3 }, from_country: { uk: 3 } }, followers: { people: 2, answered: 1, hidden: true } },
  starter_quest: { steps: [{ k: "name", done: true }, { k: "prefs", done: false }, { k: "follow", done: false }, { k: "visit", done: true }, { k: "review", done: false }], complete: false, new: 0 },
  bar_perks: { regular: true, owner: false, count: 1, name: "Tester", open: [], ongoing: [{ id: "00000000-0000-0000-0000-0000000000e1", title: "10% off drinks", details: "Every night" }], deals: [{ id: "00000000-0000-0000-0000-0000000000d1", title: "Free shot for Regulars", details: "", from: "2026-12-01", to: "2030-12-31", start: null, end: null, code: null, used: null }] },
  stay_stats: { stays: 10, auto: 4, avg: 135, median: 120, bands: { under1: 1, h1_2: 1, h2_3: 1, h3plus: 1 }, by_day: { "5": { avg: 150, n: 3 } }, show_avg: 160, show_n: 2, plain_avg: 100, plain_n: 2, by_bar: null }, my_visit_tracking: [],
  owner_insights_plus: { funnel: { views: 40, follows: 4, going: 6, stays: 9 }, bookings: { sent: 2, received: 1, confirmed: 2, declined: 0, pending: 1, cancelled: 0, my_hours: 3.5, their_hours: null },
    shows_effect: { act_nights: 4, act_avg: 3.5, event_nights: 2, event_avg: 2, plain_nights: 24, plain_avg: 0.5 }, top_acts: [{ id: "a1", name: "DJ Test", shows: 3, stays: 4, going: 2 }], top_kinds: [{ tag: "rock", nights: 3, stays: 4 }],
    flow: { people: 12, with_other: 5, before: [], after: [] }, loyalty: { people: 9, new: 6, returning: 3, cohort: 4, came_back: 2 },
    deal_effect: [{ id: "d1", title: "2-for-1 cocktails", days: 5, during: 3, before: 2, used: 4 }], review_talk: { count: 3, aspects: { music: 4.5 }, by_day: { "5": { avg: 4.7, n: 3 } }, words: [{ w: "friendly", n: 2 }] },
    district: { name: "Paphos", bars: 40, stays_avg: 2.1, rating_avg: 4.2, going_avg: 1, my_stays: 9, my_rating: 4.7, my_going: 2 }, plans: { plans: 3, first: 1, middle: 1, last: 1, only: 0 } },
  report_card: { month: "2026-11-01", stays: 14, stays_prev: 10, best_night: { night: "2026-11-21", n: 5, show: "Quiz night" }, biggest_show: { title: "Live band", date: "2026-11-14", going: 6 }, shows: 8, followers_new: 3, followers: 20, rating: 4.6, rating_prev: 4.4, reviews: 5, rank: 2, ranked: 40, area: "Paphos" },
  admin_cancel_checks: [], admin_snoozed_reports: [], admin_hours_alerts: [], admin_ban_ties: [{id:"v1138", name:"Ethers", district:"Paphos", accounts:3, voters:3, votes:3, checkins:5, reviews:1, last_ban:"2026-12-10T21:00:00Z", people:[{name:"SpoofKing", votes:1, checkins:2, reviews:1, reason:"Spoofed location", at:"2026-12-10T21:00:00Z", still_banned:true},{name:"FakeFox", votes:1, checkins:2, reviews:0, reason:null, at:"2026-12-09T21:00:00Z", still_banned:false},{name:"GhostGPS", votes:1, checkins:1, reviews:0, reason:"Frozen GPS", at:"2026-12-08T21:00:00Z", still_banned:true}]}], fb_import_status: { connected: true, enabled: true, page_name: "The Meeting Bar Paphos", page_url: "https://www.facebook.com/themeetingbar", last_run_at: "2026-12-07T05:52:00Z", last_new: 2, last_posts: 1, last_error: null, total: 5 }, fb_import_run: null, fb_import_off: null, admin_fb_posts: [{ id: "fp1", venue: "meeting", name: "The Meeting Bar", message: "Live tonight: The Crazy Cowboy from 9pm!", url: "https://www.facebook.com/p1", at: "2026-12-10T12:00:00Z" }], admin_fb_post_decide: null, schedule_reliability: { total: 0, late: 0, partners: [], list: [] }, claim_perk: "K7M2QX", redeem_perk: { ok: true, title: "Free shot for Regulars", name: "Tester" }, follow_member: { following: true, followers: 1 }, friends_board: [], admin_flags: [], admin_run_schedule_check: "started", admin_schedule_review: { last: { started: "2026-12-07T05:37:00Z", finished: "2026-12-07T05:38:00Z", manual: false, report: { new: 6, bars: { "The Meeting Bar": { read: 82, new: 4 }, "Bor Dello": { error: "answered 503" } } } }, acts: [{ id: "q1", name: "MANIC MIKE", venue: "Du Soleil", suggest: null, suggest_name: null, events: [{ title: "Sunday Session", date: "2099-01-03" }] }, { id: "q2", name: "Ms Debonairs Drag Extravaganza", venue: "The Meeting Bar", suggest: "ms", suggest_name: "Ms Debonairs", events: [{ title: "Ms Debonairs Drag Extravaganza", date: "2099-12-18" }] }], gone: [{ event: "e9", title: "Karaoke", date: "2099-12-21", venue: "The Meeting Bar", claimed: false }], added: [{ title: "Chris Andre", date: "2099-12-19", venue: "The Meeting Bar", url: "https://themeetingbar.com/", event: "e8" }] }, admin_act_decide: "ms", sched_gone_decide: "kept", admin_safety: { flags: [{ id: "sf1", k: "member", t: "u-x", name: "FastFred", reason: "fast_points", detail: "420 points earned in the last 24 hours", at: "2026-12-10T02:07:00Z" }], holds: [{ k: "venue", t: "v9", name: "Speedy Bar", status: "frozen", since: "2026-12-09T02:07:00Z", pts: 85 }] }, admin_safety_flag: "frozen", admin_hold: "unfrozen", admin_overview: { accounts: 3, push: 1, week: { signups: [2,1], active: [3,2], checkins: [12,8], visits: [9,6], reviews: [2,0], follows: [4,4], going: [5,7], views: [120,90] }, top: [{ id: "meeting", name: "The Meeting Bar", visits: 5, checkins: 7, reviews: 1, views: 40 }], points: { balances: 120, holders: 3, earned: 160, spent: 30, taken: 10, biz_balances: 400, biz_earned: 450, biz_spent: 50 }, flags: 0 }, admin_resolve: "dismissed", admin_review_flag: { points: 5, reviews: 0, refunded: 0 }, current_collection: { month: "2026-12-01", ends: "2026-12-31", venues: ["baracas", "meeting"], needed: 5, visited: ["baracas"], collected: false, mine: [] }, set_show_regular: true, create_challenge: {}, end_challenge: true, my_mission: { week: "2026-12-07", ends: "2026-12-13", venue_id: "baracas", district: "Paphos", swapped: false, visited_at: null, reviewed_at: null, bonus_visit: 15, bonus_review: 15, likes: [] }, swap_mission: { week: "2026-12-07", ends: "2026-12-13", venue_id: "meeting", district: "Paphos", swapped: true, swaps: 1, swap_cost: 5, points: 7, visited_at: null, reviewed_at: null, bonus_visit: 15, bonus_review: 15, likes: ["Paphos"] }, log_view: null, log_tap: null, username_status: "ok", set_username: "SmokeTester", my_reviews: [], buy_item: null, vote_bar: 2,
  my_passport: { unlocked: { first_round: "2026-12-04T20:00:00Z", triple: "2026-12-04T20:00:00Z" }, progress: { first_round: [1, 1], triple: [3, 3], bar_hopper: [3, 5] }, stamps: [{ v: "baracas", n: THIS_MONTH_DAY, h: 21 }], points: 47, earned: 47, history: [], streak: 2, streak_done: false, badge: null, badges: [], frame: null, owned: [], freezes: 0, votes_left: 2, votes_by: { Paphos: 1 }, my_votes: {} },
  my_fav_stats: [], set_fav_stats: null, owner_stats: { days: 7, ci_hours: { "22": 5, "23": 3 }, ci_weekdays: { "5": 6, "6": 2 }, st_hours: { "23": 6 }, st_weekdays: { "6": 6 }, deal_codes: 4, deal_used: 3, deal_used_prev: 1, deal_list: [{ title: "2-for-1 cocktails", regulars: false, given: 4, used: 3 }], checkins: 8, checkins_prev: 5, stays: 6, stays_prev: 3, views: 3, views_prev: 1, taps: 1, taps_prev: 0, daily: [{ day: "2026-12-09", n: 3 }], sources: { map: 2, search: 1 }, actions: { directions: 1 }, hours: { "21": 3 }, weekdays: { "3": 3 }, since: "2026-12-09", followers: 2, followers_new: 1, followers_prev: 0, favourites: 0, favourites_new: 0, going: 1, going_prev: 0, calendars: 0, past_shows: [] }, set_follow: true, set_going: true, set_favourite: true, set_my_calendar: true, submit_report: "00000000-0000-0000-0000-000000000000", save_plan: "00000000-0000-0000-0000-000000000000",
  my_insights: { views_7: 3, views_prev: 1, views_30: 5, daily: [], followers: 2, followers_7: 1, followers_prev: 0, going_7: 1, going_prev: 0, favourites: 0, plans: 0, shows: [] } };

(async()=>{
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const results = [];
  let page, errors;

  async function fresh(url = base){
    if(page) await page.context().close();
    const ctx = await browser.newContext({ ...devices["iPhone 13"], geolocation: { latitude: 34.7575, longitude: 32.4130 }, permissions: ["geolocation"] });
    if(!fresh.welcome) await ctx.addInitScript(()=>localStorage.setItem("cn-welcomed","1"));
    // Stub database writes (RPC calls to functions that change data) and any plain table writes
    // One handler for everything sent to the database. Read-only lookups go through; known writes get a fake
    // answer; anything else is blocked and fails the run, so a new write can never slip through to real data.
    await ctx.route("**/rest/v1/**", r=>{
      const url = r.request().url(), method = r.request().method();
      if(url.includes("/rpc/")){
        const fn = url.split("/rpc/")[1].split("?")[0];
        SENT[fn] = r.request().postData();
        if(fn in FAKE_RPC) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FAKE_RPC[fn]) });
        if(READ_RPC.includes(fn)) return r.continue();
        blocked.push(fn); return r.fulfill({ status: 200, contentType: "application/json", body: "null" });
      }
      if(method !== "GET" && method !== "HEAD"){ blocked.push(method + " " + url.split("/rest/v1/")[1].split("?")[0]); return r.fulfill({ status: 204, body: "" }); }
      return r.continue();
    });
    page = await ctx.newPage(); errors = [];
    page.on("pageerror", e=>errors.push("Page error: " + e.message));
    page.on("console", m=>{ if(m.type()==="error" && !/Failed to load resource|favicon/.test(m.text())) errors.push("Console error: " + m.text()); });
    await page.goto(url);
    await page.waitForFunction(()=>typeof DATA!=="undefined" && DATA==="ready", null, { timeout: 45000 });
    await page.waitForTimeout(600);
  }
  const text = ()=>page.evaluate(()=>document.body.innerText);
  const must = (ok, msg)=>{ if(!ok) throw new Error(msg); };
  const openMenu = async()=>{ if(!(await page.$("#hmenu-panel"))){ await page.click("[data-hmenu]"); await page.waitForSelector("#hmenu-panel"); } };
  const signIn = ()=>page.evaluate(()=>{ setAcct({ id: "00000000-0000-0000-0000-0000000000aa", name: "Test visitor", owner: {}, aown: {}, town: {} }); render(false); });

  async function check(name, fn){
    try{
      await fn();
      if(errors.length) throw new Error(errors.join(" | "));
      if(blocked.length) throw new Error("tried to write to the database without a stand-in answer: " + blocked.splice(0).join(", ") + " (add it to FAKE_RPC or READ_RPC in tests/smoke.js)");
      results.push([true, name]); console.log("PASS  " + name);
    }catch(e){
      results.push([false, name]); console.log("FAIL  " + name + "\n      " + (process.env.FULLERR ? String(e.message || e).slice(0, 1500) : String(e.message || e).split("\n").slice(0, 4).join(" / ").slice(0, 600)));
      errors = []; blocked.length = 0;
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
    if(evl) must(/🍻 Bar:/.test(await evl.textContent()) && /🎟 Event:/.test(await evl.textContent()), "events list should label the bar link and the event link separately");
    await page.click('[data-hmode="bars"]');
  });

  await check("Main page has two tabs, Map and List; List holds Bars, Events and Acts in that order; Leaderboards is in the header", async()=>{
    await page.click('button[data-go="map"]'); await page.waitForTimeout(200);
    const main = await page.$$eval('.seg:not(.seg-sub) button[data-go]', b=>b.map(x=>x.textContent));
    must(JSON.stringify(main)===JSON.stringify(["Map","List"]), "main tabs are " + JSON.stringify(main));
    must(!(await page.$('.seg-sub')), "the list's tabs show on the map");
    await page.click('button[data-go="list"]'); await page.waitForTimeout(200);
    const sub = await page.$$eval('.seg-sub button', b=>b.map(x=>x.textContent));
    must(JSON.stringify(sub)===JSON.stringify(["Bars","Events","Acts"]), "list tabs are " + JSON.stringify(sub));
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

  await check("The Events list's month calendar marks days with shows", async()=>{
    await page.click('button[data-go="list"]'); await page.click('button[data-go="tonight"]'); await page.click('[data-tnview="month"]'); await page.waitForTimeout(250);
    must((await page.$$(".day i")).length > 0, "no days with shows marked on the month calendar");
    await page.click('[data-tnview="day"]');
  });

  await check("A bar page opens with its name, Follow button, nearest taxi and the footer report link", async()=>{
    await page.evaluate(()=>openBar(BAR_KEYS.find(k=>!bars[k].test)));
    const t = await text();
    must(await page.$("[data-follow]"), "no Follow button");
    must(/Nearest taxi/i.test(t), "no Nearest taxi section");
    must(await page.$('footer [data-rp="site"]'), "no Report a problem link in the footer");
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
    await page.evaluate(()=>{ s.plan.stops = []; s.user = {lat:34.7570, lng:32.4126}; render(true); });
    await page.click('[data-plan="auto"]'); await page.waitForTimeout(150);
    must(/know you well enough/.test(await text()) && await page.evaluate(()=>s.plan.stops.length===0), "Plan my night didn't explain it needs your preferences");
    await page.click('[data-ky="close"]'); await page.waitForTimeout(100);
    must(!(await page.$('[data-ky]')), "the message didn't close");
    // With some preferences it plans a night
    await page.evaluate(()=>{ s.acct = {id:"smoke", name:"Smoke test"}; s.prefs = new Set(["cocktails"]); s.needs = new Set(); render(true); });
    await page.click('[data-plan="auto"]'); await page.waitForTimeout(200);
    must(await page.evaluate(()=>s.plan.stops.length>=1 && !!s.plan.taxi), "no stops or no taxi were suggested");
    await page.evaluate(()=>{ s.view = null; s.tab = "bars"; render(false); });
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
      const k = Object.keys(bars).find(x=>!bars[x].test);
      s.pp = {unlocked:{trailblazer:new Date().toISOString()}, progress:{bar_hopper:[3,5], triple:[1,3]}, stamps:[{v:"__other", n:nightOf(), h:21}], points:5, earned:5, history:[{a:10, r:"regular", f:k+":2026-12-01", t:new Date().toISOString()}]};
      const d = bars[k].dist || "Paphos";
      s.coll = {month:"2026-12-01", ends:"2026-12-31", locked:false, sets:[{scope:"all", venues:[k], needed:5, reward:50, have:0, visited:[], collected:false}, {scope:d, venues:[k], needed:3, reward:15, have:1, visited:[], collected:false}], mine_all:[{month:"2026-11-01", scope:"all"}, {month:"2026-11-01", scope:"Limassol"}]};
      s.regs[k] = {count:4, last_month:2, names:["NightHawk"], me:false, my_nights:2};
      s.chals[k] = {running:[{id:"c1", nights:3, reward:20, places:50, done:12, ends_at:new Date(Date.now()+864e6).toISOString(), active:true, my_nights:1, me_done:false}], past:[]};
      s.view = null; s.stack = []; openBar(k); return k;
    });
    let t = await text();
    must(/counts towards/.test(t) && /\+3 bonus points/.test(t) && /Bar Hopper/.test(t) && /Bar 2 tonight: counts towards/.test(t) && /One more night here within 30 days makes you a/.test(t) && /collection/.test(t), "the bar page didn't show progress nudges");
    must(/Visit on 3 different nights/.test(t) && /\+20 points/.test(t) && /38 of 50 places left/.test(t) && /You: 1 of 3 nights/.test(t), "the bar challenge card is missing or wrong");
    must(/Regulars: 4/.test(t) && /NightHawk/.test(t) && /each within 30 days/.test(t), "the Regulars card is missing or wrong");
    await page.evaluate(()=>{ s.view = "acct"; s.fold["acct:passport"] = true; render(false); document.querySelectorAll("details.foldbox").forEach(d=>s.fold[d.dataset.fold] = true); render(true); });
    t = await text();
    must(/Hidden achievement/.test(t) && /Trailblazer/.test(t) && /1 of 4 hidden ones found/.test(t), "hidden achievements didn't show as ??? tiles, or a found one wasn't revealed");
    must(/December 2026 collections/.test(t) && /Island collection/.test(t) && /0 of 5 districts/.test(t) && /1 of 3/.test(t) && /Limassol · November 2026/.test(t), "the monthly collections card is missing or wrong");
    await page.evaluate(()=>{ s.member = null; s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.member = {name:"NightHawk", data:{name:"NightHawk", earned:150, frame:"gold", badge:"trailblazer", badges:[], unlocked:{trailblazer:"2026-12-01", first_round:"2026-11-01"}, reps:{}, collectibles:[{month:"2026-11-01", scope:"all"}, {month:"2026-11-01", scope:"Paphos"}], regular_at:2, bars:9, since:"2026-10-01"}}; render(false); });
    t = await text();
    must(/NightHawk/.test(t) && /Level 3: Familiar Face/.test(t) && /9 bars visited/.test(t) && /Regular at 2 bars/.test(t) && /choose whether anyone can see their journey/.test(t) && /First Round/.test(t), "the trophy page didn't show level, achievements and counts");
    await page.evaluate(()=>{ s.member.data = {hidden:true, name:"Shy"}; render(false); });
    must(/keeps their trophies private/.test(await text()), "a hidden member's trophy page didn't stay private");
    await page.evaluate(()=>{ setAcct(null); s.pp = null; s.coll = null; s.regs = {}; s.chals = {}; s.member = null; s.note = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Bar owners can set up a challenge from their dashboard", async()=>{
    const ok = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000aa", name:"Smoke test", owner:{baracas:"verified"}, aown:{}, town:{}});
      bars.baracas.claimedBy = s.acct.id;
      s.regs.baracas = {count:3, last_month:1, names:[], me:false, my_nights:0};
      s.chals.baracas = {running:[], past:[], reserved:0, available:600};
      return typeof chalToolCard==="function" ? chalToolCard("baracas") : "";
    });
    must(/Start a challenge/.test(ok) && /Cost: up to <b>400<\/b>/.test(ok) && /600/.test(ok), "the challenge tool didn't show the form, cost and available points");
    const low = await page.evaluate(()=>{ s.chals.baracas.available = 100; return chalToolCard("baracas"); });
    must(/disabled/.test(low) && /You need 300 more business points/.test(low), "the challenge tool didn't stop a challenge the bar can't afford");
    const reg = await page.evaluate(()=>regDashCard("baracas"));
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
    must(/Night Out Passport/.test(t) && /2 of 63 achievements/.test(t) && /47/.test(t) && /Level 1: Newcomer/.test(t), "the passport didn't show achievements, points and level");
    must(await page.evaluate(()=>document.querySelectorAll(".ach.ach-on").length===2), "unlocked tiles aren't marked");
    must(/Weekend streak: 2 weekends/.test(t) && !!(await page.$("[data-ach-badge]")) && /Christmas Crawl/.test(t), "streak, badge choice or seasonal achievements are missing");
    const shown = await page.evaluate(()=>{ const r = reviews[0]; if(!r) return "no reviews"; REV_BADGE[r.id] = {code:"triple", earned:80}; const named = reviewHtml({...r, user:"Sam"}), anon = reviewHtml({...r, user:"A Cyprus Nights member"}); delete REV_BADGE[r.id]; return /Triple Threat · Level 2/.test(named) && !/Triple Threat/.test(anon) ? "ok" : "bad"; });
    must(shown==="ok" || shown==="no reviews", "the review badge didn't show on a named review, or showed on an anonymous one");
    await page.evaluate(()=>{ s.acct = null; s.pp = null; s.view = null; s.stack = []; s.tab = "map"; render(false); });
  });

  await check("Points shop, frames, extra badges and Bar of the Month", async()=>{
    const bk = "baracas";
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
    await page.click('[data-shop="open"].cta'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>document.querySelectorAll('details[data-fold^="shop:t:"]').length===7 && !document.querySelector('details[data-fold="shop:t:majestic"]').open), "the shop's style tiers aren't separate folded sections");
    await page.evaluate(()=>{ ["tagline","limited","show","covers","nights","media"].concat(STYLE_TIERS.map(x=>"t:" + x[0])).forEach(k=>s.fold["shop:" + k] = true); render(true); });
    const t = await text();
    must(/Points shop/.test(t) && /Wearing/.test(t) && /Sunset frame/.test(t) && /Buy for 60 points/.test(t) && /Stone name/.test(t) && /Infinity frame/.test(t) && /Full animation/.test(t) && /Tagline/.test(t), "the points shop page didn't show the tiered names and frames");
    must(/Third badge slot/.test(t) && /You have 1 of 2 ready/.test(t), "badge slots or streak freezes are missing from the shop");
    must(/Gold name/.test(t) && /Majestic purple/.test(t) && /Arcane frame/.test(t) && /Limited collectibles/.test(t) && /Beta Founder/.test(t) && /Beach night theme/.test(t) && /Pin a review/.test(t) && /Midnight cover/.test(t) && /Reach Level 10 first/.test(t) && /Choose your mission/.test(t) && /Review media/.test(t) && /Review videos/.test(t) && /2500 points/.test(t), "name colours, plan themes, pinning, covers (gold locked below Level 10) or mission choice are missing: " + t.slice(0, 300));
    const pick = await page.evaluate(()=>{ const k = Object.keys(bars).find(x=>!bars[x].test) || Object.keys(bars)[0], was = s.owner[k]; s.owner[k] = "verified";
      const h = shopPickView(), ch = chalToolCard(k), rg = (s.regs[k] = s.regs[k] || {count:0, last_month:0, names:[]}, regDashCard(k)); if(was===undefined) delete s.owner[k]; else s.owner[k] = was;
      return [/My points shop/.test(h) && /Business shop/.test(h) && /data-shop="biz"/.test(h), /<details[^>]*data-fold="dash:chal"/.test(ch), /<details[^>]*data-fold="dash:regs"/.test(rg)]; });
    must(pick[0], "owners aren't offered a choice between their points shop and their business shop");
    const home = await page.evaluate(()=>{ const was = [s.view, s.tab, s.stack.slice(), s.id]; s.stack = [{tab:"map"}, {tab:"bars", view:"bar"}]; s.view = "shop"; render(true);
      const btn = document.querySelector("[data-home]"); if(!btn) return "no button"; btn.click(); const ok = !s.view && s.tab==="map" && !s.stack.length && !document.querySelector("[data-home]");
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
      return [/2 h 15 min/.test(S[0]) && /4 of your 10 verified stays/.test(S[0]) && /Show nights/.test(S[0]),
        /Stay checked automatically · Stayed 2 h 15 min, arrived 21:40/.test(ra), /Stay confirmed by hand · Stayed at least 30 minutes, arrived 21:40/.test(rm) && !/45 min/.test(rm), CAN_TRACK===false]; }, FAKE_RPC.stay_stats);
    must(stay[0], "owner stats don't show how long people stay from automatic stays");
    must(stay[1] && stay[2], "reviews don't say whether the stay was checked automatically or by hand");
    must(stay[3], "the website thinks it can track stays automatically");
    must(/funnel,bookings,shows_effect,flow,loyalty,deal_effect,review_talk,district,plan_pos/.test(plus[0]), "the new owner stats sections are missing (" + plus[0] + ")");
    must(plus[1], "the new owner stats don't show their numbers");
    must(plus[2], "the monthly report card doesn't show its numbers or the share button");
    must(rel[0], "owner stats don't show cancellations: who, why, and per act");
    must(rel[1], "cancelling a show doesn't require a reason");
    must(rel[2], "admins can't mark a cancelled website-check show as our mistake");
    must(cal[0] && cal[1], "the Calendar on bar and act pages can't be folded on its own");
    must(home===true, "the Map button in the header didn't take you straight back to the map (" + home + ")");
    must(pick[1] && pick[2], "the Challenges and Your Regulars boxes on the dashboard can't be folded");
    await page.click('[data-back]'); await page.waitForTimeout(200);
    must(!!(await page.$("[data-ach-badgex]")), "the extra badge choice is missing from the passport");
    const html = await page.content(); must(/Bought the Gold frame/.test(html) && /Bar of the Month vote/.test(html), "points history doesn't explain what points were spent on");
    must(await page.evaluate(()=>!!document.querySelector(".fr.fr-gold")), "the frame isn't shown around your name");
    const shown = await page.evaluate(()=>{ const r = reviews[0]; if(!r) return "no reviews"; REV_BADGE[r.id] = {code:"triple", extra:["first_round"], frame:"neon", earned:80, reps:{triple:[40, "2026-12-05"], first_round:[120, "2026-12-05"]}}; const h = reviewHtml({...r, user:"Sam"}), a = reviewHtml({...r, user:"A Cyprus Nights member"}); delete REV_BADGE[r.id]; return /fr-neon/.test(h) && /First Round/.test(h) && /Triple Threat ×40/.test(h) && /×120/.test(h) && !/fr-neon/.test(a) ? "ok" : "bad"; });
    must(shown==="ok" || shown==="no reviews", "frames and extra badges didn't show on a named review, or showed on an anonymous one");
    await page.evaluate(()=>{ s.view = null; s.stack = []; s.tab = "bars"; render(false); });
    must(/Bar of the Month/.test(await text()), "the Bars tab has no Bar of the Month card");
    await page.click('[data-bom="open"]'); await page.waitForTimeout(800);
    const b = await text();
    must(/votes so far/i.test(b) && /2 of 3/.test(b) && !!(await page.$('[data-bom="vote"]')), "the Bar of the Month page didn't show votes and a vote button");
    await page.click('[data-bom="vote"]'); await page.waitForTimeout(1200);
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

  await check("Admin tools: grouped menu, activity log, members, merge, listing health, calendar feeds and the banner", async()=>{
    await page.evaluate(()=>{ setAcct({id:"u-adm", name:"Admin Person", username:"AdminP", admin:true, owner:{}, aown:{}, town:{}}); s.acct.needUsername = false; s.demo = {age_band:"na", gender:"na", lives:"na"}; s.un = null; s.achNew = null; s.note = null; s.view = null; s.stack = []; s.tab = "admin"; s.adm.sub = "overview"; s.adm.allTools = undefined; render(false); });
    await page.waitForTimeout(300);
    must(await page.evaluate(()=>!document.querySelector("details.adm-all").open), "All admin tools should start folded on the overview");
    await page.click("details.adm-all summary"); await page.waitForTimeout(200);
    const nav = await text();
    must(/Needs you/i.test(nav) && /People/i.test(nav) && /Listings/i.test(nav) && /Records/i.test(nav) && /Ownership claims/.test(nav) && /Merge duplicates/.test(nav), "the admin menu isn't grouped");
    const calm = () => page.evaluate(()=>{ if(s.pushAsk==="show" || s.fbAsk){ s.pushAsk = "off"; s.fbAsk = false; render(true); } });
    const tab = async k => { await calm(); await page.click(`[data-adm-tab="${k}"]`); await page.waitForTimeout(450); await page.evaluate(()=>{ s.note = null; render(true); }); await calm(); return text(); };
    let t = await tab("activity");
    must(/Merged duplicate profiles · ZZ Drop merged into ZZ Keep/.test(t) && /Edited a bar · The Meeting Bar \(hours\)/.test(t), "the activity log is wrong");
    t = await tab("members");
    await page.fill("#mem-q", "Night"); await calm(); await page.click('[data-mem-form] button[type=submit]'); await page.waitForTimeout(400);
    must(/NightOwl2/.test(await text()) && /frozen/.test(await text()), "member search results are missing");
    await calm(); await page.click('[data-mem-open="m1"]'); await page.waitForTimeout(400);
    t = await text();
    must(/Level 3/.test(t) && /95 to spend/.test(t) && /Adjusted by Cyprus Nights: Missed check-in/.test(t) && /Pause check-ins/.test(t) && /Freeze account/.test(t) && /Runs/.test(t), "the member page is wrong: " + t.slice(0, 900));
    await page.fill("#mem-amt", "-5"); await calm(); await page.click('[data-mem-act="adjust"]'); await page.waitForTimeout(200);
    must(/Add a short reason/.test(await text()), "adjusting without a reason should ask for one");
    await page.fill("#mem-why", "Duplicate check-in"); await calm(); await page.click('[data-mem-act="adjust"]'); await page.waitForTimeout(500);
    must(/Took off 5 points\. They now have 102 to spend/.test(await text()), "adjusting points didn't confirm");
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
    await page.selectOption("#mg-keep", "meeting"); await page.waitForTimeout(150);
    const other = await page.evaluate(()=>Object.keys(bars).find(k=>k!=="meeting"));
    await page.selectOption("#mg-drop", other); await page.waitForTimeout(150);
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
    await calm(); await page.click("[data-ann-hide]"); await page.waitForTimeout(200);
    must(!/Free entry at all bars tonight/.test(await text()), "hiding the banner didn't work");
    await page.evaluate(()=>{ s.ann = null; try { localStorage.removeItem("cn-ann-hide"); } catch(e){} setAcct(null); s.tab = "map"; s.adm.sub = "overview"; render(false); });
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
    const shop = await page.evaluate(()=>bizShopCard("act", "test-act"));
    must(/Business shop/.test(shop) && /320 points to spend/.test(shop) && /Third featured award/.test(shop) && /Buy for 150 points/.test(shop) && /Unlock Headliner first/.test(shop) && /Featured award 2/.test(shop), "the business shop didn't show slots, banners and featured choices");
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
    await page.click('[data-rv="approve"]'); await page.waitForTimeout(400);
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

  await check("Connected accounts: see which sign-ins are linked, connect another, and never remove the last one", async()=>{
    const r = await page.evaluate(async()=>{ const wait=ms=>new Promise(x=>setTimeout(x,ms));
      let ids=[{provider:"google", identity_data:{email:"me@example.com"}}];
      const g0 = sb.auth.getUserIdentities, u0 = sb.auth.unlinkIdentity, l0 = sb.auth.linkIdentity, p0 = PROVIDERS;
      sb.auth.getUserIdentities = async()=>({data:{identities:ids}}); sb.auth.unlinkIdentity = async(i)=>{ ids = ids.filter(x=>x!==i); return {error:null}; };
      sb.auth.linkIdentity = async()=>({data:{url:null}, error:{message:"Manual linking is disabled"}});
      PROVIDERS = {google:true, facebook:true, twitter:false};
      setAcct({id:"u-ids", name:"T", username:"Tester", owner:{}, aown:{}, town:{}}); s.acct.needUsername=false; s.demo={age_band:"na",gender:"na",lives:"na"}; s.pushAsk="off"; s.note=null; s.un=null; s.achNew=null;
      s.view="acct"; render(false); await wait(200);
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
      s.view="bar"; s.id=k; s.manage = "bar:" + k; render(false); await wait(400);
      const h = [...document.querySelectorAll('summary,h3')].find(x=>/Facebook events/.test(x.textContent)); const d = h && h.closest('details'); if(d) d.open = true;
      const out = {card: d ? d.textContent : (h ? h.closest('.card').textContent : "")};
      s.fbi[k] = {connected:false}; render(true); await wait(50);
      out.off = (document.querySelector('[data-fbi="connect"]') || {}).textContent || (/Facebook sign-in isn’t switched on/.test(document.body.textContent) ? "OFFNOTE" : "");
      s.manage = null; s.view = null; s.tab = "admin"; render(false); await wait(200);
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
    await page.evaluate(()=>{ const e = events.find(x=>!evPast(x)); s.view = "show"; s.id = e._k; s.sd = { as: "", text: "", desc: null, err: "" }; render(false); });
    await page.click("[data-going]"); await page.waitForTimeout(250);
    must(/✓ Going/.test(await text()), "Going didn't change to ✓ Going");
  });

  await check("A link to a bar (?bar=...) opens that bar", async()=>{
    const id = await page.evaluate(()=>BAR_KEYS.find(k=>!bars[k].test));
    await fresh(base + "?bar=" + encodeURIComponent(id));
    must(await page.evaluate(id=>s.view==="bar" && s.id===id, id), "the bar link didn't open the bar page");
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
    must(await page.evaluate(id=>s.view==="bar" && s.id===id && !!document.getElementById("bizdash"), id), "My business didn't open the owner's dashboard");
    // First visit: the welcome tour opens, steps forward and back, "Show me" opens the right tool, and it doesn't come back once done
    must(/Step 1 of 7/.test(await text()) && /Welcome to your dashboard/.test(await text()), "the owner welcome tour didn't open on the first visit");
    await page.click('[data-tour="next"]'); await page.waitForTimeout(150);
    must(/Step 2 of 7/.test(await text()) && /Add your shows/.test(await text()), "the tour's Next button didn't move on");
    await page.click('[data-tour="go"]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>!s.tour && !!document.querySelector('#ownercard [data-otab="add"].on') && localStorage.getItem("cn-tour:venue:" + s.id)==="1"), "the tour's Show me didn't open Add a show and finish the tour");
    await page.click('[data-tour="start"]'); await page.waitForTimeout(150);
    must(/Step 1 of 7/.test(await text()), "Take the tour didn't start it again");
    await page.click('[data-tour="done"]'); await page.waitForTimeout(150);
    must(await page.evaluate(()=>!document.getElementById("tour-h")), "Skip the tour didn't close it");
    must(/Needs your attention/.test(await text()) && /See all your stats/.test(await text()), "the dashboard is missing its sections");
    must(await page.$('[data-biz="stats"].cta'), "the dashboard has no Stats button at the top");
    await page.click('#bizdash [data-biz="tools"]'); await page.waitForTimeout(250);
    must(await page.evaluate(()=>!!document.querySelector('#ownercard [data-otab]')), "All tools didn't open the owner tools");
    await page.click('#ownercard [data-otab="stats"]'); await page.waitForTimeout(400);
    must(/Where visitors found you/.test(await text()) && /What visitors tapped/.test(await text()), "the Stats tab is missing its sections");
    must(/8\s*check-ins/.test(await text()) && /6\s*verified stays/.test(await text()) && /75% of check-ins/.test(await text()), "the Stats tab doesn't show check-ins and verified stays separately");
    must(/When people check in/.test(await text()) && /Most check-ins come on Fridays/.test(await text()) && /When people confirm they stayed/.test(await text()), "the Stats tab doesn't show when check-ins and stays happen");
    must(/3\s*deals redeemed/.test(await text()) && /3 used of 4 codes/.test(await text()), "the Stats tab doesn't show deals redeemed");
    must(/Your favourite stats/.test(await text()), "no favourite stats section at the top");
    await page.click('[data-favstat="deal_used"]'); await page.waitForTimeout(200);
    await page.click('[data-favstat="when_checkins"]'); await page.waitForTimeout(300);
    must(await page.evaluate(()=>{ const f = document.querySelector(".favstats"); return !!f && /deals redeemed/.test(f.textContent) && /When people check in/.test(f.textContent); }) && JSON.parse(SENT.set_fav_stats || "{}").p_keys.length===2, "starring stats didn't move them into the favourites at the top");
    await page.click('[data-stp="30"]'); await page.waitForTimeout(400);
    must(/Profile views, last 30 days/.test(await text()), "the 30-day period didn't switch");
    await signIn(); await page.evaluate(id=>openBar(id), id);
    must(await page.evaluate(()=>!document.getElementById("bizdash") && !document.querySelector('[data-biz="go"]')), "a visitor can see the dashboard");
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
    await page.evaluate(id=>openBar(id), id); await page.waitForTimeout(500);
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
    await page.evaluate(()=>{ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.member = {name:"Someone", data:{name:"Someone", earned:10, bars:1, unlocked:{}, badges:[], reps:{}}, fs:{friend:false, sent:false, incoming:false, friends:0}}; render(false); });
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

  await check("See how others see me: your trophy page previewed as a friend and as a stranger", async()=>{
    await fresh();
    const r = await page.evaluate(()=>{
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"Me", owner:{}, aown:{}, town:{}}); s.acct.username = "MeMyself"; s.acct.onLb = true; s.beta = {required:true, ok:true};
      s.view = "acct"; s.stack = []; render(false); const btn = !!document.querySelector('[data-member="MeMyself"][data-mas]');
      const k = Object.keys(bars)[0];
      s.view = "member"; s.member = {name:"MeMyself", data:{name:"MeMyself", me:true, earned:120, bars:1, unlocked:{}, badges:[]}, fs:{friends:2}, jr:{vis:"friends", me:true, stops:[{night:"2026-12-10", venue:k, name:bars[k].name}]}};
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
    await openMenu(); await page.click('[data-getapp]'); await page.waitForTimeout(1200);
    const t = await text();
    must(/Get the Cyprus Nights app/.test(t) && /Google Play/.test(t) && /Install anyway/.test(t) && /Uninstall it first, just this once/.test(t) && /test almost everything right here on the website/.test(t), "the install guide is incomplete");
    must(/version 0\.3 beta/.test(t), "the guide should name the latest version from latest.json");
    must(await page.$eval('a[href="/app/cyprus-nights.apk"]', a=>a.hasAttribute("download")), "the download link is missing");
  });

  await check("Celebrations: confetti and a Level up message, and the sounds setting", async()=>{
    await fresh();
    const r = await page.evaluate(async()=>{ const wait = ms=>new Promise(x=>setTimeout(x, ms));
      localStorage.removeItem("cn-lvl-00000000-0000-0000-0000-0000000000ad");
      setAcct({id:"00000000-0000-0000-0000-0000000000ad", name:"T", owner:{}, aown:{}, town:{}}); s.acct.username = "Tester"; s.acct.needUsername = false; s.beta = {required:true, ok:true}; s.pushAsk = "off"; s.demo = {age_band:"na",gender:"na",lives:"na"};
      s.pp = {unlocked:{}, progress:{}, stamps:[], points:0, earned:0, history:[], badges:[], owned:[]}; render(true);
      s.pp = Object.assign({}, s.pp, {earned:400}); render(true); await wait(500);
      const out = {lvl:s.note==="levelUp" && /Level up/.test(document.body.textContent), canvas:!!document.querySelector("canvas[aria-hidden]")};
      s.note = null; s.achNew = ["triple"]; render(true); await wait(400); out.ach = !!document.querySelector("canvas[aria-hidden]");
      s.achNew = null; s.view = "acct"; render(false); return out; });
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
    await page.click('[data-lb="area"]'); await page.waitForTimeout(1500);
    let t = await text();
    must(/Leaderboards/.test(t) && /Ranked by/.test(t) && /Showing bars in Paphos/.test(t), "the bars leaderboard didn't open for the map's district");
    must(!/couldn’t be loaded/.test(t), "the bars leaderboard failed to load");
    await page.selectOption('[data-lbm]', 'followers'); await page.waitForTimeout(1200);
    must(await page.evaluate(()=>s.lb.metric.venue==="followers" && !!s.lb.data && !s.lb.data.err), "changing the stat didn't reload the leaderboard");
    await page.click('[data-lb="all"]'); await page.waitForTimeout(1200);
    must(/Followers/.test(await text()) && await page.evaluate(()=>s.lb.period==="all"), "All time didn't work");
    await page.click('[data-lbk="act"]'); await page.waitForTimeout(1200);
    t = await text();
    must(/acts that played at bars in/.test(t) && !/couldn’t be loaded/.test(t), "the acts leaderboard didn't load");
    await page.click('[data-lbk="member"]'); await page.waitForTimeout(800);
    must(/Points earned from verified stays/.test(await text()), "the people leaderboard is missing");
    const bom = await page.evaluate(()=>{ s.bom = {month:"2026-12-01", top:[], winners:[{m:"2026-11-01", v:"baracas", n:4, d:"Paphos"}]}; s.bomD = "Paphos"; return bomView(); });
    must(/Last winner in Paphos/.test(bom) && /3 free votes per district/.test(bom), "Bar of the Month isn't per district");
  });

  await browser.close(); srv.close();
  const failed = results.filter(r=>!r[0]).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed.`);
  process.exit(failed ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
