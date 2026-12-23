# 운영 안내

## 배포

1. `npm run doctor`에서 필수 항목이 모두 끝났는지 확인합니다. 마이그레이션은 항상 새 코드를 배포하기 전에 적용합니다.
2. 저장소를 Vercel에 연결하고 아래 환경변수를 **Production**에 넣습니다. 값은 `.env.local`과 같습니다.

   | 이름 | 공개 여부 |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 브라우저에 공개됨 |
   | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_OPERATOR_CONTACT` | 브라우저에 공개됨 |
   | `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRON_SECRET` | **서버 전용** |
   | `ADMIN_EMAILS`, `MAIL_FROM` | 서버 전용 |

   `SUPABASE_ACCESS_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`은 넣지 않습니다.
3. 배포 주소를 `NEXT_PUBLIC_SITE_URL`에 넣고 `npm run setup -- --confirm`을 다시 실행한 뒤 다시 배포합니다. `NEXT_PUBLIC_` 값은 빌드할 때 들어갑니다.
4. Supabase access token을 폐기합니다.

이용자가 몰릴 행사라면 미리 Supabase를 유료 요금제로 올리고 컴퓨트를 키우세요. 가장 작은 사양(Nano)에서는 동시 접속이 늘었을 때 응답이 멈춘 적이 있습니다. Resend 무료 요금제는 하루 100통까지라 인증번호가 부족할 수 있습니다.

## 다른 학교나 행사에 맞추기

아래 값은 코드에 들어 있습니다. 바꾼 뒤 `npm run check`를 실행하세요.

| 바꿀 것 | 위치 |
| --- | --- |
| 학교 이메일 도메인 | `src/components/student-login.tsx`, `src/lib/errors.ts`, 새 마이그레이션(가입 함수 `complete_onboarding`) |
| 행사 일시와 장소 | `src/app/page.tsx`, `src/app/terms/page.tsx` |
| 서비스 고지와 중립성 문구 | `src/lib/constants.ts` |
| 약관, 개인정보처리방침, FAQ, 동의 문구 | `src/app/{terms,privacy,faq,onboarding}` |
| 총 한도와 1인 한도의 상한 | `src/lib/constants.ts`, 새 마이그레이션(`app_settings`의 CHECK) |
| 개인정보 보관 기한 | 위 문구들과 새 마이그레이션(`purge_personal_data`) |

매칭 마감, 증빙 기한, 귀가 택시 시각은 배포한 뒤 `/admin`에서 바꿉니다. **기본값이 2026년 12월이라 새로 설치하면 마감된 상태로 시작합니다.**

약관, 동의 문구, 모금 관련 규정은 운영하는 사람이 직접 확인해야 합니다. 이 저장소의 문구가 적법함을 보장하지 않습니다.

## 공개 전 확인

- [ ] 운영자 이름과 연락처가 푸터, 약관, 방침에 맞게 나오는지
- [ ] 학교 이메일 로그인(첫 로그인, 로그아웃 후 재로그인)과 Google 로그인. 학교 메일함의 스팸함도 확인
- [ ] 두 계정으로 글쓰기부터 입금 확인까지 한 번 진행
- [ ] `/admin`이 관리자에게만 열리고 다른 계정에는 404로 보이는지
- [ ] Resend가 아닌 메일 서비스를 쓰면 개인정보처리방침 4번의 회사 이름 수정
- [ ] 시험용 데이터 정리

시험용 데이터는 공개 전에만 SQL Editor에서 지웁니다. **모든 회원, 매칭, 장부가 지워집니다.** 증빙 이미지는 Storage 화면에서 따로 지웁니다.

```sql
begin;
alter table public.audit_log disable trigger audit_log_append_only;
truncate public.audit_log, public.reports, public.email_log, public.letters, public.team_letters, public.match_payouts,
  public.matches, public.posts, public.ride_messages, public.ride_members, public.rides, public.profiles;
alter table public.audit_log enable trigger audit_log_append_only;
delete from auth.users;
commit;
```

## 운영 중

- 문제가 생기면 `/admin`에서 먼저 **일시중지**합니다. 확정된 매칭의 이후 단계는 계속됩니다.
- 송금을 마친 매칭은 강제로 취소할 수 없습니다.
- 안내 메일은 `/admin/matches`에서 버튼을 눌렀을 때만 나갑니다.
- 만료 처리는 화면을 조회할 때와 매일 00:05쯤(Vercel Cron) 실행됩니다.
- Resend는 반송이 많으면 발송을 멈출 수 있습니다. 없는 주소로 시험하지 마세요.

## 종료

보관 기한이 지나면 개인정보를 파기합니다. 되돌릴 수 없습니다.

```bash
npm run purge                 # 지울 대상만 확인
npm run purge -- --confirm    # 파기
```

익명 장부 `audit_log`는 남습니다. 필요하면 CSV로 내보내 보관하세요.
