"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ActionState } from "@/lib/types";
import { ActionForm } from "./action-form";
import { Icon } from "./icons";
import { Field } from "./ui";

const DOMAIN = "@konkuk.ac.kr";

/** 아이디만 적어도, 전체 주소를 적어도 받는다. 학교 메일이 아니면 null. */
function schoolEmail(input: string): string | null {
  const v = input.trim().toLowerCase();
  const id = v.endsWith(DOMAIN) ? v.slice(0, -DOMAIN.length) : v;
  return /^[a-z0-9._-]{1,64}$/.test(id) ? id + DOMAIN : null;
}

/**
 * 인증번호를 보낸 주소를 30분 동안 이 기기에 기억한다.
 * 인스타그램 같은 앱 안에서는 메일 앱에 다녀오면 화면이 새로 열려, 기억하지 않으면 인증번호 입력칸이 사라진다.
 */
const KEY = "motsun-login-email";
const KEEP_MS = 30 * 60_000;
const listeners = new Set<() => void>();
let memory: string | null | undefined;

function pendingEmail(): string | null {
  if (memory !== undefined) return memory;
  memory = null;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { email?: string; at?: number } | null;
    if (saved?.email && saved.at && Date.now() - saved.at < KEEP_MS) memory = schoolEmail(saved.email);
    else localStorage.removeItem(KEY);
  } catch {
    // 저장소가 막힌 브라우저에서는 지금 화면에서만 기억한다.
  }
  return memory;
}
function setPendingEmail(email: string | null) {
  memory = email;
  try {
    if (email) localStorage.setItem(KEY, JSON.stringify({ email, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((notify) => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
const usePendingEmail = () => useSyncExternalStore(subscribe, pendingEmail, () => null);

const MESSAGES: Record<string, string> = {
  over_email_send_rate_limit: "인증번호를 방금 보냈거나 요청이 몰리고 있어요. 1분 뒤에 다시 시도해 주세요.",
  over_request_rate_limit: "요청이 너무 많아요. 5분 뒤에 다시 시도해 주세요.",
  otp_expired: "인증번호가 맞지 않거나 만료됐어요. 가장 최근에 받은 번호인지 확인해 주세요.",
};
function failure(error: { code?: string; message: string }): ActionState {
  const known = error.code && MESSAGES[error.code];
  if (!known) console.error("[motsun] email login:", error.code, error.message);
  return { error: known || "처리하지 못했어요. 잠시 후 다시 시도해 주세요." };
}

/**
 * 재학생 로그인 버튼. 누르면 그 자리에서 이메일 입력칸이 열린다.
 * details라서 느린 연결에서 스크립트를 다 받기 전에도 열 수 있다.
 */
export function StudentLogin() {
  const pending = usePendingEmail();
  const box = useRef<HTMLDetailsElement>(null);
  // 메일을 보고 돌아온 사람에게 인증번호 입력칸을 바로 보여 준다.
  useEffect(() => {
    if (pending && box.current) box.current.open = true;
  }, [pending]);
  return (
    <details
      ref={box}
      className="group open:rounded-xl open:border open:border-gray open:bg-white open:p-4 sm:open:p-5"
      onToggle={(e) => {
        if (e.currentTarget.open) e.currentTarget.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
      }}
    >
      <summary className="btn btn-primary w-full group-open:-mt-1.5 group-open:mb-1 group-open:min-h-11 group-open:justify-between group-open:bg-transparent group-open:px-0 group-open:font-bold group-open:text-green-10">
        재학생 · 건국대 이메일로 로그인
        <Icon name="down" className="hidden size-5 rotate-180 group-open:block" />
      </summary>
      <EmailLogin />
    </details>
  );
}

/**
 * 학교 이메일 인증번호 로그인.
 * Supabase는 IP별로 요청 수를 제한한다. 서버를 거치면 모든 이용자가 한도를 나눠 쓰게 되므로 브라우저에서 바로 호출한다.
 * 주소 검사는 안내용이고, 학교 메일인지는 가입할 때 DB 함수가 다시 확인한다.
 */
function EmailLogin() {
  const router = useRouter();
  const email = usePendingEmail();

  const send = async (_: ActionState, form: FormData): Promise<ActionState> => {
    const to = schoolEmail(String(form.get("email") ?? ""));
    if (!to) return { error: "건국대 이메일 아이디를 확인해 주세요." };
    const { error } = await createClient().auth.signInWithOtp({ email: to });
    if (error) return failure(error);
    setPendingEmail(to);
    return { ok: "인증번호를 보냈어요." };
  };

  const verify = async (_: ActionState, form: FormData): Promise<ActionState> => {
    const token = String(form.get("code") ?? "").trim();
    if (!/^\d{6}$/.test(token)) return { error: "인증번호 6자리를 입력해 주세요." };
    const { error } = await createClient().auth.verifyOtp({ email: email!, token, type: "email" });
    if (error) return failure(error);
    setPendingEmail(null);
    // 가입 전이면 게시판이 가입 화면으로 보낸다. refresh는 헤더까지 새 로그인 쿠키로 다시 그린다.
    router.replace("/board");
    router.refresh();
    return { ok: "로그인했어요. 이동하는 중이에요." };
  };

  if (!email) {
    return (
      <ActionForm key="send" action={send} submit="인증번호 받기" className="space-y-4">
        <Field label="건국대 이메일" htmlFor="email" hint="@konkuk.ac.kr 메일로 인증번호 6자리를 보내 드려요.">
          <div className="flex items-center gap-2">
            <input
              id="email" name="email" className="input min-w-0 flex-1" required maxLength={80}
              autoComplete="email" autoCapitalize="none" spellCheck={false} inputMode="email"
              placeholder="아이디" aria-describedby="email-hint"
            />
            <span className="shrink-0 font-medium">{DOMAIN}</span>
          </div>
        </Field>
      </ActionForm>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-[15px]"><strong className="break-all">{email}</strong>로 인증번호를 보냈어요.</p>
      <ActionForm key="verify" action={verify} submit="로그인" className="space-y-4">
        <Field label="인증번호" htmlFor="code" hint="메일이 안 보이면 스팸함도 확인해 주세요.">
          <input
            id="code" name="code" className="input" required autoFocus inputMode="numeric"
            autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            title="숫자 6자리" aria-describedby="code-hint"
          />
        </Field>
      </ActionForm>
      <ActionForm key="resend" action={send} submit="인증번호 다시 받기" variant="quiet" hidden={{ email }} className="space-y-3" />
      <button type="button" className="link min-h-11 text-[15px]" onClick={() => setPendingEmail(null)}>
        다른 이메일로 받기
      </button>
    </div>
  );
}
