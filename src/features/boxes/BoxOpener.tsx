/**
 * The box opening (participant). The reveal shows ONLY what the server returned when the box was opened (server truth).
 *
 * Phases: ready (the box drops in and breathes; a tap hint after a moment) → charging (each tap or hold is one knock: squash,
 * wobble, lid rattle, glow and rays grow; a pause of 650 ms knocks by itself; the request starts on the FIRST tap) → if the server's
 * content is a bigger good deed, the glow upgrades mid-charge → windup → burst (flash, light column, rings, shake, particles scaled by
 * the tier) → reveal (one reward at a time, best last, points count up; tap or "הבא" for the next) → summary.
 * Tapping during an animation shortens it to the end of the current phase; "דלג" goes straight to the summary.
 * Reduced motion: no shaking, no particles, no flashing; the summary appears at once with a short fade.
 * Keyboard: the main button does what a tap does; Escape closes. Every reward is announced in an aria-live region.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { BoxesApi, MyBox, OpenResult, RevealItem } from '../../api/boxes'
import { BoxCanvas, reducedMotion, type BoxCanvasHandle } from './BoxCanvas'
import { BOX_MOTION, TIERS, isRare, itemWeight, tierOf, type Look, type Tier } from './stage'
import { armAudio, isMuted, setMuted, sfx } from './sound'
import { Btn, IconBtn } from '../../components/ui/kit'
import { Vibrate, VibrateOff, Volume2, VolumeX, X } from 'lucide-react'
import { buzz, hapticsAvailable, isHapticsOn, setHaptics } from './haptics'
import { boxErrorText } from './text'
import { orderForReveal, revealLine } from './reveal'
import { rendererFor } from './renderer'
import { HERO_MOTION } from './hero'
import { GIFT_MOTION, RARE_MS } from './gift'
import { roomVars, sigOf } from './variants'

/** React 19 passes `ref` to function components as a prop; the kit's buttons spread it onto their <button>. */
const withRef = (r: React.Ref<HTMLButtonElement>) => ({ ref: r }) as Record<string, unknown>

