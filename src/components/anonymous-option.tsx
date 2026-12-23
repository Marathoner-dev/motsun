/** 졸업생 전용. 제안 글을 쓸 때, 요청 글에 신청할 때, 택시비를 지원할 때 이름을 완전히 가릴지 고른다. */
export function AnonymousOption({ onChange }: { onChange?: (checked: boolean) => void }) {
  return (
    <label className="flex gap-3 rounded-lg border border-ink/55 bg-white p-4 transition-colors has-checked:border-heritage has-checked:bg-green-01/60">
      <input
        type="checkbox" name="anonymous" aria-describedby="anonymous-hint"
        onChange={onChange && ((e) => onChange(e.target.checked))}
        className="mt-0.5 size-5 shrink-0 accent-heritage"
      />
      <span>
        <span className="block font-semibold">완전 익명으로 지원하기 (선택)</span>
        <span id="anonymous-hint" className="mt-1 block text-sm text-ink/75">
          성도 가리고 &lsquo;익명&rsquo;으로만 보여요. 매칭된 뒤에도 재학생에게 이름이 보이지 않아요. 학번은 09학번처럼 두 자리만 보여요.
          <br />
          선택하지 않으면 매칭 전에는 김OO, 매칭된 뒤에는 이름이 보여요.
        </span>
      </span>
    </label>
  );
}
