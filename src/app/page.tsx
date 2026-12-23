import Link from "next/link";
import type { ReactNode } from "react";
import { LoginOptions } from "@/components/login-button";
import { Page } from "@/components/site";
import { StatsBoard } from "@/components/stats-board";
import { TeamLetter } from "@/components/team-letter";
import { currentNotice, NoticeBody } from "@/components/taxi-notice";
import { Badge, Disclaimer, Logo, Notice, RouteLine, Section } from "@/components/ui";
import { getIntakePaused, getPublicStats, getRole, getServiceStatus, getTaxi, getUser } from "@/lib/dal";
import { isConfigured } from "@/lib/env";
import { kst, openLabel } from "@/lib/format";

const STEPS = [
  { label: "가입", note: "재학생은 건국대 이메일 인증번호로, 졸업생은 Google 계정으로 로그인하고 이름, 학번, 학과를 입력해요." },
  { label: "글쓰기 또는 신청", note: "재학생은 지원 요청을, 졸업생은 지원 제안을 올려요. 상대 글에 바로 신청해도 돼요." },
  { label: "매칭 확정", note: "글 작성자가 신청을 수락하면 선착순으로 확정돼요." },
  { label: "참석 후 증빙 제출", note: "재학생이 교통비 내역과 참석 사진, 입금받을 계좌를 올려요." },
  { label: "선배가 직접 송금", note: "졸업생이 증빙을 확인하고 재학생 계좌로 바로 보내요." },
];

const PRINCIPLES = [
  { title: "운영자는 돈을 만지지 않아요", body: "받지도, 보관하지도, 중개하지도 않아요. 졸업생이 재학생 계좌로 직접 송금해요." },
  { title: "1인 최대 5만 원, 선착순", body: "매칭이 확정되는 순서대로 한도를 적용하고, 한도에 닿으면 신규 매칭을 닫아요." },
  { title: "찬반과 무관한 교통비 실비", body: "총회 안건에 대한 찬반이나 투표 여부를 묻지 않아요. 참석에 실제로 든 교통비만 지원해요." },
  { title: "총학생회·학교와 무관", body: "건국대학교나 총학생회가 아닌 개인이 운영하는 비공식 서비스예요." },
];

export default async function Home({ searchParams }: PageProps<"/">) {
  const [{ login }, user, status, stats, paused, taxi, role] = await Promise.all([
    searchParams, getUser(), getServiceStatus(), getPublicStats(), getIntakePaused(), getTaxi(), getRole(),
  ]);
  const noticeProps = {
    phase: taxi.phase, opens: openLabel(taxi.open_at, Date.parse(taxi.server_now)),
    paused, role, chatUrl: taxi.openchat_url, chatCode: taxi.openchat_code,
  };
  const notice = currentNotice(noticeProps);
  const event: [string, ReactNode][] = [
    ["학생총회", "12월 23일 (수) 14:00"],
    ["장소", "건국대 서울캠퍼스 노천극장"],
    ["매칭 마감", status.open
      ? status.matchDeadline ? `${kst(status.matchDeadline)}까지, 선착순` : "선착순"
      : <Badge key="closed" tone="orange">마감</Badge>],
  ];

  return (
    <Page>
      <section>
        <h1><Logo variant="hero" /></h1>
        <p className="mt-3 text-2xl leading-snug font-extrabold tracking-tight text-green-10 sm:text-3xl">멋진 선배가 되자</p>
        <p className="mt-1 text-[15px] text-ink/80 sm:text-base">
          학생총회에 오는 재학생의 교통비를 졸업생이 1:1로 직접 지원하도록 이어 드려요.
        </p>

        <StatsBoard stats={stats} open={status.open} className="mt-4" />

        <dl className="mt-2.5 space-y-0.5 rounded-xl bg-green-01 px-4 py-3 text-[15px] text-green-10 sm:px-5 sm:py-4">
          {event.map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-3">
              <dt className="w-16 shrink-0 text-sm">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4">
          {login === "failed" && !user && (
            <div className="mb-3"><Notice tone="orange">로그인을 마치지 못했어요. 다시 시도해 주세요.</Notice></div>
          )}
          {!isConfigured ? (
            <Notice>서비스를 준비하고 있어요. 곧 로그인할 수 있어요.</Notice>
          ) : user ? (
            <Link href="/board" className="btn btn-primary w-full">게시판으로 가기</Link>
          ) : (
            <LoginOptions />
          )}
        </div>
      </section>

      <TeamLetter />

      {notice && (
        <section aria-labelledby="site-notice" className="card mt-8 border-heritage">
          <h2 id="site-notice" className="mb-1.5 font-bold text-heritage">공지 · {notice.title}</h2>
          <NoticeBody {...noticeProps} />
        </section>
      )}

      <section aria-labelledby="notice" className="card mt-8 border-heritage">
        <h2 id="notice" className="mb-1.5 font-bold text-heritage">서비스 고지</h2>
        <Disclaimer />
      </section>

      <Section title="이렇게 진행돼요">
        <div className="card">
          <RouteLine stations={STEPS.map((s) => ({ ...s, state: "done" }))} />
        </div>
      </Section>

      <Section title="꼭 지키는 원칙">
        <ul className="list">
          {PRINCIPLES.map((p) => (
            <li key={p.title} className="row">
              <h3 className="font-bold">{p.title}</h3>
              <p className="sub mt-0.5">{p.body}</p>
            </li>
          ))}
        </ul>
        <p className="sub">
          학생총회 참석을 위한 이동만 대상이에요. 같은 날 열리는 신촌 집회 등 외부 집회 교통비는 지원하지 않아요.
        </p>
      </Section>
    </Page>
  );
}
