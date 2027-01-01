/**
 * Studio tab: flyer editor (saved on the server), WhatsApp message (server text from fresh facts) and
 * participation certificate (approved points only). Nothing here sends anything by itself: the organiser
 * downloads, copies or opens WhatsApp.
 */
import '@fontsource-variable/heebo/index.css'
import './studio.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LayoutTemplate, Pencil, RefreshCw, RotateCcw, Share2, WifiOff } from 'lucide-react'
import { factsFor, makeDocument } from 'gm/studio/editor-model.mjs'
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { textColor } from 'gm/studio/brand-model.mjs'
import { api } from '../../../api'
import type { FlyerDoc, FlyerDraft, FlyerType, ProDoc, StudioDoc, StudioDocMeta, StudioFont, StudioOptions, StudioTheme } from '../../../domain/studio'
import { TYPE_HINT, TYPE_LABEL } from '../../../domain/studio'
import { Badge, Banner, Btn, DemoBadge, Empty, Skel, SubTabs, useToast } from '../../../components/ui/kit'
import { isExample, useDash } from '../ctx'
import { FlyerEditor, type BrandState } from './FlyerEditor'
import { MessageStudio } from './MessageStudio'
import { CertStudio } from './CertStudio'
import { ExportSheet } from './ExportSheet'
import { ProThumb } from './Thumb'
import { DocCard } from './DocCard'
import { compose } from './compose'
import { dressed } from './dress'
import { loadFlyerFace } from './fonts'
import type { ProResources } from './proRender'
import { LOOKS, TEMPLATE_LOOK } from './render'
import { LAYOUT_LABEL, readLayout, templateDoc } from './layouts'
import { FLYER_FONT, dateHe, loadFlyerFont, studioError, timeHe } from './util'
import { clearAutosave, readAutosave, type Autosave } from './autosave'
import { HistorySheet } from './HistorySheet'
import { historyFor } from './history'

type Mode = 'flyer' | 'message' | 'cert'
const MODE_KEY = 'givemitz:studio-mode'
/** Which flyer the studio prepares by itself, first match among the types the server allows now. */
const AUTO_ORDER: FlyerType[] = ['daily-summary', 'goal', 'achievement', 'encourage', 'launch', 'countdown', 'thanks', 'teaser']

export function StudioTab() {
  const { c } = useDash()
  const [mode, setModeRaw] = useState<Mode>(() => { try { const m = localStorage.getItem(MODE_KEY); return m === 'message' || m === 'cert' ? m : 'flyer' } catch { return 'flyer' } })
  const setMode = (m: Mode) => { setModeRaw(m); try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ } }
  return (
    <div className="sd">
      <p className="ft__lead">פלייר, הודעה ותעודה מהמספרים האמיתיים של הקמפיין. שום דבר לא נשלח לבד: אתם מורידים, מעתיקים או פותחים את WhatsApp. {isExample(c) && <DemoBadge>נתוני דוגמה</DemoBadge>}</p>
      <SubTabs label="מה מכינים" value={mode} onChange={setMode} items={[{ id: 'flyer', label: 'פלייר' }, { id: 'message', label: 'הודעת WhatsApp' }, { id: 'cert', label: 'תעודה' }]} />
      {/* Stays mounted while switching to the message or certificate, so an open flyer keeps its unsaved edits. */}
      <div hidden={mode !== 'flyer'}><FlyerHome /></div>
      {mode === 'message' && <MessageStudio />}
      {mode === 'cert' && <CertStudio />}
    </div>
  )
}

/* ---------- flyers: a ready flyer, the campaign template, saved designs, editor ---------- */
type Editing = { meta: { id: string; version: number; name: string }; doc: StudioDoc }

