// muse-import: the only door Muse's automatic import has into the database (tools/muse_import_run.sh, run by GitHub).
// There's no password to keep, leak or change: GitHub signs a pass for each run of the import, and this function checks it
// (pass.js) before doing one of two things, and nothing else:
//   POST ?do=run        with the plan (tools/muse_auto.py plan): public._muse_run, which checks every change again, holds what a
//                       person must decide, and does nothing for a file it has already had.
//   POST ?do=decisions  what the owner decided about held changes in the last 30 days, for Muse to read.
// Until 22 Dec 2026 the import used the full database password, so a mistake in it could have reached everything.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";
import { AUDIENCE, ISSUER, passOk } from "./pass.js";

const keys = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const MAX = 6_000_000; // a plan is well under 1 MB

Deno.serve(async (req) => {
  if (req.method !== "POST") return say(405, { error: "POST only" });
  try {
    const pass = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { payload } = await jwtVerify(pass, keys, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["RS256"], clockTolerance: 60 });
    if (!passOk(payload)) return say(403, { error: "This pass isn't for the Muse import" });
  } catch (err) {
    const code = String((err as { code?: string }).code || "");
    if (!code || ["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC"].includes(code)) { console.error("GitHub's keys couldn't be read", err); return say(503, { error: "GitHub's keys couldn't be read, try again" }); }
    return say(401, { error: "No valid pass from GitHub" });
  }
  const what = new URL(req.url).searchParams.get("do");
  if (what === "decisions") {
    const { data, error } = await sb.rpc("_muse_decisions", { p_days: 30 });
    return error ? say(500, { error: error.message }) : say(200, data);
  }
  if (what === "run") {
    const text = await req.text();
    if (text.length > MAX) return say(413, { error: "The plan is too big" });
    let plan; try { plan = JSON.parse(text); } catch (_) { return say(400, { error: "The plan isn't readable" }); }
    const { data, error } = await sb.rpc("_muse_run", { p: plan });
    return error ? say(500, { error: error.message }) : say(200, data);
  }
  return say(400, { error: "do=run or do=decisions" });
});
