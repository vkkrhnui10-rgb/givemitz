/**
 * Fewer server calls, in one place. Every participant screen asks for its own small piece, so opening one campaign page asked
 * about ten things, also about add-ons the campaign never switched on. This wraps the network function of the live adapter:
 *  - the same read asked twice at once is one call, and its answer is reused for 20 seconds;
 *  - "this add-on is off here" is remembered for 5 minutes in this tab, so it is not asked on every visit;
 *  - any write (a report, a spin, a settings change) forgets everything, so the next read is the truth.
 * Answers stay in memory. Only the fact that an add-on is off (its name and the campaign or run id) goes to sessionStorage.
 */
const READS = new Set(['participant-achievements', 'participant-private-rank', 'participant-progress', 'participant-report-history', 'participant-boxes', 'participant-missions',
  'participant-tehillim-state', 'participant-tickets', 'participant-ticket-wallet', 'participant-wheel-state', 'participant-daily-surprise-state', 'participant-shop-view', 'public-tehillim', 'public-live-teasers'])
export const REUSE_MS = 20_000
export const OFF_MS = 5 * 60_000
const OFF_KEY = 'gm:live:off:v1'

type Kept = { status: number; text: string; at: number; retry?: string | null }
type Off = Record<string, { status: number; text: string; until: number }>
const answer = (k: { status: number; text: string; retry?: string | null }) => new Response(k.text, { status: k.status, headers: { 'content-type': 'application/json', ...(k.retry ? { 'retry-after': k.retry } : {}) } })
function isOff(status: number, text: string): boolean {
  if (text.length > 300) return false
  try { const x = JSON.parse(text); return (status === 409 && x?.code === 'MODULE_LOCKED') || (status === 200 && x?.enabled === false) } catch { return false }
}

export function thriftyFetch(net: typeof fetch, ss: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof sessionStorage === 'undefined' ? null : sessionStorage): typeof fetch {
  const kept = new Map<string, Kept>(), going = new Map<string, Promise<Kept>>()
  let era = 0 // a read that started before a write must not be kept after it
  const readOff = (): Off => { try { return JSON.parse(ss?.getItem(OFF_KEY) ?? '{}') ?? {} } catch { return {} } }
  const forget = () => { era++; kept.clear(); going.clear(); try { ss?.removeItem(OFF_KEY) } catch { /* private window */ } }

  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.includes('/functions/v1/') || (init?.method ?? 'GET').toUpperCase() !== 'POST') return net(input, init)
    let body: { action?: unknown; campaign_id?: unknown; run_id?: unknown } = {}
    try { body = typeof init?.body === 'string' ? JSON.parse(init.body) : {} } catch { /* not JSON: passes through */ }
    const action = String(body.action ?? '')
    if (!READS.has(action)) {
      // reads of other screens change nothing; everything else may
      if (/^(get|list)-|-(get|list|read|state|queue|lookup|screen|teasers|catalog|overview|dashboard|class|quote|status|health)$/.test(action) || action === 'participant-live-answer' || action === 'participant-live-media') return net(input, init)
      try { return await net(input, init) } finally { forget() }
    }
    const key = init!.body as string, offKey = `${action}:${String(body.campaign_id ?? body.run_id ?? '')}`, now = Date.now()
    const off = readOff()[offKey]
    if (off && off.until > now) return answer(off)
    const old = kept.get(key)
    if (old && now - old.at < REUSE_MS) return answer(old)
    const same = going.get(key)
    // the other caller may have given up (its screen closed): then this one asks by itself
    if (same) try { return answer(await same) } catch { init?.signal?.throwIfAborted() }
    const mine = era
    const ask = net(input, init).then(async (r): Promise<Kept> => ({ status: r.status, text: await r.text(), at: Date.now(), retry: r.headers.get('retry-after') }))
    going.set(key, ask)
    try {
      const k = await ask
      if (mine === era) {
        if (k.status === 200) { if (kept.size > 60) kept.clear(); kept.set(key, k) }
        if (isOff(k.status, k.text)) try { ss?.setItem(OFF_KEY, JSON.stringify({ ...readOff(), [offKey]: { status: k.status, text: k.text, until: Date.now() + OFF_MS } })) } catch { /* private window */ }
      }
      return answer(k)
    } finally { if (going.get(key) === ask) going.delete(key) }
  }
}
