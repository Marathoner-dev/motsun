-- 멋선(MOTSUN) 초기 스키마
-- 빈 Supabase 프로젝트의 SQL Editor에서 한 번에 실행한다.
--
-- 설계 요점
--  * 상태 변경은 전부 SECURITY DEFINER 함수로만 한다. 테이블에 INSERT/UPDATE/DELETE 권한을 주지 않는다.
--  * 한도에 영향을 주는 함수는 모두 app_settings 행을 먼저 잠근다. 잠금 순서가 같아 교착이 없고,
--    동시에 확정해도 먼저 커밋한 쪽이 이긴다(선착순).
--  * 누적액은 "송금 완료"가 아니라 "매칭 확정" 시점에 예약된다.

begin;

create schema if not exists private;
revoke all on schema private from public;

-- ───────────────────────────── 테이블 ─────────────────────────────

create table public.app_settings (
  id int primary key default 1 check (id = 1),
  -- 상한은 CHECK로 고정한다. 관리자 화면에서는 낮출 수만 있다.
  cap_total int not null default 9000000 check (cap_total between 0 and 9000000),
  cap_warn int not null default 7000000 check (cap_warn between 0 and 9000000),
  cap_per_person int not null default 50000 check (cap_per_person between 1 and 50000),
  paused boolean not null default false,
  match_deadline timestamptz not null default '2026-12-23 23:59:00+09',
  proof_deadline timestamptz not null default '2026-12-25 23:59:00+09',
  -- 관리자 수동 승인은 이번 버전에서 보류. 컬럼만 준비해 둔다.
  require_manual_verification boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  role text not null check (role in ('student', 'alumni')),
  name text check (char_length(name) between 2 and 20),
  student_no text check (student_no ~ '^[0-9]{9}$'),
  department text check (char_length(department) <= 40),
  grad_year int check (grad_year between 1946 and 2027),
  school_account boolean not null default false,
  verify_status text not null default 'self'
    check (verify_status in ('auto', 'self', 'pending', 'approved', 'rejected')),
  consent_privacy_at timestamptz not null,
  consent_sensitive_at timestamptz not null,
  consent_third_party_at timestamptz not null,
  consent_terms_at timestamptz not null,
  consent_version text not null,
  purged_at timestamptz,
  created_at timestamptz not null default now(),
  -- 파기 후에만 개인정보가 비어 있을 수 있다.
  check (purged_at is not null
         or (email is not null and name is not null and student_no is not null)),
  check (role <> 'student' or school_account)
);
-- 같은 학번으로 재학생 계정을 여러 개 만들 수 없다(1인 1회 보조 장치).
create unique index profiles_student_no_once
  on public.profiles (student_no) where role = 'student';

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('request', 'offer')),
  region text,
  transport text[] not null default '{}',
  amount int not null check (amount between 1 and 50000),
  slots int not null default 1 check (slots between 1 and 20),
  slots_left int not null default 1,
  message text check (char_length(message) <= 200),
  -- closed는 작성자나 관리자가 글을 내린 상태. 인원이 다 찬 글은 open + slots_left = 0 이다.
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  check (slots_left between 0 and slots),
  check (kind <> 'request' or (region is not null and cardinality(transport) > 0 and slots = 1))
);
create unique index posts_one_open_request
  on public.posts (author_id) where kind = 'request' and status = 'open';
create index posts_board on public.posts (kind, created_at desc) where status = 'open';

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  -- 계정이 삭제돼도 확정 금액은 누적액에 남아야 하므로 cascade가 아니라 set null.
  post_id uuid references public.posts (id) on delete set null,
  student_id uuid references public.profiles (id) on delete set null,
  alumni_id uuid references public.profiles (id) on delete set null,
  initiated_by uuid references public.profiles (id) on delete set null,
  amount int not null check (amount between 1 and 50000),
  final_amount int,
  status text not null default 'pending' check (status in (
    'pending', 'confirmed', 'proof_submitted', 'paid', 'completed',
    'rejected', 'cancelled', 'expired')),
  reject_reason text check (char_length(reject_reason) <= 200),
  -- 증빙이 반려된 경우의 재제출 기한. proof_deadline보다 늦으면 이 값을 쓴다.
  resubmit_until timestamptz,
  confirmed_at timestamptz,
  proof_submitted_at timestamptz,
  paid_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (final_amount between 1 and amount)
);
-- 1인 1회: 함수 검사와 별개로 DB가 직접 보장한다.
create unique index matches_one_active_per_student
  on public.matches (student_id)
  where status in ('confirmed', 'proof_submitted', 'paid', 'completed');
