/* ===== Night Out Passport: achievements (rules and progress live in the database, migration 036) ===== */
// Tier sets the points and the tile's look (also written in words, never colour alone)
const ACH_TIER = {bronze:{pts:10, word:"Bronze"}, silver:{pts:25, word:"Silver"}, gold:{pts:50, word:"Gold"}, legend:{pts:100, word:"Legendary"}};
// One-time (lifetime) achievements are worth more than repeatable ones
const LIFE_PTS = {bronze:25, silver:60, gold:125, legend:250};
// Settings the team can change without an upload (migration 134): feature switches, prices, points and texts
let SETTINGS = {features:{}, prices:{}, biz_prices:{}, achv_points:{}, texts:{}};
const featOn = n => !SETTINGS.features || SETTINGS.features[n]!==false;
const priceOv = (it, p) => SETTINGS.prices && SETTINGS.prices[it]!=null ? +SETTINGS.prices[it] : p;
const bizPriceOv = (kind, it, p) => SETTINGS.biz_prices && SETTINGS.biz_prices[kind + ":" + it]!=null ? +SETTINGS.biz_prices[kind + ":" + it] : p;
const waysOv = (key, def) => { const t = SETTINGS.texts && SETTINGS.texts[key]; if(!t || !t.trim()) return def;
  return t.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{ const i = l.lastIndexOf(":"); return i > 0 ? [esc(l.slice(0, i).trim()), esc(l.slice(i + 1).trim())] : [esc(l), ""]; }); };
function applySettings(){ const b = document.body; if(!b) return; ["messages","shop","review_photos","leaderboards"].forEach(n=>b.classList.toggle("ft-off-" + n, !featOn(n))); }
async function loadSettings(){ if(!sb) return; const {data, error} = await sb.rpc("app_settings_public"); if(error || !data) return;
  SETTINGS = Object.assign({features:{}, prices:{}, biz_prices:{}, achv_points:{}, texts:{}}, data); applySettings(); render(true); }
