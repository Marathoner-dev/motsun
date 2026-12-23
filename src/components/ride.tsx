import { COMPANIONS, RIDE_SEATS } from "@/lib/constants";
import { departLabel, perHead, won } from "@/lib/format";
import type { Ride } from "@/lib/types";
import { Badge } from "./ui";

/** 방 한 칸. now는 "오늘·내일"을 정하는 서버 기준 시각이다. */
export function RideSummary({
  ride, now, mine = false, sample = false,
}: { ride: Omit<Ride, "id" | "is_member">; now: number; mine?: boolean; sample?: boolean }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg leading-snug font-bold text-green-10">{ride.area} 방면</p>
        <div className="flex shrink-0 items-center gap-1.5">
          {sample && <Badge>예시</Badge>}
          {mine && <Badge tone="purple">내 방</Badge>}
          <Badge tone={ride.member_count < RIDE_SEATS ? "green" : "gray"}>{ride.member_count}/{RIDE_SEATS}명</Badge>
        </div>
      </div>
      <p className="mt-1 text-[15px]">
        <span className="font-semibold">{departLabel(ride.depart_at, now)} 출발</span>
        <span className="text-ink/75"> · {ride.region} · {COMPANIONS[ride.companion]}</span>
      </p>
      <p className="mt-0.5 text-[15px]">
        예상 요금 {won(ride.est_fare)}
        <span className="text-ink/75"> · 지금 인원이면 1인 약 {won(perHead(ride.est_fare, ride.member_count))}</span>
      </p>
      {ride.memo && <p className="mt-1.5 text-[15px] whitespace-pre-line text-ink/85">{ride.memo}</p>}
    </div>
  );
}

/** 방을 만들거나 들어갈 때마다 받는 동의. 기존 회원은 가입할 때 이 항목에 동의한 적이 없다. */
export function RideConsent() {
  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-lg bg-beige p-4 text-[15px]">
        <p className="font-semibold">귀가 택시 이용 안내</p>
        <ul className="list-disc space-y-1 pl-5 text-ink/80">
          <li>항목: 방의 지역, 동네, 출발 시각, 예상 요금, 메모, 채팅 내용</li>
          <li>목적: 함께 탈 재학생 찾기, 택시비 지원 연결, 신고 처리</li>
          <li>같은 방 재학생에게 내 성과 학번 두 자리, 채팅이 보여요.</li>
          <li>택시비 지원을 신청하면 졸업생에게 내 성과 학번 두 자리, 방의 지역, 동네, 출발 시각, 인원, 예상 요금이 보여요.</li>
          <li>신고가 들어온 방은 운영자가 최근 채팅을 확인해요.</li>
          <li>2027년 1월 31일까지 보관한 뒤 파기해요. 동의하지 않으면 귀가 택시만 이용할 수 없어요.</li>
          <li>택시 호출과 요금 정산은 함께 타는 사람끼리 직접 해요. 탈지는 각자 판단해 주세요.</li>
        </ul>
        <a className="link inline-flex min-h-11 items-center" href="/privacy" target="_blank">개인정보처리방침 보기</a>
      </div>
      <label className="flex min-h-12 items-center gap-3 rounded-lg bg-green-01/60 px-4 py-3 font-semibold">
        <input type="checkbox" name="agree" required className="size-5 shrink-0 accent-heritage" />
        [필수] 안내를 확인했고 동의해요
      </label>
    </div>
  );
}
