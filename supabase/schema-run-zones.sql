-- Confirm / Revert of the run thresholds of a lactate test (values live in lib/run-zones.config.ts).
-- Append only: the newest row of a test_date is the one in force.
create table if not exists public.run_zone_decisions (
  id             bigserial primary key,
  test_date      date        not null,
  action         text        not null check (action in ('confirm', 'revert')),
  lt1_hr         integer,
  lt1_pace       integer,  -- s/km
  lt2_hr         integer,
  lt2_pace       integer,  -- s/km
  effective_from date        not null,  -- on confirm: first day whose runs use the new thresholds for the load
  created_at     timestamptz not null default now(),
  check (action = 'revert' or (lt1_hr is not null and lt1_pace is not null and lt2_hr is not null and lt2_pace is not null))
);
alter table public.run_zone_decisions enable row level security;
