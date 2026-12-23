"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { TaxiState } from "@/lib/types";

/** 증빙을 입력하거나 설정을 고치는 화면은 새로 그리지 않고, 다른 화면으로 옮긴 뒤에 갱신한다. */
const HOLD = /^\/(me\/matches|admin)(\/|$)/;
const RETRY = 30_000;
/** 운영자가 예약 시각보다 먼저 열 수 있어, 열리기 전에는 1분마다 묻는다. */
const POLL = 60_000;
const HOUR = 3600_000;

/**
 * 여닫는 시각이 되면 열어 둔 화면을 새로 그린다. 브라우저 시계는 확인할 때를 잡는 데만 쓰고, 열렸는지는 DB에 묻는다.
 * DB가 바뀌었다고 답한 뒤에만 새로 그리므로, 연결이 끊긴 화면이 통째로 새로고침되어 입력값을 잃는 일이 없다.
 */
export function TaxiClock({ taxi }: { taxi: Omit<TaxiState, "openchat_url" | "openchat_code"> }) {
  const { server_now, phase, open_at, close_at } = taxi;
  const router = useRouter();
  const hold = HOLD.test(usePathname());
  const skew = useRef(0);

  useEffect(() => { skew.current = Date.parse(server_now) - Date.now(); }, [server_now]);

  useEffect(() => {
    const target = phase === "before" ? open_at : phase === "open" ? close_at : null;
    if (!target || hold) return;
    // 모두가 같은 순간에 몰리지 않게 10초 안에서 흩는다.
    const due = Date.parse(target) + Math.random() * 10_000;
    let askAt = phase === "before" ? Date.now() + POLL : Infinity;
    let timer = 0;
    let busy = false;
    let stopped = false;

    const check = async () => {
      window.clearTimeout(timer);
      if (document.hidden || busy) return;
      const wait = Math.min(due - (Date.now() + skew.current), askAt - Date.now());
      if (wait > 0) {
        timer = window.setTimeout(check, Math.min(wait, HOUR));
        return;
      }
      busy = true;
      const data = await fetch("/api/taxi-state", { signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.json() as Promise<Pick<TaxiState, "phase" | "open_at" | "close_at">> : null))
        .catch(() => null);
      busy = false;
      if (phase === "before") askAt = Date.now() + POLL;
      if (stopped) return;
      timer = window.setTimeout(check, RETRY);
      if (data && (data.phase !== phase || data.open_at !== open_at || data.close_at !== close_at)) {
        router.refresh();
      }
    };

    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [phase, open_at, close_at, hold, router]);

  return null;
}
