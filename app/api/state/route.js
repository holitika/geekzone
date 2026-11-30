import { NextResponse } from "next/server";
import { db, getSetting, getConfig } from "@/lib/db";
import { guarded } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => {
  const q = await db();
  const [spools, products, prints, sales, cfg, bambu, mlApp, mlTokens, lastSync] = await Promise.all([
    q`SELECT * FROM spools ORDER BY archived, in_use DESC, material, color_name`,
    q`SELECT * FROM products ORDER BY name`,
    q`SELECT * FROM prints ORDER BY COALESCE(started_at, created_at) DESC LIMIT 150`,
    q`SELECT * FROM sales ORDER BY sold_at DESC LIMIT 300`,
    getConfig(),
    getSetting("bambu"),
    getSetting("ml_app"),
    getSetting("ml_tokens"),
    getSetting("last_sync"),
  ]);
  return NextResponse.json({
    spools, products, prints, sales, cfg, lastSync,
    connections: {
      bambu: bambu?.accessToken ? { account: bambu.account } : null,
      mlApp: mlApp?.client_id ? { client_id: mlApp.client_id } : null,
      ml: mlTokens?.access_token ? { user_id: mlTokens.user_id } : null,
    },
  });
});
