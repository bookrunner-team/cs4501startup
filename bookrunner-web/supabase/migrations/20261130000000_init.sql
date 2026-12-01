-- Bookrunner: every table belongs to one user, and row-level security (RLS) means a
-- signed-in user can only read and write their own rows (F14). The app talks to the
-- database as the signed-in user (anon key + their session), never as an admin.

-- ── people ───────────────────────────────────────────────────────────────────
create table public.people (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name             text not null check (length(btrim(name)) > 0),
  first_name_only  boolean not null default false,
  nicknames        text[] not null default '{}',
  title            text,
  firm_id          text,
  group_name       text,
  city             text,
  stage            text not null default 'to_reach' check (stage in ('to_reach', 'emailed', 'chat_booked', 'chatted', 'introduced_you')),
  came_through     text,
  field_sources    jsonb not null default '{}',
  last_touch       date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  removed_at       timestamptz              -- soft delete: chains through this person still render
);
create index people_owner on public.people (owner_id);

-- ── notes ────────────────────────────────────────────────────────────────────
create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id   uuid references public.people (id) on delete set null,
  text        text not null check (length(text) <= 5000),
  source      text not null check (source in ('typed', 'voice', 'quick_log', 'import')),
  quick_log   jsonb,
  written_on  date not null,
  status      text not null check (status in ('draft', 'in_review', 'saved', 'ai_failed')),
  created_at  timestamptz not null default now()
);
create index notes_owner on public.notes (owner_id);

-- ── tasks ────────────────────────────────────────────────────────────────────
create table public.tasks (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id        uuid not null references public.people (id) on delete cascade,
  kind             text not null check (kind in ('thank_you', 'follow_up', 'reach_out', 'chat', 'add_notes')),
  label            text not null,
  due              date,                    -- null = no date yet (never invented)
  due_phrase       text,
  status           text not null default 'open' check (status in ('open', 'done')),
  done_at          timestamptz,
  done_by_note_id  uuid references public.notes (id) on delete set null,
  source_note_id   uuid references public.notes (id) on delete set null,
  set_by           text not null check (set_by in ('you', 'ai', 'import'))
);
create index tasks_owner on public.tasks (owner_id);

-- ── intro links: the only place introductions live; a person may have several ──
create table public.intro_links (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_person_id  uuid not null references public.people (id) on delete cascade,
  to_person_id    uuid not null references public.people (id) on delete cascade,
  source_note_id  uuid references public.notes (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (from_person_id <> to_person_id),
  unique (owner_id, from_person_id, to_person_id)
);
create index intro_links_owner on public.intro_links (owner_id);

-- ── firms this user added (the built-in list lives in code) ──────────────────
create table public.firms (
  id        uuid primary key default gen_random_uuid(),
  owner_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name      text not null check (length(btrim(name)) > 0),
  kind      text not null check (kind in ('bank', 'private_equity', 'other')),
  aliases   text[] not null default '{}',
  groups    text[] not null default '{}'
);
create index firms_owner on public.firms (owner_id);

-- ── changes, for Undo: each row as it was before the change ──────────────────
create table public.changes (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  summary     text not null,
  before      jsonb not null,               -- [{ table, id, row | null }]
  created_at  timestamptz not null default now()
);
create index changes_owner on public.changes (owner_id, created_at desc);

-- ── peer tips (Feature 12): opt-in, default off ───────────────────────────────
create table public.peer_settings (
  owner_id  uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  sharing   boolean not null default false
);
create table public.peer_contributions (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  firm_id             text not null,
  group_name          text,
  came_through_intro  boolean,
  days_to_reply       integer check (days_to_reply >= 0),
  created_at          timestamptz not null default now()
);
create index peer_contributions_owner on public.peer_contributions (owner_id);

-- ── usage cap: one row per AI call ───────────────────────────────────────────
create table public.usage_events (
  id        bigint generated always as identity primary key,
  owner_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at        timestamptz not null default now()
);
create index usage_events_owner_at on public.usage_events (owner_id, at desc);

-- ── row-level security on every table: owner_id = auth.uid() ─────────────────
do $$
declare t text;
begin
  foreach t in array array['people', 'notes', 'tasks', 'intro_links', 'firms', 'changes', 'peer_settings', 'peer_contributions', 'usage_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
