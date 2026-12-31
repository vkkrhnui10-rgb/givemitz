/**
 * Cloudflare Pages Function for a campaign's address (/c/<slug>, /c/<slug>/g/<group>): the same app, with the campaign's own
 * name, description and picture in the head, so WhatsApp and Google see them without running scripts.
 * It reads only the public file the campaign page itself reads (Storage, cached), never the database. Any trouble = the plain app.
 * "Appears in Google" (off unless the organiser turned it on) comes from the public list of the campaign-seo function.
 */
import { campaignHead, writeHead, SLUG_RE } from '../_lib/campaign-head.js'

const json = async (url, ttl) => {
  const r = await fetch(url, { cf: { cacheTtl: ttl, cacheEverything: true }, signal: AbortSignal.timeout(2500) })
  if (r.status === 400 || r.status === 404) return null
  if (!r.ok) throw new Error('upstream')
  return r
}

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url)
  const page = await env.ASSETS.fetch(new URL('/campaign-page/', url))
  const plain = (status = 200) => { const h = new Headers(page.headers); h.set('cache-control', 'no-cache'); return new Response(page.body, { status, headers: h }) }
  const slug = String((params.path ?? [])[0] ?? '')
  if (!SLUG_RE.test(slug) || slug === 'demo') return plain()
  try {
    const site = await (await env.ASSETS.fetch(new URL('/site.json', url))).json()
    if (!site.supabase) return plain()
    const file = await json(`${site.supabase}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${slug}.json`, 300)
    if (!file) return plain(404) // not published: the app says so to a person, and a search engine does not keep the address
    const c = (await file.json()).campaign
    let listed = false
    if (site.origin) try { const l = await json(`${site.supabase}/functions/v1/campaign-seo/sitemap.xml`, 3600); listed = !!l && (await l.text()).includes(`/c/${slug}</loc>`) } catch { /* not listed */ }
    const html = writeHead(await page.text(), campaignHead(c, slug, site.origin ?? url.origin, listed))
    const h = new Headers(page.headers)
    h.delete('content-length'); h.delete('etag'); h.set('cache-control', 'public, max-age=60')
    return new Response(html, { headers: h })
  } catch { return plain() }
}
