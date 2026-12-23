import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { joinRide } from "@/actions/taxi";
import { ActionForm } from "@/components/action-form";
import { ReportForm } from "@/components/report-form";
import { RideConsent, RideSummary } from "@/components/ride";
import { Page } from "@/components/site";
import { Empty, Notice, PageTitle } from "@/components/ui";
import { COMPANIONS, RIDE_SEATS } from "@/lib/constants";
import { getMyRideId, getServiceStatus, getTaxi, requireMember } from "@/lib/dal";
import { uuid } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import type { RideDetail, RideMessage } from "@/lib/types";
import { RideRoom } from "./ride-room";

export const metadata: Metadata = { title: "택시 방" };

const BACK = { href: "/taxi", label: "귀가 택시" };

export default async function RidePage({ params }: PageProps<"/taxi/[id]">) {
  const [me, taxi, { id }] = await Promise.all([requireMember(), getTaxi(), params]);
  if (me.role !== "student" || taxi.phase === "before" || !uuid.safeParse(id).success) redirect("/taxi");

  const supabase = await createClient();
  const { data: ride, error } = await supabase.rpc("get_ride", { p_ride_id: id }).maybeSingle<RideDetail>();
  if (error) throw new Error(`get_ride: ${error.message}`);
  if (!ride) {
    return (
      <Page>
        <PageTitle title="택시 방" back={BACK} />
        <Empty>
          지금은 볼 수 없는 방이에요. 방이 없어졌거나 모집 시간이 끝났어요.<br />
          <Link href="/taxi" className="link inline-flex min-h-11 items-center px-3">귀가 택시로 가기</Link>
        </Empty>
      </Page>
    );
  }

  const now = Date.parse(taxi.server_now);
  if (!ride.is_member) {
    return (
      <Page>
        <PageTitle title={`${ride.area} 방면`} back={BACK} />
        <div className="card"><RideSummary ride={ride} now={now} /></div>
        <div className="mt-4"><Join ride={ride} other={await getMyRideId()} /></div>
      </Page>
    );
  }

  const [status, messages] = await Promise.all([
    getServiceStatus(),
    supabase.rpc("list_ride_messages", { p_ride_id: id }),
  ]);
  return (
    <Page>
      <PageTitle title={`${ride.area} 방면`} back={BACK} />
      {/* 채팅을 읽지 못했으면 빈 채로 시작하고, 곧 이어지는 갱신에서 다시 읽는다. */}
      <RideRoom
        key={id} initial={ride} initialMessages={(messages.data ?? []) as RideMessage[]}
        now={now} closeAt={taxi.close_at} taxiOpen={taxi.phase === "open"} matchOpen={status.open}
      />
      <ReportForm type="ride" id={id} />
    </Page>
  );
}

function Join({ ride, other }: { ride: RideDetail; other: string | null }) {
  if (ride.member_count >= RIDE_SEATS) return <Notice tone="orange">4명이 모두 모였어요.</Notice>;
  if (ride.status !== "open") return <Notice tone="orange">모집이 끝난 방이에요.</Notice>;
  if (other) {
    return (
      <Notice>
        이미 들어가 있는 방이 있어요. 옮기려면 그 방에서 먼저 나가 주세요.<br />
        <Link href={`/taxi/${other}`} className="link inline-flex min-h-11 items-center">내 방으로 가기</Link>
      </Notice>
    );
  }
  const label = COMPANIONS[ride.companion];
  const limited = ride.companion !== "any";
  return (
    <div className="card">
      <ActionForm
        action={joinRide} submit="들어가기" hidden={{ id: ride.id }}
        confirm={limited ? {
          title: `${label} 타는 방이에요`,
          body: "멋선은 성별을 확인하지 않아요. 방 조건에 맞는지 확인하고 들어가 주세요.",
        } : undefined}
      >
        <Notice tone={limited ? "orange" : "blue"}>
          방 조건은 <strong>{label}</strong>예요. 멋선은 성별을 확인하지 않아요.
        </Notice>
        <RideConsent />
      </ActionForm>
    </div>
  );
}
