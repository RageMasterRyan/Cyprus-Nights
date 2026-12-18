/* ===== Collectibles and points history on profiles (dev notes 2 and 11, migration 158) =====
   Members choose who sees each (everyone / friends / just me), like the journey. A bar's or act's points history is public.
   The database never sends where points came from (no bar names, no other members), only the kind, the amount and when. */
const PTS_KIND = {visit:"Verified stays", new_bar:"New places visited", review:"Reviews", report:"Problem reports that got fixed", achievement:"Achievements",
  mission:"Weekly missions", first_review:"First reviews", regular:"Being a Regular", collection:"Monthly collections", challenge:"Bar challenges",
  adjust:"Adjusted by the Cyprus Nights team", starter:"Starter quest", gift:"Gifts", grant:"Gifts (for spending only)", plan_bonus:"Group bonuses on night plans", stay:"Staying a while"};
const BIZ_PTS_KIND = {checkin:"Check-ins", visit:"Verified stays", review:"Reviews", going:"People going to a show", attend:"People at a show",
  kept:"People who said they’d come and came", follow:"New followers", favourite:"Added to favourites", achievement:"Achievements",
  adjust:"Adjusted by the Cyprus Nights team", grant:"Gifts (for spending only)", gift:"Anniversary gifts"};
const ptsDay = t => new Date(t).toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"});
const visBlurb = (vis, name, what) => vis==="friends" ? `${name} only shares their ${what} with friends.` : `${name} keeps their ${what} private.`;
// Seeing your own page "as a friend" or "as a stranger" hides what they wouldn't see
const asSees = (vis, as) => vis==="public" || (vis==="friends" && as==="friend");

function ptsHistoryHtml(h, labels, key){
  const by = h.by || [], rec = h.recent || [], more = s.fold[key + ":all"];
  if(!by.length) return `<p class="muted">No points yet.</p>`;
  return `<ul class="pts-by">${by.map(x=>`<li><span>${labels[x.reason] || "Other"}</span><b>${(+x.pts).toLocaleString("en-GB")}</b><span class="muted"> · ${x.n} time${+x.n===1?"":"s"}</span></li>`).join("")}</ul>
    ${rec.length ? `<h4 class="ach-g">Latest</h4>` : ""}<ul class="pts-rec">${rec.slice(0, more ? 60 : 10).map(x=>`<li><span class="muted">${ptsDay(x.at)}</span> ${labels[x.reason] || "Other"} <b>+${x.pts}</b></li>`).join("")}</ul>
    ${rec.length > 10 && !more ? `<button class="lnk" data-ptsmore="${key}">Show more</button>` : ""}`;
}
app.addEventListener("click", e=>{ const b = e.target.closest("[data-ptsmore]"); if(!b) return; s.fold[b.dataset.ptsmore + ":all"] = true; render(true); });

function showcaseCards(m, d){
  const sc = m.sc; if(!sc || sc.missing) return "";
  const as = sc.me ? (m.as || "me") : null, nm = esc(d.name);
  const seeC = sc.collect && (!as || as==="me" || asSees(sc.collect_vis, as)), seeP = sc.points && (!as || as==="me" || asSees(sc.points_vis, as));
  const note = (vis, what) => sc.me && as==="me" ? `<p class="muted">You share your ${what} with: <b>${JVIS[vis][0]}</b>. Change it on your account page.</p>` : "";
  let col;
  if(!seeC) col = `<div class="card"><h3>🎟 Collectibles</h3><p class="muted">${visBlurb(sc.collect_vis, nm, "collectibles")}</p></div>`;
  else {
    const c = sc.collect, tiles = [
      ...(c.limited || []).map(x=>[badgeInfo(x.item), x.at]),
      ...(c.gifts || []).map(x=>[badgeInfo(x.occasion==="birthday" ? "bday:" + x.year : "anniv:" + x.year), x.at]),
      ...(c.monthly || []).map(x=>[{icon:x.scope==="all" ? "🏝️" : "🎟", name:collName(x.month, x.scope).replace(/^\S+\s+/, ""), desc:"A monthly collection, completed"}, x.at])].filter(x=>x[0]);
    col = foldCard("mcollect", `🎟 Collectibles <span class="muted">· ${tiles.length}</span>`, true, `${note(sc.collect_vis, "collectibles")}${tiles.length
      ? `<ul class="ach-grid">${tiles.map(([b, at])=>`<li class="ach ach-on t-gold"><span class="ach-ic" aria-hidden="true">${b.icon}</span><span class="ach-tx"><b>${esc(b.name)}</b><span class="ach-d">${esc(b.desc || "")}</span>${at ? `<span class="ach-m">${ptsDay(at)}</span>` : ""}</span></li>`).join("")}</ul>`
      : `<p class="muted">${sc.me ? "You haven’t collected anything yet. Monthly collections, limited items and birthday gifts show here." : "Nothing collected yet."}</p>`}`);
  }
  const pts = !seeP ? `<div class="card"><h3>⭐ Points history</h3><p class="muted">${visBlurb(sc.points_vis, nm, "points history")}</p></div>`
    : foldCard("mpoints", `⭐ Points history <span class="muted">· ${(+sc.points.earned || 0).toLocaleString("en-GB")} earned</span>`, false, `${note(sc.points_vis, "points history")}${ptsHistoryHtml(sc.points, PTS_KIND, "mpts")}`);
  return col + pts;
}
function loadShowcase(name){ if(!sb) return;
  sb.rpc("member_showcase", {p_name:name}).then(({data})=>{ if(s.member && s.member.name===name){ s.member.sc = data || null; render(true); } }); }

