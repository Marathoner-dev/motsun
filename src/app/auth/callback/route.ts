import { NextResponse, type NextRequest } from "next/server";
import { isConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const to = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin));
  if (!code || !isConfigured) return to("/?login=failed");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return to("/?login=failed");

  const { data: profile } = await supabase
    .from("profiles").select("id").eq("id", data.user.id).maybeSingle();
  return to(profile ? "/board" : "/onboarding");
}
