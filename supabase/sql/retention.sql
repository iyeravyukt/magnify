-- Magnify: Day-1 / Day-7 return rates, with no device ID.
-- Each event now carries `cohort` (the case number of the player's first visit; 0 = played before this
-- was added) and `cn` (the case number on the player's own clock). "open" is sent at most once a day per
-- device, so counting opens per (cohort, cn) gives returning players. Run once in Supabase > SQL Editor.
-- Safe to re-run. The game works before and after this is run (it falls back to the old event shape).

alter table events add column if not exists cohort int;
alter table events add column if not exists cn int;
alter table events drop constraint if exists events_cohort_ok;
alter table events add constraint events_cohort_ok check (cohort between 0 and 4000 and cn between 1 and 4000) not valid;

-- New event names: the Home Screen prompt (a2hs_add = tapped Add, a2hs_no = dismissed)
alter table events drop constraint if exists events_ev_check;
alter table events add constraint events_ev_check check (ev in ('open','daily_start','daily_done','free_start','pack_start','archive_start','lineup_start','lineup_room','share','signin','pro_click','a2hs_add','a2hs_no')) not valid;

create or replace view retention as
  with o as (select cohort, cn from events where ev = 'open' and cohort > 0 and cn is not null)
  select cohort as first_case,
         date '2026-12-06' + cohort - 1 as first_day,
         count(*) filter (where cn = cohort)     as new_players,
         count(*) filter (where cn = cohort + 1) as back_day1,
         count(*) filter (where cn = cohort + 7) as back_day7,
         round(100.0 * count(*) filter (where cn = cohort + 1) / nullif(count(*) filter (where cn = cohort), 0), 1) as day1_pct,
         round(100.0 * count(*) filter (where cn = cohort + 7) / nullif(count(*) filter (where cn = cohort), 0), 1) as day7_pct
  from o group by cohort order by cohort desc;
revoke all on retention from anon, authenticated;
-- select * from retention;   -- day7_pct is only meaningful once 7 days have passed for that row
