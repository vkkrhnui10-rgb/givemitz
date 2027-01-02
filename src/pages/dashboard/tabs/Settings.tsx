import { RejectedError } from '../../../api/contracts'
import { CampaignPreview } from '../parts/Preview'
import { useSubTab } from '../useSubTab'
import { Scene } from '../../campaign/Scene'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cutLogoBackground } from '../../../lib/logoCutout'
import { AlertTriangle, Check, ImagePlus, Rocket, Trash2, X } from 'lucide-react'
import { api, capsFor } from '../../../api'
import { errorText } from '../../../lib/errors'
import type { Campaign, Competition, Level, TemplateId } from '../../../domain/app'
import { DEFAULT_LEVELS, LEVELS_MAX, STATE_LABEL, TEMPLATES, TEMPLATE_LABEL } from '../../../domain/app'
import { hoursLabel, planById } from '../../../config/plans'
import { tplClass } from '../../../components/app/common'
import { PlanCards } from '../../../components/app/Billing'
import { Badge, Btn, Field, Modal, Seg, SubTabs, Toggle, num, useToast } from '../../../components/ui/kit'
import { link } from '../../../lib/router'
import { buildSeo, googlePreview, TITLE_MAX, DESC_MAX, SUFFIX } from '../../../lib/seo'
import { slugify } from '../../../lib/slug'
import { canBuy, canExtend, fmtDate, useDash } from '../ctx'
import { fromInputTime, inputTime } from '../../../lib/localDay'
import { TeamPanel } from '../parts/TeamPanel'
import { LevelBoxes } from '../../../features/boxes' // ws-boxes

type Draft = Pick<Campaign, 'name' | 'description' | 'template' | 'goal' | 'competition' | 'startsAt' | 'durationHours' | 'rules' | 'coverUrl' | 'logoUrl' | 'slug' | 'searchable' | 'seoTitle' | 'seoDescription' | 'levels' | 'personalGoal'>
const pick = (c: Campaign): Draft => ({ name: c.name, description: c.description, template: c.template, goal: c.goal, competition: c.competition, startsAt: c.startsAt, durationHours: c.durationHours, rules: c.rules, coverUrl: c.coverUrl, logoUrl: c.logoUrl, slug: c.slug, searchable: c.searchable ?? false, seoTitle: c.seoTitle ?? '', seoDescription: c.seoDescription ?? '', levels: c.levels, personalGoal: c.personalGoal })
const TPL: TemplateId[] = TEMPLATES

