"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

/** 응답이 이보다 늦으면 버리고 다음 차례에 다시 부른다. */
const TIMEOUT = 10_000;

/**
 * 화면이 보이는 동안 ms마다 task를 부른다. 앞 요청이 끝나야 다음을 부르고, 실패하면 다음 차례에 다시 한다.
 * 화면이 숨겨지면 멈추고, 돌아오면 바로 부른다. fresh가 바뀌면(서버가 새 값을 주면) 진행 중인 요청을 버린다.
 * 돌려주는 함수를 부르면 기다리지 않고 바로 갱신한다.
 */
export function usePoll(task: (signal: AbortSignal) => Promise<void>, ms: number, fresh?: unknown) {
  const run = useEffectEvent(task);
  const now = useRef(() => {});

  useEffect(() => {
    let timer = 0;
    let again = false;
    let current: AbortController | null = null;

    const stop = () => {
      window.clearTimeout(timer);
      current?.abort();
      current = null;
      again = false;
    };
    const tick = async () => {
      window.clearTimeout(timer);
      if (current) { again = true; return; }
      const mine = current = new AbortController();
      const limit = window.setTimeout(() => mine.abort(), TIMEOUT);
      try { await run(mine.signal); } catch {}
      window.clearTimeout(limit);
      if (current !== mine) return;
      current = null;
      if (again) { again = false; void tick(); }
      else timer = window.setTimeout(tick, ms);
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else void tick();
    };

    now.current = () => { if (!document.hidden) void tick(); };
    if (!document.hidden) timer = window.setTimeout(tick, ms);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      now.current = () => {};
      stop();
    };
  }, [ms, fresh]);

  return useCallback(() => now.current(), []);
}

/** 서버가 그려 준 값에서 시작해 주기적으로 갱신한다. load가 null을 주면 앞의 값을 그대로 둔다. */
export function usePolled<T>(initial: T, load: (signal: AbortSignal) => Promise<T | null>, ms: number) {
  const [source, setSource] = useState(initial);
  const [value, setValue] = useState(initial);
  if (source !== initial) {
    setSource(initial);
    setValue(initial);
  }
  const refresh = usePoll(async (signal) => {
    const next = await load(signal);
    if (next !== null && !signal.aborted) setValue(next);
  }, ms, initial);
  return [value, refresh] as const;
}

/** 서버 시각에서 시작해 흐르는 시계. "오늘·내일"과 남은 시간 표시에만 쓰고, 열렸는지는 이 값으로 정하지 않는다. */
export function useClock(serverNow: number, ms = 60_000) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const skew = serverNow - Date.now();
    const timer = window.setInterval(() => setNow(Date.now() + skew), ms);
    return () => window.clearInterval(timer);
  }, [serverNow, ms]);
  return now;
}
