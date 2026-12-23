-- 증빙 안내 메일 발송 기록. 받는 주소나 본문은 남기지 않는다.
-- 메일은 관리자가 /admin/matches에서 직접 보낼 때만 나간다. 0005 다음에 실행한다.

begin;

create table public.email_log (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches (id) on delete cascade,
  kind text not null check (kind in ('proof_request', 'proof_review')),
  provider_id text,
  sent_at timestamptz not null default now()
);
create index email_log_match on public.email_log (match_id, kind, sent_at desc);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated, service_role;
grant select, insert on public.email_log to service_role;

notify pgrst, 'reload schema';

commit;
