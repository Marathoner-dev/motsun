// 마이그레이션 SQL 검증: node scripts/test-sql.mjs (이름에 든 말로 골라 실행: node scripts/test-sql.mjs 택시)
// pglite는 단일 세션이라 FOR UPDATE 경쟁 자체는 재현하지 못하고, 검사 로직과 권한을 확인한다.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { createDb, migrate } from "./supabase-stub.mjs";

// ───── 도우미 ─────
let db;
let seq = 0;
const methods = new Map(); // 사용자 id → 로그인 방식(JWT amr)

// 지정한 역할·사용자로 SQL을 실행한다(실패하면 롤백).
// openIn을 주면 같은 트랜잭션의 now() 기준으로 택시 여는 시각을 옮기고, 끝나면 모두 되돌린다.
function as(role, uid, sql, params = [], openIn = null) {
  return db.transaction(async (tx) => {
    if (openIn) {
      await tx.query("update public.app_settings set taxi_open_at = now() + $1::interval", [openIn]);
    }
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      uid ? JSON.stringify({ sub: uid, amr: [{ method: methods.get(uid), timestamp: 1 }] }) : "",
    ]);
    await tx.exec(`set local role ${role}`);
    const { rows } = await tx.query(sql, params);
    if (openIn) await tx.rollback();
    return rows;
  });
}
const root = async (sql, params = []) => (await db.query(sql, params)).rows;

function call(role, uid, fn, args = {}, openIn = null) {
  const keys = Object.keys(args);
  const list = keys.map((k, i) => `${k} => $${i + 1}`).join(", ");
  return as(role, uid, `select * from public.${fn}(${list})`, Object.values(args), openIn);
}
const user = (uid, fn, args) => call("authenticated", uid, fn, args);
const admin = (fn, args) => call("service_role", null, fn, args);
const fails = (promise, pattern) => assert.rejects(promise, { message: pattern });

const total = async () => (await root("select public.committed_total() as t"))[0].t;
// 로그인하지 않은 사람이 보는 [누적 금액, 확정 건수, 신청 가능 인원, 신청 가능 금액]
const stats = async () => Object.values((await call("anon", null, "public_stats"))[0]);
const matched = (uid, args) => user(uid, "list_matched_posts", args);
const match = async (id) => (await root("select * from public.matches where id = $1", [id]))[0];
const slotsLeft = async (id) =>
  (await root("select slots_left from public.posts where id = $1", [id]))[0].slots_left;

async function authUser(email, method = "oauth") {
  const [u] = await root(
    "insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id", [email]);
  methods.set(u.id, method);
  return u.id;
}
const nextNo = () => String(202600000 + ++seq);
const onboardArgs = (over = {}) => ({
  p_name: "김건국", p_student_no: nextNo(), p_department: "국어국문학과",
  p_grad_year: null, p_consent_privacy: true, p_consent_sensitive: true,
  p_consent_third_party: true, p_consent_terms: true, p_consent_version: "test", ...over,
});
async function member(role) {
  const id = role === "student"
    ? await authUser(`u${++seq}@konkuk.ac.kr`, "otp")
    : await authUser(`u${++seq}@example.com`);
  await user(id, "complete_onboarding", onboardArgs());
  return id;
}
const post = async (uid, kind, amount, slots = 1) =>
  (await user(uid, "create_post", {
    p_kind: kind, p_region: kind === "request" ? "부산" : null,
    p_transport: kind === "request" ? ["기차"] : [], p_amount: amount, p_slots: slots,
    p_message: "안녕하세요",
  }))[0].create_post;
const autoAccept = (uid, postId, on = true) =>
  user(uid, "set_auto_accept", { p_post_id: postId, p_on: on });
// 자동 수락을 켠 제안 글
async function autoOffer(uid, amount, slots = 1) {
  const id = await post(uid, "offer", amount, slots);
  await autoAccept(uid, id);
  return id;
}
const apply = async (uid, postId, amount = null) =>
  (await user(uid, "apply_to_post", { p_post_id: postId, p_amount: amount }))[0].apply_to_post;
const confirm = (uid, id) => user(uid, "confirm_match", { p_match_id: id });

// 확정까지 끝난 매칭 하나
async function confirmed(amount = 50000) {
  const student = await member("student");
  const alumni = await member("alumni");
  const postId = await post(student, "request", amount);
  const id = await apply(alumni, postId, amount);
  await confirm(student, id);
  return { student, alumni, postId, id };
}
async function upload(uid, matchId) {
  const name = `${matchId}/${randomUUID()}.jpg`;
  await as("authenticated", uid,
    "insert into storage.objects (bucket_id, name) values ('proofs', $1)", [name]);
  return name;
}
async function submit(m, spent, over = {}) {
  const [txn, att] = [await upload(m.student, m.id), await upload(m.student, m.id)];
  return user(m.student, "submit_proof", {
    p_match_id: m.id, p_spent_amount: spent, p_bank_name: "국민은행",
    p_account_no: "123456-78-901234", p_account_holder: "김건국",
    p_txn_paths: [txn], p_receipt_paths: [], p_attendance_paths: [att], ...over,
  });
}

// ───── 귀가 택시 도우미 ─────
const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString();
const rideArgs = (over = {}) => ({
  p_region: "서울", p_area: "노원역", p_depart_at: inMinutes(30), p_est_fare: 30000,
  p_memo: null, p_agreed: true, ...over,
});
const ride = async (uid, over) => (await user(uid, "create_ride", rideArgs(over)))[0].create_ride;
const join = (uid, id, agreed = true) => user(uid, "join_ride", { p_ride_id: id, p_agreed: agreed });
const leave = (uid, id) => user(uid, "leave_ride", { p_ride_id: id });
const getRide = async (uid, id) => (await user(uid, "get_ride", { p_ride_id: id }))[0];
const rides = (uid, args) => user(uid, "list_rides", args);
const ask = async (uid, id) =>
  (await user(uid, "request_ride_support", { p_ride_id: id }))[0].request_ride_support.result;
const auto = (uid, postId, on = true) =>
  user(uid, "set_taxi_auto_accept", { p_post_id: postId, p_on: on });
const requests = (uid) => user(uid, "list_ride_requests");
const support = async (uid, postId, anonymous = false) =>
  (await user(uid, "support_ride_request", { p_post_id: postId, p_anonymous: anonymous }))[0].support_ride_request;
const say = (uid, id, body) => user(uid, "send_ride_message", { p_ride_id: id, p_body: body });
const chat = (uid, id, after = 0) => user(uid, "list_ride_messages", { p_ride_id: id, p_after_id: after });
// 1초 제한을 기다리지 않도록 지금까지의 기록을 통째로 2초 앞으로 옮긴다(들어온 순서는 유지).
const quiet = () => db.exec(`
  update public.ride_messages set created_at = created_at - interval '2 seconds';
  update public.ride_members set joined_at = joined_at - interval '2 seconds';`);
const activeMatch = async (student) => (await root(
  `select * from public.matches where student_id = $1
   and status in ('confirmed', 'proof_submitted', 'paid', 'completed')`, [student]))[0];
const taxiPost = async (student) => (await root(
  "select * from public.posts where author_id = $1 and ride_id is not null order by created_at desc limit 1", [student]))[0];
const postId = async (author) => (await root(
  "select id from public.posts where author_id = $1 order by created_at desc limit 1", [author]))[0].id;
const taxi = (sets) => root(`update public.app_settings set ${sets}`);

// 혼자 있는 방에서 택시비 지원을 신청한 재학생. 요금이 곧 1인 몫이다.
async function asking(fare) {
  const student = await member("student");
  const id = await ride(student, { p_est_fare: fare });
  return { student, ride: id, result: await ask(student, id) };
}

// ───── 감사 편지 도우미 ─────
// 화면이 쓰는 검사(src/lib/letter.ts)를 그대로 불러와 DB의 판정과 비교한다.
const { letterIssue, letterLength } = await import(`data:text/javascript,${encodeURIComponent(ts.transpileModule(
  await readFile(new URL("../src/lib/letter.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)}`);

// 입금 확인까지 끝난 매칭 하나
async function finish(m) {
  await submit(m, 10000);
  await user(m.alumni, "mark_paid", { p_match_id: m.id });
  await user(m.student, "confirm_received", { p_match_id: m.id });
  return m;
}
const finished = async () => finish(await confirmed(10000));
const write = (uid, id, body = "덕분에 잘 다녀왔어요. 고맙습니다.", share = false) =>
  user(uid, "write_letter", { p_match_id: id, p_body: body, p_share: share });
const letter = async (uid, id) => (await user(uid, "get_letter", { p_match_id: id }))[0];
const openLetter = (uid, id) => user(uid, "open_letter", { p_match_id: id });
const share = (uid, id, on) => user(uid, "set_letter_share", { p_match_id: id, p_on: on });
const letterRow = async (id) => (await root("select * from public.letters where match_id = $1", [id]))[0];
const letterState = async (uid, id) => (await user(uid, "my_matches")).find((x) => x.id === id).letter;
const reportMatch = (uid, id) => user(uid, "create_report", {
  p_target_type: "match", p_target_id: id, p_reason: "abuse", p_detail: null });
const dashboard = async () => (await admin("admin_dashboard"))[0].admin_dashboard;
const hide = (id, hidden = true) => admin("admin_hide_letter", { p_match_id: id, p_hidden: hidden });

