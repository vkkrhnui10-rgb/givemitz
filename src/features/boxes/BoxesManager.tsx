/**
 * Owner/staff screen for surprise boxes: boxes (create/edit with a live animated preview), give a box, given/opened boxes,
 * prizes to hand over, and the action history. Staff with review permission see the boxes and can give/hand over inside
 * their group; only the owner edits. Random rewards, raffle tickets and group-only points are shown locked, never as controls.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Campaign } from '../../domain/app'
import { normalizeLevels } from '../../domain/app'
import { BOX_DESIGNS, DESIGN_LABEL, REWARD_LABEL, TRIGGER_LABEL, TRIGGER_RANGE, boxInputError, triggerText,
  type BoxDef, type BoxEvent, type BoxGrantRow, type BoxInput, type BoxReward, type BoxesApi, type OwnerBoxes, type RevealItem, type RewardKind, type TriggerKind } from '../../api/boxes'
import { api as root } from '../../api'
import { Badge, Banner, Btn, Field, Seg, Skel, Toggle, num, useToast } from '../../components/ui/kit'
import { BoxCanvas, reducedMotion, type BoxCanvasHandle } from './BoxCanvas'
import { BOX_RENDERER } from './renderer'
import { boxTypeLabel } from './labels'
import { GIFT_DESIGNS, giftLook, giftVariant, heroVariant, roomVars, sigOf } from './variants'
import { PAL } from './palette'
import { css } from './geo'
import { preloadHero } from './heroAssets'
import { campaignLook, itemWeight, tierOf } from './stage'
import { orderForReveal } from './reveal'
import { armAudio, sfx } from './sound'
import { boxErrorText } from './text'
import './boxes.css'

type View = 'boxes' | 'grant' | 'given' | 'prizes' | 'history'
const KINDS: RewardKind[] = ['points', 'badge', 'greeting', 'text', 'content', 'prize', 'code', 'ticket', 'unlock_mission']
const blank = (): BoxInput => ({ design: BOX_RENDERER === 'gift' ? 'gold' : 'gift', title: '', teaser: '', rewards: [{ kind: 'points', amount: 50 }], trigger: { kind: 'manual' }, prizeStock: null, maxGrants: null, active: true })
const sum = (w?: number[]) => (w ?? []).reduce((a, b) => a + b, 0)
/** whole percents that add up to 100 */
const even = (n: number) => { if (n < 1) return []; const b = Math.floor(100 / n); return Array.from({ length: n }, (_, i) => b + (i < 100 - b * n ? 1 : 0)) }
const newReward = (k: RewardKind): BoxReward => {
  switch (k) {
    case 'points': return { kind: 'points', amount: 50 }
    case 'prize': return { kind: 'prize', name: '' }
    case 'code': return { kind: 'code', label: 'שובר' }
    case 'text': return { kind: 'text', text: '' }
    case 'greeting': return { kind: 'greeting', text: 'כל הכבוד {שם}!' }
    case 'badge': return { kind: 'badge', name: '', icon: '🏅' }
    case 'content': return { kind: 'content', title: '', body: '' }
    case 'unlock_mission': return { kind: 'unlock_mission', missionId: '' }
    case 'ticket': return { kind: 'ticket', label: 'הגרלה' }
  }
}
const EVENT_LABEL: Record<string, string> = { 'box.saved': 'קופסה נשמרה', 'box.granted': 'קופסה ניתנה', 'box.opened': 'קופסה נפתחה', 'box.codes_added': 'קודים נוספו', 'box.prize_redeemed': 'פרס נמסר', 'box.prize_cancelled': 'פרס בוטל', 'box.mission_hidden': 'משימת בונוס הוסתרה/נחשפה', 'box.evaluate_failed': 'בדיקת זכאות נכשלה (הדיווח אושר כרגיל)' }

