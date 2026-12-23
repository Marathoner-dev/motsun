"use client";

import { useState } from "react";
import { LETTER_MAX, letterIssue, letterLength } from "@/lib/letter";

/** 편지 본문과 선택 동의 입력칸. 선배에게 쓰는 편지와 운영팀에게 쓰는 편지가 함께 쓴다. */
export function LetterFields({ to }: { to: string }) {
  const [length, setLength] = useState(0);
  const [issue, setIssue] = useState<string | null>(null);

  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor="letter-body" className="block font-semibold">{to}</label>
        <textarea
          id="letter-body" name="body" className="input" rows={7} required
          aria-invalid={issue ? true : undefined} aria-describedby="letter-hint letter-count letter-issue"
          onChange={(e) => {
            const { value } = e.target;
            // 문제가 있으면 확인 창을 띄우기 전에 브라우저가 이 문구로 막는다. 비어 있을 때는 required가 막는다.
            const found = value ? letterIssue(value) : null;
            e.target.setCustomValidity(found ?? "");
            setIssue(value.trim() ? found : null);
            setLength(letterLength(value));
          }}
        />
        <div className="flex items-start justify-between gap-3 text-sm text-ink/75">
          <p id="letter-hint">연락처, 계좌번호, 웹 주소는 적을 수 없어요.</p>
          <p id="letter-count" className={`shrink-0 whitespace-nowrap ${length > LETTER_MAX ? "font-bold text-ink" : ""}`}>
            {length} / {LETTER_MAX}<span className="sr-only">자</span>
          </p>
        </div>
        <div id="letter-issue" aria-live="polite">
          {issue && <p className="rounded-lg bg-insight/60 px-4 py-3 text-[15px] font-medium">{issue}</p>}
        </div>
      </div>

      <label className="flex gap-3 rounded-lg border border-ink/55 bg-white p-4 transition-colors has-checked:border-heritage has-checked:bg-green-01/60">
        <input
          type="checkbox" name="share" aria-describedby="share-hint"
          className="mt-0.5 size-5 shrink-0 accent-heritage"
        />
        <span>
          <span className="block font-semibold">이름을 빼고 멋선 기록에 실어도 좋아요 (선택)</span>
          <span id="share-hint" className="mt-1 block text-sm text-ink/75">
            이름, 학번, 금액은 싣지 않아요. 선택하지 않아도 편지는 똑같이 보내지고, 보낸 뒤에도 바꿀 수 있어요.
          </span>
        </span>
      </label>
    </>
  );
}
