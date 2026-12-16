// Checks that every case photo still resolves on Wikipedia (this repo's cloud dev box can't reach Wikipedia,
// so this runs in GitHub Actions on a weekly schedule). A title fails if the page is gone, became a
// disambiguation page, or has no lead image and no PHOTO_OVR override.
//   node tests/photos.js            -> every title in Free Play (about 5,300)
//   node tests/photos.js --upcoming=60   -> only the next 60 days of daily cases
const { load } = require('./lib/game');
const G = load(['CATS365', 'C365', 'GROUPS', 'rng', 'shuf', 'GDIST', 'GLIST', 'groupList', 'photoCase', 'DSLOTS', 'EASY',
  'DEDUP_FROM', 'DEDUP_DAYS', 'DPC', 'dailyPhotos', 'norm', 'PHOTO_OVR']);
const UA = 'MagnifyContentCheck/1.0 (https://github.com/iyeravyukt/magnify; GitHub Actions)';
const up = process.argv.find((a) => a.startsWith('--upcoming='));

let items;
if (up) {
  const today = Math.max(1, Math.floor((Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - Date.UTC(2026, 11, 6)) / 864e5) + 1);
  items = [];
  for (let n = today; n < today + +up.split('=')[1]; n++) for (const c of G.dailyPhotos(n)) items.push({ t: c.t, where: `day ${n} (${c.cat})` });
} else {
  items = G.C365.flatMap((c) => c.items.map((it) => ({ t: it.t, where: c.c })));
}
const byTitle = new Map();
for (const it of items) { if (!byTitle.has(it.t)) byTitle.set(it.t, []); byTitle.get(it.t).push(it.where); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function check(t) {
  const url = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t.replace(/ /g, '_'));
  let last = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, 'api-user-agent': UA, accept: 'application/json' } });
      if (r.status === 429 || r.status >= 500) {
        last = `HTTP ${r.status}`;
        await sleep(1000 * (+r.headers.get('retry-after') || 2 ** attempt * 2));
        continue;
      }
      if (r.status === 404) return { bad: 'has no Wikipedia page (404)' };
      if (!r.ok) return { bad: `HTTP ${r.status}` };
      const j = await r.json();
      if (j.type === 'disambiguation') return { bad: 'is a disambiguation page' };
      if (!j.originalimage && !G.PHOTO_OVR[t]) return { bad: 'has no lead image' };
      return {};
    } catch (e) { last = e.cause ? `${e.message}: ${e.cause.code || e.cause.message}` : e.message; await sleep(2000 * (attempt + 1)); }
  }
  return { unreachable: last };
}

(async () => {
  const titles = [...byTitle.keys()];
  const bad = [];
  const unreachable = [];
  let i = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (i < titles.length) {
      const t = titles[i++];
      const res = await check(t);
      if (res.bad) bad.push(`${t} ${res.bad} (used in: ${byTitle.get(t).join(', ')})`);
      if (res.unreachable) unreachable.push(`${t}: ${res.unreachable}`);
      await sleep(100);
    }
  }));
  console.log(`Checked ${titles.length} photo titles.`);
  // Network trouble isn't a content problem: report it, and only fail if most requests couldn't get through.
  if (unreachable.length) console.warn(`${unreachable.length} title(s) couldn't be checked (network/rate limit):\n- ${unreachable.slice(0, 20).join('\n- ')}`);
  if (unreachable.length > titles.length / 2) { console.error('Most requests failed; Wikipedia may be blocking or down.'); process.exit(1); }
  if (bad.length) { console.error(`${bad.length} photo problem(s):\n- ${bad.sort().join('\n- ')}`); process.exit(1); }
  console.log('All checked photos resolve.');
})();
