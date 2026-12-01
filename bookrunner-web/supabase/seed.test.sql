-- D9: two users for privacy tests (Katie's `privacy › user A cannot read, change or
-- delete user B's rows`). Both have a "Sarah Chen", so a leak would be easy to miss
-- by name alone. Fake names and emails only. For local Supabase and tests, never production.
--
--   user A  aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa  user-a@example.com / password-a
--   user B  bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb  user-b@example.com / password-b

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'user-a@example.com', extensions.crypt('password-a', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'user-b@example.com', extensions.crypt('password-b', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

insert into public.people (id, owner_id, name, title, firm_id, group_name, stage) values
  ('a0000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Sarah Chen', 'Analyst', 'evr', 'M&A', 'chatted'),
  ('a0000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Jordan Lee', 'Associate', 'laz', 'RX', 'introduced_you'),
  ('b0000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Sarah Chen', 'VP', 'gs', 'TMT', 'emailed'),
  ('b0000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Ben Kim', 'Analyst', 'cvp', 'M&A', 'to_reach');

insert into public.notes (id, owner_id, person_id, text, source, written_on, status) values
  ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a0000000-0000-4000-8000-000000000001', 'call w/ Sarah Chen at Evercore M&A via Jordan', 'typed', '2026-10-14', 'saved'),
  ('b1000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b0000000-0000-4000-8000-000000000001', 'emailed Sarah Chen, GS TMT', 'typed', '2026-10-16', 'saved');

insert into public.tasks (owner_id, person_id, kind, label, due, status, set_by) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a0000000-0000-4000-8000-000000000001', 'follow_up', 'Follow up with Sarah Chen', '2026-11-04', 'open', 'ai'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b0000000-0000-4000-8000-000000000001', 'thank_you', 'Thank Sarah Chen', '2026-10-17', 'open', 'ai');

insert into public.intro_links (owner_id, from_person_id, to_person_id, source_note_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001');
