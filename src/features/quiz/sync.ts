/**
 * How a quiz screen learns that something changed, at the lowest cost:
 *  - live with a channel: ONE Supabase Realtime connection per page, a PRIVATE broadcast topic for this run. The server
 *    pushes the public view only when the state changes (never per second, never per answer). Timers run on the device
 *    from the server's endsAt + clock offset.
 *  - live without a channel (feature off, or connection lost): polling a small view, slower in the lobby, faster while a
 *    question runs, with jitter so hundreds of phones do not hit the server in the same second.
 *  - demo: tabs of this browser tell each other (BroadcastChannel); a local tick drives the simulated players.
 * A pushed view is only used if its version is newer than what the screen has. Hidden tabs slow down.
 */
import type { Channel } from '../../api/quiz'
import { REACTIONS, type PublicView, type RunState } from './engine'
import { validAvatar } from './avatars'

export interface SyncHandle {
  stop(): void; kick(): void
  /** live reactions (R76): true once the reactions topic is joined; send is a no-op otherwise */
  canReact(): boolean
  react(e: string, avatar: string): void
}
/** a reaction that arrived on the reactions topic: only a fixed emoji and an avatar code, never free text */
export interface LiveReaction { e: string; avatar: string; at: number }
export interface SyncOptions {
  /** the projector keeps reading while a question is open (the "answered X/Y" count is not pushed per answer) */
  keepPolling?: boolean
  /** host and screen: called for each reaction that arrives */
  onReact?: (r: LiveReaction) => void
  /** live channel tokens last 15 minutes (M2): a new one is asked for a minute before the end, and handed to the open connection */
  renew?: () => Promise<Channel | null>
}

/** When to ask for a new token: one minute before it ends, never sooner than 30 seconds from now. */
export function renewDelay(expiresAt: number, now = Date.now()): number {
  return Math.max(30_000, expiresAt - now - 60_000)
}

const jitter = (ms: number) => ms + Math.floor(Math.random() * Math.min(ms * 0.4, 1500))
export function pollDelay(state: RunState | null, hidden: boolean): number {
  const base = !state || state === 'LOBBY' ? 5000 : state === 'QUESTION_OPEN' ? 2500 : state === 'COMPLETED' || state === 'CANCELLED' ? 0 : 2000
  return base && hidden ? base * 3 : base
}

/**
 * fetchNow: one authoritative read (view + whatever else the screen needs). onPush: a view pushed by the server.
 * The caller keeps the newest version; this module only decides WHEN to read.
 */
export function startSync(ch: Channel | null, fetchNow: () => Promise<RunState | null>, onPush: (v: PublicView) => void, opts: SyncOptions = {}): SyncHandle {
  let stopped = false, timer: ReturnType<typeof setTimeout> | null = null, state: RunState | null = null, pushed = false
  let cleanup: (() => void) | null = null
  let rxSend: ((e: string, avatar: string) => void) | null = null, lastSent = 0
  const schedule = (ms: number) => { if (timer) clearTimeout(timer); if (!stopped && ms > 0) timer = setTimeout(run, jitter(ms)) }
  const run = async () => {
    if (stopped) return
    try { state = await fetchNow() } catch { /* keep the last view; try again */ }
    // with a working push channel, a slow safety read is enough (catches a missed message); otherwise poll
    const d = pollDelay(state, typeof document !== 'undefined' && document.hidden)
    schedule(pushed && !(opts.keepPolling && state === 'QUESTION_OPEN') ? Math.max(d * 6, 15000) : d)
  }

  if (ch?.topic.startsWith('demo:')) {
    const rid = ch.topic.slice(5)
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('givemitz-quiz-demo') : null
    const on = (e: MessageEvent) => { if (e.data?.runId === rid) void run() }
    bc?.addEventListener('message', on)
    // the simulated players answer on a local clock: a cheap local read every second while a question is open
    const iv = setInterval(() => { if (state && state !== 'COMPLETED' && state !== 'CANCELLED') void run() }, 1000)
    cleanup = () => { bc?.removeEventListener('message', on); bc?.close(); clearInterval(iv) }
  } else if (ch && ch.url && ch.token) {
    void (async () => {
      try {
        const { RealtimeClient } = await import('@supabase/realtime-js')
        if (stopped) return
        const client = new RealtimeClient(ch.url, { params: { apikey: ch.key } })
        client.setAuth(ch.token)
        const c = client.channel(ch.topic, { config: { private: true, broadcast: { self: false } } })
        c.on('broadcast', { event: 'state' }, (m: { payload?: unknown }) => {
          const v = m.payload as PublicView | undefined
          if (v && typeof v.version === 'number') { state = v.state; onPush(v) }
        })
        c.subscribe((status: string) => {
          if (status === 'SUBSCRIBED') { const was = pushed; pushed = true; if (!was) void run() /* resync once after (re)connect */ }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { pushed = false; schedule(pollDelay(state, false)) }
        })
        // reactions (R76) ride the same connection: players send, host/screen listen (the token's role decides; checked on join)
        let rxc: ReturnType<typeof client.channel> | null = null
        if (ch.rx) {
          rxc = client.channel(ch.rx, { config: { private: true, broadcast: { self: false, ack: false } } })
          if (opts.onReact) rxc.on('broadcast', { event: 'react' }, (m: { payload?: { e?: unknown; a?: unknown } }) => {
            const e = m.payload?.e, a = m.payload?.a
            if (typeof e === 'string' && (REACTIONS as readonly string[]).includes(e)) opts.onReact!({ e, avatar: typeof a === 'string' && validAvatar(a) ? a : '', at: Date.now() })
          })
          const joined = rxc
          rxc.subscribe((status: string) => {
            rxSend = status === 'SUBSCRIBED' && !opts.onReact ? (e, avatar) => { void joined.send({ type: 'broadcast', event: 'react', payload: { e, a: avatar } }) } : null
          })
        }
        // M2: renew the short-lived token on the same connection; if renewing fails, fall back to polling (never stay silent)
        let renewTimer: ReturnType<typeof setTimeout> | null = null
        const planRenew = (exp: number) => {
          if (!opts.renew || !Number.isFinite(exp)) return
          renewTimer = setTimeout(async () => {
            if (stopped) return
            try {
              const n = await opts.renew!()
              if (stopped) return
              if (n?.token) { await client.setAuth(n.token); planRenew(n.expiresAt) } else { pushed = false; schedule(pollDelay(state, false)) }
            } catch { if (!stopped) renewTimer = setTimeout(() => planRenew(Date.now() + 90_000), 0) }
          }, renewDelay(exp))
        }
        planRenew(ch.expiresAt)
        cleanup = () => { if (renewTimer) clearTimeout(renewTimer); void c.unsubscribe(); if (rxc) void rxc.unsubscribe(); client.disconnect() }
      } catch { pushed = false }
    })()
  }
  const vis = () => { if (!document.hidden) void run() }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', vis)
  void run()
  return {
    stop() { stopped = true; if (timer) clearTimeout(timer); cleanup?.(); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', vis) },
    kick() { void run() },
    canReact: () => !!rxSend,
    react(e, avatar) {
      const now = Date.now()
      if (!rxSend || now - lastSent < 1200 || !(REACTIONS as readonly string[]).includes(e)) return   // REACT_GAP_MS, also on the phone
      lastSent = now; rxSend(e, avatar)
    },
  }
}

/** Server clock offset: serverNow - local time at receipt (one sample per read; the newest wins). */
export function clockOffset(serverNow: number, receivedAt = Date.now()): number { return serverNow - receivedAt }
