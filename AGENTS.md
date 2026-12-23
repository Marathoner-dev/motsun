# 멋선(MOTSUN) 에이전트 안내

학생총회에 오는 재학생의 교통비를 졸업생이 직접 송금으로 지원하도록 잇는 웹 서비스다. Next.js 16, Supabase, Vercel을 쓴다. 제품 규칙은 `SPEC.md`, 운영은 `docs/operations.md`에 있다.

## 설치하고 연결하기

사용자가 "설치해 줘", "연결해 줘"라고 하면 아래 순서대로 끝까지 진행한다. 모든 명령은 다시 실행해도 안전하다.

1. `npm ci`
2. `npm run setup` — `.env.local`이 없으면 만들어 준다.
3. `npm run --silent doctor -- --json` — 결과의 `checks`에서 `status`가 `missing`인 항목을 위에서부터 처리한다.
   - `who: "agent"`: `fix`의 명령을 직접 실행한다.
   - `who: "human"`: `fix`를 사용자에게 그대로 전하고, 여러 개면 한 번에 모아 부탁한다. 사용자가 `.env.local`에 직접 넣게 한다.
4. `npm run setup`으로 바뀔 내용을 사용자에게 보여 주고, 동의를 받은 뒤 `npm run setup -- --confirm`을 실행한다.
5. `ready`가 `true`가 될 때까지 3~4를 반복한다.
6. `npm run dev`로 화면을 확인한다. 사용자에게 받을 주소를 물어본 뒤 `npm run setup -- --test-mail 주소`로 메일도 확인한다.
7. 배포는 `docs/operations.md`의 "배포"를 따른다. 배포 주소가 정해지면 `NEXT_PUBLIC_SITE_URL`을 바꾸고 4를 다시 한다.
8. 끝나면 `SUPABASE_ACCESS_TOKEN`을 폐기하고 `.env.local`에서 지우라고 사용자에게 알린다.

### 이메일 키가 없을 때

`mail_key`가 `missing`이고 사용자에게 Resend 키가 없으면 **인스타그램 [@ku.motsun](https://www.instagram.com/ku.motsun)에 연락해 이메일 서버 API 키를 지원받도록** 안내한다. 보낼 내용은 `checks`의 `support.template`에 있다.

- 사용자 대신 메시지를 보내지 않는다. 문구를 채워 주고 사용자가 직접 보내게 한다.
- 키와 함께 **발신 주소(`MAIL_FROM`)** 도 받아야 한다. 키에 연결된 도메인의 주소만 쓸 수 있다.
- 답을 기다리는 동안 나머지 항목을 계속 진행한다. 메일 키가 없으면 재학생 로그인과 안내 메일만 되지 않는다.
- 도메인이 있는 사용자는 [Resend](https://resend.com)에서 직접 만들어도 된다.

### 지킬 것

- 키와 토큰을 출력하거나 대화에 옮기지 않는다. `.env.local`을 통째로 읽지 말고 `doctor`로 상태만 확인한다.
- 사용자에게 키를 채팅에 붙여 넣으라고 하지 않는다.
- 이미 이용자가 있는 데이터베이스에는 사용자의 확인 없이 `--confirm`을 실행하지 않는다. `untracked` 안내가 나오면 멈추고 사용자에게 묻는다.
- `npm run purge`는 개인정보를 되돌릴 수 없게 지운다. 사용자가 직접 요청할 때만 쓴다.

## 코드 고치기

- 검사: `npm run check` (린트, SQL 테스트, 설정 스크립트 테스트, 빌드). 네트워크나 키가 없어도 된다.
- 상태 변경은 DB의 `security definer` 함수로만 한다. 테이블 쓰기 권한을 주지 않는다.
- 한도에 영향을 주는 함수는 `private.lock_settings()`를 먼저 부른다. 잠금 순서는 settings → rides → posts → matches다.
- 이미 있는 마이그레이션은 고치지 않고 다음 번호로 새 파일을 만든다. 파일 하나가 `begin;`과 `commit;`으로 묶인 트랜잭션 하나다.
- DB 오류는 영문 코드로 던지고 `src/lib/errors.ts`에서 한국어로 바꾼다.
- 화면 문구에 "기부", "모금", "후원"을 쓰지 않고 "지원"을 쓴다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
