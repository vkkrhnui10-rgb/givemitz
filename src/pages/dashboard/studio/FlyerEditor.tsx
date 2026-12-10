/**
 * Flyer editor. Edits an S47 schema-1 document (the server validates the same shape). Numbers on the flyer are
 * server facts read fresh for display and again right before export; they are never typed in or saved.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ArrowRight, Download, Eye, EyeOff, ImagePlus, RefreshCw, Redo2, Save, Share2, Trash2, Undo2 } from 'lucide-react'
import { formats, factsFor, hitTest, normalizeLayer, switchTheme, validateDocument } from 'gm/studio/editor-model.mjs'
import { decodeImage, importImage, paintEditor, renderEditor } from 'gm/studio/editor-render.mjs'
import { textColor } from 'gm/studio/brand-model.mjs'
import { api } from '../../../api'
import type { FlyerDoc, FlyerDraft, LayerId, StudioDocMeta, StudioFormat, StudioLayer, StudioTheme } from '../../../domain/studio'
import { EDITABLE, FORMATS, FORMAT_LABEL, LAYER_LABEL, TEXT_MAX, THEMES, THEME_LABEL, TYPE_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Modal, Seg, Skel, Toggle, cx, useToast } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { FLYER_FONT, downloadBlob, isCode, loadFlyerFont, shareBlob, studioError, timeHe } from './util'
import { THEME_SWATCH } from './themes'

type Meta = { id: string; version: number; name: string }
const ORDER: LayerId[] = ['title', 'headline', 'value', 'unit', 'second', 'third', 'footer', 'badge', 'logo']
const FACT_LAYERS: LayerId[] = ['value', 'unit', 'second', 'third']
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function FlyerEditor({ initial, onClose, onSaved }: { initial: { meta: Meta; doc: FlyerDoc }; onClose: () => void; onSaved: (m: StudioDocMeta) => void }) {
  const { c } = useDash()
  const toast = useToast()
  const [doc, setDoc] = useState<FlyerDoc>(initial.doc)
  const [meta, setMeta] = useState<Meta>(initial.meta)
  const [saved, setSaved] = useState(() => (initial.meta.version > 0 ? JSON.stringify([initial.meta.name, initial.doc]) : ''))
  const [past, setPast] = useState<FlyerDoc[]>([])
  const [future, setFuture] = useState<FlyerDoc[]>([])
  const [sel, setSel] = useState<LayerId | null>(null)
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [draftErr, setDraftErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const dirty = JSON.stringify([meta.name, doc]) !== saved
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
    if (!joined) { setPast((p) => [...p, cur].slice(-50)); setFuture([]) }
    docRef.current = next
    setDoc(next)
  }
  // Live preview while a slider moves; one undo step when it is released.
  const liveStart = useRef<FlyerDoc | null>(null)
  const live = (next: FlyerDoc) => { liveStart.current ??= docRef.current; docRef.current = next; setDoc(next) }
  const liveEnd = () => {
    const start = liveStart.current
    liveStart.current = null
    if (start && !same(start, docRef.current)) { setPast((p) => [...p, start].slice(-50)); setFuture([]) }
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
      const next = { ...doc, [kind]: url }
      if (kind === 'logo') next.layers = doc.layers.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l))
      commit(next)
    } catch (e) { toast((e as Error).message || 'לא הצלחנו לקרוא את התמונה', 'err') }
  }

  /* ---------- canvas ---------- */
  const [W, H] = formats[doc.format]
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [fontTick, setFontTick] = useState(0)
  const [stageW, setStageW] = useState(360)
  useEffect(() => { loadFlyerFont().then(() => setFontTick((t) => t + 1)) }, [])
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setStageW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (!canvas.current) return
    const scale = Math.min(1, Math.max(0.3, (stageW * (window.devicePixelRatio || 1)) / W))
    try { paintEditor(canvas.current, doc, facts, { font: FLYER_FONT, numberFont: FLYER_FONT, background: bgImg, logo: logoImg, previewScale: scale }) } catch { /* invalid mid-edit state is never painted */ }
  }, [doc, facts, bgImg, logoImg, stageW, W, fontTick])

  /* ---------- pointer: select + drag ---------- */
  const drag = useRef<{ id: LayerId; dx: number; dy: number; start: FlyerDoc; moved: boolean; pointer: number } | null>(null)
  const rel = (e: React.PointerEvent) => { const r = stage.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }
  const onDown = (e: React.PointerEvent) => {
    const p = rel(e)
    const hit = hitTest(doc, p.x, p.y) as LayerId | null
    const onBox = !!(e.target as HTMLElement).closest?.('[data-box]')
    // Touch: a first tap only selects (the page keeps scrolling); dragging starts from the selected box.
    if (!hit || (e.pointerType !== 'mouse' && !onBox && hit !== sel)) return
    const l = doc.layers.find((x) => x.id === hit)!
    setSel(hit)
    drag.current = { id: hit, dx: p.x - l.x, dy: p.y - l.y, start: doc, moved: false, pointer: e.pointerId }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const p = rel(e)
    d.moved = true
    const next = withLayer(d.id, { x: p.x - d.dx, y: p.y - d.dy })
    docRef.current = next
    setDoc(next)
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (d && d.pointer === e.pointerId) {
      drag.current = null
      if (d.moved && !same(d.start, docRef.current)) { lastKey.current = null; setPast((p) => [...p, d.start].slice(-50)); setFuture([]) }
      return
    }
    const p = rel(e)
    setSel((hitTest(doc, p.x, p.y) as LayerId | null) ?? null)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setSel(null); return }
    if (!sel) return
    const step = e.shiftKey ? 0.02 : 0.005
    const l = doc.layers.find((x) => x.id === sel)!
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (mv[e.key]) { e.preventDefault(); setLayer(sel, { x: l.x + mv[e.key][0], y: l.y + mv[e.key][1] }, `nudge:${sel}`) }
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.matches?.('input, textarea')) return
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      if (e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  /* ---------- save / delete ---------- */
  const save = async () => {
    if (!meta.name.trim()) { toast('צריך שם לעיצוב', 'err'); return }
    setSaving(true)
    try {
      const m = await api.studio.save(c.id, { id: meta.id, version: meta.version, name: meta.name, document: doc })
      setMeta({ id: m.id, version: m.version, name: m.name })
      setSaved(JSON.stringify([m.name, doc]))
      onSaved(m)
      toast('העיצוב נשמר')
    } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false) }
  }
  const remove = async () => {
    setSaving(true)
    try { await api.studio.remove(c.id, meta.id, meta.version); toast('העיצוב נמחק', 'info'); onClose() } catch (e) { toast(studioError(e), 'err') } finally { setSaving(false); setDelOpen(false) }
  }

  const layer = sel ? doc.layers.find((l) => l.id === sel) : undefined
  const fg = textColor(doc.palette.bg)
  const box = layer && layer.visible ? { left: `${(layer.x - layer.w / 2) * 100}%`, top: `${(layer.y - layer.h / 2) * 100}%`, width: `${layer.w * 100}%`, height: `${layer.h * 100}%` } : null
  const unavailable = draftErr === 'unavailable'

  return (
    <div className="sd-ed">
      <div className="sd-ed__bar">
        <IconBtn label="חזרה לרשימת העיצובים" onClick={() => (dirty ? setLeave(true) : onClose())}><ArrowRight /></IconBtn>
        <input className="sd-ed__name" aria-label="שם העיצוב" value={meta.name} maxLength={100} onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))} />
        <span className="sd-ed__type">{TYPE_LABEL[doc.type]}</span>
        <span className="sd-ed__tools">
          <IconBtn label="ביטול פעולה" onClick={undo} disabled={!past.length}><Undo2 /></IconBtn>
          <IconBtn label="שחזור פעולה" onClick={redo} disabled={!future.length}><Redo2 /></IconBtn>
          <Btn size="sm" variant={dirty ? 'dark' : 'ghost'} busy={saving} onClick={save} disabled={!dirty && meta.version > 0}><Save /> {dirty || meta.version === 0 ? 'שמירה' : 'נשמר'}</Btn>
          <Btn size="sm" variant="primary" onClick={() => setExportOpen(true)} disabled={!draft}><Share2 /> <span className="sd-hide-s">הורדה ושיתוף</span></Btn>
        </span>
      </div>

      {unavailable && <Banner tone="warn">פלייר מסוג "{TYPE_LABEL[doc.type]}" לא זמין בשלב הזה של הקמפיין, ולכן אין לו מספרים. אפשר לערוך ולשמור, אבל לא להוריד או לשתף.</Banner>}
      {draftErr && !unavailable && <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={loadDraft}><RefreshCw /> לנסות שוב</Btn>}>{draftErr}</Banner>}

      <div className="sd-ed__grid">
        <div className="sd-ed__stagecol">
          <div className="sd-stage" style={{ ['--arw' as string]: String(W / H) }}>
            <div ref={stage} className={cx('sd-stage__frame', sel && 'has-sel')} dir="ltr" tabIndex={0} aria-label="תצוגת הפלייר. לחיצה בוחרת רכיב, גרירה מזיזה, חיצים מזיזים את הרכיב הנבחר"
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null }} onKeyDown={onKey}>
              <canvas ref={canvas} role="img" aria-label={`פלייר: ${doc.content.headline}`} />
              {box && <span className="sd-stage__sel" data-box="1" style={box}><i /><i /><i /><i /></span>}
            </div>
          </div>
          <p className="sd-stage__hint">{sel ? `נבחר: ${LAYER_LABEL[sel]}. גוררים כדי להזיז.` : 'לוחצים על רכיב בפלייר כדי לבחור אותו.'}</p>
        </div>

        <div className="sd-ed__panel">
          {layer && (
            <section className="sd-sec sd-sec--sel" aria-labelledby="sd-sel-h">
              <div className="sd-sec__top"><h3 id="sd-sel-h" className="sd-sec__h">{LAYER_LABEL[layer.id]}</h3><button className="sd-link" onClick={() => setSel(null)}>סגירה</button></div>
              {(EDITABLE as string[]).includes(layer.id) && (
                <label className="ui-field"><span className="ui-field__label">טקסט</span>
                  {layer.id === 'headline'
                    ? <textarea className="ui-input ui-textarea sd-ta" rows={2} value={doc.content.headline} maxLength={TEXT_MAX.headline} onChange={(e) => setText('headline', e.target.value)} />
                    : <input className="ui-input" value={doc.content[layer.id as 'title']} maxLength={TEXT_MAX[layer.id as 'title']} onChange={(e) => setText(layer.id as 'title', e.target.value)} />}
                </label>
              )}
              {FACT_LAYERS.includes(layer.id) && <p className="sd-note">המספר מגיע מהשרת ומתעדכן לבד. אפשר לשנות מיקום, גודל וצבע, לא את התוכן.</p>}
              {layer.id === 'logo' && (
                <div className="sd-row">
                  <FileBtn label={doc.logo ? 'החלפת לוגו' : 'העלאת לוגו'} onFile={(f) => pickImage('logo', f)} />
                  {doc.logo && <Btn size="sm" variant="ghost" onClick={() => commit({ ...doc, logo: null })}><Trash2 /> הסרה</Btn>}
                </div>
              )}
              <Toggle checked={layer.visible} label="מוצג בפלייר" onChange={(v) => setLayer(layer.id, { visible: v })} />
              {layer.id !== 'logo' && <>
                <Range label="גודל אות" min={18} max={360} value={layer.size} onLive={(v) => live(withLayer(layer.id, { size: v }))} onEnd={liveEnd} />
                <Range label="רוחב" min={8} max={100} value={Math.round(layer.w * 100)} suffix="%" onLive={(v) => live(withLayer(layer.id, { w: v / 100 }))} onEnd={liveEnd} />
                <div className="sd-row sd-row--between">
                  <div className="ui-seg sd-icons" role="group" aria-label="יישור">
                    {([['right', AlignRight, 'ימין'], ['center', AlignCenter, 'מרכז'], ['left', AlignLeft, 'שמאל']] as const).map(([a, I, t]) => (
                      <button key={a} type="button" aria-pressed={layer.align === a} aria-label={`יישור ל${t}`} onClick={() => setLayer(layer.id, { align: a })}><I /></button>
                    ))}
                  </div>
                  <Seg label="עובי" value={String(layer.weight) as '400' | '700' | '900'} onChange={(v) => setLayer(layer.id, { weight: Number(v) as 400 | 700 | 900 })} items={[{ id: '400', label: 'רגיל' }, { id: '700', label: 'בולט' }, { id: '900', label: 'כבד' }]} />
                </div>
                <div className="sd-colors" role="group" aria-label="צבע">
                  {[...new Set([doc.palette.accent, fg, '#ffffff', '#142033'])].map((col) => (
                    <button key={col} type="button" className="sd-dot" style={{ background: col }} aria-label={`צבע ${col}`} aria-pressed={layer.color.toLowerCase() === col.toLowerCase()} onClick={() => setLayer(layer.id, { color: col })} />
                  ))}
                  <label className="sd-dot sd-dot--pick" title="צבע אחר"><input type="color" aria-label="צבע אחר" value={layer.color} onChange={(e) => setLayer(layer.id, { color: e.target.value }, `color:${layer.id}`)} /></label>
                </div>
              </>}
            </section>
          )}

          <section className="sd-sec" aria-labelledby="sd-txt-h">
            <h3 id="sd-txt-h" className="sd-sec__h">טקסטים</h3>
            {EDITABLE.map((k) => (
              <label key={k} className="ui-field"><span className="ui-field__label">{LAYER_LABEL[k]} <small className="sd-count">{doc.content[k].length}/{TEXT_MAX[k]}</small></span>
                {k === 'headline'
                  ? <textarea className="ui-input ui-textarea sd-ta" rows={2} value={doc.content[k]} maxLength={TEXT_MAX[k]} onFocus={() => setSel(k)} onChange={(e) => setText(k, e.target.value)} />
                  : <input className="ui-input" value={doc.content[k]} maxLength={TEXT_MAX[k]} placeholder={k === 'badge' ? 'למשל: שבוע 2' : undefined} onFocus={() => setSel(k)} onChange={(e) => setText(k, e.target.value)} />}
              </label>
            ))}
          </section>

          <section className="sd-sec" aria-labelledby="sd-facts-h">
            <div className="sd-sec__top"><h3 id="sd-facts-h" className="sd-sec__h">מספרים מהשרת</h3><button className="sd-link" onClick={loadDraft}><RefreshCw size={14} /> רענון</button></div>
            {!draft && !draftErr && <><Skel h={18} /><Skel w="70%" h={18} /></>}
            {draft && (draft.metrics.length
              ? <ul className="sd-facts">{draft.metrics.map((m, i) => <li key={i}><b className="num" dir="ltr">{m.value}</b><span>{m.label}</span></li>)}</ul>
              : <p className="sd-note">לסוג הזה אין מספרים. הפלייר יציג רק טקסט.</p>)}
            {draft && <p className="sd-note">נכון לשעה {timeHe(draft.asOf)}. רק דיווחים מאושרים נספרים, והמספרים נקראים שוב לפני כל הורדה.{draft.groupScoped ? ' הנתונים של הקבוצה שלכם בלבד, וזה כתוב על הפלייר.' : ''}</p>}
            {draft?.provisional && <Banner tone="warn">התוצאות עוד לא סופיות. על הפלייר כתוב "עד כה".</Banner>}
          </section>

          <section className="sd-sec" aria-labelledby="sd-layers-h">
            <h3 id="sd-layers-h" className="sd-sec__h">רכיבים</h3>
            <ul className="sd-layers">
              {ORDER.map((id) => {
                const l = doc.layers.find((x) => x.id === id)!
                const empty = FACT_LAYERS.includes(id) ? !facts[id] : id === 'logo' ? !doc.logo : !doc.content[id as 'title']
                return (
                  <li key={id} className={cx(sel === id && 'is-sel', (!l.visible || empty) && 'is-off')}>
                    <button className="sd-layers__name" onClick={() => setSel(id)}>{LAYER_LABEL[id]}{empty && <small>ריק</small>}</button>
                    <button className="sd-layers__eye" aria-label={l.visible ? `הסתרת ${LAYER_LABEL[id]}` : `הצגת ${LAYER_LABEL[id]}`} onClick={() => setLayer(id, { visible: !l.visible })}>{l.visible ? <Eye /> : <EyeOff />}</button>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="sd-sec" aria-labelledby="sd-look-h">
            <h3 id="sd-look-h" className="sd-sec__h">מראה</h3>
            <div className="sd-themes" role="group" aria-label="סגנון">
              {THEMES.map((t: StudioTheme) => (
                <button key={t} type="button" aria-pressed={doc.theme === t} onClick={() => { if (t !== doc.theme) { commit(switchTheme(doc, t)); toast('הסגנון הוחלף. מיקומים וצבעים חזרו לברירת המחדל, ואפשר לבטל.', 'info') } }}>
                  <span className="sd-themes__sw" style={{ background: THEME_SWATCH[t].bg }}><i style={{ background: THEME_SWATCH[t].accent }} /></span>{THEME_LABEL[t]}
                </button>
              ))}
            </div>
            <div className="sd-row">
              <ColorField label="רקע" value={doc.palette.bg} onChange={(v) => commit({ ...doc, palette: { ...doc.palette, bg: v } }, 'palette:bg')} />
              <ColorField label="צבע הדגשה" value={doc.palette.accent} onChange={(v) => commit({ ...doc, palette: { ...doc.palette, accent: v }, layers: doc.layers.map((l) => (l.color.toLowerCase() === doc.palette.accent.toLowerCase() ? { ...l, color: v } : l)) }, 'palette:accent')} />
            </div>
            <div className="ui-field"><span className="ui-field__label">גודל</span>
              <Seg label="גודל הפלייר" value={doc.format} onChange={(f: StudioFormat) => commit({ ...doc, format: f })} items={FORMATS.map((f) => ({ id: f, label: `${FORMAT_LABEL[f].t}` }))} />
              <span className="ui-field__hint">{FORMAT_LABEL[doc.format].d} פיקסלים. סטטוס מתאים לסטטוס ב-WhatsApp.</span>
            </div>
            <div className="ui-field"><span className="ui-field__label">תמונת רקע</span>
              <div className="sd-row">
                <FileBtn label={doc.background ? 'החלפת תמונה' : 'העלאת תמונה'} onFile={(f) => pickImage('background', f)} />
                {doc.background && <Btn size="sm" variant="ghost" onClick={() => commit({ ...doc, background: null })}><Trash2 /> הסרה</Btn>}
              </div>
              <span className="ui-field__hint">התמונה מוכהית מעט כדי שהטקסט ייקרא. נשמרת רק בעיצוב הזה.</span>
            </div>
            <div className="ui-field"><span className="ui-field__label">לוגו</span>
              <div className="sd-row">
                <FileBtn label={doc.logo ? 'החלפת לוגו' : 'העלאת לוגו'} onFile={(f) => pickImage('logo', f)} />
                {doc.logo && <Btn size="sm" variant="ghost" onClick={() => commit({ ...doc, logo: null })}><Trash2 /> הסרה</Btn>}
              </div>
            </div>
          </section>

          {meta.version > 0 && <button className="sd-danger" onClick={() => setDelOpen(true)}><Trash2 size={16} /> מחיקת העיצוב</button>}
        </div>
      </div>

      <Modal open={leave} onClose={() => setLeave(false)} title="לצאת בלי לשמור?" sub="השינויים האחרונים לא נשמרו בשרת."
        foot={<><Btn variant="ghost" onClick={() => { setLeave(false); onClose() }}>יציאה בלי שמירה</Btn><Btn variant="dark" busy={saving} onClick={async () => { await save(); setLeave(false) }}>שמירה</Btn></>} />
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="למחוק את העיצוב?" sub={`"${meta.name}" יימחק לגמרי, כולל הגרסאות הקודמות שלו.`}
        foot={<><Btn variant="ghost" onClick={() => setDelOpen(false)}>ביטול</Btn><Btn variant="danger" busy={saving} onClick={remove}><Trash2 /> מחיקה</Btn></>} />
      {exportOpen && <ExportModal doc={doc} name={meta.name} onClose={() => setExportOpen(false)} />}
    </div>
  )
}

/* ---------- export: fresh facts, human check, then PNG ---------- */
function ExportModal({ doc, name, onClose }: { doc: FlyerDoc; name: string; onClose: () => void }) {
  const { c } = useDash()
  const toast = useToast()
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const file = `${(name || 'פלייר').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)}.png`
  useEffect(() => {
    let on = true
    ;(async () => {
      try {
        const d = await api.studio.draft(c.id, doc.type)
        await loadFlyerFont()
        const blob = await renderEditor(document.createElement('canvas'), validateDocument(doc), factsFor({ metrics: d.metrics, group_scoped: d.groupScoped }), { font: FLYER_FONT, numberFont: FLYER_FONT })
        if (on) { setDraft(d); setPng({ blob, url: URL.createObjectURL(blob) }) }
      } catch (e) { if (on) setErr(studioError(e)) }
    })()
    return () => { on = false }
  }, [c.id, doc])
  useEffect(() => () => { if (png) URL.revokeObjectURL(png.url) }, [png])
  const share = async () => {
    if (!png) return
    setBusy(true)
    const r = await shareBlob(png.blob, file, name)
    setBusy(false)
    if (r === false) { downloadBlob(png.blob, file); toast('התמונה ירדה למכשיר. אפשר לצרף אותה ב-WhatsApp.', 'info') }
  }
  return (
    <Modal open onClose={onClose} title="לפני ששולחים" sub="המספרים נקראו עכשיו מהשרת. כדאי לעבור על הפלייר פעם אחת לפני שהוא יוצא." width={560}
      foot={<><Btn variant="ghost" onClick={() => png && ok && downloadBlob(png.blob, file)} disabled={!png || !ok}><Download /> הורדה</Btn><Btn variant="wa" busy={busy} onClick={share} disabled={!png || !ok}><Share2 /> שיתוף</Btn></>}>
      <div className="ui-stack">
        {err && <Banner tone="danger">{err}</Banner>}
        {!err && !png && <div className="sd-exp__wait"><Skel h={260} r={12} /><span className="ui-muted">מכינים את התמונה…</span></div>}
        {png && <img className="sd-exp__img" src={png.url} alt={`הפלייר "${name}" כפי שיישלח`} />}
        {draft && draft.metrics.length > 0 && <p className="sd-note">מספרים נכון לשעה {timeHe(draft.asOf)}: {draft.metrics.map((m) => `${m.value} ${m.label}`).join(' · ')}</p>}
        {draft?.provisional && <Banner tone="warn">התוצאות עוד לא סופיות. אחרי בדיקת הדיווחים האחרונים המספרים עשויים להשתנות.</Banner>}
        {png && <label className="sd-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> בדקתי את הטקסט ואת המספרים</label>}
      </div>
    </Modal>
  )
}

/* ---------- small controls ---------- */
function Range({ label, value, min, max, onLive, onEnd, suffix = '' }: { label: string; value: number; min: number; max: number; onLive: (v: number) => void; onEnd: () => void; suffix?: string }) {
  return (
    <label className="sd-range"><span>{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onLive(Number(e.target.value))} onPointerUp={onEnd} onKeyUp={onEnd} onBlur={onEnd} onTouchEnd={onEnd} />
      <b className="num" dir="ltr">{value}{suffix}</b>
    </label>
  )
}
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="sd-color"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span>{label}</span></label>
}
function FileBtn({ label, onFile }: { label: string; onFile: (f?: File) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <Btn size="sm" variant="soft" onClick={() => ref.current?.click()}><ImagePlus /> {label}</Btn>
      <input ref={ref} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
    </>
  )
}
