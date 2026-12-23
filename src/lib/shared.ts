import "server-only";
import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";
import type { PublicStats, TaxiState } from "./types";

/**
 * 누가 열어도 같은 공개 값. 화면을 열 때마다 DB에 묻지 않고 15초 동안 함께 쓴다.
 * 로그인 정보 없이 조회하므로 개인별 값(오픈채팅 링크 등)은 섞이지 않는다.
 * DB가 늦거나 실패하면 앞서 받아 둔 값을 계속 보여준다.
 */
const TTL = 15;
const TIMEOUT = 8_000;

const db = () =>
  createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) }) },
  });

export const sharedStatus = unstable_cache(async () => {
  const [status, schedule] = await Promise.all([
    db().rpc("public_status"),
    db().rpc("public_schedule").maybeSingle<{ match_deadline: string; proof_deadline: string }>(),
  ]);
  if (status.error) throw new Error(`public_status: ${status.error.message}`);
  if (schedule.error) throw new Error(`public_schedule: ${schedule.error.message}`);
  return {
    open: status.data === "open",
    matchDeadline: schedule.data?.match_deadline ?? null,
    proofDeadline: schedule.data?.proof_deadline ?? null,
  };
}, ["shared-status"], { revalidate: TTL });

export const sharedIntakePaused = unstable_cache(async () => {
  const { data, error } = await db().rpc("alumni_intake_paused");
  if (error) throw new Error(`alumni_intake_paused: ${error.message}`);
  return data === true;
}, ["shared-intake-paused"], { revalidate: TTL });

export const sharedStats = unstable_cache(async () => {
  const { data, error } = await db().rpc("public_stats").maybeSingle<PublicStats>();
  if (error) throw new Error(`public_stats: ${error.message}`);
  return data;
}, ["shared-stats"], { revalidate: TTL });

const taxiRow = unstable_cache(async () => {
  const { data, error } = await db().rpc("taxi_state").maybeSingle<TaxiState>();
  if (error || !data) throw new Error(`taxi_state: ${error?.message ?? "no row"}`);
  return { off: data.phase === "off", open_at: data.open_at, close_at: data.close_at };
}, ["shared-taxi"], { revalidate: TTL });

/** 여닫는 순간이 캐시 때문에 늦지 않도록 phase는 저장하지 않고 지금 시각으로 정한다. 방 생성 등 실제 허용은 DB가 다시 판정한다. */
export async function sharedTaxi(): Promise<TaxiState> {
  const { off, open_at, close_at } = await taxiRow();
  const now = Date.now();
  const phase = off ? "off" : now < Date.parse(open_at) ? "before" : now < Date.parse(close_at) ? "open" : "after";
  return { server_now: new Date(now).toISOString(), phase, open_at, close_at, openchat_url: null, openchat_code: null };
}
