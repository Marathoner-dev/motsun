-- 전체 한도를 900만 원에서 990만 원으로 올린다.
-- 기부금품법의 1천만 원 기준을 넘지 않도록 상한은 계속 CHECK 제약으로 잠근다. 0022 다음에 실행한다.
begin;
set local lock_timeout = '10s';

alter table public.app_settings
  drop constraint app_settings_cap_total_check,
  add constraint app_settings_cap_total_check check (cap_total between 0 and 9900000),
  drop constraint app_settings_cap_warn_check,
  add constraint app_settings_cap_warn_check check (cap_warn between 0 and 9900000),
  alter column cap_total set default 9900000;

update public.app_settings set cap_total = 9900000, updated_at = now() where id = 1 and cap_total <> 9900000;
select private.audit(null, 'cap_changed', 9900000);

commit;
