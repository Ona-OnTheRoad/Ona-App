/**
 * Applies migration 095 on a real Postgres (PGlite) with a stand-in
 * `supabase_realtime` publication and proves:
 *  - conversations, reviews and repair_pro_profiles leave the publication, while
 *    messages, service_requests, notifications and pro_presence stay;
 *  - a heartbeat that changes nothing a viewer can see writes no new row version
 *    (so no WAL record and no Realtime event), through both writers (plain update
 *    and upsert on conflict);
 *  - going online/offline, a changed service and real movement still write;
 *  - first inserts are untouched, and the migration is idempotent.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261130_095_trim_realtime.sql"),
  "utf8",
);

const U = "11111111-1111-1111-1111-111111111111";
let db: PGlite;

const published = async () =>
  (
    await db.query<{ tablename: string }>(
      `select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`,
    )
  ).rows.map((r) => r.tablename);
const xmin = async () =>
  (await db.query<{ x: string }>(`select xmin::text x from public.pro_presence where user_id = '${U}'`)).rows[0].x;
const row = async () =>
  (await db.query<Record<string, unknown>>(`select * from public.pro_presence where user_id = '${U}'`)).rows[0];

const upsert = (online: boolean, lat: number | null, lng: number | null, service: string | null, at: string) =>
  db.query(
    `insert into public.pro_presence (user_id, is_online, lat, lng, location_updated_at, primary_service, updated_at)
     values ($1, $2, $3, $4, $5, $6, $5)
     on conflict (user_id) do update set
       is_online = excluded.is_online, lat = excluded.lat, lng = excluded.lng,
       location_updated_at = excluded.location_updated_at,
       primary_service = excluded.primary_service, updated_at = excluded.updated_at`,
    [U, online, lat, lng, at, service],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table public.messages (id int);
    create table public.conversations (id int);
    create table public.service_requests (id int);
    create table public.repair_pro_profiles (id int);
    create table public.reviews (id int);
    create table public.notifications (id int);
    create table public.pro_presence (
      user_id uuid primary key,
      is_online boolean not null default false,
      lat double precision, lng double precision,
      location_updated_at timestamptz, primary_service text,
      updated_at timestamptz not null default now()
    );
    create publication supabase_realtime for table
      public.messages, public.conversations, public.service_requests,
      public.repair_pro_profiles, public.reviews, public.notifications, public.pro_presence;
  `);
});
afterAll(async () => db.close());

describe("migration 095: trim realtime", () => {
  it("before: all seven tables are published", async () => {
    expect(await published()).toHaveLength(7);
  });

  it("applies cleanly", async () => {
    await db.exec(MIGRATION);
  });

  it("drops only the three tables nobody listens to", async () => {
    expect(await published()).toEqual(["messages", "notifications", "pro_presence", "service_requests"]);
  });

  it("the first insert still writes", async () => {
    await upsert(true, 6.5, 3.3, "mechanic", "2026-11-30T10:00:00Z");
    expect((await row()).is_online).toBe(true);
  });

  it("a heartbeat with nothing visible changed writes no new row version", async () => {
    const before = await xmin();
    await upsert(true, 6.5, 3.3, "mechanic", "2026-11-30T10:02:00Z"); // time only
    await upsert(true, 6.50002, 3.30002, "mechanic", "2026-11-30T10:04:00Z"); // ~2 m of GPS jitter
    await db.query(`update public.pro_presence set updated_at = now() where user_id = '${U}'`);
    expect(await xmin()).toBe(before);
    expect(new Date(String((await row()).location_updated_at)).toISOString()).toBe("2026-11-30T10:00:00.000Z");
  });

  it("going offline and back online still writes", async () => {
    const a = await xmin();
    await upsert(false, 6.5, 3.3, "mechanic", "2026-11-30T10:06:00Z");
    expect((await row()).is_online).toBe(false);
    const b = await xmin();
    expect(b).not.toBe(a);
    await upsert(true, 6.5, 3.3, "mechanic", "2026-11-30T10:08:00Z");
    expect((await row()).is_online).toBe(true);
    expect(await xmin()).not.toBe(b);
  });

  it("real movement (about 550 m) still writes", async () => {
    const a = await xmin();
    await upsert(true, 6.505, 3.3, "mechanic", "2026-11-30T10:10:00Z");
    expect(await xmin()).not.toBe(a);
    expect((await row()).lat).toBe(6.505);
  });

  it("a changed service still writes", async () => {
    const a = await xmin();
    await upsert(true, 6.505, 3.3, "electrician", "2026-11-30T10:12:00Z");
    expect(await xmin()).not.toBe(a);
    expect((await row()).primary_service).toBe("electrician");
  });

  it("gaining or losing a GPS fix still writes", async () => {
    await upsert(true, null, null, "electrician", "2026-11-30T10:14:00Z");
    expect((await row()).lat).toBeNull();
    const a = await xmin();
    await upsert(true, null, null, "electrician", "2026-11-30T10:16:00Z"); // still none: no-op
    expect(await xmin()).toBe(a);
    await upsert(true, 6.5, 3.3, "electrician", "2026-11-30T10:18:00Z");
    expect((await row()).lat).toBe(6.5);
  });

  it("is idempotent: running it again changes nothing", async () => {
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    expect(await published()).toEqual(["messages", "notifications", "pro_presence", "service_requests"]);
    const { rows } = await db.query(`select 1 from pg_trigger where tgname = 'trg_pro_presence_skip_noop'`);
    expect(rows).toHaveLength(1);
  });
});