export function BoxesManager({ c, api, onClose }: { c: Campaign; api: BoxesApi; onClose: () => void }) {
  const toast = useToast()
  const [view, setView] = useState<View>('boxes')
  const [data, setData] = useState<OwnerBoxes | null>(null)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState<{ input: BoxInput; existing?: BoxDef } | null>(null)
  const look = useMemo(() => campaignLook({ name: c.name, logoUrl: c.logoUrl }), [c.name, c.logoUrl])
  const levels = normalizeLevels(c.levels)
  const load = useCallback(async () => { try { setData(await api.list(c.id)); setErr('') } catch (e) { setErr(boxErrorText(e)) } }, [api, c.id])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (BOX_RENDERER === 'hero') void preloadHero(640) }, []) // ws-herobox: the chest layers are ready before the first preview
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    setTimeout(() => dialog.current?.querySelector<HTMLElement>('button')?.focus(), 40)
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', k)
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; prev?.focus?.() }
  }, [onClose])

  const views: { id: View; label: string }[] = [{ id: 'boxes', label: 'הקופסאות' }, { id: 'grant', label: 'הענקה' }, { id: 'given', label: 'מי קיבל' }, { id: 'prizes', label: 'פרסים למסירה' }, ...(data?.canManage ? [{ id: 'history' as View, label: 'היסטוריה' }] : [])]
  return (
    <div className="bx-mg" role="dialog" aria-modal="true" aria-labelledby="bx-mg-t" ref={dialog}>
      <div className="bx-mg__box">
        <header className="bx-mg__head">
          <div><h2 id="bx-mg-t">קופסאות הפתעה {data?.demo && <span className="bx-demo">הדגמה</span>}</h2><p>קופסה שהמשתתפים מרוויחים או מקבלים מכם, ונפתחת בחגיגה. אפשר להגדיר תוכן קבוע, או הגרלה של פרס אחד לפי אחוזים שתקבעו. כרטיסי הגרלה נרשמים וממספרים אוטומטית. לא מוכרים קופסאות.</p></div>
          <button type="button" className="bx-op__icon bx-mg__x" onClick={onClose} aria-label="סגירה">✕</button>
        </header>
        <Seg label="אזורי הקופסאות" items={views} value={view} onChange={(v) => { setView(v); setEdit(null) }} />
        {err && <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={load}>לנסות שוב</Btn>}>{err}</Banner>}
        {!data && !err && <div className="ui-stack"><Skel h={90} /><Skel h={90} /></div>}
        {data && view === 'boxes' && (edit
          ? <BoxEditor c={c} api={api} look={look} levels={levels} start={edit} onDone={(b) => { setEdit(null); void load(); if (b) toast('הקופסה נשמרה') }} />
          : <BoxList data={data} c={c} look={look} levels={levels} onNew={() => setEdit({ input: blank() })} onEdit={(b) => setEdit({ input: { design: b.design, title: b.title, teaser: b.teaser, rewards: b.rewards, trigger: b.trigger, prizeStock: b.prizeStock, maxGrants: b.maxGrants, active: b.active }, existing: b })} />)}
        {data && view === 'grant' && <GrantView c={c} api={api} data={data} onGranted={load} />}
        {data && view === 'given' && <GivenView c={c} api={api} filter="all" />}
        {data && view === 'prizes' && <GivenView c={c} api={api} filter="pending" />}
        {data && view === 'history' && <HistoryView c={c} api={api} />}
      </div>
    </div>
  )
}

