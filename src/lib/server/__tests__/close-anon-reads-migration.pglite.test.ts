/**
 * Applies migration 093 to a stand-in schema that reproduces the exposed state
 * (anon can read every Pro's live coordinates, new tables default to anon access,
 * public avatars bucket with no limits) and proves each hole is closed, nothing
 * else changed, and the migration is idempotent.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261130_093_close_anon_reads.sql"),
  "utf8",
);

let db: PGlite;
const can = async (role: string, priv: string, table: string) =>
  (await db.query<{ ok: boolean }>(`select has_table_privilege('${role}', '${table}', '${priv}') ok`)).rows[0].ok;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated, service_role;

    -- migration 002: every future table in public is granted to anon
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

    -- migration 049: pro_presence readable by anon
    create table public.pro_presence (user_id uuid primary key, lat double precision, lng double precision, is_online boolean);
    alter table public.pro_presence enable row level security;
    create policy pro_presence_select on public.pro_presence for select using (true);
    create policy pro_presence_update_own on public.pro_presence for update to authenticated using (true);
    grant select on public.pro_presence to anon, authenticated;
    grant insert, update, delete on public.pro_presence to authenticated;
    insert into public.pro_presence values (gen_random_uuid(), 6.5, 3.4, true);

    create schema storage;
    create table storage.buckets (id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    insert into storage.buckets values ('avatars', true, null, null), ('shop-media', true, null, null);
  `);
}, 30_000);
afterAll(async () => db.close());

describe("migration 093: close anonymous reads", () => {
  it("before: anon can read every Pro's live location", async () => {
    expect(await can("anon", "select", "public.pro_presence")).toBe(true);
  });

  it("applies cleanly", async () => {
    await db.exec(MIGRATION);
  });

  it("anon can no longer read pro_presence, signed-in users still can", async () => {
    expect(await can("anon", "select", "public.pro_presence")).toBe(false);
    expect(await can("authenticated", "select", "public.pro_presence")).toBe(true);
    // really through RLS as well: anon sees nothing, authenticated sees the row
    await db.exec("set role anon");
    await expect(db.query("select * from public.pro_presence")).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role authenticated");
    expect((await db.query("select * from public.pro_presence")).rows).toHaveLength(1);
    await db.exec("reset role");
  });

  it("the policy is now scoped to signed-in users and others are untouched", async () => {
    const { rows } = await db.query<{ policyname: string; roles: string[] }>(
      `select policyname, roles::text[] roles from pg_policies where tablename = 'pro_presence' order by 1`,
    );
    expect(rows.find((r) => r.policyname === "pro_presence_select")?.roles).toEqual(["authenticated"]);
    expect(rows.map((r) => r.policyname)).toContain("pro_presence_update_own");
    expect(await can("authenticated", "update", "public.pro_presence")).toBe(true);
  });

  it("a table created AFTER the migration is closed to anon by default", async () => {
    await db.exec("create table public.some_new_table (id int)");
    expect(await can("anon", "select", "public.some_new_table")).toBe(false);
    expect(await can("anon", "insert", "public.some_new_table")).toBe(false);
    expect(await can("service_role", "select", "public.some_new_table")).toBe(true);
    expect(await can("authenticated", "select", "public.some_new_table")).toBe(true);
  });

  it("limits the avatars bucket to 2 MB images and leaves other buckets alone", async () => {
    const { rows } = await db.query<{ id: string; file_size_limit: string | null; allowed_mime_types: string[] | null }>(
      `select id, file_size_limit, allowed_mime_types from storage.buckets order by id`,
    );
    const avatars = rows.find((r) => r.id === "avatars")!;
    expect(Number(avatars.file_size_limit)).toBe(2 * 1024 * 1024);
    expect(avatars.allowed_mime_types).toEqual(["image/jpeg", "image/png", "image/webp"]);
    const shop = rows.find((r) => r.id === "shop-media")!;
    expect(shop.file_size_limit).toBeNull();
    expect(shop.allowed_mime_types).toBeNull();
  });

  it("is idempotent and tolerates a database without pro_presence", async () => {
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    await db.exec("drop table public.pro_presence");
    await db.exec(MIGRATION); // guarded by to_regclass: no error
    expect(await can("anon", "select", "public.some_new_table")).toBe(false);
  });
});
