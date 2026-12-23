// 설정 스크립트 검증: node scripts/test-setup.mjs
// 가짜 Supabase Management API(DB는 pglite)에 연결해 빈 프로젝트부터 끝까지 실행한다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "./supabase-stub.mjs";

const SECRETS = {
  token: "sbp_test_token_value", anon: "anon_key_value", service: "service_key_value",
  mail: "re_test_mail_key_value", google: "google_secret_value",
};
let db;
let auth;
let failOn = null;

const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : null;
  const send = (code, data) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
  if (req.headers.authorization !== `Bearer ${SECRETS.token}`) return send(401, { message: "Unauthorized" });
  if (req.url.includes("/api-keys")) {
    return send(200, [{ name: "anon", api_key: SECRETS.anon }, { name: "service_role", api_key: SECRETS.service }]);
  }
  if (req.url.endsWith("/config/auth")) {
    if (req.method === "PATCH") Object.assign(auth, body);
    return send(200, { ...auth, smtp_pass: "hash", external_google_secret: "hash" });
  }
  try {
    if (failOn && body.query.includes(failOn)) body.query = body.query.replace("\ncommit;", "\nselect 1/0;\ncommit;");
    return send(201, (await db.exec(body.query)).at(-1)?.rows ?? []);
  } catch (e) {
    await db.exec("rollback");
    return send(400, { message: e.message });
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const cwd = await mkdtemp(join(tmpdir(), "motsun-setup-"));
const envFile = join(cwd, ".env.local");
const script = new URL("./setup.mjs", import.meta.url).pathname;
function run(...args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd, env: { PATH: process.env.PATH, SUPABASE_API_URL: `http://127.0.0.1:${server.address().port}` },
    });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => {
      for (const [k, v] of Object.entries(SECRETS)) assert.ok(!out.includes(v), `${k} 값이 출력됐다`);
      resolve({ code, out });
    });
  });
}
const doctor = async () => {
  const { code, out } = await run("--doctor", "--json");
  const r = JSON.parse(out);
  assert.equal(code, r.ready ? 0 : 1);
  return { ready: r.ready, ...Object.fromEntries(r.checks.map((c) => [c.id, c])) };
};
const setEnv = async (values) => {
  let text = await readFile(envFile, "utf8");
  for (const [k, v] of Object.entries(values)) {
    const line = new RegExp(`^${k}=.*$`, "m");
    assert.match(text, line, `.env.example에 ${k}가 없다`);
    text = text.replace(line, `${k}=${v}`);
  }
  await writeFile(envFile, text);
};
const versions = async () =>
  (await db.query("select version from supabase_migrations.schema_migrations order by 1")).rows.map((r) => r.version);

try {
  db = await createDb("0000");
  auth = { uri_allow_list: "https://keep.example.com/cb", external_google_enabled: false };

  // 빈 폴더: 예시 파일로 .env.local을 만들고 사람이 넣을 값을 알려준다.
  assert.equal((await run("--confirm")).code, 1);
  assert.equal((await stat(envFile)).mode & 0o777, 0o600);
  let d = await doctor();
  assert.equal(d.supabase_url.who, "human");
  assert.match(d.mail_key.support.contact, /@ku\.motsun/);
  assert.match(d.mail_key.support.url, /instagram\.com\/ku\.motsun$/);

  await setEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", SUPABASE_ACCESS_TOKEN: SECRETS.token });
  // --confirm이 없으면 아무것도 바꾸지 않는다.
  const before = await readFile(envFile, "utf8");
  assert.equal((await run()).code, 0);
  assert.equal(await readFile(envFile, "utf8"), before);
  assert.equal((await db.query("select to_regclass('public.app_settings') as t")).rows[0].t, null);

  // 중간에 실패하면 그 파일은 기록되지 않고, 다시 실행하면 이어서 적용한다.
  failOn = "'0005', 'anonymous_alumni'";
  assert.equal((await run("--confirm")).code, 1);
  assert.deepEqual(await versions(), ["0001", "0002", "0003", "0004"]);
  failOn = null;
  await run("--confirm");
  d = await doctor();
  assert.equal(d.database.status, "ok");
  assert.equal(d.supabase_keys.status, "ok");
  assert.equal(d.cron_secret.status, "ok");
  // 메일 키가 없으면 메일 설정은 건드리지 않고 필수 항목으로 남긴다.
  assert.equal(d.mail_key.status, "missing");
  assert.equal(auth.smtp_host, undefined);
  assert.equal(auth.uri_allow_list, "https://keep.example.com/cb,http://localhost:3000/auth/callback");
  assert.equal(auth.site_url, undefined);

  await setEnv({
    RESEND_API_KEY: SECRETS.mail, MAIL_FROM: "멋선 <no-reply@example.com>", ADMIN_EMAILS: "admin@example.com",
    NEXT_PUBLIC_OPERATOR_NAME: "운영자", NEXT_PUBLIC_OPERATOR_CONTACT: "help@example.com",
    GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: SECRETS.google, NEXT_PUBLIC_SITE_URL: "https://my.example.com/",
  });
  assert.equal((await doctor()).auth_config.status, "missing");
  const secret = (await readFile(envFile, "utf8")).match(/^CRON_SECRET=(.+)$/m)[1];
  assert.equal((await run("--confirm")).code, 0);
  assert.equal((await readFile(envFile, "utf8")).match(/^CRON_SECRET=(.+)$/m)[1], secret);
  assert.deepEqual(
    [auth.smtp_pass, auth.smtp_admin_email, auth.site_url, auth.external_google_secret, auth.mailer_otp_length],
    [SECRETS.mail, "no-reply@example.com", "https://my.example.com", SECRETS.google, 6]);
  assert.match(auth.uri_allow_list, /^https:\/\/keep\.example\.com\/cb,.*https:\/\/my\.example\.com\/auth\/callback/);
  d = await doctor();
  assert.ok(d.ready);

  // 토큰이 틀리면 원인을 알려준다.
  await setEnv({ SUPABASE_ACCESS_TOKEN: "wrong" });
  assert.match((await doctor()).supabase_api.message, /401/);
  await setEnv({ SUPABASE_ACCESS_TOKEN: SECRETS.token });

  // SQL Editor로 직접 만든 DB에는 손대지 않는다.
  await db.close();
  db = await createDb();
  assert.equal((await run("--confirm")).code, 1);
  assert.match((await doctor()).database.fix, /migration repair/);
  assert.equal((await db.query("select to_regclass('supabase_migrations.schema_migrations') as t")).rows[0].t, null);
  console.log("설정 스크립트 테스트 통과");
} finally {
  server.close();
  await db?.close();
  await rm(cwd, { recursive: true, force: true });
}
