-- 귀가 택시: 재학생끼리 방을 만들어 모이고, 방 안에서 택시비 지원을 신청한다.
--   * 여는 시각과 닫는 시각은 app_settings에 두고 판정은 DB now()로만 한다. 기본은 12/23 22:00 ~ 12/24 06:00.
--   * 지원은 지금까지와 같은 posts·matches·한도를 그대로 쓴다. 택시 신청 글은 ride_id가 있는 request 글이다.
--   * 자동 매칭은 졸업생이 자기 제안 글에서 taxi_auto_accept를 직접 켠 경우에만 한다(기본값 꺼짐).
--   * 방·멤버·채팅은 테이블 권한을 주지 않고 함수로만 읽고 쓴다.
-- 추가만 하는 마이그레이션이라 새 화면을 배포하기 전에 실행해도 지금 화면이 그대로 동작한다. 0008 다음에 실행한다.
--
-- 잠금 순서: lock_settings() → rides → posts → matches. 채팅 전송만 방 행 하나를 잠근다.

begin;

-- 이용 중인 표를 오래 붙잡지 않는다. 잠금을 못 얻으면 아무것도 바꾸지 않고 실패하므로 다시 실행하면 된다.
set local lock_timeout = '10s';

-- ───────────────────────────── 설정 ─────────────────────────────

alter table public.app_settings
  add column taxi_enabled boolean not null default true,
  add column taxi_open_at timestamptz not null default '2026-12-23 22:00:00+09',
  add column taxi_close_at timestamptz not null default '2026-12-24 06:00:00+09',
  add column openchat_url text,
  add constraint app_settings_taxi_window check (taxi_open_at < taxi_close_at),
  add constraint app_settings_openchat_url
    check (openchat_url ~ '^https://open\.kakao\.com/[A-Za-z0-9/_?=&-]+$');

-- ───────────────────────────── 테이블 ─────────────────────────────

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  host_id uuid references public.profiles (id) on delete set null,
  region text not null check (region in (
    '서울','경기','인천','강원','대전','세종','충북','충남','대구','경북','부산','울산',
    '경남','광주','전북','전남','제주')),
  -- 파기하면 비우므로 null을 허용한다. 만들 때는 create_ride가 반드시 받는다.
  area text check (char_length(area) between 2 and 30),
  -- 방을 만든 사람이 적은 조건일 뿐이다. 회원의 성별은 수집하지도 확인하지도 않는다.
  companion text not null default 'any' check (companion in ('any', 'women', 'men')),
  depart_at timestamptz not null,
  est_fare int not null check (est_fare between 1000 and 300000),
  memo text check (char_length(memo) <= 100),
  -- open 모집 중 / closed 모집 마감 / cancelled 없어진 방
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  closed_by_admin boolean not null default false,
  created_at timestamptz not null default now(),
  check (not private.has_rrn(area)),
  check (not private.has_rrn(memo))
);
create index rides_board on public.rides (depart_at) where status = 'open';
create index rides_host on public.rides (host_id);

-- 나갔다가 다시 들어오면 새 행을 만든다. 동의 시각과 메시지를 볼 수 있는 시작점이 들어올 때마다 새로 남는다.
create table public.ride_members (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  agreed_at timestamptz not null,
  joined_at timestamptz not null default now(),
  left_at timestamptz
);
-- 한 사람은 동시에 한 방에만 있을 수 있다. 함수 검사와 별개로 DB가 직접 보장한다.
create unique index ride_members_one_ride on public.ride_members (student_id) where left_at is null;
create index ride_members_ride on public.ride_members (ride_id);

create table public.ride_messages (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now(),
  check (not private.has_rrn(body))
);
create index ride_messages_ride on public.ride_messages (ride_id, id);
create index ride_messages_sender on public.ride_messages (sender_id);

alter table public.posts
  add column ride_id uuid references public.rides (id) on delete set null,
  add column taxi_auto_accept boolean not null default false,
  add constraint posts_ride_request_only check (ride_id is null or kind = 'request'),
  add constraint posts_auto_accept_offer_only check (not taxi_auto_accept or kind = 'offer');
create index posts_ride on public.posts (ride_id) where ride_id is not null;

alter table public.matches
  add column ride_id uuid references public.rides (id) on delete set null;
create index matches_ride on public.matches (ride_id) where ride_id is not null;

alter table public.reports
  drop constraint reports_target_type_check,
  add constraint reports_target_type_check check (target_type in ('post', 'match', 'ride'));

