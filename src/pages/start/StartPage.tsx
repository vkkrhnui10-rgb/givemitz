import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, Eye, LayoutDashboard, Plus, Share2, X } from 'lucide-react'
import type { Competition, Group, OrgKind, PlanId, TaskKind, TemplateId } from '../../domain/app'
import { COLORS, ORG_LABEL, TASK_LABEL, TEMPLATE_LABEL } from '../../domain/app'
import { api } from '../../api'
import { PLANS, hoursLabel, planById, priceLabel } from '../../config/plans'
import { AppBar, CampaignPreview, KindIcon, TASK_META } from '../../components/app/common'
import { Badge, Banner, Btn, Confetti, Modal, Seg, copyText, useToast, waHref } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { slugify } from '../../lib/slug'
import { Glyph } from './glyphs'
import './start.css'

type Draft = {
  orgKind?: OrgKind
  name: string
  template: TemplateId
  kinds: TaskKind[]
  goalOn: boolean
  goalLabel: string
  goalTarget: number
  competition: Competition
  groups: Group[]
  startMode: 'now' | 'date'
  startDate: string
  plan: PlanId
  durationHours: number
}

const DRAFT_KEY = 'givemitz:wizard-draft'
const today = () => new Date().toISOString().slice(0, 10)
const blankGroups = (): Group[] => COLORS.slice(0, 3).map((color, i) => ({ id: `g${i + 1}`, name: '', color }))
const initial = (): Draft => ({ name: '', template: 'branch', kinds: [], goalOn: true, goalLabel: 'מעשים טובים', goalTarget: 1000, competition: 'group', groups: blankGroups(), startMode: 'now', startDate: today(), plan: 'free', durationHours: 72 })

const orgs: { id: OrgKind; glyph: keyof typeof Glyph; c: string }[] = [
  { id: 'youth', glyph: 'flag', c: 'var(--spark)' },
  { id: 'school', glyph: 'cap', c: 'var(--sky)' },
  { id: 'nonprofit', glyph: 'heart', c: 'var(--coral)' },
  { id: 'community', glyph: 'home', c: 'var(--sun)' },
  { id: 'family', glyph: 'people', c: 'var(--coral)' },
  { id: 'other', glyph: 'spark', c: 'var(--ink-3)' },
]
const templates: { id: TemplateId; d: string }[] = [
  { id: 'branch', d: 'נקי ומסודר, בצבעי הסניף' },
  { id: 'happy', d: 'צבעוני ושמח, לילדים ולמשפחות' },
  { id: 'night', d: 'כחול לילה וכוכבים, לחנוכה ולערבים' },
  { id: 'luxury', d: 'שחור וזהב, לאירוע חגיגי' },
  { id: 'garden', d: 'ירוק ורך, לקהילה ולמשפחה' },
  { id: 'blank', d: 'לבן ונקי, בלי הסחות' },
]
const KINDS = Object.keys(TASK_LABEL) as TaskKind[]
const titles = ['איזה קמפיין פותחים?', 'מה המשתתפים יעשו?', 'איך ייראה המבצע?', 'מתי מתחילים?']
const subs = ['שם, סוג ותבנית. אפשר לשנות הכול בהמשך.', 'בחרו כמה סוגים שתרצו. את המשימות עצמן תוכלו לערוך בדשבורד.', 'יעד משותף וקבוצות. אפשר גם בלי תחרות בכלל.', 'מועד, משך וחבילה. ואז הקמפיין מוכן.']
const cheer = ['יאללה, מתחילים', 'יופי, ממשיכים', 'כמעט שם', 'עוד צעד אחרון']

