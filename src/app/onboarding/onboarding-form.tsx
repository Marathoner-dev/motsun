"use client";

import type { ReactNode } from "react";
import { completeOnboarding } from "@/actions/member";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import type { Role } from "@/lib/types";

function Consent({
  name, heading, title, children,
}: { name: string; heading: string; title: string; children: ReactNode }) {
  return (
    <div className="card space-y-3">
      <h3 className="font-bold">{heading}</h3>
      <div className="space-y-2 text-[15px] text-ink/80">{children}</div>
      <label className="flex min-h-12 items-center gap-3 rounded-lg bg-green-01/60 px-4 py-3 font-semibold">
        <input type="checkbox" name={name} required className="size-5 shrink-0 accent-heritage" />
        [필수] {title}
      </label>
    </div>
  );
}

export function OnboardingForm({ role }: { role: Role }) {
  return (
    <ActionForm action={completeOnboarding} submit="동의하고 가입하기" className="space-y-8">
      <div className="card space-y-5">
        <Field label="이름" htmlFor="name" hint={`게시판에는 김OO처럼 성만 보이고, 매칭이 확정된 상대에게만 전체 이름이 보여요.${role === "alumni" ? " 지원할 때 완전 익명을 고를 수도 있어요." : ""}`}>
          <input id="name" name="name" className="input" required minLength={2} maxLength={20} autoComplete="name" aria-describedby="name-hint" />
        </Field>
        <Field label="학번" htmlFor="student_no" hint={`${role === "alumni" ? "숫자만 적어 주세요. 6자리였던 예전 학번도 그대로 적으면 돼요." : "숫자 9자리예요."} 다른 사람에게는 ${role === "alumni" ? "99" : "26"}학번처럼 입학연도만 보여요.`}>
          <input id="student_no" name="student_no" className="input" required inputMode="numeric" pattern={role === "alumni" ? "[0-9]{6,9}" : "[0-9]{9}"} maxLength={9} placeholder={role === "alumni" ? "예: 991234 또는 201512345" : "예: 202612094"} title={role === "alumni" ? "숫자 6~9자리" : "숫자 9자리"} aria-describedby="student_no-hint" />
        </Field>
        <Field label="학과" htmlFor="department">
          <input id="department" name="department" className="input" required maxLength={40} placeholder="예: 국어국문학과" />
        </Field>
        {role === "alumni" && (
          <Field label="졸업연도 (선택)" htmlFor="grad_year">
            <input id="grad_year" name="grad_year" className="input" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="예: 2018" title="숫자 4자리" />
          </Field>
        )}
      </div>

      <section className="space-y-3" aria-labelledby="consent-title">
        <h2 id="consent-title" className="heading">동의</h2>

        <Consent name="consent_privacy" heading="개인정보 수집·이용" title="개인정보 수집·이용에 동의합니다">
          <ul className="list-disc space-y-1 pl-5">
            <li>항목: 로그인 이메일, 이름, 학번, 학과, 졸업연도(졸업생, 선택), 지원 글과 매칭 내역. 재학생은 증빙 제출 시 거래내역·영수증·참석 사진과 계좌정보, 감사 편지를 쓰는 경우 편지 내용</li>
            <li>목적: 회원 확인, 재학생·졸업생 지원 연결, 1인 1회와 한도 확인, 증빙·편지 안내 메일 발송, 문의·신고 처리</li>
            <li>보유기간: 2027년 1월 31일까지 보관 후 파기</li>
            <li>동의하지 않을 수 있으며, 이 경우 가입할 수 없습니다.</li>
          </ul>
        </Consent>

        <Consent name="consent_sensitive" heading="민감정보 처리" title="민감정보 처리에 동의합니다">
          <p>학생총회 참석 사실은 정치적 견해를 추정할 수 있는 정보로 볼 수 있어 별도로 동의를 받습니다.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>항목: 학생총회 참석 사실과 참석 인증 사진(재학생), 총회 참석 교통비 지원 내역(재학생·졸업생)</li>
            <li>목적: 참석에 든 교통비 확인과 지원 연결. 찬반이나 투표 여부는 묻거나 저장하지 않습니다.</li>
            <li>보유기간: 2027년 1월 31일까지 보관 후 파기</li>
            <li>동의하지 않을 수 있으며, 이 경우 가입할 수 없습니다.</li>
          </ul>
        </Consent>

        <Consent name="consent_third_party" heading="매칭 상대방에게 정보 제공" title="매칭 상대방에게 정보를 제공하는 데 동의합니다">
          <ul className="list-disc space-y-1 pl-5">
            <li>받는 사람: 매칭이 확정된 상대방 1인</li>
            <li>항목: 이름, 학번 중 입학연도 2자리. 졸업생이 완전 익명을 선택한 지원에서는 졸업생 이름을 제공하지 않음. 재학생은 증빙을 제출한 뒤부터 매칭된 졸업생에게만 증빙 이미지와 계좌정보 추가 제공. 재학생이 감사 편지를 보내면 매칭된 졸업생에게 편지 내용 제공</li>
            <li>목적: 상대 확인, 증빙 확인, 직접 송금, 편지 전달</li>
            <li>보유기간: 송금과 입금 확인이 끝날 때까지. 서비스 화면에서는 2027년 1월 31일까지 확인 가능</li>
            <li>동의하지 않을 수 있으며, 이 경우 가입할 수 없습니다.</li>
          </ul>
        </Consent>

        <Consent name="consent_terms" heading="이용약관과 서비스 고지" title="이용약관에 동의하고, 비공식 개인 서비스임을 확인했습니다">
          <p>
            <a className="link" href="/terms" target="_blank">이용약관</a>과{" "}
            <a className="link" href="/privacy" target="_blank">개인정보처리방침</a>을 확인해 주세요.
            멋선은 건국대학교·총학생회와 무관하며, 운영자는 금전을 수령·보관·중개하지 않습니다.
          </p>
        </Consent>
      </section>
    </ActionForm>
  );
}
