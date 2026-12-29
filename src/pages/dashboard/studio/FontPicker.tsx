/** Choosing a flyer font out of many: style tabs, a search, every face drawn with the flyer's own words, and the weights of a
 *  family one press away. A face is downloaded only when its row comes near the screen. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { StudioFont } from '../../../domain/studio'
import { fontMeta } from '../../../domain/studioFonts'
import { loadStudioFont } from './fonts'
import { FLYER_FONT } from './util'
import './fontpicker.css'

const CATS: [string, string][] = [['all', 'הכל'], ['text', 'קריאים'], ['display', 'כותרות'], ['hand', 'כתב יד'], ['kids', 'ילדים'], ['sport', 'ספורט']]
const ORDER = ['hafontia', 'uriah', 'michol', 'ofl']

function Face({ f, children, on, onClick, cls }: { f: StudioFont; children: (style: { fontFamily: string } | undefined) => React.ReactNode; on: boolean; onClick: () => void; cls: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [fam, setFam] = useState('')
  useEffect(() => {
    let live = true
    const load = () => { void loadStudioFont(f).then((x) => live && setFam(x)) }
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { load(); return () => { live = false } }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); load() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => { live = false; io.disconnect() }
  }, [f])
  return <button ref={ref} type="button" className={cls} aria-pressed={on} onClick={onClick}>{children(fam ? { fontFamily: `"${fam}"` } : undefined)}</button>
}

export function FontPicker({ fonts, value, sample, onPick }: { fonts: StudioFont[]; value: string | null; sample: string; onPick: (id: string | null) => void }) {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const groups = useMemo(() => {
    const by = new Map<string, { key: string; name: string; cat: string; src: string; faces: { f: StudioFont; style: string }[] }>()
    for (const f of fonts) {
      const m = fontMeta(f), key = `${m.src}:${m.group}`
      if (!by.has(key)) by.set(key, { key, name: m.group, cat: m.cat, src: m.src, faces: [] })
      by.get(key)!.faces.push({ f, style: m.style })
    }
    return [...by.values()].sort((a, b) => ORDER.indexOf(a.src) - ORDER.indexOf(b.src))
  }, [fonts])
  const shown = groups.filter((g) => (cat === 'all' || g.cat === cat) && (!q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())))
  const words = sample.trim().split(/\s+/).slice(0, 4).join(' ') || 'אבג 1,240'
  return (
    <div className="fp">
      <input className="ui-input" type="search" aria-label="חיפוש גופן" placeholder="חיפוש גופן" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="fp__cats" role="group" aria-label="סגנון">
        {CATS.map(([id, t]) => <button key={id} type="button" aria-pressed={cat === id} onClick={() => setCat(id)}>{t}</button>)}
      </div>
      <ul className="cv-fonts">
        {cat === 'all' && !q && <li><button type="button" className="fp__row" aria-pressed={value === null} onClick={() => onPick(null)}><em style={{ fontFamily: `"${FLYER_FONT}"` }}>{words}</em><span>Heebo · ברירת המחדל</span></button></li>}
        {shown.map((g) => {
          const main = g.faces.find((x) => x.style === 'רגיל') ?? g.faces[0]
          const chosen = g.faces.find((x) => x.f.id === value)
          const opened = g.faces.length > 1 && (open === g.key || (!!chosen && open === null))
          return (
            <li key={g.key}>
              <Face cls="fp__row" f={(chosen ?? main).f} on={!!chosen} onClick={() => { setOpen(g.key); if (!chosen) onPick(main.f.id) }}>
                {(style) => <><em style={style}>{words}</em><span>{g.name}{g.faces.length > 1 ? ` · ${g.faces.length} סגנונות` : ''}</span></>}
              </Face>
              {opened && <div className="fp__styles" role="group" aria-label={`סגנונות של ${g.name}`}>
                {g.faces.map((x) => <Face key={x.f.id} cls="fp__chip" f={x.f} on={value === x.f.id} onClick={() => onPick(x.f.id)}>{(style) => <b style={style}>{x.style}</b>}</Face>)}
              </div>}
            </li>
          )
        })}
      </ul>
      {shown.length === 0 && fonts.length > 0 && <p className="cv-hint">אין גופן כזה בסגנון שנבחר.</p>}
      {fonts.length === 0 && <p className="cv-hint">עוד אין גופנים נוספים ברשימה המאושרת של האתר. אחרי שיירשמו, הם יופיעו כאן.</p>}
      <p className="cv-hint">גופנים: הפונטיה, מכחול (חדוה שירן), אות.חיים ו-Google Fonts.</p>
    </div>
  )
}
