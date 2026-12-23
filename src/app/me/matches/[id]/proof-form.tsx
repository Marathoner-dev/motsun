"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { submitProof } from "@/actions/member";
import { FormMessage } from "@/components/action-form";
import { Field, Notice } from "@/components/ui";
import { BANKS, MAX_PROOF_FILES, PROOF_KINDS, PROOF_LABELS, type ProofKind } from "@/lib/constants";
import { won } from "@/lib/format";
import { cleanImage } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import type { ActionState, Payout } from "@/lib/types";

type Picked = { path: string; blob: Blob; preview: string; uploaded: boolean };
type Files = Record<ProofKind, Picked[]>;

const HINTS: Record<ProofKind, string> = {
  txn: "교통카드·카드·계좌 거래내역 화면. 다른 거래와 카드번호는 가려 주세요.",
  receipt: "기차·버스 승차권이나 택시 영수증. 주차비는 주차 영수증(결제전표)을 꼭 올려 주세요. 거래내역과 이 항목 중 하나는 꼭 필요해요.",
  attendance: "입장 비표나 현장 사진이면 충분해요. 가능하면 승차권과 현재 시각이 현장과 한 장에 나오게 찍어 주세요. 선배가 확인하기 쉬워요(선택). 승차권의 QR·바코드와 예매번호는 가리고, 얼굴은 나오지 않아도 돼요. 다른 사람 얼굴은 피해 주세요.",
};

/** 증빙 화면을 열면 참석 사진 찍는 법을 먼저 알린다. 매칭 직후부터 열리므로 총회 전에도 볼 수 있다. */
function PhotoGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="photo-guide-title"
      className="dialog m-auto"
    >
      <h2 id="photo-guide-title" className="heading">참석 사진, 이렇게 찍어 주세요</h2>
      <p className="mt-3">
        가능하면 <strong>승차권, 현재 시각, 총회 현장</strong>이 한 장에 나오게 찍어 주세요. 선배가 확인하기 쉬워요.
      </p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink/80">
        <li>필수는 아니에요. 지하철·택시를 탔거나 모바일 승차권이라 함께 찍기 어려우면 따로 올려도 돼요.</li>
        <li>승차권의 QR·바코드와 예매번호는 가려 주세요.</li>
        <li>내 얼굴은 나오지 않아도 돼요. 다른 사람 얼굴은 피해 주세요.</li>
      </ul>
      <button type="button" className="btn btn-primary mt-6 w-full" onClick={() => dialog.current?.close()}>
        확인했어요
      </button>
    </dialog>
  );
}

