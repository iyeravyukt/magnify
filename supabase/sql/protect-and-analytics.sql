-- Magnify: score protection + privacy-friendly analytics. Run once in Supabase > SQL Editor.
-- No cookies, no IP addresses stored: only a salted daily hash used for rate limits.

-- 1) Sanity limits on what can be inserted
alter table plays  drop constraint if exists plays_ok;
alter table plays  add  constraint plays_ok  check (look between 0 and 6 and length(item) <= 200 and day between 0 and 4000) not valid;
alter table scores drop constraint if exists scores_ok;
alter table scores add  constraint scores_ok check (points between 0 and 300 and points % 5 = 0 and day between 1 and 4000) not valid;

-- 2) Rate limits per visitor (hashed network address + day, never stored in plain form)
alter table plays  add column if not exists vh text;
alter table scores add column if not exists vh text;
create or replace function mag_vh() returns text language sql stable as $$
  select md5(coalesce(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1), '') || current_date::text || 'magnify-salt')
$$;
create or replace function mag_limit() returns trigger language plpgsql security definer set search_path=public as $$
declare n int; cap int;
begin
  new.vh := mag_vh();
  if tg_table_name = 'scores' then
    -- the daily score must be for today (allow a day either side for time zones)
    if abs(new.day - ((current_date - date '2026-12-06') + 1)) > 1 then return null; end if;
    select count(*) into n from scores where vh = new.vh and day = new.day; cap := 6;
  else
    select count(*) into n from plays where vh = new.vh and created_at > now() - interval '1 day'; cap := 600;
  end if;
  if n >= cap then return null; end if;  -- silently drop spam
  return new;
end $$;
alter table plays add column if not exists created_at timestamptz not null default now();
drop trigger if exists plays_limit on plays;   create trigger plays_limit  before insert on plays  for each row execute function mag_limit();
drop trigger if exists scores_limit on scores; create trigger scores_limit before insert on scores for each row execute function mag_limit();

-- 3) Analytics: anonymous event counts
create table if not exists events(id bigint generated always as identity primary key, day date not null default current_date, ev text not null check (ev in ('open','daily_start','daily_done','free_start','pack_start','archive_start','lineup_start','lineup_room','share','signin','pro_click')), vh text);
alter table events enable row level security;
drop policy if exists events_ins on events; create policy events_ins on events for insert to anon, authenticated with check (true);
grant insert on events to anon, authenticated;
create or replace function ev_limit() returns trigger language plpgsql security definer set search_path=public as $$
begin new.vh := mag_vh(); if (select count(*) from events where vh=new.vh and day=current_date) >= 300 then return null; end if; return new; end $$;
drop trigger if exists events_limit on events; create trigger events_limit before insert on events for each row execute function ev_limit();

-- 4) Your dashboard: run this any time in the SQL Editor
create or replace view daily_numbers as
  select day,
    count(distinct vh) filter (where ev='open') as visitors,
    count(*) filter (where ev='daily_start') as daily_started,
    count(*) filter (where ev='daily_done') as daily_finished,
    count(*) filter (where ev='free_start') as free_play_runs,
    count(*) filter (where ev in ('pack_start','archive_start')) as packs_and_archive,
    count(*) filter (where ev='lineup_room') as lineup_rooms,
    count(*) filter (where ev='share') as shares,
    count(*) filter (where ev='pro_click') as pro_clicks
  from events group by day order by day desc;
revoke all on daily_numbers from anon, authenticated;
-- select * from daily_numbers;
