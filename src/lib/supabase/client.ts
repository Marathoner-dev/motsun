import { createBrowserClient } from "@supabase/ssr";

/** 브라우저 클라이언트. 재학생 인증번호 로그인, 증빙 이미지 직접 업로드, 귀가 택시 방과 채팅 갱신에만 쓴다. */
export const createClient = () =>
  createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
