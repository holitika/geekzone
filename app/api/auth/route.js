import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { pinStatus, setPin, checkPin, issueSession, isAuthed } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasDb()) return NextResponse.json({ db: false });
  try {
    const { hasPin } = await pinStatus();
    return NextResponse.json({ db: true, hasPin, authed: await isAuthed() });
  } catch (e) {
    return NextResponse.json({ db: false, error: e.message });
  }
}

export async function POST(req) {
  const { action, pin } = await req.json();
  if (!/^\d{4,8}$/.test(String(pin || ""))) return NextResponse.json({ error: "El PIN debe tener entre 4 y 8 números" }, { status: 400 });
  const { hasPin } = await pinStatus();
  if (action === "set") {
    if (hasPin && !(await isAuthed())) return NextResponse.json({ error: "AUTH" }, { status: 401 });
    await setPin(pin);
    return issueSession(NextResponse.json({ ok: true }));
  }
  if (!(await checkPin(pin))) return NextResponse.json({ error: "PIN incorrecto" }, { status: 401 });
  return issueSession(NextResponse.json({ ok: true }));
}
