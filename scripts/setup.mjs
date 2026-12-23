// Supabase 프로젝트를 멋선에 연결한다. 사람과 에이전트가 함께 쓴다(순서는 AGENTS.md).
//   npm run doctor                         → 지금 상태와 다음 할 일. 아무것도 바꾸지 않는다
//   npm run doctor -- --json               → 같은 내용을 JSON으로
//   npm run setup                          → 바뀔 내용만 확인
//   npm run setup -- --confirm             → .env.local 채우기, 마이그레이션, 로그인·메일 설정 적용
//   npm run setup -- --test-mail 주소      → 인증번호 메일 한 통 보내기
// 키와 토큰 값은 어떤 경우에도 출력하지 않는다.
import { randomBytes } from "node:crypto";
import { chmod, readdir, readFile, writeFile } from "node:fs/promises";

const ENV_FILE = ".env.local";
const API = process.env.SUPABASE_API_URL || "https://api.supabase.com"; // 테스트에서만 바꾼다
const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const MAIL_SUPPORT = {
  contact: "인스타그램 @ku.motsun",
  url: "https://www.instagram.com/ku.motsun",
  template: "안녕하세요, 멋선 오픈소스를 설치하고 있어요. 이메일 서버 API 키를 지원받고 싶어요.\n- 사용 목적:\n- 서비스 주소:\n- 하루 예상 발송량:",
};

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const json = has("--json");
const log = (...a) => { if (!json) console.log(...a); };

