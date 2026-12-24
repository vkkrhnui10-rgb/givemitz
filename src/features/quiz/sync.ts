/**
 * How a quiz screen learns that something changed, at the lowest cost:
 *  - live with a channel: ONE Supabase Realtime connection per page, a PRIVATE broadcast topic for this run. The server
 *    pushes the public view only when the state changes (never per second, never per answer). Timers run on the device
 *    from the server's endsAt + clock offset. The page itself then reads only what a push cannot carry (`readAfter`), and
 *    once in a long while to catch a missed message.
 *  - live without a channel (feature off, or connection lost): polling a small view, faster while the game moves, slower
 *    while it rests, with jitter so hundreds of phones do not hit the server in the same second.
 *  - demo: tabs of this browser tell each other (BroadcastChannel); a local tick drives the simulated players.
 * When the game is over everything closes: no reads, no connection. Calls per state: docs/LIVE_QUIZ.md section 4.
 */
import type { Channel } from '../../api/quiz'
import { RateLimitedError } from '../../api/contracts'
import { REACTIONS, type PublicView, type RunState } from './engine'
import { validAvatar } from './avatars'

export type Seen = Pick<PublicView, 'state' | 'version' | 'endsAt'>
export interface SyncHandle {
  stop(): void; kick(): void
  /** live reactions (R76): true once the reactions topic is joined; send is a no-op otherwise */
  canReact(): boolean
  react(e: string, avatar: string): void
}
/** a reaction that arrived on the reactions topic: only a fixed emoji and an avatar code, never free text */
export interface LiveReaction { e: string; avatar: string; at: number }
export interface SyncOptions {
  /** what the page already has: then nothing is read on starting */
  first?: Seen
  /** the projector keeps reading in the lobby and while a question is open (who joined and "answered X/Y" are not pushed one by one) */
  keepPolling?: boolean
  /** after a push: in how many ms this page must read its own part, or null when the push said it all */
  readAfter?: (v: PublicView) => number | null
  /** host and screen: called for each reaction that arrives */
  onReact?: (r: LiveReaction) => void
  /** live channel tokens last 15 minutes (M2): a new one is asked for a minute before the end, and handed to the open connection */
  renew?: () => Promise<Channel | null>
  /** the server's clock (a phone's own clock can be minutes off) */
  now?: () => number
}

/** When to ask for a new token: one minute before it ends, never sooner than 30 seconds from now. */
export function renewDelay(expiresAt: number, now = Date.now()): number {
  return Math.max(30_000, expiresAt - now - 60_000)
}

const over = (s: RunState | undefined) => s === 'COMPLETED' || s === 'CANCELLED'
const spread = (ms: number, part: number) => ms + Math.floor(Math.random() * ms * part)
const BASE: Partial<Record<RunState, number>> = { LOBBY: 5000, QUESTION_OPEN: 3000, ANSWER_REVEAL: 3000, LEADERBOARD: 3000, PAUSED: 6000, PODIUM: 10_000 }
/** Without a push. `restMs`: how long nothing has changed; a game that was left standing is asked about less and less. 0 = never again. */
export function pollDelay(state: RunState | null, hidden: boolean, restMs = 0): number {
  if (state && over(state)) return 0
  const base = state ? BASE[state] ?? 2000 : 5000
  const rest = state === 'LOBBY' ? (restMs > 30 * 60_000 ? 3 : 1) : restMs > 15 * 60_000 ? 5 : restMs > 3 * 60_000 ? 2 : 1
  return Math.min(base * rest * (hidden ? 3 : 1), 60_000)
}
/** With a push: only for the case that a message was missed. An open question is left alone until its time is over. */
export function safetyDelay(state: RunState | null, leftMs = 0): number {
  if (state && over(state)) return 0
  return state === 'PAUSED' || state === 'PODIUM' ? 120_000 : state === 'QUESTION_OPEN' ? Math.max(60_000, leftMs + 15_000) : 60_000
}

/**
 * fetchNow: one authoritative read; it returns the newest view the page has after it. onPush: a view pushed by the server.
 * The caller keeps the newest version; this module only decides WHEN to read.
 */
