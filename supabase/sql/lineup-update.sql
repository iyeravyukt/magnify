-- Magnify Line-Up update 2: rounds picker, quitting, play again. Run once in Supabase > SQL Editor.
alter table lu_rooms add column if not exists rounds int not null default 5;
alter table lu_rooms add column if not exists game int not null default 1;
alter table lu_players add column if not exists seen timestamptz not null default now();
alter table lu_players add column if not exists left_game boolean not null default false;

drop function if exists lu_start(text,text);
drop function if exists lu_state(text);
drop function if exists lu_join(text,text,text);

create or replace function lu_join(p_code text, p_pid text, p_name text) returns json
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=upper(p_code);
  if not found then return null; end if;
  if (select count(*) from lu_players where code=r.code and pid<>p_pid) >= 20 then return null; end if;
  insert into lu_players(code,pid,name) values(r.code,p_pid,left(p_name,16))
    on conflict (code,pid) do update set name=excluded.name, left_game=false, seen=now();
  return json_build_object('seed',r.seed,'started',r.started,'rounds',r.rounds,'game',r.game,'host',r.host);
end $$;

create or replace function lu_rounds(p_code text, p_pid text, p_rounds int) returns void
language sql security definer set search_path=public as $$
  update lu_rooms set rounds=least(greatest(p_rounds,1),10) where code=upper(p_code) and host=p_pid and not started;
$$;

create or replace function lu_start(p_code text, p_pid text, p_rounds int) returns void
language sql security definer set search_path=public as $$
  update lu_rooms set started=true, rounds=least(greatest(p_rounds,1),10) where code=upper(p_code) and host=p_pid;
$$;

create or replace function lu_score(p_code text, p_pid text, p_done int, p_points int) returns void
language sql security definer set search_path=public as $$
  update lu_players set done=least(greatest(p_done,0),10), points=least(greatest(p_points,0),1000), updated=now(), seen=now()
  where code=upper(p_code) and pid=p_pid;
$$;

create or replace function lu_leave(p_code text, p_pid text) returns void
language sql security definer set search_path=public as $$
  update lu_players set left_game=true where code=upper(p_code) and pid=p_pid;
$$;

create or replace function lu_again(p_code text, p_pid text, p_seed int) returns void
language plpgsql security definer set search_path=public as $$
begin
  update lu_rooms set seed=p_seed, started=false, game=game+1 where code=upper(p_code) and host=p_pid;
  if found then update lu_players set done=0, points=0, updated=now() where code=upper(p_code); end if;
end $$;

create or replace function lu_state(p_code text, p_pid text default null) returns json
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=upper(p_code);
  if not found then return null; end if;
  if p_pid is not null then update lu_players set seen=now() where code=r.code and pid=p_pid; end if;
  return json_build_object('seed',r.seed,'started',r.started,'rounds',r.rounds,'game',r.game,'players',
    coalesce((select json_agg(json_build_object('pid',p.pid,'name',p.name,'done',p.done,'points',p.points,
       'gone', p.left_game or (p.done < r.rounds and now()-p.seen > interval '30 seconds')) order by p.points desc, p.updated)
     from lu_players p where p.code=r.code),'[]'::json));
end $$;

grant execute on function lu_join(text,text,text), lu_rounds(text,text,int), lu_start(text,text,int), lu_score(text,text,int,int), lu_leave(text,text), lu_again(text,text,int), lu_state(text,text) to anon;