try {
  process.loadEnvFile(ENV_FILE);
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const env = (name) => process.env[name]?.trim() ?? "";

const url = env("NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
const ref = url.match(/^https:\/\/([a-z]{20})\.supabase\.co$/)?.[1];
const token = env("SUPABASE_ACCESS_TOKEN");
const site = env("NEXT_PUBLIC_SITE_URL").replace(/\/+$/, "");
const mailKey = env("RESEND_API_KEY");
const mailFrom = env("MAIL_FROM");
const mailAddress = mailFrom.match(/<([^<>\s]+@[^<>\s]+)>$/)?.[1] ?? (/^[^<>\s]+@[^<>\s]+$/.test(mailFrom) ? mailFrom : "");

async function api(method, path, body) {
  const res = await fetch(`${API}/v1/projects/${ref}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${method} ${path.split("?")[0]}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const query = (sql) => api("POST", "database/query", { query: sql });

// ───── 마이그레이션 ─────
// 적용 기록은 Supabase CLI와 같은 표에 남긴다. 나중에 `supabase db push`로 옮겨도 이어진다.
const HISTORY = `
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text not null primary key);
  alter table supabase_migrations.schema_migrations add column if not exists statements text[];
  alter table supabase_migrations.schema_migrations add column if not exists name text;`;

async function migrationState() {
  const files = (await readdir(MIGRATIONS)).filter((f) => /^\d+_\w+\.sql$/.test(f)).sort();
  const [{ has_schema, has_history }] = await query(`
    select to_regclass('public.app_settings') is not null as has_schema,
           to_regclass('supabase_migrations.schema_migrations') is not null as has_history`);
  const done = new Set(has_history
    ? (await query("select version from supabase_migrations.schema_migrations")).map((r) => r.version)
    : []);
  const version = (f) => f.split("_")[0];
  return {
    total: files.length,
    pending: files.filter((f) => !done.has(version(f))),
    // 표는 있는데 기록이 없으면 SQL Editor로 직접 만든 DB다. 다시 실행하면 안 된다.
    untracked: has_schema && !done.has(version(files[0])),
  };
}

/** 파일 내용과 적용 기록을 한 트랜잭션으로 묶는다. 중간에 실패하면 둘 다 남지 않는다. */
async function migrationSql(file) {
  const sql = await readFile(new URL(file, MIGRATIONS), "utf8");
  const [, version, name] = file.match(/^(\d+)_(\w+)\.sql$/);
  const record = `insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${name}');`;
  const end = sql.lastIndexOf("\ncommit;");
  return end < 0
    ? `begin;\n${sql}\n${record}\ncommit;`
    : `${sql.slice(0, end)}\n${record}${sql.slice(end)}`;
}

// ───── 로그인·메일 설정 ─────
function authPatch(now) {
  const next = {};
  const allow = new Set((now.uri_allow_list ?? "").split(",").map((v) => v.trim()).filter(Boolean));
  allow.add("http://localhost:3000/auth/callback");
  if (site.startsWith("https://")) {
    next.site_url = site;
    allow.add(`${site}/auth/callback`);
  }
  next.uri_allow_list = [...allow].join(",");
  if (env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET")) {
    next.external_google_enabled = true;
    next.external_google_client_id = env("GOOGLE_CLIENT_ID");
    next.external_google_secret = env("GOOGLE_CLIENT_SECRET");
  }
  if (mailKey && mailAddress) {
    const subject = "멋선 인증번호";
    const content = "<p>멋선 로그인 인증번호는 <strong>{{ .Token }}</strong>입니다.</p>"
      + "<p>10분 안에 입력해 주세요. 직접 요청하지 않았다면 이 메일을 무시하세요.</p>";
    Object.assign(next, {
      external_email_enabled: true,
      mailer_autoconfirm: false, // Confirm email 켜짐
      mailer_otp_length: 6,
      mailer_otp_exp: 600,
      // 기본은 Resend. 다른 서비스를 쓰려면 SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS를 지정한다.
      smtp_host: env("SMTP_HOST") || "smtp.resend.com",
      smtp_port: env("SMTP_PORT") || "465",
      smtp_user: env("SMTP_USER") || "resend",
      smtp_pass: env("SMTP_PASS") || mailKey,
      smtp_admin_email: mailAddress,
      smtp_sender_name: "멋선",
      smtp_max_frequency: 60,
      mailer_subjects_confirmation: subject,
      mailer_templates_confirmation_content: content,
      mailer_subjects_magic_link: subject,
      mailer_templates_magic_link_content: content,
      rate_limit_email_sent: 1000, // 프로젝트 전체, 시간당
      rate_limit_otp: 150, // IP당 5분. 교내 와이파이는 여러 명이 IP 하나를 쓴다
      rate_limit_verify: 150,
    });
  }
  return next;
}
const SECRET_FIELDS = new Set(["smtp_pass", "external_google_secret"]);
/** 비밀 값은 저장된 값과 비교할 수 없어 바뀌는 항목으로 치지 않는다(적용할 때는 항상 보낸다). */
const changed = (now, next) =>
  Object.keys(next).filter((k) => !SECRET_FIELDS.has(k) && String(now[k] ?? "") !== String(next[k]));

// ───── 진단 ─────
// who: agent는 에이전트가 직접 할 수 있는 일, human은 계정·결제·개인 판단이 필요해 사람에게 부탁할 일
async function diagnose() {
  const checks = [];
  const add = (id, ok, message, fix, who = "human", required = true, extra = {}) =>
    checks.push(ok ? { id, status: "ok", message } : { id, status: required ? "missing" : "warning", message, who, fix, ...extra });

  add("supabase_url", Boolean(ref), "Supabase 프로젝트 주소",
    "supabase.com에서 프로젝트(Seoul 리전 권장)를 만들고 Project URL을 NEXT_PUBLIC_SUPABASE_URL에 넣는다. 형식: https://<20자>.supabase.co");
  add("supabase_access_token", Boolean(token), "Supabase access token (설정할 때만 사용)",
    "https://supabase.com/dashboard/account/tokens 에서 만들어 SUPABASE_ACCESS_TOKEN에 넣는다. 설정이 끝나면 폐기한다.");
  const run = ["npm run setup -- --confirm", "agent"];
  add("supabase_keys", Boolean(env("NEXT_PUBLIC_SUPABASE_ANON_KEY") && env("SUPABASE_SERVICE_ROLE_KEY")), "Supabase API 키", ...run);
  add("cron_secret", env("CRON_SECRET").length >= 16, "CRON_SECRET", ...run);
  add("admin_emails", /@/.test(env("ADMIN_EMAILS")), "관리자 Google 이메일", "관리자로 쓸 Google 계정 주소를 ADMIN_EMAILS에 넣는다.");
  add("operator", Boolean(env("NEXT_PUBLIC_OPERATOR_NAME") && env("NEXT_PUBLIC_OPERATOR_CONTACT")), "운영자 이름과 연락처",
    "약관과 개인정보처리방침에 책임자로 표시된다. 실제로 운영할 사람의 NEXT_PUBLIC_OPERATOR_NAME, NEXT_PUBLIC_OPERATOR_CONTACT를 넣는다.");
  add("site_url", site.startsWith("https://"), "배포 주소",
    "배포한 뒤 https 주소를 NEXT_PUBLIC_SITE_URL에 넣고 npm run setup -- --confirm을 다시 실행한다. 로컬에서만 쓰면 그대로 둬도 된다.", "human", false);
  add("mail_key", Boolean(mailKey && mailAddress), "이메일 서버 API 키 (재학생 인증번호와 안내 메일)",
    `RESEND_API_KEY와 MAIL_FROM(예: 멋선 <no-reply@example.com>)이 필요하다. 직접 만들거나, 키가 없으면 ${MAIL_SUPPORT.contact}(${MAIL_SUPPORT.url})에 연락해 지원받는다. 받은 키는 ${ENV_FILE}에만 넣는다.`,
    "human", true, mailKey && mailAddress ? {} : { support: MAIL_SUPPORT });

  if (ref && token) {
    try {
      const m = await migrationState();
      if (m.untracked) {
        add("database", false, "적용 기록이 없는 기존 데이터베이스",
          "SQL Editor로 직접 만든 DB로 보인다. 적용한 번호를 확인해 npx supabase migration repair --status applied <번호>로 기록한 뒤 다시 실행한다.");
      } else {
        add("database", !m.pending.length, `데이터베이스 마이그레이션 (${m.total - m.pending.length}/${m.total})`, ...run);
      }
      const now = await api("GET", "config/auth");
      add("google_login", Boolean(now.external_google_enabled), "졸업생 Google 로그인",
        `Google Cloud Console에서 웹 OAuth 클라이언트를 만들고 리디렉션 URI에 ${url}/auth/v1/callback을 넣는다. GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET을 채운 뒤 npm run setup -- --confirm`);
      const diff = changed(now, authPatch(now));
      add("auth_config", !diff.length, "로그인 설정", ...run);
      if (!m.untracked && !m.pending.length) {
        const [s] = await query("select match_deadline > now() as open from public.app_settings where id = 1");
        add("deadline", s.open, "매칭 마감 시각",
          "마감 시각이 지나 새 글과 매칭이 닫혀 있다. 관리자로 로그인해 /admin에서 새 마감 시각을 정한다.", "human", false);
      }
    } catch (e) {
      add("supabase_api", false, `Supabase 확인 실패: ${e.message}`, "토큰의 권한과 만료, 프로젝트 주소를 확인한다.");
    }
  }
  return { ready: checks.every((c) => c.status !== "missing"), checks };
}

async function report() {
  const result = await diagnose();
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    const mark = { ok: "✓", missing: "✗", warning: "!" };
    for (const c of result.checks) {
      console.log(`${mark[c.status]} ${c.message}`);
      if (c.fix) console.log(`    ${c.who === "agent" ? "실행" : "직접 할 일"}: ${c.fix}`);
      if (c.support) console.log(`    보낼 내용:\n${c.support.template.replace(/^/gm, "      ")}`);
    }
    console.log(result.ready ? "\n필수 설정이 끝났습니다." : "\n✗ 표시된 항목을 끝내고 다시 확인하세요.");
  }
  return result.ready;
}

// ───── .env.local ─────
/** 비어 있는 값만 채운다. 이미 넣은 값은 덮어쓰지 않는다. */
async function fillEnv(values) {
  let text = await readFile(ENV_FILE, "utf8").catch((e) => { if (e.code === "ENOENT") return ""; throw e; });
  if (!text) text = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  for (const [k, v] of Object.entries(values)) {
    const line = new RegExp(`^${k}=.*$`, "m");
    text = line.test(text) ? text.replace(line, () => `${k}=${v}`) : `${text.trimEnd()}\n${k}=${v}\n`;
    process.env[k] = v;
  }
  await writeFile(ENV_FILE, text, { mode: 0o600 });
  await chmod(ENV_FILE, 0o600);
}

async function apiKeys() {
  const keys = await api("GET", "api-keys?reveal=true");
  const pick = (legacy, type) => (keys.find((k) => k.name === legacy) ?? keys.find((k) => k.type === type))?.api_key;
  const found = { NEXT_PUBLIC_SUPABASE_ANON_KEY: pick("anon", "publishable"), SUPABASE_SERVICE_ROLE_KEY: pick("service_role", "secret") };
  for (const [k, v] of Object.entries(found)) {
    if (!v) throw new Error(`${k}를 가져오지 못했습니다. Supabase의 API Keys 화면에서 복사해 ${ENV_FILE}에 넣어 주세요.`);
  }
  return found;
}

async function setup() {
  if (!ref || !token) {
    await fillEnv({});
    log(`${ENV_FILE}에 NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_ACCESS_TOKEN을 넣고 다시 실행하세요.\n`);
    await report();
    return false;
  }
  const apply = has("--confirm");
  log(`프로젝트: ${url}\n`);

  const values = {};
  if (!env("NEXT_PUBLIC_SUPABASE_ANON_KEY") || !env("SUPABASE_SERVICE_ROLE_KEY")) {
    for (const [k, v] of Object.entries(await apiKeys())) if (!env(k)) values[k] = v;
  }
  if (env("CRON_SECRET").length < 16) values.CRON_SECRET = randomBytes(24).toString("hex");
  for (const k of Object.keys(values)) log(`  ${ENV_FILE}: ${k} 채우기`);

  const m = await migrationState();
  if (m.untracked) {
    await report();
    return false;
  }
  for (const f of m.pending) log(`  DB: ${f}`);

  const now = await api("GET", "config/auth");
  const next = authPatch(now);
  for (const k of changed(now, next)) log(`  로그인 설정: ${k} → ${JSON.stringify(next[k])}`);
  for (const k of Object.keys(next)) if (SECRET_FIELDS.has(k)) log(`  로그인 설정: ${k} → (숨김)`);

  if (!apply) {
    log("\n확인만 했습니다. 적용하려면: npm run setup -- --confirm");
    return true;
  }
  if (Object.keys(values).length) await fillEnv(values);
  if (m.pending.length) await query(HISTORY);
  for (const f of m.pending) {
    await query(await migrationSql(f));
    log(`  적용: ${f}`);
  }
  await api("PATCH", "config/auth", next);
  log("  적용: 로그인 설정\n");
  return report();
}

async function testMail(email) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("--test-mail 뒤에 받을 메일 주소를 적어 주세요.");
  const res = await fetch(`${url}/auth/v1/otp`, {
    method: "POST",
    headers: { apikey: env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: true }),
  });
  if (!res.ok) throw new Error(`발송 실패: ${res.status} ${await res.text()}`);
  log(`${email}로 보냈습니다. 받은편지함과 스팸함에서 6자리 번호가 왔는지 확인하세요.`);
  return true;
}

try {
  const ok = has("--doctor") ? await report()
    : has("--test-mail") ? await testMail(args[args.indexOf("--test-mail") + 1] ?? "")
    : await setup();
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
