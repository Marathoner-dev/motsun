import "server-only";
import { revalidatePath } from "next/cache";
import { errorMessage } from "./errors";
import { createClient } from "./supabase/server";
import type { ActionState } from "./types";

/** 로그인 사용자 권한으로 DB 함수를 실행하고 화면을 새로 그린다. 권한 검사는 DB 함수 안에서 한다. */
export async function mutate(
  fn: string,
  args: Record<string, unknown>,
  ok?: string,
): Promise<{ state: ActionState; data: unknown }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  // 실패한 경우에도 상대방이 상태를 바꿨을 수 있으므로 다시 그린다.
  revalidatePath("/", "layout");
  if (error) return { state: { error: errorMessage(error.message) }, data: null };
  return { state: { ok }, data };
}
