-- ============================================================================
-- Close anonymous read paths found in the security audit.
-- Idempotent; skips objects that do not exist. NOT applied automatically.
-- ============================================================================

-- 1. pro_presence holds every Pro's live lat/lng. It was readable with only the
--    public (anon) key, so anyone could track Pros in real time. Signed-in
--    clients (the app's realtime map) keep read access.
do $$
begin
  if to_regclass('public.pro_presence') is not null then
    revoke select on public.pro_presence from anon;
    drop policy if exists pro_presence_select on public.pro_presence;
    create policy pro_presence_select on public.pro_presence
      for select to authenticated using (true);
  end if;
end $$;

-- 2. Migration 002 granted ALL on every future table to anon; 065 only revoked
--    that default for authenticated. Any new table that forgot to enable RLS was
--    therefore open to the public key. Future tables are now closed by default;
--    a table that really needs anon access must grant it explicitly.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- 3. The avatars bucket is public with no limits: any user could upload any
--    file type or size into their own folder through the Storage API.
update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg','image/png','image/webp']
 where id = 'avatars';
