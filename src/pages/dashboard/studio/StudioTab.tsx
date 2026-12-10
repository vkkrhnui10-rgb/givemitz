/**
 * Studio tab: flyer editor (saved on the server), WhatsApp message (server text from fresh facts) and
 * participation certificate (approved points only). Nothing here sends anything by itself: the organiser
 * downloads, copies or opens WhatsApp.
 */
import '@fontsource-variable/heebo/index.css'
import './studio.css'
import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, ChevronLeft, FilePlus2, Heart, Image as ImageIcon, Megaphone, RefreshCw, Rocket, Sparkles, Target, Timer, Trophy, WifiOff } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { api } from '../../../api'
import type { FlyerDoc, FlyerType, StudioBrand, StudioDocMeta, StudioFormat, StudioOptions, StudioTheme } from '../../../domain/studio'
import { FLYER_TYPES, FORMATS, FORMAT_LABEL, TYPE_HINT, TYPE_LABEL } from '../../../domain/studio'
import { TEMPLATES, TEMPLATE_LABEL } from '../../../domain/app'
import { tplClass } from '../../../components/app/common'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Skel, SubTabs, cx, useToast } from '../../../components/ui/kit'
import { isExample, useDash } from '../ctx'
import { FlyerEditor } from './FlyerEditor'
import { MessageStudio } from './MessageStudio'
import { CertStudio } from './CertStudio'
import { TEMPLATE_LOOK, applyLook } from './render'
import { dateHe, studioError } from './util'

type Mode = 'flyer' | 'message' | 'cert'
const MODE_KEY = 'givemitz:studio-mode'
const TYPE_ICON: Record<FlyerType, { i: LucideIcon; c: string }> = { teaser: { i: Megaphone, c: 'sky' }, launch: { i: Rocket, c: 'spark' }, encourage: { i: Sparkles, c: 'sun' }, 'daily-summary': { i: CalendarDays, c: 'sky' }, achievement: { i: Trophy, c: 'sun' }, countdown: { i: Timer, c: 'coral' }, goal: { i: Target, c: 'spark' }, thanks: { i: Heart, c: 'coral' } }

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

