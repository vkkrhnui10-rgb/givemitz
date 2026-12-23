/**
 * One answer on its way. It belongs to one question: once the game is at another question it stops, and it never touches what the
 * player sees or did there. An answer that was on its way when the host paused waits, and goes out by itself when the question goes on.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { RateLimitedError } from '../../api/contracts'
import type { PublicView } from './engine'
import { isRetryable, quizErr } from './text'

export type Pending = { q: number; choice: string[]; status: 'sending' | 'waiting' | 'held' | 'ok' | 'late' | 'error'; msg?: string }
type V = Pick<PublicView, 'state' | 'question' | 'pausedFrom' | 'endsAt' | 'serverNow'>
const codeOf = (e: unknown) => String((e as { code?: string }).code ?? '')
const TRIES = 6

/** deliver: one try. latest: the newest view this page has. reread: asks the server where the game is. */
export function useAnswer(view: V | null, deliver: (q: number, choice: string[], request: string) => Promise<unknown>, latest: () => V | null, reread: () => Promise<unknown>, out: () => void) {
  const [pending, setPending] = useState<Pending | null>(null)
  const cur = useRef<Pending | null>(null), turn = useRef(0)
  const deps = useRef({ deliver, latest, reread, out }); deps.current = { deliver, latest, reread, out }

  const go = useCallback(async (q: number, choice: string[]) => {
    const me = ++turn.current, request = crypto.randomUUID()
    const mine = () => turn.current === me && deps.current.latest()?.question?.index === q
    const say = (status: Pending['status'], msg?: string) => { cur.current = { q, choice, status, msg }; setPending(cur.current) }
    say('sending')
    for (let i = 0; i < TRIES; i++) {
      let wait = 500 * 2 ** i + Math.random() * 400
      try { await deps.current.deliver(q, choice, request); if (mine()) say('ok'); return } catch (e) {
        if (!mine()) return
        if (/^(NOT_PLAYER|REMOVED)$/.test(codeOf(e))) { say('error', quizErr(e)); deps.current.out(); return }
        if (codeOf(e) === 'CLOSED') {
          // closed for good, or only paused for a moment? The server knows
          await deps.current.reread().catch(() => {})
          if (!mine()) return
          const v = deps.current.latest()!
          if (v.state === 'PAUSED' && v.pausedFrom === 'QUESTION_OPEN') { say('held'); return }
          if (v.state !== 'QUESTION_OPEN' || !v.endsAt || v.endsAt - v.serverNow < 300) { say('late', quizErr(e)); return }
          wait = 150
        } else if (e instanceof RateLimitedError) wait = Math.min(Math.max(e.retryAfterSeconds, 1), 5) * 1000
        else if (!isRetryable(e)) { say('error', quizErr(e)); return }
        say('waiting')
        await new Promise((r) => setTimeout(r, wait))
        if (!mine()) return
      }
    }
    say('error', 'לא הצלחנו לשלוח. בדקו את החיבור ונסו שוב.')
  }, [])
  useEffect(() => () => { turn.current++ }, [])

  const index = view?.question?.index
  // the pause is over: the held answer goes out
  useEffect(() => { const p = cur.current; if (view?.state === 'QUESTION_OPEN' && p?.status === 'held' && p.q === index) void go(p.q, p.choice) }, [view?.state, index, go, pending])

  const send = useCallback((choice: string[], q: number) => {
    const p = cur.current
    if (p?.q === q && p.status !== 'error') return false
    void go(q, choice)
    return true
  }, [go])
  return { pending: pending && pending.q === index ? pending : null, send }
}
