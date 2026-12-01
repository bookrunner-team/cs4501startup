-- The nightly peer-tips refresh, 2 am Eastern (07:00 UTC), using Supabase's pg_cron.
-- (Kept in its own file: the test database has no pg_cron and skips *_cron.sql.)
create extension if not exists pg_cron;
select cron.schedule('refresh-peer-stats', '0 7 * * *', 'select public.refresh_peer_stats()');
