import type { Metadata } from "next";
import Link from "next/link";
import { AutoAccept } from "@/components/auto-accept";
import { PostLink } from "@/components/post-card";
import { RideSummary } from "@/components/ride";
import { Page } from "@/components/site";
import { Empty, PageTitle, Section } from "@/components/ui";
import {
  getIntakePaused, getMyRideId, getPublicStats, getServiceStatus, getTaxi, getTaxiOffers, requireMember,
} from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { PostCard, Ride, RideDetail, RideRequest, TaxiState } from "@/lib/types";
import { TaxiPreview } from "./preview";
import { RideBoard } from "./ride-board";
import { RideRequests } from "./ride-requests";

export const metadata: Metadata = { title: "귀가 택시" };

const OFFERS = 10;

export default async function TaxiPage() {
  const [me, taxi] = await Promise.all([requireMember(), getTaxi()]);
  return (
    <Page>
      <PageTitle title="귀가 택시">
        {me.role === "student"
          ? "방향이 비슷한 재학생끼리 최대 4명까지 모여 집에 가요."
          : "막차가 끊긴 뒤 집에 가는 재학생의 택시비를 지원해요."}
      </PageTitle>
      {me.role === "student" ? <Student taxi={taxi} /> : <Alumni taxi={taxi} />}
    </Page>
  );
}

async function Student({ taxi }: { taxi: TaxiState }) {
  if (taxi.phase === "before") return <TaxiPreview taxi={taxi} role="student" />;

  const supabase = await createClient();
  const rideId = await getMyRideId();
  const open = taxi.phase === "open";
  const [mine, rides] = await Promise.all([
    rideId ? supabase.rpc("get_ride", { p_ride_id: rideId }).maybeSingle<RideDetail>() : null,
    open ? supabase.rpc("list_rides", { p_limit: 50 }) : null,
  ]);
  if (rides?.error) throw new Error(`list_rides: ${rides.error.message}`);
  const now = Date.parse(taxi.server_now);

  return (
    <>
      {rideId && (
        <section aria-labelledby="my-ride" className="mb-4 space-y-3">
          <h2 id="my-ride" className="heading">내 방</h2>
          {/* 방 정보를 읽지 못해도 들어가는 길은 남긴다. */}
          {mine?.data && (
            <Link href={`/taxi/${rideId}`} className="card block border-heritage">
              <RideSummary ride={mine.data} now={now} />
            </Link>
          )}
          <Link href={`/taxi/${rideId}`} className="btn btn-primary w-full">내 방으로 가기</Link>
        </section>
      )}
      {open ? (
        <>
          {!rideId && <Link href="/taxi/new" className="btn btn-primary mb-4 w-full">방 만들기</Link>}
          <RideBoard initial={rides!.data as Ride[]} now={now} canCreate={!rideId} />
          <RemainingOffers />
        </>
      ) : (
        <Empty>
          {taxi.phase === "after" ? "귀가 택시 방 모집이 끝났어요." : "지금은 귀가 택시를 운영하지 않아요."}
          {rideId && <><br />들어가 있는 방의 채팅은 계속 볼 수 있어요.</>}
        </Empty>
      )}
    </>
  );
}

/** 게시판과 같은 제안 글을 그대로 보여준다. 옮기거나 복사한 것이 아니다. */
async function RemainingOffers() {
  const supabase = await createClient();
  const [status, stats, { data, error }] = await Promise.all([
    getServiceStatus(), getPublicStats(),
    supabase.rpc("list_posts", { p_kind: "offer", p_limit: OFFERS, p_offset: 0 }),
  ]);
  if (!status.open || error) return null;
  const posts = data as PostCard[];
  return (
    <Section title={stats ? `남아 있는 지원 제안 ${stats.open_slots.toLocaleString("ko-KR")}명 자리` : "남아 있는 지원 제안"}>
      <p className="sub">
        택시비 지원은 방에 들어간 뒤 신청해요. 낮에 다른 교통비를 지원받았어도 귀가 택시비는 따로 1회 받을 수 있어요.
      </p>
      {posts.length === 0 ? <Empty>지금은 남아 있는 지원 제안이 없어요.</Empty> : (
        <ul className="list">{posts.map((p) => <li key={p.id}><PostLink post={p} /></li>)}</ul>
      )}
      {posts.length === OFFERS && <Link href="/board?tab=offer" className="btn btn-quiet w-full">게시판에서 모두 보기</Link>}
    </Section>
  );
}

async function Alumni({ taxi }: { taxi: TaxiState }) {
  const offers = await getTaxiOffers();
  const [paused, status] = await Promise.all([getIntakePaused(), getServiceStatus()]);
  const switches = offers.length > 0 ? <AutoAccept offers={offers} className="mb-4" /> : (
    taxi.phase !== "off" && status.open && !paused && (
      <div className="card mb-4 space-y-3">
        <p>지원 제안 글을 올리면 귀가 택시 자동 수락을 켤 수 있어요.</p>
        <Link href="/posts/new" className="btn btn-secondary w-full">지원 제안 글쓰기</Link>
      </div>
    )
  );
  if (taxi.phase === "off") return <Empty>지금은 귀가 택시를 운영하지 않아요.</Empty>;
  if (taxi.phase === "before") return <>{switches}<TaxiPreview taxi={taxi} role="alumni" /></>;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_ride_requests");
  if (error) throw new Error(`list_ride_requests: ${error.message}`);
  return (
    <>
      {switches}
      <RideRequests initial={data as RideRequest[]} now={Date.parse(taxi.server_now)} open={status.open} />
    </>
  );
}
