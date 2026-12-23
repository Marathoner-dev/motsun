import "server-only";
import { createHash } from "node:crypto";
import { OPERATOR_CONTACT } from "./constants";
import { kst } from "./format";
import type { Role } from "./types";

/** 안내 메일. 상대 이름, 금액, 계좌, 편지 내용은 본문에 넣지 않는다. */
export type MailKind = "proof_request" | "proof_review";
/** 발송 기록에는 수락 대기 안내도 남는다. */
/** 신청한 사람에게는 pending_notice, 수락할 사람에게는 accept_reminder. */
export type PendingKind = "pending_notice" | "accept_reminder";
/** 편지를 쓸 수 있는 재학생에게는 letter_write, 안 읽은 편지가 있는 졸업생에게는 letter_arrived. */
export type LetterKind = "letter_write" | "letter_arrived";
export type MailLogKind = MailKind | PendingKind | LetterKind;
export type Mail = { to: string; subject: string; text: string };

const KEY = () => process.env.RESEND_API_KEY?.trim() ?? "";
const FROM = () => process.env.MAIL_FROM?.trim() ?? "";
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

export const mailReady = () => Boolean(KEY() && FROM());

export const MAIL_LABEL: Record<MailKind, string> = {
  proof_request: "증빙 제출 안내 (재학생)",
  proof_review: "증빙 확인 안내 (선배)",
};

const FOOTER = `\n\n이 메일은 발신 전용이에요. 문의: ${OPERATOR_CONTACT}\n멋선은 건국대학교, 총학생회와 무관한 개인 비공식 서비스예요.`;

/** 신청을 보내고 수락을 기다리는 사람에게 보내는 안내. 신청이 여러 건이어도 한 통만 간다. */
export function pendingMail(role: Role): Omit<Mail, "to"> {
  const state = "전체 한도가 거의 다 차서, 지금은 수락해도 매칭되지 않을 수 있어요. 매칭된 다른 재학생이 증빙을 내거나 매칭을 취소하면 한도가 다시 열려요.";
  if (role === "alumni") {
    return {
      subject: "[멋선] 보내 주신 지원 신청이 아직 매칭 전이에요",
      text: `안녕하세요, 멋선이에요. 후배를 위해 지원을 신청해 주셔서 감사합니다.\n\n보내 주신 신청은 아직 매칭이 확정되지 않았어요. ${state}\n\n신청은 그대로 유지되고, 한도가 열린 뒤 재학생이 수락하면 확정돼요. 따로 하실 일은 없고, 매칭이 확정되기 전에는 송금하지 않으셔도 돼요.\n\n새 매칭 마감 시각은 멋선 첫 화면에서 볼 수 있어요. 그때까지 확정되지 않으면 이어 드리기 어려워요. 계획이 바뀌었다면 '내 활동'에서 신청을 취소할 수 있어요.\n${SITE}/me${FOOTER}`,
    };
  }
  return {
    subject: "[멋선] 보낸 신청이 아직 매칭 전이에요. 교통비를 쓰기 전에 확인해 주세요",
    text: `안녕하세요, 멋선이에요.\n\n보낸 신청은 아직 매칭이 확정되지 않았어요. ${state}\n\n매칭 전에 쓴 교통비는 지원이 보장되지 않아요. 지금 집에 가신다면 이 점을 꼭 감안해 주세요. 참석 사진과 교통비 영수증은 보관해 두세요.\n\n신청은 그대로 유지되고, 한도가 열린 뒤 선배가 수락하면 확정돼요. 진행 상황은 '내 활동'에서 볼 수 있고, 필요 없어졌다면 취소할 수 있어요.\n${SITE}/me\n\n새 매칭 마감 시각은 멋선 첫 화면에서 볼 수 있어요.${FOOTER}`,
  };
}

