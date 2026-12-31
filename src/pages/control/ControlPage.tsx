/**
 * Control: the platform operator console (separate from campaign dashboards).
 * Access is decided by the server only: an operator account on every call, and an aal2 (MFA) session when that account has a second step.
 * Every write asks for a reason, which the server stores in the operator audit log.
 */
import { useEffect, useState } from 'react'
import { Activity, Building2, Coins, Eye, KeyRound, LayoutGrid, Megaphone, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { api, type ControlAccount, type ControlCampaignDetail, type MfaState } from '../../api'
import { planById } from '../../config/plans'
import { ForbiddenError } from '../../api/contracts'
import { errorText } from '../../lib/errors'
import { useAsync } from '../../lib/useAsync'
import { AppBar } from '../../components/app/common'
import { Badge, Banner, Btn, Empty, Modal, Skel, StateScreen, SubTabs, Tabs, num, useToast, BackLink } from '../../components/ui/kit'
import './control.css'
import { ADMIN_TABS, AdminTab, CustomerModal, type AdminTabId } from './admin/AdminTabs' // ws-commerce
import { ControlHome, CAMPAIGN_STATUS_HE, type Top } from './ControlHome'
import { CampaignView } from './CampaignView'
import { KindDefaults } from './KindDefaults'
import { operatorView } from '../../api/operatorView'
import { SensitiveProvider, useSensitive } from './admin/Sensitive' // ws-commerce
import { addDay, dayEndIso, localDay } from '../../lib/localDay'
import { operatorRaffle } from '../../api/raffleDraws'
import { RaffleReviewSection } from './RaffleReview'

const shekel = (agorot: number) => `₪${num(Math.round(agorot / 100))}`
const PLAN_HE: Record<string, string> = { free: 'חינם', regular: 'רגילה', extended: 'מורחבת' }
const STATUS_HE = CAMPAIGN_STATUS_HE

/** An instant as the browser's own date field writes it (its max is local time, not UTC). */
const localInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) }

export function ControlPage() {
  const acc = useAsync(() => api.auth.current(), [])
  const [mfa, setMfa] = useState<MfaState | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { if (acc.data && api.mode === 'live') api.control.mfaState().then(setMfa, (x) => setErr(errorText(x))) }, [acc.data])

  // ws-commerce: the demo build shows the R60 console over this browser's demo data, clearly marked as a demo.
  if (api.mode !== 'live') return api.admin?.available() ? <Console /> : <StateScreen icon={<ShieldAlert />} title="ממשק המפעיל" actions={<Btn variant="dark" href="#">לדף הבית</Btn>}>ממשק המפעיל עובד רק מול השרת האמיתי, לא בהדגמה.</StateScreen>
  if (acc.loading) return <div className="ctl" aria-busy="true" />
  if (!acc.data) return <StateScreen icon={<KeyRound />} color="sky" title="כניסת מפעיל" actions={<Btn variant="dark" onClick={() => { try { sessionStorage.setItem('gm:after-login', '#/control') } catch { /* ignore */ } location.hash = '#/login' }}>התחברות</Btn>}>התחברו עם חשבון המפעיל. אחרי ההתחברות נבקש קוד אימות דו-שלבי.</StateScreen>
  if (err) return <StateScreen alert icon={<ShieldAlert />} color="coral" title="לא הצלחנו לבדוק את האימות" actions={<Btn onClick={() => location.reload()}><RefreshCw /> לנסות שוב</Btn>}>{err}</StateScreen>
  if (!mfa) return <div className="ctl" aria-busy="true" />
  if (mfa.status !== 'ok') return <MfaGate state={mfa} onDone={() => setMfa({ status: 'ok' })} />
  return (
    <OperatorOnly>
      <Console />
      {mfa.optional && <p className="container ctl__opt"><Btn size="sm" variant="ghost" onClick={() => setMfa({ status: 'enroll' })}><ShieldCheck /> להוסיף אימות דו-שלבי (רשות)</Btn></p>}
    </OperatorOnly>
  )
}

