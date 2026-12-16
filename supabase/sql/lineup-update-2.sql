-- Magnify Line-Up update 3: server round clock, shared Play again, host hand-off. Run once in Supabase > SQL Editor.
alter table lu_rooms add column if not exists round int not null default 0;
alter table lu_rooms add column if not exists round_at timestamptz;

create or replace function lu_advance(p_code text) returns void
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=p_code for update;
  if not found or not r.started or r.round < 1 or r.round > r.rounds then return; end if;
  if now() > r.round_at + interval '195 seconds'
     or not exists (select 1 from lu_players p where p.code=r.code and p.done < r.round
                    and not (p.left_game or now()-p.seen > interval '30 seconds')) then
    update lu_rooms set round=round+1, round_at=now() where code=r.code;
  end if;
end $$;

create or replace function lu_start(p_code text, p_pid text, p_rounds int) returns void
language sql security definer set search_path=public as $$
  update lu_rooms set started=true, rounds=least(greatest(p_rounds,1),10), round=1, round_at=now()
  where code=upper(p_code) and host=p_pid and not started;
$$;

create or replace function lu_score(p_code text, p_pid text, p_done int, p_points int) returns void
language plpgsql security definer set search_path=public as $$
begin
  update lu_players set done=least(greatest(p_done,0),10), points=least(greatest(p_points,0),1000), updated=now(), seen=now(), left_game=false
  where code=upper(p_code) and pid=p_pid;
  perform lu_advance(upper(p_code));
end $$;

drop function if exists lu_again(text,text,int);
create or replace function lu_again(p_code text, p_pid text, p_seed int, p_game int) returns void
language plpgsql security definer set search_path=public as $$
begin
  update lu_rooms set seed=p_seed, started=false, game=game+1, round=0, round_at=null
  where code=upper(p_code) and game=p_game;
  if found then update lu_players set done=0, points=0, updated=now() where code=upper(p_code); end if;
end $$;

create or replace function lu_join(p_code text, p_pid text, p_name text) returns json
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=upper(p_code);
  if not found then return null; end if;
  if (select count(*) from lu_players where code=r.code and pid<>p_pid) >= 20 then return null; end if;
  insert into lu_players(code,pid,name) values(r.code,p_pid,left(p_name,16))
    on conflict (code,pid) do update set name=excluded.name, left_game=false, seen=now();
  return json_build_object('seed',r.seed,'started',r.started,'rounds',r.rounds,'game',r.game,'host',r.host,'round',r.round);
end $$;

create or replace function lu_state(p_code text, p_pid text default null) returns json
language plpgsql security definer set search_path=public as $$
declare r lu_rooms; nh text;
begin
  if p_pid is not null then update lu_players set seen=now() where code=upper(p_code) and pid=p_pid; end if;
  perform lu_advance(upper(p_code));
  select * into r from lu_rooms where code=upper(p_code);
  if not found then return null; end if;
  if not exists (select 1 from lu_players p where p.code=r.code and p.pid=r.host and not p.left_game and now()-p.seen <= interval '30 seconds') then
    select p.pid into nh from lu_players p where p.code=r.code and not p.left_game and now()-p.seen <= interval '30 seconds' order by p.updated limit 1;
    if nh is not null then update lu_rooms set host=nh where code=r.code; r.host := nh; end if;
  end if;
  return json_build_object('seed',r.seed,'started',r.started,'rounds',r.rounds,'game',r.game,'host',r.host,'round',r.round,
    'round_at',(extract(epoch from r.round_at)*1000)::bigint,'now',(extract(epoch from now())*1000)::bigint,'players',
    coalesce((select json_agg(json_build_object('pid',p.pid,'name',p.name,'done',p.done,'points',p.points,
       'gone', p.left_game or (p.done < r.rounds and now()-p.seen > interval '30 seconds')) order by p.points desc, p.updated)
     from lu_players p where p.code=r.code),'[]'::json));
end $$;

grant execute on function lu_advance(text), lu_start(text,text,int), lu_score(text,text,int,int), lu_again(text,text,int,int), lu_join(text,text,text), lu_state(text,text) to anon;
