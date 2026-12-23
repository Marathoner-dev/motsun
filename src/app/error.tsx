"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 pt-5 sm:pt-8">
      <h1 className="title">화면을 불러오지 못했어요</h1>
      <p className="text-ink/75">잠시 후 다시 시도해 주세요. 입력한 내용이 저장됐는지는 내 활동에서 확인할 수 있어요.</p>
      <button className="btn btn-primary" onClick={reset}>다시 시도</button>
    </main>
  );
}
