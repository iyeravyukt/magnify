# Lighthouse results

**Measured on 2026-12-15.** Lighthouse 12.8.2 with its default mobile settings: Moto G Power emulation, simulated slow 4G and 4x CPU slowdown. It ran in headless Chromium against a local server that gzips text, as GitHub Pages does. Each version was run 3 times, and every run is listed below.

| Version | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `main` before this PR | 86 / 96 / 96 | 100 / 100 / 100 | 96 / 96 / 96 | 100 / 100 / 100 | 3.3 / 1.9 / 1.9 s | 3.3 / 1.9 / 1.9 s | 0 / 0 / 0 ms | 0 / 0.088 / 0.088 |
| This PR | 98 / 99 / 99 | 100 / 100 / 100 | 96 / 96 / 96 | 100 / 100 / 100 | 1.2 / 1.2 / 1.2 s | 2.3 / 2.1 / 2.1 s | 80 / 80 / 60 ms | 0 / 0 / 0 |

## Notes

- **Best practices is 96 on both versions** because of the test machine. Its network blocks Supabase, so the requests for the live counter and analytics failed and showed up as console errors. On the real site those requests go through.
- **Performance went up** because fonts are now served from this site instead of Google Fonts. Google's stylesheet was render-blocking: Lighthouse estimated 730 ms of savings from removing it. Removing it also cut the layout shift from 0.088 to 0. The FCP and LCP numbers in the table are the ones measured above.
- **Not yet measured:** the live site on a real phone. After merging, run PageSpeed Insights on the live URL to get field-style numbers.
