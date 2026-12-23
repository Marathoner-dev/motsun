import type { Metadata } from "next";
import Link from "next/link";
import {
  adminClosePost, adminCloseRide, hideLetter, openTaxiNow, resolveReport, setAlumniIntake, setPaused, updateSettings, updateTaxi,
} from "@/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/site";
import { Badge, Empty, Field, Notice, PageTitle } from "@/components/ui";
import { REPORT_REASONS } from "@/lib/constants";
import { getIntakePaused, getTaxi, requireAdmin } from "@/lib/dal";
import { kst, kstInput, openLabel, STATUS_LABEL, won } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminDashboard, MatchStatus } from "@/lib/types";

export const metadata: Metadata = { title: "관리", robots: { index: false } };

const TARGET_LABEL = { post: "글", match: "매칭", ride: "택시 방" };
const TAXI_LABEL = { off: "꺼짐", before: "열리기 전", open: "열림", after: "모집 끝" };
const RIDE_STATUS = { open: "모집 중", closed: "모집 마감", cancelled: "없어진 방" };

const AUDIT_LABEL: Record<string, string> = {
  confirmed: "매칭 확정", cancelled: "취소", admin_cancelled: "강제 취소", expired: "기한 만료",
  proof_submitted: "증빙 제출", proof_rejected: "증빙 반려", paid: "송금 완료", completed: "입금 확인",
  cap_changed: "총 한도 변경", paused: "일시중지", resumed: "재개",
};

