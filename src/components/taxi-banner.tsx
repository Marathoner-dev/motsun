import Link from "next/link";
import { getTaxi } from "@/lib/dal";
import { openLabel } from "@/lib/format";
import type { Role } from "@/lib/types";
import { Icon } from "./icons";

/** 게시판 위쪽에서 택시 탭으로 보내는 안내. 열리기 전과 열려 있는 동안에만 보인다. */
export async function TaxiBanner({ role }: { role: Role }) {
  const { phase, open_at, server_now } = await getTaxi();
  if (phase !== "before" && phase !== "open") return null;
  const before = phase === "before";
  return (
    <Link href="/taxi" className="card mb-3 flex items-center gap-2 border-heritage">
      <span className="min-w-0 flex-1">
        <strong className="block font-bold text-green-10">
          {before ? `귀가 택시, ${openLabel(open_at, Date.parse(server_now))}에 열려요` : "귀가 택시가 열렸어요"}
        </strong>
        <span className="sub block">
          {role === "student"
            ? "방향이 비슷한 친구와 함께 타고 택시비 지원도 신청해요."
            : before ? "내 제안 글의 자동 수락을 미리 켜 둘 수 있어요." : "자동 수락을 켜 두면 택시비가 필요한 재학생과 바로 매칭돼요."}
        </span>
      </span>
      <Icon name="right" className="-mr-1 size-5 text-ink/60" />
    </Link>
  );
}
