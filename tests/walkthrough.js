// Walkthrough: opens the main pages as a guest, a signed-in member and a bar owner (database writes stubbed,
// exactly as in tests/smoke.js) and, for each page, saves a screenshot and notes problems: sideways overflow,
// buttons or links smaller than 32px, unnamed buttons, images without alt text, duplicate ids, "undefined"/"NaN"
// on screen, errors and blocked writes. Run: `node tests/walkthrough.js` (output in tests/out/, not committed);
// it prints a short summary and writes tests/out/report.json.
const fs = require("fs"), path = require("path");
const H = require("./harness");
const { serve, chromium, blocked } = H;
const OUT = process.env.OUT || path.join(__dirname, "out");

(async()=>{
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  let page, errors = [];
  async function fresh(url = base){ if(page) await page.context().close(); errors.length = 0; page = await H.openPage(browser, url, { errors }); }
  const report = [];
  async function audit(label, setup){
    errors.length = 0; blocked.length = 0;
    const t0 = Date.now();
    try { await page.evaluate(setup.toString().startsWith("(") || setup.toString().startsWith("function") ? `(${setup})()` : setup); } catch(e){ report.push([label, "SETUP FAILED: " + e.message.split("\n")[0]]); return; }
    await page.waitForTimeout(900);
    const ms = Date.now() - t0 - 900;
    const r = await page.evaluate(()=>{
      const W = document.documentElement.clientWidth, out = [];
      const wide = document.documentElement.scrollWidth > W + 1;
      const over = [...document.querySelectorAll("body *")].filter(e=>{ const b = e.getBoundingClientRect(); return b.width && b.right > W + 2 && getComputedStyle(e).position!=="fixed" && !e.closest(".hscroll,.chips,.seg,canvas,.ach-grid,[style*='overflow']"); }).slice(0,4).map(e=>e.tagName.toLowerCase() + "." + [...e.classList].join(".") + " «" + (e.innerText||"").slice(0,30).replace(/\s+/g," ") + "»");
      // A tick box or radio inside a <label> is tapped through the whole label, so the label's size is what counts.
      const tgt = e => (e.matches("input[type=checkbox],input[type=radio]") && e.closest("label")) || e;
      const small = [...document.querySelectorAll("button,a[href],input,select,summary")].filter(e=>{ const b = tgt(e).getBoundingClientRect(); return b.width && b.height && b.height < 32 && e.offsetParent && getComputedStyle(e).visibility!=="hidden"; }).slice(0,6).map(e=>(e.innerText||e.getAttribute("aria-label")||e.tagName).trim().slice(0,25) + ` (${Math.round(tgt(e).getBoundingClientRect().height)}px)`);
      const unnamed = [...document.querySelectorAll("button")].filter(e=>e.checkVisibility() && !(e.textContent||"").trim() && !e.getAttribute("aria-label") && !e.getAttribute("title")).length;
      const imgs = [...document.querySelectorAll("img")].filter(i=>!i.hasAttribute("alt")).length;
      const ids = {}; document.querySelectorAll("[id]").forEach(e=>ids[e.id]=(ids[e.id]||0)+1); const dup = Object.keys(ids).filter(k=>ids[k]>1);
      const und = /undefined|NaN|\[object Object\]|null pts|Invalid Date/.exec(document.body.innerText);
      return {wide, over, small, unnamed, imgs, dup, und: und ? document.body.innerText.slice(Math.max(0,und.index-40), und.index+30).replace(/\s+/g," ") : "", nodes: document.querySelectorAll("*").length, len: document.body.innerText.length};
    });
    const shot = label.replace(/[^a-z0-9]+/gi,"_").slice(0,40);
    await page.screenshot({path: path.join(OUT, shot + ".png"), fullPage:false});
    report.push([label, {ms, ...r, errors: errors.slice(0,3), blocked: blocked.splice(0)}]);
  }
  await fresh();
  // render speed
  const rt = await page.evaluate(()=>{ const t = performance.now(); for(let i=0;i<10;i++) render(true); return (performance.now()-t)/10; });
  report.push(["render(true) average ms on map", rt]);
  const G = [
   ["guest map", ()=>{ s.view=null; s.tab="map"; render(false); }],
   ["guest list bars", ()=>{ s.view=null; s.tab="bars"; render(false); }],
   ["guest list events", ()=>{ s.view=null; s.tab="shows"; render(false); }],
   ["guest list acts", ()=>{ s.view=null; s.tab="acts"; render(false); }],
   ["guest bar page", ()=>{ s.view="bar"; s.id="meeting"; s.stack=[]; render(false); }],
   ["guest act page", ()=>{ s.view="act"; s.id=acts[0].id; render(false); }],
   ["guest taxi page", ()=>{ s.view="taxi"; s.id=TAXI_KEYS[0]; render(false); }],
   ["guest show page", ()=>{ s.view="show"; s.id=evKey(events[0]); render(false); }],
   ["guest leaders", ()=>{ s.view="leaders"; render(false); }],
   ["guest hof", ()=>{ s.view="hof"; render(false); }],
   ["guest bom", ()=>{ s.view="bom"; render(false); }],
   ["guest search", ()=>{ s.view="search"; s.srq="pub"; render(false); }],
   ["guest login", ()=>{ s.view="login"; render(false); }],
   ["guest plan", ()=>{ s.view="plan"; render(false); }],
  ];
  for(const [l,f] of G) await audit(l, f);
  await page.evaluate(()=>{ setAcct({ id: "00000000-0000-0000-0000-0000000000aa", name: "Test visitor", owner: {}, aown: {}, town: {} }); render(false); });
  const U = [
   ["user acct", ()=>{ s.view="acct"; render(false); }],
   ["user shop", ()=>{ s.view="shop"; render(false); }],
   ["user bar page", ()=>{ s.view="bar"; s.id="meeting"; render(false); }],
   ["user plan", ()=>{ s.view="plan"; render(false); }],
   ["user member self", ()=>{ s.view="member"; s.member={name:"Test visitor"}; render(false); }],
   ["user getapp", ()=>{ s.view="getapp"; render(false); }],
   ["user add bar", ()=>{ s.view="add"; render(false); }],
  ];
  for(const [l,f] of U) await audit(l, f);
  await page.evaluate(()=>{ setAcct({ id: "00000000-0000-0000-0000-0000000000aa", name: "Test owner", owner: {meeting:"verified"}, aown: {}, town: {} }); localStorage.setItem("cn-tour-meeting","1"); s.tour=null; render(false); });
  const O = [
   ["owner biz picker", ()=>{ s.view="biz"; render(false); }],
   ["owner dashboard", ()=>{ s.view="bar"; s.id="meeting"; s.manage="bar:meeting"; s.dp=""; s.dst=""; render(false); }],
   // the dashboard's areas, its stats page and a few stat pages (dev note 26: see docs/OWNER_DASHBOARD.md)
   ...["shows", "req", "deals", "regs", "points", "promote", "profile", "stats"].map(dp=>["owner area " + dp, new Function(`s.view="bar"; s.id="meeting"; s.manage="bar:meeting"; s.dp=${JSON.stringify(dp)}; s.dst=""; render(false);`)]),
   ...["checkins", "stays", "going", "deal_used", "followers", "reviews", "when_checkins"].map(k=>["owner stat " + k, new Function(`s.view="bar"; s.id="meeting"; s.manage="bar:meeting"; s.dp="stats"; s.dst=${JSON.stringify(k)}; render(false);`)]),
   ["owner shoppick", ()=>{ s.view="shoppick"; s.manage=null; s.dp=""; s.dst=""; render(false); }],
  ];
  for(const [l,f] of O) await audit(l, f);
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 1));
  for(const [label, r] of report){
    if(typeof r !== "object"){ console.log(label + ": " + (typeof r === "number" ? r.toFixed(1) : r)); continue; }
    const bad = [r.wide && "sideways scroll", r.over && r.over.length && `${r.over.length} parts stick out`, r.small && r.small.length && `${r.small.length} small targets`,
      r.unnamed && `${r.unnamed} unnamed buttons`, r.imgs && `${r.imgs} images without alt`, r.dup && r.dup.length && `duplicate ids ${r.dup.join(",")}`,
      r.und && `"${r.und}"`, r.errors && r.errors.length && r.errors.join(" | "), r.blocked && r.blocked.length && "blocked writes: " + r.blocked.join(",")].filter(Boolean);
    console.log((bad.length ? "CHECK " : "ok    ") + label + (bad.length ? "  " + bad.join("; ") : "") + (r.ms ? `  (${r.ms} ms)` : ""));
  }
  console.log("Screenshots and details in " + OUT);
  await browser.close(); srv.close();
})().catch(e=>{ console.error(e); process.exit(1); });