type Phase = 'ready' | 'charging' | 'opening' | 'reveal' | 'summary' | 'error'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function BoxOpener({ api, campaignId, profileId, box, look, onClose, onOpened, onMission, chooser }: {
  api: BoxesApi; campaignId: string; profileId: string; box: MyBox; look: Look; onClose: () => void; onOpened: (r: OpenResult) => void; onMission?: (id: string) => void
  /** the sample opening only (ws-boxtypes): a row that switches the box type, shown while the box waits */
  chooser?: ReactNode
}) {
  const calm = useMemo(reducedMotion, [])
  // ws-herobox: the owner's chest. One tap is enough: the charge builds by itself (no pressure to keep tapping)
  // ws-giftbox: the owner's gift box, on his approved flow (taps at 0, 0.23, 0.46 s, the light circle at 0.60 s, the reward screen at 1.10 s)
  const kind = rendererFor(box.design), hero = kind !== 'classic', gift = kind === 'gift'
  /** a rare reward's landing sound, waiting for its card */
  const rareSnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const MOTION = kind === 'gift' ? { ...BOX_MOTION, ...GIFT_MOTION } : hero ? { ...BOX_MOTION, ...HERO_MOTION } : BOX_MOTION
  const already = box.state === 'opened' && !!box.content
  const [phase, setPhase] = useState<Phase>(already ? 'summary' : 'ready')
  const [items, setItems] = useState<RevealItem[]>(already ? orderForReveal(box.content!) : [])
  const [idx, setIdx] = useState(0)
  const [tier, setTier] = useState<Tier | null>(already ? tierOf(box.content!) : null)
  const [fx, setFx] = useState<'' | 'windup' | 'burst' | 'great'>('')
  const [hurried, setHurried] = useState(false)
  const [hintNext, setHintNext] = useState(false)
  const [err, setErr] = useState('')
  const [muted, setMute] = useState(isMuted)
  const [haptic, setHaptic] = useState(isHapticsOn)
  const [announce, setAnnounce] = useState('')
  const skip = useRef(false)
  // a ref, not state: two taps in the same frame must still start only ONE opening
  const busy = useRef(false)
  const alive = useRef(true)
  const level = useRef(0)
  const lastTap = useRef(0)
  const hurry = useRef<(() => void) | null>(null)
  const advance = useRef<(() => void) | null>(null)
  const hurriedRef = useRef(false)
  const revealAt = useRef(0) // taps meant for the box (the knocking) must not skip a reward that just appeared
  const hold = useRef<ReturnType<typeof setInterval> | null>(null)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const canvas = useRef<BoxCanvasHandle>(null)
  const slot = useRef<HTMLDivElement>(null)
  const openBtn = useRef<HTMLButtonElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const nextBtn = useRef<HTMLButtonElement>(null)
  const doneBtn = useRef<HTMLButtonElement>(null)
  const skipBtn = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const stage = () => canvas.current?.stage() ?? null
  const hinted = useRef(false)
  // ws-boxtypes: the sample's type switcher changes box.design in place (no remount, so focus stays on the arrow); BoxCanvas
  // makes a new stage for the new type, which gets the waiting hint again if it was already showing
  useEffect(() => { const s = stage(); if (s && hinted.current && phaseRef.current === 'ready') s.hint = true }, [box.design])

  useEffect(() => {
    alive.current = true // an effect may run again on the same component (React's StrictMode does it in development)
    const prev = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    setTimeout(() => (openBtn.current ?? doneBtn.current ?? closeBtn.current)?.focus(), 40)
    const hint = setTimeout(() => { hinted.current = true; const s = stage(); if (s && phaseRef.current === 'ready') s.hint = true }, BOX_MOTION.hintAfter)
    // a rare, very quiet rattle while the box waits (plays only once a gesture has started the sound; never in reduced motion)
    const rattle = calm ? 0 : setInterval(() => { if (phaseRef.current === 'ready' && Math.random() < 0.5) sfx.idle() }, 6000)
    return () => {
      alive.current = false; clearTimeout(hint); clearTimeout(rareSnd.current); if (rattle) clearInterval(rattle); if (hold.current) clearInterval(hold.current); sfx.riserStop()
      document.body.style.overflow = prevOverflow; prev?.focus?.()
    }
  }, [])
  useEffect(() => {
    // capture phase: the opener is the top dialog (it may open from inside the personal-area modal), so Escape and Tab are ours
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      if (e.key === 'Tab' && dialog.current) {
        const f = dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', k, true)
    return () => document.removeEventListener('keydown', k, true)
  }, [onClose])

  /** A wait that a tap ("hurry") or skip ends early. */
  const wait = (ms: number) => new Promise<void>((res) => {
    if (skip.current) return res()
    let done = false
    const fin = () => { if (done) return; done = true; clearTimeout(id); if (hurry.current === fin) hurry.current = null; res() }
    const id = setTimeout(fin, ms)
    hurry.current = fin
  })
  /** Waits for the participant to ask for the next reward (tap, button, Enter) or for skip. */
  const waitNext = () => new Promise<void>((res) => { if (skip.current) return res(); advance.current = () => { advance.current = null; res() } })

  const knock = useCallback(() => {
    const s = stage()
    if (level.current >= 3) { if (s) { s.wobv += 0.05; s.sqv -= 0.05 } buzz(8); return }
    level.current++; lastTap.current = performance.now()
    s?.tap(level.current); canvas.current?.kick()
    sfx.knock(level.current - 1); sfx.riser(level.current); buzz(10 + level.current * 5)
  }, [])

  const finish = useCallback((list: RevealItem[], tr: Tier) => {
    if (!alive.current) return
    setPhase('summary'); setFx('')
    const st = stage(); if (st && !st.sum.length) st.summary(list, calm || skip.current)
    sfx.fanfare(tr) // reduced motion: sound.ts plays it quieter
    setAnnounce(`נפתחה ${box.title}. גודל ההפתעה: ${TIERS[tr].name}. בפנים: ${revealLine(list, { rare: gift })}`)
    setTimeout(() => (doneBtn.current ?? closeBtn.current)?.focus(), 60)
  }, [box.title, calm, gift])

  const open = async () => {
    if (busy.current || phaseRef.current === 'summary') return
    busy.current = true
    setErr(''); setPhase('charging'); skip.current = false; level.current = 0
    sfx.prime(sigOf(box.design, look)) // the type's signature sound loads only for the box that needs it
    const s = stage()
    if (s) s.hint = false
    const res: { r: OpenResult | null; e: unknown; done: boolean } = { r: null, e: null, done: false }
    const req = api.open(campaignId, profileId, box.grantId)
    req.then((r) => { res.r = r; res.done = true }, (e) => { res.e = e; res.done = true })
    if (!calm) {
      knock()
      let upgradedAt = 0
      // three knocks (a tap each, or a pause knocks by itself), then wait at full charge for the server
      while (!skip.current && alive.current) {
        await sleep(40)
        if (res.done && !res.r) break
        if (res.r && !upgradedAt) {
          const tr = tierOf(res.r.content); upgradedAt = performance.now()
          if (tr >= 4) { stage()?.upgrade(tr); sfx.upgrade(); buzz([15, 30, 15]) }
        }
        if (level.current < 3) { if (performance.now() - lastTap.current >= MOTION.autoStep) knock(); continue }
        if (performance.now() - lastTap.current < MOTION.minStep) continue
        if (upgradedAt && performance.now() - upgradedAt < 320) continue
        if (res.r) break
        const st = stage(); if (st) st.rumble = true
      }
    }
    let r: OpenResult
    try { r = await req } catch (e) {
      sfx.riserStop()
      const st = stage(); if (st) { st.reset(); st.frame(performance.now(), 0) }
      if (!alive.current) return
      setErr(boxErrorText(e)); setPhase('error'); busy.current = false
      setTimeout(() => openBtn.current?.focus(), 30)
      return
    }
    onOpened(r)
    if (!alive.current) return
    const list = orderForReveal(r.content), tr = tierOf(r.content)
    setItems(list); setTier(tr)
    const st = stage()
    if (calm || skip.current) { sfx.riserStop(); st?.settle(); st?.summary(list, true); st?.frame(performance.now(), 0); setIdx(list.length - 1); finish(list, tr); return }
    // windup → burst
    st?.windup(); setFx('windup'); sfx.release()
    await wait(MOTION.windup)
    if (!alive.current) return
    // skipped while the light grew: straight to everything in the box (no second burst, no confetti, no chime)
    if (skip.current) { sfx.riserStop(); st?.settle(); if (st && !st.sum.length) st.summary(list, true); st?.frame(performance.now(), 0); setIdx(list.length - 1); finish(list, tr); return }
    st?.burst(tr); canvas.current?.kick(); sfx.burst(tr, sigOf(box.design, look)); buzz(tr >= 4 ? [30, 40, 60] : [25, 30, 25])
    setFx(tr >= 5 ? 'great' : 'burst'); setPhase('opening')
    await wait(MOTION.burst + (tr >= 5 ? MOTION.finalPause : 0))
    if (!alive.current) return
    setFx(''); setPhase('reveal')
    for (let i = 0; i < list.length && !skip.current && alive.current; i++) {
      if (i > 0) await wait(BOX_MOTION.revealGap)
      if (i === list.length - 1 && list.length > 1 && tr >= 4) await wait(MOTION.finalPause)
      if (skip.current || !alive.current) break
      const wt = itemWeight(list[i]), big = wt >= 2.2
      hurriedRef.current = false; setHurried(false); setHintNext(false); setIdx(i); revealAt.current = performance.now()
      stage()?.reveal(list[i])
      // a rare reward on the gift's reward screen: the light gathers first (a shimmer), the reward's sound when its card lands
      // (never late: a skip, the next card or closing cancels it)
      clearTimeout(rareSnd.current)
      if (gift && isRare(list[i])) { sfx.upgrade(); rareSnd.current = setTimeout(() => alive.current && !skip.current && sfx.rare(), RARE_MS) } else sfx.reveal(i, wt, list.length)
      buzz(big ? 18 : 8)
      setAnnounce(`קיבלת: ${revealLine([list[i]], { rare: gift })}`)
      if (list.length === 1) await wait(BOX_MOTION.countUp + 350)
      const hint = setTimeout(() => alive.current && setHintNext(true), 1000)
      setTimeout(() => nextBtn.current?.focus(), 40)
      await waitNext(); clearTimeout(hint)
    }
    finish(list, tr)
  }

  /** What a tap (or the main button) does in each phase. */
  const act = () => {
    const p = phaseRef.current
    if (p === 'ready' || p === 'error') void open()
    else if (p === 'charging') knock()
    else if (p === 'opening') hurry.current?.()
    else if (p === 'reveal') {
      const cur = items[idx]
      if (cur?.kind === 'points' && !hurriedRef.current) { hurriedRef.current = true; setHurried(true); stage()?.completeCard(); return }
      if (hurry.current) { hurry.current(); return }
      advance.current?.()
    }
  }
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    armAudio()
    if (phaseRef.current === 'reveal' && performance.now() - revealAt.current < 1400) return // stray knocks must not skip a reward that just appeared
    act()
    if (!calm && (phaseRef.current === 'charging' || phaseRef.current === 'ready')) { if (hold.current) clearInterval(hold.current); hold.current = setInterval(() => phaseRef.current === 'charging' && knock(), 280) }
  }
  const onUp = () => { if (hold.current) { clearInterval(hold.current); hold.current = null } }
  const doSkip = () => {
    clearTimeout(rareSnd.current); sfx.riserStop(); skip.current = true; hurry.current?.(); advance.current?.()
    const s = stage(); if (s && items.length) { s.settle(); s.summary(items, true); s.frame(performance.now(), 0) }
  }
  // the control that had focus can leave the page between phases (the open button once the light grows, the last "הבא"):
  // focus moves to the next control in the dialog (or the dialog itself), never to the page behind it
  useEffect(() => {
    const t = setTimeout(() => {
      const d = dialog.current, a = document.activeElement
      if (!d || (a && a !== document.body && d.contains(a))) return
      ;(nextBtn.current ?? skipBtn.current ?? doneBtn.current ?? d).focus()
    }, 80)
    return () => clearTimeout(t)
  }, [phase, idx])
  const toggleMute = () => { const v = !muted; setMuted(v); setMute(v) }
  const press = () => { armAudio(); act() }
  const toggleHaptic = () => { const v = !haptic; setHaptics(v); setHaptic(v); if (v) buzz(12) }
  const left = items.length - idx - 1
  const showSkip = phase === 'charging' || phase === 'opening' || (phase === 'reveal' && items.length > 1)

  return (
    <div className={`bx-op bx-op--${hero ? 'hero' : box.design} ${calm ? 'is-calm' : ''}`} data-phase={phase} data-fx={fx || undefined} data-tier={tier ?? undefined} style={{ ['--bx-tint' as string]: `rgb(${look.primary.join(',')})`, ...roomVars(box.design, look) } as CSSProperties}>
      <div ref={dialog} className="bx-op__box" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="bx-op-t" aria-describedby="bx-op-d">
        <div className="bx-op__bar">
          <IconBtn {...withRef(closeBtn)} onClick={onClose} label="סגירה"><X aria-hidden="true" /></IconBtn>
          <span className="bx-op__spacer" />
          {/* sound is off by default: while off the toggle says so in words, so it is easy to find */}
          {muted
            ? <Btn variant="ghost" size="sm" className="bx-op__sound" onClick={toggleMute} aria-pressed aria-label="הפעלת צלילים"><VolumeX aria-hidden="true" /><span aria-hidden="true">צלילים</span></Btn>
            : <IconBtn onClick={toggleMute} aria-pressed={false} label="השתקת צלילים"><Volume2 aria-hidden="true" /></IconBtn>}
          {!calm && hapticsAvailable() && <IconBtn onClick={toggleHaptic} aria-pressed={!haptic} label={haptic ? 'כיבוי רטט' : 'הפעלת רטט'}>{haptic ? <Vibrate aria-hidden="true" /> : <VibrateOff aria-hidden="true" />}</IconBtn>}
          {showSkip && <Btn {...withRef(skipBtn)} variant="ghost" size="sm" className="bx-op__skip" onClick={doSkip}>דלג</Btn>}
        </div>
        <h2 id="bx-op-t" className="bx-op__title">{box.title}</h2>
        <p id="bx-op-d" className="bx-op__teaser">{phase === 'summary' ? 'הנה מה שחיכה לך' : phase === 'charging' ? (hero ? 'משהו מתעורר בפנים…' : 'עוד נקישה… ועוד אחת…') : box.teaser || 'קופסת הפתעה מחכה לך'}</p>
        {chooser && phase === 'ready' && <div className="bx-op__choose">{chooser}</div>}
        <div ref={slot} className="bx-op__stage" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp}>
          <BoxCanvas ref={canvas} design={box.design} look={look} className="bx-op__cv" opened={already} enter={!already} label={`קופסה: ${box.title}`} full slot={slot} items={already ? items : undefined} />
        </div>
        {hero && phase === 'ready' && <p className="bx-op__caption">לחצו לפתיחת ההפתעה</p>}
        {tier && (phase === 'reveal' || phase === 'summary') && (
          <p className={`bx-tier bx-tier--${tier}`}><span aria-hidden="true">{TIERS[tier].icon}</span> <span className="sr-only">גודל ההפתעה: </span>{TIERS[tier].name}</p>
        )}
        {(phase === 'ready' || phase === 'error' || phase === 'charging') && (
          <div className="bx-op__act">
            {err && <p className="bx-op__err" role="alert">{err}</p>}
            <Btn {...withRef(openBtn)} size="lg" className="bx-op__go" onClick={press} aria-busy={phase === 'charging' || undefined}>
              {phase === 'charging' ? 'נפתחת…' : phase === 'error' ? 'לנסות שוב' : 'לפתוח את הקופסה'}
            </Btn>
            {phase === 'ready' && !hero && <small className="bx-op__hint">אפשר להקיש על הקופסה, או להחזיק עליה</small>}
            {phase === 'charging' && !calm && !hero && <small className="bx-op__hint">כל הקשה מקרבת את הפתיחה</small>}
          </div>
        )}
        {phase === 'reveal' && items[idx] && (
          <div className="bx-op__one">
            <ul className="bx-op__cards bx-op__cards--one" aria-label="מה יצא מהקופסה">
              <RevealCard key={idx} r={items[idx]} i={0} hurried={hurried} onMission={onMission} spotlight rare={gift && isRare(items[idx])} hold={!calm} />
            </ul>
            <div className="bx-op__nav">
              {items.length > 1 && <span className="bx-op__left">{left > 0 ? <>נשארו <b className="num">{left}</b></> : 'זה האחרון'}</span>}
              <Btn {...withRef(nextBtn)} className="bx-op__next" onClick={items.length === 1 ? onClose : press}>{items.length === 1 ? 'יופי, תודה!' : left > 0 ? 'הבא' : 'לכל מה שבקופסה'}</Btn>
            </div>
            {hintNext && <small className="bx-op__hint" aria-hidden="true">הקישו להמשך</small>}
          </div>
        )}
        {phase === 'summary' && items.length > 0 && (
          <ul className="bx-op__cards" aria-label="מה היה בקופסה">
            {items.map((r, i) => <RevealCard key={i} r={r} i={i} hurried onMission={onMission} rare={gift && isRare(r)} />)}
          </ul>
        )}
        {phase === 'summary' && <Btn {...withRef(doneBtn)} size="lg" className="bx-op__done" onClick={onClose}>יופי, תודה!</Btn>}
        <div className="sr-only" aria-live="polite" role="status">{announce}</div>
      </div>
    </div>
  )
}

