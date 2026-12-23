import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

function authorized(header: string | null) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const [a, b] = [Buffer.from(header), Buffer.from(`Bearer ${secret}`)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Vercel Cron용. 화면 조회 때도 만료 처리를 하므로 이 라우트는 보조 수단이다. */
export async function GET(request: NextRequest) {
  if (!authorized(request.headers.get("authorization"))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data, error } = await createAdminClient().rpc("expire_stale_matches");
  if (error) {
    console.error("[motsun] cron expire:", error.message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  return Response.json({ expired: data });
}
