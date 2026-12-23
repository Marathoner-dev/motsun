import "server-only";
import type { LetterKind, MailKind, MailLogKind, PendingKind } from "./mail";
import { createAdminClient } from "./supabase/admin";
import type { MatchStatus, PostKind, Role } from "./types";

type Person = {
  name: string | null; student_no: string | null; department: string | null;
  grad_year: number | null; email: string | null; school_account: boolean;
};
export type AdminMatch = {
  id: string; status: MatchStatus; amount: number; final_amount: number | null;
  initiated_by: string | null; student_id: string | null; anonymous: boolean;
  reject_reason: string | null; resubmit_until: string | null;
  created_at: string; confirmed_at: string | null; proof_submitted_at: string | null;
  paid_at: string | null; completed_at: string | null;
  student: Person | null; alumni: Person | null;
  post: { kind: PostKind; region: string | null; transport: string[] } | null;
  /** 귀가 택시로 이어진 매칭의 방 */
  ride: { region: string; area: string | null } | null;
  mails: { kind: MailLogKind; sent_at: string }[];
  /** 편지가 있으면 읽은 시각과 가린 시각만. 본문은 서버 권한으로도 읽지 못한다. */
  letter: { read_at: string | null; hidden_at: string | null } | null;
  dueAt: string;
};

const PAGE = 1000;
const PERSON = "name, student_no, department, grad_year, email, school_account";

/** 관리자 전용. 호출 전에 requireAdmin()으로 권한을 확인한다. 계좌와 증빙 이미지는 읽지 않는다. */
export async function getAdminMatches(): Promise<AdminMatch[]> {
  const db = createAdminClient();
  await db.rpc("expire_stale_matches");
  // 한 번에 1,000건까지만 읽히므로 끝까지 나눠 읽는다. 빠진 건이 있으면 메일 대상도 빠진다.
  const page = (from: number) =>
    db.from("matches").select(`
      id, status, amount, final_amount, initiated_by, student_id, anonymous, reject_reason, resubmit_until,
      created_at, confirmed_at, proof_submitted_at, paid_at, completed_at,
      student:profiles!matches_student_id_fkey(${PERSON}),
      alumni:profiles!matches_alumni_id_fkey(${PERSON}),
      post:posts(kind, region, transport),
      ride:rides!matches_ride_id_fkey(region, area),
      mails:email_log(kind, sent_at),
      letter:letters(read_at, hidden_at)
    `).order("created_at", { ascending: false }).order("id").range(from, from + PAGE - 1)
      .returns<Omit<AdminMatch, "dueAt">[]>();
  const readAll = async () => {
    const rows = new Map<string, Omit<AdminMatch, "dueAt">>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await page(from);
      if (error) throw new Error(`admin matches: ${error.message}`);
      data.forEach((m) => rows.set(m.id, m));
      if (data.length < PAGE) return [...rows.values()];
    }
  };
  const [matches, settings] = await Promise.all([
    readAll(),
    db.from("app_settings").select("proof_deadline").eq("id", 1).single<{ proof_deadline: string }>(),
  ]);
  if (settings.error) throw new Error(`settings: ${settings.error.message}`);
  const deadline = settings.data.proof_deadline;
  return matches.map((m) => ({
    ...m,
    // 매칭마다 한 통이라 객체로 오지만, API가 배열로 주더라도 같은 값이 되게 한다.
    letter: [m.letter].flat()[0] ?? null,
    dueAt: m.resubmit_until && Date.parse(m.resubmit_until) > Date.parse(deadline) ? m.resubmit_until : deadline,
  }));
}

/** 관리자 전용. 신청받는 중인 제안 글의 지원 받기 자동 수락을 하나도 켜지 않은 졸업생의 이메일. */
export async function autoAcceptEmails(): Promise<string[]> {
  const { data, error } = await createAdminClient().from("posts")
    .select("auto_accept, author:profiles!posts_author_id_fkey(email)")
    .eq("kind", "offer").eq("status", "open").gt("slots_left", 0)
    .returns<{ auto_accept: boolean; author: { email: string | null } | null }[]>();
  if (error) throw new Error(`offers: ${error.message}`);
  const on = new Set(data.filter((p) => p.auto_accept).map((p) => p.author?.email));
  return [...new Set(data.flatMap((p) => p.author?.email && !on.has(p.author.email) ? [p.author.email] : []))].sort();
}