setTimeout(loadSettings, 1500);
const achPts = a => { const o = a && SETTINGS.achv_points && SETTINGS.achv_points[a.code || a.id]; return o!=null ? +o : a && a.per==="life" ? LIFE_PTS[a.tier] : ACH_TIER[a.tier].pts; };
// Monthly ones (per night, month, weekend or year) can be earned again and again; Lifetime ones once (migration 058)
const ACH_GROUPS = [
  ["month","Big nights", [
    ["triple","🎯","Triple Threat","Visit 3 bars in one night.","silver"],
    ["marathon","🏃","Marathon Night","Visit 5 bars in one night.","gold"],
    ["dinner_drinks","🍽️","Dinner and Drinks","Eat at a restaurant or taverna, then go on to a bar, on the same night.","bronze"]]],
  ["month","Your month", [
    ["m_visits4","🍻","Out and About","4 verified visits in one month.","bronze"],
    ["m_visits12","🎉","Big Month","12 verified visits in one month.","silver"],
    ["m_visits20","🪩","Party Month","20 verified visits in one month.","gold"],
    ["m_new3","🧭","Explorer","Try 3 bars you’ve never been to in one month.","bronze"],
    ["m_new8","🗺️","Trailfinder","Try 8 new bars in one month.","silver"],
    ["m_weekends","📅","Every Weekend","Go out on 4 different weekends (Friday to Sunday) in one month.","silver"],
    ["m_shows3","🎤","Gig-goer","Catch 3 shows in one month (a verified visit at the bar while an act is playing).","bronze"],
    ["m_shows8","🎸","Music Lover","Catch 8 shows in one month.","silver"],
    ["m_rev3","✍️","Critic of the Month","Write 3 reviews in one month.","bronze"],
    ["m_rev10","📝","Prolific Critic","Write 10 reviews in one month.","silver"],
    ["m_stay90_3","🌙","Long Nights","Review 3 stays of 90 minutes or more in one month (stays the app checked automatically).","silver"],
    ["m_frnights4","🥂","Friends Month","Go out with friends on 4 nights in one month.","silver"],
    ["m_eat4","🍲","Eating Out","4 verified visits at restaurants or tavernas in one month.","bronze"],
    ["m_cafe4","☕","Coffee Month","4 verified visits at cafés in one month.","bronze"]]],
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
    ["many_hats","🎩","Many Hats","Be a Regular at 3 different bars in the same month.","gold", true],
    ["groupie","🎸","Groupie","See the same act play at 3 different bars in one month.","gold", true]]],
  ["life","Getting out", [
    ["first_round","🍻","First Round","Verify your first visit anywhere (a bar, taverna, restaurant, café or other venue).","bronze"],
    ["l_visits25","🙂","Familiar Face","25 verified visits.","silver"],
    ["l_visits100","🌃","Night Life","100 verified visits.","gold"],
    ["l_visits500","🌟","Living the Dream","500 verified visits.","legend"]]],
  ["life","Different bars", [
    ["bar_hopper","🗺️","Bar Hopper","Visit 10 different bars (hotel bars count; tavernas, restaurants and cafés have their own achievements).","bronze"],
    ["connoisseur","🥃","Connoisseur","Visit 25 different bars.","silver"],
    ["legend","👑","Legend of the Night","Visit 50 different bars.","gold"],
    ["l_bars100","🌍","Been Everywhere","Visit 100 different bars.","legend"]]],
  ["life","Tavernas", [
    ["tav1","🫒","Meze Night","Verify your first visit to a taverna.","bronze"],
    ["tav10","🏺","Taverna Trail","Visit 10 different tavernas.","silver"],
    ["tav25","🥙","Meze Master","Visit 25 different tavernas.","gold"],
    ["tav50","🏡","Village Table","Visit 50 different tavernas.","legend"]]],
  ["life","Restaurants", [
    ["rest5","🍝","Foodie","Visit 5 different restaurants.","bronze"],
    ["rest15","🍣","Taste Explorer","Visit 15 different restaurants.","silver"],
    ["rest40","👨‍🍳","Gourmet","Visit 40 different restaurants.","gold"],
    ["rest100","🌟","Island Palate","Visit 100 different restaurants.","legend"]]],
  ["life","Cafés", [
    ["cafe3","☕","Coffee Run","Visit 3 different cafés.","bronze"],
    ["cafe10","🥐","Café Hopper","Visit 10 different cafés.","silver"],
    ["cafe25","🧋","Frappé Fanatic","Visit 25 different cafés.","gold"],
    ["cafe60","🫘","Bean Counter","Visit 60 different cafés.","legend"]]],
  ["life","Theatres and other venues", [
    ["stage1","🎭","Opening Night","Verify your first visit to a theatre, hall or other venue for shows.","bronze"],
    ["stage5","🎟️","Culture Vulture","Visit 5 different venues for shows.","silver"],
    ["stage15","🚪","Stage Door","Visit 15 different venues for shows.","gold"]]],
  ["life","Mix it up", [
    ["hotel3","🏨","Resort Life","Visit 3 different hotel bars.","bronze"],
    ["mix_it_up","🎨","Mix It Up","Visit 4 different kinds of place: bars, tavernas, restaurants, cafés or venues for shows.","silver"]]],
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
    ["l_shows10","🎶","Live Music Fan","Catch 10 shows (a verified visit at the bar while an act is playing).","bronze"],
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
    ["with_friends","🍻","Out with Friends","Check in at the same place on the same night as a friend.","bronze"],
    ["l_frnights10","🎉","Squad Goals","Go out with friends on 10 nights.","silver"],
    ["l_frnights50","💞","Always In","Go out with friends on 50 nights. Any friends count, a different one each night is fine.","gold"]]],
  ["life","Leaderboard", [
    ["l_lb_m10","📊","Leaderboard Regular","Finish in the top 10 in 6 different months.","gold"],
    ["l_lb_m1","👑","Hall of Legends","Finish top of the leaderboard in 3 different months.","legend"]]],
  ["life","Loyalty", [
    ["loyal_fan","💛","Loyal Fan","Follow the same bar or act for a whole year.","silver"],
    ["ride_or_die","🛡️","Ride or Die","Follow the same bar or act for 3 years.","gold"]]],
  ["month","Matchday", [
    ["m_match4","📺","Match Month","Watch 4 matches at a bar in one month.","bronze"],
    ["m_match10","🏟️","Can’t Miss a Game","Watch 10 matches at a bar in one month.","silver"],
    ["hat_trick","⚽","Hat-Trick","Watch 3 matches at a bar in one night.","gold"],
    ["boxing_day","🎄","Boxing Day Football","Watch a football match at a bar on Boxing Day (26 December).","silver"]]],
  ["life","Sports fan", [
    ["kick_off","📺","Kick-Off","Watch your first match at a bar (check in at a bar showing it while it’s on).","bronze"],
    ["l_match10","🧣","Matchday Regular","Watch 10 matches at a bar.","silver"],
    ["l_match50","🏟️","Terrace Legend","Watch 50 matches at a bar.","gold"],
    ["l_match150","🏆","Ultra","Watch 150 matches at a bar.","legend"],
    ["all_rounder","🎽","All-Rounder","Watch 3 different sports at a bar (football, darts, boxing…).","silver"],
    ["true_colours","❤️","True Colours","Watch the same team play 10 times at a bar.","gold"],
    ["away_days","🚌","Away Days","Watch matches at 5 different bars.","silver"],
    ["fight_night","🥊","Fight Night","Watch a boxing or MMA fight at a bar.","bronze"],
    ["oche","🎯","On the Oche","Watch 3 darts sessions at a bar.","silver"]]],
  ["life","Hidden", [
    ["trailblazer","🧭","Trailblazer","Be the very first person to verify a visit at a place.","silver", true],
    ["mission_master","🎯","Mission Master","Complete 4 weekly missions (visit and review).","gold", true],
    ["seven_nights","📅","Seven Nights","Verified visits on every night of the week: Monday to Sunday, in any weeks.","silver", true],
    ["old_haunt","🕰️","Old Haunt","Go back to a place a year or more after your first verified visit there.","gold", true],
    ["first_word","🖋️","First Word","Write the very first review of 3 bars or acts.","silver", true]]]
];
const ACH_REPEAT = new Set();
const ACH = {}; for(const [per, , list] of ACH_GROUPS) for(const [code, icon, name, desc, tier, hidden] of list){ ACH[code] = {code, icon, name, desc, tier, hidden:!!hidden, per}; if(per==="month") ACH_REPEAT.add(code); }
// Levels have no cap. Level 1 to 2 costs one first night out; each level after costs 20% more than the one before.
// Visitors: 65 = full starter quest 35 + verified visit 2 + new-bar bonus 3 + review 5 + First Round 10 + First Verdict 10.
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
const PT_WAYS = [["Your birthday (if you’ve added your date of birth): a gift to spend, not counted towards your level or leaderboards", "50"], ["Starter quest: each of the 5 first steps", "5"], ["Finishing the whole starter quest", "+10 bonus"], ["Verified visit (check in, then “Confirm”)", "2"], ["A long stay the phone app checked automatically: for every full 30 minutes after the first 30", "+1, up to +8"], ["Watching a match at a bar that’s showing it: 20 minutes or more of it, checked by the app / checked in by hand from 15 minutes before it starts", "8 / 4"], ["Group bonus: 2 or more people on the same plan verify a stay at the same stop. Each stop counts on its own: everyone who made it to that stop gets the bonus on their points there (check-in, stay time and reviews). Added the next morning; reviews written later, up to 7 days after the night, get it too", "+50% per extra person at that stop, up to +300%"], ["First visit to a bar you haven’t been to before", "+3 bonus"], ["Review after a verified visit confirmed by hand", "5"], ["Review after a stay the app checked automatically", "6 (under 1 hour), 8 (1 hour+), 10 (1½ hours+), 14 (2 hours+), 20 (3 hours+)"], ["This week’s mission: verified visit at your mission bar", "+15 bonus"], ["This week’s mission: review that visit", "+15 bonus"], ["First ever review of a bar or an act", "+10 bonus"], ["First review of a show (an act’s night at a bar)", "+5 bonus"], ["Be a Regular at a bar (3 nights there, each within 30 days of the last)", "+10 each bar, each month you keep it up"], ["District collection: 3 of a district’s 5 featured bars this month", "+15"], ["Island collection: a featured bar in every district this month", "+50"], ["Finish a challenge set by a bar", "the bar’s reward"], ["A thank-you from a bar to its Regulars", "the bar’s gift"], ["A problem report our team fixes", "5"], ["Repeatable achievement (monthly, seasonal, big nights)", "10 to 100, more for harder ones"], ["One-time (lifetime) achievement", "25 to 250, more for harder ones"]];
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
  if(/^reveal:/.test(h.f || "")) return "Revealed a hidden achievement" + (ACH[h.f.split(":")[1]] ? ": " + ACH[h.f.split(":")[1]].name : "");
  if(h.f==="pin") return "Bought review pinning";
  if(/^founder/.test(h.f || "")) return "Bought the Beta Founder collectible";
  if(/^frame:/.test(h.f || "")) return "Bought the " + (FRAMES[h.f.split(":")[1]] || "frame");
  if(/^video/.test(h.f || "")) return "Unlocked review videos";
  if(/^photos:/.test(h.f || "")) return h.f==="photos:4" ? "Unlocked more review photos" : "Unlocked review photos";
  if(/^ban:/.test(h.f || "")) return "Bought a banner: " + ((MEMBER_BANNERS[h.f.slice(4)] || [0, "achievement"])[1]);
  if(h.r==="mission") return /^visit:/.test(h.f) ? "Weekly mission: visit" : "Weekly mission: review";
  if(h.r==="stay") return "Stayed a while (checked automatically)";
  if(h.r==="plan_bonus") return /^planrev:/.test(h.f || "") ? "Group bonus on a review" : "Group bonus at " + bar((h.f || "").split(":")[2]);
  if(h.r==="first_review") return /^show:/.test(h.f) ? "First review of a show" : /^act:/.test(h.f) ? "First review of an act" : "First review of a bar";
  return h.r==="visit" ? "Verified visit: " + bar(h.f.split(":")[0]) : h.r==="new_bar" ? "New bar bonus: " + bar(h.f) : h.r==="review" ? "Review" : h.r==="report" ? "Problem report fixed" : h.r==="achievement" ? "Achievement: " + (ACH[h.f] ? ACH[h.f].name : "unlocked") : /^username:/.test(h.f) ? "Changed display name" : /^freeze/.test(h.f) ? "Bought a streak freeze" : /^frame:/.test(h.f) ? "Bought the " + ((SHOP_ITEMS.find(x=>h.f.startsWith(x[0]+":")) || [0,"a"])[1]) : /^slot:/.test(h.f) ? "Bought a badge slot" : /^vote:/.test(h.f) ? "Bar of the Month vote: " + bar(h.f.split(":")[1]) : /^boost:/.test(h.f) ? "Bar of the Month boost: " + bar(h.f.split(":")[1]) : "Points spent";
}
s.pp = null; s.achNew = null;
async function loadPassport(celebrate){
  if(!sb || !s.acct){ s.pp = null; return; }
  const me = s.acct.id, gone = () => !s.acct || s.acct.id!==me; // signed out while it was on its way: it isn't for this page any more
  if(!s.sq || !s.sq.complete){
    const sq = await sb.rpc("starter_quest"); if(gone()) return;
    if(!sq.error && sq.data){ if(sq.data.complete && (!s.sq || !s.sq.complete) && ((s.mission && s.mission.locked) || (s.coll && s.coll.locked))) Promise.all([loadMission(), loadCollection()]).then(()=>render(true)); s.sq = sq.data; if(sq.data.new > 0 && !s.note) toolNote(sq.data.complete ? "Starter quest complete!" : "Starter quest", sq.data.complete ? `+${sq.data.new} points. You’ve done all five first steps. Welcome to Cyprus Nights!` : `+${sq.data.new} points for your first steps. Keep going: see the Starter quest in your Night Out Passport.`); }
  }
  const {data, error} = await sb.rpc("my_passport"); if(gone()) return;
  if(error || !data) return false;
  s.pp = data; loadBook();
  // Celebrate unlocks this phone hasn't shown yet (only recent ones, so a new phone doesn't replay old wins)
  const key = "cn-ach-seen-" + me, seen = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  const fresh = Object.keys(data.unlocked || {}).filter(c=>ACH[c] && !seen.has(c) && Date.now() - Date.parse(data.unlocked[c]) < 7*864e5);
  Object.keys(data.unlocked || {}).forEach(c=>seen.add(c));
  localStorage.setItem(key, JSON.stringify([...seen]));
  if(celebrate !== false && fresh.length) s.achNew = fresh;
}
// The stamps come on their own, so the rest of the passport doesn't wait for them
async function loadBook(){
  const pp = s.pp; if(!sb || !pp) return;
  pp.bookBusy = true;
  const {data, error} = await sb.rpc("my_stamp_book");
  pp.bookBusy = false; if(!error) pp.book = Array.isArray(data) ? data : [];
  if(s.pp===pp) render(true);
  return !error;
}
const levelOf = pts => levelCalc(pts, ACH_NAMES);
// Badges people chose to show next to their name on reviews (only reviews posted with a name)
const REV_BADGE = {}, REV_STYLE = {};
async function loadReviewBadges(){
  if(!sb) return;
  const [{data}, st] = await Promise.all(["review_flair", "review_name_styles"].map(f=>allRows(()=>sb.rpc(f).order("review_id"))));
  for(const k in REV_STYLE) delete REV_STYLE[k];
  ((st && !st.error && st.data) || []).forEach(x=>{ if(NAME_STYLES[x.style]) REV_STYLE[x.review_id] = x.style; });
  for(const k in REV_BADGE) delete REV_BADGE[k];
  (data || []).forEach(x=>{ REV_BADGE[x.review_id] = {code:badgeInfo(x.badge) ? x.badge : null, extra:(x.badges || []).filter(c=>badgeInfo(c)), frame:FRAMES[x.frame] ? x.frame : null, earned:x.earned, reps:x.reps || {}, regular:!!x.regular, name:x.name || "", banner:MEMBER_BANNERS[x.banner] ? x.banner : null}; });
}
// Frames bought with points, shown around a display name. Decorative only: the name itself carries the meaning.
const STYLE_CAT = [{"id": "stone", "n": "stone", "f": "stone", "label": "Stone", "tier": "everyday", "anim": 0, "price": 15, "fprice": 20, "d": "Speckled grey stone. Everyone starts somewhere"}, {"id": "wood", "n": "wood", "f": "wood", "label": "Driftwood", "tier": "everyday", "anim": 0, "price": 15, "fprice": 20, "d": "Wood grain you can actually see"}, {"id": "seaglass", "n": "seaglass", "f": "seaglass", "label": "Sea glass", "tier": "everyday", "anim": 0, "price": 20, "fprice": 25, "d": "Frosted aqua glass, washed up on a Cyprus beach"}, {"id": "bronze", "n": "bronze", "f": "bronze", "label": "Bronze", "tier": "everyday", "anim": 0, "price": 30, "fprice": 40, "d": "Shiny bronze, like a third-place medal"}, {"id": "chalk", "n": "chalk", "f": "chalk", "label": "Chalkboard", "tier": "everyday", "anim": 0, "price": 30, "fprice": 40, "d": "Hand-written chalk on a pub specials board"}, {"id": "sunset", "n": "sunset", "f": "sunset", "label": "Sunset", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "An orange-to-pink fade"}, {"id": "neon", "n": "neon", "f": "neon", "label": "Neon", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "A bright neon glow"}, {"id": "candy", "n": "candy", "f": "candy", "label": "Candy", "tier": "bright", "anim": 0, "price": 50, "fprice": 60, "d": "Pink and blue, like a fairground"}, {"id": "silver", "n": "silver", "f": "silver", "label": "Silver", "tier": "metal", "anim": 0, "price": 60, "fprice": 75, "d": "Bright silver"}, {"id": "gold", "n": "gold", "f": "gold", "label": "Gold", "tier": "metal", "anim": 0, "price": 100, "fprice": 125, "d": "Warm gold"}, {"id": "pearl", "n": "pearl", "f": "pearl", "label": "Pearl", "tier": "metal", "anim": 0, "price": 150, "fprice": 190, "d": "Soft pearly white with a hint of colour"}, {"id": "platinum", "n": "platinum", "f": "platinum", "label": "Platinum", "tier": "metal", "anim": 0, "price": 200, "fprice": 250, "d": "Cool, rare platinum"}, {"id": "amethyst", "n": "amethyst", "f": "amethyst", "label": "Amethyst", "tier": "gem", "anim": 0, "price": 250, "fprice": 310, "d": "Deep purple gemstone"}, {"id": "sapphire", "n": "sapphire", "f": "sapphire", "label": "Sapphire", "tier": "gem", "anim": 0, "price": 350, "fprice": 440, "d": "Rich royal-blue sapphire"}, {"id": "emerald", "n": "emerald", "f": "emerald", "label": "Emerald", "tier": "gem", "anim": 0, "price": 350, "fprice": 440, "d": "Vivid emerald green"}, {"id": "ruby", "n": "ruby", "f": "ruby", "label": "Ruby", "tier": "gem", "anim": 0, "price": 400, "fprice": 500, "d": "Blood-red ruby"}, {"id": "majestic", "n": "glow", "f": "legend", "label": "Majestic purple", "tier": "anim", "anim": 1, "price": 450, "fprice": 560, "d": "A slow purple glow"}, {"id": "ocean", "n": "ocean", "f": "ocean", "label": "Ocean", "tier": "anim", "anim": 1, "price": 500, "fprice": 625, "d": "Waves of blue rolling through"}, {"id": "ember", "n": "ember", "f": "ember", "label": "Embers", "tier": "anim", "anim": 1, "price": 550, "fprice": 690, "d": "Glowing embers that pulse softly"}, {"id": "fire", "n": "fire", "f": "fire", "label": "Fire", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Flickering flames"}, {"id": "ice", "n": "ice", "f": "ice", "label": "Ice", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Frosted and glowing"}, {"id": "leaves", "n": "leaves", "f": "leaves", "label": "Leaves", "tier": "anim", "anim": 2, "price": 800, "fprice": 1000, "d": "Green, with leaves blowing in the breeze"}, {"id": "lightning", "n": "lightning", "f": "lightning", "label": "Lightning", "tier": "anim", "anim": 2, "price": 1000, "fprice": 1250, "d": "Flashes like a storm"}, {"id": "sparkle", "n": "sparkle", "f": "sparkle", "label": "Sparkling gold", "tier": "anim", "anim": 2, "price": 1300, "fprice": 1625, "d": "Gold that shines and twinkles"}, {"id": "diamond", "n": "diamond", "f": "diamond", "label": "Diamond", "tier": "anim", "anim": 3, "price": 1800, "fprice": 2250, "d": "Bright white with a glint of light"}, {"id": "aurora", "n": "aurora", "f": "aurora", "label": "Aurora", "tier": "magic", "anim": 2, "price": 2200, "fprice": 2750, "d": "The colours of the northern lights, always moving"}, {"id": "galaxy", "n": "galaxy", "f": "galaxy", "label": "Galaxy", "tier": "magic", "anim": 3, "price": 2700, "fprice": 3375, "d": "A night sky with drifting stars"}, {"id": "arcane", "n": "arcane", "f": "arcane", "label": "Arcane", "tier": "magic", "anim": 3, "price": 3200, "fprice": 4000, "d": "Purple magic with arcane missiles flying around"}, {"id": "phoenix", "n": "phoenix", "f": "phoenix", "label": "Phoenix", "tier": "magic", "anim": 3, "price": 3800, "fprice": 4750, "d": "Flames that rise and are reborn, with sparks flying up"}, {"id": "celestial", "n": "celestial", "f": "celestial", "label": "Celestial", "tier": "majestic", "anim": 3, "price": 4500, "fprice": 5625, "d": "A golden sun and silver moon circling your name"}, {"id": "dragon", "n": "dragon", "f": "dragon", "label": "Dragonfire", "tier": "majestic", "anim": 3, "price": 5500, "fprice": 6875, "d": "Shimmering dragon scales and a sweep of dragon fire"}, {"id": "chroma", "n": "chroma", "f": "chroma", "label": "Chromaflair", "tier": "majestic", "anim": 3, "price": 7000, "fprice": 8750, "d": "Every colour at once, endlessly shifting, with stars in orbit"}, {"id": "infinity", "n": "infinity", "f": "infinity", "label": "Infinity", "tier": "majestic", "anim": 3, "price": 9000, "fprice": 11250, "d": "A black hole: a spinning ring of fire with light being pulled in. The rarest thing in Cyprus Nights"}];
// One catalogue for name colours and frames (108). Prices match public._style_catalog(); frames cost a quarter more.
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
const extraBadges = (list, reps) => (list || []).map(c=>[c, badgeInfo(c)]).filter(x=>x[1]).map(([c, b])=>` <span class="tag rbadge" title="${b.name}: ${b.desc}${ACH[c] ? repTitle(c, reps) : ""}"${biA("m", c, reps && reps[c])}><span aria-hidden="true">${b.icon}</span><span class="sr-only">${b.name}${ACH[c] ? repTitle(c, reps) : ""}</span>${ACH[c] ? repTxt(c, reps, true) : /^lvl:/.test(c) ? `<span aria-hidden="true">${c.slice(4)}</span>` : ""}</span>`).join("");
const revName = r => { const b = REV_BADGE[r.id]; if(!b || r.user==="A Cyprus Nights member") return esc(r.user);
  const nm = nameFr(esc(r.user), b.frame, REV_STYLE[r.id]) + founderTag(b.name), reg = b.regular ? ` <span class="tag" title="Visited on 3 or more nights that month">👑 Regular</span>` : "";
  return (b.name ? `<button class="lnk" data-member="${esc(b.name)}" aria-label="See ${esc(b.name)}’s trophies">${nm}</button>` : nm) + tagLn(b.name) + reg + (b.banner ? " " + memberBanner(b.banner, b.reps, true) : ""); };
