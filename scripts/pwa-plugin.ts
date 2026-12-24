/**
 * ws-participant: PWA for the participant area. Build only (vite build / build:public / build:staging).
 * - manifest.webmanifest + icons (drawn from the GiveMitz mark in public/favicon.svg as plain shapes; no font glyphs)
 * - sw.js: caches the APP SHELL only (index.html and the hashed same-origin JS/CSS/font/image assets of this build).
 *   It never caches anything cross-origin (Supabase API, Edge functions, CDN snapshots) or anything with a query string,
 *   so no personal data and no participant credential is ever stored by it. Navigations are network-first; offline they
 *   fall back to the cached shell, and the app shows its offline state.
 * - `_headers`: sw.js and the manifest are revalidated on every load (no long cache).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const ICONS = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
const icon = (f: string) => readFileSync(new URL(`../src/assets/pwa/${f}`, import.meta.url))

export const MANIFEST = {
  name: 'GiveMitz · עושים טוב', short_name: 'GiveMitz', lang: 'he', dir: 'rtl',
  description: 'דיווח על מעשים טובים, משימות והתקדמות בקמפיין.',
  start_url: './', scope: './', display: 'standalone', orientation: 'portrait', background_color: '#ffffff', theme_color: '#141b2b',
  icons: [
    { src: './pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: './pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: './pwa/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

/** The service worker source for a list of shell files (relative to the scope). Exported for tests. */
export function serviceWorkerSource(shell: string[], version: string): string {
  return `/* GiveMitz app-shell service worker (${version}). Caches the app shell only; never API or personal data. */
const V='gm-shell-${version}';const SHELL=${JSON.stringify(['./', ...shell])};
const scope=new URL(self.registration.scope);
const shellAsset=(u)=>u.origin===scope.origin&&!u.search&&u.pathname.startsWith(scope.pathname)&&/\\/(assets|pwa)\\/[^/]+\\.(js|css|woff2|webp|png|jpe?g|svg)$/.test(u.pathname);
self.addEventListener('install',(e)=>{e.waitUntil(caches.open(V).then((c)=>c.addAll(SHELL.map((p)=>new URL(p,scope).href))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',(e)=>{e.waitUntil(caches.keys().then((ks)=>Promise.all(ks.filter((k)=>k.startsWith('gm-shell-')&&k!==V).map((k)=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',(e)=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 if(r.mode==='navigate'&&u.origin===scope.origin){e.respondWith(fetch(r).catch(()=>caches.match(new URL('./',scope).href)));return}
 if(!shellAsset(u))return;
 e.respondWith(caches.match(r).then((hit)=>hit||fetch(r).then((res)=>{if(res.ok&&res.type==='basic'&&!/text\\/html/i.test(res.headers.get('content-type')||'')){const copy=res.clone();caches.open(V).then((c)=>c.put(r,copy))}return res})))});
`
}

type Chunk = { type: 'chunk'; fileName: string; facadeModuleId: string | null; imports: string[]; isEntry: boolean; viteMetadata?: { importedCss: Set<string> } }
type Asset = { type: 'asset'; fileName: string; source: string | Uint8Array }

export const pwa = (): Plugin => ({
  name: 'givemitz-pwa',
  apply: 'build',
  transformIndexHtml(html) {
    return html.replace('</head>', '    <link rel="manifest" href="./manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="./pwa/apple-touch-icon.png" />\n    <meta name="mobile-web-app-capable" content="yes" />\n  </head>')
  },
  // after Vite has dropped the chunks that held only CSS: listed here, they would be asked for and are not in the build
  generateBundle: { order: 'post', handler(_o, bundle) {
    for (const f of ICONS) this.emitFile({ type: 'asset', fileName: `pwa/${f}`, source: icon(f) })
    this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(MANIFEST, null, 1) })
    // Shell = the entry closure plus the participant pages (campaign + group), their data code and their CSS.
    const files = bundle as unknown as Record<string, Chunk | Asset>
    const chunks = Object.values(files).filter((c): c is Chunk => c.type === 'chunk')
    const seen = new Set<string>()
    const walk = (f: string) => { if (seen.has(f)) return; seen.add(f); const c = files[f]; if (c?.type === 'chunk') c.imports.forEach(walk) }
    chunks.filter((c) => c.isEntry || /\/src\/(pages\/campaign\/(CampaignPage|GroupPage)\.tsx|api\/live\/publicWatch\.ts)$/.test((c.facadeModuleId ?? '').replace(/\\/g, '/'))).forEach((c) => walk(c.fileName))
    const own = [...seen].filter((f) => files[f])
    const css = own.flatMap((f) => [...((files[f] as Chunk).viteMetadata?.importedCss ?? [])])
    const shell = [...new Set([...own, ...css])].sort().map((f) => './' + f)
    const version = createHash('sha256').update(shell.join('\n')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(shell, version) })
    const h = files['_headers'] as Asset | undefined
    if (h && typeof h.source === 'string') h.source += '/sw.js\n  Cache-Control: no-cache\n/manifest.webmanifest\n  Cache-Control: no-cache\n'
  } },
  /** Every file that index.html or the worker asks for exists. The host answers a missing file with the page itself, so nobody would notice. */
  writeBundle(o, bundle) {
    const src = (f: string) => String((bundle[f] as unknown as Asset | undefined)?.source ?? '')
    const asked = new Set([...(src('index.html') + src('sw.js')).matchAll(/assets\/[\w.-]+\.(?:js|css|woff2|webp|png|jpe?g)/g)].map((m) => m[0]))
    const missing = [...asked].filter((f) => !existsSync(join(o.dir ?? 'dist', f)))
    if (missing.length) this.error(`files asked for but not in the build: ${missing.join(', ')}`)
  },
})
