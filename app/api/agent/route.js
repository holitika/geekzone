import { NextResponse } from "next/server";
import crypto from "crypto";
import { guarded } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/db";

// Devuelve (y crea si falta) la clave que usa el agente del computador para enviar impresiones.
export const POST = guarded(async (req) => {
  const { rotate } = await req.json().catch(() => ({}));
  let key = await getSetting("agent_key");
  if (!key || rotate) { key = crypto.randomBytes(24).toString("hex"); await setSetting("agent_key", key); }
  return NextResponse.json({ key });
});
