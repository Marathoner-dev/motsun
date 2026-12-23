import { z } from "zod";
import {
  BANKS, COMPANIONS, MAX_PER_PERSON, MAX_PROOF_FILES, MAX_TOTAL, OPENCHAT_URL, REGIONS,
  REPORT_REASONS, TRANSPORTS,
} from "./constants";
import { letterIssue, letterText } from "./letter";

export const uuid = z.uuid("잘못된 요청이에요.");

// 별도 문구가 없는 오류도 한국어로 나오게 한다.
z.config(z.locales.ko());

const RRN = /\d{6}[ -]?[1-4]\d{6}/;
const freeText = (max: number) =>
  z.string().trim().max(max, `${max}자 이내로 적어 주세요.`)
    .refine((v) => !RRN.test(v), "주민등록번호로 보이는 숫자는 적을 수 없어요.");

/** 새 글과 새 매칭의 최소 금액. DB의 0024 트리거와 같은 값이다. */
const MIN_AMOUNT = 1000;

const wonInput = (label: string, max: number, min = 1) =>
  z.string().trim().transform((v) => v.replaceAll(",", ""))
    .pipe(z.string().regex(/^\d+$/, `${label}: 숫자로 입력해 주세요.`))
    .transform(Number)
    .pipe(z.number().min(min, `${label}: ${min.toLocaleString("ko-KR")}원 이상, 실제 금액으로 입력해 주세요.`)
      .max(max, `${label}: ${max.toLocaleString("ko-KR")}원까지 입력할 수 있어요.`));

const agreed = (label: string) => z.literal("on", `[필수] ${label}에 동의해 주세요.`);

export const onboardingSchema = z.object({
  name: z.string().trim().min(2, "이름을 입력해 주세요.").max(20, "이름은 20자 이내로 적어 주세요."),
  student_no: z.string().trim().regex(/^\d{6,9}$/, "학번을 숫자로만 입력해 주세요. 재학생은 9자리, 졸업생은 6~9자리예요."),
  department: z.string().trim().min(1, "학과를 입력해 주세요.").max(40, "학과는 40자 이내로 적어 주세요."),
  grad_year: z.string().trim().regex(/^((19|20)\d{2})?$/, "졸업연도를 네 자리로 입력해 주세요.")
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (v >= 1946 && v <= 2027), "졸업연도를 다시 확인해 주세요."),
  consent_privacy: agreed("개인정보 수집·이용"),
  consent_sensitive: agreed("민감정보 처리"),
  consent_third_party: agreed("매칭 상대방에게 정보 제공"),
  consent_terms: agreed("이용약관과 비공식 서비스 고지"),
});

export const requestSchema = z.object({
  region: z.enum(REGIONS, "출발 지역을 선택해 주세요."),
  transport: z.array(z.enum(TRANSPORTS)).min(1, "이동 수단을 하나 이상 선택해 주세요."),
  amount: wonInput("예상 실비", MAX_PER_PERSON, MIN_AMOUNT),
  message: freeText(200),
});

export const offerSchema = z.object({
  amount: wonInput("1인당 지원 금액", MAX_PER_PERSON, MIN_AMOUNT),
  slots: z.coerce.number("인원을 입력해 주세요.").int("인원을 정수로 입력해 주세요.")
    .min(1, "인원은 1명 이상이어야 해요.").max(20, "인원은 20명까지 가능해요."),
  message: freeText(200),
});

export const applySchema = z.object({
  post_id: uuid,
  amount: wonInput("지원 금액", MAX_PER_PERSON, MIN_AMOUNT).optional(),
});

// 1인 한도보다 많이 써도 입력할 수 있다. 지원액은 DB가 한도까지 자른다.
export const receiveSchema = z.object({ amount: wonInput("교통비 실비", 1_000_000, MIN_AMOUNT) });

