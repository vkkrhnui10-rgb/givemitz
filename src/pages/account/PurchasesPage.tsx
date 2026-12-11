/**
 * #/purchases: the organiser's purchases and service requests (ws-commerce, R60).
 * Every state comes from the server's order ledger; this page never says "paid" on its own.
 * Journeys: continue an unpaid order, abandon it (15+ minutes) to change plan, activate a paid-but-not-activated purchase
 * (30-day window, then the late window), see the activation deadline, ask for a refund or help (policy text is a draft
 * marked for the owner's approval), and see the answer here.
 */
import { useEffect, useState } from 'react'
import { BadgeCheck, CircleAlert, Clock, CreditCard, KeyRound, LifeBuoy, MessageSquare, ReceiptText, RefreshCw, Store } from 'lucide-react'
import { api, ForbiddenError, type Purchase, type ServiceKind, type ServiceRequest } from '../../api'
import { AppBar } from '../../components/app/common'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Skel, StateScreen, useToast } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { REFUND_POLICY } from '../../config/refundPolicy'
import { commerceErrorText } from '../../features/commerce/errors'
import { KIND_HE, PLAN_HE, STATUS_HE, day, dayTime, ils } from '../../features/commerce/format'
import './purchases.css'

const WA = 'https://wa.me/972527926282'

export function PurchasesPage() {
  const c = api.commerce
  const acc = useAsync(() => api.auth.current(), [])
  useEffect(() => { document.title = 'רכישות ושירות · GiveMitz' }, [])
  if (!c || !c.available()) return <StateScreen icon={<Store />} title="רכישות ושירות" actions={<><Btn variant="dark" href="#/campaigns">לקמפיינים שלי</Btn><Btn variant="ghost" href={WA}>כתבו לנו בוואטסאפ</Btn></>}>עמוד הרכישות עוד לא פתוח בשרת הזה. מצב התשלום של כל קמפיין מופיע בקמפיין עצמו, ולכל שאלה על חיוב אנחנו בוואטסאפ.</StateScreen>
  if (acc.loading) return <div className="pur" aria-busy="true" />
  if (!acc.data) return <StateScreen icon={<KeyRound />} color="sky" title="צריך להתחבר" actions={<Btn variant="dark" onClick={() => { try { sessionStorage.setItem('gm:after-login', '#/purchases') } catch { /* ignore */ } location.hash = '#/login' }}>התחברות</Btn>}>התחברו עם החשבון שממנו קניתם, ונראה לכם את הרכישות.</StateScreen>
  return <Purchases />
}

