/** Templates made in the editor: the cards every campaign sees, and for those who may edit them, saving, hiding and removing. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, FilePlus2, LayoutTemplate, Pencil, Trash2 } from 'lucide-react'
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { api } from '../../../api'
import { Banner, Btn, Field, IconBtn, Modal, Toggle, useToast } from '../../../components/ui/kit'
import type { ProDoc, StudioFont, TemplateList, TemplateMeta, TemplateMoment } from '../../../domain/studio'
import { TEMPLATE_NAME_MAX } from '../../../domain/studio'
import type { Has } from './compose'
import type { Ghost } from './DesignShelf'
import { MOMENTS } from './designs'
import { lineFonts, loadFlyerFace, loadLineFaces } from './fonts'
import { fromTemplate, hasLogoPlace, lighten, templateDoc, toTemplate } from './ownTemplates'
import type { ProResources } from './proRender'
import { ProThumb } from './Thumb'
import { studioError } from './util'

export interface Templates extends TemplateList { reload: () => Promise<void>; busy: string | null; toggle: (m: TemplateMeta) => void; remove: (m: TemplateMeta) => Promise<void> }
/** No answer means no templates: the rest of the shelf works as before. */
export function useTemplates(cid: string): Templates {
  const toast = useToast()
  const [list, setList] = useState<TemplateList>({ canEdit: false, items: [] })
  const [busy, setBusy] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const reload = useCallback(async () => { try { const r = await api.studio.templates(cid); if (live.current) setList(r) } catch { /* stays as it was */ } }, [cid])
  useEffect(() => { void reload() }, [reload])
  const act = async (m: TemplateMeta, f: () => Promise<unknown>, done: string) => {
    setBusy(m.id)
    try { await f(); toast(done) } catch (e) { toast(studioError(e), 'err') } finally { await reload(); if (live.current) setBusy(null) }
  }
  return {
    ...list, reload, busy,
    toggle: (m) => void act(m, () => api.studio.saveTemplate(cid, { ...m, active: !m.active, document: null }), m.active ? 'התבנית מוסתרת. רק אתם רואים אותה.' : 'התבנית מופיעה עכשיו בכל הקמפיינים.'),
    remove: (m) => act(m, () => api.studio.removeTemplate(cid, m.id, m.version), 'התבנית נמחקה. פליירים שכבר נוצרו ממנה נשארו.'),
  }
}

type Kit = { t: ProDoc; res: Omit<ProResources, 'imgs'>; imgs: ProResources['imgs'] }
/** What drawing a flyer needs: its two faces and its pictures. */
async function kitOf(t: ProDoc, fonts: StudioFont[]): Promise<Kit> {
  const by = (id: string | null) => fonts.find((f) => f.id === id) ?? null
  const [font, numberFont, , ...pics] = await Promise.all([loadFlyerFace(by(t.base.fontId)), loadFlyerFace(by(t.base.numberFontId)), loadLineFaces(lineFonts(t), fonts),
    ...([['background', t.base.background], ...t.assets.map((a) => [a.id, a.data])] as [string, string | null][]).map(async ([k, v]) => [k, await decodeImage(v).catch(() => null)] as const)])
  return { t, res: { font, numberFont } as Omit<ProResources, 'imgs'>, imgs: Object.fromEntries(pics) as ProResources['imgs'] }
}
/** A flyer made from the template names its pictures anew; draw each by the data it holds. */
const picsFor = (d: ProDoc, k: Kit, own: ProResources['imgs']): ProResources['imgs'] => ({
  ...own, background: k.imgs.background ?? null, ...Object.fromEntries(d.assets.flatMap((a) => { const s = k.t.assets.find((q) => q.data === a.data); return s ? [[a.id, k.imgs[s.id] ?? null]] : [] })),
})

