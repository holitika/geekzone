import { NextResponse } from "next/server";
import crypto from "crypto";
import { db } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const POST = guarded(async (req) => {
  const q = await db();
  const { action, expense: e = {}, id } = await req.json();
  if (action === "save") {
    const v = {
      id: e.id || "m-" + crypto.randomUUID(),
      spent_at: e.spent_at || new Date().toISOString().slice(0, 10),
      description: e.description || "", category: e.category || "Otros",
      amount: Number(e.amount) || 0, provider: e.provider || "",
    };
    await q`INSERT INTO expenses (id, spent_at, description, category, amount, provider)
      VALUES (${v.id}, ${v.spent_at}, ${v.description}, ${v.category}, ${v.amount}, ${v.provider})
      ON CONFLICT (id) DO UPDATE SET spent_at = EXCLUDED.spent_at, description = EXCLUDED.description,
        category = EXCLUDED.category, amount = EXCLUDED.amount, provider = EXCLUDED.provider`;
  } else if (action === "delete") {
    await q`DELETE FROM expenses WHERE id = ${id}`;
  }
  return NextResponse.json({ ok: true });
});
