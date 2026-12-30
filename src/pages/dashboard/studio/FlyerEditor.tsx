/**
 * Flyer editor, full screen, in the way people already know from design apps: the flyer in the middle, tools in a
 * bar (bottom on a phone, side on a computer), and a sheet for each tool. Every part of the flyer is a layer: tap it
 * to select, drag to move, corner handles to resize, the round handle to rotate. Add text, shapes, stickers and
 * pictures; change fonts, colours, effects and transparency; reorder and lock layers.
 *
 * The design is an S47 "pro" document (schema 2). Numbers on the flyer are server facts, read fresh for display and
 * again right before export; they are never typed in or saved. Where the server does not take schema 2 yet, saving
 * keeps the schema-1 base (the template parts) and the editor says so before it saves.
 */
import './editor.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround, ArrowDown, ArrowRight, ArrowUp, BringToFront, Check, Circle, ClipboardPaste, Copy, Droplet, Eye, EyeOff, FileText, History, Image as ImageIcon, ImagePlus, Grid3x3, Keyboard, Layers, LayoutTemplate, Lock, Maximize,
  LockOpen, Minus, Paintbrush, Palette, PenLine, Pencil, Pin, Plus, QrCode, Redo2, RefreshCw, RotateCcw, RotateCw, Scaling, SendToBack, Shapes, Share2, Sparkles, Square, SquareDashedMousePointer, Trash2, Type,
  Undo2, Unlock, WandSparkles, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { hebrewOr } from '../../../lib/errors'
import { formats, factsFor, validateDocument } from 'gm/studio/editor-model.mjs'
import { decodeImage, importImage } from 'gm/studio/editor-render.mjs'
import { resolveColor, sizeEstimate, validatePro } from 'gm/studio/pro-model.mjs'
import { contrast, textColor } from 'gm/studio/brand-model.mjs'
import { api } from '../../../api'
import type { ColorRef, FlyerDoc, FlyerDraft, ProDoc, ProLayer, ProShadow, ProShape, ProText, StudioBrand, StudioDoc, StudioDocMeta, StudioFont, StudioFormat, StudioTheme, TemplateMeta } from '../../../domain/studio'
import { EDITABLE, FORMATS, FORMAT_LABEL, LAYER_LABEL, TEXT_MAX, TYPE_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Modal, Seg, Skel, SubTabs, Toggle, cx, useToast } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { LOOKS, applyLook } from './render'
import { BACKDROPS, renderBackdrop } from './backgrounds'
import { LAYOUTS, LAYOUT_LABEL, applyLayout, layoutOf, lookOrder, readLayout, suggestTemplates, writeLayout, type Template } from './layouts'
import { compose, hasExtras, image, newId, recompose, shape, syncBase, text, type Has } from './compose'
import { familyOf, paintPro, type ProResources } from './proRender'
import { BACKDROP, isContent, isFact, isFree, layerName, moveLayer, patchLayer, removeLayer } from './proEdit'
import { boxInk, freeSide, hitAt, inkOf, onLayer, scaled, sized, snapSeen, widened, type Box, type InkOf } from './ink'
import { COMBOS, align, applyStyle, boxAround, boxOf, canTakeStyle, combo, copyOf, distribute, layersIn, moveMany, paste, pickable, removeMany, styleOf, usedColors, type Clip, type ComboId, type Edge, type Style } from './multi'
import { ProThumb } from './Thumb'
import { clearAutosave, writeAutosave } from './autosave'
import { qrDataUrl } from './qr'
import { applyDesign, designsFor, picturesOf, reformat, withoutDesign, type Design } from './designs'
import { DesignShelf, type Ghost } from './DesignShelf'
import { blankPage, fromTemplate, isQr } from './ownTemplates'
import { SaveTemplate, TemplateCards, TemplateMaker, useTemplates, type Templates } from './TemplateShelf'
import { PALETTES } from './pairs'
import { TextBar, TypeOver } from './TextTools'
import './texttools.css'
import { thicknesses, fontMeta, nearestWeight, weightChoices, weightOf, type Weight } from '../../../domain/studioFonts'
import { link } from '../../../lib/router'
import { ExportSheet } from './ExportSheet'
import { HistorySheet } from './HistorySheet'
import { historyFor } from './history'
import { lineFonts, loadFlyerFace, loadLineFaces } from './fonts'
import { FontPicker, PairShelf, type FontPeek } from './FontPicker'
import { ArtShelf, artUrl } from './ArtShelf'
import type { Art } from './ArtShelf'
import { FLYER_FONT, isCode, loadFlyerFont, studioError, timeHe } from './util'

type Meta = { id: string; version: number; name: string }
type Tool = 'templates' | 'ai' | 'text' | 'elements' | 'images' | 'colors' | 'fonts' | 'size' | 'layers' | 'file'
type ETool = 'edit' | 'font' | 'size' | 'color' | 'format' | 'effects' | 'fill' | 'stroke' | 'fit' | 'opacity' | 'position'
type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'w' | 'e' | 'rot'

const TOOLS: { id: Tool; label: string; icon: LucideIcon }[] = [
  { id: 'templates', label: 'תבניות', icon: LayoutTemplate },
  { id: 'ai', label: 'מעצב AI', icon: WandSparkles },
  { id: 'text', label: 'טקסט', icon: Type },
  { id: 'elements', label: 'אלמנטים', icon: Shapes },
  { id: 'images', label: 'תמונות', icon: ImageIcon },
  { id: 'colors', label: 'צבעים', icon: Palette },
  { id: 'fonts', label: 'גופנים', icon: PenLine },
  { id: 'size', label: 'גודל', icon: Scaling },
  { id: 'layers', label: 'שכבות', icon: Layers },
  { id: 'file', label: 'קובץ', icon: FileText },
]
const ET: Record<ETool, { label: string; icon: LucideIcon }> = {
  edit: { label: 'עריכה', icon: Pencil }, font: { label: 'גופן', icon: PenLine }, size: { label: 'גודל', icon: Type }, color: { label: 'צבע', icon: Palette },
  format: { label: 'פורמט', icon: AlignCenter }, effects: { label: 'אפקטים', icon: Sparkles }, fill: { label: 'מילוי', icon: Droplet }, stroke: { label: 'קו', icon: Square },
  fit: { label: 'התאמה', icon: Scaling }, opacity: { label: 'שקיפות', icon: Circle }, position: { label: 'מיקום', icon: AlignCenterHorizontal },
}
const etoolsFor = (l: ProLayer | undefined): ETool[] => !l ? [] : l.kind === 'text'
  ? [...(isFact(l) ? [] : ['edit' as ETool]), 'font', 'size', 'color', 'format', 'effects', 'opacity', 'position']
  : l.kind === 'shape' ? ['fill', 'stroke', 'opacity', 'position'] : ['edit', 'fit', 'opacity', 'position']
