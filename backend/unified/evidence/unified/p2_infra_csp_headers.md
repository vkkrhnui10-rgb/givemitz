# P2 infra · package 2: CSP and security headers — evidence

- `scripts/security-headers.ts` builds the policy; `vite.config.ts` `securityHeaders()` (enforce post, after the marketing pages) hashes every executable inline `<script>` of every HTML file of the build and fills the `/*` block of `_headers` (Cloudflare Pages; the artifact host ignores `_headers`). The Supabase origin comes from `VITE_GM_SUPABASE_URL` of that build mode.
- `scripts/check-security-headers.mjs` runs in all three npm build scripts and fails the build on: missing CSP, 'unsafe-eval', script 'unsafe-inline', an inline script without its hash, inline handlers, javascript: URLs, <style>/<base> elements, foreign script src, eval/new Function in JS assets, missing headers.
- Tests: `tests/infra-security-headers.test.ts` (vite build into a temp dir, parses `_headers`, jsdom over every HTML page, Turnstile origins, negative case).

Policy (dist, demo build):
```
Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-OiJppvme7vC8y3WDJyak3l9uvNN9i+1MN7SfYARUHZg=' 'sha256-X5uN6PVhrfsH6hRIzQPT9KCue/rJbL/l6TmBNX8UMbM=' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; style-src-elem 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; worker-src 'self'; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; upgrade-insecure-requests
```
Other headers: X-Content-Type-Options nosniff, Referrer-Policy strict-origin-when-cross-origin, X-Frame-Options SAMEORIGIN, Permissions-Policy (camera=() and every other powerful feature off: photo proof uses `<input type=file capture>`, which needs no permission; nothing calls getUserMedia), Strict-Transport-Security max-age=15552000 (no includeSubDomains/preload: owner decides at the zone).
Decisions: frame-ancestors 'self' (not 'none'): Settings shows the live page in an iframe of the same app. style-src-attr 'unsafe-inline' only for attributes (React styles go through CSSOM; Turnstile/SVG may set attributes), style-src-elem 'self'. img-src https: (campaign logos/covers live on the owner's R2 origin, which is server config). No Cross-Origin-Resource-Policy (campaign-seo /c pages load these assets from another origin).

Build output (`npm run build && npm run build:public && npm run build:staging`):
```
dist: CSP OK (2 inline script hashes, connect-src 'self' https://challenges.cloudflare.com)
dist-public: CSP OK (2 inline script hashes, connect-src 'self' https://challenges.cloudflare.com)
dist-staging: CSP OK (2 inline script hashes, connect-src 'self' https://<ref>.supabase.co https://challenges.cloudflare.com)
```
Not done: a real-browser pass (no browser here): Turnstile challenge, Supabase Auth redirect, studio export and the Settings preview under the CSP. `/c/<slug>` pages served by campaign-seo do not get this CSP (Edge response, not Pages). dist-public in git still holds the old `_headers` (restored after my builds; the integrator's rebuild picks it up).
