import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  applyToPost, cancelMatch, closePost, confirmMatch, rejectApplication, setAutoAccept,
} from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { AnonymousOption } from "@/components/anonymous-option";
import { AutoAccept } from "@/components/auto-accept";
import { PostSummary, Thanks } from "@/components/post-card";
import { ReportForm } from "@/components/report-form";
import { Page } from "@/components/site";
import { Badge, Empty, Field, Notice, PageTitle, Person, Section } from "@/components/ui";
import { getMyMatches, getServiceStatus, getTaxiOffers, requireMember } from "@/lib/dal";
import { isActive, KIND_LABEL, shownAmount, STATUS_LABEL, won } from "@/lib/format";
import { uuid } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import type { MatchedPost, MyMatch, PostCard, TaxiOffer } from "@/lib/types";

export const metadata: Metadata = { title: "글 상세" };

export default async function PostPage({ params }: PageProps<"/posts/[id]">) {
  const me = await requireMember();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  const supabase = await createClient();
  const [status, matches, { data, error }, ridePost, offers] = await Promise.all([
    getServiceStatus(),
    getMyMatches(),
    supabase.rpc("get_post", { p_post_id: id }).maybeSingle<PostCard>(),
    supabase.rpc("is_ride_post", { p_post_id: id }),
    getTaxiOffers(),
  ]);
  // 택시비 지원 신청 글은 방향이 반대라 이 화면이 아니라 택시 탭에서 다룬다.
  if (ridePost.data === true) redirect("/taxi");
  if (error) throw new Error(`get_post: ${error.message}`);
  if (!data) notFound();
  // 매칭 완료 목록에 있는 글이면 마감 안내 대신 매칭된 인원을 보여준다. 확인하지 못해도 상세는 그대로 뜬다.
  const done = data.available
    ? null
    : await supabase.rpc("list_matched_posts", { p_post_id: id }).maybeSingle<MatchedPost>();
  const matched = done?.data?.matched_count;
  // 자동 수락 여부는 작성자에게만 보여준다(본인 글만 직접 조회할 수 있다).
  let autoAccept: boolean | null = null;
  if (data.is_mine && data.kind === "offer" && data.available) {
    const own = await supabase.from("posts").select("auto_accept").eq("id", id)
      .maybeSingle<{ auto_accept: boolean }>();
    if (own.error) throw new Error(`posts: ${own.error.message}`);
    autoAccept = own.data?.auto_accept ?? null;
  }
  const here = matches.filter((m) => m.post_id === id);

  return (
    <Page>
      <PageTitle
        title={`${KIND_LABEL[data.kind]} 글`}
        back={{ href: `/board?tab=${matched ? "matched" : data.kind}`, label: "게시판" }}
      />
      <article className="card"><PostSummary post={data} matched={matched} /></article>
      <div className="mt-4 space-y-4">
        {matched && <Notice tone="green"><Thanks /></Notice>}
        {data.is_mine
          ? <Owner post={data} matches={here} open={status.open} offers={offers.filter((o) => o.id === id)}
              autoAccept={autoAccept} />
          : <Visitor post={data} mine={here[0]} role={me.role} open={status.open} matched={Boolean(matched)}
              alreadyMatched={me.role === "student" && matches.some((m) => isActive(m.status) && m.ride_members === null)} />}
      </div>
      {!data.is_mine && <ReportForm type="post" id={id} />}
    </Page>
  );
}

