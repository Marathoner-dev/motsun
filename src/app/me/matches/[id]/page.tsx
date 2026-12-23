import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelMatch, confirmReceived, markPaid, rejectProof } from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { Icon } from "@/components/icons";
import { MatchTimeline, nextStep, StatusBadge } from "@/components/match";
import { ReportForm } from "@/components/report-form";
import { Page } from "@/components/site";
import { Badge, Field, Notice, PageTitle, Person } from "@/components/ui";
import { PROOF_KINDS, PROOF_LABELS } from "@/lib/constants";
import { getMyMatches, requireMember } from "@/lib/dal";
import { isActive, shownAmount, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { MyMatch, Payout } from "@/lib/types";
import { AlumniLetter, StudentLetter } from "./letter";
import { ProofForm } from "./proof-form";

export const metadata: Metadata = { title: "매칭 상세" };

export default async function MatchPage({ params }: PageProps<"/me/matches/[id]">) {
  await requireMember();
  const { id } = await params;
  const m = (await getMyMatches()).find((x) => x.id === id);
  if (!m?.confirmed_at) notFound();

  // RLS: 재학생 본인은 항상, 졸업생은 증빙이 제출된 상태에서만 한 행이 나온다.
  const supabase = await createClient();
  const { data: payout, error } = await supabase
    .from("match_payouts")
    .select("bank_name, account_no, account_holder, spent_amount, txn_paths, receipt_paths, attendance_paths")
    .eq("match_id", id)
    .maybeSingle<Payout>();
  if (error) throw new Error(`match_payouts: ${error.message}`);

  const student = m.my_role === "student";
  return (
    <Page>
      <PageTitle title="매칭 상세" back={{ href: "/me", label: "내 활동" }}>{nextStep(m).text}</PageTitle>
      {!student && m.letter && <AlumniLetter match={m} />}
      <section className="card space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-ink/75">{m.status === "confirmed" ? "확정 금액 (최대)" : "최종 지원액"}</p>
            <p className="text-[28px] leading-snug font-extrabold text-green-10">{won(shownAmount(m))}</p>
            {shownAmount(m) < m.amount && (
              <p className="sub">확정 금액 {won(m.amount)} 중 실제 지원 금액이에요.</p>
            )}
          </div>
          <StatusBadge status={m.status} />
        </div>
        <p className="flex flex-wrap items-center gap-x-2 border-t border-gray pt-3">
          <span className="sub">{student ? "선배" : "재학생"}</span>
          <Person name={m.counterpart_name ?? "탈퇴한 회원"} year={m.counterpart_year} school={m.counterpart_school} className="" />
        </p>
        {m.ride_fare !== null && (
          <div className="border-t border-gray pt-3 text-[15px]">
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">귀가 택시</Badge>
              {m.ride_area && <span className="font-medium">{m.ride_area} 방면</span>}
            </p>
            <p className="mt-1 text-ink/75">
              전체 예상 요금 {won(m.ride_fare)} · 함께 탄 인원 {m.ride_members}명
            </p>
          </div>
        )}
        {isActive(m.status) && <MatchTimeline match={m} />}
      </section>

      <div className="mt-4 space-y-4">
        {m.status === "confirmed" && m.reject_reason && (
          <Notice tone="orange"><strong>반려 사유</strong><br />{m.reject_reason}</Notice>
        )}
        {!student && m.anonymous && isActive(m.status) && (
          <Notice>
            <strong>완전 익명으로 지원 중이에요.</strong> 재학생에게는 &lsquo;익명&rsquo;으로만 보여요.
            {(m.status === "confirmed" || m.status === "proof_submitted") &&
              " 송금하면 상대 통장에 내 이름이 찍힐 수 있으니, 은행 앱에서 ‘받는 분 통장 표시’를 ‘익명 선배’처럼 바꾼 뒤 보내 주세요."}
          </Notice>
        )}
        {m.status === "confirmed" && student && <ProofForm matchId={id} amount={m.amount} previous={payout} />}
        {payout && m.status !== "confirmed" && <ProofReview match={m} payout={payout} />}

        {!student && m.status === "proof_submitted" && (
          <>
            <ActionForm
              action={markPaid} submit="송금 완료로 표시하기" hidden={{ id }}
              confirm={{
                title: `${won(m.final_amount!)}을 송금하셨나요?`,
                body: "은행 앱에서 직접 송금을 마친 뒤에 눌러 주세요. 표시한 뒤에는 되돌릴 수 없어요.",
              }}
            />
            <details className="list group">
              <summary className="flex min-h-12 items-center justify-between gap-2 px-4 font-semibold sm:px-5">
                증빙에 문제가 있나요?
                <Icon name="down" className="size-5 text-ink/60 transition-transform group-open:rotate-180" />
              </summary>
              <div className="p-4 sm:p-5">
                <ActionForm action={rejectProof} submit="증빙 반려하기" variant="quiet" hidden={{ id }}>
                  <Field label="반려 사유" htmlFor="reason" hint="재학생에게 그대로 보여요. 48시간 안에 다시 제출할 수 있어요.">
                    <textarea id="reason" name="reason" className="input" rows={3} maxLength={200} required aria-describedby="reason-hint" />
                  </Field>
                </ActionForm>
              </div>
            </details>
          </>
        )}
        {student && m.status === "paid" && (
          <>
            <ActionForm
              action={confirmReceived} submit="입금 확인했어요" hidden={{ id }}
              confirm={{ title: "입금을 확인하셨나요?", body: `내 계좌에 ${won(m.final_amount!)}이 들어왔는지 은행 앱에서 확인한 뒤 눌러 주세요.` }}
            />
            <p className="sub">입금되지 않았다면 누르지 말고 아래 신고로 알려 주세요.</p>
          </>
        )}
        {/* 입금 확인 버튼이 있던 자리라 누르면 바로 편지 카드로 바뀐다. */}
        {student && m.letter && <StudentLetter match={m} />}
        {m.status === "confirmed" && (
          <ActionForm
            action={cancelMatch} submit="매칭 취소하기" variant="quiet" hidden={{ id }}
            confirm={{
              title: "매칭을 취소할까요?",
              body: "취소하면 되돌릴 수 없어요. 신규 매칭이 마감된 뒤에는 다시 매칭할 수 없어요.",
            }}
          />
        )}
      </div>
      <ReportForm type="match" id={id} />
    </Page>
  );
}

function ProofReview({ match: m, payout }: { match: MyMatch; payout: Payout }) {
  const student = m.my_role === "student";
  return (
    <section className="card space-y-5">
      <h2 className="heading">{student ? "제출한 증빙" : "증빙 확인"}</h2>
      <p>실제 사용 금액 <strong>{won(payout.spent_amount)}</strong></p>
      {PROOF_KINDS.map((kind) => {
        const count = payout[`${kind}_paths`].length;
        if (!count) return null;
        return (
          <div key={kind}>
            <h3 className="mb-2 font-semibold">{PROOF_LABELS[kind]}</h3>
            <ul className="grid grid-cols-3 gap-2">
              {Array.from({ length: count }, (_, i) => {
                const src = `/api/proofs/${m.id}/${kind}/${i}`;
                return (
                  <li key={i}>
                    <a href={src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray">
                      {/* 권한 확인 후 60초짜리 주소로 넘어가는 비공개 이미지라 next/image 캐시를 쓰지 않는다. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`${PROOF_LABELS[kind]} ${i + 1}, 크게 보기`} className="aspect-square w-full object-cover" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      <div className="rounded-lg bg-green-01/60 p-4">
        <h3 className="mb-2 font-semibold">{student ? "입금받을 계좌" : "송금할 계좌"}</h3>
        <p className="text-lg font-bold">{payout.bank_name} {payout.account_no}</p>
        <p>예금주 {payout.account_holder}</p>
        {!student && (
          <div className="mt-3 space-y-3">
            <CopyButton text={payout.account_no} label="계좌번호 복사" />
            <p className="text-[15px] text-ink/80">
              예금주가 매칭된 재학생 이름({m.counterpart_name})과 같은지 확인하고, {won(m.final_amount ?? m.amount)}을 직접 송금해 주세요.
              멋선은 송금을 대신하거나 보증하지 않아요.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