/** 관리자 전용. 가입한 지 20분이 지났는데 글도 신청도 남긴 적이 없는 재학생의 이메일. 먼저 가입한 순서. */
export async function idleStudentEmails(): Promise<string[]> {
  const db = createAdminClient();
  const [students, posts, matches] = await Promise.all([
    db.from("profiles").select("id, email").eq("role", "student").is("purged_at", null)
      .lt("created_at", new Date(Date.now() - 20 * 60_000).toISOString()).order("created_at").order("id"),
    db.from("posts").select("author_id"),
    db.from("matches").select("student_id"),
  ]);
  const error = students.error ?? posts.error ?? matches.error;
  if (error) throw new Error(`idle students: ${error.message}`);
  const used = new Set([...posts.data!.map((p) => p.author_id), ...matches.data!.map((m) => m.student_id)]);
  return [...new Set(students.data!.flatMap((s) => s.email && !used.has(s.id) ? [s.email as string] : []))];
}

/** 지금 단계에서 보낼 수 있는 메일. 없으면 null. */
export function mailKindFor(m: AdminMatch): MailKind | null {
  if (m.status === "confirmed" && m.student?.email) return "proof_request";
  if (m.status === "proof_submitted" && m.alumni?.email) return "proof_review";
  return null;
}

/**
 * 수락 대기 신청의 신청자(pending_notice)나 수락할 글쓴이(accept_reminder).
 * 한 사람에게 여러 건이 걸려 있어도 한 번만 담는다. 신청자 안내는 한 번만, 수락 요청은 마지막 발송 후 2시간이 지나면 다시 보낼 수 있다.
 */
const ACCEPT_AGAIN_MS = 2 * 3600_000;
export function pendingPeople(all: AdminMatch[], kind: PendingKind): { email: string; role: Role; matchIds: string[]; lastSent: number }[] {
  const now = Date.now();
  const people = new Map<string, { email: string; role: Role; matchIds: string[]; lastSent: number }>();
  for (const m of all) {
    if (m.status !== "pending" || !m.initiated_by) continue;
    const byStudent = m.initiated_by === m.student_id;
    const role: Role = byStudent === (kind === "pending_notice") ? "student" : "alumni";
    const email = (role === "student" ? m.student : m.alumni)?.email;
    if (!email) continue;
    const p = people.get(email) ?? { email, role, matchIds: [], lastSent: 0 };
    p.matchIds.push(m.id);
    for (const x of m.mails) if (x.kind === kind) p.lastSent = Math.max(p.lastSent, Date.parse(x.sent_at));
    people.set(email, p);
  }
  return [...people.values()].filter((p) => !p.lastSent || (kind === "accept_reminder" && now - p.lastSent >= ACCEPT_AGAIN_MS));
}

/**
 * 편지 안내를 받을 사람. letter_write는 끝난 매칭에 편지를 안 쓴 재학생, letter_arrived는 안 읽은 편지가 있는 졸업생.
 * 같은 안내는 한 사람에게 한 번만 간다. 어느 매칭으로든 이미 받았으면 뺀다.
 */
export function letterPeople(all: AdminMatch[], kind: LetterKind): { email: string; matchIds: string[] }[] {
  const people = new Map<string, { email: string; matchIds: string[] }>();
  const sent = new Set<string>();
  for (const m of all) {
    const email = (kind === "letter_write" ? m.student : m.alumni)?.email;
    if (!email) continue;
    if (m.mails.some((x) => x.kind === kind)) sent.add(email);
    const due = kind === "letter_write"
      ? m.status === "completed" && !m.letter && m.alumni
      : m.letter && !m.letter.read_at && !m.letter.hidden_at;
    if (!due) continue;
    const p = people.get(email) ?? { email, matchIds: [] };
    p.matchIds.push(m.id);
    people.set(email, p);
  }
  return [...people.values()].filter((p) => !sent.has(p.email));
}

/** 지금 단계에 들어온 뒤 같은 메일을 보낸 시각. 반려나 재제출이 있으면 새로 보낼 수 있다. */
export function lastMail(m: AdminMatch, kind: MailKind): string | null {
  const since = kind === "proof_review"
    ? m.proof_submitted_at
    : m.reject_reason && m.resubmit_until
      ? new Date(Date.parse(m.resubmit_until) - 48 * 3600_000).toISOString()
      : m.confirmed_at;
  const sent = m.mails
    .filter((x) => x.kind === kind && (!since || Date.parse(x.sent_at) >= Date.parse(since)))
    .map((x) => x.sent_at).sort();
  return sent.at(-1) ?? null;
}

/** 증빙 재안내 대상. 반려되지 않은 증빙 전 매칭 중 30분 안에 증빙 안내를 받지 않은 건. */
const PROOF_AGAIN_MS = 30 * 60_000;
export function proofAgainTargets(all: AdminMatch[]): AdminMatch[] {
  const now = Date.now();
  return all.filter((m) => {
    if (mailKindFor(m) !== "proof_request" || m.reject_reason) return false;
    const last = lastMail(m, "proof_request");
    return !last || now - Date.parse(last) > PROOF_AGAIN_MS;
  });
}
