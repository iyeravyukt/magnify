// Content audit for the case data in index.html (365 photo categories, daily selection, answer lists).
// Fails CI on problems that break play; prints warnings for things that need a human's judgment.
// Run: npm run content   (add --days=N to simulate more daily cases, default 730)
const { load } = require('./lib/game');
const G = load(['CATS365', 'C365', 'GROUPS', 'rng', 'shuf', 'GDIST', 'GLIST', 'groupList', 'photoCase', 'DSLOTS', 'EASY',
  'DEDUP_FROM', 'DEDUP_DAYS', 'DPC', 'dailyPhotos', 'norm', 'loose', 'lev', 'PHOTO_OVR']);
const DAYS = +(process.argv.find((a) => a.startsWith('--days=')) || '--days=730').split('=')[1];

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// 1) Categories
const names = new Map();
for (const c of G.C365) {
  if (names.has(c.c)) err(`Duplicate category name "${c.c}"`);
  names.set(c.c, c);
  if (!G.GROUPS.includes(c.g)) err(`"${c.c}" has unknown group "${c.g}"`);
  if (c.items.length < 4) err(`"${c.c}" has only ${c.items.length} items (daily case 1 picks from the first 4)`);
  const seen = new Map();
  for (const it of c.items) {
    if (it.a !== it.a.trim() || /\s{2,}/.test(it.a) || !it.a) err(`"${c.c}": answer has bad spacing: "${it.a}"`);
    if (/[|<>"]/.test(it.a)) err(`"${c.c}": answer has a character that breaks the list: "${it.a}"`);
    if (/\(/.test(it.a)) warn(`"${c.c}": answer shows brackets to players: "${it.a}"`);
    const k = G.norm(it.a);
    if (seen.has(k)) err(`"${c.c}": "${it.a}" is listed twice`);
    seen.set(k, it);
  }
}

// 2) Answer lists: players pick from every answer in the case's group, so two different answers that
// normalise to the same text can't be told apart, and the game may resolve a guess to the wrong one.
for (const g of G.GROUPS) {
  const list = G.groupList(g);
  const byNorm = new Map();
  const byLoose = new Map();
  for (const a of list) {
    const n = G.norm(a);
    const l = G.loose(a);
    if (byNorm.has(n)) err(`[${g}] "${a}" and "${byNorm.get(n)}" look identical to the guess box`);
    else byNorm.set(n, a);
    if (byLoose.has(l) && byLoose.get(l) !== a && G.norm(byLoose.get(l)) !== n) err(`[${g}] "${a}" and "${byLoose.get(l)}" are treated as the same guess (plural/"the"/"flag of" folding)`);
    else byLoose.set(l, a);
  }
}

// 3) Daily selection lists point at real categories
G.EASY.forEach((c, i) => { if (!c) err(`EASY list entry #${i + 1} doesn't match any category name`); });
G.DSLOTS.forEach((slot, i) => { if (!slot.length) err(`Daily slot #${i + 1} matches no categories`); });
const ovrTitles = new Set(G.C365.flatMap((c) => c.items.map((it) => it.t)));
for (const t of Object.keys(G.PHOTO_OVR)) if (!ovrTitles.has(t)) warn(`PHOTO_OVR has "${t}", which no item uses`);

// 4) Simulate the daily cases: 3 cases, 3 different categories and groups, no repeats too soon.
const lastSeen = new Map();
let repeats = 0;
for (let n = 2; n <= DAYS + 1; n++) {
  const cases = G.dailyPhotos(n);
  if (cases.length !== 3) { err(`Day ${n}: ${cases.length} cases instead of 3`); continue; }
  const cats = new Set(cases.map((c) => c.cat));
  const groups = new Set(cases.map((c) => c.g));
  if (cats.size < 3) err(`Day ${n}: categories repeat (${cases.map((c) => c.cat).join(', ')})`);
  if (groups.size < 3) err(`Day ${n}: groups repeat (${cases.map((c) => `${c.cat} [${c.g}]`).join(', ')})`);
  for (const c of cases) {
    if (!c.list.includes(c.a)) err(`Day ${n}: answer "${c.a}" is missing from its own pick list`);
    const key = G.norm(c.a);
    const gap = lastSeen.has(key) ? n - lastSeen.get(key) : Infinity;
    if (n >= G.DEDUP_FROM && gap <= G.DEDUP_DAYS) err(`Day ${n}: "${c.a}" repeats an answer from day ${lastSeen.get(key)} (repeat guard starts on day ${G.DEDUP_FROM})`);
    else if (gap < 30) { repeats++; if (repeats <= 5) warn(`Day ${n} (before the repeat guard): "${c.a}" was also an answer on day ${lastSeen.get(key)}`); }
    lastSeen.set(key, n);
  }
}
if (repeats > 5) warn(`…and ${repeats - 5} more repeats before day ${G.DEDUP_FROM} (left as they were so past days don't change)`);
// The guard must start in the future, or days players already saw would change in the archive.
const today = Math.max(1, Math.floor((Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - Date.UTC(2026, 11, 6)) / 864e5) + 1);
if (G.DEDUP_FROM <= today) warn(`DEDUP_FROM (${G.DEDUP_FROM}) is not in the future (today is case ${today}). That's fine once deployed; before the first deploy of this change, set it to tomorrow's case number or later.`);

// 5) Same answer in several categories (fine, but worth knowing when editing)
const where = new Map();
for (const c of G.C365) for (const it of c.items) { const k = G.norm(it.a); if (!where.has(k)) where.set(k, []); where.get(k).push(c.c); }
const multi = [...where].filter(([, cs]) => cs.length > 1);

console.log(`Checked ${G.C365.length} categories, ${G.C365.reduce((a, c) => a + c.items.length, 0)} items, ${G.GROUPS.length} groups, ${DAYS} simulated days.`);
console.log(`${multi.length} answers appear in more than one category (allowed).`);
if (warnings.length) console.log(`\nWarnings (need a human look, don't fail CI):\n- ${warnings.join('\n- ')}`);
if (errors.length) { console.error(`\nErrors (${errors.length}):\n- ${errors.join('\n- ')}`); process.exit(1); }
console.log('\nContent OK.');
