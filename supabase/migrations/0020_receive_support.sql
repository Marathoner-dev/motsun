-- 지원 받기: 재학생이 실비만 입력하면 자동 수락을 켠 졸업생 제안 글과 바로 확정한다.
--   * 자동 수락은 글마다 졸업생이 직접 켠다. 기본값은 꺼짐이고, 이미 있는 글도 모두 꺼진 상태로 남는다.
--   * 실비를 모두 채우는 제안 중 금액이 가장 가까운 글을 고른다. 없으면 금액이 가장 큰 글로 확정한다.
--   * 조건이 같으면 대기 신청으로 이미 찰 글을 뒤로 미루고, 먼저 올라온 글부터 쓴다.
--   * 확정 금액은 실비와 제안 금액 중 적은 쪽이라 총 한도를 필요한 만큼만 쓴다.
-- 열 하나와 새 함수 둘만 추가하고 기존 함수는 바꾸지 않는다. 0007 이후 아무 때나, 새 코드를 배포하기 전에 실행한다.

begin;

alter table public.posts add column auto_accept boolean not null default false;
-- posts_auto_accept_offer_only는 운영에서 택시 자동 수락이 이미 쓰는 이름이다.
alter table public.posts add constraint posts_receive_auto_accept_offer_only
  check (not auto_accept or kind = 'offer');

create function public.set_auto_accept(p_post_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  p public.posts;
begin
  me := private.require_member();
  if p_on is null then raise exception 'INVALID_INPUT'; end if;
  -- receive_support와 한 줄로 세워, 끈 뒤에는 새로 자동 매칭되지 않게 한다.
  perform private.lock_settings();
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.author_id <> me.id or p.kind <> 'offer' then raise exception 'FORBIDDEN'; end if;
  if p_on and p.status <> 'open' then raise exception 'POST_CLOSED'; end if;
  update public.posts set auto_accept = p_on where id = p.id;
end $$;

create function public.receive_support(p_amount int) returns uuid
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
    where author_id = me.id and kind = 'request' and status = 'open';
  insert into public.matches
    (post_id, student_id, alumni_id, initiated_by, amount, anonymous, status, confirmed_at)
  values (p.id, me.id, p.author_id, me.id, v_amount, p.anonymous, 'confirmed', now())
  returning id into v_id;
  update public.posts set slots_left = slots_left - 1 where id = p.id;
  perform private.audit(v_id, 'confirmed', v_amount);
  return v_id;
end $$;

revoke all on function public.receive_support(int) from public, anon, authenticated;
grant execute on function public.receive_support(int) to authenticated, service_role;
revoke all on function public.set_auto_accept(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_auto_accept(uuid, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