/** 신청을 받고 아직 수락하지 않은 글쓴이에게 보내는 안내. 받은 신청이 여러 건이어도 한 통만 간다. */
export function acceptMail(role: Role): Omit<Mail, "to"> {
  const [who, more] = role === "student"
    ? ["선배", "여러 건이 와 있다면 하나만 골라 수락하면 돼요. 재학생은 1명의 선배와만 매칭되고, 하나를 수락하면 나머지 신청은 자동으로 정리돼요."]
    : ["재학생", "수락한 뒤에는 재학생이 올린 증빙을 확인하고 직접 송금해 주세요."];
  return {
    subject: `[멋선] ${who}의 신청이 수락을 기다리고 있어요`,
    text: `안녕하세요, 멋선이에요.\n\n올린 글에 ${who}의 신청이 와 있어요. 수락해야 매칭이 확정돼요. 아래 '내 활동'에서 신청을 확인하고 수락해 주세요.\n${SITE}/me\n\n전체 한도가 거의 차서 수락이 바로 안 될 수 있어요. 그때는 신청을 그대로 두고 조금 뒤 다시 수락해 주세요. 다른 재학생이 증빙을 내거나 매칭을 취소하면 한도가 다시 열려요.\n\n${more}\n\n지원이 더 필요하지 않거나 계획이 바뀌었다면 거절하거나 글을 마감해 주세요. 기다리는 분이 다른 곳에 신청할 수 있어요.${FOOTER}`,
  };
}

/** 지원 받기 자동 수락을 켜지 않은 제안 글 작성자에게 보내는 안내. 글이 여러 개여도 한 통만 간다. */
export function autoAcceptMail(): Omit<Mail, "to"> {
  return {
    subject: "[멋선] 자동 수락을 켜면 재학생과 바로 매칭돼요",
    text: `안녕하세요, 멋선이에요. 후배를 위해 지원 제안 글을 올려 주셔서 감사합니다.\n\n방금 '지원 받기' 기능을 열었어요. 재학생이 교통비만 입력하면 자동 수락을 켠 선배님의 글과 바로 매칭돼요. 아직 켜 둔 글이 적어서, 재학생이 눌러도 매칭되지 않을 수 있어요.\n\n켜는 방법\n1. '내 활동'에서 내 제안 글을 눌러 주세요.\n2. '지원 받기 자동 수락'에서 '자동 수락 켜기'를 눌러 주세요.\n${SITE}/me\n\n켜기 전에 확인해 주세요\n- 재학생을 미리 보고 고를 수 없고, 남은 인원만큼 바로 확정돼요.\n- 재학생이 올린 참석 사진과 교통비 내역을 확인한 뒤 직접 송금해 주세요. 글에 적은 금액 안에서 실제로 쓴 교통비만 보내면 돼요.\n- 완전 익명을 고르지 않은 글은 매칭된 재학생에게 이름이 보여요.\n- 언제든 끌 수 있고, 재학생이 증빙을 내기 전까지는 매칭도 취소할 수 있어요.\n- '귀가 택시 자동 수락'과는 별개라, 이미 켜 두셨어도 따로 켜 주셔야 해요.\n\n켜지 않아도 지금처럼 신청한 재학생을 직접 보고 수락할 수 있어요.${FOOTER}`,
  };
}

/** 가입만 하고 글도 신청도 없는 재학생에게 보내는 안내. */
export function studentNudgeMail(): Omit<Mail, "to"> {
  return {
    subject: "[멋선] 가입은 됐는데 교통비 신청이 아직이에요",
    text: `안녕하세요, 멋선이에요.\n\n가입은 끝났는데 아직 교통비를 신청하지 않으셨어요. 총회에 가는 중이거나 이미 도착했어도 신청할 수 있어요.\n\n신청 방법\n1. 아래 '지원 받기'에서 교통비를 입력해 주세요.\n2. 자동 수락을 켜 둔 선배와 바로 매칭돼요. 글을 쓰거나 수락을 기다리지 않아도 돼요.\n${SITE}/posts/receive\n\n알아 두세요\n- 총회에 오가는 교통비를 1인 최대 5만 원까지, 실제로 쓴 만큼 지원해요. 집에 갈 때 타는 택시비도 돼요.\n- 참석 사진과 교통비 내역을 올리면 선배가 확인하고 직접 송금해요.\n- 신청은 선착순이고, 마감 시각은 멋선 첫 화면에서 볼 수 있어요.\n\n총회에 참석하지 않는다면 이 메일은 넘기셔도 돼요. 안건 찬반과는 무관해요.${FOOTER}`,
  };
}

