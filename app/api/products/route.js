import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const POST = guarded(async (req) => {
  const q = await db();
  const { action, product: p = {}, id, rows } = await req.json();
  if (action === "save") {
    const v = [p.name || "Sin nombre", Number(p.grams) || 0, Number(p.minutes) || 0, p.material || "", p.aliases || "", p.ml_item_ids || ""];
    if (p.id) {
      await q`UPDATE products SET name=${v[0]}, grams=${v[1]}, minutes=${v[2]}, material=${v[3]}, aliases=${v[4]}, ml_item_ids=${v[5]} WHERE id=${p.id}`;
    } else {
      await q`INSERT INTO products (name, grams, minutes, material, aliases, ml_item_ids) VALUES (${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${v[4]}, ${v[5]})`;
    }
  } else if (action === "delete") {
    await q`DELETE FROM products WHERE id = ${id}`;
  } else if (action === "import") {
    let created = 0, updated = 0;
    const existing = await q`SELECT id, name FROM products`;
    const byName = new Map(existing.map((e) => [e.name.trim().toLowerCase(), e.id]));
    for (const r of rows || []) {
      const name = String(r.name || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const grams = Number(r.grams) || 0, minutes = Number(r.minutes) || 0;
      if (byName.has(key)) {
        await q`UPDATE products SET grams=${grams}, minutes=${minutes},
          material = CASE WHEN ${r.material || ""} = '' THEN material ELSE ${r.material || ""} END,
          ml_item_ids = CASE WHEN ${r.ml_item_ids || ""} = '' THEN ml_item_ids ELSE ${r.ml_item_ids || ""} END
          WHERE id=${byName.get(key)}`;
        updated++;
      } else {
        const [row] = await q`INSERT INTO products (name, grams, minutes, material, ml_item_ids)
          VALUES (${name}, ${grams}, ${minutes}, ${r.material || ""}, ${r.ml_item_ids || ""}) RETURNING id`;
        byName.set(key, row.id);
        created++;
      }
    }
    return NextResponse.json({ ok: true, created, updated });
  }
  return NextResponse.json({ ok: true });
});
