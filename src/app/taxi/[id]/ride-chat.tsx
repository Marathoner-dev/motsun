"use client";

import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { FormMessage } from "@/components/action-form";
import { errorMessage } from "@/lib/errors";
import { kstTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ActionState, RideMessage } from "@/lib/types";

/** 맨 아래에서 이만큼 떨어져 있어도 아래를 보고 있는 것으로 친다. */
const NEAR = 48;

export function RideChat({
  rideId, messages, onSent,
}: { rideId: string; messages: RideMessage[]; onSent: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [state, setState] = useState<ActionState>(null);
  // 위를 읽는 중이면 새 메시지가 와도 끌어내리지 않고, 아래에 새 메시지가 있다고만 알린다.
  const [atBottom, setAtBottom] = useState(true);
  const lastId = messages.at(-1)?.id ?? 0;
  const [seenId, setSeenId] = useState(lastId);

  const toBottom = () => { list.current?.scrollTo({ top: list.current.scrollHeight }); };
  const onScroll = () => {
    const box = list.current!;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR;
    setAtBottom(near);
    if (near) setSeenId(lastId);
  };
  useLayoutEffect(() => { if (atBottom) toBottom(); }, [lastId, atBottom]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    const { error } = await createClient().rpc("send_ride_message", { p_ride_id: rideId, p_body: text });
    setSending(false);
    setState(error ? { error: errorMessage(error.message) } : null);
    if (error) return;
    setBody("");
    setAtBottom(true);
    onSent();
    input.current?.focus();
  }

  // 한글을 조합하는 중의 Enter는 글자를 확정하는 키다. Safari는 조합이 끝난 직후의 Enter를 229로 알린다.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault();
  };

  return (
    <section aria-labelledby="chat" className="card space-y-3">
      <h2 id="chat" className="heading">채팅</h2>
      <ul className="list-disc space-y-1 rounded-lg bg-spirit/25 py-3 pr-4 pl-8 text-[15px]">
        <li>계좌번호와 전화번호, 집 주소는 적지 마세요.</li>
        <li>택시는 앱으로 부르고 차량 정보를 서로 확인해 주세요.</li>
        <li>결제한 사람의 영수증을 함께 나눠 주세요. 지원 증빙에 필요해요.</li>
      </ul>
      <div className="relative">
        <div
          ref={list} onScroll={onScroll} role="log" aria-label="채팅 내용" tabIndex={0}
          className="h-72 space-y-3 overflow-y-auto overscroll-contain rounded-lg bg-beige p-3"
        >
          {messages.length === 0 && (
            <p className="sub py-8 text-center">아직 채팅이 없어요.<br />만날 곳과 시간을 정해 보세요.</p>
          )}
          {messages.map((m) => (
            <div key={m.id} className={m.is_mine ? "text-right" : ""}>
              <p className="text-[13px] text-ink/75">
                {m.is_mine ? <span className="sr-only">나 </span> : `${m.sender_name ?? "탈퇴한 회원"} `}{kstTime(m.created_at)}
              </p>
              <p className={`mt-0.5 inline-block max-w-[85%] rounded-xl px-3 py-2 text-left text-[15px] whitespace-pre-wrap ${m.is_mine ? "bg-green-01" : "bg-white"}`}>
                {m.body}
              </p>
            </div>
          ))}
        </div>
        {!atBottom && lastId > seenId && (
          <button
            type="button" onClick={() => { setAtBottom(true); setSeenId(lastId); }}
            className="absolute inset-x-0 bottom-2 mx-auto min-h-11 w-fit rounded-lg bg-heritage px-4 text-sm font-semibold text-white"
          >
            새 메시지 보기
          </button>
        )}
      </div>
      <form method="post" onSubmit={send}>
        <FormMessage state={state} />
        <div className="flex gap-2">
          <input
            ref={input} className="input min-w-0 flex-1" aria-label="메시지" placeholder="메시지 (200자까지)"
            maxLength={200} autoComplete="off" enterKeyHint="send"
            value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={onKeyDown}
          />
          <button type="submit" disabled={sending || !body.trim()} className="btn btn-primary shrink-0 px-4">보내기</button>
        </div>
      </form>
    </section>
  );
}
