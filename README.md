<p align="center">
  <img src="docs/images/hero.png" alt="멋선. 멋진 선배가 되자. 학생총회에 오는 후배의 교통비를 선배가 직접 지원하도록 잇는 오픈소스" width="100%">
</p>

<h1 align="center">멋선 MOTSUN</h1>

<p align="center">
  학생총회에 오는 재학생의 교통비 실비를 졸업생이 1:1 직접 송금으로 지원하도록 잇는 웹 서비스
</p>

<p align="center">
  <a href="https://github.com/Marathoner-dev/openmotsun/actions/workflows/ci.yml"><img src="https://github.com/Marathoner-dev/openmotsun/actions/workflows/ci.yml/badge.svg" alt="CI 상태"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-00703E" alt="MIT 라이선스"></a>
  <img src="https://img.shields.io/badge/Next.js-16-05433A" alt="Next.js 16">
  <img src="https://img.shields.io/badge/Supabase-Postgres-25895E" alt="Supabase">
</p>

<p align="center">
  <a href="#시작하기"><b>시작하기</b></a> ·
  <a href="AGENTS.md"><b>에이전트 안내</b></a> ·
  <a href="docs/operations.md"><b>운영 안내</b></a> ·
  <a href="CHANGELOG.md"><b>변경 기록</b></a>
</p>

## 화면

| 게시판 | 지원 받기 | 매칭 상세 | 귀가 택시 |
| :---: | :---: | :---: | :---: |
| <img src="docs/images/board.png" alt="지원 제안과 요청을 보는 게시판" width="200"> | <img src="docs/images/receive.png" alt="교통비를 입력해 바로 매칭하는 화면" width="200"> | <img src="docs/images/match.png" alt="매칭 확정부터 입금 확인까지의 단계" width="200"> | <img src="docs/images/taxi.png" alt="방향이 비슷한 재학생끼리 모이는 귀가 택시" width="200"> |
| 제안과 요청을 한눈에 | 교통비만 입력하면 바로 매칭 | 입금 확인까지 단계별로 | 함께 타고 집에 가기 |

화면 속 이름과 금액은 모두 예시입니다.

## 이렇게 이어져요

<p align="center"><b>글쓰기 또는 지원 받기</b> → <b>매칭 확정</b> → <b>총회 참석</b> → <b>증빙 제출</b> → <b>선배가 직접 송금</b> → <b>입금 확인</b></p>

- **돈은 운영자를 거치지 않습니다.** 선배가 후배 계좌로 직접 보냅니다.
- **로그인 방식이 역할입니다.** 재학생은 학교 이메일 인증번호로, 졸업생은 Google로 로그인합니다.
- **한도와 권한은 데이터베이스가 지킵니다.** 동시에 신청해도 총 한도와 1인 한도를 넘지 않고, 증빙과 계좌는 매칭된 상대만 봅니다.
- **선배는 익명을 고를 수 있습니다.** 매칭된 뒤에도 이름이 보이지 않습니다.

> [!NOTE]
> 멋선은 건국대학교 및 건국대학교 총학생회와 무관하게 개인이 운영하는 비공식 서비스입니다. 운영자는 금전을 수령·보관·중개하지 않으며, 지원은 졸업생과 재학생 사이의 직접 송금으로만 이루어집니다.

## 시작하기

### 에이전트에게 맡기기

Claude Code, Codex 같은 코딩 에이전트로 이 폴더를 열고 이렇게 말하세요.

> AGENTS.md를 읽고 멋선을 내 Supabase에 연결해 줘.

에이전트가 할 수 있는 일은 직접 하고, 계정이나 키처럼 사람이 필요한 것만 모아서 부탁합니다. 키는 대화에 붙여 넣지 말고 `.env.local`에 직접 넣으세요.

### 직접 하기

Node.js 20.12 이상과 [Supabase](https://supabase.com) 프로젝트가 필요합니다.

```bash
git clone https://github.com/Marathoner-dev/openmotsun.git
cd openmotsun
npm ci
npm run setup                 # .env.local을 만듭니다
```

`.env.local`에 `NEXT_PUBLIC_SUPABASE_URL`과 `SUPABASE_ACCESS_TOKEN`을 넣고 이어서 실행합니다.

```bash
npm run setup                 # 바뀔 내용만 확인
npm run setup -- --confirm    # 키 채우기, DB 만들기, 로그인·메일 설정
npm run doctor                # 남은 할 일 확인
npm run dev
```

각 값의 설명은 [.env.example](.env.example)에 있습니다. Supabase 없이 화면만 보려면 `npm run dev`만 실행해도 첫 화면이 뜹니다.

### 이메일 키가 없다면

재학생 인증번호와 안내 메일을 보내려면 이메일 서버(Resend) API 키가 필요합니다. 키가 없으면 **인스타그램 [@ku.motsun](https://www.instagram.com/ku.motsun)** 으로 연락해 지원받으세요. 사용 목적, 서비스 주소, 하루 예상 발송량을 함께 알려 주세요.

도메인이 있다면 [Resend](https://resend.com)에서 직접 만들어도 됩니다.

## 명령

| 명령 | 내용 |
| --- | --- |
| `npm run doctor` | 연결 상태와 다음 할 일. `-- --json`을 붙이면 JSON |
| `npm run setup` | 바뀔 내용 확인. `-- --confirm`을 붙이면 적용 |
| `npm run setup -- --test-mail 주소` | 인증번호 메일 시험 발송 |
| `npm run check` | 린트, SQL 테스트, 설정 테스트, 빌드 |

## 문서

- [AGENTS.md](AGENTS.md): 에이전트용 설치 순서와 코드 규칙
- [docs/operations.md](docs/operations.md): 배포, 운영, 종료, 다른 학교나 행사에 맞추기
- [SPEC.md](SPEC.md): 제품 명세
- [CHANGELOG.md](CHANGELOG.md): 변경 기록
- [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md)

## 공동 대표

| <img src="https://github.com/eunankr.png?size=160" alt="" width="80"> | <img src="https://github.com/Marathoner-dev.png?size=160" alt="" width="80"> |
| :---: | :---: |
| [eunankr](https://github.com/eunankr) | [Marathoner-dev](https://github.com/Marathoner-dev) |

## 조력 및 고문

| <img src="https://github.com/junsung0713.png?size=160" alt="" width="80"> |
| :---: |
| [박준성](https://github.com/junsung0713) |

## 라이선스

[MIT](LICENSE)

<p align="center"><img src="public/brand/symbol-green.svg" alt="" width="40"></p>
