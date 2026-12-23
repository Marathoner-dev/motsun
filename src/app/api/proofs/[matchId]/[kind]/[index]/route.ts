import { PROOF_KINDS, type ProofKind } from "@/lib/constants";
import { getProfile } from "@/lib/dal";
import { uuid } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const notFound = () => new Response("Not found", { status: 404 });

/** 권한을 확인한 뒤 60초짜리 signed URL로 넘긴다. 이미지마다, 요청마다 다시 확인한다. */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ matchId: string; kind: string; index: string }> },
) {
  const { matchId, kind, index } = await params;
  if (!uuid.safeParse(matchId).success || !PROOF_KINDS.includes(kind as ProofKind) || !/^[0-2]$/.test(index)) {
    return notFound();
  }
  if (!(await getProfile())) return notFound();

  // 사용자 권한으로 조회한다. RLS가 재학생 본인과 증빙 제출 이후의 매칭 졸업생만 통과시킨다.
  const supabase = await createClient();
  const { data } = await supabase
    .from("match_payouts")
    .select("txn_paths, receipt_paths, attendance_paths")
    .eq("match_id", matchId)
    .maybeSingle();
  const path = data?.[`${kind as ProofKind}_paths`]?.[Number(index)];
  if (!path) return notFound();

  const { data: signed, error } = await createAdminClient()
    .storage.from("proofs").createSignedUrl(path, 60);
  if (error) return notFound();
  return new Response(null, {
    status: 302,
    headers: { Location: signed.signedUrl, "Cache-Control": "private, no-store" },
  });
}
