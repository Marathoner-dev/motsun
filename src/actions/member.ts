"use server";

import { redirect } from "next/navigation";
import { CONSENT_VERSION } from "@/lib/constants";
import { getUser, requireMember } from "@/lib/dal";
import { mutate } from "@/lib/rpc";
import {
  applySchema, firstIssue, offerSchema, onboardingSchema, proofSchema, receiveSchema,
  rejectProofSchema, reportSchema, requestSchema, uuid,
} from "@/lib/schemas";
import type { ActionState } from "@/lib/types";

const INVALID: ActionState = { error: "잘못된 요청이에요." };

export async function completeOnboarding(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await getUser())) redirect("/");
  const parsed = onboardingSchema.safeParse({
    grad_year: "",
    ...Object.fromEntries(form),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const { state } = await mutate("complete_onboarding", {
    p_name: v.name,
    p_student_no: v.student_no,
    p_department: v.department,
    p_grad_year: v.grad_year,
    p_consent_privacy: true,
    p_consent_sensitive: true,
    p_consent_third_party: true,
    p_consent_terms: true,
    p_consent_version: CONSENT_VERSION,
  });
  if (state?.error) return state;
  redirect("/board");
}

export async function createPost(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await requireMember();
  const message = form.get("message") ?? "";
  let args: Record<string, unknown>;

  if (me.role === "student") {
    const parsed = requestSchema.safeParse({
      region: form.get("region"),
      transport: form.getAll("transport"),
      amount: form.get("amount"),
      message,
    });
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    const v = parsed.data;
    args = {
      p_kind: "request", p_region: v.region, p_transport: v.transport,
      p_amount: v.amount, p_slots: 1, p_message: v.message,
    };
  } else {
    const parsed = offerSchema.safeParse({
      amount: form.get("amount"), slots: form.get("slots"), message,
    });
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    const v = parsed.data;
    args = {
      p_kind: "offer", p_region: null, p_transport: [],
      p_amount: v.amount, p_slots: v.slots, p_message: v.message,
      p_anonymous: form.get("anonymous") === "on",
    };
  }

  const { state, data } = await mutate("create_post", args);
  if (state?.error) return state;
  // 켜지 못해도 글은 올라간다. 글 상세에 꺼짐으로 보이고 거기서 다시 켤 수 있다.
  if (me.role === "alumni" && form.get("auto_accept") === "on") {
    await mutate("set_auto_accept", { p_post_id: data, p_on: true });
  }
  redirect(`/posts/${data}`);
}

export async function applyToPost(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = applySchema.safeParse({
    post_id: form.get("post_id"),
    amount: form.get("amount") ?? undefined,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  return (await mutate(
    "apply_to_post",
    {
      p_post_id: parsed.data.post_id,
      p_amount: parsed.data.amount ?? null,
      p_anonymous: form.get("anonymous") === "on",
    },
    "신청했어요. 글 작성자가 수락하면 매칭이 확정돼요.",
  )).state;
}

/** 실비만 받아 자동 수락을 켠 제안 글과 바로 확정한다. 어떤 글과 묶을지는 DB 함수가 고른다. */
export async function receiveSupport(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = receiveSchema.safeParse({ amount: form.get("amount") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { state, data } = await mutate("receive_support", { p_amount: parsed.data.amount });
  if (state?.error) return state;
  redirect(`/me/matches/${data}`);
}

/** id 하나만 받는 상태 전이 공통 처리 */
async function byId(form: FormData, fn: string, param: string, ok: string): Promise<ActionState> {
  await requireMember();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return INVALID;
  return (await mutate(fn, { [param]: id.data }, ok)).state;
}

export async function setAutoAccept(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return INVALID;
  const on = form.get("on") === "true";
  return (await mutate(
    "set_auto_accept", { p_post_id: id.data, p_on: on },
    on ? "자동 수락을 켰어요." : "자동 수락을 껐어요.",
  )).state;
}
export async function closePost(_: ActionState, form: FormData) {
  return byId(form, "close_post", "p_post_id", "글을 마감했어요.");
}
export async function confirmMatch(_: ActionState, form: FormData) {
  return byId(form, "confirm_match", "p_match_id", "매칭이 확정됐어요.");
}
export async function rejectApplication(_: ActionState, form: FormData) {
  return byId(form, "reject_application", "p_match_id", "신청을 거절했어요.");
}
export async function cancelMatch(_: ActionState, form: FormData) {
  return byId(form, "cancel_match", "p_match_id", "취소했어요.");
}
export async function markPaid(_: ActionState, form: FormData) {
  return byId(form, "mark_paid", "p_match_id", "송금 완료로 표시했어요.");
}
export async function confirmReceived(_: ActionState, form: FormData) {
  return byId(form, "confirm_received", "p_match_id", "입금을 확인했어요.");
}

export async function submitProof(input: unknown): Promise<ActionState> {
  await requireMember();
  const parsed = proofSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  return (await mutate("submit_proof", {
    p_match_id: v.match_id,
    p_spent_amount: v.spent,
    p_bank_name: v.bank,
    p_account_no: v.account_no,
    p_account_holder: v.account_holder,
    p_txn_paths: v.txn,
    p_receipt_paths: v.receipt,
    p_attendance_paths: v.attendance,
  }, "증빙을 제출했어요.")).state;
}

export async function rejectProof(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = rejectProofSchema.safeParse({
    match_id: form.get("id"), reason: form.get("reason") ?? "",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  return (await mutate(
    "reject_proof",
    { p_match_id: parsed.data.match_id, p_reason: parsed.data.reason },
    "증빙을 반려했어요. 재학생이 다시 제출할 수 있어요.",
  )).state;
}

export async function createReport(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = reportSchema.safeParse({ detail: "", ...Object.fromEntries(form) });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  return (await mutate("create_report", {
    p_target_type: v.target_type, p_target_id: v.target_id,
    p_reason: v.reason, p_detail: v.detail,
  }, "신고를 접수했어요. 운영자가 확인할게요.")).state;
}
