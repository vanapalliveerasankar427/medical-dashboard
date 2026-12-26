/* ShopDesk: network first (never the browser's HTTP cache), so a new version always shows; the last copy opens when offline. */
const CACHE = "shopdesk-v4";
const SHELL = ["./", "manifest.webmanifest", "pwa.js", "qr.js", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/badge-96.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache:"reload"})))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("message", e => { if (e.data === "skip") self.skipWaiting(); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;   // Supabase, payments and fonts are never cached here
  if (u.searchParams.has("u")) return;                                // the app's own update check
  e.respondWith(fetch(r, {cache:"no-store"}).then(res => { if (res.ok && !res.redirected){ const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, {ignoreSearch: r.mode === "navigate"}).then(m => m || (r.mode === "navigate" ? caches.match("./") : Response.error()))));
});
/* alerts on the phone: sent by the notify function, shown even when the app is closed */
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch(x){}
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "ShopDesk", {body:d.body || "", icon:"icons/icon-192.png", badge:"icons/badge-96.png", tag:d.tag || "shopdesk", renotify:!!d.tag, data:{url:d.url || "/"}}),
    clients.matchAll({type:"window"}).then(l => l.forEach(c => c.postMessage("notice")))]));
});
self.addEventListener("notificationclick", e => {
  e.notification.close(); const u = new URL((e.notification.data || {}).url || "/", location.origin);
  e.waitUntil(clients.matchAll({type:"window", includeUncontrolled:true}).then(l => {
    const c = u.origin === location.origin && l.find(x => new URL(x.url).pathname === "/");
    return c ? c.focus().then(() => c.navigate(u.href)).catch(() => clients.openWindow(u.href)) : clients.openWindow(u.href); }));
});
