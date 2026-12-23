-- 감사 편지: 입금 확인까지 끝난 매칭의 재학생이 선배에게 한 통만 보낸다.
--   * 매칭 하나에 한 통이고, 보낸 뒤에는 고치거나 다시 보낼 수 없다. 귀가 택시 매칭도 같다.
--   * 본문은 쓴 재학생과 그 매칭의 졸업생만 함수로 읽는다. 테이블은 누구에게도 직접 열지 않는다.
--   * 관리자에게는 처리되지 않은 신고가 있는 매칭의 편지만 admin_dashboard로 나간다. 서버(service role)도 본문 열은 읽지 못한다.
--   * 재학생이 탈퇴하거나 매칭이 삭제되면 함께 지워지고, purge_personal_data가 남은 편지를 모두 지운다.
-- 새 표와 함수, 끝에 더한 열뿐이라 새 코드를 배포하기 전에 실행한다(예전 코드도 그대로 동작한다). 0024 다음에 실행한다.

begin;
set local lock_timeout = '10s';

-- ───────────────────────────── 내용 검사 ─────────────────────────────

-- 주민등록번호, 전화번호, 계좌번호로 보이는 숫자, 이메일, 웹 주소. src/lib/letter.ts와 같은 규칙이므로 함께 고친다.
-- 쉼표가 든 금액(30,100원), 날짜(12/23, 2026-12-23), 23학번 같은 표현은 걸리지 않는다.
create function private.letter_blocked(p text) returns boolean
language sql immutable set search_path = '' as $$
  select private.has_rrn(p)
    -- 휴대전화(국가번호 82 포함)와 지역번호·070 전화
    or p ~ '(^|[^0-9])(0|82[ .-]{0,2})1[016-9][ .)-]{0,3}[0-9]{3,4}[ .-]{0,3}[0-9]{4}'
    or p ~ '(^|[^0-9:,.])0[0-9]{1,2}[ .)-]{1,3}[0-9]{3,4}[ .-]{1,3}[0-9]{4}'
    -- 9자리 이상 이어진 숫자, 붙임표나 빈칸으로 나눈 10자리 이상 숫자
    or p ~ '[0-9]{9}'
    or p ~ '([0-9]( ?- ?)?){9}[0-9]'
    or p ~ '([0-9] ?){9}[0-9]'
    or p ~* '[^\s@]@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}'
    or p ~* '(https?://|www\.)'
    or p ~* '[a-z0-9-]\.(com|net|org|kr|io|app|link|page|site|shop|xyz|info|dev)(?![a-z0-9])'
    or p ~* '[a-z0-9-]\.[a-z]{2,}/[^\s]'
$$;

-- ───────────────────────────── 테이블 ─────────────────────────────

create table public.letters (
  match_id uuid primary key references public.matches (id) on delete cascade,
  -- 매칭은 탈퇴해도 남으므로(set null) 편지는 쓴 사람에게도 직접 묶어 함께 지운다.
  student_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  -- 이름을 빼고 멋선 기록에 실어도 된다는 선택 동의. 거두면 시각도 비운다.
  share_ok boolean not null default false,
  share_ok_at timestamptz,
  read_at timestamptz,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  check (share_ok = (share_ok_at is not null)),
  check (not private.letter_blocked(body))
);
create index letters_student on public.letters (student_id);

alter table public.letters enable row level security;
-- 정책을 두지 않는다. 서버에는 안내 메일 대상을 고르는 데 필요한 열만 읽게 한다.
revoke all on public.letters from anon, authenticated, service_role;
grant select (match_id, read_at, hidden_at) on public.letters to service_role;

-- ───────────────────────────── 쓰기·읽기 ─────────────────────────────

