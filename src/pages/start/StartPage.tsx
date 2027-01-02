import { firstGoal } from '../../domain/goal'
import { count } from '../../lib/count'
import { useEffect, useMemo, useRef, useState } from 'react'
import { GOOGLE } from '../../config/live'
import { GoogleMark } from '../../components/ui/Logo'
import { ArrowLeft, ArrowRight, Check, Copy, LayoutDashboard, X } from 'lucide-react'
import type { Campaign, Competition, Group, OrgKind, PlanId, Task, TaskKind, TemplateId } from '../../domain/app'
import { PRESETS, type Preset } from '../../domain/presets'
import { COLORS, ORG_LABEL } from '../../domain/app'
import { api, UncertainError } from '../../api'
import { errorText } from '../../lib/errors'
import { AFTER_LOGIN_KEY, afterLogin, clearAfterLogin } from '../../lib/afterLogin'
import { planById } from '../../config/plans'
import { AppBar, TASK_META } from '../../components/app/common'
import { Badge, Banner, Btn, Confetti, copyText, useToast } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { slugify } from '../../lib/slug'
import { DRAFT_KEY } from '../../lib/seedWizard'
import { Glyph } from './glyphs'
import './start.css'
import { dayStartIso, localDay } from '../../lib/localDay'

export type Draft = {
  orgKind?: OrgKind
  name: string
  template: TemplateId
  tasks: Task[]
  presetId?: string
  focus?: Focus
  goalOn: boolean
  goalLabel: string
  goalTarget: number
  competition: Competition
  groups: Group[]
  startMode: 'now' | 'date'
  startDate: string
  plan: PlanId
  durationHours: number
  description?: string
  /** Filled on an audience page (src/lib/seedWizard.ts): the wizard skips what is known and keeps the groups that were typed. */
  fromPage?: boolean
  /** groups somebody typed (a city's schools): they stay also when nobody competes */
  ownGroups?: boolean
  /** Set when the draft was cloned from an existing campaign (name of the source). */
  cloneOf?: string
  /** tasks of the original beyond the 12 a new campaign takes, and whether a copied task was a quiz (its question is not copied) */
  cloneLeft?: number
  cloneQuiz?: boolean
}

type Focus = 'learn' | 'chesed' | 'tehillim' | 'mixed' | 'goodday'
const FOCUS: { id: Focus; e: string; t: string; s: string }[] = [
  { id: 'learn', e: '📚', t: 'לימוד', s: 'משניות, דף יומי, חזרה וכל לימוד' },
  { id: 'chesed', e: '🤝', t: 'חסד ומעשים טובים', s: 'עזרה לאחרים, התנדבות, מעשים קטנים' },
  { id: 'tehillim', e: '📖', t: 'תהילים ותפילה', s: 'פרקים, תפילות והשתדלות משותפת' },
  { id: 'goodday', e: '💗', t: 'יום המעשים הטובים', s: 'יום אחד, כמה שיותר מעשים טובים' },
  { id: 'mixed', e: '✨', t: 'קצת מהכול', s: 'לימוד, חסד ומצוות יחד' },
]
const COMP: { id: Competition; e: string; t: string; s: string }[] = [
  { id: 'group', e: '⚔️', t: 'קבוצות מתחרות', s: 'שבטים או כיתות, והכי מרגש' },
  { id: 'none', e: '🎯', t: 'כולם יחד ליעד אחד', s: 'בלי תחרות, כולם מתקדמים ביחד' },
  { id: 'personal', e: '🏅', t: 'כל אחד מתחרה על מקומו', s: 'טבלת מובילים עם ראשי תיבות. בהגדרות אפשר להציג שמות מלאים' },
]
const DUR: { h: number; e: string; t: string; s: string }[] = [
  { h: 24, e: '⚡', t: 'יום אחד', s: 'ספרינט קצר ואינטנסיבי' },
  { h: 48, e: '🔥', t: 'יומיים', s: 'מספיק זמן להתלהב' },
  { h: 72, e: '🗓️', t: '3 ימים', s: 'הכי הרבה בחינם. הארכה בדשבורד' },
]
const GROUP_WORD = (o?: OrgKind) => (o === 'school' ? 'כיתה' : o === 'youth' ? 'שבט' : 'קבוצה')
const LETTERS = ['א', 'ב', 'ג']
async function teacherMarks(c: Campaign, titles: string[]) {
  try {
    const { schoolsFor } = await import('../../api/schools'), sch = schoolsFor(c)
    if (!sch) return
    const full = c.tasks.length ? c : await api.campaigns.get(c.id)
    for (const t of full?.tasks ?? []) if (titles.includes(t.title)) await sch.setTaskMode(c.id, { taskId: t.id, mode: 'teacher', windowStart: null, windowEnd: null })
  } catch { /* the school panel asks who reports each task */ }
}
function presetFor(focus: Focus, org?: OrgKind) {
  const id = focus === 'goodday' ? 'good-deeds-day' : focus === 'learn' ? (org === 'school' ? 'school-remote' : 'torah-marathon') : focus === 'chesed' ? (org === 'nonprofit' ? 'volunteer-drive' : 'chesed-week') : focus === 'tehillim' ? 'tehillim-war' : org === 'youth' ? 'tribes' : 'mixed'
  return PRESETS.find((p) => p.id === id)!
}