export function SettingsTab({ onActivate }: { onActivate: () => void }) {
  const { c, save } = useDash()
  const [sub, setSub] = useSubTab('settings', ['design', 'rules', 'publish', 'team'] as const)
  const [d, setD] = useState<Draft>(() => pick(c))
  // the campaign can be read again while the manager is in the middle of typing: what was not edited follows it, what was edited stays
  const base = useRef({ id: c.id, v: pick(c) })
  useEffect(() => {
    const next = pick(c), was = base.current
    base.current = { id: c.id, v: next }
    setD((x) => {
      if (was.id !== c.id) return next
      const out: Record<string, unknown> = { ...next }
      for (const key of Object.keys(next) as (keyof Draft)[]) {
        const mine = JSON.stringify(x[key]), old = JSON.stringify(was.v[key])
        const saved = typeof x[key] === 'string' && (x[key] as string).trim() === next[key]
        if (mine !== old && !saved) out[key] = x[key]
      }
      return out as Draft
    })
  }, [c])
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(c))
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const [slugOk, setSlugOk] = useState<boolean | null | 'error'>(true) // ws-infra: 'error' = the check itself failed
  useEffect(() => {
    if (d.slug === c.slug) { setSlugOk(true); return }
    if (d.slug.length < 3) { setSlugOk(false); return }
    setSlugOk(null)
    const t = setTimeout(() => api.campaigns.slugAvailable(d.slug, c.id).then(setSlugOk, () => setSlugOk('error')), 350)
    return () => clearTimeout(t)
  }, [d.slug, c.slug, c.id])
  const liveKey = JSON.stringify(pick(c))
  const frame = useRef<HTMLIFrameElement>(null)
  // keyboard focus inside the preview: the frame's own document has it, so :focus never matches the iframe. Mark it here.
  const [pvFocus, setPvFocus] = useState(false)
  useEffect(() => {
    // the iframe gets no focus event of its own here: the page window loses focus to the frame instead
    const check = () => setTimeout(() => setPvFocus(!!frame.current && document.activeElement === frame.current), 0)
    window.addEventListener('blur', check); window.addEventListener('focus', check); document.addEventListener('focusin', check)
    // Firefox (at least under test) moves the focus into the frame without any of these events reaching the page (task 5 part 2): look a few times a second
    const look = setInterval(check, 250)
    return () => { clearInterval(look); window.removeEventListener('blur', check); window.removeEventListener('focus', check); document.removeEventListener('focusin', check) }
  }, [])
  // the design preview follows what is being typed or picked, before saving
  useEffect(() => {
    const id = setTimeout(() => frame.current?.contentWindow?.postMessage({ t: 'gm-draft', draft: { name: d.name, description: d.description, template: d.template, coverUrl: d.coverUrl, logoUrl: d.logoUrl, rules: d.rules } }, window.location.origin), 150)
    return () => clearTimeout(id)
  }, [d])
  // said here, before the save: the server refuses a link without saying why, and two levels at one number would silently become one
  const linked = /(https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[a-z]{2,})/i.test(d.rules ?? '') && d.rules !== c.rules
  const twin = !!d.levels?.some((l, i) => d.levels!.some((x, k) => k < i && x.at === l.at))
  const why = linked ? errorText(new RejectedError('LINK_NOT_ALLOWED')) : twin ? errorText(new RejectedError('LEVELS_SAME')) : null
  const valid = !why && d.name.trim().length > 1 && slugOk === true && (!d.goal || d.goal.target > 0)

  return (
    <div className="st2">
      <div className="st2__main ui-stack">
        <SubTabs label="הגדרות" value={sub} onChange={setSub} items={[{ id: 'design', label: 'עיצוב' }, { id: 'rules', label: 'כללים ותאריכים' }, { id: 'publish', label: 'פרסום וחבילה' }, { id: 'team', label: 'צוות' }]} />
        {sub === 'design' && <Design d={d} set={set} />}
        {sub === 'rules' && <Rules d={d} set={set} />}
        {sub === 'publish' && <Publish d={d} set={set} slugOk={slugOk} onActivate={onActivate} />}
        {sub === 'team' && <TeamPanel />}
      </div>
      <aside className="st2__side" aria-label="תצוגה מקדימה חיה">
        <div className="st2__pv">
          <p className="st2__pvh">{c.state === 'active' || c.state === 'results' ? <>הדף האמיתי <a href={link.campaign(c.slug)}>לדף המלא</a></> : 'תצוגה מקדימה'}</p>
          {c.state === 'active' || c.state === 'results' ? (
            <>
              <div className="st2__phone"><iframe ref={frame} className={pvFocus ? 'is-focus' : undefined} onLoad={() => frame.current?.contentWindow?.postMessage({ t: 'gm-draft', draft: { name: d.name, description: d.description, template: d.template, coverUrl: d.coverUrl, logoUrl: d.logoUrl, rules: d.rules } }, window.location.origin)} key={liveKey} title="הדף האמיתי של הקמפיין" src={link.shareUrl(c.slug)} loading="lazy" /></div>
              <small className="st2__pvn">זה הדף כפי שהמשתתפים רואים אותו. מתעדכן תוך כדי העריכה.</small>
            </>
          ) : (
            <><div className="st2__phone"><CampaignPreview c={{ ...c, ...d, coverUrl: d.coverUrl, logoUrl: d.logoUrl }} /></div><small className="st2__pvn">כך ייראה הדף. הקמפיין עוד לא הופעל, והשמות והמספרים כאן לדוגמה.</small></>
          )}
        </div>
      </aside>
      {dirty && (
        <div className="st2__save" role="region" aria-label="שינויים שלא נשמרו">
          <span role={why ? 'alert' : undefined}><AlertTriangle size={17} /> {why ?? 'יש שינויים שלא נשמרו'}</span>
          <Btn variant="ghost" size="sm" onClick={() => setD(pick(c))}>ביטול</Btn>
          <Btn variant="primary" size="sm" disabled={!valid} onClick={() => save({ ...d, name: d.name.trim() }, c.state === 'active' ? 'נשמר. אצלכם הדף כבר התעדכן, ולכל השאר תוך כ־3 דקות' : 'ההגדרות נשמרו')}><Check /> שמירה</Btn>
        </div>
      )}
    </div>
  )
}

