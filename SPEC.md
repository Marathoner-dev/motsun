# 멋선 (MOTSUN) 제품 명세서 v1

> "멋진 선배가 되자"
> 2026-12-23(수) 14:00 건국대 서울캠퍼스 노천극장 학생총회에 참석하는 재학생의 **교통비 실비**를, 졸업생이 **1:1 직접 송금**으로 지원하도록 연결하는 웹 서비스.

## 0. 절대 원칙 (반드시 지킬 것)

1. **운영자는 돈을 받거나 보관하거나 중개하지 않는다.** 결제/PG/에스크로/가상계좌 기능 없음. 송금은 졸업생 -> 재학생 계좌로 직접.
2. **총 매칭 한도 9,900,000원 (하드캡)**, **1인 최대 50,000원**, **선착순**. 누적액은 "송금 완료"가 아니라 **매칭 확정 시점**에 차감(예약)한다. 동시성은 DB 트랜잭션 + 행 잠금으로 보장. (기부금품법상 1천만 원 이상 무등록 모집 방지)
3. 한도 도달 시: 신규 글 작성/신청/매칭 확정만 자동 차단. **이미 확정된 매칭의 증빙 제출, 송금, 입금 확인은 계속 가능.**
4. 용어: "기부", "모금", "후원금", "기부금" 사용 금지. "교통비 실비 지원", "지원 연결", "지원 받기 / 지원 하기"를 쓴다.
5. 공개 화면에 누적 금액 게이지, 목표액, 목표 대비 진행률(퍼센트)을 **보여주지 않는다.** 누적 매칭 금액과 건수, 지금 신청 가능한 인원과 금액은 합계 숫자로만 공개한다(2026-12-23 운영자 결정으로 변경, 그전에는 비공개). "매칭 확정 기준이며 실제 송금액은 달라질 수 있어요"를 함께 적는다. 한도 사용률, 상태별 건수, 장부는 관리자 화면에서만.
6. **총학생회·학교와 무관한 개인 서비스**임을 모든 페이지 푸터, 랜딩, 가입 화면, 약관에 명시:
   "멋선은 건국대학교 및 건국대학교 총학생회와 무관하게 개인이 운영하는 비공식 서비스입니다. 운영자는 금전을 수령·보관·중개하지 않으며, 지원은 졸업생과 재학생 사이의 직접 송금으로만 이루어집니다."
7. 중립성: "총회 안건에 대한 찬반·투표 여부와 무관하게, 참석에 실제로 든 교통비만 지원합니다." 지원은 투표 내용과 연결되지 않는다. 투표 내용을 묻는 필드 금지.
8. 지원 범위: 위 학생총회 참석을 위한 이동 교통비(버스/기차/택시/지하철 등) 실비만. 총회 참석 후 귀가 교통비를 포함한다. 같은 날 17시 신촌 집회 등 외부 집회는 대상 아님.
9. 정당·정치인·정치단체 명의 참여 금지 (약관에 명시).
10. 학교 공식 로고/엠블럼/워드마크/마스코트(쿠) 사용 금지. **컬러만** 건국대 디자인 시스템을 따른다.
11. 주민등록번호 절대 수집 금지. 통장사본 업로드 받지 않음(주민번호 노출 위험 안내 문구 포함).

## 1. 기술 스택