export function startSync(ch: Channel | null, fetchNow: () => Promise<Seen | null>, onPush: (v: PublicView) => void, opts: SyncOptions = {}): SyncHandle {
  let closed = false, timer: ReturnType<typeof setTimeout> | null = null, pushed = false
  let seen: Seen | null = opts.first ?? null, since = Date.now(), fails = 0, reading = false, again = false
  let drop: (() => void) | null = null, renewTimer: ReturnType<typeof setTimeout> | null = null, expires = Infinity
  let rxSend: ((e: string, avatar: string) => void) | null = null, lastSent = 0
  const demo = !!ch?.topic.startsWith('demo:')
  const now = () => opts.now?.() ?? Date.now()
  const at = (ms: number) => { if (timer) clearTimeout(timer); timer = closed ? null : setTimeout(run, ms) }
  const note = (v: Seen | null) => { if (v && (!seen || v.version >= seen.version)) { if (v.version !== seen?.version) since = Date.now(); seen = v } }
  const plan = () => {
    if (fails) return at(spread(Math.min(1500 * 2 ** (fails - 1), fails > 15 ? 60_000 : 15_000), 0.4))
    if (pushed && !(opts.keepPolling && (seen?.state === 'QUESTION_OPEN' || seen?.state === 'LOBBY'))) return at(spread(safetyDelay(seen?.state ?? null, seen?.endsAt ? seen.endsAt - now() : 0), 0.3))
    at(spread(pollDelay(seen?.state ?? null, document.hidden, Date.now() - since), 0.3))
  }
  const run = async () => {
    if (closed) return
    if (reading) { again = true; return }
    if (timer) { clearTimeout(timer); timer = null }
    reading = true
    try { note(await fetchNow()); fails = 0 } catch { fails++ /* the last view stays */ }
    reading = false
    if (closed) return
    if (over(seen?.state) && (!fails || fails > 6)) return stop()
    if (again) { again = false; if (!fails) return void run() }
    plan()
  }

  const lost = () => { if (pushed) { pushed = false; plan() } }
  const connect = async (c0: Channel) => {
    let gone = false
    try {
      const { RealtimeClient } = await import('@supabase/realtime-js')
      if (closed) return
      const client = new RealtimeClient(c0.url, { params: { apikey: c0.key } })
      void client.setAuth(c0.token)
      const c = client.channel(c0.topic, { config: { private: true, broadcast: { self: false } } })
      c.on('broadcast', { event: 'state' }, (m: { payload?: unknown }) => {
        const v = m.payload as PublicView | undefined
        if (closed || gone || !v || typeof v.version !== 'number' || (seen && v.version < seen.version)) return
        note(v); onPush(v)
        const ms = opts.readAfter?.(v) ?? null
        if (ms !== null) at(ms); else if (over(v.state)) stop(); else if (!reading) plan()
      })
      c.subscribe((status: string) => {
        if (closed || gone) return
        // one read after (re)connecting: something may have moved meanwhile. Spread out, because everybody reconnects together
        if (status === 'SUBSCRIBED') { if (!pushed) { pushed = true; at(Math.random() * 2000) } } else lost()
      })
      // reactions (R76) ride the same connection: players send, host/screen listen (the token's role decides; checked on join)
      let rxc: ReturnType<typeof client.channel> | null = null
      if (c0.rx) {
        rxc = client.channel(c0.rx, { config: { private: true, broadcast: { self: false, ack: false } } })
        if (opts.onReact) rxc.on('broadcast', { event: 'react' }, (m: { payload?: { e?: unknown; a?: unknown } }) => {
          const e = m.payload?.e, a = m.payload?.a
          if (typeof e === 'string' && (REACTIONS as readonly string[]).includes(e)) opts.onReact!({ e, avatar: typeof a === 'string' && validAvatar(a) ? a : '', at: Date.now() })
        })
        const joined = rxc
        rxc.subscribe((status: string) => {
          if (gone) return
          rxSend = status === 'SUBSCRIBED' && !opts.onReact ? (e, avatar) => { void joined.send({ type: 'broadcast', event: 'react', payload: { e, a: avatar } }) } : null
        })
      }
      drop = () => { gone = true; drop = null; rxSend = null; token = null; void c.unsubscribe(); if (rxc) void rxc.unsubscribe(); void client.disconnect() }
      token = (t) => client.setAuth(t)
      planRenew(c0.expiresAt)
    } catch { lost() }
  }
  // M2: a new token goes to the open connection. A connection that fell (the phone slept past the token) is opened again with it.
  let token: ((t: string) => Promise<unknown>) | null = null
  const planRenew = (exp: number) => {
    if (!opts.renew || !Number.isFinite(exp)) return
    expires = exp
    if (renewTimer) clearTimeout(renewTimer)
    renewTimer = setTimeout(renew, Math.max(15_000, renewDelay(exp, now()) - Math.random() * 45_000))
  }
  const renew = async () => {
    if (closed) return
    if (renewTimer) { clearTimeout(renewTimer); renewTimer = null }
    expires = Infinity
    try {
      const n = await opts.renew!()
      if (closed) return
      if (!n?.token) return lost()
      if (pushed && token) { await token(n.token); planRenew(n.expiresAt) } else { drop?.(); await connect(n) }
    } catch { if (!closed) renewTimer = setTimeout(renew, spread(30_000, 0.3)) }
  }

  const vis = () => { if (document.hidden) return; void run(); if (now() > expires) void renew() }
  const stop = () => {
    closed = true
    if (timer) clearTimeout(timer)
    if (renewTimer) clearTimeout(renewTimer)
    drop?.()
    document.removeEventListener('visibilitychange', vis)
  }
  document.addEventListener('visibilitychange', vis)

  if (demo) {
    const rid = ch!.topic.slice(5)
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('givemitz-quiz-demo') : null
    const on = (e: MessageEvent) => { if (e.data?.runId === rid) void run() }
    bc?.addEventListener('message', on)
    // the simulated players answer on a local clock: a cheap local read every second while a question is open
    const iv = setInterval(() => { if (seen) void run() }, 1000)
    drop = () => { drop = null; bc?.removeEventListener('message', on); bc?.close(); clearInterval(iv) }
  } else if (ch && ch.url && ch.token) void connect(ch)
  if (opts.first && !demo && !over(opts.first.state)) plan(); else void run()
  return {
    stop,
    kick() { void run() },
    canReact: () => !!rxSend,
    react(e, avatar) {
      const t = Date.now()
      if (!rxSend || t - lastSent < 1200 || !(REACTIONS as readonly string[]).includes(e)) return   // REACT_GAP_MS, also on the phone
      lastSent = t; rxSend(e, avatar)
    },
  }
}

