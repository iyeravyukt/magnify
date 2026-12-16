// Line-Up multiplayer tests against a real Postgres with the production SQL from supabase/sql/.
// The server owns the round clock, so these cover two-player timer sync, idle players, quitting,
// host hand-off, the last round, "Play again" and simultaneous scoring.
// Needs DATABASE_URL (CI starts a postgres service). Time is simulated by moving timestamps back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const URL = process.env.DATABASE_URL;
const SQL = ['lineup.sql', 'lineup-update.sql', 'lineup-update-2.sql', 'lineup-update-3.sql'];
const opts = { skip: URL ? false : 'DATABASE_URL not set (CI runs these with a postgres service)' };

let db;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const state = async (code, pid = null) => (await q('select lu_state($1,$2) s', [code, pid]))[0].s;
const ago = (code, col, secs) => q(`update lu_rooms set ${col} = now() - make_interval(secs => $2) where code=$1`, [code, secs]);
const seenAgo = (code, pid, secs) => q('update lu_players set seen = now() - make_interval(secs => $3) where code=$1 and pid=$2', [code, pid, secs]);
let n = 0;
async function room(players = ['p1', 'p2'], rounds = 3) {
  const code = `T${String(++n).padStart(3, '0')}`;
  await q('select lu_create($1,$2,$3)', [code, 42, players[0]]);
  for (const p of players) await q('select lu_join($1,$2,$3)', [code, p, p.toUpperCase()]);
  if (rounds) await q('select lu_start($1,$2,$3)', [code, players[0], rounds]);
  return code;
}

test.before(async () => {
  if (!URL) return;
  db = new Client({ connectionString: URL });
  await db.connect();
  await db.query(`do $$ begin create role anon; exception when duplicate_object then null; end $$;
                  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
                  drop table if exists lu_players, lu_rooms cascade;`);
  for (const f of SQL) await db.query(fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'sql', f), 'utf8'));
});
test.after(async () => { if (db) await db.end(); });

test('join returns the room seed; a 21st player is turned away', opts, async () => {
  const code = await room(['h'], 0);
  const j = (await q('select lu_join($1,$2,$3) j', [code, 'x', 'X']))[0].j;
  assert.equal(j.seed, 42);
  for (let i = 0; i < 18; i++) await q('select lu_join($1,$2,$3)', [code, `p${i}`, 'P']);
  assert.equal((await q('select count(*)::int c from lu_players where code=$1', [code]))[0].c, 20);
  assert.equal((await q('select lu_join($1,$2,$3) j', [code, 'late', 'L']))[0].j, null);
});

test('only the host can start, once; rounds are clamped to 1..10', opts, async () => {
  const code = await room(['h', 'g'], 0);
  await q('select lu_start($1,$2,$3)', [code, 'g', 5]);
  assert.equal((await state(code)).started, false, 'guest cannot start');
  await q('select lu_start($1,$2,$3)', [code, 'h', 99]);
  let s = await state(code);
  assert.equal(s.started, true);
  assert.equal(s.rounds, 10);
  assert.equal(s.round, 1);
  await q('select lu_start($1,$2,$3)', [code, 'h', 2]);
  assert.equal((await state(code)).rounds, 10, 'a second start is ignored');
  const c2 = await room(['h', 'g'], 0);
  await q('select lu_start($1,$2,$3)', [c2, 'h', 0]);
  assert.equal((await state(c2)).rounds, 1);
});

test('round waits for the slower player, then both move on together', opts, async () => {
  const code = await room();
  await q('select lu_score($1,$2,1,80)', [code, 'p1']);
  assert.equal((await state(code)).round, 1, 'p2 still playing');
  await q('select lu_score($1,$2,1,60)', [code, 'p2']);
  const a = await state(code, 'p1');
  const b = await state(code, 'p2');
  assert.equal(a.round, 2);
  assert.equal(b.round, 2);
  assert.equal(a.round_at, b.round_at, 'both players get the same round start time');
  assert.ok(Math.abs(a.now - a.round_at) < 5000, 'round clock restarted');
});