/** 운영자가 열린 요청 글을 자동 수락 제안이나 선배가 보낸 신청(applied)과 이어 준 뒤 양쪽에 보내는 안내. 상대 이름과 금액은 넣지 않는다. */
export function matchedMail(
  role: Role, { matchId, dueAt, applied }: { matchId: string; dueAt: string; applied: boolean },
): Omit<Mail, "to"> {
  const link = `${SITE}/me/matches/${matchId}`;
  const how = role === "student"
    ? applied ? "올려 주신 지원 요청에 선배가 보낸 지원 신청을 확정해 드렸어요." : "올려 주신 지원 요청을 자동 수락을 켜 둔 선배의 지원 제안과 이어 드렸어요."
    : applied ? "선배님이 재학생의 요청 글에 보내 주신 지원 신청을 확정해 드렸어요." : "선배님이 자동 수락을 켜 두신 지원 제안을 지원을 요청한 재학생과 이어 드렸어요.";
  if (role === "student") {
    return {
      subject: "[멋선] 선배와 매칭됐어요",
      text: `안녕하세요, 멋선이에요.\n\n${how} 따로 수락하지 않아도 매칭이 확정된 상태예요. 확정 금액은 아래 화면에서 확인해 주세요.\n${link}\n\n이제 할 일\n총회에 참석했다면 ${kst(dueAt)}까지 같은 화면에서 증빙을 제출해 주세요. 기한이 지나면 매칭이 만료돼요.\n- 참석 인증 사진 1장 이상 (입장 비표나 현장 사진, 얼굴은 나오지 않아도 돼요)\n- 거래내역이나 영수증·승차권 1장 이상\n- 입금받을 본인 명의 계좌\n\n선배가 증빙을 확인한 뒤 직접 송금해요. 확정 금액 안에서 실제로 쓴 교통비만 지원돼요.\n\n요청 글에 와 있던 다른 신청은 자동으로 정리됐어요. 지원이 필요 없어졌다면 증빙을 내기 전까지 같은 화면에서 취소할 수 있어요.${FOOTER}`,
    };
  }
  return {
    subject: "[멋선] 후배와 매칭됐어요",
    text: `안녕하세요, 멋선이에요. 후배를 위해 마음 써 주셔서 감사합니다.\n\n${how} 따로 수락하지 않아도 매칭이 확정된 상태예요. 확정 금액은 아래 화면에서 확인해 주세요.\n${link}\n\n이제 할 일\n지금 바로 송금하지 않으셔도 돼요. 재학생이 ${kst(dueAt)}까지 참석 사진과 교통비 내역을 올리면, 같은 화면에서 확인한 뒤 직접 송금하고 '송금 완료로 표시하기'를 눌러 주세요.\n\n계획이 바뀌었다면 재학생이 증빙을 내기 전까지 같은 화면에서 취소할 수 있어요.${applied ? "" : " 자동 수락은 제안 글에서 언제든 끌 수 있어요."}${FOOTER}`,
  };
}

/** 선배가 실수로 취소한 매칭을 운영자가 되살린 뒤 재학생에게 보내는 안내. 상대 이름과 금액은 넣지 않는다. */
export function restoredMail({ matchId, dueAt }: { matchId: string; dueAt: string }): Omit<Mail, "to"> {
  return {
    subject: "[멋선] 취소됐던 선배와의 매칭이 다시 확정됐어요",
    text: `안녕하세요, 멋선이에요.\n\n선배가 매칭을 실수로 취소했다며 되살려 달라고 요청해서, 취소됐던 매칭을 같은 금액으로 다시 확정해 드렸어요. 따로 하실 일은 없고, 확정 금액은 아래 화면에서 확인해 주세요.\n${SITE}/me/matches/${matchId}\n\n이제 할 일\n총회에 참석했다면 ${kst(dueAt)}까지 같은 화면에서 증빙을 제출해 주세요. 기한이 지나면 매칭이 만료돼요.\n- 참석 인증 사진 1장 이상 (입장 비표나 현장 사진, 얼굴은 나오지 않아도 돼요)\n- 거래내역이나 영수증·승차권 1장 이상\n- 입금받을 본인 명의 계좌\n\n선배가 증빙을 확인한 뒤 직접 송금해요. 확정 금액 안에서 실제로 쓴 교통비만 지원돼요.\n\n지원이 필요 없어졌다면 증빙을 내기 전까지 같은 화면에서 취소할 수 있어요.${FOOTER}`,
  };
}

