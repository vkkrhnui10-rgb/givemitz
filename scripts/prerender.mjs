/**
 * After a build: writes the words of each public page into its own HTML file, inside #root. A crawler or a language model
 * that does not run scripts reads the same text a visitor sees; the app replaces it when it starts, and with scripts on it is
 * covered by the opening screen (src/styles/system.css .boot, .pre). The text comes from the real page components, so the two
 * cannot drift apart. No pictures, no styles, no scripts: headings, text, lists, tables and links to the real addresses.
 * Run: node scripts/prerender.mjs <dist folder> <vite mode>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const [dist = 'dist', mode = 'production'] = process.argv.slice(2)
const dom = new JSDOM('<!doctype html><html lang="he" dir="rtl"><head><title>GiveMitz</title></head><body><div id="root"></div></body></html>', { url: 'https://givemitz.co.il/' })
const w = dom.window
w.matchMedia = (q) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })
class Seen { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
Object.assign(w, { IntersectionObserver: Seen, ResizeObserver: Seen })
for (const k of ['window', 'document', 'location', 'history', 'localStorage', 'sessionStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'matchMedia', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener'])
  Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: k === 'window' ? w : typeof w[k] === 'function' && !/^[A-Z]/.test(k) ? w[k].bind(w) : w[k] })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: w.navigator })

const vite = await createServer({ mode, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const load = (p) => vite.ssrLoadModule(p)
let failed = 0
try {
  const { createElement: h } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { pathOf } = await load('/src/lib/paths.ts')
  const { AUDIENCES } = await load('/src/content/audiences.ts')
  const { SITE_PAGES } = await load('/src/content/pages.ts')
  const { ToastProvider } = await load('/src/components/ui/kit.tsx')
  const page = async (file, name, props = {}) => h((await load(file))[name], props)
  const { HomePage } = await load('/src/pages/home/HomePage.tsx')
  const Legal = (doc) => page('/src/pages/launch/LegalPage.tsx', 'LegalPage', { doc })
  const views = {
    '': async () => h(HomePage), pricing: () => page('/src/pages/launch/PricingPage.tsx', 'PricingPage'), features: () => page('/src/pages/launch/FeaturesPage.tsx', 'FeaturesPage'),
    schools: () => page('/src/pages/launch/SchoolsPage.tsx', 'SchoolsPage'), branches: () => page('/src/pages/branches/BranchesPage.tsx', 'BranchesPage'), help: () => page('/src/pages/misc/MiscPages.tsx', 'HelpPage'),
    terms: () => Legal('terms'), privacy: () => Legal('privacy'), accessibility: () => Legal('accessibility'),
    ...Object.fromEntries(AUDIENCES.map((a) => [`for/${a.slug}`, () => page('/src/pages/launch/AudiencePage.tsx', 'AudiencePage', { slug: a.slug })])),
    'for/municipalities': () => page('/src/pages/launch/MunicipalityPage.tsx', 'MunicipalityPage'), 'for/good-deeds-day': () => page('/src/pages/launch/GoodDeedsDayPage.tsx', 'GoodDeedsDayPage'),
  }
  for (const p of SITE_PAGES) if (!views[p.slug]) throw new Error(`no view for ${p.slug}`)

  const KEEP = new Set(['H1', 'H2', 'H3', 'H4', 'P', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A', 'B', 'STRONG', 'EM', 'MAIN', 'NAV', 'HEADER', 'FOOTER', 'SECTION', 'ARTICLE', 'DETAILS', 'SUMMARY', 'BLOCKQUOTE', 'CAPTION', 'BR'])
  const DROP = 'svg,style,script,noscript,iframe,video,audio,canvas,img,picture,input,select,textarea,button,template,[aria-hidden="true"],[hidden],[inert],[role="status"],[role="dialog"],.sr-only:not(h1),.skip'
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let here = ''
  /** the same words with only the tags that carry meaning */
  const write = (n) => {
    if (n.nodeType === 3) return esc(n.data.replace(/\s+/g, ' '))
    if (n.nodeType !== 1) return ''
    const inner = [...n.childNodes].map(write).join('')
    if (n.tagName === 'BR') return '<br>'
    if (!inner.trim()) return inner
    if (!KEEP.has(n.tagName)) return ['SPAN', 'I', 'SMALL', 'LABEL', 'TIME'].includes(n.tagName) ? `${inner} ` : n.tagName === 'DIV' && !/<(p|h\d|ul|ol|li|section|div|table|dl|details)\b/.test(inner) ? `<div>${inner}</div>` : inner
    const t = n.tagName.toLowerCase()
    if (t === 'b' || t === 'strong' || t === 'em') return ` <${t}>${inner}</${t}> `
    if (t !== 'a') return `<${t}>${inner}</${t}>`
    const to = n.getAttribute('href') ?? ''
    const href = to.startsWith('#/') || to === '#' ? pathOf(to) : to.startsWith('#') && here ? `/${to}` : to
    return href ? `<a href="${esc(href).replace(/"/g, '&quot;')}">${inner}</a>` : inner
  }

  for (const [path, view] of Object.entries(views)) {
    const file = join(dist, path, 'index.html')
    here = path
    try {
      if (!existsSync(file)) throw new Error('no file')
      w.history.replaceState(null, '', `/${path ? `${path}/` : ''}`)
      const box = w.document.createElement('div')
      box.innerHTML = renderToStaticMarkup(h(ToastProvider, null, await view()))
      // the phone and the computer wording of one sentence are both in the page: one is enough here
      box.querySelectorAll('.hero__lead--m').forEach((e) => e.remove())
      box.querySelectorAll(DROP).forEach((e) => e.remove())
      const text = [...box.childNodes].map(write).join('').replace(/ {2,}/g, ' ').replace(/ (<\/(?!b>|strong>|em>))/g, '$1').replace(/ ([.,!?:;])/g, '$1')
      const words = text.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length
      if (words < 60 || !/<h1>/.test(text)) throw new Error(`only ${words} words, h1: ${/<h1>/.test(text)}`)
      const html = readFileSync(file, 'utf8')
      const out = html.replace(/<div id="root">[\s\S]*?<\/div>(?=\s*(?:<script|<\/body>))/, () => `<div id="root"><div class="pre">${text}</div></div>`)
      if (out === html) throw new Error('#root not found')
      writeFileSync(file, out)
      console.log(`prerender /${path}: ${words} words`)
    } catch (e) { failed++; console.error(`prerender /${path} FAILED: ${e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : e}`) }
  }
} finally { await vite.close() }
process.exit(failed ? 1 : 0)
