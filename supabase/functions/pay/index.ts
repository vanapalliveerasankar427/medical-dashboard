// ShopDesk Pro payments with Razorpay. Prices live here, never in the browser.
// create: makes an order. sync: asks Razorpay which of this user's orders are really paid, then adds the time.
// Secrets: RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (Supabase > Edge Functions > Secrets).
const PRICE: Record<string, number> = { month: 29900, year: 299900 }; // paise
const cors = { "Access-Control-Allow-Origin": "https://medibillindia.com", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return out(405, { error: "method" });
  const id = Deno.env.get("RAZORPAY_KEY_ID"), secret = Deno.env.get("RAZORPAY_KEY_SECRET"), url = Deno.env.get("SUPABASE_URL")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!id || !secret) return out(503, { error: "off" });
  const live = id.startsWith("rzp_live_");
  const rzp = async (path: string, body?: unknown) => {
    const r = await fetch("https://api.razorpay.com/v1" + path, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(20_000), headers: { "Authorization": "Basic " + btoa(id + ":" + secret), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error("razorpay " + r.status + " " + (await r.text()).slice(0, 200));
    return await r.json();
  };
  const db = async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const r = await fetch(url + "/rest/v1" + path, { method: init.method || "GET", headers: { "apikey": service, "Authorization": "Bearer " + service, "Content-Type": "application/json" }, body: init.body ? JSON.stringify(init.body) : undefined });
    if (!r.ok) throw new Error("db " + r.status + " " + (await r.text()).slice(0, 200));
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const who = await fetch(url + "/auth/v1/user", { headers: { "Authorization": req.headers.get("authorization") || "", "apikey": req.headers.get("apikey") || "" } });
  if (!who.ok) return out(401, { error: "login" });
  const user = await who.json();
  if (!user?.id) return out(401, { error: "login" });
  let q: { action?: string; cycle?: string } = {};
  try { q = await req.json(); } catch { return out(400, { error: "body" }); }
  try {
    if (q.action === "create") {
      const amount = Object.hasOwn(PRICE, q.cycle || "") ? PRICE[q.cycle!] : 0;
      if (!amount) return out(400, { error: "cycle" });
      const since = new Date(Date.now() - 3600_000).toISOString();
      const recent = await db(`/shopdesk_orders?select=order_id&user_id=eq.${user.id}&created_at=gte.${since}`);
      if (recent.length >= 15) return out(429, { error: "wait" });
      const order = await rzp("/orders", { amount, currency: "INR", receipt: "sd_" + Date.now(), notes: { app: "shopdesk", cycle: q.cycle } });
      await db("/shopdesk_orders", { method: "POST", body: { order_id: order.id, user_id: user.id, cycle: q.cycle, amount, live } });
      return out(200, { key: id, order: order.id, amount, live });
    }
    if (q.action === "sync") {
      const since = new Date(Date.now() - 14 * 86400_000).toISOString();
      const open = await db(`/shopdesk_orders?select=order_id,amount&user_id=eq.${user.id}&status=eq.created&live=is.${live}&created_at=gte.${since}&order=created_at.desc&limit=10`);
      let added = 0;
      for (const o of open) {
        try {
          const list = (await rzp(`/orders/${o.order_id}/payments`)).items || [];
          let p = list.find((x: { status: string }) => x.status === "captured") || list.find((x: { status: string }) => x.status === "authorized");
          if (p && p.status === "authorized") p = await rzp(`/payments/${p.id}/capture`, { amount: o.amount, currency: "INR" });
          if (!p || p.status !== "captured" || p.amount !== o.amount || p.currency !== "INR") continue;
          await db("/rpc/shopdesk_grant", { method: "POST", body: { p_order: o.order_id, p_payment: p.id } });
          added++;
        } catch (e) { console.error("sync", o.order_id, String(e)); }
      }
      const plan = await db(`/shopdesk_plans?select=pro_until&user_id=eq.${user.id}`);
      return out(200, { added, pro_until: plan[0]?.pro_until || null });
    }
    return out(400, { error: "action" });
  } catch (e) { console.error("pay", String(e)); return out(502, { error: "pay" }); }
});
