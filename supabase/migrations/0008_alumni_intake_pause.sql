-- 졸업생 신규 가입과 새 지원 제안만 잠시 닫는 스위치. 기본값은 열림이라 배포 전에 실행해도 화면이 그대로 동작한다.
--   * 닫아도 재학생 가입·요청 글, 기존 졸업생의 요청 글 신청, 이미 올라온 제안, 확정된 매칭은 그대로 진행된다.
--   * 화면을 거치지 않고 API를 직접 불러도 막히도록 저장 시점에 검사한다. 0007 다음에 실행한다.

begin;

alter table public.app_settings add column alumni_intake_paused boolean not null default false;

create function private.check_alumni_intake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select s.alumni_intake_paused from public.app_settings s where s.id = 1) then
    if tg_table_name = 'profiles' then raise exception 'ALUMNI_JOIN_PAUSED'; end if;
    raise exception 'OFFER_PAUSED';
  end if;
  return new;
end $$;
revoke all on function private.check_alumni_intake() from public, anon, authenticated;

create trigger alumni_join_open before insert on public.profiles
  for each row when (new.role = 'alumni') execute function private.check_alumni_intake();
create trigger offer_open before insert on public.posts
  for each row when (new.kind = 'offer') execute function private.check_alumni_intake();

-- 화면 안내용. 열림/닫힘만 내보낸다.
create function public.alumni_intake_paused() returns boolean
language sql stable security definer set search_path = '' as $$
  select s.alumni_intake_paused from public.app_settings s where s.id = 1
$$;

create function public.admin_set_alumni_intake(p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_settings();
  update public.app_settings set alumni_intake_paused = p_paused, updated_at = now() where id = 1;
end $$;

revoke all on function public.alumni_intake_paused() from public, anon, authenticated;
grant execute on function public.alumni_intake_paused() to anon, authenticated, service_role;
revoke all on function public.admin_set_alumni_intake(boolean) from public, anon, authenticated;
grant execute on function public.admin_set_alumni_intake(boolean) to service_role;

notify pgrst, 'reload schema';

commit;
