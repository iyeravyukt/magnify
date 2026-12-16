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
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
      if (!r.ok) return `HTTP ${r.status}`;
      const j = await r.json();
      if (j.type === 'disambiguation') return 'is a disambiguation page';
      if (!j.originalimage && !G.PHOTO_OVR[t]) return 'has no lead image';
      return null;
    } catch (e) { await sleep(2000); }
  }
  return 'could not be reached after 3 tries';
}

(async () => {
  const titles = [...byTitle.keys()];
  const bad = [];
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < titles.length) {
      const t = titles[i++];
      const why = await check(t);
      if (why) bad.push(`${t} ${why} (used in: ${byTitle.get(t).join(', ')})`);
      await sleep(50);
    }
  }));
  console.log(`Checked ${titles.length} photo titles.`);
  if (bad.length) { console.error(`${bad.length} problem(s):\n- ${bad.sort().join('\n- ')}`); process.exit(1); }
  console.log('All photos resolve.');
})();
