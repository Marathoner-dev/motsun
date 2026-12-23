-- 재학생 1인 1요청: 진행 중인 요청은 한 번에 하나만 둔다.
--   * 열린 지원 요청 글(아직 매칭 전) 1개, 또는 졸업생 제안 글에 보낸 대기 중 신청 1건 중 하나만 가능하다.
--   * 다른 요청을 하려면 기존 요청 글을 마감하거나 보낸 신청을 취소해야 한다.
--   * 매칭이 확정되면 그 재학생의 남은 요청 글도 함께 마감한다(확정 후 새 신청이 쌓이지 않게).
-- 0001~0003 다음에 실행한다. 이미 있는 데이터는 바꾸지 않는다.

begin;

-- 재학생에게 진행 중인 요청(열린 요청 글 또는 직접 보낸 대기 신청)이 있는지
create function private.has_live_request(p_student uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
      select 1 from public.posts
      where author_id = p_student and kind = 'request' and status = 'open' and slots_left > 0)
    or exists (
      select 1 from public.matches
      where student_id = p_student and initiated_by = p_student and status = 'pending')
$$;

-- 함수 검사와 별개로, 재학생이 직접 보낸 대기 신청은 DB가 1건만 허용한다.
create unique index matches_one_pending_own_application
  on public.matches (student_id)
  where status = 'pending' and initiated_by = student_id;

create or replace function public.create_post(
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

create or replace function public.apply_to_post(p_post_id uuid, p_amount int default null) returns uuid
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
  -- 재학생이 직접 신청할 때는 진행 중인 다른 요청(요청 글·대기 신청)이 없어야 한다.
  if p.kind = 'offer' and private.has_live_request(me.id) then
    raise exception 'LIVE_REQUEST_EXISTS';
  end if;

  begin
    insert into public.matches (post_id, student_id, alumni_id, initiated_by, amount)
    values (p.id, v_student, case when p.kind = 'request' then me.id else p.author_id end,
            me.id, v_amount)
    returning id into v_id;
  exception
    when unique_violation then raise exception 'LIVE_REQUEST_EXISTS';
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
    where author_id = m.student_id and kind = 'request' and status = 'open' and id <> p.id;
  perform private.audit(m.id, 'confirmed', m.amount);
end $$;

commit;
