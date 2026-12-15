-- Magnify Line-Up update 4: the round ends exactly when the 3-minute timer hits zero. Run once in Supabase > SQL Editor.
create or replace function lu_advance(p_code text) returns void
language plpgsql security definer set search_path=public as $$
declare r lu_rooms;
begin
  select * into r from lu_rooms where code=p_code for update;
  if not found or not r.started or r.round < 1 or r.round > r.rounds then return; end if;
  if now() >= r.round_at + interval '189 seconds'
     or not exists (select 1 from lu_players p where p.code=r.code and p.done < r.round
                    and not (p.left_game or now()-p.seen > interval '20 seconds')) then
    update lu_rooms set round=round+1, round_at=now() where code=r.code;
  end if;
end $$;
grant execute on function lu_advance(text) to anon;
