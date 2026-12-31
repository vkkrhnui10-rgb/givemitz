/**
 * Head tags of the audience landing pages (ws-commerce). Pure: used by the build (scripts/marketing-pages.ts, which writes
 * /for/<slug>/index.html) and by tests. Same rules as the campaign SEO (src/lib/seo.ts): title ≤ 60, description ≤ 155,
 * regular hyphen only, absolute canonical. Without an approved public origin (VITE_GM_PUBLIC_ORIGIN) the pages are
 * noindex and carry no canonical or social image, so a staging or preview build is never indexed under a wrong address.
 */
import type { AudiencePage } from '../content/audiences.ts'
import { AUDIENCE_PATH } from '../content/audiences.ts'
import type { SitePage } from '../content/pages.ts'

// Same rules as src/lib/seo.ts (which also touches the DOM, so the build cannot import it); tests keep them equal.
export const TITLE_MAX = 60
export const DESC_MAX = 155
export const clean = (s: string) => s.replace(/[–—‒―]/g, '-').replace(/\s+/g, ' ').trim()
export function clip(s: string, max: number) {
  const t = clean(s)
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:-]+$/, '')}…`
}

export interface MarketingHead { title: string; description: string; robots: string; canonical: string | null; image: string | null; jsonld: Record<string, unknown> }

export function audienceHead(a: AudiencePage, origin: string | null): MarketingHead {
  const o = origin ? origin.replace(/\/+$/, '') : null
  const title = clip(a.title, TITLE_MAX)
  const description = clip(a.description, DESC_MAX)
  const canonical = o ? `${o}${AUDIENCE_PATH(a.slug)}/` : null
  const graph: Record<string, unknown>[] = [
    { '@type': 'WebPage', ...(canonical ? { '@id': `${canonical}#page`, url: canonical } : {}), name: title, description, inLanguage: 'he', audience: { '@type': 'Audience', audienceType: clean(a.ogTitle) } },
    { '@type': 'FAQPage', mainEntity: a.faqs.map(([q, ans]: [string, string]) => ({ '@type': 'Question', name: clean(q), acceptedAnswer: { '@type': 'Answer', text: clean(ans) } })) },
    { '@type': 'Organization', name: 'GiveMitz', ...(o ? { url: o } : {}) },
  ]
  if (o && canonical) graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'GiveMitz', item: `${o}/` }, { '@type': 'ListItem', position: 2, name: clean(a.ogTitle), item: canonical }] })
  return { title, description, robots: o ? 'index, follow, max-image-preview:large' : 'noindex, nofollow', canonical, image: o ? `${o}/og/${a.slug}.png` : null, jsonld: { '@context': 'https://schema.org', '@graph': graph } }
}

/** The pages with a fixed address (/schools/, /pricing/ …): same rules, same tags. */
export function pageHead(p: SitePage, origin: string | null): MarketingHead {
  const o = origin ? origin.replace(/\/+$/, '') : null
  const title = clip(p.title, TITLE_MAX), description = clip(p.description, DESC_MAX)
  const canonical = o ? `${o}/${p.slug}/` : null
  const graph: Record<string, unknown>[] = [
    { '@type': 'WebPage', ...(canonical ? { '@id': `${canonical}#page`, url: canonical } : {}), name: title, description, inLanguage: 'he', ...(o ? { isPartOf: { '@id': `${o}/#site` } } : {}) },
    { '@type': 'Organization', name: 'GiveMitz', ...(o ? { '@id': `${o}/#org`, url: `${o}/` } : {}) },
  ]
  if (o && canonical) graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'GiveMitz', item: `${o}/` }, { '@type': 'ListItem', position: 2, name: p.name, item: canonical }] })
  return { title, description, robots: o ? 'index, follow, max-image-preview:large' : 'noindex, nofollow', canonical, image: o ? `${o}/og/${p.image}.png` : null, jsonld: { '@context': 'https://schema.org', '@graph': graph } }
}
/** Who we are, on the home page only. */
export const homeJsonLd = (o: string, description: string) => ({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'Organization', '@id': `${o}/#org`, name: 'GiveMitz', url: `${o}/`, logo: `${o}/pwa/icon-512.png`, description },
  { '@type': 'WebSite', '@id': `${o}/#site`, name: 'GiveMitz', url: `${o}/`, inLanguage: 'he', publisher: { '@id': `${o}/#org` } },
] })

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export function headHtml(h: MarketingHead): string {
  const ld = JSON.stringify(h.jsonld).replace(/</g, '\\u003c')
  return [
    `<title>${esc(h.title)}</title>`,
    `<meta name="description" content="${esc(h.description)}">`,
    `<meta name="robots" content="${h.robots}">`,
    ...(h.canonical ? [`<link rel="canonical" href="${esc(h.canonical)}">`] : []),
    '<meta property="og:type" content="website"><meta property="og:locale" content="he_IL"><meta property="og:site_name" content="GiveMitz">',
    `<meta property="og:title" content="${esc(h.title)}"><meta property="og:description" content="${esc(h.description)}">`,
    ...(h.canonical ? [`<meta property="og:url" content="${esc(h.canonical)}">`] : []),
    ...(h.image ? [`<meta property="og:image" content="${esc(h.image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(h.title)}">`, '<meta name="twitter:card" content="summary_large_image">'] : ['<meta name="twitter:card" content="summary">']),
    `<script type="application/ld+json">${ld}</script>`,
  ].join('\n    ')
}

