import { getTaxi } from "@/lib/dal";

export const dynamic = "force-dynamic";

/** 지금 쓰는 오픈채팅 링크와 참여 코드. 회원이 아니거나 택시 탭이 닫혀 있으면 DB가 null을 준다. */
export async function GET() {
  const { openchat_url: url, openchat_code: code } = await getTaxi();
  return Response.json({ url, code }, { headers: { "Cache-Control": "private, no-store" } });
}