function MfaGate({ state, onDone }: { state: Exclude<MfaState, { status: 'ok' }>; onDone: () => void }) {
  const [enr, setEnr] = useState<{ factorId: string; qrSvg: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const factorId = state.status === 'verify' ? state.factorId : enr?.factorId
  const start = async () => { setBusy(true); setErr(''); try { setEnr(await api.control.enrollMfa()) } catch (x) { setErr(errorText(x)) } finally { setBusy(false) } }
  const verify = async (e: React.FormEvent) => {
    e.preventDefault(); if (!factorId) return
    setBusy(true); setErr('')
    try { await api.control.verifyMfa(factorId, code.trim()); setEnr(null); onDone() } catch (x) { setErr(errorText(x)); setCode('') } finally { setBusy(false) }
  }
  return (
    <div className="ctl ctl--gate">
      <AppBar />
      <main className="container ctl__gate ui-card ui-stack">
        <h1><ShieldCheck /> אימות דו-שלבי</h1>
        {state.status === 'enroll' && !enr ? (
          <>
            <p>אחרי ההגדרה, הכניסה לניהול תבקש גם קוד מאפליקציית אימות (Google Authenticator, Microsoft Authenticator וכדומה). כך גם מי שיודע את הסיסמה לא ייכנס.</p>
            <Btn variant="dark" busy={busy} onClick={start}>הגדרת אפליקציית אימות</Btn>
          </>
        ) : (
          <form className="ui-stack" onSubmit={verify}>
            {enr && (
              <div className="ctl__qr">
                <img src={`data:image/svg+xml;utf-8,${encodeURIComponent(enr.qrSvg)}`} alt="קוד QR להוספה לאפליקציית האימות" width={200} height={200} />
                <div><p>סרקו את הקוד באפליקציית האימות. אי אפשר לסרוק? הקלידו את המפתח:</p><code dir="ltr" className="ctl__secret">{enr.secret}</code><p className="ui-field__hint">המפתח מוצג רק עכשיו ולא נשמר באתר.</p></div>
              </div>
            )}
            <label className="ui-field"><span className="ui-field__label">הקוד מהאפליקציה</span>
              <input className="ui-input ui-input--ltr ctl__code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
            </label>
            <Btn type="submit" variant="dark" busy={busy} disabled={code.length !== 6}>אימות</Btn>
          </form>
        )}
        {err && <Banner tone="danger">{err}</Banner>}
      </main>
    </div>
  )
}

type Tab = 'overview' | 'accounts' | 'campaigns' | 'prices' | 'kinds' | AdminTabId
const TOPS: { id: Top; label: string }[] = [{ id: 'home', label: 'בית' }, { id: 'customers', label: 'לקוחות' }, { id: 'money', label: 'כסף' }, { id: 'service', label: 'שירות' }, { id: 'system', label: 'מערכת' }]
/** Second level of each area. 'campaigns' and 'accounts' are the live control routes (no demo for them). */
const SUBS: Record<Exclude<Top, 'home'>, { id: Tab; label: string; live?: true }[]> = {
  customers: [{ id: 'customers', label: 'לקוחות' }, { id: 'campaigns', label: 'קמפיינים', live: true }, { id: 'accounts', label: 'השעיית חשבון', live: true }],
  money: [{ id: 'purchases', label: 'רכישות ותשלומים' }, { id: 'offers', label: 'הטבות ומחירים' }],
  service: [{ id: 'support', label: 'פניות' }, { id: 'status', label: 'מצב השירות' }],
  system: [{ id: 'system', label: 'מערכת' }, { id: 'anomalies', label: 'חריגות שימוש' }, { id: 'audit', label: 'יומן פעולות' }, { id: 'kinds', label: 'ברירות מחדל', live: true }],
}
/** Signed in and verified, but not an operator: say it once, instead of a console where every box is refused. */
function OperatorOnly({ children }: { children: React.ReactNode }) {
  const gate = useAsync(() => (api.admin?.available() ? api.admin.capabilities().then(() => { try { localStorage.setItem('givemitz:operator', '1'); sessionStorage.setItem('givemitz:operator', '1') } catch { /* no link in the menu */ } return 'ok' as const }, (e) => (e instanceof ForbiddenError ? 'no' as const : 'ok' as const)) : Promise.resolve('ok' as const)), [])
  if (gate.data === 'no') return <StateScreen icon={<ShieldAlert />} color="coral" title="החשבון הזה אינו חשבון מפעיל" actions={<Btn variant="dark" href="#/campaigns">הקמפיינים שלי</Btn>}>הממשק הזה מיועד לצוות GiveMitz. אם נכנסתם עם החשבון הלא נכון, התנתקו והיכנסו שוב.</StateScreen>
  return gate.data ? <>{children}</> : <div className="ctl" aria-busy="true" />
}
function Console() {
  const live = api.mode === 'live'
  // ws-commerce (R60): the extended console appears only where this build accepted it (live) or as the marked demo.
  const admin = !!api.admin?.available()
  const base: { id: Tab; label: string }[] = live ? [{ id: 'overview', label: 'סקירה' }, { id: 'accounts', label: 'חשבונות' }, { id: 'campaigns', label: 'קמפיינים' }, { id: 'prices', label: 'מחירים' }] : []
  const [tab, setTab] = useState<Tab>(base[0]?.id ?? 'overview')
  const [top, setTop] = useState<Top>('home')
  const [sub, setSub] = useState<Record<string, Tab>>({})
  const [cust, setCust] = useState<string | null>(null)
  const [camp, setCamp] = useState<string | null>(null)
  const [viewing, setViewing] = useState<{ id: string; name?: string } | null>(null)
  const ov = operatorView()
  const subs = top === 'home' ? [] : SUBS[top].filter((x) => (live || !x.live) && (x.id !== 'kinds' || !!ov))
  const cur: Tab | null = top === 'home' ? null : (sub[top] && subs.some((x) => x.id === sub[top]) ? sub[top] : subs[0].id)
  const go = (t: Top, s?: string) => { setTop(t); if (s && t !== 'home') setSub((m) => ({ ...m, [t]: s as Tab })); document.querySelector('.ctl__main')?.scrollIntoView?.({ block: 'start' }) }
  return (
    <SensitiveProvider>
    <div className="ctl">
      <AppBar center={<Badge tone={live ? 'coral' : 'demo'}>{live ? 'מפעיל' : 'מפעיל · הדגמה'}</Badge>}><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page ctl__main">
        <header className="ui-page-head"><div className="ui-page-head__t"><h1>ניהול GiveMitz</h1><p className="ui-page-head__sub">{live ? 'כל פעולה נבדקת בשרת ונרשמת ביומן הביקורת. אין כאן נתוני הדגמה.' : 'הדגמה: הנתונים הם של הדפדפן הזה בלבד.'}{admin && live ? ' פעולות רגישות דורשות אימות מחדש מהאפליקציה.' : ''}</p></div></header>
        {viewing && ov ? <CampaignView id={viewing.id} name={viewing.name} x={ov} onBack={() => setViewing(null)} /> : admin ? (
          <>
            <Tabs label="אזורי הניהול" value={top} onChange={setTop} items={TOPS} />
            {subs.length > 1 && <SubTabs label={TOPS.find((t) => t.id === top)!.label} value={cur!} onChange={(v) => setSub((m) => ({ ...m, [top]: v }))} items={subs} />}
            {top === 'home' && <ControlHome go={go} openCustomer={setCust} openCampaign={setCamp} />}
            {cur === 'accounts' && <Accounts />}
            {cur === 'kinds' && ov && <KindDefaults x={ov} />}
            {cur === 'campaigns' && <Campaigns onView={ov ? (id, name) => setViewing({ id, name }) : undefined} />}
            {cur && ADMIN_TABS.some((t) => t.id === cur) && <AdminTab tab={cur as AdminTabId} />}
            {cust && <CustomerModal id={cust} onClose={() => setCust(null)} onCampaign={live ? (id) => { setCust(null); setCamp(id) } : undefined} />}
            {camp && <CampaignModal id={camp} onClose={() => setCamp(null)} onView={ov ? (id, name) => { setCamp(null); setViewing({ id, name }) } : undefined} />}
          </>
        ) : (
          <>
            <SubTabs label="ממשק המפעיל" value={tab} onChange={setTab} items={base} />
            {tab === 'overview' && <Overview />}
            {tab === 'accounts' && <Accounts />}
            {tab === 'campaigns' && <Campaigns />}
            {tab === 'prices' && <Prices />}
          </>
        )}
      </main>
    </div>
    </SensitiveProvider>
  )
}

function Load({ err, reload }: { err: unknown; reload: () => void }) {
  return <div className="ui-card"><Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={reload}>לנסות שוב</Btn>}>{errorText(err)}</Empty></div>
}

