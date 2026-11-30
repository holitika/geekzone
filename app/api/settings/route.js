import { NextResponse } from "next/server";
import { setSetting, delSetting } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const POST = guarded(async (req) => {
  const body = await req.json();
  for (const k of ["shipping_per_unit", "fallback_cost_per_g", "low_stock_g", "packaging_per_unit"]) {
    if (body[k] !== undefined && body[k] !== "") await setSetting(k, Number(body[k]));
  }
  if (body.ml_app) {
    await setSetting("ml_app", { client_id: String(body.ml_app.client_id).trim(), client_secret: String(body.ml_app.client_secret).trim() });
  }
  if (body.disconnect === "ml") { await delSetting("ml_tokens"); }
  if (body.disconnect === "bambu") { await delSetting("bambu"); }
  return NextResponse.json({ ok: true });
});
