import { db, getSetting, setSetting } from "./db";
import { pickSpool, matchProduct } from "./match";

const API = "https://api.bambulab.com";
const HEADERS = {
  "Content-Type": "application/json",
  "User-Agent": "bambu_network_agent/01.09.05.01",
  "X-BBL-Client-Name": "OrcaSlicer",
  "X-BBL-Client-Type": "slicer",
  "X-BBL-Client-Version": "01.09.05.51",
  "X-BBL-Language": "es-ES",
};

async function post(path, body, token) {
  const r = await fetch(API + path, {
    method: "POST",
    headers: { ...HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 200) }; }
  return { ok: r.ok, status: r.status, data };
}

async function saveTokens(data, account) {
  await setSetting("bambu", {
    account,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + Number(data.expiresIn || 7776000) * 1000,
  });
}

// Paso 1: correo + contraseña. Puede pedir un código por correo.
export async function bambuLogin(account, password) {
  // Sin contraseña (por ejemplo, cuentas creadas con Apple o Google): entrar solo con código al correo
  if (!password) {
    const s = await post("/v1/user-service/user/sendemail/code", { email: account, type: "codeLogin" });
    if (!s.ok) return { status: "error", message: s.data.message || `No se pudo enviar el código (${s.status})` };
    return { status: "code" };
  }
  const r = await post("/v1/user-service/user/login", { account, password, apiError: "" });
  if (r.data.accessToken) {
    await saveTokens(r.data, account);
    return { status: "ok" };
  }
  if (r.data.loginType === "verifyCode") {
    await post("/v1/user-service/user/sendemail/code", { email: account, type: "codeLogin" });
    return { status: "code" };
  }
  if (r.data.loginType === "tfa") {
    return { status: "error", message: "Tu cuenta tiene verificación en dos pasos con app; desactívala o usa el código por correo." };
  }
  return { status: "error", message: r.data.message || r.data.error || `Bambu respondió ${r.status}` };
}

// Paso 2: código que llega al correo.
export async function bambuCode(account, code) {
  const r = await post("/v1/user-service/user/login", { account, code: String(code).trim() });
  if (r.data.accessToken) {
    await saveTokens(r.data, account);
    return { status: "ok" };
  }
  return { status: "error", message: r.data.message || "Código incorrecto o vencido" };
}

async function token() {
  const b = await getSetting("bambu");
  if (!b?.accessToken) return null;
  if (b.expiresAt && b.expiresAt - Date.now() < 7 * 86400000 && b.refreshToken) {
    const r = await post("/v1/user-service/user/refreshtoken", { refreshToken: b.refreshToken });
    if (r.data.accessToken) {
      await saveTokens(r.data, b.account);
      return r.data.accessToken;
    }
  }
  return b.accessToken;
}

async function fetchTasks(tk, limit = 50) {
  const r = await fetch(`${API}/v1/user-service/my/tasks?limit=${limit}`, {
    headers: { ...HEADERS, Authorization: `Bearer ${tk}` },
    cache: "no-store",
  });
  if (r.status === 401) throw new Error("BAMBU_AUTH");
  if (!r.ok) throw new Error(`Bambu tareas: ${r.status} ${(await r.text()).replace(/\s+/g, " ").slice(0, 160)}`);
  const data = await r.json();
  return data.hits || [];
}

// Estados de Bambu Cloud: 1/4 = en curso, 2 = terminada, 3 = fallida o cancelada
function mapStatus(s) {
  const n = Number(s);
  if (n === 2) return "ok";
  if (n === 3) return "fallida";
  return "en_curso";
}

function toHex(c) {
  const s = String(c || "").replace("#", "");
  return s.length >= 6 ? "#" + s.slice(0, 6) : "";
}

// Descuenta gramos de los rollos según los filamentos de la impresión.
export async function applyPrint(q, print, spools, forcedSpoolId = null) {
  const fil = print.filaments?.length
    ? print.filaments
    : [{ type: "", color: "", weight: Number(print.weight_g) }];
  const totalFil = fil.reduce((a, f) => a + Number(f.weight || 0), 0);
  const allocations = [];
  for (const f of fil) {
    // si los filamentos no traen peso, reparte el peso total
    const grams = totalFil > 0 ? Number(f.weight || 0) : Number(print.weight_g) / fil.length;
    if (!grams) continue;
    const spool = forcedSpoolId
      ? spools.find((s) => s.id === forcedSpoolId)
      : pickSpool(spools, f);
    if (!spool) continue;
    allocations.push({ spool_id: spool.id, grams: Math.round(grams * 10) / 10 });
    spool.remaining_g = Number(spool.remaining_g) - grams;
    await q`UPDATE spools SET remaining_g = remaining_g - ${grams} WHERE id = ${spool.id}`;
  }
  await q`UPDATE prints SET allocations = ${JSON.stringify(allocations)}::jsonb, applied = true, needs_review = ${allocations.length === 0}
          WHERE id = ${print.id}`;
  return allocations;
}

