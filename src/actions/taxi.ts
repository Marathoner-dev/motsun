"use server";

import { redirect } from "next/navigation";
import { requireMember } from "@/lib/dal";
import { mutate } from "@/lib/rpc";
import { firstIssue, rideEditSchema, rideSchema, uuid } from "@/lib/schemas";
import type { ActionState } from "@/lib/types";

const INVALID: ActionState = { error: "잘못된 요청이에요." };

export async function createRide(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = rideSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const { state, data } = await mutate("create_ride", {
    p_region: v.region, p_area: v.area, p_depart_at: v.depart_at, p_est_fare: v.est_fare,
    p_memo: v.memo, p_agreed: true, p_companion: v.companion,
  });
  if (state?.error) return state;
  redirect(`/taxi/${data}`);
}

/** id 하나로 방이나 신청의 상태를 바꾸는 공통 처리 */
async function byId(
  form: FormData, fn: string, param: string, ok?: string, more: Record<string, unknown> = {},
) {
  await requireMember();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { state: INVALID, data: null };
  return mutate(fn, { [param]: id.data, ...more }, ok);
}

export async function joinRide(_: ActionState, form: FormData): Promise<ActionState> {
  return (await byId(form, "join_ride", "p_ride_id", undefined, { p_agreed: form.get("agree") === "on" })).state;
}

export async function leaveRide(_: ActionState, form: FormData): Promise<ActionState> {
  const { state } = await byId(form, "leave_ride", "p_ride_id");
  if (state?.error) return state;
  redirect("/taxi");
}

export async function updateRide(_: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = rideEditSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  return (await mutate("update_ride", {
    p_ride_id: v.id, p_est_fare: v.est_fare, p_depart_at: v.depart_at,
  }, "방 정보를 고쳤어요.")).state;
}

export async function setRideOpen(_: ActionState, form: FormData): Promise<ActionState> {
  const open = form.get("open") === "true";
  return (await byId(form, "update_ride", "p_ride_id",
    open ? "다시 모집해요." : "모집을 마감했어요.", { p_open: open })).state;
}

export async function requestRideSupport(_: ActionState, form: FormData): Promise<ActionState> {
  return (await byId(form, "request_ride_support", "p_ride_id")).state;
}

/** 택시 지원 신청도 글이므로 기존 글 마감 함수로 취소한다. */
export async function cancelRideSupport(_: ActionState, form: FormData): Promise<ActionState> {
  return (await byId(form, "close_post", "p_post_id", "신청을 취소했어요.")).state;
}

export async function setAutoAccept(_: ActionState, form: FormData): Promise<ActionState> {
  const on = form.get("on") === "true";
  return (await byId(form, "set_taxi_auto_accept", "p_post_id",
    on ? "자동 수락을 켰어요." : "자동 수락을 껐어요.", { p_on: on })).state;
}

/** 누르는 즉시 확정되므로 성공하면 매칭 상세로 보낸다. */
export async function supportRideRequest(_: ActionState, form: FormData): Promise<ActionState> {
  const { state, data } = await byId(form, "support_ride_request", "p_post_id", undefined,
    { p_anonymous: form.get("anonymous") === "on" });
  if (state?.error) return state;
  redirect(`/me/matches/${data}`);
}
