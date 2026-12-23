import "server-only";
import type { User } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { adminEmails, isConfigured } from "./env";
import { sharedIntakePaused, sharedStats, sharedStatus, sharedTaxi } from "./shared";
import { createClient } from "./supabase/server";
import type { Letter, MyMatch, Profile, PublicStats, Role, TaxiOffer, TaxiState, TeamLetter } from "./types";

export const getUser = cache(async (): Promise<User | null> => {
  if (!isConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, role, name, student_no, department, grad_year, school_account")
    .eq("id", user.id)
    .is("purged_at", null)
    .maybeSingle();
  if (error) throw new Error(`profile: ${error.message}`);
  return data;
});

/** 지금 로그인 방식으로 가입할 수 있는 역할. 허용되지 않은 방식이면 null. */
export async function getLoginRole(): Promise<Role | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("login_role");
  if (error) throw new Error(`login_role: ${error.message}`);
  return data;
}

/** 가입까지 마친 회원만. 아니면 알맞은 화면으로 보낸다. */
export async function requireMember(): Promise<Profile> {
  if (!(await getUser())) redirect("/");
  return (await getProfile()) ?? redirect("/onboarding");
}

export async function isAdmin(): Promise<boolean> {
  const user = await getUser();
  // Google이 소유를 확인한 이메일만 관리자 목록과 비교한다.
  const viaGoogle = (user?.app_metadata.providers as string[] | undefined)?.includes("google");
  return Boolean(user?.email && viaGoogle && adminEmails().includes(user.email.toLowerCase()));
}

/** 관리자가 아니면 존재하지 않는 페이지처럼 보인다. */
export async function requireAdmin() {
  if (!(await isAdmin())) notFound();
}

export type ServiceStatus = {
  open: boolean;
  matchDeadline: string | null;
  proofDeadline: string | null;
};

/** 공개 상태. 열림/마감과 기한만 다루고 금액은 조회하지 않는다. */
export const getServiceStatus = cache(async (): Promise<ServiceStatus> => {
  const closed = { open: false, matchDeadline: null, proofDeadline: null };
  if (!isConfigured) return closed;
  try {
    return await sharedStatus();
  } catch (e) {
    console.error("[motsun]", e);
    // 확인하지 못한 것을 마감으로 보여주지 않는다. 실제 허용 여부는 신청할 때 DB가 판정한다.
    return { ...closed, open: true };
  }
});

/** 졸업생 신규 가입과 새 지원 제안을 닫아 뒀는지. 실제 차단은 DB가 하므로 조회에 실패하면 안내만 빠진다. */
export const getIntakePaused = cache(async (): Promise<boolean> => {
  if (!isConfigured) return false;
  try {
    return await sharedIntakePaused();
  } catch (e) {
    console.error("[motsun]", e);
    return false;
  }
});

/** 귀가 택시가 열렸는지. 판정은 DB 시각으로 한다. 조회에 실패하면 기능이 없는 것처럼 보여 다른 화면을 막지 않는다. */
export const getTaxi = cache(async (): Promise<TaxiState> => {
  const now = new Date().toISOString();
  const off: TaxiState = { server_now: now, phase: "off", open_at: now, close_at: now, openchat_url: null, openchat_code: null };
  if (!isConfigured) return off;
  let shared: TaxiState;
  try {
    shared = await sharedTaxi();
  } catch (e) {
    console.error("[motsun]", e);
    return off;
  }
  // 오픈채팅 링크는 열려 있는 동안 회원에게만 나가므로 그때만 본인 권한으로 다시 묻는다.
  if (shared.phase !== "open" || !(await getUser())) return shared;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("taxi_state").maybeSingle<TaxiState>();
  if (error) console.error("[motsun] taxi_state:", error.message);
  return data ?? shared;
});

/** 레이아웃용 역할. 비회원이거나 확인하지 못하면 null이고, 오류로 화면 전체를 막지 않는다. */
export const getRole = cache(async (): Promise<Role | null> =>
  getProfile().then((p) => p?.role ?? null, () => null));

/** 재학생이 지금 들어가 있는 방의 id */
export const getMyRideId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_ride");
  if (error) console.error("[motsun] my_ride:", error.message);
  return data ?? null;
});

/** 자동 수락을 켜고 끌 수 있는 내 제안 글. 자리가 없어도 켜 둔 글은 끌 수 있게 함께 보여준다. */
export const getTaxiOffers = cache(async (): Promise<TaxiOffer[]> => {
  const me = await getProfile();
  if (me?.role !== "alumni" || (await getTaxi()).phase === "off") return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("posts")
    .select("id, amount, slots, slots_left, taxi_auto_accept")
    .eq("author_id", me.id).eq("kind", "offer").eq("status", "open")
    .order("created_at", { ascending: false })
    .returns<TaxiOffer[]>();
  if (error) console.error("[motsun] taxi offers:", error.message);
  return (data ?? []).filter((p) => p.slots_left > 0 || p.taxi_auto_accept);
});

/** 현황 대시보드의 합계. 조회에 실패하면 0이 아니라 null을 돌려주고, 화면은 대시보드를 숨긴다. */
export async function getPublicStats(): Promise<PublicStats | null> {
  if (!isConfigured) return null;
  try {
    return await sharedStats();
  } catch (e) {
    console.error("[motsun]", e);
    return null;
  }
}

export const getMyMatches = cache(async (): Promise<MyMatch[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_matches");
  if (error) throw new Error(`my_matches: ${error.message}`);
  return data as MyMatch[];
});

/** 매칭의 편지. 쓴 재학생과 그 매칭의 졸업생이 아니면 DB가 거절한다. */
export async function getLetter(matchId: string): Promise<Letter | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_letter", { p_match_id: matchId }).maybeSingle<Letter>();
  if (error) throw new Error(`get_letter: ${error.message}`);
  return data;
}

/** 내가 운영팀에게 보낸 편지. 가입 전이거나 조회에 실패하면 null이고, 메인 화면을 막지 않는다. */
export async function getMyTeamLetters(): Promise<TeamLetter[] | null> {
  if (!(await getRole())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_team_letters");
  if (error) console.error("[motsun] my_team_letters:", error.message);
  return error ? null : (data as TeamLetter[]);
}