export function mailContent(
  kind: MailKind,
  { matchId, dueAt, rejected = false }: { matchId: string; dueAt: string; rejected?: boolean },
): Omit<Mail, "to"> {
  const link = `${SITE}/me/matches/${matchId}`;
  if (kind === "proof_review") {
    return {
      subject: "[멋선] 재학생이 증빙을 올렸어요. 확인해 주세요",
      text: `안녕하세요, 멋선이에요.\n\n매칭된 재학생이 교통비 증빙을 올렸어요. 아래 화면에서 증빙과 계좌를 확인한 뒤 직접 송금하고, '송금 완료로 표시하기'를 눌러 주세요.\n\n${link}\n\n송금은 화면에 표시된 최종 금액만큼만 해 주세요. 증빙에 문제가 있으면 같은 화면에서 사유를 적어 반려할 수 있어요.${FOOTER}`,
    };
  }
  if (rejected) {
    return {
      subject: "[멋선] 증빙을 다시 제출해 주세요",
      text: `안녕하세요, 멋선이에요.\n\n제출한 증빙이 반려됐어요. 아래 화면에서 사유를 확인하고 ${kst(dueAt)}까지 다시 제출해 주세요.\n\n${link}${FOOTER}`,
    };
  }
  return {
    subject: "[멋선] 증빙을 내면 다른 학우가 더 받을 수 있어요",
    text: `안녕하세요, 멋선이에요.\n\n멋선이 이어 줄 수 있는 전체 한도가 거의 다 찼어요. 증빙을 내면 매칭된 금액이 실제로 쓴 금액으로 바뀌고, 남은 차액만큼 다른 재학생이 더 받을 수 있어요. 예를 들어 5만 원에 매칭됐는데 3만 원을 썼다면 2만 원이 다시 열려요.\n\n총회에 참석했고 교통비를 다 썼다면 지금 증빙을 제출해 주세요. 실제로 쓴 교통비는 매칭된 금액 안에서 그대로 받을 수 있어요.\n\n${link}\n\n필요한 것\n- 참석 인증 사진 1장 이상 (입장 비표나 현장 사진, 얼굴은 나오지 않아도 돼요)\n- 거래내역이나 영수증·승차권 1장 이상 (주차비는 주차 영수증이나 결제전표)\n- 입금받을 본인 명의 계좌\n\n집에 가는 교통비까지 이 매칭으로 받을 계획이라면, 도착한 뒤 합쳐서 한 번에 제출해 주세요. 제출 기한은 ${kst(dueAt)}까지이고, 지나면 매칭이 만료돼요.\n\n총회에 참석하지 못했거나 지원이 필요 없어졌다면 같은 화면에서 매칭을 취소해 주세요. 그 금액도 바로 다른 재학생에게 열려요.\n\n이미 제출했다면 이 메일은 넘기셔도 돼요. 주민등록번호가 보이는 이미지는 올리지 마세요.${FOOTER}`,
  };
}

/** 편지 안내. 편지 내용과 상대 이름은 넣지 않는다. 해당하는 매칭이 여러 건이면 한 통에 링크를 모두 넣는다. */
export function letterMail(kind: LetterKind, matchIds: string[]): Omit<Mail, "to"> {
  const links = matchIds.map((id) => `${SITE}/me/matches/${id}`).join("\n");
  if (kind === "letter_arrived") {
    return {
      subject: "[멋선] 후배에게서 편지가 왔어요",
      text: `안녕하세요, 멋선이에요. 후배를 위해 마음 써 주셔서 감사합니다.\n\n지원을 받은 재학생이 선배님께 편지를 남겼어요. 아래 화면에서 읽을 수 있어요.\n${links}\n\n편지는 선배님과 쓴 재학생만 볼 수 있어서 이 메일에는 내용을 적지 않았어요. 답장하지 않으셔도 괜찮아요. 편지에 문제가 있으면 같은 화면의 신고로 알려 주세요.${FOOTER}`,
    };
  }
  return {
    subject: "[멋선] 선배님께 편지를 남길 수 있어요",
    text: `안녕하세요, 멋선이에요.\n\n입금 확인까지 모두 끝났어요. 전하고 싶은 말이 있다면 매칭된 선배님께 편지를 남길 수 있어요.\n${links}\n\n- 매칭마다 한 번만, 500자까지 쓸 수 있어요.\n- 매칭된 선배님께만 보여요. 신고된 편지만 운영자가 확인해요.\n\n꼭 쓰지 않아도 괜찮아요. 쓰지 않아도 지원에는 아무 영향이 없어요.${FOOTER}`,
  };
}

