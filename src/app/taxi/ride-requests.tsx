"use client";

import { useState } from "react";
import { supportRideRequest } from "@/actions/taxi";
import { ActionForm, FormMessage } from "@/components/action-form";
import { AnonymousOption } from "@/components/anonymous-option";
import { Empty } from "@/components/ui";
import { useClock, usePolled } from "@/components/use-poll";
import { departLabel, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ActionState, RideRequest } from "@/lib/types";

/** 졸업생이 보는 택시비 지원 신청. 방과 채팅은 보이지 않는다. */
export function RideRequests({ initial, now, open }: { initial: RideRequest[]; now: number; open: boolean }) {
  const [anonymous, setAnonymous] = useState(false);
  const [failed, setFailed] = useState<ActionState>(null);
  const clock = useClock(now);
  const [requests] = usePolled(initial, async (signal) => {
    const { data, error } = await createClient().rpc("list_ride_requests").abortSignal(signal);
    return error ? null : (data as RideRequest[]);
  }, 10_000);

  // 다른 선배가 먼저 누른 신청은 목록에서 바로 사라진다. 이유가 함께 사라지지 않게 목록 위에 남긴다.
  const support = async (prev: ActionState, form: FormData): Promise<ActionState> => {
    setFailed(null);
    const state = await supportRideRequest(prev, form);
    setFailed(state);
    return null;
  };

  return (
    <section aria-labelledby="ride-requests" className="space-y-3">
      <h2 id="ride-requests" className="heading">택시비 지원을 기다리는 재학생 {requests.length}명</h2>
      {open && requests.length > 0 && <AnonymousOption onChange={setAnonymous} />}
      <div className="sticky top-2 z-10 *:shadow-sm"><FormMessage state={failed} /></div>
      {requests.length === 0 ? (
        <Empty>지금은 기다리는 신청이 없어요.<br />새 신청이 오면 이 화면에 바로 보여요.</Empty>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id} className="card space-y-4">
              <div>
                <p className="text-sm text-ink/75">지원할 1인 몫</p>
                <p className="text-[22px] leading-snug font-extrabold text-green-10">{won(r.share)}</p>
                <p className="mt-1 text-[15px]">
                  <span className="font-semibold">서울캠퍼스 → {r.region} {r.area}</span>
                  <span className="text-ink/75"> · {departLabel(r.depart_at, clock)} 출발</span>
                </p>
                <p className="text-[15px] text-ink/75">{r.member_count}명이 함께 타고, 전체 예상 요금은 {won(r.est_fare)}이에요.</p>
                <p className="mt-2 text-[15px]"><strong className="font-semibold">{r.author_name}</strong> {r.author_year}학번</p>
              </div>
              {open && (
                <ActionForm
                  action={support} submit="지원할게요" className="space-y-3"
                  hidden={{ id: r.id, anonymous: anonymous ? "on" : "" }}
                  confirm={{
                    title: `${won(r.share)} 지원을 확정할까요?`,
                    body: `누르는 즉시 매칭돼요. 재학생이 올린 증빙을 확인한 뒤 직접 송금해 주세요. 증빙 제출 전까지는 취소할 수 있어요.\n${
                      anonymous ? "재학생에게는 ‘익명’으로만 보여요." : "매칭되면 재학생에게 이름이 보여요."}`,
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
