import type { Metadata } from "next";
import Link from "next/link";
import { adminCancelMatch } from "@/actions/admin";
import { sendAutoAcceptMail, sendLetterMail, sendMatchedMail, sendProofAgainMail, sendRestoredMail, sendPendingMail, sendProofMail, sendStudentNudgeMail, sendTestMail } from "@/actions/admin-mail";
import { ActionForm } from "@/components/action-form";
import { StatusBadge } from "@/components/match";
import { Page } from "@/components/site";
import { AccountMark, Badge, Empty, Notice, PageTitle } from "@/components/ui";
import { autoAcceptEmails, getAdminMatches, idleStudentEmails, lastMail, letterPeople, mailKindFor, pendingPeople, proofAgainTargets, type AdminMatch } from "@/lib/admin-matches";
import { requireAdmin } from "@/lib/dal";
import { isActive, KIND_LABEL, kst, STATUS_LABEL, won } from "@/lib/format";
import { MAIL_KEY_SUPPORT } from "@/lib/constants";
import { acceptMail, autoAcceptMail, letterMail, MAIL_LABEL, mailContent, mailReady, pendingMail, studentNudgeMail, type MailKind } from "@/lib/mail";
import type { MatchStatus } from "@/lib/types";

export const metadata: Metadata = { title: "매칭 현황", robots: { index: false } };

const PENDING = [
  { kind: "pending_notice", title: "수락 대기 안내 (신청하고 기다리는 사람)", content: pendingMail },
  { kind: "accept_reminder", title: "수락 요청 안내 (신청을 받은 글쓴이)", content: acceptMail },
] as const;

const LETTERS = [
  { kind: "letter_write", title: "편지 쓰기 안내 (편지를 안 쓴 재학생)", target: "입금 확인까지 끝났고 편지를 안 쓴 재학생" },
  { kind: "letter_arrived", title: "편지 도착 안내 (안 읽은 편지가 있는 선배)", target: "아직 안 읽은 편지가 있는 선배" },
] as const;

const DELAY_MS = 48 * 3600_000;
const GROUPS = {
  active: { label: "진행 중", has: (s: MatchStatus) => isActive(s) || s === "pending" },
  ended: { label: "취소·거절·만료", has: (s: MatchStatus) => !isActive(s) && s !== "pending" },
  all: { label: "전체", has: () => true },
};
const isStatus = (v: string): v is MatchStatus => Object.hasOwn(STATUS_LABEL, v);

/** 지금 누구를 기다리는 단계인지 */
function waitingFor(m: AdminMatch): string {
  switch (m.status) {
    case "pending":
      return m.initiated_by === m.student_id ? "선배의 수락을 기다리는 중" : "재학생의 수락을 기다리는 중";
    case "confirmed":
      return m.reject_reason ? "재학생의 증빙 재제출을 기다리는 중" : "재학생의 증빙 제출을 기다리는 중";
    case "proof_submitted": return "선배의 확인과 송금을 기다리는 중";
    case "paid": return "재학생의 입금 확인을 기다리는 중";
    case "completed": return "모두 끝났어요";
    default: return "끝난 신청이에요";
  }
}

