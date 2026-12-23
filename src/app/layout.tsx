import type { Metadata, Viewport } from "next";
import { NoticePopup } from "@/components/intake-popup";
import { SiteFooter, SiteHeader } from "@/components/site";
import { TaxiClock } from "@/components/taxi-clock";
import { getIntakePaused, getRole, getTaxi } from "@/lib/dal";
import { openLabel } from "@/lib/format";
import "./globals.css";

const description =
  "학생총회 참석에 실제로 든 교통비를 졸업생이 재학생에게 직접 송금으로 지원하도록 연결하는 비공식 개인 서비스입니다.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: "멋선 MOTSUN | 멋진 선배가 되자", template: "%s | 멋선" },
  description,
  openGraph: { title: "멋선 MOTSUN | 멋진 선배가 되자", description, locale: "ko_KR", type: "website" },
};

// 모든 화면이 로그인 상태와 마감 여부에 따라 달라진다. 환경변수 없이 빌드해도 정적으로 굳지 않게 한다.
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#ffffff" };

// 주소 끝에 마침표가 붙은 채(example.com.) 들어오면 로그인과 버튼이 모두 막힌다. 바른 주소로 바로 옮긴다.
const FIX_DOT_HOST =
  "var l=location;if(l.hostname.slice(-1)==='.')l.replace(l.protocol+'//'+l.hostname.slice(0,-1)+(l.port?':'+l.port:'')+l.pathname+l.search+l.hash)";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [{ openchat_url, openchat_code, ...taxi }, paused, role] = await Promise.all([getTaxi(), getIntakePaused(), getRole()]);
  return (
    <html lang="ko">
      <head>
        <script dangerouslySetInnerHTML={{ __html: FIX_DOT_HOST }} />
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body className="flex min-h-dvh flex-col">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
        <NoticePopup
          phase={taxi.phase} opens={openLabel(taxi.open_at, Date.parse(taxi.server_now))}
          paused={paused} role={role} chatUrl={openchat_url} chatCode={openchat_code}
        />
        <TaxiClock taxi={taxi} />
      </body>
    </html>
  );
}
