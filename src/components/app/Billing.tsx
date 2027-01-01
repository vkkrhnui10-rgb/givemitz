/* Plans, upgrade and purchase states. Card data is never collected here:
 * api.billing.checkout returns the payment provider's hosted page (Grow); the demo adapter simulates it.
 * Nothing is shown as paid until the server says the order is VERIFIED (see PayReturnPage). */
import { useEffect, useState } from 'react'
import { ArrowRight, Check, CircleAlert, CreditCard, Loader2, Lock, PartyPopper } from 'lucide-react'
import { business } from '../../config/business'
import type { Campaign, PlanId } from '../../domain/app'
import { api, capsFor, type PriceQuote } from '../../api'
import { brand } from '../../config/brand'
import { errorText } from '../../lib/errors'
import { PLANS, hoursLabel, planById, priceLabel } from '../../config/plans'
import { Badge, Banner, Btn, Confetti, Field, Modal } from '../ui/kit'
import './billing.css'
import { CouponBox } from '../../features/commerce/CouponBox' // ws-commerce

const ils = (agorot: number) => `₪${(agorot / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`

export function PlanCards({ current, value, onPick, compact, prices }: { current?: PlanId; value?: PlanId; onPick?: (id: PlanId) => void; compact?: boolean; /** server prices for THIS campaign, in agorot (overrides the public list price) */ prices?: Partial<Record<PlanId, { amount: number; list: number }>> }) {
  return (
    <div className="plans-in"><div className={`plans ${compact ? 'plans--compact' : ''}`}>
      {PLANS.map((p) => {
        const isCur = p.id === current
        const sel = p.id === value
        const Tag = onPick && p.id !== 'org' && !isCur ? 'button' : 'div'
        return (
          <Tag key={p.id} type={Tag === 'button' ? 'button' : undefined} className={`plan ${p.id === 'regular' ? 'plan--hot' : ''}`} aria-pressed={Tag === 'button' ? sel : undefined} onClick={Tag === 'button' ? () => onPick!(p.id) : undefined}>
            <div className="plan__head">
              <b>{p.name}</b>
              {isCur ? <Badge tone="ink">החבילה הנוכחית</Badge> : p.id === 'regular' ? <Badge tone="sun">מומלצת לסניף</Badge> : null}
            </div>
            <p className="plan__price">
              {prices?.[p.id] && prices[p.id]!.list > prices[p.id]!.amount && <s className="plan__was num">{ils(prices[p.id]!.list)}</s>}
              <span className="num">{prices?.[p.id] ? ils(prices[p.id]!.amount) : priceLabel(p)}</span>{p.price ? <small>לקמפיין</small> : null}
            </p>
            <p className="plan__blurb">{p.blurb}</p>
            {!compact && <ul className="plan__perks">{p.perks.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul>}
            {compact && <p className="plan__meta">{p.participants ? <>עד <span className="num">{p.participants}</span> משתתפים</> : 'לפי צורך'} · {hoursLabel(p.hours)}</p>}
            {p.id === 'org' && onPick && <a className="plan__contact" href={brand.waHref} target="_blank" rel="noopener noreferrer">דברו איתנו</a>}
          </Tag>
        )
      })}
    </div></div>
  )
}

type Phase = 'pick' | 'details' | 'paying' | 'ok' | 'failed'
const WA = brand.waHref
const BUYER_KEY = 'gm:buyer:v1'

/** Upgrade or buy another period for ONE campaign. Link and data never change. */
export function UpgradeModal({ open, onClose, c, reason, onDone }: { open: boolean; onClose: () => void; c: Campaign; reason?: 'limit' | 'expiring' | 'expired' | 'upgrade'; onDone: (c: Campaign) => void }) {
  const cur = c.entitlement.plan
  const renew = reason === 'expired' || reason === 'expiring'
  const live = !c.demo && api.mode === 'live'
  const canPay = capsFor(c.id).checkout
  const [plan, setPlan] = useState<PlanId>(cur === 'free' ? 'regular' : cur)
  const [phase, setPhase] = useState<Phase>('pick')
  const [err, setErr] = useState('')
  const [simFail, setSimFail] = useState(false)
  const [quotes, setQuotes] = useState<PriceQuote[] | null>(null)
  const [quoteErr, setQuoteErr] = useState('')
  const [buyer, setBuyer] = useState(() => { try { return JSON.parse(sessionStorage.getItem(BUYER_KEY) ?? 'null') ?? { name: '', phone: '' } } catch { return { name: '', phone: '' } } })
  const [agree, setAgree] = useState(false)
  const p = planById(plan)
  const [openedAt] = useState(() => Date.now())

  // Regular → extended while a paid period is running is priced by the server as an upgrade (difference only).
  const running = c.state === 'active' && !!c.entitlement.activatedAt && (!c.entitlement.expiresAt || Date.parse(c.entitlement.expiresAt) > openedAt)
  // the difference is paid while the package is valid, also when the campaign itself ended before it
  const inPackage = running || (c.state === 'results' && Date.parse(c.entitlement.deadlineAt ?? '') > openedAt)
  const runningPaid = running && cur !== 'free'
  const upgrade = !renew && cur === 'regular' && plan === 'extended' && inPackage
  // an approved raffle fixed the dates: a package can only add places to the free campaign that runs now, or be upgraded
  const fixed = !!c.entitlement.datesFixed && !!c.entitlement.activatedAt
  const noUse = fixed && !upgrade && !(running && cur === 'free')
  const q = quotes?.find((x) => x.code === (upgrade ? 'upgrade' : plan))
  const amountLabel = q ? ils(q.amountAgorot) : priceLabel(p)
  const prices = quotes ? Object.fromEntries(quotes.filter((x) => x.code !== 'upgrade').map((x) => [x.code, { amount: x.amountAgorot, list: x.listAgorot }])) : undefined

  const [quoteRound, setQuoteRound] = useState(0) // ws-commerce: re-read prices after a coupon
  useEffect(() => {
    if (!open || (!live && !c.demo)) return
    let gone = false
    setQuotes(null); setQuoteErr('') // a price from an earlier opening is never offered again
    api.billing.quote(c.id).then((r) => { if (!gone) setQuotes(r) }, (x) => { if (!gone) setQuoteErr(errorText(x)) })
    return () => { gone = true }
  }, [open, live, c.id, c.demo, quoteRound])

  const close = () => { if (phase === 'paying') return; setPhase('pick'); setErr(''); onClose() }
  const pay = async () => {
    setPhase('paying'); setErr('')
    try {
      if (live) try { sessionStorage.setItem(BUYER_KEY, JSON.stringify(buyer)) } catch { /* ignore */ }
      const r = await api.billing.checkout(c.id, plan, live ? { upgrade, buyer } : { upgrade, outcome: simFail ? 'failed' : 'success' })
      if (r.status === 'redirect') { window.location.assign(r.url); return }
      if (r.status === 'paid') { window.location.hash = `#/pay/${r.orderId}`; return }
      if (r.status === 'success') { setPhase('ok'); const fresh = await api.campaigns.get(c.id); if (fresh) onDone(fresh) }
      else { setErr(r.reason); setPhase('failed') }
    } catch (x) { setErr(errorText(x)); setPhase(live ? 'details' : 'failed') }
  }

  const title = phase === 'ok' ? (runningPaid ? 'הקמפיין שודרג!' : 'התשלום אושר!') : phase === 'failed' ? 'התשלום לא עבר' : phase === 'paying' ? (live ? 'מעבירים לעמוד התשלום…' : 'מעבירים לתשלום מאובטח…') : phase === 'details' ? 'פרטים לקבלה' : renew ? 'רכישת תקופה נוספת' : reason === 'limit' ? 'הגעתם למגבלת המשתתפים' : 'שדרוג הקמפיין'
  const sub = phase === 'pick'
    ? reason === 'limit' ? 'כל מי שכבר הצטרף ממשיך כרגיל. כדי לקבל משתתפים חדשים, בחרו חבילה גדולה יותר.'
      : reason === 'expired' ? 'הקמפיין בתצוגת תוצאות. רכישה מחזירה אותו לפעילות, עם אותו קישור ואותם נתונים.'
        : reason === 'expiring' ? 'הזכאות מסתיימת בקרוב. אפשר להאריך עכשיו, בלי לעצור את הקמפיין.'
          : 'הקישור, המשתתפים והנקודות נשמרים בדיוק כמו שהם.'
    : phase === 'details' ? 'חברת הסליקה צריכה שם וטלפון כדי להפיק קבלה. את פרטי האשראי ממלאים רק בעמוד שלה.'
      : undefined

  const pickFoot = !live || canPay
    ? <><Btn variant="ghost" onClick={close}>אחר כך</Btn><Btn variant="dark" onClick={() => (live ? setPhase('details') : pay())} disabled={plan === 'org' || plan === 'free' || noUse || (live && !q)}>{live ? <>המשך <span className="num">{amountLabel}</span></> : <><CreditCard /> לתשלום {amountLabel}</>}</Btn></>
    : <><Btn variant="ghost" onClick={close}>סגירה</Btn><Btn variant="dark" href={WA}>דברו איתנו על שדרוג</Btn></>

  return (
    <Modal open={open} onClose={close} title={title} sub={sub} width={phase === 'pick' ? 760 : 480}
      foot={phase === 'pick' ? pickFoot
        : phase === 'details' ? (
          <>
            <Btn variant="ghost" onClick={() => { setErr(''); setPhase('pick') }}><ArrowRight /> חזרה</Btn>
            <Btn variant="dark" type="submit" form="bill-buyer" disabled={!agree}><Lock /> לתשלום מאובטח <span className="num">{amountLabel}</span></Btn>
          </>
        ) : phase === 'ok' ? <Btn variant="dark" onClick={close}>{runningPaid ? 'מעולה, חזרה לקמפיין' : 'מעולה, להפעלה'}</Btn>
          : phase === 'failed' ? <><Btn variant="ghost" onClick={close}>ביטול</Btn><Btn variant="dark" onClick={() => setPhase('pick')}>לנסות שוב</Btn></> : undefined}>
      {phase === 'pick' && (
        <div className="ui-stack">
          {live && !canPay && <Banner tone="info">התשלום המקוון עוד לא פתוח. בינתיים משדרגים דרכנו בוואטסאפ, והקישור והנתונים של הקמפיין נשארים כמו שהם.</Banner>}
          {quoteErr && <Banner tone="danger">{quoteErr}</Banner>}
          {noUse && <Banner tone="info">יש בקמפיין הגרלה שאושרה, ולכן התאריכים שלו קבועים ואי אפשר להוסיף לו תקופה. לתקופה נוספת פותחים קמפיין חדש.</Banner>}
          <PlanCards compact current={renew ? undefined : cur} value={plan} prices={prices} onPick={(id) => id !== 'free' && setPlan(id)} />
          {upgrade && q && <p className="bill__note">משדרגים באמצע תקופה, אז משלמים רק את ההפרש: <b className="num">{ils(q.amountAgorot)}</b>. סיום התקופה לא משתנה.</p>}
          {q && q.discountPercent > 0 && <p className="bill__note">יש לקמפיין הזה הנחה של <b className="num">{q.discountPercent}%</b>. המחיר שמופיע כבר כולל אותה.</p>}
          <ul className="bill__facts">
            <li><Check /> תשלום חד־פעמי לקמפיין הזה בלבד. בלי חידוש אוטומטי.</li>
            <li><Check /> {fixed ? 'המקומות מתווספים מיד. בגלל ההגרלה שאושרה, תאריך הסיום לא משתנה.' : runningPaid || upgrade ? (upgrade ? 'החבילה מתעדכנת מיד, ותאריך הסיום לא משתנה.' : '30 הימים מתווספים לסוף התקופה הנוכחית.') : 'אחרי התשלום מפעילים את הקמפיין מתי שרוצים, בלי תאריך אחרון. ימי הפעילות נספרים רק מההפעלה.'}</li>
            <li><Check /> התשלום מתבצע בעמוד מאובטח של חברת הסליקה. אנחנו לא רואים את פרטי האשראי.</li>
            <li><Check /> אחרי הרכישה אין החזר כספי, מלבד מה שהחוק מחייב.</li>
          </ul>
          {(live ? canPay : api.mode === 'demo') && <CouponBox campaignId={c.id} onApplied={() => setQuoteRound((n) => n + 1)} />}
          {c.demo && <label className="bill__sim"><input type="checkbox" checked={simFail} onChange={(e) => setSimFail(e.target.checked)} /> הדגמה: לדמות תשלום שנכשל</label>}
        </div>
      )}
      {phase === 'details' && (
        <form id="bill-buyer" className="ui-stack" onSubmit={(e) => { e.preventDefault(); if (agree) pay() }}>
          <div className="bill__sum">
            <span>{upgrade ? `שדרוג למסלול ${p.name}` : `מסלול ${p.name}`} · {c.name}</span>
            <b className="num">{amountLabel}</b>
          </div>
          <Field label="שם פרטי ושם משפחה לקבלה">{(id, d) => <input id={id} aria-describedby={d} className="ui-input" required maxLength={100} autoComplete="name" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />}</Field>
          <Field label="טלפון נייד" hint="לשם תישלח הקבלה, אם חברת הסליקה שולחת ב־SMS.">{(id, d) => <input id={id} aria-describedby={d} className="ui-input ui-input--ltr" required inputMode="tel" autoComplete="tel" dir="ltr" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} />}</Field>
          <p className="ui-field__hint">המוכר: {business.owner}, {business.kind}{business.taxId && ` מס' ${business.taxId}`}{business.address && `, ${business.address}`} · <span dir="ltr">{business.phone}</span></p>
          <label className="bill__agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> <span>קראתי ואני מסכים/ה ל<a href="#/terms" target="_blank" rel="noopener">תנאי השימוש</a> ול<a href="#/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>.</span></label>
          {err && <Banner tone="danger">{err}</Banner>}
        </form>
      )}
      {phase === 'paying' && <div className="bill__state"><Loader2 className="bill__spin" aria-hidden="true" /><p>{live ? 'עוד רגע תעברו לעמוד התשלום של חברת הסליקה. אחרי התשלום תחזרו לכאן.' : 'לא לסגור את החלון. זה לוקח כמה שניות.'}</p></div>}
      {phase === 'ok' && (
        <div className="bill__state">
          <Confetti fire={1} />
          <span className="bill__ok"><PartyPopper /></span>
          {runningPaid
            ? <p>חבילת <b>{p.name}</b> פעילה: עד <span className="num">{p.participants}</span> משתתפים. הקישור לא השתנה.</p>
            : <p>חבילת <b>{p.name}</b> שולמה. אפשר להפעיל את הקמפיין מתי שתרצו, בלי תאריך אחרון. תקופה של {hoursLabel(p.hours)} מתחילה רק מרגע ההפעלה.</p>}
          {c.demo && <Badge tone="demo">רכישת הדגמה, לא בוצע חיוב</Badge>}
        </div>
      )}
      {phase === 'failed' && <div className="bill__state"><span className="bill__bad"><CircleAlert /></span><p>{err}</p></div>}
    </Modal>
  )
}