export async function revertPrint(q, print) {
  for (const a of print.allocations || []) {
    await q`UPDATE spools SET remaining_g = remaining_g + ${a.grams} WHERE id = ${a.spool_id}`;
  }
  await q`UPDATE prints SET allocations = '[]'::jsonb, applied = false WHERE id = ${print.id}`;
}

export async function syncBambu() {
  // Si el agente del computador está enviando el historial, el servidor no necesita pedirlo (Bambu bloquea a los servidores).
  const ag = await getSetting("bambu_agent");
  if (ag?.at && Date.now() - new Date(ag.at).getTime() < 3 * 3600 * 1000) return { skipped: "agente", at: ag.at };
  const tk = await token();
  if (!tk) return { skipped: "sin_conexion" };
  return processTasks(await fetchTasks(tk));
}

// Procesa tareas de Bambu venga de donde venga (servidor o agente del computador).
export async function processTasks(tasks) {
  const q = await db();
  const existing = await q`SELECT id, status, applied FROM prints`;
  const known = new Map(existing.map((p) => [p.id, p]));
  const products = await q`SELECT * FROM products`;
  const spools = await q`SELECT * FROM spools WHERE archived = false`;
  // Primera sincronización: el historial anterior se guarda como referencia pero NO descuenta,
  // porque lo que queda en cada rollo ya lo ingresaste a mano.
  const baseline = !(await getSetting("bambu_baseline"));
  let nuevas = 0;

  for (const t of tasks.reverse()) {
    const id = String(t.id);
    const status = mapStatus(t.status);
    const prev = known.get(id);
    if (prev && prev.status !== "en_curso") continue;

    const title = t.title || t.designTitle || t.plateName || "Impresión";
    const filaments = (t.amsDetailMapping || []).map((m) => ({
      type: m.filamentType || m.targetFilamentType || "",
      color: toHex(m.sourceColor || m.targetColor),
      weight: Number(m.weight || 0),
    }));
    const product = matchProduct(products, `${t.title || ""} ${t.designTitle || ""} ${t.plateName || ""}`);
    const row = {
      id, title, status,
      device: t.deviceName || "",
      started_at: t.startTime || null,
      ended_at: t.endTime || null,
      minutes: Math.round(Number(t.costTime || 0) / 60),
      weight_g: Number(t.weight || 0),
      filaments,
      kind: product ? "venta" : "personal",
      product_id: product?.id ?? null,
      cover: t.cover || "",
    };

    // Impresión fallida: estima los gramos gastados según el avance (tiempo impreso / tiempo previsto).
    let estimated = false;
    if (status === "fallida") {
      const planned = Number(t.prediction || 0), done = Number(t.costTime || 0);
      if (planned > 0 && done > 0 && row.weight_g > 0) {
        const ratio = Math.min(1, done / planned);
        row.weight_g = Math.round(row.weight_g * ratio * 10) / 10;
        row.filaments = row.filaments.map((f) => ({ ...f, weight: Math.round(Number(f.weight || 0) * ratio * 10) / 10 }));
        estimated = true;
      }
    }

    if (!prev) {
      const skip = baseline && status !== "en_curso";
      await q`INSERT INTO prints (id, title, device, status, started_at, ended_at, minutes, weight_g, filaments, kind, product_id, cover, needs_review, applied)
        VALUES (${row.id}, ${row.title}, ${row.device}, ${row.status}, ${row.started_at}, ${row.ended_at}, ${row.minutes}, ${row.weight_g},
                ${JSON.stringify(row.filaments)}::jsonb, ${row.kind}, ${row.product_id}, ${row.cover}, ${!skip && row.status === "fallida" && !estimated}, ${skip})`;
      if (skip) continue;
      nuevas++;
    } else {
      await q`UPDATE prints SET status = ${row.status}, ended_at = ${row.ended_at}, minutes = ${row.minutes},
              weight_g = ${row.weight_g}, filaments = ${JSON.stringify(row.filaments)}::jsonb,
              needs_review = ${row.status === "fallida" && !estimated} WHERE id = ${id}`;
    }
    // Solo las terminadas descuentan solas; las fallidas quedan para revisar cuántos gramos se gastaron.
    if (status === "ok") await applyPrint(q, row, spools);
    else if (status === "fallida" && estimated && !(prev && prev.applied)) {
      await applyPrint(q, row, spools);
      await q`UPDATE prints SET estimated = true WHERE id = ${id}`;
    }
  }
  if (baseline) await setSetting("bambu_baseline", new Date().toISOString());
  return { nuevas, revisadas: tasks.length };
}
