/**
 * Participant area: boxes waiting to be opened (live 3D shelf), the next box on the way, streak, badges collected from
 * boxes, prizes waiting to be handed over and bonus tasks a box unlocked. Everything comes from the server (or the
 * labelled demo store); nothing is computed here except display.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Campaign } from '../../domain/app'
import { normalizeLevels } from '../../domain/app'
import { boxesFor, type MyBox, type MyBoxes, type OpenResult } from '../../api/boxes'
import { UnavailableError } from '../../api/contracts'
import { BoxCanvas } from './BoxCanvas'
import { campaignLook } from './stage'
import { preloadHero } from './heroAssets'
import { BOX_RENDERER } from './renderer'
import { boxErrorText } from './text'
import { notifyBoxesChanged } from '../glue/boxEvents' // ws-glue
import './boxes.css'

const BoxOpener = lazy(() => import('./BoxOpener').then((m) => ({ default: m.BoxOpener })))
const DESIGN_ICON: Record<string, string> = { gift: '🎁', treasure: '🧰', gold: '👑', parcel: '📦', trophy: '🏆', hanukkah: '🕎', festive: '🥁', brand: '✨' }

export function MyBoxesPanel({ c, profileId, points, onMission }: { c: Campaign; profileId?: string; points?: number; onMission?: (taskId: string) => void }) {
  const api = boxesFor(c)
  const [data, setData] = useState<MyBoxes | null>(null)
  const [hidden, setHidden] = useState(false)
  const [err, setErr] = useState('')
  const [opening, setOpening] = useState<MyBox | null>(null)
  const look = useMemo(() => campaignLook({ color: 'spark', name: c.name, logoUrl: c.logoUrl }), [c.name, c.logoUrl])
  const load = useCallback(async () => {
    if (!api || !profileId) return
    try { setData(await api.mine(c.id, profileId)); setErr('') } catch (e) { if (e instanceof UnavailableError) setHidden(true); else setErr(boxErrorText(e)) }
  }, [api, c.id, profileId])
  useEffect(() => { if (BOX_RENDERER === 'hero') void preloadHero(640) }, []) // ws-herobox: the chest layers load with the panel, before any opening
  useEffect(() => { void load() }, [load, points])
  useEffect(() => { const f = () => { if (!document.hidden) void load() }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [load])

  if (!api || !profileId || hidden) return null
  if (!data) return err ? <section className="bx-me"><p className="bx-me__err" role="alert">{err} <button type="button" onClick={load}>לנסות שוב</button></p></section> : null
  const sealed = data.boxes.filter((b) => b.state === 'sealed')
  const opened = data.boxes.filter((b) => b.state === 'opened')
  const badges = opened.flatMap((b) => (b.content ?? []).filter((r) => r.kind === 'badge').map((r) => ({ ...(r as { name: string; icon: string }), id: b.grantId })))
  const prizes = opened.flatMap((b) => (b.content ?? []).filter((r) => r.kind === 'prize').map((r) => ({ name: (r as { name: string }).name, state: b.prizeState, id: b.grantId })))
  const next = data.next[0]
  const levels = normalizeLevels(c.levels)
  if (!sealed.length && !opened.length && !next && !data.streak.current) return null
  const onOpened = (r: OpenResult) => { notifyBoxesChanged(); setData((d) => d && { ...d, boxes: d.boxes.map((b) => (b.grantId === r.grantId ? { ...b, state: 'opened', content: r.content, prizeState: r.prizeState, openedAt: b.openedAt ?? new Date().toISOString() } : b)) }) }

  return (
    <section className="bx-me" aria-labelledby="bx-me-t">
      <header className="bx-me__head">
        <h2 id="bx-me-t">קופסאות הפתעה {data.demo && <span className="bx-demo">הדגמה</span>}</h2>
        {data.streak.current > 0 && <span className="bx-streak" title={`השיא שלך: ${data.streak.best} ימים`}><span aria-hidden="true">🔥</span> רצף של <b className="num">{data.streak.current}</b> {data.streak.current === 1 ? 'יום' : 'ימים'}</span>}
      </header>
      {sealed.length > 0 && (
        <ul className="bx-shelf" aria-label="קופסאות שמחכות לפתיחה">
          {sealed.slice(0, 6).map((b, i) => (
            <li key={b.grantId} className={`bx-shelf__item bx-tint--${b.design}`}>
              <button type="button" className="bx-shelf__btn" onClick={() => setOpening(b)} aria-label={`לפתוח: ${b.title}`}>
                <BoxCanvas design={b.design} look={look} compact className="bx-shelf__cv" still={i >= 3} />
                <span className="bx-shelf__t">{b.title}</span>
                <span className="bx-shelf__go">לפתיחה</span>
              </button>
            </li>
          ))}
          {sealed.length > 6 && <li className="bx-shelf__more">ועוד <b className="num">{sealed.length - 6}</b></li>}
        </ul>
      )}
      {next && (
        <div className="bx-next">
          <span className="bx-next__ico" aria-hidden="true">{DESIGN_ICON[next.design]}</span>
          <div className="bx-next__txt">
            <b>הקופסה הבאה: {next.title}</b>
            <small>{next.kind === 'level' && next.level !== null && levels[next.level] ? <>בדרגת {levels[next.level].name} {levels[next.level].icon} · </> : null}<span className="num">{data.ownPoints.toLocaleString('he-IL')}</span> / <span className="num">{next.at.toLocaleString('he-IL')}</span> נקודות{next.at > data.ownPoints && (points ?? 0) >= next.at ? ' ממשימות (נקודות מקופסאות לא נספרות כאן)' : ''}</small>
            <div className="bx-next__bar" role="progressbar" aria-label="התקדמות לקופסה הבאה" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((data.ownPoints / Math.max(1, next.at)) * 100))}><i style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, data.ownPoints / Math.max(1, next.at)))})` }} /></div>
          </div>
        </div>
      )}
      {(badges.length > 0 || prizes.length > 0 || data.missions.length > 0) && (
        <div className="bx-me__grid">
          {badges.length > 0 && <div className="bx-card"><h3>התגים שלי</h3><ul className="bx-badges">{badges.map((x) => <li key={x.id + x.name}><span aria-hidden="true">{x.icon}</span>{x.name}</li>)}</ul></div>}
          {prizes.length > 0 && <div className="bx-card"><h3>פרסים</h3><ul className="bx-list">{prizes.map((p) => <li key={p.id}><span>🎁 {p.name}</span><small className={`bx-st bx-st--${(p.state ?? 'PENDING').toLowerCase()}`}>{p.state === 'REDEEMED' ? 'נמסר' : p.state === 'CANCELLED' ? 'בוטל' : 'מחכה למסירה'}</small></li>)}</ul></div>}
          {data.missions.length > 0 && <div className="bx-card"><h3>משימות בונוס שנפתחו לך</h3><ul className="bx-list">{data.missions.map((m) => <li key={m.id}><span>🗝️ {m.title}{m.points ? <small> · <span className="num">{m.points}</span> נק׳</small> : null}</span>{onMission ? <button type="button" className="bx-mini" onClick={() => onMission(m.id)}>לדיווח</button> : <small>רק לך</small>}</li>)}</ul></div>}
        </div>
      )}
      {opened.length > 0 && (
        <details className="bx-opened">
          <summary>קופסאות שפתחת (<span className="num">{opened.length}</span>)</summary>
          <ul>{opened.map((b) => <li key={b.grantId}><button type="button" onClick={() => setOpening(b)}><span aria-hidden="true">{DESIGN_ICON[b.design]}</span> {b.title}</button></li>)}</ul>
        </details>
      )}
      {opening && createPortal(
        <Suspense fallback={<div className="bx-op bx-op--loading" role="status">טוענים את הקופסה…</div>}>
          <BoxOpener api={api} campaignId={c.id} profileId={profileId} box={opening} look={look} onClose={() => { setOpening(null); void load() }} onOpened={onOpened} onMission={onMission && ((id) => { setOpening(null); onMission(id) })} />
        </Suspense>, document.body,
      )}
    </section>
  )
}
