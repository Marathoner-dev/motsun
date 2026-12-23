-- 재학생은 @konkuk.ac.kr 이메일 인증번호, 졸업생은 Google로 로그인한다.
-- 0001_init.sql 다음에 실행한다. 이미 가입한 회원의 역할과 정보는 바뀌지 않는다.
--
--  * 역할은 사용자가 고르지 않고 지금 세션의 로그인 방식(JWT amr)으로 정한다.
--  * Email 로그인을 켜면 Supabase API로 비밀번호 로그인도 할 수 있게 되고, 이를 따로 끄는 설정이 없다.
--    비밀번호로 만든 세션은 여기서 전부 막는다.

begin;

-- 인증번호 세션이면 student, Google 세션이면 alumni, 그 밖의 방식이면 null
create function public.login_role() returns text
language sql stable set search_path = '' as $$
  select case
    when j.amr @> '[{"method": "otp"}]' then 'student'
    when j.amr @> '[{"method": "oauth"}]' then 'alumni'
  end
  from (select auth.jwt() -> 'amr' as amr) j
$$;

create or replace function private.require_member() returns public.profiles
language plpgsql set search_path = '' as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.login_role() is null then raise exception 'LOGIN_METHOD_NOT_ALLOWED'; end if;
  select * into v from public.profiles where id = auth.uid() and purged_at is null;
  if not found then raise exception 'NOT_ONBOARDED'; end if;
  return v;
end $$;

-- 역할 인자가 없어지고 학과가 필수가 됐다.
-- 역할을 받던 예전 함수는 새 코드를 배포할 때까지 가입이 끊기지 않게 남겨 두고 0003에서 지운다.
create function public.complete_onboarding(
  p_name text, p_student_no text, p_department text, p_grad_year int,
  p_consent_privacy boolean, p_consent_sensitive boolean,
  p_consent_third_party boolean, p_consent_terms boolean, p_consent_version text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.login_role();
  v_email text;
  v_school boolean;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if v_role is null then raise exception 'LOGIN_METHOD_NOT_ALLOWED'; end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'ALREADY_ONBOARDED';
  end if;
  if not (coalesce(p_consent_privacy, false) and coalesce(p_consent_sensitive, false)
          and coalesce(p_consent_third_party, false) and coalesce(p_consent_terms, false)) then
    raise exception 'CONSENT_REQUIRED';
  end if;

  -- 이메일은 클라이언트 입력이 아니라 로그인 과정에서 소유가 확인된 값만 쓴다.
  select lower(u.email) into v_email from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'LOGIN_METHOD_NOT_ALLOWED'; end if;

  v_school := v_email ~ '^[^@]+@konkuk\.ac\.kr$';
  -- a+1@konkuk.ac.kr 같은 별칭은 한 메일함으로 여러 계정을 만들 수 있어 받지 않는다.
  if v_role = 'student' and (not v_school or v_email like '%+%') then
    raise exception 'SCHOOL_ACCOUNT_REQUIRED';
  end if;
  if nullif(btrim(p_department), '') is null then raise exception 'INVALID_INPUT'; end if;

  begin
    insert into public.profiles (
      id, email, role, name, student_no, department, grad_year, school_account, verify_status,
      consent_privacy_at, consent_sensitive_at, consent_third_party_at, consent_terms_at,
      consent_version)
    values (
      auth.uid(), v_email, v_role, btrim(p_name), p_student_no, btrim(p_department),
      case when v_role = 'alumni' then p_grad_year end,
      v_school, case when v_school then 'auto' else 'self' end,
      now(), now(), now(), now(), p_consent_version);
  exception
    when unique_violation then
      -- 버튼을 두 번 누른 경우와 학번 중복을 구분한다.
      if exists (select 1 from public.profiles where id = auth.uid()) then
        raise exception 'ALREADY_ONBOARDED';
      end if;
      raise exception 'STUDENT_NO_TAKEN';
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
end $$;

revoke all on function public.login_role() from public, anon, authenticated;
grant execute on function public.login_role() to authenticated, service_role;
revoke all on function public.complete_onboarding(
  text, text, text, int, boolean, boolean, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.complete_onboarding(
  text, text, text, int, boolean, boolean, boolean, boolean, text) to authenticated, service_role;

-- 기존 정책에 더해(restrictive) 허용된 로그인 방식인지 함께 확인한다.
create policy "허용된 로그인 방식만" on public.profiles as restrictive
  for select to authenticated using ((select public.login_role()) is not null);
create policy "허용된 로그인 방식만" on public.posts as restrictive
  for select to authenticated using ((select public.login_role()) is not null);
create policy "허용된 로그인 방식만" on public.matches as restrictive
  for select to authenticated using ((select public.login_role()) is not null);
create policy "허용된 로그인 방식만" on public.match_payouts as restrictive
  for select to authenticated using ((select public.login_role()) is not null);
create policy "proofs: 허용된 로그인 방식만" on storage.objects as restrictive
  for insert to authenticated
  with check (bucket_id <> 'proofs' or (select public.login_role()) is not null);

commit;