// ───── 테스트 ─────
const tests = {
  "1) 1인 50,000원 초과는 글·신청·확정 모두 거부": async () => {
    const student = await member("student");
    const alumni = await member("alumni");
    await fails(post(alumni, "offer", 50001), /CAP_PER_PERSON/);
    const id = await apply(alumni, await post(student, "request", 50000), 50000);
    // 신청 이후 1인 한도가 낮아져도 확정 시점에 다시 막는다.
    await root("update public.app_settings set cap_per_person = 40000");
    await fails(confirm(student, id), /CAP_PER_PERSON/);
    await fails(root("update public.app_settings set cap_per_person = 50001"), /check constraint/);
    await fails(root("update public.matches set amount = 50001 where id = $1", [id]), /check constraint/);
    assert.equal(await total(), 0);
  },

  "2) 같은 재학생의 두 번째 확정 거부, 다른 대기 신청은 자동 취소": async () => {
    const student = await member("student");
    const [a, b] = [await member("alumni"), await member("alumni")];
    const req = await post(student, "request", 30000);
    const [ma, mb] = [await apply(a, req), await apply(b, req)];
    await confirm(student, ma);
    assert.equal((await match(mb)).status, "cancelled");
    await fails(confirm(student, mb), /BAD_STATE/);
    await root("update public.matches set status = 'pending' where id = $1", [mb]);
    await fails(confirm(student, mb), /STUDENT_ALREADY_MATCHED/);
    const pb = await post(b, "offer", 20000, 3);
    await fails(apply(student, pb), /STUDENT_ALREADY_MATCHED/);
    await fails(post(student, "request", 1000), /STUDENT_ALREADY_MATCHED/);
    // 함수를 우회해도 유니크 인덱스가 막는다.
    await fails(
      root("update public.matches set status = 'confirmed' where id = $1", [mb]),
      /matches_one_active_per_student/,
    );
    assert.equal(await total(), 30000);
  },

  "3) 누적 9,900,000원까지만 확정, 이후 거부하고 신규만 차단": async () => {
    // 마지막 한 건의 신청까지 미리 받아 두고 198건을 채운다.
    const offers = [];
    for (let i = 0; i < 10; i++) {
      const alumni = await member("alumni");
      offers.push({ alumni, id: await post(alumni, "offer", 50000, 20) });
    }
    const pending = [];
    for (let i = 0; i < 199; i++) {
      const student = await member("student");
      const o = offers[i % 10];
      pending.push({ student, alumni: o.alumni, id: await apply(student, o.id) });
    }
    for (const m of pending.slice(0, 198)) await confirm(m.alumni, m.id);
    assert.equal(await total(), 9900000);

    const last = pending[198];
    await fails(confirm(last.alumni, last.id), /CAP_TOTAL_REACHED/);
    assert.equal(await total(), 9900000);
    assert.equal((await as("anon", null, "select public.public_status() as s"))[0].s, "closed");
    await fails(post(await member("alumni"), "offer", 1000), /CAP_TOTAL_REACHED/);
    await fails(apply(await member("student"), offers[0].id), /CAP_TOTAL_REACHED/);

    // 기존 확정 건은 한도 도달 후에도 끝까지 진행된다.
    const m = pending[0];
    await submit(m, 20000);
    assert.equal(await total(), 9870000);
    await user(m.alumni, "mark_paid", { p_match_id: m.id });
    await user(m.student, "confirm_received", { p_match_id: m.id });
    assert.equal((await match(m.id)).status, "completed");
    // 남은 한도 30,000원에 50,000원은 여전히 들어가지 않는다.
    await fails(confirm(last.alumni, last.id), /CAP_TOTAL_REACHED/);
    // 한도 자체를 9,900,000원 위로 올릴 수 없다.
    await fails(
      admin("admin_update_settings", {
        p_cap_total: 9900001, p_cap_warn: 7000000, p_cap_per_person: 50000,
        p_match_deadline: "2026-12-23T23:59:00+09:00", p_proof_deadline: "2026-12-25T23:59:00+09:00",
      }),
      /INVALID_INPUT/,
    );
    const log = await root("select max(committed_total_after) as m from public.audit_log");
    assert.equal(log[0].m, 9900000);
  },

  "1,000원 미만은 새 글과 새 매칭만 막고, 이미 확정된 매칭은 이어 간다": async () => {
    // 규칙이 생기기 전에 만들어진 1원 글과 매칭을 재현한다.
    await db.exec("alter table public.posts disable trigger posts_min_amount; alter table public.matches disable trigger matches_min_amount; alter table public.matches disable trigger matches_min_amount_confirm;");
    const old = await confirmed(1);
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 1, 5);
    const waiting = await apply(await member("student"), offer);
    await db.exec("alter table public.posts enable trigger posts_min_amount; alter table public.matches enable trigger matches_min_amount; alter table public.matches enable trigger matches_min_amount_confirm;");

    await fails(post(await member("alumni"), "offer", 999), /AMOUNT_TOO_LOW/);
    await fails(post(await member("student"), "request", 1), /AMOUNT_TOO_LOW/);
    await fails(apply(await member("student"), offer), /AMOUNT_TOO_LOW/);
    await fails(confirm(alumni, waiting), /AMOUNT_TOO_LOW/);
    assert.equal((await match(waiting)).status, "pending");
    await post(await member("alumni"), "offer", 1000);

    await submit(old, 1);
    await user(old.alumni, "mark_paid", { p_match_id: old.id });
    await user(old.student, "confirm_received", { p_match_id: old.id });
    assert.equal((await match(old.id)).status, "completed");
  },

  "4) 증빙 기한이 지나면 만료되고 한도·자리 반환": async () => {
    const m = await confirmed(50000);
    const done = await confirmed(10000);
    await submit(done, 10000);
    assert.equal(await total(), 60000);
    await root("update public.app_settings set proof_deadline = now() - interval '1 minute'");
    await fails(submit(m, 1000), /PROOF_DEADLINE_PASSED/);
    assert.equal((await admin("expire_stale_matches"))[0].expire_stale_matches, 1);
    assert.equal((await match(m.id)).status, "expired");
    assert.equal((await match(done.id)).status, "proof_submitted");
    assert.equal(await total(), 10000);
    assert.equal(await slotsLeft(m.postId), 1);
    const [log] = await root("select * from public.audit_log order by id desc limit 1");
    assert.deepEqual([log.action, log.amount, log.committed_total_after], ["expired", 50000, 10000]);
  },

  "5) 최종 지원액 = min(확정, 실사용), 차액 반환": async () => {
    const less = await confirmed(50000);
    assert.equal((await submit(less, 32100))[0].submit_proof, 32100);
    assert.equal((await match(less.id)).final_amount, 32100);
    assert.equal(await total(), 32100);
    const more = await confirmed(20000);
    assert.equal((await submit(more, 27000))[0].submit_proof, 20000);
    assert.equal(await total(), 52100);
  },

  "반려 후 재제출해도 총 한도를 넘지 않고 48시간 유예": async () => {
    const m = await confirmed(50000);
    await submit(m, 10000);
    await root("update public.app_settings set cap_total = 50000");
    const other = await confirmed(30000); // 반환된 40,000원 중 30,000원을 다른 매칭이 사용
    await submit(other, 30000);
    await user(m.alumni, "reject_proof", { p_match_id: m.id, p_reason: "영수증이 흐려요" });
    assert.equal((await match(m.id)).status, "confirmed");
    assert.equal(await total(), 40000);
    await root("update public.app_settings set proof_deadline = now() - interval '1 minute'");
    assert.equal((await admin("expire_stale_matches"))[0].expire_stale_matches, 0);
    assert.equal((await submit(m, 50000))[0].submit_proof, 20000);
    assert.equal(await total(), 50000);
  },

  "일시중지·마감 시각에는 확정 거부, 증빙 이후 단계는 가능": async () => {
    const live = await confirmed(10000);
    const student = await member("student");
    const id = await apply(await member("alumni"), await post(student, "request", 10000));
    await admin("admin_set_paused", { p_paused: true });
    await fails(confirm(student, id), /PAUSED/);
    await submit(live, 10000);
    await user(live.alumni, "mark_paid", { p_match_id: live.id });
    await admin("admin_set_paused", { p_paused: false });
    await root("update public.app_settings set match_deadline = now() - interval '1 second'");
    await fails(confirm(student, id), /MATCH_DEADLINE_PASSED/);
    assert.equal((await as("anon", null, "select public.public_status() as s"))[0].s, "closed");
  },

  "제안 인원이 다 차면 확정 거부, 취소하면 자리·한도 반환": async () => {
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 10000, 1);
    const [s1, s2] = [await member("student"), await member("student")];
    const [m1, m2] = [await apply(s1, offer), await apply(s2, offer)];
    await confirm(alumni, m1);
    await fails(confirm(alumni, m2), /NO_SLOTS/);
    await user(s1, "cancel_match", { p_match_id: m1 });
    assert.equal(await total(), 0);
    await confirm(alumni, m2);
    assert.equal(await total(), 10000);
    await submit({ student: s2, id: m2 }, 9000);
    await fails(user(s2, "cancel_match", { p_match_id: m2 }), /BAD_STATE/);
  },

  "남의 매칭은 확정·취소·제출·송금 처리 불가": async () => {
    const student = await member("student");
    const [alumni, stranger] = [await member("alumni"), await member("alumni")];
    const id = await apply(alumni, await post(student, "request", 10000));
    await fails(confirm(alumni, id), /FORBIDDEN/); // 신청자가 스스로 수락할 수 없다
    await fails(confirm(stranger, id), /FORBIDDEN/);
    await fails(user(alumni, "reject_application", { p_match_id: id }), /FORBIDDEN/);
    await confirm(student, id);
    await fails(user(stranger, "cancel_match", { p_match_id: id }), /FORBIDDEN/);
    const m = { student, alumni, id };
    await submit(m, 10000);
    for (const fn of ["mark_paid", "reject_proof"]) {
      const args = { p_match_id: id, ...(fn === "reject_proof" && { p_reason: "사유" }) };
      await fails(user(stranger, fn, args), /FORBIDDEN/);
      await fails(user(student, fn, args), /FORBIDDEN/);
    }
    await user(alumni, "mark_paid", { p_match_id: id });
    await fails(user(alumni, "confirm_received", { p_match_id: id }), /FORBIDDEN/);
    // 상대 계정이 삭제돼 id가 null이 된 매칭도 제3자가 건드릴 수 없다.
    const orphan = await confirmed(10000);
    await root("delete from auth.users where id = $1", [orphan.alumni]);
    await fails(user(stranger, "cancel_match", { p_match_id: orphan.id }), /FORBIDDEN/);
    assert.equal(await total(), 20000); // 계정이 삭제돼도 누적액은 줄지 않는다
  },

  "온보딩: 인증번호는 재학생(학교 메일만), Google은 졸업생, 학과·동의 필수": async () => {
    for (const email of ["a@gmail.com", "a@konkuk.ac.kr.evil.com", "a@evil-konkuk.ac.kr", "a+1@konkuk.ac.kr"]) {
      const bad = await authUser(email, "otp");
      await fails(user(bad, "complete_onboarding", onboardArgs()), /SCHOOL_ACCOUNT_REQUIRED/);
    }
    const unconfirmed = await authUser("b@konkuk.ac.kr", "otp");
    await root("update auth.users set email_confirmed_at = null where id = $1", [unconfirmed]);
    await fails(user(unconfirmed, "complete_onboarding", onboardArgs()), /LOGIN_METHOD_NOT_ALLOWED/);

    const outside = await authUser("a2@gmail.com");
    const ok = await authUser("c@konkuk.ac.kr", "otp");
    for (const k of ["privacy", "sensitive", "third_party", "terms"]) {
      await fails(
        user(ok, "complete_onboarding", onboardArgs({ [`p_consent_${k}`]: false })),
        /CONSENT_REQUIRED/,
      );
    }
    for (const id of [ok, outside]) {
      for (const over of [
        { p_student_no: id === ok ? "20261209" : "99123" }, { p_student_no: "99123a" }, { p_student_no: null }, { p_name: null },
        { p_department: "  " }, { p_department: null },
      ]) await fails(user(id, "complete_onboarding", onboardArgs(over)), /INVALID_INPUT/);
    }
    await user(ok, "complete_onboarding", onboardArgs({ p_student_no: "202612094" }));
    await fails(user(ok, "complete_onboarding", onboardArgs()), /ALREADY_ONBOARDED/);
    const dup = await authUser("d@konkuk.ac.kr", "otp");
    await fails(user(dup, "complete_onboarding", onboardArgs({ p_student_no: "202612094" })), /STUDENT_NO_TAKEN/);
    await user(outside, "complete_onboarding", onboardArgs());
    const schoolAlumni = await authUser("e@konkuk.ac.kr"); // 학교 Google 계정도 졸업생으로 가입된다
    await user(schoolAlumni, "complete_onboarding", onboardArgs({ p_student_no: "991234" })); // 예전 6자리 학번
    assert.equal((await root("select private.entry_year('991234') as y"))[0].y, "99");
    assert.equal((await root("select private.entry_year('051234') as y"))[0].y, "05");
    const rows = await root(
      "select role, verify_status from public.profiles where id = any ($1) order by email",
      [[ok, outside, schoolAlumni]]);
    assert.deepEqual(rows.map((r) => [r.role, r.verify_status]),
      [["alumni", "self"], ["student", "auto"], ["alumni", "auto"]]);
  },

  "비밀번호로 만든 세션은 가입·조회·업로드 불가": async () => {
    const fresh = await authUser("p@konkuk.ac.kr", "password");
    await fails(user(fresh, "complete_onboarding", onboardArgs()), /LOGIN_METHOD_NOT_ALLOWED/);
    const m = await confirmed(10000);
    methods.set(m.student, "password"); // 이미 가입한 계정이라도 마찬가지
    await fails(upload(m.student, m.id), /row-level security/);
    methods.set(m.student, "otp");
    await submit(m, 10000);
    methods.set(m.student, "password");
    await fails(user(m.student, "my_matches"), /LOGIN_METHOD_NOT_ALLOWED/);
    for (const t of ["profiles", "posts", "matches", "match_payouts"]) {
      assert.equal((await as("authenticated", m.student, `select * from public.${t}`)).length, 0, t);
    }
  },

  "RLS: 프로필·계좌·장부 노출 차단": async () => {
    const m = await confirmed(10000);
    const stranger = await member("alumni");
    const see = async (uid, table) => (await as("authenticated", uid, `select * from public.${table}`)).length;
    assert.equal(await see(stranger, "profiles"), 1);
    assert.equal(await see(stranger, "matches"), 0);
    assert.equal(await see(stranger, "posts"), 0);
    await submit(m, 10000);
    assert.equal(await see(m.student, "match_payouts"), 1);
    assert.equal(await see(m.alumni, "match_payouts"), 1);
    assert.equal(await see(stranger, "match_payouts"), 0);
    // 반려하면 재제출 전까지 졸업생에게도 다시 가려진다.
    await user(m.alumni, "reject_proof", { p_match_id: m.id, p_reason: "사유" });
    assert.equal(await see(m.alumni, "match_payouts"), 0);

    for (const t of ["app_settings", "audit_log", "reports"]) {
      await fails(as("authenticated", stranger, `select * from public.${t}`), /permission denied/);
    }
    for (const t of ["profiles", "posts", "matches", "match_payouts"]) {
      await fails(as("anon", null, `select * from public.${t}`), /permission denied/);
      await fails(as("authenticated", m.student, `delete from public.${t}`), /permission denied/);
    }
    await fails(as("authenticated", m.student, "update public.matches set status = 'paid'"), /permission denied/);
  },

  "금액·관리자 함수는 일반 사용자가 실행할 수 없음": async () => {
    const u = await member("student");
    const open = ["public_status", "public_schedule", "public_stats", "alumni_intake_paused", "taxi_state"];
    const fns = await root(`
      select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p where p.pronamespace = 'public'::regnamespace`);
    for (const f of fns) {
      assert.equal(f.anon, open.includes(f.name), `anon: ${f.name}`);
      const internal = f.name.startsWith("admin_") ||
        ["committed_total", "expire_stale_matches", "purge_personal_data"].includes(f.name);
      assert.equal(f.auth, !internal, `authenticated: ${f.name}`);
    }
    await fails(user(u, "committed_total"), /permission denied/);
    await fails(user(u, "admin_dashboard"), /permission denied/);
    await fails(as("authenticated", u, "select * from private.post_cards"), /permission denied/);
  },

  "게시판은 마스킹된 정보만, 매칭 상대에게만 실명": async () => {
    const student = await member("student");
    const alumni = await member("alumni");
    const id = await post(student, "request", 10000);
    const [card] = await user(alumni, "list_posts", { p_kind: "request" });
    assert.equal(card.author_name, "김OO");
    assert.equal(card.author_year, "26");
    assert.ok(!JSON.stringify(card).includes(student) && !JSON.stringify(card).includes("20260"));
    const m = await apply(alumni, id);
    assert.equal((await user(student, "my_matches"))[0].counterpart_name, "김OO");
    await confirm(student, m);
    assert.equal((await user(student, "my_matches"))[0].counterpart_name, "김건국");
    assert.equal((await user(await member("alumni"), "list_posts", { p_kind: "request" })).length, 0);
    await fails(user(await authUser("z@konkuk.ac.kr"), "list_posts", { p_kind: "request" }), /NOT_ONBOARDED/);
  },

  "Storage: 본인 확정 매칭 경로에만 업로드, 직접 읽기 불가": async () => {
    const m = await confirmed(10000);
    await upload(m.student, m.id);
    await fails(upload(m.alumni, m.id), /row-level security/);
    await fails(upload(m.student, randomUUID()), /row-level security/);
    const bad = (name) => as("authenticated", m.student,
      "insert into storage.objects (bucket_id, name) values ('proofs', $1)", [name]);
    await fails(bad(`${m.id}/../x.jpg`), /row-level security/);
    await fails(bad(`${m.id}/${randomUUID()}.svg`), /row-level security/);
    assert.equal((await as("authenticated", m.student, "select * from storage.objects")).length, 0);
    const [bucket] = await root("select * from storage.buckets where id = 'proofs'");
    assert.equal(bucket.public, false);
    // 업로드되지 않은 경로, 남의 폴더, 4장, 참석 사진 누락은 제출 거부
    const good = await upload(m.student, m.id);
    for (const over of [
      { p_txn_paths: [`${m.id}/${randomUUID()}.jpg`] },
      { p_txn_paths: [`${randomUUID()}/${randomUUID()}.jpg`] },
      { p_txn_paths: [good, good, good, good] },
      { p_attendance_paths: [] },
      { p_txn_paths: [], p_receipt_paths: [] },
    ]) await fails(submit(m, 5000, over), /INVALID_PROOF_FILES/);
  },

  "재학생 1인 1요청: 요청 글·대기 신청 중 하나만, 취소·마감하면 다시 가능": async () => {
    const student = await member("student");
    const [a, b] = [await member("alumni"), await member("alumni")];
    const [pa, pb] = [await post(a, "offer", 30000, 3), await post(b, "offer", 20000, 3)];
    const m1 = await apply(student, pa);
    await fails(apply(student, pb), /LIVE_REQUEST_EXISTS/);
    await fails(post(student, "request", 10000), /LIVE_REQUEST_EXISTS/);
    await user(student, "cancel_match", { p_match_id: m1 });
    const req = await post(student, "request", 10000);
    await fails(apply(student, pa), /LIVE_REQUEST_EXISTS/);
    await fails(apply(student, pb), /LIVE_REQUEST_EXISTS/);
    // 졸업생 여러 명이 한 요청 글에 신청하는 것은 그대로 가능하다.
    await apply(a, req);
    await apply(b, req);
    await user(student, "close_post", { p_post_id: req });
    await apply(student, pb);
    // 함수를 우회해도 유니크 인덱스가 막는다.
    await fails(
      root(
        `insert into public.matches (post_id, student_id, alumni_id, initiated_by, amount)
         values ($1, $2, $3, $2, 1000)`, [pa, student, a]),
      /matches_one_pending_own_application/,
    );
  },

  "글·신청 규칙: 역할, 열린 요청 1개, 중복 신청, 주민번호 형식": async () => {
    const student = await member("student");
    const alumni = await member("alumni");
    await fails(post(student, "offer", 1000), /ROLE_MISMATCH/);
    await fails(post(alumni, "request", 1000), /ROLE_MISMATCH/);
    await fails(post(student, "request", 0), /INVALID_INPUT/);
    await fails(post(alumni, "offer", 1000, 21), /INVALID_INPUT/);
    const id = await post(student, "request", 30000);
    await fails(post(student, "request", 1000), /OPEN_REQUEST_EXISTS/);
    await fails(apply(alumni, id, 30001), /INVALID_AMOUNT/);
    const m = await apply(alumni, id, 20000);
    await fails(apply(alumni, id, 20000), /DUPLICATE_APPLICATION/);
    await user(student, "close_post", { p_post_id: id });
    assert.equal((await match(m)).status, "cancelled");
    await fails(
      user(alumni, "create_post", { p_kind: "offer", p_region: null, p_transport: [], p_amount: 1000, p_slots: 1, p_message: "010101-3123456" }),
      /INVALID_INPUT/,
    );
  },

  "신고 접수와 관리자 처리, 송금된 건은 강제 취소 불가": async () => {
    const m = await confirmed(10000);
    const report = { p_target_type: "match", p_target_id: m.id, p_reason: "payment", p_detail: "연락이 없어요" };
    await user(m.student, "create_report", report);
    await fails(user(m.student, "create_report", report), /DUPLICATE_REPORT/);
    await fails(user(await member("student"), "create_report", report), /FORBIDDEN/);
    await submit(m, 10000);
    await root("update public.matches set proof_submitted_at = now() - interval '49 hours' where id = $1", [m.id]);
    const [{ admin_dashboard: d }] = await admin("admin_dashboard");
    assert.equal(d.committed_total, 10000);
    assert.equal(d.matches[0].delayed, true);
    assert.equal(d.reports.length, 1);
    assert.ok(!/김건국|konkuk|12345678901234/.test(JSON.stringify(d)), "관리자 화면에 개인정보가 없어야 한다");
    await admin("admin_cancel_match", { p_match_id: m.id });
    assert.equal(await total(), 0);
    assert.equal((await root("select * from public.match_payouts")).length, 0);
    const paid = await confirmed(5000);
    await submit(paid, 5000);
    await user(paid.alumni, "mark_paid", { p_match_id: paid.id });
    await fails(admin("admin_cancel_match", { p_match_id: paid.id }), /BAD_STATE/);
  },

  "파기: 개인정보·계좌 삭제, 익명 장부는 유지·변경 불가": async () => {
    const m = await confirmed(10000);
    await submit(m, 8000);
    if (Date.now() < Date.parse("2027-02-01T00:00:00+09:00")) {
      await fails(admin("purge_personal_data"), /RETENTION_NOT_OVER/);
    }
    const before = await root("select * from public.audit_log");
    await admin("purge_personal_data", { p_force: true });
    const [p] = await root(`select count(*)::int as n from public.profiles
      where coalesce(email, name, student_no, department) is not null`);
    assert.equal(p.n, 0);
    assert.equal((await root("select * from public.match_payouts")).length, 0);
    await root("delete from auth.users");
    assert.deepEqual(await root("select * from public.audit_log"), before);
    assert.equal(await total(), 8000);
    await fails(root("delete from public.audit_log"), /APPEND_ONLY/);
    await fails(root("update public.audit_log set amount = 1"), /APPEND_ONLY/);
  },

  "메일 발송 기록: service_role만 읽고 추가, 회원은 접근 불가": async () => {
    const m = await confirmed(10000);
    const add = "insert into public.email_log (match_id, kind) values ($1, $2)";
    await as("service_role", null, add, [m.id, "proof_request"]);
    assert.equal((await as("service_role", null, "select * from public.email_log")).length, 1);
    await fails(as("service_role", null, add, [m.id, "etc"]), /check constraint/);
    await fails(as("service_role", null, "delete from public.email_log"), /permission denied/);
    for (const [role, uid] of [["authenticated", m.student], ["anon", null]]) {
      await fails(as(role, uid, "select * from public.email_log"), /permission denied/);
      await fails(as(role, uid, add, [m.id, "proof_request"]), /permission denied/);
    }
  },

  "졸업생 완전 익명: 매칭 전후 모두 재학생에게 이름(성 포함) 비노출": async () => {
    const hidden = (rows) => assert.ok(!/김/.test(JSON.stringify(rows)), JSON.stringify(rows));
    const mine = async (uid, id) => (await user(uid, "my_matches")).find((m) => m.id === id);

    // 요청 글에 익명으로 신청
    const [s1, a1, a2] = [await member("student"), await member("alumni"), await member("alumni")];
    const req = await post(s1, "request", 30000);
    const [m1] = await user(a1, "apply_to_post", { p_post_id: req, p_amount: 30000, p_anonymous: true });
    const m2 = await apply(a2, req); // 고르지 않으면 지금까지와 같다
    const id1 = m1.apply_to_post;
    assert.equal((await mine(s1, id1)).counterpart_name, "익명");
    assert.equal((await mine(s1, m2)).counterpart_name, "김OO");
    await confirm(s1, id1);
    for (const status of ["confirmed", "proof_submitted", "paid", "completed", "cancelled"]) {
      await root("update public.matches set status = $1 where id = $2", [status, id1]);
      const row = await mine(s1, id1);
      assert.equal(row.counterpart_name, "익명", status);
      assert.equal(row.counterpart_year, "26");
      hidden(row);
    }
    await root("update public.matches set status = 'confirmed' where id = $1", [id1]);
    // 졸업생은 재학생 이름을 그대로 본다.
    assert.equal((await mine(a1, id1)).counterpart_name, "김건국");
    assert.equal((await mine(a1, id1)).anonymous, true);

    // 익명 제안 글: 게시판·상세·매칭 모두 익명, 신청한 재학생이 값을 바꿀 수 없다.
    const [s2, a3] = [await member("student"), await member("alumni")];
    const [o] = await user(a3, "create_post", {
      p_kind: "offer", p_region: null, p_transport: [], p_amount: 20000, p_slots: 2,
      p_message: null, p_anonymous: true,
    });
    const card = (await user(s2, "get_post", { p_post_id: o.create_post }))[0];
    assert.equal(card.author_name, "익명");
    hidden(card);
    hidden(await user(s2, "list_posts", { p_kind: "offer" }));
    const [m3] = await user(s2, "apply_to_post", { p_post_id: o.create_post, p_anonymous: false });
    await confirm(a3, m3.apply_to_post);
    assert.equal((await mine(s2, m3.apply_to_post)).counterpart_name, "익명");
    // 직접 조회로도 졸업생 프로필은 볼 수 없다.
    assert.equal((await as("authenticated", s2, "select * from public.profiles where id = $1", [a3])).length, 0);

    // 재학생 요청 글은 익명으로 만들어지지 않는다.
    const s3 = await member("student");
    const [r] = await user(s3, "create_post", {
      p_kind: "request", p_region: "부산", p_transport: ["기차"], p_amount: 1000, p_slots: 1,
      p_message: null, p_anonymous: true,
    });
    assert.equal((await user(a3, "get_post", { p_post_id: r.create_post }))[0].author_name, "김OO");
  },

  "지원 받기: 실비를 채우는 가장 가까운 제안, 없으면 가장 큰 제안과 바로 확정": async () => {
    const receive = async (uid, amount) =>
      match((await user(uid, "receive_support", { p_amount: amount }))[0].receive_support);
    const offers = {};
    for (const amount of [10000, 30000, 40000]) offers[amount] = await autoOffer(await member("alumni"), amount);

    const a = await receive(await member("student"), 25000);
    assert.deepEqual([a.post_id, a.amount, a.status], [offers[30000], 25000, "confirmed"]);
    assert.ok(a.confirmed_at);
    assert.equal(await slotsLeft(offers[30000]), 0);
    // 한도를 넘는 실비도 받되 5만 원으로 보고, 채울 글이 없으면 가장 큰 글의 금액까지만 확정한다.
    const b = await receive(await member("student"), 70000);
    assert.deepEqual([b.post_id, b.amount], [offers[40000], 40000]);
    const c = await receive(await member("student"), 10000);
    assert.deepEqual([c.post_id, c.amount], [offers[10000], 10000]);
    await fails(receive(await member("student"), 10000), /NO_OFFER/);
    assert.equal(await total(), 75000);
    const log = await root("select action, amount, committed_total_after as t from public.audit_log order by id");
    assert.deepEqual(log.at(-1), { action: "confirmed", amount: 10000, t: 75000 });

    // 확정 뒤에는 기존 증빙 단계로 그대로 이어진다.
    await submit({ student: c.student_id, id: c.id }, 7000);
    assert.equal(await total(), 72000);
  },

  "지원 받기: 내 요청 글과 대기 신청 정리, 두 번째는 거부": async () => {
    const [alumni, student] = [await member("alumni"), await member("student")];
    const offer = await autoOffer(alumni, 20000, 2);
    // 같은 제안 글에 이미 대기 신청이 있어도 확정된다.
    const pending = await apply(student, offer);
    await user(student, "receive_support", { p_amount: 20000 });
    assert.equal((await match(pending)).status, "cancelled");
    assert.equal(await slotsLeft(offer), 1);
    await fails(user(student, "receive_support", { p_amount: 1000 }), /STUDENT_ALREADY_MATCHED/);

    const other = await member("student");
    const request = await post(other, "request", 20000);
    const received = await apply(await member("alumni"), request);
    await user(other, "receive_support", { p_amount: 20000 });
    assert.equal((await match(received)).status, "cancelled");
    assert.equal((await root("select status from public.posts where id = $1", [request]))[0].status, "closed");

    // 실패하면 요청 글과 대기 신청은 그대로 남는다.
    const last = await member("student");
    const kept = await post(last, "request", 20000);
    await fails(user(last, "receive_support", { p_amount: 20000 }), /NO_OFFER/);
    assert.equal((await root("select status from public.posts where id = $1", [kept]))[0].status, "open");
  },

  "지원 받기: 제외할 제안 글, 대기 신청이 찬 글은 뒤로": async () => {
    const student = await member("student");
    const receive = async (uid) =>
      (await match((await user(uid, "receive_support", { p_amount: 10000 }))[0].receive_support)).post_id;
    const [rejecter, canceller, reported, closed] = [
      await member("alumni"), await member("alumni"), await member("alumni"), await member("alumni")];
    const no = await autoOffer(rejecter, 10000);
    await user(rejecter, "reject_application", { p_match_id: await apply(student, no) });
    const gone = await autoOffer(canceller, 10000);
    const m = await apply(student, gone);
    await confirm(canceller, m);
    await user(canceller, "cancel_match", { p_match_id: m });
    await user(student, "create_report", {
      p_target_type: "post", p_target_id: await autoOffer(reported, 10000), p_reason: "fake", p_detail: null });
    await user(closed, "close_post", { p_post_id: await autoOffer(closed, 10000) });
    await fails(receive(student), /NO_OFFER/);

    // 나와 관계없는 거절·취소는 다른 재학생에게 영향을 주지 않는다.
    // 두 글 중 대기 신청으로 이미 찰 글은 뒤로 밀린다.
    await apply(await member("student"), no);
    assert.equal(await receive(await member("student")), gone);
    assert.equal(await receive(await member("student")), no);
  },

  "지원 받기: 역할·금액·마감·한도·권한 검사, 익명 유지": async () => {
    const [alumni, student] = [await member("alumni"), await member("student")];
    const [made] = await user(alumni, "create_post", {
      p_kind: "offer", p_region: null, p_transport: [], p_amount: 30000, p_slots: 5,
      p_message: null, p_anonymous: true });
    await autoAccept(alumni, made.create_post);
    const receive = (uid, amount = 30000) => user(uid, "receive_support", { p_amount: amount });
    await fails(receive(alumni), /ROLE_MISMATCH/);
    for (const bad of [0, -1, null]) await fails(receive(student, bad), /INVALID_AMOUNT/);
    await fails(call("anon", null, "receive_support", { p_amount: 1 }), /permission denied/);
    await admin("admin_set_paused", { p_paused: true });
    await fails(receive(student), /PAUSED/);
    await admin("admin_set_paused", { p_paused: false });
    await root("update public.app_settings set cap_total = 29999");
    await fails(receive(student), /CAP_TOTAL_REACHED/);
    await root("update public.app_settings set cap_total = 30000");
    await receive(student);
    assert.equal(await total(), 30000);
    assert.equal((await user(student, "my_matches"))[0].counterpart_name, "익명");
    await root("update public.app_settings set cap_total = 9000000, match_deadline = now() - interval '1 second'");
    await fails(receive(await member("student")), /MATCH_DEADLINE_PASSED/);
  },

  "자동 수락: 기본은 꺼짐, 켠 글만 매칭되고 작성자만 바꿀 수 있음": async () => {
    const [alumni, other] = [await member("alumni"), await member("alumni")];
    const off = await post(alumni, "offer", 30000, 3);
    const receive = async (uid) =>
      (await match((await user(uid, "receive_support", { p_amount: 30000 }))[0].receive_support)).post_id;
    await fails(receive(await member("student")), /NO_OFFER/);

    // 금액이 딱 맞아도 꺼진 글 대신 켠 글과 매칭한다.
    const on = await autoOffer(other, 10000, 3);
    assert.equal(await receive(await member("student")), on);
    await autoAccept(other, on, false);
    await fails(receive(await member("student")), /NO_OFFER/);
    await autoAccept(alumni, off);
    assert.equal(await receive(await member("student")), off);

    // 켠 글이라도 글을 보고 보낸 신청은 작성자가 수락할 때까지 대기한다.
    assert.equal((await match(await apply(await member("student"), off))).status, "pending");

    await fails(autoAccept(other, off, false), /FORBIDDEN/);
    await fails(autoAccept(alumni, off, null), /INVALID_INPUT/);
    const student = await member("student");
    await fails(autoAccept(student, await post(student, "request", 1000)), /FORBIDDEN/);
    await fails(call("anon", null, "set_auto_accept", { p_post_id: off, p_on: true }), /permission denied/);
    await user(alumni, "close_post", { p_post_id: off });
    await fails(autoAccept(alumni, off), /POST_CLOSED/);
    // 화면에서 작성자 본인만 설정을 읽는다.
    const read = (uid) => as("authenticated", uid, "select auto_accept from public.posts where id = $1", [off]);
    assert.deepEqual(await read(alumni), [{ auto_accept: true }]);
    assert.deepEqual(await read(student), []);
  },

  "현황 집계: 누적은 committed_total과 같고, 신청 가능은 열린 제안 글만": async () => {
    assert.deepEqual(await stats(), [0, 0, 0, 0]);
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 30000, 5);
    await post(await member("alumni"), "offer", 10000, 2);
    const closed = await member("alumni");
    await user(closed, "close_post", { p_post_id: await post(closed, "offer", 50000, 20) });
    await post(await member("student"), "request", 40000); // 요청 글은 세지 않는다
    assert.deepEqual(await stats(), [0, 0, 7, 170000]);

    // 신청만으로는 줄지 않고, 확정되면 누적과 자리에 반영된다.
    const student = await member("student");
    const id = await apply(student, offer);
    assert.deepEqual(await stats(), [0, 0, 7, 170000]);
    await confirm(alumni, id);
    assert.deepEqual(await stats(), [30000, 1, 6, 140000]);
    // 확정 이후 어느 단계든 누적에 남고, 실제 사용액이 적으면 committed_total처럼 그 금액으로 센다.
    await submit({ student, id }, 12000);
    for (const status of ["proof_submitted", "paid", "completed"]) {
      await root("update public.matches set status = $1 where id = $2", [status, id]);
      assert.deepEqual(await stats(), [12000, 1, 6, 140000], status);
      assert.equal((await stats())[0], await total());
    }
    // 1인 한도를 낮추면 그보다 큰 금액의 글에는 신청할 수 없으므로 세지 않는다.
    await root("update public.app_settings set cap_per_person = 20000");
    assert.deepEqual(await stats(), [12000, 1, 2, 20000]);
  },

  "현황 집계: 신청 가능 금액은 남은 총 한도까지만": async () => {
    await confirmed(50000);
    await post(await member("alumni"), "offer", 50000, 20);
    assert.deepEqual(await stats(), [50000, 1, 20, 1000000]);
    await root("update public.app_settings set cap_total = 120000");
    assert.deepEqual(await stats(), [50000, 1, 20, 70000]);
    await root("update public.app_settings set cap_total = 50001");
    assert.deepEqual(await stats(), [50000, 1, 20, 1]);
  },

  "현황 집계: 일시중지·마감 시각·한도 도달이면 신청 가능은 0, 만료된 매칭은 누적에서 빠짐": async () => {
    await confirmed(50000);
    await post(await member("alumni"), "offer", 10000, 3);
    assert.deepEqual(await stats(), [50000, 1, 3, 30000]);
    await admin("admin_set_paused", { p_paused: true });
    assert.deepEqual(await stats(), [50000, 1, 0, 0]);
    await admin("admin_set_paused", { p_paused: false });
    await root("update public.app_settings set cap_total = 50000");
    assert.deepEqual(await stats(), [50000, 1, 0, 0]);
    // 누적보다 한도를 낮게 잡아도 음수가 나오지 않는다.
    await root("update public.app_settings set cap_total = 40000");
    assert.deepEqual(await stats(), [50000, 1, 0, 0]);
    await root("update public.app_settings set cap_total = 9000000, match_deadline = now() - interval '1 second'");
    assert.deepEqual(await stats(), [50000, 1, 0, 0]);
    await root("update public.app_settings set proof_deadline = now() - interval '1 second'");
    assert.deepEqual(await stats(), [0, 0, 0, 0]);
  },

  "비로그인은 현황 합계만 조회, 매칭 완료 목록은 회원만": async () => {
    await confirmed(10000);
    const [row] = await call("anon", null, "public_stats");
    assert.deepEqual(Object.keys(row), ["matched_amount", "matched_count", "open_slots", "open_amount"]);
    assert.ok(Object.values(row).every(Number.isInteger));
    await fails(call("anon", null, "list_matched_posts"), /permission denied/);
    await fails(call("anon", null, "committed_total"), /permission denied/);
    await fails(user(await authUser("y@konkuk.ac.kr", "otp"), "list_matched_posts"), /NOT_ONBOARDED/);
    const locked = await member("student");
    methods.set(locked, "password");
    await fails(user(locked, "list_matched_posts"), /LOGIN_METHOD_NOT_ALLOWED/);
  },

  "매칭 완료 목록: 신청할 수 없고 그 글에서 확정된 매칭이 있는 글만": async () => {
    const viewer = await member("student");
    const ids = async () => (await matched(viewer)).map((p) => p.id).sort();

    // 매칭된 요청 글은 들어간다. 진행 단계가 달라도 카드 내용은 같다.
    const m = await confirmed(10000);
    const [card] = await matched(viewer);
    assert.deepEqual([card.id, card.available, card.matched_count], [m.postId, false, 1]);
    for (const status of ["proof_submitted", "paid", "completed"]) {
      await root("update public.matches set status = $1, final_amount = 7777 where id = $2", [status, m.id]);
      assert.deepEqual(await matched(viewer), [card], status);
    }

    // 자리가 남은 제안 글은 게시판에만, 다 차거나 작성자가 마감하면 매칭 완료에만 보인다.
    const alumni = await member("alumni");
    const full = await post(alumni, "offer", 10000, 2);
    const early = await post(alumni, "offer", 20000, 5);
    for (const offer of [full, early]) await confirm(alumni, await apply(await member("student"), offer));
    assert.deepEqual(await ids(), [m.postId]);
    await confirm(alumni, await apply(await member("student"), full));
    await user(alumni, "close_post", { p_post_id: early });
    assert.deepEqual(await ids(), [m.postId, full, early].sort());
    assert.equal((await user(viewer, "list_posts", { p_kind: "offer" })).length, 0);
    const counts = Object.fromEntries((await matched(viewer)).map((p) => [p.id, p.matched_count]));
    assert.deepEqual([counts[full], counts[early]], [2, 1]);

    // 매칭 없이 마감한 글, 대기·거절·취소·만료뿐인 글은 들어가지 않는다.
    const empty = await post(alumni, "offer", 10000, 1);
    const pending = await apply(await member("student"), empty);
    await user(alumni, "close_post", { p_post_id: empty });
    for (const status of ["pending", "rejected", "cancelled", "expired"]) {
      await root("update public.matches set status = $1 where id = $2", [status, pending]);
      assert.ok(!(await ids()).includes(empty), status);
    }
    // 다른 글에서 매칭돼 닫힌 요청 글은 그 글의 매칭이 아니므로 제외한다.
    const elsewhere = await member("student");
    const own = await post(elsewhere, "request", 10000);
    const other = await post(alumni, "offer", 10000, 1);
    await root(
      `insert into public.matches (post_id, student_id, alumni_id, initiated_by, amount, status)
       values ($1, $2, $3, $2, 10000, 'confirmed')`, [other, elsewhere, alumni]);
    assert.equal((await user(viewer, "get_post", { p_post_id: own }))[0].available, false);
    assert.ok(!(await ids()).includes(own));

    // 증빙 기한이 지나 만료되면 바로 빠진다.
    await root("update public.app_settings set proof_deadline = now() - interval '1 second'");
    assert.deepEqual(await ids(), [m.postId]);
  },

  "매칭 완료 목록: 관리자가 내린 글, 미처리 신고, 파기·탈퇴 회원의 글 제외": async () => {
    const viewer = await member("alumni");
    const ids = async () => (await matched(viewer)).map((p) => p.id);
    const [kept, removed, reported, purged, left] = [
      await confirmed(1000), await confirmed(2000), await confirmed(3000),
      await confirmed(4000), await confirmed(5000)];
    assert.equal((await ids()).length, 5);

    await admin("admin_close_post", { p_post_id: removed.postId });
    assert.ok(!(await ids()).includes(removed.postId));
    // 작성자가 마감한 글은 관리자가 내린 글로 기록되지 않는다.
    await user(kept.student, "close_post", { p_post_id: kept.postId });
    const flags = await root("select closed_by_admin from public.posts where id = any ($1) order by amount",
      [[kept.postId, removed.postId]]);
    assert.deepEqual(flags.map((f) => f.closed_by_admin), [false, true]);

    await user(viewer, "create_report", {
      p_target_type: "post", p_target_id: reported.postId, p_reason: "fake", p_detail: null });
    assert.ok(!(await ids()).includes(reported.postId));
    await root("update public.reports set status = 'resolved'");
    assert.ok((await ids()).includes(reported.postId));

    await root("update public.profiles set purged_at = now() where id = $1", [purged.student]);
    await root("delete from auth.users where id = $1", [left.student]);
    assert.deepEqual((await ids()).sort(), [kept.postId, reported.postId].sort());
  },

  "매칭 완료 목록: 최신순 페이지, 글 하나만 확인": async () => {
    const viewer = await member("student");
    const made = [];
    for (let i = 0; i < 3; i++) {
      const m = await confirmed(1000);
      await root("update public.posts set created_at = now() - make_interval(hours => $1) where id = $2",
        [3 - i, m.postId]);
      made.unshift(m.postId);
    }
    const page = async (args) => (await matched(viewer, args)).map((p) => p.id);
    assert.deepEqual(await page({}), made);
    assert.deepEqual(await page({ p_limit: 2, p_offset: 0 }), made.slice(0, 2));
    assert.deepEqual(await page({ p_limit: 2, p_offset: 2 }), made.slice(2));
    assert.deepEqual(await page({ p_post_id: made[1] }), [made[1]]);
    const open = await post(await member("alumni"), "offer", 1000);
    assert.deepEqual(await page({ p_post_id: open }), []);
  },

  "매칭 완료 목록: 이름은 마스킹·익명 그대로, 상대·송금액·상태 비노출": async () => {
    const viewer = await member("student");
    const [alumni, student] = [await member("alumni"), await member("student")];
    await root("update public.profiles set name = '박졸업' where id = $1", [alumni]);
    await root("update public.profiles set name = '최재학' where id = $1", [student]);
    const [o] = await user(alumni, "create_post", {
      p_kind: "offer", p_region: null, p_transport: [], p_amount: 20000, p_slots: 1,
      p_message: null, p_anonymous: true,
    });
    const id = await apply(student, o.create_post);
    await confirm(alumni, id);
    await submit({ student, id }, 12345);

    const m = await confirmed(30000);
    const rows = await matched(viewer);
    const anonymous = rows.find((p) => p.id === o.create_post);
    assert.equal(anonymous.author_name, "익명");
    assert.equal(rows.find((p) => p.id === m.postId).author_name, "김OO");
    const text = JSON.stringify(rows);
    for (const secret of ["박", "최", "김건국", "12345", alumni, student, id, m.id, m.alumni, m.student,
      "confirmed", "proof_submitted", "국민은행"]) {
      assert.ok(!text.includes(secret), secret);
    }
    // 열이 늘어나면 공개해도 되는 값인지 다시 확인하도록 목록을 고정한다.
    assert.deepEqual(Object.keys(anonymous), [
      "id", "kind", "region", "transport", "amount", "slots", "slots_left", "message", "created_at",
      "author_name", "author_year", "author_school", "is_mine", "available", "matched_count"]);
  },

  "졸업생 가입·새 제안 닫기: 그 둘만 막고 나머지는 그대로": async () => {
    const [alumni, s1, s2] = [await member("alumni"), await member("student"), await member("student")];
    const offer = await post(alumni, "offer", 20000, 2);
    const flag = async () => (await call("anon", null, "alumni_intake_paused"))[0].alumni_intake_paused;
    assert.equal(await flag(), false);
    for (const role of ["anon", "authenticated"]) {
      await fails(call(role, role === "anon" ? null : alumni, "admin_set_alumni_intake", { p_paused: true }), /permission denied/);
    }
    await admin("admin_set_alumni_intake", { p_paused: true });
    assert.equal(await flag(), true);

    await fails(member("alumni"), /ALUMNI_JOIN_PAUSED/);
    await fails(post(alumni, "offer", 1000), /OFFER_PAUSED/);
    // 재학생 가입과 요청 글, 기존 졸업생의 신청, 이미 올라온 제안은 계속된다.
    const s3 = await member("student");
    const req = await post(s3, "request", 10000);
    await confirm(s3, await apply(alumni, req));
    await confirm(alumni, await apply(s1, offer));
    assert.equal(await total(), 30000);

    await admin("admin_set_alumni_intake", { p_paused: false });
    await post(await member("alumni"), "offer", 1000);
    await confirm(alumni, await apply(s2, offer));
  },

  "택시 1) 21:59:59에는 모두 막히고 링크가 null, 22:00:00에 열린다": async () => {
    const [host, guest, alumni] = [await member("student"), await member("student"), await member("alumni")];
    await taxi("openchat_url = 'https://open.kakao.com/o/abc123'");
    const waiting = await asking(10000);
    const id = await ride(host);
    const [early, onTime] = ["1 second", "0 seconds"];
    const at = (when, uid, fn, args) => call("authenticated", uid, fn, args, when);
    const state = async (when, role, uid) => (await call(role, uid, "taxi_state", {}, when))[0];

    for (const [role, uid] of [["anon", null], ["authenticated", guest], ["authenticated", alumni]]) {
      const before = await state(early, role, uid);
      assert.equal(before.phase, "before");
      assert.equal(before.openchat_url, null);
      assert.equal(before.open_at - before.server_now, 1000);
      assert.equal((await state(onTime, role, uid)).phase, "open");
    }
    await fails(at(early, guest, "create_ride", rideArgs()), /TAXI_NOT_OPEN/);
    await fails(at(early, guest, "join_ride", { p_ride_id: id, p_agreed: true }), /TAXI_NOT_OPEN/);
    await fails(at(early, host, "request_ride_support", { p_ride_id: id }), /TAXI_NOT_OPEN/);
    await fails(at(early, alumni, "support_ride_request", { p_post_id: (await taxiPost(waiting.student)).id }), /TAXI_NOT_OPEN/);
    assert.equal((await at(early, guest, "list_rides")).length, 0);
    assert.equal((await at(early, guest, "get_ride", { p_ride_id: id })).length, 0);
    assert.equal((await at(early, alumni, "list_ride_requests")).length, 0);

    await at(onTime, guest, "create_ride", rideArgs());
    await at(onTime, guest, "join_ride", { p_ride_id: id, p_agreed: true });
    assert.equal((await at(onTime, guest, "list_rides")).length, 2);
    assert.equal((await at(onTime, alumni, "list_ride_requests")).length, 1);
    assert.equal((await state(onTime, "authenticated", guest)).openchat_url, "https://open.kakao.com/o/abc123");

    // 닫힌 뒤: 새 방·참여·목록은 막히고, 멤버는 방을 보고 지원도 신청할 수 있다.
    await taxi("taxi_open_at = now() - interval '2 hours', taxi_close_at = now()");
    assert.equal((await user(guest, "taxi_state"))[0].phase, "after");
    assert.equal((await user(guest, "taxi_state"))[0].openchat_url, null);
    await fails(ride(guest), /TAXI_CLOSED/);
    await fails(join(guest, id), /TAXI_CLOSED/);
    assert.equal((await rides(guest)).length, 0);
    assert.equal(await getRide(guest, id), undefined);
    assert.equal((await getRide(host, id)).members.length, 1);
    assert.equal(await ask(host, id), "waiting");
    // 끄면 시각과 관계없이 off이고 신청도 막힌다.
    await taxi("taxi_enabled = false, taxi_close_at = now() + interval '1 hour'");
    assert.equal((await user(guest, "taxi_state"))[0].phase, "off");
    assert.equal((await requests(alumni)).length, 0);
    await fails(ride(guest), /TAXI_CLOSED/);
  },

  "택시 2) 비회원·졸업생에게 방과 채팅이 보이지 않고, 비회원에게 링크가 나가지 않는다": async () => {
    await taxi("openchat_url = 'https://open.kakao.com/o/abc123'");
    const [host, alumni] = [await member("student"), await member("alumni")];
    const id = await ride(host);
    await say(host, id, "안녕하세요");
    const reads = [["list_rides", {}], ["get_ride", { p_ride_id: id }], ["list_ride_messages", { p_ride_id: id }]];
    for (const [fn, args] of reads) {
      await fails(call("anon", null, fn, args), /permission denied/);
      await fails(user(alumni, fn, args), /ROLE_MISMATCH/);
      await fails(user(await authUser(`x${++seq}@konkuk.ac.kr`, "otp"), fn, args), /NOT_ONBOARDED/);
    }
    for (const attempt of [ride(alumni), join(alumni, id), say(alumni, id, "안녕하세요"), ask(alumni, id)]) {
      await fails(attempt, /ROLE_MISMATCH/);
    }
    assert.equal((await user(alumni, "my_ride"))[0].my_ride, null);

    const link = async (role, uid) => (await call(role, uid, "taxi_state"))[0].openchat_url;
    assert.equal(await link("anon", null), null);
    assert.equal(await link("authenticated", await authUser("fresh@konkuk.ac.kr", "otp")), null);
    assert.ok(await link("authenticated", alumni));
    methods.set(alumni, "password");
    assert.equal(await link("authenticated", alumni), null);
    for (const url of ["http://open.kakao.com/o/a", "https://evil.com/open.kakao.com/", "https://open.kakao.com/o/a\"onclick", ""]) {
      await fails(taxi(`openchat_url = '${url}'`), /app_settings_openchat_url/);
    }
  },

  "택시 3) 정원 4명, 한 사람 한 방, 방장 승계, 마지막 사람이 나가면 없어진다": async () => {
    const [a, b, c, d, e] = await Promise.all(Array.from({ length: 5 }, () => member("student")));
    const id = await ride(a, { p_companion: "women", p_memo: "  조용히 가요 " });
    await fails(join(b, id, false), /RIDE_CONSENT_REQUIRED/);
    await fails(ride(b, { p_agreed: null }), /RIDE_CONSENT_REQUIRED/);
    for (const s of [b, c, d]) await join(s, id);
    await fails(join(e, id), /RIDE_FULL/);
    await join(b, id); // 이미 들어가 있으면 그대로 둔다
    const seen = await getRide(a, id);
    assert.deepEqual([seen.member_count, seen.members.length, seen.is_host, seen.companion, seen.memo],
      [4, 4, true, "women", "조용히 가요"]);

    const other = await ride(e);
    await fails(join(a, other), /ALREADY_IN_RIDE/);
    await fails(ride(a), /ALREADY_IN_RIDE/);
    // 함수를 우회해도 유니크 인덱스가 막는다.
    await fails(root("insert into public.ride_members (ride_id, student_id, agreed_at) values ($1, $2, now())",
      [other, a]), /ride_members_one_ride/);

    await fails(user(b, "update_ride", { p_ride_id: id, p_est_fare: 20000 }), /FORBIDDEN/);
    await leave(a, id);
    await fails(leave(a, id), /NOT_RIDE_MEMBER/);
    assert.equal((await getRide(b, id)).is_host, true);
    assert.deepEqual((await getRide(c, id)).members.map((m) => [m.is_host, m.is_me]),
      [[true, false], [false, true], [false, false]]);
    await user(b, "update_ride", { p_ride_id: id, p_est_fare: 20000, p_depart_at: inMinutes(60), p_open: false });
    assert.deepEqual([(await getRide(b, id)).est_fare, (await getRide(b, id)).status], [20000, "closed"]);
    await fails(join(a, id), /RIDE_CLOSED/);
    await user(b, "update_ride", { p_ride_id: id, p_open: true });
    // 다시 들어오면 맨 뒤 순서가 되고 기록은 새 행으로 남는다.
    await join(a, id);
    const rows = await root("select left_at from public.ride_members where ride_id = $1 and student_id = $2 order by id", [id, a]);
    assert.deepEqual(rows.map((r) => r.left_at === null), [false, true]);

    // 계정이 삭제돼도 방장이 비지 않는다.
    await root("delete from auth.users where id = $1", [b]);
    assert.equal((await getRide(c, id)).is_host, true);
    for (const s of [c, d, a]) await leave(s, id);
    const [gone] = await root("select status from public.rides where id = $1", [id]);
    assert.equal(gone.status, "cancelled");
    assert.equal(await getRide(a, id), undefined);
    await fails(join(a, id), /RIDE_GONE/);
    assert.ok(!(await rides(e)).some((r) => r.id === id));
  },

  "택시: 방 입력값과 출발 시각 범위": async () => {
    const s = await member("student");
    for (const over of [
      { p_region: "평양" }, { p_region: null }, { p_area: "역" }, { p_area: "  " }, { p_area: null },
      { p_area: "가".repeat(31) }, { p_est_fare: 999 }, { p_est_fare: 300001 }, { p_est_fare: null },
      { p_memo: "가".repeat(101) }, { p_memo: "010101-3123456" }, { p_area: "010101-3123456" }, { p_companion: "etc" },
    ]) await fails(ride(s, over), /INVALID_INPUT/);
    for (const at of [inMinutes(-11), inMinutes(7 * 60 + 1), null]) {
      await fails(ride(s, { p_depart_at: at }), /INVALID_DEPART_AT/);
    }
    const id = await ride(s, { p_depart_at: inMinutes(-9) });
    // 이미 지난 출발 시각을 그대로 두고 요금만 고칠 수 있다.
    const [{ depart_at }] = await root(
      "update public.rides set depart_at = now() - interval '50 minutes' where id = $1 returning depart_at::text", [id]);
    await user(s, "update_ride", { p_ride_id: id, p_est_fare: 25000, p_depart_at: depart_at, p_open: true });
    await fails(user(s, "update_ride", { p_ride_id: id, p_depart_at: inMinutes(-20) }), /INVALID_DEPART_AT/);
    await fails(user(s, "update_ride", { p_ride_id: id, p_est_fare: 10 }), /INVALID_INPUT/);
  },

  "택시 4) 자동 수락이 꺼진 제안에는 확정되지 않고, 켜면 오래된 신청부터 연결된다": async () => {
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 50000, 2);
    const waiting = [];
    for (let i = 0; i < 3; i++) waiting.push(await asking(20000));
    assert.deepEqual(waiting.map((w) => w.result), ["waiting", "waiting", "waiting"]);
    assert.equal(await total(), 0);
    assert.equal((await root("select * from public.matches")).length, 0);

    // 남의 글, 재학생, 요청 글에는 켤 수 없다.
    await fails(auto(await member("alumni"), offer), /FORBIDDEN/);
    await fails(auto(waiting[0].student, (await taxiPost(waiting[0].student)).id), /FORBIDDEN/);
    await fails(root("update public.posts set taxi_auto_accept = true where kind = 'request'"), /posts_auto_accept_offer_only/);

    // 여는 시각 전에도 켤 수 있지만 아무것도 확정되지 않는다.
    await taxi("taxi_open_at = now() + interval '1 hour'");
    await auto(alumni, offer);
    assert.equal(await total(), 0);
    await auto(alumni, offer, false);
    await taxi("taxi_open_at = now() - interval '1 hour'");

    await auto(alumni, offer);
    assert.ok(await activeMatch(waiting[0].student));
    assert.ok(await activeMatch(waiting[1].student));
    assert.equal(await activeMatch(waiting[2].student), undefined);
    assert.equal(await slotsLeft(offer), 0);
    // 꺼 두면 자리가 있어도 다시 확정되지 않는다.
    const more = await post(alumni, "offer", 50000, 5);
    await auto(alumni, more);
    assert.ok(await activeMatch(waiting[2].student));
    await auto(alumni, more, false);
    assert.equal((await asking(20000)).result, "waiting");
    assert.equal(await slotsLeft(more), 4);
  },

  "택시 5) 1인 몫 이상 중 가장 작은 제안, 매칭 금액은 1인 몫, 자리는 1만 줄어든다": async () => {
    const [big, exact, small] = await Promise.all([member("alumni"), member("alumni"), member("alumni")]);
    const [p50, p10, p9] = [
      await post(big, "offer", 50000, 3), await post(exact, "offer", 10100, 3), await post(small, "offer", 10000, 3)];
    const [later] = [await post(await member("alumni"), "offer", 10100, 3)];
    await root("update public.posts set taxi_auto_accept = true where kind = 'offer'");
    await root("update public.posts set anonymous = true where id = $1", [p10]);

    // 30,100원을 3명이 나누면 10,033.3원이고 100원 단위로 올려 10,100원이다.
    const [a, b, c] = await Promise.all([member("student"), member("student"), member("student")]);
    const id = await ride(a, { p_est_fare: 30100 });
    await join(b, id);
    await join(c, id);
    assert.equal((await getRide(b, id)).support_amount, 10100);
    const before = await stats();
    assert.equal(await ask(b, id), "matched");
    const m = await activeMatch(b);
    assert.deepEqual([m.post_id, m.alumni_id, m.amount, m.initiated_by, m.anonymous, m.ride_id, m.status],
      [p10, exact, 10100, b, true, id, "confirmed"]);
    assert.ok(m.confirmed_at);
    assert.deepEqual([await slotsLeft(p50), await slotsLeft(p10), await slotsLeft(p9), await slotsLeft(later)], [3, 2, 3, 3]);
    assert.equal((await taxiPost(b)).status, "closed");
    const after = await stats();
    assert.deepEqual([after[0] - before[0], after[1] - before[1], before[2] - after[2]], [10100, 1, 1]);
    const [log] = await root("select * from public.audit_log order by id desc limit 1");
    assert.deepEqual([log.match_id, log.action, log.amount, log.committed_total_after], [m.id, "confirmed", 10100, 10100]);

    // 신청 뒤 요금이나 인원이 바뀌어도 신청 금액은 그대로다. 1인 한도를 넘으면 한도까지만.
    assert.equal((await asking(300000)).result, "matched");
    assert.equal(await total(), 60100);
    // 기존 흐름과 같은 증빙·송금 단계를 그대로 탄다.
    await submit({ student: b, id: m.id }, 9000);
    await user(exact, "mark_paid", { p_match_id: m.id });
    await user(b, "confirm_received", { p_match_id: m.id });
    assert.equal(await total(), 59000);
  },

  "택시 5-1) 신청 금액은 고정되고, 게시판 신청과 서로 막지 않는다": async () => {
    const [s, friend, alumni] = [await member("student"), await member("student"), await member("alumni")];
    const id = await ride(s, { p_est_fare: 20000 });
    assert.equal(await ask(s, id), "waiting");
    await fails(ask(s, id), /OPEN_REQUEST_EXISTS/);
    await join(friend, id);
    await user(s, "update_ride", { p_ride_id: id, p_est_fare: 40000 });
    const mine = await getRide(s, id);
    assert.deepEqual([mine.support_state, mine.support_amount], ["waiting", 20000]);
    assert.deepEqual([(await getRide(friend, id)).support_state, (await getRide(friend, id)).support_amount], ["none", 20000]);
    // 택시 신청과 게시판 신청은 따로 센다.
    const board = await post(s, "request", 1000);
    await fails(post(s, "request", 1000), /OPEN_REQUEST_EXISTS/);
    await user(s, "close_post", { p_post_id: board });
    const offer = await post(alumni, "offer", 30000, 2);
    const own = await apply(friend, offer);
    assert.equal(await ask(friend, id), "waiting");
    assert.equal((await match(own)).status, "pending");
    await user(friend, "close_post", { p_post_id: (await taxiPost(friend)).id });
    await user(friend, "cancel_match", { p_match_id: own });
    // 방을 나가면 열린 신청도 닫힌다.
    await leave(s, id);
    assert.equal((await taxiPost(s)).status, "closed");
    assert.equal((await requests(alumni)).length, 0);
    // 직접 취소는 기존 close_post로 한다.
    assert.equal(await ask(friend, id), "waiting");
    await user(friend, "close_post", { p_post_id: (await taxiPost(friend)).id });
    assert.equal((await getRide(friend, id)).support_state, "none");
  },

  "택시: 기존 지원 1회와 귀가 택시 1회를 따로 받고, 한쪽이 다른 쪽을 막거나 취소하지 않는다": async () => {
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 30000, 10);
    const state = async (s, id) => {
      const r = await getRide(s, id);
      return [r.support_state, r.support_blocks];
    };
    // 1) 기존 지원 → 택시. 같은 제안 글에서도 각각 받는다.
    const a = await member("student");
    const first = await apply(a, offer);
    await confirm(alumni, first);
    await auto(alumni, offer);
    const rideA = await ride(a, { p_est_fare: 20000 });
    assert.deepEqual(await state(a, rideA), ["none", []]);
    assert.equal(await ask(a, rideA), "matched");
    assert.deepEqual(await state(a, rideA), ["matched", []]);
    await fails(ask(a, rideA), /RIDE_ALREADY_MATCHED/);
    await fails(post(a, "request", 1000), /STUDENT_ALREADY_MATCHED/);
    assert.equal((await match(first)).status, "confirmed");
    assert.equal(await slotsLeft(offer), 8);
    assert.equal(await total(), 50000);
    assert.equal((await user(a, "my_matches")).filter((m) => m.status === "confirmed").length, 2);
    // 2) 택시 → 기존 지원(지원 받기)
    const helper = await member("alumni");
    await autoAccept(helper, await post(helper, "offer", 10000, 2));
    const b = await member("student");
    assert.equal(await ask(b, await ride(b, { p_est_fare: 5000 })), "matched");
    await user(b, "receive_support", { p_amount: 9000 });
    await fails(user(b, "receive_support", { p_amount: 9000 }), /STUDENT_ALREADY_MATCHED/);
    assert.equal(await total(), 64000);
    // 3) 택시가 확정돼도 게시판 요청 글과 받은 신청은 그대로 남고 나중에 확정할 수 있다.
    const c = await member("student");
    const own = await post(c, "request", 7000);
    const received = await apply(helper, own);
    assert.equal(await ask(c, await ride(c, { p_est_fare: 6000 })), "matched");
    assert.equal((await match(received)).status, "pending");
    await confirm(c, received);
    assert.equal((await match(received)).status, "confirmed");
    // 4) 기존 지원이 확정돼도 기다리는 택시 신청은 닫히지 않는다. 정리된 대기 신청의 졸업생과도 택시로 이어진다.
    await auto(alumni, offer, false);
    const d = await member("student");
    const want = await post(d, "request", 8000);
    const [fromAlumni, fromHelper] = [await apply(alumni, want), await apply(helper, want)];
    const rideD = await ride(d, { p_est_fare: 4000 });
    assert.equal(await ask(d, rideD), "waiting");
    await confirm(d, fromHelper);
    assert.equal((await match(fromAlumni)).status, "cancelled");
    assert.equal((await state(d, rideD))[0], "waiting");
    await auto(alumni, offer);
    assert.equal((await state(d, rideD))[0], "matched");
    // 5) 택시를 취소해도 기존 지원은 그대로다.
    const taxiMatch = (await getRide(d, rideD)).support_match_id;
    await user(d, "cancel_match", { p_match_id: taxiMatch });
    assert.equal((await match(fromHelper)).status, "confirmed");
    assert.equal((await state(d, rideD))[0], "none");
  },

  "택시 6) 총 한도를 1원이라도 넘으면 자동 매칭되지 않고, 다른 방에서 이미 받은 재학생은 신청할 수 없다": async () => {
    const alumni = await member("alumni");
    await auto(alumni, await post(alumni, "offer", 50000, 20));
    await taxi("cap_total = 29999");
    const over = await asking(20000);
    assert.equal(over.result, "matched");
    assert.equal((await asking(10000)).result, "waiting"); // 20,000 + 10,000 > 29,999
    assert.equal(await total(), 20000);
    // 앞선 신청이 한도에 걸려도 뒤의 작은 신청은 연결된다.
    assert.equal((await asking(9900)).result, "matched");
    assert.equal(await total(), 29900);
    await taxi("cap_total = 30000");
    assert.equal((await asking(1000)).result, "waiting");
    assert.equal(await total(), 29900);
    await taxi("cap_total = 9000000");

    // 다른 방에서 택시비를 받은 재학생은 방에는 들어가지만 택시비를 다시 받지 못한다.
    await leave(over.student, over.ride);
    const id = await ride(over.student);
    assert.equal((await getRide(over.student, id)).support_state, "other");
    await fails(ask(over.student, id), /RIDE_ALREADY_MATCHED/);
    // 일시중지·매칭 마감이면 신청도, 켜는 순간의 자동 매칭도 없다.
    const s = await member("student");
    const mine = await ride(s);
    await admin("admin_set_paused", { p_paused: true });
    await fails(ask(s, mine), /PAUSED/);
    const count = async () => (await root("select count(*)::int as n from public.matches"))[0].n;
    const n = await count();
    await auto(alumni, await postId(alumni));
    assert.equal(await count(), n);
    await admin("admin_set_paused", { p_paused: false });
    await taxi("match_deadline = now() - interval '1 second'");
    await fails(ask(s, mine), /MATCH_DEADLINE_PASSED/);
    await auto(alumni, await postId(alumni));
    assert.equal(await count(), n);
  },

  "택시 7) 졸업생이 누르면 바로 확정, 두 번째 졸업생은 실패": async () => {
    const [first, second] = [await member("alumni"), await member("alumni")];
    const w = await asking(12300);
    const [row] = await requests(first);
    assert.deepEqual([row.region, row.area, row.member_count, row.est_fare, row.share, row.author_name, row.author_year, row.is_mine, row.ride_id],
      ["서울", "노원역", 1, 12300, 12300, "김OO", "26", false, null]);
    assert.ok(!JSON.stringify(row).includes(w.student) && !JSON.stringify(row).includes("20260"));
    // 재학생에게는 자기 신청만 보인다.
    const other = await asking(5000);
    assert.deepEqual((await requests(w.student)).map((r) => [r.id, r.is_mine, r.ride_id]), [[row.id, true, w.ride]]);
    await fails(support(other.student, row.id), /ROLE_MISMATCH/);

    const id = await support(first, row.id, true);
    await fails(support(second, row.id), /RIDE_REQUEST_TAKEN/);
    const m = await match(id);
    assert.deepEqual([m.status, m.amount, m.alumni_id, m.initiated_by, m.anonymous, m.ride_id, m.post_id],
      ["confirmed", 12300, first, first, true, w.ride, row.id]);
    assert.equal(await total(), 12300);
    assert.equal(await slotsLeft(row.id), 0);
    assert.deepEqual([(await getRide(w.student, w.ride)).support_state, (await getRide(w.student, w.ride)).support_match_id],
      ["matched", id]);
    // 취소한 신청과 일반 글에는 누를 수 없다.
    const closedId = (await taxiPost(other.student)).id;
    await user(other.student, "close_post", { p_post_id: closedId });
    await fails(support(second, closedId), /POST_CLOSED/);
    await fails(support(second, await post(await member("student"), "request", 1000)), /NOT_FOUND/);
    await taxi("cap_total = 12300");
    await taxi("cap_total = 12301");
    const last = await asking(1000);
    await fails(support(second, (await taxiPost(last.student)).id), /CAP_TOTAL_REACHED/);
  },

  "택시 8) 취소하면 자리가 돌아오고, 신청 글은 다시 열리지 않으며, 같은 졸업생과 다시 자동 매칭되지 않는다": async () => {
    const alumni = await member("alumni");
    const offer = await post(alumni, "offer", 30000, 2);
    await auto(alumni, offer);
    const w = await asking(10000);
    const m = await activeMatch(w.student);
    assert.equal(await slotsLeft(offer), 1);
    await user(alumni, "cancel_match", { p_match_id: m.id });
    assert.equal(await slotsLeft(offer), 2);
    assert.equal(await total(), 0);
    assert.equal((await taxiPost(w.student)).status, "closed");
    assert.equal((await requests(await member("alumni"))).length, 0);
    assert.equal(await ask(w.student, w.ride), "waiting"); // 같은 졸업생은 건너뛴다
    const another = await member("alumni");
    await auto(another, await post(another, "offer", 50000, 1));
    assert.equal((await activeMatch(w.student)).alumni_id, another);

    // 신청 글 쪽으로 확정된 매칭이 취소·만료돼도 글이 저절로 열리지 않는다.
    await root("update public.posts set taxi_auto_accept = false");
    for (const end of ["cancel_match", "expire"]) {
      const v = await asking(8000);
      const p = (await taxiPost(v.student)).id;
      const id = await support(alumni, p);
      if (end === "expire") {
        await taxi("proof_deadline = now() - interval '1 minute'");
        await admin("expire_stale_matches");
        await taxi("proof_deadline = now() + interval '1 day'");
      } else await user(v.student, end, { p_match_id: id });
      const row = await taxiPost(v.student);
      assert.deepEqual([row.id, row.status, row.slots_left], [p, "closed", 1], end);
      assert.equal((await requests(alumni)).length, 0);
      assert.equal(await ask(v.student, v.ride), "waiting"); // 다시 신청할 수는 있다
      await user(v.student, "close_post", { p_post_id: (await taxiPost(v.student)).id });
    }
    // 택시가 아닌 요청 글은 지금처럼 취소하면 다시 열린다.
    const plain = await confirmed(1000);
    await user(plain.student, "cancel_match", { p_match_id: plain.id });
    const [p] = await root("select status, slots_left from public.posts where id = $1", [plain.postId]);
    assert.deepEqual([p.status, p.slots_left], ["open", 1]);
  },

  "택시 9) 채팅: 현재 멤버만, 들어온 뒤의 메시지만, 길이·주민번호·속도·개수 제한": async () => {
    const [a, b, out] = await Promise.all([member("student"), member("student"), member("student")]);
    await root("update public.profiles set name = '박재학' where id = $1", [a]);
    const id = await ride(a);
    await say(a, id, "  먼저 와 있어요\n");
    await fails(say(a, id, "바로 또"), /CHAT_TOO_FAST/);
    await join(b, id);
    assert.equal((await chat(b, id)).length, 0); // 들어오기 전 메시지는 보이지 않는다
    await quiet();
    await say(a, id, "안녕하세요");
    const [m] = await chat(b, id);
    assert.deepEqual([m.sender_name, m.is_mine, m.body], ["박OO", false, "안녕하세요"]);
    assert.deepEqual(Object.keys(m), ["id", "sender_name", "is_mine", "body", "created_at"]);
    assert.equal((await chat(a, id)).length, 1 + 1);
    await say(b, id, "반가워요");
    assert.deepEqual((await chat(a, id, m.id)).map((x) => x.body), ["반가워요"]);

    await fails(chat(out, id), /NOT_RIDE_MEMBER/);
    await fails(say(out, id, "저도요"), /NOT_RIDE_MEMBER/);
    await fails(say(out, randomUUID(), "저도요"), /NOT_RIDE_MEMBER/);
    await quiet();
    for (const body of ["", " \n ", null, "가".repeat(201), "제 번호는 010101-3123456"]) {
      await fails(say(b, id, body), /INVALID_MESSAGE/);
    }
    await say(b, id, "가".repeat(200));
    await leave(b, id);
    await fails(chat(b, id), /NOT_RIDE_MEMBER/);
    await fails(say(b, id, "나간 뒤"), /NOT_RIDE_MEMBER/);

    await root("delete from public.ride_messages");
    await root(`insert into public.ride_messages (ride_id, sender_id, body, created_at)
      select $1, $2, 'm' || n, now() - interval '5 seconds' from generate_series(1, 499) n`, [id, a]);
    await root("update public.ride_members set joined_at = now() - interval '1 hour'");
    await say(a, id, "마지막");
    await quiet();
    await fails(say(a, id, "501번째"), /CHAT_FULL/);
    const recent = await chat(a, id);
    assert.deepEqual([recent.length, recent.at(-1).body, recent[0].body], [100, "마지막", "m401"]);
    assert.equal((await chat(a, id, recent[0].id)).length, 99);
  },

  "택시 10) 목록: 검색어의 %와 _는 글자 그대로, 지역·조건 필터, 자리 있는 방 먼저": async () => {
    const viewer = await member("student");
    const make = async (over, extra = 0) => {
      const id = await ride(await member("student"), over);
      for (let i = 0; i < extra; i++) await join(await member("student"), id);
      return id;
    };
    const full = await make({ p_area: "수유역", p_depart_at: inMinutes(5) }, 3);
    const late = await make({ p_area: "의정부역", p_region: "경기", p_depart_at: inMinutes(90), p_memo: "50% 할인 쿠폰 있어요" });
    const soon = await make({ p_area: "건대_입구", p_depart_at: inMinutes(20), p_companion: "women" });
    const ids = async (args) => (await rides(viewer, args)).map((r) => r.id);
    assert.deepEqual(await ids(), [soon, late, full]);
    assert.deepEqual(await ids({ p_query: "%" }), [late]);
    assert.deepEqual(await ids({ p_query: "_" }), [soon]);
    assert.deepEqual(await ids({ p_query: "\\" }), []);
    assert.deepEqual(await ids({ p_query: " 의정부 " }), [late]);
    assert.deepEqual(await ids({ p_query: "경기" }), [late]);
    assert.deepEqual(await ids({ p_region: "서울" }), [soon, full]);
    assert.deepEqual(await ids({ p_companion: "women" }), [soon]);
    assert.deepEqual(await ids({ p_query: "", p_region: "", p_companion: "" }), [soon, late, full]);
    assert.deepEqual(await ids({ p_limit: 1, p_offset: 1 }), [late]);
    const [row] = await rides(viewer, { p_query: "수유" });
    assert.deepEqual(Object.keys(row), ["id", "region", "area", "companion", "depart_at", "est_fare", "memo", "member_count", "is_member"]);
    assert.deepEqual([row.member_count, row.is_member], [4, false]);

    // 비멤버에게는 이름도 지원 상태도 나가지 않고, 멤버에게도 식별 정보는 가린다.
    const outside = await getRide(viewer, late);
    assert.deepEqual([outside.members, outside.support_state, outside.support_amount], [null, null, null]);
    await join(viewer, late);
    assert.equal((await rides(viewer, { p_query: "의정부" }))[0].is_member, true);
    assert.equal((await user(viewer, "my_ride"))[0].my_ride, late);
    const inside = JSON.stringify(await getRide(viewer, late));
    assert.ok(inside.includes("김OO"));
    for (const secret of ["김건국", "20260", "konkuk", viewer]) assert.ok(!inside.includes(secret), secret);

    // 출발 1시간이 지난 방, 모집을 마감한 방은 빠진다.
    await root("update public.rides set depart_at = now() - interval '61 minutes' where id = $1", [soon]);
    await root("update public.rides set status = 'closed' where id = $1", [full]);
    assert.deepEqual(await ids(), [late]);
  },

  "택시 11) 신청 글은 게시판과 매칭 완료 목록에 나오지 않고, 합계가 두 번 세어지지 않는다": async () => {
    const [viewer, alumni] = [await member("alumni"), await member("alumni")];
    const offer = await post(alumni, "offer", 20000, 2);
    const [byHand, byAuto] = [await asking(7000), await asking(9000)];
    const listed = async () => [
      ...(await user(viewer, "list_posts", { p_kind: "request" })), ...(await matched(viewer))].map((p) => p.id);
    assert.deepEqual(await listed(), []);
    assert.deepEqual(await stats(), [0, 0, 2, 40000]); // 신청만으로는 아무것도 바뀌지 않는다
    await support(viewer, (await taxiPost(byHand.student)).id);
    assert.deepEqual(await stats(), [7000, 1, 2, 40000]);
    await auto(alumni, offer);
    assert.ok(await activeMatch(byAuto.student));
    assert.deepEqual(await stats(), [16000, 2, 1, 20000]);
    assert.equal(await total(), 16000);
    assert.deepEqual(await listed(), []);
    // 제안 글이 다 차면 제안 글만 매칭 완료에 보인다.
    await asking(3000);
    assert.deepEqual(await listed(), [offer]);
    assert.equal((await user(viewer, "is_ride_post", { p_post_id: (await taxiPost(byHand.student)).id }))[0].is_ride_post, true);
    assert.equal((await user(viewer, "is_ride_post", { p_post_id: offer }))[0].is_ride_post, false);
  },

  "택시: 내 매칭에 방 정보, 익명과 실명 규칙은 그대로": async () => {
    const alumni = await member("alumni");
    await auto(alumni, await post(alumni, "offer", 50000, 3));
    const [a, b] = [await member("student"), await member("student")];
    const id = await ride(a, { p_est_fare: 24000 });
    await join(b, id);
    await ask(a, id);
    const plain = await confirmed(1000);
    const [mine] = await user(a, "my_matches");
    const [theirs] = await user(alumni, "my_matches");
    for (const m of [mine, theirs]) {
      assert.deepEqual([m.amount, m.ride_area, m.ride_members, m.ride_fare], [12000, "노원역", 2, 24000]);
      assert.equal(m.counterpart_name, "김건국");
    }
    const [old] = await user(plain.student, "my_matches");
    assert.deepEqual([old.ride_area, old.ride_members, old.ride_fare], [null, null, null]);
    // 탄 뒤에 방을 나가도 함께 탄 인원에서 빠지지 않는다.
    await root("update public.rides set depart_at = now() - interval '1 minute' where id = $1", [id]);
    await leave(a, id);
    await leave(b, id);
    assert.equal((await user(alumni, "my_matches"))[0].ride_members, 2);
    assert.equal((await match(mine.id)).status, "confirmed"); // 나가도 매칭은 그대로다
  },

  "택시 12) 새 테이블 직접 접근 불가, 관리자 함수는 service_role만": async () => {
    const [s, alumni] = [await member("student"), await member("alumni")];
    const id = await ride(s);
    await say(s, id, "안녕하세요");
    const inserts = {
      rides: ["insert into public.rides (region, area, depart_at, est_fare) values ('서울', '노원역', now(), 1000)", []],
      ride_members: ["insert into public.ride_members (ride_id, student_id, agreed_at) values ($1, $2, now())", [id, s]],
      ride_messages: ["insert into public.ride_messages (ride_id, sender_id, body) values ($1, $2, 'x')", [id, s]],
    };
    for (const [t, [sql, params]] of Object.entries(inserts)) {
      for (const [role, uid] of [["anon", null], ["authenticated", s], ["authenticated", alumni]]) {
        await fails(as(role, uid, `select * from public.${t}`), /permission denied/);
        await fails(as(role, uid, sql, params), /permission denied/);
        await fails(as(role, uid, `delete from public.${t}`), /permission denied/);
      }
      const [{ rls }] = await root("select relrowsecurity as rls from pg_class where oid = $1::regclass", [`public.${t}`]);
      assert.equal(rls, true, t);
    }
    // 서버도 채팅과 멤버는 직접 읽지 못한다. 매칭 현황에 쓰는 방 정보만 읽는다.
    assert.equal((await as("service_role", null, "select region, area from public.rides")).length, 1);
    await fails(as("service_role", null, "select * from public.ride_messages"), /permission denied/);
    await fails(as("service_role", null, "select * from public.ride_members"), /permission denied/);
    await fails(user(s, "admin_close_ride", { p_ride_id: id }), /permission denied/);
    await fails(user(s, "admin_set_taxi", {
      p_enabled: true, p_open_at: inMinutes(0), p_close_at: inMinutes(1), p_openchat_url: null }), /permission denied/);
    await fails(as("authenticated", alumni, "update public.posts set taxi_auto_accept = true"), /permission denied/);
  },

  "택시: 관리자 설정, 방 신고와 방 닫기": async () => {
    const set = (over = {}) => admin("admin_set_taxi", {
      p_enabled: true, p_open_at: inMinutes(-60), p_close_at: inMinutes(60), p_openchat_url: null, ...over });
    await set({ p_openchat_url: " https://open.kakao.com/o/gAbC_1-2 " });
    const [s, friend, stranger] = [await member("student"), await member("student"), await member("student")];
    assert.equal((await user(s, "taxi_state"))[0].openchat_url, "https://open.kakao.com/o/gAbC_1-2");
    await set({ p_openchat_url: "" });
    assert.equal((await user(s, "taxi_state"))[0].openchat_url, null);
    for (const over of [{ p_openchat_url: "https://example.com" }, { p_close_at: inMinutes(-61) }, { p_open_at: null }, { p_enabled: null }]) {
      await fails(set(over), /INVALID_INPUT/);
    }

    // 참여 코드는 링크가 있을 때만, 열려 있는 동안 회원에게만 나간다.
    const link = { p_openchat_url: "https://open.kakao.com/o/abc" };
    await set({ ...link, p_openchat_code: " 1223 " });
    assert.equal((await user(s, "taxi_state"))[0].openchat_code, "1223");
    assert.equal((await call("anon", null, "taxi_state"))[0].openchat_code, null);
    await set({ p_openchat_code: "1223" });
    assert.equal((await user(s, "taxi_state"))[0].openchat_code, null);
    await fails(set({ ...link, p_openchat_code: "12 3" }), /INVALID_INPUT/);

    // 지금 열기: 예약 전이면 바로 열리고 링크도 함께 나간다. 두 번 눌러도 같고, 닫는 시각이 지났으면 거절한다.
    await set({ ...link, p_openchat_code: "1223", p_open_at: inMinutes(30) });
    assert.equal((await user(s, "taxi_state"))[0].phase, "before");
    assert.equal((await user(s, "taxi_state"))[0].openchat_code, null);
    await fails(ride(s), /TAXI_NOT_OPEN/);
    await fails(user(s, "admin_open_taxi_now"), /permission denied/);
    await admin("admin_open_taxi_now");
    const opened = (await user(s, "taxi_state"))[0];
    assert.deepEqual([opened.phase, opened.openchat_url, opened.openchat_code], ["open", link.p_openchat_url, "1223"]);
    await admin("admin_open_taxi_now");
    assert.equal(+new Date((await user(s, "taxi_state"))[0].open_at), +new Date(opened.open_at));
    await set({ p_enabled: false });
    await admin("admin_open_taxi_now");
    assert.equal((await user(s, "taxi_state"))[0].phase, "open");
    await set({ p_close_at: inMinutes(-1) });
    await fails(admin("admin_open_taxi_now"), /TAXI_CLOSED/);
    await set();

    const id = await ride(s);
    await join(friend, id);
    const [reported, hidden] = ["신고된 방의 채팅", "신고되지 않은 방의 채팅"];
    await say(s, id, reported);
    const other = await member("student");
    await say(other, await ride(other), hidden);
    await ask(friend, id);
    const report = { p_target_type: "ride", p_target_id: id, p_reason: "abuse", p_detail: null };
    await fails(user(stranger, "create_report", report), /FORBIDDEN/);
    await fails(user(await member("alumni"), "create_report", report), /FORBIDDEN/);
    await leave(friend, id);
    await user(friend, "create_report", report); // 나간 사람도 신고할 수 있다
    await fails(user(friend, "create_report", report), /DUPLICATE_REPORT/);
    await join(friend, id);
    await ask(friend, id);

    const dashboard = async () => (await admin("admin_dashboard"))[0].admin_dashboard;
    const d = await dashboard();
    const [r] = d.reports;
    assert.deepEqual([r.target_type, r.ride_region, r.ride_area, r.ride_status], ["ride", "서울", "노원역", "open"]);
    assert.deepEqual(r.ride_messages.map((m) => [m.sender_name, m.body]), [["김OO", reported]]);
    const text = JSON.stringify(d);
    for (const secret of [hidden, "김건국", s, friend]) assert.ok(!text.includes(secret), secret);

    await admin("admin_close_ride", { p_ride_id: id });
    assert.equal((await user(s, "my_ride"))[0].my_ride, null);
    assert.equal((await taxiPost(friend)).status, "closed");
    const [row] = await root("select status, closed_by_admin from public.rides where id = $1", [id]);
    assert.deepEqual([row.status, row.closed_by_admin], ["cancelled", true]);
    await fails(join(s, id), /RIDE_GONE/);
    await ride(s); // 다른 방은 만들 수 있다
    await fails(admin("admin_close_ride", { p_ride_id: randomUUID() }), /NOT_FOUND/);
  },

  "택시 13) 파기: 채팅·멤버 기록 삭제, 동네 이름과 메모 비움": async () => {
    const alumni = await member("alumni");
    await auto(alumni, await post(alumni, "offer", 50000, 3));
    const s = await member("student");
    const id = await ride(s, { p_memo: "후문에서 봐요" });
    await say(s, id, "곧 가요");
    await ask(s, id);
    await admin("purge_personal_data", { p_force: true });
    assert.equal((await root("select * from public.ride_messages")).length, 0);
    assert.equal((await root("select * from public.ride_members")).length, 0);
    const [r] = await root("select area, memo from public.rides");
    assert.deepEqual([r.area, r.memo], [null, null]);
    assert.equal(await total(), 30000); // 금액과 장부는 남는다
    await admin("purge_personal_data", { p_force: true }); // 두 번 실행해도 된다
    await root("delete from auth.users");
    assert.equal(await total(), 30000);
  },

  "택시: 0009는 이미 쌓인 데이터와 기존 함수의 결과를 바꾸지 않는다": async () => {
    const current = db;
    db = await createDb("0008");
    try {
      await root("update public.app_settings set match_deadline = now() + interval '1 day', proof_deadline = now() + interval '3 days'");
      const [viewer, alumni] = [await member("student"), await member("alumni")];
      const offer = await post(alumni, "offer", 30000, 3);
      const done = await confirmed(20000);
      await submit(done, 15000);
      const student = await member("student");
      const pending = await apply(student, offer);
      const open = await post(await member("student"), "request", 12000);
      await user(student, "create_report", { p_target_type: "post", p_target_id: offer, p_reason: "etc", p_detail: null });

      const snapshot = async () => {
        const mine = async (uid) => (await user(uid, "my_matches"))
          .map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith("ride_"))));
        const [{ admin_dashboard: d }] = await admin("admin_dashboard");
        return {
          stats: await stats(), total: await total(), matched: await matched(viewer),
          offers: await user(viewer, "list_posts", { p_kind: "offer" }),
          requests: await user(viewer, "list_posts", { p_kind: "request" }),
          mine: [await mine(done.student), await mine(done.alumni), await mine(student), await mine(alumni)],
          dashboard: [d.committed_total, d.counts, d.matches, d.audit, d.reports.map((r) => [r.id, r.target_type, r.post_status])],
          status: await call("anon", null, "public_status"),
        };
      };
      const defs = async () => new Map((await root(`
        select p.oid::regprocedure::text as sig, pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') as def
        from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)`))
        .map((f) => [f.sig, f.def]));
      const [before, defsBefore] = [await snapshot(), await defs()];
      await migrate(db, "0009", "0009");
      assert.deepEqual(await snapshot(), before);

      // 바뀐 기존 함수는 아래가 전부다. 확정·증빙·송금 함수가 달라지면 여기서 걸린다.
      const after = await defs();
      const changed = [...defsBefore].filter(([sig, def]) => after.get(sig) !== def).map(([sig]) => sig.split("(")[0]);
      assert.deepEqual(changed.map((n) => n.replace("public.", "")).sort(), [
        "admin_dashboard", "create_report", "list_matched_posts", "list_posts", "my_matches",
        "private.release_match", "purge_personal_data"]);
      const [flags] = await root("select bool_or(taxi_auto_accept) as on, count(ride_id)::int as n from public.posts");
      assert.deepEqual([flags.on, flags.n], [false, 0]);

      // 적용 전에 시작한 매칭을 적용 뒤에 끝까지 마칠 수 있다.
      await confirm(alumni, pending);
      await submit({ student, id: pending }, 30000);
      await user(alumni, "mark_paid", { p_match_id: pending });
      await user(student, "confirm_received", { p_match_id: pending });
      await user(done.alumni, "mark_paid", { p_match_id: done.id });
      await apply(alumni, open);
      assert.equal(await total(), 45000);
    } finally {
      await db.close();
      db = current;
    }
  },

  "편지 1) 입금 확인이 끝난 매칭에서만, 재학생 본인만 쓴다": async () => {
    const m = await confirmed(10000);
    for (const status of ["pending", "confirmed", "proof_submitted", "paid", "rejected", "cancelled", "expired"]) {
      await root("update public.matches set status = $1 where id = $2", [status, m.id]);
      assert.equal(await letterState(m.student, m.id), null, status);
      await fails(write(m.student, m.id), /LETTER_NOT_READY/);
    }
    await root("update public.matches set status = 'confirmed' where id = $1", [m.id]);
    await finish(m);
    assert.equal(await letterState(m.student, m.id), "write");
    assert.equal(await letterState(m.alumni, m.id), null);
    // 졸업생, 다른 재학생, 없는 매칭, 비로그인
    const other = await finished();
    for (const uid of [m.alumni, other.student, other.alumni, await member("student")]) {
      await fails(write(uid, m.id), /FORBIDDEN/);
    }
    await fails(write(m.student, randomUUID()), /FORBIDDEN/);
    await fails(call("anon", null, "write_letter", { p_match_id: m.id, p_body: "안녕하세요" }), /permission denied/);
    assert.equal((await root("select * from public.letters")).length, 0);

    await write(m.student, m.id);
    assert.equal(await letterState(m.student, m.id), "sent");
    assert.equal(await letterState(m.alumni, m.id), "new");
    assert.equal(await letterState(other.student, other.id), "write");
  },

  "편지 2) 매칭 하나에 한 통, 길이와 줄바꿈": async () => {
    const m = await finished();
    for (const body of ["", " \r\n\t\u3000 ", null, "가".repeat(501)]) await fails(write(m.student, m.id, body), /LETTER_LENGTH/);
    // 폼은 줄바꿈을 \r\n으로 보낸다. 앞뒤 공백을 없애고 \n으로 맞춘 뒤 500자를 센다. 이모지도 한 글자다.
    const body = `${"가".repeat(498)}\r\n\u{1f33f}`;
    await write(m.student, m.id, `\r\n  ${body} \n`);
    const saved = (await letter(m.student, m.id)).body;
    assert.equal(saved, body.replace("\r\n", "\n"));
    assert.equal(letterLength(`\r\n  ${body} \n`), 500);
    assert.equal(letterIssue(body), null);

    await fails(write(m.student, m.id, "한 통 더"), /LETTER_EXISTS/);
    await fails(root("insert into public.letters (match_id, student_id, body) values ($1, $2, 'x')", [m.id, m.student]), /letters_pkey/);
    assert.equal((await letter(m.alumni, m.id)).body, saved);
    // 함수를 우회해도 테이블 제약이 막는다.
    await fails(root("update public.letters set body = '010-1234-5678'"), /check constraint/);
    await fails(root("update public.letters set body = repeat('가', 501)"), /check constraint/);
  },

  "편지 3) 금지 형식은 화면과 DB가 똑같이 막고 평범한 숫자는 막지 않는다": async () => {
    const blocked = [
      "990101-1234567", "9901011234567", "990101 2234567",
      "010-1234-5678", "01012345678", "010 1234 5678", "010.1234.5678", "010)1234-5678", "제 번호는010-123-4567이에요",
      "+82 10-1234-5678", "82-10-1234-5678", "02-123-4567", "031-123-4567", "02) 1234-5678", "070-1234-5678", "0507-1234-5678",
      "110-123-456789", "3333-01-1234567", "110 123 456789", "123456789012", "110 - 123 - 456789",
      "me@example.com", "ku.student+1@konkuk.ac.kr", "메일은 a_b@naver.com이요",
      "https://example.com", "HTTP://a.b", "www.naver", "blog.naver.com", "open.kakao.com/o/abc", "youtu.be/abcd", "인스타는 a.link로",
    ];
    const allowed = [
      "30,100원 잘 받았습니다", "1,234,567원", "50000원", "12/23 총회", "2026-12-23", "2026.12.23 14:00", "2026-12-23 14:00에 만난",
      "20261223", "23학번", "23~26학번", "23-24학번", "3시간 30분", "KTX 101 열차 12호차 3A", "버스 9401, 지하철 2호선", "1시... 2시", "100% 감사해요",
      "고마워요.정말로요", "@ 노천극장", "14시@노천극장...", "8000-9000원", "Thank you. Kim", "첫째. 둘째. 셋째.",
    ];
    const verdict = async (t) => (await root("select private.letter_blocked($1) as b", [t]))[0].b;
    for (const [list, expected] of [[blocked, true], [allowed, false]]) {
      for (const t of list) {
        assert.equal(await verdict(t), expected, `DB: ${t}`);
        assert.equal(letterIssue(t) !== null, expected, `화면: ${t}`);
      }
    }
    const m = await finished();
    await fails(write(m.student, m.id, `고맙습니다.\n${blocked[3]}`), /LETTER_BLOCKED/);
    await write(m.student, m.id, allowed.slice(0, 12).join("\n"));
  },

  "편지 4) 그 매칭의 졸업생과 쓴 재학생만 읽고, 테이블은 아무도 직접 열지 못한다": async () => {
    const m = await finished();
    const other = await finished();
    const secret = "비밀스러운 편지 본문";
    assert.equal(await letter(m.alumni, m.id), undefined); // 아직 편지가 없다
    await write(m.student, m.id, secret, true);
    // 재학생에게는 읽음·가림 여부가, 졸업생에게는 선택 동의 여부가 나가지 않는다.
    const mine = await letter(m.student, m.id);
    assert.deepEqual(Object.keys(mine), ["body", "created_at", "share_ok", "share_ok_at"]);
    assert.deepEqual([mine.body, mine.share_ok], [secret, true]);
    const theirs = await letter(m.alumni, m.id);
    assert.deepEqual([theirs.body, theirs.share_ok, theirs.share_ok_at], [secret, null, null]);

    for (const uid of [other.student, other.alumni, await member("student"), await member("alumni")]) {
      await fails(letter(uid, m.id), /FORBIDDEN/);
      await fails(openLetter(uid, m.id), /FORBIDDEN/);
      await fails(share(uid, m.id, true), /FORBIDDEN/);
      assert.ok(!JSON.stringify(await user(uid, "my_matches")).includes(secret));
    }
    for (const fn of ["get_letter", "open_letter"]) {
      await fails(call("anon", null, fn, { p_match_id: m.id }), /permission denied/);
    }
    for (const [role, uid] of [["anon", null], ["authenticated", m.student], ["authenticated", m.alumni], ["authenticated", other.student]]) {
      await fails(as(role, uid, "select * from public.letters"), /permission denied/);
      await fails(as(role, uid, "select match_id from public.letters"), /permission denied/);
      await fails(as(role, uid, "insert into public.letters (match_id, student_id, body) values ($1, $2, 'x')", [other.id, other.student]), /permission denied/);
      await fails(as(role, uid, "update public.letters set body = 'x'"), /permission denied/);
      await fails(as(role, uid, "delete from public.letters"), /permission denied/);
    }
    const [{ rls }] = await root("select relrowsecurity as rls from pg_class where oid = 'public.letters'::regclass");
    assert.equal(rls, true);
    // 서버는 안내 메일 대상을 고르는 열만 읽는다.
    assert.equal((await as("service_role", null, "select match_id, read_at, hidden_at from public.letters")).length, 1);
    for (const column of ["*", "body", "share_ok", "student_id"]) {
      await fails(as("service_role", null, `select ${column} from public.letters`), /permission denied/);
    }
    await fails(as("service_role", null, "update public.letters set hidden_at = now()"), /permission denied/);
    // 비밀번호로 만든 세션으로는 본인도 읽지 못한다.
    methods.set(m.student, "password");
    await fails(letter(m.student, m.id), /LOGIN_METHOD_NOT_ALLOWED/);
  },

  "편지 5) 졸업생이 처음 읽은 시각만 남고 재학생에게는 드러나지 않는다": async () => {
    const m = await finished();
    await openLetter(m.alumni, m.id); // 편지가 없어도 오류가 나지 않는다
    await write(m.student, m.id);
    await letter(m.alumni, m.id);
    await fails(openLetter(m.student, m.id), /FORBIDDEN/);
    assert.equal((await letterRow(m.id)).read_at, null); // 불러온 것만으로는 읽음이 아니다
    const before = [await letter(m.student, m.id), await user(m.student, "my_matches")];
    await openLetter(m.alumni, m.id);
    const { read_at } = await letterRow(m.id);
    assert.ok(read_at);
    await openLetter(m.alumni, m.id);
    assert.deepEqual((await letterRow(m.id)).read_at, read_at);
    assert.equal(await letterState(m.alumni, m.id), "read");
    assert.deepEqual([await letter(m.student, m.id), await user(m.student, "my_matches")], before);
  },

  "편지 6) 선택 동의는 기본 꺼짐, 쓴 재학생만 켜고 끈다": async () => {
    const m = await finished();
    await fails(share(m.student, m.id, true), /FORBIDDEN/); // 아직 편지가 없다
    await user(m.student, "write_letter", { p_match_id: m.id, p_body: "고맙습니다" });
    const state = async () => { const l = await letterRow(m.id); return [l.share_ok, l.share_ok_at !== null]; };
    assert.deepEqual(await state(), [false, false]);
    await share(m.student, m.id, true);
    assert.deepEqual(await state(), [true, true]);
    const { share_ok_at } = await letterRow(m.id);
    await share(m.student, m.id, true); // 다시 켜도 처음 동의한 시각을 유지한다
    assert.deepEqual((await letterRow(m.id)).share_ok_at, share_ok_at);
    await share(m.student, m.id, false);
    assert.deepEqual(await state(), [false, false]);
    await fails(share(m.alumni, m.id, true), /FORBIDDEN/);
    await fails(share(m.student, m.id, null), /INVALID_INPUT/);
    const agreed = await finished();
    await write(agreed.student, agreed.id, "고맙습니다", true);
    assert.equal((await letter(agreed.student, agreed.id)).share_ok, true);
    assert.ok((await letterRow(agreed.id)).share_ok_at);
  },

  "편지 7) 완전 익명 졸업생의 이름은 편지 어디에도 나오지 않고, 귀가 택시 매칭도 같다": async () => {
    const [student, alumni] = [await member("student"), await member("alumni")];
    await root("update public.profiles set name = '홍길동' where id = $1", [alumni]);
    const req = await post(student, "request", 10000);
    const [{ apply_to_post: id }] = await user(alumni, "apply_to_post", { p_post_id: req, p_amount: 10000, p_anonymous: true });
    await confirm(student, id);
    await finish({ student, alumni, id });
    const hidden = async () => {
      const seen = JSON.stringify([await user(student, "my_matches"), await letter(student, id) ?? null]);
      assert.ok(!/홍/.test(seen) && !seen.includes(alumni), seen);
    };
    await hidden();
    await write(student, id);
    await hidden();
    assert.equal((await user(student, "my_matches"))[0].counterpart_name, "익명");
    assert.equal((await user(alumni, "my_matches"))[0].counterpart_name, "김건국");

    // 같은 재학생이 귀가 택시로도 지원받으면 매칭마다 한 통씩 쓴다.
    const driver = await member("alumni");
    await auto(driver, await post(driver, "offer", 50000));
    assert.equal(await ask(student, await ride(student, { p_est_fare: 10000 })), "matched");
    const taxiId = (await user(driver, "my_matches"))[0].id;
    await finish({ student, alumni: driver, id: taxiId });
    await write(student, taxiId, "덕분에 집에 잘 왔어요");
    assert.equal((await letter(driver, taxiId)).body, "덕분에 집에 잘 왔어요");
    await fails(letter(driver, id), /FORBIDDEN/);
  },

  "편지 8) 관리자에게는 열린 신고가 있는 매칭의 편지만, 가리면 졸업생에게 본문이 나오지 않는다": async () => {
    const [m, quietOne] = [await finished(), await finished()];
    const [body, unreported] = ["신고된 편지 본문", "신고되지 않은 편지 본문"];
    await write(m.student, m.id, body);
    await write(quietOne.student, quietOne.id, unreported);
    const before = JSON.stringify(await dashboard());
    assert.ok(!before.includes(body) && !before.includes(unreported));
    await fails(hide(m.id), /LETTER_NOT_REPORTED/);

    await reportMatch(m.alumni, m.id);
    // 글 신고에는 편지가 붙지 않는다.
    await user(quietOne.alumni, "create_report", {
      p_target_type: "post", p_target_id: quietOne.postId, p_reason: "etc", p_detail: null });
    const d = await dashboard();
    const reported = d.reports.find((r) => r.target_type === "match");
    assert.deepEqual([reported.letter.body, reported.letter.hidden], [body, false]);
    assert.equal(d.reports.find((r) => r.target_type === "post").letter, null);
    assert.ok(!JSON.stringify(d).includes(unreported));
    assert.ok(!/김건국|konkuk/.test(JSON.stringify(d)));

    await fails(user(m.alumni, "admin_hide_letter", { p_match_id: m.id, p_hidden: true }), /permission denied/);
    await fails(hide(m.id, null), /INVALID_INPUT/);
    await hide(m.id);
    assert.equal((await letter(m.alumni, m.id)).body, null);
    assert.equal(await letterState(m.alumni, m.id), "hidden");
    await openLetter(m.alumni, m.id);
    assert.equal((await letterRow(m.id)).read_at, null);
    // 쓴 재학생에게는 신고되거나 가려진 사실이 드러나지 않는다.
    assert.equal((await letter(m.student, m.id)).body, body);
    assert.equal(await letterState(m.student, m.id), "sent");
    assert.equal((await dashboard()).reports.find((r) => r.target_type === "match").letter.hidden, true);
    await hide(m.id, false);
    assert.equal((await letter(m.alumni, m.id)).body, body);

    // 처리 완료로 바꾸면 본문은 더 나가지 않고, 가린 상태는 남는다.
    await hide(m.id);
    await admin("admin_resolve_report", { p_report_id: reported.id });
    assert.ok(!JSON.stringify(await dashboard()).includes(body));
    await fails(hide(m.id, false), /LETTER_NOT_REPORTED/);
    assert.equal((await letter(m.alumni, m.id)).body, null);

    // 편지가 없는 매칭의 신고
    const none = await finished();
    await reportMatch(none.alumni, none.id);
    assert.equal((await dashboard()).reports.find((r) => r.target_id === none.id).letter, null);
    await fails(hide(none.id), /NOT_FOUND/);
  },

  "편지 9) 파기, 재학생 탈퇴, 매칭 삭제 때 편지가 남지 않는다": async () => {
    const left = async () => (await root("select match_id from public.letters")).map((l) => l.match_id);
    const [a, b, c, d] = [await finished(), await finished(), await finished(), await finished()];
    for (const m of [a, b, c]) await write(m.student, m.id);
    await root("delete from auth.users where id = $1", [a.student]);
    assert.deepEqual((await left()).sort(), [b.id, c.id].sort());
    await root("delete from public.matches where id = $1", [b.id]);
    assert.deepEqual(await left(), [c.id]);
    // 졸업생이 탈퇴하면 이미 쓴 편지는 재학생만 보고, 새 편지는 보낼 수 없다.
    await root("delete from auth.users where id = any ($1)", [[c.alumni, d.alumni]]);
    assert.ok((await letter(c.student, c.id)).body);
    assert.equal(await letterState(d.student, d.id), null);
    await fails(write(d.student, d.id), /LETTER_NO_RECIPIENT/);

    await admin("purge_personal_data", { p_force: true });
    assert.deepEqual(await left(), []);
    await fails(write(d.student, d.id), /NOT_ONBOARDED/);
    await admin("purge_personal_data", { p_force: true });
  },

  "운영팀 편지: 재학생과 졸업생 모두 5통까지, 본인과 운영자만 읽고 파기·탈퇴 때 지워진다": async () => {
    const [s, a, x] = [await member("student"), await member("alumni"), await member("student")];
    const send = (uid, body, share) => user(uid, "write_team_letter", { p_body: body, ...(share === undefined ? {} : { p_share: share }) });
    const mine = (uid) => user(uid, "my_team_letters");
    await send(s, "  고마워요\r\n덕분에 잘 갔어요  ");
    await send(a, "수고했어요", true);
    assert.deepEqual((await mine(s)).map((l) => [l.body, l.share_ok]), [["고마워요\n덕분에 잘 갔어요", false]]);
    assert.deepEqual((await mine(a)).map((l) => [l.body, l.share_ok]), [["수고했어요", true]]);
    assert.deepEqual(await mine(x), []);
    for (const body of ["", " \n ", "가".repeat(501)]) await fails(send(s, body), /LETTER_LENGTH/);
    for (const body of ["010-1234-5678", "a@b.com", "https://x.y"]) await fails(send(s, body), /LETTER_BLOCKED/);
    await send(s, "가".repeat(500));
    for (let i = 0; i < 3; i++) await send(s, "또 써요");
    await fails(send(s, "여섯 번째"), /TEAM_LETTER_FULL/);

    // 가입 전 계정, 비로그인, 테이블 직접 접근
    const guest = await authUser("guest-team@example.com");
    await fails(send(guest, "안녕하세요"), /NOT_ONBOARDED/);
    for (const [fn, args] of [["write_team_letter", { p_body: "안녕" }], ["my_team_letters", {}]]) {
      await fails(call("anon", null, fn, args), /permission denied/);
    }
    for (const role of ["anon", "authenticated"]) await fails(as(role, s, "select * from public.team_letters"), /permission denied/);
    assert.equal((await as("service_role", null, "select body from public.team_letters")).length, 6);
    await fails(as("service_role", null, "update public.team_letters set body = 'x'"), /permission denied/);

    // 선택 동의는 쓴 사람만 바꾼다.
    const [{ id }] = await mine(a);
    await fails(user(x, "set_team_letter_share", { p_id: id, p_on: false }), /FORBIDDEN/);
    await user(a, "set_team_letter_share", { p_id: id, p_on: false });
    assert.equal((await mine(a))[0].share_ok, false);

    await root("delete from auth.users where id = $1", [s]);
    assert.equal((await root("select 1 from public.team_letters")).length, 1);
    await admin("purge_personal_data", { p_force: true });
    assert.equal((await root("select 1 from public.team_letters")).length, 0);
  },

  "편지 10) 안내 메일 기록은 두 종류만 더하고, 0025는 기존 데이터와 함수의 결과를 바꾸지 않는다": async () => {
    const add = "insert into public.email_log (match_id, kind) values ($1, $2)";
    const current = db;
    db = await createDb("0024");
    try {
      await root("update public.app_settings set match_deadline = now() + interval '1 day', proof_deadline = now() + interval '3 days'");
      const done = await finished();
      const live = await confirmed(20000);
      await reportMatch(live.student, live.id);
      for (const kind of ["proof_request", "proof_review", "pending_notice", "accept_reminder"]) await as("service_role", null, add, [live.id, kind]);
      await fails(as("service_role", null, add, [done.id, "letter_write"]), /check constraint/);

      // 새로 생기는 letter 항목만 빼고 비교한다.
      const old = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "letter"));
      const snapshot = async () => {
        const mine = async (uid) => (await user(uid, "my_matches")).map(old);
        const board = await dashboard();
        return {
          mine: [await mine(done.student), await mine(done.alumni), await mine(live.student), await mine(live.alumni)],
          board: { ...board, reports: board.reports.map(old) },
          mails: await root("select * from public.email_log order by id"), total: await total(), stats: await stats(),
        };
      };
      const defs = async () => new Map((await root(`
        select p.oid::regprocedure::text as sig, pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') as def
        from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)`)).map((f) => [f.sig, f.def]));
      const [before, defsBefore] = [await snapshot(), await defs()];
      await migrate(db, "0025", "0025");
      assert.deepEqual(await snapshot(), before);
      const after = await defs();
      assert.deepEqual([...defsBefore].filter(([sig, def]) => after.get(sig) !== def).map(([sig]) => sig.split("(")[0].replace("public.", "")).sort(),
        ["admin_dashboard", "my_matches", "purge_personal_data"]);

      // 적용 전에 끝난 매칭에도 바로 쓸 수 있고, 진행 중이던 매칭은 그대로 이어진다.
      await write(done.student, done.id);
      await finish(live);
      for (const kind of ["letter_write", "letter_arrived"]) await as("service_role", null, add, [done.id, kind]);
      await fails(as("service_role", null, add, [done.id, "letter"]), /check constraint/);
      const columns = await root("select column_name as c from information_schema.columns where table_name = 'email_log' order by ordinal_position");
      assert.deepEqual(columns.map((x) => x.c), ["id", "match_id", "kind", "provider_id", "sent_at"]);
    } finally {
      await db.close();
      db = current;
    }
  },
};
// ───── 실행: 테스트마다 초기화 ─────
db = await createDb();
const [defaults] = await root(`
  select cap_total, cap_warn, cap_per_person, paused, require_manual_verification,
         match_deadline = '2026-12-23 23:59+09' as match_ok,
         proof_deadline = '2026-12-25 23:59+09' as proof_ok,
         taxi_enabled, openchat_url,
         taxi_open_at = '2026-12-23 22:00+09' as taxi_open_ok,
         taxi_close_at = '2026-12-24 06:00+09' as taxi_close_ok
  from public.app_settings`);
