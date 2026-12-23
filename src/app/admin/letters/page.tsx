import type { Metadata } from "next";
import { Page } from "@/components/site";
import { Badge, Empty, PageTitle } from "@/components/ui";
import { requireAdmin } from "@/lib/dal";
import { kst } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Role } from "@/lib/types";

export const metadata: Metadata = { title: "운영팀에게 온 편지", robots: { index: false } };

const LIMIT = 500;
type Row = {
  id: string; body: string; share_ok: boolean; created_at: string;
  author: { name: string | null; student_no: string | null; role: Role } | null;
};

/** 입학연도 두 자리만 보여준다. DB의 private.entry_year와 같은 규칙이다. */
const year = (no: string | null | undefined) => no && `${/^(19|20)/.test(no) ? no.slice(2, 4) : no.slice(0, 2)}학번`;

export default async function AdminLettersPage() {
  await requireAdmin();
  const { data, count, error } = await createAdminClient().from("team_letters")
    .select("id, body, share_ok, created_at, author:profiles!team_letters_author_id_fkey(name, student_no, role)", { count: "exact" })
    .order("created_at", { ascending: false }).limit(LIMIT).returns<Row[]>();
  if (error) throw new Error(`team_letters: ${error.message}`);
  const total = count ?? data.length;
  return (
    <Page>
      <PageTitle title="운영팀에게 온 편지" back={{ href: "/admin", label: "관리" }}>
        모두 {total}통이에요. 공개 동의가 없는 편지는 밖에 옮기지 마세요. 동의한 편지도 이름, 학번, 금액을 빼고 실어야 해요.
      </PageTitle>
      {total > LIMIT && <p className="sub mb-3">최근 {LIMIT}통만 보여요.</p>}
      {data.length === 0 ? <Empty>아직 온 편지가 없어요.</Empty> : (
        <ul className="space-y-3">
          {data.map((l) => (
            <li key={l.id} className="card space-y-3">
              <p className="flex flex-wrap items-center gap-2">
                <strong className="font-semibold">{l.author?.name ?? "이름 없음"}</strong>
                <span className="text-sm text-ink/75">
                  {[year(l.author?.student_no), l.author?.role === "alumni" ? "졸업생" : "재학생"].filter(Boolean).join(" · ")}
                </span>
                <Badge tone={l.share_ok ? "green" : "gray"}>{l.share_ok ? "공개 동의" : "공개 동의 없음"}</Badge>
              </p>
              <p className="whitespace-pre-wrap wrap-anywhere">{l.body}</p>
              <p className="sub">{kst(l.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