create unique index matches_one_live_application
  on public.matches (post_id, initiated_by)
  where status in ('pending', 'confirmed', 'proof_submitted', 'paid', 'completed');
create index matches_student on public.matches (student_id);
create index matches_alumni on public.matches (alumni_id);
create index matches_status on public.matches (status);

create table public.match_payouts (
  match_id uuid primary key references public.matches (id) on delete cascade,
  bank_name text not null check (char_length(bank_name) between 2 and 20),
  account_no text not null check (account_no ~ '^[0-9]{8,16}$'),
  account_holder text not null check (char_length(account_holder) between 2 and 20),
  spent_amount int not null check (spent_amount between 1 and 1000000),
  txn_paths text[] not null default '{}' check (cardinality(txn_paths) <= 3),
  receipt_paths text[] not null default '{}' check (cardinality(receipt_paths) <= 3),
  attendance_paths text[] not null default '{}' check (cardinality(attendance_paths) <= 3),
  updated_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  target_type text not null check (target_type in ('post', 'match')),
  -- 대상이 삭제돼도 신고는 남긴다.
  target_id uuid not null,
  reason text not null check (reason in ('fake', 'abuse', 'contact', 'payment', 'political', 'etc')),
  detail text check (char_length(detail) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);
create unique index reports_once
  on public.reports (reporter_id, target_type, target_id) where status = 'open';

-- 익명 장부. 개인정보 없이 한도 변화만 남기고 파기 대상에서 제외한다.
create table public.audit_log (
  id bigint generated always as identity primary key,
  match_id uuid,
  action text not null check (action in (
    'confirmed', 'cancelled', 'admin_cancelled', 'expired', 'proof_submitted',
    'proof_rejected', 'paid', 'completed', 'cap_changed', 'paused', 'resumed')),
  amount int,
  committed_total_after int not null,
  at timestamptz not null default now()
);

create function private.audit_is_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'AUDIT_LOG_IS_APPEND_ONLY';
end $$;
create trigger audit_log_append_only
  before update or delete or truncate on public.audit_log
  for each statement execute function private.audit_is_append_only();

-- ───────────────────────────── 내부 함수 ─────────────────────────────

-- 주민등록번호로 보이는 숫자열(6자리 + 1~4로 시작하는 7자리)
create function private.has_rrn(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p ~ '[0-9]{6}[ -]?[1-4][0-9]{6}', false)
$$;
alter table public.posts add check (not private.has_rrn(message));
alter table public.matches add check (not private.has_rrn(reject_reason));
alter table public.reports add check (not private.has_rrn(detail));

create function private.lock_settings() returns public.app_settings
language plpgsql set search_path = '' as $$
declare s public.app_settings;
begin
  select * into strict s from public.app_settings where id = 1 for update;
  return s;
end $$;

-- 로그인하고 온보딩까지 마친 회원만 통과
create function private.require_member() returns public.profiles
language plpgsql set search_path = '' as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into v from public.profiles where id = auth.uid() and purged_at is null;
  if not found then raise exception 'NOT_ONBOARDED'; end if;
  return v;
end $$;

create function private.has_active_match(p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.matches
    where student_id = p_student
      and status in ('confirmed', 'proof_submitted', 'paid', 'completed'))
$$;

create function private.mask_name(p text) returns text
language sql immutable set search_path = '' as $$
  select left(p, 1) || 'OO'
$$;

create function private.entry_year(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p ~ '^(19|20)' then substr(p, 3, 2) else left(p, 2) end
$$;

-- 확정 누적액: 확정 이후 살아 있는 매칭의 예약 금액 합
create function public.committed_total() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce(final_amount, amount)), 0)::int
  from public.matches
  where status in ('confirmed', 'proof_submitted', 'paid', 'completed')
$$;

create function private.audit(p_match uuid, p_action text, p_amount int) returns void
language sql set search_path = '' as $$
  insert into public.audit_log (match_id, action, amount, committed_total_after)
  values (p_match, p_action, p_amount, public.committed_total())
