-- Peer tips (Feature 12). Students who opt in share, per contact, only: the firm, the
-- group, whether they came through an introduction, and days from first contact to a
-- chat (public.peer_contributions, already created, row-level security on). Never names,
-- the people they talked to, or note text.
--
-- A nightly job turns those rows into totals. Only totals with 5 or more students are
-- stored, so the app can't show a smaller one even by mistake.

create table public.peer_stats (
  firm_id       text not null,
  group_name    text not null default '',
  contributors  integer not null check (contributors >= 5),
  via_intro     integer not null,
  cold          integer not null,
  median_days   numeric,
  refreshed_at  timestamptz not null default now(),
  primary key (firm_id, group_name)
);
alter table public.peer_stats enable row level security;
create policy "everyone signed in reads the totals" on public.peer_stats for select to authenticated using (true);
grant select on public.peer_stats to authenticated;

-- Runs as the table owner, so it can read everyone's opted-in rows. Nobody signed in
-- can call it; only the nightly schedule (or an admin) does.
create function public.refresh_peer_stats() returns void
language sql security definer set search_path = public as $$
  delete from public.peer_stats where true;
  insert into public.peer_stats (firm_id, group_name, contributors, via_intro, cold, median_days)
  select c.firm_id,
         coalesce(c.group_name, ''),
         count(distinct c.owner_id),
         count(distinct c.owner_id) filter (where c.came_through_intro),
         count(distinct c.owner_id) filter (where c.came_through_intro = false),
         percentile_cont(0.5) within group (order by c.days_to_reply)
  from public.peer_contributions c
  join public.peer_settings s on s.owner_id = c.owner_id and s.sharing
  group by 1, 2
  having count(distinct c.owner_id) >= 5;
$$;
revoke execute on function public.refresh_peer_stats() from public, anon, authenticated;