/**
 * The first read of a screen. A weak moment must not end the evening: it is tried again by itself, a little slower each time,
 * until it works or the answer is final. `now()` tries at once (the button, or the connection came back).
 */
export function untilItWorks<T>(read: () => Promise<T>, onData: (x: T) => void, onFail: (e: unknown, final: boolean) => void, isFinal: (e: unknown) => boolean): { now(): void; stop(): void } {
  let stopped = false, n = 0, busy = false, timer: ReturnType<typeof setTimeout> | null = null
  const go = async () => {
    if (stopped || busy) return
    if (timer) clearTimeout(timer)
    busy = true
    try { const x = await read(); if (!stopped) { stopped = true; off(); onData(x) } } catch (e) {
      if (stopped) return
      const end = isFinal(e)
      if (end) { stopped = true; off() } else timer = setTimeout(go, e instanceof RateLimitedError ? spread(Math.max(e.retryAfterSeconds, 2) * 1000, 0.5) : spread(Math.min(1500 * 2 ** n++, 20_000), 0.4))
      onFail(e, end)
    } finally { busy = false }
  }
  const online = () => void go()
  const off = () => { if (timer) clearTimeout(timer); window.removeEventListener('online', online) }
  window.addEventListener('online', online)
  void go()
  return { now: online, stop() { stopped = true; off() } }
}
