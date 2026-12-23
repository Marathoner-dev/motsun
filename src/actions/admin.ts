"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/dal";
import { errorMessage } from "@/lib/errors";
import { firstIssue, settingsSchema, taxiSettingsSchema, uuid } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/lib/types";

async function run(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionState> {
  const { error } = await createAdminClient().rpc(fn, args);
  revalidatePath("/", "layout");
  return error ? { error: errorMessage(error.message) } : { ok };
}

async function runById(form: FormData, fn: string, param: string, ok: string): Promise<ActionState> {
  await requireAdmin();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "잘못된 요청이에요." };
  return run(fn, { [param]: id.data }, ok);
}

export async function setPaused(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const paused = form.get("paused") === "true";
  return run("admin_set_paused", { p_paused: paused },
    paused ? "신규 매칭을 일시중지했어요." : "신규 매칭을 다시 열었어요.");
}

export async function setAlumniIntake(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const paused = form.get("paused") === "true";
  return run("admin_set_alumni_intake", { p_paused: paused },
    paused ? "졸업생 가입과 새 제안을 닫았어요." : "졸업생 가입과 새 제안을 다시 열었어요.");
}

export async function updateSettings(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = settingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  return run("admin_update_settings", {
    p_cap_total: v.cap_total, p_cap_warn: v.cap_warn, p_cap_per_person: v.cap_per_person,
    p_match_deadline: v.match_deadline, p_proof_deadline: v.proof_deadline,
  }, "설정을 저장했어요.");
}

export async function updateTaxi(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = taxiSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  return run("admin_set_taxi", {
    p_enabled: v.enabled, p_open_at: v.open_at, p_close_at: v.close_at, p_openchat_url: v.openchat_url,
    p_openchat_code: v.openchat_code,
  }, "귀가 택시 설정을 저장했어요.");
}

/** 예약 시각을 기다리지 않고 지금 연다. */
export async function openTaxiNow(): Promise<ActionState> {
  await requireAdmin();
  return run("admin_open_taxi_now", {}, "귀가 택시를 열었어요.");
}

export async function adminCancelMatch(_: ActionState, form: FormData) {
  return runById(form, "admin_cancel_match", "p_match_id", "매칭을 취소했어요.");
}
export async function adminClosePost(_: ActionState, form: FormData) {
  return runById(form, "admin_close_post", "p_post_id", "글을 내렸어요.");
}
export async function adminCloseRide(_: ActionState, form: FormData) {
  return runById(form, "admin_close_ride", "p_ride_id", "방을 닫았어요.");
}
export async function hideLetter(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "잘못된 요청이에요." };
  const hidden = form.get("hidden") === "true";
  return run("admin_hide_letter", { p_match_id: id.data, p_hidden: hidden },
    hidden ? "편지를 가렸어요." : "편지를 다시 보이게 했어요.");
}
export async function resolveReport(_: ActionState, form: FormData) {
  return runById(form, "admin_resolve_report", "p_report_id", "처리 완료로 바꿨어요.");
}
