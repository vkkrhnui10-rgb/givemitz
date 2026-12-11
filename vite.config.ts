import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { ROUTE_KEY_JS } from './scripts/route-key.ts'
import { pwa } from './scripts/pwa-plugin.ts' // ws-participant
import { marketingPages } from './scripts/marketing-pages.ts' // ws-commerce: /for/<slug> landing pages
import { contentSecurityPolicy, inlineScripts, securityBlock, sha256, supabaseOrigin } from './scripts/security-headers.ts' // ws-infra

/**
 * Fonts: Polin is a TRIAL font and Bingo has no licence, so neither may reach any build output.
 * Only the dev server (`npm run dev`) loads src/styles/fonts.css (Polin trial, if the files are present locally; no Bingo).
 * Every `vite build` — `npm run build`, `build:public`, `build:staging` — swaps it for fonts-public.css (Heebo, OFL).
 * `npm run build:public` additionally turns publicDir off and writes to dist-public.
 * scripts/check-font-licence.mjs verifies the outputs.
 */
const PUBLIC_FONT = process.env.VITE_PUBLIC_FONT === '1'

const publicFont = (): Plugin => ({
  name: 'public-font',
  transformIndexHtml(html) {
    return html
      .replace(/\s*<link rel="preload" href="\/fonts\/polin[^>]*>/g, '')
      .replace('href="/favicon.svg"', 'href="./favicon.svg"')
  },
  // publicDir is off here so no trial font files leak into the public build; the favicon is the one file it needs.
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
 * JS/CSS chunks in parallel with the entry, so lazy loading costs no extra round trip. On home and the
 * marked example campaign it also preloads the cover photo, which is the LCP image there.
 * Routes it does not know (organiser screens) just load on demand as before.
 * URLs are taken relative to the entry script, so /c/<slug> pages served by campaign-seo (which makes the
 * entry src absolute) preload the same files instead of /c/assets/... 404s.
 */
type Chunk = { type: 'chunk'; fileName: string; facadeModuleId: string | null; imports: string[]; isEntry: boolean; viteMetadata?: { importedCss: Set<string> } }
const routePreload = (): Plugin => ({
  name: 'route-preload',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const bundle = (ctx.bundle ?? {}) as Record<string, Chunk | { type: 'asset'; fileName: string }>
      const chunks = Object.values(bundle).filter((c): c is Chunk => c.type === 'chunk')
      const entry = chunks.find((c) => c.isEntry)
      if (!entry) return html
      const closure = (start: string[], seen = new Set<string>()) => {
        for (const f of start) if (!seen.has(f)) { seen.add(f); const c = bundle[f] as Chunk | undefined; if (c?.type === 'chunk') closure(c.imports, seen) }
        return seen
      }
      const loaded = closure([entry.fileName])
      const deps = (re: RegExp) => {
        const page = chunks.find((c) => c.facadeModuleId && re.test(c.facadeModuleId.replace(/\\/g, '/')))
        if (!page) return null
        const js = [...closure([page.fileName])].filter((f) => !loaded.has(f))
        const css = [...new Set(js.flatMap((f) => [...((bundle[f] as Chunk).viteMetadata?.importedCss ?? [])]))]
        return { js, css }
      }
      const map: Record<string, { js: string[]; css: string[] } | null> = {
        home: deps(/\/src\/pages\/home\/HomePage\.tsx$/),
        campaign: deps(/\/src\/pages\/campaign\/CampaignPage\.tsx$/),
        group: deps(/\/src\/pages\/campaign\/GroupPage\.tsx$/),
      }
      const cover = Object.keys(bundle).find((f) => /(^|\/)ariel-photo-[\w-]+\.(webp|jpe?g)$/.test(f))
      const script = `(function(){var r=(${ROUTE_KEY_JS})(location.hash,location.pathname),k=r[0];`
        + `var M=${JSON.stringify(map)}[k];if(!M)return;var S=document.querySelector('script[type="module"][src]'),D=S?S.src.replace(/[^/]*$/,''):'./assets/';function L(x,f,a){var l=document.createElement('link');l.rel=x;l.href=D+f.replace(/^assets\\//,'');if(a)l.as=a;if(x==='modulepreload')l.crossOrigin='';document.head.appendChild(l);return l}`
        + `M.css.forEach(function(f){L('preload',f,'style')});M.js.forEach(function(f){L('modulepreload',f)});`
        + (cover ? `if(k==='home'||(k==='campaign'&&r[1]==='demo'))L('preload',${JSON.stringify(cover)},'image').setAttribute('fetchpriority','high');` : '')
        + `})()`
      return html.replace('</head>', `    <script>${script}</script>\n  </head>`)
    },
  },
})

/**
 * Cloudflare Pages / Netlify `_headers`: hashed assets are immutable (long cache), plus the security headers.
 * The `/*` block is filled by securityHeaders() below once every HTML file of the build exists (CSP needs the hashes
 * of the inline scripts). The artifact host ignores/rejects `_headers`; it is kept for Cloudflare Pages.
 */
const HEADERS = `/assets/*
  Cache-Control: public, max-age=31536000, immutable
/*
__SECURITY__
`
const hostHeaders = (): Plugin => ({
  name: 'host-headers',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS }) },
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

export default defineConfig(({ command, mode }) => {
  const licensedFontsOnly = command === 'build' || PUBLIC_FONT
  // ws-commerce: the approved public origin (https, no path) makes the landing pages indexable; without it they are noindex.
  const env = loadEnv(mode, process.cwd(), 'VITE_') // ws-infra: the Supabase origin of this build goes into connect-src
  const origin = ((o) => { try { const u = new URL(o ?? ''); return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash ? u.origin : null } catch { return null } })(loadEnv(mode, process.cwd(), 'VITE_').VITE_GM_PUBLIC_ORIGIN)
  return {
    base: './',
    plugins: [preferWebp(), react(), routePreload(), hostHeaders(), pwa(), ...(PUBLIC_FONT ? [publicFont()] : []), marketingPages(origin), securityHeaders(supabaseOrigin(env.VITE_GM_SUPABASE_URL))],
    publicDir: PUBLIC_FONT ? false : 'public',
    resolve: {
      alias: [
        // Vendored backend integration (R37+), synced by scripts/sync-integration.mjs. Never edited by hand.
        { find: /^gm\//, replacement: fileURLToPath(new URL('./src/vendor/gm/', import.meta.url)) },
        ...(licensedFontsOnly ? [{ find: /^\.\/styles\/fonts\.css$/, replacement: fileURLToPath(new URL('./src/styles/fonts-public.css', import.meta.url)) }] : []),
      ],
    },
    build: { outDir: PUBLIC_FONT ? 'dist-public' : 'dist' },
  }
})
