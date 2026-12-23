import type { Metadata } from "next";
import Link from "next/link";
import { cancelMatch } from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { AutoAccept } from "@/components/auto-accept";
import { Icon } from "@/components/icons";
import { MatchTimeline, nextStep, StatusBadge } from "@/components/match";
import { Page } from "@/components/site";
import { AccountMark, Badge, Empty, PageTitle, Section } from "@/components/ui";
import { getMyMatches, getTaxiOffers, requireMember } from "@/lib/dal";
import { isActive, kst, KIND_LABEL, ROLE_LABEL, shownAmount, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { MyPost } from "@/lib/types";

export const metadata: Metadata = { title: "내 활동" };

export default async function MePage() {
  const me = await requireMember();
  const supabase = await createClient();
  const [matches, offers, { data: posts, error }] = await Promise.all([
    getMyMatches(),
    getTaxiOffers(),
    supabase
      .from("posts")
      .select("id, kind, region, amount, slots, slots_left, status, created_at, ride_id, taxi_auto_accept, auto_accept")
      .eq("author_id", me.id)
      .order("created_at", { ascending: false })
      .returns<MyPost[]>(),
  ]);
  if (error) throw new Error(`posts: ${error.message}`);

  // confirmed_at이 있으면 한 번이라도 확정된 매칭, 없으면 신청 단계에서 끝난 건이다.
  const confirmed = matches.filter((m) => m.confirmed_at);
  const mine = [...confirmed].sort((a, b) => Number(isActive(b.status)) - Number(isActive(a.status)));
  const sent = matches.filter((m) => m.initiated_by_me && !m.confirmed_at);
  const received = (postId: string) =>
    matches.filter((m) => m.post_id === postId && m.status === "pending").length;

  return (
    <Page>
      <PageTitle title="내 활동" />
      <div className="card">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="text-lg">{me.name}</strong>
          <Badge tone="blue">{ROLE_LABEL[me.role]}</Badge>
          <AccountMark school={me.school_account} />
        </p>
        <p className="sub mt-0.5">
          학번 {me.student_no}{me.department && ` · ${me.department}`}
        </p>
      </div>

      <Section title="내 매칭">
        {mine.length === 0 && <Empty>아직 확정된 매칭이 없어요.</Empty>}
        <ul className="space-y-3">
          {mine.map((m) => {
            const step = nextStep(m);
            return (
              <li key={m.id} className="card space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-ink/75">
                      {m.my_role === "student" ? "지원해 주는 선배" : "지원받는 재학생"} · {m.counterpart_name ?? "탈퇴한 회원"}
                    </p>
                    <p className="mt-0.5 text-[22px] leading-snug font-extrabold text-green-10">{won(shownAmount(m))}</p>
                    {m.ride_members !== null && <Badge tone="blue">귀가 택시</Badge>}
                  </div>
                  <StatusBadge status={m.status} />
                </div>
                {isActive(m.status) && <MatchTimeline match={m} />}
                <div className="space-y-1.5">
                  <p className="font-medium">{step.text}</p>
                  {m.letter === "write" && <Badge tone="blue">편지를 쓸 수 있어요</Badge>}
                  {m.letter === "new" && <Badge tone="green">편지가 도착했어요</Badge>}
                </div>
                <Link
                  href={`/me/matches/${m.id}${m.letter === "write" ? "#letter" : ""}`}
                  className={`btn w-full ${step.button ? "btn-primary" : "btn-quiet"}`}
                >
                  {step.button ?? "자세히 보기"}
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="내 신청">
        {sent.length === 0 ? <Empty>보낸 신청이 없어요.</Empty> : (
          <ul className="list">
            {sent.map((m) => (
              <li key={m.id} className="row space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p>
                    <strong className="font-semibold">{m.counterpart_name ?? "탈퇴한 회원"}</strong> · {won(m.amount)}
                    <span className="block text-sm text-ink/75">{kst(m.created_at)}</span>
                  </p>
                  <StatusBadge status={m.status} />
                </div>
                {m.status === "pending" && (
                  <>
                    {m.post_id && <Link href={`/posts/${m.post_id}`} className="link inline-flex min-h-11 items-center">글 보기</Link>}
                    <ActionForm action={cancelMatch} submit="신청 취소하기" variant="quiet" hidden={{ id: m.id }} className="space-y-3" />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <AutoAccept offers={offers} className="mt-10" />

      <Section title="내 글">
        {posts.length === 0 ? (
          <Empty>
            올린 글이 없어요.<br />
            <Link href="/posts/new" className="link inline-flex min-h-11 items-center px-3">글쓰기</Link>
          </Empty>
        ) : (
          <ul className="list">
            {posts.map((p) => {
              const waiting = received(p.id);
              return (
                <li key={p.id}>
                  <Link href={p.ride_id ? `/taxi/${p.ride_id}` : `/posts/${p.id}`} className="row flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <strong className="font-semibold">{p.ride_id ? "택시비 지원 신청" : KIND_LABEL[p.kind]}</strong> · {won(p.amount)}
                      <span className="block text-sm text-ink/75">
                        {p.ride_id
                          ? `서울캠퍼스 → ${p.region}`
                          : p.kind === "request" ? p.region : `${p.slots}명 중 ${p.slots_left}명 남음`} · {kst(p.created_at)}
                        {p.kind === "offer" && p.status === "open" && p.slots_left > 0 && ` · 지원 받기 자동 수락 ${p.auto_accept ? "켜짐" : "꺼짐"}`}
                      </span>
                    </span>
                    {waiting > 0
                      ? <Badge tone="orange">신청 {waiting}건</Badge>
                      : <Badge tone={p.status === "open" && p.slots_left > 0 ? "green" : "gray"}>
                          {p.status === "closed" ? "마감" : p.slots_left > 0 ? "올라감" : "매칭됨"}
                        </Badge>}
                    <Icon name="right" className="-mr-1 size-5 text-ink/60" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </Page>
  );
}
