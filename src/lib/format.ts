import type { MatchStatus, MyMatch, PostKind, Role } from "./types";

export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const kst = (iso: string) => dateTime.format(new Date(iso));

/** datetime-local 입력용 한국 시각 문자열 */
export const kstInput = (iso: string) =>
  new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 16);

export const STATUS_LABEL: Record<MatchStatus, string> = {
  pending: "수락 대기",
  confirmed: "매칭 확정",
  proof_submitted: "증빙 제출",
  paid: "송금 완료",
  completed: "입금 확인",
  rejected: "거절됨",
  cancelled: "취소됨",
  expired: "기한 만료",
};

export const ACTIVE: MatchStatus[] = ["confirmed", "proof_submitted", "paid", "completed"];
export const isActive = (s: MatchStatus) => ACTIVE.includes(s);

/** 화면에 보일 금액. 증빙이 반려돼 다시 낼 때는 확정 금액(최대)을 보여준다. */
export const shownAmount = (m: MyMatch) =>
  m.status === "confirmed" ? m.amount : (m.final_amount ?? m.amount);

export const KIND_LABEL: Record<PostKind, string> = {
  request: "지원 요청",
  offer: "지원 제안",
};
export const ROLE_LABEL: Record<Role, string> = { student: "재학생", alumni: "졸업생" };

export const accountLabel = (school: boolean | null) =>
  school ? "학교 계정 확인" : "자기 신고";

/** 지금 인원으로 나눈 1인 택시비 어림값. 100원 단위로 올린다. */
export const perHead = (fare: number, members: number) =>
  Math.ceil(fare / Math.max(members, 1) / 100) * 100;

const KST_OFFSET = 9 * 3600_000;
const DAY = 24 * 3600_000;
const time = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export const kstTime = (iso: string) => time.format(new Date(iso));

/** "오늘 22:40", "내일 00:30". now는 서버가 준 시각을 기준으로 넘긴다. */
export function departLabel(iso: string, now: number): string {
  const day = (t: number) => Math.floor((t + KST_OFFSET) / DAY);
  const name = { [-1]: "어제", 0: "오늘", 1: "내일" }[day(Date.parse(iso)) - day(now)];
  return name ? `${name} ${kstTime(iso)}` : kst(iso);
}

/** 택시 탭이 열리는 때. "오늘 저녁 8시", 관리자가 시각을 바꾸면 "오늘 22:30"처럼 적는다. */
export function openLabel(iso: string, now: number): string {
  const label = departLabel(iso, now);
  return label === "오늘 20:00" ? "오늘 저녁 8시" : label;
}

const STEP = 10 * 60_000;
/** 지금부터 닫는 시각까지 10분 단위. 길어도 하루까지만 보여준다. */
export function departOptions(now: number, closeAt: string): string[] {
  const options: string[] = [];
  const end = Math.min(Date.parse(closeAt), now + DAY);
  for (let t = Math.ceil(now / STEP) * STEP; t <= end; t += STEP) options.push(new Date(t).toISOString());
  return options;
}
