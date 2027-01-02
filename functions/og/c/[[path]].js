/** /og/c/<slug>.png: the picture WhatsApp shows for a campaign's link, with the campaign's name. Any trouble = the site's own picture. */
import { card, inflate, themeOf } from '../../_lib/share-card.js'
import { SLUG_RE } from '../../_lib/campaign-head.js'

export async function onRequestGet({ request, env, params, waitUntil }) {
  const url = new URL(request.url), home = () => Response.redirect(new URL('/og/home.png', url).href, 302)
  const slug = String((params.path ?? [])[0] ?? '').replace(/\.png$/, '')
  if (!SLUG_RE.test(slug) || (params.path ?? []).length !== 1) return home()
  const store = globalThis.caches?.default, had = await store?.match(request).catch(() => null)
  if (had) return had
  try {
    const asset = async (p) => { const r = await env.ASSETS.fetch(new URL(p, url)); if (!r.ok) throw new Error(p); return r }
    const site = await (await asset('/site.json')).json()
    const file = await fetch(`${site.supabase}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${slug}.json`, { cf: { cacheTtl: 60, cacheEverything: true }, signal: AbortSignal.timeout(2500) })
    if (!file.ok) return home()
    const c = (await file.json()).campaign
    const [base, fonts] = await Promise.all([asset(`/og-card/${themeOf(c?.theme_key)}.bin`).then((r) => r.arrayBuffer()), asset('/og-card/letters.json').then((r) => r.json())])
    const png = await card(c?.name, base, fonts, async (size) => inflate(await (await asset(`/og-card/letters-${size}.bin`)).arrayBuffer()))
    if (!png) return home()
    const res = new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } })
    if (store) waitUntil(store.put(request, res.clone()))
    return res
  } catch { return home() }
}
