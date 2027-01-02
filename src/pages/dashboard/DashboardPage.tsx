import { keepLook } from '../../lib/savedLook'
import { raffleDrawsFor } from '../../api/raffleDraws'
import { hasPlan, parseRules } from '../../domain/rafflePlan'
import { timeLeft } from '../../lib/timeLeft'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AvatarsOn } from '../../features/quiz/avatars' // the manager always sees animals, never letters or blank circles
import { ProfileMenu } from '../../components/app/ProfileMenu'
import { ArrowRight, BarChart3, Bell, Brush, Eye, FolderOpen, Gamepad2, HelpCircle, LayoutGrid, ListChecks, Lock, MoreHorizontal, Palette, RefreshCw, SearchX, Share2, Sparkles, Users, Tv } from 'lucide-react'
import { quizFor } from '../../api/quiz'
import { api, RejectedError } from '../../api'
import { errorText } from '../../lib/errors'
import type { Campaign } from '../../domain/app'
import { STATE_LABEL } from '../../domain/app'
import { planById } from '../../config/plans'
import { AppBar } from '../../components/app/common'
import { WordMark } from '../../components/ui/Logo'
import { SkipLink } from '../../components/ui/a11y'
import { Tour } from '../../components/app/Tour'
import { UpgradeModal } from '../../components/app/Billing'
import { Badge, Banner, Btn, DemoBadge, IconBtn, Modal, NetPill, Skel, StateScreen, Tabs, copyText, num, useOnline, useToast, waHref, LoadingNote } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { Qr } from '../../components/app/Qr'
import { useAsync } from '../../lib/useAsync'
import { Ctx, canBuy, canExtend, fmtDate, hoursLeft, isExample } from './ctx'
import { ExtendModal, PaidDays, dayCount } from './parts/RunLength'
import { useQuietRefresh } from '../../lib/useQuietRefresh'
import { revalidateSnapshots } from '../../api/live/snapshotFreshness'
import type { DashCtx, UpgradeReason } from './ctx'
import { Overview } from './tabs/Overview'
import { TasksTab } from './tabs/Tasks'
// ws-infra (perf): the less-visited tabs load on first open (Overview and Tasks stay in the dashboard chunk).
const PeopleTab = lazy(() => import('./tabs/People').then((m) => ({ default: m.PeopleTab })))
const FeaturesTab = lazy(() => import('./tabs/Features').then((m) => ({ default: m.FeaturesTab })))
const SettingsTab = lazy(() => import('./tabs/Settings').then((m) => ({ default: m.SettingsTab })))
const StudioTab = lazy(() => import('./studio/StudioTab').then((m) => ({ default: m.StudioTab })))
const InsightsTab = lazy(() => import('../../features/ops/InsightsTab').then((m) => ({ default: m.InsightsTab }))) // ws-ops
const QuizTab = lazy(() => import('../../features/quiz/QuizTab').then((m) => ({ default: m.QuizTab }))) // GiveMitz Live
// every tab's code is fetched in the background once the dashboard is up, so a tab switch never shows a loading flash
const CampaignPreview = lazy(() => import('./parts/Preview').then((m) => ({ default: m.CampaignPreview })))
const preloadTabs = () => { void import('./tabs/People'); void import('./tabs/Features'); void import('./tabs/Settings'); void import('./studio/StudioTab'); void import('../../features/ops/InsightsTab'); void import('../../features/quiz/QuizTab'); void import('../../features/mcp/ClaudeDrafts') }
const ClaudeDrafts = lazy(() => import('../../features/mcp/ClaudeDrafts').then((m) => ({ default: m.ClaudeDrafts }))) // ws-mcp
import './dashboard.css'
import { useOwnerSnapshot } from './ownerSnapshot'
import { useFocusAboveBar } from '../../lib/focusAboveBar'