function CountUp({ to, instant }: { to: number; instant?: boolean }) {
  const quick = instant || reducedMotion()
  const [v, setV] = useState(quick ? to : 0)
  useEffect(() => {
    if (quick) { setV(to); return }
    let raf = 0; const t0 = performance.now(); let shown = 0
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / BOX_MOTION.countUp)), n = Math.round(to * (1 - Math.pow(1 - k, 3)))
      if (n !== shown) { shown = n; setV(n); sfx.tick(k) }
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, quick])
  return <span dir="ltr" className={`num ${v === to ? 'is-pop' : ''}`}>+{v.toLocaleString('he-IL')}</span>
}

/** `rare` (the gift's reward screen, a prize or a code): a gold frame and a "פרס נדיר" tag, as on the canvas card; `hold`: the
 *  spotlight card waits RARE_MS for the canvas card to land (not with reduced motion). */
function RevealCard({ r, i, onMission, hurried, spotlight, rare, hold }: { r: RevealItem; i: number; onMission?: (id: string) => void; hurried?: boolean; spotlight?: boolean; rare?: boolean; hold?: boolean }) {
  const [copied, setCopied] = useState(false)
  const style = { ['--i' as string]: i, ...(rare && spotlight && hold ? { ['--bx-hold' as string]: `${RARE_MS}ms` } : {}) }
  const cls = (k: string) => `bx-rc bx-rc--${k}${spotlight ? ' is-spot' : ''}${rare ? ' is-rare' : ''}`
  const tag = rare ? <small className="bx-rc__rare">פרס נדיר</small> : null
  switch (r.kind) {
    case 'points': return <li className={cls('points')} style={style}><span className="bx-rc__ico" aria-hidden="true">✦</span><b className="bx-rc__big"><CountUp to={r.amount} instant={hurried} /></b><span>נקודות נוספו לך</span></li>
    case 'prize': return <li className={cls('prize')} style={style}>{tag}<span className="bx-rc__ico" aria-hidden="true">🎁</span><b>{r.name}</b><span>פרס אמיתי! המארגנים ימסרו לך אותו.</span></li>
    case 'code': return (
      <li className={cls('code')} style={style}>{tag}<span className="bx-rc__ico" aria-hidden="true">🎟️</span><b>{r.label}</b>
        <span className="bx-rc__code" dir="ltr">{r.code}</span>
        <Btn variant="soft" size="sm" className="bx-rc__btn" onClick={async () => { try { await navigator.clipboard.writeText(r.code); setCopied(true) } catch { setCopied(false) } }}>{copied ? 'הועתק' : 'העתקת הקוד'}</Btn>
      </li>)
    case 'ticket': return <li className={cls('code')} style={style}>{tag}<span className="bx-rc__ico" aria-hidden="true">🎫</span><b>כרטיס הגרלה: {r.label}</b><span className="bx-rc__code" dir="ltr">#{r.number}</span><span>הכרטיס נשמר לך. המארגנים יגרילו וישלחו הודעה לזוכים.</span></li>
    case 'badge': return <li className={cls('badge')} style={style}><span className="bx-rc__medal" aria-hidden="true">{r.icon}</span><b>{r.name}</b><span>תג חדש באוסף שלך</span></li>
    case 'greeting': return <li className={cls('greet')} style={style}><span className="bx-rc__ico" aria-hidden="true">💌</span><b className="bx-rc__quote">{r.text}</b></li>
    case 'text': return <li className={cls('text')} style={style}><span className="bx-rc__ico" aria-hidden="true">✨</span><span className="bx-rc__quote">{r.text}</span></li>
    case 'content': return <li className={cls('content')} style={style}><span className="bx-rc__ico" aria-hidden="true">📜</span><b>{r.title}</b><span className="bx-rc__body">{r.body}</span></li>
    case 'unlock_mission': return (
      <li className={cls('mission')} style={style}><span className="bx-rc__ico" aria-hidden="true">🗝️</span><b>נפתחה לך משימת בונוס</b>{r.title && <span>{r.title}</span>}
        {onMission && <Btn variant="soft" size="sm" className="bx-rc__btn" onClick={() => onMission(r.missionId)}>למשימה</Btn>}
      </li>)
  }
}