const paths = z.array(z.string().max(100)).max(MAX_PROOF_FILES, `이미지는 항목별 ${MAX_PROOF_FILES}장까지예요.`);
export const proofSchema = z.object({
  match_id: uuid,
  spent: wonInput("실제 사용 금액", 1_000_000),
  bank: z.enum(BANKS, "은행을 선택해 주세요."),
  account_no: z.string().trim().transform((v) => v.replace(/[ -]/g, ""))
    .pipe(z.string().regex(/^\d{8,16}$/, "계좌번호를 숫자 8~16자리로 입력해 주세요.")),
  account_holder: z.string().trim().min(2, "예금주를 입력해 주세요.").max(20, "예금주를 다시 확인해 주세요."),
  txn: paths,
  receipt: paths,
  attendance: paths.min(1, "참석 인증 사진을 1장 이상 올려 주세요."),
}).refine((v) => v.txn.length + v.receipt.length > 0,
  "거래내역이나 영수증·승차권 이미지를 1장 이상 올려 주세요.");

export const rejectProofSchema = z.object({
  match_id: uuid,
  reason: freeText(200).pipe(z.string().min(1, "반려 사유를 적어 주세요.")),
});

const letterBody = z.string().transform((raw, ctx) => {
  const message = letterIssue(raw);
  if (message) ctx.addIssue({ code: "custom", message });
  return letterText(raw);
});
export const letterSchema = z.object({ match_id: uuid, body: letterBody });
export const teamLetterSchema = z.object({ body: letterBody });

export const reportSchema = z.object({
  target_type: z.enum(["post", "match", "ride"]),
  target_id: uuid,
  reason: z.enum(Object.keys(REPORT_REASONS) as (keyof typeof REPORT_REASONS)[], "신고 사유를 선택해 주세요."),
  detail: freeText(500),
});

const kstDate = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "날짜와 시각을 입력해 주세요.")
  .transform((v) => `${v}:00+09:00`);
export const settingsSchema = z.object({
  cap_total: wonInput("총 한도", MAX_TOTAL),
  cap_warn: wonInput("경고선", MAX_TOTAL),
  cap_per_person: wonInput("1인 한도", MAX_PER_PERSON),
  match_deadline: kstDate,
  proof_deadline: kstDate,
}).refine((v) => v.proof_deadline > v.match_deadline, "증빙 기한은 매칭 마감보다 늦어야 해요.");

export const taxiSettingsSchema = z.object({
  enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
  open_at: kstDate,
  close_at: kstDate,
  openchat_url: z.string().trim()
    .refine((v) => !v || OPENCHAT_URL.test(v), "오픈채팅 링크는 https://open.kakao.com/ 으로 시작해야 해요."),
  openchat_code: z.string().trim().regex(/^([0-9A-Za-z]{4,8})?$/, "참여 코드는 숫자나 영문 4~8자로 적어 주세요."),
}).refine((v) => v.close_at > v.open_at, "닫는 시각은 여는 시각보다 늦어야 해요.");

const rideFare = wonInput("예상 요금", 300_000)
  .refine((v) => v >= 1000, "예상 요금: 1,000원 이상 입력해 주세요.");
const departAt = z.iso.datetime({ offset: true, error: "출발 시각을 골라 주세요." });
export const rideSchema = z.object({
  region: z.enum(REGIONS, "지역을 골라 주세요."),
  area: freeText(30).pipe(z.string().min(2, "동네나 역 이름을 두 글자 이상 적어 주세요.")),
  companion: z.enum(Object.keys(COMPANIONS) as (keyof typeof COMPANIONS)[], "함께 탈 사람을 골라 주세요."),
  depart_at: departAt,
  est_fare: rideFare,
  memo: freeText(100),
  agree: agreed("귀가 택시 이용 안내"),
});
export const rideEditSchema = z.object({ id: uuid, depart_at: departAt, est_fare: rideFare });

/** 첫 번째 오류 문구 하나만 보여준다. */
export const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "입력을 확인해 주세요.";