/** One list of destinations: the desktop side menu, the tablet tabs and the phone bar are all built from it. */
const NAV = [
  { id: 'overview', label: 'סקירה', icon: LayoutGrid },
  { id: 'tasks', label: 'משימות ודיווחים', short: 'משימות', icon: ListChecks },
  { id: 'people', label: 'משתתפים וקבוצות', short: 'משתתפים', icon: Users },
  { id: 'insights', label: 'נתונים ואוטומציות', short: 'נתונים', icon: BarChart3 },
  { id: 'features', label: 'תוספות', icon: Sparkles },
  { id: 'quiz', label: 'חידונים חיים', icon: Gamepad2 },
  { id: 'studio', label: 'סטודיו ופליירים', icon: Brush },
  { id: 'settings', label: 'עיצוב והגדרות', icon: Palette },
] as const
/** On a phone four stay in the bar, large enough to read and tap; the rest wait behind "עוד". */
const PHONE_BAR: readonly string[] = ['overview', 'tasks', 'people', 'insights']
type TabId = 'overview' | 'tasks' | 'people' | 'insights' | 'features' | 'quiz' | 'studio' | 'settings'
const TABS: TabId[] = ['overview', 'tasks', 'people', 'insights', 'features', 'quiz', 'studio', 'settings']
const TOUR_KEY = 'givemitz:dash-tour'

const tourSteps = [
  { id: 'tabs', t: 'הכול בתפריט אחד', d: 'סקירה, משימות ודיווחים, משתתפים, נתונים ואוטומציות, תוספות, חידונים חיים, סטודיו לפליירים והגדרות. כל מה שצריך לניהול הקמפיין נמצא כאן.' },
  { id: 'share', t: 'שתפו את הקישור', d: 'שולחים את הקישור בקבוצת WhatsApp, ומי שנכנס מצטרף. בלי הרשמה ובלי סיסמה.' },
  { id: 'stats', t: 'המספרים החשובים', d: 'משתתפים מתוך המכסה, נקודות מאושרות ודיווחים. רק דיווח מאושר נספר.' },
  { id: 'pending', t: 'דיווחים שמחכים לכם', d: 'משימות עם אישור ידני מגיעות לכאן. מאשרים בלחיצה, או כמה יחד.' },
  { id: 'status', t: 'הפעלה וחבילה', d: 'הזכאות מתחילה רק כשמפעילים. מכאן גם משדרגים, בלי לשנות קישור ובלי לאבד נתונים.' },
]

/** The name may only be the start of an email ("snif.haifa"): then a plain hello is nicer. */
const helloName = (n?: string) => (n && !/[\d._@+-]/.test(n) ? `, ${n}` : '')

export function DashboardPage({ id, tab }: { id?: string; tab?: string }) {
  const acc = useAsync(() => api.auth.current(), [])
  if (acc.loading) return <ShellSkeleton />
  if (!acc.data) return <StateScreen icon={<Lock />} color="sky" title="אין לכם הרשאה לדף הזה" actions={<><Btn variant="dark" href="#/login">התחברות</Btn><Btn variant="ghost" href="#">לדף הבית</Btn></>}>ניהול קמפיין פתוח רק למארגנים שלו. התחברו עם החשבון שפתח את הקמפיין.</StateScreen>
  if (!id) { window.location.replace('#/campaigns'); return null }
  return <Dashboard key={id} id={id} acc={acc.data} tab={(TABS.includes(tab as TabId) ? tab : 'overview') as TabId} />
}

