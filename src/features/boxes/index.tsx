/**
 * Small entry points that screens import (ws-boxes). The heavy parts (3D stage, opener, owner manager) load lazily,
 * only when a campaign has the feature (demo, or live with R56 + the `surprise-boxes` build acceptance).
 */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { Campaign, Level } from '../../domain/app'
import { boxesFor, type BoxDef } from '../../api/boxes'
import { UnavailableError } from '../../api/contracts'
import { Badge, Btn, DemoBadge, useToast } from '../../components/ui/kit'
import { boxErrorText } from './text'
import './boxes.css'

const Panel = lazy(() => import('./MyBoxesPanel').then((m) => ({ default: m.MyBoxesPanel })))
const CatchCardL = lazy(() => import('./CatchCard').then((m) => ({ default: m.CatchCard })))
const CatchSettingsL = lazy(() => import('./CatchCard').then((m) => ({ default: m.CatchSettings })))
const Manager = lazy(() => import('./BoxesManager').then((m) => ({ default: m.BoxesManager })))

/** Participant area slot: renders nothing unless this campaign has boxes for this profile. */
export function MyBoxesSlot(props: { c: Campaign; profileId?: string; points?: number; onMission?: (taskId: string) => void }) {
  if (!boxesFor(props.c) || !props.profileId) return null
  return <Suspense fallback={null}><CatchCardL c={props.c} profileId={props.profileId} /><Panel {...props} /></Suspense>
}

/** Owner card (Features tab): opens the boxes manager. Shows "not connected" honestly when the server has no boxes yet. */
export function BoxesFeatureCard({ c }: { c: Campaign }) {
  const api = boxesFor(c)
  const [open, setOpen] = useState(false)
  const [catchOpen, setCatchOpen] = useState(false)
  const [state, setState] = useState<'loading' | 'ok' | 'off' | 'err'>('loading')
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!api) { setState('off'); return }
    let live = true
    api.list(c.id).then((d) => { if (live) { setCount(d.boxes.filter((b) => b.active).length); setState('ok') } }, (e) => live && setState(e instanceof UnavailableError ? 'off' : 'err'))
    return () => { live = false }
  }, [api, c.id, open])
  return (
    <section aria-labelledby="ft-boxes">
      <h2 id="ft-boxes" className="ft__h">קופסאות הפתעה</h2>
      <article className={`ui-card ft ${state === 'ok' && count ? 'is-on' : ''} ${state === 'off' ? 'is-locked' : ''}`} style={{ ['--c' as string]: 'var(--coral)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true">🎁</span>{c.demo ? <DemoBadge /> : state === 'off' ? <Badge>עוד לא מחובר</Badge> : state === 'ok' ? <Badge tone={count ? 'spark' : 'neutral'}>{count ? `${count} פעילות` : 'אין עדיין'}</Badge> : null}</div>
        <h3>קופסה שנפתחת בחגיגה</h3>
        <p>מגדירים קופסאות לדרגות, לרצף ימים, למשימה מיוחדת או להענקה ידנית. בפנים: נקודות, תג, ברכה אישית, פרס, קוד מימוש או משימת בונוס. אפשר גם הגרלה של פרס אחד לפי אחוזים וכרטיסי הגרלה. בלי מכירה.</p>
        {state === 'off' ? <p className="ft__note">יופיע כאן אחרי שהשרת יעודכן (R56) ותאושר הגרסה.</p>
          : state === 'err' ? <p className="ft__note">לא הצלחנו לטעון. נסו שוב מאוחר יותר.</p>
          : <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}><Btn size="sm" variant="ghost" disabled={state !== 'ok'} onClick={() => setOpen(true)}>🎁 ניהול הקופסאות</Btn><Btn size="sm" variant="ghost" disabled={state !== 'ok'} onClick={() => setCatchOpen(true)}>🎯 תפיסה יומית</Btn></div>}
      </article>
      {catchOpen && api && <Suspense fallback={null}><CatchSettingsL c={c} onClose={() => setCatchOpen(false)} /></Suspense>}
      {open && api && <Suspense fallback={<div className="bx-op bx-op--loading" role="status">טוענים…</div>}><Manager c={c} api={api} onClose={() => setOpen(false)} /></Suspense>}
    </section>
  )
}

/** Levels editor add-on: which box opens at each rank (a box whose trigger is "reach rank N"). */
export function LevelBoxes({ c, levels }: { c: Campaign; levels: Level[] }) {
  const api = boxesFor(c)
  const toast = useToast()
  const [boxes, setBoxes] = useState<BoxDef[] | null>(null)
  const [can, setCan] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { if (api) api.list(c.id).then((d) => { setBoxes(d.boxes); setCan(d.canManage && d.editable) }, () => setBoxes(null)) }, [api, c.id])
  useEffect(load, [load])
  if (!api || !boxes || !can) return null
  const atLevel = (i: number) => boxes.find((b) => b.active && b.trigger.kind === 'level' && b.trigger.value === i)
  const pick = async (i: number, id: string) => {
    setBusy(true)
    try {
      const cur = atLevel(i)
      const asInput = (b: BoxDef) => ({ design: b.design, title: b.title, teaser: b.teaser, rewards: b.rewards, prizeStock: b.prizeStock, maxGrants: b.maxGrants, active: b.active })
      if (cur && cur.id !== id) await api.save(c.id, { ...asInput(cur), trigger: { kind: 'manual' } }, { id: cur.id, version: cur.version })
      const b = boxes.find((x) => x.id === id)
      if (b && !(b.trigger.kind === 'level' && b.trigger.value === i)) await api.save(c.id, { ...asInput(b), trigger: { kind: 'level', value: i } }, { id: b.id, version: b.version })
      toast(b ? `"${b.title}" תיפתח בדרגת ${levels[i].name}` : 'הקופסה הוסרה מהדרגה')
    } catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy(false); load() }
  }
  return (
    <div className="bx-lv">
      <b>🎁 קופסה בכל דרגה</b>
      <ul>
        {levels.slice(1).map((l, k) => {
          const i = k + 1
          return (
            <li key={i}><span>{l.icon} {l.name}</span>
              <select className="ui-input ui-select" aria-label={`קופסה בדרגה ${l.name}`} disabled={busy} value={atLevel(i)?.id ?? ''} onChange={(e) => pick(i, e.target.value)}>
                <option value="">בלי קופסה</option>
                {boxes.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            </li>
          )
        })}
      </ul>
      <small className="ui-field__hint">הקופסה נקשרת למספר הדרגה (הראשונה אחרי &quot;{levels[0]?.name}&quot; היא 1). יוצרים קופסאות ב&quot;פיצ׳רים והפתעות&quot;.</small>
    </div>
  )
}
