"use server";

import { revalidatePath } from "next/cache";
import { autoAcceptEmails, getAdminMatches, idleStudentEmails, lastMail, letterPeople, mailKindFor, pendingPeople, proofAgainTargets } from "@/lib/admin-matches";
import { getUser, requireAdmin } from "@/lib/dal";
import { acceptMail, autoAcceptMail, letterMail, mailContent, matchedMail, pendingMail, proofAgainMail, restoredMail, sendMails, studentNudgeMail, type MailKind } from "@/lib/mail";
import { uuid } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/lib/types";

const KINDS: MailKind[] = ["proof_request", "proof_review"];
const MAX_BATCH = 100;

/** id가 있으면 그 매칭만(다시 보내기 가능), 없으면 이번 단계에서 아직 안 보낸 대상 전체에 보낸다. */
export async function sendProofMail(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const kind = KINDS.find((k) => k === form.get("kind"));
  const rawId = form.get("id");
  const id = rawId === null ? null : uuid.safeParse(rawId);
  if (!kind || (id && !id.success)) return { error: "잘못된 요청이에요." };

  // 화면을 연 뒤 상태가 바뀌었을 수 있으므로 보내기 직전에 다시 읽는다.
  const targets = (await getAdminMatches())
    .filter((m) => mailKindFor(m) === kind)
    .filter((m) => (id ? m.id === id.data : !lastMail(m, kind)))
    .slice(0, MAX_BATCH);
  if (!targets.length) return { error: "보낼 대상이 없어요. 새로고침해서 확인해 주세요." };

  const result = await sendMails(
    targets.map((m) => ({
      to: (kind === "proof_request" ? m.student : m.alumni)!.email!,
      ...mailContent(kind, { matchId: m.id, dueAt: m.dueAt, rejected: Boolean(m.reject_reason) }),
    })),
    `${kind}|${targets.map((m) => `${m.id}:${m.mails.length}`).sort().join(",")}`,
  );
  if ("error" in result) return result;

  const { error } = await createAdminClient().from("email_log").insert(
    targets.map((m, i) => ({ match_id: m.id, kind, provider_id: result.ids[i] ?? null })),
  );
  revalidatePath("/admin/matches");
  if (error) {
    console.error("[motsun] email_log:", error.message);
    return { error: `${targets.length}통을 보냈지만 기록을 남기지 못했어요. 다시 보내지 마세요.` };
  }
  return { ok: `${targets.length}통을 보냈어요.` };
}

/** 증빙 전인 재학생 전원에게 한 번 더 부탁한다. 30분 안에 증빙 안내를 받은 사람은 뺀다. 100통씩 나누고 묶음마다 기록한다. */
export async function sendProofAgainMail(): Promise<ActionState> {
  await requireAdmin();
  const all = await getAdminMatches();
  const targets = proofAgainTargets(all);
  if (!targets.length) return { error: "보낼 대상이 없어요. 새로고침해서 확인해 주세요." };
  const done = all.filter((m) => m.final_amount !== null && ["proof_submitted", "paid", "completed"].includes(m.status));
  const about = {
    waiting: all.filter((m) => m.status === "pending").length,
    proofs: done.length,
    reopened: done.reduce((sum, m) => sum + m.amount - m.final_amount!, 0),
  };
  let sent = 0;
  for (let i = 0; i < targets.length; i += MAX_BATCH) {
    const batch = targets.slice(i, i + MAX_BATCH);
    const result = await sendMails(
      batch.map((m) => ({ to: m.student!.email!, ...proofAgainMail({ matchId: m.id, dueAt: m.dueAt, ...about }) })),
      `proof_again|${batch.map((m) => `${m.id}:${m.mails.length}`).sort().join(",")}`,
    );
    if ("error" in result) return { error: `${sent}통을 보낸 뒤 멈췄어요. ${result.error}` };
    sent += batch.length;
    const { error } = await createAdminClient().from("email_log").insert(
      batch.map((m, n) => ({ match_id: m.id, kind: "proof_request", provider_id: result.ids[n] ?? null })),
    );
    if (error) {
      console.error("[motsun] email_log:", error.message);
      return { error: `${sent}통을 보냈지만 기록을 남기지 못했어요. 다시 보내지 마세요.` };
    }
  }
  revalidatePath("/admin/matches");
  return { ok: `증빙 재안내 ${sent}통을 보냈어요.` };
}

/** 수락 대기 신청의 신청자나 수락할 글쓴이에게 한 통씩 보낸다. 신청자는 한 번만, 글쓴이는 2시간이 지나야 다시 보낸다. */
export async function sendPendingMail(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const kind = (["pending_notice", "accept_reminder"] as const).find((k) => k === form.get("kind"));
  if (!kind) return { error: "잘못된 요청이에요." };
  const content = kind === "pending_notice" ? pendingMail : acceptMail;
  const people = pendingPeople(await getAdminMatches(), kind).slice(0, MAX_BATCH);
  if (!people.length) return { error: "보낼 대상이 없어요. 새로고침해서 확인해 주세요." };
  const result = await sendMails(
    people.map((p) => ({ to: p.email, ...content(p.role) })),
    `${kind}|${people.flatMap((p) => p.matchIds.map((id) => `${id}:${p.lastSent}`)).sort().join(",")}`,
  );
  if ("error" in result) return result;
  const { error } = await createAdminClient().from("email_log").insert(
    people.flatMap((p, i) => p.matchIds.map((id) => ({ match_id: id, kind, provider_id: result.ids[i] ?? null }))),
  );
  revalidatePath("/admin/matches");
  if (error) {
    console.error("[motsun] email_log:", error.message);
    return { error: `${people.length}통을 보냈지만 기록을 남기지 못했어요. 다시 보내지 마세요.` };
  }
  return { ok: `${people.length}명에게 보냈어요.` };
}

