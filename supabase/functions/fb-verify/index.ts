// fb-verify: a signed-in person proves they run a bar or act by managing its official Facebook page.
// The browser sends the Facebook access token it got when the person connected Facebook
// (with the pages_show_list permission). We check that token belongs to the Facebook account
// connected to this Cyprus Nights account, ask Facebook ourselves which Pages it manages, and
// approve the claim only if one of them is the Facebook page saved for that bar or act.
// The token is used for these two questions only and is never stored.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const GRAPH = "https://graph.facebook.com";

// Turn any Facebook page address into the keys we can compare: its username and/or its number.
export function fbKeys(u: string): string[] {
  const out = new Set<string>();
  try {
    const url = new URL(u.startsWith("http") ? u : "https://" + u);
    if (!/(^|\.)(facebook\.com|fb\.com|fb\.me)$/i.test(url.hostname)) return [];
    const id = url.searchParams.get("id"); if (id && /^\d+$/.test(id)) out.add(id);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (!parts.length) return [...out];
    const skip = new Set(["pages", "pg", "people", "p", "profile.php", "groups", "events", "watch", "share"]);
    for (const p of parts) {
      const m = p.match(/(\d{6,})$/); if (m) out.add(m[1]);            // "Name-61557874081968" or a bare number
    }
    if (!skip.has(parts[0].toLowerCase())) out.add(parts[0].toLowerCase()); // facebook.com/username
  } catch { /* not a link */ }
  return [...out];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "sign_in_required" }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const kind = body?.kind, target = String(body?.id ?? ""), token = String(body?.token ?? "");
  if (!["venue", "act"].includes(kind) || !target || !token) return json({ error: "bad_request" }, 400);
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // 1. Which Facebook page is saved for this bar or act?
  const { data: urls, error: uErr } = await db.rpc("_fb_urls", { p_kind: kind, p_target: target });
  if (uErr) return json({ error: "server" }, 500);
  const want = new Set<string>(); (urls || []).forEach((u: string) => fbKeys(u).forEach((k) => want.add(k)));
  if (!want.size) return json({ error: "no_fb_page" });

  // 2. The token must belong to the Facebook account connected to this Cyprus Nights account
  const me = await fetch(`${GRAPH}/me?fields=id&access_token=${encodeURIComponent(token)}`).then((r) => r.json()).catch(() => null);
  if (!me || !me.id) return json({ error: "fb_token" });
  const { data: mine } = await db.rpc("_has_fb_identity", { p_user: user.id, p_fb: String(me.id) });
  if (!mine) return json({ error: "not_your_facebook" });

  // 3. Which Pages does this Facebook account manage?
  const pages: { id: string; name: string; username?: string; link?: string }[] = [];
  let next: string | null = `${GRAPH}/me/accounts?fields=id,name,username,link&limit=100&access_token=${encodeURIComponent(token)}`;
  for (let i = 0; next && i < 5; i++) {
    const r: any = await fetch(next).then((x) => x.json()).catch(() => null);
    if (!r || r.error) {
      if (r?.error?.code === 10 || r?.error?.code === 200) return json({ error: "no_permission" });
      return json({ error: "fb_failed" });
    }
    pages.push(...(r.data || []));
    next = r.paging?.next || null;
  }
  const hit = pages.find((p) => {
    const keys = new Set<string>([p.id, (p.username || "").toLowerCase(), ...(p.link ? fbKeys(p.link) : [])].filter(Boolean));
    for (const k of keys) if (want.has(k)) return true;
    return false;
  });
  if (!hit) return json({ error: "no_match", pages: pages.map((p) => p.name).slice(0, 10) });

  // 4. Approve the claim
  const { data: res, error: vErr } = await db.rpc("_fb_verify_claim", { p_user: user.id, p_kind: kind, p_target: target, p_page: hit.name });
  if (vErr) return json({ error: (vErr.message || "server").trim() });
  return json({ ok: true, status: res, page: hit.name });
});
