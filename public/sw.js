// Cyprus Nights service worker: shows push notifications and opens the right page when one is tapped.
// It doesn't cache anything, so the app always loads fresh.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {title: "Cyprus Nights", body: e.data ? e.data.text() : ""}; }
  e.waitUntil(self.registration.showNotification(d.title || "Cyprus Nights", {
    body: d.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: d.tag || undefined,
    data: {url: new URL(d.url || "./", self.registration.scope).href}
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  let url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  try { const u = new URL(url); if (u.search) { u.searchParams.set("src", "push"); url = u.href; } } catch (err) {} // so owners' stats can count visits from notifications
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope) && "focus" in c) {
        await c.focus();
        if ("navigate" in c) { try { await c.navigate(url); } catch (err) {} }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
