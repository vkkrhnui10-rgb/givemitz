/** Choosing a flyer font out of many: style tabs, a search, every face drawn with the flyer's own words, and the weights of a
 *  family one press away. A face is downloaded only when its row comes near the screen. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FlyerDoc, StudioFont } from '../../../domain/studio'
import { byThickness, fontMeta } from '../../../domain/studioFonts'
import { loadStudioFace } from './fonts'
import { PAIRS } from './pairs'
import { FLYER_FONT } from './util'
import './fontpicker.css'

const CATS: [string, string][] = [['all', 'הכל'], ['text', 'קריאים'], ['display', 'כותרות'], ['hand', 'כתב יד'], ['kids', 'ילדים'], ['sport', 'ספורט']]
const ORDER = ['hafontia', 'uriah', 'michol', 'ofl']

/** `exact` is a thickness the person pointed at, for all the lines; without it the lines keep theirs. */
type Pick1 = (id: string | null, exact: boolean) => void
type Peek = (id: string | null | undefined, exact?: boolean) => void
/** Mouse or keyboard resting on a face shows it on the flyer; leaving puts the chosen one back. A finger just picks. */
const peeks = (peek: Peek, id: string | null, exact: boolean) => ({
  onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') peek(id, exact) },
  onPointerLeave: () => peek(undefined),
  onFocus: (e: React.FocusEvent) => { if (e.target.matches(':focus-visible')) peek(id, exact) },
  onBlur: () => peek(undefined),
})
/** Thicknesses of one font, or also widths and slants. */
const kind = (faces: { f: StudioFont; style: string }[]) => (new Set(faces.map((x) => x.style.replace(/דק מאוד|דק|קל|רגיל|מודגש|כבד|שחור/, '').trim())).size === 1 ? 'משקלים' : 'סגנונות')
const RECENT = 'gm.flyer.fonts.recent'
const readRecent = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 3) : [] } catch { return [] } }

function Face({ f, children, on, onClick, cls, peek }: { peek: Peek; f: StudioFont; children: (style: { fontFamily: string } | undefined) => React.ReactNode; on: boolean; onClick: () => void; cls: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [fam, setFam] = useState('')
  useEffect(() => {
    let live = true
    const load = () => { void loadStudioFace(f).then((x) => live && setFam(x)) }
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { load(); return () => { live = false } }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); load() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => { live = false; io.disconnect() }
  }, [f])
  return <button ref={ref} type="button" className={cls} aria-pressed={on} onClick={onClick} {...peeks(peek, f.id, cls === 'fp__chip')}>{children(fam ? { fontFamily: `"${fam}"` } : undefined)}</button>
}

