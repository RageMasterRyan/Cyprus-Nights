// Shared set-up for tests/smoke.js and tests/walkthrough.js: a tiny web server for public/, the stand-in
// answers for database writes, and openPage() which opens the app phone-sized with every write stubbed.
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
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
// owner_detail (the owner dashboard's stat pages) answers by p_what, so its stand-in is a function of the arguments.
// Dates are worked out from today in Cyprus so "Tonight" and "Last night" headings appear.
const cyDay = off => new Date(Date.now() - off * 864e5).toLocaleDateString("en-CA", {timeZone:"Asia/Nicosia"});
const hoursAgo = h => new Date(Date.now() - h * 3600e3).toISOString();
const perDay = (n, f) => Array.from({length:n}, (_, i)=>({day:cyDay(n - 1 - i), ...f(i)}));
function ownerDetailFake(a){
  const n = a.p_days || 7;
  switch(a.p_what){
    case "live": return a.p_kind==="taxi" ? {} : {night:cyDay(0.25), here:1, checkins:3, stays:1, going:4}; // a night runs until 6am. here = the rows tagged here:true below
    case "checkins": return {total:3, prev:2, stays:2, stays_prev:1, auto:1, avg_mins:95, first:1, during:1, more:false, daily:perDay(n, i=>({n:i % 3, s:i % 2})),
      rows:[{n:cyDay(7 / 24), t:hoursAgo(1), st:hoursAgo(0.4), ok:true, auto:true, m:95, here:true, first:true, show:"Quiz night"},
            {n:cyDay(32 / 24), t:hoursAgo(26), st:null, ok:false, auto:false, m:null, here:false, first:false, show:null},
            {n:cyDay(56 / 24), t:hoursAgo(50), st:hoursAgo(49.4), ok:true, auto:false, m:null, here:false, first:false, show:null}]}; // n = the night of t (6am rule)
    case "stays": return {total:2, prev:1, kept:1, daily:perDay(n, i=>({n:i % 2})),
      shows:[{id:"x1", title:"Acoustic night", date:cyDay(2), time:"9pm", bar:"Test bar", bar_id:"meeting", stays:2, kept:1, going:3, avg_mins:80}]};
    case "followers": return {total:5, new:2, prev:1, rows:[hoursAgo(5), hoursAgo(30)], daily:perDay(n, i=>({n:i===n - 1 ? 1 : 0})), came:1, going_next:2, fav_total:3, fav_new:1, fav_rows:[hoursAgo(10)]};
    case "going": return {total:4, prev:2, cal:2, shows:[{id:"x2", title:"Live band", date:cyDay(-2), time:"10pm", bar:null, going:3, new:2, cal:1, came:null},
      {id:"x3", title:"Quiz night", date:cyDay(3), time:"8pm", bar:null, going:2, new:1, cal:1, came:1}]};
    case "deals": return {used:3, prev:1, given:4, daily:perDay(n, i=>({n:i % 2})),
      deals:[{title:"2-for-1 cocktails", from:cyDay(5), to:cyDay(-5), regulars:false, start:"18:00", end:"20:00", given:4, used:3, used_p:3}],
      rows:[{t:hoursAgo(3), deal:"2-for-1 cocktails"}, {t:hoursAgo(27), deal:"2-for-1 cocktails"}]};
    case "taps": return {rows:[{day:cyDay(0), a:"directions", n:2}, {day:cyDay(1), a:"call", n:1}]};
    case "plans": return {total:1, rows:[{date:cyDay(-1), time:"21:00", pos:1, of:3, people:4, show:null, bar:null}]};
  }
  return null;
}
const READ_RPC = ["deals_teaser", "find_moved", "catalog_changes", "sports_meta", "member_showcase", "biz_points_history", "member_looks", "biz_plan_stats", "my_group_bonus", "open_plans", "my_regular_bars", "member_journey", "taglines", "beta_founders", "hall_of_fame", "current_announcement", "review_name_styles", "member_follow_state", "bar_regulars", "bar_challenges", "public_profile", "leaderboard", "review_flair", "bom_standings", "biz_profile", "biz_flair_all", "follower_counts", "taxi_recommendations", "going_counts", "is_admin", "deal_list", "get_shared_plan", "biz_leaderboard"];
const blocked = [];
const SENT = {}; // the last body sent to each stubbed function
const FAKE_RPC = {
  save_venue_profile: null,
  start_visit: [{id:"v-map-ci", started_at:new Date().toISOString()}],
  set_visit_auto: {close_at:new Date(Date.now() + 12*3600e3).toISOString()},
  // Health watch and Delete my account (migration 215)
  admin_health: {at:new Date().toISOString(), db_mb:41, files_mb:1, users:7, items:[
    {key:"errors_new", level:"problem", tab:"errors", title:"2 new kinds of app error in the last day", detail:"Something broke: x is not defined", hidden_until:null},
    {key:"feeds_err", level:"warning", tab:"feeds", title:"1 calendar feed can’t be read", detail:"The last check failed for: Test bar.", hidden_until:"2099-01-01T00:00:00Z"}]},
  admin_health_hide: null, my_account_files: {pics:[], videos:[]}, delete_my_account: {ok:true, businesses_released:0},
  // Track my night (13_night.js): stand-ins for the night_* functions
  night_consent: true,
  night_start: {id:"n-test", started_at:new Date().toISOString(), stop_at:new Date(Date.now() + 5*3600e3).toISOString(), share:null, friends:[]},
  night_stop: true, night_delete: true, night_delete_all: 2, night_share_link: "tok-test-0123456789abcdefghij", night_share_friends: {friends:["Pal"]},
  friend_nights: [], member_plans: [], my_friends: {friends:[{name:"Pal"}]},
  // Blocking a member (migration 226)
  my_blocks: [], member_block: q=>q.p_on===false ? "unblocked" : "blocked",
  my_nights: [{id:"n-old", started_at:"2026-12-19T19:30:00Z", stop_at:"2026-12-20T04:00:00Z", ended_at:"2026-12-20T00:40:00Z", end_reason:"stopped", places:2}],
  night_detail: {started_at:"2026-12-19T19:30:00Z", stop_at:"2026-12-20T04:00:00Z", ended_at:"2026-12-20T00:40:00Z", end_reason:"stopped", n:3,
    route:{o:[3475750, 3241300, 1797895800], d:[[20, 15, 300], [35, -10, 300]]},
    stops:[{visit:"v1", venue:"baracas", name:"Test bar", start:"2026-12-19T20:00:00Z", left:"2026-12-19T22:10:00Z", verified:true, auto:true, expires:"2099-01-01T00:00:00Z", reviewed:false},
           {visit:"v2", venue:"baracas", name:"Test bar", start:"2026-12-19T22:30:00Z", left:"2026-12-19T22:45:00Z", verified:false, auto:true, expires:null, reviewed:false}]},
  admin_remove_profile: {ok:true, name:"Test"}, admin_restore_profile: {ok:true, name:"Test"},
  admin_removed_list: [{id:1, kind:"venue", target:"gone-bar", name:"Old Closed Bar", district:"Paphos", reason:"manual", note:"Closed for good", by:"AdminP", at:"2026-12-19T10:00:00Z", restored_at:null, gone:false},
    {id:2, kind:"venue", target:"auto-bar", name:"Quiet Bar", district:"Limassol", reason:"auto_no_hours", note:null, by:null, at:"2026-12-18T10:00:00Z", restored_at:"2026-12-19T09:00:00Z", gone:false}],
  admin_dup_list: {waiting:[{id:7, kind:"show", score:0.7, reason:"similar title, same start time", pair:"bar websites + onradar",
    a:{id:"e1", name:"Quiz night", date:"2027-01-08", time:"9pm", where:"The Meeting Bar", acts:[], source:"venue website", going:2},
    b:{id:"e2", name:"Pub quiz night", date:"2027-01-08", time:"21:00", where:"The Meeting Bar", acts:[], source:"the onradar.events listing", going:0}},
    {id:8, kind:"act_clash", score:0, reason:"DJ Wolf is listed at two places at the same time", pair:"bar websites + Facebook / Instagram",
    a:{id:"e3", name:"DJ Wolf", date:"2027-01-09", time:"21:00", where:"The Meeting Bar", venue:"meeting", acts:["DJ Wolf"], source:"venue website", going:0},
    b:{id:"e4", name:"DJ Wolf live", date:"2027-01-09", time:"21:30", where:"Bor Dello", venue:"bordello", acts:["DJ Wolf"], source:"Facebook", going:0}},
    {id:9, kind:"show", next:true, score:0.95, reason:"2 sources say Sat 9 Jan, 1 says Sun 10 Jan", pair:"Muse (other listings) + onradar",
    a:{id:"e5", name:"Liva K in Ayia Napa", date:"2027-01-09", time:"22:00", where:"Castle Club", venue:"castle-club", acts:[], source:"the onradar.events listing", going:0, sites:[{name:"info.cy", url:"https://example.com/info"}, {name:"onradar.events", url:"https://example.com/on"}]},
    b:{id:"e6", name:"Liva K at The Castle Club", date:"2027-01-10", time:"22:00", where:"Castle Club", venue:"castle-club", acts:[], source:"a public listing (Some <b>Map)", going:1, sites:[{name:"Some <b>Map", url:"javascript:alert(1)"}]}}],
    recent:[{id:6, kind:"show", status:"auto_merged", reason:"same title", pair:"Muse (other listings) + bar websites", dropped:"Karaoke · 9 Jan · 9pm", kept:{name:"Karaoke"}, at:"2026-12-18T05:40:00Z"},
      {id:5, kind:"show", status:"auto_merged", reason:"same place and start time", pair:"onradar + Lima Events", dropped:"Rembetiko night · 2 Jan · 21:00", was:"Live Greek music", kept:{name:"Live Greek music"}, place:"The Meeting Bar", undo:true, at:"2026-12-23T05:40:00Z"},
      {id:4, kind:"show", status:"not_dup", reason:"different titles", pair:"onradar", names:["Matinee", "Evening show"], place:"Rialto Theatre", kept:null, at:"2026-12-22T05:40:00Z"},
      {id:3, kind:"show", next:true, status:"merged", reason:"2 sources say Sat 2 Jan, 1 says Sun 3 Jan", pair:"onradar + Lima Events", dropped:"Zed live · Sun 3 Jan", kept:{name:"Zed live", date:"2027-01-02"}, place:"Castle Club", undo:true, at:"2026-12-22T05:30:00Z"},
      {id:2, kind:"show", next:true, status:"not_dup", reason:"1 source says Sat 2 Jan, 1 says Sun 3 Jan", pair:"onradar + Lima Events", names:["Cinderella", "Cinderella: the ballet"], days:["2027-01-02", "2027-01-03"], place:"Rialto Theatre", kept:null, at:"2026-12-22T05:20:00Z"}],
    stats:[{kind:"show", pair:"bar websites + onradar", merged:1, auto:0, not_dup:0, waiting:1, weight:0}, {kind:"show", next:true, pair:"onradar + Lima Events", merged:5, auto:0, not_dup:0, waiting:0, weight:1}]},
  admin_listing_places: {review:[{key:"the sunken garden, nicosia", place:"The Sunken Garden, Nicosia", district:"nicosia", n:22, upcoming:5, lat:35.17, lng:33.36, hint:null, titles:["Holiday market · 20 Dec"], sources:["the onradar.events listing"], url:null, muse:"A public garden with a market once a year"}],
    auto:[{key:"maze, limassol", place:"MAZE, Limassol", n:1, upcoming:1, titles:["DJ night · 21 Dec"], sources:["the info.cy events listing"]}],
    rejected:[{key:"plateia, cyprus", place:"Plateia, Cyprus", reason:"Town square, not a venue", at:"2026-12-18T10:00:00Z", n:3}]},
  admin_listing_place_decide: {venue:"lst-abc", added:2},
  admin_muse_queue: {holds:[{id:11, run_id:"health-2026-12-21", kind:"venue_set", target:"v1", label:"Rename The Old Pub to “The New Pub”", reason:"Name, type and pin changes are checked by a person",
      item:{kind:"venue_set", venue_id:"v1", set:{name:"The New Pub"}, source_url:"https://example.com/new"}, place:"The Old Pub", show:null, drop_name:null},
    {id:12, run_id:"health-2026-12-21", kind:"venue_merge", target:"v3", label:"Merge Mousio into Mouseio", reason:"the names don't match closely enough",
      item:{kind:"venue_merge", keep:"v2", drop:"v3"}, place:"Mouseio Cafe", drop_name:"Mousio Bar", show:null}],
    runs:[{run_id:"daily-2026-12-21", kind:"daily", why:"This file would make more changes than the safety limit allows: 45 venue merge (limit 30)", items:45, adds:3}],
    recent:[{run_id:"health-2026-12-21", status:"applied", held:2}]},
  admin_muse_decide: {outcome:"done: name"},
  admin_muse_run_decide: {},
  admin_waiting_counts: {pending:0, claims:0, acts:0, disputes:0, reports:0, flags:0, safety:0, sched:0, merge:3, health:0, errors:0},
  admin_dup_decide: {ok:true, told:1},
  admin_dup_undo: {ok:true, title:"Rembetiko night", date:"2027-01-02", venue:"The Meeting Bar"},
  admin_show_search: [{id:"e-spare", title:"Quiz night (copy)", date:"2027-01-09", time:"21:00", venue:"Bor Dello", venue_id:"bordello", cancelled:false}],
  admin_show_merge: {kept:"Quiz night", date:"2027-01-09", venue:"Bor Dello"}, admin_show_remove: {title:"Quiz night", why:"other"}, check_out: {status:"cancelled"}, set_venue_location: {ok:true, moved_m:120}, post_deal: "00000000-0000-0000-0000-00000000dea1", admin_dup_scan: {merged:1, flagged:2, overlaps:1, clashes:0, next_day:1, waiting:3, checked:40},
  my_sports: {teams:["Liverpool"], watched:[{f:"x", title:"Arsenal vs Chelsea", sport:"football", comp:"Premier League", at:"2026-12-13T19:30:00Z", venue:"v221", auto:true}]},
  owner_sports: {showings:3, watchers:14, auto:9, loyal:2, match_avg:11.5, other_avg:6.2, by_comp:[{c:"Premier League", n:12}, {c:"PDC World Darts Championship", n:2}],
    past:[{id:"e1", fid:"f1", title:"Arsenal vs Chelsea", competition:"Premier League", sport:"football", kickoff:"2026-12-13T19:30:00Z", going:5, auto_n:6, hand_n:2}],
    upcoming:[{id:"11111111-1111-4111-8111-111111111111", title:"Test United vs Sample City", competition:"Premier League", sport:"football", kickoff:new Date(Date.now()+2*86400e3).toISOString(), time_tbc:false, fans:7, places:4, places_here:2, mine:null},
      {id:"22222222-2222-4222-8222-222222222222", title:"Darts evening session", competition:"PDC World Darts Championship", sport:"darts", kickoff:new Date(Date.now()+3*86400e3).toISOString(), time_tbc:false, fans:1, places:1, places_here:0, mine:"33333333-3333-4333-8333-333333333333"}]},
  owner_showing_rules: {rules:[{competition:"Premier League", source:"muse", active:true, source_url:"https://example.com"}], competitions:[{competition:"Premier League", sport:"football", n:30}, {competition:"PDC World Darts Championship", sport:"darts", n:20}]},
  owner_set_showing_rule: {changed:3},
  owner_post_show: {status:"published", added:1, removed:0, ids:[], asked:1}, act_post_show: {status:"published", added:1, removed:0, ids:[], asked:0, id:"55555555-5555-4555-8555-555555555555"},
  owner_add_showings: 1, owner_remove_showing: "deleted", owner_add_fixture: "44444444-4444-4444-8444-444444444444", admin_fixture_save: "44444444-4444-4444-8444-444444444444",
  admin_activity_log: {counts:{checkin:2, verified:1}, rows:[{id:9, at:"2026-12-17T21:05:00Z", kind:"verified", who:"NightHawk", tk:"venue", place:"Test Bar", detail:{auto:true, minutes:95}}, {id:8, at:"2026-12-17T20:30:00Z", kind:"unfollow", who:"Shy", tk:"act", place:"Test Act", detail:{since:"2026-01-02T10:00:00Z"}}]}, set_profile_vis: "friends", record_find: {uses:4, ans:{food:{yes:4}}, picks:{}}, owner_followers: {total:2, y1:1, y3:0, rows:[{at:"2025-06-01T19:00:00Z", name:"NightHawk"}, {at:"2026-12-10T19:00:00Z", name:null}]}, member_follow_state: {friend:false, sent:true, incoming:false, friends:0}, friend_request: "requested", friend_respond: "friends", friend_remove: "removed", my_friends: {friends:[], incoming:[], sent:[]}, friend_review_ids: [], edit_my_review: null, send_plan_to_friend: "tok", friend_plan_link: null, log_client_error: null, log_open: null, app_settings_public: {features:{}, prices:{}, biz_prices:{}, achv_points:{}, texts:{}}, admin_client_errors: [], admin_client_errors_clear: null, use_owner_code: "bad_code", admin_owner_code: "OWNER-K7QPMX", admin_owner_code_cancel: null,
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
  admin_cancel_checks: [], admin_snoozed_reports: [], admin_hours_alerts: [], admin_ban_ties: [{id:"v1138", name:"Ethers", district:"Paphos", accounts:3, voters:3, votes:3, checkins:5, reviews:1, last_ban:"2026-12-10T21:00:00Z", people:[{name:"SpoofKing", votes:1, checkins:2, reviews:1, reason:"Spoofed location", at:"2026-12-10T21:00:00Z", still_banned:true},{name:"FakeFox", votes:1, checkins:2, reviews:0, reason:null, at:"2026-12-09T21:00:00Z", still_banned:false},{name:"GhostGPS", votes:1, checkins:1, reviews:0, reason:"Frozen GPS", at:"2026-12-08T21:00:00Z", still_banned:true}]}], fb_import_status: { connected: true, enabled: true, page_name: "The Meeting Bar Paphos", page_url: "https://www.facebook.com/themeetingbar", last_run_at: "2026-12-07T05:52:00Z", last_new: 2, last_posts: 1, last_error: null, total: 5 }, fb_import_run: null, fb_import_off: null, admin_fb_posts: [{ id: "fp1", venue: "meeting", name: "The Meeting Bar", message: "Live tonight: The Crazy Cowboy from 9pm!", url: "https://www.facebook.com/p1", at: "2026-12-10T12:00:00Z" }], admin_fb_post_decide: null, schedule_reliability: { total: 0, late: 0, partners: [], list: [] }, claim_perk: "K7M2QX", redeem_perk: { ok: true, title: "Free shot for Regulars", name: "Tester" }, friends_board: [], admin_flags: [], admin_run_schedule_check: "started", admin_discovery_score: { week: "2026-12-21", no_source: 68, weeks: [{ week: "2026-12-21", listed: 222, have: 180, joined: 9, asked: 1, sites: [{ site: "onradar", listed: 188, have: 154 }, { site: "Lima Events", listed: 34, have: 26 }] }, { week: "2026-12-14", listed: 200, have: 104, joined: 12, asked: 6, sites: [] }], copies: [{ site: "onradar", copies: 14, shows: 140 }] }, admin_schedule_review: { last: { started: "2026-12-07T05:37:00Z", finished: "2026-12-07T05:38:00Z", manual: false, report: { new: 6, bars: { "The Meeting Bar": { read: 82, new: 4 }, "Bor Dello": { error: "answered 503" } } } }, acts: [{ id: "q1", name: "MANIC MIKE", venue: "Du Soleil", suggest: null, suggest_name: null, events: [{ title: "Sunday Session", date: "2099-01-03" }] }, { id: "q2", name: "Ms Debonairs Drag Extravaganza", venue: "The Meeting Bar", suggest: "ms", suggest_name: "Ms Debonairs", events: [{ title: "Ms Debonairs Drag Extravaganza", date: "2099-12-18" }] }], gone: [{ event: "e9", title: "Karaoke", date: "2099-12-21", venue: "The Meeting Bar", claimed: false }], added: [{ title: "Chris Andre", date: "2099-12-19", venue: "The Meeting Bar", url: "https://themeetingbar.com/", event: "e8" }] }, admin_act_decide: "ms", sched_gone_decide: "kept", admin_safety: { flags: [{ id: "sf1", k: "member", t: "u-x", name: "FastFred", reason: "fast_points", detail: "420 points earned in the last 24 hours", at: "2026-12-10T02:07:00Z" }], holds: [{ k: "venue", t: "v9", name: "Speedy Bar", status: "frozen", since: "2026-12-09T02:07:00Z", pts: 85 }] }, admin_safety_flag: "frozen", admin_hold: "unfrozen", admin_overview: { accounts: 3, push: 1, week: { signups: [2,1], active: [3,2], checkins: [12,8], visits: [9,6], reviews: [2,0], follows: [4,4], going: [5,7], views: [120,90] }, top: [{ id: "meeting", name: "The Meeting Bar", visits: 5, checkins: 7, reviews: 1, views: 40 }], points: { balances: 120, holders: 3, earned: 160, spent: 30, taken: 10, biz_balances: 400, biz_earned: 450, biz_spent: 50 }, flags: 0 }, admin_resolve: "dismissed", admin_review_flag: { points: 5, reviews: 0, refunded: 0 }, current_collection: { month: "2026-12-01", ends: "2026-12-31", venues: ["baracas", "meeting"], needed: 5, visited: ["baracas"], collected: false, mine: [] }, set_show_regular: true, create_challenge: {}, end_challenge: true, my_mission: { week: "2026-12-07", ends: "2026-12-13", venue_id: "baracas", district: "Paphos", swapped: false, visited_at: null, reviewed_at: null, bonus_visit: 15, bonus_review: 15, likes: [] }, swap_mission: { week: "2026-12-07", ends: "2026-12-13", venue_id: "meeting", district: "Paphos", swapped: true, swaps: 1, swap_cost: 5, points: 7, visited_at: null, reviewed_at: null, bonus_visit: 15, bonus_review: 15, likes: ["Paphos"] }, log_view: null, log_tap: null, username_status: "ok", set_username: "SmokeTester", my_reviews: [], buy_item: null, vote_bar: 2,
  my_chat: { name: "Pal", friend: true, msgs: [{ id: 1, me: false, body: "Out tonight?", t: "2026-12-11T19:00:00Z", seen: true }, { id: 2, me: true, body: "Yes! Meeting Bar at 9", t: "2026-12-11T19:05:00Z", seen: true }] },
  send_friend_message: { id: 3, me: true, body: "See you there", t: "2026-12-11T19:06:00Z" },
  delete_friend_message: true,
  delete_friend_chat: 2,
  my_conversations: [{ name: "Pal", last: "Out tonight?", me: false, t: "2026-12-11T19:00:00Z", unread: 1 }],
  my_stamp_book: [{ id: "11111111-1111-1111-1111-111111111111", v: "baracas", t: "2026-12-04T19:30:00Z", ok: true, auto: false }, { id: "22222222-2222-2222-2222-222222222222", v: "baracas", t: "2026-12-05T20:10:00Z", ok: false, auto: false }],
  hide_stamp: true, set_look: null,
  admin_residency: { reviews: {}, members: {} },
  my_passport: { unlocked: { first_round: "2026-12-04T20:00:00Z", triple: "2026-12-04T20:00:00Z" }, progress: { first_round: [1, 1], triple: [3, 3], bar_hopper: [3, 5] }, stamps: [{ v: "baracas", n: THIS_MONTH_DAY, h: 21 }], points: 47, earned: 47, history: [], streak: 2, streak_done: false, badge: null, badges: [], frame: null, owned: [], freezes: 0, votes_left: 2, votes_by: { Paphos: 1 }, my_votes: {} },
  owner_detail: ownerDetailFake, my_fav_stats: [], set_fav_stats: null, owner_stats: { days: 7, ci_hours: { "22": 5, "23": 3 }, ci_weekdays: { "5": 6, "6": 2 }, st_hours: { "23": 6 }, st_weekdays: { "6": 6 }, deal_codes: 4, deal_used: 3, deal_used_prev: 1, deal_list: [{ title: "2-for-1 cocktails", regulars: false, given: 4, used: 3 }], checkins: 8, checkins_prev: 5, stays: 6, stays_prev: 3, views: 3, views_prev: 1, taps: 1, taps_prev: 0, daily: [{ day: "2026-12-09", n: 3 }], sources: { map: 2, search: 1 }, actions: { directions: 1 }, hours: { "21": 3 }, weekdays: { "3": 3 }, since: "2026-12-09", followers: 2, followers_new: 1, followers_prev: 0, favourites: 0, favourites_new: 0, going: 1, going_prev: 0, calendars: 0, past_shows: [] }, set_follow: true, set_going: true, set_favourite: true, set_my_calendar: true, submit_report: "00000000-0000-0000-0000-000000000000", save_plan: "00000000-0000-0000-0000-000000000000",
  my_insights: { views_7: 3, views_prev: 1, views_30: 5, daily: [], followers: 2, followers_7: 1, followers_prev: 0, going_7: 1, going_prev: 0, favourites: 0, plans: 0, shows: [] } };