- Next.js (App Router, TypeScript, 최신 안정판), Tailwind CSS, `@supabase/ssr`, `@supabase/supabase-js`, `zod`.
- Supabase: Auth(이메일 인증번호, Google OAuth), Postgres + RLS, Storage(private bucket).
- 배포: Vercel.
- 폰트: Pretendard (CDN).
- 환경변수: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`(서버 전용), `ADMIN_EMAILS`(쉼표 구분), `NEXT_PUBLIC_SITE_URL`. `.env.example` 제공.

## 2. 인증 / 회원

- **로그인 방식이 역할을 정한다.** 역할 선택 화면은 없고 DB 함수가 세션의 로그인 방식(JWT `amr`)으로 판정한다.
- 재학생: @konkuk.ac.kr 이메일로 받은 인증번호 6자리(Supabase email OTP) -> "학교 계정 확인" 자동. `+` 별칭 주소는 불가.
- 졸업생: Google OAuth, 아무 Google 계정 가능. (`/auth/callback` 라우트에서 code 교환) @konkuk.ac.kr이면 "학교 계정 확인" 배지, 아니면 "자기 신고" 배지.
- **관리자 승인 절차는 이번 버전에서 보류.** 대신 `profiles.verify_status` 컬럼과 설정 플래그 `require_manual_verification`(기본 false)만 만들어 두고 UI는 숨김.
- 온보딩(최초 로그인 후 필수): 두 역할 모두 이름, 학번(숫자 9자리 검증, 예 202612094), 학과 필수. 졸업생은 졸업연도(선택).
- 동의(온보딩에서, 버전·시각 저장):
  - [필수] 개인정보 수집·이용 동의 (항목, 목적, 보유기간 2027-01-31까지 후 파기, 거부권)
  - [필수, 별도] 민감정보 처리 동의: "학생총회 참석 사실은 정치적 견해를 추정할 수 있는 정보로 볼 수 있어 별도로 동의를 받습니다." (재학생 필수, 졸업생도 지원 내역이 남으므로 필수)
  - [필수, 별도] 매칭 상대방에게 제공 동의: 이름, 학번 앞 2자리(입학연도), 계좌정보(재학생 -> 매칭된 졸업생에게만, 증빙 제출 이후)
  - [필수] 이용약관, 비공식 개인 서비스 고지 확인
- 공개 표시: 이름은 성+OO (예: 김OO), 학번은 "26학번" 형태만. 전체 학번은 본인과 관리자만.
  - 졸업생은 제안 글을 쓰거나 요청 글에 신청할 때 "완전 익명"을 고를 수 있다. 성 없이 "익명"으로만 보이고, 매칭 확정 뒤에도 재학생에게 이름을 내보내지 않는다(`posts.anonymous`, `matches.anonymous`).

## 3. 핵심 흐름

누구나 먼저 글을 올릴 수 있다.

- 재학생 **지원 요청 글** (`request`): 출발 지역(시/도 단위 선택: 서울, 경기, 인천, 강원, 대전, 세종, 충북, 충남, 대구, 경북, 부산, 울산, 경남, 광주, 전북, 전남, 제주), 이동 수단(복수 선택), 예상 실비(1~50,000원), 한마디(200자). 재학생은 동시에 열린 요청 글 1개만.
- 졸업생 **지원 제안 글** (`offer`): 1인당 지원 금액(1~50,000원), 지원 가능 인원(1~20), 한마디(200자).
- 신청:
  - 졸업생이 재학생 요청 글에 "지원할게요" 신청 (금액 <= 요청 금액, <= 50,000).
  - 재학생이 졸업생 제안 글에 "지원 받을게요" 신청 (금액 = 제안 금액).
- 수락: 글 작성자가 신청을 수락하면 `confirm_match()` DB 함수로 **매칭 확정**. 함수에서 한 트랜잭션으로 검사:
  1. 서비스 일시중지(`paused`) 아님
  2. 확정 누적액(confirmed, proof_submitted, paid, completed 합) + 이번 금액 <= `cap_total`(9,000,000)
  3. 금액 <= `cap_per_person`(50,000)
  4. 해당 재학생에게 이미 활성 매칭(confirmed/proof_submitted/paid/completed)이 없음 (1인 1회)
  5. offer의 남은 인원 > 0
  6. 마감 시각 이전 (`match_deadline`, 기본 2026-12-23 23:59 KST)
  - 설정 행을 `SELECT ... FOR UPDATE`로 잠가 동시 확정 경쟁을 직렬화. 먼저 커밋한 쪽이 이김(선착순).
  - 확정되면 같은 재학생의 다른 대기 신청은 자동 취소.
- 지원 받기: 재학생이 `/posts/receive`에서 실비만 입력하면 `receive_support()`가 **자동 수락(`posts.auto_accept`, 기본 꺼짐)을 켠** 열린 제안 글과 수락 없이 바로 확정한다. 자동 수락은 졸업생이 글을 쓸 때나 글 상세에서 `set_auto_accept()`로 켜고 끈다. 실비를 모두 채우는 제안 중 금액이 가장 가까운 글, 없으면 금액이 가장 큰 글. 확정 금액 = min(실비, 제안 금액, 1인 한도). 위 확정 검사와 잠금을 똑같이 적용하고, 재학생의 대기 신청과 요청 글은 정리한다. 신고가 처리되지 않은 글과, 나를 거절했거나 확정 뒤 취소된 졸업생의 글은 뺀다.
- 매칭 상태: `pending`(신청) -> `confirmed`(확정, 한도 차감) -> `proof_submitted`(재학생 증빙 제출) -> `paid`(졸업생 송금 완료 표시) -> `completed`(재학생 입금 확인). 그 외 `rejected`, `cancelled`, `expired`.
  - 졸업생이 증빙을 반려하면 사유와 함께 `confirmed`로 되돌림(재제출 가능).
  - `confirmed` 상태로 `proof_deadline`(기본 2026-12-25 23:59 KST)까지 증빙이 없으면 `expired` -> 한도 반환. cron 없이 `expire_stale_matches()` 함수를 확정/조회 시 호출하는 lazy 방식 + `/api/cron/expire` 라우트(Vercel Cron용, `CRON_SECRET` 헤더 검사)도 제공.
  - 확정 후 증빙 제출 전에는 양측 모두 취소 가능(한도 반환).
- 증빙 제출(재학생, 총회 참석 후):
  - 실제 사용 금액(<= 확정 금액), 거래내역 캡처 이미지, 영수증/승차권 이미지, 참석 인증 사진(입장 비표·현장 사진 권장, **얼굴 불필요** 안내), 은행명(선택 목록), 계좌번호, 예금주.
  - 이미지: jpg/png/webp, 5MB 이하, 최대 각 3장. private bucket `proofs`, 경로 `{match_id}/{uuid}.{ext}`.
  - 최종 지원액 = min(확정 금액, 실제 사용 금액). 차액은 한도에 즉시 반환.
- 졸업생 확인/송금:
  - 매칭된 졸업생만 증빙 이미지(서버에서 권한 확인 후 60초 signed URL)와 계좌 정보를 볼 수 있음.
  - 졸업생이 직접 송금 후 "송금 완료" 버튼 -> `paid`. 재학생이 "입금 확인" -> `completed`.
  - 48시간 이상 `proof_submitted`에 머문 건은 관리자 화면에 "지연" 표시.
- 신고: 글/매칭/택시 방에 "신고" 버튼 -> `reports` 테이블. 방은 현재 또는 과거 멤버만 신고할 수 있다.

### 3-1. 귀가 택시 (0009)

- 2026-12-23 22:00 KST에 자동으로 열리고 12-24 06:00에 방 모집이 끝난다. 판정은 DB `now()`로만 한다(`taxi_state()`의 phase: before / open / after / off). 브라우저 시계는 화면을 다시 그릴 때를 잡는 데만 쓴다.
- 화면은 22시 전에 미리 배포한다. before에도 회원에게 "택시" 메뉴와 `/taxi` 미리보기가 보이고, 방 정보는 조회하지 않는다.
- 방: 재학생만. 정원은 본인 포함 4명, 한 사람은 동시에 한 방. 방장이 나가면 먼저 들어온 사람이 방장이 되고, 마지막 사람이 나가면 없어진다. "누구나 / 여학생끼리 / 남학생끼리"를 고르며 성별은 수집하거나 확인하지 않는다.
- 채팅: 현재 멤버만, 내가 들어온 뒤의 메시지만. 200자, 1초 1회, 방마다 500개까지.
- 택시비 지원은 새 제도가 아니라 같은 1인 1회·5만 원·900만 원 한도 안의 매칭이다. 1인 몫 = 예상 요금 / 현재 인원을 100원 단위로 올린 값(1인 한도까지)이고, 신청할 때 고정한다. 신청은 `ride_id`가 있는 request 글이며 게시판 목록에는 나오지 않는다.
  - 졸업생이 제안 글에서 "귀가 택시 자동 수락"(기본 꺼짐)을 켠 경우에만, 1인 몫 이상인 가장 작은 제안과 바로 확정한다. 매칭 금액은 1인 몫이다.
  - 맞는 제안이 없으면 졸업생의 택시 탭에 보이고, "지원할게요"를 누르는 즉시 확정된다. 재학생은 신청할 때 이 점에 동의한다.
  - 게시판의 요청 글이나 보낸 신청이 남아 있으면 신청할 수 없다. 방 화면이 무엇을 먼저 취소할지와 링크를 보여준다(`get_ride`의 `support_blocks`).
  - 매칭이 취소돼도 신청 글은 다시 열리지 않는다. 재학생이 다시 신청한다.
- 남은 지원 제안은 옮기거나 복사하지 않고 같은 `posts` 행을 택시 탭에서도 보여준다.
- 운영자는 택시 호출, 배차, 요금 정산을 하지 않는다.

### 3-2. 감사 편지 (0025)

- `completed` 매칭의 재학생 본인만, 매칭 하나에 한 통(1~500자). 보낸 뒤 수정과 재발송은 없다. 쓰는 것은 의무가 아니다.
- 그 매칭의 졸업생과 쓴 재학생만 읽는다. 졸업생이 처음 연 시각을 저장하되 재학생에게는 알리지 않는다. 답장은 없다.
- 주민등록번호, 전화번호, 계좌번호로 보이는 숫자, 이메일, 웹 주소는 화면과 DB에서 모두 막는다.
- "이름을 빼고 멋선 기록에 실어도 좋아요"는 기본 꺼짐인 선택 동의이고, 보낸 뒤에도 켜고 끌 수 있다. 편지를 모아 공개하는 화면은 없다.
- 관리 화면에는 처리되지 않은 신고가 있는 매칭의 편지만 보이고, 운영자가 가릴 수 있다.

## 4. 데이터 (supabase/migrations)

- `app_settings`(단일 행 id=1): cap_total int default 9000000, cap_warn int default 7000000, cap_per_person int default 50000, paused bool, match_deadline timestamptz, proof_deadline timestamptz, require_manual_verification bool default false.
- `profiles`: id(uuid=auth.users.id), email, role('student'|'alumni'), name, student_no(text, 9자리), department, grad_year, school_account bool, verify_status('auto'|'self'|'pending'|'approved'|'rejected'), consent_* timestamptz 및 consent_version, created_at.
- `posts`: id, author_id, kind('request'|'offer'), region, transport text[], amount int, slots int, slots_left int, message, anonymous, status('open'|'closed'), closed_by_admin(관리자가 내린 글), created_at.
- `matches`: id, post_id, student_id, alumni_id, initiated_by, amount, final_amount, status, reject_reason, confirmed_at, proof_submitted_at, paid_at, completed_at, created_at.
- `match_payouts`: match_id(pk), bank_name, account_no, account_holder, spent_amount, proof paths text[] (txn/receipt/attendance) -> **재학생 본인과 해당 매칭 졸업생(증빙 제출 이후)만 select** 가능한 RLS.
- `rides`(host_id, region, area, companion, depart_at, est_fare, memo, status 'open'|'closed'|'cancelled', closed_by_admin), `ride_members`(agreed_at, joined_at, left_at. 다시 들어오면 새 행), `ride_messages`. 직접 조회 권한 없이 함수로만 읽고 쓴다.
- 귀가 택시로 더한 열: `app_settings`의 taxi_enabled, taxi_open_at, taxi_close_at, openchat_url / `posts`의 ride_id(신청 글), taxi_auto_accept(제안 글) / `matches.ride_id`.
- `letters`: match_id(pk), student_id, body, share_ok, share_ok_at, read_at, hidden_at, created_at. 직접 조회 권한 없이 함수로만 읽고 쓴다. 재학생 탈퇴, 매칭 삭제, 파기 때 함께 지운다.
- `reports`, `audit_log`(매칭 확정/취소/만료/송금/한도 변화 익명 장부: match_id, action, amount, committed_total_after, at). 개인정보 없이 남겨 1천만 원 미만 증빙용으로 보존.
- 뷰/함수: `committed_total()`, `confirm_match(match_id)`, `cancel_match`, `submit_proof`, `mark_paid`, `confirm_received`, `reject_proof`, `expire_stale_matches()`, `public_status()`(-> 'open'|'closed'만 반환, 금액 노출 안 함), `public_stats()`(비로그인도 호출 가능, 합계 숫자 4개만 반환: 누적 매칭 금액, 확정 건수, 신청 가능 인원, 신청 가능 금액), `list_matched_posts()`(회원만, 매칭 완료 글과 매칭 인원 수. 상대, 실제 송금액, 증빙, 진행 상태는 반환하지 않음), `purge_personal_data()`(2027-01-31 이후 실행할 파기 함수: profiles 개인정보·payouts·proof 경로 삭제, audit_log는 유지).
- 귀가 택시 함수: `taxi_state`(오픈채팅 링크는 열려 있는 동안 회원에게만), `create_ride`, `join_ride`, `leave_ride`, `update_ride`, `list_rides`, `get_ride`, `my_ride`, `send_ride_message`, `list_ride_messages`, `request_ride_support`, `set_taxi_auto_accept`, `list_ride_requests`, `support_ride_request`, `is_ride_post`. 관리자: `admin_set_taxi`, `admin_close_ride`.
- 감사 편지 함수: `write_letter`, `get_letter`, `open_letter`, `set_letter_share`. 관리자: `admin_hide_letter`. `my_matches`의 `letter` 열이 화면에 보일 상태를 알려 준다.
- 운영팀에게 쓰는 편지(0026): `write_team_letter`, `my_team_letters`, `set_team_letter_share`. 가입한 회원이면 5통까지. 받은 편지는 `/admin/letters`에서 본다.
- 잠금 순서: `lock_settings()` -> rides -> posts -> matches. 채팅 전송만 방 행을 바로 잠근다.
- 모든 테이블 RLS ON. 상태 전이는 `security definer` 함수로만 하고, 함수 안에서 auth.uid() 권한 검사.
- Storage: bucket `proofs` private 생성 SQL + 정책(업로드: 본인 매칭 경로만, 읽기: 서버 service role만).

## 5. 화면 (전부 한국어, 모바일 우선)

- 현황 대시보드(`/`와 `/board` 맨 위에 같은 컴포넌트): 누적 매칭 금액과 매칭 확정 건수, 지금 바로 신청 가능한 인원과 금액. 신청 가능 금액은 남은 총 한도를 넘지 않게 자르고, 마감 상태면 "마감"으로 표시한다. 조회에 실패하면 0을 보여주지 않고 숨긴다.
- `/` 랜딩: 서비스명 "멋선 MOTSUN", 한 줄 소개 "멋진 선배가 되자", 현황 대시보드, 학생총회 일시·장소와 매칭 마감, 로그인 버튼을 첫 화면에 둔다. 이어서 4단계 설명(가입 -> 글/신청 -> 매칭 -> 참석 후 증빙 -> 선배가 직접 송금), 원칙 카드(운영자 금전 미취급, 1인 5만 원·총 900만 원·선착순, 찬반 무관 실비, 총학·학교와 무관), 현재 상태(마감 시각 또는 마감), 재학생 이메일 인증번호 로그인과 졸업생 Google 로그인. 비로그인 사용자에게 게시판 목록 노출 안 함.
- `/onboarding` 정보·동의.
- `/board` 탭 3개: "지원 제안"(졸업생) / "지원 요청"(재학생) / "매칭 완료". 카드에 지역, 수단, 금액, 학번 연도, 마스킹 이름. 글쓰기 버튼(역할에 맞는 종류만).
  - 매칭 완료: 지금 신청할 수 없고 그 글에서 확정된 매칭이 1건 이상인 글. 카드에 매칭된 인원 수만 더하고 신청 버튼은 없다. 관리자가 내린 글, 처리되지 않은 신고가 있는 글, 탈퇴·파기된 회원의 글은 뺀다.
  - 맨 위에 `/taxi`로 가는 안내 카드(before, open일 때만).
- `/posts/[id]` 상세 + 신청/수락 UI. 내 제안 글이면 귀가 택시 자동 수락 스위치. 택시비 신청 글이면 `/taxi`로 보낸다.
- `/taxi` 귀가 택시. before는 미리보기와 남은 시간. 재학생은 내 방, 방 만들기, 검색과 목록(10초 갱신), 남은 지원 제안. 졸업생은 자동 수락 스위치와 기다리는 신청 목록. `/taxi/new` 방 만들기, `/taxi/[id]` 방 정보·지원 상태·채팅(4초 갱신).
- `/me` 내 글, 내 신청, 내 매칭(상태 타임라인, 다음 할 일 버튼), 증빙 제출 폼, 송금 완료/입금 확인.
- `/admin` (ADMIN_EMAILS만): 확정 누적액 / 한도, 경고선(700만) 초과 시 경고, 상태별 건수, 지연 건, 일시중지 토글, 매칭 강제 취소, 신고 목록(신고된 방의 최근 채팅 30개와 방 닫기 포함), 설정 값 수정, 귀가 택시 켜기·여닫는 시각·오픈채팅 링크. 개인정보는 최소 표시.
- `/terms` 이용약관, `/privacy` 개인정보처리방침(수집 항목·목적·보유기간·파기·제3자 제공·민감정보·안전성 확보조치·운영자 연락처 placeholder), `/faq`.
- 한도 마감/일시중지/마감 시각 경과 시 상단 배너.
- 공지 팝업과 메인의 공지 카드는 `taxi_state()`의 phase를 따라 하나만 보인다. 22시가 되면 열어 둔 화면도 스스로 바뀐다(`src/components/taxi-clock.tsx`). 증빙 화면에서는 입력값을 지키려고 다른 화면으로 옮긴 뒤에 갱신한다.

## 6. 디자인 (건국대 UIS 2025 컬러만 사용, 로고·엠블럼 사용 금지)

- Primary: Konkuk Heritage Green `#00703E`
- Green scale: 10 `#05433A`(진한 텍스트/헤더), 09 `#036B3F`, 08 `#006239`, 06 `#00804F`, 05 `#25895E`, 02 `#96C8A8`, 01 `#C8E5D6`(연한 배경)
- Possibility White `#FFFFFF`, Konkuk Beige `#F5F2E8`(페이지 배경), Cool Gray `#DFE1E1`(보더), Black `#1C1C1C`(본문)
- Sub: Spirit Blue `#82C0E3`(정보), Insight Orange `#F0C084`(경고/주의), Creative Purple `#BBB3D7`(드물게 강조)
- Tailwind theme에 토큰으로 등록. 텍스트 로고는 "멋선" + 작은 "MOTSUN" 워드 조합(직접 만든 타이포, 학교 마크 연상 금지).
- 깔끔하고 신뢰감 있는 톤, 큰 터치 영역, 접근성(대비, label, focus ring).