function Purchases() {
  const c = api.commerce!
  const toast = useToast()
  const [pages, setPages] = useState<Purchase[][]>([])
  const [next, setNext] = useState<string | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const reqs = useAsync(() => c.requests(), [tick])
  const orgs = useAsync(() => c.orgPlans(), [])
  const [ask, setAsk] = useState<{ order?: Purchase; kind: ServiceKind } | null>(null)
  const [cancel, setCancel] = useState<Purchase | null>(null)

  useEffect(() => {
    let gone = false
    setErr(null); setPages([])
    c.purchases().then((r) => { if (!gone) { setPages([r.items]); setNext(r.next) } }, (x) => { if (!gone) setErr(x) })
    return () => { gone = true }
  }, [c, tick])
  const more = async () => { if (!next) return; setBusy(true); try { const r = await c.purchases(next); setPages((p) => [...p, r.items]); setNext(r.next) } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) } }
  const items = pages.flat()
  const reload = () => setTick((t) => t + 1)
  const doCancel = async () => {
    if (!cancel) return
    setBusy(true)
    try { await c.cancelPending(cancel.orderId); toast('ההזמנה בוטלה. לא חויבתם עליה.', 'info'); setCancel(null); reload() } catch (x) { toast(commerceErrorText(x), 'err') } finally { setBusy(false) }
  }

  if (err instanceof ForbiddenError) return <StateScreen icon={<KeyRound />} color="sky" title="צריך להתחבר מחדש" actions={<Btn variant="dark" href="#/login">התחברות</Btn>}>החיבור פג. התחברו שוב כדי לראות את הרכישות.</StateScreen>
  const demo = api.mode === 'demo' || items.some((x) => x.demo)
  return (
    <div className="pur">
      <AppBar center={demo ? <DemoBadge /> : undefined}><Btn size="sm" variant="ghost" href="#/campaigns">הקמפיינים שלי</Btn></AppBar>
      <main className="container pur__main ui-stack">
        <header className="ui-page-head pur__head"><div className="ui-page-head__t">
          <h1>רכישות ושירות</h1>
          <p className="ui-page-head__sub">כל רכישה היא לקמפיין אחד ולתקופה אחת, בלי חידוש אוטומטי. המצב כאן מגיע מהשרת אחרי אישור חברת הסליקה.</p>
        </div></header>
        {demo && <Banner tone="demo">זה עמוד הדגמה: הרכישות כאן נשמרות רק בדפדפן הזה, ושום דבר לא חויב.</Banner>}

        {orgs.data && orgs.data.length > 0 && (
          <section className="ui-card ui-stack" aria-labelledby="pur-org">
            <h2 id="pur-org" className="ui-card__title">הסכם ארגוני</h2>
            {orgs.data.map((o) => (
              <p key={o.organizationId}>{o.organizationName}: <b className="num">{o.percent}%</b> הנחה על כל המסלולים, ל־<span className="num">{o.quota}</span> קמפיינים (נוצלו <span className="num">{o.claimed}</span>){o.active ? <> · בתוקף עד {day(o.expiresAt)}</> : <> · <Badge tone="coral">לא בתוקף</Badge></>}. מפעילים את ההנחה מחלון התשלום של הקמפיין.</p>
            ))}
          </section>
        )}

        <section className="ui-stack" aria-labelledby="pur-list">
          <div className="pur__row"><h2 id="pur-list" className="pur__h2">הרכישות</h2><Btn size="sm" variant="ghost" onClick={reload}><RefreshCw /> רענון</Btn></div>
          {err ? <div className="ui-card"><Empty icon={<CircleAlert />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={reload}>לנסות שוב</Btn>}>{commerceErrorText(err)}</Empty></div>
            : !pages.length ? <div className="ui-stack" aria-busy="true"><Skel h={96} /><Skel h={96} /></div>
              : !items.length ? <div className="ui-card"><Empty icon={<ReceiptText />} title="עוד אין רכישות" action={<Btn variant="dark" href="#/campaigns">לקמפיינים</Btn>}>רוכשים מסלול מתוך הקמפיין, בחלון השדרוג.</Empty></div>
                : <ul className="pur__list">{items.map((p) => <PurchaseCard key={p.orderId} p={p} onAsk={(kind) => setAsk({ order: p, kind })} onCancel={() => setCancel(p)} />)}</ul>}
          {next && <Btn variant="ghost" busy={busy} onClick={more}>רכישות קודמות</Btn>}
        </section>

        <section className="ui-card ui-stack" aria-labelledby="pur-req">
          <div className="pur__row"><h2 id="pur-req" className="ui-card__title">בקשות שירות</h2><Btn size="sm" variant="ghost" onClick={() => setAsk({ kind: 'OTHER' })}><LifeBuoy /> בקשה חדשה</Btn></div>
          {reqs.error ? <Banner tone="danger">{commerceErrorText(reqs.error)}</Banner> : !reqs.data ? <Skel h={44} /> : !reqs.data.length ? <p className="ui-muted">אין בקשות. שאלה על חיוב, הפעלה או החזר? פתחו בקשה ונענה כאן.</p> : (
            <ul className="pur__reqs">{reqs.data.map((r) => <RequestRow key={r.id} r={r} />)}</ul>
          )}
        </section>
      </main>
      {ask && <AskModal order={ask.order} kind={ask.kind} onClose={() => setAsk(null)} onSent={() => { setAsk(null); reload() }} />}
      <Modal open={!!cancel} onClose={() => setCancel(null)} title="לבטל את ההזמנה שלא שולמה?" sub="אחרי הביטול אפשר לבחור מסלול אחר. אם השלמתם תשלום בעמוד של חברת הסליקה בדקות האחרונות, אל תבטלו: חכו לאישור."
        foot={<><Btn variant="ghost" onClick={() => setCancel(null)}>חזרה</Btn><Btn variant="dark" busy={busy} onClick={doCancel}>ביטול ההזמנה</Btn></>}>
        {cancel && <p>{cancel.campaignName} · מסלול {PLAN_HE[cancel.plan]} · <span className="num">{ils(cancel.amountAgorot)}</span></p>}
      </Modal>
    </div>
  )
}