alter table public.rides enable row level security;
alter table public.ride_members enable row level security;
alter table public.ride_messages enable row level security;
-- 정책을 두지 않는다. 서버(service role)에도 매칭 현황에 필요한 방 정보만 읽게 하고, 채팅은 admin_dashboard로만 본다.
revoke all on public.rides, public.ride_members, public.ride_messages
  from anon, authenticated, service_role;
grant select on public.rides to service_role;

-- ───────────────────────────── 내부 함수 ─────────────────────────────

create function private.taxi_phase(s public.app_settings) returns text
language sql stable set search_path = '' as $$
  select case
    when not s.taxi_enabled then 'off'
    when now() < s.taxi_open_at then 'before'
    when now() < s.taxi_close_at then 'open'
    else 'after'
  end
$$;

-- 방 만들기·참여는 열려 있는 동안만, 지원은 탭이 닫힌 뒤에도 매칭 마감까지 할 수 있다.
create function private.assert_taxi(s public.app_settings, p_after_ok boolean) returns void
language plpgsql stable set search_path = '' as $$
declare v_phase text := private.taxi_phase(s);
begin
  if v_phase = 'before' then raise exception 'TAXI_NOT_OPEN'; end if;
  if v_phase = 'off' or (v_phase = 'after' and not p_after_ok) then
    raise exception 'TAXI_CLOSED';
  end if;
end $$;

create function private.ride_size(p_ride_id uuid) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from public.ride_members where ride_id = p_ride_id and left_at is null
$$;

create function private.in_ride(p_ride_id uuid, p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.ride_members
                 where ride_id = p_ride_id and student_id = p_student and left_at is null)
$$;

-- 1인 몫: 100원 단위로 올리고 1인 한도에서 자른다.
create function private.ride_share(p_fare int, p_members int, p_cap int) returns int
language sql immutable set search_path = '' as $$
  select least(ceil(p_fare / (greatest(p_members, 1) * 100.0)) * 100, p_cap)::int
$$;

-- 누가 어떤 길로 빠지든(나가기, 관리자가 닫기, 계정 삭제) 방장과 방 상태를 맞춘다.
create function private.settle_ride() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_next uuid;
begin
  select m.student_id into v_next from public.ride_members m
    where m.ride_id = old.ride_id and m.left_at is null
    order by m.id limit 1;
  if v_next is null then
    update public.rides set status = 'cancelled' where id = old.ride_id and status <> 'cancelled';
  else
    update public.rides r set host_id = v_next
      where r.id = old.ride_id and (r.host_id is null or not private.in_ride(r.id, r.host_id));
  end if;
  return null;
end $$;
revoke all on function private.settle_ride() from public, anon, authenticated;
create trigger ride_members_left after update of left_at or delete on public.ride_members
  for each row execute function private.settle_ride();

-- 방에 묶인 열린 지원 신청을 닫는다. 이미 매칭된 신청 글(남은 자리 0)은 건드리지 않는다.
create function private.close_ride_requests(p_ride_id uuid, p_student uuid default null) returns void
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in
    select id from public.posts
    where ride_id = p_ride_id and kind = 'request' and status = 'open' and slots_left > 0
      and (p_student is null or author_id = p_student)
    order by id for update
  loop
    perform private.do_close_post(v_id);
  end loop;
end $$;