-- 파기와 겹쳐 편지가 남지 않도록 설정 행을 먼저 잠근 뒤 회원인지 확인한다.
create function public.write_letter(p_match_id uuid, p_body text, p_share boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
  v_body text;
begin
  perform private.lock_settings();
  me := private.require_member();
  select * into m from public.matches where id = p_match_id for update;
  -- 졸업생과 제3자는 모두 여기서 막힌다.
  if not found or m.student_id is distinct from me.id then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'completed' then raise exception 'LETTER_NOT_READY'; end if;
  if exists (select 1 from public.letters where match_id = m.id) then raise exception 'LETTER_EXISTS'; end if;
  if m.alumni_id is null then raise exception 'LETTER_NO_RECIPIENT'; end if;

  -- 폼으로 온 줄바꿈(\r\n)을 \n으로 맞춘다. 앞뒤 공백은 전각 빈칸까지 없애고 나서 센다.
  v_body := btrim(regexp_replace(p_body, E'\r\n?', E'\n', 'g'), E' \t\n\u00a0\u3000\ufeff');
  if v_body is null or char_length(v_body) not between 1 and 500 then raise exception 'LETTER_LENGTH'; end if;
  if private.letter_blocked(v_body) then raise exception 'LETTER_BLOCKED'; end if;

  insert into public.letters (match_id, student_id, body, share_ok, share_ok_at)
  values (m.id, me.id, v_body, coalesce(p_share, false), case when p_share then now() end);
end $$;

-- 쓴 재학생과 그 매칭의 졸업생만. 이름은 내보내지 않는다.
--   재학생: 본문과 선택 동의. 졸업생이 읽었는지나 가려졌는지는 알리지 않는다.
--   졸업생: 본문만. 운영자가 가렸으면 본문이 null이다. 선택 동의 여부는 알리지 않는다.
create function public.get_letter(p_match_id uuid) returns table (
  body text, created_at timestamptz, share_ok boolean, share_ok_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  m public.matches;
begin
  me := private.require_member();
  select * into m from public.matches x where x.id = p_match_id;
  if not found or (m.student_id is distinct from me.id and m.alumni_id is distinct from me.id) then
    raise exception 'FORBIDDEN';
  end if;
  if m.student_id = me.id then
    return query select l.body, l.created_at, l.share_ok, l.share_ok_at
      from public.letters l where l.match_id = m.id;
  else
    return query select case when l.hidden_at is null then l.body end, l.created_at, null::boolean, null::timestamptz
      from public.letters l where l.match_id = m.id;
  end if;
end $$;

-- 졸업생이 처음 열어 본 시각만 남긴다. 다시 열어도 바뀌지 않고, 가려진 편지는 읽은 것으로 치지 않는다.
create function public.open_letter(p_match_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  if not exists (select 1 from public.matches where id = p_match_id and alumni_id = me.id) then
    raise exception 'FORBIDDEN';
  end if;
  update public.letters set read_at = now()
    where match_id = p_match_id and read_at is null and hidden_at is null;
end $$;

-- 쓴 재학생이 언제든 켜고 끈다. 이미 켜져 있으면 처음 동의한 시각을 유지한다.
create function public.set_letter_share(p_match_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  if p_on is null then raise exception 'INVALID_INPUT'; end if;
  update public.letters
    set share_ok = p_on, share_ok_at = case when p_on then coalesce(share_ok_at, now()) end
    where match_id = p_match_id and student_id = me.id;
  if not found then raise exception 'FORBIDDEN'; end if;
end $$;

-- ───────────────────────────── 기존 함수 ─────────────────────────────

-- 0009와 같고 끝에 편지 상태(letter)만 더한다. 편지와 관계없는 매칭은 null이다.
--   재학생: write 쓸 수 있음 / sent 보냄
--   졸업생: new 아직 안 읽음 / read 읽음 / hidden 운영자가 가림
drop function public.my_matches();
create function public.my_matches() returns table (
  id uuid, post_id uuid, post_kind text, my_role text, initiated_by_me boolean,
  amount int, final_amount int, status text, reject_reason text, proof_due_at timestamptz,
  confirmed_at timestamptz, proof_submitted_at timestamptz, paid_at timestamptz,
  completed_at timestamptz, created_at timestamptz,
  counterpart_name text, counterpart_year text, counterpart_school boolean,
  anonymous boolean, ride_area text, ride_members int, ride_fare int, letter text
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
      case
        when m.anonymous and m.student_id = me.id and c.name is not null then '익명'
        when m.status in ('confirmed', 'proof_submitted', 'paid', 'completed') then c.name
        else private.mask_name(c.name) end,
      private.entry_year(c.student_no), c.school_account, m.anonymous,
      r.area,
      case when r.id is not null then greatest(1, (
        select count(distinct x.student_id)::int from public.ride_members x
        where x.ride_id = r.id and (x.left_at is null or x.left_at >= r.depart_at))) end,
      r.est_fare,
      case
        when m.student_id = me.id then
          case when l.match_id is not null then 'sent'
               when m.status = 'completed' and m.alumni_id is not null then 'write' end
        when l.match_id is null then null
        when l.hidden_at is not null then 'hidden'
        when l.read_at is null then 'new'
        else 'read' end
    from public.matches m
    cross join public.app_settings s
    left join public.posts p on p.id = m.post_id
    left join public.rides r on r.id = m.ride_id
    left join public.letters l on l.match_id = m.id
    left join public.profiles c
      on c.id = case when m.student_id = me.id then m.alumni_id else m.student_id end
    where me.id in (m.student_id, m.alumni_id)
    order by m.created_at desc;
end $$;

-- 0009와 같고, 처리되지 않은 매칭 신고에만 그 매칭의 편지를 더한다. 처리 완료로 바꾸면 본문이 다시 나가지 않는다.
create or replace function public.admin_dashboard() returns jsonb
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
               p.message as post_message, p.status as post_status,
               d.region as ride_region, d.area as ride_area, d.status as ride_status,
               case when d.id is not null then (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'sender_name', t.sender_name, 'body', t.body, 'created_at', t.created_at)
                          order by t.id), '[]'::jsonb)
                 from (
                   select g.id, g.body, g.created_at, private.mask_name(a.name) as sender_name
                   from public.ride_messages g left join public.profiles a on a.id = g.sender_id
                   where g.ride_id = d.id order by g.id desc limit 30) t
               ) end as ride_messages,
               case when l.match_id is not null then jsonb_build_object(
                 'body', l.body, 'created_at', l.created_at, 'hidden', l.hidden_at is not null) end as letter
        from public.reports r
        left join public.posts p on r.target_type = 'post' and p.id = r.target_id
        left join public.rides d on r.target_type = 'ride' and d.id = r.target_id
        left join public.letters l
          on r.target_type = 'match' and r.status = 'open' and l.match_id = r.target_id
        order by (r.status = 'open') desc, r.created_at desc limit 100) x),
    'audit', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select * from public.audit_log order by id desc limit 30) x));