const TBAR = { key: "baracas" };
// Opens the app in a fresh phone-sized browser tab. Read-only lookups reach the real database; known writes get a
// fake answer from FAKE_RPC; anything else is blocked (and listed in `blocked`), so a new write can never reach real data.
// LAG=400 slows every real database answer down by about that many milliseconds, like GitHub's computers, which are far from the
// database. A check that only passes here because answers are quick will fail with it: LAG=400 PART=1/4 node tests/smoke.js
const LAG = +process.env.LAG || 0, late = ()=>LAG && new Promise(done=>setTimeout(done, LAG * (0.5 + Math.random())));
// The four big public lists (places, acts, shows and taxis) are about 3 MB every time a page is opened. The first page reads them from
// the real database; pages opened in the next 10 minutes get the same answers from a copy on this computer. That makes the checks
// quicker, and stops them slowing the live site down for real people. FRESH=1 always reads the real lists.
const LISTS = /\/rest\/v1\/(venues|acts|events|taxis)\?.*limit=1000/, LIST_DIR = path.join(os.tmpdir(), "cn-test-lists");
const listFile = q => path.join(LIST_DIR, crypto.createHash("sha1").update(q.url()).digest("hex") + ".json");
const listGet = q => { try{ const f = listFile(q); return !process.env.FRESH && Date.now() - fs.statSync(f).mtimeMs < 10*60e3 ? fs.readFileSync(f, "utf8") : null; }catch(e){ return null; } };
async function listKeep(q){
  try{ const r = await q.response(), f = listFile(q); if(!r || r.status() > 206 || listGet(q)) return;
    const body = await r.text(); JSON.parse(body); fs.mkdirSync(LIST_DIR, {recursive:true}); fs.writeFileSync(f + "." + process.pid, body); fs.renameSync(f + "." + process.pid, f); }catch(e){} // the page may have been closed
}
async function openPage(browser, url, { welcome = false, errors = [] } = {}){
  const ctx = await browser.newContext({ ...devices["iPhone 13"], geolocation: { latitude: 34.7575, longitude: 32.4130 }, permissions: ["geolocation"] });
  if(!welcome) await ctx.addInitScript(()=>localStorage.setItem("cn-welcomed","1"));
  // The ready-made lists (tools/make_lists.mjs) are only made at an upload, so the checks behave as if there are none; the check about them brings its own
  await ctx.route(/\/data\/(lists|bios)\.json/, r=>r.fulfill({ status: 404, body: "" }));
  await ctx.route("**/rest/v1/**", async r=>{
    const url = r.request().url(), method = r.request().method();
    if(url.includes("/rpc/")){
      const fn = url.split("/rpc/")[1].split("?")[0];
      SENT[fn] = r.request().postData();
  // A fake can be a function of the arguments sent (owner_detail answers differently for each stats page)
      if(fn in FAKE_RPC){ const v = FAKE_RPC[fn], body = typeof v==="function" ? v(JSON.parse(r.request().postData() || "{}")) : v;
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body).split('"baracas"').join(JSON.stringify(TBAR.key)) }); }
      if(READ_RPC.includes(fn)){ await late(); return r.continue().catch(()=>{}); }
      blocked.push(fn); return r.fulfill({ status: 200, contentType: "application/json", body: "null" });
    }
    if(method !== "GET" && method !== "HEAD"){ blocked.push(method + " " + url.split("/rest/v1/")[1].split("?")[0]); return r.fulfill({ status: 204, body: "" }); }
    await late();
    const kept = method==="GET" && LISTS.test(url) ? listGet(r.request()) : null;
    return (kept ? r.fulfill({ status: 200, contentType: "application/json", body: kept }) : r.continue()).catch(()=>{}); // (the page may have been closed while it waited)
  });
  const page = await ctx.newPage();
  // Every answer from the database redraws the page, so a check that starts while some are still on their way can lose a
  // press or have its page redrawn. settle() waits until none are left (at most 10 seconds).
  const open = new Set();
  // What the old page was still asking for is never answered once the page opens afresh, so don't wait for it
  const afresh = q=>{ try{ return q.isNavigationRequest() && q.frame()===page.mainFrame(); }catch(e){ return false; } };
  page.on("request", q=>{ if(afresh(q)) open.clear(); else if(q.url().includes("/rest/v1/")) open.add(q); });
  for(const done of ["requestfinished", "requestfailed"]) page.on(done, q=>open.delete(q));
  page.on("requestfinished", q=>{ if(q.method()==="GET" && LISTS.test(q.url())) listKeep(q); });
  page.settle = async()=>{ const end = Date.now() + 10000; let quiet = 0; while(quiet < 3 && Date.now() < end){ await page.waitForTimeout(50); quiet = open.size ? 0 : quiet + 1; } };
  page.on("pageerror", e=>errors.push("Page error: " + e.message));
  page.on("console", m=>{ if(m.type()==="error" && !/Failed to load resource|favicon/.test(m.text())) errors.push("Console error: " + m.text()); });
  await page.goto(url);
  await page.waitForFunction(()=>typeof DATA!=="undefined" && DATA==="ready", null, { timeout: 45000 });
  // A real Paphos bar for checks that need one (any real bar can be merged or renamed, so it's chosen each run).
  // Fake answers that mention "baracas" are rewritten to this bar; checks use TBAR in the page.
  TBAR.key = await page.evaluate(()=>{ window.TBAR = BAR_KEYS.filter(k=>bars[k] && !bars[k].test && !bars[k].evOnly && bars[k].kind==="bar" && bars[k].dist==="Paphos").sort()[0]; return window.TBAR; });
  await page.waitForTimeout(600); await page.settle();
  return page;
}