export function StartPage() {
  const toast = useToast()
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [step, setStep] = useState(0)
  const [d, setD] = useState<Draft>(() => {
    try { const r = localStorage.getItem(DRAFT_KEY); if (r) return { ...initial(), ...JSON.parse(r) } } catch { /* ignore */ }
    return initial()
  })
  const [restored] = useState(() => !!localStorage.getItem(DRAFT_KEY))
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{ id: string; slug: string } | null>(null)
  const [fire, setFire] = useState(0)

  useEffect(() => { api.auth.current().then((a) => setAuthed(!!a)) }, [])
  useEffect(() => { if (!created) try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* ignore */ } }, [d, created])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))
  const named = d.groups.filter((g) => g.name.trim())
  const needGroups = d.competition === 'group' || d.competition === 'both'
  const ok = [!!d.orgKind && d.name.trim().length > 1, d.kinds.length > 0, !needGroups || named.length >= 2, true][step - 1] ?? true
  const plan = planById(d.plan)
  const durations = d.plan === 'free' ? [24, 48, 72] : [7 * 24, 14 * 24, 30 * 24]

  const previewData = useMemo(() => ({ name: d.name, template: d.template, taskKinds: d.kinds, goal: d.goalOn ? { label: d.goalLabel, target: d.goalTarget } : undefined, groups: d.groups, competition: d.competition, description: '' }), [d])

  const pickOrg = (o: OrgKind) => {
    setD((p) => ({ ...p, orgKind: o, competition: p.orgKind ? p.competition : o === 'youth' || o === 'school' ? 'group' : 'none' }))
  }
  const pickPlan = (id: PlanId) => setD((p) => ({ ...p, plan: id, durationHours: id === 'free' ? 72 : 30 * 24 }))

  const create = async () => {
    setBusy(true)
    try {
      let slug = slugify(d.name) || `c-${Date.now().toString(36)}`
      for (let i = 2; !(await api.campaigns.slugAvailable(slug)); i++) slug = `${slugify(d.name) || 'c'}-${i}`
      const c = await api.campaigns.create({
        slug, name: d.name.trim(), orgKind: d.orgKind ?? 'other', template: d.template, description: '',
        taskKinds: d.kinds,
        tasks: d.kinds.map((k, i) => ({ id: `t${i + 1}`, kind: k, title: TASK_META[k].title, points: TASK_META[k].points, repeat: 'daily', approval: k === 'volunteer' || k === 'group' ? 'manual' : 'auto', active: true })),
        goal: d.goalOn ? { label: d.goalLabel.trim() || 'מעשים טובים', target: d.goalTarget } : undefined,
        groups: needGroups ? named : [], competition: d.competition,
        startsAt: d.startMode === 'now' ? new Date().toISOString() : new Date(d.startDate).toISOString(),
        durationHours: Math.min(d.durationHours, 72), plan: 'free',
      })
      localStorage.removeItem(DRAFT_KEY)
      setCreated({ id: c.id, slug: c.slug })
      setFire((f) => f + 1)
    } catch {
      toast('לא הצלחנו לפתוח את הקמפיין. נסו שוב.', 'err')
    } finally { setBusy(false) }
  }

  const exit = () => { window.location.hash = '' }
  const back = () => (step <= 1 ? exit() : setStep(step - 1))

  if (authed === null) return <div className="st" />
  const showAccount = !authed && step === 0
  if (!showAccount && step === 0) setTimeout(() => setStep(1))

  return (
    <div className="st">
      <AppBar
        center={!created && step >= 1 ? (
          <div className="wz__prog" aria-label={`שלב ${step} מתוך 4`}>
            <ol aria-hidden="true">{[1, 2, 3, 4].map((i) => <li key={i} className={i <= step ? 'on' : ''} />)}</ol>
            <span>שלב {step} מתוך 4</span>
          </div>
        ) : undefined}
      >
        {!created && <button className="st__back" onClick={back}>{step <= 1 ? <><X size={16} /> יציאה</> : <><ArrowRight size={16} /> חזרה</>}</button>}
      </AppBar>
      <Confetti fire={fire} />

      <main className={`wz ${!created && step >= 1 ? 'wz--split' : ''}`}>
        {showAccount && (
          <div className="st__card" key="acc">
            <span className="st__pill">חינם · עד 10 משתתפים · בלי כרטיס אשראי</span>
            <h1>פותחים קמפיין בכמה דקות</h1>
            <p className="st__sub">נרשמים, עונים על ארבע שאלות קצרות, והקמפיין מוכן לשיתוף.</p>
            <button className="st__google" onClick={async () => { await api.auth.signInWithGoogle(); setAuthed(true); setStep(1) }}>
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              המשך עם Google
            </button>
            <div className="st__or">או עם אימייל</div>
            <form className="st__form" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); await api.auth.signInWithEmail(String(f.get('email')), String(f.get('pw'))); setAuthed(true); setStep(1) }}>
              <label>אימייל<input name="email" type="email" required autoComplete="email" dir="ltr" placeholder="name@example.com" /></label>
              <label>סיסמה<input name="pw" type="password" required minLength={6} autoComplete="new-password" dir="ltr" /></label>
              <button className="st__go" type="submit">המשך</button>
            </form>
            <p className="st__fine">כבר יש לכם חשבון? <a href="#/login">התחברות</a>. בהרשמה אתם מאשרים את <a href="/terms">תנאי השימוש</a>.</p>
          </div>
        )}

        {!created && step >= 1 && (
          <>
            <section className="st__card wz__card" key={step} aria-labelledby="wz-t">
              {restored && step === 1 && (d.name || d.orgKind) && (
                <Banner tone="ok" action={<button className="wz__link" onClick={() => setD(initial())}>להתחיל מחדש</button>}>שמרנו את הטיוטה שלכם, אפשר להמשיך מאיפה שעצרתם.</Banner>
              )}
              <p className="st__step">{cheer[step - 1]} ✦</p>
              <h1 id="wz-t">{titles[step - 1]}</h1>
              <p className="st__sub">{subs[step - 1]}</p>

              {step === 1 && (
                <div className="ui-stack">
                  <fieldset className="wz__fs">
                    <legend>למי הקמפיין?</legend>
                    <div className="wz__orgs">
                      {orgs.map((o) => {
                        const G = Glyph[o.glyph]
                        return (
                          <button key={o.id} type="button" className="wz__org" aria-pressed={d.orgKind === o.id} onClick={() => pickOrg(o.id)} style={{ ['--c' as string]: o.c }}>
                            <span className="st__tile"><G /></span>{ORG_LABEL[o.id]}
                          </button>
                        )
                      })}
                    </div>
                  </fieldset>
                  <label className="ui-field">
                    <span className="ui-field__label">שם הקמפיין</span>
                    <input className="ui-input" value={d.name} onChange={(e) => set('name', e.target.value)} placeholder="למשל: סיירת עם כלביא" maxLength={40} />
                  </label>
                  <fieldset className="wz__fs">
                    <legend>תבנית עיצוב</legend>
                    <div className="wz__tpls">
                      {templates.map((t) => (
                        <button key={t.id} type="button" className={`wz__tpl tpl tpl-${t.id}`} aria-pressed={d.template === t.id} onClick={() => set('template', t.id)}>
                          <span className="wz__swatch" aria-hidden="true"><i /><b /></span>
                          <span className="ui-opt__text"><b>{TEMPLATE_LABEL[t.id]}</b><small>{t.d}</small></span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
              )}

              {step === 2 && (
                <div className="wz__kinds">
                  {KINDS.map((k) => {
                    const on = d.kinds.includes(k)
                    return (
                      <button key={k} type="button" className="ui-opt" aria-pressed={on} onClick={() => set('kinds', on ? d.kinds.filter((x) => x !== k) : [...d.kinds, k])}>
                        <KindIcon kind={k} size={44} />
                        <span className="ui-opt__text"><b>{TASK_LABEL[k]}</b><small>{TASK_META[k].hint}</small></span>
                        <span className="ui-opt__tick">{on && <Check strokeWidth={3.4} />}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {step === 3 && (
                <div className="ui-stack">
                  <div className="wz__box">
                    <div className="wz__boxhead">
                      <span><b>יעד משותף</b><small>כולם מתקדמים יחד לעבר מספר אחד</small></span>
                      <button type="button" role="switch" aria-checked={d.goalOn} aria-label="יעד משותף" className="ui-toggle" onClick={() => set('goalOn', !d.goalOn)} />
                    </div>
                    {d.goalOn && (
                      <div className="wz__goal">
                        <label className="ui-field"><span className="ui-field__label">כמה?</span><input className="ui-input" type="number" min={1} inputMode="numeric" value={d.goalTarget} onChange={(e) => set('goalTarget', Math.max(1, Number(e.target.value) || 1))} /></label>
                        <label className="ui-field"><span className="ui-field__label">של מה?</span><input className="ui-input" value={d.goalLabel} onChange={(e) => set('goalLabel', e.target.value)} placeholder="מעשים טובים" maxLength={24} /></label>
                      </div>
                    )}
                  </div>
                  <fieldset className="wz__fs">
                    <legend>תחרות</legend>
                    <Seg label="סוג תחרות" value={d.competition} onChange={(v) => set('competition', v)} items={[{ id: 'none', label: 'בלי תחרות' }, { id: 'group', label: 'בין קבוצות' }, { id: 'personal', label: 'אישית' }, { id: 'both', label: 'גם וגם' }]} />
                  </fieldset>
                  {needGroups && (
                    <fieldset className="wz__fs">
                      <legend>שמות הקבוצות</legend>
                      <div className="st__tribes">
                        {d.groups.map((g, i) => (
                          <div className="st__tribe" key={g.id}>
                            <span className="wz__gdot" style={{ background: `var(--${g.color})` }} aria-hidden="true" />
                            <input className="ui-input" value={g.name} onChange={(e) => set('groups', d.groups.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} placeholder={`קבוצה ${i + 1}`} aria-label={`שם קבוצה ${i + 1}`} maxLength={20} />
                            {d.groups.length > 2 && <button type="button" aria-label={`הסרת קבוצה ${i + 1}`} onClick={() => set('groups', d.groups.filter((x) => x.id !== g.id))}><X size={18} /></button>}
                          </div>
                        ))}
                        {d.groups.length < 8 && <button type="button" className="st__add" onClick={() => set('groups', [...d.groups, { id: `g${Date.now()}`, name: '', color: COLORS[d.groups.length % 4] }])}><Plus size={16} /> קבוצה נוספת</button>}
                      </div>
                      {named.length < 2 && <p className="ui-field__hint" style={{ marginTop: 8 }}>צריך לפחות שתי קבוצות עם שם.</p>}
                    </fieldset>
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="ui-stack">
                  <fieldset className="wz__fs">
                    <legend>מתי מתחילים?</legend>
                    <Seg label="מועד התחלה" value={d.startMode} onChange={(v) => set('startMode', v)} items={[{ id: 'now', label: 'מיד כשמפעילים' }, { id: 'date', label: 'בתאריך מסוים' }]} />
                    {d.startMode === 'date' && <input className="ui-input" style={{ marginTop: 10, maxWidth: 220 }} type="date" min={today()} value={d.startDate} onChange={(e) => set('startDate', e.target.value)} aria-label="תאריך התחלה" />}
                  </fieldset>
                  <fieldset className="wz__fs">
                    <legend>חבילה</legend>
                    <div className="wz__plans">
                      {PLANS.filter((p) => p.id !== 'org').map((p) => (
                        <button key={p.id} type="button" className="wz__plan" aria-pressed={d.plan === p.id} onClick={() => pickPlan(p.id)}>
                          <b>{p.name}</b>
                          <span className="num">{priceLabel(p)}</span>
                          <small>עד {p.participants} משתתפים · {hoursLabel(p.hours)}</small>
                        </button>
                      ))}
                    </div>
                    <p className="ui-field__hint" style={{ marginTop: 8 }}>{d.plan === 'free' ? 'מתחילים בחינם. אפשר לשדרג בכל רגע, הקישור והנתונים נשמרים.' : 'התשלום מתבצע רק כשמפעילים את הקמפיין, ובינתיים הוא נפתח במסלול החינמי. בלי חידוש אוטומטי.'}</p>
                  </fieldset>
                  <fieldset className="wz__fs">
                    <legend>משך הפעילות</legend>
                    <Seg label="משך" value={String(d.durationHours)} onChange={(v) => set('durationHours', Number(v))} items={durations.map((h) => ({ id: String(h), label: hoursLabel(h) }))} />
                    <p className="ui-field__hint" style={{ marginTop: 8 }}>הספירה מתחילה בהפעלה הראשונה, לא עכשיו.</p>
                  </fieldset>
                  <div className="wz__sum">
                    <p className="wz__sumh">סיכום</p>
                    <dl>
                      <div><dt>קמפיין</dt><dd>{d.name || '—'}</dd></div>
                      <div><dt>תבנית</dt><dd>{TEMPLATE_LABEL[d.template]}</dd></div>
                      <div><dt>משימות</dt><dd>{d.kinds.map((k) => TASK_LABEL[k]).join(', ')}</dd></div>
                      <div><dt>יעד</dt><dd>{d.goalOn ? `${d.goalTarget.toLocaleString('he-IL')} ${d.goalLabel}` : 'בלי יעד'}</dd></div>
                      <div><dt>תחרות</dt><dd>{needGroups ? named.map((g) => g.name).join(' · ') : d.competition === 'personal' ? 'אישית' : 'בלי תחרות'}</dd></div>
                      <div><dt>חבילה</dt><dd>{plan.name} · עד {plan.participants} משתתפים</dd></div>
                    </dl>
                  </div>
                </div>
              )}

              <div className="wz__foot">
                {step < 4 ? (
                  <Btn size="lg" block disabled={!ok} onClick={() => setStep(step + 1)}>המשך <ArrowLeft /></Btn>
                ) : (
                  <Btn size="lg" block busy={busy} onClick={create}>פתיחת הקמפיין <ArrowLeft /></Btn>
                )}
                <button type="button" className="wz__pvbtn" onClick={() => setPreview(true)}><Eye size={17} /> תצוגה מקדימה</button>
              </div>
            </section>
            <aside className="wz__side" aria-label="תצוגה מקדימה חיה">
              <p className="wz__sideh">כך זה ייראה למשתתפים</p>
              <CampaignPreview c={previewData} />
            </aside>
            <Modal open={preview} onClose={() => setPreview(false)} title="כך זה ייראה למשתתפים" width={380}>
              <CampaignPreview c={previewData} />
            </Modal>
          </>
        )}

        {created && <Success id={created.id} initialSlug={created.slug} name={d.name} plan={d.plan} />}
      </main>
    </div>
  )
}

function Success({ id, initialSlug, name, plan }: { id: string; initialSlug: string; name: string; plan: PlanId }) {
  const toast = useToast()
  const [saved, setSaved] = useState(initialSlug)
  const [slug, setSlug] = useState(initialSlug)
  const [free, setFree] = useState<boolean | null>(true)
  const [saving, setSaving] = useState(false)
  const timer = useRef<number>(undefined)
  useEffect(() => {
    if (slug === saved) { setFree(true); return }
    setFree(null)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { if (slug.length >= 3) api.campaigns.slugAvailable(slug, id).then(setFree); else setFree(false) }, 350)
  }, [slug, saved, id])
  const url = `https://${link.publicUrl(saved)}`
  const share = `הצטרפו ל"${name.trim()}" ב-GiveMitz ועשו טוב יחד: ${url}`
  const p = planById(plan)
  return (
    <div className="st__card st__done">
      <span className="st__burst" aria-hidden="true"><Check size={34} strokeWidth={3.4} /></span>
      <h1>הקמפיין שלכם מוכן!</h1>
      <p className="st__sub">שלחו את הקישור, וכל מי שנכנס מתחיל להתמכר&nbsp;לעשות&nbsp;טוב.</p>
      <div className="st__summary">
        <p className="st__sname">{name.trim()}</p>
        <div className={`st__link${free === false ? ' is-bad' : ''}`}>
          <label dir="ltr"><span>givemitz.app/c/</span><input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} maxLength={30} spellCheck={false} aria-label="כתובת הקמפיין באנגלית" /></label>
          {slug !== saved ? (
            <button disabled={!free || saving} onClick={async () => { setSaving(true); await api.campaigns.update(id, { slug }); setSaved(slug); setSaving(false); toast('הכתובת עודכנה') }}>{saving ? 'שומר…' : 'שמירה'}</button>
          ) : (
            <button onClick={async () => { await copyText(url); toast('הקישור הועתק') }}><Copy size={16} /> העתק</button>
          )}
        </div>
        <p className={`st__slughint${free === false ? ' is-bad' : ''}`} aria-live="polite">{slug !== saved ? (free === null ? 'בודקים זמינות…' : free ? '✓ הכתובת פנויה' : 'הכתובת תפוסה או קצרה מדי') : 'אפשר לערוך את הכתובת באותיות באנגלית'}</p>
        <div className="st__meter"><span>0 מתוך 10 משתתפים · 72 שעות מרגע ההפעלה</span><i><b style={{ width: '0%' }} /></i></div>
      </div>
      {plan !== 'free' && <Banner tone="info">בחרתם בחבילה <b>{p.name}</b>. את התשלום משלימים בדשבורד, כשמפעילים את הקמפיין.</Banner>}
      <div className="wz__done-acts">
        <Btn variant="wa" size="lg" block href={waHref(share)}><Share2 /> שליחה ב-WhatsApp</Btn>
        <Btn variant="dark" size="lg" block href={link.dashboard(id)}><LayoutDashboard /> כניסה לניהול הקמפיין</Btn>
        <a className="wz__link" href={link.campaign(saved)}>צפייה בדף הקמפיין</a>
      </div>
      <Badge tone="demo">מצב הדגמה · הנתונים נשמרים רק בדפדפן הזה</Badge>
    </div>
  )
}