const today = () => localDay()
const blankGroups = (): Group[] => COLORS.slice(0, 3).map((color, i) => ({ id: `g${i + 1}`, name: '', color }))
const mkTask = (k: TaskKind): Task => ({ id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind: k, title: TASK_META[k].title, points: TASK_META[k].points, repeat: 'daily', approval: k === 'volunteer' || k === 'group' ? 'manual' : 'auto', active: true })
const initial = (): Draft => ({ name: '', template: 'branch', tasks: [], goalOn: true, goalLabel: 'מעשים טובים', goalTarget: 1000, competition: 'group', groups: blankGroups(), startMode: 'now', startDate: today(), plan: 'free', durationHours: 72 })

const orgs: { id: OrgKind; glyph: keyof typeof Glyph; c: string }[] = [
  { id: 'youth', glyph: 'flag', c: 'var(--spark)' },
  { id: 'school', glyph: 'cap', c: 'var(--sky)' },
  { id: 'nonprofit', glyph: 'heart', c: 'var(--coral)' },
  { id: 'community', glyph: 'home', c: 'var(--sun)' },
  { id: 'family', glyph: 'people', c: 'var(--coral)' },
  { id: 'other', glyph: 'spark', c: 'var(--ink-3)' },
]
const titles = ['למי הקמפיין?', 'מה רוצים לעודד?', 'איך זה יתנהל?', 'כמה זמן?', 'איך קוראים לו?']
const subs = ['נתאים לכם את ההתחלה.', 'נכין משימות וניקוד בהתאם. את הפרטים תשנו בדשבורד.', 'אפשר לשנות בכל רגע.', 'אפשר להאריך אחר כך.', 'זהו. הכול מוכן, ובדשבורד תעדנו משימות ופרטים.']
const cheer = ['שאלה ראשונה', 'עוד אחת', 'ממשיכים', 'כמעט', 'וסיימנו']
const STEPS = 5, ACCOUNT = 6