assert.deepEqual(defaults, {
  cap_total: 9900000, cap_warn: 7000000, cap_per_person: 50000, paused: false,
  require_manual_verification: false, match_ok: true, proof_ok: true,
  taxi_enabled: true, openchat_url: null, taxi_open_ok: true, taxi_close_ok: true,
});
const filter = process.argv[2] ?? "";
const selected = Object.entries(tests).filter(([name]) => name.includes(filter));
let failed = 0;
for (const [name, fn] of selected) {
  await db.exec(`
    alter table public.audit_log disable trigger all;
    truncate auth.users, storage.objects, public.profiles, public.posts, public.matches,
      public.match_payouts, public.reports, public.audit_log cascade;
    alter table public.audit_log enable trigger all;
    delete from public.app_settings;
    -- 테스트 결과가 실행 날짜에 좌우되지 않도록 기한을 실행 시점 기준으로 둔다.
    insert into public.app_settings (id, match_deadline, proof_deadline, taxi_open_at, taxi_close_at)
      values (1, now() + interval '1 day', now() + interval '3 days',
              now() - interval '1 hour', now() + interval '7 hours');`);
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name}\n`, e);
  }
}
const count = selected.length;
console.log(`\n${count - failed}/${count} 통과`);
await db.close();
process.exit(failed ? 1 : 0);
