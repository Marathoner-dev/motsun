import { sharedTaxi } from "@/lib/shared";

/** 열어 둔 화면이 1분마다 묻는 곳. 같은 답을 CDN에서 나눠 주므로 접속자가 늘어도 DB 조회는 늘지 않는다. */
export async function GET() {
  try {
    const { phase, open_at, close_at } = await sharedTaxi();
    return Response.json({ phase, open_at, close_at }, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=10, stale-while-revalidate=20" },
    });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