export function StartPage() {
  const toast = useToast()
  const [authed, setAuthed] = useState<boolean | null>(null)
  // A cloned draft opens straight on the last step: everything is filled, only the name is asked.
  const [step, setStep] = useState(() => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}').cloneOf ? 5 : 0 } catch { return 0 } })
  const [d, setD] = useState<Draft>(() => {
    try {
      const r = localStorage.getItem(DRAFT_KEY)
      if (r) {
        const o = JSON.parse(r)
        // drafts saved before presets stored only task kinds
        if (!o.tasks && Array.isArray(o.kinds)) o.tasks = (o.kinds as TaskKind[]).map(mkTask)
        delete o.kinds
        return { ...initial(), ...o }
      }
    } catch { /* ignore */ }
    return initial()
  })
  const [restored] = useState(() => !!localStorage.getItem(DRAFT_KEY))
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{ id: string; slug: string } | null>(null)
  // Each step replaces the card (and the button just pressed), which would drop keyboard focus to the top of the page.
  // Moving it to the new step's title lets a screen reader say the new question and Tab continue from there.
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step && !created) return
    shown.current = step
    document.getElementById(created ? 'wz-done' : 'wz-t')?.focus()
  }, [step, created])
  const [fire, setFire] = useState(0)
  const [verifySent, setVerifySent] = useState<string | null>(null)
  // our own messages instead of the browser's bubble, so a screen reader hears what to fix (role=alert next to the field)
  const [errs, setErrs] = useState<{ email?: string; pw?: string }>({})

  useEffect(() => { api.auth.current().then((a) => setAuthed(!!a), () => setAuthed(false)) }, []) // a failed check offers to sign in, never an endless wait
  useEffect(() => { if (!created) try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* ignore */ } }, [d, created])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))
  const named = d.groups.filter((g) => g.name.trim())
  const needGroups = d.competition === 'group' || d.competition === 'both'
  const ok = d.name.trim().length > 1 && d.tasks.length > 0 && (!needGroups || named.length >= 2)
  const picked = PRESETS.find((x) => x.id === d.presetId)
  const kinds = useMemo(() => [...new Set(d.tasks.map((t) => t.kind))], [d.tasks])


  const applyPreset = (pr: Preset, force = false) => setD((p) => {
    if (!force && p.presetId === pr.id) return { ...p, presetId: undefined }
    const prev = PRESETS.find((x) => x.id === p.presetId)
    return {
      ...p, presetId: pr.id, template: pr.template, competition: pr.competition,
      name: !p.name.trim() || p.name === prev?.nameIdea ? pr.nameIdea : p.name,
      goalOn: !!pr.goal, goalLabel: pr.goal?.label ?? p.goalLabel, goalTarget: pr.goal?.target ?? p.goalTarget,
      groups: pr.groups.length ? pr.groups.map((name, i) => ({ id: `g${i + 1}`, name, color: COLORS[i % 4] })) : blankGroups(),
      tasks: pr.tasks.map((t, i) => ({ id: `t${i + 1}`, kind: t.kind, title: t.title, description: t.description, points: t.points, repeat: t.repeat ?? 'daily', dailyLimit: t.dailyLimit, approval: t.approval ?? (t.kind === 'volunteer' || t.kind === 'group' ? 'manual' : 'auto'), active: true, special: t.special })),
    }
  })

  const finishSetup = (hours: number) => {
    // the model's own groups only where they fit who asked: "הורים, סבים" are not the groups of a branch or of a school
    const pr = presetFor(d.focus ?? 'mixed', d.orgKind)
    const keep = d.competition
    const mine = d.fromPage && d.groups.filter((g) => g.name.trim()).length >= 2 ? d.groups : null
    applyPreset(pr, true)
    setD((p) => {
      const w = GROUP_WORD(p.orgKind)
      const fits = p.orgKind === 'youth' || p.orgKind === 'school' ? pr.orgs[0] === p.orgKind : true
      const groups = mine ? mine : pr.groups.length && fits ? p.groups : LETTERS.map((l, i) => ({ id: `g${i + 1}`, name: `${w} ${l}`, color: COLORS[i % 4] }))
      return { ...p, competition: keep, groups, ownGroups: !!mine, durationHours: hours, goalTarget: firstGoal(p.goalLabel, hours, p.orgKind, mine?.filter((g) => g.name.trim()).length) }
    })
  }

  const pickOrg = (o: OrgKind) => {
    setD((p) => ({ ...p, orgKind: o, competition: p.orgKind ? p.competition : o === 'youth' || o === 'school' ? 'group' : 'none' }))
  }

  const create = async () => {
    setBusy(true)
    try {
      let slug = slugify(d.name) || `c-${Date.now().toString(36)}`
      for (let i = 2; !(await api.campaigns.slugAvailable(slug)); i++) slug = `${slugify(d.name) || 'c'}-${i}`
      const c = await api.campaigns.create({
        slug, name: d.name.trim(), orgKind: d.orgKind ?? 'other', template: d.template, description: d.description ?? '',
        taskKinds: kinds,
        tasks: d.tasks.map((t, i) => ({ ...t, id: `t${i + 1}`, title: t.title.trim() || TASK_META[t.kind].title })),
        goal: d.goalOn ? { label: d.goalLabel.trim() || 'מעשים טובים', target: d.goalTarget } : undefined,
        groups: needGroups ? named : [], competition: d.competition,
        // names are hidden unless the owner says otherwise, but a personal board without any name shows nobody: initials
        // names show from the start, so the leaders have names; the dashboard can hide them
        ...(d.competition === 'none' ? {} : { privacy: 'full' as const }),
        startsAt: d.startMode === 'now' ? new Date().toISOString() : dayStartIso(d.startDate),
        durationHours: Math.min(d.durationHours, 72), plan: 'free',
      })
      if (d.ownGroups && !needGroups && named.length) await api.campaigns.update(c.id, { groups: named }) // the schools of a city, also with one shared goal
      localStorage.removeItem(DRAFT_KEY)
      // a task the teacher marks is set so on the server too, or her screen opens empty. A failure only leaves it to be set in the dashboard.
      const marked = PRESETS.find((x) => x.id === d.presetId)?.tasks.filter((t) => t.marker === 'teacher').map((t) => t.title) ?? []
      if (d.orgKind === 'school' && marked.length) await teacherMarks(c, marked)
      setCreated({ id: c.id, slug: c.slug })
      setFire((f) => f + 1)
    } catch (x) {
      // Uncertain: the same draft is resent with the same request id, so a second click can never create a duplicate.
      toast(x instanceof UncertainError ? 'לא בטוח שהקמפיין נפתח. לחצו שוב על "פתחו את הקמפיין": זה בטוח, לא ייפתח קמפיין כפול.' : errorText(x), 'err')
    } finally { setBusy(false) }
  }

  /** signed in with everything already answered: the campaign opens by itself */
  const signedIn = async () => { setAuthed(true); setStep(STEPS); if (ok) await create() }
  const [usedFree, setUsedFree] = useState(false)
  useEffect(() => { if (!authed) return; let on = true; api.campaigns.list().then((l) => { if (on) setUsedFree(l.some((x) => !x.demo && x.entitlement.plan === 'free' && !!x.entitlement.activatedAt)) }, () => { /* the server says it at activation too */ }); return () => { on = false } }, [authed])

  const exit = () => { window.location.hash = '' }
  const back = () => (step <= 1 || (step === ACCOUNT && afterLogin()) ? exit() : setStep(step - 1))

  /** The first question that is still open: an audience page may have answered who it is for, and what for. */
  const first = !d.fromPage || !d.orgKind ? 1 : d.focus ? 3 : 2
  // First the questions, and the account only when there is something to keep. A finished draft (back from the verification mail)
  // opens on its last step; an invitation that asked to sign in gets the account form at once.
  const invited = !!afterLogin()
  const showAccount = authed === false && step === ACCOUNT
  if (authed !== null && step === 0) setTimeout(() => setStep(authed === false && invited ? ACCOUNT : restored && ok && d.focus ? STEPS : first))
  // while sign-in is checked (and the moment before step 1): the page already has its landmark and heading
  const waiting = authed === null || (!showAccount && step === 0 && !created)

  return (
    <div className="st">
      <AppBar
        center={!created && step >= 1 ? (
          <div className="wz__prog" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={Math.min(step, STEPS)} aria-valuetext={step > STEPS ? 'נשאר רק להירשם' : `שלב ${step} מתוך ${STEPS}`} aria-label="התקדמות ביצירת הקמפיין">
            <ol aria-hidden="true">{[1, 2, 3, 4, 5].map((i) => <li key={i} className={i <= step ? 'on' : ''} />)}</ol>
            <span aria-hidden="true">{step > STEPS ? 'נשאר רק להירשם' : `שלב ${step} מתוך ${STEPS}`}</span>
          </div>
        ) : undefined}
      >
        {!created && authed !== null && <button className="st__back" onClick={back}>{step <= 1 ? <><X size={16} /> יציאה</> : <><ArrowRight size={16} /> חזרה</>}</button>}
      </AppBar>
      <Confetti fire={fire} />

      <main className="wz" aria-busy={waiting || undefined}>
        {waiting && <h1 className="sr-only">פותחים קמפיין</h1>}
        {showAccount && (
          <div className="st__card" key="acc">
            <span className="st__pill">חינם · עד 10 משתתפים · בלי כרטיס אשראי</span>
            <h1 id="wz-t" tabIndex={-1}>{invited ? 'נרשמים וממשיכים' : 'נשאר רק להירשם'}</h1>
            <p className="st__sub">{invited ? 'אחרי ההרשמה נחזיר אתכם להזמנה.' : `"${d.name.trim() || 'הקמפיין'}" מוכן. נרשמים כדי לשמור אותו ולנהל אותו מכל מכשיר.`}</p>
{GOOGLE && <>
            <button className="st__google" onClick={async () => { try { await api.auth.signInWithGoogle('#/start'); await signedIn() } catch (x) { toast(errorText(x), 'err') } }}>
              <GoogleMark />
              המשך עם Google
            </button>
            <div className="st__or">או עם אימייל</div>
            </>}
            <form className="st__form" noValidate onSubmit={async (e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget); const email = String(f.get('email')).trim(), pw = String(f.get('pw'))
              const bad = {
                email: !email ? 'כתבו את כתובת האימייל.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'כתובת האימייל לא תקינה. למשל: name@example.com' : undefined,
                pw: pw.length < 6 ? 'הסיסמה צריכה להיות באורך 6 תווים לפחות.' : undefined,
              }
              setErrs(bad)
              if (bad.email || bad.pw) { (e.currentTarget.elements.namedItem(bad.email ? 'email' : 'pw') as HTMLInputElement | null)?.focus(); return }
              try {
                if (api.signUpFirst && api.auth.signUpWithEmail) {
                  // Live: this form registers. Supabase sends a verification link; the draft waits in this browser.
                  const a = await api.auth.signUpWithEmail(email, pw, afterLogin() ?? '#/start')
                  if (!a) { setVerifySent(email); return }
                } else await api.auth.signInWithEmail(email, pw)
                // came here from an invite (or another flow) that asked to sign in first: go back there, not into the wizard
                const back = afterLogin()
                if (back) { clearAfterLogin(); window.location.hash = back; return }
                await signedIn()
              } catch (x) { toast(errorText(x), 'err') }
            }}>
              <label>אימייל<input name="email" type="email" required autoComplete="email" dir="ltr" placeholder="name@example.com" aria-invalid={errs.email ? true : undefined} aria-describedby={errs.email ? 'st-email-err' : undefined} onInput={() => errs.email && setErrs((x) => ({ ...x, email: undefined }))} /></label>
              {errs.email && <span className="ui-field__err st__err" id="st-email-err" role="alert">{errs.email}</span>}
              <label>סיסמה<input name="pw" type="password" required minLength={6} autoComplete="new-password" dir="ltr" aria-invalid={errs.pw ? true : undefined} aria-describedby={errs.pw ? 'st-pw-err' : undefined} onInput={() => errs.pw && setErrs((x) => ({ ...x, pw: undefined }))} /></label>
              {errs.pw && <span className="ui-field__err st__err" id="st-pw-err" role="alert">{errs.pw}</span>}
              <button className="st__go" type="submit">המשך</button>
            </form>
            {verifySent && <p className="st__sent" role="status">שלחנו קישור אימות אל <b dir="ltr">{verifySent}</b>. לחצו עליו, ונמשיך מאותה נקודה. הטיוטה שמורה בדפדפן הזה.</p>}
            <p className="st__fine">כבר יש לכם חשבון? <a href="#/login" onClick={() => { if (!invited) sessionStorage.setItem(AFTER_LOGIN_KEY, '#/start') }}>התחברות</a>. בהרשמה אתם מאשרים את <a href="#/terms">תנאי השימוש</a> ואת <a href="#/privacy">מדיניות הפרטיות</a>.</p>
          </div>
        )}

        {!created && step >= 1 && step <= STEPS && (
          <>
            <section className="st__card wz__card" key={step} aria-labelledby="wz-t">
              {restored && step === 1 && (d.name || d.orgKind) && (
                <Banner tone="ok" action={<button className="wz__link" onClick={() => setD(initial())}>להתחיל מחדש</button>}>שמרנו את הטיוטה שלכם, אפשר להמשיך מאיפה שעצרתם.</Banner>
              )}
              {usedFree && (step === 1 || step === STEPS) && <Banner tone="warn">בחינם אפשר להפעיל קמפיין אחד. את הנוסף אפשר לבנות ולשמור, ולהפעיל עם חבילה. <a href="#/pricing">למחירים</a></Banner>}
              <p className="st__step">{cheer[step - 1]} ✦</p>
              <h1 id="wz-t" tabIndex={-1}>{titles[step - 1]}</h1>
              <p className="st__sub">{subs[step - 1]}</p>

              {step === 1 && authed === false && <p className="wz__alt">כבר יש לכם חשבון? <a href="#/login">התחברות</a></p>}
              {step === 1 && <p className="wz__alt"><a href="#/new">או: כתבו במילים שלכם מה אתם רוצים, ונבנה לכם קמפיין מוכן</a></p>}
              {step === 1 && (
                <div className="wz__orgs wz__orgs--big">
                  {orgs.map((o) => {
                    const G = Glyph[o.glyph]
                    return (
                      <button key={o.id} type="button" className="wz__org" aria-pressed={d.orgKind === o.id} onClick={() => { pickOrg(o.id); setTimeout(() => setStep(2), 160) }} style={{ ['--c' as string]: o.c }}>
                        <span className="st__tile"><G /></span>{ORG_LABEL[o.id]}
                      </button>
                    )
                  })}
                  <a className="wz__org wz__org--city" href="#/city?new=1" style={{ ['--c' as string]: 'var(--sky)' }}>
                    <span className="st__tile" aria-hidden="true">🏙️</span>קמפיין עירוני<small>כל בית ספר או סניף הוא קבוצה, ומספר אחד לכל העיר</small>
                  </a>
                </div>
              )}

              {step === 2 && <Pick items={FOCUS.map((f) => (f.id === 'learn' && d.orgKind === 'school' ? { k: f.id, e: f.e, t: 'לימודים ולמידה מרחוק', s: 'נוכחות, שיעורי בית, חזרה וחידונים' } : { k: f.id, e: f.e, t: f.t, s: f.s }))} value={d.focus} onPick={(k) => { set('focus', k as Focus); setTimeout(() => setStep(3), 160) }} />}

              {step === 3 && <Pick items={COMP.map((c) => ({ k: c.id, e: c.e, t: c.t, s: c.s }))} value={d.competition} onPick={(k) => { set('competition', k as Competition); setTimeout(() => setStep(4), 160) }} />}

              {step === 4 && <Pick items={DUR.map((x) => ({ k: String(x.h), e: x.e, t: x.t, s: x.s }))} value={String(d.durationHours)} onPick={(k) => { finishSetup(Number(k)); setTimeout(() => setStep(5), 160) }} />}

              {step === 5 && (
                <div className="ui-stack">
                  <label className="ui-field">
                    <span className="ui-field__label">שם הקמפיין</span>
                    <input className="ui-input ui-input--xl" autoFocus value={d.name} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set('name', e.target.value)} placeholder="למשל: סיירת עם כלביא" maxLength={40} />
                  </label>
                  {d.cloneOf && (
                    <div className="wz__made" aria-label="מה הועתק">
                      <p className="wz__madeh">עותק של "{d.cloneOf}": מה הועתק</p>
                      <ul>
                        <li><Check size={16} strokeWidth={3} /> {count(d.tasks.length, 'משימה אחת', 'משימות')} עם הניקוד ואופן האישור{!!d.cloneLeft && ' (הראשונות ברשימה)'}</li>
                        {needGroups && <li><Check size={16} strokeWidth={3} /> {named.length} קבוצות</li>}
                        {d.goalOn && <li><Check size={16} strokeWidth={3} /> יעד: {d.goalTarget.toLocaleString('he-IL')} {d.goalLabel}</li>}
                        <li><Check size={16} strokeWidth={3} /> עיצוב ותיאור</li>
                      </ul>
                      {!!d.cloneLeft && <p className="wz__ptip"><b>{d.cloneLeft === 1 ? 'משימה אחת לא הועתקה.' : `${d.cloneLeft} משימות לא הועתקו.`}</b> אפשר לפתוח קמפיין עם עד 12 משימות. את השאר מוסיפים אחר כך בלשונית "משימות".</p>}
                      {d.cloneQuiz && <p className="wz__ptip"><b>חידונים:</b> השאלה והתשובות לא מועתקות. כותבים אותן מחדש בעריכת המשימה, אחרי הפתיחה.</p>}
                      <p className="wz__ptip"><b>לא מועתק:</b> משתתפים, דיווחים וניקוד, צוות, תמונות, תוספות, שלבים ותנאים של משימות, תאריכים וחבילה. הקמפיין החדש נפתח כטיוטה חינמית.</p>
                      <button type="button" className="wz__link" onClick={() => { setD(initial()); setStep(1) }}>להתחיל מאפס במקום</button>
                    </div>
                  )}
                  {picked && !d.cloneOf && (
                    <div className="wz__made" aria-label="מה ייווצר">
                      <p className="wz__madeh">{picked.emoji} {picked.title}: מה כבר מוכן</p>
                      <ul>
                        <li><Check size={16} strokeWidth={3} /> {count(d.tasks.length, 'משימה אחת', 'משימות')} עם ניקוד</li>
                        {d.goalOn && <li><Check size={16} strokeWidth={3} /> <label className="wz__goal">יעד משותף: <input className="ui-input num" inputMode="numeric" value={d.goalTarget || ''} onChange={(e) => set('goalTarget', Math.min(9999999, Number(e.target.value.replace(/\D/g, ''))))} onBlur={() => { if (!d.goalTarget) set('goalTarget', picked.goal?.target ?? 1000) }} aria-describedby="wz-goal" /> {d.goalLabel}</label></li>}
                        {needGroups ? <li><Check size={16} strokeWidth={3} /> תחרות בין {named.length} קבוצות</li> : d.ownGroups && <li><Check size={16} strokeWidth={3} /> {named.length} קבוצות, בלי תחרות ביניהן</li>}
                        <li><Check size={16} strokeWidth={3} /> דף ציבורי וקישור לשיתוף</li>
                        <li><Check size={16} strokeWidth={3} /> חינם: עד 10 משתתפים, {d.durationHours / 24 === 1 ? 'יום אחד' : `${d.durationHours / 24} ימים`}</li>
                      </ul>
                      {d.goalOn && <p className="ui-field__hint" id="wz-goal">קבעו יעד שאפשר להגיע אליו. אחרי ההפעלה הוא לא משתנה.</p>}
                      {(d.orgKind === 'youth' || d.orgKind === 'school' || d.orgKind === 'community') && <p className="ui-field__hint">מצפים ליותר מ-10 משתתפים או ליותר מ-3 ימים? משדרגים חבילה בדשבורד, וכדאי לפני שמזמינים את כולם.</p>}
                      {(picked.competition === 'none') === (d.competition === 'none') && <p className="wz__ptip"><b>המלצה:</b> {picked.tip}</p>}
                    </div>
                  )}
                </div>
              )}

              <div className="wz__foot">
                {((step === 1 && d.orgKind) || (step === 2 && d.focus) || step === 3 || step === 4) && <Btn size="lg" block variant="dark" onClick={() => { if (step === 4) finishSetup(d.durationHours); setStep(step + 1) }}>המשך <ArrowLeft /></Btn>}
                {step === 5 && <Btn size="lg" block busy={busy} disabled={!ok} onClick={() => (authed ? create() : setStep(ACCOUNT))}>פתיחת הקמפיין <ArrowLeft /></Btn>}
              </div>
            </section>
          </>
        )}

        {created && <Success id={created.id} initialSlug={created.slug} name={d.name} plan={d.plan} hours={d.durationHours} />}
      </main>
    </div>
  )
}

