import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createRide } from "@/actions/taxi";
import { ActionForm } from "@/components/action-form";
import { RideConsent } from "@/components/ride";
import { Page } from "@/components/site";
import { Field, PageTitle } from "@/components/ui";
import { COMPANIONS, REGIONS } from "@/lib/constants";
import { getMyRideId, getTaxi, requireMember } from "@/lib/dal";
import { departLabel, departOptions } from "@/lib/format";

export const metadata: Metadata = { title: "택시 방 만들기" };

export default async function NewRidePage() {
  const [me, taxi] = await Promise.all([requireMember(), getTaxi()]);
  if (me.role !== "student" || taxi.phase !== "open") redirect("/taxi");
  // 한 사람은 한 방에만 있을 수 있다. 이미 방이 있으면 그 방으로 보낸다.
  const rideId = await getMyRideId();
  if (rideId) redirect(`/taxi/${rideId}`);
  const now = Date.parse(taxi.server_now);

  return (
    <Page>
      <PageTitle title="방 만들기" back={{ href: "/taxi", label: "귀가 택시" }}>
        최대 4명까지 함께 탈 수 있어요. 만든 사람이 방장이 돼요.
      </PageTitle>
      <div className="card">
        <ActionForm action={createRide} submit="방 만들기" className="space-y-6">
          <Field label="가는 지역" htmlFor="region">
            <select id="region" name="region" className="input" defaultValue="" required>
              <option value="" disabled>선택해 주세요</option>
              {REGIONS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="동네나 역" htmlFor="area" hint="집 주소 대신 가까운 역이나 동네만 적어 주세요.">
            <input id="area" name="area" className="input" required minLength={2} maxLength={30} placeholder="예: 노원역" autoComplete="off" aria-describedby="area-hint" />
          </Field>
          <Field label="출발 시각" htmlFor="depart_at">
            <select id="depart_at" name="depart_at" className="input" defaultValue="" required>
              <option value="" disabled>선택해 주세요</option>
              {departOptions(now, taxi.close_at).map((t) => <option key={t} value={t}>{departLabel(t, now)}</option>)}
            </select>
          </Field>
          <Field label="예상 요금 (원)" htmlFor="est_fare" hint="심야·시외 할증까지 넣은 전체 요금을 적어 주세요. 지원 금액은 이 요금을 인원수로 나눠 정해지고, 신청 전까지 고칠 수 있어요.">
            <input id="est_fare" name="est_fare" className="input" inputMode="numeric" required placeholder="예: 24,000" autoComplete="off" aria-describedby="est_fare-hint" />
          </Field>
          <fieldset>
            <legend className="mb-2 font-semibold">함께 탈 사람</legend>
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(COMPANIONS).map(([k, v]) => (
                <label key={k} className="chip px-1 text-[15px]">
                  <input type="radio" name="companion" value={k} defaultChecked={k === "any"} className="sr-only" />{v}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-ink/75">멋선은 성별을 확인하지 않아요. 들어오는 사람에게 방 조건을 다시 보여줘요.</p>
          </fieldset>
          <Field label="메모 (선택)" htmlFor="memo" hint="100자까지. 전화번호, 계좌번호, 집 주소는 적지 말아 주세요.">
            <textarea id="memo" name="memo" className="input" rows={3} maxLength={100} placeholder="예: 정문 앞에서 만나요" aria-describedby="memo-hint" />
          </Field>
          <RideConsent />
        </ActionForm>
      </div>
    </Page>
  );
}
