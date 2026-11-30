import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";
import { applyPrint, revertPrint } from "@/lib/bambu";

export const POST = guarded(async (req) => {
  const q = await db();
  const { action, id, kind, product_id, grams, spool_id } = await req.json();
  const [p] = await q`SELECT * FROM prints WHERE id = ${id}`;
  if (!p) return NextResponse.json({ error: "No existe" }, { status: 404 });

  if (action === "kind") {
    await q`UPDATE prints SET kind = ${kind}, kind_manual = true, product_id = ${kind === "personal" ? null : p.product_id} WHERE id = ${id}`;
  } else if (action === "product") {
    await q`UPDATE prints SET product_id = ${product_id || null}, kind = ${product_id ? "venta" : p.kind}, kind_manual = true WHERE id = ${id}`;
  } else if (action === "grams") {
    // corrige los gramos (por ejemplo, una impresión fallida) y vuelve a descontar
    if (p.applied) await revertPrint(q, p);
    const g = Math.max(0, Number(grams) || 0);
    const scale = Number(p.weight_g) > 0 ? g / Number(p.weight_g) : 1;
    const filaments = (p.filaments || []).map((f) => ({ ...f, weight: Number(f.weight || 0) * scale }));
    await q`UPDATE prints SET weight_g = ${g}, filaments = ${JSON.stringify(filaments)}::jsonb, needs_review = false, estimated = false WHERE id = ${id}`;
    if (g > 0) {
      const spools = await q`SELECT * FROM spools WHERE archived = false`;
      await applyPrint(q, { ...p, weight_g: g, filaments }, spools, spool_id ? Number(spool_id) : null);
    }
  } else if (action === "spool") {
    if (p.applied) await revertPrint(q, p);
    const spools = await q`SELECT * FROM spools`;
    await applyPrint(q, p, spools, Number(spool_id));
  }
  return NextResponse.json({ ok: true });
});