function BoxList({ data, c, look, levels, onNew, onEdit }: { data: OwnerBoxes; c: Campaign; look: ReturnType<typeof campaignLook>; levels: ReturnType<typeof normalizeLevels>; onNew: () => void; onEdit: (b: BoxDef) => void }) {
  return (
    <div className="ui-stack">
      {!data.canManage && <Banner tone="info">אתם בצוות: אפשר לראות את הקופסאות ולהעניק אותן למשתתפים בקבוצה שלכם. עריכה רק אצל מנהל הקמפיין.</Banner>}
      {data.canManage && <Btn variant="primary" onClick={onNew} disabled={!data.editable}>+ קופסה חדשה</Btn>}
      {!data.boxes.length && <p className="bx-empty">עוד אין קופסאות. צרו את הראשונה, למשל קופסה לכל דרגה.</p>}
      <ul className="bx-mg__list">
        {data.boxes.map((b) => (
          <li key={b.id} className={`bx-mg__item ${b.active ? '' : 'is-off'}`}>
            <BoxCanvas design={b.design} look={look} compact still className="bx-mg__thumb" style={roomVars(b.design, look) as CSSProperties} />
            <div className="bx-mg__info">
              <b>{b.title}</b> {!b.active && <Badge>כבויה</Badge>}
              <small>{boxTypeLabel(b.design)} · {triggerText(b.trigger, (i) => levels[i] ? `${levels[i].name} ${levels[i].icon}` : undefined, (id) => c.tasks.find((t) => t.id === id)?.title)}</small>
              <small>{b.mode === 'draw' ? `הגרלה: ${b.rewards.map((r, i) => `${REWARD_LABEL[r.kind]} ${b.weights?.[i] ?? 0}%`).join(' · ')}` : b.rewards.map((r) => REWARD_LABEL[r.kind]).join(' · ')}</small>
              <small><span className="num">{num(b.grantedCount)}</span> ניתנו · <span className="num">{num(b.openedCount)}</span> נפתחו{b.prizeStock !== null && <> · מלאי <span className="num">{num(Math.max(0, b.prizeStock - b.prizeReserved))}</span> מתוך <span className="num">{num(b.prizeStock)}</span></>}{b.rewards.some((r) => r.kind === 'code') && <> · קודים פנויים <span className="num">{num(b.codesLeft)}</span></>}{b.maxGrants !== null && <> · מכסה <span className="num">{num(b.maxGrants)}</span></>}</small>
              {b.rewards.some((r) => r.kind === 'code') && b.codesLeft === 0 && <small className="bx-warn">אין קודים פנויים: הקופסה לא תינתן עד שתוסיפו קודים.</small>}
              {b.prizeStock !== null && b.prizeReserved >= b.prizeStock && <small className="bx-warn">המלאי נגמר: הקופסה לא תינתן עד שתגדילו אותו.</small>}
            </div>
            {data.canManage && <Btn size="sm" variant="ghost" onClick={() => onEdit(b)}>עריכה</Btn>}
          </li>
        ))}
      </ul>
      <div className="bx-locks" aria-label="אפשרויות נעולות">
        <span><b>🔒 נקודות לקבוצה בלבד</b> עוד לא קיימות במנוע הניקוד. נקודות למשתתף נספרות גם לקבוצה שלו.</span>
      </div>
    </div>
  )
}

