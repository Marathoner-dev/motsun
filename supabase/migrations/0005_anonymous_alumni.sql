-- 졸업생 완전 익명 옵션: 졸업생이 제안 글을 쓰거나 요청 글에 신청할 때 고른다.
--   * 고르면 성도 나가지 않고 '익명'으로만 보인다. 매칭이 확정된 뒤에도 재학생에게 이름을 내보내지 않는다.
--   * 입학연도 두 자리와 학교 계정 여부는 그대로 보인다. 재학생 이름 표시는 바뀌지 않는다.
--   * 새 인자는 기본값이 false라서 예전 화면에서 호출해도 그대로 동작한다(배포 전에 실행해도 된다).
-- 0004 다음에 실행한다. 이미 있는 글과 매칭은 모두 익명이 아닌 상태로 남는다.

begin;

alter table public.posts add column anonymous boolean not null default false;
alter table public.matches add column anonymous boolean not null default false;
-- 재학생 요청 글은 익명으로 둘 수 없다.
alter table public.posts add constraint posts_anonymous_offer_only
  check (not anonymous or kind = 'offer');

create or replace view private.post_cards as
  select
    p.id, p.kind, p.region, p.transport, p.amount, p.slots, p.slots_left, p.message, p.created_at,
    case when p.anonymous then '익명' else private.mask_name(a.name) end as author_name,
    private.entry_year(a.student_no) as author_year,
    a.school_account as author_school,
    p.author_id = auth.uid() as is_mine,
    p.status = 'open' and p.slots_left > 0
      and not (p.kind = 'request' and private.has_active_match(p.author_id)) as available
  from public.posts p
  join public.profiles a on a.id = p.author_id
  where a.purged_at is null;

-- 인자나 반환 열이 바뀌는 함수는 지우고 다시 만든다(같은 이름이 둘이면 API가 고르지 못한다).
drop function public.create_post(text, text, text[], int, int, text);
drop function public.apply_to_post(uuid, int);
drop function public.my_matches();

create function public.create_post(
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

create function public.apply_to_post(
  p_post_id uuid, p_amount int default null, p_anonymous boolean default false
) returns uuid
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
    insert into public.matches (post_id, student_id, alumni_id, initiated_by, amount, anonymous)
    values (p.id, v_student, case when p.kind = 'request' then me.id else p.author_id end,
            me.id, v_amount,
            -- 제안 글이면 글에서 고른 값을, 요청 글이면 신청하는 졸업생이 고른 값을 따른다.
            case when p.kind = 'request' then coalesce(p_anonymous, false) else p.anonymous end)
    returning id into v_id;
  exception
    when unique_violation then raise exception 'LIVE_REQUEST_EXISTS';
  end;
  return v_id;
end $$;

-- 내 매칭·신청 전체. 상대 이름은 매칭이 확정돼 있는 동안만 실명으로 보인다.
-- 졸업생이 완전 익명을 골랐으면 재학생에게는 확정 뒤에도 '익명'으로만 보인다.
create function public.my_matches() returns table (
  id uuid, post_id uuid, post_kind text, my_role text, initiated_by_me boolean,
  amount int, final_amount int, status text, reject_reason text, proof_due_at timestamptz,
  confirmed_at timestamptz, proof_submitted_at timestamptz, paid_at timestamptz,
  completed_at timestamptz, created_at timestamptz,
  counterpart_name text, counterpart_year text, counterpart_school boolean,
  anonymous boolean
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
      private.entry_year(c.student_no), c.school_account, m.anonymous
    from public.matches m
    cross join public.app_settings s
    left join public.posts p on p.id = m.post_id
    left join public.profiles c
      on c.id = case when m.student_id = me.id then m.alumni_id else m.student_id end
    where me.id in (m.student_id, m.alumni_id)
    order by m.created_at desc;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.create_post(text, text, text[], int, int, text, boolean)'::regprocedure,
    'public.apply_to_post(uuid, int, boolean)'::regprocedure,
    'public.my_matches()'::regprocedure]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