const revBadge = r => { const b = REV_BADGE[r.id]; if(!b || r.user==="A Cyprus Nights member" || (!b.code && !(b.extra || []).length)) return ""; const a = b.code && badgeInfo(b.code), l = levelOf(b.earned);
  return (a ? ` <span class="tag rbadge" title="${a.name}: ${a.desc}${repTitle(b.code, b.reps)}"${biA("m", b.code, b.reps && b.reps[b.code])}>${a.icon} ${a.name}${repTxt(b.code, b.reps, true)} · Level ${l.level}</span>` : ` <span class="tag rbadge">Level ${l.level}</span>`) + extraBadges(b.extra, b.reps); };
function achScore(){
  const pts = (s.pp && +s.pp.earned) || 0; // levels follow points earned, so spending points later never lowers a level
  return Object.assign({pts}, levelOf(pts));
}
function achTile(a, big){
  const un = s.pp && s.pp.unlocked && s.pp.unlocked[a.code], pr = (s.pp && s.pp.progress && s.pp.progress[a.code]) || [0, 1];
  const pct = Math.round(100 * Math.min(pr[0], pr[1]) / pr[1]), t = ACH_TIER[a.tier];
  const when = un ? new Date(un).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"}) : "";
  if(a.code==="birthday" && !un && !(s.demo && s.demo.birth_date)) return `<li class="ach ach-off ach-na"><span class="ach-ic" aria-hidden="true">🚫</span><span class="ach-tx"><b>${a.name}</b><span class="ach-d">${a.desc}</span><span class="ach-m"><b>Unavailable:</b> we don’t know your birthday. Add your date of birth under “About you” on your account page to make this one possible. It’s optional and private.</span><span class="ach-m">${t.word} · ${t.pts} points · 🔁 every year</span></span></li>`;
  const revealed = a.hidden && !un && s.pp && (s.pp.owned || []).includes("reveal:" + a.code);
  if(a.hidden && !un && !revealed){
    const cost = Math.floor(achPts(a) / 2), have = (s.pp && +s.pp.points) || 0, ask = s.revAsk===a.code;
    const btn = !s.acct ? "" : ask ? `<span class="ach-m" role="alert"><b>Spend ${cost} points to reveal this secret?</b></span><span class="chips"><button class="cta" data-reveal="go" data-v="${a.code}">Yes, reveal it</button><button data-reveal="no">Not now</button></span>`
      : have >= cost ? `<button data-reveal="ask" data-v="${a.code}">🔍 Reveal the secret for ${cost} points</button>` : `<button disabled aria-disabled="true">🔍 Reveal for ${cost} points</button><span class="ach-m">You have ${have} points</span>`;
    return `<li class="ach ach-off ach-hid"><span class="ach-ic" aria-hidden="true">❔</span><span class="ach-tx"><b>${a.name}</b> <span class="tag">❔ Hidden</span><span class="ach-d">How to unlock it is a secret. Keep exploring to discover it, or reveal it for half of what it’s worth.</span><span class="ach-m">${t.word} · ${achPts(a)} points</span>${s.revErr===a.code ? `<span class="un-bad" role="alert">That didn’t work. Please try again.</span>` : ""}${btn}</span></li>`;
  }
  return `<li class="ach ${un ? "ach-on t-" + a.tier : "ach-off"}${big ? " big" : ""}">
    <span class="ach-ic" aria-hidden="true">${un ? a.icon : "🔒"}</span>
    <span class="ach-tx"><b>${a.name}</b>${revealed ? ` <span class="tag">🔓 Secret revealed</span>` : ""}<span class="ach-d">${a.desc}</span>
    <span class="ach-m">${t.word} · ${achPts(a)} points · ${un ? "Unlocked " + when : "Locked"}${ACH_REPEAT.has(a.code) ? " · 🔁 again and again" : ""}</span>${un && s.pp && s.pp.repeats && s.pp.repeats[a.code] ? `<span class="ach-m"><b>${timesTxt(a.code, s.pp.repeats[a.code][0])}</b> · ${repWhen(a.code, s.pp.repeats[a.code][1])}</span>` : ""}
    ${un && !big ? `<button class="lnk ach-sh" data-achshare="${a.code}" aria-label="Share ${a.name}">Share</button>` : ""}${un || big ? "" : `<span class="ach-bar" role="progressbar" aria-label="${a.name} progress" aria-valuemin="0" aria-valuemax="${pr[1]}" aria-valuenow="${pr[0]}"><span style="width:${pct}%"></span></span><span class="ach-m">${pr[0]} of ${pr[1]}</span>`}</span></li>`;
}
// Weekly mission (046_missions.sql): one bar a week, +15 for a verified visit there and +15 for reviewing it.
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
    <ul class="mission-steps">${step(!!m.visited_at, `Check in, then tap “Confirm” 15 minutes later: <b>+${m.bonus_visit} bonus points</b>`)}${step(!!m.reviewed_at, `Review that visit (within 7 days): <b>+${m.bonus_review} bonus points</b>`)}</ul>
    ${s.missionErr ? `<p role="alert" style="color:var(--accent)">${s.missionErr}</p>` : ""}
    ${!m.visited_at && (m.options || []).length ? `<div class="mission-pick"><p><b>Pick this week’s bar:</b></p><div class="chips">${m.options.filter(v=>bars[v]).map(v=>`<button data-mission="choose" data-v="${esc(v)}">${esc(bars[v].name)}${bars[v].area ? ` <span class="muted">· ${esc(bars[v].area)}</span>` : ""}</button>`).join("")}</div></div>` : ""}
    <div class="chips">${b ? `<button class="cta" data-mission="open">Open ${name}</button>` : ""}${!m.visited_at && !(m.options || []).length ? `<button data-mission="pick">🎯 Choose from 3 bars (${m.pick_cost || 15} points)</button>` : ""}${!m.visited_at ? `<button data-mission="swap">${m.swap_cost ? `Swap for another bar (${m.swap_cost} points)` : "Swap for another bar (free)"}</button>` : ""}</div>
    ${!m.visited_at ? `<p class="muted" style="margin:4px 0 0">${m.swap_cost ? `You’ve used this week’s free swap. Each extra swap costs ${m.swap_cost} points${m.points != null ? ` (you have ${m.points})` : ""}.` : "Your first swap each week is free. After that, each swap costs 5 points."} You can swap until you’ve visited.</p>` : ""}${likeHint}</div>`;
}
function missionBanner(k){
  const m = s.mission; if(!m || m.none || m.locked || m.venue_id!==k || m.reviewed_at) return "";
  return `<div class="mission"><h4>🎯 This is your mission this week</h4><p>${m.visited_at ? `Visit done, nice one! Review this visit within 7 days for <b>+${m.bonus_review} bonus points</b>.` : `Check in here and tap “Confirm” 15 minutes later for <b>+${m.bonus_visit} bonus points</b>, then review the visit for <b>+${m.bonus_review} more</b>. Ends ${mDay(m.ends)}.`}</p></div>`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-mission]"); if(!b || !s.mission) return;
  if(b.dataset.mission==="open"){ openBar(s.mission.venue_id); return; }
  if(b.dataset.mission==="pick"){
    const c = s.mission.pick_cost || 15;
    if(!confirm(`See 3 bars that fit you and pick this week’s mission? This costs ${c} points.`)) return;
    b.disabled = true; s.missionErr = "";
    const {data, error} = await sb.rpc("mission_choices");
    if(error) s.missionErr = /not_enough_points/.test(error.message) ? `You need ${c} points to choose your mission. Verified visits and reviews earn points.` : /nothing_else|no_options/.test(error.message) ? "There aren’t other bars that fit your districts right now." : /already_visited/.test(error.message) ? "You’ve already visited your mission bar this week." : "That didn’t work. Please try again.";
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
    if(error){ s.missionErr = /nothing_else/.test(error.message) ? "There’s no other bar that fits your districts right now." : /not_enough_points/.test(error.message) ? `You need ${s.mission.swap_cost || 5} points to swap again. Verified visits and reviews earn points.` : /already_visited/.test(error.message) ? "You’ve already visited your mission bar this week, so it can’t be swapped." : "That didn’t work. Please try again."; }
    else { s.mission = data; if(c) loadPassport(false).then(()=>render(true)); toolNote("Mission swapped", "Your new mission bar is " + (bars[data.venue_id] ? bars[data.venue_id].name : "ready") + "."); }
    render(true);
  }
});
// Per-bar extras: Regulars (048), challenges (049) and Regulars' perks, fetched once per bar. If the database can't be reached
// nothing is kept, so opening the page again, or the connection coming back, tries again (see late(), 03_account.js).
s.regs = {}; s.chals = {}; s.perks = {};
async function loadExtras(k){
  const [a, c, pk] = await Promise.all([sb.rpc("bar_regulars", {p_venue:k}), sb.rpc("bar_challenges", {p_venue:k}), sb.rpc("bar_perks", {p_venue:k})]);
  if([a, c, pk].some(r=>r.error && netErr(r.error))) return false;
  const got = (r, empty) => (!r.error && r.data) || empty;
  s.perks[k] = got(pk, {count:0, deals:[]}); s.regs[k] = got(a, {count:0, last_month:0, names:[]}); s.chals[k] = got(c, {running:[], past:[]});
}
function barExtras(k, force){
  const key = "x:" + k; if(!sb || (!force && (LATE[key] || (s.regs[k] && s.chals[k])))) return;
  LATE[key] = "busy";
  return (force ? loadExtras(k).catch(()=>false) : once(key, ()=>loadExtras(k))).then(ok=>{
    if(ok===false && !s.chals[k]) LATE[key] = "failed"; else delete LATE[key];
    if((s.view==="bar" || s.view==="dash") && s.id===k) render(true);
  });
}
const shortDay = d => new Date(d).toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
// "This visit counts towards…": progress shown where it matters, on the bar's own page
// Which "different places" ladder a place counts towards (migration 186: bar achievements count bars only)
const KIND_LADDER = {bar:{word:"bar", many:"bars", codes:["bar_hopper","connoisseur","legend","l_bars100"]},
  taverna:{word:"taverna", many:"tavernas", codes:["tav1","tav10","tav25","tav50"]},
  restaurant:{word:"restaurant", many:"restaurants", codes:["rest5","rest15","rest40","rest100"]},
  cafe:{word:"café", many:"cafés", codes:["cafe3","cafe10","cafe25","cafe60"]},
  event_venue:{word:"venue", many:"venues for shows", codes:["stage1","stage5","stage15"]},
  hotel:{word:"hotel bar", many:"hotel bars", codes:["hotel3"]}};
function nudgeCard(k){
  if(!s.acct || !s.pp) return "";
  const st = s.pp.stamps || [], pr = s.pp.progress || {}, un = s.pp.unlocked || {}, lines = [];
  const visited = st.some(x=>x.v===k), tonight = nightOf(), tonightHere = st.some(x=>x.v===k && x.n===tonight);
  const next = codes => codes.find(c=>!un[c] && pr[c]);
  if(!visited){
    const kd = isHotelBar(k) ? "bar" : kindOf(k), L = KIND_LADDER[kd];
    lines.push(`New ${kindWord(k)} for you: <b>+3 bonus points</b> on your first verified visit.`);
    const c = next(L.codes); if(c) lines.push(`Counts towards <b>${ACH[c].name}</b>: ${pr[c][0]} of ${pr[c][1]} ${L.many} so far.`);
    if(isHotelBar(k)){ const h = next(KIND_LADDER.hotel.codes); if(h) lines.push(`Counts towards <b>${ACH[h].name}</b>: ${pr[h][0]} of ${pr[h][1]} hotel bars so far.`); }
  }
  if(!tonightHere && (kindOf(k)==="bar" || isHotelBar(k))){ // bars-in-a-night achievements count bars only
    const n = new Set(st.filter(x=>x.n===tonight && bars[x.v] && (kindOf(x.v)==="bar" || isHotelBar(x.v))).map(x=>x.v)).size;
    if(n >= 1){ const c = next(["triple","marathon"]); if(c) lines.push(n + 1 >= pr[c][1] ? `One more bar tonight unlocks <b>${ACH[c].name}</b>!` : `Bar ${n + 1} tonight: counts towards <b>${ACH[c].name}</b> (${n} of ${pr[c][1]} so far).`); }
  }
  const r = s.regs[k];
  if(r && !r.me && r.my_nights != null && !tonightHere) lines.push(r.my_nights >= 2 ? `One more night here within 30 days makes you a <b>👑 Regular</b> (+10 points).` : `${r.my_nights} of 3 nights here to become a <b>👑 Regular</b> (each within 30 days of the last).`);
  const co = s.coll;
  if(co && !co.locked) collSets(co).filter(x=>x.venues.includes(k) && !x.collected && !(x.visited || []).includes(k)).forEach(x=>lines.push(x.scope==="all"
    ? `Featured in this month’s <b>🏝️ island collection</b>: ${x.have} of ${x.needed} districts covered${(x.visited || []).some(v=>bars[v] && bars[v].dist===bars[k].dist) ? " (you already have " + esc(bars[k].dist) + ")" : ""}.`
    : `Featured in this month’s <b>🎟 ${esc(x.scope)} collection</b>: ${x.have} of ${x.needed} collected.`));
  if(!lines.length) return "";
  return `<div class="card nudge"><h3>🎯 A verified visit here counts towards</h3><ul>${lines.slice(0, 5).map(l=>`<li>${l}</li>`).join("")}</ul></div>`;
}
function challengeCard(k){
  const c = s.chals[k]; if(!c || !(c.running || []).length) return "";
  return `<div class="card"><h3>🏁 Challenge${c.running.length > 1 ? "s" : ""} from ${esc(bars[k].name)}</h3>${c.running.map(x=>{
    const left = Math.max(0, x.places - x.done);
    return `<div class="chal"><p><b>Visit on ${x.nights} different nights by ${shortDay(x.ends_at)}: +${x.reward} points</b>, paid for by the bar.</p>
      <p class="muted">${left ? `${left} of ${x.places} place${x.places===1?"":"s"} left.` : "All places have been taken."}${s.acct ? (x.me_done ? " ✓ You’ve finished this one!" : ` You: ${Math.min(x.my_nights || 0, x.nights)} of ${x.nights} nights.`) : " Sign in and check in to take part."}</p></div>`; }).join("")}
    <p class="muted" style="margin:6px 0 0">Nights count when you check in and tap “Confirm” 15 minutes later.</p></div>`;
}
function regularsCard(k){
  const r = s.regs[k]; if(!r) return "";
  if(!r.count && !r.me) return "";
  const until = r.my_until ? new Date(r.my_until + "T12:00").toLocaleDateString("en-GB", {weekday:"long", day:"numeric", month:"long"}) : "";
  return `<div class="card"><h3>👑 Regulars: ${r.count}</h3>
    <p class="muted">A Regular has verified visits here on 3 different nights, each within 30 days of the last, and keeps coming back at least once every 30 days.</p>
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
const PERK_ERR = {no_perk:"That deal has ended.", not_started:"That deal hasn’t started yet.", not_regular:"This perk is for Regulars only. Verify visits here on 3 different nights, each within 30 days of the last, to become one.", unknown_code:"That code isn’t one of your deal codes. Check it and try again.", perk_ended:"That deal has ended, so the code can’t be used any more.", not_owner:"Only the bar’s owner can check codes."};
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-perk]"); if(!b) return;
  if(!s.acct){ goLogin(); return; }
  b.disabled = true;
  const {data, error} = await sb.rpc("claim_perk", {p_deal:b.dataset.perk});
  if(error){ const x = Object.keys(PERK_ERR).find(z=>(error.message || "").includes(z)); toolNote("No code yet", x ? PERK_ERR[x] : "That didn’t work. Please try again."); }
  else toolNote("Your one-time code", `Your code is <b class="perk-code">${esc(String(data || ""))}</b>. Show it to the staff to get the deal. It works once, and it stays on the bar’s page under the deal.`);
  render(true); await barExtras(b.dataset.v, true); render(true); // the code first, then the page behind it
});
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-showreg]"); if(!b || !s.acct) return;
  const on = b.dataset.showreg==="on"; b.disabled = true;
  const {error} = await sb.rpc("set_show_regular", {p_on:on});
  if(error){ toolNote("Not saved", "That couldn’t be saved. Please try again."); render(true); return; }
  s.acct.showReg = on; if(bars[s.id]) barExtras(s.id, true);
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
const SQ_STEPS = [["name","Choose your display name"],["prefs","Set your preferences under “Your kind of night”"],["follow","Follow a bar"],["visit","Verify your first visit (check in, then “Confirm” 15 minutes later)"],["review","Write your first review"]];
function starterCard(){
  const q = s.sq; if(!q || q.complete) return "";
  const done = new Set((q.steps || []).filter(x=>x.done).map(x=>x.k));
  return `<div class="mission"><h4>🚀 Starter quest <span class="muted" style="font-weight:400">· ${done.size} of 5 done</span></h4>
    <p>Your first steps on Cyprus Nights: <b>+5 points</b> each, and <b>+10 more</b> when you’ve done all five. Finishing it also unlocks weekly missions and monthly collections.</p>
    <ul class="mission-steps">${SQ_STEPS.map(([k, txt])=>`<li>${done.has(k) ? "✓" : "○"} ${txt}${done.has(k) ? ` <span class="muted">(done)</span>` : ""}</li>`).join("")}</ul></div>`;
}
function passportCard(){
  if(!s.acct) return "";
  if(!s.pp) return `<div class="card"><h3>🏆 Night Out Passport</h3>${late("pp", loadPassport, "your achievements")}</div>`;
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
    <details class="ach-st"><summary>How to earn and use points</summary><ul style="padding-left:18px;margin:8px 0">${waysOv("earn_member", PT_WAYS).map(([w,n])=>`<li>${w}${n ? `: <b>${n}</b>` : ""}</li>`).join("")}</ul><p><b>Using points</b></p><ul style="padding-left:18px;margin:8px 0">${PT_USES.map(([w,n])=>`<li>${w}: <b>${n}</b></li>`).join("")}</ul><p class="muted">More ways to use points are coming. Spending points never lowers your level or your leaderboard place.</p></details>
    ${(s.pp.history || []).length ? `<details class="ach-st"><summary>Points history</summary><ul style="padding-left:18px;margin:8px 0">${s.pp.history.map(h=>`<li>${esc(ptLabel(h))}: <b>${h.a > 0 ? "+" : ""}${h.a}</b> <span class="muted">${new Date(h.t).toLocaleDateString("en-GB",{day:"numeric", month:"short"})}</span></li>`).join("")}</ul></details>` : ""}
    <p class="muted">${un} of ${total} achievements unlocked · ${hidFound} of ${hidAll.length} hidden ones found · ${barsN} bar${barsN===1?"":"s"} over ${nights} night${nights===1?"":"s"}. Every verified visit (check in, then “Confirm”) adds a stamp and earns points, and every review counts too.</p>
    ${foldBox("ach-all", true, `<h3 class="ach-sec">🏆 Achievements <span class="muted ach-cnt">${un} of ${total}</span></h3>`, achSections(ACH_GROUPS, x=>achTile(ACH[x[0]]), c=>!!(s.pp.unlocked || {})[c], "pp", {month:"Earned again and again: some every big night, some every month, some every season or year. The count shows how often.", life:"Earned once, for your all-time totals."}), "ach-top")}
    ${stampBook()}</div>`;
}
// Stamp book: every check-in is a stamp with the bar's logo, date and time; a verified visit gets a green stamp on top (128)
const stampWhen = t => new Date(t).toLocaleString("en-GB", {weekday:"short", day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit", timeZone:"Asia/Nicosia"});
function stampTile(x, own, ink){
  const b = bars[x.v], nm = b ? b.name : "A bar no longer listed";
  const logo = b && b.pic ? `<img src="${esc(b.pic)}" alt="" loading="lazy">` : `<span class="stp-ini${inkIni(ink)}" aria-hidden="true">${esc((nm.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase())}</span>`;
  const ask = own && s.stpAsk===x.id;
  return `<li class="stp${x.ok ? " stp-ok" : ""}${inkCls(ink)}"${inkVar(ink)}><div class="stp-face">${logo}${x.ok ? `<span class="stp-ver" aria-hidden="true">✓ VERIFIED</span>` : ""}</div>
    <div class="stp-txt">${b ? `<button class="lnk" data-ach-bar="${esc(x.v)}">${esc(nm)}</button>` : esc(nm)}<span class="muted">${stampWhen(x.t)}</span><span class="stp-kind">${x.ok ? "✅ Verified visit" + (x.auto ? " (checked by the app)" : "") : "📍 Checked in"}</span>
    ${!own ? "" : ask ? `<span class="stp-ask" role="group" aria-label="Remove this stamp?"><span>Remove this stamp from your journey? It won’t be seen by anyone you let see your journey. Your points and achievements stay.</span><span class="chips"><button class="danger" data-stamp="go" data-v="${esc(x.id)}">Yes, remove it</button><button data-stamp="no">Keep it</button></span></span>` : `<button class="lnk stp-del" data-stamp="ask" data-v="${esc(x.id)}" aria-label="Remove the stamp for ${esc(nm)}, ${stampWhen(x.t)}">Remove stamp</button>`}</div></li>`;
}
function stampBook(){
  const bk = s.pp.book;
  if(!bk) return s.pp.bookBusy ? `<p class="muted" role="status">Loading your stamps…</p>` : late("book", loadBook, "your stamps");
  const ver = bk.filter(x=>x.ok).length;
  return foldBox("stamps", false, `<h3 class="ach-sec">🗺️ Your stamps <span class="muted ach-cnt">${bk.length} · ${ver} verified</span></h3>`,
    bk.length ? `<p class="muted">You get a stamp each time you check in. Tap “Confirm” 15 minutes later and it gets the green ✓ Verified stamp. Removing a stamp only takes it off your journey: your points and achievements stay.</p><ul class="stp-grid">${bk.map(x=>stampTile(x, true, lookOn("ink"))).join("")}</ul>`
      : `<p class="muted">No stamps yet. Check in at a bar to get your first one, then tap “Confirm” 15 minutes later to make it a verified visit.</p>`, "stp-top");
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-stamp]"); if(!b || !s.pp) return; // data-stp is the owner dashboard's period buttons
  const v = b.dataset.stamp;
  if(v==="ask"){ s.stpAsk = b.dataset.v; render(true); return; }
  if(v==="no"){ s.stpAsk = null; render(true); return; }
  if(v==="go" && sb){
    const id = b.dataset.v; b.disabled = true;
    const {error} = await sb.rpc("hide_stamp", {p_visit:id});
    s.stpAsk = null;
    if(error){ toolNote("Not removed", "That stamp couldn’t be removed. Please try again."); render(true); return; }
    s.pp.book = (s.pp.book || []).filter(x=>x.id!==id);
    toolNote("Stamp removed", "It’s off your journey now. Your points and achievements are unchanged.");
    render(true);
  }
});
function streakLine(){
  const n = +s.pp.streak || 0; if(n < 1) return "";
  return `<p class="ach-streak">🔥 <b>Weekend streak: ${n} weekend${n===1?"":"s"} in a row.</b> ${s.pp.streak_done ? "This weekend is done. See you next weekend!" : "Go out this weekend to keep it going."}</p>`;
}
function badgePicker(){
  if(s.myCols===undefined){ s.myCols = null; loadMyCols(); }
  const un = Object.keys(s.pp.unlocked || {}).filter(c=>ACH[c]), ch = myBadgeChoices(); if(!ch.length) return "";
  const cur = s.pp.badge && badgeInfo(s.pp.badge) ? s.pp.badge : "";
  return `<div class="ach-badge"><label for="ach-badge-sel"><b>Badge on your profile</b></label>
    <select id="ach-badge-sel" data-ach-badge><option value="">No badge</option>${ch.map(c=>{ const b = badgeInfo(c); return `<option value="${c}"${c===cur?" selected":""}>${b.icon} ${b.name}${ACH[c] ? repTxt(c, s.pp.repeats, true) : ""}</option>`; }).join("")}</select>
    ${extraPickers(un, cur)}
    ${(()=>{ const col = ch.filter(c=>!ACH[c] && !/^lvl:/.test(c)); return col.length ? `<p class="ach-m" style="margin-top:8px"><b>Your collectibles:</b> ${col.map(c=>{ const b = badgeInfo(c); return `<span class="tag"${biA("m", c)}>${b.icon} ${esc(b.name)}</span>`; }).join(" ")}</p>` : ""; })()}
    <span class="ach-m">Shown with your level next to your name everywhere it appears: your trophy page, reviews, the leaderboard, plans and more.</span></div>`;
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
function shopView(){
  const back = `<button class="back" data-back>← Back</button>`;
  if(!s.acct) return back + `<div class="card"><p>Please sign in to use the points shop.</p></div>`;
  if(!s.pp) return back + `<h1 style="font-size:26px">🛍 Points shop</h1>${late("pp", loadPassport, "your points")}`;
  const pts = +s.pp.points || 0, me = esc(s.acct.username || "You"), wear = s.pp.frame, fz = +s.pp.freezes || 0;
  const buyBtn = (it, name, price, extra) => (price = priceOv(it, price), pts >= price) ? `<button data-shop="buy" data-v="${it}" data-p="${price}" data-n="${esc(name)}">Buy for ${price} points</button>` : `<button disabled aria-disabled="true">${price} points</button><span class="ach-m">${price - pts} more needed</span>`;
  const frRow = ([it, name, price])=>{ const f = it.slice(6), own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv">${nameFr(me, f)}</span><span class="shop-tx"><b>${name}</b>${motionTag(f)}${FRAME_INFO[f] ? `<span class="ach-m">${FRAME_INFO[f]}</span>` : ""}</span><span class="shop-act">${own ? (wear===f ? `<span class="tag">✓ Wearing</span><button data-shop="wear" data-v="">Take off</button>` : `<button data-shop="wear" data-v="${f}">Wear it</button>`) : buyBtn(it, name, price)}</span></li>`; };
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
    return `<li class="shop-row"><span class="shop-pv">${nameSt(me, k)}</span><span class="shop-tx"><b>${name}</b>${motionTag(k)}<span class="ach-m">${d}</span></span><span class="shop-act">${own ? (wearS===k ? `<span class="tag">✓ Using</span><button data-shop="style" data-v="">Turn it off</button>` : `<button data-shop="style" data-v="${k}">Use it</button>`) : buyBtn(it, name, price)}</span></li>`; };
  const covers = Object.entries(COVERS).map(([k, [name, price, d, need]])=>{ const it = "cover:" + k, own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv"><span class="cov-sw cov-${k}" aria-hidden="true"></span></span><span class="shop-tx"><b>${name} cover</b><span class="ach-m">${d}${need ? ` · for Level ${need} and up` : ""}</span></span><span class="shop-act">${own ? (wearC===k ? `<span class="tag">✓ On your passport</span><button data-shop="cover" data-v="">Take it off</button>` : `<button data-shop="cover" data-v="${k}">Use it</button>`) : need && lvl < need ? `<button disabled aria-disabled="true">🔒 ${price} points</button><span class="ach-m">Reach Level ${need} first (you’re Level ${lvl})</span>` : buyBtn(it, name + " cover", price)}</span></li>`; }).join("");
  const themes = Object.entries(PLAN_THEMES).map(([k, [name, icon, d]])=>{ const it = "theme:" + k, own = ownsItem(it);
    return `<li class="shop-row"><span class="shop-pv"><span class="pt-sw pth-${k}" aria-hidden="true">${icon}</span></span><span class="shop-tx"><b>${name} theme</b><span class="ach-m">${d}</span></span><span class="shop-act">${own ? `<span class="tag">✓ Yours</span><span class="ach-m">Choose it on any of your plans</span>` : buyBtn(it, name + " plan theme", 25)}</span></li>`; }).join("");
  const nr = s.namedRevs, pinSel = s.pp.pinned_review || "";
  const pin = `<li class="shop-row"><span class="shop-pv" aria-hidden="true">📌</span><span class="shop-tx"><b>Pin a review</b><span class="ach-m">Put your favourite review at the top of your trophy page. It stays where it is on the bar’s page, so ratings aren’t affected. Only reviews posted with your name can be pinned.</span>
    ${ownsItem("pin") ? (!nr ? late("named", loadNamedRevs, "your reviews") : !nr.length ? `<span class="ach-m">You haven’t posted a review with your name yet.</span>` : `<label for="pin-sel"><b>Pinned review</b></label><select id="pin-sel" data-pinrev><option value="">Nothing pinned</option>${nr.map(r=>`<option value="${r.id}"${r.id===pinSel ? " selected" : ""}>${esc(revTargetName(r))} · ${"★".repeat(r.rating || 0)}${r.body ? " · " + esc(r.body.slice(0, 50)) : ""}</option>`).join("")}</select>`) : ""}</span>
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
  const byPrice = STYLE_CAT.slice().sort((a, b)=>a.price - b.price);
  const nmRows = byPrice.map(c=>nmRow([c.n, NAME_STYLES[c.n]])).join(""), frRows = byPrice.map(c=>frRow(["frame:" + c.f, FRAMES[c.f], c.fprice])).join("");
  const lookRow = (kind, k, [name, icon, price, d], pv, more) => { const it = kind + ":" + k;
    return `<li class="shop-row"><span class="shop-pv">${pv}</span><span class="shop-tx"><b>${name}</b><span class="ach-m">${d}</span></span><span class="shop-act">${more || ""}${ownsItem(it) ? (lookOn(kind)===k ? `<span class="tag">✓ Using</span><button data-shop="look" data-v="${it}" data-on="0">Turn it off</button>` : `<button data-shop="look" data-v="${it}" data-on="1">Use it</button>`) : buyBtn(it, name + " " + LOOK_WORD[kind], price)}</span></li>`; };
  // every theme that names and frames have, with the extras mixed in by price
  const themed = (kind, extra, pv, more) => byPrice.map(c=>[c.n, [c.label, "", c.price, kind==="boom" ? BOOMS[c.n][3] : c.d.replace("circling your name", "circling around it") + motionTag(c.n)]])
    .concat(Object.entries(extra)).sort((a, b)=>a[1][2] - b[1][2]).map(([k, x])=>lookRow(kind, k, x, pv(k), more && more(k, x[0]))).join("");
  const marks = themed("mark", {}, k=>markerHtml(k, lookOn("pic"))), pics = Object.entries(MK_PICS).map(([k, x])=>lookRow("pic", k, x, markerHtml(lookOn("mark"), k))).join("");
  const booms = themed("boom", Object.fromEntries(Object.entries(BOOMS).filter(([k])=>!STYLE_N[k])), k=>`<span class="mk-pv" style="border-color:${BOOMS[k][4][0]}" aria-hidden="true">${BOOMS[k][1]}</span>`,
    (k, name)=>`<button data-shop="try" data-v="${k}">▶ Try it<span class="sr-only">: ${name}</span></button>`);
  const inks = themed("ink", {}, k=>`<span class="stp-grid ink-pv" aria-hidden="true"><span class="stp${inkCls(k)}"${inkVar(k)}><span class="stp-face"><span class="stp-ini${inkIni(k)}">C</span></span></span></span>`);
  // One folded section per kind of item. The title says how many of them are already theirs.
  const mine = s.pp.owned || [], sec = (key, title, pre, body) => { const n = pre ? mine.filter(x=>x.startsWith(pre)).length : 0;
    return foldCard("shop:" + key, title + (n ? ` <span class="muted">· ${n} yours</span>` : ""), false, body); };
  const ul = rows => `<ul class="shop">${rows}</ul>`, say = t => `<p class="muted">${t}</p>`;
  const cosmetics = [
    sec("names", "🎨 Name colours", "name:", say("Shows on your account button, the leaderboard, your trophy page and your reviews. Cheapest first.") + ul(nmRows)),
    sec("frames", "🖼️ Frames around your name", "frame:", say("Goes around your name wherever it shows, with any name colour. Cheapest first.") + ul(frRows)),
    sec("banners", "🎖️ Achievement banners", "ban:", say("Show off an achievement with a banner on your trophy page, on the leaderboard and on your reviews. One at a time; it shows how often you’ve earned it.") + ul(banners)),
    sec("marks", "📍 Map markers", "mark:", say("Change how the marker for you looks on the map. Pick a theme, a picture to go inside it, or both. Only you see it.") + `<h4 class="ach-g">Pictures</h4>` + ul(pics) + `<h4 class="ach-g">Themes</h4>` + ul(marks)),
    sec("booms", "🎉 Celebrations", "boom:", say("Change the confetti you get for verified visits, achievements and new levels. Try each one before you buy.") + ul(booms)),
    sec("inks", "🗺️ Stamp styles", "ink:", say("Give the stamps in your passport a theme. Anyone who can see your journey sees it too.") + ul(inks)),
    sec("covers", "📘 Passport covers", "cover:", say("A design for the top of your Night Out Passport and your trophy page.") + ul(covers)),
    sec("themes", "🌙 Plan themes", "theme:", say("Dress up a night plan. Friends see the theme when they open your invite.") + ul(themes)),
    sec("limited", "🌱 Limited collectibles", "founder", say("One-time buys, only sold for a limited time. Once they’re gone, they’re gone.") + ul(limited))].join("");
  const additions = [
    sec("media", "📷 Photos and videos on reviews", "", say("One-time unlocks for members who’ve played along.") + ul(photos + video)),
    sec("profile", "✍️ Tagline and pinned review", "", ul(tagline + pin)),
    sec("slots", "🏅 Badge slots", "slot:", say("Badges can be achievements, level badges (you get one at Level 3, 5, 8, 10 and more) or collectibles. Choose them in your passport.") + ul(slots)),
    sec("nights", "🧊 Missions and streaks", "", ul(pick + freeze))].join("");
  return back + `<h1 style="font-size:26px">🛍 Points shop</h1>
    <div class="card"><p style="margin:0"><b style="font-size:22px">${pts}</b> points to spend <span class="muted">· Level ${lvl}</span></p><p class="muted" style="margin:6px 0 0">Spend points on extras. Spending never lowers your level or your leaderboard place, and nothing here changes rankings or votes. Points have no cash value. Earn more with verified visits, reviews and missions. Tap a section to open it.</p></div>
    <div class="shop-all">${foldCard("shop:cosmetics", "✨ Cosmetics", true, say("How you and your app look.") + cosmetics)}
    ${foldCard("shop:additions", "🔓 Account additions", true, say("Things your account can do.") + additions)}</div>`;
}
/* Looks (267): map markers with an optional picture inside, celebrations and stamp styles. Each comes in every theme of STYLE_CAT (keyed by its name colour, c.n)
   at the price of the name colour; MK_PICS and the last five BOOMS are extras, with prices that match public._look_items().
   s.pp.looks holds the ones in use ("mark:infinity", "pic:cat"), at most one of each kind. */
const STYLE_N = Object.fromEntries(STYLE_CAT.map(c=>[c.n, c]));
const MK_PICS = {cocktail:["Cocktail","🍸",40,"Always up for one more"], disco:["Disco ball","🪩",40,"The party is wherever you are"], guitar:["Guitar","🎸",40,"For the live music crowd"], cat:["Street cat","🐈",60,"A true Cypriot local"],
  rocket:["Rocket","🚀",60,"Straight to the next bar"], ufo:["UFO","🛸",120,"Not from around here"], crown:["Crown","👑",250,"Make way"]};
// [name, picture, price, description, colours, how it moves (fxConfetti), picture thrown if it isn't the first one]. The first colour is also the theme's main colour.
const BOOMS = Object.assign(Object.fromEntries([
  ["stone","🪨","Pebbles everywhere",["#A9A39B","#5D5A56","#E6E1DA"]], ["wood","🪵","Chips off an old log",["#A0683A","#6E4220","#B98050"]], ["seaglass","🐚","Washed up by the waves",["#9FF0DD","#7FD6C2","#FFFFFF"]],
  ["bronze","🥉","Third place still counts",["#E0B45C","#8A6A1E","#F6DC8E"]], ["chalk","✏️","Chalk dust in the air",["#F4F4EE","#FFFFFF","#BFD8C8"],"fall"],
  ["sunset","🌅","Paphos harbour colours",["#FF9A3C","#FF5E8A","#FFC46B"]], ["neon","⚡","Bright club lights",["#3EE6D0","#7CF8FF","#FF4FD8"]], ["candy","🍬","Sweets for everyone",["#FF8AD8","#7FD7FF","#FFFFFF"]],
  ["silver","🥈","A shower of silver",["#E9EDF2","#AEB6C2","#FFFFFF"]], ["gold","🥇","Gold all round",["#F5C451","#FFE9A8","#C98E1B"]], ["pearl","🦪","Pearls raining down",["#FFF5F8","#DCE9FF","#EFE0FF"],"fall"], ["platinum","💿","Cool platinum discs",["#EEF2F6","#97A2AF","#FFFFFF"],"fall"],
  ["amethyst","💜","Purple gems in every direction",["#C39BFF","#9966CC","#E8DAFF"]], ["sapphire","💙","Royal-blue gems in every direction",["#6F96FF","#0F52BA","#CFE0FF"]], ["emerald","💚","Green gems in every direction",["#4BE3A2","#009B77","#D2FFEA"]], ["ruby","❤️","Red gems in every direction",["#FF5C7A","#E0115F","#FFD0DA"]],
  ["glow","🟣","Purple lights drifting up",["#D9BFFF","#B983FF","#F2A541"],"rise"], ["ocean","🌊","A wave rolls across the screen",["#00B4D8","#90E0EF","#0077B6"],"ribbon"], ["ember","🧡","Embers float up from below",["#FF9A5C","#FF5000","#FFD0A0"],"rise"],
  ["fire","🔥","The whole screen catches fire",["#FF6D00","#FF3D00","#FFD54F"],"rise"], ["ice","🧊","Ice breaking overhead",["#BDF3FF","#80D8FF","#FFFFFF"],"fall"], ["leaves","🍃","Leaves blowing past",["#AED581","#7CB342","#C5E1A5"],"fall"],
  ["lightning","⚡","Two bolts and a shower of sparks",["#FFF59D","#FFEB3B","#40C4FF"],"bolt"], ["sparkle","✨","Glittering gold dust",["#FFE082","#FFF8E1","#B8860B"],"fall"], ["diamond","💎","It’s raining diamonds",["#E1F5FE","#FFFFFF","#B3E5FC"],"fall"],
  ["aurora","🌌","Northern lights across the sky",["#00E5A0","#00B8D4","#7C4DFF","#E040FB"],"ribbon","✨"], ["galaxy","🌟","Stars wheel around the middle",["#B388FF","#18FFFF","#FFFFFF","#7C4DFF"],"orbit"], ["arcane","🔮","Magic missiles circle, then fly out",["#B388FF","#18FFFF","#F3E5FF"],"orbit"],
  ["phoenix","🔥","Falls as ash, then rises again",["#FF1744","#FF6D00","#FFD600"],"reborn"], ["celestial","☀️","The sun and moon circle in golden dust",["#FFE082","#FFFFFF","#CFD8DC"],"orbit"], ["dragon","🐉","A dragon flies past, breathing fire",["#2EE59D","#FF6D00","#FFD54F"],"dragon","🔥"],
  ["chroma","🌈","Every colour at once, always changing",["#FF5252","#FFD740","#69F0AE","#40C4FF","#E040FB"],"orbit","✨"], ["infinity","🕳️","A black hole opens and swallows everything on the screen",["#FF9A3C","#FF3C8E","#7B2CFF","#FFF7E0"],"hole","⭐"]
  ].map(([k, ic, d, cols, mode, th])=>[k, [STYLE_N[k].label, ic, STYLE_N[k].price, d, cols, mode, th]])), {
  hearts:["Hearts","💖",60,"Love all over the screen",["#FF5E8A","#FF9EBB","#FFFFFF","#E0245E"]], snow:["Snowfall","❄️",60,"Rare in Paphos",["#FFFFFF","#CFE8FF","#8FC0FF"],"fall"], notes:["Music notes","🎵",60,"Your own little concert",["#B57BFF","#4FD1C5","#FFD95A"],"rise"],
  coins:["Coin shower","🪙",120,"Feels like a jackpot",["#F2A541","#FFD95A","#FFF1B8"],"fall"], fireworks:["Fireworks","🎆",250,"Three bursts across the sky",["#FF5E5E","#FFD95A","#6FE3FF","#B57BFF","#7CFF9E"],"three","✨"]});
const LOOK_WORD = {mark:"map marker", pic:"marker picture", boom:"celebration", ink:"stamp style"};
const lookOn = kind => { const x = ((s.pp && s.pp.looks) || []).find(v=>v.startsWith(kind + ":")); return x ? x.slice(kind.length + 1) : null; };
// The marker: the member's theme as a round frame, with their picture (or a dot in the theme's colour) inside
const markerHtml = (k, pic) => `<span class="mk" aria-hidden="true"><span class="fr fr-${STYLE_N[k] ? STYLE_N[k].f : "you"}">${MK_PICS[pic] ? MK_PICS[pic][1] : k==="infinity" ? "" : `<i style="background:${STYLE_N[k] ? BOOMS[k][4][0] : "#4C9AFF"}"></i>`}</span></span>`;
// Stamps wear the theme's frame, and the initial wears its name colour
const inkCls = k => STYLE_N[k] ? " fr fr-" + STYLE_N[k].f : "", inkIni = k => STYLE_N[k] ? " ns ns-" + k : "", inkVar = k => STYLE_N[k] ? ` style="--ink:${BOOMS[k][4][0]}"` : "";
// Limited collectibles (090): [item, icon, name, price, description, app flag that keeps it on sale]
const LIMITED = [["founder","🌱","Beta Founder",150,"Show you were here from the start: a Beta Founder tag next to your name on reviews, the leaderboard and your trophy page.","beta"]];
const APP_FLAGS = {};
async function loadAppFlags(){ if(!sb) return; const {data} = await sb.from("app_flags").select("key,on_"); (data || []).forEach(x=>APP_FLAGS[x.key] = x.on_); if(s.view==="shop") render(true); }
const PLAN_THEMES = {beach:["Beach night","🏖️","Sand and sea colours"], xmas:["Christmas","🎄","Red, green and a sprinkle of snow"], birthday:["Birthday","🎂","Balloons and party colours"], neon:["Neon","🪩","Bright club colours"]};
const COVERS = {aegean:["Aegean",100,"Deep sea blues"], sunset:["Sunset",100,"Orange and pink, like a Paphos sunset"], midnight:["Midnight",100,"Dark sky and stars"], gold:["Gold",250,"Shining gold",10]};
const actNm = id => { const a = acts.find(x=>x.id===id); return a ? a.name : "an act"; };
const revTargetName = r => r.kind==="act" ? actNm(r.target) : (bars[r.target] ? bars[r.target].name : "a bar");
async function loadNamedRevs(){ if(!sb || !s.acct) return; const {data, error} = await sb.rpc("my_named_reviews"); if(error) return false; s.namedRevs = data || []; if(s.view==="shop") render(true); }
// Owners choose which shop: their own points, or one of their businesses' points
function shopPickView(){
  const pts = s.pp ? +s.pp.points || 0 : null;
  return `<button class="back" data-back>← Back</button><h1 style="font-size:26px">🛍 Points shop</h1><p class="muted">Which points do you want to spend?</p>
    <button class="card" data-shop="mine" style="flex-direction:row;align-items:center;gap:12px;width:100%;text-align:left"><span aria-hidden="true" style="font-size:28px">🙋</span><span><b>My points shop</b><br><span class="muted">Your own points${pts != null ? ` (${pts} to spend)` : ""}: name colours, frames, banners and more</span></span></button>
    ${myBiz().filter(x=>x.kind!=="taxi").map(x=>`<button class="card" data-shop="biz" data-kind="${x.kind}" data-v="${esc(x.id)}" style="flex-direction:row;align-items:center;gap:12px;width:100%;text-align:left">${thumbSpan(x.name)}<span><b>${esc(x.name)}: Business shop</b><br><span class="muted">${x.kind==="venue" ? kindLabel(x.id) : "Act"} business points: badges, highlights${x.kind==="venue" ? ", deal slots" : ""} and more</span></span></button>`).join("")}`;
}
function openShop(){
  if(!s.acct){ goLogin(); return; }
  s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "shop"; render(false);
  if(s.namedRevs && ownsItem("pin")) loadNamedRevs(); // there may be new ones since last time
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
    s.fold[key] = true; openBiz(kind, b.dataset.v, "points");
    setTimeout(()=>{ const el = document.querySelector(`[data-fold="${key}"]`); if(el) el.scrollIntoView({block:"start"}); }, 60); return; }
  if(!s.acct || !s.pp) return;
  if(b.dataset.shop==="passport"){ s.view = "acct"; s.fold["acct:passport"] = true; render(false); return; }
  if(b.dataset.shop==="style" || b.dataset.shop==="cover"){
    const col = b.dataset.shop==="style" ? "name_style" : "cover", v = b.dataset.v || null, {error} = await sb.from("profiles").update({[col]:v}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "That couldn’t be changed. Please try again."); return; }
    s.pp[b.dataset.shop] = v; if(col==="name_style") await loadReviewBadges(); render(true); return;
  }
  if(b.dataset.shop==="try"){ if(!fxConfetti("gold", ["🏆"], 140, b.dataset.v)) toolNote("No confetti right now", "Your phone is set to show less movement, so celebrations stay off."); return; }
  if(b.dataset.shop==="look"){
    const it = b.dataset.v, on = b.dataset.on==="1", {error} = await sb.rpc("set_look", {p_item:it, p_on:on});
    if(error){ toolNote("Not saved", "That couldn’t be changed. Please try again."); return; }
    const kind = it.split(":")[0]; s.pp.looks = (s.pp.looks || []).filter(x=>!x.startsWith(kind + ":")).concat(on ? [it] : []); render(true); return;
  }
  if(b.dataset.shop==="buy"){
    if(!confirm(`Buy the ${b.dataset.n} for ${b.dataset.p} points?`)) return;
    b.disabled = true;
    const {error} = await sb.rpc("buy_item", {p_item:b.dataset.v});
    if(error){ const k = Object.keys(SHOPERR).find(x=>(error.message || "").includes(x)); toolNote("Not bought", k ? SHOPERR[k] : "That couldn’t be bought. Please try again."); render(true); return; }
    await loadPassport(false); await loadReviewBadges(); if(b.dataset.v==="pin") loadNamedRevs(); if(b.dataset.v==="founder") await loadFounders();
    toolNote("Bought!", b.dataset.v==="founder" ? "Welcome, Beta Founder! Your tag now shows next to your name." : b.dataset.v.startsWith("frame:") ? "Your new frame is on. You can change it any time in the points shop." : b.dataset.v.startsWith("ban:") ? "Your banner is up on your trophy page, the leaderboard and your named reviews." : b.dataset.v==="freeze" ? "Your streak freeze is ready. If you miss a weekend, it’s used automatically." : b.dataset.v.startsWith("name:") ? "Your new name colour is on. You can switch it off any time here." : b.dataset.v.startsWith("cover:") ? "Your new cover is on your passport and trophy page." : /^(mark|pic):/.test(b.dataset.v) ? "Your new marker is on the map." : b.dataset.v.startsWith("boom:") ? "You’ll see it at your next verified visit, achievement or level." : b.dataset.v.startsWith("ink:") ? "The stamps in your passport have their new colour." : b.dataset.v.startsWith("theme:") ? "Open any of your plans and choose the theme under “Theme”." : b.dataset.v==="pin" ? "Choose the review to pin just below." : b.dataset.v==="video" ? "You can now add a video of up to 20 seconds to each review you write." : b.dataset.v.startsWith("photos:") ? (b.dataset.v==="photos:4" ? "You can now add up to 4 photos to each review you write." : "You can now add a photo to each review you write.") : "Pick your extra badge under “Badge on your reviews”.");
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
  const list = s.achNew.map(c=>ACH[c]).filter(Boolean), wait = vpopWaiting().length; // closing this closes what would have popped up after it too
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="ach-h"><div class="card ach-pop"><p class="ach-burst" aria-hidden="true">🏆</p><h3 id="ach-h">${list.length===1 ? "Achievement unlocked!" : list.length + " achievements unlocked!"}</h3>
    <ul class="ach-grid one">${list.map(a=>achTile(a, true)).join("")}</ul>
    <p><b>+${list.reduce((n,a)=>n + achPts(a), 0)} points</b></p>
    <p class="muted">You’re level ${achScore().level}: ${achScore().title}.</p>
    <div class="chips"><button class="cta" data-ach="see">See my passport</button><button data-achshare="${list[0].code}">Share it</button>${wait ? `<button data-vpop="list">See all notifications</button>` : ""}<button data-ach="close">${wait ? "Close all" : "Nice!"}</button></div>
    ${wait ? `<p class="muted" style="margin-top:10px">You also have ${nTxt(wait, "new notification", "new notifications")}.</p>` : ""}</div></div>`;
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
  if(v==="close"){ s.achNew = null; vpopMark(...vpopWaiting().map(n=>n.id)); render(true); return; }
  if(v==="see"){ openPassport(); return; }
});
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && s.achNew){ s.achNew = null; vpopMark(...vpopWaiting().map(n=>n.id)); render(true); } });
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
  const dob = `<label for="${id}-birth_date"><b>Date of birth</b> <span class="muted">(optional)</span></label><input type="date" id="${id}-birth_date" data-demo-q="birth_date" min="1900-01-01" max="${max}" value="${esc(f.birth_date || "")}" aria-describedby="${id}-dob-h"><p class="muted" id="${id}-dob-h" style="margin:2px 0 8px">If you add it, your age range fills in by itself and on your birthday you get a gift of 50 points and a Birthday badge from us, and you can earn the 🎂 Birthday Night achievement. Like your other answers, it’s private.${f.birth_date ? ` <button class="lnk" data-demo-nodob>Remove my date of birth</button>` : ""}</p>`;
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
    <div class="chips"><button class="cta" data-demo="save"${f.busy || !demoDone(f) ? " disabled" : ""}>${f.busy ? "Saving…" : "Save"}</button>${outBtn()}</div>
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
  taken:"Someone already has that name. Try another.", not_enough_points:"Changing your display name costs 500 points, and you don’t have enough yet. Verified visits and reviews earn points.", ok:"✓ That name is available."};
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
    <p id="un-rules" class="muted">3 to 20 letters, numbers or underscores, starting with a letter. It must be unique. ${u.change ? "" : "Choosing it now is free; changing it later costs 500 points."}</p>
    ${u.change ? `<p class="un-cost">Changing your display name costs <b>500 points</b>${s.pp ? `. You have <b>${+s.pp.points || 0}</b>.` : "."} Changing only capital letters is free.</p>` : ""}
    <div class="chips"><button class="cta" data-un="save"${u.busy ? " disabled" : ""}>${u.busy ? "Saving…" : "Save display name"}</button>${u.change ? `<button data-un="cancel">Cancel</button>` : `<button data-un="new">Suggest another</button>${outBtn()}`}</div>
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
  venue:[["points","Points this month","Points earned"],["checkins","Check-ins",""],["visits","Verified visits",""],["followers","New followers","Followers"],["regulars","Regulars",""],["reviews","Reviews",""],["rating","Rating","Rating"],["going","People going to shows",""],["shows","Shows hosted (with an act)",""],["events","Events hosted (any kind)",""],["views","Profile views",""],["favourites","Favourites",""],["bom","Bar of the Month votes","Bar of the Month wins"]],
  act:[["points","Points this month","Points earned"],["going","People going to shows",""],["visits","Verified visits on show nights",""],["followers","New followers","Followers"],["fans","Repeat crowd",""],["reviews","Reviews",""],["rating","Rating",""],["shows","Shows played",""],["views","Profile views",""],["favourites","Favourites",""]]};
