"use client";

import { useClock } from "@/components/use-poll";

/** 여는 시각까지 남은 시간. 실제로 열렸는지는 DB가 정하고, 열리면 TaxiClock이 화면을 바꾼다. */
export function Countdown({ openAt, serverNow }: { openAt: string; serverNow: number }) {
  const left = Math.ceil((Date.parse(openAt) - useClock(serverNow, 1000)) / 60_000);
  const [days, hours, minutes] = [Math.floor(left / 1440), Math.floor((left % 1440) / 60), left % 60];
  const text = [days && `${days}일`, hours && `${hours}시간`, minutes && `${minutes}분`].filter(Boolean).join(" ");
  return (
    <p role="timer" className="text-[28px] leading-snug font-extrabold text-green-10">
      {left > 1 ? `${text} 남았어요` : "곧 열려요"}
    </p>
  );
}