export function ProofForm({
  matchId, amount, previous,
}: { matchId: string; amount: number; previous: Payout | null }) {
  const [files, setFiles] = useState<Files>({ txn: [], receipt: [], attendance: [] });
  const [state, setState] = useState<ActionState>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function add(kind: ProofKind, list: FileList | null) {
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    if (files[kind].length + chosen.length > MAX_PROOF_FILES) {
      setState({ error: `${PROOF_LABELS[kind]}은 ${MAX_PROOF_FILES}장까지 올릴 수 있어요.` });
      return;
    }
    setState(null);
    setBusy("이미지 준비 중…");
    try {
      const picked: Picked[] = [];
      for (const file of chosen) {
        const blob = await cleanImage(file);
        picked.push({
          blob, uploaded: false,
          path: `${matchId}/${crypto.randomUUID()}.jpg`,
          preview: URL.createObjectURL(blob),
        });
      }
      setFiles((f) => ({ ...f, [kind]: [...f[kind], ...picked] }));
    } catch (e) {
      setState({ error: (e as Error).message });
    }
    setBusy(null);
  }

  function remove(kind: ProofKind, item: Picked) {
    URL.revokeObjectURL(item.preview);
    setFiles((f) => ({ ...f, [kind]: f[kind].filter((x) => x !== item) }));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!files.attendance.length) {
      return setState({ error: "참석 인증 사진을 1장 이상 올려 주세요." });
    }
    if (!files.txn.length && !files.receipt.length) {
      return setState({ error: "거래내역이나 영수증·승차권 이미지를 1장 이상 올려 주세요." });
    }
    setState(null);
    setBusy("이미지 올리는 중…");
    try {
      // 서버를 거치지 않고 비공개 저장소로 바로 올린다. 본인 매칭 폴더에만 쓰도록 Storage 정책이 막는다.
      const bucket = createClient().storage.from("proofs");
      for (const item of PROOF_KINDS.flatMap((k) => files[k])) {
        if (item.uploaded) continue; // 다시 시도할 때 이미 올라간 이미지는 건너뛴다.
        const { error } = await bucket.upload(item.path, item.blob, { contentType: "image/jpeg" });
        if (error) throw error;
        item.uploaded = true;
      }
      setBusy("제출 중…");
      setState(await submitProof({
        match_id: matchId,
        spent: form.get("spent"),
        bank: form.get("bank"),
        account_no: form.get("account_no"),
        account_holder: form.get("account_holder"),
        txn: files.txn.map((x) => x.path),
        receipt: files.receipt.map((x) => x.path),
        attendance: files.attendance.map((x) => x.path),
      }));
    } catch {
      setState({ error: "이미지를 올리지 못했어요. 연결 상태를 확인하고 다시 제출해 주세요." });
    }
    setBusy(null);
  }

  return (
    <form method="post" onSubmit={onSubmit} className="card space-y-6">
      <PhotoGuide />
      <div>
        <h2 className="heading">증빙 제출</h2>
        <p className="sub mt-0.5">총회에 참석한 뒤 제출해 주세요.</p>
      </div>
      <Notice tone="orange">
        <strong>주민등록번호가 보이는 이미지는 올리지 마세요.</strong> 통장사본과 신분증은 받지 않아요. 계좌는 아래에 직접 입력해 주세요.
      </Notice>

      <Notice>
        택시를 함께 탔다면 전체 요금이 아니라 <strong>내가 낸 몫만</strong> 적어 주세요. 직접 결제했다면 영수증을, 친구에게 보냈다면 송금 내역을 올려 주세요.
      </Notice>

      <Field label="실제 사용 금액 (원)" htmlFor="spent" hint={`총회 참석에 든 교통비 합계예요. ${won(amount)}까지 지원되고, 덜 썼다면 쓴 만큼만 받아요.`}>
        <input id="spent" name="spent" className="input" inputMode="numeric" required defaultValue={previous?.spent_amount} aria-describedby="spent-hint" />
      </Field>

      {PROOF_KINDS.map((kind) => (
        <fieldset key={kind} className="space-y-2">
          <legend className="font-semibold">
            {PROOF_LABELS[kind]} <span className="font-normal text-ink/75">({files[kind].length}/{MAX_PROOF_FILES}장)</span>
          </legend>
          <p id={`${kind}-hint`} className="text-sm text-ink/75">{HINTS[kind]}</p>
          <ul className="grid grid-cols-3 gap-2">
            {files[kind].map((item, i) => (
              <li key={item.path} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- 브라우저에만 있는 미리보기 */}
                <img src={item.preview} alt={`${PROOF_LABELS[kind]} ${i + 1}`} className="aspect-square w-full rounded-lg border border-gray object-cover" />
                <button type="button" disabled={!!busy} onClick={() => remove(kind, item)} className="min-h-11 w-full text-sm font-medium underline underline-offset-4">
                  빼기<span className="sr-only"> ({PROOF_LABELS[kind]} {i + 1})</span>
                </button>
              </li>
            ))}
          </ul>
          {files[kind].length < MAX_PROOF_FILES && (
            <label className="btn btn-secondary w-full has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-heritage">
              이미지 선택
              <input
                type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only"
                aria-label={`${PROOF_LABELS[kind]} 이미지 선택`} aria-describedby={`${kind}-hint`} disabled={!!busy}
                onChange={(e) => { void add(kind, e.target.files); e.target.value = ""; }}
              />
            </label>
          )}
        </fieldset>
      ))}

      <div className="space-y-5">
        <h3 className="heading">입금받을 계좌</h3>
        <Field label="은행" htmlFor="bank">
          <select id="bank" name="bank" className="input" required defaultValue={previous?.bank_name ?? ""}>
            <option value="" disabled>선택해 주세요</option>
            {BANKS.map((b) => <option key={b}>{b}</option>)}
          </select>
        </Field>
        <Field label="계좌번호" htmlFor="account_no" hint="매칭된 선배에게만 보여요. 숫자만 입력해도 돼요.">
          <input id="account_no" name="account_no" className="input" inputMode="numeric" autoComplete="off" required defaultValue={previous?.account_no} aria-describedby="account_no-hint" />
        </Field>
        <Field label="예금주" htmlFor="account_holder" hint="본인 명의 계좌를 입력해 주세요.">
          <input id="account_holder" name="account_holder" className="input" autoComplete="off" required maxLength={20} defaultValue={previous?.account_holder} aria-describedby="account_holder-hint" />
        </Field>
      </div>

      <div>
        <FormMessage state={state} />
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ?? "증빙 제출하기"}</button>
      </div>
    </form>
  );
}
