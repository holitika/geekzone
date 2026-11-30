import { neon } from "@neondatabase/serverless";

let _sql = null;
let _ready = null;

export function hasDb() {
  return Boolean(process.env.DATABASE_URL);
}

export function sql() {
  if (!_sql) _sql = neon(process.env.DATABASE_URL);
  return _sql;
}

export async function db() {
  const q = sql();
  if (!_ready) _ready = migrate(q).catch((e) => { _ready = null; throw e; });
  await _ready;
  return q;
}

async function migrate(q) {
  await q`CREATE TABLE IF NOT EXISTS spools (
    id SERIAL PRIMARY KEY,
    brand TEXT NOT NULL DEFAULT '',
    material TEXT NOT NULL DEFAULT 'PLA',
    color_name TEXT NOT NULL DEFAULT '',
    color_hex TEXT NOT NULL DEFAULT '#000000',
    initial_g NUMERIC NOT NULL DEFAULT 1000,
    remaining_g NUMERIC NOT NULL DEFAULT 1000,
    price NUMERIC NOT NULL DEFAULT 0,
    in_use BOOLEAN NOT NULL DEFAULT false,
    archived BOOLEAN NOT NULL DEFAULT false,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await q`CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    grams NUMERIC NOT NULL DEFAULT 0,
    minutes NUMERIC NOT NULL DEFAULT 0,
    material TEXT NOT NULL DEFAULT '',
    aliases TEXT NOT NULL DEFAULT '',
    ml_item_ids TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await q`CREATE TABLE IF NOT EXISTS prints (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    device TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ok',
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    minutes NUMERIC NOT NULL DEFAULT 0,
    weight_g NUMERIC NOT NULL DEFAULT 0,
    filaments JSONB NOT NULL DEFAULT '[]',
    kind TEXT NOT NULL DEFAULT 'personal',
    kind_manual BOOLEAN NOT NULL DEFAULT false,
    product_id INTEGER,
    allocations JSONB NOT NULL DEFAULT '[]',
    applied BOOLEAN NOT NULL DEFAULT false,
    needs_review BOOLEAN NOT NULL DEFAULT false,
    cover TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await q`CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    sold_at TIMESTAMPTZ,
    item_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    variation TEXT NOT NULL DEFAULT '',
    qty INTEGER NOT NULL DEFAULT 1,
    unit_price NUMERIC NOT NULL DEFAULT 0,
    sale_fee NUMERIC NOT NULL DEFAULT 0,
    shipping_cost NUMERIC NOT NULL DEFAULT 0,
    product_id INTEGER,
    filament_cost NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'paid',
    packaging_cost NUMERIC NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await q`ALTER TABLE prints ADD COLUMN IF NOT EXISTS estimated BOOLEAN NOT NULL DEFAULT false`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS stock_g NUMERIC NOT NULL DEFAULT 0`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS stock_spool INTEGER`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS packaging_cost NUMERIC NOT NULL DEFAULT 0`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS shipping_estimated BOOLEAN NOT NULL DEFAULT true`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS shipment_id TEXT NOT NULL DEFAULT ''`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'ml'`;
  await q`ALTER TABLE sales ADD COLUMN IF NOT EXISTS shipping_income NUMERIC NOT NULL DEFAULT 0`;
  await q`CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    spent_at DATE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Otros',
    amount NUMERIC NOT NULL DEFAULT 0,
    provider TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await q`CREATE TABLE IF NOT EXISTS ml_billing (
    month TEXT PRIMARY KEY,
    publicidad NUMERIC NOT NULL DEFAULT 0,
    envios NUMERIC NOT NULL DEFAULT 0,
    venta NUMERIC NOT NULL DEFAULT 0,
    mi_pagina NUMERIC NOT NULL DEFAULT 0,
    suscripciones NUMERIC NOT NULL DEFAULT 0,
    otros NUMERIC NOT NULL DEFAULT 0,
    anulaciones NUMERIC NOT NULL DEFAULT 0,
    notas_credito NUMERIC NOT NULL DEFAULT 0,
    total NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pagada'
  )`;
  await q`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value JSONB
  )`;
}

export async function getSetting(key, fallback = null) {
  const q = await db();
  const rows = await q`SELECT value FROM settings WHERE key = ${key}`;
  return rows.length ? rows[0].value : fallback;
}

export async function setSetting(key, value) {
  const q = await db();
  await q`INSERT INTO settings (key, value) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}

export async function delSetting(key) {
  const q = await db();
  await q`DELETE FROM settings WHERE key = ${key}`;
}

export const DEFAULTS = {
  shipping_per_unit: 3900,
  fallback_cost_per_g: 12,
  packaging_per_unit: 350,
  low_stock_g: 150,
};

export async function getConfig() {
  const q = await db();
  const rows = await q`SELECT key, value FROM settings WHERE key IN ('shipping_per_unit','fallback_cost_per_g','low_stock_g','packaging_per_unit')`;
  const cfg = { ...DEFAULTS };
  for (const r of rows) cfg[r.key] = Number(r.value);
  return cfg;
}
