import type { Metadata } from "next";
import Link from "next/link";
import { PostLink, Thanks } from "@/components/post-card";
import { Page } from "@/components/site";
import { StatsBoard } from "@/components/stats-board";
import { TaxiBanner } from "@/components/taxi-banner";
import { Empty, Notice } from "@/components/ui";
import { getIntakePaused, getPublicStats, getServiceStatus, requireMember } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { MatchedPost, PostCard } from "@/lib/types";

export const metadata: Metadata = { title: "게시판" };

const PAGE_SIZE = 20;
const TABS = {
  offer: {
    label: "지원 제안",
    note: "졸업생이 올린 글이에요. 재학생이 신청할 수 있어요.",
    empty: "아직 올라온 지원 제안이 없어요.",
  },
  request: {
    label: "지원 요청",
    note: "재학생이 올린 글이에요. 졸업생이 신청할 수 있어요.",
    empty: "아직 올라온 지원 요청이 없어요.",
  },
  matched: {
    label: "매칭 완료",
    note: <Thanks />,
    empty: "아직 매칭이 끝난 글이 없어요.",
  },
};
type Tab = keyof typeof TABS;
const isTab = (v: unknown): v is Tab => typeof v === "string" && Object.hasOwn(TABS, v);

export default async function BoardPage({ searchParams }: PageProps<"/board">) {
  const me = await requireMember();
  const { tab: tabParam, page: pageParam } = await searchParams;
  // 처음 들어오면 내가 신청할 수 있는 상대 글을 먼저 보여준다.
  const tab: Tab = isTab(tabParam) ? tabParam : me.role === "alumni" ? "request" : "offer";
  const page = Math.min(Math.max(Number.parseInt(String(pageParam)) || 1, 1), 500);

  const supabase = await createClient();
  const range = { p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE };
  const [status, stats, intakePaused, { data, error }] = await Promise.all([
    getServiceStatus(),
    getPublicStats(),
    getIntakePaused(),
    tab === "matched"
      ? supabase.rpc("list_matched_posts", range)
      : supabase.rpc("list_posts", { p_kind: tab, ...range }),
  ]);
  if (error) throw new Error(`board ${tab}: ${error.message}`);
  const posts = (data as (PostCard & Partial<MatchedPost>)[]).slice(0, PAGE_SIZE);
  const hasNext = data.length > PAGE_SIZE;
  const canWrite = status.open && !(me.role === "alumni" && intakePaused);
  const mineIsHere = tab === (me.role === "student" ? "request" : "offer");

  return (
    <Page>
      <h1 className="sr-only">게시판</h1>
      <TaxiBanner role={me.role} />
      <StatsBoard stats={stats} open={status.open} className="mb-3" />
      {status.open && !canWrite && (
        <Notice>새 지원 제안은 잠시 닫았어요. 재학생이 올린 <strong>지원 요청</strong> 글에는 지금도 신청할 수 있어요.</Notice>
      )}
      {canWrite && (me.role === "student" ? (
        <div className="space-y-2">
          <Link href="/posts/receive" className="btn btn-primary w-full">지원 받기</Link>
          <Link href="/posts/new" className="btn btn-secondary w-full">지원 요청 글쓰기</Link>
        </div>
      ) : (
        <Link href="/posts/new" className="btn btn-primary w-full">지원 제안 글쓰기</Link>
      ))}
      <nav aria-label="글 종류" className="mt-3 grid grid-cols-3 border-b border-ink/20">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={`/board?tab=${t}`}
            scroll={false}
            aria-current={t === tab ? "page" : undefined}
            className={`-mb-px flex min-h-12 items-center justify-center border-b-[3px] transition-colors ${
              t === tab ? "border-heritage font-bold text-green-10" : "border-transparent font-medium text-ink/75 hover:text-green-10"
            }`}
          >
            {TABS[t].label}
          </Link>
        ))}
      </nav>
      <p className="sub my-3">{TABS[tab].note}</p>
      {posts.length === 0 ? (
        <Empty>
          {TABS[tab].empty}
          {canWrite && mineIsHere && <><br />첫 글을 남겨 보세요.</>}
        </Empty>
      ) : (
        <ul className="list">
          {posts.map((p) => <li key={p.id}><PostLink post={p} matched={p.matched_count} /></li>)}
        </ul>
      )}
      {(page > 1 || hasNext) && (
        <nav aria-label="페이지" className="mt-5 grid grid-cols-2 gap-3">
          {page > 1 ? <Link className="btn btn-quiet" href={`/board?tab=${tab}&page=${page - 1}`}>이전</Link> : <span />}
          {hasNext && <Link className="btn btn-quiet" href={`/board?tab=${tab}&page=${page + 1}`}>다음</Link>}
        </nav>
      )}
    </Page>
  );
}
