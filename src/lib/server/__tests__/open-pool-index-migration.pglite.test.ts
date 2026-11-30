/**
 * Applies migration 094 to a stand-in service_requests table shaped like the real
 * one (half of the old requests never had a Pro, as with cancelled/expired
 * searches) and proves: the planner uses the new index for the Pro poll query,
 * it returns exactly the same rows as without the index, the index only holds the
 * open pool, and the migration is idempotent.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261130_094_open_pool_index.sql"),
  "utf8",
);
// The exact query broadcast.ts runs for every online Pro.
const POOL_QUERY = `select id from public.service_requests
  where pairing_stage = 'sequential_pairing' and repair_pro_id is null
    and status not in ('cancelled','expired','completed','released')
  order by created_at desc limit 50`;

let db: PGlite;
const plan = async () =>
  (await db.query<{ "QUERY PLAN": string }>(`explain ${POOL_QUERY}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
const ids = async () => (await db.query<{ id: string }>(POOL_QUERY)).rows.map((r) => r.id);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create type job_status as enum ('requested','negotiating','completed','released','cancelled','expired','satisfied');
    create table public.service_requests (
      id uuid primary key default gen_random_uuid(),
      status job_status not null default 'requested',
      pairing_stage text,
      repair_pro_id uuid,
      created_at timestamptz not null default now(),
      payload text default repeat('x', 300)
    );
    create index service_requests_pro_idx on public.service_requests (repair_pro_id);
    create index service_requests_status_idx on public.service_requests (status);

    -- history: ~half of it never had a Pro (cancelled/expired before assignment)
    insert into public.service_requests (status, repair_pro_id, created_at)
    select (array['completed','released','cancelled','expired','satisfied'])[1 + (g % 5)]::job_status,
           case when g % 2 = 0 then null else gen_random_uuid() end,
           now() - (g || ' seconds')::interval
    from generate_series(1, 80000) g;
    -- the open pool, plus leftovers that must NOT be returned
    insert into public.service_requests (status, pairing_stage, repair_pro_id, created_at)
    select 'requested', 'sequential_pairing', null, now() - (g || ' seconds')::interval from generate_series(1, 120) g;
    insert into public.service_requests (status, pairing_stage, repair_pro_id, created_at)
    select 'cancelled', 'sequential_pairing', null, now() - (g || ' minutes')::interval from generate_series(1, 300) g;
    insert into public.service_requests (status, pairing_stage, repair_pro_id, created_at)
    select 'requested', 'sequential_pairing', gen_random_uuid(), now() from generate_series(1, 20) g;
    analyze public.service_requests;
  `);
}, 60_000);
afterAll(async () => db.close());

describe("migration 094: open-pool index", () => {
  let before: string[];
  let beforePlan: string;

  it("before: the poll query has no good plan (reads the whole table)", async () => {
    beforePlan = await plan();
    before = await ids();
    expect(beforePlan).toMatch(/Seq Scan/);
    expect(beforePlan).not.toMatch(/open_pool_idx/);
    expect(before).toHaveLength(50);
  });

  it("applies cleanly", async () => {
    await db.exec(MIGRATION);
    await db.exec("analyze public.service_requests");
  });

  it("after: the planner uses the new index and no longer scans the table", async () => {
    const p = await plan();
    expect(p).toMatch(/Index Scan using service_requests_open_pool_idx/);
    expect(p).not.toMatch(/Seq Scan/);
  });

  it("returns exactly the same 50 jobs as before (newest first, no cancelled or assigned ones)", async () => {
    const after = await ids();
    expect(after).toEqual(before);
    const rows = (
      await db.query<{ status: string; repair_pro_id: string | null }>(
        `select status, repair_pro_id from public.service_requests where id = any($1::uuid[])`,
        [after],
      )
    ).rows;
    expect(rows.every((r) => r.status === "requested" && r.repair_pro_id === null)).toBe(true);
  });

  it("only indexes the open pool, so it stays tiny", async () => {
    const { rows } = await db.query<{ idx: number; tbl: number }>(
      `select pg_relation_size('service_requests_open_pool_idx')::int idx, pg_relation_size('public.service_requests')::int tbl`,
    );
    expect(rows[0].idx).toBeLessThan(rows[0].tbl / 100);
  });

  it("is idempotent: running it again changes nothing", async () => {
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    const { rows } = await db.query(`select 1 from pg_indexes where indexname = 'service_requests_open_pool_idx'`);
    expect(rows).toHaveLength(1);
  });
});