/** A new flyer document for a type, in the campaign's template (look from the brand kit or the campaign page, layout last chosen). */
function campaignDoc(draft: FlyerDraft, look: StudioTheme, brand: BrandState['brand'], cid: string): FlyerDoc {
  let doc = templateDoc(makeDocument({ type: draft.type, title: draft.title, headline: draft.headline, metrics: draft.metrics }, { theme: look, format: 'square' }), { look, layout: readLayout(cid) }, draft.metrics.length > 0)
  if (brand) {
    // A brand kit may hold its own colours; text follows its background and the number its accent.
    const fg = textColor(brand.palette.bg)
    doc = { ...doc, palette: { ...brand.palette }, layers: doc.layers.map((l) => ({ ...l, color: l.id === 'value' || l.id === 'badge' ? brand.palette.accent : fg })) }
    doc.fontId = brand.fontId; doc.numberFontId = brand.numberFontId
    if (brand.logo) { doc.logo = brand.logo; doc.layers = doc.layers.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l)) }
    if (brand.background) doc.background = brand.background
  }
  return doc
}
const NONE: StudioFont[] = []
const newMeta = (type: FlyerType) => ({ id: crypto.randomUUID(), version: 0, name: `${TYPE_LABEL[type]} · ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}` })

function FlyerHome() {
  const { c } = useDash()
  const toast = useToast()
  const [opts, setOpts] = useState<StudioOptions | null>(null)
  const [list, setList] = useState<StudioDocMeta[] | null>(null)
  const [brand, setBrand] = useState<BrandState | null>(null)
  const [brandRead, setBrandRead] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [autoType, setAutoType] = useState<FlyerType | null>(null)
  const [auto, setAuto] = useState<{ draft: FlyerDraft; doc: ProDoc; /** the finished design it came in */ label: string | null } | null>(null)
  const [autoErr, setAutoErr] = useState<string | null>(null)
  const [share, setShare] = useState(false)
  const [fontTick, setFontTick] = useState(0)
  const [recover, setRecover] = useState<Autosave | null>(() => readAutosave(c.id))
  // Version history: only where the server reports it (or the marked demo); hidden for good once the server says no.
  const [histOff, setHistOff] = useState(false)
  const histApi = historyFor(c)
  const hist = histOff ? null : histApi
  const [histOf, setHistOf] = useState<StudioDocMeta | null>(null)
  useEffect(() => { loadFlyerFont().then(() => setFontTick((t) => t + 1)) }, [])

  useEffect(() => {
    let on = true
    setErr(null)
    Promise.all([api.studio.options(c.id), api.studio.list(c.id)]).then(([o, l]) => { if (on) { setOpts(o); setList(l) } }, (e) => on && setErr(studioError(e)))
    // Without the brand kit the flyer still works, in the campaign page's colours.
    api.studio.brand(c.id).then((b) => { if (on) { setBrand(b); setBrandRead(true) } }, () => on && setBrandRead(true))
    return () => { on = false }
  }, [c.id, tick])

  const allowed = useMemo(() => opts?.flyer ?? [], [opts])
  const type = autoType && allowed.includes(autoType) ? autoType : AUTO_ORDER.find((t) => allowed.includes(t)) ?? null
  const [fonts, setFonts] = useState<StudioFont[] | null>(null)
  useEffect(() => { let on = true; api.studio.fonts(c.id).then((f) => on && setFonts(f), () => on && setFonts([])); return () => { on = false } }, [c.id])
  const look: StudioTheme = brand?.brand?.theme ?? TEMPLATE_LOOK[c.template] ?? 'youth'

  useEffect(() => {
    if (!type || !brandRead || !fonts || editing) return
    let on = true
    setAutoErr(null)
    api.studio.draft(c.id, type).then(async (d) => {
      const f = factsFor({ metrics: d.metrics, group_scoped: d.groupScoped }), has = { value: !!f.value, unit: !!f.unit, second: !!f.second, third: !!f.third }
      const plain = compose(campaignDoc(d, look, brand?.brand ?? null, c.id), has)
      // A look the campaign pinned for itself stays; otherwise the flyer arrives already designed.
      const r = brand?.brand ? { doc: plain, label: null } : await dressed(plain, has, fonts)
      if (on) setAuto({ draft: d, ...r })
    }).catch((e) => { if (on) setAutoErr(studioError(e)) })
    return () => { on = false }
  }, [c.id, type, brandRead, look, brand, editing, tick, fonts])
  const [res, setRes] = useState<ProResources>({ font: FLYER_FONT, numberFont: FLYER_FONT, imgs: {} })
  useEffect(() => {
    let on = true
    const b = auto?.doc.base
    const byId = (id: string | null | undefined) => fonts?.find((f) => f.id === id) ?? null
    const assets = auto?.doc.assets ?? []
    Promise.all([decodeImage(b?.background ?? null).catch(() => null), decodeImage(b?.logo ?? null).catch(() => null), loadFlyerFace(byId(b?.fontId)), loadFlyerFace(byId(b?.numberFontId)), Promise.all(assets.map(async (a) => [a.id, await decodeImage(a.data).catch(() => null)] as const))])
      .then(([background, logo, font, numberFont, own]) => on && setRes({ font, numberFont, imgs: { ...Object.fromEntries(own), background, logo } }))
    return () => { on = false }
  }, [auto?.doc, fonts, fontTick])
  const autoFacts = useMemo(() => (auto ? factsFor({ metrics: auto.draft.metrics, group_scoped: auto.draft.groupScoped }) : {}), [auto])

  const open = async (m: StudioDocMeta) => {
    setOpening(m.id)
    try { const r = await api.studio.get(c.id, m.id); setEditing({ meta: { id: r.id, version: r.version, name: r.name }, doc: r.document }) } catch (e) { toast(studioError(e), 'err') } finally { setOpening(null) }
  }
  const copyDoc = async (m: StudioDocMeta) => {
    if ((list?.length ?? 0) >= 20) { toast('אפשר לשמור עד 20 עיצובים. אפשר למחוק עיצוב ישן ואז ליצור עותק.', 'info'); return }
    setOpening(m.id)
    try { const r = await api.studio.get(c.id, m.id); setEditing({ meta: { id: crypto.randomUUID(), version: 0, name: `עותק של ${r.name}`.slice(0, 100) }, doc: r.document }) } catch (e) { toast(studioError(e), 'err') } finally { setOpening(null) }
  }
  const onSaved = useCallback((m: StudioDocMeta) => setList((l) => [m, ...(l ?? []).filter((x) => x.id !== m.id)]), [])

  if (editing) return <FlyerEditor key={editing.meta.id} initial={editing} brand={brand} onBrand={setBrand} onClose={() => { setEditing(null); setRecover(readAutosave(c.id)); setTick((t) => t + 1) }} onSaved={onSaved} />
  if (err && !list) return <Empty alert icon={<WifiOff />} title="לא הצלחנו לטעון את הסטודיו" action={<Btn variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Empty>

  return (
    <div className="ui-stack">
      {recover && (
        <div className="ui-card sd-recover" role="status">
          <RotateCcw aria-hidden="true" />
          <div><b>יש עיצוב שלא נשמר: {recover.meta.name}</b><small>נשמר במכשיר הזה {dateHe(recover.at)} בשעה {timeHe(recover.at)}. אפשר להמשיך מאיפה שעצרתם.</small></div>
          <span className="sd-row">
            <Btn size="sm" variant="dark" onClick={() => { setEditing({ meta: recover.meta, doc: recover.doc }); setRecover(null) }}><Pencil /> להמשיך לערוך</Btn>
            <Btn size="sm" variant="ghost" onClick={() => { clearAutosave(c.id); setRecover(null) }}>לוותר עליו</Btn>
          </span>
        </div>
      )}
      {opts && allowed.length === 0 && <Banner tone="info">בשלב הזה של הקמפיין אין סוג פלייר זמין. אחרי שהקמפיין מתחיל יופיעו כאן אפשרויות.</Banner>}
      {(!opts || type) && (
        <section className="ui-card sd-auto" aria-labelledby="sd-auto-h">
          <div className="sd-auto__pic">
            {auto ? <ProThumb doc={auto.doc} facts={autoFacts} res={res} width={520} label={`הפלייר המוכן: ${auto.doc.base.content.headline}`} /> : autoErr ? <div className="sd-auto__err"><Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{autoErr}</Banner></div> : <Skel h={320} r={14} />}
          </div>
          <div className="sd-auto__side">
            <div>
              <h2 id="sd-auto-h" className="sd-auto__h">הפלייר שלכם מוכן</h2>
              <p className="sd-auto__sub">{auto ? `מעוצב, עם המספרים של עכשיו (נכון לשעה ${timeHe(auto.draft.asOf)}). אפשר לשתף כמו שהוא, או להיכנס ולשנות הכל.` : 'מכינים פלייר מעוצב, עם המספרים העדכניים…'}</p>
            </div>
            {allowed.length > 1 && (
              <div className="ui-seg sd-auto__types" role="radiogroup" aria-label="על מה הפלייר">
                {allowed.map((t) => <button key={t} type="button" role="radio" aria-checked={t === type} title={TYPE_HINT[t]} onClick={() => { if (t === type) return; setAuto(null); setAutoType(t) }}>{TYPE_LABEL[t]}</button>)}
              </div>
            )}
            {auto?.draft.provisional && <p className="sd-note">התוצאות עוד לא סופיות, ועל הפלייר כתוב "עד כה".</p>}
            <div className="sd-auto__acts">
              <Btn variant="wa" disabled={!auto} onClick={() => setShare(true)}><Share2 /> שיתוף ל-WhatsApp</Btn>
              <Btn variant="dark" disabled={!auto} onClick={() => auto && setEditing({ meta: newMeta(auto.draft.type), doc: auto.doc })}><Pencil /> עריכה</Btn>
            </div>
            <button type="button" className="ui-opt sd-auto__tpl" disabled={!auto} onClick={() => auto && setEditing({ meta: newMeta(auto.draft.type), doc: auto.doc })}>
              <LayoutTemplate aria-hidden="true" />
              <span><b>{auto?.label ? 'עיצוב אחר?' : 'תבנית הקמפיין'}</b><small>{auto?.label ? `עכשיו: ${auto.label}. יש עוד עשרות.` : <>{LOOKS[look].label} · {LAYOUT_LABEL[readLayout(c.id)].t}{brand?.brand ? '' : ', לפי דף הקמפיין'}</>}</small></span>
              <em>לבחור תבנית</em>
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="sd-mine" className="ui-card sd-mine">
        <div className="ui-card__head"><div><h2 id="sd-mine" className="ui-card__title">העיצובים שלי</h2><p className="ui-card__sub">פרטיים לכם. המספרים לא נשמרים בעיצוב, הם נקראים מחדש בכל פתיחה ובכל שיתוף.</p></div>{list && <Badge>{list.length}/20</Badge>}</div>
        {!list && <div className="ui-stack"><Skel h={48} /><Skel h={48} /></div>}
        {list && list.length === 0 && <p className="ui-muted">עוד לא שמרתם עיצוב. פלייר שתשמרו בעורך יחכה כאן, ואפשר לחזור אליו ולשתף אותו שוב עם מספרים מעודכנים.</p>}
        {list && list.length > 0 && (
          <ul className="sd-cards">
            {list.map((m) => <DocCard key={m.id} cid={c.id} m={m} fonts={fonts ?? NONE} busy={opening === m.id} onOpen={() => open(m)} onCopy={() => copyDoc(m)} onHistory={hist ? () => setHistOf(m) : undefined} />)}
          </ul>
        )}
      </section>

      {histApi && histOf && (
        <HistorySheet cid={c.id} h={histApi} target={histOf} fonts={fonts ?? NONE} demo={c.demo === true}
          onRestored={(m) => { onSaved(m); setHistOf(m) }}
          onConflict={() => { setHistOf(null); setTick((t) => t + 1) }}
          onUnavailable={() => setHistOff(true)}
          onClose={() => setHistOf(null)} />
      )}
      {share && auto && <ExportSheet doc={auto.doc} name={newMeta(auto.draft.type).name} fonts={fonts ?? NONE} onClose={() => setShare(false)} />}
    </div>
  )
}
