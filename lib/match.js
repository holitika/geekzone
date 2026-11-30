export function norm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\.(3mf|gcode)(\.3mf)?$/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function materialKey(m) {
  const n = norm(m);
  for (const k of ["petg", "pla", "abs", "asa", "tpu", "pc", "pa", "pet"]) {
    if (n.split(" ").includes(k) || n.startsWith(k)) return k;
  }
  return n.split(" ")[0] || "";
}

export function sameMaterial(a, b) {
  if (!a || !b) return true;
  return materialKey(a) === materialKey(b);
}

function hexToRgb(h) {
  const s = String(h || "").replace("#", "");
  if (s.length < 6) return null;
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}

export function colorDistance(a, b) {
  const x = hexToRgb(a), y = hexToRgb(b);
  if (!x || !y) return 999;
  return Math.sqrt(x.reduce((acc, v, i) => acc + (v - y[i]) ** 2, 0));
}

// Elige el rollo para un filamento usado en una impresión.
// Prioridad: mismo material + rollo "en uso" + color más cercano.
export function pickSpool(spools, { type, color }) {
  const active = spools.filter((s) => !s.archived);
  const byMat = active.filter((s) => sameMaterial(s.material, type));
  const pool = byMat.length ? byMat : active;
  if (!pool.length) return null;
  const scored = pool.map((s) => {
    const d = color ? colorDistance(s.color_hex, color) : 0;
    const close = d < 60;
    // rollos en uso y de color cercano primero; luego el más cercano
    const score = (s.in_use ? 0 : 1000) + (close ? 0 : 500) + d;
    return { s, score };
  });
  scored.sort((a, b) => a.score - b.score);
  // Si hay un rollo en uso del mismo material, no lo descartes por un color raro del slicer
  return scored[0].s;
}

function terms(p) {
  return [p.name, ...String(p.aliases || "").split(/[,;\n]/)]
    .map(norm)
    .filter((t) => t.length >= 3);
}

// Busca el producto del catálogo que corresponde a un título (archivo o publicación).
export function matchProduct(products, text) {
  const t = norm(text);
  if (!t) return null;
  let best = null, bestLen = 0;
  for (const p of products) {
    for (const term of terms(p)) {
      if (t.includes(term) && term.length > bestLen) {
        best = p; bestLen = term.length;
      }
    }
  }
  return best;
}

export function matchProductForSale(products, itemId, title) {
  const byId = products.find((p) =>
    String(p.ml_item_ids || "").split(/[,;\s]+/).filter(Boolean).includes(itemId)
  );
  return byId || matchProduct(products, title);
}

// Costo por gramo para un material/color de venta.
export function costPerGram(spools, { material, colorName }, fallback) {
  const withPrice = spools.filter((s) => Number(s.price) > 0 && Number(s.initial_g) > 0);
  const cpg = (s) => Number(s.price) / Number(s.initial_g);
  const cn = norm(colorName);
  let cands = withPrice.filter((s) => sameMaterial(s.material, material));
  if (cn) {
    const byColor = cands.filter((s) => norm(s.color_name).includes(cn) || cn.includes(norm(s.color_name)));
    if (byColor.length) cands = byColor;
  }
  if (!cands.length) cands = withPrice;
  if (!cands.length) return fallback;
  return cands.reduce((a, s) => a + cpg(s), 0) / cands.length;
}
