import type { PublicStats } from "@/lib/types";

const Amount = ({ value, unit }: { value: number; unit: string }) => (
  <>
    {value.toLocaleString("ko-KR")}
    <span className="ml-0.5 text-[0.7em] font-bold">{unit}</span>
  </>
);

/**
 * 현황 대시보드. 메인과 게시판 맨 위에 함께 쓴다.
 * 목표액이나 달성률은 보여주지 않는다. 조회에 실패하면(null) 0으로 보이지 않게 통째로 숨긴다.
 */
export function StatsBoard({
  stats, open, className = "",
}: { stats: PublicStats | null; open: boolean; className?: string }) {
  if (!stats) return null;
  return (
    <section aria-label="매칭 현황" className={`card ${className}`}>
      <dl>
        <div className="flex flex-wrap items-end justify-between gap-x-3">
          <div>
            <dt className="text-sm font-medium text-ink/75">누적 매칭 금액</dt>
            <dd className="text-[32px] leading-tight font-extrabold tracking-tight text-green-10">
              <Amount value={stats.matched_amount} unit="원" />
            </dd>
          </div>
          <div className="flex items-center gap-1 pb-1 text-sm">
            <dt className="text-ink/75">매칭 확정</dt>
            <dd className="font-bold">{stats.matched_count.toLocaleString("ko-KR")}건</dd>
          </div>
        </div>
        <div className="mt-3 border-t border-gray pt-3">
          <p className="text-sm font-medium text-ink/75">지금 바로 신청 가능</p>
          <div className="mt-1 grid grid-cols-[2fr_3fr] divide-x divide-gray">
            {([["인원", stats.open_slots, "명"], ["금액", stats.open_amount, "원"]] as const).map(([label, value, unit], i) => (
              <div key={label} className={`flex items-baseline gap-2 ${i ? "pl-4" : ""}`}>
                <dt className="text-sm text-ink/75"><span className="sr-only">지금 바로 신청 가능한 </span>{label}</dt>
                <dd className="text-xl leading-tight font-bold text-heritage">
                  {open ? <Amount value={value} unit={unit} /> : <span className="text-ink">마감</span>}
                </dd>
              </div>
            ))}
          </div>
        </div>
      </dl>
      <p className="note mt-3">매칭 확정 기준이며 실제 송금액은 달라질 수 있어요</p>
    </section>
  );
}
