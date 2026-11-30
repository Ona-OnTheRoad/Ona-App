-- Publish call_signals to Realtime so an incoming call rings immediately.
--
-- The call inbox (use-call-inbox.ts) subscribes to INSERTs on call_signals with
-- filter to_user_id=eq.<me> to wake its poll, but the table was never added to
-- the supabase_realtime publication, so that subscription never fired. Offers,
-- answers, ICE candidates, hang-ups and rejects therefore waited for the 15 s
-- poll (and a hidden tab did not poll at all).
--
-- Access is unchanged: Realtime evaluates the table's own RLS per subscriber, and
-- call_signals_select_inbox (migration 017) only lets the sender or recipient see
-- a row. The recipient already receives the same payload through GET
-- /api/call/signal, so nothing new is exposed. INSERT events carry the new row
-- only, so default replica identity is enough. The 15 s poll stays as the backup.
--
-- Idempotent. Rollback:
--   alter publication supabase_realtime drop table public.call_signals;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'call_signals'
  ) then
    alter publication supabase_realtime add table public.call_signals;
  end if;
exception
  when undefined_object then
    raise notice 'supabase_realtime publication not found; call_signals not published';
end $$;
