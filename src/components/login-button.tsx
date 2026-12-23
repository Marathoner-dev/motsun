import { headers } from "next/headers";
import { signIn } from "@/actions/auth";
import { getIntakePaused } from "@/lib/dal";
import { CopyButton } from "./copy-button";
import { StudentLogin } from "./student-login";

// Barcelona는 스레드 앱의 이름이다.
const IN_APP = /KAKAOTALK|Instagram|Barcelona|FBAN|FBAV|Line\/|NAVER\(inapp|everytime|; wv\)/i;

/** Google은 앱 안의 브라우저에서 로그인을 막는다. 카톡 등으로 들어온 경우 먼저 안내한다. */
async function GoogleLogin() {
  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  const url = process.env.NEXT_PUBLIC_SITE_URL || `https://${h.get("host")}`;

  if (/KAKAOTALK/i.test(ua)) {
    return (
      <div className="space-y-2">
        <a
          className="btn btn-secondary w-full"
          href={`kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`}
        >
          졸업생 · 기본 브라우저에서 로그인
        </a>
        <p className="text-sm text-ink/75">카카오톡 안에서는 Google 로그인이 되지 않아요. 기본 브라우저에서 이어서 로그인해 주세요.</p>
      </div>
    );
  }
  if (IN_APP.test(ua)) {
    const android = /Android/i.test(ua);
    return (
      <div className="space-y-2.5 rounded-xl border border-gray bg-white p-4">
        <p className="font-bold">졸업생은 사파리나 크롬에서 로그인해 주세요</p>
        <p className="text-sm text-ink/75">
          지금은 앱 안에서 열린 화면이라 Google 로그인이 막힐 수 있어요.
          {android
            ? " 아래 버튼이 안 열리면 주소를 복사해 크롬에 붙여 넣어 주세요."
            : " 화면의 메뉴(⋯)나 공유 버튼에서 '브라우저로 열기'를 누르거나, 주소를 복사해 사파리에 붙여 넣어 주세요."}
        </p>
        {android && (
          <a className="btn btn-secondary w-full" href={`intent://${new URL(url).host}/#Intent;scheme=https;end`}>
            졸업생 · 기본 브라우저에서 로그인
          </a>
        )}
        <p className="select-all rounded-lg bg-green-01 px-3 py-2 text-center text-[15px] font-medium break-all">{url.replace(/^https?:\/\//, "")}</p>
        <CopyButton text={url} label="주소 복사" />
        <form action={signIn}>
          <button className="link min-h-11 text-[15px]">그냥 여기서 Google 로그인 해 보기</button>
        </form>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <form action={signIn}>
        <button className="btn btn-secondary w-full">졸업생 · Google 계정으로 로그인</button>
      </form>
    </div>
  );
}

/** 로그인 방식이 곧 역할이다. 재학생은 학교 이메일 인증번호, 졸업생은 Google. */
export async function LoginOptions() {
  return (
    <section id="login" aria-label="로그인" className="scroll-mt-4 space-y-2.5">
      <StudentLogin />
      <GoogleLogin />
      {(await getIntakePaused()) && (
        <p className="text-sm text-ink/75">졸업생 신규 가입은 잠시 닫았어요. 이미 가입한 선배님은 그대로 로그인할 수 있어요.</p>
      )}
    </section>
  );
}
