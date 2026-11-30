-- ============================================================================
-- Index for the open-job pool read by every online Pro's poll.
--
-- Query (src/lib/server/pairing/broadcast.ts):
--   select ... from service_requests
--   where pairing_stage = 'sequential_pairing' and repair_pro_id is null
--     and status not in ('cancelled','expired','completed','released')
--   order by created_at desc limit 50
--
-- No existing index serves it: the only pairing_stage index is partial on
-- pairing_deadline, so Postgres falls back to repair_pro_id IS NULL or a full
-- scan. Measured on a scratch 200k-row copy where half of the old requests never
-- had a Pro (cancelled/expired searches): 33.8 ms -> 0.12 ms, same 50 rows.
--
-- Partial, so it only holds the rows that are actually open (a few dozen), and
-- costs almost nothing on write. Idempotent. Plain CREATE INDEX (not
-- CONCURRENTLY) so it can run inside the migration transaction; the table is
-- small and the build is instant.
-- ============================================================================
create index if not exists service_requests_open_pool_idx
  on public.service_requests (created_at desc)
  where pairing_stage = 'sequential_pairing' and repair_pro_id is null;
