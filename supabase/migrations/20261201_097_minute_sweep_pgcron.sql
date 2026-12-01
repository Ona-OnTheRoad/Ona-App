-- ============================================================
-- Per-minute deadline sweep (pg_cron + pg_net)
--
-- Vercel crons in vercel.json run once a day, so pairing rings,
-- negotiation expiry, payment-window expiry and durable payment
-- lifecycle work would only progress when a user's screen happened
-- to trigger them. /api/jobs/deadline-sweep already runs all of that
-- as one bounded, lease-protected "minute scheduler"; this migration
-- only supplies the missing trigger, the same way migration 087 does
-- for payout retry.
--
-- Reuses the existing ona_cron_config keys, so no new setup if the
-- payout retry job is already installed:
--   payout_retry_url     https origin of the production host
--   payout_retry_secret  same value as CRON_SECRET on the host
-- Neither is stored in cron.job; both are read on every run.
--
-- Setup (SQL editor, pg_cron + pg_net enabled), only if not done already:
--   select public.set_cron_secret('payout_retry_url', 'https://<host>');
--   select public.set_cron_secret('payout_retry_secret', '<CRON_SECRET>');
--   select public.install_minute_sweep_cron();
-- Verify:  select public.minute_sweep_cron_status();
--          select * from cron.job_run_details order by start_time desc limit 5;
-- ============================================================

create or replace function public.install_minute_sweep_cron()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from public.ona_cron_config where name = 'payout_retry_url';
  select value into v_secret from public.ona_cron_config where name = 'payout_retry_secret';

  if v_url is null or v_url = '' then
    return jsonb_build_object('ok', false, 'reason', 'needs_url',
      'msg', 'Seed the origin first: '
            'select public.set_cron_secret(''payout_retry_url'', ''https://<host>'')');
  end if;
  if not public.is_valid_cron_origin(v_url) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_url',
      'msg', 'payout_retry_url must be an https origin with no path');
  end if;
  if v_secret is null or v_secret = '' then
    return jsonb_build_object('ok', false, 'reason', 'needs_secret',
      'msg', 'Seed the secret first (same value as CRON_SECRET on the host): '
            'select public.set_cron_secret(''payout_retry_secret'', ''...'')');
  end if;
  if to_regclass('cron.job') is null then
    return jsonb_build_object('ok', false, 'reason', 'needs_pg_cron',
      'msg', 'pg_cron extension is not enabled');
  end if;
  if not exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname = 'http_post'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'needs_pg_net',
      'msg', 'pg_net extension is not enabled (Supabase dashboard > Database > Extensions)');
  end if;

  if exists (select 1 from cron.job where jobname = 'ona-deadline-sweep') then
    perform cron.unschedule('ona-deadline-sweep');
  end if;

  -- pg_net is asynchronous; the 30 s timeout only bounds the HTTP wait.
  -- Overlapping runs are harmless: the route holds a sweep lease.
  perform cron.schedule(
    'ona-deadline-sweep',
    '* * * * *',
    $job$select net.http_post(
      url := (select value from public.ona_cron_config
               where name = 'payout_retry_url') || '/api/jobs/deadline-sweep',
      body := '{}'::jsonb,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select value from public.ona_cron_config
                                        where name = 'payout_retry_secret')
      ),
      timeout_milliseconds := 30000
    )$job$
  );

  return jsonb_build_object('ok', true,
    'job', 'ona-deadline-sweep', 'schedule', '* * * * *',
    'endpoint', v_url || '/api/jobs/deadline-sweep',
    'installed_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
end;
$fn$;

-- Ops view. Never returns the secret.
create or replace function public.minute_sweep_cron_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_jobs jsonb := '{}'::jsonb;
begin
  if to_regclass('cron.job') is not null then
    execute $q$
      select coalesce(jsonb_object_agg(j.jobname,
               jsonb_build_object('schedule', j.schedule, 'active', j.active)), '{}'::jsonb)
      from cron.job j
      where j.jobname in ('ona-deadline-sweep', 'ona-payout-retry')
    $q$ into v_jobs;
  end if;
  return jsonb_build_object(
    'jobs', v_jobs,
    'url', (select value from public.ona_cron_config where name = 'payout_retry_url'),
    'secret_configured',
      exists (select 1 from public.ona_cron_config
              where name = 'payout_retry_secret' and value <> ''));
end;
$fn$;

revoke all on function public.install_minute_sweep_cron() from public, anon, authenticated;
revoke all on function public.minute_sweep_cron_status() from public, anon, authenticated;
grant execute on function public.install_minute_sweep_cron() to service_role;
grant execute on function public.minute_sweep_cron_status() to service_role;

-- Install on migrate when the host and secret are already configured.
do $do$
begin
  if exists (select 1 from public.ona_cron_config where name = 'payout_retry_url')
     and exists (select 1 from public.ona_cron_config
                 where name = 'payout_retry_secret' and value <> '') then
    perform public.install_minute_sweep_cron();
  end if;
end
$do$;
