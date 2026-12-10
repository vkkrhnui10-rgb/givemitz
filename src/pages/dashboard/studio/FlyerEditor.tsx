/**
 * Flyer editor, full screen, in the way people already know from design apps: the flyer in the middle, tools in a
 * bar (bottom on a phone, side on a computer), and a sheet for each tool. Tap a part of the flyer to select it:
 * handles resize it, dragging moves it, and the bar switches to that part's tools.
 *
 * It edits an S47 schema-1 document (the server validates the same shape). Numbers on the flyer are server facts,
 * read fresh for display and again right before export; they are never typed in or saved.
 */
import './editor.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  ArrowRight, Bold, Check, Eye, EyeOff, FileText, Image as ImageIcon, ImagePlus, Layers, LayoutTemplate, Minus, Palette, Pencil, Pin, Plus, Redo2, RefreshCw,
  RotateCcw, Scaling, Share2, Trash2, Type, Undo2, WandSparkles, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { formats, factsFor, hitTest, normalizeLayer } from 'gm/studio/editor-model.mjs'
import { decodeImage, importImage } from 'gm/studio/editor-render.mjs'
import { textColor } from 'gm/studio/brand-model.mjs'
import { api } from '../../../api'
import type { FlyerDoc, FlyerDraft, LayerId, StudioBrand, StudioDocMeta, StudioFormat, StudioLayer, StudioTheme } from '../../../domain/studio'
import { EDITABLE, FORMATS, FORMAT_LABEL, LAYER_LABEL, TEXT_MAX, TYPE_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Modal, Skel, Toggle, cx, useToast } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { LOOKS, paintFlyer } from './render'
import { LAYOUTS, LAYOUT_LABEL, layoutBox, readLayout, writeLayout, layoutOf, lookOrder, sameTemplate, suggestTemplates, templateDoc, type Template } from './layouts'
import { Thumb } from './Thumb'
import { ExportSheet } from './ExportSheet'
import { FLYER_FONT, isCode, loadFlyerFont, studioError, timeHe } from './util'

type Meta = { id: string; version: number; name: string }
type Tool = 'templates' | 'ai' | 'text' | 'colors' | 'images' | 'size' | 'layers' | 'file'
type ETool = 'edit' | 'font' | 'color' | 'format' | 'position'
type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'w' | 'e'

const ORDER: LayerId[] = ['title', 'headline', 'value', 'unit', 'second', 'third', 'footer', 'badge', 'logo']
const FACT_LAYERS: LayerId[] = ['value', 'unit', 'second', 'third']
const TEXT_LAYERS = EDITABLE as readonly LayerId[]
const TOOLS: { id: Tool; label: string; icon: LucideIcon }[] = [
  { id: 'templates', label: 'תבניות', icon: LayoutTemplate },
  { id: 'ai', label: 'מעצב AI', icon: WandSparkles },
  { id: 'text', label: 'טקסט', icon: Type },
  { id: 'colors', label: 'צבעים', icon: Palette },
  { id: 'images', label: 'תמונות', icon: ImageIcon },
  { id: 'size', label: 'גודל', icon: Scaling },
  { id: 'layers', label: 'רכיבים', icon: Layers },
  { id: 'file', label: 'קובץ', icon: FileText },
]
const ETOOLS: { id: ETool; label: string; icon: LucideIcon; text?: boolean }[] = [
  { id: 'edit', label: 'עריכה', icon: Pencil },
  { id: 'font', label: 'גודל', icon: Type, text: true },
  { id: 'color', label: 'צבע', icon: Palette, text: true },
  { id: 'format', label: 'פורמט', icon: Bold, text: true },
  { id: 'position', label: 'מיקום', icon: AlignCenterHorizontal },
]
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function useWide() {
  const q = '(min-width: 960px)'
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const m = matchMedia(q), h = () => setWide(m.matches)
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [])
  return wide
}

export interface BrandState { brand: StudioBrand['brand']; version: number; canEdit: boolean }

