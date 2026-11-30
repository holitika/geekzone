import { NextResponse } from "next/server";
import { guarded } from "@/lib/auth";
import { runSync } from "@/lib/sync";

export const maxDuration = 60;

export const POST = guarded(async () => {
  const r = await runSync();
  return NextResponse.json(r);
});
