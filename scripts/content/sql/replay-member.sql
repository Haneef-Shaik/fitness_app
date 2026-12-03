-- CT-1 committed double seed (scripts/content/seed-check-replay.mjs), ct1-replay-member. Runs only in the disposable
-- fitlog_ct1_replay project, which is stopped with its volumes deleted afterwards. A synthetic member (never a real
-- account, no real address) gets committed private rows, including an exercise that shares a catalogue name, before
-- the seed runs twice in two separate sessions.
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ('c7100000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'ct1-replay-member@example.invalid', now(), now(), now());
insert into public.profiles (id, display_name, date_of_birth, terms_version, privacy_version)
values ('c7100000-0000-4000-8000-0000000000a2', 'CT-1 replay member', date '1990-01-01', 'ct1-replay', 'ct1-replay');
insert into public.exercises (id, version, owner_id, name, logging_type, load_basis, multiplier, equipment, primary_muscles, instructions, source)
values ('c7100000-0000-4000-8000-0000000000b2', 1, 'c7100000-0000-4000-8000-0000000000a2', 'Barbell back squat', 'resistance', 'total', 1,
  'Barbell', array['Quadriceps'], 'A member''s own exercise that shares a catalogue name.', 'member');
insert into public.programmes (id, owner_id, name, description, days)
values ('c7100000-0000-4000-8000-0000000000c2', 'c7100000-0000-4000-8000-0000000000a2', 'Replay member plan', 'CT-1 committed double seed', '[]'::jsonb);
