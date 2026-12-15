-- Magnify: accounts, friends and Pro flag. Run once in Supabase > SQL Editor.
create table if not exists profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Detective',
  data jsonb,
  streak int not null default 0,
  best int not null default 0,
  last_day int,
  last_points int,
  friend_code text unique not null default upper(substr(md5(random()::text),1,6)),
  pro boolean not null default false,
  updated timestamptz not null default now());
alter table profiles enable row level security;
drop policy if exists prof_sel on profiles; create policy prof_sel on profiles for select to authenticated using (id = auth.uid());
drop policy if exists prof_upd on profiles; create policy prof_upd on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke all on profiles from anon, authenticated;
grant select on profiles to authenticated;
grant usage on schema public to service_role;
grant select, insert, update on profiles to service_role;  -- needed by the Stripe webhook function
grant update (name, data, streak, best, last_day, last_points, updated) on profiles to authenticated;  -- "pro" can only be set by the payment webhook

create or replace function ensure_profile() returns void language sql security definer set search_path=public as $$
  insert into profiles(id) values (auth.uid()) on conflict (id) do nothing;
$$;
-- also create the profile automatically when someone signs up
create or replace function new_user_profile() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id) values (new.id) on conflict (id) do nothing; return new; end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function new_user_profile();

create table if not exists friends(user_id uuid references profiles(id) on delete cascade, friend_id uuid references profiles(id) on delete cascade, primary key(user_id, friend_id));
alter table friends enable row level security;
revoke all on friends from anon, authenticated;

create or replace function add_friend(p_code text) returns boolean language plpgsql security definer set search_path=public as $$
declare f uuid;
begin
  select id into f from profiles where friend_code = upper(p_code);
  if f is null or f = auth.uid() then return false; end if;
  insert into friends values (auth.uid(), f), (f, auth.uid()) on conflict do nothing;
  return true;
end $$;

create or replace function friend_board() returns table(name text, streak int, best int, last_day int, last_points int) language sql security definer set search_path=public as $$
  select p.name, p.streak, p.best, p.last_day, p.last_points from friends f join profiles p on p.id = f.friend_id
  where f.user_id = auth.uid() order by p.last_points desc nulls last, p.streak desc;
$$;

revoke execute on function ensure_profile(), add_friend(text), friend_board() from anon, public;
grant execute on function ensure_profile(), add_friend(text), friend_board() to authenticated;
insert into profiles(id) select id from auth.users on conflict do nothing;
