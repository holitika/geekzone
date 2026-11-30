import { NextResponse } from "next/server";
import { db, getSetting, getConfig } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => {
  const q = await db();
  const [spools, products, prints, sales, expenses, billing, cfg, bambu, mlApp, mlTokens, lastSync, agent] = await Promise.all([
    q`SELECT * FROM spools ORDER BY archived, in_use DESC, material, color_name`,
    q`SELECT * FROM products ORDER BY name`,
    q`SELECT * FROM prints ORDER BY COALESCE(started_at, created_at) DESC LIMIT 150`,
    q`SELECT * FROM sales ORDER BY sold_at DESC LIMIT 2000`,
    q`SELECT * FROM expenses ORDER BY spent_at DESC`,
    q`SELECT * FROM ml_billing ORDER BY month DESC`,
    getConfig(),
    getSetting("bambu"),
    getSetting("ml_app"),
    getSetting("ml_tokens"),
    getSetting("last_sync"),
    getSetting("bambu_agent"),
  ]);
  return NextResponse.json({
    spools, products, prints, sales, expenses, billing, cfg, lastSync, agent: agent ? { at: agent.at, nuevas: agent.nuevas } : null,
    connections: {
      bambu: bambu?.accessToken ? { account: bambu.account } : null,
      mlApp: mlApp?.client_id ? { client_id: mlApp.client_id } : null,
      ml: mlTokens?.access_token ? { user_id: mlTokens.user_id } : null,
    },
  });
});
