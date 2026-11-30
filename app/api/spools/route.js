import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const POST = guarded(async (req) => {
  const q = await db();
  const { action, spool: s = {}, id } = await req.json();
  if (action === "save") {
    const v = {
      brand: s.brand || "", material: s.material || "PLA", color_name: s.color_name || "",
      color_hex: s.color_hex || "#000000", initial_g: Number(s.initial_g) || 1000,
      remaining_g: s.remaining_g === "" || s.remaining_g == null ? Number(s.initial_g) || 1000 : Number(s.remaining_g),
      price: Number(s.price) || 0, in_use: Boolean(s.in_use), archived: Boolean(s.archived), notes: s.notes || "",
    };
    if (s.id) {
      await q`UPDATE spools SET brand=${v.brand}, material=${v.material}, color_name=${v.color_name}, color_hex=${v.color_hex},
        initial_g=${v.initial_g}, remaining_g=${v.remaining_g}, price=${v.price}, in_use=${v.in_use}, archived=${v.archived}, notes=${v.notes}
        WHERE id=${s.id}`;
    } else {
      await q`INSERT INTO spools (brand, material, color_name, color_hex, initial_g, remaining_g, price, in_use, archived, notes)
        VALUES (${v.brand}, ${v.material}, ${v.color_name}, ${v.color_hex}, ${v.initial_g}, ${v.remaining_g}, ${v.price}, ${v.in_use}, ${v.archived}, ${v.notes})`;
    }
  } else if (action === "toggleUse") {
    await q`UPDATE spools SET in_use = NOT in_use WHERE id = ${id}`;
  } else if (action === "delete") {
    await q`DELETE FROM spools WHERE id = ${id}`;
  }
  return NextResponse.json({ ok: true });
});