function Pick({ items, value, onPick }: { items: { k: string; e: string; t: string; s: string }[]; value?: string; onPick: (k: string) => void }) {
  return (
    <div className="wz__presets">
      {items.map((p) => (
        <button key={p.k} type="button" className="wz__preset" aria-pressed={value === p.k} onClick={() => onPick(p.k)}>
          <span className="wz__pemoji" aria-hidden="true">{p.e}</span>
          <span className="ui-opt__text"><b>{p.t}</b><small>{p.s}</small></span>
          <span className="ui-opt__tick">{value === p.k && <Check strokeWidth={3.4} />}</span>
        </button>
      ))}
    </div>
  )
}

const durationText = (h: number) => (h === 24 ? 'יום אחד' : h === 48 ? 'יומיים' : h % 24 === 0 ? `${h / 24} ימים` : `${h} שעות`)

function Success({ id, initialSlug, name, plan, hours }: { id: string; initialSlug: string; name: string; plan: PlanId; hours: number }) {
  const toast = useToast()
  const [saved, setSaved] = useState(initialSlug)
  const [slug, setSlug] = useState(initialSlug)
  const [free, setFree] = useState<boolean | null | 'error'>(true) // ws-infra: 'error' = the check itself failed
  const [saving, setSaving] = useState(false)
  const timer = useRef<number>(undefined)
  useEffect(() => {
    if (slug === saved) { setFree(true); return }
    setFree(null)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { if (slug.length >= 3) api.campaigns.slugAvailable(slug, id).then(setFree, () => setFree('error')); else setFree(false) }, 350)
  }, [slug, saved, id])
  const url = link.shareUrl(saved)
  const p = planById(plan)
  return (
    <div className="st__card st__done">
      <span className="st__burst" aria-hidden="true"><Check size={34} strokeWidth={3.4} /></span>
      <h1 id="wz-done" tabIndex={-1}>הקמפיין שלכם מוכן!</h1>
      <p className="st__sub">נשאר רק להפעיל אותו. אחרי ההפעלה שולחים את הקישור, וכל מי שנכנס יכול להתחיל לעשות&nbsp;טוב.</p>
      <div className="st__summary">
        <p className="st__sname">{name.trim()}</p>
        <div className={`st__link${free === false ? ' is-bad' : ''}`}>
          <label dir="ltr"><span>{link.sharePrefix()}</span><input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} maxLength={30} spellCheck={false} aria-label="כתובת הקמפיין באנגלית" /></label>
          {slug !== saved ? (
            <button disabled={free !== true || saving} onClick={async () => { setSaving(true); try { await api.campaigns.update(id, { slug }); setSaved(slug); toast('הכתובת עודכנה') } catch (x) { toast(errorText(x), 'err') } finally { setSaving(false) } }}>{saving ? 'שומר…' : 'שמירה'}</button>
          ) : (
            <button onClick={async () => { await copyText(url); toast('הקישור הועתק') }}><Copy size={16} /> העתק</button>
          )}
        </div>
        <p className={`st__slughint${free === false ? ' is-bad' : ''}`} aria-live="polite">{slug !== saved ? (free === null ? 'בודקים זמינות…' : free === 'error' ? 'לא הצלחנו לבדוק. בדקו את החיבור ושנו תו כדי לבדוק שוב.' : free ? '✓ הכתובת פנויה' : 'הכתובת תפוסה או קצרה מדי') : 'אפשר לערוך את הכתובת באותיות באנגלית'}</p>
        <div className="st__meter"><span>0 מתוך {p.participants ?? 10} משתתפים · {durationText(hours)} מרגע ההפעלה</span><i><b style={{ width: '0%' }} /></i></div>
      </div>
      {plan !== 'free' && <Banner tone="info">בחרתם בחבילה <b>{p.name}</b>. את התשלום משלימים בדשבורד, כשמפעילים את הקמפיין.</Banner>}
      <div className="wz__done-acts">
        <Btn size="lg" block href={link.dashboard(id)}><LayoutDashboard /> לניהול ולהפעלה</Btn>
        <a className="wz__link" href={link.campaign(saved)}>צפייה בדף הקמפיין</a>
      </div>
      {api.mode === 'demo' && <Badge tone="demo">מצב הדגמה · הנתונים נשמרים רק בדפדפן הזה</Badge>}
    </div>
  )
}
