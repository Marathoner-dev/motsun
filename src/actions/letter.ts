"use server";

import { requireMember } from "@/lib/dal";
import { mutate } from "@/lib/rpc";
import { firstIssue, letterSchema, teamLetterSchema, uuid } from "@/lib/schemas";
import type { ActionState } from "@/lib/types";

const INVALID: ActionState = { error: "잘못된 요청이에요." };

export async function sendLetter(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = letterSchema.safeParse({ match_id: form.get("id"), body: form.get("body") ?? "" });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  return (await mutate("write_letter", {
    p_match_id: parsed.data.match_id, p_body: parsed.data.body, p_share: form.get("share") === "on",
  }, "편지를 보냈어요.")).state;
}

/** 이름을 빼고 멋선 기록에 실어도 된다는 선택 동의를 켜고 끈다. */
export async function setLetterShare(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return INVALID;
  const on = form.get("on") === "true";
  return (await mutate("set_letter_share", { p_match_id: id.data, p_on: on },
    on ? "동의를 켰어요." : "동의를 껐어요.")).state;
}

/** 졸업생이 편지를 처음 연 시각을 남긴다. 남기지 못해도 읽는 데는 문제가 없어 화면에 알리지 않는다. */
export async function openLetter(matchId: string): Promise<void> {
  await requireMember();
  const id = uuid.safeParse(matchId);
  if (id.success) await mutate("open_letter", { p_match_id: id.data });
}

/** 재학생이든 졸업생이든 가입한 회원이 운영팀에게 보낸다. 통수 제한은 DB가 지킨다. */
export async function sendTeamLetter(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = teamLetterSchema.safeParse({ body: form.get("body") ?? "" });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  return (await mutate("write_team_letter", { p_body: parsed.data.body, p_share: form.get("share") === "on" }, "편지를 보냈어요.")).state;
}

export async function setTeamLetterShare(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return INVALID;
  const on = form.get("on") === "true";
  return (await mutate("set_team_letter_share", { p_id: id.data, p_on: on },
    on ? "동의를 켰어요." : "동의를 껐어요.")).state;
}
