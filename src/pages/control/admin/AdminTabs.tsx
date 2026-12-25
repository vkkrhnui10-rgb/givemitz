/**
 * Platform admin console tabs (ws-commerce, R60): service status and incidents, customers and organisations,
 * purchases and payment exceptions, support requests, usage anomalies, coupons / agreements / special entitlements and
 * prices, system load and failed jobs, the capabilities of this environment, and the audit log.
 * Every rule is the server's (operator gate, aal2, recent MFA for writes, audit). Participants appear only as counts.
 */
import { useState } from 'react'
import { Activity, AlertTriangle, BadgeCheck, Building2, Coins, Gauge, LifeBuoy, ListChecks, RefreshCw, ScrollText, ShieldAlert, Ticket, Users } from 'lucide-react'
import { api, type AdminCoupon, type AdminIncident, type AdminSupport, type ExceptionReason, type IncidentStatus, type Severity } from '../../../api'
import { useAsync } from '../../../lib/useAsync'
import { Badge, Banner, Btn, Empty, Modal, Seg, Skel, num, useToast } from '../../../components/ui/kit'
import { commerceErrorText } from '../../../features/commerce/errors'
import { KIND_HE, PLAN_HE, campaignsN, participantsN, STATUS_HE, day, dayTime, ils } from '../../../features/commerce/format'
import { useSensitive } from './Sensitive'
import './admin.css'
import { addDay, dayEndIso, localDay } from '../../../lib/localDay'

export type AdminTabId = 'status' | 'customers' | 'purchases' | 'support' | 'anomalies' | 'offers' | 'system' | 'audit'
export const ADMIN_TABS: { id: AdminTabId; label: string }[] = [
  { id: 'status', label: 'מצב השירות' }, { id: 'customers', label: 'לקוחות' }, { id: 'purchases', label: 'רכישות' }, { id: 'support', label: 'פניות' },
  { id: 'anomalies', label: 'חריגות' }, { id: 'offers', label: 'הטבות ומחירים' }, { id: 'system', label: 'מערכת' }, { id: 'audit', label: 'יומן' },
]
const A = () => api.admin!
const CAMPAIGN_HE: Record<string, string> = { DRAFT: 'טיוטה', LIVE: 'פעיל (חבילה)', FREE_ACTIVE: 'פעיל (חינם)', ENDED: 'הסתיים', CANCELLED: 'בוטל' }
const ORDER_HE: Record<string, string> = { PENDING: 'ממתין לתשלום', VERIFIED: 'שולם', REFUNDED: 'הוחזר', CANCELLED: 'בוטל' }
const REASON_HE: Record<ExceptionReason, string> = { PLAN_NOT_APPLIED: 'שולם אחרי שכבר אי אפשר היה להשתמש', ORDER_NOT_PAYABLE: 'שולם על הזמנה שבוטלה', DUPLICATE_PAYMENT: 'תשלום כפול', AMOUNT_MISMATCH: 'סכום שונה מההזמנה', LINK_MISMATCH: 'קישור תשלום לא תואם', ORDER_UNKNOWN: 'הזמנה לא מוכרת' }
const SEV_HE: Record<Severity, string> = { minor: 'קלה', major: 'משמעותית', critical: 'קריטית' }
const INC_HE: Record<IncidentStatus, string> = { investigating: 'בבדיקה', monitoring: 'במעקב', resolved: 'נפתרה' }
const FLAG_HE: Record<string, string> = {
  billing_sandbox: 'תשלומים (סביבת ניסוי)', commerce: 'רכישות ושירות', admin_console: 'ממשק ניהול', control_health: 'בריאות קמפיינים', style_library: 'ספריית סגנונות', results: 'אישור תוצאות',
  studio_history: 'היסטוריית סטודיו', studio_v2_save: 'שמירת סטודיו מתקדם', reward_shop: 'חנות פרסים', bonus_windows: 'חלונות בונוס', milestones: 'אבני דרך', private_proof: 'הוכחה בתמונה',
  public_media_r2: 'תמונות ציבוריות', mcp: 'MCP', ai_live: 'בינה מלאכותית חיה', raffle_draws: 'הגרלות (נעולות)', daily_raffles: 'הגרלה יומית (נעולה)', final_raffles: 'הגרלת סיום (נעולה)',
  turnstile: 'Turnstile (סוד)', grow_make_signing: 'חתימת Make (סוד)', make_checkout_webhook: 'Webhook של Make', snapshot_job_secret: 'סוד עדכון דפים',
}
const ENV_HE: Record<string, string> = { local: 'מקומי', staging: 'staging', production: 'ייצור', unknown: 'לא מוגדר' }

function Load({ err, reload }: { err: unknown; reload: () => void }) {
  return <div className="ui-card"><Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={reload}>לנסות שוב</Btn>}>{commerceErrorText(err)}</Empty></div>
}
const short = (id?: string) => (id ? id.slice(0, 8) : '–')

export function AdminTab({ tab }: { tab: AdminTabId }) {
  return <>
    {A().demo && <Banner tone="demo">ממשק הדגמה: הנתונים כאן הם של הדפדפן הזה בלבד, לא של לקוחות אמיתיים.</Banner>}
    {tab === 'status' && <StatusTab />}
    {tab === 'customers' && <CustomersTab />}
    {tab === 'purchases' && <PurchasesTab />}
    {tab === 'support' && <SupportTab />}
    {tab === 'anomalies' && <AnomaliesTab />}
    {tab === 'offers' && <OffersTab />}
    {tab === 'system' && <SystemTab />}
    {tab === 'audit' && <AuditTab />}
  </>
}