$$;

-- 신규 글·신청·확정 공통 차단 조건
create function private.assert_open(s public.app_settings) returns void
language plpgsql set search_path = '' as $$
begin
  if s.paused then raise exception 'PAUSED'; end if;
  if now() > s.match_deadline then raise exception 'MATCH_DEADLINE_PASSED'; end if;
  if public.committed_total() >= s.cap_total then raise exception 'CAP_TOTAL_REACHED'; end if;
end $$;

-- 확정 해제 공통 처리: 자리를 돌려주고, 필요 없어진 계좌정보를 바로 지운다.
create function private.release_match(m public.matches, p_status text, p_action text) returns void
language plpgsql set search_path = '' as $$
begin
  update public.matches set status = p_status where id = m.id;
  update public.posts set slots_left = least(slots, slots_left + 1) where id = m.post_id;
  delete from public.match_payouts where match_id = m.id;
  perform private.audit(m.id, p_action, coalesce(m.final_amount, m.amount));
end $$;

-- ───────────────────────────── 상태·만료 ─────────────────────────────

create function public.expire_stale_matches() returns int
language plpgsql security definer set search_path = '' as $$
declare
  s public.app_settings;
  m public.matches;
  n int := 0;
begin
  -- 대상이 없으면 잠금 없이 끝낸다(조회할 때마다 호출되므로).
  if not exists (
    select 1 from public.matches x, public.app_settings c
    where x.status = 'confirmed'
      and now() > greatest(c.proof_deadline, x.resubmit_until)
  ) then
    return 0;
  end if;

  s := private.lock_settings();
  for m in
    select * from public.matches
    where status = 'confirmed' and now() > greatest(s.proof_deadline, resubmit_until)
    order by id for update
  loop
    perform private.release_match(m, 'expired', 'expired');
    n := n + 1;
  end loop;
  return n;
end $$;

-- 공개용 상태. 금액이나 마감 사유는 내보내지 않는다.
create function public.public_status() returns text
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings;
begin
  perform public.expire_stale_matches();
  select * into s from public.app_settings where id = 1;
  if s.paused or now() > s.match_deadline or public.committed_total() >= s.cap_total then
    return 'closed';
  end if;
  return 'open';
end $$;

