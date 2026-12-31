import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { ROUTE_KEY_JS } from './scripts/route-key.ts'
import { fontPreloads, preloadMap, type PreloadBundle } from './scripts/route-preload.ts'
import { brandFonts } from './scripts/brand-fonts.ts' // ws-brand
import { textScale } from './scripts/text-scale.ts' // accessibility menu: bigger text
import { pwa } from './scripts/pwa-plugin.ts' // ws-participant
import { marketingPages } from './scripts/marketing-pages.ts' // ws-commerce: /for/<slug> landing pages
import { contentSecurityPolicy, inlineScripts, securityBlock, sha256, supabaseOrigin } from './scripts/security-headers.ts' // ws-infra

/**
 * Fonts (ws-brand, owner's decision): every build ships the brand font layer src/styles/fonts.css, filled in by
 * scripts/brand-fonts.ts: Bingo (logo, required) and Polin (text, when its trial files are present locally;
 * otherwise Heebo with a build warning). `npm run build:public` turns publicDir off and writes to dist-public.
 * scripts/check-font-licence.mjs verifies every output (Bingo required, only known families allowed).
 */
const PUBLIC_FONT = process.env.VITE_PUBLIC_FONT === '1'

const publicFont = (): Plugin => ({
  name: 'public-font',
  transformIndexHtml(html) {
    return html
      .replace(/\s*<link rel="preload" href="\/fonts\/polin[^>]*>/g, '')
      .replace('href="/favicon.svg"', 'href="./favicon.svg"')
  },
  // publicDir is off here; the favicon is the one file of public/ it needs.
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'favicon.svg', source: readFileSync(new URL('./public/favicon.svg', import.meta.url)) })
  },
})

/**
 * Display-sized WebP copies of the bundled images (made by scripts/optimize-images.py).
 * An import of `src/assets/img/x.jpg|png` resolves to `x.webp` ONLY while the original's sha256
 * still matches webp-manifest.json; a replaced original is used as is (and the build warns), so a
 * stale WebP can never shadow a new image. Screens keep importing the originals.
 */
const IMG_DIR = fileURLToPath(new URL('./src/assets/img/', import.meta.url))
const preferWebp = (): Plugin => {
  const manifestPath = IMG_DIR + 'webp-manifest.json'
  const manifest: Record<string, { webp: string; src_sha256: string }> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  const checked = new Map<string, string | null>()
  return {
    name: 'prefer-webp',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!/\.(png|jpe?g)$/i.test(source)) return null
      const r = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!r || r.external || !r.id.startsWith(IMG_DIR)) return r
      const rel = r.id.slice(IMG_DIR.length)
      if (!checked.has(rel)) {
        const m = manifest[rel]
        let use: string | null = null
        if (m && existsSync(IMG_DIR + m.webp)) {
          if (createHash('sha256').update(readFileSync(r.id)).digest('hex') === m.src_sha256) use = IMG_DIR + m.webp
          else this.warn(`${rel} changed since its WebP was made; using the original. Re-run scripts/optimize-images.py.`)
        }
        checked.set(rel, use)
      }
      return checked.get(rel) ?? r
    },
  }
}

/**
 * The first screen is a lazy chunk (src/App.tsx). A tiny inline script in index.html works out the route
 * from the URL (same rules as src/lib/router.ts `parse` + `initialHash`) and starts fetching that route's
 * JS/CSS chunks in parallel with the entry, so lazy loading costs no extra round trip. On the marked example
 * campaign it also preloads the cover photo, which is the LCP image there. Not on home (finish 4): there the LCP is
 * the hero text, and the hero banner uses its own small copy, so a preload of the big cover only competed with the JS.
 * Routes it does not know (organiser screens) just load on demand as before.
 * URLs are taken relative to the entry script, so /c/<slug> pages served by campaign-seo (which makes the
 * entry src absolute) preload the same files instead of /c/assets/... 404s.
 */
const routePreload = (supabase: string | null): Plugin => ({
  name: 'route-preload',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const bundle = (ctx.bundle ?? {}) as unknown as PreloadBundle
      if (!Object.values(bundle).some((c) => c.type === 'chunk' && c.isEntry)) return html
      // scripts/route-preload.ts: a page is found by the chunk that holds it, also when it shares that chunk (P1)
      const map = preloadMap(bundle)
      // a live build: the page's public data code is asked for by the entry itself, one round trip later. The campaign pages fetch
      // it with the rest, and open the connection to the data host meanwhile.
      const live = supabase ? preloadMap(bundle, { watch: /\/src\/api\/live\/publicWatch\.ts$/ }).watch : null
      for (const k of ['campaign', 'group'] as const) if (map[k] && live) map[k] = { js: [...new Set([...map[k].js, ...live.js])], css: map[k].css }
      const fonts = fontPreloads(Object.keys(bundle))
      const cover = Object.keys(bundle).find((f) => /(^|\/)ariel-photo-[\w-]+\.(webp|jpe?g)$/.test(f) && !/ariel-photo-560-/.test(f))
      const script = `(function(){var r=(${ROUTE_KEY_JS})(location.hash,location.pathname),k=r[0];`
        // the campaign's public data is asked for right here, before any code has arrived (src/api/live/publicWatch.ts picks it up)
        + (supabase ? `if((k==='campaign'||k==='group')&&r[1]!=='demo'&&/^[a-z0-9-]{6,100}$/.test(r[1])&&window.fetch){var U=${JSON.stringify(supabase + '/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/')}+r[1]+'.json';window.gmEarly={url:U,at:Date.now(),res:fetch(U,{credentials:'omit',redirect:'error'}).catch(function(){return null})}}` : '')
        + `var M=${JSON.stringify(map)}[k];if(!M)return;var S=document.querySelector('script[type="module"][src]'),D=S?S.src.replace(/[^/]*$/,''):'./assets/';function L(x,f,a){var l=document.createElement('link');l.rel=x;l.href=D+f.replace(/^assets\\//,'');if(a)l.as=a;if(!a||a==='style')l.crossOrigin='';document.head.appendChild(l);return l}`
        + `var F=${JSON.stringify(fonts)}[k]||[];F.forEach(function(f){var l=document.createElement('link');l.rel='preload';l.as='font';l.type='font/woff2';l.crossOrigin='';if(k!=='home'&&k!=='audience')l.setAttribute('fetchpriority','low');l.href=D+f.replace(/^assets\\//,'');document.head.appendChild(l)});`
        + `M.css.forEach(function(f){L('preload',f,'style')});M.js.forEach(function(f){L('modulepreload',f)});`
        + (cover ? `if(k==='campaign'&&r[1]==='demo')L('preload',${JSON.stringify(cover)},'image').setAttribute('fetchpriority','high');` : '')
        + `})()`
      const connect = supabase ? `    <link rel="preconnect" href="${supabase}" crossorigin>\n` : ''
      return html.replace('</head>', `${connect}    <script>${script}</script>\n  </head>`)
    },
  },
})