function Overview() {
  const o = useAsync(() => api.control.overview(), [])
  const h = useAsync(() => api.control.health(), [])
  if (o.error) return <Load err={o.error} reload={o.reload} />
  const tiles: [string, number | string | undefined, typeof LayoutGrid][] = [
    ['קמפיינים', o.data?.campaigns, LayoutGrid], ['פעילים עכשיו', o.data?.active, Activity], ['ארגונים', o.data?.organizations, Building2],
    ['דיווחים ממתינים', o.data?.pendingReports, Megaphone], ['הכנסות מאומתות', o.data ? shekel(o.data.verifiedAgorot) : undefined, Coins],
  ]
  const warn = h.data ? [
    h.data.snapshotFailures > 0 && (h.data.snapshotFailures === 1 ? 'עדכון אחד של דף ציבורי נכשל' : `${h.data.snapshotFailures} עדכונים של דפים ציבוריים נכשלו`),
    h.data.verifiedUnapplied > 0 && (h.data.verifiedUnapplied === 1 ? 'תשלום מאומת אחד עוד לא הופעל' : `${h.data.verifiedUnapplied} תשלומים מאומתים עוד לא הופעלו`),
    h.data.snapshotDue > 20 && `${h.data.snapshotDue} עדכונים של דפים ציבוריים ממתינים בתור`,
  ].filter(Boolean) as string[] : []
  return (
    <>
      <div className="ctl__tiles">{tiles.map(([t, v, I]) => <div key={t} className="ui-card ctl__tile"><I aria-hidden="true" />{v === undefined ? <Skel w={70} h={28} /> : <b className="num">{typeof v === 'number' ? num(v) : v}</b>}<small>{t}</small></div>)}</div>
      <section className="ui-card ui-stack">
        <h2 className="ui-card__title">תקינות</h2>
        {h.error ? <Banner tone="danger">{errorText(h.error)}</Banner> : !h.data ? <Skel h={60} /> : (
          <>
            {warn.length ? warn.map((w) => <Banner key={w} tone="warn">{w}</Banner>) : <Banner tone="ok">אין תקלות פתוחות.</Banner>}
            <dl className="ctl__dl">
              <div><dt>עדכוני דף ציבורי בתור</dt><dd className="num">{num(h.data.snapshotDue)}</dd></div>
              <div><dt>תשלומים ממתינים</dt><dd className="num">{num(h.data.paymentPending)}</dd></div>
              <div><dt>חשבונות מושעים</dt><dd className="num">{num(h.data.suspendedAccounts)}</dd></div>
              <div><dt>הענקות חינם</dt><dd className="num">{num(h.data.grants)}</dd></div>
            </dl>
          </>
        )}
      </section>
    </>
  )
}

