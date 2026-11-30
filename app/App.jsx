"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

const clp = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("es-CL");
const g = (n) => `${Math.round(Number(n) || 0).toLocaleString("es-CL")} g`;
const fdate = (d) => d ? new Date(d).toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : "";
const ftime = (d) => d ? new Date(d).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const MATERIALS = ["PLA", "PETG", "PLA Silk", "PLA Matte", "ABS", "ASA", "TPU", "PLA-CF", "PETG-CF", "Otro"];

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || "Error"); e.code = data.error; throw e; }
  return data;
}

function saleNet(s) {
  if (s.status === "cancelada") return 0;
  return Number(s.unit_price) * s.qty + Number(s.shipping_income || 0) - Number(s.sale_fee) - Number(s.shipping_cost) - Number(s.packaging_cost || 0) - Number(s.filament_cost);
}

const EXPENSE_CATS = ["Packaging", "Filamento", "Insumos", "Software", "Herramientas", "Otros", "Pago deuda ML"];
const mkey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).slice(0, 7);
const mlabel = (k) => { const [y, m] = k.split("-"); return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString("es-CL", { month: "short", year: "2-digit" }); };
export const billingNet = (b) => Number(b.total) - Number(b.notas_credito);

// Resultado mensual: ventas brutas − cargos de Mercado Libre − costo de producción − otros gastos.
// Si el mes tiene facturación de ML cargada se usa esa (incluye comisiones, envíos, publicidad, Mi página);
// si no, se usan la comisión y el envío de cada venta. Los "Pago deuda ML" no se restan: ya están en la facturación.
function monthly(st) {
  const M = {};
  const get = (k) => (M[k] ||= { k, ingresos: 0, unidades: 0, mlVentas: 0, produccion: 0, gastos: 0, ml: null });
  for (const s of st.sales) {
    if (s.status === "cancelada") continue;
    const r = get(mkey(s.sold_at));
    r.ingresos += Number(s.unit_price) * s.qty + Number(s.shipping_income || 0); r.unidades += s.qty;
    r.mlVentas += Number(s.sale_fee) + Number(s.shipping_cost);
    r.produccion += Number(s.filament_cost) + Number(s.packaging_cost || 0);
  }
  for (const e of st.expenses || []) { if (e.category !== "Pago deuda ML") get(mkey(String(e.spent_at).slice(0, 10) + "T12:00:00")).gastos += Number(e.amount); }
  // De tu bolsillo: publicidad + Mi página + suscripciones, menos anulaciones y notas de crédito aplicadas (comisión y envío ya van en cada venta).
  for (const b of st.billing || []) get(b.month).ml = Math.max(0, Number(b.publicidad) + Number(b.mi_pagina) + Number(b.suscripciones) + Number(b.anulaciones) - Number(b.notas_credito));
  let acc = 0;
  return Object.values(M).sort((a, b) => a.k.localeCompare(b.k)).map((r) => {
    const bolsillo = r.ml ?? 0;
    const neto = r.ingresos - r.mlVentas - bolsillo - r.produccion - r.gastos;
    acc += neto;
    return { ...r, bolsillo, neto, acumulado: acc };
  });
}

export default function App() {
  const [boot, setBoot] = useState(null);
  const [st, setSt] = useState(null);
  const [tab, setTab] = useState("inicio");
  const [toast, setToast] = useState("");
  const [syncing, setSyncing] = useState(false);

  const say = (m) => { setToast(m); setTimeout(() => setToast(""), 3200); };

  const load = useCallback(async () => {
    try { setSt(await api("/api/state")); }
    catch (e) { if (e.code === "AUTH") setBoot((b) => ({ ...b, authed: false })); else say(e.message); }
  }, []);

  const sync = useCallback(async (quiet) => {
    setSyncing(true);
    try {
      const r = await api("/api/sync", {});
      const msgs = [];
      if (r.bambu?.nuevas) msgs.push(`${r.bambu.nuevas} impresión(es) nueva(s)`);
      if (r.bambu?.error) msgs.push(`Bambu: ${r.bambu.error}`);
      if (r.ml?.error) msgs.push(`Mercado Libre: ${r.ml.error}`);
      if (!quiet || msgs.length) say(msgs.join(" · ") || "Todo al día");
    } catch (e) { if (!quiet) say(e.message); }
    setSyncing(false);
    load();
  }, [load]);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.get("tab")) setTab(p.get("tab"));
    if (p.get("ml") === "ok") setTimeout(() => say("Mercado Libre conectado ✓"), 300);
    if (p.get("ml") === "error") setTimeout(() => say("No se pudo conectar Mercado Libre: " + (p.get("msg") || "")), 300);
    if (p.get("ml") === "sin_app") setTimeout(() => say("Primero guarda el App ID y la clave secreta"), 300);
    if (p.toString()) history.replaceState(null, "", "/");
    api("/api/auth").then(setBoot).catch(() => setBoot({ db: false }));
  }, []);

  useEffect(() => {
    if (boot?.db && boot.authed) { load().then(() => sync(true)); }
  }, [boot, load, sync]);

  if (!boot) return <div className="center sub">Cargando…</div>;
  if (!boot.db) return <NoDb />;
  if (!boot.authed || !boot.hasPin) return <Pin hasPin={boot.hasPin} onOk={() => setBoot({ ...boot, authed: true, hasPin: true })} />;
  if (!st) return <div className="center sub">Cargando…</div>;

  const ctx = { st, load, say, sync, syncing, setTab };
  return (
    <>
      <div className="wrap">
        <header className="top">
          <div>
            <h1>{{ inicio: "GeekZone", rollos: "Rollos", impresiones: "Impresiones", ventas: "Ventas", productos: "Productos", ajustes: "Ajustes" }[tab]}</h1>
            <div className="sub">{st.lastSync?.at ? `Actualizado ${ftime(st.lastSync.at)}` : "Sin sincronizar aún"}</div>
          </div>
          <button className="btn sec sm" onClick={() => sync(false)} disabled={syncing}>{syncing ? "Sincronizando…" : "↻ Sincronizar"}</button>
        </header>
        {tab === "inicio" && <Home {...ctx} />}
        {tab === "rollos" && <Spools {...ctx} />}
        {tab === "impresiones" && <Prints {...ctx} />}
        {tab === "ventas" && <Sales {...ctx} />}
        {tab === "productos" && <Products {...ctx} />}
        {tab === "ajustes" && <Settings {...ctx} />}
      </div>
      <nav className="tabs">
        {[["inicio", "◎", "Inicio"], ["rollos", "◉", "Rollos"], ["impresiones", "▤", "Impresiones"], ["ventas", "$", "Ventas"], ["productos", "▦", "Productos"], ["ajustes", "⚙", "Ajustes"]].map(([k, ic, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}><span className="ic">{ic}</span>{l}</button>
        ))}
      </nav>
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

function NoDb() {
  return (
    <div className="center">
      <h2>Falta conectar la base de datos</h2>
      <p className="sub" style={{ maxWidth: 360 }}>En Vercel, abre este proyecto → Storage → crea una base Neon (Postgres) y conéctala. Después vuelve a desplegar y recarga esta página.</p>
    </div>
  );
}

function Pin({ hasPin, onOk }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const go = async () => {
    try { await api("/api/auth", { action: hasPin ? "login" : "set", pin }); onOk(); }
    catch (e) { setErr(e.message); }
  };
  return (
    <div className="center">
      <h2>{hasPin ? "Ingresa tu PIN" : "Crea un PIN"}</h2>
      <p className="sub">{hasPin ? "" : "Protege tus ventas y conexiones. Lo pide una vez por dispositivo."}</p>
      <input className="in pin" inputMode="numeric" type="password" maxLength={8} value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && go()} autoFocus />
      {err && <p className="neg">{err}</p>}
      <button className="btn" style={{ marginTop: 14 }} onClick={go} disabled={pin.length < 4}>Entrar</button>
    </div>
  );
}