-- 택시 신청 확정. confirm_match와 같은 검사와 뒤처리를 한 번에 한다.
-- 기존 확정 흐름을 건드리지 않으려고 confirm_match는 그대로 두고 따로 만든다. 검사를 바꿀 때는 둘을 함께 고친다.
-- p: 자리를 쓰는 글(제안 글, 또는 졸업생이 직접 고른 경우 신청 글), q: 재학생의 택시 신청 글
create function private.confirm_ride_match(
  s public.app_settings, p public.posts, q public.posts,
  p_alumni uuid, p_initiated_by uuid, p_anonymous boolean
) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if s.paused then raise exception 'PAUSED'; end if;
  if now() > s.match_deadline then raise exception 'MATCH_DEADLINE_PASSED'; end if;
  if q.amount > s.cap_per_person then raise exception 'CAP_PER_PERSON'; end if;
  if private.has_active_match(q.author_id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  if p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  if p.slots_left <= 0 then raise exception 'NO_SLOTS'; end if;
  if public.committed_total() + q.amount > s.cap_total then
    raise exception 'CAP_TOTAL_REACHED';
  end if;

  update public.matches set status = 'cancelled'
    where student_id = q.author_id and status = 'pending';
  insert into public.matches (
    post_id, student_id, alumni_id, initiated_by, amount, anonymous, ride_id, status, confirmed_at)
  values (
    p.id, q.author_id, p_alumni, p_initiated_by, q.amount, p_anonymous, q.ride_id, 'confirmed', now())
  returning id into v_id;
  update public.posts set slots_left = slots_left - 1 where id = p.id;
  update public.posts set status = 'closed'
    where author_id = q.author_id and kind = 'request' and status = 'open' and id <> p.id;
  perform private.audit(v_id, 'confirmed', q.amount);
  return v_id;
end $$;

-- 기다리는 택시 신청을 오래된 순으로, 자동 수락을 켠 제안 중 1인 몫 이상인 가장 작은 금액에 연결한다.
-- 신청 하나가 조건에 맞지 않아도 오류를 내지 않고 다음 신청으로 넘어간다.
create function private.run_taxi_auto_match() returns int
language plpgsql set search_path = '' as $$
declare
  s public.app_settings;
  q public.posts;
  o public.posts;
  n int := 0;
begin
  s := private.lock_settings();
  if s.paused or now() > s.match_deadline or private.taxi_phase(s) not in ('open', 'after') then
    return 0;
  end if;

  for q in
    select * from public.posts
    where kind = 'request' and ride_id is not null and status = 'open' and slots_left > 0
    order by created_at, id for update
  loop
    continue when q.amount > s.cap_per_person
      or private.has_active_match(q.author_id)
      or public.committed_total() + q.amount > s.cap_total;

    select x.* into o
    from public.posts x
    join public.profiles a on a.id = x.author_id
    where x.kind = 'offer' and x.taxi_auto_accept and x.status = 'open' and x.slots_left > 0
      and x.amount >= q.amount
      and a.purged_at is null
      -- 한 번 취소하거나 거절한 사이는 자동으로 다시 잇지 않는다.
      and not exists (
        select 1 from public.matches m
        where m.student_id = q.author_id and m.alumni_id = x.author_id
          and m.status in ('cancelled', 'rejected'))
    order by x.amount, x.created_at, x.id
    limit 1 for update of x;
    continue when not found;

    perform private.confirm_ride_match(s, o, q, o.author_id, q.author_id, o.anonymous);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 0001과 같고, 취소·만료로 자리가 돌아온 글이 택시 신청 글이면 다시 열리지 않게 닫는다(재학생이 다시 신청한다).
create or replace function private.release_match(m public.matches, p_status text, p_action text) returns void
language plpgsql set search_path = '' as $$
begin
  update public.matches set status = p_status where id = m.id;
  update public.posts set
    slots_left = least(slots, slots_left + 1),
    status = case when ride_id is not null then 'closed' else status end
  where id = m.post_id;
  delete from public.match_payouts where match_id = m.id;
  perform private.audit(m.id, p_action, coalesce(m.final_amount, m.amount));
end $$;

-- ───────────────────────────── 공개 상태 ─────────────────────────────

-- 오픈채팅 링크는 열려 있는 동안 가입을 마친 회원에게만 나간다. 그 밖에는 언제나 null이다.
create function public.taxi_state() returns table (
  server_now timestamptz, phase text, open_at timestamptz, close_at timestamptz, openchat_url text
)
language sql stable security definer set search_path = '' as $$
  select now(), x.phase, s.taxi_open_at, s.taxi_close_at,
    case when x.phase = 'open' and public.login_role() is not null and exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.purged_at is null)
    then s.openchat_url end
  from public.app_settings s
  cross join lateral (select private.taxi_phase(s) as phase) x
  where s.id = 1
$$;

-- ───────────────────────────── 방 (재학생 전용) ─────────────────────────────

create function private.require_student() returns public.profiles
language plpgsql set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  if me.role <> 'student' then raise exception 'ROLE_MISMATCH'; end if;
  return me;
end $$;

