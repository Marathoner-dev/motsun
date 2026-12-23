"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { currentNotice, NoticeBody, type NoticeProps } from "./taxi-notice";

/** 자체 팝업이 있는 증빙 화면, 관리 화면, 새 창으로 여는 약관·방침, 택시 방 화면에서는 띄우지 않는다. */
const SKIP = /^\/((admin|me\/matches|terms|privacy)(\/|$)|taxi\/.)/;

const TEAM_LETTER = "motsun-notice-1224-team-letter";
const seen = (key: string) => {
  try { return localStorage.getItem(key) !== null; } catch { return false; }
};

/** 지금 상태에 맞는 공지와, 회원에게만 보이는 운영팀 편지 안내. 공지가 바뀌면 key가 달라져 새로 뜬다. */
export function NoticePopup(props: NoticeProps) {
  const notice = currentNotice(props);
  return (
    <>
      {notice && <Popup key={notice.keys[0]} {...props} title={notice.title} keys={notice.keys} />}
      {props.role && <TeamLetterPopup after={notice?.keys[0]} />}
    </>
  );
}

/** 한 번만 띄운다. 먼저 뜰 공지(after)를 아직 안 봤으면 겹치지 않게 다음에 들어왔을 때로 미룬다. */
function TeamLetterPopup({ after }: { after?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const skip = SKIP.test(usePathname());
  const close = () => dialog.current?.close();

  useEffect(() => {
    if (skip || seen(TEAM_LETTER) || (after && !seen(after))) return;
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [skip, after]);

  return (
    <dialog
      ref={dialog} aria-labelledby="team-letter-popup-title" className="dialog m-auto"
      onClose={() => { try { localStorage.setItem(TEAM_LETTER, "1"); } catch {} }}
    >
      <h2 id="team-letter-popup-title" className="heading mb-3">멋선 운영팀에게 편지를 남겨 주세요</h2>
      <p>멋선을 쓰면서 좋았던 점, 아쉬웠던 점, 하고 싶은 말을 편하게 적어 주세요. 재학생도 졸업생도 쓸 수 있어요.</p>
      <p className="sub mt-2">운영팀만 읽어요. 쓰고 싶은 분만 쓰시면 돼요.</p>
      <div className="mt-6 space-y-2">
        <Link href="/#team-letter" onClick={close} className="btn btn-primary w-full">편지 쓰러 가기</Link>
        <button type="button" onClick={close} className="btn btn-quiet w-full">닫기</button>
      </div>
    </dialog>
  );
}

/** 브라우저마다 한 번만 띄운다. 저장이 막힌 브라우저에서는 들어올 때마다 보인다. */
function Popup({ title, keys, ...notice }: NoticeProps & { title: string; keys: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const skip = SKIP.test(usePathname());
  const seenKey = keys[0];
  const close = () => dialog.current?.close();

  useEffect(() => {
    if (!skip && !seen(seenKey) && !dialog.current?.open) dialog.current?.showModal();
  }, [skip, seenKey]);

  return (
    <dialog
      ref={dialog} aria-labelledby="notice-popup-title" className="dialog m-auto"
      onClose={() => { try { keys.forEach((k) => localStorage.setItem(k, "1")); } catch {} }}
    >
      <h2 id="notice-popup-title" className="heading mb-3">{title}</h2>
      <NoticeBody {...notice} onGo={close} />
      <button
        type="button" onClick={close}
        className={`btn mt-6 w-full ${notice.phase === "open" && notice.role ? "btn-quiet" : "btn-primary"}`}
      >
        {notice.phase === "open" && notice.role ? "닫기" : "확인했어요"}
      </button>
    </dialog>
  );
}
