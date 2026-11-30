import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";
import { recalcSale } from "@/lib/ml";

export const POST = guarded(async (req) => {
  const q = await db();
  const { action, id, product_id } = await req.json();
  if (action === "product") {
    const [s] = await q`SELECT * FROM sales WHERE id = ${id}`;
    await q`UPDATE sales SET product_id = ${product_id || null} WHERE id = ${id}`;
    if (product_id && s?.item_id) {
      // recuerda la publicación para las próximas ventas
      const [p] = await q`SELECT ml_item_ids FROM products WHERE id = ${product_id}`;
      const ids = new Set(String(p?.ml_item_ids || "").split(/[,;\s]+/).filter(Boolean));
      ids.add(s.item_id);
      await q`UPDATE products SET ml_item_ids = ${[...ids].join(", ")} WHERE id = ${product_id}`;
      await q`UPDATE sales SET product_id = ${product_id} WHERE item_id = ${s.item_id} AND product_id IS NULL`;
      const others = await q`SELECT id FROM sales WHERE item_id = ${s.item_id}`;
      for (const o of others) await recalcSale(q, o.id);
    } else {
      await recalcSale(q, id);
    }
  }
  return NextResponse.json({ ok: true });
});
