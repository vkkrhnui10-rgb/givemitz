/** Head tags of one campaign page. Pure. The title, description and robots rules are those of src/lib/seo.ts (a test keeps them equal). */
export const SLUG_RE = /^[a-z0-9-]{1,100}$/
const SUFFIX = ' - קמפיין מעשים טובים | GiveMitz', FALLBACK = 'קמפיין מעשים טובים בקהילה. מצטרפים, עושים טוב וצוברים נקודות ביחד.'
const clean = (s) => String(s ?? '').replace(/[–—‒―]/g, '-').replace(/\s+/g, ' ').trim()
const clip = (s, max) => { const t = clean(s); if (t.length <= max) return t; const cut = t.slice(0, max - 1), sp = cut.lastIndexOf(' '); return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:-]+$/, '')}…` }
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A new name or theme is a new picture address, so nobody keeps the old one. */
const mark = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h.toString(36) }

export function campaignHead(c, slug, origin, listed) {
  const o = String(origin).replace(/\/+$/, ''), name = clean(c?.name) || 'קמפיין מעשים טובים', room = 60 - SUFFIX.length
  const open = ['FREE_ACTIVE', 'LIVE', 'ENDED'].includes(c?.status)
  const cover = typeof c?.cover_url === 'string' && /^https:\/\/[^\s"<>]+$/.test(c.cover_url) ? c.cover_url : null
  return { name, title: `${name.length <= room ? name : clip(name, room)}${SUFFIX}`, description: clip(clean(c?.description) ? c.description : FALLBACK, 155),
    canonical: `${o}/c/${slug}`, robots: listed && open ? 'index, follow, max-image-preview:large' : 'noindex, nofollow', image: cover ?? `${o}/og/c/${slug}.png?v=${mark(`${name}|${c?.theme_key ?? ''}`)}`, origin: o }
}
export function writeHead(shell, h) {
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': `${h.canonical}#page`, url: h.canonical, name: h.title, description: h.description, inLanguage: 'he', isPartOf: { '@type': 'WebSite', name: 'GiveMitz', url: h.origin } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'GiveMitz', item: h.origin }, { '@type': 'ListItem', position: 2, name: h.name, item: h.canonical }] },
    { '@type': 'Organization', name: 'GiveMitz', url: h.origin }] }
  // the preview shows the campaign's own name; the longer title is for the search result
  const tags = [`<title>${esc(h.title)}</title>`, `<meta name="description" content="${esc(h.description)}">`, `<meta name="robots" content="${h.robots}">`, `<link rel="canonical" href="${esc(h.canonical)}">`,
    '<meta property="og:type" content="website"><meta property="og:locale" content="he_IL"><meta property="og:site_name" content="GiveMitz">',
    `<meta property="og:title" content="${esc(h.name)}"><meta property="og:description" content="${esc(h.description)}"><meta property="og:url" content="${esc(h.canonical)}">`,
    `<meta property="og:image" content="${esc(h.image)}"><meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json" data-gm-ld>${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`].join('\n    ')
  return shell.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta\s+(?:name="(?:description|robots|twitter:card)"|property="og:[a-z:_]+")[^>]*>/gi, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/i, '').replace(/<\/head>/i, () => `    ${tags}\n  </head>`)
}
