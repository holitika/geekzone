import { NextResponse } from "next/server";
import { guarded } from "@/lib/auth";
import { bambuLogin, bambuCode } from "@/lib/bambu";

export const POST = guarded(async (req) => {
  const { action, account, password, code } = await req.json();
  const r = action === "code" ? await bambuCode(account, code) : await bambuLogin(account, password);
  return NextResponse.json(r);
});
