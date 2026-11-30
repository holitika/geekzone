import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { exchangeCode } from "@/lib/ml";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req) {
  const url = new URL(req.url);
  if (!(await isAuthed())) return NextResponse.redirect(new URL("/", req.url));
  const code = url.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/?tab=ajustes&ml=error", req.url));
  try {
    await exchangeCode(code, `${url.origin}/api/ml/callback`);
    await runSync();
    return NextResponse.redirect(new URL("/?tab=ventas&ml=ok", req.url));
  } catch (e) {
    return NextResponse.redirect(new URL(`/?tab=ajustes&ml=error&msg=${encodeURIComponent(e.message)}`, req.url));
  }
}
