"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { RideSummary } from "@/components/ride";
import { Empty } from "@/components/ui";
import { useClock, usePolled } from "@/components/use-poll";
import { COMPANIONS, REGIONS } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";
import type { Ride } from "@/lib/types";

const LIMIT = 50;
const NONE = { query: "", region: "", companion: "" };

/** 재학생의 방 목록. 10초마다, 그리고 검색 조건을 바꾸면 바로 갱신한다. */
export function RideBoard({ initial, now, canCreate }: { initial: Ride[]; now: number; canCreate: boolean }) {
  const [filter, setFilter] = useState(NONE);
  const clock = useClock(now);
  const typing = useRef(0);
  const [rides, refresh] = usePolled(initial, async (signal) => {
    const { data, error } = await createClient()
      .rpc("list_rides", {
        p_query: filter.query, p_region: filter.region, p_companion: filter.companion, p_limit: LIMIT,
      })
      .abortSignal(signal);
    return error ? null : (data as Ride[]);
  }, 10_000);

  const change = (patch: Partial<typeof NONE>) => {
    setFilter((f) => ({ ...f, ...patch }));
    window.clearTimeout(typing.current);
    typing.current = window.setTimeout(refresh, 300);
  };
  const filtered = Boolean(filter.query.trim() || filter.region || filter.companion);

  return (
    <section aria-labelledby="rides" className="space-y-3">
      <h2 id="rides" className="heading">방 목록</h2>
      <div role="search" className="grid grid-cols-2 gap-2">
        <input
          type="search" className="input col-span-2" placeholder="동네나 역 이름으로 찾기" aria-label="방 검색"
          maxLength={30} value={filter.query} onChange={(e) => change({ query: e.target.value })}
        />
        <select className="input" aria-label="지역" value={filter.region} onChange={(e) => change({ region: e.target.value })}>
          <option value="">모든 지역</option>
          {REGIONS.map((r) => <option key={r}>{r}</option>)}
        </select>
        <select className="input" aria-label="함께 탈 사람" value={filter.companion} onChange={(e) => change({ companion: e.target.value })}>
          <option value="">모든 방</option>
          {Object.entries(COMPANIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {rides.length === 0 ? (
        <Empty>
          {filtered ? "조건에 맞는 방이 없어요." : "아직 열린 방이 없어요."}
          {canCreate && (
            <>
              <br />
              <Link href="/taxi/new" className="link inline-flex min-h-11 items-center px-3">
                {filtered ? "내가 방 만들기" : "첫 방 만들기"}
              </Link>
            </>
          )}
        </Empty>
      ) : (
        <ul className="list">
          {rides.map((r) => (
            <li key={r.id}>
              <Link href={`/taxi/${r.id}`} className="row"><RideSummary ride={r} now={clock} mine={r.is_member} /></Link>
            </li>
          ))}
        </ul>
      )}
      {rides.length === LIMIT && <p className="sub">방이 많아 {LIMIT}개까지만 보여요. 검색이나 지역으로 좁혀 주세요.</p>}
    </section>
  );
}
