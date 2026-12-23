// pglite 위에 Supabase의 auth/storage 스키마와 역할을 흉내 내고 마이그레이션을 적용한다.
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";

const STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz,
    raw_app_meta_data jsonb default '{}'
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  grant usage on schema auth to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text, owner uuid,
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;

  -- 실제 Supabase처럼 새 객체에 넓은 권한을 자동으로 준다. 마이그레이션이 이를 걷어내는지 확인하기 위함.
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const DIR = new URL("../supabase/migrations/", import.meta.url);

/** from 이상 to 이하 번호(예: "0008")의 마이그레이션만 차례로 적용한다. */
export async function migrate(db, from = "0001", to = "9999") {
  const files = (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files.filter((f) => f.slice(0, 4) >= from && f.slice(0, 4) <= to)) {
    await db.exec(await readFile(new URL(file, DIR), "utf8"));
  }
}

export async function createDb(to) {
  const db = new PGlite();
  await db.exec(STUB);
  await migrate(db, "0001", to);
  return db;
}