function stateOf(p: Purchase, now = Date.now()) {
  if (p.state === 'PENDING') return { tone: 'sun' as const, label: 'ממתין לתשלום', icon: Clock }
  if (p.state === 'CANCELLED') return { tone: 'neutral' as const, label: 'בוטלה', icon: CircleAlert }
  if (p.state === 'REFUNDED') return { tone: 'ink' as const, label: 'הוחזר', icon: CircleAlert }
  if (p.redeemed) return { tone: 'spark' as const, label: 'שולם והופעל', icon: BadgeCheck }
  if (p.lateUntil && Date.parse(p.lateUntil) <= now) return { tone: 'coral' as const, label: 'תקופת ההפעלה עברה', icon: CircleAlert }
  return { tone: 'sky' as const, label: 'שולם, מחכה להפעלה', icon: BadgeCheck }
}

function PurchaseCard({ p, onAsk, onCancel }: { p: Purchase; onAsk: (k: ServiceKind) => void; onCancel: () => void }) {
  const now = Date.now()
  const s = stateOf(p, now)
  const late = !p.redeemed && p.state === 'VERIFIED' && p.activateBy && Date.parse(p.activateBy) <= now && p.lateUntil && Date.parse(p.lateUntil) > now
  const waiting = !p.redeemed && p.state === 'VERIFIED' && p.activateBy && Date.parse(p.activateBy) > now
  return (
    <li className="ui-card pur__card">
      <div className="pur__top">
        <div>
          <b className="pur__name">{p.campaignName}</b>
          <small className="ui-muted">{p.kind === 'UPGRADE' ? 'שדרוג למורחבת' : `מסלול ${PLAN_HE[p.plan]}`} · {day(p.createdAt)}</small>
        </div>
        <div className="pur__amount">
          {p.discountPercent > 0 && <s className="num ui-muted">{ils(p.listAgorot)}</s>}
          <b className="num">{ils(p.amountAgorot)}</b>
        </div>
      </div>
      <div className="pur__state"><Badge tone={s.tone}>{s.label}</Badge>{p.request && <Badge tone="neutral">{KIND_HE[p.request.kind]}: {STATUS_HE[p.request.status]}</Badge>}</div>
      {p.state === 'PENDING' && <p className="pur__note">אם השלמתם את התשלום, האישור מגיע בדרך כלל תוך דקה. {p.cancellable ? 'אפשר גם לבטל את ההזמנה ולבחור מסלול אחר.' : 'ביטול אפשרי 15 דקות אחרי פתיחת ההזמנה.'}</p>}
      {waiting && <p className="pur__note">אפשר להפעיל את הקמפיין מתי שתרצו עד <b>{dayTime(p.activateBy)}</b>. 30 ימי הפעילות נספרים מההפעלה.</p>}
      {late && <p className="pur__note">חלון 30 הימים להפעלה עבר. עדיין אפשר להפעיל עד <b>{dayTime(p.lateUntil)}</b>, אבל הימים נספרים מסוף החלון ({day(p.activateBy)}).</p>}
      {p.redeemed && p.deadlineAt && <p className="pur__note">התקופה ששולמה בתוקף עד <b>{dayTime(p.deadlineAt)}</b>.</p>}
      {p.state === 'CANCELLED' && <p className="pur__note">על הזמנה שבוטלה לא מחייבים. אם בכל זאת ירד חיוב, פתחו בקשה ונבדוק.</p>}
      <div className="pur__acts">
        {p.state === 'PENDING' && p.payUrl && <Btn size="sm" variant="dark" href={p.payUrl}><CreditCard /> המשך לתשלום</Btn>}
        {p.state === 'PENDING' && <Btn size="sm" variant="ghost" href={`#/pay/${p.orderId}`}>בדיקת מצב</Btn>}
        {p.state === 'PENDING' && p.cancellable && <Btn size="sm" variant="ghost" onClick={onCancel}>ביטול ההזמנה</Btn>}
        {(waiting || late) && <Btn size="sm" variant="dark" href={link.dashboard(p.campaignId)}>להפעלת הקמפיין</Btn>}
        {p.redeemed && <Btn size="sm" variant="ghost" href={link.dashboard(p.campaignId)}>לקמפיין</Btn>}
        {!p.request && p.state !== 'CANCELLED' && <Btn size="sm" variant="ghost" onClick={() => onAsk(p.state === 'VERIFIED' ? 'REFUND' : 'CHARGE')}><MessageSquare /> בקשת שירות או החזר</Btn>}
        {p.state === 'CANCELLED' && !p.request && <Btn size="sm" variant="ghost" onClick={() => onAsk('CHARGE')}><MessageSquare /> חויבתי בכל זאת</Btn>}
      </div>
    </li>
  )
}