## 7. 품질 기준

- `npm run build`와 `npm run lint` 통과.
- 마이그레이션 SQL을 `@electric-sql/pglite`로 검증하는 스크립트 `scripts/test-sql.mjs` 작성: auth/storage 스키마와 `auth.uid()`를 스텁으로 만들고, 다음을 테스트로 확인
  1) 1인 50,000 초과 확정 거부, 2) 동일 재학생 두 번째 확정 거부, 3) 누적 9,000,000 초과 확정 거부(예: 180건 x 50,000 이후 1건 더 거부), 4) 만료 시 한도 반환, 5) final_amount 차액 반환.
  6) 공개 집계의 누적·신청 가능 합계와 한도 자르기, 마감 시 0, 7) 매칭 완료 목록의 포함·제외 조건과 권한, 익명 글 이름 미노출.
  8) 귀가 택시: 22시 전후, 정원, 자동 수락, 1인 몫, 한도, 취소 후 상태, 채팅 권한, 파기, 0009 적용 전 데이터 보존.
  (pglite에서 FOR UPDATE 동시성은 단일 세션이라 로직 검증만.)
- 입력값은 서버에서 zod 검증. service role 키는 서버 코드에서만.
- `README.md`: 로컬 실행, Supabase 설정(마이그레이션 적용, Google provider, Redirect URL), Vercel 환경변수, 운영 체크리스트.
- 완료 후 마지막 메시지에 가정한 사항, 미구현/보류 목록, 직접 설정해야 할 외부 항목을 정리.
