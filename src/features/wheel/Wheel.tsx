/** The wheel itself (SVG), the participant's card on the campaign page, and the owner's card in the add-ons page. */
import { count } from '../../lib/count'
import { useRef, useState } from 'react'
import { useReportAddon } from '../addons/report'
import type { Campaign } from '../../domain/app'
import { Dices } from 'lucide-react'
import { Btn, DemoBadge, Toggle } from '../../components/ui/kit'
import { pickSlice, today, useWheel, DEFAULT_SLICES, type Slice } from './wheelStore'
import './wheel.css'
import { extrasFor } from '../../api/extras'
import { WheelLiveCard, WheelLiveOwner } from './WheelLive'
import { PeekButton } from '../peek/FeaturePeek'

const COLORS = ['var(--spark)', 'var(--sun)', 'var(--sky)', 'var(--coral)']
export function WheelSvg({ slices, turn }: { slices: Slice[]; turn: number }) {
  const n = slices.length, a = 360 / n
  const pt = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return `${100 + r * Math.cos(t)} ${100 + r * Math.sin(t)}` }
  return (
    <div className="wh__wrap">
      <span className="wh__pin" aria-hidden="true">▼</span>
      <svg viewBox="0 0 200 200" className="wh__svg" style={{ transform: `rotate(${turn}deg)` }} aria-hidden="true">
        {slices.map((s, i) => (
          <g key={i}>
            <path d={`M100 100 L${pt(i * a, 96)} A96 96 0 0 1 ${pt((i + 1) * a, 96)} Z`} fill={COLORS[i % COLORS.length]} stroke="var(--white)" strokeWidth="2" />
            <text x="100" y="22" transform={`rotate(${i * a + a / 2} 100 100)`} textAnchor="middle" className="wh__t">{s.label}</text>
          </g>
        ))}
        <circle cx="100" cy="100" r="14" fill="var(--ink)" stroke="var(--white)" strokeWidth="3" />
      </svg>
    </div>
  )
}

/** Campaign page: one spin a day per participant. */
export function WheelPublicCard({ c, me, peek, pid, onNeedProfile }: { c: Campaign; me?: string; peek?: boolean; pid?: string; onNeedProfile?: () => void }) {
  const x = extrasFor(c)
  return x ? <WheelLiveCard c={c} x={x} pid={pid} onNeedProfile={onNeedProfile} /> : <WheelDemoCard c={c} me={me} peek={peek} />
}

function WheelDemoCard({ c, me, peek }: { c: Campaign; me?: string; peek?: boolean }) {
  const [st, setSt] = useWheel(c.id)
  const [turn, setTurn] = useState(0)
  const [res, setRes] = useState<Slice | null>(null)
  const busy = useRef(false)
  if (!c.demo || (!st.on && !peek)) return null
  const mine = me ? st.spins.find((x) => x.name === me && x.day === today()) : undefined
  const spin = () => {
    if (busy.current || !me || mine) return
    busy.current = true
    const i = pickSlice(st.slices.length), a = 360 / st.slices.length
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const target = 360 * (reduce ? 0 : 6) + (360 - (i * a + a / 2))
    setTurn((t) => t - (t % 360) + target)
    setTimeout(() => {
      const s = st.slices[i]!
      setRes(s); busy.current = false
      setSt({ ...st, spins: [...st.spins, { name: me, day: today(), label: s.label, points: s.points, at: Date.now() }].slice(-500) })
    }, reduce ? 50 : 4200)
  }
  const recent = st.spins.filter((x) => x.day === today()).slice(-4).reverse()
  return (
    <section className="cp__card wh" aria-labelledby="cp-wheel">
      <div className="cp__cardh"><h2 id="cp-wheel">🎡 גלגל המזל היומי</h2><DemoBadge /></div>
      <WheelSvg slices={st.slices} turn={turn} />
      {res ? <p className="wh__res" role="status">🎉 יצא לך: <b>{res.label}</b>{res.points ? ' (הדגמה: הנקודות לא נכנסות לדירוג)' : ''}</p>
        : mine ? <p className="wh__res">כבר סובבת היום ({mine.label}). מחר עוד סיבוב!</p>
        : <Btn block disabled={!me} onClick={spin}>{me ? 'סיבוב אחד להיום' : 'נכנסים עם השם כדי לסובב'}</Btn>}
      {recent.length > 0 && <ul className="wh__last">{recent.map((x) => <li key={x.at}><b>{x.name}</b> · {x.label}</li>)}</ul>}
    </section>
  )
}

/** Add-ons page: switch on, edit the slices, see today's spins. */
export function WheelFeatureCard({ c }: { c: Campaign }) {
  const x = extrasFor(c)
  return x ? <WheelLiveOwner c={c} x={x} /> : <WheelDemoOwner c={c} />
}

function WheelDemoOwner({ c }: { c: Campaign }) {
  const [st, setSt] = useWheel(c.id)
  useReportAddon(c.demo ? { key: 'wheel', on: st.on, status: `${st.spins.filter((x) => x.day === today()).length} סיבובים היום` } : null)
  if (!c.demo) return null
  const set = (i: number, p: Partial<Slice>) => setSt({ ...st, slices: st.slices.map((s, k) => (k === i ? { ...s, ...p } : s)) })
  const spunToday = st.spins.filter((x) => x.day === today())
  return (
    <section aria-labelledby="ft-wheel"><h2 id="ft-wheel" className="ft__h">גלגל מזל</h2>
      <article className={`ui-card ft wh-own${st.on ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--coral)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Dices /></span><span className="ft__topr"><DemoBadge /><Toggle checked={st.on} label="גלגל המזל פעיל בדף הקמפיין" onChange={(v) => setSt({ ...st, on: v })} /></span></div>
        <h3>סיבוב יומי לכל משתתף</h3>
        <p>כל משתתף מסובב פעם ביום ויכול לזכות בנקודות קטנות או במילה טובה. כל משבצת בגלגל עם אותו סיכוי.</p>
        <details><summary>עריכת המשבצות ({st.slices.length})</summary>
          <ul className="wh__edit">{st.slices.map((s, i) => (
            <li key={i}><input className="ui-input" aria-label={`משבצת ${i + 1}: מה כתוב`} value={s.label} maxLength={14} onChange={(e) => set(i, { label: e.target.value })} />
              <input className="ui-input num" type="number" min={0} max={100} aria-label={`משבצת ${i + 1}: נקודות`} value={s.points} onChange={(e) => set(i, { points: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} /></li>
          ))}</ul>
          <Btn size="sm" variant="ghost" onClick={() => setSt({ ...st, slices: DEFAULT_SLICES })}>חזרה לברירת המחדל</Btn>
        </details>
        <p className="ft__note">היום {spunToday.length === 1 ? 'סובב' : 'סובבו'} <b>{count(spunToday.length, 'משתתף אחד', 'משתתפים')}</b>.</p>
        <PeekButton id="wheel" c={c} />
      </article>
    </section>
  )
}
