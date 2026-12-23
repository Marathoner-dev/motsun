-- 1,000원 미만의 새 글과 새 매칭을 막는다(운영자 결정). 1원으로 매칭한 뒤 따로 더 보내면 전체 한도가 실제 송금액을 반영하지 못한다.
-- 귀가 택시는 요금을 인원수로 나눈 몫이라 1,000원보다 적을 수 있어 제외한다.
-- 이미 확정된 매칭은 그대로 증빙, 송금, 입금 확인, 취소를 진행할 수 있다. 0023 다음에 실행한다.
begin;
set local lock_timeout = '10s';

create function private.check_min_amount() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.ride_id is null and new.amount between 1 and 999 then
    raise exception 'AMOUNT_TOO_LOW';
  end if;
  return new;
end $$;

create trigger posts_min_amount before insert on public.posts
  for each row execute function private.check_min_amount();
create trigger matches_min_amount before insert on public.matches
  for each row execute function private.check_min_amount();
create trigger matches_min_amount_confirm before update of status on public.matches
  for each row when (old.status = 'pending' and new.status = 'confirmed')
  execute function private.check_min_amount();

commit;
