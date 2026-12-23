import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/actions/auth";
import { Page } from "@/components/site";
import { Disclaimer, Notice, PageTitle } from "@/components/ui";
import { getIntakePaused, getLoginRole, getProfile, getUser } from "@/lib/dal";
import { errorMessage } from "@/lib/errors";
import { ROLE_LABEL } from "@/lib/format";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "가입" };

export default async function OnboardingPage() {
  const user = await getUser();
  if (!user) redirect("/");
  if (await getProfile()) redirect("/board");
  const [role, intakePaused] = await Promise.all([getLoginRole(), getIntakePaused()]);
  const blocked = !role ? "LOGIN_METHOD_NOT_ALLOWED" : role === "alumni" && intakePaused ? "ALUMNI_JOIN_PAUSED" : null;

  return (
    <Page>
      <PageTitle title="가입 정보 입력">
        이름, 학번, 학과를 알려 주세요. 가입 후에는 역할을 바꿀 수 없어요.
      </PageTitle>
      <div className="card mb-4 border-heritage"><Disclaimer /></div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-2 text-[15px]">
        <span>
          {role && <>가입 역할: <strong>{ROLE_LABEL[role]}</strong><br /></>}
          로그인 계정: <strong className="break-all">{user.email}</strong>
        </span>
        <form action={signOut}><button className="link min-h-11">다른 역할·계정으로 로그인</button></form>
      </div>
      {role && !blocked
        ? <OnboardingForm role={role} />
        : <Notice tone="orange">{errorMessage(blocked ?? undefined)}</Notice>}
    </Page>
  );
}
