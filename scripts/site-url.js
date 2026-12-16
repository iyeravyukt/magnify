// Single source of truth for the public site address.
//
// To move Magnify to a new domain: change "url" in site.config.json (one line), then run
//   npm run set-site
// That rewrites canonical/og/twitter tags, the SITE_URL constant used in share text,
// sitemap.xml, robots.txt and CNAME. CI runs `npm run check:site` and fails if anything is out of sync.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const CHECK = process.argv.includes('--check');

let SITE = require(path.join(ROOT, 'site.config.json')).url;
if (!/^https:\/\/[^/]+\/(.*\/)?$/.test(SITE)) {
  console.error(`site.config.json "url" must start with https:// and end with a slash. Got: ${SITE}`);
  process.exit(1);
}
const u = new URL(SITE);
const PAGES = ['index.html', 'how-to-play.html', 'privacy.html', 'terms.html', 'contact.html'].filter((p) => fs.existsSync(path.join(ROOT, p)));
const pageUrl = (p) => SITE + (p === 'index.html' ? '' : p);

// Replace a tag if present, otherwise insert it right after <title>…</title>.
function upsert(html, re, tag) {
  if (re.test(html)) return html.replace(re, tag);
  return html.replace(/(<title>[^<]*<\/title>)/, `$1\n${tag}`);
}

const out = {};
for (const p of PAGES) {
  let h = fs.readFileSync(path.join(ROOT, p), 'utf8');
  h = upsert(h, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${pageUrl(p)}">`);
  if (p === 'index.html') {
    h = upsert(h, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${SITE}">`);
    h = upsert(h, /<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${SITE}og.jpg">`);
    h = upsert(h, /<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${SITE}og.jpg">`);
    if (!/const SITE_URL='[^']*'/.test(h)) throw new Error('index.html is missing the SITE_URL constant');
    h = h.replace(/const SITE_URL='[^']*'/, `const SITE_URL='${SITE}'`);
    h = h.replace(/("@type": "VideoGame", "name": "Magnify", "url": ")[^"]*"/, `$1${SITE}"`);
  }
  out[p] = h;
}
out['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.map((p) => `  <url><loc>${pageUrl(p)}</loc></url>`).join('\n')}\n</urlset>\n`;
out['robots.txt'] = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`;
// A CNAME file is only needed when Magnify is the root of its own domain (not a sub-folder of another site).
const cname = u.pathname === '/' ? `${u.host}\n` : null;

let stale = [];
for (const [f, content] of Object.entries(out)) {
  const fp = path.join(ROOT, f);
  const cur = fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : null;
  if (cur !== content) { stale.push(f); if (!CHECK) fs.writeFileSync(fp, content); }
}
const cp = path.join(ROOT, 'CNAME');
const curC = fs.existsSync(cp) ? fs.readFileSync(cp, 'utf8') : null;
if (curC !== cname) { stale.push('CNAME'); if (!CHECK) { if (cname) fs.writeFileSync(cp, cname); else fs.rmSync(cp); } }

if (CHECK && stale.length) {
  console.error(`These files don't match site.config.json (${SITE}): ${stale.join(', ')}\nRun: npm run set-site`);
  process.exit(1);
}
console.log(CHECK ? `Site URL OK: ${SITE}` : stale.length ? `Updated for ${SITE}: ${stale.join(', ')}` : `Already up to date: ${SITE}`);
