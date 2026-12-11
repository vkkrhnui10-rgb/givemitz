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
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround, ArrowDown, ArrowRight, ArrowUp, BringToFront, Check, Circle, ClipboardPaste, Copy, Droplet, Eye, EyeOff, FileText, Image as ImageIcon, ImagePlus, Eraser, Grid3x3, Keyboard, Layers, LayoutTemplate, Lock, Maximize,
  LockOpen, Minus, Paintbrush, Palette, PenLine, Pencil, Pin, Plus, QrCode, Redo2, RefreshCw, RotateCcw, RotateCw, Scaling, SendToBack, Shapes, Share2, Sparkles, Square, SquareDashedMousePointer, Trash2, Type,
  Undo2, Unlock, WandSparkles, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { formats, factsFor, validateDocument } from 'gm/studio/editor-model.mjs'
import { decodeImage, importImage } from 'gm/studio/editor-render.mjs'
import { resolveColor, sizeEstimate, snapPosition, validatePro } from 'gm/studio/pro-model.mjs'
import { textColor } from 'gm/studio/brand-model.mjs'
import { api } from '../../../api'
import type { ColorRef, FlyerDoc, FlyerDraft, ProDoc, ProLayer, ProShadow, ProShape, ProText, StudioBrand, StudioDoc, StudioDocMeta, StudioFont, StudioFormat, StudioTheme } from '../../../domain/studio'
import { EDITABLE, FORMATS, FORMAT_LABEL, LAYER_LABEL, TEXT_MAX, TYPE_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Modal, Skel, cx, useToast } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { LOOKS, applyLook } from './render'
import { LAYOUTS, LAYOUT_LABEL, applyLayout, layoutOf, lookOrder, readLayout, suggestTemplates, writeLayout, type Template } from './layouts'
import { compose, hasExtras, image, newId, recompose, shape, syncBase, text, type Has } from './compose'
import { paintPro, type ProResources } from './proRender'
import { BACKDROP, hitLayer, isContent, isFact, isFree, layerName, moveLayer, patchLayer, removeLayer } from './proEdit'
import { COMBOS, align, applyStyle, boxAround, boxOf, canTakeStyle, combo, copyOf, distribute, layersIn, moveMany, paste, pickable, removeMany, styleOf, usedColors, type Box, type Clip, type ComboId, type Edge, type Style } from './multi'
import { ProThumb } from './Thumb'
import { clearAutosave, writeAutosave } from './autosave'
import { qrDataUrl } from './qr'
import { READY, applyReady, readyFor, type Ready } from './ready'
import { bgAvailable, bgDownload, flatCutout, removeBackground, type BgProgress } from './bg/removeBg'
import type { Holes } from './bg/flat'
import { GROUP_QR, LIVE, isLive, labelsOnly, liveFrom, liveKind, liveLabel, liveLayer, liveText, type LiveData, type LiveKind } from './live'
import { link } from '../../../lib/router'
import { ExportSheet } from './ExportSheet'
import { fontNote, loadStudioFont } from './fonts'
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
  ? [...(isFact(l) || isLive(l) ? [] : ['edit' as ETool]), 'font', 'size', 'color', 'format', 'effects', 'opacity', 'position']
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
  const { c, snap } = useDash()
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
  useEffect(() => {
    let on = true
    const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
    Promise.all([loadFlyerFont(), loadStudioFont(byId(doc.base.fontId)), loadStudioFont(byId(doc.base.numberFontId))]).then(([, font, numberFont]) => on && setFam((x) => ({ font, numberFont, tick: x.tick + 1 })))
    return () => { on = false }
  }, [fonts, doc.base.fontId, doc.base.numberFontId])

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
  /* ---------- live campaign numbers (see live.ts): the group leaderboard and the group a per-group flyer shows ---------- */
  const [previewGroup, setPreviewGroup] = useState('')
  const liveData: LiveData | null = useMemo(() => {
    if (!snap.data) return null
    const l = liveFrom(c, snap.data)
    return { ...l, group: l.groups.find((g) => g.id === previewGroup) ?? l.groups[0] ?? null }
  }, [c, snap.data, previewGroup])
  // A QR that changes with the group shows the preview group's code.
  const [groupQr, setGroupQr] = useState<HTMLImageElement | null>(null)
  const hasGroupQr = doc.assets.some((a) => a.id.startsWith(GROUP_QR))
  useEffect(() => {
    if (!hasGroupQr || !liveData?.group) { setGroupQr(null); return }
    let on = true
    try { decodeImage(qrDataUrl(link.shareUrl(c.slug, liveData.group.id))).then((i) => on && setGroupQr(i), () => {}) } catch { /* no canvas */ }
    return () => { on = false }
  }, [hasGroupQr, liveData?.group, c.slug])
  const res: ProResources = useMemo(() => {
    const all = { ...imgs }
    if (groupQr) for (const a of doc.assets) if (a.id.startsWith(GROUP_QR)) all[a.id] = groupQr
    return { font: fam.font, numberFont: fam.numberFont, imgs: all, live: liveData }
  }, [fam, imgs, liveData, groupQr, doc.assets])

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
  const fit = Math.max(160, Math.min(area.w - pad * 2, ((area.h - pad * 2) * W) / H))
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
    try { paintPro(canvas.current, doc, facts, res, scale) } catch { /* an impossible mid-edit state is not painted */ }
  }, [doc, facts, res, fw, W])

  /* ---------- select, move, resize, rotate ---------- */
  type Drag = { kind: 'move'; id: string; dx: number; dy: number; ox: number; oy: number } | { kind: 'resize'; id: string; h: Handle; l: ProLayer }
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
    if (d) { drag.current = null; if (d.moved) { docRef.current = d.start; setDoc(d.start) } setGuides({ x: [], y: [] }); setMarq(null) }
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
    if (t.closest?.('[data-ctx]')) return
    const h = t.closest?.('[data-h]')?.getAttribute('data-h') as Handle | null
    const p = rel(e)
    const cur = sel ? doc.scene.find((x) => x.id === sel) : undefined
    if (h && cur && !cur.locked) {
      drag.current = { kind: 'resize', id: cur.id, h, l: { ...cur }, start: doc, moved: false, pointer: e.pointerId }
    } else {
      const hit = hitLayer(doc, p.x, p.y)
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
      if (!hit) {
        drag.current = { kind: 'marquee', ox: p.x, oy: p.y, bx: null, start: doc, moved: false, pointer: e.pointerId }
        frame.current?.setPointerCapture?.(e.pointerId)
        return
      }
      const l = doc.scene.find((x) => x.id === hit)!
      if (hit !== sel) select(hit)
      if (l.locked) { drag.current = null; return }
      drag.current = { kind: 'move', id: hit, dx: p.x - l.x, dy: p.y - l.y, ox: p.x, oy: p.y, start: doc, moved: false, pointer: e.pointerId }
    }
    frame.current?.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const p = rel(e)
    // A small wobble of a finger is a tap, not a move.
    if (!d.moved && d.kind !== 'resize' && Math.hypot(p.x - d.ox, p.y - d.oy) < 0.008) return
    d.moved = true
    let next: ProDoc
    if (d.kind === 'marquee') { d.bx = { x0: d.ox, y0: d.oy, x1: p.x, y1: p.y }; setMarq(d.bx); return }
    if (d.kind === 'group') {
      next = moveMany(d.start, d.ids, p.x - d.ox, p.y - d.oy)
    } else if (d.kind === 'move') {
      const sn = snapPosition(docRef.current, d.id, p.x - d.dx, p.y - d.dy, 0.012)
      setGuides(sn.guides)
      next = patchLayer(docRef.current, d.id, { x: Math.max(-0.5, Math.min(1.5, sn.x)), y: Math.max(-0.5, Math.min(1.5, sn.y)) })
    } else if (d.h === 'rot') {
      const l = d.l
      let a = (Math.atan2((p.y - l.y) * H, (p.x - l.x) * W) * 180) / Math.PI + 90
      a = ((a + 180) % 360 + 360) % 360 - 180
      for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(a - snap) < 4) a = snap
      next = patchLayer(docRef.current, d.id, { rotation: Math.round(a) })
    } else {
      // In the layer's own (rotated) frame: corners scale the whole layer, text with it; sides change the width.
      const l = d.l, rad = (-l.rotation * Math.PI) / 180, fwd = (l.rotation * Math.PI) / 180
      const dx = (p.x - l.x) * W, dy = (p.y - l.y) * H
      const lx = (dx * Math.cos(rad) - dy * Math.sin(rad)) / W, ly = (dx * Math.sin(rad) + dy * Math.cos(rad)) / H
      const back = (ox: number, oy: number) => ({ x: l.x + (ox * W * Math.cos(fwd) - oy * H * Math.sin(fwd)) / W, y: l.y + (ox * W * Math.sin(fwd) + oy * H * Math.cos(fwd)) / H })
      if (d.h === 'w' || d.h === 'e') {
        const w = Math.max(0.03, Math.min(2, d.h === 'e' ? lx + l.w / 2 : l.w / 2 - lx))
        next = patchLayer(docRef.current, d.id, { w, ...back(((d.h === 'e' ? 1 : -1) * (w - l.w)) / 2, 0) })
      } else {
        const sx = d.h.includes('w') ? -1 : 1, sy = d.h.includes('n') ? -1 : 1
        const f = Math.max(0.1, Math.min(6, Math.max((lx * sx + l.w / 2) / l.w, (ly * sy + l.h / 2) / l.h)))
        const w = Math.max(0.01, Math.min(2, l.w * f)), hh = Math.max(0.01, Math.min(2, l.h * f))
        const patch: Partial<ProLayer> = { w, h: hh, ...back((sx * (w - l.w)) / 2, (sy * (hh - l.h)) / 2) }
        if (l.kind === 'text') (patch as Partial<ProText>).size = Math.max(10, Math.min(600, Math.round(l.size * f)))
        next = patchLayer(docRef.current, d.id, patch)
      }
    }
    docRef.current = next
    setDoc(next)
  }
  const onUp = (e: React.PointerEvent) => {
    // Lifting the fingers of a pinch is not a tap.
    if (pinchLive.current || Date.now() - pinchEnd.current < 350) { drag.current = null; return }
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) {
      if ((e.target as HTMLElement).closest?.('[data-ctx]')) return
      const p = rel(e)
      if (!hitLayer(doc, p.x, p.y)) select(null)
      return
    }
    drag.current = null
    setGuides({ x: [], y: [] })
    if (d.kind === 'marquee') {
      setMarq(null)
      if (d.moved && d.bx) { const ids = layersIn(doc, d.bx); pickMany(addMode ? [...new Set([...group, ...(sel ? [sel] : []), ...ids])] : ids) }
      else if (!addMode) select(null)
      return
    }
    // A tap (no move) on one of several picked layers picks just that one.
    if (d.kind === 'group' && !d.moved) { select(d.hit); return }
    if (d.moved && !same(d.start, docRef.current)) { lastKey.current = null; setPast((p) => [...p, d.start].slice(-80)); setFuture([]) }
  }
  const openTool = (t: Tool) => { setSel(null); setGroup([]); setTool(t); setSheet(true) }
  const openE = (t: ETool) => { setEtool(t); setSheet(true) }

  /* ---------- adding and changing layers ---------- */
  const layer = sel ? doc.scene.find((l) => l.id === sel) : undefined
  const addImage = async (file: File | undefined, as: 'layer' | 'background' | 'logo' | 'replace') => {
    if (!file) return
    try {
      const url = await importImage(file, as === 'logo' ? 600 : 1400)
      const d = docRef.current
      if (as === 'background') {
        const scene = d.scene.some((l) => l.id === 'photo') ? d.scene : [image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }), shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0.86 }), ...d.scene]
        commit({ ...d, base: { ...d.base, background: url }, scene: scene.map((l) => (l.id === 'photo' ? { ...l, visible: true } : l)) })
        return
      }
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
    } catch (e) { toast((e as Error).message || 'לא הצלחנו לקרוא את התמונה', 'err') }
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
    select(id); setEtool('edit'); setSheet(true)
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

  /* ---------- background removal, on this device (bg/) ---------- */
  const [bg, setBg] = useState<{ p: BgProgress | null; started: number; err?: string } | null>(null)
  // Before the first download: how big it is, so nobody spends a phone's data by surprise.
  const [bgAsk, setBgAsk] = useState<{ layer: ProLayer; mb: number } | null>(null)
  const bgAbort = useRef<AbortController | null>(null)
  const [, tickBg] = useState(0)
  useEffect(() => { if (!bg || bg.err) return; const t = setInterval(() => tickBg((x) => x + 1), 500); return () => clearInterval(t) }, [bg])
  // The last quick cutout, so the choice about white areas inside a logo can be changed from the original picture.
  const [cut, setCut] = useState<{ id: string; src: string; url: string; holes: Holes; found: number } | null>(null)
  const srcOf = (d: ProDoc, l: ProLayer) => l.kind !== 'image' ? undefined : l.id === 'logo' ? d.base.logo : d.assets.find((a) => a.id === l.source)?.data
  const budgetFor = (d: ProDoc, cur: string) => Math.max(200_000, Math.min(1_150_000, sizeEstimate(d).remaining + cur.length - 20_000))
  const applyCut = (l: ProLayer, url: string) => {
    const d = docRef.current
    if (l.id === 'logo') commit({ ...d, base: { ...d.base, logo: url } })
    else {
      const aid = `a-${Math.random().toString(36).slice(2, 9)}`
      commit(removeUnused({ ...d, assets: [...d.assets, { id: aid, data: url }], scene: d.scene.map((x) => (x.id === l.id && x.kind === 'image' ? { ...x, source: aid, fit: 'contain' } : x)) }))
    }
  }
  const bgError = (m: string) => m === 'BG_TOO_BIG' ? 'התמונה בלי הרקע גדולה מדי לעיצוב הזה. אפשר להסיר תמונה אחרת מהעיצוב ולנסות שוב.' : /MODEL|fetch|network/i.test(m) ? 'לא הצלחנו להוריד את המודל להסרת רקע. כדאי לבדוק את החיבור ולנסות שוב.' : 'המכשיר לא הצליח להסיר את הרקע הפעם. אפשר לנסות שוב, או לנסות ממחשב.'
  /** The button: a logo on a plain background is done at once; anything else goes to the model, if there is one. */
  const removeBg = async (l: ProLayer) => {
    const d0 = docRef.current, src = srcOf(d0, l)
    if (!src) return
    try {
      const r = await flatCutout(src, 'auto', 1200, budgetFor(d0, src))
      if (r) {
        applyCut(l, r.url)
        setCut({ id: l.id, src, url: r.url, holes: 'auto', found: r.found })
        toast(r.found ? 'הרקע הוסר. אם חלקים בצבע הרקע בתוך הלוגו צריכים להישאר או להיעלם, אפשר לבחור בלוח.' : 'הרקע הוסר. ביטול פעולה מחזיר את התמונה המקורית.')
        return
      }
    } catch (e) { setBg({ p: null, started: Date.now(), err: bgError((e as Error)?.message ?? '') }); return }
    if (bgAvailable()) { void askRemoveBg(l); return }
    setBg({ p: null, started: Date.now(), err: 'לרקע של התמונה הזאת יש הרבה צבעים, ולכן אי אפשר להסיר אותו כאן כרגע. בלוגו על רקע לבן או בצבע אחד ההסרה עובדת מיד.' })
  }
  const setHoles = async (h: Holes) => {
    const c = cut, d = docRef.current
    const l = c && d.scene.find((x) => x.id === c.id)
    if (!c || !l || c.holes === h) return
    try {
      const r = await flatCutout(c.src, h, 1200, budgetFor(d, srcOf(d, l) ?? ''))
      if (!r) return
      applyCut(l, r.url)
      setCut({ ...c, url: r.url, holes: h })
    } catch (e) { setBg({ p: null, started: Date.now(), err: bgError((e as Error)?.message ?? '') }) }
  }
  const askRemoveBg = async (l: ProLayer) => {
    if (l.kind !== 'image') return
    const d = await bgDownload().catch(() => ({ cached: false, bytes: 0 }))
    if (d.cached) { void removeBgModel(l); return }
    setBgAsk({ layer: l, mb: d.bytes ? Math.ceil(d.bytes / 1048576) : 0 })
  }
  const removeBgModel = async (l: ProLayer) => {
    if (l.kind !== 'image') return
    const d0 = docRef.current
    const src = srcOf(d0, l)
    if (!src) return
    const ac = new AbortController()
    bgAbort.current = ac
    setBg({ p: null, started: Date.now() })
    try {
      const url = await removeBackground(src, (p) => setBg((b) => (b ? { ...b, p } : b)), ac.signal, 1200, budgetFor(d0, src))
      applyCut(l, url)
      setBg(null)
      toast('הרקע הוסר. לא מרוצים? ביטול פעולה מחזיר את התמונה המקורית.')
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') { setBg(null); return }
      setBg((b) => (b ? { ...b, err: bgError((e as Error)?.message ?? '') } : b))
    }
  }
  const addLive = (k: LiveKind) => {
    const l = liveLayer(k, docRef.current.base.format)
    commit({ ...docRef.current, scene: [...docRef.current.scene, l] })
    select(l.id)
  }
  /** A QR code to the campaign page (or a group's), with a short line under it, picked together. "each" changes with the group. */
  const addQr = (groupId?: string) => {
    const d = docRef.current
    if (d.assets.length >= 12) { toast('אין מקום לעוד תמונה בעיצוב הזה.', 'err'); return }
    const each = groupId === '*'
    const target = each ? liveData?.group?.id ?? c.groups[0]?.id : groupId
    let data: string
    try { data = qrDataUrl(link.shareUrl(c.slug, target)) } catch { toast('לא הצלחנו ליצור את הקוד', 'err'); return }
    const aid = `${each ? GROUP_QR : 'a-'}${Math.random().toString(36).slice(2, 9)}`, ar = W / H, w = 0.26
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
    if (!c.layers.length) { toast('מספרים מהשרת לא מעתיקים. אפשר להעתיק כל רכיב אחר.', 'info'); return }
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
  const applyTemplate = (t: Template) => { const d = docRef.current; commit(recompose(d, applyLayout(applyLook(d.base, t.look), t.layout), has)) }
  const setPalette = (p: Partial<FlyerDoc['palette']>, key?: string) => {
    const d = docRef.current, palette = { ...d.base.palette, ...p }
    commit({ ...d, base: { ...d.base, palette, layers: d.base.layers.map((l) => ({ ...l, color: l.id === 'value' || l.id === 'badge' ? palette.accent : textColor(palette.bg) })) } }, key)
  }
  const setFormat = (f: StudioFormat) => { const d = docRef.current; commit(recompose(d, { ...d.base, format: f }, has)) }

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
    if (e.key === 'Enter' && etoolsFor(layer).includes('edit')) { e.preventDefault(); openE('edit'); return }
    if (layer.locked) return
    const step = e.shiftKey ? 0.02 : 0.004
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (mv[e.key]) { e.preventDefault(); setL(layer.id, { x: layer.x + mv[e.key][0], y: layer.y + mv[e.key][1] }, `nudge:${layer.id}`) }
  }

  /* ---------- save / delete / campaign template ---------- */
  const doSave = async (allowBase: boolean) => {
    if (!meta.name.trim()) { toast('צריך שם לעיצוב', 'err'); openTool('file'); return }
    const d = docRef.current
    let document: StudioDoc
    try {
      // Live parts keep only their label: no number is ever stored in a design.
      if (proSave) document = validatePro(labelsOnly(d))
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
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.matches?.('input, textarea')) return
      const k = e.key.toLowerCase()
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
  const box = layer && layer.visible ? { left: (layer.x - layer.w / 2) * 100, top: (layer.y - layer.h / 2) * 100, width: layer.w * 100, height: layer.h * 100, rot: layer.rotation } : null
  const ctxBelow = !!box && box.top < 16
  const multi = group.length > 1
  const gb = multi ? boxAround(doc, group) : null
  const gbox = gb ? { left: gb.x0 * 100, top: gb.y0 * 100, width: (gb.x1 - gb.x0) * 100, height: (gb.y1 - gb.y0) * 100 } : null
  const used = usedColors(doc)
  const panelTitle = multi ? `${group.length} רכיבים` : layer ? layerName(layer) : tool0.label

  const panel: ReactNode = multi
    ? <GroupPanel doc={doc} ids={group} show={show} used={used} styleClip={styleClip}
        onAlign={(e) => commit(align(docRef.current, group, e))} onDistribute={(a) => commit(distribute(docRef.current, group, a))}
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
    ? <ElemPanel key={layer.id} layer={layer} tool={etools.includes(etool) ? etool : etools[0]} doc={doc} facts={facts} draft={draft} fonts={fonts} show={show} used={used} live={liveData}
        onText={setText} set={(p, k) => setL(layer.id, p, k)} onLive={(p) => liveL(layer.id, p)} onLiveEnd={liveEnd} onBase={(b) => setBase(b)}
        onImage={(f) => addImage(f, layer.id === 'logo' ? 'logo' : 'replace')} onRemoveBg={layer.id !== 'photo' ? () => void removeBg(layer) : undefined} bgModel={bgAvailable()} holes={cut && cut.id === layer.id && cut.found > 0 && srcOf(doc, layer) === cut.url ? { value: cut.holes, set: (h) => void setHoles(h) } : undefined} onMove={(to) => commit(moveLayer(doc, layer.id, to))} onDup={dup} onDel={del} onCopyStyle={() => copyStyle(layer)} />
    : <>
      {tool === 'templates' && <TemplatesPanel doc={doc} facts={facts} res={res} has={has} campaignLook={campaignLook} onPick={applyTemplate} onReady={(r) => commit(applyReady(docRef.current, r, has))} pinned={isPinned} canPin={!!brand} pinning={pinning} canEdit={!!brand?.canEdit} onPin={pinTemplate} />}
      {tool === 'ai' && <AiPanel doc={doc} facts={facts} res={res} has={has} campaignLook={campaignLook} onPick={applyTemplate} onReady={(r) => commit(applyReady(docRef.current, r, has))} />}
      {tool === 'text' && (
        <div className="cv-p">
          <div className="cv-addtext">
            <button type="button" className="is-h1" onClick={() => addText('h1')}>הוספת כותרת</button>
            <button type="button" className="is-h2" onClick={() => addText('h2')}>הוספת כותרת משנה</button>
            <button type="button" className="is-body" onClick={() => addText('body')}>הוספת טקסט רגיל</button>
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
                : <input id={`cv-t-${k}`} className="ui-input" value={doc.base.content[k]} maxLength={TEXT_MAX[k]} placeholder={k === 'badge' ? 'למשל: שבוע 2' : undefined} onChange={(e) => setText(k, e.target.value)} />}
            </div>
          ))}
          <FactsBox draft={draft} err={draftErr} onRefresh={loadDraft} />
        </div>
      )}
      {tool === 'elements' && (
        <div className="cv-p">
          <h3 className="cv-h">צורות</h3>
          <div className="cv-shapes">
            <button type="button" aria-label="מלבן" onClick={() => addShape('rect')}><i className="is-rect" /></button>
            <button type="button" aria-label="מלבן מעוגל" onClick={() => addShape('round')}><i className="is-round" /></button>
            <button type="button" aria-label="עיגול" onClick={() => addShape('ellipse')}><i className="is-ellipse" /></button>
            <button type="button" aria-label="גלולה" onClick={() => addShape('pill')}><i className="is-pill" /></button>
            <button type="button" aria-label="קו" onClick={() => addShape('line')}><i className="is-line" /></button>
          </div>
          <h3 className="cv-h">נתונים חיים מהמבצע</h3>
          <p className="cv-hint">מתעדכנים לבד: בכל פתיחה ובכל שיתוף הם נקראים מחדש. הם לא נשמרים בעיצוב ואי אפשר להקליד אותם.</p>
          <div className="cv-live">
            {LIVE.filter((x) => (x.kind === 'rank' ? c.groups.length > 1 : x.group ? c.groups.length > 0 : x.kind === 'goal' ? !!c.goal : true)).map((x) => (
              <button key={x.kind} type="button" onClick={() => addLive(x.kind)}><b>{x.label}</b><small>{liveData ? liveText(x.kind, liveData).split('\n')[0] : x.hint}</small></button>
            ))}
          </div>
          {c.groups.length > 0 && (
            <label className="cv-field"><span className="cv-h">הקבוצה שמוצגת בעורך</span>
              <select className="ui-select" value={previewGroup} onChange={(e) => setPreviewGroup(e.target.value)}>
                {c.groups.map((g, i) => <option key={g.id} value={i === 0 && !previewGroup ? '' : g.id}>{g.name}</option>)}
              </select>
              <small className="cv-hint">בשיתוף אפשר להפיק פלייר לכל קבוצה, כל אחד עם השם, הנקודות והקוד של הקבוצה.</small>
            </label>
          )}
          <h3 className="cv-h">קוד QR להצטרפות</h3>
          <div className="cv-qr">
            {c.groups.length > 0 && (
              <select className="ui-select" value={qrGroup} onChange={(e) => setQrGroup(e.target.value)} aria-label="לאן הקוד מוביל">
                <option value="">לדף הקמפיין</option>
                <option value="*">לכל קבוצה הדף שלה (בפלייר לכל קבוצה)</option>
                {c.groups.map((g) => <option key={g.id} value={g.id}>לקבוצה: {g.name}</option>)}
              </select>
            )}
            <Btn size="sm" variant="ghost" onClick={() => addQr(qrGroup || undefined)}><QrCode /> הוספת קוד QR</Btn>
          </div>
          <p className="cv-hint">מי שסורק את הקוד מהפלייר מגיע ישר לדף ההצטרפות{qrGroup === '*' ? ' של הקבוצה שהפלייר שלה' : qrGroup ? ' ומצטרף לקבוצה' : ''}.</p>
          <h3 className="cv-h">מסגרות</h3>
          <div className="cv-shapes">
            <button type="button" aria-label="מסגרת" onClick={() => addShape('frame')}><i className="is-rect is-out" /></button>
            <button type="button" aria-label="מסגרת מעוגלת" onClick={() => addShape('frameRound')}><i className="is-round is-out" /></button>
            <button type="button" aria-label="טבעת" onClick={() => addShape('ring')}><i className="is-ellipse is-out" /></button>
          </div>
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
          <ImageBox wide label="תמונת רקע" hint="התמונה נכנסת מתחת לשכבת צבע, כדי שהטקסט יהיה קריא. את עוצמת השכבה משנים בצבעים." value={doc.base.background} onPick={(f) => addImage(f, 'background')}
            onClear={() => commit({ ...doc, base: { ...doc.base, background: null }, scene: doc.scene.filter((l) => l.id !== 'photo' && l.id !== 'o-veil') })} />
          <ImageBox label="לוגו" hint="PNG שקוף נראה הכי טוב." value={doc.base.logo} onPick={(f) => addImage(f, 'logo')} onClear={() => commit({ ...doc, base: { ...doc.base, logo: null }, scene: doc.scene.map((l) => (l.id === 'logo' ? { ...l, visible: false } : l)) })} />
        </div>
      )}
      {tool === 'colors' && (
        <div className="cv-p">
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
      {tool === 'fonts' && <FontsPanel fonts={fonts} doc={doc} onPick={(k, id) => setBase({ [k]: id } as Partial<FlyerDoc>)} />}
      {tool === 'size' && (
        <div className="cv-p">
          <div className="cv-formats">
            {FORMATS.map((f) => (
              <button key={f} type="button" aria-pressed={doc.base.format === f} onClick={() => setFormat(f as StudioFormat)}>
                <span className={cx('cv-formats__box', `is-${f}`)} aria-hidden="true" /><b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small>
              </button>
            ))}
          </div>
          <Toggle2 label="קווי עזר על הפלייר: שלישים ושוליים בטוחים" on={grid} onChange={setGrid} />
          <p className="cv-hint">"סטטוס" מתאים לסטטוס ב-WhatsApp. במעבר גודל חלקי התבנית מסתדרים מחדש, ומה שהוספתם נשאר במקומו היחסי.</p>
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
          <p className="cv-hint">סוג הפלייר: {TYPE_LABEL[doc.base.type]}. העיצוב פרטי לכם, ונשמר בשרת עם גרסאות.{proSave ? '' : ' כרגע השרת שומר את חלקי התבנית. טקסט חופשי, צורות, מדבקות, תמונות וסיבוב נכנסים לשיתוף, ויישמרו בשרת אחרי שהשמירה המתקדמת תופעל.'}</p>
          <div className="cv-row">
            <Btn variant="dark" busy={saving} onClick={save}><Check /> שמירה</Btn>
            {meta.version > 0 && <Btn variant="danger" onClick={() => setDelOpen(true)}><Trash2 /> מחיקת העיצוב</Btn>}
          </div>
          {wide && <Btn size="sm" variant="ghost" onClick={() => setKeysOpen(true)}><Keyboard /> קיצורי מקלדת</Btn>}
        </div>
      )}
    </>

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
            <div className="cv-etabs" role="tablist" aria-label="כלי הרכיב">
              {etools.map((id) => { const { label, icon: I } = ET[id]; return <button key={id} role="tab" aria-selected={etool === id} onClick={() => setEtool(id)}><I aria-hidden="true" />{label}</button> })}
            </div>
          )}
          <div className="cv__pb">{panel}</div>
        </section>

        <div ref={wrap} className="cv__stage" onPointerDown={(e) => { if (e.target === e.currentTarget && !drag.current && !pinch.current) select(null) }} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
          <div ref={frame} className={cx('cv__frame', sel && 'has-sel')} style={{ width: fw, height: (fw * H) / W }} dir="ltr" tabIndex={0}
            aria-label="הפלייר. לחיצה בוחרת שכבה, גרירה מזיזה, הידיות משנות גודל ומסובבות, חיצים מזיזים, Delete מסיר"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setGuides({ x: [], y: [] }); setMarq(null) }}
            onDoubleClick={(e) => { const p = rel(e); const id = hitLayer(doc, p.x, p.y); const l = doc.scene.find((x) => x.id === id); if (l && etoolsFor(l).includes('edit')) { select(l.id); openE('edit') } }}>
            <canvas ref={canvas} role="img" aria-label={`פלייר: ${doc.base.content.headline}`} />
            {grid && <span className="cv__grid" aria-hidden="true"><i className="is-v1" /><i className="is-v2" /><i className="is-h1" /><i className="is-h2" /><b /></span>}
            {guides.x.map((g, i) => <span key={`x${i}`} className="cv__guide is-x" style={{ left: `${g * 100}%` }} aria-hidden="true" />)}
            {guides.y.map((g, i) => <span key={`y${i}`} className="cv__guide is-y" style={{ top: `${g * 100}%` }} aria-hidden="true" />)}
            {box && layer && (
              <span className={cx('cv__sel', layer.locked && 'is-locked')} style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%`, transform: box.rot ? `rotate(${box.rot}deg)` : undefined }}>
                {!layer.locked && <>
                  {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                  {layer.id !== 'logo' && (['w', 'e'] as Handle[]).map((h) => <i key={h} data-h={h} className={`is-${h}`} />)}
                  <i data-h="rot" className="is-rot" title="סיבוב"><RotateCw aria-hidden="true" /></i>
                </>}
                <span className={cx('cv__ctx', ctxBelow && 'is-below')} data-ctx="1" dir="rtl" style={box.rot ? { rotate: `${-box.rot}deg` } : undefined}>
                  {etools.includes('edit') && layer.kind === 'text' && <button type="button" onClick={() => openE('edit')}><Pencil /> עריכה</button>}
                  {!isFact(layer) && <button type="button" aria-label="שכפול" title="שכפול" onClick={dup}><Copy /></button>}
                  <button type="button" aria-label="העתקת סגנון" title="העתקת סגנון" onClick={() => copyStyle(layer)}><Paintbrush /></button>
                  <button type="button" aria-label="בחירה של כמה רכיבים" title="בחירה של כמה רכיבים" aria-pressed={addMode} onClick={() => setAddMode((v) => !v)}><SquareDashedMousePointer /></button>
                  <button type="button" aria-label={layer.locked ? 'שחרור' : 'נעילה'} title={layer.locked ? 'שחרור' : 'נעילה'} onClick={() => setL(layer.id, { locked: !layer.locked })}>{layer.locked ? <Unlock /> : <Lock />}</button>
                  <button type="button" aria-label="קדימה" title="קדימה" onClick={() => commit(moveLayer(doc, layer.id, 'front'))}><BringToFront /></button>
                  <button type="button" aria-label={removable(layer) ? 'מחיקה' : 'הסתרה'} title={removable(layer) ? 'מחיקה' : 'הסתרה'} onClick={del}>{removable(layer) ? <Trash2 /> : <EyeOff />}</button>
                </span>
              </span>
            )}
            {multi && group.map((id) => { const l = doc.scene.find((x) => x.id === id); if (!l) return null; const b = boxOf(doc, l); return <span key={id} className="cv__gm" style={{ left: `${b.x0 * 100}%`, top: `${b.y0 * 100}%`, width: `${(b.x1 - b.x0) * 100}%`, height: `${(b.y1 - b.y0) * 100}%` }} aria-hidden="true" /> })}
            {gbox && (
              <span className="cv__sel is-group" style={{ left: `${gbox.left}%`, top: `${gbox.top}%`, width: `${gbox.width}%`, height: `${gbox.height}%` }}>
                <span className={cx('cv__ctx', gbox.top < 16 && 'is-below')} data-ctx="1" dir="rtl">
                  <button type="button" onClick={() => { setSheet(true) }}><AlignCenterHorizontal /> יישור</button>
                  <button type="button" aria-label="שכפול" title="שכפול" onClick={() => dupMany(group)}><Copy /></button>
                  <button type="button" aria-label="העתקה" title="העתקה" onClick={() => doCopy(group)}><ClipboardPaste /></button>
                  <button type="button" aria-label="הוספה והסרה מהבחירה" title="הוספה והסרה מהבחירה" aria-pressed={addMode} onClick={() => setAddMode((v) => !v)}><SquareDashedMousePointer /></button>
                  <button type="button" aria-label="מחיקה" title="מחיקה" onClick={() => delMany(group)}><Trash2 /></button>
                </span>
              </span>
            )}
            {marq && <span className="cv__marq" aria-hidden="true" style={{ left: `${Math.min(marq.x0, marq.x1) * 100}%`, top: `${Math.min(marq.y0, marq.y1) * 100}%`, width: `${Math.abs(marq.x1 - marq.x0) * 100}%`, height: `${Math.abs(marq.y1 - marq.y0) * 100}%` }} />}
          </div>
          {(styleClip || addMode) && (
            <div className="cv__tip" role="status">
              {styleClip ? <><Paintbrush aria-hidden="true" /><span>לוחצים על רכיב כדי להדביק עליו את הסגנון.</span></> : <><SquareDashedMousePointer aria-hidden="true" /><span>לוחצים על עוד רכיבים כדי לבחור כמה ביחד.</span></>}
              <button type="button" onClick={() => { setStyleClip(null); setAddMode(false) }}>{styleClip ? 'ביטול' : 'סיום'}</button>
            </div>
          )}
        </div>
        {!wide && zoom !== 1 && <button type="button" className="cv__fit" onClick={() => zoomBy(0)}><Maximize aria-hidden="true" /> {Math.round(zoom * 100)}% · חזרה לגודל המסך</button>}
        {wide && (
          <div className="cv__zoom" role="group" aria-label="זום">
            <button type="button" aria-label="הקטנה" title="הקטנה (Ctrl -)" disabled={zoom <= 0.5} onClick={() => zoomBy(0.8)}><ZoomOut /></button>
            <button type="button" className="num" title="גודל אמיתי" onClick={() => setZoom(Math.min(4, W / fit))}>{Math.round((fw / W) * 100)}%</button>
            <button type="button" aria-label="הגדלה" title="הגדלה (Ctrl +)" disabled={zoom >= 4} onClick={() => zoomBy(1.25)}><ZoomIn /></button>
            <button type="button" aria-label="התאמה למסך" title="התאמה למסך (Ctrl 0)" aria-pressed={zoom === 1} onClick={() => zoomBy(0)}><Maximize /></button>
            <button type="button" aria-label="קווי עזר" title="קווי עזר: שלישים ושוליים בטוחים" aria-pressed={grid} onClick={() => setGrid((v) => !v)}><Grid3x3 /></button>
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

      <Modal open={leave} onClose={() => setLeave(false)} title="לצאת בלי לשמור?" sub="השינויים האחרונים לא נשמרו בשרת."
        foot={<><Btn variant="ghost" onClick={() => { setLeave(false); clearAutosave(c.id, meta.id); onClose() }}>יציאה בלי שמירה</Btn><Btn variant="dark" busy={saving} onClick={async () => { await save(); setLeave(false) }}>שמירה</Btn></>} />
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="למחוק את העיצוב?" sub={`"${meta.name}" יימחק לגמרי, כולל הגרסאות הקודמות שלו.`}
        foot={<><Btn variant="ghost" onClick={() => setDelOpen(false)}>ביטול</Btn><Btn variant="danger" busy={saving} onClick={remove}><Trash2 /> מחיקה</Btn></>} />
      <Modal open={baseOnly} onClose={() => setBaseOnly(false)} title="לשמור את חלקי התבנית?" width={520}
        sub="השרת שומר כרגע את חלקי התבנית: הטקסטים, המספרים, הצבעים, הגופנים והמקומות שלהם. טקסט חופשי, צורות, מדבקות, תמונות, סיבוב ואפקטים יישמרו אחרי שהשמירה המתקדמת תופעל."
        foot={<><Btn variant="ghost" onClick={() => setBaseOnly(false)}>ביטול</Btn><Btn variant="dark" busy={saving} onClick={async () => { setBaseOnly(false); await doSave(true) }}>לשמור את חלקי התבנית</Btn></>}>
        <p className="cv-hint">שיתוף והורדה כוללים את כל מה שרואים עכשיו, כך שאפשר לשתף את הפלייר המלא כבר עכשיו.</p>
      </Modal>
      <Modal open={!!bgAsk} onClose={() => setBgAsk(null)} title="הסרת רקע בפעם הראשונה" width={460}
        foot={<><Btn variant="ghost" onClick={() => setBgAsk(null)}>לא עכשיו</Btn><Btn variant="dark" onClick={() => { const l = bgAsk?.layer; setBgAsk(null); if (l) void removeBgModel(l) }}>להוריד ולהסיר רקע</Btn></>}>
        <div className="cv-bgp">
          <p>בפעם הראשונה המכשיר מוריד את כלי ההסרה{bgAsk?.mb ? <>, בגודל <span className="num">{bgAsk.mb}</span> MB</> : ''}. כדאי להתחבר ל-Wi-Fi, כי בחבילת גלישה זה יכול לקחת זמן ולעלות בנפח.</p>
          <p className="cv-hint">ההורדה קורית פעם אחת. אחר כך הכלי שמור במכשיר, והתמונות לא יוצאות ממנו.</p>
        </div>
      </Modal>
      <Modal open={!!bg} onClose={() => { bgAbort.current?.abort(); setBg(null) }} title={bg?.err ? 'הסרת הרקע לא הצליחה' : 'מסירים את הרקע'} width={460}
        foot={bg?.err ? <Btn variant="dark" onClick={() => setBg(null)}>סגירה</Btn> : <Btn variant="ghost" onClick={() => { bgAbort.current?.abort(); setBg(null) }}>ביטול</Btn>}>
        {bg && (bg.err ? <p className="cv-hint">{bg.err}</p> : (
          <div className="cv-bgp" role="status" aria-live="polite">
            {bg.p?.stage === 'download'
              ? <><progress max={bg.p.total || 1} value={bg.p.loaded} /><p>מורידים את כלי ההסרה, פעם אחת למכשיר: <span className="num">{Math.round(bg.p.loaded / 1048576)}</span> מתוך <span className="num">{Math.round((bg.p.total || 0) / 1048576)}</span> MB</p></>
              : <><progress /><p>{bg.p?.stage === 'prepare' ? 'מכינים את כלי ההסרה…' : bg.p?.stage === 'run' ? 'מסירים את הרקע. בטלפון זה יכול לקחת עד דקה.' : bg.p?.stage === 'finish' ? 'כמעט מוכן…' : 'מתחילים…'}</p></>}
            <small className="num">{Math.round((Date.now() - bg.started) / 1000)} שניות</small>
            <p className="cv-hint">התמונה נשארת במכשיר שלכם. אפשר לבטל בכל רגע.</p>
          </div>
        ))}
      </Modal>
      <Modal open={keysOpen} onClose={() => setKeysOpen(false)} title="קיצורי מקלדת" width={520} foot={<Btn variant="dark" onClick={() => setKeysOpen(false)}>סגירה</Btn>}>
        <dl className="cv-keys">{KEYS.map(([k, t]) => <div key={t}><dt dir="ltr">{k}</dt><dd>{t}</dd></div>)}</dl>
      </Modal>
      {exportOpen && <ExportSheet doc={doc} name={meta.name} fonts={fonts} onClose={() => setExportOpen(false)} />}
    </div>
  )
}

/* ---------- panels ---------- */
type ThumbArgs = { doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has }
const tplDoc = (d: ProDoc, t: Template, has: Has) => recompose(d, applyLayout(applyLook(d.base, t.look), t.layout), has)
function TemplatesPanel({ doc, facts, res, has, campaignLook, onPick, onReady, pinned, canPin, canEdit, pinning, onPin }: ThumbArgs & {
  campaignLook: StudioTheme; onPick: (t: Template) => void; onReady: (r: Ready) => void; pinned: boolean; canPin: boolean; canEdit: boolean; pinning: boolean; onPin: () => void
}) {
  const layout = layoutOf(doc.base)
  const key = JSON.stringify([doc.base, doc.scene.filter((l) => l.id.startsWith('u-')).length, has])
  // Thumbnails follow the design's texts, fonts and size, but not every drag.
  const looks = useMemo(() => lookOrder(campaignLook).map((look) => ({ look, d: tplDoc(doc, { look, layout }, has) })), [key, campaignLook, layout]) // eslint-disable-line react-hooks/exhaustive-deps
  const lays = useMemo(() => LAYOUTS.map((l) => ({ l, d: tplDoc(doc, { look: doc.base.theme, layout: l }, has) })), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = useMemo(() => READY.map((r) => ({ r, d: applyReady(doc, r, has) })), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cv-p">
      <h3 className="cv-h">מוכנים לרגע הנכון</h3>
      <div className="cv-tpls">
        {ready.map(({ r, d }) => (
          <button key={r.id} type="button" className="cv-tpl" onClick={() => onReady(r)}>
            <ProThumb doc={d} facts={facts} res={res} width={150} />
            <span>{r.label}</span>
          </button>
        ))}
      </div>
      <h3 className="cv-h">סגנון</h3>
      <div className="cv-tpls">
        {looks.map(({ look, d }) => (
          <button key={look} type="button" className="cv-tpl" aria-pressed={doc.base.theme === look} onClick={() => onPick({ look, layout })}>
            <ProThumb doc={d} facts={facts} res={res} width={150} />
            <span>{LOOKS[look].label}{look === campaignLook && <em>הקמפיין</em>}</span>
          </button>
        ))}
      </div>
      <h3 className="cv-h">פריסה</h3>
      <div className="cv-tpls">
        {lays.map(({ l, d }) => (
          <button key={l} type="button" className="cv-tpl" aria-pressed={layout === l} onClick={() => onPick({ look: doc.base.theme, layout: l })} title={LAYOUT_LABEL[l].d}>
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
function AiPanel({ doc, facts, res, has, campaignLook, onPick, onReady }: ThumbArgs & { campaignLook: StudioTheme; onPick: (t: Template) => void; onReady: (r: Ready) => void }) {
  const [q, setQ] = useState('')
  const [out, setOut] = useState<{ t: Template; d: ProDoc }[] | null>(null)
  const [moments, setMoments] = useState<{ r: Ready; d: ProDoc }[]>([])
  const go = (s = q) => {
    setOut(suggestTemplates(s, campaignLook).map((t) => ({ t, d: tplDoc(doc, t, has) })))
    setMoments(readyFor(s).map((r) => ({ r, d: applyReady(doc, r, has) })))
  }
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
      {moments.length > 0 && (
        <div className="cv-tpls">
          {moments.map(({ r, d }) => (
            <button key={r.id} type="button" className="cv-tpl" onClick={() => onReady(r)}>
              <ProThumb doc={d} facts={facts} res={res} width={150} />
              <span>{r.label}</span>
            </button>
          ))}
        </div>
      )}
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

function FontsPanel({ fonts, doc, onPick }: { fonts: StudioFont[]; doc: ProDoc; onPick: (k: 'fontId' | 'numberFontId', id: string | null) => void }) {
  const [k, setK] = useState<'fontId' | 'numberFontId'>('fontId')
  const [fams, setFams] = useState<Record<string, string>>({})
  useEffect(() => {
    let on = true
    Promise.all(fonts.map((f) => loadStudioFont(f).then((fam) => [f.id, fam] as const))).then((r) => on && setFams(Object.fromEntries(r)))
    return () => { on = false }
  }, [fonts])
  const cur = doc.base[k]
  return (
    <div className="cv-p">
      <div className="cv-seg" role="group" aria-label="איזה גופן">
        <button type="button" aria-pressed={k === 'fontId'} onClick={() => setK('fontId')}>גופן הטקסטים</button>
        <button type="button" aria-pressed={k === 'numberFontId'} onClick={() => setK('numberFontId')}>גופן המספרים</button>
      </div>
      <p className="cv-hint">{k === 'fontId' ? 'חל על כל הטקסטים בפלייר. טקסט מסוים יכול לעבור לגופן המספרים מכלי הגופן שלו.' : 'חל על המספר הגדול ועל כל טקסט שבחרתם לו את גופן המספרים.'}</p>
      <ul className="cv-fonts">
        <li><button type="button" aria-pressed={cur === null} onClick={() => onPick(k, null)} style={{ fontFamily: `"${FLYER_FONT}"` }}><b>Heebo</b><span>ברירת המחדל, נקי ומודרני</span><em>אבג 1,240</em></button></li>
        {fonts.map((f) => (
          <li key={f.id}><button type="button" aria-pressed={cur === f.id} onClick={() => onPick(k, f.id)} style={fams[f.id] ? { fontFamily: `"${fams[f.id]}"` } : undefined}>
            <b>{f.name}</b><span>{fontNote(f.family)}</span><em>אבג 1,240</em>
          </button></li>
        ))}
      </ul>
      {fonts.length === 0 && <p className="cv-hint">עוד אין גופנים נוספים ברשימה המאושרת של האתר. אחרי שיירשמו, הם יופיעו כאן.</p>}
      <p className="cv-hint">כל הגופנים ברישיון חופשי לשימוש מסחרי (SIL Open Font License).</p>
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

const SHADOWS: { id: string; label: string; v: ProShadow | null }[] = [
  { id: 'none', label: 'בלי', v: null },
  { id: 'soft', label: 'צל רך', v: { color: '#000000', blur: 18, x: 0, y: 6 } },
  { id: 'hard', label: 'צל חד', v: { color: '#000000', blur: 0, x: 5, y: 5 } },
  { id: 'glow', label: 'זוהר', v: { color: '@accent', blur: 30, x: 0, y: 0 } },
  { id: 'lift', label: 'הרמה', v: { color: '#000000', blur: 36, x: 0, y: 14 } },
]
function ElemPanel({ layer: l, tool, doc, facts, draft, fonts, show, used, live, onRemoveBg, bgModel, holes, onText, set, onLive, onLiveEnd, onBase, onImage, onMove, onDup, onDel, onCopyStyle }: {
  layer: ProLayer; tool: ETool; doc: ProDoc; facts: Record<string, unknown>; draft: FlyerDraft | null; fonts: StudioFont[]; show: (v: ColorRef) => string; used: string[]; live: LiveData | null; onRemoveBg?: () => void; onCopyStyle: () => void
  bgModel?: boolean; holes?: { value: Holes; set: (h: Holes) => void }
  onText: (k: (typeof EDITABLE)[number], v: string) => void; set: (p: Partial<ProLayer>, key?: string) => void
  onLive: (p: Partial<ProLayer>) => void; onLiveEnd: () => void; onBase: (b: Partial<FlyerDoc>) => void; onImage: (f?: File) => void
  onMove: (to: 'front' | 'back' | 'up' | 'down') => void; onDup: () => void; onDel: () => void
}) {
  const tokens: { v: ColorRef; label: string }[] = [{ v: '@accent', label: 'צבע ההדגשה' }, { v: '@fg', label: 'צבע הטקסט' }, { v: '@bg', label: 'צבע הרקע' }]
  const palette = [...new Set(['#ffffff', '#1f2530', ...Object.values(LOOKS).map((x) => x.accent), '#ff5a6e', '#2f6bff'])]
  const removable = isFree(l) || l.id.startsWith('o-')
  return (
    <div className="cv-p">
      {tool === 'edit' && l.kind === 'text' && <>
        {isContent(l)
          ? (l.binding === 'headline'
            ? <textarea className="ui-textarea" aria-label={layerName(l)} rows={3} autoFocus value={doc.base.content.headline} maxLength={TEXT_MAX.headline} onChange={(e) => onText('headline', e.target.value)} />
            : <input className="ui-input" aria-label={layerName(l)} autoFocus value={doc.base.content[l.binding as 'title']} maxLength={TEXT_MAX[l.binding as 'title']} onChange={(e) => onText(l.binding as 'title', e.target.value)} />)
          : <textarea className="ui-textarea" aria-label="הטקסט" rows={3} autoFocus value={l.text} maxLength={500} onChange={(e) => set({ text: e.target.value }, `t:${l.id}`)} />}
        <p className="cv-hint">{isContent(l) ? 'זה טקסט של התבנית, והוא נשמר תמיד. ' : 'Enter יורד שורה. '}התיבה מקטינה את האותיות לבד כשהטקסט ארוך.</p>
      </>}
      {tool === 'edit' && l.kind === 'image' && (l.id === 'logo'
        ? <ImageBox label="לוגו" value={doc.base.logo} onPick={onImage} onClear={() => set({ visible: false })} />
        : <label className="cv-upload"><ImagePlus aria-hidden="true" /><span><b>החלפת התמונה</b><small>אותו מקום ואותו גודל, תמונה אחרת.</small></span><input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { onImage(e.target.files?.[0]); e.target.value = '' }} /></label>)}
      {tool === 'edit' && l.kind === 'image' && onRemoveBg && (
        <button type="button" className="cv-upload" onClick={onRemoveBg}><Eraser aria-hidden="true" /><span><b>הסרת רקע</b><small>{bgModel ? 'לוגו על רקע לבן או בצבע אחד: מיד. תמונה עם רקע מגוון: בפעם הראשונה מורידים את כלי ההסרה. ' : 'ללוגו ולגרפיקה על רקע לבן או בצבע אחד, תוך רגע. '}התמונה לא יוצאת מהמכשיר.</small></span></button>
      )}
      {tool === 'edit' && l.kind === 'image' && holes && <>
        <h3 className="cv-h">אזורים בצבע הרקע בתוך הלוגו</h3>
        <div className="cv-seg" role="group" aria-label="אזורים בצבע הרקע בתוך הלוגו">
          <button type="button" aria-pressed={holes.value === 'auto'} onClick={() => holes.set('auto')}>אוטומטי</button>
          <button type="button" aria-pressed={holes.value === 'all'} onClick={() => holes.set('all')}>להסיר</button>
          <button type="button" aria-pressed={holes.value === 'none'} onClick={() => holes.set('none')}>להשאיר</button>
        </div>
        <p className="cv-hint">למשל החור בתוך האות ס הוא רקע, והטקסט הלבן בתוך תווית צבעונית הוא חלק מהלוגו.</p>
      </>}
      {tool === 'font' && l.kind === 'text' && <>
        {isLive(l) && <div className="cv-fact"><b>{liveText(liveKind(l)!, live).split('\n')[0]}</b><span>{`נתון חי: ${liveLabel(liveKind(l)!)}. הוא נקרא מהמבצע בכל פתיחה ובכל שיתוף, ואי אפשר להקליד אותו.`}</span></div>}
        {isFact(l) && <div className="cv-fact"><b className="num" dir="ltr">{String(facts[l.binding!] ?? '—')}</b><span>{draft ? `מספר מהשרת, נכון לשעה ${timeHe(draft.asOf)}. הוא מתעדכן לבד ואי אפשר להקליד אותו.` : 'נטען…'}</span></div>}
        <h3 className="cv-h">הגופן של הטקסט הזה</h3>
        <div className="cv-seg" role="group" aria-label="גופן">
          <button type="button" aria-pressed={l.font === 'brand'} onClick={() => set({ font: 'brand' })}>גופן הטקסטים</button>
          <button type="button" aria-pressed={l.font === 'number'} onClick={() => set({ font: 'number' })}>גופן המספרים</button>
        </div>
        <label className="cv-field"><span className="cv-h">{l.font === 'brand' ? 'גופן הטקסטים בפלייר' : 'גופן המספרים בפלייר'}</span>
          <select className="ui-select" value={(l.font === 'brand' ? doc.base.fontId : doc.base.numberFontId) ?? ''} onChange={(e) => onBase({ [l.font === 'brand' ? 'fontId' : 'numberFontId']: e.target.value || null } as Partial<FlyerDoc>)}>
            <option value="">Heebo (ברירת מחדל)</option>
            {fonts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <p className="cv-hint">בכל פלייר יש שני גופנים, אחד לטקסטים ואחד למספרים. כל טקסט בוחר באיזה מהם הוא כתוב.</p>
      </>}
      {tool === 'size' && l.kind === 'text' && <>
        <Stepper label="גודל האות" value={l.size} min={10} max={600} onLive={(v) => onLive({ size: v })} onEnd={onLiveEnd} onStep={(v) => set({ size: v }, `size:${l.id}`)} />
        <p className="cv-hint">טקסט ארוך מוקטן לבד כדי להיכנס בתיבה. לתיבה גדולה יותר גוררים את הידיות.</p>
      </>}
      {tool === 'color' && l.kind === 'text' && <>
        <Swatches label="צבע הטקסט" value={l.color} tokens={tokens} used={used} colors={palette} show={show} onPick={(v, k) => set({ color: v, gradient: null }, k)} />
        <Toggle2 label="מעבר צבע" on={!!l.gradient} onChange={(v) => set({ gradient: v ? { from: l.color, to: l.color === '@accent' ? '@fg' : '@accent', angle: 90, fromOpacity: 1, toOpacity: 1 } : null })} />
        {l.gradient && <Stepper label="כיוון המעבר" suffix="°" value={l.gradient.angle} min={0} max={360} onLive={(v) => onLive({ gradient: { ...l.gradient!, angle: v } })} onEnd={onLiveEnd} onStep={(v) => set({ gradient: { ...l.gradient!, angle: v } })} />}
      </>}
      {tool === 'format' && l.kind === 'text' && <>
        <h3 className="cv-h">עובי</h3>
        <div className="cv-seg" role="group" aria-label="עובי">
          {([[400, 'רגיל'], [700, 'בולט'], [900, 'כבד']] as const).map(([w, t]) => <button key={w} type="button" aria-pressed={l.weight === w} style={{ fontWeight: w }} onClick={() => set({ weight: w })}>{t}</button>)}
        </div>
        <h3 className="cv-h">יישור</h3>
        <div className="cv-seg" role="group" aria-label="יישור הטקסט">
          {([['right', AlignRight, 'ימין'], ['center', AlignCenter, 'מרכז'], ['left', AlignLeft, 'שמאל']] as const).map(([a, I, t]) => <button key={a} type="button" aria-pressed={l.align === a} aria-label={`יישור ל${t}`} onClick={() => set({ align: a })}><I /></button>)}
        </div>
        <Stepper label="ריווח בין אותיות" value={l.spacing} min={0} max={16} onLive={(v) => onLive({ spacing: v })} onEnd={onLiveEnd} onStep={(v) => set({ spacing: v })} />
        <Stepper label="גובה שורה" value={Math.round(l.lineHeight * 100)} suffix="%" min={85} max={200} onLive={(v) => onLive({ lineHeight: v / 100 })} onEnd={onLiveEnd} onStep={(v) => set({ lineHeight: v / 100 })} />
      </>}
      {tool === 'effects' && l.kind === 'text' && <>
        <div className="cv-fx">
          {SHADOWS.map((s) => (
            <button key={s.id} type="button" aria-pressed={same(l.shadow, s.v)} onClick={() => set({ shadow: s.v })}>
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
        <div className="cv-seg" role="group" aria-label="התאמת התמונה">
          <button type="button" aria-pressed={l.fit === 'cover'} onClick={() => set({ fit: 'cover' })}>ממלאת את המסגרת</button>
          <button type="button" aria-pressed={l.fit === 'contain'} onClick={() => set({ fit: 'contain' })}>כל התמונה</button>
        </div>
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
            ['ימין', AlignEndVertical, { x: 1 - l.w / 2 }], ['מרכז', AlignCenterVertical, { x: 0.5 }], ['שמאל', AlignStartVertical, { x: l.w / 2 }],
            ['למעלה', AlignStartHorizontal, { y: l.h / 2 }], ['באמצע', AlignCenterHorizontal, { y: 0.5 }], ['למטה', AlignEndHorizontal, { y: 1 - l.h / 2 }],
          ] as const).map(([t, I, p]) => <button key={t} type="button" disabled={l.locked} onClick={() => set(p)}><I aria-hidden="true" />{t}</button>)}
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
          <button type="button" onClick={() => onMove('front')}><BringToFront aria-hidden="true" />הכי קדימה</button>
          <button type="button" onClick={() => onMove('up')}><ArrowUp aria-hidden="true" />קדימה</button>
          <button type="button" onClick={() => onMove('down')}><ArrowDown aria-hidden="true" />אחורה</button>
          <button type="button" onClick={() => onMove('back')}><SendToBack aria-hidden="true" />הכי אחורה</button>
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
        ] as const).map(([t, I, e]) => <button key={t} type="button" disabled={locked} onClick={() => onAlign(e)}><I aria-hidden="true" />{t}</button>)}
      </div>
      <h3 className="cv-h">רווחים שווים</h3>
      <div className="cv-grid3 is-2">
        <button type="button" disabled={ls.length < 3 || locked} onClick={() => onDistribute('x')}><AlignHorizontalSpaceAround aria-hidden="true" />לרוחב</button>
        <button type="button" disabled={ls.length < 3 || locked} onClick={() => onDistribute('y')}><AlignVerticalSpaceAround aria-hidden="true" />לגובה</button>
      </div>
      {ls.length < 3 && <p className="cv-hint">רווחים שווים צריכים לפחות שלושה רכיבים.</p>}
      {colorable && <Swatches label="צבע לכולם" value="" tokens={tokens} used={used} colors={palette} show={show} onPick={onColor} />}
      <Stepper label="אטימות" suffix="%" value={op} min={0} max={100} onLive={(v) => onOpacity(v / 100, true)} onEnd={onLiveEnd} onStep={(v) => onOpacity(v / 100, false)} />
      {styleClip && <Btn size="sm" variant="ghost" onClick={onPasteStyle}><Paintbrush /> הדבקת הסגנון שהועתק</Btn>}
      <h3 className="cv-h">סדר השכבות</h3>
      <div className="cv-grid3 is-4">
        <button type="button" onClick={() => onMove('front')}><BringToFront aria-hidden="true" />הכי קדימה</button>
        <button type="button" onClick={() => onMove('up')}><ArrowUp aria-hidden="true" />קדימה</button>
        <button type="button" onClick={() => onMove('down')}><ArrowDown aria-hidden="true" />אחורה</button>
        <button type="button" onClick={() => onMove('back')}><SendToBack aria-hidden="true" />הכי אחורה</button>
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
  return <label className="cv-toggle"><span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /><i aria-hidden="true" /></label>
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
          <button type="button" aria-label={`הקטנת ${label}`} onClick={() => onStep(clamp(value - step))}><Minus /></button>
          <b className="num" dir="ltr">{value}{suffix}</b>
          <button type="button" aria-label={`הגדלת ${label}`} onClick={() => onStep(clamp(value + step))}><Plus /></button>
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
