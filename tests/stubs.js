// Network stubs so the smoke test is deterministic and never touches real services.
// Wikipedia summaries return a fixed photo (og.jpg from this repo); Supabase returns empty results.
const fs = require('fs');
const path = require('path');
const IMG = fs.readFileSync(path.join(__dirname, '..', 'og.jpg'));

async function installStubs(context, origin) {
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    if (url.includes('/api/rest_v1/page/summary/')) {
      const title = decodeURIComponent(url.split('/summary/')[1] || 'Test');
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'standard',
          title,
          extract: `${title} is a test subject. It has a second sentence.`,
          originalimage: { source: 'https://upload.wikimedia.org/stub/Test.jpg', width: 1200, height: 630 },
          thumbnail: { source: 'https://upload.wikimedia.org/stub/320px-Test.jpg', width: 320, height: 168 },
          content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Test' } },
        }),
      });
    }
    if (url.includes('wikipedia.org/w/api.php')) {
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ query: { pages: [{ imageinfo: [{ extmetadata: { Artist: { value: 'Test Author' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] }] } }),
      });
    }
    if (/upload\.wikimedia\.org|Special:FilePath/.test(url)) {
      return route.fulfill({ contentType: 'image/jpeg', body: IMG, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.includes('.supabase.co/')) {
      const body = url.includes('/rpc/') ? '[]' : '';
      return route.fulfill({ status: body ? 200 : 204, contentType: 'application/json', body });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) {
      // Fonts are cosmetic; serve empty CSS so tests don't depend on Google.
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    return route.abort();
  });
}
module.exports = { installStubs };