export function FontPicker({ fonts, value, sample, onPick, onPeek, children, names = false }: { children?: React.ReactNode; /** a menu: every font by its own name, written in itself */ names?: boolean; fonts: StudioFont[]; value: string | null; sample: string; onPick: Pick1; onPeek: Peek }) {
  const [recent, setRecent] = useState(readRecent)
  // The list may close under the pointer (another tool, another layer): never leave a preview behind.
  const peekRef = useRef(onPeek)
  peekRef.current = onPeek
  useEffect(() => () => peekRef.current(undefined), [])
  const pick = (id: string | null, exact = false) => {
    onPeek(undefined)
    onPick(id, exact)
    if (!id) return
    const next = [id, ...recent.filter((x) => x !== id)].slice(0, 3)
    // In the menu the rows stay where they are under the pointer; the new one is on top the next time it opens.
    if (!names) setRecent(next)
    try { localStorage.setItem(RECENT, JSON.stringify(next)) } catch { /* only a convenience */ }
  }
  // Up and down walk the list, previewing each face, the way a design tool does.
  const walk = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.fp__row, .fp__chip')]
    const next = all[all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    next.focus()
  }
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
    for (const g of by.values()) g.faces.sort(byThickness)
    return [...by.values()].sort((a, b) => ORDER.indexOf(a.src) - ORDER.indexOf(b.src))
  }, [fonts])
  const shown = groups.filter((g) => (cat === 'all' || g.cat === cat) && (!q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())))
  const words = sample.trim().split(/\s+/).slice(0, 4).join(' ') || 'אבג 1,240'
  const used = cat === 'all' && !q ? recent.flatMap((id) => fonts.find((f) => f.id === id) ?? []) : []
  return (
    <div className={names ? 'fp is-names' : 'fp'} onKeyDown={walk}>
      {children}
      <div className="fp__top">
      <input className="ui-input" type="search" aria-label="חיפוש גופן" placeholder="חיפוש גופן" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="fp__cats" role="group" aria-label="סגנון">
        {CATS.map(([id, t]) => <button key={id} type="button" aria-pressed={cat === id} onClick={() => setCat(id)}>{t}</button>)}
      </div>
      </div>
      {used.length > 0 && <div className="fp__styles" role="group" aria-label="בשימוש לאחרונה">
        {used.map((f) => <Face key={f.id} peek={onPeek} cls="fp__chip" f={f} on={value === f.id} onClick={() => pick(f.id, true)}>{(style) => <b style={style}>{fontMeta(f).group} {fontMeta(f).style}</b>}</Face>)}
      </div>}
      <ul className="cv-fonts">
        {cat === 'all' && !q && <li><button type="button" className="fp__row" aria-pressed={value === null} onClick={() => pick(null)} {...peeks(onPeek, null, false)}><em style={{ fontFamily: `"${FLYER_FONT}"` }}>{names ? 'Heebo' : words}</em><span>{names ? 'ברירת המחדל' : 'Heebo · ברירת המחדל'}</span></button></li>}
        {shown.map((g) => {
          const main = g.faces.find((x) => x.style === 'רגיל') ?? g.faces[0]
          const chosen = g.faces.find((x) => x.f.id === value)
          const opened = g.faces.length > 1 && (open === g.key || (!!chosen && open === null))
          return (
            <li key={g.key}>
              <Face peek={onPeek} cls="fp__row" f={(chosen ?? main).f} on={!!chosen} onClick={() => { setOpen(g.key); if (!chosen) pick(main.f.id) }}>
                {(style) => <><em style={style}>{names ? g.name : words}</em><span>{names ? '' : g.name}{g.faces.length > 1 ? `${names ? '' : ' · '}${g.faces.length} ${kind(g.faces)}` : ''}</span></>}
              </Face>
              {opened && <div className="fp__styles" role="group" aria-label={`${kind(g.faces)} של ${g.name}`}>
                {g.faces.map((x) => <Face key={x.f.id} peek={onPeek} cls="fp__chip" f={x.f} on={value === x.f.id} onClick={() => pick(x.f.id, true)}>{(style) => <b style={style}>{x.style}</b>}</Face>)}
              </div>}
            </li>
          )
        })}
      </ul>
      {shown.length === 0 && fonts.length > 0 && <p className="cv-hint">אין גופן כזה בסגנון שנבחר.</p>}
      {fonts.length === 0 && <p className="cv-hint">עוד אין גופנים נוספים ברשימה המאושרת של האתר. אחרי שיירשמו, הם יופיעו כאן.</p>}
      {!names && <p className="cv-hint">במחשב: מעבר עם העכבר מציג את הגופן על הפלייר, ולחיצה קובעת אותו.</p>}
      {!names && <p className="cv-hint">גופנים: הפונטיה, מכחול (חדוה שירן), אות.חיים ו-Google Fonts.</p>}
    </div>
  )
}

/** Faces to look at on the flyer without choosing them. */
export type FontPeek = Partial<Pick<FlyerDoc, 'fontId' | 'numberFontId'>> & { exact?: boolean; /** this line alone */ line?: { of: string; font: string | null } }
/** Two faces that go together, one press for the whole flyer. */
export function PairShelf({ fonts, value, onPair, onPeek }: { fonts: StudioFont[]; value: Pick<FlyerDoc, 'fontId' | 'numberFontId'>; onPair: (p: FontPeek) => void; onPeek: (p: FontPeek | null) => void }) {
  const [fam, setFam] = useState<Record<string, string>>({})
  const list = useMemo(() => PAIRS.flatMap(([name, t, n]) => { const a = fonts.find((f) => f.family === t), b = fonts.find((f) => f.family === n); return a && b ? [{ name, a, b }] : [] }), [fonts])
  useEffect(() => {
    let on = true
    for (const f of new Set(list.flatMap((p) => [p.a, p.b]))) void loadStudioFace(f).then((x) => on && setFam((m) => ({ ...m, [f.id]: x })))
    return () => { on = false }
  }, [list])
  if (!list.length) return null
  return (
    <div className="pr">
      <h3 className="cv-h">זוגות שעובדים יחד</h3>
      <div className="pr__g">
        {list.map(({ name, a, b }) => { const p = { fontId: a.id, numberFontId: b.id, exact: true }; return (
          <button key={name} type="button" className="ui-tile" aria-pressed={value.fontId === a.id && value.numberFontId === b.id} onClick={() => { onPeek(null); onPair(p) }} onPointerEnter={(e) => { if (e.pointerType === 'mouse') onPeek(p) }} onPointerLeave={() => onPeek(null)}>
            <em style={{ fontFamily: `"${fam[a.id] ?? ''}"` }}>מעשה טוב</em><b className="num" style={{ fontFamily: `"${fam[b.id] ?? ''}"` }}>1,240</b><small>{name}</small>
          </button>) })}
      </div>
    </div>
  )
}