const lbMetricName = (kind, m, period) => { const x = LB_METRICS[kind].find(y=>y[0]===m) || LB_METRICS[kind][0]; return period==="all" && x[2] ? x[2] : x[1]; };
// Venues are ranked on two boards (dev note 16): bars (with tavernas) and restaurants with cafés
const lbB = () => s.lb.vb === "food" ? "food" : "bar";
const lbArea = () => {
  const all = s.dist==="All" || !s.dist;
  if(s.lb.kind!=="venue") return all ? null : vis().filter(k=>bars[k] && !bars[k].test);
  const base = all ? Object.keys(bars) : DISTS.includes(s.dist) ? Object.keys(bars).filter(k=>bars[k].dist===s.dist) : vis();
  return base.filter(k=>bars[k] && !bars[k].test && bomBoardOf(k)===lbB());
};
const lbAreaName = () => s.dist==="Custom" ? `your drawn area (${(lbArea() || []).length} places)` : s.dist && s.dist!=="All" ? s.dist : "all of Cyprus";
// Which board is on screen. Setting s.lb.data to null and redrawing loads the board for whatever is chosen now.
const lbKey = () => { const lb = s.lb, m = lb.kind==="member"; return "lb:" + JSON.stringify([lb.kind, lb.vb, lb.period, lb.who, m ? "" : lb.metric[lb.kind], m ? "" : lbArea()]); };
async function loadLeaders(){
  if(!sb) return false;
  const lb = s.lb, key = lbKey(), pals = lb.kind==="member" && lb.who==="friends";
  if(pals && !s.acct){ lb.data = {rows:[], friends:true}; return; }
  const {data, error} = await (pals ? sb.rpc("friends_board", {p_period:lb.period}) : lb.kind==="member" ? sb.rpc("leaderboard", {p_period:lb.period})
    : sb.rpc("biz_leaderboard", {p_kind:lb.kind, p_metric:lb.metric[lb.kind], p_period:lb.period, p_venues:lbArea()}));
  if(lbKey()!==key) return; // another board was picked meanwhile
  if(error) return false;
  lb.data = pals ? {friends:true, rows:(data || []).map(r=>({...r, badges:[], reps:{}}))} : data || {rows:[]};
}
const lbLate = () => late(lbKey(), loadLeaders, "the leaderboard");
function openLeaders(){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "leaders"; s.lb.data = null; render(false); }
// Public trophy page (049): level, frame, badges, achievements and collectibles; never which bars
s.member = null;
// The name is the page's id, so Back and a refresh return to the right member. The page loads itself (memberView).
function openMember(name){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "member"; s.id = name; s.member = {name, data:null}; render(false); }
async function loadMember(m){
  if(!sb) return false;
  const name = m.name, put = (k, v) => { m[k] = v; if(s.member===m && m.data) render(true); };
  sb.rpc("member_follow_state", {p_name:name}).then(({data})=>put("fs", data || null));
  sb.rpc("member_journey", {p_name:name}).then(({data})=>put("jr", data || null));
  sb.rpc("member_showcase", {p_name:name}).then(({data})=>put("sc", data || null));
  sb.rpc("member_plans", {p_name:name}).then(({data})=>put("plans", data || []));
  const {data, error} = await sb.rpc("public_profile", {p_name:name});
  if(error && netErr(error)) return false;
  m.data = error ? {err:true} : data;
}
// A member's journey: the bars they've checked in at, if they share it with you (117)
const JVIS = {public:["🌍 Everyone", "anyone can see it"], friends:["🤝 Friends only", "only your friends can see it"], private:["🔒 Just me", "nobody else can see it"]};
function journeyCard(m, d){
  let j = m.jr; if(!j || j.missing) return "";
  if(d.me && m.as && m.as!=="me"){ const see = j.vis==="public" || (j.vis==="friends" && m.as==="friend"); j = see ? {...j, me:false} : {vis:j.vis, hidden:true}; }
  if(j.hidden) return `<div class="card"><h3>🧭 Journey</h3><p class="muted">${esc(d.name)} ${j.vis==="friends" ? "only shares their journey with friends." : "keeps their journey private."}</p></div>`;
  const st = j.stops || [], nights = [...new Set(st.map(x=>x.night))];
  const day = n => new Date(n + "T12:00").toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short", year:"numeric"});
  return foldCard("mjourney", `🧭 Journey <span class="muted">· ${st.length} stamp${st.length===1?"":"s"}, ${st.filter(x=>x.ok).length} verified</span>`, true,
    `${j.me ? `<p class="muted">You share this with: <b>${JVIS[j.vis][0]}</b>. Change it on your account page.</p>` : ""}${!st.length ? `<p class="muted">No check-ins yet.</p>` :
    `${nights.slice(0, 40).map(n=>`<h4 class="ach-g">${day(n)}</h4><ul class="stp-grid">${st.filter(x=>x.night===n).slice().reverse().map(x=>x.t ? stampTile({v:x.venue, t:x.t, ok:x.ok}, false, d.ink) : `<li>${esc(x.name)}</li>`).join("")}</ul>`).join("")}${nights.length > 40 ? `<p class="muted">Showing the latest 40 nights.</p>` : ""}`}`);
}
function journeyPrivacyCard(){
  const v = (s.acct && s.acct.journeyVis) || "friends";
  return `<div class="card"><h3>🧭 Who sees your journey</h3><p class="muted">Your journey is the list of places you’ve checked in at, shown on your trophy page. Choose who can see it.</p>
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
const FR_ERR = {username_required:"Choose your display name first.", no_such_member:"We couldn’t find that member.", not_yourself:"That’s you!", too_many_requests:"You’ve sent a lot of friend requests today. Try again tomorrow.", no_request:"That request is no longer waiting.", you_blocked:"You’ve blocked this member. Unblock them first if you’d like to be friends.", asked_recently:"You’ve already asked them recently. You can ask again in a few weeks."};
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
  if(f.friend) return `<p>🤝 <b>You’re friends</b> <button class="lnk muted" data-mfriend="remove">Remove friend</button></p><button class="cta" data-chat="${n}">💬 Message ${n}</button>`;
  if(f.incoming) return `<p><b>${n} sent you a friend request.</b></p><div class="row" style="gap:8px"><button class="cta" data-mfriend="accept">✓ Accept</button><button data-mfriend="decline">Decline</button></div>`;
  if(f.sent) return `<p>⏳ Friend request sent <button class="lnk muted" data-mfriend="cancel">Cancel request</button></p>`;
  return `<button class="cta" data-mfriend="add">👋 Add friend</button>`;
}
function memberView(name){
  if(!s.member || s.member.name!==name) s.member = {name, data:null};
  const m = s.member, d = m.data, back = `<button class="back" data-back>← Back</button>`;
  if(!d) return back + late("member:" + name, ()=>loadMember(m), "this member’s trophies");
  if(d.err || d.missing) return back + `<div class="card"><p>We couldn’t find that member.</p></div>`;
  if(isBlk(d.name)) return back + `<div class="card"><h1 style="font-size:24px">${esc(d.name)}</h1><p><b>🚫 You’ve blocked ${esc(d.name)}.</b></p><p class="muted">${BLK_WHAT}</p><div class="chips"><button class="cta" data-blk="un" data-n="${esc(d.name)}">Unblock ${esc(d.name)}</button></div>${reportHtml("member", d.name, d.name)}</div>`;
  if(d.hidden) return back + `<div class="card"><h1 style="font-size:24px">${esc(d.name)}</h1><p class="muted">${esc(d.name)} keeps their trophies private.</p>${s.acct ? reportHtml("member", d.name, d.name) + blockBtn(d.name) : ""}</div>`;
  const as = d.me ? (m.as || "me") : null;
  const asBar = d.me ? `<div class="card" role="group" aria-label="See your page as"><p style="margin:0 0 6px"><b>👁 See how others see your page</b></p><div class="seg">${[["me","Me"],["friend","A friend"],["stranger","A stranger"]].map(([k, lbl])=>`<button data-mas="${k}" class="${as===k ? "on" : ""}" aria-pressed="${as===k}">${lbl}</button>`).join("")}</div>${as!=="me" ? `<p class="muted" style="margin:6px 0 0">This is exactly what ${as==="friend" ? "a friend" : "someone who isn’t your friend"} sees. Change who sees your journey, or hide from the leaderboard, on your account page.</p>` : ""}</div>` : "";
  if(as && as!=="me" && s.acct && s.acct.onLb===false) return back + asBar + `<div class="card"><h1 style="font-size:24px">${esc(d.name)}</h1><p class="muted">${esc(d.name)} keeps their trophies private.</p></div>`;
  const l = levelOf(d.earned), un = Object.keys(d.unlocked || {}).filter(c=>ACH[c]), a = d.badge && badgeInfo(d.badge);
  const shown = un.slice().sort((x, y)=>(achPts(ACH[y]) - achPts(ACH[x])) || (ACH[x].name < ACH[y].name ? -1 : 1));
  const since = d.since ? new Date(d.since).toLocaleDateString("en-GB", {month:"long", year:"numeric"}) : "";
  const pr = d.pinned, prName = pr ? (pr.kind==="act" ? actNm(pr.target) : (bars[pr.venue || pr.target] ? bars[pr.venue || pr.target].name : "a bar")) : "";
  const pinned = pr ? `<div class="card pinrev"><h3>📌 Pinned review</h3><p><b>${esc(prName)}</b> · <span aria-label="${pr.rating} out of 5 stars">${"★".repeat(pr.rating || 0)}${"☆".repeat(5 - (pr.rating || 0))}</span>${pr.date ? ` <span class="muted">· ${new Date(pr.date + "T12:00").toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"})}</span>` : ""}</p>${pr.body ? `<p>“${esc(pr.body)}”</p>` : ""}</div>` : "";
  return back + asBar + `<div class="card${COVERS[d.cover] ? " cov cov-" + d.cover : ""}">${d.banner ? memberBanner(d.banner, d.reps) : ""}<h1 style="font-size:26px">${nameFr(esc(d.name), d.frame, d.style)}${founderTag(d.name)}</h1>${d.tagline ? `<p class="tagln" style="margin-top:-4px">${esc(d.tagline)}</p>` : ""}
    <p><b>Level ${l.level}: ${l.title}</b> · ${(+d.earned || 0).toLocaleString("en-GB")} points earned${since ? ` · member since ${since}` : ""}</p>
    ${a || (d.badges || []).length ? `<p>${a ? `<span class="tag rbadge"${biA("m", d.badge, d.reps && d.reps[d.badge])}>${a.icon} ${a.name}${repTxt(d.badge, d.reps, true)}</span>` : ""}${extraBadges(d.badges, d.reps)}</p><p class="muted" style="font-size:12px;margin-top:-4px">Tap a badge to see what it’s for.</p>` : ""}
    <p class="muted">${d.bars} bar${d.bars===1?"":"s"} visited${d.regular_at ? ` · a 👑 Regular at ${d.regular_at} bar${d.regular_at===1?"":"s"}` : ""} · ${un.length} achievement${un.length===1?"":"s"}</p>
    ${m.fs ? `<p class="muted">🤝 ${m.fs.friends} friend${m.fs.friends===1?"":"s"}</p>` : ""}
    ${friendBtns(m, d)}
    ${!d.me && s.acct ? reportHtml("member", d.name, d.name) + blockBtn(d.name) : ""}
    <p class="muted" style="margin-top:6px">${d.me && as==="me" ? "This is how others see your page. Your journey only shows to the people you choose on your account page." : "Friends need to accept each other. Friends appear on your Friends leaderboard, can send each other night plans, see plans shared with friends, and hear when the other unlocks an achievement. Members choose whether anyone can see their journey."}</p></div>
    ${pinned}${memberPlansCard(m, d)}${journeyCard(m, d)}${showcaseCards(m, d)}${shown.length ? `<div class="card"><h3>Achievements</h3><ul class="ach-grid">${shown.map(c=>{ const x = ACH[c], tt = ACH_TIER[x.tier], rp = d.reps && d.reps[c];
      return `<li class="ach ach-on t-${x.tier}"><span class="ach-ic" aria-hidden="true">${x.icon}</span><span class="ach-tx"><b>${x.name}</b><span class="ach-d">${x.desc}</span><span class="ach-m">${tt.word}${rp ? ` · ${timesTxt(c, rp[0])}` : ""}</span></span></li>`; }).join("")}</ul></div>` : `<div class="card"><p class="muted">No achievements yet.</p></div>`}`;
}
function bizLbRows(){
  const lb = s.lb, d = lb.data, kind = lb.kind, m = lb.metric[kind], medal = r => r===1 ? "🥇" : r===2 ? "🥈" : r===3 ? "🥉" : "#" + r;
  if(!d) return lbLate();
  const rows = (d.rows || []).filter(r=>kind==="venue" ? bars[r.id] : acts.some(a=>a.id===r.id));
  if(!rows.length) return `<p class="muted">Nothing to rank ${lb.period==="month" ? "this month" : "yet"} for ${esc(lbAreaName())}.${m==="rating" ? " A rating needs at least 3 reviews." : ""}</p>`;
  // Points: all time shows points earned, this month points gained; the level always sits next to the name
  const val = r => m==="rating" ? `★ ${(+r.n).toFixed(1)}` : m==="points" ? lbPts(lb.period, +r.n, bizLevelOf(+r.n, kind)) : `<b>${(+r.n).toLocaleString("en-GB")}</b>`;
  return `<ol class="lb">${rows.map(r=>{ const a = kind==="act" && acts.find(x=>x.id===r.id), mine = canManage(kind, r.id);
    return `<li class="${mine ? "lb-me" : ""}"><span class="lb-rk" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><span class="lb-nm"><b><button class="lnk" ${kind==="venue" ? `data-bar="${esc(r.id)}">${bizNm("venue", r.id, esc(bars[r.id].name))}` : `data-act="${esc(r.id)}">${bizNm("act", r.id, esc(a.name))}`}</button></b>${bizTag(kind, r.id, true)}${mine ? ` <span class="tag">yours</span>` : ""}${(kind==="venue" ? bars[r.id].test : a && a.test) ? ` <span class="tag" title="Only admins see test profiles here">🧪 Test, admins only</span>` : ""}<span class="ach-m">${[kind==="venue" ? esc(bars[r.id].dist || "") : "", (lv=>`Level ${lv.level}: ${lv.title}`)(bizLevelOf(m==="points" && lb.period==="all" ? +r.n : +((s.bflair || {})[kind + ":" + r.id] || {}).p || 0, kind))].filter(Boolean).join(" · ")}</span></span><span class="lb-pt">${val(r)}</span></li>`; }).join("")}</ol>
    ${d.total > rows.length ? `<p class="muted">Showing the top ${rows.length} of ${d.total}.</p>` : ""}`;
}
const lbPts = (period, n, lv) => period==="all"
  ? `<b>${n.toLocaleString("en-GB")}</b><span class="lb-sub">points earned</span>`
  : `<b>+${n.toLocaleString("en-GB")}</b><span class="lb-sub">points this month</span>`;
function memberLbRows(){
  const lb = s.lb, d = lb.data, medal = r => r===1 ? "🥇" : r===2 ? "🥈" : r===3 ? "🥉" : "#" + r;
  const hidden = s.acct && s.acct.onLb === false;
  const rows = !d ? lbLate() : d.friends && d.rows.length <= 1 ? `<p class="muted">You haven’t added any friends yet. Open someone’s trophy page and tap 👋 Add friend. Once they accept, they’ll show here, ranked by points this month.</p>` : !d.rows.length ? `<p class="muted">No one has earned points ${lb.period==="month" ? "this month" : ""} yet. Check in at a bar to be first!</p>` :
    `<ol class="lb">${d.rows.map(r=>{ const a = r.badge && badgeInfo(r.badge), l = levelOf(r.earned);
      return `<li class="${r.me ? "lb-me" : ""}"><span class="lb-rk" aria-label="Rank ${r.rank}">${medal(r.rank)}</span><span class="lb-nm"><b><button class="lnk" data-member="${esc(r.name)}" aria-label="See ${esc(r.name)}’s trophies">${nameFr(esc(r.name), r.frame, r.style)}</button></b>${founderTag(r.name)}${tagLn(r.name)}${r.me ? " <span class=\"tag\">you</span>" : ""}${r.banner && MEMBER_BANNERS[r.banner] ? " " + memberBanner(r.banner, r.reps, true) : ""}${extraBadges(r.badges, r.reps)}<span class="ach-m">${a ? a.icon + " " + a.name + repTxt(r.badge, r.reps, true) + " · " : ""}Level ${l.level}: ${l.title}</span></span><span class="lb-pt">${lbPts(lb.period, +r.points, l)}</span></li>`; }).join("")}</ol>`;
  const me = d && d.me && !d.rows.some(r=>r.me) ? `<p class="lb-mine">You’re <b>#${d.me.rank}</b>${lb.period==="all" ? ` with <b>${(+d.me.points).toLocaleString("en-GB")}</b> points earned (Level ${levelOf(d.me.points).level})` : ` with <b>${d.me.points}</b> points this month`}.</p>` : "";
  return {rows, me, hidden};
}
// Hall of Fame (090): earned, never bought. #1 on the island-wide points leaderboard in 3 separate months.
async function loadHof(){ const {data, error} = await sb.rpc("hall_of_fame"); if(error) return false; s.hof = data || []; }
function hofView(){
  const h = s.hof, mo = d => new Date(String(d).slice(0, 10) + "T12:00").toLocaleDateString("en-GB", {month:"long", year:"numeric"});
  const ago = d => { if(!d) return "No check-ins yet"; const days = Math.floor((Date.now() - new Date(d)) / 864e5);
    return "Last checked in " + (days <= 0 ? "today" : days===1 ? "yesterday" : days < 30 ? days + " days ago" : "on " + new Date(d).toLocaleDateString("en-GB", {day:"numeric", month:"long", year:"numeric"})); };
  const list = !h ? late("hof", loadHof, "the Hall of Fame") : !h.length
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
    <p class="muted">Points earned from verified visits, reviews, fixed problem reports and achievements. Only display names are shown, never where anyone went.${d && d.total ? ` ${d.total} ${d.total===1?"person":"people"} on the board.` : ""} At the end of each month the top 10 earn leaderboard achievements.</p>
    <div class="card">${rows}${me}</div>
    ${s.acct ? `<div class="card"><p>${hidden ? "You’re hidden from the leaderboard. Your points still count." : `You appear as <b>${esc(s.acct.username || "")}</b>.`}</p><button data-lb="${hidden ? "show" : "hide"}">${hidden ? "Show me on the leaderboard" : "Hide me from the leaderboard"}</button></div>` : `<p class="muted">Sign in, choose a display name and check in at bars to join.</p>`}`;
  } else {
    const m = lb.metric[kind];
    body = `${per}<label class="fl" for="lb-metric">Ranked by</label><select id="lb-metric" data-lbm>${LB_METRICS[kind].map(x=>`<option value="${x[0]}" ${x[0]===m?"selected":""}>${lbMetricName(kind, x[0], lb.period)}</option>`).join("")}</select>
    ${kind==="venue" ? `<div class="chips mini" role="group" aria-label="Which places"><button data-lbvb="bar" class="${lbB()==="bar"?"on":""}" aria-pressed="${lbB()==="bar"}">🍻 Bars and tavernas</button><button data-lbvb="food" class="${lbB()==="food"?"on":""}" aria-pressed="${lbB()==="food"}">🍽️ Restaurants and cafés</button></div>` : ""}<div class="card lb-area"><p>📍 Showing ${kind==="venue" ? (lbB()==="food" ? "restaurants and cafés" : "bars and tavernas") : "acts that played at bars"} in <b>${esc(lbAreaName())}</b>${lb.period==="month" ? " this month" : ""}.</p>${distChips(true)}<p class="muted">The same area as the map. Pick a district, or tap Custom to draw an area.</p></div>
    <div class="card">${bizLbRows()}</div>
    ${m==="points" ? `<p class="muted">${lb.period==="month" ? "This month’s points come only from what customers do: check-ins, visits, reviews, follows, favourites and going to shows. Points for listing shows don’t count here." : "All points ever earned, including achievements. This is what levels are based on."}</p>` : ""}
    <p class="muted">${kind==="venue" ? "Test profiles aren’t ranked. At the end of each month, the top bars in each district earn leaderboard achievements: District Champion and District Podium for points, plus the busiest and most followed bar in each district. An award needs at least 3 different customers that month." : "Test profiles aren’t ranked. At the end of each month the top acts on the island earn leaderboard achievements: Act of the Month, Podium Act and Top Ten Act for points, plus Biggest Crowds for people going. An award needs at least 3 different people that month."}</p>`;
  }
  return `<button class="back" data-back>← Back</button><h1 style="font-size:24px">🏅 Leaderboards</h1>
    <p><button data-lb="hof">🏛 Hall of Fame</button></p>
    <div class="chips" role="group" aria-label="Leaderboard">${tab("member","People")}${tab("venue","Bars")}${tab("act","Acts")}</div>${body}`;
}
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-lb]"); if(!b) return;
  const v = b.dataset.lb;
  if(v==="open"){ openLeaders(); return; }
  if(v==="hof"){ s.stack.push({tab:s.tab, view:s.view, id:s.id}); s.view = "hof"; s.hof = null; render(false); return; }
  if(v==="month" || v==="all"){ s.lb.period = v; s.lb.data = null; render(true); return; }
  if(v==="friendsTab" || v==="everyone"){ s.lb.who = v==="friendsTab" ? "friends" : "all"; s.lb.data = null; render(true); return; }
  if(v==="friends"){ s.lb.kind = "member"; s.lb.who = "friends"; openLeaders(); return; }
  if(v==="area"){ s.lb.kind = "venue"; openLeaders(); return; }
  if((v==="hide" || v==="show") && s.acct){
    const on = v==="show", {error} = await sb.from("profiles").update({on_leaderboard:on}).eq("id", s.acct.id);
    if(error){ toolNote("Not saved", "That couldn’t be saved. Please try again."); return; }
    s.acct.onLb = on; s.lb.data = null; render(true);
  }
});
app.addEventListener("click", e=>{ const b = e.target.closest("[data-lbvb]"); if(!b) return; s.lb.vb = b.dataset.lbvb; s.lb.data = null; render(true); });
app.addEventListener("click", e=>{ const b = e.target.closest("[data-lbk]"); if(!b) return; s.lb.kind = b.dataset.lbk; s.lb.data = null; render(true); });
app.addEventListener("change", e=>{ const t = e.target; if(!t.dataset || !("lbm" in t.dataset)) return; s.lb.metric[s.lb.kind] = t.value; s.lb.data = null; render(true); });
const PLAN_VIS = {public:PVIS.public[0], friends:PVIS.friends[0], invite:PVIS.invite[0]};
// Upcoming plans on a member's page: the server only returns the ones this viewer may see
function memberPlansCard(m, d){
  const ps = m.plans || [];
  if(!ps.length) return "";
  const asOther = d.me && m.as && m.as!=="me";
  const list = asOther ? ps.filter(p=>p.visibility==="public" || (m.as==="friend" && p.visibility==="friends")) : ps;
  if(!list.length) return "";
  return `<div class="card"><h3>🌙 Plans coming up</h3>${list.map(p=>`<button class="card" data-spopen="${esc(p.id)}"><b>${esc(p.name)}</b>${p.in ? ` <span class="tag">✓ You’re in</span>` : ""}<br><span class="muted">${fmtLong(p.date)}${p.date===nightOf() ? " (tonight)" : ""}${p.first ? " · starts at " + esc(p.first) : ""}${p.stops > 1 ? ` · ${p.stops} stops` : ""} · ${p.going} going${d.me ? " · " + (PLAN_VIS[p.visibility] || "") : ""}</span></button>`).join("")}
    ${d.me && !asOther ? `<p class="muted">Public plans show to everyone, friends-only plans to your friends, and invite-only plans only to people you’ve invited.</p>` : ""}</div>`;
}
// "My plans" on the account page: your own plans and the ones you've joined
function plansCard(){
  const night = nightOf(), up = s.plans.filter(x=>x.date>=night).sort((a,b)=>a.date<b.date ? -1 : 1), old = s.plans.filter(x=>x.date<night);
  const row = x => `<button class="card" data-planopen="${x.id}"><b>${esc(x.name)}</b><br><span class="muted">${fmtLong(x.date)}${x.date===night ? " (tonight)" : ""} · ${x.stops.length ? x.stops.filter(z=>bars[z.bar]).map(z=>bars[z.bar].name).join(" → ") : "no stops yet"}${x.taxi && taxis[x.taxi] ? " → 🚕 " + taxis[x.taxi].name : ""} · ${PLAN_VIS[x.vis] || PLAN_VIS.invite}</span></button>`;
  const jUp = (s.joined || []).filter(x=>x.plan_date>=night);
  const jRow = x => `<button class="card" data-spopen="${esc(x.id)}"><b>${esc(x.name)}</b> <span class="tag">🤝 Joined</span><br><span class="muted">${fmtLong(x.plan_date)}${x.plan_date===night ? " (tonight)" : ""} · planned by ${esc(x.owner || "a friend")}${x.stops && x.stops.length ? " · " + x.stops.filter(z=>bars[z.bar]).map(z=>bars[z.bar].name).join(" → ") : ""}</span></button>`;
  const all = [...up.map(x=>({d:x.date, h:row(x)})), ...jUp.map(x=>({d:x.plan_date, h:jRow(x)}))].sort((a,b)=>a.d<b.d ? -1 : a.d>b.d ? 1 : 0);
  return `<div class="card"><h3>My plans</h3>${all.length ? all.map(x=>x.h).join("") : `<p class="muted">${s.plans.length || (s.joined || []).length ? "No plans coming up." : "No plans yet. Plan a night out: pick a date, add shows and bars, and choose a taxi home."}</p>`}
    <div class="chips"><button class="cta" data-planopen="new">＋ Plan a night</button></div>${old.length ? foldCard("acct:oldplans", `Past plans (${old.length})`, false, old.map(row).join("") + `<p class="muted">Open a past plan and pick a new date to reuse it.</p>`) : ""}<p class="muted">Plans marked 🤝 Joined are other people’s plans you’re in. You choose who can see each of your own plans on its page.</p></div>`;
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


/* Reveal a hidden achievement's secret for half the points it's worth (127_reveal_hidden.sql) */
app.addEventListener("click", async e=>{
  const b = e.target.closest("[data-reveal]"); if(!b) return;
  const v = b.dataset.reveal;
  if(v==="ask"){ s.revAsk = b.dataset.v; s.revErr = null; render(true); return; }
  if(v==="no"){ s.revAsk = null; render(true); return; }
  if(v==="go"){
    const code = b.dataset.v; b.disabled = true; b.textContent = "Revealing…";
    const {data, error} = await sb.rpc("reveal_hidden", {p_code: code});
    s.revAsk = null;
    if(error){ s.revErr = code; render(true); return; }
    s.revErr = null;
    if(s.pp){ s.pp.owned = (s.pp.owned || []).concat("reveal:" + code); s.pp.points = (+s.pp.points || 0) - (+data || 0); }
    render(true);
  }
});
