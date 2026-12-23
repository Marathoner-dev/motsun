"use client";

import {
  startTransition, useActionState, useId, useRef, type FormEvent, type ReactNode,
} from "react";
import type { ActionState } from "@/lib/types";

const VARIANTS = { primary: "btn-primary", secondary: "btn-secondary", quiet: "btn-quiet" };

export function FormMessage({ state }: { state: ActionState }) {
  return (
    <div aria-live="polite">
      {state?.error && (
        <p className="mb-3 rounded-lg bg-insight/60 px-4 py-3 text-[15px] font-medium">{state.error}</p>
      )}
      {state?.ok && <p className="mb-3 rounded-lg bg-green-01 px-4 py-3 text-[15px] font-medium">{state.ok}</p>}
    </div>
  );
}

type Props = {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  submit: string;
  variant?: keyof typeof VARIANTS;
  /** 되돌리기 어려운 동작은 한 번 더 확인한다. */
  confirm?: { title: string; body: string };
  hidden?: Record<string, string>;
  className?: string;
  children?: ReactNode;
};

export function ActionForm({
  action, submit, variant = "primary", confirm, hidden, className = "space-y-5", children,
}: Props) {
  const [state, dispatch, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // React는 action 제출 후 입력값을 비운다. 오류 시 입력을 지키려고 onSubmit에서 직접 호출한다.
  // action 속성은 스크립트가 준비되기 전에 제출돼도 입력값이 주소창(GET)에 노출되지 않게 한다.
  const send = () => {
    dialog.current?.close();
    startTransition(() => dispatch(new FormData(form.current!)));
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (confirm) dialog.current?.showModal();
    else send();
  };

  return (
    <form ref={form} action={dispatch} onSubmit={onSubmit} className={className}>
      {confirm && (
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          className="dialog m-auto"
        >
          <h2 id={titleId} className="heading">{confirm.title}</h2>
          <p className="mt-2 whitespace-pre-line text-ink/80">{confirm.body}</p>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <button type="button" className="btn btn-quiet" onClick={() => dialog.current?.close()}>
              돌아가기
            </button>
            <button type="button" className="btn btn-primary" onClick={send}>{submit}</button>
          </div>
        </dialog>
      )}
      {hidden && Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <div>
        <FormMessage state={state} />
        <button type="submit" disabled={pending} className={`btn w-full ${VARIANTS[variant]}`}>
          {pending ? "처리 중…" : submit}
        </button>
      </div>
    </form>
  );
}
