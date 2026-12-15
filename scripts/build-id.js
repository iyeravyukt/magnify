// The game reloads itself when version.txt on the server differs from the BUILD constant in
// index.html, so stale cached copies update. The two must always match.
//   node scripts/build-id.js          -> set both to a new id (run before merging a change to index.html)
//   node scripts/build-id.js --check  -> fail if they differ (CI)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const idx = path.join(ROOT, 'index.html');
const ver = path.join(ROOT, 'version.txt');
let html = fs.readFileSync(idx, 'utf8');
const m = html.match(/const BUILD='([0-9a-f]+)'/);
if (!m) { console.error('index.html: BUILD constant not found'); process.exit(1); }
const txt = fs.readFileSync(ver, 'utf8').trim();
if (process.argv.includes('--check')) {
  if (m[1] !== txt) { console.error(`BUILD (${m[1]}) and version.txt (${txt}) differ. Run: npm run build-id`); process.exit(1); }
  console.log(`Build id OK: ${txt}`);
} else {
  const id = crypto.createHash('sha1').update(html.replace(m[0], '')).digest('hex').slice(0, 12);
  fs.writeFileSync(idx, html.replace(m[0], `const BUILD='${id}'`));
  fs.writeFileSync(ver, id + '\n');
  console.log(`Build id set to ${id}`);
}
