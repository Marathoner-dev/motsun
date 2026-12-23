import { createReport } from "@/actions/member";
import { REPORT_REASONS } from "@/lib/constants";
import { ActionForm } from "./action-form";
import { Icon } from "./icons";
import { Field } from "./ui";

export function ReportForm({ type, id }: { type: "post" | "match" | "ride"; id: string }) {
  return (
    <details className="group mt-5">
      <summary className="sub inline-flex min-h-11 items-center gap-1 pr-2 font-medium hover:text-ink">
        신고
        <Icon name="down" className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="card mt-2">
        <ActionForm
          action={createReport}
          submit="신고하기"
          variant="quiet"
          hidden={{ target_type: type, target_id: id }}
        >
          <Field label="신고 사유" htmlFor="report-reason">
            <select id="report-reason" name="reason" className="input" defaultValue="" required>
              <option value="" disabled>선택해 주세요</option>
              {Object.entries(REPORT_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="자세한 내용 (선택)" htmlFor="report-detail" hint="개인정보나 계좌번호는 적지 말아 주세요.">
            <textarea id="report-detail" name="detail" className="input" rows={3} maxLength={500} aria-describedby="report-detail-hint" />
          </Field>
        </ActionForm>
      </div>
    </details>
  );
}