test('timer: the round ends at 189 s even if a player is still playing', opts, async () => {
  const code = await room();
  await q('select lu_score($1,$2,1,80)', [code, 'p1']);
  await ago(code, 'round_at', 185);
  assert.equal((await state(code, 'p2')).round, 1, 'not yet at 185 s');
  await ago(code, 'round_at', 190);
  const s = await state(code, 'p2');
  assert.equal(s.round, 2, 'advanced after the limit');
  const p2 = s.players.find((p) => p.pid === 'p2');
  assert.equal(p2.done, 0, 'the slow player keeps their real progress');
});

test('a player silent for 20+ s no longer holds up the round', opts, async () => {
  const code = await room();
  await seenAgo(code, 'p2', 25);
  await q('select lu_score($1,$2,1,80)', [code, 'p1']);
  assert.equal((await state(code, 'p1')).round, 2);
});

test('a player who quits no longer holds up the round and shows as gone', opts, async () => {
  const code = await room(['p1', 'p2', 'p3']);
  await q('select lu_leave($1,$2)', [code, 'p3']);
  await q('select lu_score($1,$2,1,80)', [code, 'p1']);
  await q('select lu_score($1,$2,1,40)', [code, 'p2']);
  const s = await state(code, 'p1');
  assert.equal(s.round, 2);
  assert.equal(s.players.find((p) => p.pid === 'p3').gone, true);
});

test('host hand-off: if the host goes quiet for 30 s, the earliest active player becomes host', opts, async () => {
  const code = await room(['h', 'a', 'b'], 0);
  await seenAgo(code, 'h', 31);
  const s = await state(code, 'a');
  assert.notEqual(s.host, 'h');
  assert.ok(['a', 'b'].includes(s.host));
});

test('after the last round the game is over and stays over', opts, async () => {
  const code = await room(['p1', 'p2'], 2);
  for (const r of [1, 2]) for (const p of ['p1', 'p2']) await q('select lu_score($1,$2,$3,$4)', [code, p, r, r * 50]);
  let s = await state(code);
  assert.equal(s.round, 3, 'round = rounds + 1 means finished');
  await ago(code, 'round_at', 500);
  s = await state(code);
  assert.equal(s.round, 3, 'timer does not advance a finished game');
});

test('standings sort by points; scores are clamped', opts, async () => {
  const code = await room(['p1', 'p2'], 1);
  await q('select lu_score($1,$2,1,9999)', [code, 'p2']);
  await q('select lu_score($1,$2,1,-5)', [code, 'p1']);
  const s = await state(code);
  assert.deepEqual(s.players.map((p) => [p.pid, p.points]), [['p2', 1000], ['p1', 0]]);
});

test('Play again: anyone can press it, a double press only resets once', opts, async () => {
  const code = await room(['p1', 'p2'], 1);
  for (const p of ['p1', 'p2']) await q('select lu_score($1,$2,1,80)', [code, p]);
  const g = (await state(code)).game;
  await Promise.all([q('select lu_again($1,$2,$3,$4)', [code, 'p2', 7, g]), q('select lu_again($1,$2,$3,$4)', [code, 'p1', 8, g])]);
  const s = await state(code);
  assert.equal(s.game, g + 1, 'game counter moved exactly once');
  assert.equal(s.started, false);
  assert.equal(s.round, 0);
  assert.ok(s.players.every((p) => p.done === 0 && p.points === 0));
});

test('both players finishing at the same moment advances the round exactly once', opts, async () => {
  const code = await room();
  const c2 = new Client({ connectionString: URL });
  await c2.connect();
  try {
    await Promise.all([q('select lu_score($1,$2,1,80)', [code, 'p1']), c2.query('select lu_score($1,$2,1,60)', [code, 'p2'])]);
  } finally { await c2.end(); }
  assert.equal((await state(code)).round, 2);
});
