-- 운영팀에게 보내는 편지: 가입한 회원이면 재학생과 졸업생 모두 메인 화면에서 쓴다.
--   * 한 사람이 5통까지. 보낸 뒤에는 고칠 수 없고, 본문은 쓴 회원과 운영자(service role)만 읽는다.
--   * 매칭 편지(letters)와 달리 받는 쪽이 운영자라서 서버가 본문을 읽을 수 있다.
-- 새 표와 함수뿐이라 새 코드를 배포하기 전에 실행한다. 0025 다음에 실행한다.

begin;
set local lock_timeout = '10s';

create table public.team_letters (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  -- 이름을 빼고 멋선 기록에 실어도 된다는 선택 동의. 거두면 시각도 비운다.
  share_ok boolean not null default false,
  share_ok_at timestamptz,
  created_at timestamptz not null default now(),
  check (share_ok = (share_ok_at is not null)),
  check (not private.letter_blocked(body))
);
create index team_letters_author on public.team_letters (author_id);

alter table public.team_letters enable row level security;
-- 정책을 두지 않는다. 회원은 아래 함수로만 쓰고 읽는다.
revoke all on public.team_letters from anon, authenticated, service_role;
grant select on public.team_letters to service_role;

-- 설정 행을 먼저 잠가 파기와 겹치거나 동시에 눌러 5통을 넘는 일이 없게 한다.
create function public.write_team_letter(p_body text, p_share boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_body text;
begin
  perform private.lock_settings();
  me := private.require_member();
  if (select count(*) from public.team_letters where author_id = me.id) >= 5 then
    raise exception 'TEAM_LETTER_FULL';
  end if;
  v_body := btrim(regexp_replace(p_body, E'\r\n?', E'\n', 'g'), E' \t\n\u00a0\u3000\ufeff');
  if v_body is null or char_length(v_body) not between 1 and 500 then raise exception 'LETTER_LENGTH'; end if;
  if private.letter_blocked(v_body) then raise exception 'LETTER_BLOCKED'; end if;
  insert into public.team_letters (author_id, body, share_ok, share_ok_at)
  values (me.id, v_body, coalesce(p_share, false), case when p_share then now() end);
end $$;

create function public.my_team_letters() returns table (
  id uuid, body text, share_ok boolean, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  return query select l.id, l.body, l.share_ok, l.created_at
    from public.team_letters l where l.author_id = me.id order by l.created_at desc, l.id;
end $$;

create function public.set_team_letter_share(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles;
begin
  me := private.require_member();
  if p_on is null then raise exception 'INVALID_INPUT'; end if;
  update public.team_letters
    set share_ok = p_on, share_ok_at = case when p_on then coalesce(share_ok_at, now()) end
    where id = p_id and author_id = me.id;
  if not found then raise exception 'FORBIDDEN'; end if;
end $$;

-- 0025와 같고 운영팀에게 온 편지도 모두 지운다.
create or replace function public.purge_personal_data(p_force boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not p_force and now() < timestamptz '2027-02-01 00:00:00+09' then
    raise exception 'RETENTION_NOT_OVER';
  end if;
  perform private.lock_settings();
  delete from public.letters;
  delete from public.team_letters;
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

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.write_team_letter(text, boolean)'::regprocedure,
    'public.my_team_letters()'::regprocedure,
    'public.set_team_letter_share(uuid, boolean)'::regprocedure]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