function Accounts() {
  const toast = useToast(); const sensitive = useSensitive()
  const [offset, setOffset] = useState(0)
  const page = useAsync(() => api.control.accounts(offset), [offset])
  const [sel, setSel] = useState<ControlAccount | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (page.error) return <Load err={page.error} reload={page.reload} />
  const apply = async () => {
    if (!sel) return
    setBusy(true)
    try { if (!(await sensitive(() => api.control.suspend(sel.ownerId, !sel.suspended, reason)))) return; toast(sel.suspended ? 'ההשעיה בוטלה' : 'החשבון הושעה', 'info'); setSel(null); setReason(''); page.reload() }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="ui-card ui-stack">
      <h2 className="ui-card__title">חשבונות</h2>
      {!page.data ? <><Skel h={44} /><Skel h={44} /></> : !page.data.items.length ? <Empty icon={<Building2 />} title="אין חשבונות">עוד לא נפתחו ארגונים.</Empty> : (
        <ul className="ctl__list">
          {page.data.items.map((a) => (
            <li key={a.id}>
              <div><b>{a.name || 'ללא שם'}</b><small>נפתח {new Date(a.createdAt).toLocaleDateString('he-IL')}</small></div>
              {a.suspended && <Badge tone="coral">מושעה</Badge>}
              <Btn size="sm" variant="ghost" onClick={() => setSel(a)}>{a.suspended ? 'ביטול השעיה' : 'השעיה'}</Btn>
            </li>
          ))}
        </ul>
      )}
      <div className="ctl__pager">
        <Btn size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>הקודמים</Btn>
        <Btn size="sm" variant="ghost" disabled={page.data?.next == null} onClick={() => page.data?.next != null && setOffset(page.data.next)}>הבאים</Btn>
      </div>
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.suspended ? 'לבטל את ההשעיה?' : 'להשעות את החשבון?'} sub={sel?.suspended ? 'הבעלים יוכלו שוב לנהל את הקמפיינים שלהם.' : 'הבעלים לא יוכלו לנהל קמפיינים עד ביטול ההשעיה. משתתפים לא נפגעים.'}
        foot={<><Btn variant="ghost" onClick={() => setSel(null)}>ביטול</Btn><Btn variant="dark" busy={busy} disabled={reason.trim().length < 5} onClick={apply}>{sel?.suspended ? 'ביטול השעיה' : 'השעיה'}</Btn></>}>
        <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      </Modal>
    </section>
  )
}

