import { RideSummary } from "@/components/ride";
import { Notice, RouteLine, Section } from "@/components/ui";
import { openLabel } from "@/lib/format";
import type { Role, TaxiState } from "@/lib/types";
import { Countdown } from "./countdown";

const HOW = {
  student: [
    { label: "방 만들기", note: "가는 동네와 출발 시각, 예상 요금을 적어요. 이미 있는 방에 들어가도 돼요." },
    { label: "최대 4명까지 모이기", note: "방 채팅으로 만날 곳을 정하고, 택시는 우리끼리 직접 불러요." },
    { label: "1인 몫 확인하기", note: "예상 요금을 지금 인원으로 나눠 보여줘요. 사람이 모일수록 줄어요." },
    { label: "택시비 지원 신청하기", note: "방에서 내 몫만큼 신청해요. 낮에 지원받았어도 따로 1회, 최대 5만 원까지 돼요." },
  ],
  alumni: [
    { label: "재학생이 모여요", note: "방향이 비슷한 재학생이 최대 4명까지 모여 택시를 타요." },
    { label: "1인 몫만큼 지원을 신청해요", note: "택시비 지원을 기다리는 신청이 이 화면에 보여요." },
    { label: "누르면 바로 매칭돼요", note: "‘지원할게요’를 누르거나, 자동 수락을 켜 둔 제안과 맞으면 확정돼요." },
    { label: "증빙을 보고 직접 송금해요", note: "지금까지와 똑같이 재학생이 올린 증빙을 확인한 뒤 보내요." },
  ],
};

/** 열리기 전의 택시 탭. 방 정보는 조회하지 않고, 아래 방은 화면을 설명하는 예시다. */
export function TaxiPreview({ taxi, role }: { taxi: TaxiState; role: Role }) {
  const now = Date.parse(taxi.server_now);
  const opens = openLabel(taxi.open_at, now);
  const sample = {
    region: "서울", area: "노원역", companion: "any" as const, est_fare: 24000, member_count: 2,
    depart_at: new Date(Date.parse(taxi.open_at) + 3600_000).toISOString(), memo: "정문 앞에서 만나요.",
  };
  return (
    <>
      <section className="card border-heritage">
        <h2 className="font-semibold">{opens}에 자동으로 열려요</h2>
        <Countdown openAt={taxi.open_at} serverNow={now} />
        <p className="sub mt-1">상황에 따라 더 일찍 열릴 수 있어요. 이 화면을 열어 두면 새로고침하지 않아도 바뀌어요.</p>
      </section>

      <Section title="이렇게 이용해요">
        <div className="card"><RouteLine stations={HOW[role].map((s) => ({ ...s, state: "done" }))} /></div>
      </Section>

      {role === "student" && (
        <Section title="방은 이렇게 보여요">
          <div className="card space-y-4">
            <RideSummary ride={sample} now={now} sample />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled className="btn btn-secondary px-2">들어가기</button>
              <button type="button" disabled className="btn btn-secondary px-2">지원 신청하기</button>
            </div>
          </div>
          <button type="button" disabled className="btn btn-primary w-full">방 만들기</button>
          <p className="sub">버튼은 {opens}부터 누를 수 있어요.</p>
          <Notice>총회가 끝난 뒤 집에 가는 택시비도 지원받을 수 있어요. 낮에 이미 매칭됐어도 귀가 택시비를 따로 1회 더 받을 수 있어요.</Notice>
        </Section>
      )}
    </>
  );
}