/** 편지 쓰기 안내(재학생)나 편지 도착 안내(졸업생)를 한 사람에게 한 번만 보낸다. */
export async function sendLetterMail(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const kind = (["letter_write", "letter_arrived"] as const).find((k) => k === form.get("kind"));
  if (!kind) return { error: "잘못된 요청이에요." };
  const people = letterPeople(await getAdminMatches(), kind).slice(0, MAX_BATCH);
  if (!people.length) return { error: "보낼 대상이 없어요. 새로고침해서 확인해 주세요." };
  const result = await sendMails(
    people.map((p) => ({ to: p.email, ...letterMail(kind, p.matchIds) })),
    `${kind}|${people.flatMap((p) => p.matchIds).sort().join(",")}`,
  );
  if ("error" in result) return result;
  const { error } = await createAdminClient().from("email_log").insert(
    people.flatMap((p, i) => p.matchIds.map((id) => ({ match_id: id, kind, provider_id: result.ids[i] ?? null }))),
  );
  revalidatePath("/admin/matches");
  if (error) {
    console.error("[motsun] email_log:", error.message);
    return { error: `${people.length}통을 보냈지만 기록을 남기지 못했어요. 다시 보내지 마세요.` };
  }
  return { ok: `${people.length}명에게 보냈어요.` };
}

/**
 * 자동 수락을 켜지 않은 제안 글 작성자에게 한 통씩 보낸다.
 * 중복 방지 키를 고정해, 24시간 안에 다시 눌러도 Resend가 두 번째 발송을 막는다.
 */
export async function sendAutoAcceptMail(): Promise<ActionState> {
  await requireAdmin();
  const emails = await autoAcceptEmails();
  if (!emails.length) return { error: "보낼 대상이 없어요." };
  if (emails.length > MAX_BATCH) return { error: `대상이 ${MAX_BATCH}명을 넘어 한 번에 보낼 수 없어요.` };
  const result = await sendMails(emails.map((to) => ({ to, ...autoAcceptMail() })), "auto_accept_offer|1");
  return "error" in result ? result : { ok: `${result.ids.length}명에게 보냈어요.` };
}

/**
 * 가입만 하고 신청하지 않은 재학생에게 한 통씩 보낸다. 100명씩 나눈다.
 * 중복 방지 키를 묶음 번호로 고정해, 24시간 안에 대상이 바뀐 채 다시 눌러도 Resend가 발송을 거절한다.
 */
export async function sendStudentNudgeMail(): Promise<ActionState> {
  await requireAdmin();
  const emails = await idleStudentEmails();
  if (!emails.length) return { error: "보낼 대상이 없어요." };
  let sent = 0;
  for (let i = 0; i < emails.length; i += MAX_BATCH) {
    const result = await sendMails(
      emails.slice(i, i + MAX_BATCH).map((to) => ({ to, ...studentNudgeMail() })), `student_nudge|1|${i / MAX_BATCH}`,
    );
    if ("error" in result) return { error: `${sent}명에게 보낸 뒤 멈췄어요. ${result.error}` };
    sent += result.ids.length;
  }
  return { ok: `${sent}명에게 보냈어요.` };
}

/** 운영자가 이어 준 매칭의 양쪽에 한 통씩 보낸다. 중복 방지 키를 고정해 24시간 안에는 다시 눌러도 한 번만 나간다. */
export async function sendMatchedMail(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "잘못된 요청이에요." };
  const m = (await getAdminMatches()).find((x) => x.id === id.data);
  if (m?.status !== "confirmed" || !m.student?.email || !m.alumni?.email) return { error: "보낼 수 없는 매칭이에요." };
  const about = { matchId: m.id, dueAt: m.dueAt, applied: m.post?.kind === "request" };
  const result = await sendMails(
    [{ to: m.student.email, ...matchedMail("student", about) }, { to: m.alumni.email, ...matchedMail("alumni", about) }],
    `matched|${m.id}`,
  );
  return "error" in result ? result : { ok: `재학생과 선배에게 ${result.ids.length}통을 보냈어요.` };
}

/** 운영자가 되살린 매칭의 재학생에게 한 통 보낸다. 24시간 안에는 다시 눌러도 한 번만 나간다. */
export async function sendRestoredMail(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "잘못된 요청이에요." };
  const m = (await getAdminMatches()).find((x) => x.id === id.data);
  if (m?.status !== "confirmed" || !m.student?.email) return { error: "보낼 수 없는 매칭이에요." };
  const result = await sendMails(
    [{ to: m.student.email, ...restoredMail({ matchId: m.id, dueAt: m.dueAt }) }], `restored|${m.id}`,
  );
  return "error" in result ? result : { ok: `재학생에게 ${result.ids.length}통을 보냈어요.` };
}

/** 설정 확인용. 로그인한 관리자 본인에게만 보낸다. */
export async function sendTestMail(): Promise<ActionState> {
  await requireAdmin();
  const email = (await getUser())?.email;
  if (!email) return { error: "로그인 이메일을 확인할 수 없어요." };
  const sample = { matchId: "00000000-0000-0000-0000-000000000000", dueAt: new Date().toISOString() };
  const result = await sendMails(
    KINDS.map((k) => { const c = mailContent(k, sample); return { to: email, ...c, subject: `(테스트) ${c.subject}` }; }),
    `test|${email}|${Math.floor(Date.now() / 60_000)}`,
  );
  return "error" in result ? result : { ok: `${email}로 테스트 메일 2통을 보냈어요.` };
}
