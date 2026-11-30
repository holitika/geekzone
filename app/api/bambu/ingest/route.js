import { NextResponse } from "next/server";
import crypto from "crypto";
import { getSetting, setSetting, hasDb } from "@/lib/db";
import { processTasks } from "@/lib/bambu";

export const maxDuration = 60;

// Recibe el historial de impresiones desde el agente instalado en el computador del dueño.
export async function POST(req) {
  if (!hasDb()) return NextResponse.json({ error: "NO_DB" }, { status: 503 });
  const key = await getSetting("agent_key");
  const got = req.headers.get("x-agent-key") || "";
  const ok = key && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
  if (!ok) return NextResponse.json({ error: "AUTH" }, { status: 401 });
  const { tasks } = await req.json();
  if (!Array.isArray(tasks)) return NextResponse.json({ error: "tasks inválido" }, { status: 400 });
  const r = await processTasks(tasks.slice(0, 200));
  await setSetting("bambu_agent", { at: new Date().toISOString(), ...r });
  return NextResponse.json({ ok: true, ...r });
}
