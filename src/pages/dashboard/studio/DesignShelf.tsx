/** Finished designs, each drawn with this flyer's own words and numbers. Resting on one shows it on the flyer; a press takes it. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Shuffle } from 'lucide-react'
import { Btn } from '../../../components/ui/kit'
import type { ProDoc, StudioFont } from '../../../domain/studio'
import { artUrl } from './ArtShelf'
import type { Has } from './compose'
import { DESIGNS, MOMENTS, applyDesign, designImages, fontOf, picturesOf, type Design, type Moment } from './designs'
import { loadFlyerFace } from './fonts'
import type { ProResources } from './proRender'
import { ProThumb } from './Thumb'

export interface Ghost { doc: ProDoc; res: ProResources }
type Pics = Record<string, HTMLImageElement | null>
const loaded = new Map<string, Promise<HTMLImageElement | null>>()
const picture = (url: string) => {
  if (!loaded.has(url)) loaded.set(url, new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => { loaded.delete(url); ok(null) }; im.src = url }))
  return loaded.get(url)!
}
const pictures = async (x: Design, small: boolean): Promise<Pics> => Object.fromEntries(await Promise.all(picturesOf(x).map(async (id) => [id, await picture(small ? artUrl(id).replace('.webp', '-t.webp') : artUrl(id))] as const)))
/** Stands for a picture while a design is only being looked at. */
const HOLD = 'data:image/png;base64,AAAA'

interface Args { doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has; fonts: StudioFont[]; onPick: (x: Design) => void; onPeek: (g: Ghost | null) => void }

function Card({ x, doc, facts, res, has, fonts, onPick, onPeek }: Args & { x: Design }) {
  const ref = useRef<HTMLButtonElement>(null), over = useRef(false)
  const [near, setNear] = useState(false)
  const [kit, setKit] = useState<{ font: string; numberFont: string; pics: Pics } | null>(null)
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
    void Promise.all([loadFlyerFace(fontOf(fonts, x.fonts[0])), loadFlyerFace(fontOf(fonts, x.fonts[1])), pictures(x, true)]).then(([font, numberFont, pics]) => on && setKit({ font, numberFont, pics }))
    return () => { on = false }
  }, [near, fonts, x])
  const d = useMemo(() => applyDesign(doc, x, has, fonts, () => HOLD), [doc, x, has, fonts])
  const look = (pics: Pics): ProResources => ({ font: kit!.font, numberFont: kit!.numberFont, imgs: designImages(d, x, res.imgs, pics) })
  const show = () => {
    if (!kit) return
    over.current = true
    onPeek({ doc: d, res: look(kit.pics) })
    void pictures(x, false).then((full) => { if (over.current) onPeek({ doc: d, res: look(Object.fromEntries(Object.entries(full).map(([k, v]) => [k, v ?? kit.pics[k]]))) }) })
  }
  const hide = () => { over.current = false; onPeek(null) }
  useEffect(() => () => { if (over.current) onPeek(null) }, [onPeek])
  const small = useMemo(() => (kit ? look(kit.pics) : null), [kit, d, res.imgs]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button ref={ref} type="button" className="cv-tpl" onClick={() => { hide(); onPick(x) }} onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }} onPointerLeave={hide} onFocus={(e) => { if (e.target.matches(':focus-visible')) show() }} onBlur={hide}>
      {small ? <ProThumb doc={d} facts={facts} res={small} width={180} /> : <i className="ds__wait" aria-hidden="true" />}
      <span>{x.label}</span>
    </button>
  )
}

export function DesignShelf({ only, mine, ...a }: Args & { only?: Design[]; /** the templates made in the editor, first in the grid */ mine?: (m: Moment | 'all') => ReactNode }) {
  const [m, setM] = useState<Moment | 'all'>('all')
  const last = useRef('')
  const list = (only ?? DESIGNS.filter((x) => m === 'all' || x.for.includes(m))).filter((x) => !x.needs || a.has.value)
  const surprise = () => { const from = list.filter((x) => x.id !== last.current); const x = from[Math.floor(Math.random() * from.length)]; if (x) { last.current = x.id; a.onPick(x) } }
  return (
    <div className="ds">
      {!only && <>
        <div className="ds__h"><h3 className="cv-h">עיצובים מוכנים</h3><Btn size="sm" variant="soft" onClick={surprise}><Shuffle aria-hidden="true" /> הפתעה</Btn></div>
        <div className="fp__cats" role="group" aria-label="סוג העיצוב">
          <button type="button" aria-pressed={m === 'all'} onClick={() => setM('all')}>הכל</button>
          {MOMENTS.map(([id, t]) => <button key={id} type="button" aria-pressed={m === id} onClick={() => setM(id)}>{t}</button>)}
        </div>
      </>}
      <div className="cv-tpls">{mine?.(m)}{list.map((x) => <Card key={x.id} x={x} {...a} />)}</div>
    </div>
  )
}