/* ---------------- Inicio ---------------- */
function Home({ st, setTab }) {
  const now = new Date();
  const inMonth = (d) => { const x = new Date(d); return x.getMonth() === now.getMonth() && x.getFullYear() === now.getFullYear(); };
  const sales = st.sales.filter((s) => s.status !== "cancelada" && inMonth(s.sold_at));
  const revenue = sales.reduce((a, s) => a + Number(s.unit_price) * s.qty, 0);
  const net = sales.reduce((a, s) => a + saleNet(s), 0);
  const units = sales.reduce((a, s) => a + s.qty, 0);
  const prints = st.prints.filter((p) => p.applied && inMonth(p.started_at || p.created_at));
  const gVenta = prints.filter((p) => p.kind === "venta").reduce((a, p) => a + Number(p.weight_g), 0);
  const gPers = prints.filter((p) => p.kind !== "venta").reduce((a, p) => a + Number(p.weight_g), 0);
  const active = st.spools.filter((s) => !s.archived);
  const stock = active.reduce((a, s) => a + Math.max(0, Number(s.remaining_g)), 0);
  const low = active.filter((s) => Number(s.remaining_g) <= st.cfg.low_stock_g);
  const reviewPrints = st.prints.filter((p) => p.needs_review);
  const noProduct = st.sales.filter((s) => !s.product_id && s.status !== "cancelada");
  const c = st.connections;
  const months = monthly(st);
  const total = months.length ? months[months.length - 1].acumulado : 0;

  return (
    <>
      {(!c.bambu || !c.ml) && (
        <div className="info">
          Para que todo entre solo, conecta {!c.bambu && <b>Bambu Lab</b>}{!c.bambu && !c.ml && " y "}{!c.ml && <b>Mercado Libre</b>} en{" "}
          <a href="#" onClick={(e) => { e.preventDefault(); setTab("ajustes"); }}>Ajustes</a>.
        </div>
      )}
      <div className="kpis">
        <div className="kpi"><div className="v money">{clp(net)}</div><div className="l">Ganancia neta del mes</div></div>
        <div className="kpi"><div className="v money">{clp(revenue)}</div><div className="l">Ventas del mes · {units} u.</div></div>
        <div className="kpi"><div className="v">{g(stock)}</div><div className="l">Filamento disponible</div></div>
        <div className="kpi"><div className="v">{g(gVenta + gPers)}</div><div className="l">Usado este mes</div></div>
      </div>

      <div className="card">
        <div className="row between"><b>Resultado total del negocio</b><b className={`money ${total < 0 ? "neg" : "pos"}`}>{clp(total)}</b></div>
        <div className="sub">Ventas menos comisión y envío de cada venta, publicidad, Mi página y suscripciones, producción y gastos.</div>
        <table className="mini" style={{ marginTop: 10 }}><tbody>
          <tr><td className="sub">Mes</td><td className="sub" style={{ textAlign: "right" }}>Ventas</td><td className="sub" style={{ textAlign: "right" }}>Com.+envío</td><td className="sub" style={{ textAlign: "right" }}>Ventas netas</td><td className="sub" style={{ textAlign: "right" }}>Publ./página</td><td className="sub" style={{ textAlign: "right" }}>Resultado</td><td className="sub">Acumulado</td></tr>
          {months.slice().reverse().map((m) => (
            <tr key={m.k}>
              <td>{mlabel(m.k)}</td>
              <td style={{ textAlign: "right" }}>{clp(m.ingresos)}</td>
              <td style={{ textAlign: "right" }} className="neg">−{clp(m.mlVentas)}</td>
              <td style={{ textAlign: "right" }}>{clp(m.ingresos - m.mlVentas)}</td>
              <td style={{ textAlign: "right" }} className="neg">−{clp(m.bolsillo)}</td>
              <td style={{ textAlign: "right" }} className={m.neto < 0 ? "neg" : "pos"}>{clp(m.neto)}</td>
              <td className={m.acumulado < 0 ? "neg" : "pos"}>{clp(m.acumulado)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>

      <div className="card">
        <b>Últimas 10 ventas</b>
        {st.sales.slice().sort((x, y) => new Date(y.sold_at) - new Date(x.sold_at)).slice(0, 10).map((v) => (
          <div key={v.id} className="row between" style={{ marginTop: 10, gap: 10, opacity: v.status === "cancelada" ? .5 : 1 }}>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.qty > 1 ? `${v.qty}× ` : ""}{v.title}</div>
              <div className="sub">{ftime(v.sold_at)}{v.status === "cancelada" ? " · cancelada" : ""}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div>{clp(Number(v.unit_price) * v.qty + Number(v.shipping_income || 0))}</div>
              <div className={`sub ${saleNet(v) < 0 ? "neg" : "pos"}`}>{v.status === "cancelada" ? "—" : `neto ${clp(saleNet(v))}`}</div>
            </div>
          </div>
        ))}
        <div className="sub" style={{ marginTop: 10, cursor: "pointer" }} onClick={() => setTab("ventas")}>Ver todas →</div>
      </div>

      <div className="card">
        <div className="row between"><b>Uso del mes</b><span className="sub">{g(gVenta)} venta · {g(gPers)} personal</span></div>
        <div className="bar" style={{ display: "flex" }}>
          <i style={{ width: `${(gVenta / Math.max(1, gVenta + gPers)) * 100}%`, background: "var(--blue)", borderRadius: 0 }} />
          <i style={{ width: `${(gPers / Math.max(1, gVenta + gPers)) * 100}%`, background: "#94a3b8", borderRadius: 0 }} />
        </div>
      </div>

      {(reviewPrints.length > 0 || noProduct.length > 0) && <h2>Por revisar</h2>}
      {reviewPrints.length > 0 && (
        <div className="card row between" onClick={() => setTab("impresiones")} style={{ cursor: "pointer" }}>
          <span>{reviewPrints.length} impresión(es) fallida(s) o sin rollo: confirma los gramos</span><span className="pill warn">Revisar</span>
        </div>
      )}
      {noProduct.length > 0 && (
        <div className="card row between" onClick={() => setTab("ventas")} style={{ cursor: "pointer" }}>
          <span>{noProduct.length} venta(s) sin producto asignado (sin costo de filamento)</span><span className="pill warn">Asignar</span>
        </div>
      )}

      <h2>Rollos con poco filamento</h2>
      {low.length === 0 ? <div className="card sub">Todo bien por ahora.</div> : low.map((s) => <SpoolRow key={s.id} s={s} low={st.cfg.low_stock_g} />)}

      <h2>Últimas impresiones</h2>
      {st.prints.slice(0, 4).map((p) => <PrintMini key={p.id} p={p} st={st} />)}
      {st.prints.length === 0 && <div className="card sub">{st.agent ? `Agente del computador conectado (último envío ${ftime(st.agent.at)}). Aún no hay impresiones.` : st.connections.bambu ? (st.lastSync?.bambu?.error ? `Bambu está conectado, pero no pude leer las impresiones: ${st.lastSync.bambu.error}` : "Bambu conectado. Las impresiones aparecerán en la próxima sincronización.") : "Cuando conectes Bambu Lab aparecerán aquí solas."}</div>}
    </>
  );
}

function SpoolRow({ s, low, onClick, onToggle }) {
  const pct = Math.max(0, Math.min(100, (Number(s.remaining_g) / Math.max(1, Number(s.initial_g))) * 100));
  const isLow = Number(s.remaining_g) <= low;
  return (
    <div className="card" onClick={onClick} style={{ cursor: onClick ? "pointer" : "default", opacity: s.archived ? .55 : 1 }}>
      <div className="row">
        <div className="swatch" style={{ background: s.color_hex }} />
        <div className="grow">
          <div className="title">{s.color_name || "Sin nombre"} · {s.material}</div>
          <div className="sub">{s.brand || "Sin marca"}{Number(s.price) > 0 ? ` · ${clp(Number(s.price) / Math.max(1, Number(s.initial_g)) * 1000)}/kg` : ""}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className={isLow ? "neg" : ""}><b>{g(s.remaining_g)}</b></div>
          {onToggle ? (
            <button className={`pill ${s.in_use ? "ok" : "personal"}`} onClick={(e) => { e.stopPropagation(); onToggle(); }}>{s.in_use ? "En uso" : "Guardado"}</button>
          ) : s.in_use && <span className="pill ok">En uso</span>}
        </div>
      </div>
      <div className={`bar ${isLow ? "low" : ""}`}><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/* ---------------- Rollos ---------------- */
function Spools({ st, load, say }) {
  const [edit, setEdit] = useState(null);
  const [showArch, setShowArch] = useState(false);
  const list = st.spools.filter((s) => showArch || !s.archived);
  const toggle = async (s) => { await api("/api/spools", { action: "toggleUse", id: s.id }); load(); };
  return (
    <>
      <div className="note">Marca como <b>En uso</b> el rollo que tienes puesto en la impresora. Si hay dos rollos del mismo material y color, las impresiones se descuentan de ese.</div>
      <div className="row between" style={{ marginBottom: 12 }}>
        <button className="btn green" onClick={() => setEdit({ material: "PLA", color_hex: "#000000", initial_g: 1000, remaining_g: "", price: "" })}>+ Agregar rollo</button>
        <label className="sub row" style={{ gap: 6 }}><input type="checkbox" checked={showArch} onChange={(e) => setShowArch(e.target.checked)} /> Ver terminados</label>
      </div>
      {list.length === 0 && <div className="empty">Agrega tus rollos con su gramaje y precio para calcular costos.</div>}
      {list.map((s) => <SpoolRow key={s.id} s={s} low={st.cfg.low_stock_g} onClick={() => setEdit({ ...s })} onToggle={() => toggle(s)} />)}
      {edit && <SpoolForm s={edit} close={() => setEdit(null)} done={() => { setEdit(null); load(); say("Guardado"); }} />}
    </>
  );
}

const PRESET_COLORS = [["Negro", "#111111"], ["Blanco", "#f5f5f5"], ["Gris", "#8a8d91"], ["Azul", "#1d4ed8"], ["Morado", "#7c3aed"], ["Rojo", "#dc2626"], ["Verde", "#16a34a"], ["Amarillo", "#facc15"], ["Naranjo", "#f97316"], ["Rosado", "#ec4899"], ["Café", "#7c4a1e"], ["Beige", "#e7d7b9"]];

function SpoolForm({ s, close, done }) {
  const [v, setV] = useState(s);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = async () => { await api("/api/spools", { action: "save", spool: v }); done(); };
  const del = async () => { if (confirm("¿Borrar este rollo?")) { await api("/api/spools", { action: "delete", id: v.id }); done(); } };
  return (
    <Modal close={close}>
      <h3>{v.id ? "Editar rollo" : "Nuevo rollo"}</h3>
      <div className="grid2">
        <div><label className="f">Marca</label><input className="in" value={v.brand || ""} onChange={set("brand")} placeholder="Bambu, eSun…" /></div>
        <div><label className="f">Material</label>
          <select className="in" value={v.material} onChange={set("material")}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></div>
      </div>
      <label className="f">Color</label>
      <div className="row wrapflex" style={{ gap: 6 }}>
        {PRESET_COLORS.map(([n, h]) => (
          <button key={n} title={n} onClick={() => setV({ ...v, color_name: n, color_hex: h })} className="swatch"
            style={{ background: h, width: 28, height: 28, borderColor: v.color_hex === h ? "var(--ink)" : "var(--line)", cursor: "pointer" }} />
        ))}
      </div>
      <div className="grid2">
        <div><label className="f">Nombre del color</label><input className="in" value={v.color_name || ""} onChange={set("color_name")} /></div>
        <div><label className="f">Tono exacto</label><input className="in" type="color" value={v.color_hex} onChange={set("color_hex")} style={{ height: 44, padding: 4 }} /></div>
        <div><label className="f">Peso del rollo (g)</label><input className="in" inputMode="numeric" value={v.initial_g} onChange={set("initial_g")} /></div>
        <div><label className="f">Le queda (g)</label><input className="in" inputMode="numeric" value={v.remaining_g ?? ""} onChange={set("remaining_g")} placeholder="Lleno" /></div>
        <div><label className="f">Precio pagado (CLP)</label><input className="in" inputMode="numeric" value={v.price ?? ""} onChange={set("price")} /></div>
        <div style={{ paddingTop: 30 }}><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!v.in_use} onChange={set("in_use")} /> En uso</label></div>
      </div>
      {v.id && <label className="row" style={{ gap: 6, marginTop: 10 }}><input type="checkbox" checked={!!v.archived} onChange={set("archived")} /> Rollo terminado (ocultar)</label>}
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn green grow" onClick={save}>Guardar</button>
        {v.id && <button className="btn danger" onClick={del}>Borrar</button>}
      </div>
    </Modal>
  );
}

/* ---------------- Impresiones ---------------- */
function spoolLabel(st, id) {
  const s = st.spools.find((x) => x.id === id);
  return s ? `${s.color_name || "?"} ${s.material}` : "rollo borrado";
}

function PrintMini({ p, st }) {
  const prod = st.products.find((x) => x.id === p.product_id);
  return (
    <div className="card row">
      {p.cover ? <img className="thumb" src={p.cover} alt="" /> : <div className="thumb" />}
      <div className="grow">
        <div className="title">{p.title}</div>
        <div className="sub">{fdate(p.started_at)} · {g(p.weight_g)} · {p.minutes} min{prod ? ` · ${prod.name}` : ""}</div>
      </div>
      <span className={`pill ${p.status === "fallida" ? "bad" : p.status === "en_curso" ? "warn" : p.kind}`}>
        {p.status === "fallida" ? (p.estimated ? "Fallida · estimado" : "Fallida") : p.status === "en_curso" ? "Imprimiendo" : p.kind === "venta" ? "Venta" : "Personal"}
      </span>
    </div>
  );
}

function Prints({ st, load, say }) {
  const [filter, setFilter] = useState("todas");
  const [open, setOpen] = useState(null);
  const [add, setAdd] = useState(null);
  const list = st.prints.filter((p) => filter === "todas" || (filter === "revisar" ? p.needs_review : p.kind === filter));
  return (
    <>
      <div className="seg">
        {[["todas", "Todas"], ["venta", "Venta"], ["personal", "Personal"], ["revisar", "Por revisar"]].map(([k, l]) => (
          <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <button className="btn green" style={{ margin: "8px 0" }} onClick={() => setAdd({ title: "", grams: "", spool_id: (st.spools.find((x) => x.in_use && !x.archived) || st.spools.find((x) => !x.archived) || {}).id || "" })}>+ Impresión personal</button>
      {!st.connections.bambu && <div className="info">Conecta tu cuenta Bambu Lab en Ajustes y tus impresiones aparecerán aquí solas.</div>}
      {list.length === 0 && <div className="empty">No hay impresiones aquí.</div>}
      {list.map((p) => (
        <div key={p.id} onClick={() => setOpen(p)} style={{ cursor: "pointer" }}>
          <PrintMini p={p} st={st} />
        </div>
      ))}
      {add && (
        <Modal close={() => setAdd(null)}>
          <h3>Impresión personal</h3>
          <div className="sub">Descuenta los gramos del rollo que elijas.</div>
          <label className="f">¿Qué imprimiste? (opcional)</label>
          <input className="in" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} />
          <label className="f">Gramos (los que muestra el laminador)</label>
          <input className="in" inputMode="decimal" value={add.grams} onChange={(e) => setAdd({ ...add, grams: e.target.value })} />
          <label className="f">Rollo</label>
          <select className="in" value={add.spool_id} onChange={(e) => setAdd({ ...add, spool_id: e.target.value })}>
            {st.spools.filter((x) => !x.archived).map((x) => <option key={x.id} value={x.id}>{x.brand} {x.material} {x.color_name} · {Math.round(x.remaining_g)} g{x.in_use ? " · en uso" : ""}</option>)}
          </select>
          <button className="btn" style={{ marginTop: 12 }} disabled={!add.grams || !add.spool_id} onClick={async () => { try { await api("/api/prints/manual", { ...add, kind: "personal" }); setAdd(null); load(); say("Descontado del rollo"); } catch (e) { say(e.message); } }}>Guardar y descontar</button>
        </Modal>
      )}
      {open && <PrintDetail p={open} st={st} close={() => setOpen(null)} done={(m) => { setOpen(null); load(); say(m || "Listo"); }} />}
    </>
  );
}

function PrintDetail({ p, st, close, done }) {
  const [grams, setGrams] = useState(p.status === "fallida" ? "" : String(Math.round(p.weight_g)));
  const [spool, setSpool] = useState(p.allocations?.[0]?.spool_id || "");
  const act = async (body, msg) => { await api("/api/prints", { id: p.id, ...body }); done(msg); };
  const spools = st.spools.filter((s) => !s.archived);
  return (
    <Modal close={close}>
      <div className="row">
        {p.cover ? <img className="thumb" src={p.cover} alt="" /> : null}
        <div className="grow"><h3>{p.title}</h3><div className="sub">{ftime(p.started_at)} · {p.minutes} min · {p.device}</div></div>
      </div>

      <label className="f">¿Para qué fue?</label>
      <div className="seg" style={{ marginBottom: 0 }}>
        <button className={p.kind === "venta" ? "on" : ""} onClick={() => act({ action: "kind", kind: "venta" }, "Marcada como venta")}>Para vender</button>
        <button className={p.kind !== "venta" ? "on" : ""} onClick={() => act({ action: "kind", kind: "personal" }, "Marcada como personal")}>Personal</button>
      </div>

      <label className="f">Producto</label>
      <select className="in" value={p.product_id || ""} onChange={(e) => act({ action: "product", product_id: Number(e.target.value) || null }, "Producto asignado")}>
        <option value="">— Ninguno —</option>
        {st.products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <div className="sub" style={{ marginTop: 4 }}>Tip: agrega el nombre del archivo como alias del producto para que se reconozca solo.</div>

      <label className="f">Filamento usado</label>
      <table className="mini"><tbody>
        {(p.filaments || []).map((f, i) => (
          <tr key={i}><td><span className="swatch" style={{ display: "inline-block", width: 12, height: 12, background: f.color || "#ccc", verticalAlign: "middle", marginRight: 6 }} />{f.type || "?"} (según el slicer)</td><td>{g(f.weight)}</td></tr>
        ))}
        {(p.allocations || []).map((a, i) => <tr key={"a" + i}><td>Descontado de: {spoolLabel(st, a.spool_id)}</td><td>{g(a.grams)}</td></tr>)}
      </tbody></table>
      {p.status === "fallida" && <div className="note" style={{ marginTop: 10 }}>Esta impresión falló o se canceló. Indica cuántos gramos alcanzó a gastar (pon 0 si no gastó nada).</div>}

      <div className="grid2">
        <div><label className="f">Gramos gastados</label><input className="in" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></div>
        <div><label className="f">Rollo</label>
          <select className="in" value={spool} onChange={(e) => setSpool(e.target.value)}>
            <option value="">Automático</option>
            {spools.map((s) => <option key={s.id} value={s.id}>{s.color_name} {s.material} ({g(s.remaining_g)})</option>)}
          </select></div>
      </div>
      <button className="btn green" style={{ width: "100%", marginTop: 14 }} onClick={() => act({ action: "grams", grams, spool_id: spool || null }, "Stock actualizado")}>Guardar y descontar</button>
    </Modal>
  );
}

/* ---------------- Ventas ---------------- */
function Sales({ st, load, say }) {
  const [seg, setSeg] = useState("ventas");
  return (
    <>
      <div className="seg">
        {[["ventas", "Ventas"], ["gastos", "Gastos"], ["ml", "Cargos ML"]].map(([k, l]) => (
          <button key={k} className={seg === k ? "on" : ""} onClick={() => setSeg(k)}>{l}</button>
        ))}
      </div>
      {seg === "ventas" && <SalesList st={st} load={load} say={say} />}
      {seg === "gastos" && <Expenses st={st} load={load} say={say} />}
      {seg === "ml" && <Billing st={st} />}
    </>
  );
}

function SalesList({ st, load, say }) {
  const [open, setOpen] = useState(null);
  return (
    <>
      {!st.connections.ml && <div className="info">Conecta Mercado Libre en Ajustes y las ventas nuevas llegarán solas, con comisión, envío y costo de filamento.</div>}
      {st.sales.length === 0 && <div className="empty">Aún no hay ventas.</div>}
      {st.sales.map((s) => {
        const prod = st.products.find((x) => x.id === s.product_id);
        const net = saleNet(s);
        return (
          <div key={s.id} className="card" onClick={() => setOpen(s)} style={{ cursor: "pointer", opacity: s.status === "cancelada" ? .5 : 1 }}>
            <div className="row between">
              <div className="grow">
                <div className="title">{s.title}</div>
                <div className="sub">{fdate(s.sold_at)} · {s.qty} u.{s.variation ? ` · ${s.variation}` : ""}{s.source === "historico" ? " · historial" : ""}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className={`money ${net < 0 ? "neg" : "pos"}`}><b>{s.status === "cancelada" ? "Cancelada" : clp(net)}</b></div>
                {prod ? <div className="sub">{prod.name}</div> : <span className="pill warn">Sin producto</span>}
              </div>
            </div>
          </div>
        );
      })}
      {open && <SaleDetail s={open} st={st} close={() => setOpen(null)} done={() => { setOpen(null); load(); say("Producto asignado"); }} />}
    </>
  );
}

function Expenses({ st, load, say }) {
  const [edit, setEdit] = useState(null);
  const list = st.expenses || [];
  const total = list.filter((e) => e.category !== "Pago deuda ML").reduce((a, e) => a + Number(e.amount), 0);
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <button className="btn green" onClick={() => setEdit({ spent_at: new Date().toLocaleDateString("en-CA"), category: "Packaging", amount: "", description: "", provider: "" })}>+ Gasto</button>
        <span className="sub">Total: <b>{clp(total)}</b></span>
      </div>
      <div className="note">Los cargos de Mercado Libre (publicidad, comisiones, envíos, Mi página) van en <b>Cargos ML</b>, no aquí. Los "Pago deuda ML" se guardan como registro, pero no se restan dos veces.</div>
      {list.length === 0 && <div className="empty">Sin gastos registrados.</div>}
      {list.map((e) => (
        <div key={e.id} className="card row" onClick={() => setEdit({ ...e, spent_at: String(e.spent_at).slice(0, 10) })} style={{ cursor: "pointer", opacity: e.category === "Pago deuda ML" ? .6 : 1 }}>
          <div className="grow">
            <div className="title">{e.description || e.category}</div>
            <div className="sub">{fdate(String(e.spent_at).slice(0, 10) + "T12:00:00")} · {e.category}{e.provider ? ` · ${e.provider}` : ""}</div>
          </div>
          <b className="money neg">−{clp(e.amount)}</b>
        </div>
      ))}
      {edit && <ExpenseForm e={edit} close={() => setEdit(null)} done={() => { setEdit(null); load(); say("Guardado"); }} />}
    </>
  );
}

function ExpenseForm({ e, close, done }) {
  const [v, setV] = useState(e);
  const set = (k) => (ev) => setV({ ...v, [k]: ev.target.value });
  const save = async () => { await api("/api/expenses", { action: "save", expense: v }); done(); };
  const del = async () => { if (confirm("¿Borrar este gasto?")) { await api("/api/expenses", { action: "delete", id: v.id }); done(); } };
  return (
    <Modal close={close}>
      <h3>{v.id ? "Editar gasto" : "Nuevo gasto"}</h3>
      <label className="f">Descripción</label><input className="in" value={v.description} onChange={set("description")} />
      <div className="grid2">
        <div><label className="f">Fecha</label><input className="in" type="date" value={v.spent_at} onChange={set("spent_at")} /></div>
        <div><label className="f">Monto (CLP)</label><input className="in" inputMode="numeric" value={v.amount} onChange={set("amount")} /></div>
        <div><label className="f">Categoría</label><select className="in" value={v.category} onChange={set("category")}>{EXPENSE_CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div><label className="f">Proveedor</label><input className="in" value={v.provider} onChange={set("provider")} /></div>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn green grow" onClick={save}>Guardar</button>
        {v.id && <button className="btn danger" onClick={del}>Borrar</button>}
      </div>
    </Modal>
  );
}

function Billing({ st }) {
  const list = st.billing || [];
  const sum = (k) => list.reduce((a, b) => a + Number(b[k]), 0);
  const total = list.reduce((a, b) => a + billingNet(b), 0);
  return (
    <>
      <div className="kpis">
        <div className="kpi"><div className="v money neg">{clp(total)}</div><div className="l">Total cobrado por ML</div></div>
        <div className="kpi"><div className="v money">{clp(sum("publicidad"))}</div><div className="l">Publicidad</div></div>
        <div className="kpi"><div className="v money">{clp(sum("venta"))}</div><div className="l">Comisiones por venta</div></div>
        <div className="kpi"><div className="v money">{clp(sum("envios"))}</div><div className="l">Envíos</div></div>
      </div>
      {list.length === 0 && <div className="empty">Sin facturación cargada.</div>}
      {list.map((b) => (
        <div key={b.month} className="card">
          <div className="row between"><b>{mlabel(b.month)}{b.status === "en_curso" ? " (en curso)" : ""}</b><b className="money neg">{clp(billingNet(b))}</b></div>
          <table className="mini" style={{ marginTop: 6 }}><tbody>
            {[["Publicidad", "publicidad"], ["Envíos", "envios"], ["Comisiones por venta", "venta"], ["Mi página", "mi_pagina"], ["Suscripciones", "suscripciones"], ["Otros", "otros"]]
              .filter(([, k]) => Number(b[k])).map(([l, k]) => <tr key={k}><td>{l}</td><td>{clp(b[k])}</td></tr>)}
            {Number(b.anulaciones) ? <tr><td>Anulaciones de cargos</td><td className="pos">{clp(b.anulaciones)}</td></tr> : null}
            {Number(b.notas_credito) ? <tr><td>Notas de crédito</td><td className="pos">−{clp(b.notas_credito)}</td></tr> : null}
          </tbody></table>
        </div>
      ))}
    </>
  );
}

function SaleDetail({ s, st, close, done }) {
  const assign = async (pid) => { await api("/api/sales", { action: "product", id: s.id, product_id: pid }); done(); };
  return (
    <Modal close={close}>
      <h3>{s.title}</h3>
      <div className="sub">Orden {s.order_id} · {ftime(s.sold_at)}{s.variation ? ` · ${s.variation}` : ""}</div>
      <table className="mini" style={{ marginTop: 12 }}><tbody>
        <tr><td>Venta ({s.qty} × {clp(s.unit_price)})</td><td>{clp(s.unit_price * s.qty)}</td></tr>
        {Number(s.shipping_income) ? <tr><td>Envío pagado por el comprador</td><td className="pos">+{clp(s.shipping_income)}</td></tr> : null}
        <tr><td>Comisión Mercado Libre</td><td className="neg">−{clp(s.sale_fee)}</td></tr>
        <tr><td>Envío{s.shipping_estimated ? " (estimado)" : " (Mercado Libre)"}</td><td className="neg">−{clp(s.shipping_cost)}</td></tr>
        <tr><td>Packaging</td><td className="neg">−{clp(s.packaging_cost)}</td></tr>
        <tr><td>Filamento</td><td className="neg">−{clp(s.filament_cost)}</td></tr>
        <tr><td><b>Ganancia neta</b></td><td><b>{clp(saleNet(s))}</b></td></tr>
      </tbody></table>
      <label className="f">Producto del catálogo</label>
      <select className="in" value={s.product_id || ""} onChange={(e) => assign(Number(e.target.value) || null)}>
        <option value="">— Elegir —</option>
        {st.products.map((x) => <option key={x.id} value={x.id}>{x.name} ({g(x.grams)})</option>)}
      </select>
      <div className="sub" style={{ marginTop: 6 }}>Se recuerda para las próximas ventas de esta publicación.</div>
    </Modal>
  );
}

/* ---------------- Productos ---------------- */
function Products({ st, load, say }) {
  const [edit, setEdit] = useState(null);
  const [imp, setImp] = useState(null);
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer());
    const sheets = wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: "" }) }));
    setImp({ sheets });
  };
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="btn green" onClick={() => setEdit({ name: "", grams: "", minutes: "", material: "PLA", aliases: "", ml_item_ids: "" })}>+ Producto</button>
        <label className="btn sec">Importar Excel<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={onFile} /></label>
      </div>
      {st.products.length === 0 && <div className="empty">Importa tu Excel <b>Catalogo nuevo 3D</b> para traer los gramos de cada producto.</div>}
      {st.products.map((p) => (
        <div key={p.id} className="card row" onClick={() => setEdit({ ...p })} style={{ cursor: "pointer" }}>
          <div className="grow">
            <div className="title">{p.name}</div>
            <div className="sub">{g(p.grams)} por unidad{Number(p.minutes) ? ` · ${p.minutes} min` : ""}{p.material ? ` · ${p.material}` : ""}</div>
          </div>
          {p.ml_item_ids ? <span className="pill ok">ML</span> : null}
        </div>
      ))}
      {edit && <ProductForm p={edit} close={() => setEdit(null)} done={() => { setEdit(null); load(); say("Guardado"); }} />}
      {imp && <ImportDialog data={imp} close={() => setImp(null)} done={(r) => { setImp(null); load(); say(`${r.created} creados · ${r.updated} actualizados`); }} />}
    </>
  );
}