// Small helpers used by both scripts
const helpers = page => ({
  text: ()=>page().evaluate(()=>document.body.innerText),
  openMenu: async()=>{ if(!(await page().$("#hmenu-panel"))){ await page().click("[data-hmenu]"); await page().waitForSelector("#hmenu-panel"); } },
  // close the pop-ups that can appear on their own (turn on notifications, feedback prompt) so clicks land
  calm: ()=>page().evaluate(()=>{ if(s.pushAsk==="show" || s.fbAsk){ s.pushAsk = "off"; s.fbAsk = false; render(true); } }),
  // Finds a button and presses it in one step. Finding it first and pressing it a moment later can miss: a list that finishes
  // loading in between redraws the page, and the press lands on a button that's no longer there.
  tap: sel=>page().evaluate(q=>{ const b = document.querySelector(q); if(!b) throw new Error("There's no " + q + " to press"); b.click(); }, sel),
  // Chooses an option from a list in one step, for the same reason
  pick: (sel, value)=>page().evaluate(([q, v])=>{ const l = document.querySelector(q); if(!l) throw new Error("There's no " + q + " to choose from"); l.value = v; if(l.value!==v) throw new Error(q + " has no option " + v);
    for(const n of ["input", "change"]) l.dispatchEvent(new Event(n, {bubbles:true})); }, [sel, value]),
  // Waits until something is true (up to 10 seconds), then goes on straight away. Use it for anything that comes from the
  // database: it usually answers in a quarter of a second, but the free plan has the odd moment when it takes three.
  until: (fn, msg, arg)=>page().waitForFunction(fn, arg, {timeout: 10000}).catch(()=>{ throw new Error(msg); }),
  signIn: async()=>{ await page().evaluate(()=>{ setAcct({ id: "00000000-0000-0000-0000-0000000000aa", name: "Test visitor", owner: {}, aown: {}, town: {} }); render(false); }); await page().settle(); },
  settle: ()=>page().settle(),
});
const must = (ok, msg)=>{ if(!ok) throw new Error(msg); };

module.exports = { TBAR, serve, chromium, devices, READ_RPC, FAKE_RPC, SENT, blocked, THIS_MONTH_DAY, openPage, listGet, helpers, must, ROOT };
