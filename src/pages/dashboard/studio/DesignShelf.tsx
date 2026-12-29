/** Finished designs, each drawn with this flyer's own words and numbers. Resting on one shows it on the flyer; a press takes it. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Shuffle } from 'lucide-react'
import { Btn } from '../../../components/ui/kit'
import type { ProDoc, StudioFont } from '../../../domain/studio'
import type { Has } from './compose'
import { DESIGNS, MOMENTS, applyDesign, designPicture, fontOf, suited, type Design, type Moment } from './designs'
import { loadFlyerFace } from './fonts'
import type { ProResources } from './proRender'
import { ProThumb } from './Thumb'

export interface Ghost { doc: ProDoc; res: ProResources }
/** Stands for the picture while a design is only being looked at. */
const HOLD = 'data:image/png;base64,AAAA'

interface Args { doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has; fonts: StudioFont[]; onPick: (x: Design) => void; onPeek: (g: Ghost | null) => void }

function Card({ x: plain, doc, facts, res, has, fonts, onPick, onPeek }: Args & { x: Design }) {
  const x = useMemo(() => suited(plain, facts), [plain, facts])
  const ref = useRef<HTMLButtonElement>(null), over = useRef(false)
  const [near, setNear] = useState(false)
  const [kit, setKit] = useState<{ font: string; numberFont: string } | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver((e) => { if (e.some((q) => q.isIntersecting)) { io.disconnect(); setNear(true) } }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let on = true
    void Promise.all([loadFlyerFace(fontOf(fonts, x.fonts[0])), loadFlyerFace(fontOf(fonts, x.fonts[1]))]).then(([font, numberFont]) => on && setKit({ font, numberFont }))
    return () => { on = false }
  }, [near, fonts, x])
  const d = useMemo(() => applyDesign(doc, x, has, fonts, () => HOLD), [doc, x, has, fonts])
  // A canvas draws like a picture; the drawing code only reads its size.
  const look = (width: number): ProResources => ({ ...kit!, imgs: { ...res.imgs, background: designPicture(x, doc.base.format, width, res.imgs.background) as unknown as HTMLImageElement | null } })
  const show = () => { if (kit) { over.current = true; onPeek({ doc: d, res: look(1080) }) } }
  const hide = () => { over.current = false; onPeek(null) }
  useEffect(() => () => { if (over.current) onPeek(null) }, [onPeek])
  const small = useMemo(() => (kit ? look(360) : null), [kit, d, res.imgs]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button ref={ref} type="button" className="cv-tpl" onClick={() => { hide(); onPick(plain) }} onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }} onPointerLeave={hide} onFocus={(e) => { if (e.target.matches(':focus-visible')) show() }} onBlur={hide}>
      {small ? <ProThumb doc={d} facts={facts} res={small} width={180} /> : <i className="ds__wait" aria-hidden="true" />}
      <span>{x.label}</span>
    </button>
  )
}

export function DesignShelf({ only, ...a }: Args & { only?: Design[] }) {
  const [m, setM] = useState<Moment | 'all'>('all')
  const last = useRef('')
  const list = only ?? DESIGNS.filter((x) => m === 'all' || x.for.includes(m))
  const surprise = () => { const from = list.filter((x) => x.id !== last.current); const x = from[Math.floor(Math.random() * from.length)]; if (x) { last.current = x.id; a.onPick(x) } }
  return (
    <div className="ds">
      {!only && <>
        <div className="ds__h"><h3 className="cv-h">עיצובים מוכנים</h3><Btn size="sm" variant="soft" onClick={surprise}><Shuffle aria-hidden="true" /> הפתעה</Btn></div>
        <div className="fp__cats" role="group" aria-label="סוג העיצוב">
          <button type="button" aria-pressed={m === 'all'} onClick={() => setM('all')}>הכל</button>
          {MOMENTS.filter(([id]) => DESIGNS.some((x) => x.for.includes(id))).map(([id, t]) => <button key={id} type="button" aria-pressed={m === id} onClick={() => setM(id)}>{t}</button>)}
        </div>
      </>}
      <div className="cv-tpls">{list.map((x) => <Card key={x.id} x={x} {...a} />)}</div>
    </div>
  )
}