function ProductForm({ p, close, done }) {
  const [v, setV] = useState(p);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => { await api("/api/products", { action: "save", product: v }); done(); };
  const del = async () => { if (confirm("¿Borrar este producto?")) { await api("/api/products", { action: "delete", id: v.id }); done(); } };
  return (
    <Modal close={close}>
      <h3>{v.id ? "Editar producto" : "Nuevo producto"}</h3>
      <label className="f">Nombre</label><input className="in" value={v.name} onChange={set("name")} />
      <div className="grid2">
        <div><label className="f">Gramos por unidad</label><input className="in" inputMode="decimal" value={v.grams} onChange={set("grams")} /></div>
        <div><label className="f">Minutos por unidad</label><input className="in" inputMode="numeric" value={v.minutes} onChange={set("minutes")} /></div>
      </div>
      <label className="f">Material</label>
      <select className="in" value={v.material} onChange={set("material")}><option value="">Cualquiera</option>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select>
      <label className="f">Alias / nombres de archivo (separados por coma)</label>
      <input className="in" value={v.aliases} onChange={set("aliases")} placeholder="organizador capsulas, nespresso holder" />
      <label className="f">Códigos de publicación Mercado Libre</label>
      <input className="in" value={v.ml_item_ids} onChange={set("ml_item_ids")} placeholder="MLC123456789" />
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn green grow" onClick={save}>Guardar</button>
        {v.id && <button className="btn danger" onClick={del}>Borrar</button>}
      </div>
    </Modal>
  );
}

