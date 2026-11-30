import { setSetting } from "./db";
import { syncBambu } from "./bambu";
import { syncML } from "./ml";

export async function runSync() {
  const out = { at: new Date().toISOString() };
  try { out.bambu = await syncBambu(); } catch (e) { out.bambu = { error: e.message === "BAMBU_AUTH" ? "La sesión de Bambu venció; vuelve a conectarla" : e.message }; }
  try { out.ml = await syncML(); } catch (e) { out.ml = { error: e.message }; }
  await setSetting("last_sync", out);
  return out;
}
