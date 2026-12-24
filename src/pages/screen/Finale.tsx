/**
 * Grand finale (#/c/<slug>/tv?mode=finale): the closing moment of an event, on the projector. Every approved deed is a light;
 * the lights become the total, the goal, and the standings from the last place to the first. The host moves it on.
 * The numbers are frozen when the show opens, so nothing changes in the middle. No names beyond what the public board shows.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Campaign, Snapshot } from '../../domain/app'
import { Btn, num } from '../../components/ui/kit'
import { FinaleStage, lightLimit } from './FinaleStage'
import { columnsOf, contendersOf, isLit, lightsFor, planActs } from './finale'
import './finale.css'

const PLACE = ['', 'ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי']

export function Finale({ campaign, snapshot, provisional, idle, onExit, children }: { campaign: Campaign; snapshot: Snapshot; provisional: boolean; idle: boolean; onExit: () => void; children?: ReactNode }) {
  const [{ c, s }] = useState({ c: campaign, s: snapshot })
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [at, setAt] = useState(0)
  const [lit, setLit] = useState(0)
  const contenders = useMemo(() => contendersOf(c, s), [c, s])
  const goal = useMemo(() => (c.goal && c.goal.target > 0 ? { value: s.goalValue ?? s.approvedReports, target: c.goal.target, label: c.goal.label } : null), [c, s])
  const acts = useMemo(() => planActs({ hasGoal: !!goal, contenders }), [goal, contenders])
  const act = acts[at]
  const next = useCallback(() => setAt((i) => Math.min(acts.length - 1, i + 1)), [acts])
  const back = useCallback(() => setAt((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    const read = () => { const r = box.current?.getBoundingClientRect(); if (r) setSize((o) => (o.w === r.width && o.h === r.height ? o : { w: r.width, h: r.height })) }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  useEffect(() => {
    // Space / Enter / arrows (to the left is forward, like Hebrew) and presentation remotes (PageDown / PageUp)
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement | null)?.closest?.('button, a')) return
      if ([' ', 'Enter', 'ArrowLeft', 'PageDown'].includes(e.key)) { e.preventDefault(); if (!e.repeat) next() }
      else if (['ArrowRight', 'PageUp'].includes(e.key)) { e.preventDefault(); if (!e.repeat) back() }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [next, back])

  if (s.approvedReports < 1) {
    return <div className="scr fin fin--empty"><h1>{c.name}</h1><p>עוד אין מעשים שאושרו, אז אין עדיין מה לחגוג. אחרי האישור הראשון הטקס יהיה מוכן.</p><Btn onClick={onExit}>חזרה לתוצאות</Btn></div>
  }

  const { per } = lightsFor(s.approvedReports, lightLimit(size.w))
  const pct = goal ? Math.floor((goal.value / goal.target) * 100) : 0
  const cols = columnsOf(contenders, size.w, size.h)
  const first = contenders.filter((x) => x.rank === 1)
  const onStage = act.kind === 'race' || act.kind === 'drum' || act.kind === 'winner'
  const shown = act.kind === 'race' && act.rank !== null ? contenders.filter((x) => x.rank === act.rank) : []
  const names = (l: typeof contenders) => l.map((x) => x.name).join(', ')
  const title = act.kind === 'winner' ? (first.length > 1 ? 'תיקו במקום הראשון!' : 'מקום ראשון!')
    : act.kind === 'drum' ? 'ובמקום הראשון…'
      : shown.length ? `מקום ${PLACE[shown[0].rank] ?? shown[0].rank}` : 'ועכשיו, התוצאות'
  const spoken = act.kind === 'lights' || act.kind === 'number' ? `${num(s.approvedReports)} מעשים טובים אושרו`
    : act.kind === 'goal' && goal ? `${pct}% מהיעד. ${num(goal.value)} מתוך ${num(goal.target)} ${goal.label}`
      : act.kind === 'winner' ? `${title} ${names(first)}, ${num(first[0].points)} נקודות`
        : shown.length ? `${title}: ${names(shown)}, ${num(shown[0].points)} נקודות`
          : onStage ? title : act.kind === 'thanks' ? 'תודה לכולם' : ''

  return (
    <div className={`scr fin fin--${act.kind}${idle ? ' is-idle' : ''}`} ref={box} onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a')) next() }}>
      <FinaleStage act={act} approved={s.approvedReports} approvedText={num(s.approvedReports)} goalPart={goal ? goal.value / goal.target : null} contenders={contenders} size={size} onCount={setLit} />
      <p className="sr-only" aria-live="polite">{spoken}</p>
      {(provisional || s.demo) && <p className="fin__note">{s.demo ? 'נתונים לדוגמה' : 'תוצאות זמניות, לפי מה שאושר עד עכשיו'}</p>}

      {act.kind === 'start' && (
        <div className="fin__mid" key="start">
          <p className="fin__kick">טקס הסיום</p>
          <h1>{c.name}</h1>
          <Btn size="lg" onClick={next}>מתחילים</Btn>
          <p className="fin__hint">מתקדמים בלחיצה, ברווח או בשלט מצגות</p>
        </div>
      )}
      {act.kind === 'lights' && (
        <div className="fin__mid" key="lights" aria-hidden="true">
          <b className="fin__count num">{num(lit)}</b>
          <p className="fin__lead">{per > 1 ? `כל אור הוא ${num(per)} מעשים טובים` : 'כל אור הוא מעשה טוב אחד'}</p>
        </div>
      )}
      {act.kind === 'number' && <p className="fin__low" key="number" aria-hidden="true">מעשים טובים. ביחד.</p>}
      {act.kind === 'goal' && goal && (
        <div className="fin__mid fin__mid--goal" key="goal" aria-hidden="true">
          <b className="fin__count num">{num(pct)}%</b>
          <p className="fin__lead">{pct >= 100 ? 'היעד הושג!' : 'מהיעד'}</p>
        </div>
      )}
      {act.kind === 'goal' && goal && <p className="fin__low fin__low--sub" key="goal-low" aria-hidden="true"><span className="num">{num(goal.value)}</span> מתוך <span className="num">{num(goal.target)}</span> {goal.label}</p>}
      {onStage && <h2 className="fin__title" key={title}>{title}</h2>}
      {onStage && size.w > 0 && (
        <ol className="fin__cols" aria-hidden="true">
          {contenders.map((x, i) => {
            const on = isLit(act, x.rank), now = act.kind === 'winner' ? x.rank === 1 : shown.includes(x), col = cols[i]
            return (
              <li key={x.id} className={`${on ? 'is-on' : ''}${now ? ' is-now' : ''}`} style={{ left: col.x, top: col.base, width: (col.width / 0.56) * 0.96, '--up': `${on ? col.height : size.h * 0.05}px` } as CSSProperties}>
                <span className="fin__rank num">{on ? x.rank : '?'}</span>
                {on && <><b>{x.name}</b><span className="num">{num(x.points)}</span></>}
              </li>
            )
          })}
        </ol>
      )}
      {act.kind === 'thanks' && (
        <p className="fin__low" key="thanks" aria-hidden="true">{s.participants > 1 ? <>ל־<span className="num">{num(s.participants)}</span> המשתתפים של {c.name}</> : c.name}</p>
      )}

      <nav className="fin__nav" aria-label="שליטה בטקס">
        <Btn size="sm" variant="ghost" onClick={onExit}>חזרה לתוצאות</Btn>
        <span className="num" aria-hidden="true">{at + 1}/{acts.length}</span>
        <Btn size="sm" variant="ghost" onClick={back} disabled={at === 0}>הקודם</Btn>
        <Btn size="sm" onClick={next} disabled={at === acts.length - 1}>הבא</Btn>
      </nav>
      {children}
    </div>
  )
}
