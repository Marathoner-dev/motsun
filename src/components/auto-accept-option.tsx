/** 졸업생 제안 글 전용. '지원 받기'를 누른 재학생과 수락 없이 바로 매칭할지 고른다. */
export function AutoAcceptOption() {
  return (
    <label className="flex gap-3 rounded-lg border border-ink/55 bg-white p-4 transition-colors has-checked:border-heritage has-checked:bg-green-01/60">
      <input
        type="checkbox" name="auto_accept" aria-describedby="auto-accept-hint"
        className="mt-0.5 size-5 shrink-0 accent-heritage"
      />
      <span>
        <span className="block font-semibold">지원 받기 자동 수락 켜기 (선택)</span>
        <span id="auto-accept-hint" className="mt-1 block text-sm text-ink/75">
          재학생이 &lsquo;지원 받기&rsquo;를 누르면 직접 수락하지 않아도 바로 매칭돼요. 글을 올린 뒤에도 켜고 끌 수 있어요.
          <br />
          선택하지 않으면 신청한 재학생을 직접 보고 수락해요.
        </span>
      </span>
    </label>
  );
}
