import type { Metadata } from "next";
import Link from "next/link";
import { createPost } from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { AnonymousOption } from "@/components/anonymous-option";
import { AutoAcceptOption } from "@/components/auto-accept-option";
import { Page } from "@/components/site";
import { Empty, Field, Notice, PageTitle } from "@/components/ui";
import { REGIONS, TRANSPORTS } from "@/lib/constants";
import { getIntakePaused, getServiceStatus, requireMember } from "@/lib/dal";

export const metadata: Metadata = { title: "글쓰기" };

const BACK = { href: "/board", label: "게시판" };

export default async function NewPostPage() {
  const [me, status, intakePaused] = await Promise.all([requireMember(), getServiceStatus(), getIntakePaused()]);
  const student = me.role === "student";
  const title = student ? "지원 요청 글쓰기" : "지원 제안 글쓰기";

  if (!status.open) {
    return (
      <Page>
        <PageTitle title={title} back={BACK} />
        <Empty>신규 매칭이 마감되어 새 글을 쓸 수 없어요.</Empty>
      </Page>
    );
  }

  if (!student && intakePaused) {
    return (
      <Page>
        <PageTitle title={title} back={BACK} />
        <Empty>
          새 지원 제안은 잠시 닫았어요. 다시 열면 공지할게요.<br />
          <Link href="/board?tab=request" className="link inline-flex min-h-11 items-center px-3">재학생 요청 글 보기</Link>
        </Empty>
      </Page>
    );
  }

  const messageField = (
    <Field label="한마디 (선택)" htmlFor="message" hint="200자까지. 연락처, 계좌번호, 안건에 대한 의견은 적지 말아 주세요.">
      <textarea id="message" name="message" className="input" rows={4} maxLength={200} aria-describedby="message-hint" />
    </Field>
  );

  return (
    <Page>
      <PageTitle title={title} back={BACK}>
        {student
          ? "총회에 오는 데 필요한 교통비를 적어 주세요. 요청 글은 한 번에 하나만 올릴 수 있어요."
          : "한 명에게 지원할 금액과 인원을 정해 주세요. 신청한 재학생을 직접 보고 수락하거나, 자동 수락을 켜서 바로 매칭할 수 있어요."}
      </PageTitle>
      <div className="card">
        <ActionForm action={createPost} submit="올리기" className="space-y-6">
          {student ? (
            <>
              <Field label="출발 지역" htmlFor="region">
                <select id="region" name="region" className="input" defaultValue="" required>
                  <option value="" disabled>선택해 주세요</option>
                  {REGIONS.map((r) => <option key={r}>{r}</option>)}
                </select>
              </Field>
              <fieldset>
                <legend className="mb-2 font-semibold">이동 수단 (여러 개 선택 가능)</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TRANSPORTS.map((t) => (
                    <label key={t} className="chip">
                      <input type="checkbox" name="transport" value={t} className="sr-only" />{t}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field label="예상 실비 (원)" htmlFor="amount" hint="최대 50,000원. 실제로 쓴 금액이 더 적으면 그만큼만 지원받아요.">
                <input id="amount" name="amount" className="input" inputMode="numeric" required placeholder="예: 32,000" aria-describedby="amount-hint" />
              </Field>
            </>
          ) : (
            <>
              <Field label="1인당 지원 금액 (원)" htmlFor="amount" hint="최대 50,000원. 재학생이 실제로 쓴 금액까지만 송금하면 돼요.">
                <input id="amount" name="amount" className="input" inputMode="numeric" required placeholder="예: 30,000" aria-describedby="amount-hint" />
              </Field>
              <Field label="지원 가능 인원 (명)" htmlFor="slots" hint="1명부터 20명까지">
                <input id="slots" name="slots" type="number" className="input" inputMode="numeric" min={1} max={20} defaultValue={1} required aria-describedby="slots-hint" />
              </Field>
            </>
          )}
          {messageField}
          {!student && <div className="space-y-3"><AutoAcceptOption /><AnonymousOption /></div>}
          <Notice>학생총회 참석을 위한 이동 교통비만 해당돼요. 안건에 대한 찬반은 묻거나 조건으로 걸 수 없어요.</Notice>
        </ActionForm>
      </div>
    </Page>
  );
}
