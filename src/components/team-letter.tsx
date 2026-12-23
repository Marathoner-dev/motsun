import { sendTeamLetter, setTeamLetterShare } from "@/actions/letter";
import { getMyTeamLetters } from "@/lib/dal";
import { kst } from "@/lib/format";
import { ActionForm } from "./action-form";
import { LetterFields } from "./letter-fields";
import { Badge } from "./ui";

const MAX = 5;

function Form() {
  return (
    <ActionForm
      action={sendTeamLetter} submit="운영팀에게 보내기"
      confirm={{ title: "편지를 보낼까요?", body: "멋선 운영팀에게 보내요. 보낸 뒤에는 고칠 수 없어요." }}
    >
      <LetterFields to="멋선 운영팀에게" />
    </ActionForm>
  );
}

/** 메인 화면에서 가입한 회원에게 보이는 운영팀 편지 칸. 조회에 실패하면 이 칸만 빠지고 메인 화면은 그대로 보인다. */
export async function TeamLetter() {
  const letters = await getMyTeamLetters();
  if (!letters) return null;
  return (
    <section id="team-letter" aria-labelledby="team-letter-title" className="card mt-8 scroll-mt-4 space-y-5">
      <div>
        <h2 id="team-letter-title" className="heading">멋선 운영팀에게 편지 쓰기</h2>
        <p className="sub mt-0.5">하고 싶은 말을 편하게 남겨 주세요. 재학생도 졸업생도 쓸 수 있어요.</p>
        <p className="sub">
          운영팀만 읽고, 이름과 학번 앞자리, 재학생·졸업생 구분이 함께 보여요. 답장은 드리지 못하니 문의는 화면 맨 아래 운영자 연락처로 보내 주세요.
        </p>
      </div>
      {letters.length === 0 ? <Form /> : (
        <>
          <p role="status" className="rounded-lg bg-green-01 px-4 py-3 text-[15px] font-medium">편지가 운영팀에게 도착했어요. 고마워요.</p>
          <details>
            <summary className="min-h-11 content-center font-medium underline underline-offset-4">내가 보낸 편지 {letters.length}통 보기</summary>
            <ul className="mt-2 space-y-4">
              {letters.map((l) => (
                <li key={l.id} className="space-y-3 rounded-lg bg-beige p-4">
                  <p className="whitespace-pre-wrap wrap-anywhere">{l.body}</p>
                  <p className="sub">{kst(l.created_at)}</p>
                  <p className="flex items-start justify-between gap-3 text-[15px]">
                    이름을 빼고 멋선 기록에 싣기
                    <Badge tone={l.share_ok ? "solid" : "gray"}>{l.share_ok ? "동의함" : "동의 안 함"}</Badge>
                  </p>
                  <ActionForm
                    action={setTeamLetterShare} submit={l.share_ok ? "동의 끄기" : "동의 켜기"} variant="quiet"
                    hidden={{ id: l.id, on: String(!l.share_ok) }} className="space-y-3"
                  />
                </li>
              ))}
            </ul>
          </details>
          {letters.length < MAX && (
            // 보낼 때마다 key가 바뀌어 입력칸이 비고 접힌다.
            <details key={letters.length}>
              <summary className="min-h-11 content-center font-medium underline underline-offset-4">한 통 더 쓰기</summary>
              <div className="mt-3"><Form /></div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
