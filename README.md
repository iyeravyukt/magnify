# Magnify

A daily detective game. Each day there are three cases from three different categories. Every case starts as an extreme close-up and zooms out with each wrong guess or skip. Solve it in fewer looks for a higher rank: Mastermind, Sleuth, Detective, Investigator, Rookie or Bystander.

Play it: https://avyuktiyer.com/magnify/

## How the site is built

Magnify is a static site with no build step. GitHub Pages serves the files in this repo as they are. `index.html` holds the whole game. The `fonts/` folder is self-hosted and carries the font licenses.

## Moving to a new domain

1. Change `url` in `site.config.json`, for example to `https://playmagnify.com/`.
2. Run `npm run set-site`. This updates the canonical and social tags, the share link, `sitemap.xml`, `robots.txt` and `CNAME`.
3. Commit. CI fails if step 2 was skipped.

## Ads

Ads are off. `ADS_ENABLED=false` in `index.html` hides every ad slot and the consent banner. Before you turn ads on, read the comment next to that flag.

## Checks (run in CI on every pull request)

```
npm ci
npx playwright install chromium   # first time only
npm test                          # lint + link check + phone smoke test
```

- `npm run lint`: HTMLHint, ESLint (including the inline scripts) and a site URL sync check.
- `npm run links`: every local link and asset must exist. With `CHECK_EXTERNAL=1`, external links are checked too.
- `npm run smoke`: loads the game on a phone viewport in headless Chromium and plays the daily, Free Play and Settings flows. It fails on any console error. All network calls are stubbed (`tests/stubs.js`), so it never touches Supabase or Wikipedia. Set `DEVICE="Pixel 7"` to test another phone.
