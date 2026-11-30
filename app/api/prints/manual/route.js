import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";

// Registro rápido de una impresión personal: descuenta los gramos del rollo elegido.
export const POST = guarded(async (req) => {
  const q = await db();
  const { title, grams, spool_id, kind } = await req.json();
  const g = Math.max(0, Number(grams) || 0);
  if (!g || !spool_id) return NextResponse.json({ error: "Faltan gramos o rollo" }, { status: 400 });
  const [sp] = await q`SELECT * FROM spools WHERE id = ${Number(spool_id)}`;
  if (!sp) return NextResponse.json({ error: "Rollo no existe" }, { status: 404 });
  const id = `manual-${Date.now()}`;
  const alloc = [{ spool_id: sp.id, grams: g }];
  await q`INSERT INTO prints (id, title, device, status, started_at, ended_at, minutes, weight_g, filaments, kind, allocations, applied, needs_review)
    VALUES (${id}, ${title || "Impresión personal"}, 'manual', 'ok', now(), now(), 0, ${g},
            ${JSON.stringify([{ type: sp.material, color: sp.color_hex, weight: g }])}::jsonb, ${kind === "venta" ? "venta" : "personal"},
            ${JSON.stringify(alloc)}::jsonb, true, false)`;
  await q`UPDATE spools SET remaining_g = remaining_g - ${g} WHERE id = ${sp.id}`;
  return NextResponse.json({ ok: true });
});
