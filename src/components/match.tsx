import { kst, STATUS_LABEL } from "@/lib/format";
import type { MatchStatus, MyMatch } from "@/lib/types";
import { Badge, RouteLine, type Station, type Tone } from "./ui";

const TONE: Record<MatchStatus, Tone> = {
  pending: "blue", confirmed: "green", proof_submitted: "green", paid: "green",
  completed: "solid", rejected: "gray", cancelled: "gray", expired: "gray",
};
export const StatusBadge = ({ status }: { status: MatchStatus }) => (
  <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>
);

export function MatchTimeline({ match: m }: { match: MyMatch }) {
  const steps: { label: string; at: string | null; todo?: string }[] = [
    { label: "매칭 확정", at: m.confirmed_at },
    { label: "증빙 제출", at: m.proof_submitted_at, todo: `${kst(m.proof_due_at)}까지` },
    { label: "선배가 송금", at: m.paid_at },
    { label: "입금 확인", at: m.completed_at },
  ];
  const next = steps.findIndex((s) => !s.at);
  const stations: Station[] = steps.map((s, i) => ({
    label: s.label,
    note: s.at ? kst(s.at) : i === next ? s.todo : undefined,
    state: s.at ? "done" : i === next ? "now" : "todo",
  }));
  return <RouteLine stations={stations} />;
}

/** 지금 내가 할 일. button이 있으면 상세 화면에서 바로 처리할 수 있다. */
export function nextStep(m: MyMatch): { text: string; button?: string } {
  const student = m.my_role === "student";
  switch (m.status) {
    case "confirmed":
      if (m.reject_reason) {
        return student
          ? { text: "선배가 증빙을 반려했어요. 사유를 확인하고 다시 제출해 주세요.", button: "증빙 다시 제출하기" }
          : { text: "재학생이 증빙을 다시 제출하기를 기다리고 있어요." };
      }
      return student
        ? { text: "총회에 참석한 뒤 교통비 증빙을 제출해 주세요.", button: "증빙 제출하기" }
        : { text: "재학생이 총회 참석 후 증빙을 제출할 때까지 기다려 주세요." };
    case "proof_submitted":
      return student
        ? { text: "선배가 증빙을 확인하고 있어요." }
        : { text: "증빙과 계좌를 확인하고 직접 송금해 주세요.", button: "증빙 확인하고 송금하기" };
    case "paid":
      return student
        ? { text: "선배가 송금했다고 표시했어요. 입금됐는지 확인해 주세요.", button: "입금 확인하기" }
        : { text: "재학생의 입금 확인을 기다리고 있어요." };
    case "completed":
      return { text: "지원이 끝났어요. 함께해 주셔서 고마워요." };
    case "expired":
      return { text: "기한 안에 증빙이 제출되지 않아 매칭이 끝났어요." };
    default:
      return { text: "취소된 매칭이에요." };
  }
}
