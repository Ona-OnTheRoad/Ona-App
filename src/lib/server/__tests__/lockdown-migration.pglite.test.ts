/**
 * Applies migration 092 to a stand-in schema that reproduces the exposed state
 * found in the audit (PUBLIC-executable definer functions, `FOR ALL USING (true)`
 * policies, unlocked tables) and proves each hole is closed and the migration
 * is idempotent.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261129_092_lock_down_rpcs_and_tables.sql"),
  "utf8",
);

let db: PGlite;

const can = async (role: string, sql: string) =>
  (await db.query<{ ok: boolean }>(sql.replace("$ROLE", role))).rows[0].ok;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role service_role; create role anon; create role authenticated;
    create schema if not exists auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;

    create table public.profiles (id uuid primary key default gen_random_uuid(), email text, phone text);
    grant select on public.profiles to anon, authenticated;
    alter table public.profiles enable row level security;
    create policy "Service role manage deletion" on public.profiles for all using (true) with check (true);

    create table public.repair_pro_guarantors (id uuid primary key default gen_random_uuid(), user_id uuid, full_name text);
    alter table public.repair_pro_guarantors enable row level security;
    create policy "Service role manage guarantors" on public.repair_pro_guarantors for all using (true) with check (true);
    grant all on public.repair_pro_guarantors to anon, authenticated;

    create table public.profile_audit_log (id uuid primary key default gen_random_uuid(), user_id uuid);
    alter table public.profile_audit_log enable row level security;
    create policy "Service role insert audit logs" on public.profile_audit_log for insert with check (true);
    grant all on public.profile_audit_log to anon, authenticated;

    create table public.ona_express_pool (id uuid primary key default gen_random_uuid());
    create table public.ona_express_payments (id uuid primary key default gen_random_uuid());
    grant all on public.ona_express_pool, public.ona_express_payments to anon, authenticated;

    create table public.messages (id uuid primary key default gen_random_uuid());
    create table public.conversations (id uuid primary key default gen_random_uuid());
    create table public.reviews (id uuid primary key default gen_random_uuid());
    create table public.pro_reviews (id uuid primary key default gen_random_uuid());
    create table public.bookings (id uuid primary key default gen_random_uuid());
    grant all on public.messages, public.conversations, public.reviews, public.pro_reviews, public.bookings to anon, authenticated;

    create table public.name_change_requests (
      id uuid primary key default gen_random_uuid(), user_id uuid not null,
      status text not null default 'pending');
    grant all on public.name_change_requests to anon, authenticated;

    -- definer functions that (like the real ones) were only GRANTed to service_role,
    -- leaving the default PUBLIC execute in place
    create function public.credit_wallet_debit(p_user_id uuid, p_amount numeric, p_tx_type text, a text, b text, c text) returns int language sql security definer as $$ select 1 $$;
    create function public.credit_wallet_release(p_user_id uuid, p_amount numeric, a text, b text, c text) returns int language sql security definer as $$ select 1 $$;
    create function public.ensure_user_role(uid uuid, rtype text) returns void language sql security definer as $$ select $$;
    create function public.purge_expired_deletions() returns int language sql security definer as $$ select 0 $$;
    create function public.rls_helper_untouched() returns boolean language sql security definer as $$ select true $$;
  `);
  await db.exec(MIGRATION);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("migration 092: lock down definer functions and tables", () => {
  it("precondition: the stand-in schema really was exposed (so the test is meaningful)", async () => {
    const raw = new PGlite();
    await raw.exec(`create role anon; create function f() returns int language sql security definer as $$ select 1 $$;`);
    const r = await raw.query<{ ok: boolean }>("select has_function_privilege('anon','f()','execute') ok");
    expect(r.rows[0].ok).toBe(true);
    await raw.close();
  });

  it.each([
    "credit_wallet_debit(uuid, numeric, text, text, text, text)",
    "credit_wallet_release(uuid, numeric, text, text, text)",
    "ensure_user_role(uuid, text)",
    "purge_expired_deletions()",
  ])("%s: anon / signed-in users can no longer execute it, the server still can", async (sig) => {
    const fn = `public.${sig}`;
    expect(await can("anon", `select has_function_privilege('$ROLE', '${fn}', 'execute') ok`)).toBe(false);
    expect(await can("authenticated", `select has_function_privilege('$ROLE', '${fn}', 'execute') ok`)).toBe(false);
    expect(await can("service_role", `select has_function_privilege('$ROLE', '${fn}', 'execute') ok`)).toBe(true);
  });

  it("does not touch unrelated functions", async () => {
    expect(await can("authenticated", `select has_function_privilege('$ROLE','public.rls_helper_untouched()','execute') ok`)).toBe(true);
  });

  it("the 'USING (true)' policies now apply to the service role only", async () => {
    const r = await db.query<{ policyname: string; roles: string[] }>(
      `select policyname, roles::text[] as roles from pg_policies
       where policyname in ('Service role manage deletion','Service role manage guarantors','Service role insert audit logs')`,
    );
    expect(r.rows).toHaveLength(3);
    for (const row of r.rows) expect(row.roles, row.policyname).toEqual(["service_role"]);
  });

  it("anon can no longer read profiles; signed-in reads are unchanged", async () => {
    expect(await can("anon", `select has_table_privilege('$ROLE','public.profiles','select') ok`)).toBe(false);
    expect(await can("authenticated", `select has_table_privilege('$ROLE','public.profiles','select') ok`)).toBe(true);
  });

  it("guarantor + audit tables: anon locked out, audit writes removed from clients", async () => {
    expect(await can("anon", `select has_table_privilege('$ROLE','public.repair_pro_guarantors','select') ok`)).toBe(false);
    expect(await can("anon", `select has_table_privilege('$ROLE','public.profile_audit_log','select') ok`)).toBe(false);
    expect(await can("authenticated", `select has_table_privilege('$ROLE','public.profile_audit_log','insert') ok`)).toBe(false);
    expect(await can("authenticated", `select has_table_privilege('$ROLE','public.profile_audit_log','select') ok`)).toBe(true);
  });

  it("express tables: RLS forced and no client access at all", async () => {
    for (const t of ["ona_express_pool", "ona_express_payments"]) {
      const rls = await db.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
        `select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.${t}'::regclass`,
      );
      expect(rls.rows[0], t).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
      for (const role of ["anon", "authenticated"]) {
        for (const priv of ["select", "insert", "update", "delete"]) {
          expect(await can(role, `select has_table_privilege('$ROLE','public.${t}','${priv}') ok`), `${role} ${priv} ${t}`).toBe(false);
        }
      }
    }
  });

  it("chat / review tables: clients can't write, can still read (realtime)", async () => {
    for (const t of ["messages", "conversations", "reviews", "pro_reviews", "bookings"]) {
      for (const role of ["anon", "authenticated"]) {
        for (const priv of ["insert", "update", "delete"]) {
          expect(await can(role, `select has_table_privilege('$ROLE','public.${t}','${priv}') ok`), `${role} ${priv} ${t}`).toBe(false);
        }
      }
      expect(await can("authenticated", `select has_table_privilege('$ROLE','public.${t}','select') ok`), t).toBe(true);
    }
  });

  it("name change requests: a user can only file a 'pending' one and can't edit it afterwards", async () => {
    const pol = await db.query<{ with_check: string }>(
      `select with_check from pg_policies where tablename='name_change_requests' and policyname='Users create own requests'`,
    );
    expect(pol.rows[0].with_check).toContain("pending");
    expect(await can("authenticated", `select has_table_privilege('$ROLE','public.name_change_requests','update') ok`)).toBe(false);
  });

  it("is idempotent and tolerates missing tables", async () => {
    await expect(db.exec(MIGRATION)).resolves.not.toThrow();
    const bare = new PGlite();
    await bare.exec(`create role service_role; create role anon; create role authenticated; create table public.profiles (id uuid);`);
    await expect(bare.exec(MIGRATION)).resolves.not.toThrow();
    await bare.close();
  });
});
