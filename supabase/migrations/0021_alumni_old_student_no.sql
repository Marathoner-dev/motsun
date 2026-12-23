-- 2000년대 초반까지의 학번은 6자리라 졸업생이 가입하지 못했다. 졸업생만 6~9자리를 받고 재학생은 9자리를 유지한다.
-- 표시용 입학연도(private.entry_year)는 6자리면 앞 두 자리를 쓰므로 바꾸지 않는다.
-- 새 코드를 배포하기 전에 실행한다. 예전 코드도 그대로 동작한다.
begin;
set local lock_timeout = '5s';

alter table public.profiles drop constraint profiles_student_no_check;
alter table public.profiles add constraint profiles_student_no_check check (
  student_no ~ '^[0-9]{9}$' or (role = 'alumni' and student_no ~ '^[0-9]{6,9}$'));

commit;
