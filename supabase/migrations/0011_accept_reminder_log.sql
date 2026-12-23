-- 받은 신청을 수락해 달라는 안내 메일의 발송 기록. 새 화면을 배포하기 전에 실행한다. 0010 다음에 실행한다.

begin;
set local lock_timeout = '10s';

alter table public.email_log
  drop constraint email_log_kind_check,
  add constraint email_log_kind_check
    check (kind in ('proof_request', 'proof_review', 'pending_notice', 'accept_reminder'));

commit;
