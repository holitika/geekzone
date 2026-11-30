import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  if (!hasDb()) return NextResponse.json({ error: "NO_DB" }, { status: 503 });
  return NextResponse.json(await runSync());
}
