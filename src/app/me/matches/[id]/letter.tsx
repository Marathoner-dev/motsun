import { setLetterShare } from "@/actions/letter";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { getLetter } from "@/lib/dal";
import { kst } from "@/lib/format";
import type { MyMatch } from "@/lib/types";
import { LetterForm, LetterOpened } from "./letter-form";

const Body = ({ children }: { children: string }) => (
  <p className="rounded-lg bg-beige px-4 py-3 whitespace-pre-wrap">{children}</p>
);

/** 재학생: 아직 안 썼으면 쓰기, 보냈으면 내 편지와 선택 동의. */
export async function StudentLetter({ match: m }: { match: MyMatch }) {
  // 완전 익명이면 DB가 이름 대신 '익명'을 준다.
  const to = `${m.counterpart_name} 선배님께`;
  if (m.letter === "write") {
    return (
      <section id="letter" aria-labelledby="letter-title" className="card scroll-mt-4 space-y-5">
        <div>
          <h2 id="letter-title" className="heading">선배님께 편지 쓰기</h2>
          <p className="sub mt-0.5">한 번만 보낼 수 있고, 매칭된 선배님께만 보여요.</p>
          <p className="sub">꼭 쓰지 않아도 괜찮아요. 쓰지 않아도 지원에는 아무 영향이 없어요.</p>
        </div>
        <LetterForm matchId={m.id} to={to} />
      </section>
    );
  }

  const letter = await getLetter(m.id);
  if (!letter?.body) return null;
  const on = letter.share_ok === true;
  return (
    <section id="letter" aria-labelledby="letter-title" className="card scroll-mt-4 space-y-4">
      <div>
        <h2 id="letter-title" className="heading">내가 보낸 편지</h2>
        <p className="sub mt-0.5">{kst(letter.created_at)}에 보냈어요. 매칭된 선배님께만 보여요.</p>
      </div>
      <Body>{letter.body}</Body>
      <div className="space-y-3 border-t border-gray pt-4">
        <div>
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-semibold">이름을 빼고 멋선 기록에 실어도 좋아요 (선택)</h3>
            <Badge tone={on ? "solid" : "gray"}>{on ? "켜짐" : "꺼짐"}</Badge>
          </div>
          <p className="mt-1 text-sm text-ink/75">이름, 학번, 금액은 싣지 않아요. 언제든 켜고 끌 수 있어요.</p>
        </div>
        <ActionForm
          action={setLetterShare} submit={on ? "동의 끄기" : "동의 켜기"} variant="quiet"
          hidden={{ id: m.id, on: String(!on) }} className="space-y-3"
        />
      </div>
    </section>
  );
}

/** 졸업생: 받은 편지. 상대 이름은 아래 매칭 정보와 같은 값만 쓴다. */
export async function AlumniLetter({ match: m }: { match: MyMatch }) {
  const letter = await getLetter(m.id);
  if (!letter) return null;
  return (
    <section aria-labelledby="letter-title" className="card mb-4 space-y-3 border-heritage">
      <h2 id="letter-title" className="heading">후배에게서 편지가 왔어요</h2>
      {letter.body === null ? (
        <p className="text-ink/75">신고를 확인한 운영자가 이 편지를 가려서 내용이 보이지 않아요.</p>
      ) : (
        <>
          <Body>{letter.body}</Body>
          <p className="sub">
            {m.counterpart_name && <>{m.counterpart_name} · </>}{kst(letter.created_at)}
          </p>
          <p className="text-sm text-ink/75">편지에 문제가 있으면 이 화면 맨 아래 &lsquo;신고&rsquo;로 알려 주세요.</p>
          {m.letter === "new" && <LetterOpened matchId={m.id} />}
        </>
      )}
    </section>
  );
}
