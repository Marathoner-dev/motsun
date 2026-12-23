import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { receiveSupport } from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/site";
import { Empty, Field, Notice, PageTitle } from "@/components/ui";
import { getMyMatches, getServiceStatus, requireMember } from "@/lib/dal";
import { isActive } from "@/lib/format";

export const metadata: Metadata = { title: "지원 받기" };

export default async function ReceivePage() {
  const me = await requireMember();
  if (me.role !== "student") redirect("/board");
  const [status, matches] = await Promise.all([getServiceStatus(), getMyMatches()]);
  const active = matches.find((m) => isActive(m.status) && m.ride_members === null);

  return (
    <Page>
      <PageTitle title="지원 받기" back={{ href: "/board", label: "게시판" }}>
        교통비만 입력하면 자동 수락을 켠 선배와 바로 매칭돼요.
      </PageTitle>
      {active ? (
        <div className="space-y-4">
          <Notice>이미 확정된 매칭이 있어요. 여기서는 1회만 받을 수 있고, 귀가 택시비는 ‘택시’ 메뉴에서 따로 1회 받을 수 있어요.</Notice>
          <Link href={`/me/matches/${active.id}`} className="btn btn-primary w-full">내 매칭 보기</Link>
        </div>
      ) : !status.open ? (
        <Empty>신규 매칭이 마감되어 지원을 받을 수 없어요.</Empty>
      ) : (
        <div className="card">
          <ActionForm
            action={receiveSupport} submit="지원 받기" className="space-y-6"
            confirm={{
              title: "지금 바로 매칭할까요?",
              body: "선배의 수락을 기다리지 않고 매칭이 확정돼요. 전액을 채울 제안이 없으면 남은 제안 중 금액이 가장 큰 제안과 매칭돼요.\n\n올려 둔 요청 글은 마감되고 대기 중인 신청은 취소돼요. 증빙을 제출하기 전까지는 매칭을 취소할 수 있어요.",
            }}
          >
            <Field label="교통비 실비 (원)" htmlFor="amount" hint="최대 50,000원까지 지원받아요. 실제로 쓴 금액이 더 적으면 그만큼만 받아요.">
              <input id="amount" name="amount" className="input" inputMode="numeric" required placeholder="예: 32,000" aria-describedby="amount-hint" />
            </Field>
            <Notice>학생총회 참석을 위한 이동 교통비만 해당돼요. 참석 후 교통비 내역과 참석 사진을 올려야 받을 수 있어요.</Notice>
          </ActionForm>
        </div>
      )}
    </Page>
  );
}
