import { setAutoAccept } from "@/actions/taxi";
import { won } from "@/lib/format";
import type { TaxiOffer } from "@/lib/types";
import { ActionForm } from "./action-form";
import { Badge } from "./ui";

/** 졸업생이 제안 글마다 귀가 택시 자동 수락을 켜고 끈다. 켜 둔 글이 없으면 아무것도 저절로 확정되지 않는다. */
export function AutoAccept({ offers, className = "" }: { offers: TaxiOffer[]; className?: string }) {
  if (offers.length === 0) return null;
  return (
    <section aria-labelledby="auto-accept" className={`card ${className}`}>
      <h2 id="auto-accept" className="heading">귀가 택시 자동 수락</h2>
      <p className="sub mt-1">
        켜면 택시 탭이 열리는 때부터 택시비가 필요한 재학생과 바로 매칭돼요. 재학생을 미리 보고 고를 수는 없어요.
        언제든 끌 수 있고, 증빙 제출 전에는 매칭도 취소할 수 있어요.
      </p>
      <ul className="mt-4 divide-y divide-gray border-t border-gray">
        {offers.map((o) => {
          const on = o.taxi_auto_accept;
          return (
            <li key={o.id} className="space-y-3 py-4 last:pb-0">
              <p className="flex items-center justify-between gap-3">
                <span>
                  <strong className="font-semibold">1인당 {won(o.amount)}</strong>
                  <span className="text-ink/75"> · {o.slots}명 중 {o.slots_left}명 남음</span>
                </span>
                <Badge tone={on ? "solid" : "gray"}>{on ? "켜짐" : "꺼짐"}</Badge>
              </p>
              <ActionForm
                action={setAutoAccept} submit={on ? "자동 수락 끄기" : "자동 수락 켜기"}
                variant={on ? "quiet" : "secondary"} hidden={{ id: o.id, on: String(!on) }} className="space-y-3"
                confirm={on ? undefined : {
                  title: "자동 수락을 켤까요?",
                  body: `1인 택시비가 ${won(o.amount)} 이하인 재학생과 바로 확정돼요. 매칭 금액은 재학생이 낼 1인 몫이에요.\n재학생을 미리 보고 고를 수는 없어요.`,
                }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
