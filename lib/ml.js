import { db, getSetting, setSetting, getConfig } from "./db";
import { matchProductForSale, costPerGram } from "./match";

const API = "https://api.mercadolibre.com";

export async function mlApp() {
  return (await getSetting("ml_app")) || {};
}

export function authUrl(clientId, redirectUri) {
  const u = new URL("https://auth.mercadolibre.cl/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  return u.toString();
}

async function tokenRequest(params) {
  const r = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params).toString(),
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok || !data.access_token) throw new Error(data.message || data.error || "Mercado Libre no entregó token");
  await setSetting("ml_tokens", {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    user_id: data.user_id,
    expiresAt: Date.now() + Number(data.expires_in || 21600) * 1000,
  });
  return data;
}

export async function exchangeCode(code, redirectUri) {
  const app = await mlApp();
  return tokenRequest({
    grant_type: "authorization_code",
    client_id: app.client_id,
    client_secret: app.client_secret,
    code,
    redirect_uri: redirectUri,
  });
}

async function accessToken() {
  const t = await getSetting("ml_tokens");
  if (!t?.access_token) return null;
  if (t.expiresAt - Date.now() > 5 * 60000) return t;
  const app = await mlApp();
  const d = await tokenRequest({
    grant_type: "refresh_token",
    client_id: app.client_id,
    client_secret: app.client_secret,
    refresh_token: t.refresh_token,
  });
  return { access_token: d.access_token, user_id: d.user_id };
}

async function get(path, tk) {
  const r = await fetch(API + path, { headers: { Authorization: `Bearer ${tk}` }, cache: "no-store" });
  if (!r.ok) throw new Error(`Mercado Libre ${path.split("?")[0]}: ${r.status}`);
  return r.json();
}

function variationText(item) {
  return (item?.variation_attributes || []).map((v) => v.value_name).filter(Boolean).join(" / ");
}

async function upsertOrder(q, order, ctx) {
  const { products, spools, cfg } = ctx;
  let n = 0;
  for (const oi of order.order_items || []) {
    const itemId = oi.item?.id || "";
    const id = `${order.id}-${itemId}-${oi.item?.variation_id || 0}`;
    const title = oi.item?.title || "";
    const variation = variationText(oi.item);
    const qty = Number(oi.quantity || 1);
    const existing = await q`SELECT product_id FROM sales WHERE id = ${id}`;
    const product = existing[0]?.product_id
      ? products.find((p) => p.id === existing[0].product_id)
      : matchProductForSale(products, itemId, title);
    const cpg = costPerGram(spools, { material: product?.material, colorName: variation }, cfg.fallback_cost_per_g);
    const filamentCost = product ? Math.round(Number(product.grams) * qty * cpg) : 0;
    const status = order.status === "cancelled" ? "cancelada" : "pagada";
    await q`INSERT INTO sales (id, order_id, sold_at, item_id, title, variation, qty, unit_price, sale_fee, shipping_cost, packaging_cost, product_id, filament_cost, status)
      VALUES (${id}, ${String(order.id)}, ${order.date_created}, ${itemId}, ${title}, ${variation}, ${qty},
              ${Number(oi.unit_price || 0)}, ${Number(oi.sale_fee || 0) * qty}, ${cfg.shipping_per_unit * qty}, ${cfg.packaging_per_unit * qty},
              ${product?.id ?? null}, ${filamentCost}, ${status})
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, sale_fee = EXCLUDED.sale_fee,
        product_id = COALESCE(sales.product_id, EXCLUDED.product_id),
        filament_cost = CASE WHEN sales.product_id IS NULL THEN EXCLUDED.filament_cost ELSE sales.filament_cost END`;
    n++;
  }
  return n;
}

async function context(q) {
  return {
    products: await q`SELECT * FROM products`,
    spools: await q`SELECT * FROM spools`,
    cfg: await getConfig(),
  };
}

export async function syncML() {
  const t = await accessToken();
  if (!t) return { skipped: "sin_conexion" };
  const q = await db();
  const ctx = await context(q);
  const data = await get(`/orders/search?seller=${t.user_id}&sort=date_desc&limit=50`, t.access_token);
  let n = 0;
  for (const order of data.results || []) n += await upsertOrder(q, order, ctx);
  return { lineas: n };
}

export async function syncOneOrder(resource) {
  const t = await accessToken();
  if (!t) return;
  const q = await db();
  const order = await get(resource, t.access_token);
  await upsertOrder(q, order, await context(q));
}

// Recalcula el costo de filamento de una venta (al asignarle producto).
export async function recalcSale(q, saleId) {
  const [s] = await q`SELECT * FROM sales WHERE id = ${saleId}`;
  if (!s) return;
  const ctx = await context(q);
  const product = ctx.products.find((p) => p.id === s.product_id);
  const cpg = costPerGram(ctx.spools, { material: product?.material, colorName: s.variation }, ctx.cfg.fallback_cost_per_g);
  const cost = product ? Math.round(Number(product.grams) * s.qty * cpg) : 0;
  await q`UPDATE sales SET filament_cost = ${cost} WHERE id = ${saleId}`;
}
