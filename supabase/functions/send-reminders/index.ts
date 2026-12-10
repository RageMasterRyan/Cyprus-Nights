// send-reminders: sends push notifications: "Confirm you stayed" reminders that are due, and a copy of every
// in-app notification (queued in push_queue by a trigger on notifications).
// Called straight away when a notification is queued, and once a minute by the database timer (pg_cron) when anything is waiting,
// with a shared secret from the database vault. Anyone else calling it gets nothing sent.
// On its first run it creates the push key pair: the private key goes into the database
// vault and never leaves the server; the public key is what browsers use to subscribe.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUBJECT = "https://ragemasterryan.github.io/Cyprus-Nights/";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const b64u = (u8: Uint8Array) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function vapidKeys(): Promise<{ pub: string; priv: string } | null> {
  let { data } = await sb.rpc("_vapid_keys");
  let k = data && data[0];
  if (!k || !k.pub || !k.priv) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const j = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pub = b64u(new Uint8Array([4, ...fromB64u(j.x!), ...fromB64u(j.y!)]));
    await sb.rpc("_vapid_init", { p_pub: pub, p_priv: j.d });
    ({ data } = await sb.rpc("_vapid_keys"));
    k = data && data[0];
  }
  return k && k.pub && k.priv ? k : null;
}

Deno.serve(async (req) => {
  const keys = await vapidKeys();
  if (!keys) return json({ error: "keys_unavailable" }, 500);
  const { data: ok } = await sb.rpc("_push_cron_ok", { p: req.headers.get("x-cron-secret") });
  if (ok !== true) return json({ ready: true }); // not the timer: nothing is sent

  webpush.setVapidDetails(SUBJECT, keys.pub, keys.priv);
  let sent = 0, gone = 0;
  // Send one message to every device the person allowed
  const sendTo = async (userId: string, msg: Record<string, string>) => {
    const { data: subs } = await sb.from("push_subs").select("endpoint,p256dh,auth").eq("user_id", userId);
    for (const s of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600 * 12, urgency: "high" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { await sb.from("push_subs").delete().eq("endpoint", s.endpoint); gone++; } // the device unsubscribed
        else console.error("push failed", code, (e as Error).message);
      }
    }
  };

  // 1. "Confirm you stayed" reminders that are due
  const { data: due, error } = await sb.rpc("_take_due_reminders");
  if (error) console.error("reminders failed", error.message);
  for (const r of due || []) {
    await sendTo(r.user_id, {
      title: `Confirm you stayed at ${r.venue_name}`,
      body: "It’s been 30 minutes since you checked in. Tap here, then tap Confirm to verify your visit.",
      url: `./?bar=${encodeURIComponent(r.venue_id)}`,
      tag: `visit-${r.visit_id}`,
    });
  }

  // 2. Copies of in-app notifications
  const { data: queued, error: qerr } = await sb.rpc("_take_pushes");
  if (qerr) console.error("queue failed", qerr.message);
  for (const q of queued || []) await sendTo(q.user_id, { title: q.title, body: q.body, url: q.url, tag: q.tag || "" });

  return json({ reminders: (due || []).length, notifications: (queued || []).length, sent, removed: gone });
});
