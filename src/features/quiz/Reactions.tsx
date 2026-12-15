/** Emoji reactions: players tap one, the big screen shows it floating up with their name, the host sees who is listening. */
import { useEffect, useRef, useState } from 'react'
import { REACTIONS, type PublicView } from './engine'
import { Avatar } from './avatars'
import './reactions.css'

type R = NonNullable<PublicView['reactions']>[number]
const keyOf = (r: R) => `${r.name}|${r.at}`
/** reactions rise along the two sides of the screen, so the question and the answers stay readable */
const sideX = (h: number) => (h % 2 ? 1 + (h % 13) : 86 + (h % 12))
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }

/** Big screen: every new reaction floats up once (about 3 seconds), at a stable spot along the bottom. */
export function ReactionRain({ list }: { list: PublicView['reactions'] }) {
  const seen = useRef(new Set<string>())
  const [fly, setFly] = useState<(R & { k: string; x: number })[]>([])
  useEffect(() => {
    const fresh = (list ?? []).filter((r) => !seen.current.has(keyOf(r)))
    if (!fresh.length) return
    fresh.forEach((r) => seen.current.add(keyOf(r)))
    setFly((f) => [...f, ...fresh.map((r) => ({ ...r, k: keyOf(r), x: sideX(hash(keyOf(r))) }))].slice(-24))
  }, [list])
  useEffect(() => {
    if (!fly.length) return
    const t = setTimeout(() => setFly((f) => f.slice(1)), 3200)
    return () => clearTimeout(t)
  }, [fly])
  return (
    <div className="rx-rain" aria-hidden="true">
      {fly.map((r) => <span key={r.k} className="rx-fly" style={{ insetInlineStart: `${r.x}%` }}><b>{r.e}</b>{(r.avatar || r.name) && <small>{r.avatar && <Avatar a={r.avatar} size={20} />}{r.name}</small>}</span>)}
    </div>
  )
}

/** Player: a row of emoji to send. Quiet while a question is open, so nobody is distracted from answering. */
export function ReactionBar({ onSend }: { onSend: (e: string) => Promise<void> }) {
  const [last, setLast] = useState('')
  const [cool, setCool] = useState(false)
  return (
    <div className="rx-bar" role="group" aria-label="שליחת תגובה למסך הגדול">
      {REACTIONS.map((e) => (
        <button key={e} type="button" disabled={cool} aria-label={`שליחת ${e}`} className={last === e ? 'is-sent' : ''} onClick={() => {
          setLast(e); setCool(true); setTimeout(() => setCool(false), 1300)
          void onSend(e).catch(() => {})
          try { navigator.vibrate?.(15) } catch { /* ignore */ }
        }}>{e}</button>
      ))}
    </div>
  )
}

/** Host: the tip to ask for a smiley, and a live line of who just reacted. */
export function ReactionMeter({ list, players, compact }: { list: PublicView['reactions']; players: number; compact?: boolean }) {
  const rs = list ?? []
  // the demo knows names (one count per person); live reactions carry no name, so they are counted as reactions
  const named = rs.some((r) => r.name)
  const who = named ? [...new Map(rs.map((r) => [r.name, r])).values()] : rs
  return (
    <div className="rx-meter">
      {!compact && <p><b>💬 טיפ:</b> אמרו לקהל "מי ששומע אותי, ישלח 😀 מהטלפון". כך תראו מי באמת איתכם, והמסך הגדול מתמלא בחיוכים.</p>}
      <div className="rx-meter__row" aria-live="polite">
        {who.length ? <><b className="num">{who.length}</b><span>{named ? <>מתוך <span className="num">{players}</span> הגיבו עכשיו</> : 'תגובות בשניות האחרונות'}</span><span className="rx-meter__em">{who.slice(-8).map((r, i) => <span key={i} title={r.name || undefined}>{r.e}</span>)}</span></> : <span className="rx-meter__wait">עוד אין תגובות בשניות האחרונות</span>}
      </div>
    </div>
  )
}