export default async function AdminPage() {
  await requireAdmin();
  const [{ data, error }, intakePaused, taxi] = await Promise.all([
    createAdminClient().rpc("admin_dashboard"), getIntakePaused(), getTaxi(),
  ]);
  if (error) throw new Error(`admin_dashboard: ${error.message}`);
  const d = data as AdminDashboard;
  const s = d.settings;
  const ratio = s.cap_total ? Math.min(d.committed_total / s.cap_total, 1) : 1;
  const warned = d.committed_total >= s.cap_warn;
  const delayed = d.matches.filter((m) => m.delayed).length;
  const openReports = d.reports.filter((r) => r.status === "open").length;

  return (
    <Page>
      <PageTitle title="관리">한도 사용률과 장부는 이 화면에서만 보여요. 외부에 공유하지 마세요.</PageTitle>

      <section className="card mb-4 space-y-3 border-heritage" aria-labelledby="taxi-now">
        <h2 id="taxi-now" className="flex items-center gap-2 font-semibold">
          귀가 택시 <Badge tone={taxi.phase === "open" ? "green" : "gray"}>{TAXI_LABEL[taxi.phase]}</Badge>
        </h2>
        {taxi.phase === "open" ? (
          <p>지금 열려 있어요. {kst(s.taxi_close_at)}에 닫혀요.</p>
        ) : taxi.phase === "after" ? (
          <p>모집이 끝났어요. 다시 열려면 아래에서 닫는 시각을 늦춰 주세요.</p>
        ) : (
          <>
            <p>
              {taxi.phase === "before" && `${openLabel(taxi.open_at, Date.parse(taxi.server_now))}에 자동으로 열려요. `}
              아래 버튼을 누르면 확인 없이 바로 열리고, 팝업과 오픈채팅 링크도 함께 나가요.
            </p>
            <ActionForm action={openTaxiNow} submit="지금 바로 열기" className="space-y-3" />
          </>
        )}
      </section>

      <section className="card space-y-4" aria-labelledby="total">
        <h2 id="total" className="font-semibold">확정 누적액</h2>
        <p>
          <span className="text-4xl font-extrabold text-green-10 tabular-nums">{won(d.committed_total)}</span>
          <span className="block text-ink/75">한도 {won(s.cap_total)} · 남은 한도 {won(Math.max(s.cap_total - d.committed_total, 0))}</span>
        </p>
        <div
          role="meter" aria-label="한도 사용률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}
          className="h-3 overflow-hidden rounded-full bg-gray"
        >
          <div className={`h-full ${warned ? "bg-insight" : "bg-heritage"}`} style={{ width: `${ratio * 100}%` }} />
        </div>
        {warned && (
          <Notice tone="orange">
            <strong>경고선 {won(s.cap_warn)}을 넘었어요.</strong> 한도에 닿으면 신규 글·신청·확정이 자동으로 막혀요.
          </Notice>
        )}
      </section>

      <section className="card mt-4 space-y-4">
        <p className="flex items-center gap-2 font-semibold">
          신규 매칭 <Badge tone={s.paused ? "orange" : "green"}>{s.paused ? "일시중지됨" : "운영 중"}</Badge>
        </p>
        <ActionForm
          action={setPaused}
          submit={s.paused ? "다시 열기" : "일시중지"}
          variant={s.paused ? "primary" : "secondary"}
          hidden={{ paused: String(!s.paused) }}
          confirm={{
            title: s.paused ? "신규 매칭을 다시 열까요?" : "신규 매칭을 일시중지할까요?",
            body: "이미 확정된 매칭의 증빙 제출, 송금, 입금 확인은 영향을 받지 않아요.",
          }}
        />
      </section>

      <section className="card mt-4 space-y-4">
        <p className="flex items-center gap-2 font-semibold">
          졸업생 가입·새 제안 <Badge tone={intakePaused ? "orange" : "green"}>{intakePaused ? "닫힘" : "열림"}</Badge>
        </p>
        <ActionForm
          action={setAlumniIntake}
          submit={intakePaused ? "다시 열기" : "닫기"}
          variant={intakePaused ? "primary" : "secondary"}
          hidden={{ paused: String(!intakePaused) }}
          confirm={{
            title: intakePaused ? "졸업생 가입과 새 제안을 다시 열까요?" : "졸업생 가입과 새 제안을 닫을까요?",
            body: intakePaused
              ? "사이트의 공지와 팝업도 함께 내려가요."
              : "사이트에 공지와 팝업이 떠요. 이미 올라온 제안과 재학생 요청 글은 그대로 이용할 수 있어요.",
          }}
        />
      </section>

      <section className="mt-10">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-green-10">
          매칭 {delayed > 0 && <Badge tone="orange">송금 지연 {delayed}건</Badge>}
        </h2>
        <Link href="/admin/matches" className="btn btn-primary mb-3 w-full">매칭별 재학생·선배·진행 단계 보기</Link>
        <Link href="/admin/letters" className="btn btn-secondary mb-3 w-full">운영팀에게 온 편지 보기</Link>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(STATUS_LABEL) as MatchStatus[]).map((k) => (
            <Link key={k} href={`/admin/matches?show=${k}`} className="card block p-4 hover:bg-green-01/50">
              <span className="block text-sm text-ink/75">{STATUS_LABEL[k]}</span>
              <span className="block text-2xl font-bold tabular-nums">{d.counts[k] ?? 0}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold text-green-10">
          신고 {openReports > 0 && <Badge tone="orange">미처리 {openReports}건</Badge>}
        </h2>
        {d.reports.length === 0 && <Empty>접수된 신고가 없어요.</Empty>}
        <ul className="space-y-3">
          {d.reports.map((r) => (
            <li key={r.id} className="card space-y-3">
              <p className="flex flex-wrap items-center gap-2">
                <Badge tone={r.status === "open" ? "orange" : "gray"}>{r.status === "open" ? "미처리" : "처리 완료"}</Badge>
                <strong>{REPORT_REASONS[r.reason as keyof typeof REPORT_REASONS] ?? r.reason}</strong>
                <span className="text-sm">{TARGET_LABEL[r.target_type]} <code>{r.target_id.slice(0, 8)}</code></span>
              </p>
              {r.detail && <p className="whitespace-pre-line">{r.detail}</p>}
              {r.post_message && <p className="rounded-lg bg-beige p-3 text-[15px] whitespace-pre-line">글 내용: {r.post_message}</p>}
              {r.ride_status && (
                <div className="space-y-2 rounded-lg bg-beige p-3 text-[15px]">
                  <p className="font-semibold">{r.ride_region} {r.ride_area ?? "(파기됨)"} · {RIDE_STATUS[r.ride_status]}</p>
                  {r.ride_messages?.length ? (
                    <details>
                      <summary className="min-h-11 content-center font-medium underline underline-offset-4">
                        최근 채팅 {r.ride_messages.length}개 보기
                      </summary>
                      <ul className="space-y-1.5">
                        {r.ride_messages.map((m, i) => (
                          <li key={i} className="whitespace-pre-wrap">
                            <strong className="font-semibold">{m.sender_name ?? "탈퇴한 회원"}</strong>{" "}
                            <span className="text-sm text-ink/75">{kst(m.created_at)}</span><br />{m.body}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : <p className="text-ink/75">채팅이 없어요.</p>}
                </div>
              )}
              {r.letter && (
                <div className="space-y-2 rounded-lg bg-beige p-3 text-[15px]">
                  <p className="flex flex-wrap items-center gap-2">
                    <strong className="font-semibold">이 매칭의 편지</strong>
                    <span className="text-sm text-ink/75">{kst(r.letter.created_at)}</span>
                    {r.letter.hidden && <Badge>가림</Badge>}
                  </p>
                  <p className="whitespace-pre-wrap">{r.letter.body}</p>
                  <p className="text-sm text-ink/75">신고를 처리 완료로 바꾸면 여기서 더 볼 수 없어요. 가리려면 먼저 가려 주세요.</p>
                </div>
              )}
              <p className="text-sm text-ink/75">{kst(r.created_at)}</p>
              {r.status === "open" && (
                <div className="grid items-end gap-2 sm:grid-cols-2">
                  <ActionForm action={resolveReport} submit="처리 완료" variant="secondary" hidden={{ id: r.id }} className="space-y-3" />
                  {r.target_type === "post" && r.post_status === "open" && (
                    <ActionForm
                      action={adminClosePost} submit="글 내리기" variant="quiet" hidden={{ id: r.target_id }} className="space-y-3"
                      confirm={{ title: "이 글을 내릴까요?", body: "대기 중인 신청은 취소돼요. 확정된 매칭은 유지돼요." }}
                    />
                  )}
                  {r.letter && (
                    <ActionForm
                      action={hideLetter} submit={r.letter.hidden ? "편지 다시 보이기" : "편지 가리기"} variant="quiet"
                      hidden={{ id: r.target_id, hidden: String(!r.letter.hidden) }} className="space-y-3"
                      confirm={r.letter.hidden
                        ? { title: "편지를 다시 보이게 할까요?", body: "선배 화면에 편지 내용이 다시 나와요." }
                        : { title: "이 편지를 가릴까요?", body: "선배 화면에 편지 내용이 나오지 않아요. 신고가 열려 있는 동안 되돌릴 수 있어요." }}
                    />
                  )}
                  {r.target_type === "ride" && r.ride_status && r.ride_status !== "cancelled" && (
                    <ActionForm
                      action={adminCloseRide} submit="방 닫기" variant="quiet" hidden={{ id: r.target_id }} className="space-y-3"
                      confirm={{ title: "이 방을 닫을까요?", body: "모두 방에서 나가고, 기다리던 택시비 지원 신청은 취소돼요. 확정된 매칭은 유지돼요." }}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-bold text-green-10">귀가 택시</h2>
        <div className="card">
          <ActionForm
            action={updateTaxi} submit="귀가 택시 저장"
            confirm={{ title: "귀가 택시 설정을 바꿀까요?", body: "저장하는 즉시 모든 이용자에게 적용돼요. 이미 확정된 매칭은 그대로예요." }}
          >
            <Field label="운영" htmlFor="taxi_enabled" hint="끄면 메뉴와 방 목록이 사라져요. 방에 있던 사람은 채팅을 계속 볼 수 있어요.">
              <select id="taxi_enabled" name="enabled" className="input" defaultValue={String(s.taxi_enabled)} aria-describedby="taxi_enabled-hint">
                <option value="true">켜기</option>
                <option value="false">끄기</option>
              </select>
            </Field>
            <Field label="여는 시각 (한국 시각)" htmlFor="taxi_open_at">
              <input id="taxi_open_at" name="open_at" type="datetime-local" className="input" required defaultValue={kstInput(s.taxi_open_at)} />
            </Field>
            <Field label="닫는 시각 (한국 시각)" htmlFor="taxi_close_at">
              <input id="taxi_close_at" name="close_at" type="datetime-local" className="input" required defaultValue={kstInput(s.taxi_close_at)} />
            </Field>
            <Field label="오픈채팅 링크 (선택)" htmlFor="openchat_url" hint="택시 탭이 열려 있는 동안 회원에게만 보여요. 새로 넣으면 팝업이 한 번 더 떠요.">
              <input id="openchat_url" name="openchat_url" type="url" className="input" placeholder="https://open.kakao.com/o/…" defaultValue={s.openchat_url ?? ""} aria-describedby="openchat_url-hint" />
            </Field>
            <Field label="오픈채팅 참여 코드 (선택)" htmlFor="openchat_code">
              <input id="openchat_code" name="openchat_code" className="input" maxLength={8} autoComplete="off" defaultValue={s.openchat_code ?? ""} />
            </Field>
          </ActionForm>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-bold text-green-10">설정</h2>
        <div className="card">
          <ActionForm
            action={updateSettings} submit="설정 저장"
            confirm={{ title: "설정을 바꿀까요?", body: "저장하는 즉시 모든 이용자에게 적용돼요. 증빙 기한을 앞당기면 미제출 매칭이 만료될 수 있어요." }}
          >
            <Field label="총 한도 (원)" htmlFor="cap_total" hint="9,900,000원을 넘길 수 없도록 DB에 고정돼 있어요.">
              <input id="cap_total" name="cap_total" className="input" inputMode="numeric" required defaultValue={s.cap_total} aria-describedby="cap_total-hint" />
            </Field>
            <Field label="경고선 (원)" htmlFor="cap_warn">
              <input id="cap_warn" name="cap_warn" className="input" inputMode="numeric" required defaultValue={s.cap_warn} />
            </Field>
            <Field label="1인 한도 (원)" htmlFor="cap_per_person" hint="최대 50,000원">
              <input id="cap_per_person" name="cap_per_person" className="input" inputMode="numeric" required defaultValue={s.cap_per_person} aria-describedby="cap_per_person-hint" />
            </Field>
            <Field label="신규 매칭 마감 (한국 시각)" htmlFor="match_deadline">
              <input id="match_deadline" name="match_deadline" type="datetime-local" className="input" required defaultValue={kstInput(s.match_deadline)} />
            </Field>
            <Field label="증빙 제출 기한 (한국 시각)" htmlFor="proof_deadline">
              <input id="proof_deadline" name="proof_deadline" type="datetime-local" className="input" required defaultValue={kstInput(s.proof_deadline)} />
            </Field>
          </ActionForm>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-bold text-green-10">최근 장부</h2>
        {d.audit.length === 0 ? <Empty>아직 기록이 없어요.</Empty> : (
          <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="최근 장부 표">
            <table className="w-full text-left text-sm whitespace-nowrap tabular-nums">
              <thead className="border-b border-gray bg-beige">
                <tr>{["시각", "내용", "매칭", "금액", "누적액"].map((h) => <th key={h} scope="col" className="px-4 py-3">{h}</th>)}</tr>
              </thead>
              <tbody>
                {d.audit.map((a) => (
                  <tr key={a.id} className="border-b border-gray last:border-0">
                    <td className="px-4 py-2.5">{kst(a.at)}</td>
                    <td className="px-4 py-2.5">{AUDIT_LABEL[a.action] ?? a.action}</td>
                    <td className="px-4 py-2.5">{a.match_id?.slice(0, 8) ?? "-"}</td>
                    <td className="px-4 py-2.5">{a.amount === null ? "-" : won(a.amount)}</td>
                    <td className="px-4 py-2.5 font-semibold">{won(a.committed_total_after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Page>
  );
}