export function FlyerEditor({ initial, brand, onBrand, onClose, onSaved }: {
  initial: { meta: Meta; doc: FlyerDoc }
  brand: BrandState | null
  onBrand: (b: BrandState) => void
  onClose: () => void
  onSaved: (m: StudioDocMeta) => void
}) {
  const { c } = useDash()
  const toast = useToast()
  const wide = useWide()
  const [doc, setDoc] = useState<FlyerDoc>(initial.doc)
  const [meta, setMeta] = useState<Meta>(initial.meta)
  const [saved, setSaved] = useState(() => (initial.meta.version > 0 ? JSON.stringify([initial.meta.name, initial.doc]) : ''))
  const [past, setPast] = useState<FlyerDoc[]>([])
  const [future, setFuture] = useState<FlyerDoc[]>([])
  const [sel, setSel] = useState<LayerId | null>(null)
  const [tool, setTool] = useState<Tool>('templates')
  const [etool, setEtool] = useState<ETool>('edit')
  const [sheet, setSheet] = useState(false)
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [draftErr, setDraftErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const dirty = JSON.stringify([meta.name, doc]) !== saved

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  /* ---------- facts (server) ---------- */
  const loadDraft = useCallback(async () => {
    setDraftErr(null)
    try { setDraft(await api.studio.draft(c.id, doc.type)) } catch (e) { setDraft(null); setDraftErr(isCode(e, 'MESSAGE_UNAVAILABLE') ? 'unavailable' : studioError(e)) }
  }, [c.id, doc.type])
  useEffect(() => { loadDraft() }, [loadDraft])
  const facts = useMemo(() => (draft ? factsFor({ metrics: draft.metrics, group_scoped: draft.groupScoped }) : {}), [draft])

  /* ---------- history ---------- */
  const docRef = useRef(doc)
  docRef.current = doc
  // Typing in one field (or nudging with arrows) within a moment is one undo step, not one per key.
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  const commit = (next: FlyerDoc, key?: string) => {
    const cur = docRef.current
    if (same(cur, next)) return
    const now = Date.now(), joined = !!key && lastKey.current?.key === key && now - lastKey.current.at < 1200
    lastKey.current = key ? { key, at: now } : null
    if (!joined) { setPast((p) => [...p, cur].slice(-80)); setFuture([]) }
    docRef.current = next
    setDoc(next)
  }
  // Live while a slider or handle moves; one undo step when it is released.
  const liveStart = useRef<FlyerDoc | null>(null)
  const live = (next: FlyerDoc) => { liveStart.current ??= docRef.current; docRef.current = next; setDoc(next) }
  const liveEnd = () => {
    const start = liveStart.current
    liveStart.current = null
    if (start && !same(start, docRef.current)) { lastKey.current = null; setPast((p) => [...p, start].slice(-80)); setFuture([]) }
  }
  const undo = () => { if (!past.length) return; lastKey.current = null; setFuture((f) => [doc, ...f]); setDoc(past[past.length - 1]); setPast((p) => p.slice(0, -1)) }
  const redo = () => { if (!future.length) return; lastKey.current = null; setPast((p) => [...p, doc]); setDoc(future[0]); setFuture((f) => f.slice(1)) }
  const withLayer = (id: LayerId, patch: Partial<StudioLayer>) => ({ ...docRef.current, layers: docRef.current.layers.map((l) => (l.id === id ? normalizeLayer({ ...l, ...patch }) : l)) })
  const setLayer = (id: LayerId, patch: Partial<StudioLayer>, key?: string) => commit(withLayer(id, patch), key)
  const setText = (k: (typeof EDITABLE)[number], v: string) => commit({ ...docRef.current, content: { ...docRef.current.content, [k]: v.slice(0, TEXT_MAX[k]) } }, `text:${k}`)

  /* ---------- images ---------- */
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null)
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null)
  useEffect(() => { let on = true; decodeImage(doc.background).then((i) => on && setBgImg(i), () => on && setBgImg(null)); return () => { on = false } }, [doc.background])
  useEffect(() => { let on = true; decodeImage(doc.logo).then((i) => on && setLogoImg(i), () => on && setLogoImg(null)); return () => { on = false } }, [doc.logo])
  const pickImage = async (kind: 'background' | 'logo', file?: File) => {
    if (!file) return
    try {
      const url = await importImage(file, kind === 'logo' ? 600 : 1400)
      const next = { ...docRef.current, [kind]: url }
      if (kind === 'logo') next.layers = next.layers.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l))
      commit(next)
    } catch (e) { toast((e as Error).message || 'לא הצלחנו לקרוא את התמונה', 'err') }
  }

  /* ---------- stage size ---------- */
  const [W, H] = formats[doc.format]
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 360, h: 480 })
  const [fontTick, setFontTick] = useState(0)
  useEffect(() => { loadFlyerFont().then(() => setFontTick((t) => t + 1)) }, [])
  useEffect(() => {
    const el = wrap.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pad = wide ? 48 : 18
  const fw = Math.max(160, Math.min(area.w - pad * 2, ((area.h - pad * 2) * W) / H))
  useEffect(() => {
    if (!canvas.current) return
    const scale = Math.min(1, Math.max(0.3, (fw * (window.devicePixelRatio || 1)) / W))
    try { paintFlyer(canvas.current, doc, facts, { font: FLYER_FONT, background: bgImg, logo: logoImg, scale }) } catch { /* invalid mid-edit state is never painted */ }
  }, [doc, facts, bgImg, logoImg, fw, W, fontTick])

  /* ---------- select, move, resize ---------- */
  type Drag = { kind: 'move'; id: LayerId; dx: number; dy: number; ox: number; oy: number } | { kind: 'resize'; id: LayerId; h: Handle; l: StudioLayer }
  const drag = useRef<(Drag & { start: FlyerDoc; moved: boolean; pointer: number }) | null>(null)
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false })
  const rel = (e: { clientX: number; clientY: number }) => { const r = frame.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }
  const select = (id: LayerId | null) => {
    setSel(id)
    if (id) setEtool(TEXT_LAYERS.includes(id) ? 'edit' : FACT_LAYERS.includes(id) ? 'font' : 'position')
    if (!id && !wide) setSheet(false)
  }
  const onDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement
    if (t.closest?.('[data-ctx]')) return
    const h = t.closest?.('[data-h]')?.getAttribute('data-h') as Handle | null
    const p = rel(e)
    if (h && sel) {
      drag.current = { kind: 'resize', id: sel, h, l: { ...doc.layers.find((x) => x.id === sel)! }, start: doc, moved: false, pointer: e.pointerId }
    } else {
      const hit = hitTest(doc, p.x, p.y) as LayerId | null
      if (!hit) { drag.current = null; return }
      const l = doc.layers.find((x) => x.id === hit)!
      if (hit !== sel) select(hit)
      drag.current = { kind: 'move', id: hit, dx: p.x - l.x, dy: p.y - l.y, ox: p.x, oy: p.y, start: doc, moved: false, pointer: e.pointerId }
    }
    frame.current?.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const p = rel(e)
    // A small wobble of a finger is a tap, not a move.
    if (!d.moved && d.kind === 'move' && Math.hypot(p.x - d.ox, p.y - d.oy) < 0.008) return
    d.moved = true
    let next: FlyerDoc
    if (d.kind === 'move') {
      let x = p.x - d.dx, y = p.y - d.dy
      const sx = Math.abs(x - 0.5) < 0.015, sy = Math.abs(y - 0.5) < 0.015
      if (sx) x = 0.5
      if (sy) y = 0.5
      setGuides({ x: sx, y: sy })
      next = withLayer(d.id, { x, y })
    } else {
      const l = d.l, left = l.x - l.w / 2, right = l.x + l.w / 2, top = l.y - l.h / 2, bottom = l.y + l.h / 2
      if (d.h === 'w' || d.h === 'e') {
        const w = Math.max(0.08, Math.min(1, d.h === 'e' ? p.x - left : right - p.x))
        next = withLayer(d.id, { w, x: d.h === 'e' ? left + w / 2 : right - w / 2 })
      } else {
        // Corners scale the part as a whole, box and letters together, from the opposite corner.
        const ax = d.h.includes('w') ? right : left, ay = d.h.includes('n') ? bottom : top
        const f = Math.max(0.2, Math.min(4, Math.max(Math.abs(p.x - ax) / l.w, Math.abs(p.y - ay) / l.h)))
        const w = Math.min(1, l.w * f), hh = Math.min(0.6, l.h * f)
        next = withLayer(d.id, { w, h: hh, size: Math.round(l.size * f), x: d.h.includes('w') ? ax - w / 2 : ax + w / 2, y: d.h.includes('n') ? ay - hh / 2 : ay + hh / 2 })
      }
    }
    docRef.current = next
    setDoc(next)
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) {
      if ((e.target as HTMLElement).closest?.('[data-ctx]')) return
      const p = rel(e)
      if (!hitTest(doc, p.x, p.y)) select(null)
      return
    }
    drag.current = null
    setGuides({ x: false, y: false })
    if (d.moved && !same(d.start, docRef.current)) { lastKey.current = null; setPast((p) => [...p, d.start].slice(-80)); setFuture([]) }
  }
  const openTool = (t: Tool) => { setSel(null); setTool(t); setSheet(true) }
  const openE = (t: ETool) => { setEtool(t); setSheet(true) }
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).matches?.('input, textarea, select')) return
    if (e.key === 'Escape') { if (sheet && !wide) setSheet(false); else if (sel) select(null); return }
    if (!sel) return
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setLayer(sel, { visible: false }); select(null); return }
    if (e.key === 'Enter' && TEXT_LAYERS.includes(sel)) { e.preventDefault(); openE('edit'); return }
    const step = e.shiftKey ? 0.02 : 0.005
    const l = doc.layers.find((x) => x.id === sel)!
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (mv[e.key]) { e.preventDefault(); setLayer(sel, { x: l.x + mv[e.key][0], y: l.y + mv[e.key][1] }, `nudge:${sel}`) }
  }

  /* ---------- save / delete / campaign template ---------- */
  const save = async () => {
    if (!meta.name.trim()) { toast('צריך שם לעיצוב', 'err'); openTool('file'); return }
    setSaving(true)
    try {
      const m = await api.studio.save(c.id, { id: meta.id, version: meta.version, name: meta.name, document: docRef.current })
      setMeta({ id: m.id, version: m.version, name: m.name })
      setSaved(JSON.stringify([m.name, docRef.current]))
      onSaved(m)
      toast('העיצוב נשמר')
    } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false) }
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.matches?.('input, textarea')) return
      const k = e.key.toLowerCase()
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      if (k === 'y') { e.preventDefault(); redo() }
      if (k === 's') { e.preventDefault(); save() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })
  const remove = async () => {
    setSaving(true)
    try { await api.studio.remove(c.id, meta.id, meta.version); toast('העיצוב נמחק', 'info'); onClose() } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false); setDelOpen(false) }
  }
  const [pinning, setPinning] = useState(false)
  const pinTemplate = async () => {
    writeLayout(c.id, layoutOf(doc))
    if (!brand?.canEdit) { toast('הפריסה נשמרה במכשיר הזה. את הצבעים של הקמפיין קובע בעל הקמפיין.', 'info'); return }
    setPinning(true)
    try {
      const b = await api.studio.saveBrand(c.id, { schema: 1, theme: doc.theme, palette: { ...doc.palette }, fontId: null, numberFontId: null, logo: doc.logo, background: doc.background }, brand.version)
      onBrand({ brand: b.brand, version: b.version, canEdit: b.canEdit })
      toast('זו התבנית של הקמפיין עכשיו. כל פלייר חדש יתחיל ממנה.')
    } catch (e) { toast(studioError(e), 'err') } finally { setPinning(false) }
  }

  const layer = sel ? doc.layers.find((l) => l.id === sel) : undefined
  const fg = textColor(doc.palette.bg)
  const unavailable = draftErr === 'unavailable'
  const exit = () => (dirty ? setLeave(true) : onClose())
  const tool0 = TOOLS.find((t) => t.id === tool)!
  const etools = ETOOLS.filter((t) => !(t.text && sel === 'logo'))
  const campaignLook: StudioTheme = brand?.brand?.theme ?? doc.theme
  const isPinned = !!brand?.brand && brand.brand.theme === doc.theme && same(brand.brand.palette, doc.palette) && readLayout(c.id) === layoutOf(doc)

  /* selection box and its floating bar */
  const box = layer && layer.visible ? { left: (layer.x - layer.w / 2) * 100, top: (layer.y - layer.h / 2) * 100, width: layer.w * 100, height: layer.h * 100 } : null
  const ctxBelow = !!box && box.top < 14

  const panel: ReactNode = layer ? (
    <ElemPanel
      layer={layer} tool={etool} doc={doc} facts={facts} draft={draft} fg={fg}
      onText={setText} onLayer={setLayer} onLive={(p) => live(withLayer(layer.id, p))} onLiveEnd={liveEnd}
      onPick={(f) => pickImage('logo', f)} onClearLogo={() => commit({ ...docRef.current, logo: null })}
      onReset={() => setLayer(layer.id, layoutBox(layoutOf(doc), layer.id))}
    />
  ) : (
    <>
      {tool === 'templates' && (
        <TemplatesPanel doc={doc} facts={facts} bg={bgImg} logo={logoImg} fontTick={fontTick} campaignLook={campaignLook}
          onPick={(t) => commit(templateDoc(docRef.current, t))}
          pinned={isPinned} canPin={!!brand} pinning={pinning} canEdit={!!brand?.canEdit} onPin={pinTemplate} />
      )}
      {tool === 'ai' && <AiPanel doc={doc} facts={facts} bg={bgImg} logo={logoImg} fontTick={fontTick} campaignLook={campaignLook} onPick={(t) => commit(templateDoc(docRef.current, t))} />}
      {tool === 'text' && (
        <div className="cv-p">
          {EDITABLE.map((k) => (
            <div key={k} className="cv-field">
              <div className="cv-field__top">
                <label htmlFor={`cv-t-${k}`}>{LAYER_LABEL[k]}</label>
                <span className="num">{doc.content[k].length}/{TEXT_MAX[k]}</span>
                <Toggle checked={doc.layers.find((l) => l.id === k)!.visible} label={`${LAYER_LABEL[k]} מוצג`} onChange={(v) => setLayer(k, { visible: v })} />
              </div>
              {k === 'headline'
                ? <textarea id={`cv-t-${k}`} className="ui-textarea" rows={2} value={doc.content[k]} maxLength={TEXT_MAX[k]} onChange={(e) => setText(k, e.target.value)} />
                : <input id={`cv-t-${k}`} className="ui-input" value={doc.content[k]} maxLength={TEXT_MAX[k]} placeholder={k === 'badge' ? 'למשל: שבוע 2' : undefined} onChange={(e) => setText(k, e.target.value)} />}
            </div>
          ))}
          <FactsBox draft={draft} err={draftErr} onRefresh={loadDraft} />
        </div>
      )}
      {tool === 'colors' && (
        <div className="cv-p">
          <h3 className="cv-h">רקע</h3>
          <Swatches value={doc.palette.bg} colors={[...new Set([...Object.values(LOOKS).map((l) => l.bg), '#f5f3ed', '#e2f6f1'])]} label="צבע רקע"
            onPick={(v, k) => commit({ ...docRef.current, palette: { ...docRef.current.palette, bg: v }, layers: recolorText(docRef.current, v) }, k)} />
          <h3 className="cv-h">צבע הדגשה</h3>
          <p className="cv-hint">המספר והתגית נצבעים בו.</p>
          <Swatches value={doc.palette.accent} colors={[...new Set(Object.values(LOOKS).map((l) => l.accent))]} label="צבע הדגשה"
            onPick={(v, k) => commit({ ...docRef.current, palette: { ...docRef.current.palette, accent: v }, layers: docRef.current.layers.map((l) => (l.color.toLowerCase() === docRef.current.palette.accent.toLowerCase() ? { ...l, color: v } : l)) }, k)} />
        </div>
      )}
      {tool === 'images' && (
        <div className="cv-p">
          <ImageBox wide label="תמונת רקע" hint="התמונה נכנסת מתחת לשכבת צבע, כדי שהטקסט יהיה קריא." value={doc.background} onPick={(f) => pickImage('background', f)} onClear={() => commit({ ...docRef.current, background: null })} />
          <ImageBox label="לוגו" hint="PNG שקוף נראה הכי טוב." value={doc.logo} onPick={(f) => pickImage('logo', f)} onClear={() => commit({ ...docRef.current, logo: null })} />
        </div>
      )}
      {tool === 'size' && (
        <div className="cv-p">
          <div className="cv-formats">
            {FORMATS.map((f) => (
              <button key={f} type="button" aria-pressed={doc.format === f} onClick={() => commit({ ...docRef.current, format: f as StudioFormat })}>
                <span className={cx('cv-formats__box', `is-${f}`)} aria-hidden="true" />
                <b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small>
              </button>
            ))}
          </div>
          <p className="cv-hint">"סטטוס" מתאים לסטטוס ב-WhatsApp. הרכיבים שומרים על המקום היחסי שלהם.</p>
        </div>
      )}
      {tool === 'layers' && (
        <div className="cv-p">
          <ul className="cv-layers">
            {ORDER.map((id) => {
              const l = doc.layers.find((x) => x.id === id)!
              const empty = FACT_LAYERS.includes(id) ? !facts[id] : id === 'logo' ? !doc.logo : !doc.content[id as 'title']
              return (
                <li key={id} className={cx(!l.visible && 'is-off')}>
                  <button className="cv-layers__name" onClick={() => { select(id); if (!wide) setSheet(false) }}><b>{LAYER_LABEL[id]}</b><small>{empty ? 'ריק' : FACT_LAYERS.includes(id) ? 'מספר מהשרת' : l.visible ? 'מוצג' : 'מוסתר'}</small></button>
                  <IconBtn label={l.visible ? `הסתרת ${LAYER_LABEL[id]}` : `הצגת ${LAYER_LABEL[id]}`} onClick={() => setLayer(id, { visible: !l.visible })}>{l.visible ? <Eye /> : <EyeOff />}</IconBtn>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {tool === 'file' && (
        <div className="cv-p">
          <div className="cv-field">
            <div className="cv-field__top"><label htmlFor="cv-name">שם העיצוב</label></div>
            <input id="cv-name" className="ui-input" value={meta.name} maxLength={100} onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))} />
          </div>
          <p className="cv-hint">סוג הפלייר: {TYPE_LABEL[doc.type]}. העיצוב פרטי לכם, ונשמר בשרת עם גרסאות.</p>
          <div className="cv-row">
            <Btn variant="dark" busy={saving} onClick={save}><Check /> שמירה</Btn>
            {meta.version > 0 && <Btn variant="danger" onClick={() => setDelOpen(true)}><Trash2 /> מחיקת העיצוב</Btn>}
          </div>
        </div>
      )}
    </>
  )

  return (
    <div className="cv" role="dialog" aria-modal="true" aria-label={`עורך הפלייר: ${meta.name}`} onKeyDown={onKey}>
      <header className="cv__top">
        <IconBtn label="יציאה מהעורך" onClick={exit}><ArrowRight /></IconBtn>
        <button type="button" className="cv__name" onClick={() => openTool('file')} title="שם העיצוב">
          <b>{meta.name || 'בלי שם'}</b><small>{saving ? 'שומרים…' : dirty || meta.version === 0 ? 'לא נשמר' : 'נשמר'}</small>
        </button>
        <span className="cv__hist">
          <IconBtn label="ביטול פעולה" onClick={undo} disabled={!past.length}><Undo2 /></IconBtn>
          <IconBtn label="שחזור פעולה" onClick={redo} disabled={!future.length}><Redo2 /></IconBtn>
        </span>
        <Btn size="sm" variant="ghost" className="cv__save" busy={saving} onClick={save} disabled={!dirty && meta.version > 0}>{dirty || meta.version === 0 ? 'שמירה' : <><Check /> נשמר</>}</Btn>
        <Btn size="sm" variant="primary" onClick={() => setExportOpen(true)} disabled={!draft}><Share2 /> <span className="cv__sharet">שיתוף</span></Btn>
      </header>

      {draftErr && (
        <div className="cv__note">
          {unavailable
            ? <Banner tone="warn">פלייר מסוג "{TYPE_LABEL[doc.type]}" לא זמין בשלב הזה של הקמפיין, ולכן אין לו מספרים. אפשר לערוך ולשמור, אבל לא לשתף.</Banner>
            : <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={loadDraft}><RefreshCw /> לנסות שוב</Btn>}>{draftErr}</Banner>}
        </div>
      )}

      <div className="cv__body">
        {wide && (
          <nav className="cv__rail" aria-label="כלים">
            {TOOLS.map(({ id, label, icon: I }) => (
              <button key={id} type="button" aria-pressed={!sel && tool === id} onClick={() => openTool(id)}><I aria-hidden="true" /><span>{label}</span></button>
            ))}
          </nav>
        )}

        <section className={cx('cv__panel', !wide && sheet && 'is-open')} aria-label={layer ? LAYER_LABEL[layer.id] : tool0.label} hidden={!wide && !sheet}>
          <div className="cv__ph">
            {!wide && <span className="cv__grip" aria-hidden="true" />}
            <h2>{layer ? LAYER_LABEL[layer.id] : tool0.label}</h2>
            {layer && wide && <IconBtn label="ביטול הבחירה" onClick={() => select(null)}><X /></IconBtn>}
            {!wide && <IconBtn label="סיום" onClick={() => setSheet(false)}><Check /></IconBtn>}
          </div>
          {layer && wide && (
            <div className="cv-etabs" role="tablist" aria-label="כלי הרכיב">
              {etools.map(({ id, label, icon: I }) => <button key={id} role="tab" aria-selected={etool === id} onClick={() => setEtool(id)}><I aria-hidden="true" />{label}</button>)}
            </div>
          )}
          <div className="cv__pb">{panel}</div>
        </section>

        <div ref={wrap} className="cv__stage" onPointerDown={(e) => { if (e.target === e.currentTarget) select(null) }}>
          <div ref={frame} className={cx('cv__frame', sel && 'has-sel')} style={{ width: fw, height: (fw * H) / W }} dir="ltr" tabIndex={0}
            aria-label="הפלייר. לחיצה בוחרת רכיב, גרירה מזיזה, הידיות משנות גודל, חיצים מזיזים את הרכיב הנבחר, Delete מסתיר אותו"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setGuides({ x: false, y: false }) }}
            onDoubleClick={(e) => { const p = rel(e); const id = hitTest(doc, p.x, p.y) as LayerId | null; if (id && TEXT_LAYERS.includes(id)) { select(id); openE('edit') } }}>
            <canvas ref={canvas} role="img" aria-label={`פלייר: ${doc.content.headline}`} />
            {guides.x && <span className="cv__guide is-x" aria-hidden="true" />}
            {guides.y && <span className="cv__guide is-y" aria-hidden="true" />}
            {box && layer && (
              <span className="cv__sel" style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }}>
                {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                {layer.id !== 'logo' && (['w', 'e'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                <span className={cx('cv__ctx', ctxBelow && 'is-below')} data-ctx="1" dir="rtl">
                  {TEXT_LAYERS.includes(layer.id) && <button type="button" onClick={() => openE('edit')}><Pencil /> עריכה</button>}
                  <button type="button" aria-label="מרכוז לרוחב" title="מרכוז לרוחב" onClick={() => setLayer(layer.id, { x: 0.5 })}><AlignCenterHorizontal /></button>
                  <button type="button" aria-label="החזרה למקום של התבנית" title="החזרה למקום של התבנית" onClick={() => setLayer(layer.id, layoutBox(layoutOf(doc), layer.id))}><RotateCcw /></button>
                  <button type="button" aria-label="הסתרה" title="הסתרה" onClick={() => { setLayer(layer.id, { visible: false }); select(null) }}><EyeOff /></button>
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {!wide && (
        <nav className="cv__bar" aria-label={layer ? `כלים ל${LAYER_LABEL[layer.id]}` : 'כלים'}>
          {layer && <button type="button" className="cv__done" onClick={() => select(null)} aria-label="ביטול הבחירה"><X /></button>}
          {layer
            ? etools.map(({ id, label, icon: I }) => <button key={id} type="button" aria-pressed={sheet && etool === id} onClick={() => openE(id)}><I aria-hidden="true" /><span>{label}</span></button>)
            : TOOLS.map(({ id, label, icon: I }) => <button key={id} type="button" aria-pressed={sheet && tool === id} onClick={() => openTool(id)}><I aria-hidden="true" /><span>{label}</span></button>)}
        </nav>
      )}

      <Modal open={leave} onClose={() => setLeave(false)} title="לצאת בלי לשמור?" sub="השינויים האחרונים לא נשמרו בשרת."
        foot={<><Btn variant="ghost" onClick={() => { setLeave(false); onClose() }}>יציאה בלי שמירה</Btn><Btn variant="dark" busy={saving} onClick={async () => { await save(); setLeave(false) }}>שמירה</Btn></>} />
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="למחוק את העיצוב?" sub={`"${meta.name}" יימחק לגמרי, כולל הגרסאות הקודמות שלו.`}
        foot={<><Btn variant="ghost" onClick={() => setDelOpen(false)}>ביטול</Btn><Btn variant="danger" busy={saving} onClick={remove}><Trash2 /> מחיקה</Btn></>} />
      {exportOpen && <ExportSheet doc={doc} name={meta.name} onClose={() => setExportOpen(false)} />}
    </div>
  )
}

/** Text that was in the old readable colour follows the new background. */
function recolorText(d: FlyerDoc, bg: string) {
  const oldFg = textColor(d.palette.bg).toLowerCase(), nextFg = textColor(bg)
  return d.layers.map((l) => (l.color.toLowerCase() === oldFg ? { ...l, color: nextFg } : l))
}

/* ---------- panels ---------- */
type ThumbArgs = { facts: Record<string, unknown>; bg: HTMLImageElement | null; logo: HTMLImageElement | null; fontTick: number }
function TemplatesPanel({ doc, facts, bg, logo, fontTick, campaignLook, onPick, pinned, canPin, canEdit, pinning, onPin }: ThumbArgs & {
  doc: FlyerDoc; campaignLook: StudioTheme; onPick: (t: Template) => void; pinned: boolean; canPin: boolean; canEdit: boolean; pinning: boolean; onPin: () => void
}) {
  const layout = layoutOf(doc)
  return (
    <div className="cv-p">
      <h3 className="cv-h">סגנון</h3>
      <div className="cv-tpls">
        {lookOrder(campaignLook).map((look) => {
          const t = { look, layout }
          return (
            <button key={look} type="button" className="cv-tpl" aria-pressed={doc.theme === look} onClick={() => onPick(t)}>
              <Thumb doc={templateDoc(doc, t)} facts={facts} bg={bg} logo={logo} fontTick={fontTick} width={150} />
              <span>{LOOKS[look].label}{look === campaignLook && <em>הקמפיין</em>}</span>
            </button>
          )
        })}
      </div>
      <h3 className="cv-h">פריסה</h3>
      <div className="cv-tpls">
        {LAYOUTS.map((l) => {
          const t = { look: doc.theme, layout: l }
          return (
            <button key={l} type="button" className="cv-tpl" aria-pressed={sameTemplate(doc, t)} onClick={() => onPick(t)} title={LAYOUT_LABEL[l].d}>
              <Thumb doc={templateDoc(doc, t)} facts={facts} bg={bg} logo={logo} fontTick={fontTick} width={150} />
              <span>{LAYOUT_LABEL[l].t}</span>
            </button>
          )
        })}
      </div>
      {canPin && (
        <div className="cv-pin">
          <div><b>{pinned ? 'זו התבנית של הקמפיין' : 'לרוץ עם העיצוב הזה?'}</b><small>{canEdit ? 'כל פלייר חדש בקמפיין יתחיל בסגנון ובפריסה האלה. אפשר לשנות בכל רגע.' : 'את התבנית של הקמפיין קובע בעל הקמפיין. אפשר לשמור את הפריסה במכשיר הזה.'}</small></div>
          <Btn size="sm" variant={pinned ? 'ghost' : 'dark'} busy={pinning} disabled={pinned} onClick={onPin}><Pin /> {pinned ? 'קבועה' : 'לקבוע לקמפיין'}</Btn>
        </div>
      )}
    </div>
  )
}

/**
 * AI designer. No AI provider is connected (that is a paid, live service and waits for the owner's approval), so the
 * request is matched by its words to the studio's own templates, and the screen says so. Nothing here costs money.
 */
const AI_DESIGNER_LIVE = false
const AI_EXAMPLES = ['חגיגי ושמח, המספר בגדול', 'יוקרתי ומכובד', 'נקי ופשוט', 'לילה עם כוכבים', 'כמו כתבה, מיושר לימין']
function AiPanel({ doc, facts, bg, logo, fontTick, campaignLook, onPick }: ThumbArgs & { doc: FlyerDoc; campaignLook: StudioTheme; onPick: (t: Template) => void }) {
  const [q, setQ] = useState('')
  const [out, setOut] = useState<Template[] | null>(null)
  const go = (text = q) => setOut(suggestTemplates(text, campaignLook))
  return (
    <div className="cv-p">
      <div className="cv-ai">
        <label htmlFor="cv-ai-q" className="cv-h">איזה פלייר בא לכם?</label>
        <textarea id="cv-ai-q" className="ui-textarea" rows={2} maxLength={200} value={q} placeholder="למשל: חגיגי לסוף היום, עם המספר בגדול" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go() } }} />
        <div className="cv-chips">{AI_EXAMPLES.map((x) => <button key={x} type="button" onClick={() => { setQ(x); go(x) }}>{x}</button>)}</div>
        <Btn variant="dark" onClick={() => go()}><WandSparkles /> הצעות לעיצוב</Btn>
      </div>
      {!AI_DESIGNER_LIVE && <p className="cv-hint">מעצב ה-AI עוד לא מחובר, כי הוא שירות בתשלום שמחכה לאישור. בינתיים ההצעות נבחרות לפי המילים שכתבתם מתוך התבניות של GiveMitz, בלי עלות.</p>}
      {out && (
        <div className="cv-tpls">
          {out.map((t, i) => (
            <button key={`${t.look}-${t.layout}-${i}`} type="button" className="cv-tpl" aria-pressed={sameTemplate(doc, t)} onClick={() => onPick(t)}>
              <Thumb doc={templateDoc(doc, t)} facts={facts} bg={bg} logo={logo} fontTick={fontTick} width={150} />
              <span>{LOOKS[t.look].label} · {LAYOUT_LABEL[t.layout].t}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function FactsBox({ draft, err, onRefresh }: { draft: FlyerDraft | null; err: string | null; onRefresh: () => void }) {
  return (
    <div className="cv-facts">
      <div className="cv-facts__h"><b>מספרים מהשרת</b><button type="button" onClick={onRefresh}><RefreshCw /> רענון</button></div>
      {!draft && !err && <><Skel h={40} /><Skel h={40} /></>}
      {draft && (draft.metrics.length
        ? <ul>{draft.metrics.map((m, i) => <li key={i}><b className="num" dir="ltr">{m.value}</b><span>{m.label}</span></li>)}</ul>
        : <p className="cv-hint">לסוג הזה אין מספרים. הפלייר מציג רק טקסט.</p>)}
      {draft && <p className="cv-hint">נכון לשעה {timeHe(draft.asOf)}. רק דיווחים מאושרים נספרים, והמספרים נקראים שוב לפני כל שיתוף.{draft.groupScoped ? ' הנתונים של הקבוצה שלכם בלבד, וזה כתוב על הפלייר.' : ''}</p>}
    </div>
  )
}

function ElemPanel({ layer, tool, doc, facts, draft, fg, onText, onLayer, onLive, onLiveEnd, onPick, onClearLogo, onReset }: {
  layer: StudioLayer; tool: ETool; doc: FlyerDoc; facts: Record<string, unknown>; draft: FlyerDraft | null; fg: string
  onText: (k: (typeof EDITABLE)[number], v: string) => void; onLayer: (id: LayerId, p: Partial<StudioLayer>, key?: string) => void
  onLive: (p: Partial<StudioLayer>) => void; onLiveEnd: () => void; onPick: (f?: File) => void; onClearLogo: () => void; onReset: () => void
}) {
  const id = layer.id
  const isText = TEXT_LAYERS.includes(id), isFact = FACT_LAYERS.includes(id)
  const t = id === 'logo' && tool !== 'position' ? 'edit' : tool
  return (
    <div className="cv-p">
      {t === 'edit' && <>
        {isText && (id === 'headline'
          ? <textarea className="ui-textarea" aria-label={LAYER_LABEL[id]} rows={3} autoFocus value={doc.content.headline} maxLength={TEXT_MAX.headline} onChange={(e) => onText('headline', e.target.value)} />
          : <input className="ui-input" aria-label={LAYER_LABEL[id]} autoFocus value={doc.content[id as 'title']} maxLength={TEXT_MAX[id as 'title']} onChange={(e) => onText(id as 'title', e.target.value)} />)}
        {isText && <p className="cv-hint num">{doc.content[id as 'title'].length}/{TEXT_MAX[id as 'title']}</p>}
        {isFact && <><div className="cv-fact"><b className="num" dir="ltr">{String(facts[id] ?? '—')}</b><span>{draft ? `מהשרת, נכון לשעה ${timeHe(draft.asOf)}` : 'נטען…'}</span></div><p className="cv-hint">המספר מגיע מהשרת ומתעדכן לבד, ולכן אי אפשר להקליד אותו. אפשר לשנות גודל, צבע ומקום.</p></>}
        {id === 'logo' && <ImageBox label="לוגו" value={doc.logo} onPick={onPick} onClear={onClearLogo} />}
      </>}
      {t === 'font' && <>
        <Stepper label="גודל האות" value={layer.size} min={18} max={360} onLive={(v) => onLive({ size: v })} onEnd={onLiveEnd} onStep={(v) => onLayer(id, { size: v }, `size:${id}`)} />
        <p className="cv-hint">טקסט ארוך מוקטן לבד כדי להיכנס בתיבה. לתיבה גדולה יותר גוררים את הידיות בפלייר.</p>
      </>}
      {t === 'color' && <Swatches label="צבע" value={layer.color} colors={[...new Set([doc.palette.accent, fg, '#ffffff', '#1f2530', ...Object.values(LOOKS).map((l) => l.accent)])]} onPick={(v, k) => onLayer(id, { color: v }, k)} />}
      {t === 'format' && <>
        <h3 className="cv-h">עובי</h3>
        <div className="cv-seg" role="group" aria-label="עובי">
          {([[400, 'רגיל'], [700, 'בולט'], [900, 'כבד']] as const).map(([w, l]) => <button key={w} type="button" aria-pressed={layer.weight === w} style={{ fontWeight: w }} onClick={() => onLayer(id, { weight: w })}>{l}</button>)}
        </div>
        <h3 className="cv-h">יישור</h3>
        <div className="cv-seg" role="group" aria-label="יישור הטקסט">
          {([['right', AlignRight, 'ימין'], ['center', AlignCenter, 'מרכז'], ['left', AlignLeft, 'שמאל']] as const).map(([a, I, l]) => <button key={a} type="button" aria-pressed={layer.align === a} aria-label={`יישור ל${l}`} onClick={() => onLayer(id, { align: a })}><I /></button>)}
        </div>
      </>}
      {t === 'position' && <>
        <h3 className="cv-h">יישור לעמוד</h3>
        <div className="cv-grid3">
          {([
            ['ימין', AlignEndVertical, { x: 1 - layer.w / 2 }], ['מרכז', AlignCenterVertical, { x: 0.5 }], ['שמאל', AlignStartVertical, { x: layer.w / 2 }],
            ['למעלה', AlignStartHorizontal, { y: layer.h / 2 }], ['באמצע', AlignCenterHorizontal, { y: 0.5 }], ['למטה', AlignEndHorizontal, { y: 1 - layer.h / 2 }],
          ] as const).map(([l, I, p]) => <button key={l} type="button" onClick={() => onLayer(id, p)}><I aria-hidden="true" />{l}</button>)}
        </div>
        <Stepper label="רוחב" suffix="%" value={Math.round(layer.w * 100)} min={8} max={100} onLive={(v) => onLive({ w: v / 100 })} onEnd={onLiveEnd} onStep={(v) => onLayer(id, { w: v / 100 }, `w:${id}`)} />
        <div className="cv-row">
          <Btn size="sm" variant="ghost" onClick={onReset}><RotateCcw /> למקום של התבנית</Btn>
          <Btn size="sm" variant="ghost" onClick={() => onLayer(id, { visible: !layer.visible })}>{layer.visible ? <><EyeOff /> הסתרה</> : <><Eye /> הצגה</>}</Btn>
        </div>
      </>}
    </div>
  )
}

/* ---------- small controls ---------- */
function Stepper({ label, value, min, max, onLive, onEnd, onStep, suffix = '' }: { label: string; value: number; min: number; max: number; onLive: (v: number) => void; onEnd: () => void; onStep: (v: number) => void; suffix?: string }) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v))
  const step = max > 120 ? 4 : 2
  return (
    <div className="cv-step">
      <span className="cv-h">{label}</span>
      <div className="cv-step__row">
        <input type="range" aria-label={label} min={min} max={max} value={value} onChange={(e) => onLive(Number(e.target.value))} onPointerUp={onEnd} onKeyUp={onEnd} onBlur={onEnd} onTouchEnd={onEnd} />
        <span className="cv-step__box">
          <button type="button" aria-label={`הקטנת ${label}`} onClick={() => onStep(clamp(value - step))}><Minus /></button>
          <b className="num" dir="ltr">{value}{suffix}</b>
          <button type="button" aria-label={`הגדלת ${label}`} onClick={() => onStep(clamp(value + step))}><Plus /></button>
        </span>
      </div>
    </div>
  )
}
function Swatches({ label, value, colors, onPick }: { label: string; value: string; colors: string[]; onPick: (v: string, key?: string) => void }) {
  return (
    <div className="cv-sw" role="group" aria-label={label}>
      <label className="cv-sw__pick" title="צבע אחר"><input type="color" aria-label={`${label}: צבע אחר`} value={value} onChange={(e) => onPick(e.target.value, `pick:${label}`)} /><Plus aria-hidden="true" /></label>
      {colors.map((col) => <button key={col} type="button" style={{ background: col }} aria-label={col} title={col} aria-pressed={value.toLowerCase() === col.toLowerCase()} onClick={() => onPick(col)} />)}
    </div>
  )
}
function ImageBox({ label, hint, value, onPick, onClear, wide }: { label: string; hint?: string; value: string | null; onPick: (f?: File) => void; onClear: () => void; wide?: boolean }) {
  return (
    <div className="cv-field">
      <div className="cv-field__top"><span className="cv-h">{label}</span></div>
      <div className={`img ${wide ? 'img--wide' : ''}`}>
        {value ? <img src={value} alt="" /> : <ImagePlus aria-hidden="true" />}
        <label className="img__btn">{value ? 'החלפה' : 'העלאה'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = '' }} /></label>
        {value && <button type="button" className="img__rm" aria-label={`הסרת ${label}`} onClick={onClear}><X /></button>}
      </div>
      {hint && <p className="cv-hint">{hint}</p>}
    </div>
  )
}