create function public.create_ride(
  p_region text, p_area text, p_depart_at timestamptz, p_est_fare int, p_memo text,
  p_agreed boolean, p_companion text default 'any'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  v_id uuid;
begin
  me := private.require_student();
  s := private.lock_settings();
  perform private.assert_taxi(s, false);
  if p_agreed is not true then raise exception 'RIDE_CONSENT_REQUIRED'; end if;
  if exists (select 1 from public.ride_members where student_id = me.id and left_at is null) then
    raise exception 'ALREADY_IN_RIDE';
  end if;
  if p_depart_at is null or p_depart_at < now() - interval '10 minutes'
     or p_depart_at > s.taxi_close_at then
    raise exception 'INVALID_DEPART_AT';
  end if;
  if nullif(btrim(p_area), '') is null then raise exception 'INVALID_INPUT'; end if;

  begin
    insert into public.rides (host_id, region, area, companion, depart_at, est_fare, memo)
    values (me.id, p_region, btrim(p_area), coalesce(p_companion, 'any'), p_depart_at, p_est_fare,
            nullif(btrim(p_memo), ''))
    returning id into v_id;
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
  insert into public.ride_members (ride_id, student_id, agreed_at) values (v_id, me.id, now());
  return v_id;
end $$;

create function public.join_ride(p_ride_id uuid, p_agreed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  r public.rides;
begin
  me := private.require_student();
  s := private.lock_settings();
  perform private.assert_taxi(s, false);
  if p_agreed is not true then raise exception 'RIDE_CONSENT_REQUIRED'; end if;

  -- 방 행을 잠근 뒤에 센다. 동시에 들어와도 정원을 넘지 않는다.
  select * into r from public.rides where id = p_ride_id for update;
  if not found or r.status = 'cancelled' then raise exception 'RIDE_GONE'; end if;
  if private.in_ride(r.id, me.id) then return; end if; -- 버튼을 두 번 누른 경우
  if exists (select 1 from public.ride_members where student_id = me.id and left_at is null) then
    raise exception 'ALREADY_IN_RIDE';
  end if;
  if r.status <> 'open' then raise exception 'RIDE_CLOSED'; end if;
  if private.ride_size(r.id) >= 4 then raise exception 'RIDE_FULL'; end if;

  begin
    insert into public.ride_members (ride_id, student_id, agreed_at) values (r.id, me.id, now());
  exception
    when unique_violation then raise exception 'ALREADY_IN_RIDE';
  end;
end $$;

-- 언제든 나갈 수 있다. 방장 승계와 빈 방 정리는 ride_members_left 트리거가 한다.
create function public.leave_ride(p_ride_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_student();
  perform private.lock_settings();
  perform 1 from public.rides where id = p_ride_id for update;
  update public.ride_members set left_at = now()
    where ride_id = p_ride_id and student_id = me.id and left_at is null;
  if not found then raise exception 'NOT_RIDE_MEMBER'; end if;
  perform private.close_ride_requests(p_ride_id, me.id);
end $$;

-- 방장만. null로 둔 값은 바꾸지 않는다. 이미 낸 지원 신청의 금액은 따라 바뀌지 않는다.
create function public.update_ride(
  p_ride_id uuid, p_est_fare int default null, p_depart_at timestamptz default null,
  p_open boolean default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  r public.rides;
begin
  me := private.require_student();
  s := private.lock_settings();
  select * into r from public.rides where id = p_ride_id for update;
  if not found or r.host_id is distinct from me.id or not private.in_ride(r.id, me.id) then
    raise exception 'FORBIDDEN';
  end if;
  if r.status = 'cancelled' then raise exception 'RIDE_GONE'; end if;
  -- 요금만 고칠 때 이미 지난 출발 시각이 함께 와도 막지 않는다.
  if p_depart_at is distinct from r.depart_at
     and (p_depart_at < now() - interval '10 minutes' or p_depart_at > s.taxi_close_at) then
    raise exception 'INVALID_DEPART_AT';
  end if;
  begin
    update public.rides set
      est_fare = coalesce(p_est_fare, est_fare),
      depart_at = coalesce(p_depart_at, depart_at),
      status = case when p_open is null then status when p_open then 'open' else 'closed' end
    where id = r.id;
  exception
    when check_violation then raise exception 'INVALID_INPUT';
  end;
end $$;

-- 열려 있지 않으면 빈 목록이다. 멤버 이름은 내보내지 않는다.
create function public.list_rides(
  p_query text default null, p_region text default null, p_limit int default 20,
  p_offset int default 0, p_companion text default null
) returns table (
  id uuid, region text, area text, companion text, depart_at timestamptz, est_fare int,
  memo text, member_count int, is_member boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  v_like text;
begin
  me := private.require_student();
  select * into s from public.app_settings x where x.id = 1;
  if private.taxi_phase(s) <> 'open' then return; end if;
  -- 검색어의 %, _, \ 는 글자 그대로 찾는다.
  v_like := '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select r.id, r.region, r.area, r.companion, r.depart_at, r.est_fare, r.memo, c.n,
           private.in_ride(r.id, me.id)
    from public.rides r
    cross join lateral (select private.ride_size(r.id) as n) c
    where r.status = 'open'
      and r.depart_at > now() - interval '1 hour'
      and (nullif(p_region, '') is null or r.region = p_region)
      and (nullif(p_companion, '') is null or r.companion = p_companion)
      and (nullif(btrim(p_query), '') is null
           or r.region ilike v_like escape '\'
           or r.area ilike v_like escape '\'
           or r.memo ilike v_like escape '\')
    order by (c.n < 4) desc, r.depart_at, r.id
    limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

-- 멤버에게는 멤버 목록과 내 지원 상태까지, 다른 재학생에게는 열려 있는 동안 목록과 같은 정보만 준다.
--   support_state: none 신청 전 / waiting 선배를 기다리는 중 / matched 이 방에서 매칭됨 / other 다른 매칭이 있음
--     blocked 게시판의 요청 글이나 보낸 신청이 남아 있어, 먼저 끝내야 신청할 수 있음
--     (request_ride_support가 거절하는 기준과 같다.)
--   support_amount: 신청 전이면 지금 신청할 때의 금액, 그 뒤에는 고정된 금액
--   support_post_id: 기다리는 택시 신청 글
--   support_blocks: blocked일 때 먼저 끝낼 것. [{kind: 'post' 내 요청 글 | 'application' 보낸 신청, post_id}]
create function public.get_ride(p_ride_id uuid) returns table (
  id uuid, region text, area text, companion text, depart_at timestamptz, est_fare int,
  memo text, member_count int, is_member boolean, status text,
  is_host boolean, members jsonb, support_state text, support_amount int,
  support_post_id uuid, support_match_id uuid, support_blocks jsonb
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  r public.rides;
  q public.posts;
  m public.matches;
  v_applied uuid;
  v_blocks jsonb := '[]';
  v_size int;
begin
  me := private.require_student();
  select * into s from public.app_settings x where x.id = 1;
  select * into r from public.rides x where x.id = p_ride_id;
  if not found then return; end if;
  v_size := private.ride_size(r.id);

  if not private.in_ride(r.id, me.id) then
    if r.status = 'cancelled' or private.taxi_phase(s) <> 'open' then return; end if;
    return query select r.id, r.region, r.area, r.companion, r.depart_at, r.est_fare, r.memo,
      v_size, false, r.status, false, null::jsonb, null::text, null::int, null::uuid, null::uuid, null::jsonb;
    return;
  end if;

  select * into m from public.matches x
    where x.student_id = me.id and x.status in ('confirmed', 'proof_submitted', 'paid', 'completed');
  -- 열린 요청 글과 직접 보낸 대기 신청은 각각 1건을 넘지 않는다(유니크 인덱스).
  select * into q from public.posts x
    where x.author_id = me.id and x.kind = 'request' and x.status = 'open';
  select x.post_id into v_applied from public.matches x
    where x.student_id = me.id and x.initiated_by = me.id and x.status = 'pending';
  if q.id is not null and q.ride_id is distinct from r.id then
    v_blocks := v_blocks || jsonb_build_object('kind', 'post', 'post_id', q.id);
  end if;
  if v_applied is not null then
    v_blocks := v_blocks || jsonb_build_object('kind', 'application', 'post_id', v_applied);
  end if;
  return query select r.id, r.region, r.area, r.companion, r.depart_at, r.est_fare, r.memo,
    v_size, true, r.status,
    r.host_id is not distinct from me.id,
    (select jsonb_agg(jsonb_build_object(
        'name', private.mask_name(p.name), 'year', private.entry_year(p.student_no),
        'is_host', p.id is not distinct from r.host_id, 'is_me', p.id = me.id) order by x.id)
      from public.ride_members x join public.profiles p on p.id = x.student_id
      where x.ride_id = r.id and x.left_at is null),
    case when m.id is not null and m.ride_id is not distinct from r.id then 'matched'
         when m.id is not null then 'other'
         when q.ride_id = r.id then 'waiting'
         when jsonb_array_length(v_blocks) > 0 then 'blocked'
         else 'none' end,
    case when m.id is not null then coalesce(m.final_amount, m.amount)
         when q.ride_id = r.id then q.amount
         else private.ride_share(r.est_fare, v_size, s.cap_per_person) end,
    case when q.ride_id = r.id then q.id end, m.id,
    case when m.id is null and q.ride_id is distinct from r.id then v_blocks else '[]'::jsonb end;
end $$;

-- 지금 들어가 있는 방. 없거나 졸업생이면 null.
create function public.my_ride() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  return (select x.ride_id from public.ride_members x where x.student_id = me.id and x.left_at is null);
end $$;

-- ───────────────────────────── 채팅 ─────────────────────────────

create function public.send_ride_message(p_ride_id uuid, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_id bigint;
begin
  me := private.require_student();
  -- 같은 방의 전송을 한 줄로 세운다. 번호 순서와 저장 순서가 같아야 p_after_id로 읽을 때 빠지는 메시지가 없다.
  perform 1 from public.rides where id = p_ride_id for update;
  if not found or not private.in_ride(p_ride_id, me.id) then raise exception 'NOT_RIDE_MEMBER'; end if;
  if exists (select 1 from public.ride_messages
             where sender_id = me.id and created_at > now() - interval '1 second') then
    raise exception 'CHAT_TOO_FAST';
  end if;
  if (select count(*) from public.ride_messages where ride_id = p_ride_id) >= 500 then
    raise exception 'CHAT_FULL';
  end if;
  begin
    insert into public.ride_messages (ride_id, sender_id, body)
    values (p_ride_id, me.id, btrim(p_body, E' \t\r\n'))
    returning id into v_id;
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_MESSAGE';
  end;
  return v_id;
end $$;

-- 처음에는 최근 100개, 그다음은 p_after_id 뒤의 것만. 내가 (다시) 들어온 뒤의 메시지만 보인다.
create function public.list_ride_messages(p_ride_id uuid, p_after_id bigint default 0) returns table (
  id bigint, sender_name text, is_mine boolean, body text, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  v_joined timestamptz;
begin
  me := private.require_student();
  select x.joined_at into v_joined from public.ride_members x
    where x.ride_id = p_ride_id and x.student_id = me.id and x.left_at is null;
  if not found then raise exception 'NOT_RIDE_MEMBER'; end if;
  return query
    select t.id, private.mask_name(p.name), t.sender_id is not distinct from me.id, t.body, t.created_at
    from (
      select x.* from public.ride_messages x
      where x.ride_id = p_ride_id and x.created_at >= v_joined and x.id > coalesce(p_after_id, 0)
      order by x.id desc
      limit case when coalesce(p_after_id, 0) > 0 then 500 else 100 end
    ) t
    left join public.profiles p on p.id = t.sender_id
    order by t.id;
end $$;

-- ───────────────────────────── 지원 ─────────────────────────────

-- 1인 몫을 신청 시점 금액으로 고정해 신청 글을 만들고, 자동 수락 제안이 있으면 그 자리에서 확정한다.
create function public.request_ride_support(p_ride_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  r public.rides;
begin
  me := private.require_student();
  s := private.lock_settings();
  perform public.expire_stale_matches();
  perform private.assert_taxi(s, true);
  perform private.assert_open(s);

  select * into r from public.rides where id = p_ride_id for update;
  if not found or not private.in_ride(r.id, me.id) then raise exception 'NOT_RIDE_MEMBER'; end if;
  if private.has_active_match(me.id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  if exists (select 1 from public.posts
             where author_id = me.id and kind = 'request' and status = 'open') then
    raise exception 'OPEN_REQUEST_EXISTS';
  end if;
  if private.has_live_request(me.id) then raise exception 'LIVE_REQUEST_EXISTS'; end if;

  insert into public.posts (author_id, kind, region, transport, amount, slots, slots_left, ride_id)
  values (me.id, 'request', r.region, '{택시}',
          private.ride_share(r.est_fare, private.ride_size(r.id), s.cap_per_person), 1, 1, r.id);
  perform private.run_taxi_auto_match();
  return jsonb_build_object('result',
    case when private.has_active_match(me.id) then 'matched' else 'waiting' end);
end $$;

-- 제안 글을 쓴 졸업생 본인만. 여는 시각 전에도 켤 수 있고, 그때는 아무것도 확정되지 않는다.
create function public.set_taxi_auto_accept(p_post_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  p public.posts;
begin
  me := private.require_member();
  perform private.lock_settings();
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.author_id <> me.id or p.kind <> 'offer' or me.role <> 'alumni' then
    raise exception 'FORBIDDEN';
  end if;
  if p_on is null then raise exception 'INVALID_INPUT'; end if;
  if p_on and p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  update public.posts set taxi_auto_accept = p_on where id = p.id;
  if p_on then perform private.run_taxi_auto_match(); end if;
end $$;

-- 졸업생에게는 기다리는 신청 전체, 재학생에게는 자기 것만. ride_id는 본인 신청에만 준다.
-- share는 신청할 때 고정된 1인 몫이고, 인원과 예상 요금은 지금 값이다.
create function public.list_ride_requests() returns table (
  id uuid, region text, area text, depart_at timestamptz, member_count int, est_fare int,
  share int, author_name text, author_year text, is_mine boolean, ride_id uuid, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
begin
  me := private.require_member();
  select * into s from public.app_settings x where x.id = 1;
  if private.taxi_phase(s) not in ('open', 'after') then return; end if;
  return query
    select p.id, r.region, r.area, r.depart_at, private.ride_size(r.id), r.est_fare, p.amount,
           private.mask_name(a.name), private.entry_year(a.student_no), p.author_id = me.id,
           case when p.author_id = me.id then r.id end, p.created_at
    from public.posts p
    join public.rides r on r.id = p.ride_id
    join public.profiles a on a.id = p.author_id
    where p.kind = 'request' and p.status = 'open' and p.slots_left > 0
      and a.purged_at is null
      and not private.has_active_match(p.author_id)
      and (me.role = 'alumni' or p.author_id = me.id)
    order by p.created_at, p.id;
end $$;

-- 졸업생이 누르는 즉시 확정된다. 재학생은 신청할 때 이 점에 동의했다.
create function public.support_ride_request(p_post_id uuid, p_anonymous boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  q public.posts;
begin
  me := private.require_member();
  if me.role <> 'alumni' then raise exception 'ROLE_MISMATCH'; end if;
  s := private.lock_settings();
  perform public.expire_stale_matches();
  perform private.assert_taxi(s, true);

  select * into q from public.posts where id = p_post_id for update;
  if not found or q.ride_id is null then raise exception 'NOT_FOUND'; end if;
  if q.slots_left <= 0 or private.has_active_match(q.author_id) then
    raise exception 'RIDE_REQUEST_TAKEN';
  end if;
  if q.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  perform private.assert_open(s);
  return private.confirm_ride_match(s, q, q, me.id, me.id, coalesce(p_anonymous, false));
end $$;

-- 글 상세로 들어온 택시 신청 글을 택시 탭으로 돌려보내기 위한 확인
create function public.is_ride_post(p_post_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member();
  return exists (select 1 from public.posts where id = p_post_id and ride_id is not null);
end $$;

-- ───────────────────────────── 기존 함수 ─────────────────────────────

-- 서명과 반환형은 그대로다. 택시 신청 글은 방향이 반대(서울캠퍼스 → 지역)라 게시판 목록에서 뺀다.
create or replace function public.list_posts(p_kind text, p_limit int default 20, p_offset int default 0)
returns setof public.post_card
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member();
  return query
    select c.* from private.post_cards c
    join public.posts p on p.id = c.id
    where c.kind = p_kind and c.available and p.ride_id is null
    order by c.created_at desc, c.id
    limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

create or replace function public.list_matched_posts(
  p_limit int default 20, p_offset int default 0, p_post_id uuid default null
) returns table (
  id uuid, kind text, region text, transport text[], amount int, slots int, slots_left int,
  message text, created_at timestamptz, author_name text, author_year text,
  author_school boolean, is_mine boolean, available boolean, matched_count int
)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member();
  perform public.expire_stale_matches();
  return query
    select
      c.id, c.kind, c.region, c.transport, c.amount, c.slots, c.slots_left,
      c.message, c.created_at, c.author_name, c.author_year,
      c.author_school, c.is_mine, c.available, m.n
    from private.post_cards c
    join public.posts p on p.id = c.id
    cross join lateral (
      select count(*)::int as n from public.matches x
      where x.post_id = c.id
        and x.status in ('confirmed', 'proof_submitted', 'paid', 'completed')
    ) m
    where not c.available
      and m.n > 0
      and not p.closed_by_admin
      and p.ride_id is null
      and not exists (
        select 1 from public.reports r
        where r.target_type = 'post' and r.target_id = c.id and r.status = 'open')
      and (p_post_id is null or c.id = p_post_id)
    order by c.created_at desc, c.id
    limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

-- 0005와 같고 끝에 방 정보 세 열만 더한다. 택시 매칭이 아니면 셋 다 null이다.
-- ride_members는 함께 탄 인원: 출발 전에 나간 사람은 빼고, 탄 뒤에 방을 나간 사람은 그대로 센다.
drop function public.my_matches();
create function public.my_matches() returns table (
  id uuid, post_id uuid, post_kind text, my_role text, initiated_by_me boolean,
  amount int, final_amount int, status text, reject_reason text, proof_due_at timestamptz,
  confirmed_at timestamptz, proof_submitted_at timestamptz, paid_at timestamptz,
  completed_at timestamptz, created_at timestamptz,
  counterpart_name text, counterpart_year text, counterpart_school boolean,
  anonymous boolean, ride_area text, ride_members int, ride_fare int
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
      r.est_fare
    from public.matches m
    cross join public.app_settings s
    left join public.posts p on p.id = m.post_id
    left join public.rides r on r.id = m.ride_id
    left join public.profiles c
      on c.id = case when m.student_id = me.id then m.alumni_id else m.student_id end
    where me.id in (m.student_id, m.alumni_id)
    order by m.created_at desc;
end $$;

-- 0001과 같고 방 신고만 더한다. 그 방에 있거나 있었던 사람만 신고할 수 있다.
create or replace function public.create_report(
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
  elsif p_target_type = 'ride' then
    if not exists (select 1 from public.ride_members
                   where ride_id = p_target_id and student_id = me.id) then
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

create function public.admin_set_taxi(
  p_enabled boolean, p_open_at timestamptz, p_close_at timestamptz, p_openchat_url text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  update public.app_settings set
    taxi_enabled = p_enabled, taxi_open_at = p_open_at, taxi_close_at = p_close_at,
    openchat_url = nullif(btrim(p_openchat_url), ''), updated_at = now()
  where id = 1;
exception
  when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
end $$;

create function public.admin_close_ride(p_ride_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  update public.rides set status = 'cancelled', closed_by_admin = true where id = p_ride_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  update public.ride_members set left_at = now() where ride_id = p_ride_id and left_at is null;
  perform private.close_ride_requests(p_ride_id);
end $$;

-- 0001과 같고, 방 신고에만 지역·동네·상태와 최근 메시지 30개를 더한다. 신고되지 않은 방의 채팅은 나가지 않는다.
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
               ) end as ride_messages
        from public.reports r
        left join public.posts p on r.target_type = 'post' and p.id = r.target_id
        left join public.rides d on r.target_type = 'ride' and d.id = r.target_id
        order by (r.status = 'open') desc, r.created_at desc limit 100) x),
    'audit', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select * from public.audit_log order by id desc limit 30) x));
end $$;

-- 0001과 같고, 채팅과 멤버 기록을 지우고 방의 동네 이름과 메모를 비운다.
create or replace function public.purge_personal_data(p_force boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not p_force and now() < timestamptz '2027-02-01 00:00:00+09' then
    raise exception 'RETENTION_NOT_OVER';
  end if;
  perform private.lock_settings();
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

-- ───────────────────────────── 함수 실행 권한 ─────────────────────────────

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.taxi_state()'::regprocedure,
    'public.create_ride(text, text, timestamptz, int, text, boolean, text)'::regprocedure,
    'public.join_ride(uuid, boolean)'::regprocedure,
    'public.leave_ride(uuid)'::regprocedure,
    'public.update_ride(uuid, int, timestamptz, boolean)'::regprocedure,
    'public.list_rides(text, text, int, int, text)'::regprocedure,
    'public.get_ride(uuid)'::regprocedure,
    'public.my_ride()'::regprocedure,
    'public.send_ride_message(uuid, text)'::regprocedure,
    'public.list_ride_messages(uuid, bigint)'::regprocedure,
    'public.request_ride_support(uuid)'::regprocedure,
    'public.set_taxi_auto_accept(uuid, boolean)'::regprocedure,
    'public.list_ride_requests()'::regprocedure,
    'public.support_ride_request(uuid, boolean)'::regprocedure,
    'public.is_ride_post(uuid)'::regprocedure,
    'public.my_matches()'::regprocedure]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.admin_set_taxi(boolean, timestamptz, timestamptz, text)'::regprocedure,
    'public.admin_close_ride(uuid)'::regprocedure]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant execute on function public.taxi_state() to anon;

notify pgrst, 'reload schema';

commit;
