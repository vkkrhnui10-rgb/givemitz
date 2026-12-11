/**
 * The box opening (participant). The reveal shows ONLY what the server returned when the box was opened (server truth):
 * the box charges (three knocks) while the request is on its way, bursts when the answer is in, then the rewards come in
 * one by one. Skip shows everything at once. Reduced motion: a short fade, no shaking, no particles, no flashing.
 * Keyboard: the open button has focus; Enter/Space opens, Escape closes. The rewards are announced in an aria-live region.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BoxesApi, MyBox, OpenResult, RevealItem } from '../../api/boxes'
import { BoxCanvas, reducedMotion, type BoxCanvasHandle } from './BoxCanvas'
import type { Look } from './stage'
import { isMuted, setMuted, sfx } from './sound'
import { boxErrorText } from './text'

type Phase = 'ready' | 'charging' | 'revealed' | 'error'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function revealLine(items: RevealItem[]): string {
  return items.map((r) => {
    switch (r.kind) {
      case 'points': return `${r.amount} נקודות`
      case 'prize': return `פרס: ${r.name}`
      case 'code': return `${r.label}: קוד ${r.code}`
      case 'badge': return `תג חדש: ${r.name}`
      case 'unlock_mission': return `נפתחה משימת בונוס${r.title ? `: ${r.title}` : ''}`
      case 'content': return r.title
      case 'greeting': case 'text': return r.text
    }
  }).join('. ')
}

export function BoxOpener({ api, campaignId, profileId, box, look, onClose, onOpened, onMission }: {
  api: BoxesApi; campaignId: string; profileId: string; box: MyBox; look: Look; onClose: () => void; onOpened: (r: OpenResult) => void; onMission?: (id: string) => void
}) {
  const calm = useMemo(reducedMotion, [])
  const already = box.state === 'opened' && !!box.content
  const [phase, setPhase] = useState<Phase>(already ? 'revealed' : 'ready')
  const [items, setItems] = useState<RevealItem[]>(already ? box.content! : [])
  const [shown, setShown] = useState(already ? box.content!.length : 0)
  const [err, setErr] = useState('')
  const [muted, setMute] = useState(isMuted)
  const [announce, setAnnounce] = useState('')
  const skip = useRef(false)
  // a ref, not state: two taps in the same frame must still start only ONE opening
  const busy = useRef(false)
  const canvas = useRef<BoxCanvasHandle>(null)
  const openBtn = useRef<HTMLButtonElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    setTimeout(() => (openBtn.current ?? closeBtn.current)?.focus(), 40)
    return () => { document.body.style.overflow = ''; prev?.focus?.() }
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      if (e.key === 'Tab' && dialog.current) {
        const f = dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])

  const reveal = useCallback(async (list: RevealItem[]) => {
    const s = canvas.current?.stage()
    if (calm || skip.current) { s?.settle(); s?.frame(performance.now(), 0); setItems(list); setShown(list.length) }
    else {
      s?.burst(); sfx.burst()
      ;(s as unknown as { kick?: () => void })?.kick?.()
      await sleep(520)
      setItems(list)
      for (let i = 1; i <= list.length; i++) {
        if (skip.current) { setShown(list.length); break }
        setShown(i); sfx.reveal(i - 1, list[i - 1].kind === 'points' || list[i - 1].kind === 'prize')
        await sleep(380)
      }
      sfx.fanfare()
    }
    setPhase('revealed')
    setAnnounce(`נפתחה ${box.title}. בפנים: ${revealLine(list)}`)
    setTimeout(() => closeBtn.current?.focus(), 60)
  }, [box.title, calm])

  const open = async () => {
    if (busy.current || phase === 'revealed') return
    busy.current = true
    setErr(''); setPhase('charging'); skip.current = false
    const s = canvas.current?.stage()
    const req = api.open(campaignId, profileId, box.grantId)
    if (!calm && s) {
      s.st.mode = 'charge'
      ;(s as unknown as { kick?: () => void }).kick?.()
      for (let i = 0; i < 3 && !skip.current; i++) { s.st.charge = (i + 1) / 3; sfx.knock(i); await sleep(330) }
    }
    try {
      const r = await req
      onOpened(r)
      await reveal(r.content)
    } catch (e) {
      if (s) { s.st.mode = 'idle'; s.st.charge = 0 }
      setErr(boxErrorText(e)); setPhase('error'); busy.current = false
      setTimeout(() => openBtn.current?.focus(), 30)
    }
  }
  const doSkip = () => { skip.current = true; if (phase === 'revealed') return; const s = canvas.current?.stage(); if (s && items.length) { s.settle(); setShown(items.length) } }
  const toggleMute = () => { const v = !muted; setMuted(v); setMute(v) }
  const visible = items.slice(0, shown)

  return (
    <div className={`bx-op bx-op--${box.design} ${calm ? 'is-calm' : ''}`} data-phase={phase}>
      <div ref={dialog} className="bx-op__box" role="dialog" aria-modal="true" aria-labelledby="bx-op-t" aria-describedby="bx-op-d">
        <div className="bx-op__bar">
          <button ref={closeBtn} type="button" className="bx-op__icon" onClick={onClose} aria-label="סגירה">✕</button>
          <span className="bx-op__spacer" />
          <button type="button" className="bx-op__icon" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? 'הפעלת צלילים' : 'השתקת צלילים'}>{muted ? '🔇' : '🔊'}</button>
          {(phase === 'charging' || (phase === 'revealed' && shown < items.length)) && <button type="button" className="bx-op__skip" onClick={doSkip}>דלג</button>}
        </div>
        <h2 id="bx-op-t" className="bx-op__title">{box.title}</h2>
        <p id="bx-op-d" className="bx-op__teaser">{phase === 'revealed' ? 'הנה מה שחיכה לך' : box.teaser || 'קופסת הפתעה מחכה לך'}</p>
        <div className="bx-op__stage" onClick={() => (phase === 'ready' || phase === 'error') && open()}>
          <BoxCanvas ref={canvas} design={box.design} look={look} className="bx-op__cv" opened={already} label={`קופסה: ${box.title}`} />
        </div>
        {(phase === 'ready' || phase === 'error' || phase === 'charging') && (
          <div className="bx-op__act">
            {err && <p className="bx-op__err" role="alert">{err}</p>}
            <button ref={openBtn} type="button" className="bx-op__go" onClick={open} disabled={phase === 'charging'} aria-busy={phase === 'charging' || undefined}>
              {phase === 'charging' ? 'נפתחת…' : phase === 'error' ? 'לנסות שוב' : 'לפתוח את הקופסה'}
            </button>
            {phase === 'ready' && <small className="bx-op__hint">אפשר גם להקיש על הקופסה</small>}
          </div>
        )}
        {visible.length > 0 && (
          <ul className="bx-op__cards" aria-label="מה היה בקופסה">
            {visible.map((r, i) => <RevealCard key={i} r={r} i={i} onMission={onMission} />)}
          </ul>
        )}
        {phase === 'revealed' && <button type="button" className="bx-op__done" onClick={onClose}>יופי, תודה!</button>}
        <div className="sr-only" aria-live="polite" role="status">{announce}</div>
      </div>
    </div>
  )
}

function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(reducedMotion() ? to : 0)
  useEffect(() => {
    if (reducedMotion()) { setV(to); return }
    let raf = 0; const t0 = performance.now()
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 700); setV(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step) }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <span className="num">+{v.toLocaleString('he-IL')}</span>
}

function RevealCard({ r, i, onMission }: { r: RevealItem; i: number; onMission?: (id: string) => void }) {
  const [copied, setCopied] = useState(false)
  const style = { ['--i' as string]: i }
  switch (r.kind) {
    case 'points': return <li className="bx-rc bx-rc--points" style={style}><span className="bx-rc__ico" aria-hidden="true">✦</span><b className="bx-rc__big"><CountUp to={r.amount} /></b><span>נקודות נוספו לך</span></li>
    case 'prize': return <li className="bx-rc bx-rc--prize" style={style}><span className="bx-rc__ico" aria-hidden="true">🎁</span><b>{r.name}</b><span>פרס אמיתי! המארגנים ימסרו לך אותו.</span></li>
    case 'code': return (
      <li className="bx-rc bx-rc--code" style={style}><span className="bx-rc__ico" aria-hidden="true">🎟️</span><b>{r.label}</b>
        <span className="bx-rc__code" dir="ltr">{r.code}</span>
        <button type="button" className="bx-rc__btn" onClick={async () => { try { await navigator.clipboard.writeText(r.code); setCopied(true) } catch { setCopied(false) } }}>{copied ? 'הועתק' : 'העתקת הקוד'}</button>
      </li>)
    case 'badge': return <li className="bx-rc bx-rc--badge" style={style}><span className="bx-rc__medal" aria-hidden="true">{r.icon}</span><b>{r.name}</b><span>תג חדש באוסף שלך</span></li>
    case 'greeting': return <li className="bx-rc bx-rc--greet" style={style}><span className="bx-rc__ico" aria-hidden="true">💌</span><b className="bx-rc__quote">{r.text}</b></li>
    case 'text': return <li className="bx-rc bx-rc--text" style={style}><span className="bx-rc__ico" aria-hidden="true">✨</span><span className="bx-rc__quote">{r.text}</span></li>
    case 'content': return <li className="bx-rc bx-rc--content" style={style}><span className="bx-rc__ico" aria-hidden="true">📜</span><b>{r.title}</b><span className="bx-rc__body">{r.body}</span></li>
    case 'unlock_mission': return (
      <li className="bx-rc bx-rc--mission" style={style}><span className="bx-rc__ico" aria-hidden="true">🗝️</span><b>נפתחה לך משימת בונוס</b>{r.title && <span>{r.title}</span>}
        {onMission && <button type="button" className="bx-rc__btn" onClick={() => onMission(r.missionId)}>למשימה</button>}
      </li>)
  }
}
