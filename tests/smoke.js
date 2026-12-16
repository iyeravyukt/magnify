// Headless smoke test on a phone viewport. Serves the repo locally, stubs all third-party
// network (see stubs.js), walks the main flows, and fails on any console error, uncaught
// exception, or page wider than the screen. Screenshots go to test-results/ for CI artifacts.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { installStubs } = require('./stubs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'test-results');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, path.normalize(p));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

const steps = [];
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); steps.push(`ok   ${name} (${Date.now() - t}ms)`); }
  catch (e) { steps.push(`FAIL ${name}: ${e.message.split('\n')[0]}`); throw e; }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const origin = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const device = process.env.DEVICE || 'iPhone 13';
  const context = await browser.newContext({ ...devices[device], deviceScaleFactor: 1 });
  await installStubs(context, origin);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`));
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const noOverflow = async (where) => {
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    if (w[0] > w[1] + 1) problems.push(`${where}: page is ${w[0]}px wide on a ${w[1]}px screen`);
  };
  // iOS Safari zooms the whole page when a text field under 16px gets focus.
  const inputsReadable = async (where) => {
    const small = await page.evaluate(() => [...document.querySelectorAll('input:not([type=range]),select,textarea')]
      .filter((e) => e.offsetParent !== null && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.className));
    if (small.length) problems.push(`${where}: text fields under 16px (iOS will zoom): ${small.join(', ')}`);
  };
  // Buttons on the desk animate forever, so Playwright never sees them as "stable": click with force.
  const click = (sel) => page.click(sel, { force: true });
  const modalOpen = (title) => page.waitForSelector(`.modal h2:has-text("${title}"), [role=dialog] h2:has-text("${title}")`, { timeout: 5000 });
  const closeModal = () => page.keyboard.press('Escape');

  let ok = true;
  try {
    await step('home loads', async () => {
      await page.goto(origin + '/');
      await page.waitForSelector('#begin');
      await page.waitForTimeout(800);
      await noOverflow('home');
      await shot('01-home');
    });

    await step('daily: play all 3 cases to the report', async () => {
      await click('#begin');
      for (let c = 0; c < 3; c++) {
        await page.waitForSelector('#guess:not([disabled])', { timeout: 15000 });
        if (c === 0) { await noOverflow('daily case'); await inputsReadable('daily case'); await shot('02-daily-case'); }
        // Skip until the case is over (6 looks), waiting for each zoom to settle.
        for (let i = 0; i < 6; i++) {
          await click('#skip');
          await page.waitForTimeout(250);
        }
        await page.waitForSelector('#next', { timeout: 10000 });
        await click('#next');
      }
      await page.waitForSelector('text=Case Report', { timeout: 15000 });
      await page.waitForTimeout(500);
      await noOverflow('report');
      await shot('03-report');
      await click('#close');
      await page.waitForTimeout(800);
    });

    await step('settings opens and a toggle flips', async () => {
      await click('#bSet');
      await modalOpen('Settings');
      const sw = page.locator('.sw[data-o="lowp"]');
      const before = await sw.getAttribute('aria-checked');
      await sw.click();
      const after = await sw.getAttribute('aria-checked');
      if (before === after) throw new Error(`Low-Power toggle didn't change (aria-checked ${before})`);
      await sw.click();
      await noOverflow('settings');
      await shot('04-settings');
      const labelled = await page.evaluate(() => {
        const d = document.querySelector('.modal [role=dialog]');
        return !!d && d.getAttribute('aria-modal') === 'true' && !!document.getElementById(d.getAttribute('aria-labelledby') || '-');
      });
      if (!labelled) throw new Error('Settings popup is not a labelled aria-modal dialog');
      await closeModal();
      await page.waitForSelector('.modal', { state: 'detached', timeout: 2000 }).catch(() => { throw new Error('Escape did not close the popup'); });
    });

    await step('menu opens', async () => {
      await click('#bMenu');
      await modalOpen('Menu');
      await shot('05-menu');
      await closeModal();
    });

    await step('Line-Up: room screen opens with a theme picker', async () => {
      await page.goto(origin + '/');
      await page.waitForSelector('#begin');
      await click('[data-act="lineup"]');
      await modalOpen('Line-Up');
      const opts = await page.$$eval('#luT option', (o) => o.map((x) => x.textContent));
      if (opts[0] !== 'Mixed' || opts.length < 5) throw new Error(`theme picker options: ${opts.join(', ')}`);
      await inputsReadable('Line-Up');
      await noOverflow('Line-Up');
      await shot('05b-lineup');
      await closeModal();
    });

    await step('free play: pick Surprise me and get a case', async () => {
      await page.goto(origin + '/');
      await page.waitForSelector('#begin');
      await click('[data-act="free"]');
      await page.waitForSelector('#fpR', { timeout: 5000 });
      await shot('06-freeplay-picker');
      await inputsReadable('free play picker');
      await click('#fpR');
      await page.waitForSelector('#guess:not([disabled])', { timeout: 15000 });
      await noOverflow('free play');
      await shot('07-freeplay-case');
      // Wrong guess path: type something and submit.
      await page.fill('#guess', 'zzzz not an answer');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
    });

    // Streak Saver: a Pro player who missed exactly one day keeps the streak; a free player sees why it reset.
    for (const pro of [true, false]) {
      await step(`streak after one missed day (${pro ? 'Pro: saved' : 'free: reset + Pro tip'})`, async () => {
        await page.goto(origin + '/');
        await page.evaluate((pro) => {
          const now = new Date();
          const caseNo = Math.max(1, Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 11, 6)) / 864e5) + 1);
          ['day', 'cur', 'sent'].forEach((k) => localStorage.removeItem('mag_' + k));
          localStorage.setItem('mag_stats', JSON.stringify({ played: 5, streak: 5, best: 5, solved: 10, last: caseNo - 2, sum: 500, top: 200 }));
          localStorage.setItem('mag_prof', JSON.stringify(pro ? { pro: true, code: 'TEST01' } : null));
        }, pro);
        await page.goto(origin + '/');
        await page.waitForSelector('#begin');
        await click('#begin');
        for (let c = 0; c < 3; c++) {
          await page.waitForSelector('#guess:not([disabled])', { timeout: 15000 });
          for (let i = 0; i < 6; i++) { await click('#skip'); await page.waitForTimeout(250); }
          await page.waitForSelector('#next', { timeout: 10000 });
          await click('#next');
        }
        await page.waitForSelector('text=Case Report', { timeout: 15000 });
        const streak = await page.evaluate(() => JSON.parse(localStorage.getItem('mag_stats')).streak);
        const note = await page.textContent('#page');
        if (pro && (streak !== 6 || !note.includes('Streak Saver kept your 6-day streak'))) throw new Error(`Pro streak not saved (streak ${streak})`);
        if (!pro && (streak !== 1 || !note.includes('your 5-day streak reset'))) throw new Error(`free streak/notice wrong (streak ${streak})`);
        await page.waitForTimeout(400);
        if (pro) await shot('08-streak-saver');
        await page.evaluate(() => localStorage.removeItem('mag_prof'));
      });
    }

    await step('ads switched on: consent banner shows, choice is remembered', async () => {
      // Serve index.html with ADS_ENABLED flipped to true, to exercise the (normally dormant) consent code.
      await page.route(origin + '/?ads', async (route) => {
        const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('ADS_ENABLED=false', 'ADS_ENABLED=true');
        await route.fulfill({ contentType: 'text/html', body: html });
      });
      await page.evaluate(() => localStorage.removeItem('mag_consent'));
      await page.goto(origin + '/?ads');
      await page.waitForSelector('#consent', { timeout: 5000 });
      await shot('09-consent');
      await page.click('#consent button[data-c="basic"]');
      const saved = await page.evaluate(() => localStorage.getItem('mag_consent'));
      if (saved !== '"basic"') throw new Error(`consent not saved (got ${saved})`);
      await page.goto(origin + '/?ads');
      await page.waitForTimeout(600);
      if (await page.$('#consent')) throw new Error('banner shown again after a choice was made');
      await page.unroute(origin + '/?ads');
    });

    await step('ads off (default): no ad slots or consent banner visible', async () => {
      await page.evaluate(() => localStorage.removeItem('mag_consent'));
      await page.goto(origin + '/');
      await page.waitForTimeout(600);
      const visible = await page.evaluate(() => [...document.querySelectorAll('#consent, #fad, .adslot')].some((e) => e.offsetParent !== null));
      if (visible) throw new Error('an ad slot or consent banner is visible while ADS_ENABLED is false');
    });

    for (const p of ['how-to-play.html', 'privacy.html', 'terms.html', 'contact.html']) {
      if (!fs.existsSync(path.join(ROOT, p))) continue;
      await step(`${p} loads`, async () => {
        const r = await page.goto(`${origin}/${p}`);
        if (!r.ok()) throw new Error(`HTTP ${r.status()}`);
        await noOverflow(p);
      });
    }
  } catch (e) { ok = false; await shot('99-failure').catch(() => {}); }

  await browser.close();
  srv.close();
  console.log(`Smoke test on ${device}:\n` + steps.join('\n'));
  if (problems.length) { console.error('\nProblems:\n' + [...new Set(problems)].join('\n')); ok = false; }
  if (!ok) { console.error('\nSMOKE TEST FAILED (screenshots in test-results/)'); process.exit(1); }
  console.log('\nSMOKE TEST PASSED');
})();
