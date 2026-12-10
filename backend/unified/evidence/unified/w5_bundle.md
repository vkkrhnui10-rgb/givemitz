# W5: bundle and image weight, before / after (10.12.2026)

**Lighthouse was NOT run** (no Chrome in this container). The numbers below are file sizes from `npm run build:public`
(`dist-public`, the deliverable), gzip level 9 measured with Node zlib. Last Lighthouse run for reference
(`acceptance_2026-12-10/lighthouse.json`, local server without compression): mobile performance 63–71, LCP 5.1–6.7 s;
it flagged images (format, size), text compression, long cache, render-blocking CSS and unused JS. The mobile target (≥90)
still needs a real Lighthouse run on the CDN after deploy.

Before = `claude/integration` @5fc4a5c. After = `claude/ws-perf`. Same source otherwise.

## What a first visit downloads (JS + CSS + Hebrew/Latin font + images the route imports)

| Route | Before (gzip) | After (gzip) | Change |
|---|---|---|---|
| Render path: entry JS + CSS (blocks the first paint) | 163.8 KB (587 KB raw) | **102.8 KB** (327 KB raw) | −37% |
| Home `#/`: code | 163.8 KB | 133.9 KB | −18% |
| Home `#/`: everything | 878.4 KB | **370.6 KB** | −58% |
| Example campaign `#/c/demo`: everything | 372.3 KB | **271.7 KB** | −27% |
| Live campaign link `#/c/<slug>` (no cover), code | 163.8 KB | 145.7 KB | −11% |
| Live campaign link, everything | 206.0 KB | 187.8 KB | −9% |
| All images in the build | 708 KB | **210 KB** | −70% |
| Whole `dist-public` folder | 2.09 MB | 1.60 MB | −23% |

A live campaign additionally loads the live layer (`boot`, 71 KB gzip: Supabase auth + server client), unchanged.
Recommendation (not done, `src/api/live` is not mine): load `@supabase/auth-js` only when a screen needs sign-in;
a participant reading a public campaign does not (about 30 KB gzip).

## Chunks (after)
`index` 277.7 KB / 89.4 KB gz (was 407.5 / 125.4) · `index.css` 37.9 / 10.0 (was 168.2 / 35.5) ·
`HomePage` 34.5 / 10.1 + CSS 45.9 / 10.0 · `CampaignPage` 53.8 / 16.4 + CSS 64.7 / 13.6 · `GroupPage` 11.2 / 3.9 ·
`DashboardPage` 173.3 / 48.2 (already lazy) · `boot` 248.0 / 70.9 (live only, already lazy).
React DOM alone is about 207 KB of the entry; it cannot shrink without changing frameworks.

## What changed
1. **Lazy first screens** (`src/App.tsx`): Home, Campaign and Group pages are their own chunks (organiser screens already
   were). A participant opening a WhatsApp link no longer downloads the marketing home page, and the reverse.
2. **No extra round trip** (`vite.config.ts` `route-preload`): a 1 KB inline script in `index.html` reads the URL with the
   same rules as `src/lib/router.ts` and starts fetching that route's JS and CSS in parallel with the entry
   (`modulepreload` / `preload as=style`). On home and the example campaign it also preloads the cover photo with
   `fetchpriority=high` (Lighthouse flagged the LCP image as discovered late). URLs follow the entry script, so `/c/<slug>`
   pages served by `campaign-seo` preload `/assets/...` correctly. Checked in jsdom for `#/`, `#/c/demo`, `/c/<slug>` and
   `#/dashboard` (no preload there). The rules are kept equal to the router by `tests/perf-routes.test.tsx`
   (18 hashes × 6 paths).
3. **Display-sized WebP** (`scripts/optimize-images.py`, `src/assets/img/*.webp`, `webp-manifest.json`): each photo/logo
   resized to the largest CSS size it is shown at ×2 (retina). The originals stay in the repo as sources and are no longer
   in the build. `prefer-webp` in `vite.config.ts` serves the WebP **only while the original's sha256 matches the
   manifest**; if someone replaces an original (e.g. worker 4's Good Day logo), the build uses the new original and warns
   (tested by editing a hash). Screens did not change: they still import the `.jpg/.png` names.

   | Image | Before | After |
   |---|---|---|
   | `ariel.jpg` (showcase, 1400×621) | 204 KB | 77 KB WebP 1120×497 |
   | `ariel-photo.jpg` (hero card, demo cover) | 131 KB | 68 KB WebP 1000×444 |
   | `orgs/shafir.png` (472×582, shown 84 px tall) | 223 KB | 5.6 KB WebP 136×168 |
   | `orgs/bnei-akiva.png` | 61 KB | 12.7 KB |
   | `orgs/ariel.png` | 20 KB | 5.2 KB |
   | `orgs/kiryat-malachi.png` | 15 KB | 7.6 KB |
   | `good-day-logo.png` (campaign stamp, 164 px) | 36 KB | 15.5 KB |

   Visual check: logos and the showcase photo were rendered to PNG and looked at (alpha kept, no visible artefacts). Not
   checked in a real browser. WebP needs Safari 14+ (2020); older iPhones would show no image.
4. **Hosting headers** (`_headers`, emitted by the build, Cloudflare Pages / Netlify format): `/assets/*` immutable for a
   year (file names are content hashes), plus `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`.
   Text compression (brotli/gzip) is automatic on Cloudflare/Netlify; Lighthouse's "no compression" came from the local
   test server.

## Not done / not verified
- Lighthouse mobile ≥90: not measured (no browser). Visual check of the lazy screens on a phone/desktop: not done; jsdom
  test renders Home and the example campaign after their chunks load.
- `index.css` still carries about 38 KB of shared styles; splitting further needs the CSS owners (worker 4).
- The fonts: Heebo Hebrew + Latin subsets (42 KB) load via `font-display: swap`; not preloaded (the hashed name is only
  known after build; a preload would also compete with the LCP image).
