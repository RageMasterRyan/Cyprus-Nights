// Makes the ready-made copy of the public lists that a first visit starts from (public/data/lists.json and bios.json), so that a rush
// of new visitors hardly touches the database. .github/workflows/pages.yml runs it at every upload and twice a day; the files aren't
// kept in the repo. It reads as a guest, so only what everyone may see can end up in them. The app then asks the database just for
// what changed since "at" (readyLists in src/js/01_map_data.js).
// If the database doesn't answer well, the copy that's live now is used again; without one, the app downloads the lists itself.
//   node tools/make_lists.mjs [folder]
import fs from "node:fs";
const dir = process.argv[2] || new URL("../public/data", import.meta.url).pathname, LIVE = "https://cyprusnights.com/data/";
const src = fs.readFileSync(new URL("../src/early.js", import.meta.url), "utf8"); // the address, the public key and the columns, so they can't get out of step with the app
const C = new Function("localStorage", "window", "navigator", "location", src + "\nreturn {SB_URL, SB_KEY, VENUE_FIRST, ACT_COLS, EV_COLS, TAXI_COLS, CAT_VER};")({getItem:()=>"x"}, {}, {}, {href:""});
const head = {apikey:C.SB_KEY, Authorization:"Bearer " + C.SB_KEY, "Content-Type":"application/json"};
async function ask(path, opt){
  for(let n = 1; ; n++){
    try{ const r = await fetch(C.SB_URL + "/rest/v1/" + path, {headers:head, signal:AbortSignal.timeout(30000), ...opt}); if(!r.ok) throw new Error(r.status + " " + (await r.text()).slice(0, 200)); return await r.json(); }
    catch(e){ if(n===4) throw new Error(path.slice(0, 40) + ": " + e.message); await new Promise(ok=>setTimeout(ok, n * 5000)); }
  }
}
async function all(table, cols, order){ // one page after the other: nobody is waiting, and it's gentler on the database
  const out = new Map();
  for(let i = 0; ; i += 1000){
    const rows = await ask(table + "?" + new URLSearchParams({select:cols, order, offset:i, limit:1000})); rows.forEach(r=>out.set(r.id, r));
    if(rows.length < 1000) return [...out.values()];
  }
}
const cols = rows => Object.fromEntries(Object.keys(rows[0]).map(k=>[k, rows.map(r=>r[k])])); // column by column: a quarter smaller to download
async function make(){
  const at = (await ask("rpc/catalog_changes", {method:"POST", body:'{"p_since":null}'})).now; // before the lists, so nothing falls in between
  const v = await all("venues", C.VENUE_FIRST, "seed.asc,name.asc,id.asc"), b = await all("venues", "id,bio", "seed.asc,name.asc,id.asc"), a = await all("acts", C.ACT_COLS, "name.asc,id.asc"), e = await all("events", C.EV_COLS, "event_date.asc,id.asc"), t = await all("taxis", C.TAXI_COLS, "name.asc,id.asc");
  if(!at || v.length < 1000 || b.length < 1000 || e.length < 100 || !a.length || !t.length) throw new Error(`the lists look incomplete: ${v.length} places, ${e.length} shows, ${a.length} acts, ${t.length} taxis`);
  if(v.some(r=>r.hidden) || a.some(r=>r.hidden)) throw new Error("a hidden place or act is in the lists");
  return {lists:{ver:C.CAT_VER, at, venues:cols(v), acts:cols(a), events:cols(e), taxis:cols(t)}, bios:{at, bios:Object.fromEntries(b.map(r=>[r.id, r.bio]))}};
}
async function live(){
  const [lists, bios] = await Promise.all(["lists.json", "bios.json"].map(async f=>{ const r = await fetch(LIVE + f, {signal:AbortSignal.timeout(30000)}); if(!r.ok) throw new Error(f + ": " + r.status); return r.json(); }));
  if(lists.ver!==C.CAT_VER) throw new Error("the live copy is for an older version of the app"); return {lists, bios};
}
let got = null, how = "made";
try{ got = await make(); }catch(e){ console.log("::warning::The ready-made lists couldn't be made (" + e.message + "): using the live copy again"); how = "kept"; try{ got = await live(); }catch(err){ console.log("::warning::No ready-made lists this time (" + err.message + "): the app downloads them itself"); } }
if(got) for(const k of ["lists", "bios"]){ const s = JSON.stringify(got[k]); fs.writeFileSync(dir + "/" + k + ".json", s); console.log(`${how} ${k}.json: ${Math.round(s.length / 1024)} KB, from ${got[k].at}`); }
