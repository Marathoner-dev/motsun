const CLOSED = "지금은 신규 매칭이 마감되어 진행할 수 없어요. 이미 확정된 매칭은 그대로 이어갈 수 있어요.";

/** DB 함수가 던지는 코드 → 사용자 문구. 누적 금액이나 남은 한도는 드러내지 않는다. */
const MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: "로그인이 필요해요.",
  NOT_ONBOARDED: "가입 정보를 먼저 입력해 주세요.",
  ALREADY_ONBOARDED: "이미 가입이 끝난 계정이에요. 게시판으로 이동해 주세요.",
  CONSENT_REQUIRED: "필수 동의 항목을 모두 확인해 주세요.",
  LOGIN_METHOD_NOT_ALLOWED: "로그아웃한 뒤 재학생은 학교 이메일 인증번호로, 졸업생은 Google로 다시 로그인해 주세요.",
  SCHOOL_ACCOUNT_REQUIRED: "재학생은 @konkuk.ac.kr 이메일로 로그인해야 해요.",
  STUDENT_NO_TAKEN: "이미 가입된 학번이에요. 본인 학번이 맞다면 운영자에게 문의해 주세요.",
  PAUSED: CLOSED,
  MATCH_DEADLINE_PASSED: CLOSED,
  ALUMNI_JOIN_PAUSED: "졸업생 신규 가입을 잠시 닫았어요. 다시 열면 공지할게요.",
  OFFER_PAUSED: "새 지원 제안을 잠시 닫았어요. 재학생이 올린 요청 글에는 신청할 수 있어요.",
  CAP_TOTAL_REACHED: "지금 남은 전체 한도보다 금액이 커요. 다른 학우가 증빙을 내거나 매칭을 취소하면 한도가 다시 열려요. 금액을 줄이거나 잠시 뒤 다시 시도해 주세요.",
  CAP_PER_PERSON: "1인당 지원 가능한 금액을 넘었어요.",
  AMOUNT_TOO_LOW: "1,000원 미만으로는 새로 올리거나 매칭할 수 없어요. 실제 금액으로 다시 올리거나 다른 글을 이용해 주세요.",
  STUDENT_ALREADY_MATCHED: "이미 매칭된 재학생이에요. 기존 지원은 1인 1회만 받을 수 있어요. 귀가 택시비는 택시 메뉴에서 따로 1회 신청할 수 있어요.",
  RIDE_ALREADY_MATCHED: "택시비 지원이 이미 매칭됐어요. 귀가 택시비는 1인 1회만 받을 수 있어요.",
  NO_SLOTS: "지원 가능 인원이 모두 찼어요.",
  NO_OFFER: "지금 바로 매칭할 수 있는 지원 제안이 없어요. 게시판의 지원 제안에 직접 신청하거나 지원 요청 글을 올려 주세요.",
  POST_CLOSED: "마감된 글이에요.",
  ROLE_MISMATCH: "내 역할로는 할 수 없는 작업이에요.",
  OPEN_REQUEST_EXISTS: "이미 올린 요청 글이 있어요. 새로 쓰려면 기존 글을 먼저 마감해 주세요.",
  LIVE_REQUEST_EXISTS: "이미 진행 중인 요청이 있어요. 재학생은 요청 글 1개나 신청 1건만 둘 수 있어요. '내 활동'에서 기존 글을 마감하거나 신청을 취소한 뒤 다시 해 주세요.",
  DUPLICATE_APPLICATION: "이미 신청했거나 거절된 글이에요.",
  DUPLICATE_REPORT: "이미 신고한 내용이에요. 운영자가 확인하고 있어요.",
  INVALID_AMOUNT: "금액을 다시 확인해 주세요.",
  INVALID_INPUT: "입력한 내용을 다시 확인해 주세요.",
  INVALID_PROOF_FILES: "증빙 이미지를 확인할 수 없어요. 이미지를 다시 선택해 주세요.",
  PROOF_DEADLINE_PASSED: "증빙 제출 기한이 지났어요.",
  BAD_STATE: "그사이 상태가 바뀌었어요. 새로고침해서 확인해 주세요.",
  FORBIDDEN: "이 작업을 할 권한이 없어요.",
  NOT_FOUND: "대상을 찾을 수 없어요.",
  TAXI_NOT_OPEN: "귀가 택시는 아직 열리지 않았어요.",
  TAXI_CLOSED: "지금은 귀가 택시를 이용할 수 없어요.",
  RIDE_CONSENT_REQUIRED: "안내를 확인하고 동의해 주세요.",
  ALREADY_IN_RIDE: "이미 들어가 있는 방이 있어요. 다른 방으로 옮기려면 지금 방에서 먼저 나가 주세요.",
  RIDE_FULL: "4명이 모두 모였어요. 다른 방을 찾아 주세요.",
  RIDE_CLOSED: "모집이 끝난 방이에요.",
  RIDE_GONE: "없어진 방이에요. 다른 방을 찾아 주세요.",
  NOT_RIDE_MEMBER: "지금 이 방에 들어가 있지 않아요.",
  INVALID_DEPART_AT: "출발 시각을 다시 골라 주세요. 지난 시각이나 탭이 닫힌 뒤는 고를 수 없어요.",
  RIDE_REQUEST_TAKEN: "이미 다른 선배와 연결됐어요.",
  CHAT_TOO_FAST: "조금만 천천히 보내 주세요.",
  CHAT_FULL: "이 방에서 보낼 수 있는 메시지를 모두 썼어요.",
  LETTER_NOT_READY: "입금 확인까지 끝난 뒤에 편지를 쓸 수 있어요.",
  LETTER_EXISTS: "이미 편지를 보냈어요. 편지는 매칭마다 한 번만 보낼 수 있어요.",
  LETTER_NO_RECIPIENT: "탈퇴한 선배라 편지를 보낼 수 없어요.",
  LETTER_LENGTH: "편지는 1자부터 500자까지 쓸 수 있어요.",
  LETTER_BLOCKED: "주민등록번호, 전화번호, 계좌번호로 보이는 숫자와 이메일, 웹 주소는 적을 수 없어요.",
  LETTER_NOT_REPORTED: "처리되지 않은 신고가 있는 편지만 바꿀 수 있어요.",
  TEAM_LETTER_FULL: "운영팀에게는 5통까지 보낼 수 있어요.",
  INVALID_MESSAGE: "메시지는 200자까지 보낼 수 있고, 주민등록번호로 보이는 숫자는 적을 수 없어요.",
};

export function errorMessage(message: string | undefined): string {
  const known = message && MESSAGES[message];
  if (known) return known;
  console.error("[motsun] unexpected db error:", message);
  return "처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
}
