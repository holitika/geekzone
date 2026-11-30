import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSetting, setSetting, hasDb } from "./db";

const COOKIE = "gz_session";

function hash(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString("hex");
}

async function secret() {
  let s = await getSetting("session_secret");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    await setSetting("session_secret", s);
  }
  return s;
}

function sign(value, s) {
  return crypto.createHmac("sha256", s).update(value).digest("hex");
}

export async function pinStatus() {
  const p = await getSetting("pin");
  return { hasPin: Boolean(p) };
}

export async function setPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  await setSetting("pin", { salt, hash: hash(pin, salt) });
}

export async function checkPin(pin) {
  const p = await getSetting("pin");
  if (!p) return false;
  const h = hash(pin, p.salt);
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(p.hash));
}

export async function issueSession(res) {
  const s = await secret();
  const exp = String(Date.now() + 1000 * 60 * 60 * 24 * 180);
  res.cookies.set(COOKIE, `${exp}.${sign(exp, s)}`, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}

export async function isAuthed() {
  const p = await getSetting("pin");
  if (!p) return true; // todavía sin PIN: la app pide crearlo
  const c = (await cookies()).get(COOKIE)?.value;
  if (!c) return false;
  const [exp, sig] = c.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const s = await secret();
  return sig === sign(exp, s);
}

// Envuelve un handler: revisa DB y sesión, y captura errores.
export function guarded(handler) {
  return async (req, ctx) => {
    try {
      if (!hasDb()) return NextResponse.json({ error: "NO_DB" }, { status: 503 });
      if (!(await isAuthed())) return NextResponse.json({ error: "AUTH" }, { status: 401 });
      return await handler(req, ctx);
    } catch (e) {
      console.error(e);
      return NextResponse.json({ error: e.message || "Error" }, { status: 500 });
    }
  };
}
