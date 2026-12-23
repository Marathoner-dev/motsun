import Link from "next/link";
import type { Role, TaxiPhase } from "@/lib/types";
import { ChatLink } from "./chat-link";
import { IntakeBody, INTAKE_TITLE } from "./intake-notice";

export type NoticeProps = {
  phase: TaxiPhase;
  /** "오늘 저녁 8시" */
  opens: string;
  /** 졸업생 가입과 새 지원 제안을 닫아 뒀는지 */
  paused: boolean;
  role: Role | null;
  /** 열려 있는 동안 회원에게만 값이 있다. */
  chatUrl: string | null;
  chatCode: string | null;
};

const BEFORE = "motsun-notice-1223-taxi-before";
const OPEN = "motsun-notice-1223-taxi-open";
/** 총회 개회 뒤 졸업생에게만 한 번 더 띄운다. */
const ALUMNI = "motsun-notice-1223-taxi-alumni";
const INTAKE = "motsun-notice-2026-12-23-2";

/**
 * 지금 보여줄 공지 하나. 팝업과 메인의 공지 카드가 함께 쓴다.
 * keys의 첫 번째로 팝업을 본 적이 있는지 확인하고, 닫을 때는 모두 남긴다.
 */
export function currentNotice(
  { phase, opens, paused, role, chatUrl }: NoticeProps,
): { title: string; keys: string[] } | null {
  if (phase === "before") return { title: `${opens}, 귀가 택시 탭이 열려요`, keys: [BEFORE] };
  if (phase === "open" && role === "alumni") {
    return { title: "선배님, 이제 귀가 택시를 도와주세요", keys: [ALUMNI, `${OPEN}-chat`, OPEN] };
  }
  // 오픈채팅 링크가 나중에 등록되면 한 번 더 알린다.
  if (phase === "open") {
    return { title: "귀가 택시 탭이 열렸어요", keys: chatUrl ? [`${OPEN}-chat`, OPEN] : [OPEN] };
  }
  return paused ? { title: INTAKE_TITLE, keys: [INTAKE] } : null;
}

/** onGo: 팝업에서 다른 화면으로 옮길 때 팝업을 닫는다. */
export function NoticeBody({ phase, paused, role, chatUrl, chatCode, onGo }: NoticeProps & { onGo?: () => void }) {
  if (phase === "before") {
    return (
      <div className="space-y-3">
        <p>막차가 끊긴 뒤 집에 가는 재학생을 위해 준비했어요. 상황에 따라 더 일찍 열릴 수도 있어요.</p>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] text-ink/80">
          <li><strong>재학생</strong>: 방향이 비슷한 친구와 최대 4명까지 모이고, 택시비 지원도 신청할 수 있어요.</li>
          <li>
            <strong>이미 제안을 올린 선배님</strong>: 내 제안 글에서 &ldquo;귀가 택시 자동 수락&rdquo;을 켜 두면{" "}
            택시 탭이 열리는 때부터 바로 매칭돼요. 켜지 않으면 지금처럼 직접 보고 수락해요.
          </li>
          <li>
            {paused
              ? "졸업생 신규 가입과 새 지원 제안은 잠시 닫아 두고 있어요."
              : "졸업생 신규 가입과 새 지원 제안을 다시 열었어요."}
          </li>
        </ul>
        {role && <Link href="/taxi" onClick={onGo} className="btn btn-secondary w-full">택시 탭 미리보기</Link>}
      </div>
    );
  }
  if (phase === "open" && role === "alumni") {
    return (
      <div className="space-y-4">
        <p>총회가 끝나면 집에 가는 재학생의 택시비 신청이 몰릴 수 있어요.</p>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] text-ink/80">
          <li><strong>자동 수락 켜 두기</strong>: 내 제안 금액 안에서 택시비가 필요한 재학생과 바로 매칭돼요.</li>
          <li><strong>직접 고르기</strong>: 지원을 기다리는 재학생을 보고 &lsquo;지원할게요&rsquo;를 눌러요.</li>
        </ul>
        <p className="sub">둘 다 택시 탭에서 할 수 있어요. 이미 켜 두셨다면 그대로 두시면 돼요.</p>
        <div className="space-y-2">
          <Link href="/taxi" onClick={onGo} className="btn btn-primary w-full">택시 탭으로 가기</Link>
          {chatUrl && <ChatLink url={chatUrl} code={chatCode} />}
        </div>
      </div>
    );
  }
  if (phase === "open") {
    return (
      <div className="space-y-4">
        <p>
          {role === "student"
            ? "방향이 비슷한 친구와 최대 4명까지 모여 타고, 택시비 지원도 신청해 보세요."
            : "로그인하면 볼 수 있어요."}
        </p>
        {role && (
          <div className="space-y-2">
            <Link href="/taxi" onClick={onGo} className="btn btn-primary w-full">택시 탭으로 가기</Link>
            {chatUrl && <ChatLink url={chatUrl} code={chatCode} />}
          </div>
        )}
      </div>
    );
  }
  return <IntakeBody />;
}