/* ---------- service status + incidents ---------- */
function StatusTab() {
  const s = useAsync(() => A().status(), [])
  const inc = useAsync(() => A().incidents(), [])
  const [edit, setEdit] = useState<Partial<AdminIncident> | null>(null)
  if (s.error) return <Load err={s.error} reload={s.reload} />
  const d = s.data
  const tiles: [string, number | undefined, typeof Activity][] = [['תקלות פתוחות', d?.incidents.length, AlertTriangle], ['דפים ציבוריים שנכשלו', d?.snapshotFailures, Activity], ['שולם ולא הופעל', d?.verifiedUnapplied, Coins], ['חריגות תשלום', d?.paymentExceptions, ShieldAlert], ['פניות פתוחות', d?.supportOpen, LifeBuoy]]
  return (
    <>
      <div className="ctl__tiles">{tiles.map(([t, v, I]) => <div key={t} className="ui-card ctl__tile"><I aria-hidden="true" />{v === undefined ? <Skel w={70} h={28} /> : <b className="num">{num(v)}</b>}<small>{t}</small></div>)}</div>
      <section className="ui-card ui-stack" aria-labelledby="adm-inc">
        <div className="adm__row"><h2 id="adm-inc" className="ui-card__title">תקלות</h2><Btn size="sm" variant="ghost" onClick={() => setEdit({ severity: 'minor', status: 'investigating', title: '', note: '' })}>תקלה חדשה</Btn></div>
        {inc.error ? <Banner tone="danger">{commerceErrorText(inc.error)}</Banner> : !inc.data ? <Skel h={44} /> : !inc.data.length ? <p className="ui-muted">אין תקלות רשומות.</p> : (
          <ul className="ctl__list">{inc.data.map((i) => (
            <li key={i.id}><div><b>{i.title}</b><small>{SEV_HE[i.severity]} · {INC_HE[i.status]} · עודכנה {dayTime(i.updatedAt)}</small>{i.note && <small>{i.note}</small>}</div>
              <Badge tone={i.status === 'resolved' ? 'spark' : i.severity === 'critical' ? 'coral' : 'sun'}>{INC_HE[i.status]}</Badge>
              <Btn size="sm" variant="ghost" onClick={() => setEdit(i)}>עדכון</Btn></li>))}</ul>
        )}
      </section>
      {edit && <IncidentModal value={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); inc.reload(); s.reload() }} />}
    </>
  )
}
function IncidentModal({ value, onClose, onSaved }: { value: Partial<AdminIncident>; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const sensitive = useSensitive()
  const [f, setF] = useState({ title: value.title ?? '', severity: value.severity ?? 'minor' as Severity, status: value.status ?? 'investigating' as IncidentStatus, note: value.note ?? '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { if (await sensitive(() => A().saveIncident({ id: value.id, version: value.version, ...f }))) { toast('התקלה נשמרה', 'ok'); onSaved() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={value.id ? 'עדכון תקלה' : 'תקלה חדשה'} width={520} foot={<><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" busy={busy} disabled={f.title.trim().length < 5} onClick={save}>שמירה</Btn></>}>
      <div className="ui-stack">
        <label className="ui-field"><span className="ui-field__label">כותרת (5 עד 120 תווים)</span><input className="ui-input" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <div className="adm__two">
          <label className="ui-field"><span className="ui-field__label">חומרה</span><select className="ui-input ui-select" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as Severity })}>{Object.entries(SEV_HE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="ui-field"><span className="ui-field__label">מצב</span><select className="ui-input ui-select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as IncidentStatus })}>{Object.entries(INC_HE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <label className="ui-field"><span className="ui-field__label">הערה פנימית</span><textarea className="ui-textarea" rows={3} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
    </Modal>
  )
}

/* ---------- customers / organisations ---------- */
function CustomersTab() {
  const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [offset, setOffset] = useState(0)
  const page = useAsync(() => A().customers({ q: term, offset }), [term, offset])
  const [open, setOpen] = useState<string | null>(null)
  if (page.error) return <Load err={page.error} reload={page.reload} />
  return (
    <section className="ui-card ui-stack" aria-labelledby="adm-cus">
      <h2 id="adm-cus" className="ui-card__title">לקוחות וארגונים</h2>
      <form className="adm__search" role="search" onSubmit={(e) => { e.preventDefault(); setOffset(0); setTerm(q.trim()) }}>
        <label htmlFor="adm-q" className="sr-only">חיפוש לפי שם ארגון או תחילת מייל</label>
        <input id="adm-q" className="ui-input" maxLength={60} placeholder="שם ארגון או תחילת מייל" value={q} onChange={(e) => setQ(e.target.value)} />
        <Btn type="submit" size="sm" variant="dark">חיפוש</Btn>
      </form>
      {!page.data ? <><Skel h={44} /><Skel h={44} /></> : !page.data.items.length ? <Empty icon={<Building2 />} title="לא נמצאו לקוחות" /> : (
        <ul className="ctl__list">{page.data.items.map((c) => (
          <li key={c.organizationId}><div><b>{c.name || 'ללא שם'}</b><small dir="ltr" className="adm__ltr">{c.email ?? ''}</small><small>{campaignsN(c.campaigns)} · {num(c.live)} פעילים · שולם {ils(c.paidAgorot)}{c.openRequests ? ` · ${num(c.openRequests)} פניות פתוחות` : ''}{c.agreementPercent ? ` · הסכם ${c.agreementPercent}%` : ''}</small></div>
            {c.suspended && <Badge tone="coral">מושעה</Badge>}<Btn size="sm" variant="ghost" onClick={() => setOpen(c.organizationId)}>פרטים</Btn></li>))}</ul>
      )}
      <div className="ctl__pager"><Btn size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>הקודמים</Btn><Btn size="sm" variant="ghost" disabled={page.data?.next == null} onClick={() => page.data?.next != null && setOffset(page.data.next)}>הבאים</Btn></div>
      {open && <CustomerModal id={open} onClose={() => setOpen(null)} />}
    </section>
  )
}
export function CustomerModal({ id, onClose, onCampaign }: { id: string; onClose: () => void; onCampaign?: (id: string) => void }) {
  const toast = useToast(); const sensitive = useSensitive()
  const d = useAsync(() => A().customer(id), [id])
  const [ag, setAg] = useState<{ percent: number; quota: number; expiresAt: string; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const c = d.data
  const save = async () => {
    if (!ag || !c) return
    setBusy(true)
    try { if (await sensitive(() => A().saveAgreement({ organizationId: id, version: c.agreement?.version ?? 0, ...ag, expiresAt: dayEndIso(ag.expiresAt) }))) { toast('ההסכם נשמר', 'ok'); setAg(null); d.reload() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={c?.name || 'לקוח'} width={640}>
      {d.error ? <Banner tone="danger">{commerceErrorText(d.error)}</Banner> : !c ? <Skel h={180} /> : (
        <div className="ui-stack">
          <p className="ui-field__hint">פרטי הקשר המלאים מוצגים רק כאן, וכל צפייה נרשמת ביומן.</p>
          <dl className="ctl__dl">
            <div><dt>מייל</dt><dd dir="ltr" className="adm__ltr">{c.email ?? '–'}</dd></div>
            <div><dt>נפתח</dt><dd>{day(c.createdAt)}</dd></div>
            <div><dt>שולם</dt><dd className="num">{ils(c.paidAgorot)}</dd></div>
            <div><dt>מצב</dt><dd>{c.suspended ? 'מושעה' : 'פעיל'}</dd></div>
          </dl>
          <b>קמפיינים</b>
          {!c.campaignsList.length ? <small className="ui-muted">אין קמפיינים.</small> : <ul className="ctl__list">{c.campaignsList.map((x) => <li key={x.id}><div><b>{x.name}</b><small>{CAMPAIGN_HE[x.status] ?? x.status} · {x.plan ? `${PLAN_HE[x.plan] ?? x.plan} · ` : ''}{participantsN(x.participants)}</small></div>{onCampaign && <Btn size="sm" variant="ghost" onClick={() => onCampaign(x.id)}>פרטים</Btn>}</li>)}</ul>}
          <b>רכישות</b>
          {!c.orders.length ? <small className="ui-muted">אין רכישות.</small> : <ul className="ctl__list">{c.orders.map((o) => <li key={o.orderId}><div><b>{PLAN_HE[o.plan] ?? o.plan}{o.kind === 'UPGRADE' ? ' (שדרוג)' : ''} · <span className="num">{ils(o.amountAgorot)}</span></b><small>{ORDER_HE[o.state]}{o.state === 'VERIFIED' ? (o.redeemed ? ' והופעל' : ', לא הופעל') : ''} · {day(o.createdAt)}</small></div></li>)}</ul>}
          {c.requests.length > 0 && <><b>פניות</b><ul className="ctl__list">{c.requests.map((r) => <li key={r.id}><div><b>{KIND_HE[r.kind]}</b><small>{STATUS_HE[r.status]} · {day(r.createdAt)}</small></div></li>)}</ul></>}
          <div className="ctl__grant ui-stack">
            <b>הסכם ארגוני</b>
            {c.agreement ? <p>{c.agreement.percent}% הנחה, {num(c.agreement.claimed)} מתוך {num(c.agreement.quota)} קמפיינים, עד {day(c.agreement.expiresAt)}.</p> : <small className="ui-muted">אין הסכם. הסכם נותן הנחה קבועה לקמפיינים של הארגון, דרך מנגנון ההנחות הרגיל.</small>}
            {!ag ? <Btn size="sm" variant="ghost" onClick={() => setAg({ percent: c.agreement?.percent ?? 15, quota: c.agreement?.quota ?? 10, expiresAt: localDay(c.agreement?.expiresAt), reason: '' })}>{c.agreement ? 'עדכון ההסכם' : 'יצירת הסכם'}</Btn> : (
              <div className="ui-stack">
                <div className="adm__two">
                  <label className="ui-field"><span className="ui-field__label">אחוז הנחה</span><input className="ui-input" type="number" min={0} max={90} value={ag.percent} onChange={(e) => setAg({ ...ag, percent: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })} /></label>
                  <label className="ui-field"><span className="ui-field__label">מספר קמפיינים</span><input className="ui-input" type="number" min={1} max={500} value={ag.quota} onChange={(e) => setAg({ ...ag, quota: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })} /></label>
                </div>
                <label className="ui-field"><span className="ui-field__label">בתוקף עד</span><input className="ui-input" type="date" min={addDay(localDay(), 1)} value={ag.expiresAt} onChange={(e) => setAg({ ...ag, expiresAt: e.target.value })} /></label>
                <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={ag.reason} onChange={(e) => setAg({ ...ag, reason: e.target.value })} /></label>
                <div className="ctl__pager"><Btn size="sm" variant="ghost" onClick={() => setAg(null)}>ביטול</Btn><Btn size="sm" variant="dark" busy={busy} disabled={!ag.expiresAt || ag.reason.trim().length < 5} onClick={save}>שמירה</Btn></div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

/* ---------- purchases + payment exceptions ---------- */
type PFilter = 'ALL' | 'PENDING' | 'VERIFIED' | 'UNREDEEMED' | 'CANCELLED' | 'REFUNDED'
function PurchasesTab() {
  const toast = useToast(); const sensitive = useSensitive()
  const [f, setF] = useState<PFilter>('ALL'); const [offset, setOffset] = useState(0)
  const page = useAsync(() => A().purchases({ state: f === 'ALL' ? undefined : f, offset }), [f, offset])
  const ex = useAsync(() => A().exceptions(true), [])
  const [res, setRes] = useState<{ id: string; status: 'REFUNDED' | 'DISMISSED'; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const resolve = async () => {
    if (!res) return
    setBusy(true)
    try { if (await sensitive(() => A().resolveException(res.id, res.status, res.reason))) { toast('החריגה סומנה כמטופלת', 'ok'); setRes(null); ex.reload() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <>
      <section className="ui-card ui-stack" aria-labelledby="adm-exc">
        <h2 id="adm-exc" className="ui-card__title">תשלומים שדורשים טיפול</h2>
        <p className="ui-field__hint">תשלום שחברת הסליקה אישרה אבל ההזמנה לא יכלה לקבל (שולם על הזמנה שבוטלה, תשלום כפול, סכום שונה). אף אחד מהם לא הפעיל חבילה. ההחזר עצמו נעשה בממשק של Grow, ואז מסמנים כאן.</p>
        {ex.error ? <Banner tone="danger">{commerceErrorText(ex.error)}</Banner> : !ex.data ? <Skel h={44} /> : !ex.data.length ? <Banner tone="ok">אין תשלומים פתוחים לטיפול.</Banner> : (
          <ul className="ctl__list">{ex.data.map((x) => (
            <li key={x.id}><div><b>{REASON_HE[x.reason] ?? x.reason} · <span className="num">{ils(x.amountAgorot)}</span></b><small>הזמנה {short(x.orderId)} · עסקה <span dir="ltr">{x.providerReference}</span> · {dayTime(x.createdAt)}</small></div>
              <Btn size="sm" variant="ghost" onClick={() => setRes({ id: x.id, status: 'REFUNDED', reason: '' })}>סימון טיפול</Btn></li>))}</ul>
        )}
        {res && (
          <div className="ctl__grant ui-stack">
            <Seg label="מה נעשה" value={res.status} onChange={(v) => setRes({ ...res, status: v })} items={[{ id: 'REFUNDED', label: 'הוחזר ב-Grow' }, { id: 'DISMISSED', label: 'לא נדרש טיפול' }]} />
            <label className="ui-field"><span className="ui-field__label">פירוט (נרשם ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={res.reason} onChange={(e) => setRes({ ...res, reason: e.target.value })} /></label>
            <div className="ctl__pager"><Btn size="sm" variant="ghost" onClick={() => setRes(null)}>ביטול</Btn><Btn size="sm" variant="dark" busy={busy} disabled={res.reason.trim().length < 5} onClick={resolve}>שמירה</Btn></div>
          </div>
        )}
      </section>
      <section className="ui-card ui-stack" aria-labelledby="adm-pur">
        <h2 id="adm-pur" className="ui-card__title">רכישות</h2>
        <Seg label="סינון רכישות" value={f} onChange={(v) => { setF(v); setOffset(0) }} items={[{ id: 'ALL', label: 'הכל' }, { id: 'PENDING', label: 'ממתינות' }, { id: 'VERIFIED', label: 'שולמו' }, { id: 'UNREDEEMED', label: 'לא הופעלו' }, { id: 'CANCELLED', label: 'בוטלו' }, { id: 'REFUNDED', label: 'הוחזרו' }]} />
        {page.error ? <Banner tone="danger">{commerceErrorText(page.error)}</Banner> : !page.data ? <><Skel h={44} /><Skel h={44} /></> : !page.data.items.length ? <Empty icon={<Coins />} title="אין רכישות בסינון הזה" /> : (
          <ul className="ctl__list">{page.data.items.map((p) => (
            <li key={p.orderId}><div><b>{p.organizationName} · {p.campaignName}</b><small>{PLAN_HE[p.plan] ?? p.plan}{p.kind === 'UPGRADE' ? ' (שדרוג)' : ''} · {p.discountPercent ? <><s className="num">{ils(p.listAgorot)}</s> </> : null}<span className="num">{ils(p.amountAgorot)}</span> · {day(p.createdAt)}{p.activateBy && !p.deadlineAt ? ' · ממתין להפעלה' : ''}{p.deadlineAt ? ` · בתוקף עד ${day(p.deadlineAt)}` : ''}</small></div>
              <Badge tone={p.state === 'VERIFIED' ? (p.redeemed ? 'spark' : 'sky') : p.state === 'PENDING' ? 'sun' : 'neutral'}>{ORDER_HE[p.state]}{p.state === 'VERIFIED' && !p.redeemed ? ', לא הופעל' : ''}</Badge></li>))}</ul>
        )}
        <div className="ctl__pager"><Btn size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>הקודמות</Btn><Btn size="sm" variant="ghost" disabled={page.data?.next == null} onClick={() => page.data?.next != null && setOffset(page.data.next)}>הבאות</Btn></div>
      </section>
    </>
  )
}

/* ---------- support requests ---------- */
function SupportTab() {
  const [f, setF] = useState<'ACTIVE' | 'ALL'>('ACTIVE')
  const list = useAsync(() => A().support(f === 'ALL' ? undefined : 'ACTIVE'), [f])
  const [open, setOpen] = useState<AdminSupport | null>(null)
  if (list.error) return <Load err={list.error} reload={list.reload} />
  return (
    <section className="ui-card ui-stack" aria-labelledby="adm-sup">
      <h2 id="adm-sup" className="ui-card__title">פניות לקוחות</h2>
      <Seg label="סינון פניות" value={f} onChange={setF} items={[{ id: 'ACTIVE', label: 'פתוחות' }, { id: 'ALL', label: 'הכל' }]} />
      {!list.data ? <Skel h={60} /> : !list.data.length ? <Empty icon={<LifeBuoy />} title="אין פניות">אין פניות בסינון הזה.</Empty> : (
        <ul className="ctl__list">{list.data.map((r) => (
          <li key={r.id}><div><b>{KIND_HE[r.kind]} · {r.organizationName}{r.campaignName ? ` · ${r.campaignName}` : ''}</b><small className="adm__clip">{r.message}</small><small>{dayTime(r.createdAt)}{r.order ? ` · הזמנה: ${ORDER_HE[r.order.state]}${r.order.state === 'VERIFIED' ? (r.order.redeemed ? ' והופעלה' : ', לא הופעלה') : ''}, ${ils(r.order.amountAgorot)}` : ''}</small></div>
            <Badge tone={r.status === 'RESOLVED' ? 'spark' : r.status === 'REJECTED' ? 'coral' : 'sun'}>{STATUS_HE[r.status]}</Badge><Btn size="sm" variant="ghost" onClick={() => setOpen(r)}>טיפול</Btn></li>))}</ul>
      )}
      {open && <SupportModal r={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload() }} />}
    </section>
  )
}
function SupportModal({ r, onClose, onSaved }: { r: AdminSupport; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const sensitive = useSensitive()
  const [reply, setReply] = useState(r.reply ?? '')
  const [busy, setBusy] = useState(false)
  const done = r.status === 'RESOLVED' || r.status === 'REJECTED'
  const go = async (status: 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED') => {
    setBusy(true)
    try { if (await sensitive(() => A().updateSupport(r.id, { status, reply, version: r.version }))) { toast('הפנייה עודכנה', 'ok'); onSaved() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${KIND_HE[r.kind]} · ${r.organizationName}`} sub={`נשלחה ${dayTime(r.createdAt)} · מדיניות שהוצגה: ${r.policyVersion}`} width={560}
      foot={done ? <Btn variant="ghost" onClick={onClose}>סגירה</Btn> : <><Btn variant="ghost" busy={busy} onClick={() => go('IN_PROGRESS')}>בטיפול</Btn><Btn variant="ghost" busy={busy} disabled={reply.trim().length < 2} onClick={() => go('REJECTED')}>דחייה</Btn><Btn variant="dark" busy={busy} disabled={reply.trim().length < 2} onClick={() => go('RESOLVED')}>טופל</Btn></>}>
      <div className="ui-stack">
        <p className="adm__msg">{r.message}</p>
        {r.kind === 'REFUND' && <Banner tone="info">החזר כספי מבצעים בממשק של Grow. כאן רק עונים ללקוח ומתעדים.</Banner>}
        <label className="ui-field"><span className="ui-field__label">תשובה ללקוח (תופיע בעמוד הרכישות שלו)</span><textarea className="ui-textarea" rows={4} maxLength={1000} value={reply} disabled={done} onChange={(e) => setReply(e.target.value)} /></label>
      </div>
    </Modal>
  )
}

/* ---------- anomalies ---------- */
function AnomaliesTab() {
  const a = useAsync(() => A().anomalies(), [])
  if (a.error) return <Load err={a.error} reload={a.reload} />
  if (!a.data) return <Skel h={160} />
  const d = a.data
  const rows: [string, string, string[]][] = [
    ['הזמנות נטושות (יותר מיממה)', 'אפשר לבטל מהעמוד של הלקוח, או לחכות.', d.abandonedOrders.map((x) => `${short(x.orderId)} · ${ils(x.amountAgorot)} · ${day(x.createdAt)}`)],
    // R69 (13.12): a paid purchase never expires. The server's two old lists ("window closing" / "window passed") are now
    // one reminder: paid weeks ago and still not activated, worth a friendly message to the customer.
    ['שולם ולא הופעל כבר כמה שבועות', 'אין תאריך אחרון להפעלה. אפשר להזכיר ללקוח.', [...d.activationClosing, ...d.activationOverdue].map((x) => `${short(x.orderId)} · קמפיין ${short(x.campaignId)}`)],
    ['קרוב למגבלת המשתתפים', '90% ומעלה מהמקומות.', d.capacityNear.map((x) => `${short(x.campaignId)} · ${num(x.participants)}/${num(x.limit)}`)],
    ['קפיצת דיווחים', 'יותר מ-300 דיווחים בשעה בקמפיין אחד.', d.submissionBursts.map((x) => `${short(x.campaignId)} · ${num(x.lastHour)} בשעה`)],
    ['עדכוני דף ציבורי נכשלים', '3 כשלונות ומעלה ברצף.', d.snapshotFailing.map((x) => `${short(x.campaignId)} · ${num(x.failures)}`)],
  ]
  return (
    <section className="ui-card ui-stack" aria-labelledby="adm-ano">
      <h2 id="adm-ano" className="ui-card__title">חריגות שימוש</h2>
      {d.paymentExceptions > 0 && <Banner tone="warn">{num(d.paymentExceptions)} תשלומים מחכים לטיפול בלשונית רכישות.</Banner>}
      {d.suspendedWithLive > 0 && <Banner tone="warn">{d.suspendedWithLive === 1 ? 'קמפיין פעיל אחד' : `${num(d.suspendedWithLive)} קמפיינים פעילים`} של חשבונות מושעים.</Banner>}
      <div className="adm__grid">{rows.map(([t, hint, items]) => (
        <div key={t} className="adm__box"><b>{t} <Badge tone={items.length ? 'sun' : 'neutral'}>{num(items.length)}</Badge></b><small className="ui-muted">{hint}</small>{items.length ? <ul>{items.map((i) => <li key={i} className="num">{i}</li>)}</ul> : <small>אין.</small>}</div>
      ))}</div>
    </section>
  )
}

/* ---------- offers: coupons, agreements, entitlements, prices ---------- */
function OffersTab() {
  const toast = useToast(); const sensitive = useSensitive()
  const cps = useAsync(() => A().coupons(), [])
  const ags = useAsync(() => A().agreements(), [])
  const ent = useAsync(() => A().entitlements(), [])
  const prices = useAsync(async () => (api.mode === 'live' ? (await api.control.prices()).map((p) => ({ code: p.code, amountAgorot: p.amountAgorot, version: p.version })) : await api.commerce!.publicPrices()), [])
  const [cp, setCp] = useState<(Partial<AdminCoupon> & { reason: string }) | null>(null)
  const [pr, setPr] = useState<{ code: 'regular' | 'extended' | 'upgrade'; ils: number; version: number; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const saveCoupon = async () => {
    if (!cp) return
    setBusy(true)
    try { if (await sensitive(() => A().saveCoupon({ id: cp.id, version: cp.version, code: cp.code, percent: cp.percent ?? 10, appliesTo: cp.appliesTo ?? ['regular', 'extended'], maxRedemptions: cp.maxRedemptions ?? 10, expiresAt: dayEndIso(cp.expiresAt), active: cp.active ?? true, reason: cp.reason }))) { toast('הקוד נשמר', 'ok'); setCp(null); cps.reload(); ent.reload() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  const savePrice = async () => {
    if (!pr) return
    setBusy(true)
    try { if (await sensitive(() => A().savePrice({ code: pr.code, amountAgorot: Math.round(pr.ils * 100), version: pr.version, reason: pr.reason }))) { toast('המחיר עודכן. הזמנות פתוחות שומרות את המחיר שבו נפתחו.', 'ok'); setPr(null); prices.reload() } } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }
  const TARGET_HE: Record<string, string> = { regular: 'רגילה', extended: 'מורחבת', upgrade: 'שדרוג' }
  return (
    <>
      <section className="ui-card ui-stack" aria-labelledby="adm-pr">
        <h2 id="adm-pr" className="ui-card__title">מחירון</h2>
        {prices.error ? <Banner tone="danger">{commerceErrorText(prices.error)}</Banner> : !prices.data ? <Skel h={60} /> : (
          <ul className="ctl__list">{prices.data.map((p) => <li key={p.code}><div><b>{TARGET_HE[p.code]}</b><small>גרסה {p.version}</small></div><b className="num">{ils(p.amountAgorot)}</b><Btn size="sm" variant="ghost" onClick={() => setPr({ code: p.code as 'regular', ils: p.amountAgorot / 100, version: p.version, reason: '' })}>שינוי</Btn></li>)}</ul>
        )}
        {pr && (
          <div className="ctl__grant ui-stack">
            <Banner tone="warn">המחיר החדש חל על הזמנות חדשות בלבד. עדכנו גם את התנאים אם המחירים מופיעים שם.</Banner>
            <label className="ui-field"><span className="ui-field__label">מחיר חדש ל{TARGET_HE[pr.code]} (₪)</span><input className="ui-input" type="number" min={1} max={100000} step={1} value={pr.ils} onChange={(e) => setPr({ ...pr, ils: Math.max(1, Number(e.target.value) || 1) })} /></label>
            <label className="ui-field"><span className="ui-field__label">סיבה (נרשמת ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={pr.reason} onChange={(e) => setPr({ ...pr, reason: e.target.value })} /></label>
            <div className="ctl__pager"><Btn size="sm" variant="ghost" onClick={() => setPr(null)}>ביטול</Btn><Btn size="sm" variant="dark" busy={busy} disabled={pr.reason.trim().length < 5} onClick={savePrice}>שמירה</Btn></div>
          </div>
        )}
      </section>
      <section className="ui-card ui-stack" aria-labelledby="adm-cp">
        <div className="adm__row"><h2 id="adm-cp" className="ui-card__title">קודי הטבה</h2><Btn size="sm" variant="ghost" onClick={() => setCp({ code: '', percent: 10, appliesTo: ['regular', 'extended'], maxRedemptions: 20, expiresAt: '', active: true, reason: '' })}><Ticket /> קוד חדש</Btn></div>
        <p className="ui-field__hint">קוד נותן הנחה לקמפיין אחד בכל פעם (פעם אחת לקמפיין), עד 90%, דרך מנגנון ההנחות הרגיל. ניסיונות שגויים מוגבלים ל-10 בשעה לחשבון.</p>
        {cps.error ? <Banner tone="danger">{commerceErrorText(cps.error)}</Banner> : !cps.data ? <Skel h={44} /> : !cps.data.length ? <small className="ui-muted">אין קודים.</small> : (
          <ul className="ctl__list">{cps.data.map((c) => <li key={c.id}><div><b dir="ltr" className="adm__ltr">{c.code}</b><small>{c.percent}% · {c.appliesTo.map((t) => TARGET_HE[t]).join(', ')} · נוצלו {num(c.redeemed)}/{num(c.maxRedemptions)} · עד {day(c.expiresAt)}</small></div>{!c.active && <Badge>כבוי</Badge>}<Btn size="sm" variant="ghost" onClick={() => setCp({ ...c, reason: '' })}>עריכה</Btn></li>)}</ul>
        )}
        {cp && (
          <div className="ctl__grant ui-stack">
            {!cp.id && <label className="ui-field"><span className="ui-field__label">קוד (6 עד 24 אותיות באנגלית או ספרות)</span><input className="ui-input ui-input--ltr" dir="ltr" maxLength={24} value={cp.code ?? ''} onChange={(e) => setCp({ ...cp, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></label>}
            <div className="adm__two">
              <label className="ui-field"><span className="ui-field__label">אחוז</span><input className="ui-input" type="number" min={1} max={90} value={cp.percent ?? 10} onChange={(e) => setCp({ ...cp, percent: Math.max(1, Math.min(90, Number(e.target.value) || 1)) })} /></label>
              <label className="ui-field"><span className="ui-field__label">מספר שימושים</span><input className="ui-input" type="number" min={1} max={10000} value={cp.maxRedemptions ?? 10} onChange={(e) => setCp({ ...cp, maxRedemptions: Math.max(1, Math.min(10000, Number(e.target.value) || 1)) })} /></label>
            </div>
            <fieldset className="adm__checks"><legend>חל על</legend>{(['regular', 'extended', 'upgrade'] as const).map((t) => <label key={t}><input type="checkbox" checked={(cp.appliesTo ?? []).includes(t)} onChange={(e) => setCp({ ...cp, appliesTo: e.target.checked ? [...(cp.appliesTo ?? []), t] : (cp.appliesTo ?? []).filter((x) => x !== t) })} /> {TARGET_HE[t]}</label>)}</fieldset>
            <label className="ui-field"><span className="ui-field__label">בתוקף עד</span><input className="ui-input" type="date" min={addDay(localDay(), 1)} max={addDay(localDay(), 364)} value={localDay(cp.expiresAt)} onChange={(e) => setCp({ ...cp, expiresAt: e.target.value })} /></label>
            <label className="adm__check"><input type="checkbox" checked={cp.active ?? true} onChange={(e) => setCp({ ...cp, active: e.target.checked })} /> פעיל</label>
            <label className="ui-field"><span className="ui-field__label">למה (נרשם ביומן)</span><textarea className="ui-textarea" rows={2} maxLength={300} value={cp.reason} onChange={(e) => setCp({ ...cp, reason: e.target.value })} /></label>
            <div className="ctl__pager"><Btn size="sm" variant="ghost" onClick={() => setCp(null)}>ביטול</Btn><Btn size="sm" variant="dark" busy={busy} disabled={cp.reason.trim().length < 5 || !cp.expiresAt || !(cp.appliesTo ?? []).length || (!cp.id && !/^[A-Z0-9]{6,24}$/.test(cp.code ?? ''))} onClick={saveCoupon}>שמירה</Btn></div>
          </div>
        )}
      </section>
      <section className="ui-card ui-stack" aria-labelledby="adm-ent">
        <h2 id="adm-ent" className="ui-card__title">זכאויות מיוחדות</h2>
        {ent.error ? <Banner tone="danger">{commerceErrorText(ent.error)}</Banner> : !ent.data ? <Skel h={60} /> : (
          <>
            <dl className="ctl__dl"><div><dt>הסכמים ארגוניים בתוקף</dt><dd className="num">{num(ent.data.agreements)}</dd></div><div><dt>קודי הטבה פעילים</dt><dd className="num">{num(ent.data.couponsActive)}</dd></div><div><dt>הנחות פעילות לקמפיינים</dt><dd className="num">{num(ent.data.discountsActive)}</dd></div><div><dt>הענקות ללא תשלום</dt><dd className="num">{num(ent.data.grants.length)}</dd></div></dl>
            {ent.data.grants.length > 0 && <ul className="ctl__list">{ent.data.grants.map((g) => <li key={g.campaignId}><div><b>{g.campaignName}</b><small>{PLAN_HE[g.plan] ?? g.plan} · {num(g.days)} ימים · עד {day(g.deadlineAt)} · {g.reason}</small></div></li>)}</ul>}
            <p className="ui-field__hint">הענקה ללא תשלום והנחה לקמפיין בודד נעשות מפרטי הקמפיין בלשונית קמפיינים.</p>
          </>
        )}
        {ags.data && ags.data.length > 0 && <><b>הסכמים</b><ul className="ctl__list">{ags.data.map((g) => <li key={g.organizationId}><div><b>{g.organizationName}</b><small>{g.percent}% · {num(g.claimed)}/{num(g.quota)} קמפיינים · עד {day(g.expiresAt)}</small></div></li>)}</ul></>}
      </section>
    </>
  )
}

/* ---------- system: load, failed jobs, capabilities ---------- */
function SystemTab() {
  const l = useAsync(() => A().load(), [])
  const j = useAsync(() => A().jobs(), [])
  const c = useAsync(() => A().capabilities(), [])
  const mb = (b: number) => `${num(Math.round(b / 1048576))} MB`
  const tiles: [string, string | undefined, typeof Gauge][] = l.data ? [['דיווחים בשעה', num(l.data.submissions1h), Gauge], ['דיווחים ביממה', num(l.data.submissions24h), Gauge], ['ממתינים לאישור', num(l.data.pendingReports), ListChecks], ['הצטרפויות ביממה', num(l.data.joins24h), Users], ['קמפיינים רצים', num(l.data.activeRuns), Activity], ['עדכוני דף בתור', num(l.data.snapshotDue), RefreshCw], ['תשלומים פתוחים', num(l.data.paymentsPending), Coins], ['גודל מסד הנתונים', mb(l.data.databaseBytes), ScrollText]] : []
  return (
    <>
      <section className="ui-stack" aria-labelledby="adm-load">
        <h2 id="adm-load" className="adm__h2">עומס {l.data && <small className="ui-muted">· נמדד {dayTime(l.data.at)}</small>}</h2>
        {l.error ? <Load err={l.error} reload={l.reload} /> : !l.data ? <Skel h={90} /> : <div className="ctl__tiles">{tiles.map(([t, v, I]) => <div key={t} className="ui-card ctl__tile"><I aria-hidden="true" /><b className="num">{v}</b><small>{t}</small></div>)}</div>}
      </section>
      <section className="ui-card ui-stack" aria-labelledby="adm-jobs">
        <h2 id="adm-jobs" className="ui-card__title">משימות מתוזמנות שנכשלו</h2>
        {j.error ? <Banner tone="danger">{commerceErrorText(j.error)}</Banner> : !j.data ? <Skel h={44} /> : (
          <>
            {!j.data.snapshot.length ? <Banner tone="ok">אין עדכוני דף ציבורי שנכשלו.</Banner> : <ul className="ctl__list">{j.data.snapshot.map((s) => <li key={s.campaignId}><div><b>{s.campaignName}</b><small>{num(s.failures)} כשלונות · ניסיון הבא {dayTime(s.nextDueAt)} · פורסם לאחרונה {dayTime(s.publishedAt) || '–'}</small></div></li>)}</ul>}
            {j.data.cronState === 'absent' ? <small className="ui-muted">המשימות המתוזמנות לא מותקנות בסביבה הזו, ולכן אין מה לבדוק.</small>
              : j.data.cronState === 'unreadable' ? <Banner tone="warn">אין לשרת הרשאת קריאה ליומן המשימות המתוזמנות. בדקו ישירות בדשבורד של Supabase.</Banner>
                : !j.data.cron.length ? <Banner tone="ok">אין משימות מתוזמנות שנכשלו ב-7 הימים האחרונים.</Banner>
                  : <ul className="ctl__list">{j.data.cron.map((x, i) => <li key={i}><div><b dir="ltr" className="adm__ltr">{x.job}</b><small>{x.status} · {dayTime(x.startTime)}</small><small dir="ltr" className="adm__ltr adm__clip">{x.message}</small></div></li>)}</ul>}
          </>
        )}
      </section>
      <section className="ui-card ui-stack" aria-labelledby="adm-cap">
        <h2 id="adm-cap" className="ui-card__title">יכולות פתוחות בסביבה הזו {c.data && <Badge tone="ink">{ENV_HE[c.data.environment]}</Badge>}</h2>
        {c.error ? <Banner tone="danger">{commerceErrorText(c.error)}</Banner> : !c.data ? <Skel h={120} /> : (
          <div className="adm__caps" role="region" aria-label="יכולות וסודות" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">יכולת</th><th scope="col">מצב</th></tr></thead>
              <tbody>
                {Object.entries(c.data.flags).map(([k, v]) => <tr key={k}><th scope="row">{FLAG_HE[k] ?? k}</th><td>{v ? <Badge tone="spark">פתוח</Badge> : <Badge>סגור</Badge>}</td></tr>)}
                {Object.entries(c.data.configured).map(([k, v]) => <tr key={k}><th scope="row">{FLAG_HE[k] ?? k}</th><td>{v ? <Badge tone="sky">מוגדר</Badge> : <Badge tone="coral">חסר</Badge>}</td></tr>)}
              </tbody>
            </table>
          </div>
        )}
        <p className="ui-field__hint">רק האם כל מתג פתוח והאם סוד הוגדר. ערכי הסודות לא נקראים לכאן אף פעם. פתיחת התכונות באתר עצמו נעשית בנפרד, בהגדרות הבנייה שלו.</p>
      </section>
    </>
  )
}

/* ---------- audit ---------- */
function AuditTab() {
  const [before, setBefore] = useState<string | undefined>()
  const a = useAsync(() => A().audit(before), [before])
  if (a.error) return <Load err={a.error} reload={a.reload} />
  const ACT_HE: Record<string, string> = { 'customer.viewed': 'צפייה בפרטי לקוח', 'price.changed': 'שינוי מחיר', 'discount.changed': 'שינוי הנחה', 'campaign.granted': 'הענקת חבילה', 'payment.recorded': 'רישום תשלום שהתקבל', 'account.suspension_changed': 'השעיה', 'coupon.saved': 'קוד הטבה', 'agreement.saved': 'הסכם ארגוני', 'incident.saved': 'תקלה', 'support.updated': 'טיפול בפנייה', 'payment_exception.resolved': 'טיפול בתשלום חריג', 'raffle.reviewed': 'בדיקת תקנון הגרלה', 'campaign.viewed': 'צפייה בקמפיין', 'campaign.extended': 'הארכת קמפיין' }
  return (
    <section className="ui-card ui-stack" aria-labelledby="adm-aud">
      <h2 id="adm-aud" className="ui-card__title">יומן ביקורת</h2>
      {!a.data ? <Skel h={80} /> : !a.data.length ? <Empty icon={<BadgeCheck />} title="היומן ריק" /> : (
        <ul className="ctl__list">{a.data.map((x) => <li key={x.id}><div><b>{ACT_HE[x.action] ?? x.action}</b><small>{dayTime(x.createdAt)} · מפעיל {short(x.actorId)}{typeof x.metadata.reason === 'string' ? ` · ${x.metadata.reason}` : ''}</small></div></li>)}</ul>
      )}
      <div className="ctl__pager"><Btn size="sm" variant="ghost" disabled={!before} onClick={() => setBefore(undefined)}>לחדשים</Btn><Btn size="sm" variant="ghost" disabled={!a.data || a.data.length < 50} onClick={() => a.data && setBefore(a.data[a.data.length - 1].createdAt)}>ישנים יותר</Btn></div>
    </section>
  )
}
