// ShopDesk notifications on the phone (Web Push, no outside service).
// key, subscribe, unsubscribe, test: any signed-in shop, for its own devices. send: the owner's messages. daily: the morning job.
// The push keys are made on first use and kept in shopdesk_config, which only the server can read.
const SITE = "https://medibillindia.com";
const cors = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const te = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const cat = (...a: Uint8Array[]) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };
// only real push services, so this function can never be used to call other addresses
const HOSTS = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

export async function encrypt(text: string, p256dh: string, auth: string): Promise<Uint8Array> { // RFC 8291, aes128gcm
  const ua = un64(p256dh), salt = crypto.getRandomValues(new Uint8Array(16));
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, kp.privateKey, 256));
  const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  const ikm = await hkdf(un64(auth), secret, cat(te.encode("WebPush: info\0"), ua, as), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(te.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([as.length]), as, body);
}
type Keys = { pub: string; jwk: JsonWebKey };
export async function vapid(endpoint: string, k: Keys): Promise<string> {
  const h = b64(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))), c = b64(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:support.proapps@gmail.com" })));
  const key = await crypto.subtle.importKey("jwk", k.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${h}.${c}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(h + "." + c)))}, k=${k.pub}`;
}
type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string; lang: string; digest: string };
// deno-lint-ignore no-explicit-any
type Shop = any;
/* the same rules as the app: low = at or under the alert level, expiry = within 60 days */
export function summary(d: Shop, lang: string, now = Date.now()): { title: string; body: string; digest: string } | null {
  if (!d?.shop) return null;
  const stock = d.shop.type !== "restaurant", day = new Date(now + 330 * 60000).toISOString().slice(0, 10), left = (s: string) => Math.round((Date.parse(s) - Date.parse(day)) / 864e5);
  let low = 0, soon = 0, dead = 0;
  for (const i of d.items || []) {
    if (stock && +i.stock <= (+i.min || 0) * (+i.per || 1)) low++;
    const x = i.x?.exp; if (x && (+i.stock > 0 || !stock)) { const n = left(x); if (n < 0) dead++; else if (n <= 60) soon++; }
  }
  const T = lang === "te", bits: string[] = [];
  if (dead) bits.push(T ? `${dead} వస్తువులు ఎక్స్‌పైర్ అయ్యాయి` : `${dead} expired`);
  if (soon) bits.push(T ? `${soon} త్వరలో ఎక్స్‌పైర్ అవుతాయి` : `${soon} expiring soon`);
  if (low) bits.push(T ? `${low} స్టాక్ తక్కువ` : `${low} low on stock`);
  const due = (d.bills || []).filter((b: Shop) => b.mode === "Credit" && !b.paid && !b.void && !b.ref).length;
  if (due) bits.push(T ? `${due} బిల్స్ డబ్బు రావాలి` : `${due} unpaid ${due === 1 ? "bill" : "bills"}`);
  /* refill reminders set by a medical shop; the message has only a count */
  const tail = (p: string) => String(p || "").replace(/\D/g, "").slice(-10);
  const last: Record<string, number> = {}; let refill = 0;
  if (d.shop.type === "medical") {
    for (const b of d.bills || []) if (!b.void && !b.ref && b.phone) last[tail(b.phone)] = Math.max(last[tail(b.phone)] || 0, b.ts);
    for (const b of d.bills || []) if (b.rf && !b.rf.ok && !b.void && !b.ref && b.rf.at <= now && (last[tail(b.phone)] || 0) < Math.max(b.ts + 1, b.rf.at - 10 * 864e5)) refill++;
  }
  if (refill) bits.push(T ? `${refill} కస్టమర్లకి మందులు మళ్ళీ కావాలి` : `${refill} refill ${refill === 1 ? "reminder" : "reminders"}`);
  if (!bits.length) return null;
  return { title: T ? "ఈరోజు మీ షాప్" : "Your shop today", body: bits.join(" · "), digest: `${dead}/${soon}/${low}/${due}${refill ? "/" + refill : ""}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return out(405, { error: "method" });
  const url = Deno.env.get("SUPABASE_URL")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // deno-lint-ignore no-explicit-any
  const db = async (path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<any> => {
    const r = await fetch(url + "/rest/v1" + path, { method: init.method || "GET", headers: { "apikey": service, "Authorization": "Bearer " + service, "Content-Type": "application/json", ...(init.prefer ? { "Prefer": init.prefer } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined });
    if (!r.ok) throw new Error("db " + r.status + " " + (await r.text()).slice(0, 200));
    const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  const keys = async (): Promise<Keys> => {
    const get = async () => (await db("/shopdesk_config?select=value&key=eq.vapid"))[0]?.value as Keys | undefined;
    const have = await get(); if (have) return have;
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    const made = { pub: b64(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey) };
    await db("/shopdesk_config?on_conflict=key", { method: "POST", body: { key: "vapid", value: made }, prefer: "resolution=ignore-duplicates" });
    return (await get())!; // if two calls raced, both use the one that was saved
  };
  const push = async (s: Sub, msg: unknown, k: Keys): Promise<boolean> => {
    try {
      if (!HOSTS.test(s.endpoint)) return false;
      const r = await fetch(s.endpoint, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "Authorization": await vapid(s.endpoint, k), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "normal" }, body: await encrypt(JSON.stringify(msg), s.p256dh, s.auth) });
      if (r.status === 404 || r.status === 410) await db("/shopdesk_push?endpoint=eq." + encodeURIComponent(s.endpoint), { method: "DELETE" }); // the phone turned it off
      if (!r.ok) console.error("push", r.status, (await r.text()).slice(0, 200));
      return r.ok;
    } catch (e) { console.error("push", String(e)); return false; }
  };
  const all = async (l: Sub[], f: (s: Sub) => unknown, k: Keys) => { let n = 0; for (let i = 0; i < l.length; i += 25) n += (await Promise.all(l.slice(i, i + 25).map((s) => push(s, f(s), k)))).filter(Boolean).length; return n; };
  // deno-lint-ignore no-explicit-any
  let q: any = {};
  try { q = await req.json(); } catch { return out(400, { error: "body" }); }
  try {
    if (q.action === "daily") {
      const want = (await db("/shopdesk_config?select=value&key=eq.cron"))[0]?.value;
      if (!want || req.headers.get("x-cron-key") !== want) return out(401, { error: "key" });
      const subs: Sub[] = await db("/shopdesk_push?select=*&limit=5000"), k = await keys(); let sent = 0;
      for (const id of [...new Set(subs.map((s) => s.user_id))]) {
        const d = (await db(`/shopdesk_data?select=data&user_id=eq.${id}`))[0]?.data; if (!d) continue;
        for (const s of subs.filter((x) => x.user_id === id)) {
          const m = summary(d, s.lang), dg = m?.digest || ""; if (dg === s.digest) continue;
          if (m && await push(s, { title: m.title, body: m.body, url: "/#dash", tag: "daily" }, k)) sent++; else if (m) continue;
          await db("/shopdesk_push?endpoint=eq." + encodeURIComponent(s.endpoint), { method: "PATCH", body: { digest: dg } });
        }
      }
      return out(200, { sent });
    }
    const who = await fetch(url + "/auth/v1/user", { headers: { "Authorization": req.headers.get("authorization") || "", "apikey": req.headers.get("apikey") || "" } });
    const user = who.ok ? await who.json() : null;
    if (!user?.id) return out(401, { error: "login" });
    if (q.action === "key") return out(200, { key: (await keys()).pub });
    if (q.action === "subscribe") {
      const s = q.sub || {}, p = s.keys?.p256dh, a = s.keys?.auth;
      if (typeof s.endpoint !== "string" || s.endpoint.length > 1000 || !HOSTS.test(s.endpoint) || !/^[\w-]{80,100}=*$/.test(p || "") || !/^[\w-]{20,30}=*$/.test(a || "")) return out(400, { error: "sub" });
      const mine = await db(`/shopdesk_push?select=endpoint&user_id=eq.${user.id}&order=created_at.asc`);
      for (const o of mine.filter((x: Sub) => x.endpoint !== s.endpoint).slice(0, Math.max(0, mine.length - 9))) await db("/shopdesk_push?endpoint=eq." + encodeURIComponent(o.endpoint), { method: "DELETE" });
      await db("/shopdesk_push?on_conflict=endpoint", { method: "POST", prefer: "resolution=merge-duplicates", body: { endpoint: s.endpoint, user_id: user.id, p256dh: p, auth: a, lang: q.lang === "te" ? "te" : "en" } });
      return out(200, { ok: true });
    }
    if (q.action === "unsubscribe") { await db(`/shopdesk_push?user_id=eq.${user.id}&endpoint=eq.${encodeURIComponent(String(q.endpoint || ""))}`, { method: "DELETE" }); return out(200, { ok: true }); }
    if (q.action === "test") {
      const subs: Sub[] = await db(`/shopdesk_push?select=*&user_id=eq.${user.id}`), k = await keys();
      return out(200, { sent: await all(subs, (s) => s.lang === "te" ? { title: "నోటిఫికేషన్లు ఆన్ అయ్యాయి", body: "స్టాక్, ఎక్స్‌పైరీ, ముఖ్యమైన వార్తలు ఇక్కడ వస్తాయి.", url: "/#billing", tag: "test" } : { title: "Notifications are on", body: "Stock, expiry and important news will come here.", url: "/#billing", tag: "test" }, k) });
    }
    if (q.action === "send" || q.action === "count") {
      if (!(await db(`/shopdesk_admins?select=user_id&user_id=eq.${user.id}`)).length) return out(403, { error: "admin" });
      const audience = async (a: string): Promise<Sub[]> => {
        const subs: Sub[] = await db("/shopdesk_push?select=*&limit=5000"); if (a === "visitors") return []; if (a !== "free" && a !== "pro") return subs;
        const pro = new Set((await db(`/shopdesk_plans?select=user_id&pro_until=gt.${new Date().toISOString()}`)).map((x: Sub) => x.user_id));
        return subs.filter((s) => pro.has(s.user_id) === (a === "pro"));
      };
      if (q.action === "count") return out(200, { count: (await audience(String(q.audience || "all"))).length });
      const n = (await db(`/shopdesk_notices?select=*&id=eq.${Number(q.id) || 0}`))[0];
      if (!n) return out(404, { error: "notice" });
      // claimed first, so a second press or a retry never sends the same message twice
      const mine = await db(`/shopdesk_notices?id=eq.${n.id}&pushed_at=is.null`, { method: "PATCH", body: { pushed_at: new Date().toISOString() }, prefer: "return=representation" });
      if (!mine?.length) return out(409, { error: "already", sent: n.pushed_to });
      const subs = await audience(n.audience), k = await keys();
      const sent = await all(subs, (s) => ({ title: s.lang === "te" && n.title_te || n.title, body: s.lang === "te" && n.body_te || n.body, url: n.link.startsWith("#") ? "/" + n.link : n.link || "/", tag: "n" + n.id }), k);
      await db(`/shopdesk_notices?id=eq.${n.id}`, { method: "PATCH", body: { pushed_to: sent } });
      return out(200, { sent });
    }
    return out(400, { error: "action" });
  } catch (e) { console.error("notify", String(e)); return out(502, { error: "notify" }); }
});