function guessCol(headers, words) {
  const i = headers.findIndex((h) => words.some((w) => String(h).toLowerCase().includes(w)));
  return i;
}

function ImportDialog({ data, close, done }) {
  const pickSheet = () => {
    const scored = data.sheets.map((s, i) => ({ i, score: /cat[aá]logo|producto/i.test(s.name) ? 2 : s.rows.length > 1 ? 1 : 0 }));
    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.i || 0;
  };
  const [si, setSi] = useState(pickSheet);
  const sheet = data.sheets[si];
  const headerRow = useMemo(() => {
    // primera fila con al menos 2 textos
    const idx = sheet.rows.findIndex((r) => r.filter((c) => typeof c === "string" && c.trim()).length >= 2);
    return Math.max(0, idx);
  }, [sheet]);
  const headers = sheet.rows[headerRow] || [];
  const [map, setMap] = useState(null);
  const cols = map || {
    name: guessCol(headers, ["producto", "nombre", "modelo", "item"]),
    grams: guessCol(headers, ["gram", "peso", "(g)", " g", "gr"]),
    minutes: guessCol(headers, ["min", "tiempo", "hora"]),
    material: guessCol(headers, ["material"]),
    ml_item_ids: guessCol(headers, ["mlc", "publicaci", "id ml", "codigo ml"]),
  };
  const setCol = (k) => (e) => setMap({ ...cols, [k]: Number(e.target.value) });
  const rows = sheet.rows.slice(headerRow + 1).map((r) => {
    const val = (k) => (cols[k] >= 0 ? r[cols[k]] : "");
    let minutes = Number(String(val("minutes")).replace(",", ".")) || 0;
    if (cols.minutes >= 0 && /hora/i.test(String(headers[cols.minutes]))) minutes = Math.round(minutes * 60);
    return {
      name: String(val("name")).trim(),
      grams: Number(String(val("grams")).replace(",", ".")) || 0,
      minutes,
      material: String(val("material") || "").trim(),
      ml_item_ids: String(val("ml_item_ids") || "").trim(),
    };
  }).filter((r) => r.name);
  const go = async () => done(await api("/api/products", { action: "import", rows }));
  const Sel = ({ k, label }) => (
    <div><label className="f">{label}</label>
      <select className="in sm" value={cols[k]} onChange={setCol(k)}>
        <option value={-1}>— No usar —</option>
        {headers.map((h, i) => <option key={i} value={i}>{String(h) || `Columna ${i + 1}`}</option>)}
      </select></div>
  );
  return (
    <Modal close={close}>
      <h3>Importar productos</h3>
      <label className="f">Hoja</label>
      <select className="in sm" value={si} onChange={(e) => { setSi(Number(e.target.value)); setMap(null); }}>
        {data.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
      </select>
      <div className="grid2">
        <Sel k="name" label="Nombre del producto" />
        <Sel k="grams" label="Gramos por unidad" />
        <Sel k="minutes" label="Tiempo" />
        <Sel k="material" label="Material" />
        <Sel k="ml_item_ids" label="Código MLC" />
      </div>
      <label className="f">Vista previa ({rows.length} productos)</label>
      <table className="mini"><tbody>
        {rows.slice(0, 6).map((r, i) => <tr key={i}><td>{r.name}</td><td>{g(r.grams)}</td></tr>)}
      </tbody></table>
      <button className="btn green" style={{ width: "100%", marginTop: 14 }} disabled={!rows.length || cols.name < 0} onClick={go}>Importar {rows.length}</button>
    </Modal>
  );
}

/* ---------------- Ajustes ---------------- */
function Settings({ st, load, say, sync }) {
  const c = st.connections;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const [b, setB] = useState({ account: c.bambu?.account || "", password: "", code: "", step: "login", busy: false });
  const [ml, setMl] = useState({ client_id: c.mlApp?.client_id || "", client_secret: "" });
  const [cfg, setCfg] = useState(st.cfg);
  const [pin, setPin] = useState("");

  const bambu = async () => {
    setB({ ...b, busy: true });
    try {
      const r = await api("/api/bambu", b.step === "code" ? { action: "code", account: b.account, code: b.code } : { action: "login", account: b.account, password: b.password });
      if (r.status === "code") { setB({ ...b, step: "code", busy: false, password: "" }); say("Te llegó un código al correo"); return; }
      if (r.status === "ok") { setB({ ...b, step: "login", busy: false, password: "", code: "" }); say("Bambu Lab conectado ✓"); await load(); sync(false); return; }
      say(r.message || "No se pudo conectar");
    } catch (e) { say(e.message); }
    setB((x) => ({ ...x, busy: false }));
  };
  const saveMl = async () => { await api("/api/settings", { ml_app: ml }); await load(); say("Datos de la app guardados"); };
  const disconnect = async (which) => { if (confirm("¿Desconectar?")) { await api("/api/settings", { disconnect: which }); load(); } };
  const saveCfg = async () => { await api("/api/settings", cfg); load(); say("Guardado"); };
  const changePin = async () => { try { await api("/api/auth", { action: "set", pin }); setPin(""); say("PIN cambiado"); } catch (e) { say(e.message); } };

  return (
    <>
      <h2>Bambu Lab</h2>
      <div className="card">
        {c.bambu ? (
          <div className="row between"><span>Conectado como <b>{c.bambu.account}</b></span><button className="btn sec sm" onClick={() => disconnect("bambu")}>Desconectar</button></div>
        ) : (
          <>
            <div className="sub">Lee tu historial de impresiones (las que mandas desde Bambu Studio o Handy). No se guarda tu contraseña, solo el acceso.</div>
            <label className="f">Correo de tu cuenta Bambu</label>
            <input className="in" type="email" value={b.account} onChange={(e) => setB({ ...b, account: e.target.value })} disabled={b.step === "code"} />
            {b.step === "login" ? (
              <><label className="f">Contraseña (déjala vacía si entras con Apple o Google)</label><input className="in" type="password" value={b.password} onChange={(e) => setB({ ...b, password: e.target.value })} />
              <div className="sub" style={{ marginTop: 6 }}>Si usas "Ocultar mi correo" de Apple, pon el correo @privaterelay.appleid.com de tu cuenta Bambu: el código te llegará reenviado a tu correo real.</div></>
            ) : (
              <><label className="f">Código que llegó a tu correo</label><input className="in" inputMode="numeric" value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} autoFocus /></>
            )}
            <button className="btn" style={{ marginTop: 12 }} onClick={bambu} disabled={b.busy}>{b.busy ? "Conectando…" : b.step === "code" ? "Confirmar código" : b.password ? "Conectar" : "Enviarme un código"}</button>
          </>
        )}
      </div>

      <AgentCard st={st} say={say} />

      <h2>Mercado Libre</h2>
      <div className="card">
        {c.ml ? (
          <div className="row between"><span>Conectado (vendedor {c.ml.user_id})</span><button className="btn sec sm" onClick={() => disconnect("ml")}>Desconectar</button></div>
        ) : (
          <>
            <div className="sub">1. Entra a <b>developers.mercadolibre.cl</b> → DevCenter → Crear aplicación. Usa estos datos:</div>
            <label className="f">URI de redirect</label><span className="code">{origin}/api/ml/callback</span>
            <label className="f">URL de notificaciones (tópico: Orders → orders_v2)</label><span className="code">{origin}/api/ml/notify</span>
            <div className="sub" style={{ marginTop: 6 }}>Permisos: lectura en Ventas y envíos. 2. Copia aquí el App ID y la Clave secreta:</div>
            <div className="grid2">
              <div><label className="f">App ID</label><input className="in" value={ml.client_id} onChange={(e) => setMl({ ...ml, client_id: e.target.value })} /></div>
              <div><label className="f">Clave secreta</label><input className="in" type="password" value={ml.client_secret} onChange={(e) => setMl({ ...ml, client_secret: e.target.value })} placeholder={c.mlApp ? "guardada" : ""} /></div>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn sec" onClick={saveMl} disabled={!ml.client_id || !ml.client_secret}>Guardar</button>
              <a className="btn" href="/api/ml/login" style={{ textDecoration: "none", opacity: c.mlApp ? 1 : .5, pointerEvents: c.mlApp ? "auto" : "none" }}>3. Conectar mi cuenta</a>
            </div>
          </>
        )}
      </div>

      <h2>Costos</h2>
      <div className="card">
        <div className="grid2">
          <div><label className="f">Envío estimado por unidad, solo si ML no informa el costo (CLP)</label><input className="in" inputMode="numeric" value={cfg.shipping_per_unit} onChange={(e) => setCfg({ ...cfg, shipping_per_unit: e.target.value })} /></div>
          <div><label className="f">Costo por gramo si no hay rollo con precio</label><input className="in" inputMode="decimal" value={cfg.fallback_cost_per_g} onChange={(e) => setCfg({ ...cfg, fallback_cost_per_g: e.target.value })} /></div>
          <div><label className="f">Packaging por unidad (CLP)</label><input className="in" inputMode="numeric" value={cfg.packaging_per_unit} onChange={(e) => setCfg({ ...cfg, packaging_per_unit: e.target.value })} /></div>
          <div><label className="f">Avisar cuando un rollo baje de (g)</label><input className="in" inputMode="numeric" value={cfg.low_stock_g} onChange={(e) => setCfg({ ...cfg, low_stock_g: e.target.value })} /></div>
        </div>
        <button className="btn sec" style={{ marginTop: 12 }} onClick={saveCfg}>Guardar</button>
        <div className="sub" style={{ marginTop: 8 }}>El costo de filamento de cada venta usa el precio de tus rollos del mismo material y color.</div>
      </div>

      <h2>Seguridad</h2>
      <div className="card row">
        <input className="in grow" inputMode="numeric" type="password" placeholder="Nuevo PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} maxLength={8} />
        <button className="btn sec" onClick={changePin} disabled={pin.length < 4}>Cambiar PIN</button>
      </div>
    </>
  );
}

