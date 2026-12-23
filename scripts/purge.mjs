// 보유기간 종료 후 개인정보 파기. 2027-02-01(한국 시각) 이후 로컬에서 한 번 실행한다.
//   node --env-file=.env.local scripts/purge.mjs            → 지울 대상만 확인
//   node --env-file=.env.local scripts/purge.mjs --confirm  → 실제 파기 (되돌릴 수 없음)
//   서비스를 일찍 끝내는 경우 --force를 함께 붙인다.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 필요합니다.");

const confirmed = process.argv.includes("--confirm");
const force = process.argv.includes("--force");
const db = createClient(url, key, { auth: { persistSession: false } });
const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const bucket = db.storage.from("proofs");
async function list(prefix) {
  const all = [];
  for (let offset = 0; ; offset += 100) {
    const page = check(await bucket.list(prefix, { limit: 100, offset }));
    all.push(...page);
    if (page.length < 100) return all;
  }
}
const files = [];
for (const folder of await list("")) {
  for (const f of await list(folder.name)) files.push(`${folder.name}/${f.name}`);
}
const users = [];
for (let page = 1; ; page++) {
  const { users: batch } = check(await db.auth.admin.listUsers({ page, perPage: 200 }));
  users.push(...batch);
  if (batch.length < 200) break;
}

console.log(`프로젝트: ${url}`);
console.log(`증빙 이미지 ${files.length}개, 로그인 계정 ${users.length}개`);
if (!confirmed) {
  console.log("확인만 했습니다. 실제로 파기하려면 --confirm을 붙여 다시 실행하세요.");
  process.exit(0);
}

// DB 함수가 보유기간을 먼저 검사하므로, 기한 전이면 아무것도 지우지 않고 멈춘다.
console.log(`프로필 ${check(await db.rpc("purge_personal_data", { p_force: force }))}건 비식별 처리`);
for (let i = 0; i < files.length; i += 100) check(await bucket.remove(files.slice(i, i + 100)));
console.log("증빙 이미지 삭제 완료");
for (const u of users) check(await db.auth.admin.deleteUser(u.id));
console.log("로그인 계정 삭제 완료. 익명 장부(audit_log)는 그대로 남아 있습니다.");