function Dashboard({ id, tab, acc }: { id: string; tab: TabId; acc: { name: string; email: string } | null }) {
  const toast = useToast()
  const online = useOnline()
  const camp = useAsync(() => api.campaigns.get(id), [id])
  // Only asked when the owner load failed (one extra read in that case only).
  const ownerMissing = !camp.loading && (!!camp.error || !camp.data)
  const staff = useAsync(() => (api.mode === 'live' && ownerMissing ? api.team.mine().catch(() => []) : Promise.resolve([])), [id, ownerMissing])
  const staffOf = !!staff.data?.some((x) => x.id === id)
  const reports = useAsync(() => api.reports.list(id), [id])
  const snap = useOwnerSnapshot(api.snapshot, id, camp.data)
  const people = useAsync(() => api.participants(id), [id])
  // an open dashboard stays current: new reports and the published numbers, once a minute and on coming back to the tab. Only while
  // the campaign runs, since each round is a call to the server.
  useQuietRefresh([reports.refresh, camp.refresh, people.refresh, () => { revalidateSnapshots(5_000); snap.refresh() }], 60_000, api.mode === 'live' && camp.data?.state === 'active')
  const [up, setUp] = useState<UpgradeReason | null>(null)
  const [ext, setExt] = useState(false)
  const [goDays, setGoDays] = useState<number | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareG, setShareG] = useState('')
  const [confirmGo, setConfirmGo] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tour, setTour] = useState(false)
  const [more, setMore] = useState(false)

  const c = camp.data
  useEffect(() => { if (c) { try { setTour(!localStorage.getItem(TOUR_KEY)) } catch { /* ignore */ } } }, [c?.id])
  useEffect(() => { const t = setTimeout(preloadTabs, 300); return () => clearTimeout(t) }, [])
  useFocusAboveBar('.dsh__bnav')
  const [peek, setPeek] = useState(false)
  useEffect(() => { window.scrollTo(0, 0) }, [tab]) // a tab switch starts at the top: no jump from the old scroll position
  const closeTour = useCallback(() => { try { localStorage.setItem(TOUR_KEY, '1') } catch { /* ignore */ } setTour(false) }, [])

  if (camp.loading && !c) return <ShellSkeleton />
  if (camp.error || !c) {
    // A team member opening the owner dashboard link is sent to the team view, which the server scopes for them.
    if (staffOf) return <StateScreen icon={<SearchX />} color="sky" title="אתם בצוות של הקמפיין הזה" actions={<Btn variant="dark" href={`#/staff/${id}`}>לתצוגת הצוות</Btn>}>הדשבורד המלא פתוח רק לבעלים. בתצוגת הצוות רואים את הנתונים ומאשרים דיווחים לפי ההרשאות שקיבלתם.</StateScreen>
    if (camp.error) return <StateScreen alert icon={<RefreshCw />} color="coral" title="משהו השתבש בטעינה" actions={<Btn variant="dark" onClick={camp.reload}>לנסות שוב</Btn>}>לא הצלחנו להתחבר. בדקו את האינטרנט ונסו שוב.</StateScreen>
    return <StateScreen icon={<SearchX />} title="הקמפיין לא נמצא" actions={<Btn variant="dark" href="#/campaigns">לקמפיינים שלי</Btn>}>ייתכן שהקישור שגוי, או שהקמפיין שייך לחשבון אחר.</StateScreen>
  }

  const setC = (x: Campaign) => camp.set(x)
  const early = c.state === 'draft' || c.state === 'ready' // not switched on: its page is not open yet, so a preview instead
  const save: DashCtx['save'] = async (patch, msg = 'נשמר') => {
    try {
      const x = await api.campaigns.update(c.id, patch)
      setC(x)
      // the shared public page follows within minutes; whoever saved sees it there at once
      if (['name', 'description', 'template', 'coverUrl', 'logoUrl', 'rules'].some((k) => k in patch)) keepLook(x.id, { name: x.name, description: x.description ?? '', template: x.template, coverUrl: x.coverUrl ?? '', logoUrl: x.logoUrl ?? '', rules: x.rules ?? '' })
      toast(msg)
    } catch (x) {
      toast(errorText(x), 'err')
      // A save is several server writes; after a failure show what the server actually has, not the local guess.
      camp.reload()
    }
  }
  const pending = (reports.data ?? []).filter((r) => r.status === 'pending').length
  const go = (t: string) => { window.location.hash = to(t) }
  const to = (t: string) => link.dashboard(c.id, t === 'overview' ? undefined : t)
  const nav = NAV.filter((x) => x.id !== 'quiz' || !!quizFor(c) || tab === 'quiz') // the quiz is a column of its own, not an add-on
  const shareGroup = c.groups.find((g) => g.id === shareG)
  const url = link.shareUrl(c.slug, shareGroup?.id)
  const ctx: DashCtx = { c, setC, refresh: camp.reload, save, reports, snap, people, upgrade: setUp, extend: () => setExt(true), share: () => { try { localStorage.setItem(`givemitz:shared:${c.id}`, '1') } catch { /* ignore */ } setShareOpen(true) }, go }

  const hl = hoursLeft(c)
  // a two-day campaign is not "about to end" the minute it starts: the reminder waits for its last third (and never before two days)
  const { activatedAt: ranFrom, expiresAt: ranTo } = c.entitlement
  const nagUnder = ranFrom && ranTo ? Math.min(48, (Date.parse(ranTo) - Date.parse(ranFrom)) / 36e5 / 3) : 48
  const participants = Math.max(people.data?.length ?? 0, isExample(c) ? snap.data?.participants ?? 0 : 0)
  const max = c.entitlement.maxParticipants
  const credit = c.entitlement.paidPending
  const goPlan = credit ? planById(credit.plan) : null
  const longer = canExtend(c)
  // the length the owner chose in the settings, once it is longer than a free campaign can be; else all of the package
  const days = goDays ?? (c.durationHours > 72 ? Math.min(30, Math.round(c.durationHours / 24)) : 30)
  // an approved raffle fixed the dates of a campaign that already runs: the package only adds places
  const keepsDates = !!c.entitlement.datesFixed && c.state === 'active'
  // Owner's rule (13.12, R69): a paid purchase never expires; it activates whenever the organiser likes.
  const activate = async () => { setBusy(true); try { setC(await api.campaigns.setState(c.id, 'active', credit && !keepsDates ? { days } : undefined)); toast('הקמפיין פעיל! 🎉') } catch (x) { toast(errorText(x), 'err'); if (x instanceof RejectedError && x.code === 'PAYMENT_REQUIRED') setUp('upgrade') } finally { setBusy(false); setConfirmGo(false) } }

  return (
    <Ctx.Provider value={ctx}><AvatarsOn.Provider value={true}>
      <div className="dsh">
        <SkipLink />
        <aside className="dsh__side" aria-label="תפריט ניהול">
          <a href="#/campaigns" className="dsh__slogo" aria-label="GiveMitz, הקמפיינים שלי"><WordMark /></a>
          <div className="dsh__scamp">
            <small>הקמפיין</small>
            <b>{c.name}</b>
            <Badge tone={c.state === 'active' ? 'spark' : c.state === 'ready' ? 'sun' : c.state === 'cancelled' ? 'coral' : 'ink'} live={c.state === 'active'}>{STATE_LABEL[c.state]}</Badge>
          </div>
          <nav className="dsh__snav" data-tour="tabs">
            {nav.map(({ id, label, icon: I }) => (
              <a key={id} href={to(id)} aria-current={tab === id ? 'page' : undefined}><I />{label}{id === 'tasks' && pending > 0 && <i className="num">{pending}</i>}</a>
            ))}
          </nav>
          <div className="dsh__sfoot">
            {early ? <button onClick={() => setPeek(true)}><Eye /> תצוגה מקדימה</button> : <a href={link.campaign(c.slug)}><Eye /> צפייה בדף הקמפיין</a>}
            <a href="#/campaigns"><FolderOpen /> הקמפיינים שלי</a>
            <button onClick={() => setTour(true)}><HelpCircle /> צריכים עזרה?</button>
          </div>
        </aside>
        <div className="dsh__body">
        <AppBar skip={false} home="#/campaigns" center={<span className="dsh__crumb"><a href="#/campaigns"><ArrowRight size={16} /> הקמפיינים שלי</a></span>}>
          <IconBtn label="סיור היכרות" onClick={() => setTour(true)}><HelpCircle /></IconBtn>
          {early ? <Btn size="sm" variant="ghost" onClick={() => setPeek(true)} aria-label="תצוגה מקדימה"><Eye /> <span className="dsh__hide-s">תצוגה מקדימה</span></Btn> : <Btn size="sm" variant="ghost" href={link.campaign(c.slug)} aria-label="צפייה בדף הקמפיין"><Eye /> <span className="dsh__hide-s">צפייה בדף</span></Btn>}
          <span data-tour="share"><Btn size="sm" variant="primary" onClick={ctx.share} aria-label="שיתוף"><Share2 /> <span className="dsh__hide-xs">שיתוף</span></Btn></span>
          {acc && <span className="dsh__pm-s"><ProfileMenu name={acc.name} email={acc.email} /></span>}
        </AppBar>

        <main className="container dsh__wrap" id="main">
          <div className="dsh__top">
            <header className="dsh__head">
              <div className="dsh__title">
                {tab === 'overview' && <p className="dsh__hello">שלום{helloName(acc?.name)} 👋</p>}
                <h1>{c.name}</h1>
                <span className="ui-row"><Badge tone={c.state === 'active' ? 'spark' : c.state === 'ready' ? 'sun' : c.state === 'cancelled' ? 'coral' : 'ink'} live={c.state === 'active'}>{STATE_LABEL[c.state]}</Badge><Badge>{planById(c.entitlement.plan).name}</Badge>{isExample(c) && <DemoBadge>קמפיין לדוגמה</DemoBadge>}</span>
              </div>
            </header>
            <div className="dsh__topend">
              <button className="dsh__bell" aria-label={pending ? `דיווחים ממתינים: ${pending}` : 'אין התראות'} onClick={() => go('tasks?v=reports')}><Bell />{pending > 0 && <i className="num">{pending}</i>}</button>
              {early ? <Btn variant="ghost" onClick={() => setPeek(true)}><Eye /> תצוגה מקדימה</Btn> : <Btn variant="ghost" href={link.campaign(c.slug)}><Eye /> צפייה בדף</Btn>}
              <span data-tour="share"><Btn variant="primary" onClick={ctx.share}><Share2 /> שיתוף הקמפיין</Btn></span>
              {acc && <ProfileMenu name={acc.name} email={acc.email} />}
            </div>
          </div>

          <div className="dsh__tabs" data-tour="tabs">
            <Tabs label="אזורי ניהול" value={tab} items={nav.map(({ id, label, icon: I }) => ({ id: id as TabId, label, icon: <I />, href: to(id), count: id === 'tasks' ? pending : undefined }))} />
          </div>

          <div className="dsh__banners">
            {isExample(c) && tab === 'overview' && <Banner tone="demo">זה קמפיין לדוגמה: המשתתפים והדיווחים בו לדוגמה. אפשר לנסות הכול, לאשר, לתת בונוס ולשנות, בלי שזה משפיע על משהו אמיתי.</Banner>}
            {credit && <Banner tone="info" action={<Btn size="sm" variant="dark" onClick={() => setConfirmGo(true)}>הפעלה</Btn>}><b>חבילת {planById(credit.plan).name} שולמה.</b> אפשר להפעיל מתי שתרצו, בלי תאריך אחרון. 30 ימי הפעילות מתחילים רק מההפעלה.</Banner>}
            {(c.state === 'ready' || c.state === 'draft') && !credit && tab !== 'overview' && <Banner tone="info" action={<Btn size="sm" variant="dark" onClick={() => setConfirmGo(true)}>הפעלת הקמפיין</Btn>}><b>הקמפיין מוכן.</b> הזכאות ({planById(c.entitlement.plan).name}) מתחילה לרוץ רק מרגע ההפעלה.</Banner>}
            {c.state === 'active' && longer && hl !== null && hl < nagUnder && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => setExt(true)}>הארכה</Btn>}>הקמפיין מסתיים בעוד <b>{timeLeft(hl)}</b>. החבילה שלכם בתוקף עד {fmtDate(c.entitlement.deadlineAt)}, ואפשר להאריך בלי תשלום.</Banner>}
            {c.state === 'active' && !longer && !c.entitlement.datesFixed && hl !== null && hl < nagUnder && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => setUp('expiring')}>הארכה</Btn>}>הזכאות מסתיימת בעוד <b>{timeLeft(hl)}</b>. אחר כך הקמפיין יעבור לתצוגת תוצאות.</Banner>}
            {c.state === 'results' && !credit && longer && <Banner tone="info" action={<Btn size="sm" variant="dark" onClick={() => setExt(true)}>להמשיך את הקמפיין</Btn>}><b>הקמפיין הסתיים, והחבילה שלכם עדיין בתוקף.</b> אפשר להמשיך אותו עד {fmtDate(c.entitlement.deadlineAt)}, בלי תשלום נוסף.</Banner>}
            {c.state === 'results' && !credit && !longer && c.entitlement.datesFixed && <Banner tone="info"><b>הקמפיין הסתיים.</b> יש בו הגרלה שאושרה, ולכן התאריכים קבועים. אי אפשר להאריך אותו; כדי להמשיך משכפלים אותו לקמפיין חדש.</Banner>}
            {c.state === 'results' && !credit && !longer && !c.entitlement.datesFixed && canBuy(c) && <Banner tone="info" action={<Btn size="sm" variant="dark" onClick={() => setUp('expired')}>רכישת תקופה נוספת</Btn>}><b>הזכאות הסתיימה.</b> הקמפיין מוצג כתוצאות. כל הנתונים שמורים, ואפשר להחזיר אותו לפעילות.</Banner>}
            {c.state === 'cancelled' && <Banner tone="danger">הקמפיין בוטל. הדף הציבורי מציג הודעה שהקמפיין לא פעיל.</Banner>}
            {c.state === 'active' && !isExample(c) && participants >= max && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => setUp('limit')}>שדרוג</Btn>}>הגעתם ל-<span className="num">{max}</span> משתתפים, המקסימום בחבילה. משתתפים חדשים לא יוכלו להצטרף עד שדרוג.</Banner>}
            {c.state === 'active' && !isExample(c) && participants < max && participants >= max * 0.8 && <Banner tone="info" action={<Btn size="sm" variant="ghost" onClick={() => setUp('limit')}>לחבילות</Btn>}>עוד <span className="num">{max - participants}</span> מקומות פנויים בחבילה.</Banner>}
          </div>

          <div className="dsh__main">
            {(tab === 'insights' || tab === 'settings') && <h2 className="sr-only">{tab === 'insights' ? 'נתונים ואוטומציות' : 'עיצוב והגדרות'}</h2>}
            <Suspense fallback={<Skel h={320} />}>{/* ws-infra: lazy tabs */}
            {tab === 'overview' && <Overview participants={participants} onActivate={() => setConfirmGo(true)} />}
            {tab === 'overview' && <ClaudeDrafts campaign={c} />}{/* ws-mcp: drafts Claude prepared, below the overview so the numbers lead */}
            {tab === 'tasks' && <TasksTab />}
            {tab === 'people' && <PeopleTab />}
            {tab === 'insights' && <InsightsTab />}
            {tab === 'features' && <FeaturesTab />}
            {tab === 'quiz' && <QuizTab c={c} />}
            {tab === 'studio' && <StudioTab />}
            {tab === 'settings' && <SettingsTab onActivate={() => setConfirmGo(true)} />}
            </Suspense>
          </div>
        </main>
        </div>

        <nav className="dsh__bnav" aria-label="ניווט ראשי">
          {nav.filter((x) => PHONE_BAR.includes(x.id)).map(({ id, label, icon: I, ...x }) => (
            <a key={id} href={to(id)} aria-current={tab === id ? 'page' : undefined}>
              <span><I />{id === 'tasks' && pending > 0 && <i className="num">{pending}</i>}</span>{'short' in x ? x.short : label}
            </a>
          ))}
          <button type="button" aria-haspopup="dialog" aria-expanded={more} className={PHONE_BAR.includes(tab) ? '' : 'is-on'} onClick={() => setMore(true)}><span><MoreHorizontal /></span>{PHONE_BAR.includes(tab) ? 'עוד' : nav.find((x) => x.id === tab)?.label.split(' ')[0] ?? 'עוד'}</button>
        </nav>
        <Modal open={more} onClose={() => setMore(false)} title="עוד בקמפיין">
          <div className="dsh__more">
            {nav.filter((x) => !PHONE_BAR.includes(x.id)).map(({ id, label, icon: I }) => <a key={id} href={to(id)} aria-current={tab === id ? 'page' : undefined} onClick={() => setMore(false)}><I />{label}</a>)}
            {early ? <button type="button" onClick={() => { setMore(false); setPeek(true) }}><Eye />תצוגה מקדימה</button> : <a href={link.campaign(c.slug)}><Eye />צפייה בדף הקמפיין</a>}
            <a href="#/campaigns"><FolderOpen />הקמפיינים שלי</a>
            <button type="button" onClick={() => { setMore(false); setTour(true) }}><HelpCircle />צריכים עזרה?</button>
          </div>
        </Modal>
        <NetPill online={online} />

        <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="שיתוף הקמפיין" sub="מי שנכנס לקישור רואה את הקמפיין מיד. כדי לדווח הוא בוחר שם, בלי סיסמה.">
          <div className="ui-stack">
            {c.groups.length > 0 && (
              <label className="ui-field"><span className="ui-field__label">קישור ל</span>
                <select className="ui-input ui-select" value={shareG} onChange={(e) => setShareG(e.target.value)}>
                  <option value="">כל הקמפיין</option>
                  {c.groups.map((g) => <option key={g.id} value={g.id}>קבוצה: {g.name}</option>)}
                </select>
                {shareGroup && <span className="ui-field__hint">מי שנכנס מהקישור הזה מצטרף ישר ל{shareGroup.name}.</span>}
              </label>
            )}
            <div className="dsh__link"><code dir="ltr">{url}</code><Btn size="sm" variant="dark" onClick={async () => toast((await copyText(url)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', 'ok')}>העתקה</Btn></div>
            <Btn variant="wa" size="lg" block href={waHref(shareGroup ? `הצטרפו ל${shareGroup.name} בקמפיין "${c.name}" 🙌\n${url}` : `הצטרפו לקמפיין "${c.name}" 🙌\n${url}`)}><Share2 /> שליחה ב-WhatsApp</Btn>
            <Qr value={url} label={shareGroup ? `קוד QR לקבוצה ${shareGroup.name}` : `קוד QR לקמפיין ${c.name}`} fileName={shareGroup ? `givemitz-${c.slug}-${shareGroup.id.slice(0, 8)}` : `givemitz-${c.slug}`} />
            <p className="ui-field__hint">ה-QR נוצר במכשיר שלכם. אפשר להדפיס אותו על דף או להציג על מסך, ומי שסורק מגיע ישר לקמפיין.</p>
            <a className="dsh__tv" href={link.screen(c.slug)} target="_blank" rel="noopener"><Tv /> <span><b>מסך גדול לאירוע</b><small>מרוץ הקבוצות, היעד ו-QR להצטרפות, מתעדכן לבד. ובסוף האירוע: טקס סיום. פותחים על מקרן או טלוויזיה.</small></span></a>
            {early && <Banner tone="warn">הקמפיין עוד לא הופעל, ומי שייכנס עכשיו לקישור יראה "אין כאן קמפיין פעיל כרגע". הפעילו קודם, ואז שלחו.</Banner>}
          </div>
        </Modal>

        <Modal open={confirmGo} onClose={() => setConfirmGo(false)} title="להפעיל את הקמפיין?" sub={goPlan && keepsDates ? <>חבילת {goPlan.name} מוסיפה מקומות עכשיו, עד <span className="num">{num(goPlan.participants ?? 0)}</span> משתתפים. בגלל ההגרלה שאושרה, תאריך הסיום לא משתנה.</> : goPlan ? <>מרגע ההפעלה מתחילים 30 ימי חבילת {goPlan.name}, עד <span className="num">{num(goPlan.participants ?? 0)}</span> משתתפים. אי אפשר לעצור את השעון אחרי ההפעלה.</> : <>הקמפיין יימשך {dayCount(Math.max(1, Math.round(Math.min(c.durationHours || 72, 72) / 24)))}, עד <span className="num">{num(max)}</span> משתתפים. אי אפשר לעצור את השעון אחרי ההפעלה.</>}
          foot={<><Btn variant="ghost" onClick={() => setConfirmGo(false)}>עוד לא</Btn><Btn variant="dark" busy={busy} onClick={activate}>כן, להפעיל</Btn></>}>
          {early && Date.parse(c.startsAt) > Date.now() + 36e5 && <Banner tone="warn">בהגדרות נקבעה התחלה ב-{fmtDate(c.startsAt)}, אבל ההפעלה מתחילה את הקמפיין <b>מיד</b>. כדי להתחיל בתאריך הזה, חזרו לכאן והפעילו אז.</Banner>}
          {credit && !keepsDates && c.durationHours <= 72 && <p className="ui-field__hint">בהגדרות נבחרו {dayCount(Math.round(c.durationHours / 24))}. החבילה מאפשרת עד 30 ימים, ואפשר לבחור כאן.</p>}
          {early && <RaffleFirst c={c} go={() => { setConfirmGo(false); go('features') }} />}
          {credit && !keepsDates ? <PaidDays value={days} onChange={setGoDays} /> : null}
        </Modal>
        {ext && longer && <ExtendModal c={c} onClose={() => setExt(false)} onDone={setC} />}

        {peek && <Modal open onClose={() => setPeek(false)} title="כך ייראה הדף" sub="הקמפיין עוד לא הופעל והזמן לא מתחיל. השמות והמספרים כאן לדוגמה." width={460}><Suspense fallback={<div className="dpv" />}><CampaignPreview c={c} /></Suspense></Modal>}
        {up && <UpgradeModal open c={c} reason={up} onClose={() => setUp(null)} onDone={(x) => { setC(x); people.reload() }} />}
        {tour && <Tour steps={tourSteps} onClose={closeTour} />}
      </div>
    </AvatarsOn.Provider></Ctx.Provider>
  )
}

export function ShellSkeleton() {
  return (
    <div className="dsh is-waiting" aria-busy="true" aria-label="טוען">
      <AppBar />
      <div className="container dsh__wrap">
        <div className="dsh__head"><Skel w={260} h={36} /></div>
        <Skel h={46} />
        <div className="ui-grid-4" style={{ marginTop: 8 }}>{[0, 1, 2, 3].map((i) => <div key={i} className="ui-card"><Skel w={60} h={28} /><div style={{ height: 8 }} /><Skel w={90} h={14} /></div>)}</div>
        <div className="ui-card"><Skel h={140} r={12} /></div>
        <LoadingNote>טוען את הדשבורד…</LoadingNote>{/* C4 */}
      </div>
    </div>
  )
}

/** Switching on closes the door for a raffle whose rules were not approved yet: said before, not found out after. */
function RaffleFirst({ c, go }: { c: Campaign; go: () => void }) {
  const [wait, setWait] = useState(false)
  useEffect(() => {
    const x = raffleDrawsFor(c)
    if (!x || !hasPlan(parseRules(c.rules))) return
    let on = true
    x.review(c.id).then((r) => { if (on) setWait(!r.approval) }, () => { /* the raffle page says it too */ })
    return () => { on = false }
  }, [c])
  if (!wait) return null
  return <Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={go}>להגרלה</Btn>}><b>ההגרלה עוד לא אושרה.</b> אם תפעילו עכשיו, לא תהיה הגרלה בקמפיין הזה, ואי אפשר להוסיף אותה אחר כך. כדאי לחכות לאישור התקנון.</Banner>
}