const STICKERS: [string, string[]][] = [
  ['חגיגה', ['🎉', '🥳', '🎊', '🎈', '✨', '⭐', '🌟', '🏆', '🥇', '💯', '🔥', '🎯']],
  ['תודה ולב', ['❤️', '🧡', '💛', '💚', '💙', '💜', '🙏', '👏', '🤝', '😊', '🤗', '💪']],
  ['חגים ומסורת', ['🕎', '🕯️', '✡️', '📜', '📖', '🍷', '🍎', '🍯', '🌙', '🕍', '🎭', '🇮🇱']],
  ['מבצע ועשייה', ['📣', '📌', '✅', '🎁', '📦', '🧹', '🌱', '♻️', '🍲', '🧸', '📚', '🍕']],
  ['סימנים', ['⬅️', '➡️', '⬆️', '⬇️', '✔️', '❗', '❓', '💡', '⏰', '📅', '📍', '🔔']],
]
const CLEAR = { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 }
const isClear = (g: ProShape['gradient']) => !!g && g.fromOpacity === 0 && g.toOpacity === 0
/** Background in a colour blend: one locked full-size layer right above the background picture, kept by the colours tool. */
const BG_GRAD = 'u-bggrad'
const BG_PRESETS: { id: string; label: string; g: NonNullable<ProShape['gradient']> }[] = [
  { id: 'corner', label: 'זוהר מהפינה', g: { from: '@accent', to: '@accent', angle: 135, fromOpacity: 0, toOpacity: 0.6 } },
  { id: 'bottom', label: 'מלמטה', g: { from: '@accent', to: '@accent', angle: 90, fromOpacity: 0, toOpacity: 0.7 } },
  { id: 'dark', label: 'כהה למטה', g: { from: '#000000', to: '#000000', angle: 90, fromOpacity: 0, toOpacity: 0.55 } },
  { id: 'light', label: 'אור למעלה', g: { from: '#ffffff', to: '#ffffff', angle: 90, fromOpacity: 0.35, toOpacity: 0 } },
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
const hasOf = (facts: Record<string, unknown>): Has => ({ value: !!facts.value, unit: !!facts.unit, second: !!facts.second, third: !!facts.third })
const asPro = (d: StudioDoc, has?: Has): ProDoc => (d.schema === 2 ? d : compose(d, has))
const removeUnused = (d: ProDoc): ProDoc => ({ ...d, assets: d.assets.filter((a) => d.scene.some((l) => l.kind === 'image' && l.source === a.id)) })

export function FlyerEditor({ initial, brand, onBrand, onClose, onSaved }: {
  initial: { meta: Meta; doc: StudioDoc }
  brand: BrandState | null
  onBrand: (b: BrandState) => void
  onClose: () => void
  onSaved: (m: StudioDocMeta) => void
}) {
  const { c } = useDash()
  const toast = useToast()
  const wide = useWide()
  const proSave = api.studio.features(c.id).proSave
  const start = useMemo(() => asPro(initial.doc), [initial.doc])
  const [doc, setDoc] = useState<ProDoc>(start)
  const [meta, setMeta] = useState<Meta>(initial.meta)
  const [saved, setSaved] = useState(() => (initial.meta.version > 0 ? JSON.stringify([initial.meta.name, start]) : ''))
  const [past, setPast] = useState<ProDoc[]>([])
  const [future, setFuture] = useState<ProDoc[]>([])
  const [sel, setSel] = useState<string | null>(null)
  // Several layers picked together (editor only: the saved design has no groups).
  const [group, setGroup] = useState<string[]>([])
  const [addMode, setAddMode] = useState(false)
  const [styleClip, setStyleClip] = useState<Style | null>(null)
  const clip = useRef<Clip | null>(null)
  const [marq, setMarq] = useState<Box | null>(null)
  const [keysOpen, setKeysOpen] = useState(false)
  const [grid, setGrid] = useState(false)
  /** A design or colours under the pointer: drawn on the stage only. */
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [typing, setTyping] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('templates')
  const [etool, setEtool] = useState<ETool>('edit')
  const [sheet, setSheet] = useState(false)
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [draftErr, setDraftErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [baseOnly, setBaseOnly] = useState(false)
  const dirty = JSON.stringify([meta.name, doc]) !== saved

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  // An unsaved copy on this device, so a reload or a closed tab does not lose the work.
  useEffect(() => {
    if (!dirty) { clearAutosave(c.id, meta.id); return }
    const t = setTimeout(() => writeAutosave(c.id, { at: new Date().toISOString(), meta, doc }), 800)
    return () => clearTimeout(t)
  }, [dirty, doc, meta, c.id])
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  /* ---------- history ---------- */
  const docRef = useRef(doc)
  docRef.current = doc
  // Typing in one field (or nudging with arrows) within a moment is one undo step, not one per key.
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  const commit = useCallback((next: ProDoc, key?: string) => {
    const cur = docRef.current
    if (same(cur, next)) return
    const now = Date.now(), joined = !!key && lastKey.current?.key === key && now - lastKey.current.at < 1200
    lastKey.current = key ? { key, at: now } : null
    if (!joined) { setPast((p) => [...p, cur].slice(-80)); setFuture([]) }
    docRef.current = next
    setDoc(next)
  }, [])
  // Live while a slider or handle moves; one undo step when it is released.
  const liveStart = useRef<ProDoc | null>(null)
  const live = (next: ProDoc) => { liveStart.current ??= docRef.current; docRef.current = next; setDoc(next) }
  const liveEnd = () => {
    const s = liveStart.current
    liveStart.current = null
    if (s && !same(s, docRef.current)) { lastKey.current = null; setPast((p) => [...p, s].slice(-80)); setFuture([]) }
  }
  const undo = () => { if (!past.length) return; lastKey.current = null; setFuture((f) => [doc, ...f]); setDoc(past[past.length - 1]); setPast((p) => p.slice(0, -1)) }
  const redo = () => { if (!future.length) return; lastKey.current = null; setPast((p) => [...p, doc]); setDoc(future[0]); setFuture((f) => f.slice(1)) }
  const setL = (id: string, p: Partial<ProLayer>, key?: string) => commit(patchLayer(docRef.current, id, p), key)
  const liveL = (id: string, p: Partial<ProLayer>) => live(patchLayer(docRef.current, id, p))
  const setBase = (b: Partial<FlyerDoc>, key?: string) => commit({ ...docRef.current, base: { ...docRef.current.base, ...b } }, key)
  const setText = (k: (typeof EDITABLE)[number], v: string) => setBase({ content: { ...docRef.current.base.content, [k]: v.slice(0, TEXT_MAX[k]) } }, `text:${k}`)

  /* ---------- facts (server) ---------- */
  const loadDraft = useCallback(async () => {
    setDraftErr(null)
    try { setDraft(await api.studio.draft(c.id, doc.base.type)) } catch (e) { setDraft(null); setDraftErr(isCode(e, 'MESSAGE_UNAVAILABLE') ? 'unavailable' : studioError(e)) }
  }, [c.id, doc.base.type])
  useEffect(() => { loadDraft() }, [loadDraft])
  const facts = useMemo(() => (draft ? factsFor({ metrics: draft.metrics, group_scoped: draft.groupScoped }) : {}), [draft])
  const has = useMemo(() => hasOf(facts), [facts])
  // A design that opened from schema 1 gets the ornaments for the numbers this flyer really has, until the first edit.
  const fitted = useRef(initial.doc.schema === 2)
  useEffect(() => {
    if (!draft || fitted.current) return
    fitted.current = true
    if (past.length) return
    const n = compose(docRef.current.base, has)
    docRef.current = n
    setDoc(n)
    if (initial.meta.version > 0) setSaved(JSON.stringify([initial.meta.name, n]))
  }, [draft, has, past.length, initial.meta.version, initial.meta.name])

  /* ---------- fonts ---------- */
  const [fonts, setFonts] = useState<StudioFont[]>([])
  useEffect(() => { let on = true; api.studio.fonts(c.id).then((f) => on && setFonts(f), () => {}); return () => { on = false } }, [c.id])
  const [fam, setFam] = useState({ font: FLYER_FONT, numberFont: FLYER_FONT, tick: 0 })
  // A face under the pointer in the font list: drawn on the flyer only, never written to the design.
  const [peek, setPeek] = useState<FontPeek | null>(null)
  const textFont = peek?.fontId !== undefined ? peek.fontId : doc.base.fontId
  const numFont = peek?.numberFontId !== undefined ? peek.numberFontId : doc.base.numberFontId
  const ownFonts = lineFonts(peek ? inFont(doc, peek, fonts) : doc).join()
  useEffect(() => {
    let on = true
    const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
    Promise.all([loadFlyerFont(), loadFlyerFace(byId(textFont)), loadFlyerFace(byId(numFont)), loadLineFaces(ownFonts ? ownFonts.split(',') : [], fonts)]).then(([, font, numberFont]) => on && setFam((x) => ({ font, numberFont, tick: x.tick + 1 })))
    return () => { on = false }
  }, [fonts, textFont, numFont, ownFonts])

  /* ---------- images ---------- */
  const imgKey = [doc.base.background?.length, doc.base.logo?.length, ...doc.assets.map((a) => `${a.id}:${a.data.length}`)].join('|')
  const [imgs, setImgs] = useState<Record<string, HTMLImageElement | null>>({})
  useEffect(() => {
    let on = true
    const d = docRef.current
    const list: [string, string | null][] = [['background', d.base.background], ['logo', d.base.logo], ...d.assets.map((a) => [a.id, a.data] as [string, string])]
    Promise.all(list.map(([k, v]) => decodeImage(v).then((i) => [k, i] as const, () => [k, null] as const))).then((r) => on && setImgs(Object.fromEntries(r)))
    return () => { on = false }
  }, [imgKey])
  const res: ProResources = useMemo(() => ({ font: fam.font, numberFont: fam.numberFont, imgs }), [fam, imgs])

  /* ---------- stage ---------- */
  const [W, H] = formats[doc.base.format]
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 360, h: 480 })
  useEffect(() => {
    const el = wrap.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pad = wide ? 56 : 26
  // Room above the flyer for the bar of the chosen element, so it never covers the design.
  const padY = wide ? 58 : sheet ? 20 : 54
  const fit = Math.max(160, Math.min(area.w - pad * 2, ((area.h - padY * 2) * W) / H))
  // Zoom on a computer: 1 is "fit to the screen"; the stage scrolls when the flyer is bigger than it.
  const [zoom, setZoom] = useState(1)
  const z = zoom
  const fw = fit * z
  const zoomBy = useCallback((f: number) => setZoom((v) => Math.max(0.5, Math.min(4, f === 0 ? 1 : v * f))), [])
  useEffect(() => {
    const el = wrap.current
    if (!el || !wide) return
    const h = (e: WheelEvent) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1) }
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [wide, zoomBy])
  useEffect(() => {
    if (!canvas.current) return
    const scale = Math.min(1, Math.max(0.3, (fw * (window.devicePixelRatio || 1)) / W))
    // What is being typed is drawn by the field over it, not twice.
    const seen = peek ? inFont(doc, peek, fonts) : doc
    const now = typing && typing === sel ? patchLayer(seen, typing, { visible: false }) : seen
    try { paintPro(canvas.current, ghost?.doc ?? now, facts, ghost?.res ?? res, scale) } catch { /* an impossible mid-edit state is not painted */ }
  }, [doc, facts, res, fw, W, ghost, typing, sel, peek, fonts])
  // Choosing something else closes the field. The field is removed before it can say it lost focus, so without this the line
  // that was being typed stayed hidden on the flyer until it was pressed again.
  useEffect(() => { if (typing && typing !== sel) setTyping(null) }, [typing, sel])

  /* ---------- select, move, resize, rotate ---------- */
  // What the hand touches goes by the letters that are seen, not by the invisible box around them.
  const ink: InkOf = useCallback((l) => inkOf(docRef.current, l, facts, res), [facts, res])
  const px = W / Math.max(1, fw) // flyer pixels in one pixel of the screen
  const hitTest = (x: number, y: number, touch: boolean) => hitAt(docRef.current, x, y, ink, (touch ? 16 : 7) * px)
  const [hover, setHover] = useState<string | null>(null)
  const [holding, setHolding] = useState<Handle | 'move' | null>(null)
  type Drag = { kind: 'move'; id: string; dx: number; dy: number; ox: number; oy: number; /** what a tap without a move means */ tap: string | null; again: boolean } | { kind: 'resize'; id: string; h: Handle; l: ProLayer; ox: number; oy: number }
    | { kind: 'group'; ids: string[]; hit: string; ox: number; oy: number } | { kind: 'marquee'; ox: number; oy: number; bx: Box | null }
  const drag = useRef<(Drag & { start: ProDoc; moved: boolean; pointer: number }) | null>(null)
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] })
  const rel = (e: { clientX: number; clientY: number }) => { const r = frame.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }
  const select = (id: string | null) => {
    setSel(id)
    setGroup([])
    if (!id) setAddMode(false)
    const l = id ? docRef.current.scene.find((x) => x.id === id) : undefined
    if (l) setEtool(etoolsFor(l)[0])
    if (!id && !wide) setSheet(false)
  }
  const pickMany = (ids: string[]) => {
    if (ids.length <= 1) { select(ids[0] ?? null); return }
    setSel(null); setGroup(ids)
    if (!wide) setSheet(false)
  }
  const toggle = (id: string) => {
    const cur = group.length ? group : sel ? [sel] : []
    pickMany(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])
  }
  // Two fingers on a phone: pinch to zoom and move around; whatever one finger had started is put back.
  const pinch = useRef<{ d0: number; z0: number; mx: number; my: number; sl: number; st: number } | null>(null)
  const pinchLive = useRef(false), pinchEnd = useRef(0)
  const touchMid = (t: React.TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) })
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 2 || !wrap.current) return
    const d = drag.current
    if (d) { drag.current = null; if (d.moved) { docRef.current = d.start; setDoc(d.start) } cancelDrag() }
    const m = touchMid(e.touches)
    pinchLive.current = true
    pinch.current = { d0: Math.max(10, m.d), z0: zoom, mx: m.x, my: m.y, sl: wrap.current.scrollLeft, st: wrap.current.scrollTop }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const p = pinch.current
    if (!p || e.touches.length !== 2 || !wrap.current) return
    const m = touchMid(e.touches)
    setZoom(Math.max(0.5, Math.min(4, (p.z0 * m.d) / p.d0)))
    wrap.current.scrollLeft = p.sl - (m.x - p.mx)
    wrap.current.scrollTop = p.st - (m.y - p.my)
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) pinch.current = null
    if (!e.touches.length && pinchLive.current) { pinchLive.current = false; pinchEnd.current = Date.now() }
  }
  const onDown = (e: React.PointerEvent) => {
    if (pinch.current || (drag.current && drag.current.pointer !== e.pointerId)) return
    const t = e.target as HTMLElement
    const h = t.closest?.('[data-h]')?.getAttribute('data-h') as Handle | null
    const p = rel(e), touch = e.pointerType !== 'mouse'
    setHover(null)
    const cur = sel ? doc.scene.find((x) => x.id === sel) : undefined
    if (h && cur && !cur.locked) {
      drag.current = { kind: 'resize', id: cur.id, h, l: { ...cur }, ox: p.x, oy: p.y, start: doc, moved: false, pointer: e.pointerId }
    } else {
      const hit = hitTest(p.x, p.y, touch)
      if (styleClip) {
        const t = hit ? doc.scene.find((x) => x.id === hit) : undefined
        if (t && canTakeStyle(styleClip, t)) { commit(applyStyle(doc, [t.id], styleClip)); select(t.id); toast('הסגנון הודבק') }
        else if (t) toast('אפשר להדביק סגנון רק על רכיב מאותו סוג: טקסט על טקסט, צורה על צורה.', 'info')
        setStyleClip(null); drag.current = null; return
      }
      if (hit && (e.shiftKey || addMode)) { toggle(hit); drag.current = null; return }
      if (hit && group.includes(hit)) {
        drag.current = { kind: 'group', ids: group, hit, ox: p.x, oy: p.y, start: doc, moved: false, pointer: e.pointerId }
        frame.current?.setPointerCapture?.(e.pointerId)
        return
      }
      // Pressing on the chosen element always takes hold of it, even where something else lies on top; a plain tap there picks what is on top.
      const mine = cur && !cur.locked && !addMode ? ink(cur) : null
      if (cur && mine && hit !== cur.id && onLayer(doc, cur, p.x, p.y, mine, 7 * px)) {
        drag.current = { kind: 'move', id: cur.id, dx: p.x - cur.x, dy: p.y - cur.y, ox: p.x, oy: p.y, tap: hit, again: false, start: doc, moved: false, pointer: e.pointerId }
        frame.current?.setPointerCapture?.(e.pointerId)
        return
      }
      if (!hit) {
        drag.current = { kind: 'marquee', ox: p.x, oy: p.y, bx: null, start: doc, moved: false, pointer: e.pointerId }
        frame.current?.setPointerCapture?.(e.pointerId)
        return
      }
      const l = doc.scene.find((x) => x.id === hit)!
      const again = hit === sel
      if (!again) select(hit)
      if (l.locked) { drag.current = null; return }
      drag.current = { kind: 'move', id: hit, dx: p.x - l.x, dy: p.y - l.y, ox: p.x, oy: p.y, tap: hit, again, start: doc, moved: false, pointer: e.pointerId }
    }
    frame.current?.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) {
      if (e.pointerType !== 'mouse') return
      const p = rel(e), on = (e.target as HTMLElement).closest?.('[data-h]') ? null : hitTest(p.x, p.y, false)
      if (on !== hover) setHover(on)
      return
    }
    if (d.pointer !== e.pointerId) return
    const p = rel(e)
    // A small wobble of a finger is a tap, not a move.
    if (!d.moved && Math.hypot(p.x - d.ox, p.y - d.oy) * fw < (e.pointerType === 'mouse' ? 3 : 7)) return
    if (!d.moved) { d.moved = true; if (d.kind !== 'marquee') setHolding(d.kind === 'resize' ? d.h : 'move') }
    let next: ProDoc
    if (d.kind === 'marquee') { d.bx = { x0: d.ox, y0: d.oy, x1: p.x, y1: p.y }; setMarq(d.bx); return }
    if (d.kind === 'group') {
      next = moveMany(d.start, d.ids, p.x - d.ox, p.y - d.oy)
    } else if (d.kind === 'move') {
      const sn = snapSeen(docRef.current, d.id, p.x - d.dx, p.y - d.dy, ink, e.ctrlKey || e.metaKey ? 0 : Math.min(0.012, 6 / fw))
      setGuides(sn.guides)
      next = patchLayer(docRef.current, d.id, { x: Math.max(-0.5, Math.min(1.5, sn.x)), y: Math.max(-0.5, Math.min(1.5, sn.y)) })
    } else if (d.h === 'rot') {
      const l = d.l
      let a = (Math.atan2((p.y - l.y) * H, (p.x - l.x) * W) * 180) / Math.PI + 90
      a = ((a + 180) % 360 + 360) % 360 - 180
      for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(a - snap) < 4) a = snap
      next = patchLayer(docRef.current, d.id, { rotation: Math.round(a) })
    } else {
      // Corners scale everything from the opposite corner; the sides of a text break it into lines at the same size.
      const n = ink(d.l) ?? boxInk(d.start, d.l)
      const patch = d.h === 'w' || d.h === 'e' ? widened(d.start, d.l, n, d.h, p.x, p.y, facts, res) : scaled(d.start, d.l, n, d.h as 'nw', p.x, p.y)
      next = patchLayer(docRef.current, d.id, patch)
    }
    docRef.current = next
    setDoc(next)
  }
  const onUp = (e: React.PointerEvent) => {
    // Lifting the fingers of a pinch is not a tap.
    if (pinchLive.current || Date.now() - pinchEnd.current < 350) { drag.current = null; return }
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) {
      const p = rel(e)
      if (!hitTest(p.x, p.y, e.pointerType !== 'mouse')) select(null)
      return
    }
    drag.current = null
    setHolding(null)
    setGuides({ x: [], y: [] })
    if (d.kind === 'marquee') {
      setMarq(null)
      if (d.moved && d.bx) { const ids = layersIn(doc, d.bx, ink); pickMany(addMode ? [...new Set([...group, ...(sel ? [sel] : []), ...ids])] : ids) }
      else if (!addMode) select(null)
      return
    }
    // A tap (no move) on one of several picked layers picks just that one.
    if (d.kind === 'group' && !d.moved) { select(d.hit); return }
    // A handle that was only tapped is not in the way of what lies under it.
    if (d.kind === 'resize' && !d.moved) { const p = rel(e), under = hitTest(p.x, p.y, e.pointerType !== 'mouse'); if (under && under !== d.id) select(under); return }
    if (d.kind === 'move' && !d.moved) {
      if (d.tap && d.tap !== d.id) { select(d.tap); return }
      const l = d.again ? doc.scene.find((x) => x.id === d.id) : undefined
      // A second tap on a text writes in it.
      if (l?.kind === 'text' && !isFact(l) && !l.locked) { if (wide) setTyping(l.id); else openE('edit') }
      return
    }
    if (d.moved && !same(d.start, docRef.current)) { lastKey.current = null; setPast((p) => [...p, d.start].slice(-80)); setFuture([]) }
  }
  const cancelDrag = () => { drag.current = null; setHolding(null); setGuides({ x: [], y: [] }); setMarq(null) }
  const openTool = (t: Tool) => { setSel(null); setGroup([]); setTool(t); setSheet(true) }
  const openE = (t: ETool) => { setEtool(t); setSheet(true) }

  /* ---------- adding and changing layers ---------- */
  const layer = sel ? doc.scene.find((l) => l.id === sel) : undefined
  /** A picture under the flyer. A library background also says whether it is light or dark: the colours follow it, and
   *  the colour layer over it stays faint so the drawing is seen. */
  const setBackground = (url: string, tone?: 'light' | 'dark') => {
    const d = docRef.current
    const scene = d.scene.some((l) => l.id === 'photo') ? d.scene : [image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }), shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: 0.5, toOpacity: 0.95 } }), ...d.scene]
    const palette = tone ? { ...d.base.palette, bg: tone === 'light' ? '#ffffff' : '#14141c' } : d.base.palette
    const layers = tone ? d.base.layers.map((l) => ({ ...l, color: l.id === 'value' || l.id === 'badge' ? palette.accent : textColor(palette.bg) })) : d.base.layers
    commit({ ...d, base: { ...d.base, background: url, palette, layers }, scene: scene.map((l) => (l.id === 'photo' ? { ...l, visible: true } : l.id === 'o-veil' ? { ...l, opacity: tone ? 0.15 : 1 } : l)) })
  }
  const addImage = async (file: File | undefined, as: 'layer' | 'background' | 'logo' | 'replace') => {
    if (!file) return
    try {
      const url = await importImage(file, as === 'logo' ? 600 : 1400)
      const d = docRef.current
      if (as === 'background') { setBackground(url); return }
      if (as === 'logo') { commit({ ...d, base: { ...d.base, logo: url, layers: d.base.layers.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l)) }, scene: d.scene.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l)) }); return }
      const est = sizeEstimate(d)
      if (d.assets.length >= 12 || url.length > Math.min(est.remaining, 1_200_000)) { toast('אין מקום לעוד תמונה בעיצוב הזה. אפשר להסיר תמונה אחרת או להעלות קטנה יותר.', 'err'); return }
      const aid = `a-${Math.random().toString(36).slice(2, 9)}`
      const cur = sel ? d.scene.find((x) => x.id === sel) : undefined
      if (as === 'replace' && cur?.kind === 'image' && cur.id !== 'logo' && cur.id !== 'photo') {
        commit(removeUnused({ ...d, assets: [...d.assets, { id: aid, data: url }], scene: d.scene.map((x) => (x.id === cur.id ? { ...x, source: aid } : x)) }))
        return
      }
      const im = await decodeImage(url)
      const w = 0.5, h = im ? Math.min(0.9, (w * W * (im.height / im.width)) / H) : 0.4
      const id = newId()
      commit({ ...d, assets: [...d.assets, { id: aid, data: url }], scene: [...d.scene, image(id, { x: 0.5, y: 0.5, w, h, source: aid, fit: 'cover', radius: 0.04 })] })
      select(id)
    } catch (e) { toast(hebrewOr(e, 'לא הצלחנו לקרוא את התמונה'), 'err') }
  }
  /** A background or a drawing from the library: the file is read from our own site and goes into the design like an upload. */
  const addArt = async (a: Art) => {
    try {
      const r = await fetch(artUrl(a.id))
      if (!r.ok) throw Error()
      const url = await importImage(new File([await r.blob()], `${a.id}.webp`, { type: 'image/webp' }), a.kind === 'bg' ? 1400 : 560)
      if (a.kind === 'bg') { setBackground(url, a.tone); return }
      const d = docRef.current
      if (d.assets.length >= 12 || url.length > Math.min(sizeEstimate(d).remaining, 1_200_000)) { toast('אין מקום לעוד תמונה בעיצוב הזה. אפשר להסיר אחת ולנסות שוב.', 'err'); return }
      const aid = `a-${Math.random().toString(36).slice(2, 9)}`, id = newId()
      const w = 0.26, h = Math.min(0.5, (w * W * (a.h / a.w)) / H)
      commit({ ...d, assets: [...d.assets, { id: aid, data: url }], scene: [...d.scene, image(id, { x: 0.5, y: 0.5, w, h, source: aid, fit: 'contain', radius: 0 })] })
      select(id)
    } catch (e) { toast(hebrewOr(e, 'לא הצלחנו להביא את התמונה. נסו שוב.'), 'err') }
  }
  const dup = () => {
    const l = layer
    if (!l || isFact(l)) return
    const id = newId()
    // A copy of a template text is free text with the same words; numbers are never copied as text.
    const copy: ProLayer = l.kind === 'text' && l.binding ? { ...l, id, binding: null, text: doc.base.content[l.binding as 'title'] ?? '', x: l.x + 0.03, y: l.y + 0.03, locked: false } : { ...l, id, x: l.x + 0.03, y: l.y + 0.03, locked: false }
    const i = doc.scene.findIndex((x) => x.id === l.id)
    commit({ ...doc, scene: [...doc.scene.slice(0, i + 1), copy, ...doc.scene.slice(i + 1)] })
    select(id)
  }
  const del = () => {
    const l = layer
    if (!l) return
    // Template texts, numbers and the logo hide (they come back from Layers); added layers and ornaments go.
    if ((l.kind === 'text' && l.binding) || l.id === 'logo' || l.id === 'photo') setL(l.id, { visible: false })
    else commit(removeLayer(doc, l.id))
    select(null)
  }
  const addText = (preset: 'h1' | 'h2' | 'body') => {
    const id = newId(), d = docRef.current
    const p = { h1: { text: 'כותרת', size: 120, weight: 900 as const, h: 0.14 }, h2: { text: 'כותרת משנה', size: 72, weight: 700 as const, h: 0.09 }, body: { text: 'כאן כותבים טקסט', size: 46, weight: 400 as const, h: 0.07 } }[preset]
    commit({ ...d, scene: [...d.scene, text(id, { x: 0.5, y: 0.5, w: 0.8, h: p.h, text: p.text, size: p.size, weight: p.weight, color: '@fg', direction: 'rtl' })] })
    select(id); setEtool('edit'); if (wide) setTyping(id); else setSheet(true)
  }
  const addShape = (kind: 'rect' | 'round' | 'ellipse' | 'line' | 'pill' | 'frame' | 'frameRound' | 'ring') => {
    const id = newId(), d = docRef.current, ar = W / H
    const s = {
      rect: () => shape(id, { x: 0.5, y: 0.5, w: 0.4, h: 0.4 * ar, fill: '@accent' }),
      round: () => shape(id, { x: 0.5, y: 0.5, w: 0.4, h: 0.4 * ar, fill: '@accent', radius: 0.18 }),
      pill: () => shape(id, { x: 0.5, y: 0.5, w: 0.5, h: 0.1 * ar, fill: '@accent', radius: 0.5 }),
      ellipse: () => shape(id, { x: 0.5, y: 0.5, w: 0.35, h: 0.35 * ar, fill: '@accent', shape: 'ellipse' }),
      line: () => shape(id, { x: 0.5, y: 0.5, w: 0.6, h: 0.01, shape: 'line', fill: '@fg', stroke: '@fg', strokeWidth: 6 }),
      frame: () => shape(id, { x: 0.5, y: 0.5, w: 0.6, h: 0.4 * ar, fill: '@bg', stroke: '@accent', strokeWidth: 8, gradient: CLEAR }),
      frameRound: () => shape(id, { x: 0.5, y: 0.5, w: 0.6, h: 0.4 * ar, fill: '@bg', stroke: '@accent', strokeWidth: 8, radius: 0.14, gradient: CLEAR }),
      ring: () => shape(id, { x: 0.5, y: 0.5, w: 0.4, h: 0.4 * ar, shape: 'ellipse', fill: '@bg', stroke: '@accent', strokeWidth: 8, gradient: CLEAR }),
    }[kind]()
    commit({ ...d, scene: [...d.scene, s] })
    select(id)
  }
  const addSticker = (s: string) => {
    const id = newId(), d = docRef.current, ar = W / H
    commit({ ...d, scene: [...d.scene, text(id, { x: 0.5, y: 0.5, w: 0.2, h: 0.2 * ar, text: s, size: 150, weight: 400, color: '@fg', direction: 'ltr' })] })
    select(id)
  }

  /** A QR code to the campaign page (or a group's), with a short line under it, picked together. */
  const addQr = (groupId?: string) => {
    const d = docRef.current
    if (d.assets.length >= 12) { toast('אין מקום לעוד תמונה בעיצוב הזה.', 'err'); return }
    let data: string
    try { data = qrDataUrl(link.shareUrl(c.slug, groupId)) } catch { toast('לא הצלחנו ליצור את הקוד', 'err'); return }
    const aid = `qr-${Math.random().toString(36).slice(2, 9)}`, ar = W / H, w = 0.26
    const img = image(newId(), { x: 0.5, y: 0.5, w, h: w * ar, source: aid, fit: 'contain', radius: 0.06 })
    const cap = text(newId(), { x: 0.5, y: 0.5 + (w * ar) / 2 + 0.035, w: 0.5, h: 0.05, text: groupId ? 'סורקים ומצטרפים לקבוצה' : 'סורקים ומצטרפים', size: 40, weight: 700, color: '@fg', direction: 'rtl' })
    commit({ ...d, assets: [...d.assets, { id: aid, data }], scene: [...d.scene, img, cap] })
    pickMany([img.id, cap.id])
  }
  const [qrGroup, setQrGroup] = useState('')
  const addCombo = (id: ComboId) => {
    const ls = combo(id, docRef.current.base.format)
    commit({ ...docRef.current, scene: [...docRef.current.scene, ...ls] })
    pickMany(ls.map((l) => l.id))
  }

  /* ---------- several layers, copy and paste ---------- */
  const doCopy = (ids: string[]) => {
    const c = copyOf(docRef.current, ids)
    if (!c.layers.length) { toast('מספרים מהקמפיין לא מעתיקים. אפשר להעתיק כל רכיב אחר.', 'info'); return }
    clip.current = c
    toast(c.layers.length > 1 ? `הועתקו ${c.layers.length} רכיבים` : 'הרכיב הועתק', 'info')
  }
  const doPaste = () => {
    const c = clip.current
    if (!c?.layers.length) return
    const r = paste(docRef.current, c)
    if (!r.ids.length) { toast('אין מקום לעוד תמונה בעיצוב הזה.', 'err'); return }
    // The next paste lands a step further, not on top of this one.
    clip.current = { ...c, layers: c.layers.map((l) => ({ ...l, x: l.x + 0.03, y: l.y + 0.03 })) }
    commit(r.doc)
    pickMany(r.ids)
    if (r.skipped) toast('חלק מהתמונות לא הודבקו: לוגו ותמונת רקע יש רק אחד, ואפשר עד 12 תמונות בעיצוב.', 'info')
  }
  const dupMany = (ids: string[]) => { const r = paste(docRef.current, copyOf(docRef.current, ids)); if (!r.ids.length) return; commit(r.doc); pickMany(r.ids) }
  const delMany = (ids: string[]) => { commit(removeMany(docRef.current, ids)); select(null) }
  const copyStyle = (l: ProLayer) => { setStyleClip(styleOf(l)); setAddMode(false); if (!wide) setSheet(false) }

  /* ---------- templates, palette, size ---------- */
  const applyTemplate = (t: Template) => { const d = docRef.current; commit(tplDoc(d, t, has)) }
  /** A finished design: its pictures are read from our own site and go into the flyer, so a saved flyer needs nothing else. */
  const [taking, setTaking] = useState(false)
  const takeDesign = async (x: Design) => {
    if (taking) return
    setTaking(true)
    try {
      const got = new Map(await Promise.all(picturesOf(x).map(async (id) => {
        try {
          const r = await fetch(artUrl(id))
          return [id, r.ok ? await importImage(new File([await r.blob()], `${id}.webp`, { type: 'image/webp' }), id.startsWith('bg') ? 1280 : 420) : null] as const
        } catch { return [id, null] as const }
      })))
      const d = docRef.current
      const n = applyDesign(d, x, has, fonts, (id) => got.get(id) ?? null)
      if (sizeEstimate(n).remaining <= 0) { toast('העיצוב הזה לא נכנס יחד עם התמונות שכבר בפלייר. אפשר להסיר תמונה ולנסות שוב.', 'err'); return }
      setTyping(null); select(null)
      commit(n)
    } finally { setTaking(false) }
  }
  /* templates made in the editor: a copy for this flyer, or the template itself for whoever may edit it */
  const templates = useTemplates(c.id)
  const [tplId, setTplEdit] = useState<TemplateMeta | null>(null)
  // As the list has it now: hiding it meanwhile made a new version, and a deleted one is no longer being edited.
  const tplEdit = templates.items.find((x) => x.id === tplId?.id) ?? null
  const [tplSave, setTplSave] = useState(false)
  const takeOwn = (t: ProDoc, words: 'flyer' | 'template' = 'flyer') => {
    const n = fromTemplate(docRef.current, t, has, fonts, words)
    if (n.scene.length > 60 || n.assets.length > 12 || sizeEstimate(n).remaining <= 0) { toast('התבנית הזאת לא נכנסת יחד עם מה שכבר הוספתם לפלייר. אפשר להסיר תמונה או רכיב ולנסות שוב.', 'err'); return false }
    setTyping(null); select(null); commit(n)
    return true
  }
  // The joining codes of this campaign, also where one was copied: they never enter a template.
  const codes = useMemo(() => { const s = new Set<string>(); if (tplSave && doc.assets.length) for (const g of [undefined, ...c.groups.map((x) => x.id)]) { try { s.add(qrDataUrl(link.shareUrl(c.slug, g))) } catch { /* no code */ } } for (const a of doc.assets) if (isQr(a.id)) s.add(a.data); return s }, [tplSave, doc.assets, c.groups, c.slug])
  const setPalette = (p: Partial<FlyerDoc['palette']>, key?: string) => {
    const d = docRef.current, palette = { ...d.base.palette, ...p }
    commit({ ...d, base: { ...d.base, palette, layers: d.base.layers.map((l) => ({ ...l, color: l.id === 'value' || l.id === 'badge' ? palette.accent : textColor(palette.bg) })) } }, key)
  }
  const setFormat = (f: StudioFormat) => { commit(reformat(docRef.current, f)) }

  /* ---------- keyboard ---------- */
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).matches?.('input, textarea, select')) return
    if (e.key === 'Escape') { if (styleClip) setStyleClip(null); else if (sheet && !wide) setSheet(false); else if (sel || group.length) select(null); return }
    const mod = e.ctrlKey || e.metaKey, code = e.code
    if (e.key === '?') { setKeysOpen(true); return }
    if (mod && code === 'KeyA') { e.preventDefault(); pickMany(pickable(doc)); return }
    const ids = group.length ? group : layer ? [layer.id] : []
    if (mod && e.altKey && code === 'KeyC' && layer) { e.preventDefault(); copyStyle(layer); return }
    if (mod && e.altKey && code === 'KeyV' && styleClip && ids.length) { e.preventDefault(); commit(applyStyle(doc, ids, styleClip)); setStyleClip(null); return }
    if (mod && code === 'KeyC' && ids.length) { e.preventDefault(); doCopy(ids); return }
    if (mod && code === 'KeyX' && ids.length) { e.preventDefault(); doCopy(ids); delMany(ids); return }
    if (mod && code === 'KeyV') { e.preventDefault(); doPaste(); return }
    if (group.length) {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delMany(group); return }
      if (mod && code === 'KeyD') { e.preventDefault(); dupMany(group); return }
      const st = e.shiftKey ? 0.02 : 0.004
      const gm: Record<string, [number, number]> = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }
      if (gm[e.key]) { e.preventDefault(); commit(moveMany(doc, group, gm[e.key][0], gm[e.key][1]), 'nudge:group') }
      return
    }
    if (!layer) return
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); return }
    if (mod && code === 'KeyD') { e.preventDefault(); dup(); return }
    if (e.key === 'Enter' && etoolsFor(layer).includes('edit')) { e.preventDefault(); if (wide && layer.kind === 'text' && !layer.locked) setTyping(layer.id); else openE('edit'); return }
    if (layer.locked) return
    const step = e.shiftKey ? 0.02 : 0.004
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (mv[e.key]) { e.preventDefault(); setL(layer.id, { x: layer.x + mv[e.key][0], y: layer.y + mv[e.key][1] }, `nudge:${layer.id}`) }
  }

  /* ---------- save / delete / campaign template ---------- */
  const doSave = async (allowBase: boolean) => {
    if (!meta.name.trim()) { toast('צריך שם לעיצוב', 'err'); openTool('file'); return }
    // A font that is no longer offered cannot be saved; the line goes back to the flyer's font.
    const d0 = docRef.current, gone = fonts.length ? lineFonts(d0).filter((id) => !fonts.some((f) => f.id === id)) : []
    const d = gone.length ? { ...d0, scene: d0.scene.map((l) => (l.kind === 'text' && gone.includes(l.font) ? { ...l, font: 'brand' } : l)) } : d0
    let document: StudioDoc
    try {
      if (proSave) document = validatePro(d)
      else {
        if (!allowBase && hasExtras(d, has)) { setBaseOnly(true); return }
        document = validateDocument(syncBase(d))
      }
    } catch { toast('משהו בעיצוב לא תקין לשמירה. אפשר לבטל את הפעולה האחרונה ולנסות שוב.', 'err'); return }
    setSaving(true)
    try {
      const m = await api.studio.save(c.id, { id: meta.id, version: meta.version, name: meta.name, document })
      setMeta({ id: m.id, version: m.version, name: m.name })
      setSaved(JSON.stringify([m.name, d]))
      onSaved(m)
      toast('העיצוב נשמר')
    } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false) }
  }
  const save = () => doSave(false)

  /* ---------- earlier versions (server history; a restore is saved as a new version) ---------- */
  const histApi = historyFor(c)
  const [histOpen, setHistOpen] = useState(false)
  const [histOff, setHistOff] = useState(false)
  const showVersion = (m: StudioDocMeta, document: StudioDoc) => {
    const d = asPro(document)
    lastKey.current = null
    setPast([]); setFuture([]); setSel(null); setGroup([])
    docRef.current = d
    setDoc(d)
    setMeta({ id: m.id, version: m.version, name: m.name })
    setSaved(JSON.stringify([m.name, d]))
    onSaved(m)
  }
  // Saved somewhere else in between: take the server's design, unless that would drop edits made here.
  const reloadSaved = async () => {
    setHistOpen(false)
    if (dirty) { toast('העיצוב נשמר בינתיים ממקום אחר. כדי לא לאבד את השינויים כאן הוא לא נטען מחדש. אפשר לצאת ולפתוח אותו שוב.', 'info'); return }
    try { const r = await api.studio.get(c.id, meta.id); showVersion(r, r.document) } catch (e) { toast(studioError(e), 'err') }
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      // by the key's place, so it is the same key when the keyboard is in Hebrew
      const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : { KeyZ: 'z', KeyY: 'y', KeyS: 's' }[e.code]
      // a field with text in it undoes its own typing; an empty one, a slider or a list has nothing to undo
      const t = e.target as HTMLInputElement
      if (t?.matches?.('textarea, input:not([type=range], [type=checkbox], [type=radio], [type=color])') && (k !== 'z' || t.value || t.tagName === 'TEXTAREA')) return
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      if (k === 'y') { e.preventDefault(); redo() }
      if (k === 's') { e.preventDefault(); save() }
      if (wide && (e.code === 'Equal' || e.code === 'NumpadAdd')) { e.preventDefault(); zoomBy(1.25) }
      if (wide && (e.code === 'Minus' || e.code === 'NumpadSubtract')) { e.preventDefault(); zoomBy(0.8) }
      if (wide && (e.code === 'Digit0' || e.code === 'Numpad0')) { e.preventDefault(); zoomBy(0) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })
  const remove = async () => {
    setSaving(true)
    try { await api.studio.remove(c.id, meta.id, meta.version); clearAutosave(c.id, meta.id); toast('העיצוב נמחק', 'info'); onClose() } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false); setDelOpen(false) }
  }
  const [pinning, setPinning] = useState(false)
  const pinTemplate = async () => {
    const b = doc.base
    writeLayout(c.id, layoutOf(b))
    if (!brand?.canEdit) { toast('הפריסה נשמרה במכשיר הזה. את הצבעים של הקמפיין קובע בעל הקמפיין.', 'info'); return }
    setPinning(true)
    try {
      const r = await api.studio.saveBrand(c.id, { schema: 1, theme: b.theme, palette: { ...b.palette }, fontId: b.fontId, numberFontId: b.numberFontId, logo: b.logo, background: b.background }, brand.version)
      onBrand({ brand: r.brand, version: r.version, canEdit: r.canEdit })
      toast('זו התבנית של הקמפיין עכשיו. כל פלייר חדש יתחיל ממנה.')
    } catch (e) { toast(studioError(e), 'err') } finally { setPinning(false) }
  }

  const unavailable = draftErr === 'unavailable'
  const exit = () => (dirty ? setLeave(true) : onClose())
  const tool0 = TOOLS.find((t) => t.id === tool)!
  const etools = etoolsFor(layer)
  const campaignLook: StudioTheme = brand?.brand?.theme ?? doc.base.theme
  const isPinned = !!brand?.brand && brand.brand.theme === doc.base.theme && same(brand.brand.palette, doc.base.palette) && brand.brand.fontId === doc.base.fontId && brand.brand.numberFontId === doc.base.numberFontId && readLayout(c.id) === layoutOf(doc.base)
  const pal = doc.base.palette
  const show = (v: ColorRef) => resolveColor(v, pal) ?? v
  const removable = (l: ProLayer) => isFree(l) || l.id.startsWith('o-')

  /* selection box (rotated with its layer) and its floating bar */
  const PAD = 6 // screen pixels between the letters and the frame
  const frameOf = (l: ProLayer, whole = false) => {
    const n = (whole ? null : ink(l)) ?? boxInk(doc, l), pad = whole ? 0 : PAD * px
    const w = Math.max(n.x1 - n.x0 + 2 * pad, 18 * px), h = Math.max(n.y1 - n.y0 + 2 * pad, 18 * px), cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2
    // Placed by the layer's middle, so it turns together with it.
    return { n, w: w / px, h: h / px, style: { left: l.x * fw, top: (l.y * H) / px, width: w / px, height: h / px, marginLeft: (cx - w / 2) / px, marginTop: (cy - h / 2) / px, transformOrigin: `${(w / 2 - cx) / px}px ${(h / 2 - cy) / px}px`, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined } }
  }
  // While a side is dragged the frame is the line's width, so it stays under the hand.
  const box = layer && layer.visible ? frameOf(layer, layer.kind === 'text' && (holding === 'w' || holding === 'e')) : null
  const turn = box && layer && !layer.locked && !holding ? freeSide(doc, layer, box.n, ink, 26 * px) : null
  const over = hover && hover !== sel && !group.includes(hover) && !holding && !typing && !ghost ? doc.scene.find((l) => l.id === hover) : undefined
  const multi = group.length > 1
  const gb = multi ? boxAround(doc, group, ink) : null
  const gbox = gb ? { left: gb.x0 * 100, top: gb.y0 * 100, width: (gb.x1 - gb.x0) * 100, height: (gb.y1 - gb.y0) * 100 } : null
  const used = usedColors(doc)
  const panelTitle = multi ? `${group.length} רכיבים` : layer ? layerName(layer) : tool0.label

  const panel: ReactNode = multi
    ? <GroupPanel doc={doc} ids={group} show={show} used={used} styleClip={styleClip}
        onAlign={(e) => commit(align(docRef.current, group, e, ink))} onDistribute={(a) => commit(distribute(docRef.current, group, a, ink))}
        onColor={(v, k) => commit({ ...docRef.current, scene: docRef.current.scene.map((l) => (!group.includes(l.id) || l.locked ? l : l.kind === 'text' ? { ...l, color: v, gradient: null } : l.kind === 'shape' ? (l.shape === 'line' ? { ...l, stroke: v, fill: v } : { ...l, fill: v, gradient: null }) : l)) }, k)}
        onOpacity={(v, live_) => { const n = { ...docRef.current, scene: docRef.current.scene.map((l) => (group.includes(l.id) && !l.locked ? { ...l, opacity: v } : l)) }; if (live_) live(n); else commit(n) }} onLiveEnd={liveEnd}
        onPasteStyle={() => { if (styleClip) { commit(applyStyle(docRef.current, group, styleClip)); setStyleClip(null) } }}
        onMove={(to) => {
          let n = docRef.current
          const inScene = n.scene.filter((l) => group.includes(l.id)).map((l) => l.id)
          // Keep their order among themselves: lowest first going up or to the front, highest first going down or back.
          for (const id of (to === 'front' || to === 'down' ? inScene : [...inScene].reverse())) n = moveLayer(n, id, to)
          commit(n)
        }}
        onLock={(v) => commit({ ...docRef.current, scene: docRef.current.scene.map((l) => (group.includes(l.id) ? { ...l, locked: v } : l)) })}
        onCopy={() => doCopy(group)} onDup={() => dupMany(group)} onDel={() => delMany(group)} />
    : layer
    ? <ElemPanel onPeek={setPeek} onFont={(p) => commit(inFont(docRef.current, p, fonts))} onAllFont={(id) => { commit(allInFont(docRef.current, id)); toast('כל הפלייר בגופן הזה') }} onTry={(w) => setGhost(w ? { doc: patchLayer(docRef.current, layer.id, { weight: w }), res } : null)} key={layer.id} layer={layer} tool={etools.includes(etool) ? etool : etools[0]} doc={doc} facts={facts} fonts={fonts} show={show} used={used}
        onText={setText} set={(p, k) => setL(layer.id, p, k)} onLive={(p) => liveL(layer.id, p)} onLiveEnd={liveEnd}
        shown={ink(layer)?.size ?? 0} sizeTo={(v) => { const l = docRef.current.scene.find((q) => q.id === layer.id); return l?.kind === 'text' ? sized(docRef.current, l, v, facts, res) : {} }} onAlign={(e) => commit(align(docRef.current, [layer.id], e, ink, layer.kind === 'shape' ? 0 : 0.05))}
        onImage={(f) => addImage(f, layer.id === 'logo' ? 'logo' : 'replace')} onMove={(to) => commit(moveLayer(doc, layer.id, to))} onDup={dup} onDel={del} onCopyStyle={() => copyStyle(layer)} />
    : <>
      {tool === 'templates' && <TemplatesPanel doc={doc} facts={facts} res={res} has={has} campaignLook={campaignLook} onPick={applyTemplate} fonts={fonts} onDesign={takeDesign} onGhost={setGhost} pinned={isPinned} canPin={!!brand} pinning={pinning} canEdit={!!brand?.canEdit} onPin={pinTemplate}
        cid={c.id} demo={c.demo === true} templates={templates} editing={tplEdit} onOwn={(t) => { if (takeOwn(t)) setTplEdit(null) }} onEditOwn={(m, t) => { if (takeOwn(t, 'template')) setTplEdit(m) }} onSaveOwn={() => setTplSave(true)} onStopOwn={() => setTplEdit(null)} onBlank={() => { setTyping(null); select(null); commit(blankPage(docRef.current)) }} />}
      {tool === 'ai' && <AiPanel doc={doc} facts={facts} res={res} has={has} campaignLook={campaignLook} onPick={applyTemplate} fonts={fonts} onDesign={takeDesign} onGhost={setGhost} />}
      {tool === 'text' && (
        <div className="cv-p">
          <div className="cv-addtext">
            <button type="button" className="ui-tile is-h1" onClick={() => addText('h1')}>הוספת כותרת</button>
            <button type="button" className="ui-tile is-h2" onClick={() => addText('h2')}>הוספת כותרת משנה</button>
            <button type="button" className="ui-tile is-body" onClick={() => addText('body')}>הוספת טקסט רגיל</button>
          </div>
          <h3 className="cv-h">עיצובי טקסט מוכנים</h3>
          <div className="cv-combos" style={{ ['--c-bg' as string]: pal.bg, ['--c-ac' as string]: pal.accent, ['--c-fg' as string]: show('@fg'), ['--c-on' as string]: show('@onAccent') }}>
            {COMBOS.map((k) => <button key={k.id} type="button" className={`is-${k.id}`} onClick={() => addCombo(k.id)} aria-label={`הוספת ${k.label}`}><ComboArt id={k.id} /><small>{k.label}</small></button>)}
          </div>
          <h3 className="cv-h">הטקסטים של התבנית</h3>
          {EDITABLE.map((k) => (
            <div key={k} className="cv-field">
              <div className="cv-field__top"><label htmlFor={`cv-t-${k}`}>{LAYER_LABEL[k]}</label><span className="num">{doc.base.content[k].length}/{TEXT_MAX[k]}</span></div>
              {k === 'headline'
                ? <textarea id={`cv-t-${k}`} className="ui-textarea" rows={2} value={doc.base.content[k]} maxLength={TEXT_MAX[k]} onChange={(e) => setText(k, e.target.value)} />
                : <textarea id={`cv-t-${k}`} className="ui-textarea" rows={1} value={doc.base.content[k]} maxLength={TEXT_MAX[k]} placeholder={k === 'badge' ? 'למשל: שבוע 2' : undefined} onChange={(e) => setText(k, e.target.value)} />}
            </div>
          ))}
          <FactsBox draft={draft} err={draftErr} onRefresh={loadDraft} />
        </div>
      )}
      {tool === 'elements' && (
        <div className="cv-p">
          <h3 className="cv-h">צורות</h3>
          <div className="cv-shapes">
            <button type="button" className="ui-tile" aria-label="מלבן" onClick={() => addShape('rect')}><i className="is-rect" /></button>
            <button type="button" className="ui-tile" aria-label="מלבן מעוגל" onClick={() => addShape('round')}><i className="is-round" /></button>
            <button type="button" className="ui-tile" aria-label="עיגול" onClick={() => addShape('ellipse')}><i className="is-ellipse" /></button>
            <button type="button" className="ui-tile" aria-label="גלולה" onClick={() => addShape('pill')}><i className="is-pill" /></button>
            <button type="button" className="ui-tile" aria-label="קו" onClick={() => addShape('line')}><i className="is-line" /></button>
          </div>
          <h3 className="cv-h">קוד QR להצטרפות</h3>
          <div className="cv-qr">
            {c.groups.length > 0 && (
              <select className="ui-select" value={qrGroup} onChange={(e) => setQrGroup(e.target.value)} aria-label="לאן הקוד מוביל">
                <option value="">לדף הקמפיין</option>
                {c.groups.map((g) => <option key={g.id} value={g.id}>לקבוצה: {g.name}</option>)}
              </select>
            )}
            <Btn size="sm" variant="ghost" onClick={() => addQr(qrGroup || undefined)}><QrCode /> הוספת קוד QR</Btn>
          </div>
          <p className="cv-hint">מי שסורק את הקוד מהפלייר מגיע ישר לדף ההצטרפות{qrGroup ? ' ומצטרף לקבוצה' : ''}.</p>
          <h3 className="cv-h">מסגרות</h3>
          <div className="cv-shapes">
            <button type="button" className="ui-tile" aria-label="מסגרת" onClick={() => addShape('frame')}><i className="is-rect is-out" /></button>
            <button type="button" className="ui-tile" aria-label="מסגרת מעוגלת" onClick={() => addShape('frameRound')}><i className="is-round is-out" /></button>
            <button type="button" className="ui-tile" aria-label="טבעת" onClick={() => addShape('ring')}><i className="is-ellipse is-out" /></button>
          </div>
          <ArtShelf kind="el" onPick={addArt} />
          {STICKERS.map(([t, list]) => (
            <div key={t} className="cv-stickset">
              <h3 className="cv-h">{t}</h3>
              <div className="cv-stickers">{list.map((x) => <button key={x} type="button" aria-label={`מדבקה ${x}`} onClick={() => addSticker(x)}>{x}</button>)}</div>
            </div>
          ))}
        </div>
      )}
      {tool === 'images' && (
        <div className="cv-p">
          <label className="cv-upload"><ImagePlus aria-hidden="true" /><span><b>העלאת תמונה לפלייר</b><small>PNG, JPEG או WebP. אפשר עד 12 תמונות בעיצוב.</small></span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { addImage(e.target.files?.[0], 'layer'); e.target.value = '' }} /></label>
          <ArtShelf kind="bg" onPick={addArt} />
          <div className="cv-field">
            <div className="cv-field__top"><span className="cv-h">רקעים פשוטים בצבע</span></div>
            <p className="cv-hint">לחיצה מציבה את הרקע מתחת לפלייר. אפשר להחליף בכל רגע, ואת עוצמת שכבת הצבע משנים בצבעים.</p>
            <div className="cv-backs">{BACKDROPS.map((b) => <button key={b.id} type="button" onClick={() => setBackground(renderBackdrop(b, 1400))}><img alt="" src={thumbOf(b)} width={120} height={120} loading="lazy" /><small>{b.label}</small></button>)}</div>
          </div>
          <ImageBox wide label="תמונת רקע" hint="התמונה נכנסת מתחת לשכבת צבע, כדי שהטקסט יהיה קריא. את עוצמת השכבה משנים בצבעים." value={doc.base.background} onPick={(f) => addImage(f, 'background')}
            onClear={() => commit({ ...doc, base: { ...doc.base, background: null }, scene: doc.scene.filter((l) => l.id !== 'photo' && l.id !== 'o-veil') })} />
          <ImageBox label="לוגו" hint="PNG שקוף נראה הכי טוב." value={doc.base.logo} onPick={(f) => addImage(f, 'logo')} onClear={() => commit({ ...doc, base: { ...doc.base, logo: null }, scene: doc.scene.map((l) => (l.id === 'logo' ? { ...l, visible: false } : l)) })} />
        </div>
      )}
      {tool === 'colors' && (
        <div className="cv-p">
          {!doc.base.background && <div className="pr">
            <h3 className="cv-h">צבעים שהולכים יחד</h3>
            <div className="pr__c">
              {PALETTES.map(([name, bg, accent]) => (
                <button key={name} type="button" className="ui-tile" aria-pressed={pal.bg === bg && pal.accent === accent} onClick={() => { setGhost(null); commit(inPalette(docRef.current, { bg, accent })) }} {...rest(() => setGhost({ doc: inPalette(docRef.current, { bg, accent }), res }), () => setGhost(null))}>
                  <i style={{ background: bg, color: accent }}>אב 12</i><span>{name}</span>
                </button>
              ))}
            </div>
          </div>}
          <h3 className="cv-h">רקע</h3>
          <Swatches label="צבע רקע" value={pal.bg} colors={[...new Set([...Object.values(LOOKS).map((l) => l.bg), '#f5f3ed', '#e2f6f1', '#ffffff'])]} onPick={(v, k) => setPalette({ bg: v }, k)} />
          <h3 className="cv-h">צבע הדגשה</h3>
          <p className="cv-hint">המספר, התגית והקישוטים נצבעים בו, וגם כל מה שצבעתם "בצבע ההדגשה".</p>
          <Swatches label="צבע הדגשה" value={pal.accent} colors={[...new Set(Object.values(LOOKS).map((l) => l.accent))]} onPick={(v, k) => setPalette({ accent: v }, k)} />
          <h3 className="cv-h">רקע במעבר צבע</h3>
          {(() => {
            const g = doc.scene.find((l) => l.id === BG_GRAD) as ProShape | undefined
            const put = (gr: NonNullable<ProShape['gradient']> | null, key?: string) => {
              const d = docRef.current, rest = d.scene.filter((l) => l.id !== BG_GRAD)
              if (!gr) { commit({ ...d, scene: rest }, key); return }
              const floor = rest.filter((l) => BACKDROP.has(l.id)).length
              const layer = shape(BG_GRAD, { x: 0.5, y: 0.5, w: 1, h: 1, fill: gr.from, gradient: gr, locked: true })
              commit({ ...d, scene: [...rest.slice(0, floor), layer, ...rest.slice(floor)] }, key)
            }
            return <>
              <div className="cv-bgg" style={{ ['--c-bg' as string]: pal.bg, ['--c-ac' as string]: pal.accent }}>
                <button type="button" aria-pressed={!g} onClick={() => put(null)}><i /><small>בלי</small></button>
                {BG_PRESETS.map((p) => <button key={p.id} type="button" aria-pressed={!!g?.gradient && same({ ...g.gradient, angle: 0 }, { ...p.g, angle: 0 })} onClick={() => put(p.g)}><i className={`is-${p.id}`} /><small>{p.label}</small></button>)}
              </div>
              {g?.gradient && <>
                <Stepper label="כיוון" suffix="°" value={g.gradient.angle} min={0} max={360} onLive={(v) => liveL(BG_GRAD, { gradient: { ...g.gradient!, angle: v } })} onEnd={liveEnd} onStep={(v) => put({ ...g.gradient!, angle: v }, 'bgg')} />
                <Stepper label="עוצמה" suffix="%" value={Math.round(Math.max(g.gradient.fromOpacity, g.gradient.toOpacity) * 100)} min={5} max={100}
                  onLive={(v) => { const gr = g.gradient!; const k = v / 100 / Math.max(0.01, Math.max(gr.fromOpacity, gr.toOpacity)); liveL(BG_GRAD, { gradient: { ...gr, fromOpacity: Math.min(1, gr.fromOpacity * k), toOpacity: Math.min(1, gr.toOpacity * k) } }) }} onEnd={liveEnd}
                  onStep={(v) => { const gr = g.gradient!; const k = v / 100 / Math.max(0.01, Math.max(gr.fromOpacity, gr.toOpacity)); put({ ...gr, fromOpacity: Math.min(1, gr.fromOpacity * k), toOpacity: Math.min(1, gr.toOpacity * k) }, 'bgg') }} />
              </>}
            </>
          })()}
          {(() => { const v = doc.scene.find((l) => l.id === 'o-veil'); return v ? <Stepper label="שכבת הצבע על תמונת הרקע" suffix="%" value={Math.round(v.opacity * 100)} min={0} max={100} onLive={(x) => liveL('o-veil', { opacity: x / 100 })} onEnd={liveEnd} onStep={(x) => setL('o-veil', { opacity: x / 100 }, 'veil')} /> : null })()}
        </div>
      )}
      {tool === 'fonts' && <FontsPanel fonts={fonts} doc={doc} onPair={(p) => commit(inFont(docRef.current, p, fonts))} onPeek={setPeek} onPick={(k, id, exact) => commit(inFont(docRef.current, { [k]: id, exact }, fonts))} />}
      {tool === 'size' && (
        <div className="cv-p">
          <div className="cv-formats">
            {FORMATS.map((f) => (
              <button key={f} type="button" className="ui-tile" aria-pressed={doc.base.format === f} onClick={() => setFormat(f as StudioFormat)}>
                <span className={cx('cv-formats__box', `is-${f}`)} aria-hidden="true" /><b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small>
              </button>
            ))}
          </div>
          <Toggle2 label="קווי עזר על הפלייר: שלישים ושוליים בטוחים" on={grid} onChange={setGrid} />
          <p className="cv-hint">"סטטוס" מתאים לסטטוס ב-WhatsApp. במעבר גודל כל מה ששיניתם נשאר.</p>
        </div>
      )}
      {tool === 'layers' && (
        <div className="cv-p">
          <p className="cv-hint">מה שלמעלה ברשימה נמצא מעל. לוחצים על שכבה כדי לבחור אותה{wide ? ', ועם Shift מוסיפים אותה לבחירה' : ''}.</p>
          <ul className="cv-layers">
            {[...doc.scene].reverse().map((l) => (
              <li key={l.id} className={cx(!l.visible && 'is-off')}>
                <button className="cv-layers__name" onClick={(e) => { if (BACKDROP.has(l.id) || l.id === BG_GRAD) { openTool('colors'); return } if (e.shiftKey && !l.locked) { toggle(l.id); return } select(l.id); if (!wide) setSheet(false) }}>
                  <span className="cv-layers__sw" style={{ background: l.kind === 'shape' ? show(l.fill) : l.kind === 'text' ? show(l.color) : 'var(--line)' }} aria-hidden="true" />
                  <b>{layerName(l)}</b>
                </button>
                {!BACKDROP.has(l.id) && l.id !== BG_GRAD && <>
                  <IconBtn label={`${layerName(l)} למעלה`} onClick={() => commit(moveLayer(doc, l.id, 'up'))}><ArrowUp /></IconBtn>
                  <IconBtn label={`${layerName(l)} למטה`} onClick={() => commit(moveLayer(doc, l.id, 'down'))}><ArrowDown /></IconBtn>
                  <IconBtn label={l.locked ? `שחרור ${layerName(l)}` : `נעילת ${layerName(l)}`} onClick={() => setL(l.id, { locked: !l.locked })}>{l.locked ? <Lock /> : <LockOpen />}</IconBtn>
                </>}
                <IconBtn label={l.visible ? `הסתרת ${layerName(l)}` : `הצגת ${layerName(l)}`} onClick={() => setL(l.id, { visible: !l.visible })}>{l.visible ? <Eye /> : <EyeOff />}</IconBtn>
              </li>
            ))}
          </ul>
        </div>
      )}
      {tool === 'file' && (
        <div className="cv-p">
          <div className="cv-field">
            <div className="cv-field__top"><label htmlFor="cv-name">שם העיצוב</label></div>
            <input id="cv-name" className="ui-input" value={meta.name} maxLength={100} onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))} />
          </div>
          <p className="cv-hint">סוג הפלייר: {TYPE_LABEL[doc.base.type]}. העיצוב פרטי לכם, ונשמר עם גרסאות קודמות.{proSave ? '' : ' כרגע נשמרים חלקי התבנית. טקסט חופשי, צורות, מדבקות, תמונות וסיבוב נכנסים לשיתוף, ויישמרו אחרי שהשמירה המתקדמת תופעל.'}</p>
          <div className="cv-row">
            <Btn variant="dark" busy={saving} onClick={save}><Check /> שמירה</Btn>
            {meta.version > 0 && <Btn variant="danger" onClick={() => setDelOpen(true)}><Trash2 /> מחיקת העיצוב</Btn>}
          </div>
          {templates.canEdit && <Btn variant="soft" onClick={() => setTplSave(true)}><LayoutTemplate /> שמירה כתבנית לכל הקמפיינים</Btn>}
          {histApi && !histOff && meta.version > 1 && <Btn variant="ghost" onClick={() => setHistOpen(true)}><History /> גרסאות קודמות</Btn>}
          {wide && <Btn size="sm" variant="ghost" onClick={() => setKeysOpen(true)}><Keyboard /> קיצורי מקלדת</Btn>}
        </div>
      )}
    </>

  return (
    <div className="cv" role="dialog" aria-modal="true" aria-label={`עורך הפלייר: ${meta.name}`} onKeyDown={onKey}>
      <header className="cv__top">
        <IconBtn label="יציאה מהעורך" onClick={exit}><ArrowRight /></IconBtn>
        <button type="button" className="cv__name" onClick={() => openTool('file')} title="שם העיצוב">
          <b>{meta.name || 'בלי שם'}</b><small className={dirty || meta.version === 0 ? 'is-unsaved' : 'is-saved'}>{saving ? 'שומרים…' : dirty || meta.version === 0 ? 'לא נשמר' : 'נשמר'}</small>
        </button>
        {wide && layer?.kind === 'text' && !multi && !layer.locked && (() => {
          const f = fonts.find((x) => x.id === fontIdOf(doc, layer))
          return <TextBar key={layer.id} l={layer} fontMenu={<>
              <FontPicker names fonts={fonts} value={faceOf(fontIdOf(doc, layer), layer.weight, fonts)} sample="" onPick={(id, exact) => commit(inFont(docRef.current, { line: { of: layer.id, font: id }, exact }, fonts))} onPeek={(id, exact) => setPeek(id === undefined ? null : { line: { of: layer.id, font: id }, exact })} />
              <button type="button" className="tb__all" onClick={() => { commit(allInFont(docRef.current, fontIdOf(docRef.current, layer))); toast('כל הפלייר בגופן הזה') }}>להחיל את הגופן על כל הפלייר</button>
            </>} family={familyOf(layer, res)} fontName={f ? fontMeta(f).group : 'Heebo'} color={show(layer.gradient?.from ?? layer.color)} weights={weightChoices(f ?? null)}
            size={Math.round(ink(layer)?.size ?? layer.size)} onSize={(v) => setL(layer.id, sized(docRef.current, layer, v, facts, res), `size:${layer.id}`)}
            set={(p, k) => setL(layer.id, p, k)} onColor={() => openE('color')} onEffects={() => openE('effects')} />
        })()}
        <span className="cv__hist">
          <IconBtn label="ביטול פעולה" onClick={undo} disabled={!past.length}><Undo2 /></IconBtn>
          <IconBtn label="שחזור פעולה" onClick={redo} disabled={!future.length}><Redo2 /></IconBtn>
        </span>
        <Btn size="sm" variant={dirty || meta.version === 0 ? 'dark' : 'ghost'} className="cv__save" busy={saving} onClick={save} disabled={!dirty && meta.version > 0}>{dirty || meta.version === 0 ? 'שמירה' : <><Check /> נשמר</>}</Btn>
        <Btn size="sm" variant="primary" aria-label="שיתוף" onClick={() => setExportOpen(true)} disabled={!draft}><Share2 aria-hidden="true" /> <span className="cv__sharet">שיתוף</span></Btn>
      </header>

      {draftErr && (
        <div className="cv__note">
          {unavailable
            ? <Banner tone="warn">פלייר מסוג "{TYPE_LABEL[doc.base.type]}" לא זמין בשלב הזה של הקמפיין, ולכן אין לו מספרים. אפשר לערוך ולשמור, אבל לא לשתף.</Banner>
            : <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={loadDraft}><RefreshCw /> לנסות שוב</Btn>}>{draftErr}</Banner>}
        </div>
      )}

      <div className="cv__body">
        {wide && (
          <nav className="cv__rail" aria-label="כלים">
            {TOOLS.map(({ id, label, icon: I }) => (
              <button key={id} type="button" aria-pressed={!sel && !multi && tool === id} onClick={() => openTool(id)}><I aria-hidden="true" /><span>{label}</span></button>
            ))}
          </nav>
        )}

        <section className={cx('cv__panel', !wide && sheet && 'is-open')} aria-label={panelTitle} hidden={!wide && !sheet}>
          <div className="cv__ph">
            {!wide && <span className="cv__grip" aria-hidden="true" />}
            <h2>{panelTitle}</h2>
            {(layer || multi) && wide && <IconBtn label="ביטול הבחירה" onClick={() => select(null)}><X /></IconBtn>}
            {!wide && <IconBtn label="סיום" onClick={() => setSheet(false)}><Check /></IconBtn>}
          </div>
          {layer && !multi && wide && (
            <div className="cv-etabs"><SubTabs label="כלי הרכיב" items={etools.map((id) => ({ id, label: ET[id].label }))} value={etool} onChange={setEtool} /></div>
          )}
          <div className="cv__pb">{panel}</div>
        </section>

        <div ref={wrap} className="cv__stage" onPointerDown={(e) => { if (e.target === e.currentTarget && !drag.current && !pinch.current) select(null) }} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
          <div ref={frame} className={cx('cv__frame', sel && 'has-sel')} style={{ width: fw, height: (fw * H) / W }} dir="ltr" tabIndex={0}
            aria-label="הפלייר. לחיצה בוחרת שכבה, גרירה מזיזה, הידיות משנות גודל ומסובבות, חיצים מזיזים, Delete מסיר"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={cancelDrag} onPointerLeave={() => setHover(null)}
            onDoubleClick={(e) => { const p = rel(e); const id = hitTest(p.x, p.y, false); const l = doc.scene.find((x) => x.id === id); if (!l) return; if (l.id !== sel) select(l.id); if (isFact(l)) { toast('זה מספר מהקמפיין, והוא מתעדכן לבד.', 'info'); return } if (wide && l.kind === 'text' && !l.locked) { setTyping(l.id); return } if (etoolsFor(l).includes('edit')) openE('edit') }}>
            <canvas ref={canvas} role="img" aria-label={`פלייר: ${doc.base.content.headline}`} />
            {typing && layer?.id === typing && layer.kind === 'text' && (
              <TypeOver l={layer} value={isContent(layer) ? doc.base.content[layer.binding as 'title'] : layer.text} max={isContent(layer) ? TEXT_MAX[layer.binding as 'title'] : 500}
                family={familyOf(layer, res)} color={show(layer.gradient?.from ?? layer.color)} W={W} H={H} scale={fw / W}
                onChange={(v) => { if (isContent(layer)) setText(layer.binding as (typeof EDITABLE)[number], v); else setL(layer.id, { text: v }, `t:${layer.id}`) }} onEnd={() => setTyping(null)} />
            )}
            {grid && <span className="cv__grid" aria-hidden="true"><i className="is-v1" /><i className="is-v2" /><i className="is-h1" /><i className="is-h2" /><b /></span>}
            {guides.x.map((g, i) => <span key={`x${i}`} className="cv__guide is-x" style={{ left: `${g * 100}%` }} aria-hidden="true" />)}
            {guides.y.map((g, i) => <span key={`y${i}`} className="cv__guide is-y" style={{ top: `${g * 100}%` }} aria-hidden="true" />)}
            {over && <span className="cv__hov" style={frameOf(over).style} aria-hidden="true" />}
            {box && layer && !typing && !ghost && (
              <span className={cx('cv__sel', layer.locked && 'is-locked', holding && 'is-held')} style={box.style}>
                {!layer.locked && <>
                  {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                  {layer.id !== 'logo' && box.h >= 26 && (['w', 'e'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                  {turn && <i data-h="rot" className={`is-rot is-at-${turn}`} title="סיבוב"><RotateCw aria-hidden="true" /></i>}
                </>}
              </span>
            )}
            {multi && group.map((id) => { const l = doc.scene.find((x) => x.id === id); if (!l) return null; const b = boxOf(doc, l, ink); return <span key={id} className="cv__gm" style={{ left: `${b.x0 * 100}%`, top: `${b.y0 * 100}%`, width: `${(b.x1 - b.x0) * 100}%`, height: `${(b.y1 - b.y0) * 100}%` }} aria-hidden="true" /> })}
            {gbox && (
              <span className="cv__sel is-group" style={{ left: `${gbox.left}%`, top: `${gbox.top}%`, width: `${gbox.width}%`, height: `${gbox.height}%` }} />
            )}
            {marq && <span className="cv__marq" aria-hidden="true" style={{ left: `${Math.min(marq.x0, marq.x1) * 100}%`, top: `${Math.min(marq.y0, marq.y1) * 100}%`, width: `${Math.abs(marq.x1 - marq.x0) * 100}%`, height: `${Math.abs(marq.y1 - marq.y0) * 100}%` }} />}
          </div>
          {(styleClip || addMode) && (
            <div className="cv__tip" role="status">
              {styleClip ? <><Paintbrush aria-hidden="true" /><span>לוחצים על רכיב כדי להדביק עליו את הסגנון.</span></> : <><SquareDashedMousePointer aria-hidden="true" /><span>לוחצים על עוד רכיבים כדי לבחור כמה ביחד.</span></>}
              <Btn size="sm" variant="ghost" onClick={() => { setStyleClip(null); setAddMode(false) }}>{styleClip ? 'ביטול' : 'סיום'}</Btn>
            </div>
          )}
        </div>
        {(layer || multi) && !typing && !ghost && !(sheet && !wide) && (
          <div className={cx('cv__acts', holding && 'is-held')} role="toolbar" aria-label={multi ? 'פעולות על הרכיבים שנבחרו' : 'פעולות על הרכיב'}>
            {multi ? <>
              <Btn size="sm" variant="soft" onClick={() => setSheet(true)}><AlignCenterHorizontal aria-hidden="true" /> יישור</Btn>
              <IconBtn label="שכפול" onClick={() => dupMany(group)}><Copy /></IconBtn>
              <IconBtn label="העתקה" onClick={() => doCopy(group)}><ClipboardPaste /></IconBtn>
              <IconBtn label="הוספה והסרה מהבחירה" aria-pressed={addMode} onClick={() => setAddMode((v) => !v)}><SquareDashedMousePointer /></IconBtn>
              <IconBtn label="מחיקה" onClick={() => delMany(group)}><Trash2 /></IconBtn>
            </> : layer && <>
              {etools.includes('edit') && layer.kind === 'text' && !layer.locked && <Btn size="sm" variant="soft" onClick={() => { if (wide) setTyping(layer.id); else openE('edit') }}><Pencil aria-hidden="true" /> עריכה</Btn>}
              {!isFact(layer) && <IconBtn label="שכפול" onClick={dup}><Copy /></IconBtn>}
              <IconBtn label="העתקת סגנון" onClick={() => copyStyle(layer)}><Paintbrush /></IconBtn>
              <IconBtn label="בחירה של כמה רכיבים" aria-pressed={addMode} onClick={() => setAddMode((v) => !v)}><SquareDashedMousePointer /></IconBtn>
              {(wide || layer.locked) && <IconBtn label={layer.locked ? 'שחרור' : 'נעילה'} onClick={() => setL(layer.id, { locked: !layer.locked })}>{layer.locked ? <Unlock /> : <Lock />}</IconBtn>}
              {wide && <IconBtn label="קדימה" onClick={() => commit(moveLayer(doc, layer.id, 'front'))}><BringToFront /></IconBtn>}
              <IconBtn label={removable(layer) ? 'מחיקה' : 'הסתרה'} onClick={del}>{removable(layer) ? <Trash2 /> : <EyeOff />}</IconBtn>
            </>}
          </div>
        )}
        {!wide && zoom !== 1 && <Btn size="sm" variant="dark" className="cv__fit" onClick={() => zoomBy(0)}><Maximize aria-hidden="true" /> {Math.round(zoom * 100)}% · חזרה לגודל המסך</Btn>}
        {wide && (
          <div className="cv__zoom" role="group" aria-label="זום">
            <IconBtn label="הקטנה" title="הקטנה (Ctrl -)" disabled={zoom <= 0.5} onClick={() => zoomBy(0.8)}><ZoomOut /></IconBtn>
            <Btn size="sm" variant="soft" className="num" title="גודל אמיתי" onClick={() => setZoom(Math.min(4, W / fit))}>{Math.round((fw / W) * 100)}%</Btn>
            <IconBtn label="הגדלה" title="הגדלה (Ctrl +)" disabled={zoom >= 4} onClick={() => zoomBy(1.25)}><ZoomIn /></IconBtn>
            <IconBtn label="התאמה למסך" title="התאמה למסך (Ctrl 0)" aria-pressed={zoom === 1} onClick={() => zoomBy(0)}><Maximize /></IconBtn>
            <IconBtn label="קווי עזר" title="קווי עזר: שלישים ושוליים בטוחים" aria-pressed={grid} onClick={() => setGrid((v) => !v)}><Grid3x3 /></IconBtn>
          </div>
        )}
      </div>

      {!wide && (
        <nav className="cv__bar" aria-label={multi ? 'כלים לרכיבים שנבחרו' : layer ? `כלים ל${layerName(layer)}` : 'כלים'}>
          {(layer || multi) && <button type="button" className="cv__done" onClick={() => select(null)} aria-label="ביטול הבחירה"><X /></button>}
          {multi
            ? <>
              <button type="button" aria-pressed={sheet} onClick={() => setSheet(true)}><AlignCenterHorizontal aria-hidden="true" /><span>יישור</span></button>
              <button type="button" onClick={() => dupMany(group)}><Copy aria-hidden="true" /><span>שכפול</span></button>
              <button type="button" aria-pressed={addMode} onClick={() => setAddMode((v) => !v)}><SquareDashedMousePointer aria-hidden="true" /><span>בחירה</span></button>
              <button type="button" onClick={() => delMany(group)}><Trash2 aria-hidden="true" /><span>מחיקה</span></button>
            </>
            : layer
            ? etools.map((id) => { const { label, icon: I } = ET[id]; return <button key={id} type="button" aria-pressed={sheet && etool === id} onClick={() => openE(id)}><I aria-hidden="true" /><span>{label}</span></button> })
            : TOOLS.map(({ id, label, icon: I }) => <button key={id} type="button" aria-pressed={sheet && tool === id} onClick={() => openTool(id)}><I aria-hidden="true" /><span>{label}</span></button>)}
        </nav>
      )}

      <Modal open={leave} onClose={() => setLeave(false)} title="לצאת בלי לשמור?" sub="השינויים האחרונים לא נשמרו."
        foot={<><Btn variant="ghost" onClick={() => { setLeave(false); clearAutosave(c.id, meta.id); onClose() }}>יציאה בלי שמירה</Btn><Btn variant="dark" busy={saving} onClick={async () => { await save(); setLeave(false) }}>שמירה</Btn></>} />
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="למחוק את העיצוב?" sub={`"${meta.name}" יימחק לגמרי, כולל הגרסאות הקודמות שלו.`}
        foot={<><Btn variant="ghost" onClick={() => setDelOpen(false)}>ביטול</Btn><Btn variant="danger" busy={saving} onClick={remove}><Trash2 /> מחיקה</Btn></>} />
      <Modal open={baseOnly} onClose={() => setBaseOnly(false)} title="לשמור את חלקי התבנית?" width={520}
        sub="כרגע נשמרים חלקי התבנית: הטקסטים, המספרים, הצבעים, הגופנים והמקומות שלהם. טקסט חופשי, צורות, מדבקות, תמונות, סיבוב ואפקטים יישמרו אחרי שהשמירה המתקדמת תופעל."
        foot={<><Btn variant="ghost" onClick={() => setBaseOnly(false)}>ביטול</Btn><Btn variant="dark" busy={saving} onClick={async () => { setBaseOnly(false); await doSave(true) }}>לשמור את חלקי התבנית</Btn></>}>
        <p className="cv-hint">שיתוף והורדה כוללים את כל מה שרואים עכשיו, כך שאפשר לשתף את הפלייר המלא כבר עכשיו.</p>
      </Modal>
      <Modal open={keysOpen} onClose={() => setKeysOpen(false)} title="קיצורי מקלדת" width={520} foot={<Btn variant="dark" onClick={() => setKeysOpen(false)}>סגירה</Btn>}>
        <dl className="cv-keys">{KEYS.map(([k, t]) => <div key={t}><dt dir="ltr">{k}</dt><dd>{t}</dd></div>)}</dl>
      </Modal>
      {histOpen && histApi && (
        <HistorySheet cid={c.id} h={histApi} target={meta} fonts={fonts} demo={c.demo === true} dirty={dirty}
          onRestored={(m, d) => { showVersion(m, d); setHistOpen(false) }}
          onConflict={reloadSaved}
          onUnavailable={() => setHistOff(true)}
          onClose={() => setHistOpen(false)} />
      )}
      {tplSave && <SaveTemplate cid={c.id} doc={doc} facts={facts} res={res} has={has} fonts={fonts} codes={codes} editing={tplEdit} onClose={() => setTplSave(false)}
        onDone={(m) => { setTplSave(false); setTplEdit(m); void templates.reload() }} />}
      {exportOpen && <ExportSheet doc={doc} name={meta.name} fonts={fonts} onClose={() => setExportOpen(false)} />}
    </div>
  )
}

const thumbCache = new Map<string, string>()
const thumbOf = (b: (typeof BACKDROPS)[number]) => { let u = thumbCache.get(b.id); if (!u) { u = renderBackdrop(b, 160); thumbCache.set(b.id, u) } return u }

/* ---------- panels ---------- */
/** The flyer in another font. An exact thickness goes to every line of that font; otherwise each line keeps its own, in the new font's cuts. */
const inFont = (d: ProDoc, { exact, line, ...ids }: FontPeek, fonts: StudioFont[]): ProDoc => {
  const to = (id: string | null | undefined) => (exact && id ? weightOf(fonts.find((f) => f.id === id) ?? null) : null)
  if (line) return { ...d, scene: d.scene.map((l) => (l.id === line.of && l.kind === 'text' ? { ...l, font: asLineFont(d, line.font), weight: to(line.font) ?? l.weight } : l)) }
  const w: Record<string, Weight | null> = { brand: to(ids.fontId), number: to(ids.numberFontId) }
  return { ...d, base: { ...d.base, ...ids }, scene: d.scene.map((l) => (l.kind === 'text' && w[l.font] ? { ...l, weight: w[l.font]! } : l)) }
}
/** The font a line is really in; null is the default. */
const fontIdOf = (d: ProDoc, l: ProText): string | null => (l.font === 'brand' ? d.base.fontId : l.font === 'number' ? d.base.numberFontId : l.font === 'default' ? null : l.font)
/** The cut of a font that this weight is really drawn in: the one to mark in the list. */
const faceOf = (id: string | null, weight: Weight, fonts: StudioFont[]) => { const f = fonts.find((x) => x.id === id), all = f ? thicknesses(f) : []; return all.length > 1 ? nearestWeight(all, weight)?.font.id ?? id : id }
/** How a line asks for a font: by the flyer's own two where that is the same one, so changing those carries it along. */
const asLineFont = (d: ProDoc, id: string | null) => (id === d.base.fontId ? 'brand' : id === d.base.numberFontId ? 'number' : id ?? 'default')
/** One font for the whole flyer: every line follows it, numbers too. */
const allInFont = (d: ProDoc, id: string | null): ProDoc => ({ ...d, base: { ...d.base, fontId: id, numberFontId: id }, scene: d.scene.map((l) => (l.kind === 'text' && l.font !== 'number' ? { ...l, font: 'brand' } : l)) })
/** Mouse resting on a choice shows it; leaving takes it back. */
const rest = (on: () => void, off: () => void) => ({ onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') on() }, onPointerLeave: off })
/** The flyer in other colours: what follows the palette changes by itself, and a text in its own shade joins it. White and ink stay, they sit on coloured shapes. */
const inPalette = (d: ProDoc, palette: FlyerDoc['palette']): ProDoc => ({
  ...d,
  base: { ...d.base, palette, layers: d.base.layers.map((l) => ({ ...l, color: l.id === 'value' || l.id === 'badge' ? palette.accent : textColor(palette.bg) })) },
  scene: d.scene.map((l) => {
    if (l.kind !== 'text' || !l.binding || !l.color.startsWith('#')) return l
    if (['#ffffff', '#1f2530'].includes(l.color)) return contrast(l.color, palette.accent) < 3 ? { ...l, color: '@onAccent' } : l
    return { ...l, color: l.binding === 'title' || l.binding === 'footer' ? '@highlight' : '@fg' }
  }),
})
type ThumbArgs = { doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has }
const tplDoc = (from: ProDoc, t: Template, has: Has) => { const d = withoutDesign(from); return recompose(d, applyLayout(applyLook(d.base, t.look), t.layout, !!has.value), has) }
function TemplatesPanel({ doc, facts, res, has, campaignLook, onPick, fonts, onDesign, onGhost, pinned, canPin, canEdit, pinning, onPin, cid, demo, templates, editing, onOwn, onEditOwn, onSaveOwn, onStopOwn, onBlank }: ThumbArgs & {
  cid: string; demo: boolean; templates: Templates; editing: TemplateMeta | null; onOwn: (t: ProDoc) => void; onEditOwn: (m: TemplateMeta, t: ProDoc) => void; onSaveOwn: () => void; onStopOwn: () => void; onBlank: () => void
  campaignLook: StudioTheme; onPick: (t: Template) => void; fonts: StudioFont[]; onDesign: (x: Design) => void; onGhost: (g: Ghost | null) => void; pinned: boolean; canPin: boolean; canEdit: boolean; pinning: boolean; onPin: () => void
}) {
  const layout = layoutOf(doc.base)
  const still = useMemo(() => doc, [JSON.stringify([doc.base.content, doc.base.format, doc.base.logo?.length, doc.scene.filter((l) => l.id.startsWith('u-')).length])]) // eslint-disable-line react-hooks/exhaustive-deps
  const key = JSON.stringify([doc.base, doc.scene.filter((l) => l.id.startsWith('u-')).length, has])
  // Thumbnails follow the design's texts, fonts and size, but not every drag.
  const looks = useMemo(() => lookOrder(campaignLook).map((look) => ({ look, d: tplDoc(doc, { look, layout }, has) })), [key, campaignLook, layout]) // eslint-disable-line react-hooks/exhaustive-deps
  const lays = useMemo(() => LAYOUTS.map((l) => ({ l, d: tplDoc(doc, { look: doc.base.theme, layout: l }, has) })), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cv-p">
      {templates.canEdit && <TemplateMaker editing={editing} onSave={onSaveOwn} onBlank={onBlank} onStop={onStopOwn} />}
      <DesignShelf doc={still} facts={facts} res={res} has={has} fonts={fonts} onPick={onDesign} onPeek={onGhost}
        mine={(m) => <TemplateCards moment={m} cid={cid} demo={demo} doc={still} facts={facts} res={res} has={has} fonts={fonts} list={templates} onPick={onOwn} onEdit={onEditOwn} onPeek={onGhost} />} />
      <h3 className="cv-h">סגנון</h3>
      <div className="cv-tpls">
        {looks.map(({ look, d }) => (
          <button key={look} type="button" className="cv-tpl" aria-pressed={doc.base.theme === look} onClick={() => { onGhost(null); onPick({ look, layout }) }} {...rest(() => onGhost({ doc: d, res }), () => onGhost(null))}>
            <ProThumb doc={d} facts={facts} res={res} width={150} />
            <span>{LOOKS[look].label}{look === campaignLook && <em>הקמפיין</em>}</span>
          </button>
        ))}
      </div>
      <h3 className="cv-h">פריסה</h3>
      <div className="cv-tpls">
        {lays.map(({ l, d }) => (
          <button key={l} type="button" className="cv-tpl" aria-pressed={layout === l} onClick={() => { onGhost(null); onPick({ look: doc.base.theme, layout: l }) }} {...rest(() => onGhost({ doc: d, res }), () => onGhost(null))} title={LAYOUT_LABEL[l].d}>
            <ProThumb doc={d} facts={facts} res={res} width={150} />
            <span>{LAYOUT_LABEL[l].t}</span>
          </button>
        ))}
      </div>
      <p className="cv-hint">החלפת תבנית מסדרת מחדש את חלקי התבנית. מה שהוספתם בעצמכם נשאר.</p>
      {canPin && (
        <div className="cv-pin">
          <div><b>{pinned ? 'זו התבנית של הקמפיין' : 'לרוץ עם העיצוב הזה?'}</b><small>{canEdit ? 'כל פלייר חדש בקמפיין יתחיל בסגנון, בגופנים ובפריסה האלה. אפשר לשנות בכל רגע.' : 'את התבנית של הקמפיין קובע בעל הקמפיין. אפשר לשמור את הפריסה במכשיר הזה.'}</small></div>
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
const AI_EXAMPLES = ['חגיגי ושמח, המספר בגדול', 'יוקרתי ומכובד', 'יום אחרון למבצע', 'חנוכה, לילה עם אורות', 'תודה לכל המשתתפים', 'כמו כתבה, מיושר לימין']
function AiPanel({ doc, facts, res, has, campaignLook, onPick, fonts, onDesign, onGhost }: ThumbArgs & { campaignLook: StudioTheme; onPick: (t: Template) => void; fonts: StudioFont[]; onDesign: (x: Design) => void; onGhost: (g: Ghost | null) => void }) {
  const [q, setQ] = useState('')
  const [out, setOut] = useState<{ t: Template; d: ProDoc }[] | null>(null)
  const [moments, setMoments] = useState<Design[]>([])
  const go = (s = q) => {
    setOut(suggestTemplates(s, campaignLook).map((t) => ({ t, d: tplDoc(doc, t, has) })))
    setMoments(designsFor(s))
  }
  return (
    <div className="cv-p">
      <div className="cv-ai">
        <label htmlFor="cv-ai-q" className="cv-h">איזה פלייר בא לכם?</label>
        <textarea id="cv-ai-q" className="ui-textarea" rows={2} maxLength={200} value={q} placeholder="למשל: חגיגי לסוף היום, עם המספר בגדול" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go() } }} />
        <div className="cv-chips">{AI_EXAMPLES.map((x) => <button key={x} type="button" className="ui-chip" onClick={() => { setQ(x); go(x) }}>{x}</button>)}</div>
        <Btn variant="dark" onClick={() => go()}><WandSparkles /> הצעות לעיצוב</Btn>
      </div>
      {!AI_DESIGNER_LIVE && <p className="cv-hint">מעצב ה-AI עוד לא מחובר, כי הוא שירות בתשלום שמחכה לאישור. בינתיים ההצעות נבחרות לפי המילים שכתבתם מתוך התבניות של GiveMitz, בלי עלות.</p>}
      {moments.length > 0 && <DesignShelf only={moments} doc={doc} facts={facts} res={res} has={has} fonts={fonts} onPick={onDesign} onPeek={onGhost} />}
      {out && (
        <div className="cv-tpls">
          {out.map(({ t, d }, i) => (
            <button key={`${t.look}-${t.layout}-${i}`} type="button" className="cv-tpl" aria-pressed={doc.base.theme === t.look && layoutOf(doc.base) === t.layout} onClick={() => onPick(t)}>
              <ProThumb doc={d} facts={facts} res={res} width={150} />
              <span>{LOOKS[t.look].label} · {LAYOUT_LABEL[t.layout].t}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function FontsPanel({ fonts, doc, onPick, onPeek, onPair }: { onPair: (p: FontPeek) => void; fonts: StudioFont[]; doc: ProDoc; onPeek: (p: FontPeek | null) => void; onPick: (k: 'fontId' | 'numberFontId', id: string | null, exact: boolean) => void }) {
  const [k, setK] = useState<'fontId' | 'numberFontId'>('fontId')
  return (
    <div className="cv-p">
      <PairShelf fonts={fonts} value={doc.base} onPair={onPair} onPeek={onPeek} />
      <h3 className="cv-h">כל הגופנים</h3>
      <Seg label="איזה גופן" items={[{ id: 'fontId', label: 'גופן הטקסטים' }, { id: 'numberFontId', label: 'גופן המספרים' }]} value={k} onChange={setK} />
      <p className="cv-hint">{k === 'fontId' ? 'חל על כל הטקסטים בפלייר. טקסט מסוים יכול לעבור לגופן המספרים מכלי הגופן שלו.' : 'חל על המספר הגדול ועל כל טקסט שבחרתם לו את גופן המספרים.'}</p>
      <FontPicker fonts={fonts} value={doc.base[k]} sample={k === 'fontId' ? doc.base.content.headline : '1,240 3,600'} onPick={(id, exact) => onPick(k, id, exact)} onPeek={(id, exact) => onPeek(id === undefined ? null : { [k]: id, exact })} />
    </div>
  )
}

function FactsBox({ draft, err, onRefresh }: { draft: FlyerDraft | null; err: string | null; onRefresh: () => void }) {
  return (
    <div className="cv-facts">
      <div className="cv-facts__h"><b>מספרים מהקמפיין</b><button type="button" className="ui-link" onClick={onRefresh}><RefreshCw aria-hidden="true" /> רענון</button></div>
      {!draft && !err && <><Skel h={40} /><Skel h={40} /></>}
      {draft && (draft.metrics.length
        ? <ul>{draft.metrics.map((m, i) => <li key={i}><b className="num" dir="ltr">{m.value}</b><span>{m.label}</span></li>)}</ul>
        : <p className="cv-hint">לסוג הזה אין מספרים. הפלייר מציג רק טקסט.</p>)}
      {draft && <p className="cv-hint">נכון לשעה {timeHe(draft.asOf)}. רק דיווחים מאושרים נספרים, והמספרים נקראים שוב לפני כל שיתוף.{draft.groupScoped ? ' הנתונים של הקבוצה שלכם בלבד, וזה כתוב על הפלייר.' : ''}</p>}
    </div>
  )
}

const SHADOWS: { id: string; label: string; v: ProShadow | null }[] = [
  { id: 'none', label: 'בלי', v: null },
  { id: 'soft', label: 'צל רך', v: { color: '#000000', blur: 18, x: 0, y: 6 } },
  { id: 'hard', label: 'צל חד', v: { color: '#000000', blur: 0, x: 5, y: 5 } },
  { id: 'glow', label: 'זוהר', v: { color: '@accent', blur: 30, x: 0, y: 0 } },
  { id: 'lift', label: 'הרמה', v: { color: '#000000', blur: 36, x: 0, y: 14 } },
]
function ElemPanel({ shown, sizeTo, onAlign, onPeek, onFont, onAllFont, onTry, layer: l, tool, doc, facts, fonts, show, used, onText, set, onLive, onLiveEnd, onImage, onMove, onDup, onDel, onCopyStyle }: {
  /** the size the letters are really drawn at */ shown: number; sizeTo: (v: number) => Partial<ProText>; onAlign: (e: Edge) => void; onPeek: (p: FontPeek | null) => void; onFont: (p: FontPeek) => void; onAllFont: (id: string | null) => void; onTry: (w: Weight | null) => void; layer: ProLayer; tool: ETool; doc: ProDoc; facts: Record<string, unknown>; fonts: StudioFont[]; show: (v: ColorRef) => string; used: string[]; onCopyStyle: () => void
  onText: (k: (typeof EDITABLE)[number], v: string) => void; set: (p: Partial<ProLayer>, key?: string) => void
  onLive: (p: Partial<ProLayer>) => void; onLiveEnd: () => void; onImage: (f?: File) => void
  onMove: (to: 'front' | 'back' | 'up' | 'down') => void; onDup: () => void; onDel: () => void
}) {
  const tokens: { v: ColorRef; label: string }[] = [{ v: '@accent', label: 'צבע ההדגשה' }, { v: '@fg', label: 'צבע הטקסט' }, { v: '@bg', label: 'צבע הרקע' }]
  const palette = [...new Set(['#ffffff', '#1f2530', ...Object.values(LOOKS).map((x) => x.accent), '#ff5a6e', '#2f6bff'])]
  const removable = isFree(l) || l.id.startsWith('o-')
  const choices = l.kind === 'text' ? weightChoices(fonts.find((f) => f.id === fontIdOf(doc, l)) ?? null) : []
  const weights = l.kind === 'text' && choices.length > 0 && <>
    <h3 className="cv-h">משקל השורה הזאת</h3>
    <div className="ui-seg" role="group" aria-label="משקל השורה הזאת">
      {choices.map((x) => <button key={x.weight} type="button" className={`cv-wt is-${x.weight}`} aria-pressed={nearestWeight(choices, l.weight) === x} onClick={() => { onTry(null); set({ weight: x.weight }) }} {...rest(() => onTry(x.weight), () => onTry(null))}>{x.label}</button>)}
    </div>
  </>
  return (
    <div className="cv-p">
      {tool === 'edit' && l.kind === 'text' && <>
        {isContent(l)
          ? (l.binding === 'headline'
            ? <textarea className="ui-textarea" aria-label={layerName(l)} rows={3} autoFocus value={doc.base.content.headline} maxLength={TEXT_MAX.headline} onChange={(e) => onText('headline', e.target.value)} />
            : <textarea className="ui-textarea" rows={1} aria-label={layerName(l)} autoFocus value={doc.base.content[l.binding as 'title']} maxLength={TEXT_MAX[l.binding as 'title']} onChange={(e) => onText(l.binding as 'title', e.target.value)} />)
          : <textarea className="ui-textarea" aria-label="הטקסט" rows={3} autoFocus value={l.text} maxLength={500} onChange={(e) => set({ text: e.target.value }, `t:${l.id}`)} />}
        <p className="cv-hint">{isContent(l) && 'זה טקסט של התבנית, והוא נשמר תמיד. '}Enter יורד שורה. התיבה מקטינה את האותיות לבד כשהטקסט ארוך.</p>
      </>}
      {tool === 'edit' && l.kind === 'image' && (l.id === 'logo'
        ? <ImageBox label="לוגו" value={doc.base.logo} onPick={onImage} onClear={() => set({ visible: false })} />
        : <label className="cv-upload"><ImagePlus aria-hidden="true" /><span><b>החלפת התמונה</b><small>אותו מקום ואותו גודל, תמונה אחרת.</small></span><input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onImage(e.target.files?.[0]); e.target.value = '' }} /></label>)}
      {tool === 'font' && l.kind === 'text' && <>
        <FontPicker key={l.id} fonts={fonts} value={faceOf(fontIdOf(doc, l), l.weight, fonts)} sample={isFact(l) ? String(facts[l.binding!] ?? '1,240') : isContent(l) ? doc.base.content[l.binding as 'title'] || doc.base.content.headline : l.text} onPick={(id, exact) => onFont({ line: { of: l.id, font: id }, exact })} onPeek={(id, exact) => onPeek(id === undefined ? null : { line: { of: l.id, font: id }, exact })}>
          <div className="cv-row fp__all"><span>הגופן משתנה רק בשורה הזאת.</span><Btn size="sm" variant="soft" onClick={() => onAllFont(fontIdOf(doc, l))}>להחיל על כל הפלייר</Btn></div>
        </FontPicker>
      </>}
      {tool === 'size' && l.kind === 'text' && <>
        <Stepper label="גודל האות" value={Math.round(shown || l.size)} min={10} max={600} onLive={(v) => onLive(sizeTo(v))} onEnd={onLiveEnd} onStep={(v) => set(sizeTo(v), `size:${l.id}`)} />
        <p className="cv-hint">אפשר גם לגרור פינה של המסגרת. גרירה של הצד שוברת את הטקסט לשורות באותו גודל.</p>
      </>}
      {tool === 'color' && l.kind === 'text' && <>
        <Swatches label="צבע הטקסט" value={l.color} tokens={tokens} used={used} colors={palette} show={show} onPick={(v, k) => set({ color: v, gradient: null }, k)} />
        <Toggle2 label="מעבר צבע" on={!!l.gradient} onChange={(v) => set({ gradient: v ? { from: l.color, to: l.color === '@accent' ? '@fg' : '@accent', angle: 90, fromOpacity: 1, toOpacity: 1 } : null })} />
        {l.gradient && <Stepper label="כיוון המעבר" suffix="°" value={l.gradient.angle} min={0} max={360} onLive={(v) => onLive({ gradient: { ...l.gradient!, angle: v } })} onEnd={onLiveEnd} onStep={(v) => set({ gradient: { ...l.gradient!, angle: v } })} />}
      </>}
      {tool === 'format' && l.kind === 'text' && <>
        {weights}
        <h3 className="cv-h">יישור</h3>
        <div className="ui-seg cv-seg-ico" role="group" aria-label="יישור הטקסט">
          {([['right', AlignRight, 'ימין'], ['center', AlignCenter, 'מרכז'], ['left', AlignLeft, 'שמאל']] as const).map(([a, I, t]) => <button key={a} type="button" aria-pressed={l.align === a} aria-label={`יישור ל${t}`} onClick={() => set({ align: a })}><I aria-hidden="true" /></button>)}
        </div>
        <Stepper label="ריווח בין אותיות" value={l.spacing} min={0} max={16} onLive={(v) => onLive({ spacing: v })} onEnd={onLiveEnd} onStep={(v) => set({ spacing: v })} />
        <Stepper label="גובה שורה" value={Math.round(l.lineHeight * 100)} suffix="%" min={85} max={200} onLive={(v) => onLive({ lineHeight: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ lineHeight: v / 100 })} />
      </>}
      {tool === 'effects' && l.kind === 'text' && <>
        <div className="cv-fx">
          {SHADOWS.map((s) => (
            <button key={s.id} type="button" className="ui-tile" aria-pressed={same(l.shadow, s.v)} onClick={() => set({ shadow: s.v })}>
              <span style={{ textShadow: s.v ? `${s.v.x / 3}px ${s.v.y / 3}px ${s.v.blur / 3}px ${show(s.v.color)}` : undefined }}>אב</span>{s.label}
            </button>
          ))}
        </div>
        <Toggle2 label="רקע מאחורי הטקסט, שיהיה קריא על תמונה" on={!!l.scrim} onChange={(v) => set({ scrim: v } as Partial<ProText>)} />
      </>}
      {tool === 'fill' && l.kind === 'shape' && <>
        {l.shape !== 'line'
          ? !isClear(l.gradient) && <Swatches label="צבע המילוי" value={l.fill} tokens={tokens} used={used} colors={palette} show={show} onPick={(v, k) => set({ fill: v, gradient: null }, k)} />
          : <Swatches label="צבע הקו" value={l.stroke} tokens={tokens} used={used} colors={palette} show={show} onPick={(v, k) => set({ stroke: v, fill: v }, k)} />}
        {l.shape !== 'line' && <Toggle2 label="רק קו, בלי מילוי" on={isClear(l.gradient)} onChange={(v) => set(v ? { gradient: CLEAR, strokeWidth: Math.max(6, l.strokeWidth), stroke: l.strokeWidth ? l.stroke : l.fill } : { gradient: null })} />}
        {l.shape !== 'line' && !isClear(l.gradient) && <Toggle2 label="מעבר צבע" on={!!l.gradient && l.gradient.toOpacity > 0} onChange={(v) => set({ gradient: v ? { from: l.fill, to: l.fill === '@accent' ? '@bg' : '@accent', angle: 90, fromOpacity: 1, toOpacity: 1 } : null })} />}
        {l.shape === 'rect' && <Stepper label="פינות מעוגלות" suffix="%" value={Math.round(l.radius * 200)} min={0} max={100} onLive={(v) => onLive({ radius: v / 200 })} onEnd={onLiveEnd} onStep={(v) => set({ radius: v / 200 })} />}
      </>}
      {tool === 'stroke' && l.kind === 'shape' && <>
        <Swatches label="צבע המסגרת" value={l.stroke} tokens={tokens} used={used} colors={palette} show={show} onPick={(v, k) => set({ stroke: v }, k)} />
        <Stepper label="עובי המסגרת" value={l.strokeWidth} min={0} max={50} onLive={(v) => onLive({ strokeWidth: v })} onEnd={onLiveEnd} onStep={(v) => set({ strokeWidth: v })} />
      </>}
      {tool === 'fit' && l.kind === 'image' && <>
        <Seg label="התאמת התמונה" items={[{ id: 'cover', label: 'ממלאת את המסגרת' }, { id: 'contain', label: 'כל התמונה' }]} value={l.fit} onChange={(fit) => set({ fit })} />
        <Stepper label="זום" suffix="%" value={Math.round(l.zoom * 100)} min={100} max={500} onLive={(v) => onLive({ zoom: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ zoom: v / 100 })} />
        <Stepper label="מיקוד לרוחב" suffix="%" value={Math.round(l.cropX * 100)} min={0} max={100} onLive={(v) => onLive({ cropX: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ cropX: v / 100 })} />
        <Stepper label="מיקוד לגובה" suffix="%" value={Math.round(l.cropY * 100)} min={0} max={100} onLive={(v) => onLive({ cropY: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ cropY: v / 100 })} />
        <Stepper label="פינות מעוגלות" suffix="%" value={Math.round(l.radius * 200)} min={0} max={100} onLive={(v) => onLive({ radius: v / 200 })} onEnd={onLiveEnd} onStep={(v) => set({ radius: v / 200 })} />
      </>}
      {tool === 'opacity' && <Stepper label="אטימות" suffix="%" value={Math.round(l.opacity * 100)} min={0} max={100} onLive={(v) => onLive({ opacity: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ opacity: v / 100 })} />}
      {tool === 'position' && <>
        <h3 className="cv-h">יישור לעמוד</h3>
        <div className="cv-grid3">
          {([
            ['ימין', AlignEndVertical, 'right'], ['מרכז', AlignCenterVertical, 'centerX'], ['שמאל', AlignStartVertical, 'left'],
            ['למעלה', AlignStartHorizontal, 'top'], ['באמצע', AlignCenterHorizontal, 'centerY'], ['למטה', AlignEndHorizontal, 'bottom'],
          ] as const).map(([t, I, e]) => <button key={t} type="button" className="ui-tile" disabled={l.locked} onClick={() => onAlign(e)}><I aria-hidden="true" />{t}</button>)}
        </div>
        <Stepper label="סיבוב" suffix="°" value={Math.round(l.rotation)} min={-180} max={180} onLive={(v) => onLive({ rotation: v })} onEnd={onLiveEnd} onStep={(v) => set({ rotation: v })} />
        <h3 className="cv-h">מיקום וגודל מדויקים</h3>
        <div className="cv-xywh">
          {([['x', 'המרכז, מימין', -50, 150], ['y', 'המרכז, מלמעלה', -50, 150], ['w', 'רוחב', 1, 200], ['h', 'גובה', 1, 200]] as const).map(([k, t, lo, hi]) => (
            <label key={k}><span>{t}</span>
              <input className="ui-input num" type="number" inputMode="decimal" dir="ltr" min={lo} max={hi} step={0.5} disabled={l.locked}
                value={Math.round((k === 'x' ? 1 - l.x : l[k]) * 1000) / 10}
                onChange={(e) => { const v = Number(e.target.value); if (!Number.isFinite(v)) return; const c = Math.max(lo, Math.min(hi, v)) / 100; set({ [k]: k === 'x' ? 1 - c : c } as Partial<ProLayer>, `xywh:${l.id}:${k}`) }} />
              <em>%</em>
            </label>
          ))}
        </div>
        <h3 className="cv-h">סדר השכבות</h3>
        <div className="cv-grid3 is-4">
          <button type="button" className="ui-tile" onClick={() => onMove('front')}><BringToFront aria-hidden="true" />הכי קדימה</button>
          <button type="button" className="ui-tile" onClick={() => onMove('up')}><ArrowUp aria-hidden="true" />קדימה</button>
          <button type="button" className="ui-tile" onClick={() => onMove('down')}><ArrowDown aria-hidden="true" />אחורה</button>
          <button type="button" className="ui-tile" onClick={() => onMove('back')}><SendToBack aria-hidden="true" />הכי אחורה</button>
        </div>
        <div className="cv-row">
          {!isFact(l) && <Btn size="sm" variant="ghost" onClick={onDup}><Copy /> שכפול</Btn>}
          <Btn size="sm" variant="ghost" onClick={onCopyStyle}><Paintbrush /> העתקת סגנון</Btn>
          <Btn size="sm" variant="ghost" onClick={() => set({ locked: !l.locked })}>{l.locked ? <><Unlock /> שחרור</> : <><Lock /> נעילה</>}</Btn>
          {l.rotation !== 0 && <Btn size="sm" variant="ghost" onClick={() => set({ rotation: 0 })}><RotateCcw /> ישר</Btn>}
          <Btn size="sm" variant="ghost" onClick={onDel}>{removable ? <><Trash2 /> מחיקה</> : <><EyeOff /> הסתרה</>}</Btn>
        </div>
      </>}
    </div>
  )
}

function GroupPanel({ doc, ids, show, used, styleClip, onAlign, onDistribute, onColor, onOpacity, onLiveEnd, onPasteStyle, onMove, onLock, onCopy, onDup, onDel }: {
  doc: ProDoc; ids: string[]; show: (v: ColorRef) => string; used: string[]; styleClip: Style | null
  onAlign: (e: Edge) => void; onDistribute: (a: 'x' | 'y') => void; onColor: (v: ColorRef, key?: string) => void
  onOpacity: (v: number, live: boolean) => void; onLiveEnd: () => void; onPasteStyle: () => void
  onMove: (to: 'front' | 'back' | 'up' | 'down') => void; onLock: (v: boolean) => void; onCopy: () => void; onDup: () => void; onDel: () => void
}) {
  const ls = doc.scene.filter((l) => ids.includes(l.id))
  const locked = ls.every((l) => l.locked)
  const colorable = ls.some((l) => l.kind !== 'image')
  const op = Math.round((ls.reduce((a, l) => a + l.opacity, 0) / Math.max(1, ls.length)) * 100)
  const tokens: { v: ColorRef; label: string }[] = [{ v: '@accent', label: 'צבע ההדגשה' }, { v: '@fg', label: 'צבע הטקסט' }, { v: '@bg', label: 'צבע הרקע' }]
  const palette = [...new Set(['#ffffff', '#1f2530', ...Object.values(LOOKS).map((x) => x.accent)])]
  return (
    <div className="cv-p">
      <p className="cv-hint">הרכיבים זזים ביחד. גרירה של אחד מהם מזיזה את כולם, וחיצים במקלדת מזיזים בצעדים קטנים.</p>
      <h3 className="cv-h">יישור זה לזה</h3>
      <div className="cv-grid3">
        {([
          ['ימין', AlignEndVertical, 'right'], ['מרכז', AlignCenterVertical, 'centerX'], ['שמאל', AlignStartVertical, 'left'],
          ['למעלה', AlignStartHorizontal, 'top'], ['באמצע', AlignCenterHorizontal, 'centerY'], ['למטה', AlignEndHorizontal, 'bottom'],
        ] as const).map(([t, I, e]) => <button key={t} type="button" className="ui-tile" disabled={locked} onClick={() => onAlign(e)}><I aria-hidden="true" />{t}</button>)}
      </div>
      <h3 className="cv-h">רווחים שווים</h3>
      <div className="cv-grid3 is-2">
        <button type="button" className="ui-tile" disabled={ls.length < 3 || locked} onClick={() => onDistribute('x')}><AlignHorizontalSpaceAround aria-hidden="true" />לרוחב</button>
        <button type="button" className="ui-tile" disabled={ls.length < 3 || locked} onClick={() => onDistribute('y')}><AlignVerticalSpaceAround aria-hidden="true" />לגובה</button>
      </div>
      {ls.length < 3 && <p className="cv-hint">רווחים שווים צריכים לפחות שלושה רכיבים.</p>}
      {colorable && <Swatches label="צבע לכולם" value="" tokens={tokens} used={used} colors={palette} show={show} onPick={onColor} />}
      <Stepper label="אטימות" suffix="%" value={op} min={0} max={100} onLive={(v) => onOpacity(v / 100, true)} onEnd={onLiveEnd} onStep={(v) => onOpacity(v / 100, false)} />
      {styleClip && <Btn size="sm" variant="ghost" onClick={onPasteStyle}><Paintbrush /> הדבקת הסגנון שהועתק</Btn>}
      <h3 className="cv-h">סדר השכבות</h3>
      <div className="cv-grid3 is-4">
        <button type="button" className="ui-tile" onClick={() => onMove('front')}><BringToFront aria-hidden="true" />הכי קדימה</button>
        <button type="button" className="ui-tile" onClick={() => onMove('up')}><ArrowUp aria-hidden="true" />קדימה</button>
        <button type="button" className="ui-tile" onClick={() => onMove('down')}><ArrowDown aria-hidden="true" />אחורה</button>
        <button type="button" className="ui-tile" onClick={() => onMove('back')}><SendToBack aria-hidden="true" />הכי אחורה</button>
      </div>
      <div className="cv-row">
        <Btn size="sm" variant="ghost" onClick={onDup}><Copy /> שכפול</Btn>
        <Btn size="sm" variant="ghost" onClick={onCopy}><ClipboardPaste /> העתקה</Btn>
        <Btn size="sm" variant="ghost" onClick={() => onLock(!locked)}>{locked ? <><Unlock /> שחרור</> : <><Lock /> נעילה</>}</Btn>
        <Btn size="sm" variant="ghost" onClick={onDel}><Trash2 /> מחיקה</Btn>
      </div>
    </div>
  )
}

/** A small drawing of each ready-made text design, in the flyer's own colours. */
function ComboArt({ id }: { id: ComboId }) {
  return (
    <span className="cv-combo" aria-hidden="true">
      {id === 'pair' && <><b className="is-big">כותרת גדולה</b><i>וכאן עוד כמה מילים</i></>}
      {id === 'rule' && <><b className="is-big">כותרת גדולה</b><u /></>}
      {id === 'tag' && <em className="is-pill">חדש במבצע!</em>}
      {id === 'badge' && <em className="is-round"><small>רק</small>השבוע</em>}
      {id === 'quote' && <><q>”</q><b>מעשה טוב אחד מביא עוד אחד</b><i>שם הכותב</i></>}
      {id === 'when' && <><b className="is-hi">יום חמישי, 20:00</b><s /><i>באולם הסניף</i></>}
      {id === 'cta' && <em className="is-cta">מצטרפים בקישור</em>}
      {id === 'stamp' && <em className="is-stamp">מעשים טובים</em>}
    </span>
  )
}

const KEYS: [string, string][] = [
  ['Ctrl + Z', 'ביטול הפעולה האחרונה'], ['Ctrl + Y', 'שחזור'], ['Ctrl + S', 'שמירה'],
  ['Ctrl + C / X / V', 'העתקה, גזירה והדבקה'], ['Ctrl + D', 'שכפול'], ['Ctrl + A', 'בחירת הכל'],
  ['Ctrl + Alt + C / V', 'העתקת סגנון והדבקתו'], ['Ctrl + גלגלת, Ctrl + / -', 'זום'], ['Ctrl + 0', 'התאמה למסך'], ['Shift + לחיצה', 'הוספה לבחירה'], ['גרירה על מקום ריק', 'בחירה של כמה רכיבים'],
  ['חיצים', 'הזזה קטנה (עם Shift: גדולה)'], ['Delete', 'מחיקה'], ['Enter', 'עריכת הטקסט'], ['Esc', 'ביטול הבחירה'], ['?', 'החלון הזה'],
]

/* ---------- small controls ---------- */
function Toggle2({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <label className="cv-toggle"><span>{label}</span><Toggle label={label} checked={on} onChange={onChange} /></label>
}
function Stepper({ label, value, min, max, onLive, onEnd, onStep, suffix = '' }: { label: string; value: number; min: number; max: number; onLive: (v: number) => void; onEnd: () => void; onStep: (v: number) => void; suffix?: string }) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v))
  const step = max - min > 200 ? 4 : max - min > 40 ? 2 : 1
  return (
    <div className="cv-step">
      <span className="cv-h">{label}</span>
      <div className="cv-step__row">
        <input type="range" aria-label={label} min={min} max={max} value={value} onChange={(e) => onLive(Number(e.target.value))} onPointerUp={onEnd} onKeyUp={onEnd} onBlur={onEnd} onTouchEnd={onEnd} />
        <span className="cv-step__box">
          <IconBtn label={`הקטנת ${label}`} onClick={() => onStep(clamp(value - step))}><Minus /></IconBtn>
          <b className="num" dir="ltr">{value}{suffix}</b>
          <IconBtn label={`הגדלת ${label}`} onClick={() => onStep(clamp(value + step))}><Plus /></IconBtn>
        </span>
      </div>
    </div>
  )
}
function Swatches({ label, value, colors, tokens = [], used = [], show = (v) => v, onPick }: { label: string; value: ColorRef; colors: string[]; tokens?: { v: ColorRef; label: string }[]; used?: string[]; show?: (v: ColorRef) => string; onPick: (v: ColorRef, key?: string) => void }) {
  const rest = colors.filter((c) => !used.includes(c.toLowerCase()))
  const hex = show(value)
  return (
    <div className="cv-sw" role="group" aria-label={label}>
      <label className="cv-sw__pick" title="צבע אחר"><input type="color" aria-label={`${label}: צבע אחר`} value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000'} onChange={(e) => onPick(e.target.value, `pick:${label}`)} /><Plus aria-hidden="true" /></label>
      {tokens.map((t) => <button key={t.v} type="button" className="is-token" style={{ background: show(t.v) }} aria-label={t.label} title={t.label} aria-pressed={value === t.v} onClick={() => onPick(t.v)} />)}
      {tokens.length > 0 && <span className="cv-sw__sep" aria-hidden="true" />}
      {used.length > 0 && <>
        {used.map((col) => <button key={`u${col}`} type="button" style={{ background: col }} aria-label={`${col}, כבר בעיצוב`} title="צבע שכבר בעיצוב" aria-pressed={value.toLowerCase() === col} onClick={() => onPick(col)} />)}
        <span className="cv-sw__sep" aria-hidden="true" />
      </>}
      {rest.map((col) => <button key={col} type="button" style={{ background: col }} aria-label={col} title={col} aria-pressed={value.toLowerCase() === col.toLowerCase()} onClick={() => onPick(col)} />)}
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