end $$;

-- 신고된 편지를 졸업생 화면에서 가리거나 되돌린다. 신고가 열려 있는 동안만 할 수 있고, 처리 완료 뒤에도 가린 상태는 남는다.
create function public.admin_hide_letter(p_match_id uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_hidden is null then raise exception 'INVALID_INPUT'; end if;
  if not exists (select 1 from public.reports
                 where target_type = 'match' and target_id = p_match_id and status = 'open') then
    raise exception 'LETTER_NOT_REPORTED';
  end if;
  update public.letters set hidden_at = case when p_hidden then coalesce(hidden_at, now()) end
    where match_id = p_match_id;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

-- 0009와 같고 편지를 모두 지운다.
create or replace function public.purge_personal_data(p_force boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not p_force and now() < timestamptz '2027-02-01 00:00:00+09' then
    raise exception 'RETENTION_NOT_OVER';
  end if;
  perform private.lock_settings();
  delete from public.letters;
  delete from public.ride_messages;
  delete from public.ride_members;
  update public.rides set area = null, memo = null, status = 'cancelled';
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

-- ───────────────────────────── 안내 메일 기록 ─────────────────────────────

-- 지금까지와 같이 종류와 시각만 남긴다. 받는 주소, 편지 본문은 남기지 않는다.
alter table public.email_log
  drop constraint email_log_kind_check,
  add constraint email_log_kind_check check (kind in (
    'proof_request', 'proof_review', 'pending_notice', 'accept_reminder', 'letter_write', 'letter_arrived'));

-- ───────────────────────────── 함수 실행 권한 ─────────────────────────────

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.write_letter(uuid, text, boolean)'::regprocedure,
    'public.get_letter(uuid)'::regprocedure,
    'public.open_letter(uuid)'::regprocedure,
    'public.set_letter_share(uuid, boolean)'::regprocedure,
    'public.my_matches()'::regprocedure]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.admin_hide_letter(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_hide_letter(uuid, boolean) to service_role;

notify pgrst, 'reload schema';

commit;
