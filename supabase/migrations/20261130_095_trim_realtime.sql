-- Trim Supabase Realtime to what the app actually listens to.
--
-- Realtime reads every change on every published table from the write-ahead log
-- and checks it against every subscriber. Two things were doing that work for
-- nobody or for almost nobody:
--
-- 1. conversations, reviews and repair_pro_profiles are published but no client
--    subscribes to them (the app listens to messages, service_requests,
--    notifications and pro_presence only). repair_pro_profiles is the busiest of
--    the three: every Pro heartbeat updates it.
--
-- 2. Every Pro heartbeat (about every 2 minutes per online Pro) rewrote the
--    pro_presence row with identical values, twice (the sync trigger and the
--    /api/pros/live upsert). Each rewrite was a change event delivered to every
--    signed-in client, and the client treats an event with no previous value as an
--    online/offline flip and refetches /api/pros each time.
--
-- Fix: drop the three unused tables from the publication, and make pro_presence
-- ignore updates that change nothing a viewer can see. Going online/offline, a
-- changed service, or moving about 55 m still publish. The map keeps refreshing
-- through the app's existing 45 s refetch; /api/pros decides Live from
-- repair_pro_profiles.location_updated_at, not from pro_presence.
--
-- Idempotent. Roll back by re-adding the tables to the publication and dropping
-- the trigger (see the end of this file).

do $$
declare
  t text;
begin
  foreach t in array array['conversations', 'reviews', 'repair_pro_profiles'] loop
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
exception
  when undefined_object then
    raise notice 'supabase_realtime publication not found; nothing to trim';
end $$;

create or replace function public.pro_presence_skip_noop()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_online is not distinct from old.is_online
     and new.primary_service is not distinct from old.primary_service
     and (
       (new.lat is null and old.lat is null)
       or (new.lat is not null and old.lat is not null and abs(new.lat - old.lat) < 0.0005)
     )
     and (
       (new.lng is null and old.lng is null)
       or (new.lng is not null and old.lng is not null and abs(new.lng - old.lng) < 0.0005)
     )
  then
    -- Returning NULL from a BEFORE trigger skips the write: no row version, no
    -- WAL record, no Realtime event.
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pro_presence_skip_noop on public.pro_presence;
create trigger trg_pro_presence_skip_noop
  before update on public.pro_presence
  for each row
  execute function public.pro_presence_skip_noop();

-- Rollback:
--   drop trigger if exists trg_pro_presence_skip_noop on public.pro_presence;
--   drop function if exists public.pro_presence_skip_noop();
--   alter publication supabase_realtime add table public.conversations, public.reviews, public.repair_pro_profiles;
