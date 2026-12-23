import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { DISCLAIMER, NEUTRALITY } from "@/lib/constants";
import { accountLabel } from "@/lib/format";
import { Icon } from "./icons";

/** 멋선 로고(시안 B). header는 가로형, hero는 기본 조합. 원본은 public/brand에 있다. */
const LOGOS = {
  header: { src: "/brand/header-green.svg", width: 146, height: 32, className: "h-7 w-auto min-[360px]:h-8" },
  headerTight: { src: "/brand/header-green.svg", width: 146, height: 32, className: "h-6 w-auto min-[360px]:h-7 min-[400px]:h-8" },
  footer: { src: "/brand/header-white.svg", width: 146, height: 32, className: "h-8 w-auto" },
  hero: { src: "/brand/logo-green.svg", width: 1320, height: 829, className: "h-auto w-28 sm:w-40" },
};
export function Logo({ variant }: { variant: keyof typeof LOGOS }) {
  return <Image {...LOGOS[variant]} alt="멋선 MOTSUN" loading="eager" />;
}

const TONES = {
  green: "bg-green-01 text-green-10",
  solid: "bg-heritage text-white",
  gray: "bg-gray text-ink",
  blue: "bg-spirit/40 text-ink",
  orange: "bg-insight text-ink",
  purple: "bg-creative/60 text-ink",
};
export type Tone = keyof typeof TONES;

export function Badge({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function AccountMark({ school }: { school: boolean | null }) {
  return (
    <span className={`inline-flex items-center gap-0.5 text-sm ${school ? "font-medium text-heritage" : "text-ink/75"}`}>
      {school && <Icon name="check" className="size-4" />}
      {accountLabel(school)}
    </span>
  );
}

/** 사람 한 줄 소개: 이름, 학번, 계정 확인 여부 */
export function Person({
  name, year, school, className = "text-[15px]",
}: { name: ReactNode; year?: string | null; school: boolean | null; className?: string }) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 ${className}`}>
      <strong className="font-semibold">{name}</strong>
      {year && <span>{year}학번</span>}
      <AccountMark school={school} />
    </span>
  );
}

const NOTICE = { blue: "bg-spirit/25", orange: "bg-insight/45", green: "bg-green-01/60" };
export function Notice({ tone = "blue", children }: { tone?: keyof typeof NOTICE; children: ReactNode }) {
  return <div className={`rounded-lg px-4 py-3 text-[15px] text-pretty ${NOTICE[tone]}`}>{children}</div>;
}

export function PageTitle({
  title, back, children,
}: { title: string; back?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <header className="mb-5 sm:mb-6">
      {back && (
        <Link href={back.href} className="sub -mt-3 -ml-1 inline-flex min-h-11 items-center gap-0.5 pr-2 font-medium hover:text-green-10">
          <Icon name="left" />{back.label}
        </Link>
      )}
      <h1 className="title">{title}</h1>
      {children && <p className="mt-1.5 text-ink/75">{children}</p>}
    </header>
  );
}

/** 제목이 붙은 화면 구역 */
export function Section({
  title, aside, className = "mt-10", children,
}: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`space-y-3 ${className}`}>
      <h2 className="heading flex flex-wrap items-center gap-2">{title}{aside}</h2>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-ink/30 px-5 py-8 text-center text-ink/75">
      {children}
    </div>
  );
}

export function Field({
  label, htmlFor, hint, children,
}: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block font-semibold">{label}</label>
      {children}
      {hint && <p id={`${htmlFor}-hint`} className="text-sm text-ink/75">{hint}</p>}
    </div>
  );
}

export function Disclaimer() {
  return (
    <div className="space-y-2 text-[15px]">
      <p className="font-semibold">{DISCLAIMER}</p>
      <p>{NEUTRALITY}</p>
    </div>
  );
}

export type Station = { label: string; note?: string; state: "done" | "now" | "todo" };

/** 진행 단계를 노선도로 그린다. */
export function RouteLine({ stations }: { stations: Station[] }) {
  return (
    <ol>
      {stations.map((s, i) => (
        <li
          key={s.label}
          aria-current={s.state === "now" ? "step" : undefined}
          className="relative flex gap-3 pb-4 last:pb-0"
        >
          {i < stations.length - 1 && (
            <span
              aria-hidden
              className={`absolute top-4 left-[7px] h-full w-0.5 ${stations[i + 1].state === "todo" ? "bg-gray" : "bg-heritage"}`}
            />
          )}
          <span
            aria-hidden
            className={`relative mt-1 size-4 shrink-0 rounded-full border-[3px] ${
              s.state === "done"
                ? "border-heritage bg-heritage"
                : s.state === "now"
                  ? "border-heritage bg-insight"
                  : "border-gray bg-white"
            }`}
          />
          <span className="min-w-0">
            <span className={s.state === "now" ? "font-bold text-green-10" : s.state === "todo" ? "text-ink/75" : "font-semibold"}>
              {s.label}
            </span>
            {s.note && <span className="block text-[15px] text-ink/75">{s.note}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
