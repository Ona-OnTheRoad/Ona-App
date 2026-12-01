/**
 * Applies migration 097 (per-minute deadline sweep) to a stand-in schema with
 * stub `cron` / `net` schemas and proves: it only installs when the host and
 * secret are configured, the stored command targets the sweep route with a
 * Bearer header read from config (no secret in cron.job), install is
 * idempotent, and anon / signed-in users cannot run the helpers.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, "../../../../supabase/migrations/20261201_097_minute_sweep_pgcron.sql"),
  "utf8",
);

const STUBS = `
  create role service_role; create role anon; create role authenticated;
  create schema cron;
  create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text, active boolean default true);
  create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as
    $$ insert into cron.job(jobname, schedule, command) values (p_name, p_schedule, p_command) returning jobid $$;
  create function cron.unschedule(p_name text) returns boolean language sql as
    $$ with d as (delete from cron.job where jobname = p_name returning 1) select exists(select 1 from d) $$;
  create schema net;
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;

  create table public.ona_cron_config (name text primary key, value text not null, updated_at timestamptz not null default now());
  create function public.is_valid_cron_origin(p_value text) returns boolean language sql immutable set search_path = '' as
    $$ select coalesce(p_value ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$', false) $$;
`;

let db: PGlite;
const install = async () =>
  (await db.query<{ r: Record<string, unknown> }>("select public.install_minute_sweep_cron() r")).rows[0].r;
const jobs = async () =>
  (await db.query<{ jobname: string; schedule: string; command: string }>(
    "select jobname, schedule, command from cron.job where jobname = 'ona-deadline-sweep'",
  )).rows;
const can = async (role: string, fn: string) =>
  (await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', '${fn}', 'execute') ok`)).rows[0].ok;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUBS);
  await db.exec(MIGRATION); // nothing configured yet: must be a no-op, not an error
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("migration 097: per-minute deadline sweep", () => {
  it("installs nothing on migrate while host and secret are unconfigured", async () => {
    expect(await jobs()).toHaveLength(0);
  });

  it("reports what is missing, in order", async () => {
    expect((await install()).reason).toBe("needs_url");
    await db.exec("insert into public.ona_cron_config(name, value) values ('payout_retry_url', 'http://insecure.example')");
    expect((await install()).reason).toBe("invalid_url");
    await db.exec("update public.ona_cron_config set value = 'https://app.example.com' where name = 'payout_retry_url'");
    expect((await install()).reason).toBe("needs_secret");
    expect(await jobs()).toHaveLength(0);
  });

  it("schedules a every-minute job against the sweep route with the secret read from config", async () => {
    await db.exec("insert into public.ona_cron_config(name, value) values ('payout_retry_secret', 'S3CRET-VALUE')");
    const res = await install();
    expect(res.ok).toBe(true);
    expect(res.endpoint).toBe("https://app.example.com/api/jobs/deadline-sweep");
    const [job] = await jobs();
    expect(job.schedule).toBe("* * * * *");
    expect(job.command).toContain("/api/jobs/deadline-sweep");
    expect(job.command).toContain("'Authorization', 'Bearer ' ||");
    expect(job.command).toContain("timeout_milliseconds := 30000");
    // the secret and host are looked up at run time, never embedded in cron.job
    expect(job.command).not.toContain("S3CRET-VALUE");
    expect(job.command).not.toContain("app.example.com");
  });

  it("is idempotent: reinstalling leaves exactly one job", async () => {
    await install();
    await install();
    expect(await jobs()).toHaveLength(1);
  });

  it("status reports the job and never leaks the secret", async () => {
    const r = await db.query<{ s: Record<string, unknown> }>("select public.minute_sweep_cron_status() s");
    const s = r.rows[0].s;
    expect(s.secret_configured).toBe(true);
    expect(JSON.stringify(s)).not.toContain("S3CRET-VALUE");
    expect((s.jobs as Record<string, unknown>)["ona-deadline-sweep"]).toBeTruthy();
  });

  it("only the server can run the helpers", async () => {
    for (const fn of ["public.install_minute_sweep_cron()", "public.minute_sweep_cron_status()"]) {
      expect(await can("anon", fn), `anon ${fn}`).toBe(false);
      expect(await can("authenticated", fn), `authenticated ${fn}`).toBe(false);
      expect(await can("service_role", fn), `service_role ${fn}`).toBe(true);
    }
  });

  it("re-applying the migration with config present installs the job automatically", async () => {
    await db.exec("select cron.unschedule('ona-deadline-sweep')");
    expect(await jobs()).toHaveLength(0);
    await db.exec(MIGRATION);
    expect(await jobs()).toHaveLength(1);
  });
});
