/**
 * "הופעה בגוגל": one pure function decides everything a search engine sees for a campaign page.
 * The same rules are mirrored in the server function (supabase/functions/_shared/seo-core.mjs) and a test keeps them equal.
 * Rules (from the SEO checker): title ≤ 60, description ≤ 155, regular hyphen only (no em or en dash), absolute canonical,
 * noindex unless the owner opted in AND the campaign is public, no participant names, no Event schema, no invented fields.
 */
export const SEO_PLACEHOLDER_ORIGIN = 'https://givemitz.example'
export const TITLE_MAX = 60
export const DESC_MAX = 155
export const SUFFIX = ' - קמפיין מעשים טובים | GiveMitz'
const FALLBACK_DESC = 'קמפיין מעשים טובים בקהילה. מצטרפים, עושים טוב וצוברים נקודות ביחד.'

export interface SeoInput { seoTitle?: string; seoDescription?: string; name: string; description?: string; slug: string; state: string; searchable?: boolean; origin?: string; orgName?: string }
export interface Seo {
  title: string; description: string; canonical: string
  /** true only when the owner opted in and the campaign is live or has results */
  indexable: boolean
  robots: string
  jsonld: Record<string, unknown>
}

export const clean = (s: string) => s.replace(/[–—‒―]/g, '-').replace(/\s+/g, ' ').trim()
export function clip(s: string, max: number) {
  const t = clean(s)
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:-]+$/, '')}…`
}

export const seoOrigin = () => {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GM_PUBLIC_ORIGIN
  return (env || SEO_PLACEHOLDER_ORIGIN).replace(/\/+$/, '')
}

/** The organiser turned on "appears in Google": the server already said so in this page's head (functions/c), and the public data does not carry it. */
const LISTED = typeof document !== 'undefined' && /\/c\/([a-z0-9-]+)\/?$/.test(location.pathname) && /^index/.test(document.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '') ? location.pathname.replace(/\/$/, '').split('/').pop() : null
export const listedByServer = (slug: string) => LISTED === slug

export function buildSeo(i: SeoInput): Seo {
  const origin = (i.origin ?? seoOrigin()).replace(/\/+$/, '')
  const name = clean(i.seoTitle?.trim() ? i.seoTitle : i.name) || 'קמפיין מעשים טובים'
  const room = TITLE_MAX - SUFFIX.length
  const title = name.length <= room ? `${name}${SUFFIX}` : `${clip(name, room)}${SUFFIX}`
  const description = clip(i.seoDescription?.trim() ? i.seoDescription : i.description?.trim() ? i.description : FALLBACK_DESC, DESC_MAX)
  const canonical = `${origin}/c/${i.slug}`
  const indexable = !!i.searchable && (i.state === 'active' || i.state === 'results')
  const robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow'
  const jsonld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': `${canonical}#page`, url: canonical, name: title, description, inLanguage: 'he', isPartOf: { '@type': 'WebSite', name: 'GiveMitz', url: origin } },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'GiveMitz', item: origin }, { '@type': 'ListItem', position: 2, name, item: canonical }] },
      { '@type': 'Organization', name: 'GiveMitz', url: origin },
    ],
  }
  return { title, description, canonical, indexable, robots, jsonld }
}

/** What the owner sees: a faithful sketch of the Google result (host, path, title, description). */
export function googlePreview(s: Seo) {
  const u = new URL(s.canonical)
  return { site: u.host, crumb: `${u.host} › c › ${u.pathname.split('/').pop()}`, title: s.title, description: s.description }
}

const upsert = (sel: string, make: () => HTMLElement) => { let el = document.head.querySelector<HTMLElement>(sel); if (!el) { el = make(); document.head.appendChild(el) } return el }
const meta = (attr: 'name' | 'property', key: string, content: string) => {
  const el = upsert(`meta[${attr}="${key}"]`, () => { const m = document.createElement('meta'); m.setAttribute(attr, key); return m })
  el.setAttribute('content', content)
}

/** Writes the tags into <head> (for visitors and for crawlers that run scripts). Returns an undo for route changes. */
export function applySeo(s: Seo) {
  const prev = document.title
  document.title = s.title
  meta('name', 'description', s.description)
  meta('name', 'robots', s.robots)
  meta('property', 'og:type', 'website'); meta('property', 'og:locale', 'he_IL'); meta('property', 'og:site_name', 'GiveMitz')
  meta('property', 'og:title', s.title); meta('property', 'og:description', s.description); meta('property', 'og:url', s.canonical)
  meta('name', 'twitter:card', 'summary')
  const can = upsert('link[rel="canonical"]', () => { const l = document.createElement('link'); l.rel = 'canonical'; return l }) as HTMLLinkElement
  can.href = s.canonical
  const ld = upsert('script[data-gm-ld]', () => { const x = document.createElement('script'); x.type = 'application/ld+json'; x.setAttribute('data-gm-ld', ''); return x })
  ld.textContent = JSON.stringify(s.jsonld)
  return () => {
    document.title = prev
    meta('name', 'robots', 'noindex, nofollow')
    document.head.querySelector('script[data-gm-ld]')?.remove()
    document.head.querySelector('link[rel="canonical"]')?.remove()
  }
}
