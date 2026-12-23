-- 지원 횟수를 "1인 1회"에서 "기존 지원 1회 + 귀가 택시 1회"로 바꾼다.
--   * matches.ride_id가 있으면 귀가 택시, 없으면 기존 지원이다. 각각 1인 최대 5만 원, 총 한도는 함께 쓴다.
--   * 한쪽의 확정·신청·요청 글이 다른 쪽을 막거나 취소하지 않는다.
--   * 확정 때 함께 정리된 대기 신청 때문에 그 졸업생이 택시 자동 매칭에서 빠지지 않게 한다.
-- 함수의 인자와 반환형은 그대로라 새 코드를 배포하기 전에 실행한다. 이미 있는 데이터는 바꾸지 않는다.

begin;
set local lock_timeout = '10s';

drop index public.matches_one_active_per_student;
create unique index matches_one_active_per_student on public.matches (student_id)
  where ride_id is null and status in ('confirmed', 'proof_submitted', 'paid', 'completed');
create unique index matches_one_active_ride_per_student on public.matches (student_id)
  where ride_id is not null and status in ('confirmed', 'proof_submitted', 'paid', 'completed');

-- 같은 제안 글에서 기존 지원과 택시비를 각각 한 번 받을 수 있다.
drop index public.matches_one_live_application;
create unique index matches_one_live_application on public.matches (post_id, initiated_by, (ride_id is null))
  where status in ('pending', 'confirmed', 'proof_submitted', 'paid', 'completed');

drop index public.posts_one_open_request;
create unique index posts_one_open_request on public.posts (author_id)
  where kind = 'request' and status = 'open' and ride_id is null;
create unique index posts_one_open_ride_request on public.posts (author_id)
  where kind = 'request' and status = 'open' and ride_id is not null;

-- 기존 지원으로 확정된 매칭이 있는지. 택시는 아래 함수로 따로 본다.
create or replace function private.has_active_match(p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.matches
    where student_id = p_student and ride_id is null
      and status in ('confirmed', 'proof_submitted', 'paid', 'completed'))
$$;

create function private.has_active_ride_match(p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.matches
    where student_id = p_student and ride_id is not null
      and status in ('confirmed', 'proof_submitted', 'paid', 'completed'))
$$;

create or replace function private.has_live_request(p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
      select 1 from public.posts
      where author_id = p_student and kind = 'request' and ride_id is null
        and status = 'open' and slots_left > 0)
    or exists (
      select 1 from public.matches
      where student_id = p_student and initiated_by = p_student and ride_id is null
        and status = 'pending')
$$;

create or replace function public.create_post(
  p_kind text, p_region text, p_transport text[], p_amount int, p_slots int, p_message text,
  p_anonymous boolean default false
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
               where author_id = me.id and kind = 'request' and status = 'open' and ride_id is null) then
      raise exception 'OPEN_REQUEST_EXISTS';
    end if;
    if private.has_live_request(me.id) then raise exception 'LIVE_REQUEST_EXISTS'; end if;
    if p_region is null or not p_region = any (array[
         '서울','경기','인천','강원','대전','세종','충북','충남','대구','경북','부산','울산',
         '경남','광주','전북','전남','제주'])
       or coalesce(cardinality(p_transport), 0) = 0
       or not p_transport <@ array['지하철','시내버스','시외·고속버스','기차','택시','기타'] then
      raise exception 'INVALID_INPUT';
    end if;
  end if;

  begin
    insert into public.posts (author_id, kind, region, transport, amount, slots, slots_left, message, anonymous)
    values (
      me.id, p_kind,
      case when p_kind = 'request' then p_region end,
      case when p_kind = 'request' then p_transport else '{}' end,
      p_amount,
      case when p_kind = 'offer' then p_slots else 1 end,
      case when p_kind = 'offer' then p_slots else 1 end,
      nullif(btrim(p_message), ''),
      p_kind = 'offer' and coalesce(p_anonymous, false))
    returning id into v_id;
  exception
    when check_violation or not_null_violation then raise exception 'INVALID_INPUT';
  end;
  return v_id;
end $$;

create or replace function public.confirm_match(p_match_id uuid) returns void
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
  -- 이 재학생의 다른 열린 요청 글은 더 받을 수 없으므로 마감한다.
  update public.posts set status = 'closed'
    where author_id = m.student_id and kind = 'request' and status = 'open' and id <> p.id
      and ride_id is null;
  perform private.audit(m.id, 'confirmed', m.amount);
end $$;

