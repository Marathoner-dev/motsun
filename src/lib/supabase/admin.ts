import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * service role 클라이언트. RLS를 우회하므로 호출 전에 반드시 권한을 확인한다.
 * 사용처: 관리자 화면, 안내 메일 발송 기록, 만료 처리 cron, 증빙 이미지 signed URL 발급.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY가 설정되지 않았습니다.");
  return createClient(SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
