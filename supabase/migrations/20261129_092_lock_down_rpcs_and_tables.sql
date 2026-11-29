-- ============================================================================
-- Lock down database functions and tables that were reachable by anyone
-- holding the public (anon) key or any signed-in user's token.
--
-- All of these are called ONLY by the server with the service-role key
-- (verified in src/), so removing client access cannot break the app.
-- Every statement is idempotent and skips objects that do not exist.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. SECURITY DEFINER functions callable by PUBLIC.
--    Postgres grants EXECUTE to PUBLIC by default, so a function that only had
--    `GRANT ... TO service_role` was still callable through PostgREST by anyone.
--      credit_wallet_debit / credit_wallet_release : move any user's credits
--      ensure_user_role                            : add a role to any user
--      purge_expired_deletions                     : delete accounts early
-- ---------------------------------------------------------------------------
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'credit_wallet_debit',
        'credit_wallet_release',
        'ensure_user_role',
        'purge_expired_deletions'
      )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Policies written as `FOR ALL USING (true)` with no role apply to EVERY
--    role, not just the service role. Because permissive policies are OR-ed,
--    they overrode the narrower own-row policies next to them.
-- ---------------------------------------------------------------------------

-- profiles: any anon / signed-in caller could read every profile row
-- (email, phone, role, ...). The service role bypasses RLS anyway; scoping the
-- policy to it keeps the intent and removes the hole.
drop policy if exists "Service role manage deletion" on public.profiles;
create policy "Service role manage deletion"
  on public.profiles for all
  to service_role
  using (true)
  with check (true);

do $$
begin
  if to_regclass('public.repair_pro_guarantors') is not null then
    drop policy if exists "Service role manage guarantors" on public.repair_pro_guarantors;
    create policy "Service role manage guarantors"
      on public.repair_pro_guarantors for all
      to service_role
      using (true)
      with check (true);
    revoke all on public.repair_pro_guarantors from anon;
  end if;

  if to_regclass('public.profile_audit_log') is not null then
    drop policy if exists "Service role insert audit logs" on public.profile_audit_log;
    create policy "Service role insert audit logs"
      on public.profile_audit_log for insert
      to service_role
      with check (true);
    -- Audit rows are written by the server only; clients may read their own.
    revoke insert, update, delete on public.profile_audit_log from anon, authenticated;
    revoke all on public.profile_audit_log from anon;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Anonymous visitors must not read the profiles table directly.
--    (The marketplace is served by the API; nothing in the app reads profiles
--    with the anon key. Signed-in reads are unchanged.)
-- ---------------------------------------------------------------------------
revoke select on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- 4. Express tables were created after the earlier RLS sweeps and were never
--    locked: payments (user ids, provider refs, status) and the assignable pro
--    pool were open to any signed-in user.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['ona_express_pool', 'ona_express_payments']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('alter table public.%I force row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Chat and review tables: all writes go through the API (service role).
--    The direct-write policies only checked sender_id / motorist_id, so a
--    client could post into any conversation, insert reviews for any job or
--    pro, or reassign a conversation's other party. Same approach migration 077
--    used for profiles / jobs: remove client write privileges.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'messages', 'conversations', 'reviews', 'pro_reviews', 'bookings'
  ]
  loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'revoke insert, update, delete, truncate on public.%I from anon, authenticated', t
      );
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. A user must not be able to insert an already-approved name change.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.name_change_requests') is not null then
    revoke update, delete on public.name_change_requests from anon, authenticated;
    drop policy if exists "Users create own requests" on public.name_change_requests;
    create policy "Users create own requests"
      on public.name_change_requests for insert
      to authenticated
      with check (auth.uid() = user_id and status = 'pending');
  end if;
end $$;