function RequestRow({ r }: { r: ServiceRequest }) {
  return (
    <li>
      <div className="pur__row"><b>{KIND_HE[r.kind]}{r.campaignName ? ` · ${r.campaignName}` : ''}</b><Badge tone={r.status === 'RESOLVED' ? 'spark' : r.status === 'REJECTED' ? 'coral' : 'sun'}>{STATUS_HE[r.status]}</Badge></div>
      <p className="pur__msg">{r.message}</p>
      {r.reply && <p className="pur__reply"><b>התשובה שלנו:</b> {r.reply}</p>}
      <small className="ui-muted">נשלחה {dayTime(r.createdAt)}{r.updatedAt !== r.createdAt ? ` · עודכנה ${dayTime(r.updatedAt)}` : ''}</small>
    </li>
  )
}

function AskModal({ order, kind: k0, onClose, onSent }: { order?: Purchase; kind: ServiceKind; onClose: () => void; onSent: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState<ServiceKind>(k0)
  const [msg, setMsg] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const refund = kind === 'REFUND'
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { const r = await api.commerce!.requestService({ kind, message: msg, orderId: order?.orderId, campaignId: order?.campaignId }); toast(r.replayed ? 'הבקשה כבר אצלנו.' : 'הבקשה נשלחה. התשובה תופיע כאן.', 'ok'); onSent() }
    catch (x) { setErr(commerceErrorText(x)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={order ? `בקשה על ${order.campaignName}` : 'בקשת שירות'} sub={order ? `${order.kind === 'UPGRADE' ? 'שדרוג' : `מסלול ${PLAN_HE[order.plan]}`} · ${ils(order.amountAgorot)} · ${day(order.createdAt)}` : undefined} width={520}
      foot={<><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn variant="dark" type="submit" form="pur-ask" busy={busy} disabled={msg.trim().length < 10 || (refund && !ok)}>שליחה</Btn></>}>
      <form id="pur-ask" className="ui-stack" onSubmit={send}>
        <label className="ui-field"><span className="ui-field__label">נושא</span>
          <select className="ui-input ui-select" value={kind} onChange={(e) => setKind(e.target.value as ServiceKind)}>{Object.entries(KIND_HE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="ui-field"><span className="ui-field__label">מה קרה? (10 עד 1000 תווים)</span>
          <textarea className="ui-textarea" rows={4} maxLength={1000} value={msg} onChange={(e) => setMsg(e.target.value)} required />
        </label>
        {refund && (
          <div className="pur__policy" role="region" aria-label={REFUND_POLICY.title}>
            {!REFUND_POLICY.approved && <Badge tone="coral">טיוטה, ממתין לאישור הבעלים</Badge>}
            <b>{REFUND_POLICY.title}</b>
            <ul>{REFUND_POLICY.text.map((t) => <li key={t}>{t}</li>)}</ul>
            <label className="pur__ok"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> קראתי</label>
          </div>
        )}
        <p className="ui-field__hint">לא כותבים כאן פרטי אשראי. הבקשה נשמרת עם החשבון שלכם ונענית כאן.</p>
        {err && <Banner tone="danger">{err}</Banner>}
      </form>
    </Modal>
  )
}