function BoxEditor({ c, api, look, levels, start, onDone }: { c: Campaign; api: BoxesApi; look: ReturnType<typeof campaignLook>; levels: ReturnType<typeof normalizeLevels>; start: { input: BoxInput; existing?: BoxDef }; onDone: (b?: BoxDef) => void }) {
  const toast = useToast()
  const [x, setX] = useState<BoxInput>(start.input)
  const [busy, setBusy] = useState(false)
  const [codes, setCodes] = useState('')
  const [codesLeft, setCodesLeft] = useState(start.existing?.codesLeft ?? 0)
  const preview = useRef<BoxCanvasHandle>(null)
  const set = (p: Partial<BoxInput>) => setX((v) => ({ ...v, ...p }))
  const setR = (i: number, r: BoxReward) => set({ rewards: x.rewards.map((y, k) => (k === i ? r : y)) })
  const error = boxInputError(x)
  const range = TRIGGER_RANGE[x.trigger.kind]
  const tryOpen = () => {
    armAudio() // a click: the sound (if it is on) may start now
    sfx.prime(sigOf(x.design, look))
    const s = preview.current?.stage(); if (!s) return
    // the same renderer and phases as the participant's opening, with this box's rewards as a sample (display only, no code shown)
    const sample = orderForReveal(x.rewards.map((r): RevealItem => (r.kind === 'code' ? { kind: 'code', label: r.label, code: '' } : r.kind === 'unlock_mission' ? { kind: 'unlock_mission', missionId: r.missionId, title: '' } : r.kind === 'ticket' ? { kind: 'ticket', label: r.label, number: 1 } : r)))
    const tr = tierOf(sample)
    if (reducedMotion()) { s.settle(); s.summary(sample, true); s.frame(performance.now(), 0); return }
    s.reset(); preview.current?.kick()
    // the gift box runs on the owner's timing (taps 0 / 0.23 / 0.46 s, unwrap 0.70 s, the lid pops at 1.10 s, reward at 2.30 s)
    const at = BOX_RENDERER === 'gift' ? { taps: [0, 230, 460], up: 600, windup: 700, burst: 1100, reveal: 2300 } : { taps: [0, 260, 520], up: 640, windup: 860, burst: 1140, reveal: 1700 }
    at.taps.forEach((ms, i) => setTimeout(() => { s.tap(i + 1); sfx.knock(i) }, ms))
    if (tr >= 4) setTimeout(() => { s.upgrade(tr); sfx.upgrade() }, at.up)
    setTimeout(() => { s.windup(); sfx.release() }, at.windup)
    setTimeout(() => { s.burst(tr); sfx.burst(tr, sigOf(x.design, look)) }, at.burst)
    sample.forEach((r, i) => setTimeout(() => { s.reveal(r); sfx.reveal(i, itemWeight(r), sample.length) }, at.reveal + i * 800))
    setTimeout(() => s.summary(sample), at.reveal + sample.length * 800)
    setTimeout(() => { s.reset(); preview.current?.kick() }, at.reveal + 2500 + sample.length * 800)
  }
  const save = async () => {
    if (error) { toast(error, 'err'); return }
    setBusy(true)
    try { const b = await api.save(c.id, x, start.existing ? { id: start.existing.id, version: start.existing.version } : undefined); onDone(b) }
    catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy(false) }
  }
  const addCodes = async () => {
    if (!start.existing) return
    const list = codes.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
    if (!list.length) return
    setBusy(true)
    try { const r = await api.addCodes(c.id, start.existing.id, list); setCodesLeft(r.left); setCodes(''); toast(`נוספו ${r.added} קודים (${r.left} פנויים)`) } catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy(false) }
  }
  const missions = c.tasks
  return (
    <div className="bx-ed">
      <div className="bx-ed__preview" style={roomVars(x.design, look) as CSSProperties}>
        <BoxCanvas ref={preview} key={x.design} design={x.design} look={look} className="bx-ed__cv" label={`תצוגה מקדימה: ${BOX_RENDERER === 'classic' ? DESIGN_LABEL[x.design] : `תיבת GiveMitz, ${boxTypeLabel(x.design)}`}`} />
        <Btn size="sm" variant="ghost" onClick={tryOpen}>לראות את הפתיחה</Btn>
      </div>
      <div className="bx-ed__form ui-stack">
        {BOX_RENDERER !== 'classic'
          ? <fieldset className="bx-designs bx-designs--hero"><legend>סוג התיבה</legend>
              {(BOX_RENDERER === 'gift' ? GIFT_DESIGNS : BOX_DESIGNS).map((d) => {
                const gift = BOX_RENDERER === 'gift', v = gift ? giftVariant(d, look) : heroVariant(d, look)
                // an older box whose type is not one of the three opens as one of them: that one shows as chosen
                const on = gift ? giftLook(x.design, look).base === giftLook(d, look).base : x.design === d
                const sw = gift ? { a: giftLook(d, look).tone, b: giftLook(d, look).ribTone, m: v.metal ?? PAL.chestSilver } : { a: v.glow2, b: v.light, m: v.metal ?? PAL.chestSilver }
                return <label key={d} className="bx-design"><input type="radio" name="bx-design" checked={on} onChange={() => set({ design: d })} /><span className="bx-sw" aria-hidden="true" style={{ ['--bx-sw-a' as string]: css(sw.a), ['--bx-sw-b' as string]: css(sw.b), ['--bx-sw-m' as string]: css(sw.m) } as CSSProperties} /><span>{boxTypeLabel(d)}</span></label>
              })}
            </fieldset>
          : <fieldset className="bx-designs"><legend>עיצוב הקופסה</legend>
              {BOX_DESIGNS.map((d) => <label key={d} className={`bx-design bx-tint--${d}`}><input type="radio" name="bx-design" checked={x.design === d} onChange={() => set({ design: d })} /><span>{DESIGN_LABEL[d]}</span></label>)}
            </fieldset>}
        <Field label="שם הקופסה">{(id) => <input id={id} className="ui-input" value={x.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: אוצר דרגת זהב" />}</Field>
        <Field label="מה רואים לפני הפתיחה (לא חובה)" hint="בלי לגלות מה בפנים.">{(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={x.teaser} maxLength={120} onChange={(e) => set({ teaser: e.target.value })} />}</Field>

        <fieldset className="bx-mode"><legend>איך הקופסה נותנת</legend>
          <label className="bx-chip"><input type="radio" name="bx-mode" checked={x.mode !== 'draw'} onChange={() => set({ mode: 'all', weights: undefined })} /> כל מה שבפנים</label>
          <label className="bx-chip"><input type="radio" name="bx-mode" checked={x.mode === 'draw'} onChange={() => set({ mode: 'draw', weights: even(x.rewards.length) })} /> פרס אחד בהגרלה (לא יודעים מה יצא)</label>
          {x.mode === 'draw' && <small className="ui-field__hint">ההגרלה נעשית בשרת ברגע שהקופסה ניתנת, והתוצאה נשמרת. סכום האחוזים: <b className={sum(x.weights) === 100 ? '' : 'bx-warn'}>{sum(x.weights)}%</b>. האחוזים מוצגים למשתתפים בגלוי. פרס נדיר: תנו לו אחוז נמוך (למשל 3%) והוא יופיע רק לפעמים, עם הבהוב מיוחד.</small>}
        </fieldset>

        <fieldset className="bx-rw"><legend>{x.mode === 'draw' ? 'הפרסים שבהגרלה' : 'מה בקופסה (אפשר לשלב)'}</legend>
          {x.rewards.map((r, i) => (
            <div key={x.mode === 'draw' ? i : r.kind} className="bx-rw__row">
              <b>{REWARD_LABEL[r.kind]}</b>
              {x.mode === 'draw' && <label className="bx-rw__pct"><input className="ui-input num" type="number" min={1} max={99} aria-label={`אחוז לזכות: ${REWARD_LABEL[r.kind]}`} value={x.weights?.[i] ?? ''} onChange={(e) => set({ weights: (x.weights ?? x.rewards.map(() => 0)).map((v, k) => (k === i ? Math.round(Number(e.target.value) || 0) : v)) })} />%</label>}
              {r.kind === 'points' && <input className="ui-input num" type="number" min={1} max={5000} aria-label="כמה נקודות" value={r.amount} onChange={(e) => setR(i, { ...r, amount: Math.round(Number(e.target.value) || 0) })} />}
              {r.kind === 'prize' && <input className="ui-input" aria-label="שם הפרס" maxLength={60} value={r.name} onChange={(e) => setR(i, { ...r, name: e.target.value })} placeholder="למשל: כדורגל" />}
              {r.kind === 'code' && <input className="ui-input" aria-label="כותרת הקוד" maxLength={40} value={r.label} onChange={(e) => setR(i, { ...r, label: e.target.value })} />}
              {(r.kind === 'text' || r.kind === 'greeting') && <textarea className="ui-input" aria-label={REWARD_LABEL[r.kind]} maxLength={300} rows={2} value={r.text} onChange={(e) => setR(i, { ...r, text: e.target.value })} />}
              {r.kind === 'badge' && <span className="bx-rw__pair"><input className="ui-input bx-rw__ico" aria-label="סמל התג" maxLength={4} value={r.icon} onChange={(e) => setR(i, { ...r, icon: e.target.value })} /><input className="ui-input" aria-label="שם התג" maxLength={24} value={r.name} onChange={(e) => setR(i, { ...r, name: e.target.value })} /></span>}
              {r.kind === 'content' && <span className="bx-rw__col"><input className="ui-input" aria-label="כותרת התוכן" maxLength={60} value={r.title} onChange={(e) => setR(i, { ...r, title: e.target.value })} /><textarea className="ui-input" aria-label="התוכן" maxLength={600} rows={3} value={r.body} onChange={(e) => setR(i, { ...r, body: e.target.value })} /></span>}
              {r.kind === 'ticket' && <input className="ui-input" aria-label="שם ההגרלה" maxLength={40} value={r.label} onChange={(e) => setR(i, { ...r, label: e.target.value })} placeholder="למשל: הגרלת סוף הקמפיין" />}
              {r.kind === 'unlock_mission' && <select className="ui-input ui-select" aria-label="משימת הבונוס" value={r.missionId} onChange={(e) => setR(i, { ...r, missionId: e.target.value })}><option value="">בחרו משימה</option>{missions.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
              <button type="button" className="bx-mini" onClick={() => set({ rewards: x.rewards.filter((_, k) => k !== i), ...(x.mode === 'draw' ? { weights: (x.weights ?? []).filter((_, k) => k !== i) } : {}) })} aria-label={`הסרה: ${REWARD_LABEL[r.kind]}`}>הסרה</button>
              {r.kind === 'greeting' && <small className="ui-field__hint">{'{שם}'} יוחלף בשם המשתתף.</small>}
              {r.kind === 'unlock_mission' && <small className="ui-field__hint">המשימה תוסתר מכולם, ותיפתח רק למי שמקבל את הקופסה.</small>}
              {r.kind === 'code' && <small className="ui-field__hint">כל קוד ניתן פעם אחת בלבד. מוסיפים קודים אחרי השמירה.</small>}
            </div>
          ))}
          <div className="bx-rw__add">{KINDS.filter((k) => x.mode === 'draw' || !x.rewards.some((r) => r.kind === k)).map((k) => <button key={k} type="button" className="bx-chip" onClick={() => set({ rewards: [...x.rewards, newReward(k)], ...(x.mode === 'draw' ? { weights: [...(x.weights ?? []), 0] } : {}) })} disabled={x.rewards.length >= 8}>+ {REWARD_LABEL[k]}</button>)}</div>
        </fieldset>

        <fieldset className="bx-tr"><legend>מתי מקבלים אותה</legend>
          <select className="ui-input ui-select" aria-label="תנאי הזכאות" value={x.trigger.kind} onChange={(e) => { const k = e.target.value as TriggerKind; set({ trigger: { kind: k, ...(TRIGGER_RANGE[k] ? { value: TRIGGER_RANGE[k]![0] === 2 ? 3 : k === 'level' ? 1 : 10 } : {}) } }) }}>
            {(Object.keys(TRIGGER_LABEL) as TriggerKind[]).map((k) => <option key={k} value={k}>{TRIGGER_LABEL[k]}</option>)}
          </select>
          {x.trigger.kind === 'level' && <select className="ui-input ui-select" aria-label="איזו דרגה" value={x.trigger.value ?? 1} onChange={(e) => set({ trigger: { kind: 'level', value: Number(e.target.value) } })}>{levels.slice(1).map((l, i) => <option key={i + 1} value={i + 1}>{l.icon} {l.name} ({num(l.at)} נק׳)</option>)}</select>}
          {range && x.trigger.kind !== 'level' && <input className="ui-input num" type="number" min={range[0]} max={range[1]} aria-label="ערך התנאי" value={x.trigger.value ?? ''} onChange={(e) => set({ trigger: { ...x.trigger, value: Math.round(Number(e.target.value) || 0) } })} />}
          {x.trigger.kind === 'special_mission' && <select className="ui-input ui-select" aria-label="איזו משימה" value={x.trigger.missionId ?? ''} onChange={(e) => set({ trigger: { kind: 'special_mission', missionId: e.target.value } })}><option value="">בחרו משימה</option>{missions.map((t) => <option key={t.id} value={t.id}>{t.special ? '⭐ ' : ''}{t.title}</option>)}</select>}
          <small className="ui-field__hint">הבדיקה נעשית רק בשרת, אחרי שדיווח אושר. נקודות שהגיעו מקופסה לא מזכות בקופסה נוספת. כל משתתף מקבל כל קופסה אוטומטית פעם אחת.</small>
        </fieldset>

        <div className="bx-ed__row">
          {x.rewards.some((r) => r.kind === 'prize') && <Field label="מלאי פרסים" hint="ריק = בלי הגבלה">{(id, d) => <input id={id} aria-describedby={d} className="ui-input num" type="number" min={0} max={100000} value={x.prizeStock ?? ''} onChange={(e) => set({ prizeStock: e.target.value === '' ? null : Math.round(Number(e.target.value)) })} />}</Field>}
          <Field label="כמה קופסאות לכל היותר" hint="ריק = בלי הגבלה">{(id, d) => <input id={id} aria-describedby={d} className="ui-input num" type="number" min={1} max={100000} value={x.maxGrants ?? ''} onChange={(e) => set({ maxGrants: e.target.value === '' ? null : Math.round(Number(e.target.value)) })} />}</Field>
          <label className="bx-ed__on"><Toggle checked={x.active} label="קופסה פעילה" onChange={(v) => set({ active: v })} /> פעילה</label>
        </div>
        {start.existing?.rewards.some((r) => r.kind === 'code') && (
          <Field label={`קודי מימוש (פנויים: ${codesLeft})`} hint="קוד בכל שורה, עד 200 בכל פעם. הקודים לא מוצגים שוב.">{(id, d) => <span className="bx-codes"><textarea id={id} aria-describedby={d} className="ui-input" rows={3} dir="ltr" value={codes} onChange={(e) => setCodes(e.target.value)} /><Btn size="sm" variant="ghost" busy={busy} onClick={addCodes}>הוספה</Btn></span>}</Field>
        )}
        {error && <p className="bx-warn" role="status">{error}</p>}
        <div className="bx-ed__foot"><Btn variant="ghost" onClick={() => onDone()}>ביטול</Btn><Btn variant="dark" busy={busy} disabled={!!error} onClick={save}>שמירה</Btn></div>
      </div>
    </div>
  )
}

function GrantView({ c, api, data, onGranted }: { c: Campaign; api: BoxesApi; data: OwnerBoxes; onGranted: () => void }) {
  const toast = useToast()
  const [people, setPeople] = useState<{ profileId: string; name: string; groupId?: string }[] | null>(null)
  const [q, setQ] = useState('')
  const [box, setBox] = useState(data.boxes.find((b) => b.active)?.id ?? '')
  const [who, setWho] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { root.participants(c.id).then(setPeople, () => setPeople([])) }, [c.id])
  const list = (people ?? []).filter((p) => !q.trim() || p.name.includes(q.trim())).slice(0, 50)
  const give = async () => {
    setBusy(true)
    try { const r = await api.grant(c.id, box, who); toast(r.replayed ? 'הקופסה כבר ניתנה בבקשה הזו' : `הקופסה ניתנה${r.points ? ` (+${r.points} נקודות)` : ''}`); setWho(''); onGranted() }
    catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy(false) }
  }
  const active = data.boxes.filter((b) => b.active)
  if (!active.length) return <p className="bx-empty">אין קופסה פעילה להענקה.</p>
  return (
    <div className="ui-stack">
      <Field label="איזו קופסה">{(id) => <select id={id} className="ui-input ui-select" value={box} onChange={(e) => setBox(e.target.value)}>{active.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select>}</Field>
      <Field label="למי" hint={data.role !== 'owner' ? 'רק משתתפים בקבוצה שלכם.' : undefined}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" placeholder="חיפוש לפי שם" value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
      {!people ? <Skel h={60} /> : !list.length ? <p className="bx-empty">לא נמצאו משתתפים.</p> : (
        <ul className="bx-people" role="radiogroup" aria-label="משתתף">
          {list.map((p) => <li key={p.profileId}><label><input type="radio" name="bx-who" checked={who === p.profileId} onChange={() => setWho(p.profileId)} /> {p.name}{p.groupId && <small> · {c.groups.find((g) => g.id === p.groupId)?.name}</small>}</label></li>)}
        </ul>
      )}
      <Btn variant="dark" busy={busy} disabled={!box || !who} onClick={give}>הענקת הקופסה</Btn>
      <small className="ui-field__hint">התוכן נקבע ברגע ההענקה ונשמר. נקודות נכנסות דרך מנוע הניקוד הרגיל ומופיעות ביומן.</small>
    </div>
  )
}

function GivenView({ c, api, filter }: { c: Campaign; api: BoxesApi; filter: 'all' | 'pending' }) {
  const toast = useToast()
  const [rows, setRows] = useState<BoxGrantRow[] | null>(null)
  const [next, setNext] = useState<{ before: string; beforeId: string } | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(async (more = false) => {
    try { const r = await api.grants(c.id, filter, more ? next : null); setRows((x) => (more && x ? [...x, ...r.grants] : r.grants)); setNext(r.next); setErr('') } catch (e) { setErr(boxErrorText(e)) }
  }, [api, c.id, filter, next])
  useEffect(() => { void load() }, [api, c.id, filter]) // eslint-disable-line react-hooks/exhaustive-deps
  const decide = async (g: BoxGrantRow, s: 'REDEEMED' | 'CANCELLED') => {
    try { await api.redeem(c.id, g.grantId, s); toast(s === 'REDEEMED' ? 'סומן כנמסר' : 'בוטל, והמלאי חזר'); void load() } catch (e) { toast(boxErrorText(e), 'err') }
  }
  if (err) return <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={() => load()}>לנסות שוב</Btn>}>{err}</Banner>
  if (!rows) return <Skel h={120} />
  if (!rows.length) return <p className="bx-empty">{filter === 'pending' ? 'אין פרסים שמחכים למסירה.' : 'עוד לא ניתנו קופסאות.'}</p>
  return (
    <div className="ui-stack">
      <ul className="bx-given">
        {rows.map((g) => (
          <li key={g.grantId}>
            <span className="bx-given__who"><b>{g.alias}</b><small>{g.title} · {g.source === 'auto' ? 'אוטומטית' : 'ידנית'} · {new Date(g.grantedAt).toLocaleDateString('he-IL')}</small></span>
            <Badge tone={g.state === 'opened' ? 'spark' : 'sun'}>{g.state === 'opened' ? 'נפתחה' : 'מחכה'}</Badge>
            {g.prizeName && <span className="bx-given__prize">🎁 {g.prizeName} <small className={`bx-st bx-st--${(g.prizeState ?? '').toLowerCase()}`}>{g.prizeState === 'REDEEMED' ? 'נמסר' : g.prizeState === 'CANCELLED' ? 'בוטל' : 'למסירה'}</small></span>}
            {g.prizeState === 'PENDING' && <span className="bx-given__act"><Btn size="sm" variant="dark" onClick={() => decide(g, 'REDEEMED')}>נמסר</Btn><Btn size="sm" variant="ghost" onClick={() => decide(g, 'CANCELLED')}>ביטול</Btn></span>}
          </li>
        ))}
      </ul>
      {next && <Btn variant="ghost" onClick={() => load(true)}>עוד</Btn>}
    </div>
  )
}

function HistoryView({ c, api }: { c: Campaign; api: BoxesApi }) {
  const [rows, setRows] = useState<BoxEvent[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { api.history(c.id).then(setRows, (e) => setErr(boxErrorText(e))) }, [api, c.id])
  if (err) return <Banner tone="danger">{err}</Banner>
  if (!rows) return <Skel h={120} />
  if (!rows.length) return <p className="bx-empty">אין עדיין פעולות.</p>
  return <ul className="bx-hist">{rows.map((e) => <li key={e.id}><span>{EVENT_LABEL[e.action] ?? e.action}</span><small>{e.actor === 'owner' ? 'מנהל' : e.actor === 'staff' ? 'צוות' : 'אוטומטי'} · {new Date(e.at).toLocaleString('he-IL')}</small></li>)}</ul>
}
