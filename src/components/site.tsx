import Link from "next/link";
import { signOut } from "@/actions/auth";
import { OPERATOR_CONTACT, OPERATOR_NAME } from "@/lib/constants";
import { getMyRideId, getRole, getServiceStatus, getTaxi, getUser, isAdmin } from "@/lib/dal";
import { HeaderFrame, NavLink } from "./site-nav";
import { Disclaimer, Logo } from "./ui";

/** 택시 메뉴는 회원에게만. 탭이 닫힌 뒤에는 졸업생과 아직 방에 있는 재학생에게만 남긴다. */
async function showTaxi(): Promise<boolean> {
  const [role, { phase }] = await Promise.all([getRole(), getTaxi()]);
  if (!role || phase === "off") return false;
  return phase !== "after" || role === "alumni" || (await getMyRideId()) !== null;
}

export async function SiteHeader() {
  const [user, admin, taxi] = await Promise.all([getUser(), isAdmin(), showTaxi()]);
  const tight = taxi && admin;
  return (
    <HeaderFrame guest={!user}>
      <div className="mx-auto flex h-14 max-w-2xl justify-between px-4">
        <Link href="/" className="flex shrink-0 items-center"><Logo variant={tight ? "headerTight" : "header"} /></Link>
        {user ? (
          <nav
            aria-label="주 메뉴"
            className={`flex text-[15px] ${tight ? "-mr-1 min-[360px]:-mr-1.5 min-[400px]:-mr-2.5" : "-mr-1.5 min-[360px]:-mr-2.5"}`}
          >
            <NavLink href="/board" under="/posts" tight={tight}>게시판</NavLink>
            {taxi && <NavLink href="/taxi" tight={tight}>택시</NavLink>}
            <NavLink href="/me" tight={tight}>내 활동</NavLink>
            {admin && <NavLink href="/admin" tight={tight}>관리</NavLink>}
          </nav>
        ) : (
          <Link href="/#login" className="-mr-2 flex items-center px-2 text-[15px] font-semibold text-heritage hover:text-green-10">
            로그인
          </Link>
        )}
      </div>
    </HeaderFrame>
  );
}

/** 마감 배너. 사유(한도·중지·시각)는 밝히지 않는다. */
export async function StatusBanner() {
  const { open, matchDeadline } = await getServiceStatus();
  const reopens = matchDeadline !== null && new Date() < new Date(matchDeadline);
  if (open) return null;
  return (
    <div role="status" className="bg-insight">
      <p className="mx-auto max-w-2xl px-4 py-2.5 text-sm font-medium">
        {reopens
          ? "지금은 새 매칭이 잠시 멈췄어요. 다른 학우의 증빙이나 취소로 한도가 열리면 다시 신청할 수 있어요. "
          : "신규 매칭이 마감됐어요. "}
        이미 확정된 매칭의 증빙 제출, 송금, 입금 확인은 계속할 수 있어요.
      </p>
    </div>
  );
}

export async function SiteFooter() {
  const user = await getUser();
  return (
    <footer className="on-green mt-14 bg-green-10 text-white">
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <Logo variant="footer" />
        <Disclaimer />
        <nav aria-label="안내" className="flex flex-wrap gap-x-5 text-sm font-semibold">
          <Link className="flex min-h-11 items-center underline underline-offset-4" href="/terms">이용약관</Link>
          <Link className="flex min-h-11 items-center underline underline-offset-4" href="/privacy">개인정보처리방침</Link>
          <Link className="flex min-h-11 items-center underline underline-offset-4" href="/faq">자주 묻는 질문</Link>
          {user && (
            <form action={signOut}>
              <button className="min-h-11 underline underline-offset-4">로그아웃</button>
            </form>
          )}
        </nav>
        <p className="text-sm text-white/85">운영자 {OPERATOR_NAME} · 문의 {OPERATOR_CONTACT}</p>
      </div>
    </footer>
  );
}

/** 모든 페이지의 본문 틀. 이동할 때마다 마감 상태를 새로 확인하도록 배너를 여기에 둔다. */
export function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <>
      <StatusBanner />
      <main className={`mx-auto w-full flex-1 px-4 pt-5 sm:pt-8 ${wide ? "max-w-5xl" : "max-w-2xl"}`}>{children}</main>
    </>
  );
}
