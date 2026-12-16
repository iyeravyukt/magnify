// Unit tests for game rules, run against the real code in index.html (see tests/lib/game.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/game');

const G = load(['RANKS', 'PTS', 'LADDER', 'nextStats', 'norm', 'loose', 'lev',
  'CATS365', 'C365', 'GROUPS', 'rng', 'shuf', 'GDIST', 'GLIST', 'groupList', 'photoCase', 'DSLOTS', 'EASY',
  'DEDUP_FROM', 'DEDUP_DAYS', 'DPC', 'dailyPhotos']);
const plain = (o) => JSON.parse(JSON.stringify(o)); // vm objects -> plain objects for deepEqual
const fresh = (o = {}) => ({ played: 0, streak: 0, best: 0, solved: 0, last: null, sum: 0, top: 0, ...o });

test('points per look go down and a day maxes at 300', () => {
  assert.deepEqual(plain(G.PTS), [100, 80, 60, 40, 25, 10]);
  for (let i = 1; i < G.PTS.length; i++) assert.ok(G.PTS[i] < G.PTS[i - 1]);
  assert.equal(G.PTS[0] * 3, 300);
});

test('six ranks, one per look', () => {
  assert.deepEqual(plain(G.RANKS), ['Mastermind', 'Sleuth', 'Detective', 'Investigator', 'Rookie', 'Bystander']);
  assert.equal(G.RANKS.length, G.PTS.length);
});

test('day titles cover every possible total from 0 to 300 exactly once', () => {
  // every reachable total: any 3 of {0,10,25,40,60,80,100}
  const per = [0, ...G.PTS];
  const totals = new Set();
  for (const a of per) for (const b of per) for (const c of per) totals.add(a + b + c);
  for (const t of totals) {
    const hits = G.LADDER.filter((l) => t >= l[0] && t <= l[1]);
    assert.equal(hits.length, 1, `total ${t} matches ${hits.length} titles`);
  }
  assert.equal(G.LADDER[0][0], 0);
  assert.equal(G.LADDER[G.LADDER.length - 1][1], 300);
  for (let i = 1; i < G.LADDER.length; i++) assert.equal(G.LADDER[i][0], G.LADDER[i - 1][1] + 1, 'no gaps between titles');
});

test('first ever daily starts a 1-day streak', () => {
  const r = G.nextStats(fresh(), 10, false, 2, 140);
  assert.equal(r.changed, true);
  assert.deepEqual(plain(r.stats), { played: 1, streak: 1, best: 1, solved: 2, last: 10, sum: 140, top: 140 });
  assert.equal(r.note, '');
});

test('playing on consecutive days grows the streak and best', () => {
  const r = G.nextStats(fresh({ played: 4, streak: 4, best: 4, last: 9 }), 10, false, 3, 200);
  assert.equal(r.stats.streak, 5);
  assert.equal(r.stats.best, 5);
});

test('finishing the same day twice changes nothing', () => {
  const s = fresh({ played: 4, streak: 4, best: 4, last: 10 });
  const r = G.nextStats(s, 10, true, 3, 300);
  assert.equal(r.changed, false);
  assert.equal(r.stats.streak, 4);
});

test('missing a day resets a free player and explains it when the streak was 3+', () => {
  const r = G.nextStats(fresh({ played: 5, streak: 5, best: 7, last: 8 }), 10, false, 1, 60);
  assert.equal(r.stats.streak, 1);
  assert.equal(r.stats.best, 7);
  assert.equal(r.note, 'lost:5');
  const short = G.nextStats(fresh({ played: 2, streak: 2, best: 2, last: 8 }), 10, false, 1, 60);
  assert.equal(short.note, '', 'no nag for short streaks');
});

test('Streak Saver: Pro keeps the streak after one missed day', () => {
  const r = G.nextStats(fresh({ played: 5, streak: 5, best: 5, last: 8 }), 10, true, 3, 200);
  assert.equal(r.stats.streak, 6);
  assert.equal(r.stats.freeze, 10);
  assert.equal(r.note, 'saved');
});

test('Streak Saver works once per 7 days', () => {
  const tooSoon = G.nextStats(fresh({ played: 9, streak: 9, best: 9, last: 13, freeze: 10 }), 15, true, 3, 200);
  assert.equal(tooSoon.stats.streak, 1, 'second miss within 7 days resets');
  assert.equal(tooSoon.note, '');
  const weekLater = G.nextStats(fresh({ played: 9, streak: 9, best: 9, last: 15, freeze: 10 }), 17, true, 3, 200);
  assert.equal(weekLater.stats.streak, 10);
  assert.equal(weekLater.stats.freeze, 17);
});

test('Streak Saver never covers two missed days in a row', () => {
  const r = G.nextStats(fresh({ played: 5, streak: 5, best: 5, last: 7 }), 10, true, 3, 200);
  assert.equal(r.stats.streak, 1);
});

test('answer matching ignores case, accents, punctuation, plurals and "the"', () => {
  assert.equal(G.norm('  Panthéon,  Paris '), 'pantheon paris');
  assert.equal(G.norm('Rock & Roll'), 'rock and roll');
  assert.equal(G.loose('The Eiffel Towers'), G.loose('eiffel tower'));
  assert.equal(G.loose('Flag of Brazil'), G.loose('brazil'));
  assert.equal(G.lev('toaster', 'toastr'), 1);
  assert.equal(G.lev('cat', 'elephant'), 9, 'very different lengths short-circuit');
});

test('daily cases are the same for everyone on a given day', () => {
  const a = G.dailyPhotos(40).map((c) => c.a);
  delete G.DPC[40];
  const b = G.dailyPhotos(40).map((c) => c.a);
  assert.deepEqual(plain(a), plain(b));
});

test('daily case 1 is from the easy list, and the 3 cases come from 3 groups', () => {
  for (let n = 2; n < 200; n++) {
    const cs = G.dailyPhotos(n);
    assert.ok(cs[0].easy, `day ${n} case 1 is not marked easy`);
    assert.ok(G.EASY.some((e) => e.c === cs[0].cat), `day ${n} case 1 (${cs[0].cat}) is not an easy category`);
    assert.equal(new Set(cs.map((c) => c.g)).size, 3, `day ${n} groups repeat`);
  }
});

test('Line-Up themes: seed carries the theme, every player derives the same cases', () => {
  const L = load(['CATS365', 'C365', 'GROUPS', 'rng', 'shuf', 'GDIST', 'GLIST', 'groupList', 'photoCase', 'DSLOTS', 'LU_THEMED', 'luTheme', 'luSeed', 'luCases']);
  for (let t = 1; t <= L.GROUPS.length; t++) {
    const seed = L.luSeed(t);
    assert.ok(seed <= 2147483647, 'fits the database int column');
    assert.equal(L.luTheme(seed), t);
    const cases = L.luCases(seed, 10);
    assert.ok(cases.every((c) => c.g === L.GROUPS[t - 1]), `theme ${L.GROUPS[t - 1]} leaked another group`);
    assert.equal(new Set(cases.map((c) => c.a)).size, 10, 'no repeated answer in a themed room');
    assert.deepEqual(plain(L.luCases(seed, 10).map((c) => c.a)), plain(cases.map((c) => c.a)), 'deterministic');
  }
  for (let i = 0; i < 50; i++) assert.equal(L.luTheme(L.luSeed(0)), 0, 'mixed rooms stay mixed');
  assert.equal(L.luTheme(2000000000), 0, 'largest old-style seed is still mixed');
});