create or replace function public.receive_support(p_amount int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  s public.app_settings;
  p public.posts;
  v_want int;
  v_amount int;
  v_id uuid;
begin
  me := private.require_member();
  if me.role <> 'student' then raise exception 'ROLE_MISMATCH'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'INVALID_AMOUNT'; end if;

  -- confirm_match와 같은 순서로 잠가 동시 요청을 한 줄로 세운다.
  s := private.lock_settings();
  perform public.expire_stale_matches();
  perform private.assert_open(s);
  if private.has_active_match(me.id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  v_want := least(p_amount, s.cap_per_person);

  select o.* into p
  from public.posts o
  join public.profiles a on a.id = o.author_id
  where o.kind = 'offer' and o.auto_accept and o.status = 'open' and o.slots_left > 0
    and a.purged_at is null
    and not exists (
      select 1 from public.reports r
      where r.target_type = 'post' and r.target_id = o.id and r.status = 'open')
    -- 나를 거절했거나 확정 뒤 취소된 졸업생과 다시 묶지 않는다.
    and not exists (
      select 1 from public.matches x
      where x.student_id = me.id and x.alumni_id = o.author_id
        and (x.status = 'rejected' or x.confirmed_at is not null))
  order by
    o.amount >= v_want desc,
    (select count(*) from public.matches x
     where x.post_id = o.id and x.status = 'pending'
       and x.student_id is distinct from me.id) >= o.slots_left,
    case when o.amount >= v_want then o.amount else -o.amount end,
    o.created_at, o.id
  limit 1
  for update of o;
  if not found then raise exception 'NO_OFFER'; end if;

  v_amount := least(v_want, p.amount);
  if public.committed_total() + v_amount > s.cap_total then
    raise exception 'CAP_TOTAL_REACHED';
  end if;

  -- 남은 대기 신청과 요청 글을 먼저 정리한다. 같은 글에 보낸 대기 신청이 있어도 겹치지 않는다.
  update public.matches set status = 'cancelled' where student_id = me.id and status = 'pending';
  update public.posts set status = 'closed'
    where author_id = me.id and kind = 'request' and status = 'open' and ride_id is null;
  insert into public.matches
    (post_id, student_id, alumni_id, initiated_by, amount, anonymous, status, confirmed_at)
  values (p.id, me.id, p.author_id, me.id, v_amount, p.anonymous, 'confirmed', now())
  returning id into v_id;
  update public.posts set slots_left = slots_left - 1 where id = p.id;
  perform private.audit(v_id, 'confirmed', v_amount);
  return v_id;
end $$;

create or replace function private.confirm_ride_match(
  s public.app_settings, p public.posts, q public.posts,
  p_alumni uuid, p_initiated_by uuid, p_anonymous boolean
) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if s.paused then raise exception 'PAUSED'; end if;
  if now() > s.match_deadline then raise exception 'MATCH_DEADLINE_PASSED'; end if;
  if q.amount > s.cap_per_person then raise exception 'CAP_PER_PERSON'; end if;
  if private.has_active_ride_match(q.author_id) then raise exception 'STUDENT_ALREADY_MATCHED'; end if;
  if p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  if p.slots_left <= 0 then raise exception 'NO_SLOTS'; end if;
  if public.committed_total() + q.amount > s.cap_total then
    raise exception 'CAP_TOTAL_REACHED';
  end if;

  insert into public.matches (
    post_id, student_id, alumni_id, initiated_by, amount, anonymous, ride_id, status, confirmed_at)
  values (
    p.id, q.author_id, p_alumni, p_initiated_by, q.amount, p_anonymous, q.ride_id, 'confirmed', now())
  returning id into v_id;
  update public.posts set slots_left = slots_left - 1 where id = p.id;
  update public.posts set status = 'closed'
    where author_id = q.author_id and kind = 'request' and status = 'open' and id <> p.id
      and ride_id is not null;
  perform private.audit(v_id, 'confirmed', q.amount);
  return v_id;
end $$;

create or replace function private.run_taxi_auto_match() returns int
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
      or private.has_active_ride_match(q.author_id)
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
          and (m.status = 'rejected' or (m.status = 'cancelled' and m.confirmed_at is not null)))
    order by x.amount, x.created_at, x.id
    limit 1 for update of x;
    continue when not found;

    perform private.confirm_ride_match(s, o, q, o.author_id, q.author_id, o.anonymous);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.get_ride(p_ride_id uuid) returns table (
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
    where x.student_id = me.id and x.ride_id is not null
      and x.status in ('confirmed', 'proof_submitted', 'paid', 'completed');
  -- 열린 택시 신청은 1건을 넘지 않는다(유니크 인덱스). 게시판 요청 글과 대기 신청은 택시와 따로 센다.
  select * into q from public.posts x
    where x.author_id = me.id and x.kind = 'request' and x.status = 'open' and x.ride_id is not null;
  if q.id is not null and q.ride_id is distinct from r.id then
    v_blocks := v_blocks || jsonb_build_object('kind', 'post', 'post_id', q.id);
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

create or replace function public.request_ride_support(p_ride_id uuid) returns jsonb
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
  if private.has_active_ride_match(me.id) then raise exception 'RIDE_ALREADY_MATCHED'; end if;
  if exists (select 1 from public.posts
             where author_id = me.id and kind = 'request' and status = 'open' and ride_id is not null) then
    raise exception 'OPEN_REQUEST_EXISTS';
  end if;

  insert into public.posts (author_id, kind, region, transport, amount, slots, slots_left, ride_id)
  values (me.id, 'request', r.region, '{택시}',
          private.ride_share(r.est_fare, private.ride_size(r.id), s.cap_per_person), 1, 1, r.id);
  perform private.run_taxi_auto_match();
  return jsonb_build_object('result',
    case when private.has_active_ride_match(me.id) then 'matched' else 'waiting' end);
end $$;

create or replace function public.list_ride_requests() returns table (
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
      and not private.has_active_ride_match(p.author_id)
      and (me.role = 'alumni' or p.author_id = me.id)
    order by p.created_at, p.id;
end $$;

create or replace function public.support_ride_request(p_post_id uuid, p_anonymous boolean default false) returns uuid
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
  if q.slots_left <= 0 or private.has_active_ride_match(q.author_id) then
    raise exception 'RIDE_REQUEST_TAKEN';
  end if;
  if q.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  perform private.assert_open(s);
  return private.confirm_ride_match(s, q, q, me.id, me.id, coalesce(p_anonymous, false));
end $$;

commit;