type P = { d: Draft; set: (p: Partial<Draft>) => void }

function ImagePick({ label, value, onChange, wide, campaignId, kind }: { label: string; value?: string; onChange: (v?: string) => void; wide?: boolean; campaignId: string; kind: 'cover' | 'logo' }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const can = capsFor(campaignId).media
  const read = async (f?: File) => {
    if (!f) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return toast('צריך לבחור תמונה מסוג JPG, PNG או WebP', 'err')
    if (f.size > 12 * 1024 * 1024) return toast('התמונה גדולה מדי. עד 12MB, בבקשה.', 'err')
    setBusy(true)
    // The image is resized and re-encoded before upload (no location or camera data leaves the device).
    try { onChange(await api.media.upload(campaignId, kind, kind === 'logo' ? await cutLogoBackground(f) : f)) } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="ui-field">
      <span className="ui-field__label">{label}</span>
      <div className={`img ${wide ? 'img--wide' : ''}`} aria-busy={busy}>
        {value ? <img src={value} alt="" /> : <ImagePlus aria-hidden="true" />}
        {can
          ? <label className="img__btn">{busy ? 'מעלה…' : value ? 'החלפה' : 'העלאה'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} /></label>
          : <span className="img__soon">העלאת תמונות תיפתח בקרוב</span>}
        {value && <button type="button" className="img__rm" aria-label={`הסרת ${label}`} onClick={() => onChange(undefined)}><X /></button>}
      </div>
    </div>
  )
}

