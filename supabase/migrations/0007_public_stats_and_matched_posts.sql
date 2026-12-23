-- 현황 대시보드와 "매칭 완료" 탭.
--   * public_stats(): 누적 매칭 금액·건수와 지금 신청 가능한 인원·금액. 합계 숫자만 나가고 로그인 없이 볼 수 있다.
--   * list_matched_posts(): 지금은 신청할 수 없지만 매칭이 확정된 글. 회원만 볼 수 있다.
--   * posts.closed_by_admin: 관리자가 내린 글을 작성자가 마감한 글과 구분한다. 이미 닫힌 글은 false로 남는다.
-- 기존 함수의 인자와 반환값은 바뀌지 않아 배포 전에 실행해도 지금 화면이 그대로 동작한다. 0006 다음에 실행한다.

begin;

alter table public.posts add column closed_by_admin boolean not null default false;

-- 0001과 같고, 관리자가 내렸다는 표시만 더한다. create or replace라서 실행 권한(service_role 전용)은 유지된다.
create or replace function public.admin_close_post(p_post_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  perform private.do_close_post(p_post_id);
  update public.posts set closed_by_admin = true where id = p_post_id;
end $$;

create function public.public_stats() returns table (
  matched_amount int, matched_count int, open_slots int, open_amount int
)
language plpgsql security definer set search_path = '' as $$
declare
  -- 기한이 지난 매칭 정리도 public_status()가 함께 한다.
  v_open boolean := public.public_status() = 'open';
begin
  return query
    select
      t.amount,
      t.n,
      case when v_open then o.slots else 0 end,
      -- 남은 총 한도보다 많이 신청받을 수 있는 것처럼 보이지 않게 자른다.
      case when v_open then least(o.amount, greatest(s.cap_total - t.amount, 0))::int else 0 end
    from public.app_settings s
    cross join (
      select public.committed_total() as amount, count(*)::int as n
      from public.matches m
      where m.status in ('confirmed', 'proof_submitted', 'paid', 'completed')
    ) t
    cross join (
      select coalesce(sum(c.slots_left), 0)::int as slots,
             coalesce(sum(c.slots_left * c.amount), 0) as amount
      from private.post_cards c
      where c.kind = 'offer' and c.available
        -- 1인 한도를 낮춘 뒤 그보다 큰 금액의 글에는 신청할 수 없다(apply_to_post와 같은 기준).
        and c.amount <= (select x.cap_per_person from public.app_settings x where x.id = 1)
    ) o
    where s.id = 1;
end $$;

-- 매칭된 상대, 실제 송금액, 증빙, 진행 상태는 내보내지 않는다. 기존 글 카드에 매칭 인원 수만 더한다.
-- p_post_id를 주면 그 글이 이 목록에 들어가는지만 확인한다(글 상세 화면용).
create function public.list_matched_posts(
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
      and not exists (
        select 1 from public.reports r
        where r.target_type = 'post' and r.target_id = c.id and r.status = 'open')
      and (p_post_id is null or c.id = p_post_id)
    order by c.created_at desc, c.id
    limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

revoke all on function public.public_stats() from public, anon, authenticated;
grant execute on function public.public_stats() to anon, authenticated, service_role;
revoke all on function public.list_matched_posts(int, int, uuid) from public, anon, authenticated;
grant execute on function public.list_matched_posts(int, int, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
