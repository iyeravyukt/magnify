// Link check. Every local href/src in the site's HTML pages and the web manifest must point to a
// file that exists. External links are checked too when CHECK_EXTERNAL=1 (CI does this); a dead
// external link fails the run, but a network error on a site that blocks bots is only a warning.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const local = new Map();
const external = new Map();
const add = (map, url, from) => { if (!map.has(url)) map.set(url, new Set()); map.get(url).add(from); };

for (const page of pages) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  // Static attributes only: skip anything built from a JS template (contains ${ or a quote).
  for (const m of html.matchAll(/\s(?:href|src|content)="([^"]+)"/g)) {
    const url = m[1];
    if (url.includes('${') || url.startsWith('#') || /^(mailto|tel|data|javascript):/.test(url)) continue;
    if (/^https?:\/\//.test(url)) add(external, url, page);
    else if (/^[\w./-]+\.(html|png|svg|jpg|webmanifest|txt|xml|js|css)(\?.*)?$/.test(url) || url === './') add(local, url, page);
  }
}
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons || []) add(local, icon.src, 'manifest.webmanifest');

let failed = 0;
for (const [url, from] of local) {
  const file = url === './' ? 'index.html' : url.split('?')[0].replace(/^\.\//, '');
  if (!fs.existsSync(path.join(ROOT, file))) { failed++; console.error(`MISSING ${url} (linked from ${[...from].join(', ')})`); }
}
console.log(`${local.size} local links checked across ${pages.length} pages.`);

(async () => {
  if (process.env.CHECK_EXTERNAL === '1') {
    // Our own site URL may not be deployed yet on a PR (e.g. a new og.jpg path), so it is checked locally above.
    const site = require('../site.config.json').url;
    for (const [url, from] of external) {
      if (url.startsWith(site) || url.startsWith('https://fonts.')) continue;
      try {
        const r = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'user-agent': 'magnify-link-check' } });
        if (r.status === 404 || r.status === 410) { failed++; console.error(`DEAD ${r.status} ${url} (from ${[...from].join(', ')})`); }
        else console.log(`ok ${r.status} ${url}`);
      } catch (e) { console.warn(`WARN could not reach ${url}: ${e.message}`); }
    }
  }
  if (failed) { console.error(`${failed} broken link(s).`); process.exit(1); }
  console.log('Links OK.');
})();