function Design({ d, set }: P) {
  const cid = useDash().c.id
  return (
    <section className="ui-card ui-stack">
      <Field label="שם הקמפיין">{(id) => <input id={id} className="ui-input" value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />}</Field>
      <Field label="תיאור קצר" hint="מופיע מתחת לכותרת בדף הקמפיין">{(id, h) => <textarea id={id} aria-describedby={h} className="ui-textarea" rows={2} maxLength={160} value={d.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
      <div className="ui-field">
        <span className="ui-field__label">תבנית עיצוב</span>
        <div className="st2__tpls" role="radiogroup" aria-label="תבנית עיצוב">
          {TPL.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={d.template === t} onClick={() => set({ template: t })}>
              <span className={`st2__sw ${tplClass(t)}`} aria-hidden="true"><span className="cp__hero"><Scene template={t} /><b>{d.name || 'הקמפיין שלנו'}</b><i /></span></span>{TEMPLATE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="st2__imgs">
        <ImagePick wide label="תמונת שער" kind="cover" campaignId={cid} value={d.coverUrl} onChange={(v) => set({ coverUrl: v })} />
        <ImagePick label="לוגו" kind="logo" campaignId={cid} value={d.logoUrl} onChange={(v) => set({ logoUrl: v })} />
      </div>
    </section>
  )
}

function Rules({ d, set }: P) {
  const { c, extend } = useDash()
  const max = c.entitlement.hours, live = !!c.entitlement.activatedAt
  const fixed = live && !c.demo && api.mode === 'live' // the goal and the competition are what people joined for: the server keeps them after the launch
  // once it runs, the real length (it may have been chosen at the activation or moved since)
  const ran = live && c.entitlement.expiresAt ? Math.max(1, Math.round((Date.parse(c.entitlement.expiresAt) - Date.parse(c.entitlement.activatedAt!)) / 36e5)) : null
  // the current length always stays in the list, whatever the package
  const opts = useMemo(() => [...new Set([24, 48, 72, 7 * 24, 14 * 24, 21 * 24, 30 * 24].filter((h) => h <= max).concat(d.durationHours))].sort((a, b) => a - b), [max, d.durationHours])
  return (
    <section className="ui-card ui-stack">
      <div className="st2__row">
        <div><b>יעד משותף</b><small>{fixed ? 'היעד והתחרות נקבעו כשהקמפיין יצא לדרך, ולא משתנים באמצע' : 'כולם מתקדמים יחד למספר אחד'}</small></div>
        <Toggle checked={!!d.goal} disabled={fixed} label="יעד משותף" onChange={(v) => set({ goal: v ? { label: 'מעשים טובים', target: 1000 } : undefined })} />
      </div>
      {d.goal && (
        <div className="ui-grid-2">
          <Field label="מה סופרים">{(id) => <input id={id} className="ui-input" value={d.goal!.label} disabled={fixed} maxLength={24} onChange={(e) => set({ goal: { ...d.goal!, label: e.target.value } })} />}</Field>
          <Field label="כמה">{(id) => <input id={id} className="ui-input num" type="number" min={1} disabled={fixed} value={d.goal!.target} onChange={(e) => set({ goal: { ...d.goal!, target: Math.max(1, Number(e.target.value)) } })} />}</Field>
        </div>
      )}
      {d.goal && <PersonalGoalSwitch d={d} set={set} />}
      <div className="ui-field"><span className="ui-field__label">תחרות</span>
        <Seg<Competition> label="סוג תחרות" value={d.competition} disabled={fixed} onChange={(v) => set({ competition: v })} items={[{ id: 'none', label: 'בלי תחרות' }, { id: 'group', label: 'בין קבוצות' }, { id: 'personal', label: 'אישית' }, { id: 'both', label: 'שתיהן' }]} />
      </div>
      <div className="ui-grid-2">
        <Field label="מועד התחלה" hint={c.entitlement.activatedAt ? 'הקמפיין כבר הופעל' : 'התאריך שמופיע בדף. הקמפיין עצמו נפתח ברגע שמפעילים אותו, אז הפעילו ביום שבו רוצים להתחיל.'}>{(id, h) => <input id={id} aria-describedby={h} className="ui-input" type="datetime-local" disabled={!!c.entitlement.activatedAt} value={inputTime(d.startsAt)} onChange={(e) => { const v = fromInputTime(e.target.value); if (v) set({ startsAt: v }) }} />}</Field>
        <Field label="משך הפעילות" hint={live ? `הקמפיין כבר הופעל. סיום: ${fmtDate(c.entitlement.expiresAt)}` : `בחבילה: עד ${hoursLabel(max)}`}>{(id, h) => <select id={id} aria-describedby={h} className="ui-input ui-select" disabled={live} value={ran ?? d.durationHours} onChange={(e) => set({ durationHours: Number(e.target.value) })}>{(ran ? [ran] : opts).map((o) => <option key={o} value={o}>{hoursLabel(o)}</option>)}</select>}</Field>
      </div>
      {canExtend(c) && <div className="st2__row"><div><b>{c.state === 'results' ? 'להמשיך את הקמפיין' : 'הארכת הקמפיין'}</b><small>החבילה בתוקף עד {fmtDate(c.entitlement.deadlineAt)}. אין תשלום נוסף.</small></div><Btn variant="dark" onClick={extend}>{c.state === 'results' ? 'המשך' : 'הארכה'}</Btn></div>}
      <LevelsEditor d={d} set={set} />
      <Field label="כללי הקמפיין (לא חובה)" hint="מופיע בדף הקמפיין תחת 'איך זה עובד'">{(id, h) => <textarea id={id} aria-describedby={h} className="ui-textarea" rows={3} maxLength={400} value={d.rules ?? ''} onChange={(e) => set({ rules: e.target.value || undefined })} placeholder="למשל: מדווחים רק על מה שעשיתם היום. דיווח כפול יידחה." />}</Field>
    </section>
  )
}

function Publish({ d, set, slugOk, onActivate }: P & { slugOk: boolean | null | 'error'; onActivate: () => void }) {
  const { c, setC, upgrade, extend } = useDash()
  const toast = useToast()
  const [end, setEnd] = useState<'results' | 'cancelled' | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const p = planById(c.entitlement.plan)
  const doEnd = async () => {
    setBusy(true)
    try { setC(await api.campaigns.setState(c.id, end!)); toast(end === 'results' ? 'הקמפיין הסתיים' : 'הקמפיין בוטל', 'info'); setEnd(null); setTyped('') }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }

  return (
    <div className="ui-stack">
      <section className="ui-card ui-stack">
        <div className="st2__row"><div><b>מצב פרסום</b><small>{STATE_LABEL[c.state]}{c.entitlement.activatedAt ? ` · הופעל ${fmtDate(c.entitlement.activatedAt)}` : ''}</small></div>{(c.state === 'ready' || c.state === 'draft') && <Btn variant="primary" onClick={onActivate}><Rocket /> הפעלה</Btn>}</div>
        <Field label="כתובת הקמפיין" error={slugOk === false ? (d.slug.length < 3 ? 'לפחות 3 תווים' : 'הכתובת תפוסה') : slugOk === 'error' ? 'לא הצלחנו לבדוק אם הכתובת פנויה. בדקו את החיבור ושנו תו אחד כדי לבדוק שוב.' : undefined} hint={!c.demo && api.mode === 'live' && c.entitlement.activatedAt ? 'הקישור קבוע מרגע שהקמפיין יצא לדרך, כדי שמה שכבר שלחתם ימשיך לעבוד.' : slugOk === null ? 'בודקים…' : c.state === 'active' && d.slug !== c.slug ? 'שימו לב: הקישור הישן יפסיק לעבוד.' : 'אותיות באנגלית, ספרות ומקפים'}>
          {(id, h) => <div className="st2__slug" dir="ltr"><span>{link.sharePrefix()}</span><input id={id} aria-describedby={h} value={d.slug} disabled={!c.demo && api.mode === 'live' && !!c.entitlement.activatedAt} maxLength={30} spellCheck={false} onChange={(e) => set({ slug: slugify(e.target.value) })} /></div>}
        </Field>
      </section>

      <GoogleCard d={d} set={set} />

      <section className="ui-card ui-stack">
        <div className="st2__row">
          <div><b>חבילה: {p.name}</b><small>עד <span className="num">{num(c.entitlement.maxParticipants)}</span> משתתפים · {c.entitlement.expiresAt ? `בתוקף עד ${fmtDate(c.entitlement.deadlineAt ?? c.entitlement.expiresAt)}` : `${hoursLabel(c.entitlement.hours)} מרגע ההפעלה`}</small></div>
          {canExtend(c) && c.state === 'results' ? <Btn variant="dark" onClick={extend}>להמשיך את הקמפיין</Btn> : canBuy(c) && !(c.state === 'results' && c.entitlement.datesFixed) && <Btn variant="dark" onClick={() => upgrade(c.state === 'results' ? 'expired' : 'upgrade')}>{c.state === 'results' ? 'תקופה נוספת' : 'שדרוג'}</Btn>}
        </div>
        <PlanCards compact current={c.entitlement.plan} />
        <p className="ui-field__hint">כל רכישה היא לקמפיין הזה בלבד, בלי חידוש אוטומטי. שדרוג לא משנה את הקישור ולא מוחק נתונים.</p>
      </section>

      {c.state !== 'cancelled' && c.state !== 'results' && (
        <section className="ui-card ui-card--line st2__danger">
          <h2 className="ui-card__title">סיום או ביטול</h2>
          {c.state === 'active' && (c.entitlement.datesFixed
            ? <p className="ui-field__hint">יש בקמפיין הגרלה שאושרה, ולכן הוא מסתיים בתאריך שנקבע ואי אפשר לסיים אותו קודם.</p>
            : <div className="st2__row"><div><b>סיום הקמפיין עכשיו</b><small>הדף יעבור לתצוגת תוצאות והנתונים נשמרים. אפשר להמשיך אותו כל עוד החבילה בתוקף.</small></div><Btn variant="ghost" onClick={() => setEnd('results')}>סיום</Btn></div>)}
          <div className="st2__row"><div><b>ביטול הקמפיין</b><small>הקישור לקמפיין יפסיק לעבוד. אין החזר על זכאות שנוצלה.</small></div><Btn variant="danger" onClick={() => setEnd('cancelled')}><Trash2 /> ביטול</Btn></div>
        </section>
      )}

      <Modal open={!!end} onClose={() => setEnd(null)} title={end === 'cancelled' ? 'לבטל את הקמפיין?' : 'לסיים את הקמפיין?'} sub={<>כדי לאשר, הקלידו את שם הקמפיין: <b>{c.name}</b></>}
        foot={<><Btn variant="ghost" onClick={() => setEnd(null)}>חזרה</Btn><Btn variant={end === 'cancelled' ? 'danger' : 'dark'} busy={busy} disabled={typed.trim() !== c.name} onClick={doEnd}>{end === 'cancelled' ? 'כן, לבטל' : 'כן, לסיים'}</Btn></>}>
        <input className="ui-input" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="שם הקמפיין לאישור" />
        {end === 'cancelled' && <p style={{ marginTop: 10 }}><Badge tone="coral">פעולה שאי אפשר לבטל</Badge></p>}
      </Modal>
    </div>
  )
}

/** R48: participants may set a private personal goal (only they see it). Locked on live until the server reports the switch. */
function PersonalGoalSwitch({ d, set }: P) {
  const { c } = useDash()
  const locked = !c.demo && typeof c.personalGoal !== 'boolean'
  const on = d.personalGoal !== false
  return (
    <div className="st2__row">
      <div><b>יעד אישי למשתתפים</b><small>{locked ? 'בקרוב. בינתיים היעד נשמר רק במכשיר של המשתתף' : on ? 'כל משתתף יכול לקבוע לעצמו יעד. רק הוא רואה אותו' : 'כבוי: המשתתפים לא יראו את היעד האישי'}</small></div>
      <Toggle checked={on} disabled={locked} onChange={(v) => set({ personalGoal: v })} label="יעד אישי למשתתפים" />
    </div>
  )
}

function GoogleCard({ d, set }: P) {
  const { c } = useDash()
  const live = !c.demo && typeof c.searchable !== 'boolean'
  const pub = c.state === 'active' || c.state === 'results'
  const on = !!d.searchable
  const seo = buildSeo({ seoTitle: d.seoTitle, seoDescription: d.seoDescription, name: d.name, description: d.description, slug: d.slug, state: c.state, searchable: on })
  const g = googlePreview(seo)
  return (
    <section className="ui-card ui-stack gg">
      <div className="st2__row">
        <div><b>הופעה בגוגל</b><small>{live ? 'בקרוב' : !pub ? 'אפשר להפעיל אחרי שהקמפיין יוצא לדרך' : on ? 'הקמפיין יכול להופיע בחיפוש בגוגל' : 'כבוי: הקמפיין לא יופיע בחיפוש'}</small></div>
        <Toggle checked={on} disabled={live || !pub} onChange={(v) => set({ searchable: v })} label="הופעה בגוגל" />
      </div>
      <div className="gg__box" role="group" aria-label="כך זה עשוי להיראות בגוגל" dir="rtl">
        <span className="gg__crumb" dir="ltr">{g.crumb}</span>
        <span className="gg__title">{g.title}</span>
        <span className="gg__desc">{g.description}</span>
      </div>
      {!live && (c.demo || api.mode === 'demo') && <>
      <label className="ui-field"><span className="ui-field__label">כותרת בגוגל ({(d.seoTitle ?? '').length}/{TITLE_MAX - SUFFIX.length})</span>
        <input className="ui-input" maxLength={TITLE_MAX - SUFFIX.length} value={d.seoTitle ?? ''} onChange={(e) => set({ seoTitle: e.target.value })} placeholder={d.name || 'ריק = שם הקמפיין'} /></label>
      <label className="ui-field"><span className="ui-field__label">תיאור בגוגל ({(d.seoDescription ?? '').length}/{DESC_MAX})</span>
        <textarea className="ui-input" rows={3} maxLength={DESC_MAX} value={d.seoDescription ?? ''} onChange={(e) => set({ seoDescription: e.target.value })} placeholder="ריק = התיאור של הקמפיין" /></label>
      </>}
      <p className="ui-field__hint">מופיעים רק שם הקמפיין, התיאור והארגון. שמות משתתפים, לוחות תוצאות ודפי קבוצות לא נשלחים לגוגל. הכותרת והתיאור נבנים אוטומטית מההגדרות. גוגל מחליטה מתי ואם להציג, ולרוב זה לוקח ימים עד שבועות.</p>
    </section>
  )
}

function LevelsEditor({ d, set }: P) {
  const { c } = useDash()
  const live = !c.demo && !Array.isArray(c.levels)
  const custom = !!d.levels?.length
  const rows: Level[] = d.levels?.length ? d.levels : DEFAULT_LEVELS
  const upd = (i: number, p: Partial<Level>) => set({ levels: rows.map((r, k) => (k === i ? { ...r, ...p } : r)) })
  return (
    <div className="ui-stack lv">
      <div className="st2__row">
        <div><b>דרגות אישיות</b><small>{live ? 'בקרוב' : custom ? 'הדרגות שלכם מופיעות לכל משתתף, ליד הנקודות שלו' : 'ברירת המחדל: מתחיל, ארד, כסף, זהב, יהלום'}</small></div>
        <Toggle checked={custom} disabled={live} label="דרגות מותאמות אישית" onChange={(v) => set({ levels: v ? DEFAULT_LEVELS.map((l) => ({ ...l })) : [] })} />
      </div>
      {custom && (
        <>
          <ul className="lv__list">
            {rows.map((r, i) => (
              <li key={i}>
                <input className="ui-input lv__ico" aria-label={`סמל לדרגה ${i + 1}`} value={r.icon} maxLength={4} onChange={(e) => upd(i, { icon: e.target.value })} />
                <input className="ui-input" aria-label={`שם לדרגה ${i + 1}`} value={r.name} maxLength={16} onChange={(e) => upd(i, { name: e.target.value })} />
                <span className="lv__at"><input className="ui-input num" type="number" min={0} aria-label={`נקודות לדרגה ${i + 1}`} value={r.at} disabled={i === 0} onChange={(e) => upd(i, { at: Math.max(0, Number(e.target.value)) })} /><small>נק׳</small></span>
                <Btn variant="ghost" size="sm" aria-label={`הסרת דרגה ${i + 1}`} disabled={i === 0 || rows.length <= 2} onClick={() => set({ levels: rows.filter((_, k) => k !== i) })}><X size={16} /></Btn>
              </li>
            ))}
          </ul>
          <div className="st2__row">
            <Btn variant="ghost" size="sm" disabled={rows.length >= LEVELS_MAX} onClick={() => set({ levels: [...rows, { at: (rows[rows.length - 1]?.at ?? 0) + 500, name: 'דרגה חדשה', icon: '⭐' }] })}>+ דרגה</Btn>
            <Btn variant="ghost" size="sm" onClick={() => set({ levels: DEFAULT_LEVELS.map((l) => ({ ...l })) })}>איפוס לברירת המחדל</Btn>
          </div>
          <p className="ui-field__hint">הדרגה הראשונה תמיד מתחילה מ-0. הסדר נקבע לפי הנקודות. הדרגות לא משנות ניקוד או דירוג.</p>
        </>
      )}
      <LevelBoxes c={c} levels={rows} />{/* ws-boxes */}
    </div>
  )
}
