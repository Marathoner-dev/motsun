"use client";

import { useEffect, useRef, useState } from "react";

const POLL = 30_000;
type Chat = { url: string; code: string | null };

/** 오픈채팅 버튼. 참여 코드가 자주 바뀌므로, 버튼이 보이는 동안 30초마다와 화면으로 돌아올 때 새 코드를 받아 온다. */
export function ChatLink({ url, code }: Chat) {
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<Chat | null>(null);
  const chat = live ?? { url, code };

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const load = async () => {
      // 닫힌 팝업 안에 있거나 다른 앱을 보는 중이면 묻지 않는다.
      if (busy || document.hidden || !box.current?.getClientRects().length) return;
      busy = true;
      const next = await fetch("/api/openchat", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.json() as Promise<{ url: string | null; code: string | null }> : null))
        .catch(() => null);
      busy = false;
      if (!stopped && next?.url) setLive({ url: next.url, code: next.code });
    };
    const timer = window.setInterval(load, POLL);
    document.addEventListener("visibilitychange", load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  return (
    <div ref={box}>
      <a href={chat.url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary w-full">
        오픈채팅 들어가기{chat.code && ` (참여 코드 ${chat.code})`}
      </a>
      {chat.code && (
        <p className="sub mt-1.5 text-center">
          참여 코드는 자주 바뀌어요. 안 맞으면 이 화면에서 새 코드를 확인해 주세요.
        </p>
      )}
    </div>
  );
}