// Account page: who sees your collectibles and your points history
const VIS_WHAT = {collect:["🎟 Who sees your collectibles", "Monthly collections, limited items and birthday gifts on your trophy page.", "collectVis", "public"],
  points:["⭐ Who sees your points history", "What you earned points for and when (never where you went).", "pointsVis", "friends"]};
function visCard(w){
  const [title, why, field, def] = VIS_WHAT[w], v = (s.acct && s.acct[field]) || def;
    return `<div class="card"><h3>${title}</h3><p class="muted">${why}</p><div class="chips" role="radiogroup" aria-label="${title.slice(2)}">${Object.entries(JVIS).map(([k, [l]])=>
      `<button role="radio" aria-checked="${v===k}" class="${v===k ? "on" : ""}" data-pvis="${w}:${k}">${v===k ? "✓ " : ""}${l}</button>`).join("")}</div><p class="muted" style="margin-bottom:0">Right now ${JVIS[v][1]}.</p></div>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-pvis]"); if(!b || !sb || !s.acct) return;
  const [w, v] = b.dataset.pvis.split(":"), f = VIS_WHAT[w][2], old = s.acct[f];
  s.acct[f] = v; render(true);
  const {error} = await sb.rpc("set_profile_vis", {p_what:w, p_vis:v});
  if(error){ s.acct[f] = old; toolNote("Couldn’t save", "Something went wrong saving that. Please try again."); render(true); } });

// Bars and acts: how they earned their points (public)
s.bph = {};
function bizPtsHtml(kind, id){
  const key = kind + ":" + id, h = s.bph[key];
  if(!h) return `<button class="lnk" data-bph="${esc(key)}" style="margin-top:6px">⭐ See how these points were earned</button>`;
  if(h==="loading") return `<p class="muted" role="status">Loading…</p>`;
  if(h.err) return `<p class="muted">Couldn’t load the points history. <button class="lnk" data-bph="${esc(key)}">Try again</button></p>`;
  return `<details class="ach-st" open><summary>⭐ How these points were earned</summary>${ptsHistoryHtml(h, BIZ_PTS_KIND, "bpts:" + key)}</details>`;
}
app.addEventListener("click", async e=>{ const b = e.target.closest("[data-bph]"); if(!b || !sb) return; const key = b.dataset.bph, i = key.indexOf(":");
  s.bph[key] = "loading"; render(true);
  const {data, error} = await sb.rpc("biz_points_history", {p_kind:key.slice(0, i), p_id:key.slice(i + 1)});
  s.bph[key] = error ? {err:true} : data; render(true); });

/* ===== Every follower, with when they followed (dev note 10, migration 159) =====
   Names only for members whose trophy page is public; everyone else is "A member". Loyalty counts match the
   Loyal Ten / Old Friends achievements (people still following after 1 and 3 years). */
s.ofl = {};
function followersListCard(kind, id){
  const key = kind + ":" + id, f = s.ofl[key];
  if(!f){ s.ofl[key] = "loading"; sb && sb.rpc("owner_followers", {p_kind:kind, p_id:id}).then(({data, error})=>{ s.ofl[key] = error ? {err:true} : data; render(true); }); }
  if(!f || f==="loading") return dCard("💛 All your followers", `<p class="muted" role="status">Loading…</p>`);
  if(f.err) return dCard("💛 All your followers", `<p class="muted">This couldn’t be loaded.</p><button data-oflre="${esc(key)}">Try again</button>`);
  const rows = (f.rows || []).slice().reverse(), all = s.fold["ofl:" + key];
  const long = t => { const d = Math.floor((Date.now() - new Date(t)) / 86400000); return d >= 365 ? `${Math.floor(d / 365)} year${d >= 730 ? "s" : ""}` : d >= 30 ? `${Math.floor(d / 30)} month${d >= 60 ? "s" : ""}` : d >= 1 ? `${d} day${d===1 ? "" : "s"}` : "today"; };
  return dCard("💛 All your followers", `<p>${nTxt(+f.total, "person follows", "people follow")} you. <b>${f.y1}</b> for a year or more${+f.y3 ? `, <b>${f.y3}</b> for 3 years or more` : ""}.</p>
    <p class="muted">Keep 10, 50 and 100 followers for a year (and for 3 years) to unlock the Loyal followers achievements. Names only show for members who keep their trophy page public.</p>
    ${rows.length ? `<ul class="pts-by">${rows.slice(0, all ? 1000 : 30).map(r=>`<li><span>${r.name ? `<button class="lnk" data-member="${esc(r.name)}">${esc(r.name)}</button>` : "A member"}</span><span class="muted">since ${ptsDay(r.at)} · ${long(r.at)}</span></li>`).join("")}</ul>
    ${rows.length > 30 && !all ? `<button class="lnk" data-oflall="${esc(key)}">Show all ${rows.length}</button>` : ""}` : `<p class="muted">Nobody follows you yet.</p>`}`);
}
app.addEventListener("click", e=>{ const a = e.target.closest("[data-oflall]"), r = e.target.closest("[data-oflre]");
  if(a){ s.fold["ofl:" + a.dataset.oflall] = true; render(true); }
  if(r){ delete s.ofl[r.dataset.oflre]; render(true); } });
