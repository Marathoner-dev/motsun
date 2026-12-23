export const DISCLAIMER =
  "멋선은 건국대학교 및 건국대학교 총학생회와 무관하게 개인이 운영하는 비공식 서비스입니다. 운영자는 금전을 수령·보관·중개하지 않으며, 지원은 졸업생과 재학생 사이의 직접 송금으로만 이루어집니다.";

export const NEUTRALITY =
  "총회 안건에 대한 찬반·투표 여부와 무관하게, 참석에 실제로 든 교통비만 지원합니다.";

/** 개인정보처리방침이나 동의 문구가 바뀌면 함께 올린다. profiles.consent_version에 저장된다. */
export const CONSENT_VERSION = "2026-12-24 (2차)";
export const TERMS_VERSION = "2026-12-23 (2차)";

export const MAX_PER_PERSON = 50_000;
export const MAX_TOTAL = 9_900_000;

export const REGIONS = [
  "서울", "경기", "인천", "강원", "대전", "세종", "충북", "충남", "대구",
  "경북", "부산", "울산", "경남", "광주", "전북", "전남", "제주",
] as const;

export const TRANSPORTS = [
  "지하철", "시내버스", "시외·고속버스", "기차", "택시", "기타",
] as const;

/** 귀가 택시 방의 정원. DB의 join_ride와 같은 값이다. */
export const RIDE_SEATS = 4;
export const COMPANIONS = { any: "누구나", women: "여학생끼리", men: "남학생끼리" } as const;
export const OPENCHAT_URL = /^https:\/\/open\.kakao\.com\/[A-Za-z0-9/_?=&-]+$/;

export const BANKS = [
  "KB국민은행", "신한은행", "우리은행", "하나은행", "NH농협은행", "IBK기업은행",
  "카카오뱅크", "토스뱅크", "케이뱅크", "SC제일은행", "한국씨티은행", "iM뱅크(대구)",
  "부산은행", "경남은행", "광주은행", "전북은행", "제주은행", "수협은행", "KDB산업은행",
  "우체국", "새마을금고", "신협", "지역농축협", "산림조합", "저축은행",
] as const;

export const REPORT_REASONS = {
  fake: "허위 내용이나 증빙",
  abuse: "욕설·부적절한 표현",
  contact: "개인 연락·만남 요구",
  payment: "송금·입금 문제",
  political: "정당·정치인·정치단체 명의 참여",
  etc: "기타",
} as const;

export const PROOF_KINDS = ["txn", "receipt", "attendance"] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];

export const PROOF_LABELS: Record<ProofKind, string> = {
  txn: "거래내역 캡처",
  receipt: "영수증·승차권",
  attendance: "참석 인증 사진",
};

export const MAX_PROOF_FILES = 3;
export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export const OPERATOR_NAME =
  process.env.NEXT_PUBLIC_OPERATOR_NAME || "운영자 미설정";
export const OPERATOR_CONTACT =
  process.env.NEXT_PUBLIC_OPERATOR_CONTACT || "연락처 미설정";

/** 이메일 서버 API 키가 없는 운영자가 지원을 요청하는 곳. 이용자 문의처(OPERATOR_CONTACT)와 다르다. */
export const MAIL_KEY_SUPPORT = { label: "인스타그램 @ku.motsun", url: "https://www.instagram.com/ku.motsun" };