/**
 * Cloudflare Pages / Netlify `_headers`: hashed assets are immutable (long cache), plus the security headers.
 * The `/*` block is filled by securityHeaders() below once every HTML file of the build exists (CSP needs the hashes
 * of the inline scripts). The artifact host ignores/rejects `_headers`; it is kept for Cloudflare Pages.
 */
const HEADERS = `# only the real address is for search engines
https://givemitz.pages.dev/*
  X-Robots-Tag: noindex
https://:version.givemitz.pages.dev/*
  X-Robots-Tag: noindex
https://givemitz-staging.pages.dev/*
  X-Robots-Tag: noindex
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/*
__SECURITY__
`
const hostHeaders = (): Plugin => ({
  name: 'host-headers',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS })
    // The payment page returns to an address without special characters (Grow asks for that); the app itself lives after the '#'.
    this.emitFile({ type: 'asset', fileName: '_redirects', source: '/pay/* /#/pay/:splat 302\n/c/* /campaign-page/ 200\n' })
    // Without a 404.html Pages answers a missing file with index.html (200). During a rollout that HTML was cached as the
    // stylesheet, "immutable", and the site stayed unstyled. A missing file is now a 404; a mistyped page goes home.
    this.emitFile({ type: 'asset', fileName: '404.html', source: '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0; url=/"><title>הדף לא נמצא</title></head><body><p><a href="/">לדף הבית</a></p></body></html>' })
  },
})
/** ws-infra: CSP + security headers. enforce:'post' and listed after marketingPages, so every HTML asset is final here. */
const securityHeaders = (supabase: string | null): Plugin => ({
  name: 'security-headers',
  apply: 'build',
  enforce: 'post',
  generateBundle(_o, bundle) {
    const files = Object.values(bundle) as { type: string; fileName: string; source?: string | Uint8Array }[]
    const html = files.filter((f) => f.type === 'asset' && f.fileName.endsWith('.html'))
    const hashes = html.flatMap((f) => inlineScripts(String(f.source)).map(sha256))
    const h = files.find((f) => f.fileName === '_headers')
    if (!h || typeof h.source !== 'string' || !h.source.includes('__SECURITY__') || !html.some((f) => f.fileName === 'index.html')) this.error('security-headers: _headers or index.html missing')
    h.source = String(h.source).replace('__SECURITY__\n', securityBlock(contentSecurityPolicy({ supabase, scriptHashes: hashes })))
    if (h.source.includes('__SECURITY__')) this.error('security-headers: placeholder not replaced')
  },
})

export default defineConfig(({ mode }) => {
  // ws-commerce: the approved public origin (https, no path) makes the landing pages indexable; without it they are noindex.
  const env = loadEnv(mode, process.cwd(), 'VITE_') // ws-infra: the Supabase origin of this build goes into connect-src
  const origin = ((o) => { try { const u = new URL(o ?? ''); return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash ? u.origin : null } catch { return null } })(loadEnv(mode, process.cwd(), 'VITE_').VITE_GM_PUBLIC_ORIGIN)
  return {
    base: './',
    css: { postcss: { plugins: [textScale()] } },
    plugins: [brandFonts(), preferWebp(), react(), routePreload(supabaseOrigin(env.VITE_GM_SUPABASE_URL)), hostHeaders(), pwa(), ...(PUBLIC_FONT ? [publicFont()] : []), marketingPages(origin, supabaseOrigin(env.VITE_GM_SUPABASE_URL)), securityHeaders(supabaseOrigin(env.VITE_GM_SUPABASE_URL))],
    publicDir: PUBLIC_FONT ? false : 'public',
    resolve: {
      alias: [
        // Vendored backend integration (R37+), synced by scripts/sync-integration.mjs. Never edited by hand.
        { find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) },
      ],
    },
    // fonts are never inlined as data: URLs (CSP font-src 'self'; the logo face is preloaded by file name)
    build: { outDir: PUBLIC_FONT ? 'dist-public' : 'dist', assetsInlineLimit: (file: string) => (/\.(woff2?|otf|ttf|webm|mp3)$/i.test(file) ? false : undefined) },
  }
})
