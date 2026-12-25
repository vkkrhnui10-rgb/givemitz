/**
 * Operator home: "what is waiting for me". One look at what needs a decision today, one search over customers and
 * campaigns, and the platform numbers. Every count comes from the server's own admin routes (R60 status, control
 * overview); nothing is estimated here. A zero hides its row; with nothing open the inbox says so plainly.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, ArrowLeft, Building2, CheckCircle2, Coins, CreditCard, LayoutGrid, LifeBuoy, Megaphone, RefreshCw, Search, Server, Ticket } from 'lucide-react'
import { operatorView } from '../../api/operatorView'
import { api, type ControlCampaign } from '../../api'
import type { AdminCustomer } from '../../api/commerceTypes'
import { useAsync } from '../../lib/useAsync'
import { errorText } from '../../lib/errors'
import { campaignsN } from '../../features/commerce/format'
import { Badge, Banner, Btn, Empty, Skel, num } from '../../components/ui/kit'

export type Top = 'home' | 'customers' | 'money' | 'service' | 'system'
export type Go = (top: Top, sub?: string) => void
const ENV_HE: Record<string, string> = { local: 'מקומי', staging: 'שרת הרצה', production: 'ייצור', unknown: 'לא מוגדר' }
export const CAMPAIGN_STATUS_HE: Record<string, string> = { DRAFT: 'טיוטה', LIVE: 'פעיל (חבילה)', FREE_ACTIVE: 'פעיל (חינם)', ENDED: 'הסתיים', CANCELLED: 'בוטל' }
const shekel = (agorot: number) => `₪${num(Math.round(agorot / 100))}`

interface Item { key: string; n: number; text: string; icon: typeof Megaphone; tone: 'coral' | 'sun' | 'sky'; go: [Top, string?]; cta: string }

export function ControlHome({ go, openCustomer, openCampaign }: { go: Go; openCustomer: (id: string) => void; openCampaign: (id: string) => void }) {
  const live = api.mode === 'live'
  const A = api.admin!
  const st = useAsync(() => A.status(), [])
  const ov = useAsync(() => (live ? api.control.overview() : Promise.resolve(null)), [live])
  const cap = useAsync(() => A.capabilities(), [])
  const opv = operatorView()
  const rw = useAsync(() => (opv ? opv.raffleWaiting() : Promise.resolve(null)), [opv])
  const reload = () => { st.reload(); ov.reload(); cap.reload(); rw.reload() }

  const s = st.data
  const open = s ? s.incidents.filter((i) => i.status !== 'resolved') : []
  const items: Item[] = s ? ([
    { key: 'exc', n: s.paymentExceptions, text: s.paymentExceptions === 1 ? 'חריגת תשלום אחת פתוחה' : `${num(s.paymentExceptions)} חריגות תשלום פתוחות`, icon: CreditCard, tone: 'coral', go: ['money', 'purchases'], cta: 'לטיפול' },
    { key: 'unapplied', n: s.verifiedUnapplied, text: s.verifiedUnapplied === 1 ? 'תשלום מאומת אחד עוד לא הופעל' : `${num(s.verifiedUnapplied)} תשלומים מאומתים עוד לא הופעלו`, icon: Coins, tone: 'coral', go: ['money', 'purchases'], cta: 'לבדיקה' },
    { key: 'support', n: s.supportOpen, text: s.supportOpen === 1 ? 'פנייה אחת מחכה לתשובה' : `${num(s.supportOpen)} פניות מחכות לתשובה`, icon: LifeBuoy, tone: 'sun', go: ['service', 'support'], cta: 'לפניות' },
    { key: 'inc', n: open.length, text: open.length === 1 ? `תקלה פתוחה: ${open[0].title}` : `${num(open.length)} תקלות פתוחות`, icon: AlertTriangle, tone: open.some((i) => i.severity === 'critical') ? 'coral' : 'sun', go: ['service', 'status'], cta: 'למצב השירות' },
    { key: 'snap', n: s.snapshotFailures, text: s.snapshotFailures === 1 ? 'עדכון אחד של דף קמפיין ציבורי נכשל' : `${num(s.snapshotFailures)} עדכונים של דפי קמפיין ציבוריים נכשלו`, icon: Server, tone: 'sun', go: ['system', 'system'], cta: 'למערכת' },
  ] as Item[]).filter((i) => i.n > 0) : []

  return (
    <div className="ui-stack ch">
      {A.demo && <Banner tone="demo">ממשק הדגמה: הנתונים כאן הם של הדפדפן הזה בלבד, לא של לקוחות אמיתיים.</Banner>}
      <section className="ui-card ui-stack" aria-labelledby="ch-inbox">
        <div className="ch__head"><h2 id="ch-inbox" className="ui-card__title">מה מחכה לי</h2><Btn size="sm" variant="ghost" onClick={reload} aria-label="רענון"><RefreshCw /></Btn></div>
        {st.error ? <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={st.reload}>לנסות שוב</Btn>}>{errorText(st.error)}</Banner>
        : !s ? <><Skel h={56} /><Skel h={56} /></>
        : !items.length && !rw.data?.total ? <div className="ch__calm"><CheckCircle2 aria-hidden="true" /><div><b>אין שום דבר שמחכה לך.</b><small>אין תשלומים תקועים, פניות פתוחות, תקלות או הגרלות לאישור.</small></div></div>
        : (
          <ul className="ch__inbox">
            {!!rw.data?.total && (
              <li className="ch__item ch__item--sky ch__item--list">
                <span className="ch__ico" aria-hidden="true"><Ticket /></span>
                <b>{rw.data.total === 1 ? 'הגרלה אחת מחכה לאישור שלך' : `${num(rw.data.total)} הגרלות מחכות לאישור שלך`}</b>
                <ul className="ch__sublist">{rw.data.rows.slice(0, 5).map((r) => <li key={r.campaignId}><span><b>{r.name}</b><small>{r.organization} · נשמר {new Date(r.savedAt).toLocaleDateString('he-IL')}</small></span><Btn size="sm" variant="ghost" onClick={() => openCampaign(r.campaignId)}>לבדיקה <ArrowLeft /></Btn></li>)}</ul>
              </li>
            )}
            {items.map((i) => (
              <li key={i.key} className={`ch__item ch__item--${i.tone}`}>
                <span className="ch__ico" aria-hidden="true"><i.icon /></span>
                <b>{i.text}</b>
                <Btn size="sm" variant="ghost" onClick={() => go(i.go[0], i.go[1])}>{i.cta} <ArrowLeft /></Btn>
              </li>
            ))}
          </ul>
        )}
        {ov.data && ov.data.pendingReports > 0 && <p className="ch__note"><Megaphone aria-hidden="true" /> בכל הקמפיינים יחד מחכים לאישור <b>{count(ov.data.pendingReports, 'דיווח אחד', 'דיווחים')}</b>. את הדיווחים מאשרים מנהלי הקמפיינים.</p>}
      </section>

      <FindAnything openCustomer={openCustomer} openCampaign={openCampaign} />

      {live && (
        <div className="ctl__tiles">
          {([['קמפיינים', ov.data?.campaigns, LayoutGrid], ['פעילים עכשיו', ov.data?.active, Activity], ['ארגונים', ov.data?.organizations, Building2], ['הכנסות מאומתות', ov.data ? shekel(ov.data.verifiedAgorot) : undefined, Coins]] as [string, number | string | undefined, typeof LayoutGrid][]).map(([t, v, I]) => (
            <div key={t} className="ui-card ctl__tile"><I aria-hidden="true" />{ov.error ? <b>–</b> : v === undefined ? <Skel w={70} h={28} /> : <b className="num">{typeof v === 'number' ? num(v) : v}</b>}<small>{t}</small></div>
          ))}
        </div>
      )}

      <section className="ui-card ch__sys" aria-labelledby="ch-sys">
        <h2 id="ch-sys" className="ui-card__title">מצב המערכת</h2>
        {cap.error ? <small className="ui-muted">{errorText(cap.error)}</small> : !cap.data ? <Skel h={24} w={260} /> : (
          <p className="ch__env"><Badge tone={cap.data.environment === 'production' ? 'coral' : 'sky'}>{ENV_HE[cap.data.environment] ?? cap.data.environment}</Badge>
            {s ? (open.length ? <span>{open.length === 1 ? 'תקלה אחת פתוחה' : `${num(open.length)} תקלות פתוחות`}</span> : <span>השירות תקין, אין תקלות פתוחות.</span>) : null}
            <Btn size="sm" variant="ghost" onClick={() => go('system', 'system')}>פרטים <ArrowLeft /></Btn></p>
        )}
      </section>
    </div>
  )
}

/** One search box: customers (server search by organisation name or e-mail start) and, live, the latest 100 campaigns by name. */
function FindAnything({ openCustomer, openCampaign }: { openCustomer: (id: string) => void; openCampaign: (id: string) => void }) {
  const live = api.mode === 'live'
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [cus, setCus] = useState<AdminCustomer[] | null>(null)
  const [err, setErr] = useState('')
  const camps = useAsync(() => (live && term ? api.control.campaigns() : Promise.resolve([] as ControlCampaign[])), [live, !!term])
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 350); return () => clearTimeout(t) }, [q])
  useEffect(() => {
    if (term.length < 2) { setCus(null); setErr(''); return }
    let on = true
    api.admin!.customers({ q: term }).then((r) => { if (on) { setCus(r.items.slice(0, 8)); setErr('') } }, (e) => { if (on) setErr(errorText(e)) })
    return () => { on = false }
  }, [term])
  const lc = term.toLowerCase()
  const cm = term.length >= 2 ? (camps.data ?? []).filter((c) => c.name.toLowerCase().includes(lc)).slice(0, 8) : []
  return (
    <section className="ui-card ui-stack" aria-labelledby="ch-find">
      <h2 id="ch-find" className="ui-card__title">חיפוש</h2>
      <label className="ch__search"><Search aria-hidden="true" /><span className="sr-only">חיפוש לקוח או קמפיין</span>
        <input className="ui-input" type="search" maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} placeholder="שם ארגון, תחילת מייל או שם קמפיין" /></label>
      {term.length >= 2 && (
        err ? <Banner tone="danger">{err}</Banner>
        : !cus ? <Skel h={44} />
        : !cus.length && !cm.length ? <Empty icon={<Search />} title="לא נמצא">נסו חלק אחר מהשם, או את תחילת המייל של הלקוח.</Empty>
        : (
          <div className="ch__results">
            {cus.length > 0 && <div className="ui-stack"><b className="ch__rh">לקוחות</b>
              <ul className="ctl__list">{cus.map((c) => <li key={c.organizationId}><div><b>{c.name || 'ללא שם'}</b><small>{campaignsN(c.campaigns)} · {num(c.live)} פעילים{c.openRequests ? ` · ${num(c.openRequests)} פניות פתוחות` : ''}</small></div>{c.suspended && <Badge tone="coral">מושעה</Badge>}<Btn size="sm" variant="ghost" onClick={() => openCustomer(c.organizationId)}>כרטיס לקוח</Btn></li>)}</ul></div>}
            {cm.length > 0 && <div className="ui-stack"><b className="ch__rh">קמפיינים <small>(מתוך 100 האחרונים)</small></b>
              <ul className="ctl__list">{cm.map((c) => <li key={c.id}><div><b>{c.name}</b><small>{CAMPAIGN_STATUS_HE[c.status] ?? c.status} · {new Date(c.createdAt).toLocaleDateString('he-IL')}</small></div><Btn size="sm" variant="ghost" onClick={() => openCampaign(c.id)}>פרטים</Btn></li>)}</ul></div>}
          </div>
        )
      )}
    </section>
  )
}
