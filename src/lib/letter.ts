/** 감사 편지의 글자 수와 금지 형식. 화면과 서버가 함께 쓴다. DB의 write_letter, private.letter_blocked와 같은 규칙이므로 함께 고친다. */
export const LETTER_MAX = 500;

// 오래된 사파리에서 문법 오류가 나지 않도록 뒤돌아보기(?<!)는 쓰지 않는다.
const BLOCKED: { message: string; patterns: RegExp[] }[] = [
  { message: "주민등록번호로 보이는 숫자는 적을 수 없어요.", patterns: [/[0-9]{6}[ -]?[1-4][0-9]{6}/] },
  {
    message: "전화번호로 보이는 숫자는 적을 수 없어요.",
    patterns: [
      /(^|[^0-9])(0|82[ .-]{0,2})1[016-9][ .)-]{0,3}[0-9]{3,4}[ .-]{0,3}[0-9]{4}/,
      /(^|[^0-9:,.])0[0-9]{1,2}[ .)-]{1,3}[0-9]{3,4}[ .-]{1,3}[0-9]{4}/,
    ],
  },
  {
    message: "계좌번호로 보이는 긴 숫자는 적을 수 없어요.",
    patterns: [/[0-9]{9}/, /([0-9]( ?- ?)?){9}[0-9]/, /([0-9] ?){9}[0-9]/],
  },
  { message: "이메일 주소는 적을 수 없어요.", patterns: [/[^\s@]@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i] },
  {
    message: "웹 주소는 적을 수 없어요.",
    patterns: [
      /(https?:\/\/|www\.)/i,
      /[a-z0-9-]\.(com|net|org|kr|io|app|link|page|site|shop|xyz|info|dev)(?![a-z0-9])/i,
      /[a-z0-9-]\.[a-z]{2,}\/[^\s]/i,
    ],
  },
];

/** 폼으로 보내면 줄바꿈이 \r\n으로 바뀌므로 \n으로 맞추고, 앞뒤 공백을 없앤다. */
export const letterText = (raw: string) => raw.replace(/\r\n?/g, "\n").trim();

/** DB의 char_length와 같게 센다. 앞뒤 공백은 빼고, 이모지도 한 글자로 친다. */
export const letterLength = (raw: string) => Array.from(letterText(raw)).length;

/** 보낼 수 없는 이유. 문제가 없으면 null. */
export function letterIssue(raw: string): string | null {
  const text = letterText(raw);
  const length = letterLength(raw);
  if (length === 0) return "편지를 적어 주세요.";
  if (length > LETTER_MAX) return `편지는 ${LETTER_MAX}자까지 쓸 수 있어요.`;
  return BLOCKED.find((b) => b.patterns.some((p) => p.test(text)))?.message ?? null;
}
