// send-reminders: sends push notifications: "Confirm you stayed" reminders that are due, and a copy of every
// in-app notification (queued in push_queue by a trigger on notifications).
// Called straight away when a notification is queued, and once a minute by the database timer (pg_cron) when anything is waiting,
// with a shared secret from the database vault. Anyone else calling it gets nothing sent.
// On its first run it creates the push key pair: the private key goes into the database
// vault and never leaves the server; the public key is what browsers use to subscribe.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUBJECT = "https://cyprusnights.com/";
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

// Firebase Cloud Messaging (Android app). The service account JSON is the FCM_SERVICE_ACCOUNT secret; it never leaves the server.
let fcmCache: { token: string; exp: number; project: string } | null = null;
async function fcmAuth(): Promise<{ token: string; project: string } | null> {
  if (fcmCache && fcmCache.exp > Date.now() + 60_000) return fcmCache;
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)));
    const unsigned = enc({ alg: "RS256", typ: "JWT" }) + "." + enc({
      iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    });
    const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64u(sig) }),
    });
    const j = await r.json();
    if (!j.access_token) { console.error("fcm auth failed", r.status, j.error); return null; }
    fcmCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, project: sa.project_id };
    return fcmCache;
  } catch (e) { console.error("fcm auth error", (e as Error).message); return null; }
}

Deno.serve(async (req) => {
  const keys = await vapidKeys();
  if (!keys) return json({ error: "keys_unavailable" }, 500);
  const { data: ok } = await sb.rpc("_push_cron_ok", { p: req.headers.get("x-cron-secret") });
  if (ok !== true) return json({ ready: true, app_ready: !!Deno.env.get("FCM_SERVICE_ACCOUNT") }); // not the timer: nothing is sent

  webpush.setVapidDetails(SUBJECT, keys.pub, keys.priv);
  let sent = 0, gone = 0, appSent = 0;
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
    const { data: apps } = await sb.from("app_push").select("token").eq("user_id", userId);
    if (!apps || !apps.length) return;
    const auth = await fcmAuth();
    if (!auth) return;
    for (const a of apps) {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${auth.project}/messages:send`, {
        method: "POST", headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: {
          token: a.token,
          notification: { title: msg.title, body: msg.body },
          data: { url: msg.url || "./", tag: msg.tag || "" },
          android: { priority: "HIGH", ttl: "43200s", notification: { channel_id: "cn-default", tag: msg.tag || undefined, color: "#F2A541" } },
        } }),
      });
      if (r.ok) { appSent++; continue; }
      const j = await r.json().catch(() => ({}));
      const status = j?.error?.status, code = (j?.error?.details || []).map((d: { errorCode?: string }) => d.errorCode).join(",");
      if (r.status === 404 || status === "NOT_FOUND" || /UNREGISTERED/.test(code) || (r.status === 400 && /INVALID_ARGUMENT/.test(status || "") && /token/i.test(j?.error?.message || ""))) {
        await sb.from("app_push").delete().eq("token", a.token); gone++;
      } else console.error("fcm send failed", r.status, status, code);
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

  return json({ reminders: (due || []).length, notifications: (queued || []).length, sent, app_sent: appSent, removed: gone });
});