function Campaigns({ onView }: { onView?: (id: string, name?: string) => void } = {}) {
  const list = useAsync(() => api.control.campaigns(), [])
  const [open, setOpen] = useState<string | null>(null)
  if (list.error) return <Load err={list.error} reload={list.reload} />
  return (
    <section className="ui-card ui-stack">
      <h2 className="ui-card__title">100 הקמפיינים האחרונים</h2>
      {!list.data ? <><Skel h={44} /><Skel h={44} /></> : !list.data.length ? <Empty icon={<LayoutGrid />} title="אין קמפיינים">עוד לא נפתחו קמפיינים.</Empty> : (
        <ul className="ctl__list">
          {list.data.map((c) => (
            <li key={c.id}><div><b>{c.name}</b><small>{STATUS_HE[c.status] ?? c.status} {c.plan ? ` · ${PLAN_HE[c.plan] ?? c.plan}` : ''} · {new Date(c.createdAt).toLocaleDateString('he-IL')}</small></div><Btn size="sm" variant="ghost" onClick={() => setOpen(c.id)}>פרטים</Btn></li>
          ))}
        </ul>
      )}
      {open && <CampaignModal id={open} onClose={() => setOpen(null)} onView={onView ? (id, name) => { setOpen(null); onView(id, name) } : undefined} />}
    </section>
  )
}

