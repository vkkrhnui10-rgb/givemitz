/** The campaigns whose organisers chose to appear in Google. An empty list when there are none or the source does not answer. */
const EMPTY = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n'
export async function onRequestGet({ request, env }) {
  let body = EMPTY
  try {
    const site = await (await env.ASSETS.fetch(new URL('/site.json', request.url))).json()
    if (site.supabase && site.origin) {
      const r = await fetch(`${site.supabase}/functions/v1/campaign-seo/sitemap.xml`, { cf: { cacheTtl: 3600, cacheEverything: true }, signal: AbortSignal.timeout(4000) })
      const t = r.ok ? await r.text() : ''
      if (t.includes('<urlset')) body = t
    }
  } catch { /* the empty list */ }
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } })
}
