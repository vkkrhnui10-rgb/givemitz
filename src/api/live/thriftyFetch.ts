/**
 * Fewer server calls, in one place. Every participant screen asks for its own small piece, so opening one campaign page asked
 * about ten things, also about add-ons the campaign never switched on. This wraps the network function of the live adapter:
 *  - the same read asked twice at once is one call, and its answer is reused for 20 seconds;
 *  - "this add-on is off here" is remembered for 5 minutes in this tab, so it is not asked on every visit;
 *  - different reads asked in the same moment travel as one call (server action `read-bundle`); a server that does not know it
 *    yet answers once with a refusal and gets them one by one;
 *  - any write (a report, a spin, a settings change) forgets everything, so the next read is the truth.
 * Answers stay in memory. Only the fact that an add-on is off (its name and the campaign or run id) goes to sessionStorage.
 */
import { safeTab } from '../../lib/safeStorage'

const READS = new Set(['participant-achievements', 'participant-private-rank', 'participant-progress', 'participant-report-history', 'participant-boxes', 'participant-missions',
  'participant-tehillim-state', 'participant-tickets', 'participant-wheel-state', 'participant-shop-view', 'public-tehillim', 'public-live-teasers'])
export const REUSE_MS = 20_000
export const OFF_MS = 5 * 60_000
const OFF_KEY = 'gm:live:off:v1'

export const TOGETHER_MS = 12
const BUNDLE_MAX = 12
const ALONE_KEY = 'gm:live:no-bundle:v1'

type Kept = { status: number; text: string; at: number; retry?: string | null }
type Off = Record<string, { status: number; text: string; until: number }>
const answer = (k: { status: number; text: string; retry?: string | null }) => new Response(k.text, { status: k.status, headers: { 'content-type': 'application/json', ...(k.retry ? { 'retry-after': k.retry } : {}) } })
function isOff(status: number, text: string): boolean {
  if (text.length > 300) return false
  try { const x = JSON.parse(text); return (status === 409 && x?.code === 'MODULE_LOCKED') || (status === 200 && x?.enabled === false) } catch { return false }
}

/** Reads asked within a few milliseconds of each other leave as one request. */
function together(net: typeof fetch, ss: Pick<Storage, 'getItem' | 'setItem'> | null) {
  type Item = { init: RequestInit; ok: (r: Response) => void; no: (e: unknown) => void }
  const lines = new Map<string, Item[]>()
  let alone = false
  try { alone = Number(ss?.getItem(ALONE_KEY) ?? 0) > Date.now() } catch { /* private window */ }
  const one = (url: string, x: Item) => net(url, x.init).then(x.ok, x.no)
  const send = async (url: string) => {
    const list = lines.get(url) ?? [] // a full line has already left: the timer then finds nothing, or the next one
    lines.delete(url)
    for (const x of list) x.init.signal?.addEventListener('abort', () => x.no(x.init.signal!.reason), { once: true })
    if (list.length < 2 || alone) return void list.forEach((x) => one(url, x))
    try {
      // each read keeps its own time limit; the shared request ends when nobody waits for it any more
      const stop = new AbortController(), left = new Set(list)
      for (const x of list) x.init.signal?.addEventListener('abort', () => { left.delete(x); if (!left.size) stop.abort() }, { once: true })
      const r = await net(url, { ...list[0].init, signal: stop.signal, body: `{"action":"read-bundle","calls":[${list.map((x) => x.init.body as string).join(',')}]}` })
      if (r.status === 400 || r.status === 413) { // an older server
        if (r.status === 400) { alone = true; try { ss?.setItem(ALONE_KEY, String(Date.now() + OFF_MS)) } catch { /* private window */ } }
        return void list.forEach((x) => one(url, x))
      }
      const text = await r.text()
      if (r.status !== 200) return void list.forEach((x) => x.ok(answer({ status: r.status, text, retry: r.headers.get('retry-after') })))
      const parts = (JSON.parse(text) as { results: { status: number; retry: string | null; body: string }[] }).results
      list.forEach((x, i) => x.ok(answer({ status: parts[i].status, text: parts[i].body, retry: parts[i].retry })))
    } catch (e) { list.forEach((x) => x.no(e)) }
  }
  return (url: string, init: RequestInit) => new Promise<Response>((ok, no) => {
    const line = lines.get(url)
    if (line) { line.push({ init, ok, no }); if (line.length >= BUNDLE_MAX) void send(url); return }
    lines.set(url, [{ init, ok, no }])
    setTimeout(() => void send(url), TOGETHER_MS)
  })
}

export function thriftyFetch(net: typeof fetch, ss: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof window === 'undefined' ? null : safeTab()): typeof fetch {
  const kept = new Map<string, Kept>(), going = new Map<string, Promise<Kept>>()
  const share = together(net, ss)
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
    const ask = share(url, init!).then(async (r): Promise<Kept> => ({ status: r.status, text: await r.text(), at: Date.now(), retry: r.headers.get('retry-after') }))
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
