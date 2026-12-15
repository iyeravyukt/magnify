-- Magnify Line-Up: run once in Supabase > SQL Editor
create table if not exists lu_rooms(code text primary key, seed int not null, host text not null, started boolean not null default false, created timestamptz not null default now());
create table if not exists lu_players(code text not null references lu_rooms(code) on delete cascade, pid text not null, name text not null, done int not null default 0, points int not null default 0, updated timestamptz not null default now(), primary key(code,pid));
alter table lu_rooms enable row level security;
alter table lu_players enable row level security;

create or replace function lu_create(p_code text, p_seed int, p_pid text) returns void
language sql security definer set search_path=public as $$
  delete from lu_rooms where created < now() - interval '1 day';
  insert into lu_rooms(code,seed,host) values(upper(p_code),p_seed,p_pid);
$$;

create or replace function lu_join(p_code text, p_pid text, p_name text) returns json
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=upper(p_code);
  if not found then return null; end if;
  if (select count(*) from lu_players where code=r.code and pid<>p_pid) >= 20 then return null; end if;
  insert into lu_players(code,pid,name) values(r.code,p_pid,left(p_name,16))
    on conflict (code,pid) do update set name=excluded.name;
  return json_build_object('seed',r.seed,'started',r.started);
end $$;

create or replace function lu_start(p_code text, p_pid text) returns void
language sql security definer set search_path=public as $$
  update lu_rooms set started=true where code=upper(p_code) and host=p_pid;
$$;

create or replace function lu_score(p_code text, p_pid text, p_done int, p_points int) returns void
language sql security definer set search_path=public as $$
  update lu_players set done=least(greatest(p_done,0),5), points=least(greatest(p_points,0),500), updated=now()
  where code=upper(p_code) and pid=p_pid;
$$;

create or replace function lu_state(p_code text) returns json
language sql security definer set search_path=public as $$
  select json_build_object('seed',r.seed,'started',r.started,'players',
    coalesce((select json_agg(json_build_object('pid',p.pid,'name',p.name,'done',p.done,'points',p.points) order by p.points desc, p.updated)
              from lu_players p where p.code=r.code),'[]'::json))
  from lu_rooms r where r.code=upper(p_code);
$$;

grant execute on function lu_create(text,int,text), lu_join(text,text,text), lu_start(text,text), lu_score(text,text,int,int), lu_state(text) to anon;