interface CardArgs { cid: string; demo: boolean; doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has; fonts: StudioFont[]; onPick: (t: ProDoc) => void; onEdit: (m: TemplateMeta, t: ProDoc) => void; onPeek: (g: Ghost | null) => void; list: Templates; onRemove: (m: TemplateMeta) => void }
function Card({ m, cid, demo, doc, facts, res, has, fonts, onPick, onEdit, onPeek, list, onRemove }: CardArgs & { m: TemplateMeta }) {
  const box = useRef<HTMLDivElement>(null), over = useRef(false)
  const [near, setNear] = useState(false)
  const [kit, setKit] = useState<Kit | null>(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver((e) => { if (e.some((q) => q.isIntersecting)) { io.disconnect(); setNear(true) } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const { id, version } = m
  useEffect(() => {
    if (!near) return
    let on = true
    setBad(false)
    templateDoc(cid, { id, version }, demo).then((t) => kitOf(t, fonts)).then((k) => on && setKit(k), () => on && setBad(true))
    return () => { on = false }
  }, [near, cid, demo, id, version, fonts])
  const d = useMemo(() => (kit ? fromTemplate(doc, kit.t, has, fonts) : null), [kit, doc, has, fonts])
  const look = useMemo((): ProResources | null => (kit && d ? { ...kit.res, imgs: picsFor(d, kit, res.imgs) } : null), [kit, d, res.imgs])
  const show = () => { if (d && look) { over.current = true; onPeek({ doc: d, res: look }) } }
  const hide = () => { over.current = false; onPeek(null) }
  useEffect(() => () => { if (over.current) onPeek(null) }, [onPeek])
  const off = list.busy === m.id
  return (
    <div ref={box} className={`tpl${m.active ? '' : ' is-off'}`}>
      <button type="button" className="cv-tpl" disabled={!kit} onClick={() => { if (kit) { hide(); onPick(kit.t) } }} onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }} onPointerLeave={hide} onFocus={(e) => { if (e.target.matches(':focus-visible')) show() }} onBlur={hide}>
        {d && look ? <ProThumb doc={d} facts={facts} res={look} width={180} /> : <i className="ds__wait" aria-hidden="true" />}
        <span>{m.name}{!m.active && <em>מוסתרת</em>}{bad && <em>לא נטענה</em>}</span>
      </button>
      {list.canEdit && (
        <div className="tpl__do">
          <IconBtn label={`עריכת התבנית ${m.name}`} disabled={!kit || off} onClick={() => { if (kit) { hide(); onEdit(m, kit.t) } }}><Pencil /></IconBtn>
          <IconBtn label={`${m.active ? 'הסתרת' : 'הצגת'} התבנית ${m.name}`} disabled={off} onClick={() => list.toggle(m)}>{m.active ? <Eye /> : <EyeOff />}</IconBtn>
          <IconBtn label={`מחיקת התבנית ${m.name}`} disabled={off} onClick={() => onRemove(m)}><Trash2 /></IconBtn>
        </div>
      )}
    </div>
  )
}

/** The cards themselves; they stand in the same grid as the finished designs. */
export function TemplateCards({ moment, ...a }: Omit<CardArgs, 'onRemove'> & { moment: TemplateMoment | 'all' }) {
  const [gone, setGone] = useState<TemplateMeta | null>(null)
  return <>
    {a.list.items.filter((m) => moment === 'all' || m.moment === moment).map((m) => <Card key={m.id} m={m} {...a} onRemove={setGone} />)}
    <Modal open={!!gone} onClose={() => setGone(null)} title="למחוק את התבנית?" sub={gone ? `"${gone.name}" תימחק ולא תופיע יותר באף קמפיין. פליירים שכבר נוצרו ממנה יישארו.` : ''}
      foot={<><Btn variant="ghost" onClick={() => setGone(null)}>ביטול</Btn><Btn variant="danger" busy={!!gone && a.list.busy === gone.id} onClick={async () => { if (gone) { await a.list.remove(gone); setGone(null) } }}><Trash2 /> מחיקה</Btn></>} />
  </>
}

/** The box above the shelf for whoever may make templates. */
export function TemplateMaker({ editing, onSave, onBlank, onStop }: { editing: TemplateMeta | null; onSave: () => void; onBlank: () => void; onStop: () => void }) {
  return (
    <div className="tpl-maker">
      <div><b>{editing ? `עורכים את התבנית "${editing.name}"` : 'מעצבים תבנית משלכם'}</b>
        <small>{editing ? 'משנים מה שרוצים, ואז שומרים. עד אז התבנית הקיימת לא משתנה.' : 'מה שרואים עכשיו על הפלייר יכול להפוך לתבנית לכל הקמפיינים. רק מי שמורשה רואה את האזור הזה.'}</small></div>
      <div className="tpl-maker__do">
        <Btn size="sm" variant="dark" onClick={onSave}><LayoutTemplate aria-hidden="true" /> שמירה כתבנית</Btn>
        {editing ? <Btn size="sm" variant="ghost" onClick={onStop}>הפסקת העריכה</Btn> : <Btn size="sm" variant="soft" onClick={onBlank}><FilePlus2 aria-hidden="true" /> דף נקי</Btn>}
      </div>
    </div>
  )
}

/** Name, category, how it looks in both sizes, and whether everyone sees it. */
export function SaveTemplate({ cid, doc, facts, res, has, fonts, codes, editing, onDone, onClose }: { cid: string; doc: ProDoc; facts: Record<string, unknown>; res: ProResources; has: Has; fonts: StudioFont[]; codes: ReadonlySet<string>; editing: TemplateMeta | null; onDone: (m: TemplateMeta) => void; onClose: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(editing?.name ?? '')
  const [moment, setMoment] = useState<TemplateMoment>(editing?.moment ?? 'daily')
  const [active, setActive] = useState(editing?.active ?? true)
  const [busy, setBusy] = useState<'new' | 'same' | null>(null)
  const [err, setErr] = useState('')
  const fresh = useRef(crypto.randomUUID())
  const made = useMemo(() => { try { return toTemplate(doc, codes) } catch { return null } }, [doc, codes])
  const looks = useMemo(() => {
    if (!made) return []
    const t = { ...made }
    return (['square', 'story'] as const).map((format) => {
      const d = fromTemplate({ ...doc, base: { ...doc.base, format }, scene: [], assets: [] }, t, has, fonts, 'template')
      return { format, d, res: { ...res, imgs: { ...res.imgs, ...Object.fromEntries(d.assets.map((a) => [a.id, res.imgs[doc.assets.find((q) => q.data === a.data)?.id ?? ''] ?? null])) } } }
    })
  }, [made, doc, has, fonts, res])
  const save = async (as: 'new' | 'same') => {
    if (!name.trim()) { setErr('צריך לתת שם לתבנית'); return }
    if (!made) return
    setErr(''); setBusy(as)
    try {
      const document = await lighten(made)
      if (!document) { setErr('התמונות בתבנית כבדות מדי. אפשר להסיר תמונה או להחליף אותה בקטנה יותר.'); return }
      const m = await api.studio.saveTemplate(cid, { id: as === 'same' ? editing!.id : fresh.current, version: as === 'same' ? editing!.version : 0, name: name.trim(), moment, active, document })
      toast(m.active ? 'התבנית נשמרה, והיא מופיעה בכל הקמפיינים.' : 'התבנית נשמרה כמוסתרת. רק אתם רואים אותה.')
      onDone(m)
    } catch (e) { setErr(studioError(e)) } finally { setBusy(null) }
  }
  const dropped = doc.assets.length > 0 && made ? doc.assets.some((a) => codes.has(a.data) || a.id.startsWith('qr-')) : false
  return (
    <Modal open onClose={onClose} title={editing ? 'שמירת התבנית' : 'שמירה כתבנית'} width={620} sub="שם הקמפיין, הלוגו והמספרים מתחלפים לבד בכל קמפיין. השאר נשמר בדיוק כמו שעיצבתם."
      foot={editing
        ? <><Btn variant="ghost" busy={busy === 'new'} disabled={!!busy} onClick={() => save('new')}>שמירה כתבנית חדשה</Btn><Btn variant="dark" busy={busy === 'same'} disabled={!!busy || !made} onClick={() => save('same')}>עדכון התבנית</Btn></>
        : <><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" busy={!!busy} disabled={!made} onClick={() => save('new')}>שמירת התבנית</Btn></>}>
      <div className="tpl-save">
        <div className="tpl-save__see">{looks.map((l) => <figure key={l.format} className={`is-${l.format}`}><ProThumb doc={l.d} facts={facts} res={l.res} width={220} label={l.format === 'square' ? 'התבנית בריבוע' : 'התבנית בסטטוס'} /><figcaption>{l.format === 'square' ? 'ריבוע' : 'סטטוס'}</figcaption></figure>)}</div>
        <Field label="שם התבנית" error={err || undefined}>{(id, by) => <input id={id} aria-describedby={by} className="ui-input" value={name} maxLength={TEMPLATE_NAME_MAX} placeholder="למשל: סיכום יומי כחול" onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="tpl-save__f"><b id="tpl-m">סוג</b><div className="fp__cats tpl-save__cats" role="group" aria-labelledby="tpl-m">{MOMENTS.map(([k, t]) => <button key={k} type="button" aria-pressed={moment === k} onClick={() => setMoment(k)}>{t}</button>)}</div></div>
        <div className="tpl-save__on"><div><b>להציג בכל הקמפיינים</b><small>{active ? 'כולם יראו אותה בעיצובים המוכנים.' : 'רק אתם תראו אותה.'}</small></div><Toggle label="להציג בכל הקמפיינים" checked={active} onChange={setActive} /></div>
        {made && !hasLogoPlace(made) && <p className="cv-hint">אין בתבנית מקום ללוגו. לוגו של קמפיין יופיע בפינה העליונה, ואפשר יהיה להזיז אותו.</p>}
        {dropped && <Banner>קוד ה-QR לא נשמר בתבנית, כי הוא מוביל לקמפיין הזה בלבד.</Banner>}
        {!made && <Banner>משהו בעיצוב לא תקין לשמירה. אפשר לבטל את הפעולה האחרונה ולנסות שוב.</Banner>}
      </div>
    </Modal>
  )
}
