"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { cancelRideSupport, leaveRide, requestRideSupport, setRideOpen, updateRide } from "@/actions/taxi";
import { ActionForm } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { Badge, Field, Notice } from "@/components/ui";
import { useClock, usePolled } from "@/components/use-poll";
import { COMPANIONS, RIDE_SEATS } from "@/lib/constants";
import { departLabel, departOptions, perHead, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { RideDetail, RideMessage } from "@/lib/types";
import { RideChat } from "./ride-chat";

type Props = {
  initial: RideDetail;
  initialMessages: RideMessage[];
  now: number;
  closeAt: string;
  /** 택시 탭이 열려 있는지. 닫힌 뒤에는 모집만 끝난다. */
  taxiOpen: boolean;
  /** 신규 매칭을 받는지. 마감 뒤에는 지원을 신청할 수 없다. */
  matchOpen: boolean;
};

/** 방에 들어와 있는 재학생의 화면. 인원, 지원 상태, 채팅을 4초마다 함께 갱신한다. */
export function RideRoom({ initial, initialMessages, now, closeAt, taxiOpen, matchOpen }: Props) {
  const router = useRouter();
  const clock = useClock(now);
  const [messages, setMessages] = useState(initialMessages);
  const gone = useRef(false);

  const [ride, refresh] = usePolled(initial, async (signal) => {
    const db = createClient();
    const [room, chat] = await Promise.all([
      db.rpc("get_ride", { p_ride_id: initial.id }).abortSignal(signal).maybeSingle<RideDetail>(),
      db.rpc("list_ride_messages", { p_ride_id: initial.id, p_after_id: messages.at(-1)?.id ?? 0 }).abortSignal(signal),
    ]);
    if (signal.aborted) return null;
    if (!chat.error && chat.data.length > 0) {
      const added = chat.data as RideMessage[];
      setMessages((old) => [...old, ...added.filter((m) => m.id > (old.at(-1)?.id ?? 0))]);
    }
    if (room.error) return null;
    if (!room.data?.is_member) {
      // 다른 화면에서 나갔거나 운영자가 방을 닫았다. 서버가 알맞은 화면을 다시 그린다.
      if (!gone.current) router.refresh();
      gone.current = true;
      return null;
    }
    return room.data;
  }, 4000);

  const members = ride.members ?? [];
  return (
    <div className="space-y-4">
      <section aria-label="방 정보" className="card space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg leading-snug font-bold">{departLabel(ride.depart_at, clock)} 출발</p>
            <p className="sub">{ride.region} · {COMPANIONS[ride.companion]}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {ride.status === "closed" && <Badge>모집 마감</Badge>}
            <Badge tone={ride.member_count < RIDE_SEATS ? "green" : "solid"}>{ride.member_count}/{RIDE_SEATS}명</Badge>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-green-01/60 px-4 py-3">
          <div>
            <dt className="text-sm text-ink/75">예상 요금</dt>
            <dd className="text-lg font-bold">{won(ride.est_fare)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink/75">지금 인원이면 1인</dt>
            <dd className="text-lg font-bold">약 {won(perHead(ride.est_fare, ride.member_count))}</dd>
          </div>
        </dl>
        {ride.memo && <p className="text-[15px] whitespace-pre-line text-ink/85">{ride.memo}</p>}
        <ul aria-label="함께 타는 사람" className="space-y-1.5 border-t border-gray pt-3">
          {members.map((m, i) => (
            <li key={i} className="flex items-center gap-2 text-[15px]">
              <span><strong className="font-semibold">{m.name}</strong> {m.year}학번</span>
              {m.is_host && <Badge tone="blue">방장</Badge>}
              {m.is_me && <Badge tone="purple">나</Badge>}
            </li>
          ))}
        </ul>
        {ride.member_count >= RIDE_SEATS && <p className="font-medium">4명이 모두 모였어요.</p>}
      </section>

      <Support ride={ride} matchOpen={matchOpen} />
      <RideChat rideId={ride.id} messages={messages} onSent={refresh} />
      {ride.is_host && <Host ride={ride} now={clock} closeAt={closeAt} taxiOpen={taxiOpen} />}

      <ActionForm
        action={leaveRide} submit="방에서 나가기" variant="quiet" hidden={{ id: ride.id }}
        confirm={{
          title: "이 방에서 나갈까요?",
          body: "지금까지의 채팅은 다시 볼 수 없어요. 기다리던 택시비 지원 신청도 함께 취소돼요. 이미 확정된 매칭은 그대로예요.",
        }}
      />
    </div>
  );
}

const BLOCKS = {
  post: { text: "게시판에 올린 내 지원 요청 글이 열려 있어요. 이 글을 먼저 마감해 주세요.", link: "내 요청 글 마감하러 가기" },
  application: { text: "지원 제안에 보낸 신청이 수락을 기다리고 있어요. 이 신청을 먼저 취소해 주세요.", link: "보낸 신청 취소하러 가기" },
};

function Support({ ride, matchOpen }: { ride: RideDetail; matchOpen: boolean }) {
  const amount = won(ride.support_amount ?? 0);
  const card = (badge: ReactNode, body: ReactNode) => (
    <section aria-labelledby="support" className="card space-y-3">
      <h2 id="support" className="heading flex flex-wrap items-center gap-2">택시비 지원{badge}</h2>
      {body}
    </section>
  );

  switch (ride.support_state) {
    case "matched":
      return card(<Badge tone="green">매칭 완료</Badge>, (
        <>
          <p>선배와 {amount} 지원이 확정됐어요. 택시에서 내린 뒤 증빙을 올려 주세요.</p>
          <Link href={`/me/matches/${ride.support_match_id}`} className="btn btn-primary w-full">내 매칭 보기</Link>
        </>
      ));
    case "other":
      return card(<Badge>이미 매칭 있음</Badge>, (
        <>
          <p>다른 방에서 택시비 지원이 이미 확정됐어요. 귀가 택시비는 1인 1회만 받을 수 있지만, 방은 그대로 함께 이용할 수 있어요.</p>
          <Link href={`/me/matches/${ride.support_match_id}`} className="btn btn-quiet w-full">내 매칭 보기</Link>
        </>
      ));
    case "waiting":
      return card(<Badge tone="blue">선배를 기다리는 중</Badge>, (
        <>
          <p><strong>{amount}</strong> 지원을 신청했어요. 선배와 이어지면 이 화면에 바로 보여요.</p>
          <p className="sub">금액은 신청할 때 인원으로 정해졌어요. 인원이 바뀌었다면 취소하고 다시 신청해 주세요.</p>
          <ActionForm
            action={cancelRideSupport} submit="지원 신청 취소하기" variant="quiet"
            hidden={{ id: ride.support_post_id! }} className="space-y-3"
          />
        </>
      ));
    case "blocked":
      return card(<Badge tone="orange">먼저 취소할 신청이 있어요</Badge>, (
        <>
          <p>택시비 지원은 한 번에 하나만 신청할 수 있어요. 아래를 먼저 정리하면 이 방에서 택시비 지원을 신청할 수 있어요.</p>
          <ul className="space-y-3">
            {ride.support_blocks?.map((b) => (
              <li key={b.kind} className="space-y-2">
                <Notice tone="orange">{BLOCKS[b.kind].text}</Notice>
                <Link href={`/posts/${b.post_id}`} className="btn btn-secondary w-full">{BLOCKS[b.kind].link}</Link>
              </li>
            ))}
          </ul>
          <p className="sub">취소하지 않아도 방은 그대로 이용할 수 있어요.</p>
        </>
      ));
    default:
      if (!matchOpen) return card(null, <p>지금은 신규 매칭이 마감돼 택시비 지원을 신청할 수 없어요.</p>);
      return card(<Badge>신청 전</Badge>, (
        <>
          <p>지금 신청하면 내 몫 <strong>{amount}</strong>을 지원받을 수 있어요.</p>
          <p className="sub">금액은 신청할 때 인원으로 정해져요. 함께 탈 사람이 모인 뒤에 신청해 주세요.</p>
          <ActionForm
            action={requestRideSupport} submit="동의하고 신청하기" hidden={{ id: ride.id }} className="space-y-3"
            confirm={{
              title: `${amount} 지원을 신청할까요?`,
              body: "자동 수락을 켠 선배의 제안과 맞으면 바로 매칭돼요. 맞는 제안이 없으면 졸업생에게 신청이 보이고, 선배가 ‘지원할게요’를 누르는 즉시 확정돼요.\n낮에 다른 교통비를 지원받았어도 신청할 수 있어요. 귀가 택시비는 1인 1회만 받을 수 있고, 실제로 낸 금액이 더 적으면 낸 만큼만 받아요.",
            }}
          />
        </>
      ));
  }
}

function Host({ ride, now, closeAt, taxiOpen }: { ride: RideDetail; now: number; closeAt: string; taxiOpen: boolean }) {
  const current = new Date(ride.depart_at).toISOString();
  const times = [...new Set([current, ...departOptions(now, closeAt)])].sort();
  const recruiting = ride.status === "open";
  return (
    <details className="list group">
      <summary className="flex min-h-12 items-center justify-between gap-2 px-4 font-semibold sm:px-5">
        방장 메뉴
        <Icon name="down" className="size-5 text-ink/60 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-6 p-4 sm:p-5">
        <ActionForm action={updateRide} submit="고치기" variant="secondary" hidden={{ id: ride.id }}>
          <Field label="출발 시각" htmlFor="edit-depart">
            <select id="edit-depart" name="depart_at" className="input" defaultValue={current} required>
              {times.map((t) => <option key={t} value={t}>{departLabel(t, now)}</option>)}
            </select>
          </Field>
          <Field label="예상 요금 (원)" htmlFor="edit-fare" hint="이미 낸 지원 신청의 금액은 바뀌지 않아요.">
            <input id="edit-fare" name="est_fare" className="input" inputMode="numeric" required defaultValue={ride.est_fare} autoComplete="off" aria-describedby="edit-fare-hint" />
          </Field>
        </ActionForm>
        {taxiOpen && (
          <ActionForm
            action={setRideOpen} submit={recruiting ? "모집 마감하기" : "다시 모집하기"} variant="quiet"
            hidden={{ id: ride.id, open: String(!recruiting) }}
          />
        )}
      </div>
    </details>
  );
}
