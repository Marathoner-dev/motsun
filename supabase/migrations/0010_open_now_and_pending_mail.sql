-- 오픈채팅 참여 코드, 귀가 택시 "지금 열기", 수락 대기 안내 메일 기록.
-- 추가만 하므로 새 화면을 배포하기 전에 실행한다(예전 화면도 그대로 동작한다). 0009 다음에 실행한다.

begin;
set local lock_timeout = '10s';

alter table public.app_settings
  add column openchat_code text,
  add constraint app_settings_openchat_code check (openchat_code ~ '^[0-9A-Za-z]{4,8}$');

alter table public.email_log
  drop constraint email_log_kind_check,
  add constraint email_log_kind_check check (kind in ('proof_request', 'proof_review', 'pending_notice'));

-- 0009와 같고 참여 코드만 더한다. 링크와 똑같이 열려 있는 동안 가입을 마친 회원에게만 나간다.
drop function public.taxi_state();
create function public.taxi_state() returns table (
  server_now timestamptz, phase text, open_at timestamptz, close_at timestamptz,
  openchat_url text, openchat_code text
)
language sql stable security definer set search_path = '' as $$
  select now(), x.phase, s.taxi_open_at, s.taxi_close_at,
    case when x.show_chat then s.openchat_url end,
    case when x.show_chat and s.openchat_url is not null then s.openchat_code end
  from public.app_settings s
  cross join lateral (
    select p.phase, p.phase = 'open' and public.login_role() is not null and exists (
      select 1 from public.profiles m where m.id = auth.uid() and m.purged_at is null) as show_chat
    from (select private.taxi_phase(s) as phase) p
  ) x
  where s.id = 1
$$;

drop function public.admin_set_taxi(boolean, timestamptz, timestamptz, text);
create function public.admin_set_taxi(
  p_enabled boolean, p_open_at timestamptz, p_close_at timestamptz, p_openchat_url text,
  p_openchat_code text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  update public.app_settings set
    taxi_enabled = p_enabled, taxi_open_at = p_open_at, taxi_close_at = p_close_at,
    openchat_url = nullif(btrim(p_openchat_url), ''), openchat_code = nullif(btrim(p_openchat_code), ''),
    updated_at = now()
  where id = 1;
exception
  when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
end $$;

-- 예약 시각을 기다리지 않고 지금 연다. 시각은 DB now()로 정한다. 이미 열려 있으면 아무것도 바꾸지 않는다.
create function public.admin_open_taxi_now() returns void
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings;
begin
  s := private.lock_settings();
  if s.taxi_enabled and private.taxi_phase(s) = 'open' then return; end if;
  if s.taxi_close_at <= now() then raise exception 'TAXI_CLOSED'; end if;
  update public.app_settings set
    taxi_enabled = true, taxi_open_at = least(taxi_open_at, now()), updated_at = now()
  where id = 1;
end $$;

revoke all on function public.taxi_state() from public, anon, authenticated;
grant execute on function public.taxi_state() to anon, authenticated, service_role;
revoke all on function public.admin_set_taxi(boolean, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.admin_set_taxi(boolean, timestamptz, timestamptz, text, text) to service_role;
revoke all on function public.admin_open_taxi_now() from public, anon, authenticated;
grant execute on function public.admin_open_taxi_now() to service_role;

notify pgrst, 'reload schema';

commit;