/**
 * Home page share preview and canonical (part 12). Only with the approved origin, like the landing pages: an absolute
 * og:image and canonical need the real address. The block sits between markers so a page that reuses index.html as its
 * shell (the landing pages here, campaign-seo on the server) can take it out before adding its own tags.
 */
export const HOME_HEAD_RE = /\s*<!-- gm:home-head -->[\s\S]*?<!-- \/gm:home-head -->/
export function homeHeadHtml(shell: string, origin: string | null): string {
  if (!origin) return ''
  const o = origin.replace(/\/+$/, '')
  const title = clean((/<title>([\s\S]*?)<\/title>/i.exec(shell)?.[1] ?? 'GiveMitz'))
  const description = clean(/<meta\s+name="description"\s+content="([^"]*)"/i.exec(shell)?.[1] ?? '')
  return [
    '<!-- gm:home-head -->',
    `<link rel="canonical" href="${esc(o)}/">`,
    '<meta property="og:type" content="website"><meta property="og:locale" content="he_IL"><meta property="og:site_name" content="GiveMitz">',
    `<meta property="og:url" content="${esc(o)}/"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${esc(o)}/og/home.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(title)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<script type="application/ld+json">${JSON.stringify(homeJsonLd(o, description)).replace(/</g, '\\u003c')}</script>`,
    '<!-- /gm:home-head -->',
  ].join('\n    ')
}
export const withHomeHead = (shell: string, origin: string | null) => {
  const block = homeHeadHtml(shell, origin)
  return block ? shell.replace(/<\/head>/i, `    ${block}\n  </head>`) : shell
}

/** The SPA shell with this page's head, served from /for/<slug>/ (two levels down: relative asset paths go up twice). */
export function audienceShell(shell: string, h: MarketingHead, up = '../../'): string {
  return shell
    .replace(HOME_HEAD_RE, '')
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name="description"[\s\S]*?\/?>/i, '')
    .replace(/(\s(?:href|src)=")\.\//g, `$1${up}`)
    .replace(/<\/head>/i, () => `    ${headHtml(h)}\n  </head>`)
}

/** For language models: what this is and where to read more (llmstxt.org). Written only when the address is known. */
export function llmsTxt(origin: string, about: string, pages: SitePage[], audiences: AudiencePage[]): string {
  const o = origin.replace(/\/+$/, '')
  return `# GiveMitz\n\n> ${clean(about)}\n\n## עמודים\n\n${pages.map((p) => `- [${p.name}](${o}/${p.slug}/): ${clean(p.description)}`).join('\n')}\n\n## למי זה מתאים\n\n${audiences.map((a) => `- [${clean(a.ogTitle)}](${o}${AUDIENCE_PATH(a.slug)}/): ${clean(a.description)}`).join('\n')}\n`
}

export function pagesSitemap(origin: string, slugs: string[], pages: string[] = []): string {
  const o = origin.replace(/\/+$/, '')
  const urls = [`${o}/`, ...pages.map((s) => `${o}/${s}/`), ...slugs.map((s) => `${o}${AUDIENCE_PATH(s)}/`)].map((u) => `  <url><loc>${esc(u)}</loc></url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