/** 증빙을 아직 내지 않은 재학생에게 한 번 더 부탁하는 안내. 숫자는 보내는 순간의 전체 집계다. */
export function proofAgainMail(
  { matchId, dueAt, waiting, proofs, reopened }: { matchId: string; dueAt: string; waiting: number; proofs: number; reopened: number },
): Omit<Mail, "to"> {
  return {
    subject: "[멋선] 한 번만 더 부탁드려요. 증빙을 내면 한도가 다시 열려요",
    text: `안녕하세요, 멋선이에요. 한 번만 더 간절히 부탁드려요.\n\n전체 한도가 거의 다 차서, 지금 신청 ${waiting}건이 기다리고 있어요. 지금까지 증빙 ${proofs}건 덕분에 ${reopened.toLocaleString("ko-KR")}원이 다시 열렸어요.\n\n총회에 참석했고 교통비를 다 썼다면 지금 증빙을 내 주세요. 안 쓴 금액만큼 다른 학우가 받을 수 있어요. 실제로 쓴 교통비는 매칭된 금액 안에서 그대로 받을 수 있어요.\n\n${SITE}/me/matches/${matchId}\n\n필요한 것\n- 참석 사진 1장 이상 (입장 비표나 현장 사진, 얼굴은 나오지 않아도 돼요)\n- 영수증이나 결제내역 1장 이상\n- 입금받을 본인 명의 계좌\n\n아직 집에 가기 전이고 그 교통비까지 이 매칭으로 받을 계획이라면, 도착한 뒤 합쳐서 한 번에 내 주세요. 제출 기한은 ${kst(dueAt)}까지예요.\n\n지원이 필요 없어졌다면 같은 화면에서 매칭을 취소해 주세요. 그 금액도 바로 다른 학우에게 열려요.\n\n이미 제출했다면 이 메일은 넘기셔도 돼요. 주민등록번호가 보이는 이미지는 올리지 마세요.${FOOTER}`,
  };
}

/**
 * Resend 일괄 발송(한 번에 최대 100통). 하나라도 잘못되면 전체를 보내지 않는다.
 * dedupe가 같으면 24시간 안에 다시 호출해도 한 번만 나간다(버튼을 두 번 누른 경우).
 */
export async function sendMails(mails: Mail[], dedupe: string): Promise<{ ids: string[] } | { error: string }> {
  if (!mailReady()) return { error: "메일 발송 키(RESEND_API_KEY)나 발신 주소(MAIL_FROM)가 아직 설정되지 않았어요." };
  try {
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${KEY()}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `motsun-${createHash("sha256").update(dedupe).digest("hex")}`,
      },
      body: JSON.stringify(mails.map((m) => ({ from: FROM(), to: [m.to], subject: m.subject, text: m.text }))),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      // 응답 본문에는 받는 주소가 들어갈 수 있어 상태 코드만 남긴다.
      console.error("[motsun] mail send failed:", res.status);
      if (res.status === 401 || res.status === 403) return { error: "메일 발송 키나 발신 주소를 확인해 주세요." };
      if (res.status === 429) return { error: "메일 발송 한도에 걸렸어요. 잠시 후 다시 시도하거나 Resend 한도를 확인해 주세요." };
      return { error: `메일을 보내지 못했어요. (${res.status})` };
    }
    const { data } = (await res.json()) as { data: { id: string }[] };
    return { ids: data.map((d) => d.id) };
  } catch {
    console.error("[motsun] mail send failed: network");
    return { error: "발송 결과를 확인하지 못했어요. Resend 발송 기록을 먼저 확인해 주세요." };
  }
}