function Owner({
  post, matches, open, offers, autoAccept,
}: { post: PostCard; matches: MyMatch[]; open: boolean; offers: TaxiOffer[]; autoAccept: boolean | null }) {
  const pending = matches.filter((m) => m.status === "pending");
  const active = matches.filter((m) => isActive(m.status));
  return (
    <div className="space-y-8 pt-4">
      {autoAccept !== null && (
        <Section title={`지원 받기 자동 수락 ${autoAccept ? "켜짐" : "꺼짐"}`} className="">
          <div className="card space-y-4">
            <p>
              {autoAccept
                ? "재학생이 ‘지원 받기’를 누르면 직접 수락하지 않아도 바로 매칭돼요. 글을 보고 보낸 신청은 직접 수락해 주세요."
                : "켜면 재학생이 ‘지원 받기’를 눌렀을 때 직접 수락하지 않아도 바로 매칭돼요."}
            </p>
            <ActionForm
              key={String(autoAccept)} action={setAutoAccept}
              submit={autoAccept ? "자동 수락 끄기" : "자동 수락 켜기"} variant={autoAccept ? "quiet" : "secondary"}
              hidden={{ id: post.id, on: String(!autoAccept) }}
              confirm={autoAccept ? undefined : {
                title: "지원 받기 자동 수락을 켤까요?",
                body: `남은 ${post.slots_left}명까지, 한 명당 최대 ${won(post.amount)}으로 바로 매칭돼요. 매칭되면 재학생의 증빙을 확인한 뒤 직접 송금하게 돼요.\n\n완전 익명을 고르지 않은 글은 매칭된 재학생에게 이름이 보여요. 자동 수락은 언제든 끌 수 있고, 증빙 제출 전까지는 매칭을 취소할 수 있어요.`,
              }}
            />
          </div>
        </Section>
      )}
      {active.length > 0 && (
        <Section title="확정된 매칭" className="">
          <ul className="list">
            {active.map((m) => (
              <li key={m.id}>
                <Link href={`/me/matches/${m.id}`} className="row flex items-center justify-between gap-3">
                  <span><strong className="font-semibold">{m.counterpart_name ?? "탈퇴한 회원"}</strong> · {won(shownAmount(m))}</span>
                  <Badge tone="green">{STATUS_LABEL[m.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(post.available || pending.length > 0) && (
        <Section title={`받은 신청 ${pending.length}건`} className="">
          {pending.length === 0 && <Empty>아직 대기 중인 신청이 없어요.</Empty>}
          <ul className="space-y-3">
            {pending.map((m) => (
              <li key={m.id} className="card space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <Person name={m.counterpart_name} year={m.counterpart_year} school={m.counterpart_school} />
                  <strong className="text-lg leading-snug whitespace-nowrap text-green-10">{won(m.amount)}</strong>
                </div>
                <div className="grid items-end gap-2 sm:grid-cols-2">
                  {open && post.available && (
                    <ActionForm
                      action={confirmMatch} submit="수락하기" hidden={{ id: m.id }} className="space-y-3"
                      confirm={{
                        title: `${won(m.amount)} 매칭을 확정할까요?`,
                        body: post.kind === "request"
                          ? "확정하면 다른 대기 신청은 자동으로 취소돼요. 총회 참석 후 증빙을 제출하면 선배가 직접 송금해요."
                          : "확정하면 이 재학생의 증빙을 확인한 뒤 직접 송금하게 돼요. 증빙 제출 전까지는 취소할 수 있어요.",
                      }}
                    />
                  )}
                  <ActionForm action={rejectApplication} submit="거절하기" variant="quiet" hidden={{ id: m.id }} className="space-y-3" />
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <AutoAccept offers={offers} />
      {post.available && (
        <ActionForm
          action={closePost} submit="글 마감하기" variant="quiet" hidden={{ id: post.id }}
          confirm={{ title: "이 글을 마감할까요?", body: "대기 중인 신청은 취소돼요. 이미 확정된 매칭은 그대로 이어져요." }}
        />
      )}
    </div>
  );
}

function Visitor({
  post, mine, role, open, matched, alreadyMatched,
}: {
  post: PostCard; mine?: MyMatch; role: "student" | "alumni"; open: boolean;
  matched: boolean; alreadyMatched: boolean;
}) {
  if (mine?.status === "pending") {
    return (
      <div className="space-y-4">
        <Notice>
          {won(mine.amount)} 신청을 보냈어요. 글 작성자가 수락하면 매칭이 확정돼요.
          {role === "alumni" && mine.anonymous && " 재학생에게는 ‘익명’으로만 보여요."}
        </Notice>
        <ActionForm action={cancelMatch} submit="신청 취소하기" variant="quiet" hidden={{ id: mine.id }} />
      </div>
    );
  }
  if (mine && isActive(mine.status)) {
    return <Link href={`/me/matches/${mine.id}`} className="btn btn-primary w-full">내 매칭 보기</Link>;
  }
  if (mine?.status === "rejected") return <Notice>작성자가 거절한 신청이에요. 다른 글에 신청해 주세요.</Notice>;
  if (matched) return null;
  if (!post.available) return <Notice>마감된 글이에요.</Notice>;
  if (!open) return null;
  if ((post.kind === "request") !== (role === "alumni")) {
    return (
      <Notice>
        {post.kind === "request" ? "재학생의 요청 글에는 졸업생만 신청할 수 있어요." : "졸업생의 제안 글에는 재학생만 신청할 수 있어요."}
      </Notice>
    );
  }
  if (alreadyMatched) return <Notice>이미 확정된 매칭이 있어요. 여기서는 1회만 받을 수 있고, 귀가 택시비는 ‘택시’ 메뉴에서 따로 1회 받을 수 있어요.</Notice>;

  return post.kind === "request" ? (
    <div className="card">
      <ActionForm action={applyToPost} submit="지원할게요" hidden={{ post_id: post.id }}>
        <Field label="지원할 금액 (원)" htmlFor="amount" hint={`요청 금액 ${won(post.amount)}까지 정할 수 있어요. 실제로 쓴 금액이 더 적으면 그만큼만 송금해요.`}>
          <input id="amount" name="amount" className="input" inputMode="numeric" required defaultValue={post.amount} aria-describedby="amount-hint" />
        </Field>
        <AnonymousOption />
      </ActionForm>
    </div>
  ) : (
    <ActionForm
      action={applyToPost} submit="지원 받을게요" hidden={{ post_id: post.id }}
      confirm={{
        title: `최대 ${won(post.amount)} 지원을 신청할까요?`,
        body: "선배가 수락하면 매칭이 확정돼요. 실제로 쓴 교통비가 더 적으면 쓴 만큼만 받아요.",
      }}
    />
  );
}