/* ---------- flyers: saved list, new flyer, editor ---------- */
function FlyerHome() {
  const { c } = useDash()
  const toast = useToast()
  const [opts, setOpts] = useState<StudioOptions | null>(null)
  const [list, setList] = useState<StudioDocMeta[] | null>(null)
  const [brand, setBrand] = useState<StudioBrand['brand']>(null)
  const [err, setErr] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [editing, setEditing] = useState<{ meta: { id: string; version: number; name: string }; doc: FlyerDoc } | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)

  useEffect(() => {
    let on = true
    setErr(null)
    Promise.all([api.studio.options(c.id), api.studio.list(c.id)]).then(([o, l]) => { if (on) { setOpts(o); setList(l) } }, (e) => on && setErr(studioError(e)))
    // The brand kit only sets starting colours; a failure to read it changes nothing else.
    api.studio.brand(c.id).then((b) => on && setBrand(b.brand), () => {})
    return () => { on = false }
  }, [c.id, tick])

  const open = async (m: StudioDocMeta) => {
    setOpening(m.id)
    try { const r = await api.studio.get(c.id, m.id); setEditing({ meta: { id: r.id, version: r.version, name: r.name }, doc: r.document }) } catch (e) { toast(studioError(e), 'err') } finally { setOpening(null) }
  }
  const create = async (type: FlyerType, format: StudioFormat, theme: StudioTheme) => {
    const d = await api.studio.draft(c.id, type)
    // Colours follow the campaign's own page; a saved brand kit contributes only its logo and background picture.
    const doc = applyLook(makeDocument({ type, title: d.title, headline: d.headline, metrics: d.metrics }, { theme, format }), theme)
    if (brand?.logo) { doc.logo = brand.logo; doc.layers = doc.layers.map((l) => (l.id === 'logo' ? { ...l, visible: true } : l)) }
    if (brand?.background) doc.background = brand.background
    setEditing({ meta: { id: crypto.randomUUID(), version: 0, name: `${TYPE_LABEL[type]} · ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}` }, doc })
    setNewOpen(false)
  }
  const onSaved = useCallback((m: StudioDocMeta) => setList((l) => [m, ...(l ?? []).filter((x) => x.id !== m.id)]), [])

  if (editing) return <FlyerEditor key={editing.meta.id} initial={editing} onClose={() => { setEditing(null); setTick((t) => t + 1) }} onSaved={onSaved} />
  if (err && !list) return <Empty icon={<WifiOff />} title="לא הצלחנו לטעון את הסטודיו" action={<Btn variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Empty>

  const allowed = opts?.flyer ?? []
  const defaultTheme: StudioTheme = TEMPLATE_LOOK[c.template] ?? 'youth'
  return (
    <div className="ui-stack">
      {opts && allowed.length === 0 && <Banner tone="info">בשלב הזה של הקמפיין אין סוג פלייר זמין. אחרי שהקמפיין מתחיל יופיעו כאן אפשרויות.</Banner>}
      {opts && allowed.length > 0 && (
        <section aria-labelledby="sd-quick" className="ui-card">
          <div className="ui-card__head"><div><h3 id="sd-quick" className="ui-card__title">פלייר חדש</h3><p className="ui-card__sub">בצבעים של דף הקמפיין, עם המספרים העדכניים.</p></div><Btn size="sm" variant="ghost" onClick={() => setNewOpen(true)}><FilePlus2 /> בחירה מלאה</Btn></div>
          <div className="sd-quick__row">
            {allowed.map((t) => (
              <QuickCard key={t} type={t} onPick={async () => { try { await create(t, 'square', defaultTheme) } catch (e) { toast(studioError(e), 'err') } }} />
            ))}
          </div>
        </section>
      )}
      {!opts && <div className="ui-card ui-stack"><Skel w={160} h={22} /><div className="sd-quick__row">{[0, 1, 2].map((i) => <Skel key={i} h={78} r={16} />)}</div></div>}

      <section aria-labelledby="sd-mine" className="ui-card sd-mine">
        <div className="ui-card__head"><div><h3 id="sd-mine" className="ui-card__title">העיצובים שלי</h3><p className="ui-card__sub">פרטיים לכם. המספרים לא נשמרים בעיצוב, הם נקראים מחדש בכל פתיחה ובכל הורדה.</p></div>{list && <Badge>{list.length}/20</Badge>}</div>
        {!list && <div className="ui-stack"><Skel h={48} /><Skel h={48} /></div>}
        {list && list.length === 0 && <p className="ui-muted">עוד לא שמרתם עיצוב. פלייר שתשמרו יחכה כאן, ואפשר לחזור אליו ולהוריד אותו שוב עם מספרים מעודכנים.</p>}
        {list && list.length > 0 && (
          <ul className="sd-docs">
            {list.map((m) => (
              <li key={m.id}>
                <button onClick={() => open(m)} disabled={opening === m.id} aria-busy={opening === m.id}>
                  <ImageIcon className="sd-docs__ico" aria-hidden="true" />
                  <span className="sd-docs__t"><b>{m.name}</b>{m.updatedAt && <small>עודכן {dateHe(m.updatedAt)}</small>}</span>
                  <ChevronLeft className="sd-docs__go" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {newOpen && opts && <NewFlyer allowed={allowed} theme={defaultTheme} onClose={() => setNewOpen(false)} onCreate={create} />}
    </div>
  )
}

function QuickCard({ type, onPick }: { type: FlyerType; onPick: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const { i: I, c } = TYPE_ICON[type]
  return (
    <button className="ui-opt" style={{ ['--c' as string]: `var(--${c})` }} disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); await onPick(); setBusy(false) }}>
      <span className="ui-opt__tile" aria-hidden="true"><I /></span>
      <span className="ui-opt__text"><b>{TYPE_LABEL[type]}</b><small>{busy ? 'מכינים…' : TYPE_HINT[type]}</small></span>
    </button>
  )
}

function NewFlyer({ allowed, theme: theme0, onClose, onCreate }: { allowed: FlyerType[]; theme: StudioTheme; onClose: () => void; onCreate: (t: FlyerType, f: StudioFormat, th: StudioTheme) => Promise<void> }) {
  const toast = useToast()
  const [type, setType] = useState<FlyerType>(allowed[0])
  const [format, setFormat] = useState<StudioFormat>('square')
  const [theme, setTheme] = useState<StudioTheme>(theme0)
  const [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { await onCreate(type, format, theme) } catch (e) { toast(studioError(e), 'err') } finally { setBusy(false) } }
  return (
    <Modal open onClose={onClose} title="פלייר חדש" width={620} foot={<><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" busy={busy} onClick={go}>יצירה</Btn></>}>
      <div className="ui-stack">
        <fieldset className="sd-fs"><legend className="ui-field__label">על מה הפלייר</legend>
          <div className="sd-types">
            {FLYER_TYPES.map((t) => {
              const ok = allowed.includes(t), { i: I, c } = TYPE_ICON[t]
              return (
                <button key={t} type="button" className="ui-opt" style={{ ['--c' as string]: `var(--${c})` }} aria-pressed={type === t} disabled={!ok} onClick={() => setType(t)}>
                  <span className="ui-opt__tile" aria-hidden="true"><I /></span>
                  <span className="ui-opt__text"><b>{TYPE_LABEL[t]}</b><small>{ok ? TYPE_HINT[t] : 'לא בשלב הזה של הקמפיין'}</small></span>
                </button>
              )
            })}
          </div>
        </fieldset>
        <fieldset className="sd-fs"><legend className="ui-field__label">גודל</legend>
          <div className="sd-formats">
            {FORMATS.map((f) => (
              <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)}>
                <span className={cx('sd-formats__box', `is-${f}`)} aria-hidden="true" /><b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="sd-fs"><legend className="ui-field__label">תבנית עיצוב</legend>
          <div className="st2__tpls" role="radiogroup" aria-label="תבנית עיצוב">
            {TEMPLATES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={theme === TEMPLATE_LOOK[t]} onClick={() => setTheme(TEMPLATE_LOOK[t])}>
                <span className={`st2__sw ${tplClass(t)}`}><i /><i /></span>{TEMPLATE_LABEL[t]}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  )
}