function Modal({ children, close }) {
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ textAlign: "right", marginBottom: -24 }}><button className="btn sec sm" onClick={close}>✕</button></div>
        {children}
      </div>
    </div>
  );
}


function AgentCard({ st, say }) {
  const [email, setEmail] = useState(st.connections.bambu?.account || "");
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const gen = async () => { try { const r = await api("/api/agent", {}); setKey(r.key); } catch (e) { say(e.message); } };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); say("Copiado. Pégalo en Terminal"); } catch { say("No pude copiar; selecciónalo a mano"); } };
  const step1 = `mkdir -p ~/.geekzone && curl -fsSL ${origin}/bambu-agent.py -o ~/.geekzone/bambu-agent.py && printf '{"app":"${origin}","key":"${key}"}' > ~/.geekzone/config.json && chmod 600 ~/.geekzone/config.json && python3 ~/.geekzone/bambu-agent.py login ${email}`;
  const step2 = `python3 ~/.geekzone/bambu-agent.py login ${email} ${code || "CODIGO"} && python3 ~/.geekzone/bambu-agent.py sync && python3 ~/.geekzone/bambu-agent.py install`;
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <b>Agente en tu computador (Bambu)</b>
      <div className="sub">Bambu bloquea a los servidores como el de esta app. El agente lee tu historial desde tu Mac, con tu propia sesión, y lo envía aquí cada 15 minutos.</div>
      {st.agent && <div className="info" style={{ marginTop: 8 }}>Último envío: {ftime(st.agent.at)}</div>}
      {!key ? <button className="btn" style={{ marginTop: 10 }} onClick={gen}>Preparar instalación</button> : (
        <>
          <label className="f">Correo de tu cuenta Bambu</label>
          <input className="in" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="sub" style={{ marginTop: 8 }}><b>Paso 1.</b> Abre Terminal en tu Mac, pega esto y presiona Enter (te llegará un código al correo):</div>
          <textarea className="in" readOnly rows={4} value={step1} onFocus={(e) => e.target.select()} style={{ fontSize: 12 }} />
          <button className="btn sec sm" onClick={() => copy(step1)}>Copiar paso 1</button>
          <label className="f">Código que llegó</label>
          <input className="in" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} />
          <div className="sub" style={{ marginTop: 8 }}><b>Paso 2.</b> Pega esto en Terminal:</div>
          <textarea className="in" readOnly rows={3} value={step2} onFocus={(e) => e.target.select()} style={{ fontSize: 12 }} />
          <button className="btn sec sm" onClick={() => copy(step2)}>Copiar paso 2</button>
        </>
      )}
    </div>
  );
}