export default async function AdminMatchesPage({ searchParams }: PageProps<"/admin/matches">) {
  await requireAdmin();
  const { show } = await searchParams;
  const view = typeof show === "string" && (Object.hasOwn(GROUPS, show) || isStatus(show)) ? show : "active";
  const [all, offerEmails, idle] = await Promise.all([getAdminMatches(), autoAcceptEmails(), idleStudentEmails()]);
  const has = isStatus(view) ? (s: MatchStatus) => s === view : GROUPS[view as keyof typeof GROUPS].has;
  const rows = all.filter((m) => has(m.status));
  const count = (f: (s: MatchStatus) => boolean) => all.filter((m) => f(m.status)).length;
  const now = new Date().getTime();

  const tabs = [
    ...Object.entries(GROUPS).map(([key, g]) => ({ key, label: g.label, n: count(g.has) })),
    ...(["pending", "confirmed", "proof_submitted", "paid", "completed"] as MatchStatus[])
      .map((s) => ({ key: s as string, label: STATUS_LABEL[s], n: count((x) => x === s) })),
  ];

  return (
    <Page wide>
      <PageTitle title="매칭 현황">
        이름, 학번, 이메일이 보이는 운영자 전용 화면이에요. 캡처하거나 공유하지 마세요.
      </PageTitle>
      <Link href="/admin" className="link inline-flex min-h-11 items-center">관리로</Link>

      <nav aria-label="상태별 보기" className="mt-2 mb-5 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key} href={`/admin/matches?show=${t.key}`} aria-current={t.key === view ? "page" : undefined}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[15px] font-medium ${
              t.key === view ? "border-heritage bg-green-01 text-green-10" : "border-ink/30 bg-white"}`}
          >
            {t.label} <strong className="tabular-nums">{t.n}</strong>
          </Link>
        ))}
      </nav>

      {rows.length === 0 && <Empty>해당하는 매칭이 없어요.</Empty>}
      <ul className="space-y-3">
        {rows.map((m) => (
          <Row
            key={m.id} m={m}
            delayed={m.status === "proof_submitted" && now - Date.parse(m.proof_submitted_at!) > DELAY_MS}
          />
        ))}
      </ul>

      <MailPanel matches={all} offers={offerEmails.length} idle={idle.length} />
    </Page>
  );
}

function Row({ m, delayed }: { m: AdminMatch; delayed: boolean }) {
  const kind = mailKindFor(m);
  const sent = kind && lastMail(m, kind);
  const steps = [
    ["확정", m.confirmed_at], ["증빙", m.proof_submitted_at], ["송금", m.paid_at], ["입금 확인", m.completed_at],
  ] as const;
  const short = m.id.slice(0, 8);
  return (
    <li className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={m.status} />
        <strong className="text-lg">{won(m.final_amount ?? m.amount)}</strong>
        {delayed && <Badge tone="orange">송금 지연</Badge>}
        {m.anonymous && <Badge tone="purple">선배 익명 선택</Badge>}
        <span className="text-[15px]">{waitingFor(m)}</span>
        <code className="ml-auto text-sm text-ink/70">{short}</code>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <PersonBox title="재학생" p={m.student}>
          {m.ride
            ? <p>귀가 택시 · 서울캠퍼스 → {m.ride.region} {m.ride.area}</p>
            : m.post?.region && <p>{m.post.region} 출발 · {m.post.transport.join(", ")}</p>}
        </PersonBox>
        <PersonBox title="선배" p={m.alumni} />
        <div className="rounded-lg bg-beige p-3 text-[15px]">
          <h3 className="mb-1 font-semibold text-green-10">진행 단계</h3>
          <ol className="space-y-0.5">
            <li>✓ 신청 {kst(m.created_at)}{m.post && <span className="text-ink/70"> ({KIND_LABEL[m.post.kind]} 글)</span>}</li>
            {steps.map(([label, at]) => (
              <li key={label} className={at ? undefined : "text-ink/70"}>{at ? `✓ ${label} ${kst(at)}` : `– ${label} 전`}</li>
            ))}
          </ol>
          {m.status === "confirmed" && <p className="mt-1">증빙 기한 {kst(m.dueAt)}</p>}
        </div>
      </div>
      {m.reject_reason && <Notice tone="orange"><strong>반려 사유</strong> {m.reject_reason}</Notice>}

      {(kind || m.status === "confirmed" || m.status === "proof_submitted") && (
        <div className="flex flex-wrap items-start gap-3 border-t border-gray pt-3">
          {kind && (
            <div className="min-w-52 flex-1">
              <p className="mb-2 text-sm text-ink/75">
                {MAIL_LABEL[kind]}: {sent ? `${kst(sent)} 발송` : "아직 안 보냄"}
              </p>
              {mailReady() && (
                <ActionForm
                  action={sendProofMail} submit={sent ? "메일 다시 보내기" : "메일 보내기"} variant="secondary"
                  hidden={{ kind, id: m.id }} className="space-y-3"
                  confirm={{
                    title: "이 매칭에 메일을 보낼까요?",
                    body: `${(kind === "proof_request" ? m.student : m.alumni)?.email}\n${sent ? `${kst(sent)}에 이미 보냈어요.` : MAIL_LABEL[kind]}`,
                  }}
                />
              )}
            </div>
          )}
          {m.status === "confirmed" && m.student?.email && m.alumni?.email && mailReady() && (
            <details className="min-w-52 flex-1">
              <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">매칭 성사 안내 (운영자가 이어 준 경우)</summary>
              <ActionForm
                action={sendMatchedMail} submit="양쪽에 매칭 성사 메일 보내기" variant="secondary" hidden={{ id: m.id }} className="space-y-3"
                confirm={{ title: "재학생과 선배에게 메일을 보낼까요?", body: `${m.student.email}\n${m.alumni.email}\n보낸 뒤에는 되돌릴 수 없어요.` }}
              />
              <ActionForm
                action={sendRestoredMail} submit="재학생에게 매칭 복구 메일 보내기" variant="quiet" hidden={{ id: m.id }} className="mt-3 space-y-3"
                confirm={{ title: "재학생에게 복구 메일을 보낼까요?", body: `${m.student.email}\n취소됐던 매칭을 되살린 경우에만 보내요. 보낸 뒤에는 되돌릴 수 없어요.` }}
              />
            </details>
          )}
          <details className="min-w-52 flex-1">
            <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">강제 취소</summary>
            <ActionForm
              action={adminCancelMatch} submit="이 매칭 강제 취소하기" variant="quiet" hidden={{ id: m.id }} className="space-y-3"
              confirm={{
                title: `${short} 매칭을 강제 취소할까요?`,
                body: "되돌릴 수 없어요. 금액이 한도로 반환되고 제출된 계좌정보가 삭제돼요. 이미 송금했는지 먼저 확인해 주세요.",
              }}
            />
          </details>
        </div>
      )}
    </li>
  );
}

function PersonBox({ title, p, children }: { title: string; p: AdminMatch["student"]; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-beige p-3 text-[15px]">
      <h3 className="mb-1 font-semibold text-green-10">{title}</h3>
      {p?.name ? (
        <>
          <p className="flex flex-wrap items-center gap-2"><strong>{p.name}</strong><AccountMark school={p.school_account} /></p>
          <p>{p.student_no}{p.department && ` · ${p.department}`}{p.grad_year && ` · ${p.grad_year}년 졸업`}</p>
          <p className="break-all">{p.email}</p>
        </>
      ) : <p>탈퇴한 회원</p>}
      {children}
    </div>
  );
}

function MailPanel({ matches, offers, idle }: { matches: AdminMatch[]; offers: number; idle: number }) {
  const ready = mailReady();
  const again = proofAgainTargets(matches).length;
  return (
    <section className="mt-10 space-y-3">
      <h2 className="text-lg font-bold text-green-10">안내 메일</h2>
      <p className="text-[15px] text-ink/75">
        자동으로 나가지 않고, 버튼을 눌렀을 때만 보내요. 같은 단계에서 이미 보낸 매칭은 일괄 발송에서 빠져요.
      </p>
      {!ready && (
        <Notice tone="orange">
          <strong>아직 보낼 수 없어요.</strong> Vercel 환경변수에 RESEND_API_KEY와 MAIL_FROM을 넣고 다시 배포하면 발송 버튼이 나타나요.
          {" "}이메일 키가 없으면 <a className="link" href={MAIL_KEY_SUPPORT.url} target="_blank" rel="noreferrer">{MAIL_KEY_SUPPORT.label}</a>에 연락해 지원받을 수 있어요.
        </Notice>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {PENDING.map(({ kind, title, content }) => {
          const n = Math.min(pendingPeople(matches, kind).length, 100);
          return (
            <div key={kind} className="card space-y-3">
              <h3 className="font-semibold">{title}</h3>
              <p>{kind === "accept_reminder" ? "보낼 대상 (2시간 안에 받은 사람 제외)" : "안 보낸 대상"} <strong>{n}명</strong></p>
              <details>
                <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">내용 미리보기</summary>
                <div className="space-y-3">
                  {(["alumni", "student"] as const).map((role) => (
                    <div key={role} className="rounded-lg bg-beige p-3 text-sm">
                      <p className="font-semibold">{content(role).subject}</p>
                      <p className="mt-2 whitespace-pre-line">{content(role).text}</p>
                    </div>
                  ))}
                </div>
              </details>
              {ready && n > 0 && (
                <ActionForm
                  action={sendPendingMail} submit={`${n}명에게 보내기`} hidden={{ kind }} className="space-y-3"
                  confirm={{ title: `${n}명에게 메일을 보낼까요?`, body: `${title}\n한 사람에게 한 통만 가요. 보낸 뒤에는 되돌릴 수 없어요.` }}
                />
              )}
            </div>
          );
        })}
        <div className="card space-y-3">
          <h3 className="font-semibold">지원 받기 자동 수락 안내 (제안 글을 쓴 선배)</h3>
          <p>자동 수락을 켜지 않은 선배 <strong>{offers}명</strong></p>
          <details>
            <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">내용 미리보기</summary>
            <div className="rounded-lg bg-beige p-3 text-sm">
              <p className="font-semibold">{autoAcceptMail().subject}</p>
              <p className="mt-2 whitespace-pre-line">{autoAcceptMail().text}</p>
            </div>
          </details>
          {ready && offers > 0 && (
            <ActionForm
              action={sendAutoAcceptMail} submit={`${offers}명에게 보내기`} className="space-y-3"
              confirm={{ title: `${offers}명에게 메일을 보낼까요?`, body: "지원 받기 자동 수락 안내\n하루에 한 번만 보낼 수 있어요. 보낸 뒤에는 되돌릴 수 없어요." }}
            />
          )}
        </div>
        <div className="card space-y-3">
          <h3 className="font-semibold">신청 안내 (가입만 하고 신청하지 않은 재학생)</h3>
          <p>글도 신청도 없는 재학생 <strong>{idle}명</strong> (가입 20분 이내 제외)</p>
          <details>
            <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">내용 미리보기</summary>
            <div className="rounded-lg bg-beige p-3 text-sm">
              <p className="font-semibold">{studentNudgeMail().subject}</p>
              <p className="mt-2 whitespace-pre-line">{studentNudgeMail().text}</p>
            </div>
          </details>
          {ready && idle > 0 && (
            <ActionForm
              action={sendStudentNudgeMail} submit={`${idle}명에게 보내기`} className="space-y-3"
              confirm={{ title: `${idle}명에게 메일을 보낼까요?`, body: "신청하지 않은 재학생 안내\n하루에 한 번만 보낼 수 있어요. 보낸 뒤에는 되돌릴 수 없어요." }}
            />
          )}
        </div>
        <div className="card space-y-3">
          <h3 className="font-semibold">증빙 재안내 (증빙 전 재학생 전원)</h3>
          <p>보낼 대상 (30분 안에 받은 사람 제외) <strong>{again}건</strong></p>
          {ready && again > 0 && (
            <ActionForm
              action={sendProofAgainMail} submit={`${again}건 다시 보내기`} className="space-y-3"
              confirm={{ title: `${again}건에 증빙 재안내 메일을 보낼까요?`, body: "이미 안내를 받은 재학생에게도 한 번 더 가요. 보낸 뒤에는 되돌릴 수 없어요." }}
            />
          )}
        </div>
        {LETTERS.map(({ kind, title, target }) => {
          const n = Math.min(letterPeople(matches, kind).length, 100);
          const sample = letterMail(kind, ["매칭번호"]);
          return (
            <div key={kind} className="card space-y-3">
              <h3 className="font-semibold">{title}</h3>
              <p>{target} <strong>{n}명</strong> (이 안내를 받은 사람 제외)</p>
              <details>
                <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">내용 미리보기</summary>
                <div className="rounded-lg bg-beige p-3 text-sm">
                  <p className="font-semibold">{sample.subject}</p>
                  <p className="mt-2 whitespace-pre-line">{sample.text}</p>
                </div>
              </details>
              {ready && n > 0 && (
                <ActionForm
                  action={sendLetterMail} submit={`${n}명에게 보내기`} hidden={{ kind }} className="space-y-3"
                  confirm={{ title: `${n}명에게 메일을 보낼까요?`, body: `${title}\n한 사람에게 한 번만 갈 수 있어요. 보낸 뒤에는 되돌릴 수 없어요.` }}
                />
              )}
            </div>
          );
        })}
        {(["proof_request", "proof_review"] as MailKind[]).map((kind) => {
          const n = matches.filter((m) => mailKindFor(m) === kind && !lastMail(m, kind)).length;
          const sample = mailContent(kind, { matchId: "매칭번호", dueAt: matches[0]?.dueAt ?? new Date().toISOString() });
          return (
            <div key={kind} className="card space-y-3">
              <h3 className="font-semibold">{MAIL_LABEL[kind]}</h3>
              <p>안 보낸 대상 <strong>{n}명</strong></p>
              <details>
                <summary className="min-h-11 content-center text-[15px] font-medium underline underline-offset-4">내용 미리보기</summary>
                <div className="rounded-lg bg-beige p-3 text-sm">
                  <p className="font-semibold">{sample.subject}</p>
                  <p className="mt-2 whitespace-pre-line">{sample.text}</p>
                </div>
              </details>
              {ready && n > 0 && (
                <ActionForm
                  action={sendProofMail} submit={`${Math.min(n, 100)}명에게 보내기`} hidden={{ kind }} className="space-y-3"
                  confirm={{ title: `${Math.min(n, 100)}명에게 메일을 보낼까요?`, body: `${MAIL_LABEL[kind]}\n보낸 뒤에는 되돌릴 수 없어요.` }}
                />
              )}
            </div>
          );
        })}
      </div>
      {ready && <ActionForm action={sendTestMail} submit="나에게 테스트 메일 보내기" variant="quiet" />}
    </section>
  );
}
