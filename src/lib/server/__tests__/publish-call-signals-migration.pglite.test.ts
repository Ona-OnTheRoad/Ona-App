/**
 * Applies migration 096 on a real Postgres (PGlite) and proves call_signals joins
 * the supabase_realtime publication, nothing else changes, it works whether or
 * not the table is already published, and the table's read policy still limits
 * rows to the sender and recipient.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261130_096_publish_call_signals.sql"),
  "utf8",
);
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";

let db: PGlite;
const published = async () =>
  (await db.query<{ tablename: string }>(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)).rows.map(
    (r) => r.tablename,
  );
const seeAs = async (uid: string) => {
  await db.exec(`set role app_user; select set_config('app.uid', '${uid}', false)`);
  const r = await db.query<{ id: string }>(`select id from public.call_signals order by id`);
  await db.exec(`reset role`);
  return r.rows.map((x) => x.id);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role app_user;
    create function public.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create table public.messages (id int);
    create table public.call_signals (
      id text primary key, to_user_id uuid not null, from_user_id uuid not null,
      payload jsonb not null default '{}'
    );
    alter table public.call_signals enable row level security;
    create policy call_signals_select_inbox on public.call_signals for select
      using (public.uid() = to_user_id or public.uid() = from_user_id);
    grant select on public.call_signals to app_user;
    insert into public.call_signals values ('ab', '${B}', '${A}', '{"sdp":"x"}');
    create publication supabase_realtime for table public.messages;
  `);
});
afterAll(async () => db.close());

describe("migration 096: publish call_signals", () => {
  it("before: call_signals is not published", async () => {
    expect(await published()).toEqual(["messages"]);
  });

  it("applies cleanly and publishes call_signals, leaving the rest alone", async () => {
    await db.exec(MIGRATION);
    expect(await published()).toEqual(["call_signals", "messages"]);
  });

  it("is idempotent", async () => {
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    expect(await published()).toEqual(["call_signals", "messages"]);
  });

  it("the row-level policy still shows a signal only to its sender and recipient", async () => {
    expect(await seeAs(A)).toEqual(["ab"]);
    expect(await seeAs(B)).toEqual(["ab"]);
    expect(await seeAs(C)).toEqual([]);
  });
});