function CampaignModal({ id, onClose, onView }: { id: string; onClose: () => void; onView?: (id: string, name?: string) => void }) {
  const toast = useToast(); const sensitive = useSensitive()
  const d = useAsync(() => api.control.campaign(id), [id])
  const [ext, setExt] = useState(false)
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const c: ControlCampaignDetail | undefined = d.data
  const canExtend = !!c && c.status === 'LIVE' && !!c.deadlineAt
  const canGrant = !!c && (c.status === 'DRAFT' || c.status === 'FREE_ACTIVE') && c.paidAgorot === 0
  const canPay = !!c && ['DRAFT', 'FREE_ACTIVE', 'ENDED'].includes(c.status)
  const [gr, setGr] = useState<{ open: boolean; plan: 'regular' | 'extended'; days: number; reason: string; ok: boolean }>({ open: false, plan: 'regular', days: 14, reason: '', ok: false })
  const grant = async () => {
    setBusy(true)
    try { let until = ''; if (!(await sensitive(async () => { until = (await api.control.grant(id, { plan: gr.plan, days: gr.days, reason: gr.reason })).deadlineAt }))) return; toast(`החבילה הוענקה עד ${new Date(until).toLocaleDateString('he-IL')}`, 'ok'); setGr((g) => ({ ...g, open: false })); d.reload() }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  const [pay, setPay] = useState<{ open: boolean; plan: 'regular' | 'extended'; amount: string; method: 'transfer' | 'bit' | 'cash' | 'other'; receipt: string }>({ open: false, plan: 'regular', amount: String(planById('regular').price), method: 'transfer', receipt: '' })
  const paid = Math.round(Number(pay.amount) * 100), payOk = Number.isFinite(paid) && paid >= 100 && pay.receipt.trim().length >= 2
  const record = async () => {
    setBusy(true)
    try { if (!(await sensitive(() => api.control.recordPayment(id, { plan: pay.plan, amountAgorot: paid, method: pay.method, receipt: pay.receipt })))) return; toast('התשלום נרשם. הלקוח יכול להפעיל מתי שירצה.', 'ok'); setPay((p) => ({ ...p, open: false })); d.reload() }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  const save = async () => {
    setBusy(true)
    try { if (!(await sensitive(() => api.control.extend(id, end, reason)))) return; toast('הקמפיין הוארך', 'ok'); setExt(false); d.reload() } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={c?.name ?? 'קמפיין'} width={520}>
      {d.error ? <Banner tone="danger">{errorText(d.error)}</Banner> : !c ? <Skel h={160} /> : (
        <div className="ui-stack">
          <dl className="ctl__dl">
            <div><dt>מצב</dt><dd>{STATUS_HE[c.status] ?? c.status}</dd></div>
            <div><dt>חבילה</dt><dd>{c.plan ? PLAN_HE[c.plan] ?? c.plan : 'עוד לא נבחרה'}</dd></div>
            <div><dt>מסתיים</dt><dd>{c.endsAt ? new Date(c.endsAt).toLocaleString('he-IL') : '–'}</dd></div>
            <div><dt>זכאות עד</dt><dd>{c.deadlineAt ? new Date(c.deadlineAt).toLocaleString('he-IL') : '–'}</dd></div>
            <div><dt>מקומות</dt><dd className="num">{c.capacity ? num(c.capacity) : '–'}</dd></div>
            <div><dt>ממתינים לאישור</dt><dd className="num">{num(c.pending)}</dd></div>
            <div><dt>צוות</dt><dd className="num">{num(c.staff)}</dd></div>
            <div><dt>שולם</dt><dd className="num">{shekel(c.paidAgorot)}</dd></div>
          </dl>
          {c.slug && <a href={`#/c/${c.slug}`} target="_blank" rel="noopener">לדף הציבורי</a>}
          {onView && <Btn variant="dark" onClick={() => onView(id, c.name)}><Eye /> צפייה בדשבורד הלקוח</Btn>}
          {canExtend && !ext && <Btn variant="ghost" onClick={() => setExt(true)}>הארכה בתוך הזכאות</Btn>}
          {!canExtend && <p className="ui-field__hint">הארכה אפשרית רק לקמפיין פעיל בתשלום, ועד סוף הזכאות שנרכשה.</p>}
          {c?.status === 'LIVE' && <Capacity id={id} now={c.capacity} onDone={d.reload} sensitive={sensitive} />}
          <Discounts id={id} />
          {operatorRaffle() && <RaffleReviewSection id={id} r={operatorRaffle()!} />}
          {canPay && !pay.open && <Btn variant="dark" onClick={() => setPay((p) => ({ ...p, open: true }))}>רישום תשלום שהתקבל</Btn>}
          {pay.open && (
            <div className="ui-stack ctl__grant">
              <Banner tone="info">להעברה בנקאית, ביט או מזומן. הקמפיין לא מתחיל עכשיו: הלקוח רואה ״שולם״ ומפעיל מתי שהוא רוצה.</Banner>
              <div className="ctl__row">
                <label className="ui-field"><span className="ui-field__label">חבילה</span><select className="ui-input ui-select" value={pay.plan} onChange={(e) => { const plan = e.target.value as 'regular' | 'extended'; setPay((p) => ({ ...p, plan, amount: String(planById(plan).price) })) }}><option value="regular">רגילה (עד 80)</option><option value="extended">מורחבת (עד 350)</option></select></label>
                <label className="ui-field"><span className="ui-field__label">כמה התקבל (₪)</span><input className="ui-input num" type="number" inputMode="decimal" min={1} step="0.01" value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value }))} /></label>
              </div>
              <div className="ctl__row">
                <label className="ui-field"><span className="ui-field__label">איך שולם</span><select className="ui-input ui-select" value={pay.method} onChange={(e) => setPay((p) => ({ ...p, method: e.target.value as typeof p.method }))}><option value="transfer">העברה בנקאית</option><option value="bit">ביט</option><option value="cash">מזומן</option><option value="other">אחר</option></select></label>
                <label className="ui-field"><span className="ui-field__label">מספר קבלה</span><input className="ui-input" maxLength={60} value={pay.receipt} onChange={(e) => setPay((p) => ({ ...p, receipt: e.target.value }))} /></label>
              </div>
              <Btn variant="dark" busy={busy} disabled={!payOk} onClick={record}>רישום התשלום</Btn>
            </div>
          )}
          {canGrant && !gr.open && <Btn variant="ghost" onClick={() => setGr((g) => ({ ...g, open: true }))}>הענקת חבילה ללא תשלום</Btn>}
          {gr.open && (
            <div className="ui-stack ctl__grant">
              <Banner tone="warn">ההענקה מפעילה את הקמפיין מיד, פעם אחת בלבד לקמפיין, ונרשמת ביומן.</Banner>
              <div className="ctl__row">
                <label className="ui-field"><span className="ui-field__label">חבילה</span><select className="ui-input ui-select" value={gr.plan} onChange={(e) => setGr((g) => ({ ...g, plan: e.target.value as 'regular' | 'extended' }))}><option value="regular">רגילה (עד 80)</option><option value="extended">מורחבת (עד 350)</option></select></label>
                <label className="ui-field"><span className="ui-field__label">ימים</span><input className="ui-input" type="number" min={1} max={30} value={gr.days} onChange={(e) => setGr((g) => ({ ...g, days: Math.max(1, Math.min(30, Number(e.target.value) || 1)) }))} /></label>
              </div>
              <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={gr.reason} onChange={(e) => setGr((g) => ({ ...g, reason: e.target.value }))} /></label>
              <label className="ctl__check"><input type="checkbox" checked={gr.ok} onChange={(e) => setGr((g) => ({ ...g, ok: e.target.checked }))} /> אני מבין/ה שהקמפיין יופעל עכשיו</label>
              <Btn variant="dark" busy={busy} disabled={!gr.ok || gr.reason.trim().length < 5} onClick={grant}>הענקה</Btn>
            </div>
          )}
          {ext && (
            <div className="ui-stack">
              <label className="ui-field"><span className="ui-field__label">סיום חדש</span><input className="ui-input" type="datetime-local" value={end} max={c.deadlineAt ? localInput(c.deadlineAt) : undefined} onChange={(e) => setEnd(e.target.value)} /></label>
              <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              <Btn variant="dark" busy={busy} disabled={!end || reason.trim().length < 5} onClick={save}>שמירת ההארכה</Btn>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function Prices() {
  const p = useAsync(() => api.control.prices(), [])
  if (p.error) return <Load err={p.error} reload={p.reload} />
  const label: Record<string, string> = { regular: 'רגילה', extended: 'מורחבת', upgrade: 'שדרוג' }
  return (
    <section className="ui-card ui-stack">
      <h2 className="ui-card__title">מחירון</h2>
      {!p.data ? <Skel h={100} /> : (
        <ul className="ctl__list">{p.data.map((x) => <li key={x.code}><div><b>{label[x.code] ?? x.code}</b><small>גרסה {x.version}</small></div><b className="num">{shekel(x.amountAgorot)}</b></li>)}</ul>
      )}
      <p className="ui-field__hint">שינוי מחירים והנחות ייפתח כאן אחרי קבלת המסחר (סביבת ניסוי). עד אז המחירון לקריאה בלבד.</p>
    </section>
  )
}

const CODE_HE: Record<string, string> = { regular: 'חבילה רגילה', extended: 'חבילה מורחבת', upgrade: 'שדרוג' }
function Discounts({ id }: { id: string }) {
  const toast = useToast(); const sensitive = useSensitive()
  const list = useAsync(() => api.control.discounts(id), [id])
  const [f, setF] = useState<{ code: string; percent: number; expiresAt: string; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const cur = list.data?.find((x) => x.code === f?.code)
  const save = async () => {
    if (!f) return
    setBusy(true)
    try { if (!(await sensitive(() => api.control.saveDiscount(id, { code: f.code, percent: f.percent, expiresAt: dayEndIso(f.expiresAt) || undefined, version: cur?.version ?? 0, reason: f.reason })))) return; toast(f.percent ? 'ההנחה נשמרה' : 'ההנחה הוסרה', 'ok'); setF(null); list.reload() }
    catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="ui-stack ctl__grant">
      <b>הנחות לקמפיין</b>
      {list.error ? <Banner tone="danger">{errorText(list.error)}</Banner> : !list.data ? <Skel h={36} /> : list.data.filter((x) => x.percent > 0).length === 0 ? <small className="ui-muted">אין הנחות פעילות.</small> : (
        <ul className="ctl__list">{list.data.filter((x) => x.percent > 0).map((x) => <li key={x.code}><div><b>{CODE_HE[x.code] ?? x.code}: {x.percent}%</b><small>{x.expiresAt ? `עד ${new Date(x.expiresAt).toLocaleDateString('he-IL')}` : ''}</small></div><Btn size="sm" variant="ghost" onClick={() => setF({ code: x.code, percent: 0, expiresAt: '', reason: '' })}>הסרה</Btn></li>)}</ul>
      )}
      {!f ? <Btn size="sm" variant="ghost" onClick={() => setF({ code: 'regular', percent: 20, expiresAt: '', reason: '' })}>הוספת או שינוי הנחה</Btn> : (
        <div className="ui-stack">
          <div className="ctl__row">
            <label className="ui-field"><span className="ui-field__label">על</span><select className="ui-input ui-select" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })}>{Object.entries(CODE_HE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="ui-field"><span className="ui-field__label">אחוז</span><input className="ui-input" type="number" min={0} max={90} value={f.percent} onChange={(e) => setF({ ...f, percent: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })} /></label>
          </div>
          {f.percent > 0 && <label className="ui-field"><span className="ui-field__label">בתוקף עד</span><input className="ui-input" type="date" min={addDay(localDay(), 1)} max={addDay(localDay(), 364)} value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></label>}
          <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <div className="ctl__pager"><Btn size="sm" variant="ghost" onClick={() => setF(null)}>ביטול</Btn><Btn size="sm" variant="dark" busy={busy} disabled={f.reason.trim().length < 5 || (f.percent > 0 && !f.expiresAt)} onClick={save}>{f.percent ? 'שמירה' : 'הסרת ההנחה'}</Btn></div>
        </div>
      )}
    </div>
  )
}

/** A city or a network above 350 people: the places of a running package, after agreeing with the customer. */
function Capacity({ id, now, onDone, sensitive }: { id: string; now?: number; onDone: () => void; sensitive: (op: () => Promise<unknown>) => Promise<boolean> }) {
  const toast = useToast()
  const [open, setOpen] = useState(false), [n, setN] = useState(''), [why, setWhy] = useState(''), [busy, setBusy] = useState(false)
  const v = Number(n), ok = Number.isSafeInteger(v) && v >= 80 && v <= 20000 && why.trim().length >= 5
  const save = async () => {
    setBusy(true)
    try { if (await sensitive(() => api.control.setCapacity(id, v, why.trim()))) { toast(`עכשיו יש מקום ל-${v.toLocaleString('he-IL')} משתתפים`, 'ok'); setOpen(false); onDone() } } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  if (!open) return <Btn variant="ghost" onClick={() => setOpen(true)}>שינוי מספר המקומות{now ? ` (עכשיו ${now.toLocaleString('he-IL')})` : ''}</Btn>
  return (
    <div className="ui-stack ctl__grant">
      <Banner tone="info">לעיר או לרשת עם יותר מ-350 משתתפים, אחרי שסיכמתם מחיר. התאריכים לא משתנים, והשינוי נרשם ביומן.</Banner>
      <div className="ctl__row">
        <label className="ui-field"><span className="ui-field__label">כמה מקומות (עד 20,000)</span><input className="ui-input num" type="number" min={80} max={20000} value={n} onChange={(e) => setN(e.target.value)} /></label>
        <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><input className="ui-input" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
      </div>
      <Btn variant="dark" busy={busy} disabled={!ok} onClick={save}>שמירה</Btn>
    </div>
  )
}
