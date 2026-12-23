"use client";

import { startTransition, useEffect } from "react";
import { openLetter, sendLetter } from "@/actions/letter";
import { ActionForm } from "@/components/action-form";
import { LetterFields } from "@/components/letter-fields";

export function LetterForm({ matchId, to }: { matchId: string; to: string }) {
  return (
    <ActionForm
      action={sendLetter} submit="편지 보내기" hidden={{ id: matchId }}
      confirm={{ title: "편지를 보낼까요?", body: `${to} 보내요. 보낸 뒤에는 고치거나 다시 보낼 수 없어요.` }}
    >
      <LetterFields to={to} />
    </ActionForm>
  );
}

/**
 * 편지가 화면에 나온 뒤 처음 연 시각을 남긴다.
 * 페이지를 그리는 중에 남기면 미리 불러오기만 해도 읽은 것이 되므로 브라우저에서 부른다.
 */
export function LetterOpened({ matchId }: { matchId: string }) {
  useEffect(() => {
    startTransition(() => openLetter(matchId));
  }, [matchId]);
  return null;
}
