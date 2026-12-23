/** 새 지원 제안과 졸업생 가입을 닫아 둔 동안의 공지. 팝업과 화면 안에서 같은 문구를 쓴다. */
export const INTAKE_TITLE = "교통비 사전 지원을 잠시 닫았어요";

export function IntakeBody() {
  return (
    <div className="space-y-3">
      <p>
        선배님들의 따뜻한 마음 덕분에, 재학생 요청보다 <strong>훨씬 많은 지원 제안</strong>을 받았어요.
      </p>
      <p>
        이에 외부 이용자의 가입 등을 우려해 <strong>새 지원 제안과 졸업생 신규 가입을 잠시 닫아두었어요.</strong>
      </p>
      <p>
        추가로 지원하실 수 있는 별도 창구를 고려하고 있어요. 빠르게 다시 공지드릴게요. 감사합니다.
      </p>
      <ul className="list-disc space-y-1.5 border-t border-gray pt-3 pl-5 text-[15px] text-ink/80">
        <li>재학생은 지금처럼 요청 글을 올리거나, 남아 있는 지원 제안에 신청할 수 있어요.</li>
        <li>이미 가입한 선배님은 재학생이 올린 요청 글에 신청할 수 있어요.</li>
        <li>이미 올라온 제안과 확정된 매칭은 그대로 진행돼요.</li>
      </ul>
    </div>
  );
}
