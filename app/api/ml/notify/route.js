import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { syncOneOrder } from "@/lib/ml";

export const dynamic = "force-dynamic";

// Mercado Libre avisa aquí cada venta nueva (tópico orders_v2).
// No confiamos en el contenido: solo usamos la ruta y pedimos la orden con nuestro token.
export async function POST(req) {
  try {
    const body = await req.json();
    if (hasDb() && body?.topic?.startsWith("orders") && /^\/orders\/\d+$/.test(body.resource || "")) {
      await syncOneOrder(body.resource);
    }
  } catch (e) {
    console.error("notify", e);
  }
  return NextResponse.json({ ok: true });
}