-- 화면 안내용 기한
create function public.public_schedule()
returns table (match_deadline timestamptz, proof_deadline timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.match_deadline, s.proof_deadline from public.app_settings s where s.id = 1
$$;

-- ───────────────────────────── 온보딩 ─────────────────────────────

create function public.complete_onboarding(
  p_role text, p_name text, p_student_no text, p_department text, p_grad_year int,
  p_consent_privacy boolean, p_consent_sensitive boolean,
  p_consent_third_party boolean, p_consent_terms boolean, p_consent_version text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_school boolean;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'ALREADY_ONBOARDED';
  end if;
  if not (coalesce(p_consent_privacy, false) and coalesce(p_consent_sensitive, false)
          and coalesce(p_consent_third_party, false) and coalesce(p_consent_terms, false)) then
    raise exception 'CONSENT_REQUIRED';
  end if;

  -- 이메일은 클라이언트 입력이 아니라 Google이 확인해 준 값만 쓴다.
  select lower(u.email) into v_email from auth.users u
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google';
  if v_email is null then raise exception 'GOOGLE_ACCOUNT_REQUIRED'; end if;

  v_school := v_email ~ '^[^@]+@konkuk\.ac\.kr$';
  if p_role = 'student' and not v_school then raise exception 'SCHOOL_ACCOUNT_REQUIRED'; end if;

  begin
    insert into public.profiles (
      id, email, role, name, student_no, department, grad_year, school_account, verify_status,
      consent_privacy_at, consent_sensitive_at, consent_third_party_at, consent_terms_at,
      consent_version)
    values (
      auth.uid(), v_email, p_role, btrim(p_name), p_student_no,
      nullif(btrim(p_department), ''),
      case when p_role = 'alumni' then p_grad_year end,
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

-- ───────────────────────────── 글 ─────────────────────────────

create function public.create_post(
  p_kind text, p_region text, p_transport text[], p_amount int, p_slots int, p_message text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  v_id uuid;
begin
  me := private.require_member();
  s := private.lock_settings();
  perform public.expire_stale_matches();
  perform private.assert_open(s);

  if (me.role = 'student' and p_kind is distinct from 'request')
     or (me.role = 'alumni' and p_kind is distinct from 'offer') then
    raise exception 'ROLE_MISMATCH';
  end if;
  if p_amount > s.cap_per_person then raise exception 'CAP_PER_PERSON'; end if;

  if p_kind = 'request' then
    if private.has_active_match(me.id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
    if exists (select 1 from public.posts
               where author_id = me.id and kind = 'request' and status = 'open') then
      raise exception 'OPEN_REQUEST_EXISTS';
    end if;
    if p_region is null or not p_region = any (array[
         '서울','경기','인천','강원','대전','세종','충북','충남','대구','경북','부산','울산',
         '경남','광주','전북','전남','제주'])
       or coalesce(cardinality(p_transport), 0) = 0
       or not p_transport <@ array['지하철','시내버스','시외·고속버스','기차','택시','기타'] then
      raise exception 'INVALID_INPUT';
    end if;
  end if;

  begin
    insert into public.posts (author_id, kind, region, transport, amount, slots, slots_left, message)
    values (
      me.id, p_kind,
      case when p_kind = 'request' then p_region end,
      case when p_kind = 'request' then p_transport else '{}' end,
      p_amount,
      case when p_kind = 'offer' then p_slots else 1 end,
      case when p_kind = 'offer' then p_slots else 1 end,
      nullif(btrim(p_message), ''))
    returning id into v_id;
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
  return v_id;
end $$;

create function private.do_close_post(p_post_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update public.posts set status = 'closed' where id = p_post_id;
  update public.matches set status = 'cancelled' where post_id = p_post_id and status = 'pending';
end $$;

create function public.close_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  perform private.lock_settings();
  if not exists (select 1 from public.posts where id = p_post_id and author_id = me.id) then
    raise exception 'FORBIDDEN';
  end if;
  perform private.do_close_post(p_post_id);
end $$;

-- 공개 표시용 글 카드. 이름은 성+OO, 학번은 두 자리 연도만 나간다.
create view private.post_cards as
  select
    p.id, p.kind, p.region, p.transport, p.amount, p.slots, p.slots_left, p.message, p.created_at,
    private.mask_name(a.name) as author_name,
    private.entry_year(a.student_no) as author_year,
    a.school_account as author_school,
    p.author_id = auth.uid() as is_mine,
    p.status = 'open' and p.slots_left > 0
      and not (p.kind = 'request' and private.has_active_match(p.author_id)) as available
  from public.posts p
  join public.profiles a on a.id = p.author_id
  where a.purged_at is null;

create type public.post_card as (
  id uuid, kind text, region text, transport text[], amount int, slots int, slots_left int,
  message text, created_at timestamptz, author_name text, author_year text,
  author_school boolean, is_mine boolean, available boolean
);

create function public.list_posts(p_kind text, p_limit int default 20, p_offset int default 0)
returns setof public.post_card
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member();
  return query
    select * from private.post_cards c
    where c.kind = p_kind and c.available
    order by c.created_at desc, c.id
    limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

create function public.get_post(p_post_id uuid) returns setof public.post_card
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member();
  return query select * from private.post_cards c where c.id = p_post_id;
end $$;

-- ───────────────────────────── 신청·확정·취소 ─────────────────────────────

create function public.apply_to_post(p_post_id uuid, p_amount int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  p public.posts;
  v_student uuid;
  v_amount int;
  v_id uuid;
begin
  me := private.require_member();
  s := private.lock_settings();
  perform public.expire_stale_matches();
  perform private.assert_open(s);

  select * into p from public.posts where id = p_post_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  if p.slots_left <= 0 then raise exception 'NO_SLOTS'; end if;

  if p.kind = 'request' then
    if me.role <> 'alumni' then raise exception 'ROLE_MISMATCH'; end if;
    v_student := p.author_id;
    v_amount := coalesce(p_amount, p.amount);
    if v_amount < 1 or v_amount > p.amount then raise exception 'INVALID_AMOUNT'; end if;
  else
    if me.role <> 'student' then raise exception 'ROLE_MISMATCH'; end if;
    v_student := me.id;
    v_amount := p.amount;
  end if;
  if v_amount > s.cap_per_person then raise exception 'CAP_PER_PERSON'; end if;
  if private.has_active_match(v_student) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  if exists (select 1 from public.matches
             where post_id = p.id and initiated_by = me.id
               and status not in ('cancelled', 'expired')) then
    raise exception 'DUPLICATE_APPLICATION';
  end if;

  insert into public.matches (post_id, student_id, alumni_id, initiated_by, amount)
  values (p.id, v_student, case when p.kind = 'request' then me.id else p.author_id end,
          me.id, v_amount)
  returning id into v_id;
  return v_id;
end $$;

create function public.confirm_match(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  m public.matches;
  p public.posts;
begin
  me := private.require_member();

  -- 여기서 동시 확정 요청이 한 줄로 선다. 아래 검사는 모두 잠금 이후의 최신 상태를 본다.
  s := private.lock_settings();
  perform public.expire_stale_matches();

  select * into m from public.matches where id = p_match_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into p from public.posts where id = m.post_id for update;
  -- 신청을 받은 글 작성자만 수락할 수 있다.
  if not found or p.author_id <> me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'pending' or m.student_id is null or m.alumni_id is null then
    raise exception 'BAD_STATE';
  end if;

  if s.paused then raise exception 'PAUSED'; end if;
  if now() > s.match_deadline then raise exception 'MATCH_DEADLINE_PASSED'; end if;
  if m.amount > s.cap_per_person then raise exception 'CAP_PER_PERSON'; end if;
  if private.has_active_match(m.student_id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  if p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  if p.slots_left <= 0 then raise exception 'NO_SLOTS'; end if;
  if public.committed_total() + m.amount > s.cap_total then
    raise exception 'CAP_TOTAL_REACHED';
  end if;

  update public.matches set status = 'confirmed', confirmed_at = now() where id = m.id;
  update public.posts set slots_left = slots_left - 1 where id = p.id;
  update public.matches set status = 'cancelled'
    where student_id = m.student_id and status = 'pending';
  perform private.audit(m.id, 'confirmed', m.amount);
end $$;

-- 신청자의 신청 철회(pending) 또는 증빙 제출 전 양측 취소(confirmed)
create function public.cancel_match(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  perform private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  -- 상대 계정이 삭제되면 id가 null일 수 있어 null-safe로 비교한다.
  if not found or (m.student_id is distinct from me.id and m.alumni_id is distinct from me.id) then
    raise exception 'FORBIDDEN';
  end if;

  if m.status = 'pending' and m.initiated_by = me.id then
    update public.matches set status = 'cancelled' where id = m.id;
  elsif m.status = 'confirmed' then
    perform private.release_match(m, 'cancelled', 'cancelled');
  else
    raise exception 'BAD_STATE';
  end if;
end $$;

-- 글 작성자가 받은 신청을 거절
create function public.reject_application(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  perform private.lock_settings();
  select x.* into m from public.matches x
    join public.posts p on p.id = x.post_id
    where x.id = p_match_id and p.author_id = me.id
    for update of x;
  if not found then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'pending' then raise exception 'BAD_STATE'; end if;
  update public.matches set status = 'rejected' where id = m.id;
end $$;

-- ───────────────────────────── 증빙·송금 ─────────────────────────────

-- 경로가 이 매칭 폴더의 정상 파일명이고 실제로 업로드돼 있는지 확인
create function private.valid_proof_paths(p_match_id uuid, p_paths text[]) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(cardinality(p_paths), 0) <= 3 and not exists (
    select 1 from unnest(p_paths) as t (path)
    where t.path is null
      or t.path !~ ('^' || p_match_id::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')
      or not exists (select 1 from storage.objects o
                     where o.bucket_id = 'proofs' and o.name = t.path))
$$;

create function public.submit_proof(
  p_match_id uuid, p_spent_amount int, p_bank_name text, p_account_no text,
  p_account_holder text, p_txn_paths text[], p_receipt_paths text[], p_attendance_paths text[]
) returns int
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  m public.matches;
  v_reserved int;
  v_final int;
begin
  me := private.require_member();
  s := private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  if not found or m.student_id is distinct from me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'confirmed' then raise exception 'BAD_STATE'; end if;
  if now() > greatest(s.proof_deadline, m.resubmit_until) then
    raise exception 'PROOF_DEADLINE_PASSED';
  end if;

  if p_spent_amount is null or p_spent_amount < 1 then raise exception 'INVALID_AMOUNT'; end if;
  if not private.valid_proof_paths(m.id, p_txn_paths)
     or not private.valid_proof_paths(m.id, p_receipt_paths)
     or not private.valid_proof_paths(m.id, p_attendance_paths)
     or coalesce(cardinality(p_attendance_paths), 0) = 0
     or coalesce(cardinality(p_txn_paths), 0) + coalesce(cardinality(p_receipt_paths), 0) = 0 then
    raise exception 'INVALID_PROOF_FILES';
  end if;

  v_final := least(m.amount, p_spent_amount);
  -- 반려 후 재제출: 이미 반환한 차액을 그사이 다른 매칭이 썼을 수 있다.
  -- 다시 늘릴 때는 남은 한도 안에서만 늘려 총 한도를 절대 넘지 않게 한다.
  v_reserved := coalesce(m.final_amount, m.amount);
  if v_final > v_reserved then
    v_final := v_reserved
      + least(v_final - v_reserved, greatest(s.cap_total - public.committed_total(), 0));
  end if;

  begin
    insert into public.match_payouts as mp (
      match_id, bank_name, account_no, account_holder, spent_amount,
      txn_paths, receipt_paths, attendance_paths)
    values (
      m.id, btrim(p_bank_name), regexp_replace(p_account_no, '[ -]', '', 'g'),
      btrim(p_account_holder), p_spent_amount,
      coalesce(p_txn_paths, '{}'), coalesce(p_receipt_paths, '{}'), p_attendance_paths)
    on conflict (match_id) do update set
      bank_name = excluded.bank_name, account_no = excluded.account_no,
      account_holder = excluded.account_holder, spent_amount = excluded.spent_amount,
      txn_paths = excluded.txn_paths, receipt_paths = excluded.receipt_paths,
      attendance_paths = excluded.attendance_paths, updated_at = now();
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;

  update public.matches
    set status = 'proof_submitted', final_amount = v_final, proof_submitted_at = now(),
        reject_reason = null, resubmit_until = null
    where id = m.id;
  perform private.audit(m.id, 'proof_submitted', v_final);
  return v_final;
end $$;

create function public.reject_proof(p_match_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  perform private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  if not found or m.alumni_id is distinct from me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'proof_submitted' then raise exception 'BAD_STATE'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'INVALID_INPUT'; end if;

  -- final_amount는 비우지 않는다. 되돌리면 이미 반환한 차액만큼 총 한도를 넘을 수 있다.
  begin
    update public.matches
      set status = 'confirmed', reject_reason = btrim(p_reason), proof_submitted_at = null,
          resubmit_until = now() + interval '48 hours'
      where id = m.id;
  exception when check_violation then raise exception 'INVALID_INPUT';
  end;
  perform private.audit(m.id, 'proof_rejected', m.final_amount);
end $$;

create function public.mark_paid(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  perform private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  if not found or m.alumni_id is distinct from me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'proof_submitted' then raise exception 'BAD_STATE'; end if;
  update public.matches set status = 'paid', paid_at = now() where id = m.id;
  perform private.audit(m.id, 'paid', m.final_amount);
end $$;

create function public.confirm_received(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  perform private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  if not found or m.student_id is distinct from me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'paid' then raise exception 'BAD_STATE'; end if;
  update public.matches set status = 'completed', completed_at = now() where id = m.id;
  perform private.audit(m.id, 'completed', m.final_amount);
end $$;

-- 내 매칭·신청 전체. 상대 이름은 매칭이 확정돼 있는 동안만 실명으로 보인다.
create function public.my_matches() returns table (
  id uuid, post_id uuid, post_kind text, my_role text, initiated_by_me boolean,
  amount int, final_amount int, status text, reject_reason text, proof_due_at timestamptz,
  confirmed_at timestamptz, proof_submitted_at timestamptz, paid_at timestamptz,
  completed_at timestamptz, created_at timestamptz,
  counterpart_name text, counterpart_year text, counterpart_school boolean
)
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  perform public.expire_stale_matches();
  return query
    select
      m.id, m.post_id, p.kind,
      case when m.student_id = me.id then 'student' else 'alumni' end,
      m.initiated_by is not distinct from me.id,
      m.amount, m.final_amount, m.status, m.reject_reason,
      greatest(s.proof_deadline, m.resubmit_until),
      m.confirmed_at, m.proof_submitted_at, m.paid_at, m.completed_at, m.created_at,
      case when m.status in ('confirmed', 'proof_submitted', 'paid', 'completed')
        then c.name else private.mask_name(c.name) end,
      private.entry_year(c.student_no), c.school_account
    from public.matches m
    cross join public.app_settings s
    left join public.posts p on p.id = m.post_id
    left join public.profiles c
      on c.id = case when m.student_id = me.id then m.alumni_id else m.student_id end
    where me.id in (m.student_id, m.alumni_id)
    order by m.created_at desc;
end $$;

-- ───────────────────────────── 신고 ─────────────────────────────

create function public.create_report(
  p_target_type text, p_target_id uuid, p_reason text, p_detail text
) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  if p_target_type = 'post' then
    if not exists (select 1 from public.posts where id = p_target_id) then
      raise exception 'NOT_FOUND';
    end if;
  elsif p_target_type = 'match' then
    if not exists (select 1 from public.matches
                   where id = p_target_id and me.id in (student_id, alumni_id)) then
      raise exception 'FORBIDDEN';
    end if;
  else
    raise exception 'INVALID_INPUT';
  end if;
  begin
    insert into public.reports (reporter_id, target_type, target_id, reason, detail)
    values (me.id, p_target_type, p_target_id, p_reason, nullif(btrim(p_detail), ''));
  exception
    when unique_violation then raise exception 'DUPLICATE_REPORT';
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
end $$;

-- ───────────────────────────── 관리자 (service_role 전용) ─────────────────────────────

create function public.admin_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.expire_stale_matches();
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from public.app_settings s where s.id = 1),
    'committed_total', public.committed_total(),
    'counts', (select coalesce(jsonb_object_agg(x.status, x.n), '{}'::jsonb)
               from (select status, count(*) as n from public.matches group by status) x),
    -- 이름·학번·계좌는 내보내지 않는다.
    'matches', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select m.id, m.status, coalesce(m.final_amount, m.amount) as amount,
               m.confirmed_at, m.proof_submitted_at, m.created_at,
               (m.status = 'proof_submitted'
                 and m.proof_submitted_at < now() - interval '48 hours') as delayed
        from public.matches m
        where m.status in ('confirmed', 'proof_submitted', 'paid')
        order by delayed desc, m.confirmed_at) x),
    'reports', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select r.id, r.target_type, r.target_id, r.reason, r.detail, r.status, r.created_at,
               p.message as post_message, p.status as post_status
        from public.reports r
        left join public.posts p on r.target_type = 'post' and p.id = r.target_id
        order by (r.status = 'open') desc, r.created_at desc limit 100) x),
    'audit', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select * from public.audit_log order by id desc limit 30) x));
end $$;

create function public.admin_set_paused(p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings;
begin
  s := private.lock_settings();
  if s.paused is distinct from p_paused then
    update public.app_settings set paused = p_paused, updated_at = now() where id = 1;
    perform private.audit(null, case when p_paused then 'paused' else 'resumed' end, null);
  end if;
end $$;

create function public.admin_update_settings(
  p_cap_total int, p_cap_warn int, p_cap_per_person int,
  p_match_deadline timestamptz, p_proof_deadline timestamptz
) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings;
begin
  s := private.lock_settings();
  begin
    update public.app_settings set
      cap_total = p_cap_total, cap_warn = p_cap_warn, cap_per_person = p_cap_per_person,
      match_deadline = p_match_deadline, proof_deadline = p_proof_deadline, updated_at = now()
    where id = 1;
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
  if s.cap_total <> p_cap_total then
    perform private.audit(null, 'cap_changed', p_cap_total);
  end if;
end $$;

-- 이미 송금된 건(paid/completed)은 취소하지 않는다. 실제 지원된 금액이 누적액에서 빠지면 안 된다.
create function public.admin_cancel_match(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.matches;
begin
  perform private.lock_settings();
  select * into m from public.matches where id = p_match_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if m.status not in ('confirmed', 'proof_submitted') then raise exception 'BAD_STATE'; end if;
  perform private.release_match(m, 'cancelled', 'admin_cancelled');
end $$;

create function public.admin_close_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  perform private.do_close_post(p_post_id);
end $$;

create function public.admin_resolve_report(p_report_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.reports set status = 'resolved' where id = p_report_id;
$$;

-- 보유기간(2027-01-31) 종료 후 개인정보 파기. 익명 장부(audit_log)와 금액·상태만 남는다.
-- 이미지 원본과 로그인 계정은 SQL로 지울 수 없으므로 scripts/purge.mjs가 이 함수와 함께 처리한다.
create function public.purge_personal_data(p_force boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not p_force and now() < timestamptz '2027-02-01 00:00:00+09' then
    raise exception 'RETENTION_NOT_OVER';
  end if;
  perform private.lock_settings();
  delete from public.match_payouts;
  update public.posts set message = null;
  update public.matches set reject_reason = null;
  update public.reports set detail = null;
  update public.profiles set
    email = null, name = null, student_no = null, department = null, grad_year = null,
    purged_at = now()
  where purged_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────────── 권한·RLS ─────────────────────────────

alter table public.app_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.matches enable row level security;
alter table public.match_payouts enable row level security;
alter table public.reports enable row level security;
alter table public.audit_log enable row level security;

-- Supabase가 새 객체에 자동으로 주는 권한을 걷어내고 필요한 것만 다시 준다.
revoke all on public.app_settings, public.profiles, public.posts, public.matches,
  public.match_payouts, public.reports, public.audit_log from anon, authenticated;
grant select on public.profiles, public.posts, public.matches, public.match_payouts
  to authenticated;
grant all on public.app_settings, public.profiles, public.posts, public.matches,
  public.match_payouts, public.reports to service_role;
revoke all on public.audit_log from service_role;
grant select on public.audit_log to service_role;

create policy "본인 프로필만 조회" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
-- 다른 사람의 글은 마스킹된 list_posts/get_post로만 볼 수 있다.
create policy "본인 글만 직접 조회" on public.posts
  for select to authenticated using (author_id = (select auth.uid()));
create policy "당사자만 매칭 조회" on public.matches
  for select to authenticated using ((select auth.uid()) in (student_id, alumni_id));
create policy "재학생 본인과 증빙 제출 이후의 매칭 졸업생만 조회" on public.match_payouts
  for select to authenticated using (exists (
    select 1 from public.matches m
    where m.id = match_id
      and (m.student_id = (select auth.uid())
           or (m.alumni_id = (select auth.uid())
               and m.status in ('proof_submitted', 'paid', 'completed')))));
-- app_settings, reports, audit_log는 정책이 없어 일반 사용자에게 아무 행도 보이지 않는다.

-- ───────────────────────────── Storage ─────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 본인이 재학생인 confirmed 매칭 폴더에만, 정해진 파일명으로, 폴더당 최대 40개까지.
create function public.can_upload_proof(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    and exists (
      select 1 from public.matches m
      where m.id::text = split_part(p_name, '/', 1)
        and m.student_id = auth.uid() and m.status = 'confirmed')
    and (select count(*) from storage.objects o
         where o.bucket_id = 'proofs'
           and o.name like split_part(p_name, '/', 1) || '/%') < 40
$$;

create policy "proofs: 본인 매칭 경로에만 업로드" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proofs' and public.can_upload_proof(name));
-- select/update/delete 정책을 두지 않는다. 읽기는 서버의 service role이 만든 60초 signed URL로만 한다.

-- ───────────────────────────── 함수 실행 권한 ─────────────────────────────

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname as name
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = any (array[
        'committed_total', 'expire_stale_matches', 'public_status', 'public_schedule',
        'complete_onboarding', 'create_post', 'close_post', 'list_posts', 'get_post',
        'apply_to_post', 'confirm_match', 'cancel_match', 'reject_application', 'submit_proof',
        'reject_proof', 'mark_paid', 'confirm_received', 'my_matches', 'create_report',
        'can_upload_proof', 'admin_dashboard', 'admin_set_paused', 'admin_update_settings',
        'admin_cancel_match', 'admin_close_post', 'admin_resolve_report', 'purge_personal_data'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.name in ('public_status', 'public_schedule') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.name not like 'admin\_%' and f.name not in
          ('committed_total', 'expire_stale_matches', 'purge_personal_data') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

commit;
