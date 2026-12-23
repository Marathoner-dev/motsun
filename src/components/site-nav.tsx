"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** 로그인 전 메인에는 큰 로고와 로그인 버튼이 바로 보이므로 헤더를 그리지 않는다. */
export function HeaderFrame({ guest, children }: { guest: boolean; children: ReactNode }) {
  if (usePathname() === "/" && guest) return null;
  return <header className="border-b border-gray bg-white">{children}</header>;
}

/** under: 이 메뉴에 속하는 다른 주소. tight: 메뉴가 네 개일 때 좁은 화면에서 넘치지 않게 간격을 줄인다. */
export function NavLink({
  href, under, tight = false, children,
}: { href: string; under?: string; tight?: boolean; children: ReactNode }) {
  const path = usePathname();
  const current = [href, under].some((p) => p && (path === p || path.startsWith(`${p}/`)));
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`flex items-center border-y-[3px] border-transparent font-semibold whitespace-nowrap text-ink/75 transition-colors hover:text-green-10 aria-[current=page]:border-b-heritage aria-[current=page]:text-green-10 ${
        tight ? "px-1 min-[360px]:px-1.5 min-[400px]:px-2.5" : "px-1.5 min-[360px]:px-2.5"}`}
    >
      {children}
    </Link>
  );
}
