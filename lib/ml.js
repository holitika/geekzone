import { db, getSetting, setSetting, getConfig } from "./db";
import { matchProductForSale, costPerGram, pickSpool, sameMaterial } from "./match";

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

// Costo de envío real que Mercado Libre le cobra al vendedor por el envío de la orden.
async function shipmentCost(q, order, ctx) {
  const sid = order.shipping?.id ? String(order.shipping.id) : "";
  if (!sid) return { sid: "", cost: null };
  // si ya lo tenemos confirmado, no lo volvemos a pedir
  const known = await q`SELECT shipping_cost FROM sales WHERE order_id = ${String(order.id)} AND shipping_estimated = false`;
  if (known.length) return { sid, cost: known.reduce((a, r) => a + Number(r.shipping_cost), 0) };
  // si el envío es compartido con otra orden del mismo carrito, ya se cobró allá
  const shared = await q`SELECT 1 FROM sales WHERE shipment_id = ${sid} AND order_id <> ${String(order.id)} AND shipping_estimated = false LIMIT 1`;
  if (shared.length) return { sid, cost: 0 };
  try {
    const c = await get(`/shipments/${sid}/costs`, ctx.tk);
    const sellerId = Number(order.seller?.id || ctx.userId);
    const senders = c.senders || [];
    const me = senders.find((x) => Number(x.user_id) === sellerId) || senders[0];
    return { sid, cost: me ? Math.max(0, Number(me.cost || 0)) : 0 };
  } catch {
    return { sid, cost: null };
  }
}

async function upsertOrder(q, order, ctx) {
  const { products, spools, cfg } = ctx;
  const items = order.order_items || [];
  const ship = await shipmentCost(q, order, ctx);
  const gross = items.reduce((a, oi) => a + Number(oi.unit_price || 0) * Number(oi.quantity || 1), 0) || 1;
  let assigned = 0, n = 0;
  for (const [i, oi] of items.entries()) {
    const itemId = oi.item?.id || "";
    const id = `${order.id}-${itemId}-${oi.item?.variation_id || 0}`;
    const title = oi.item?.title || "";
    const variation = variationText(oi.item);
    const qty = Number(oi.quantity || 1);
    let existing = await q`SELECT product_id, stock_g, stock_spool FROM sales WHERE id = ${id}`;
    const isNewLive = !existing.length;
    let fromHist = false;
    if (!existing.length) {
      // si esta venta ya estaba en el historial importado del Excel, la reemplaza con los datos reales de ML
      let hist = await q`SELECT id, product_id FROM sales WHERE source = 'historico'
        AND (order_id = ${String(order.id)} OR order_id = ${String(order.pack_id || "-")}) AND item_id = ${itemId} LIMIT 1`;
      if (!hist.length) hist = await q`SELECT id, product_id FROM sales WHERE source = 'historico' AND qty = ${qty}
        AND unit_price = ${Number(oi.unit_price || 0)}
        AND (sold_at AT TIME ZONE 'America/Santiago')::date = (${order.date_created}::timestamptz AT TIME ZONE 'America/Santiago')::date
        LIMIT 1`;
      if (hist.length) {
        await q`DELETE FROM sales WHERE id = ${hist[0].id}`;
        existing = hist[0].product_id ? [{ product_id: hist[0].product_id }] : [];
        fromHist = true;
      }
    }
    const product = existing[0]?.product_id
      ? products.find((p) => p.id === existing[0].product_id)
      : matchProductForSale(products, itemId, title);
    const cpg = costPerGram(spools, { material: product?.material, colorName: variation }, cfg.fallback_cost_per_g);
    const filamentCost = product ? Math.round(Number(product.grams) * qty * cpg) : 0;
    const status = order.status === "cancelled" ? "cancelada" : "pagada";
    // envío: el real de Mercado Libre repartido entre los productos de la orden; si no viene, se estima
    let shipping, estimated;
    if (ship.cost === null) {
      shipping = cfg.shipping_per_unit * qty; estimated = true;
    } else {
      const share = i === items.length - 1
        ? ship.cost - assigned
        : Math.round(ship.cost * (Number(oi.unit_price || 0) * qty) / gross);
      assigned += share; shipping = share; estimated = false;
    }
    await q`INSERT INTO sales (id, order_id, sold_at, item_id, title, variation, qty, unit_price, sale_fee, shipping_cost, shipping_estimated, shipment_id, packaging_cost, product_id, filament_cost, status)
      VALUES (${id}, ${String(order.id)}, ${order.date_created}, ${itemId}, ${title}, ${variation}, ${qty},
              ${Number(oi.unit_price || 0)}, ${Number(oi.sale_fee || 0) * qty}, ${shipping}, ${estimated}, ${ship.sid}, ${cfg.packaging_per_unit * qty},
              ${product?.id ?? null}, ${filamentCost}, ${status})
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, sale_fee = EXCLUDED.sale_fee,
        shipment_id = EXCLUDED.shipment_id,
        shipping_cost = CASE WHEN sales.shipping_estimated OR NOT EXCLUDED.shipping_estimated THEN EXCLUDED.shipping_cost ELSE sales.shipping_cost END,
        shipping_estimated = sales.shipping_estimated AND EXCLUDED.shipping_estimated,
        product_id = COALESCE(sales.product_id, EXCLUDED.product_id),
        filament_cost = CASE WHEN sales.product_id IS NULL THEN EXCLUDED.filament_cost ELSE sales.filament_cost END`;
    // Descuento de filamento del stock por lo vendido (solo ventas nuevas en vivo; el historial ya estaba descontado a mano).
    if (isNewLive && !fromHist && product && Number(product.grams) > 0 && status === "pagada") {
      const grams = Number(product.grams) * qty;
      const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const mat = spools.filter((sp) => !sp.archived && sameMaterial(sp.material, product.material));
      const byName = mat.find((sp) => sp.color_name && norm(variation).includes(norm(sp.color_name)) && sp.in_use) ||
                     mat.find((sp) => sp.color_name && norm(variation).includes(norm(sp.color_name)));
      const spool = byName || pickSpool(spools, { type: product.material, color: "" });
      if (spool) {
        await q`UPDATE spools SET remaining_g = remaining_g - ${grams} WHERE id = ${spool.id}`;
        spool.remaining_g = Number(spool.remaining_g) - grams;
        await q`UPDATE sales SET stock_g = ${grams}, stock_spool = ${spool.id} WHERE id = ${id}`;
      }
    }
    // Venta cancelada después de descontar: devuelve los gramos al rollo.
    if (!isNewLive && status === "cancelada" && Number(existing[0]?.stock_g) > 0 && existing[0].stock_spool) {
      await q`UPDATE spools SET remaining_g = remaining_g + ${Number(existing[0].stock_g)} WHERE id = ${existing[0].stock_spool}`;
      await q`UPDATE sales SET stock_g = 0, stock_spool = NULL WHERE id = ${id}`;
    }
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
  const ctx = { ...(await context(q)), tk: t.access_token, userId: t.user_id };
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
  await upsertOrder(q, order, { ...(await context(q)), tk: t.access_token, userId: t.user_id });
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
