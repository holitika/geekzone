import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { isAuthed } from "@/lib/auth";
import { mlApp, authUrl } from "@/lib/ml";

export const dynamic = "force-dynamic";

export async function GET(req) {
  if (!hasDb() || !(await isAuthed())) return NextResponse.redirect(new URL("/", req.url));
  const app = await mlApp();
  if (!app.client_id) return NextResponse.redirect(new URL("/?tab=ajustes&ml=sin_app", req.url));
  const origin = new URL(req.url).origin;
  return NextResponse.redirect(authUrl(app.client_id, `${origin}/api/ml/callback`));
}
