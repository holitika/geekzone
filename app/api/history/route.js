import { NextResponse } from "next/server";
import crypto from "crypto";
import { db, getConfig } from "@/lib/db";
import { guarded } from "@/lib/auth";
import { matchProductForSale, costPerGram } from "@/lib/match";

const h = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);
const n = (v) => Math.round(Number(v) || 0);

// Importa historial: ventas (reporte de ventas de Mercado Libre), gastos y facturación mensual de ML.
// Se puede repetir sin duplicar.
export const POST = guarded(async (req) => {
  const q = await db();
  const { sales = [], expenses = [], billing = [] } = await req.json();
  const products = await q`SELECT * FROM products`;
  const spools = await q`SELECT * FROM spools`;
  const cfg = await getConfig();
  let ventas = 0, gastos = 0, meses = 0;

  for (const r of sales) {
    if (!r.order || !r.qty) continue;
    const id = `hist-${r.order}-${r.item_id || h(r.title || "")}`;
    // si la venta ya entró por la conexión con Mercado Libre, no se repite
    const live = await q`SELECT 1 FROM sales WHERE source = 'ml' AND order_id = ${String(r.order)} LIMIT 1`;
    if (live.length) continue;
    const product = matchProductForSale(products, r.item_id || "", r.title || "");
    const cpg = costPerGram(spools, { material: product?.material, colorName: r.variation }, cfg.fallback_cost_per_g);
    const filament = product ? Math.round(Number(product.grams) * r.qty * cpg) : 0;
    const qty = Number(r.qty);
    await q`INSERT INTO sales (id, order_id, sold_at, item_id, title, variation, qty, unit_price, sale_fee, shipping_cost, shipping_income,
                               shipping_estimated, packaging_cost, product_id, filament_cost, status, source)
      VALUES (${id}, ${String(r.order)}, ${r.date}, ${r.item_id || ""}, ${r.title || ""}, ${r.variation || ""}, ${qty},
              ${Number(r.gross) / qty}, ${n(r.fee)}, ${n(r.ship_cost)}, ${n(r.ship_income)}, false, ${cfg.packaging_per_unit * qty},
              ${product?.id ?? null}, ${filament}, ${r.status || "pagada"}, 'historico')
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, sale_fee = EXCLUDED.sale_fee, shipping_cost = EXCLUDED.shipping_cost,
        shipping_income = EXCLUDED.shipping_income, unit_price = EXCLUDED.unit_price,
        product_id = COALESCE(sales.product_id, EXCLUDED.product_id),
        filament_cost = CASE WHEN sales.product_id IS NULL THEN EXCLUDED.filament_cost ELSE sales.filament_cost END`;
    ventas++;
  }

  for (const e of expenses) {
    if (!e.date || !Number(e.amount)) continue;
    const id = "hist-g-" + h(`${e.date}|${e.description}|${e.amount}|${e.n || 0}`);
    await q`INSERT INTO expenses (id, spent_at, description, category, amount, provider, source)
      VALUES (${id}, ${e.date}, ${e.description || ""}, ${e.category || "Otros"}, ${n(e.amount)}, ${e.provider || ""}, 'historico')
      ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, category = EXCLUDED.category, description = EXCLUDED.description`;
    gastos++;
  }

  for (const b of billing) {
    if (!/^\d{4}-\d{2}$/.test(b.month || "")) continue;
    await q`INSERT INTO ml_billing (month, publicidad, envios, venta, mi_pagina, suscripciones, otros, anulaciones, notas_credito, total, status)
      VALUES (${b.month}, ${n(b.publicidad)}, ${n(b.envios)}, ${n(b.venta)}, ${n(b.mi_pagina)}, ${n(b.suscripciones)}, ${n(b.otros)},
              ${n(b.anulaciones)}, ${n(b.notas_credito)}, ${n(b.total)}, ${b.status || "pagada"})
      ON CONFLICT (month) DO UPDATE SET publicidad = EXCLUDED.publicidad, envios = EXCLUDED.envios, venta = EXCLUDED.venta,
        mi_pagina = EXCLUDED.mi_pagina, suscripciones = EXCLUDED.suscripciones, otros = EXCLUDED.otros,
        anulaciones = EXCLUDED.anulaciones, notas_credito = EXCLUDED.notas_credito, total = EXCLUDED.total, status = EXCLUDED.status`;
    meses++;
  }
  return NextResponse.json({ ok: true, ventas, gastos, meses });
});
