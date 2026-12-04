/* Plans, upgrade and purchase states. Card data is never collected here:
 * api.billing.checkout opens the provider's hosted page (demo adapter simulates it). */
import { useState } from 'react'
import { Check, CircleAlert, CreditCard, Loader2, PartyPopper } from 'lucide-react'
import type { Campaign, PlanId } from '../../domain/app'
import { api } from '../../api'
import { errorText } from '../../lib/errors'
import { PLANS, hoursLabel, planById, priceLabel } from '../../config/plans'
import { Badge, Btn, Confetti, Modal } from '../ui/kit'
import './billing.css'

export function PlanCards({ current, value, onPick, compact }: { current?: PlanId; value?: PlanId; onPick?: (id: PlanId) => void; compact?: boolean }) {
  return (
    <div className={`plans ${compact ? 'plans--compact' : ''}`}>
      {PLANS.map((p) => {
        const isCur = p.id === current
        const sel = p.id === value
        const Tag = onPick && p.id !== 'org' && !isCur ? 'button' : 'div'
        return (
          <Tag key={p.id} type={Tag === 'button' ? 'button' : undefined} className={`plan ${p.id === 'regular' ? 'plan--hot' : ''}`} aria-pressed={Tag === 'button' ? sel : undefined} onClick={Tag === 'button' ? () => onPick!(p.id) : undefined}>
            <div className="plan__head">
              <b>{p.name}</b>
              {isCur ? <Badge tone="ink">החבילה הנוכחית</Badge> : p.id === 'regular' ? <Badge tone="sun">הכי נבחרת</Badge> : null}
            </div>
            <p className="plan__price"><span className="num">{priceLabel(p)}</span>{p.price ? <small>לקמפיין</small> : null}</p>
            <p className="plan__blurb">{p.blurb}</p>
            {!compact && <ul className="plan__perks">{p.perks.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul>}
            {compact && <p className="plan__meta">{p.participants ? <>עד <span className="num">{p.participants}</span> משתתפים</> : 'לפי צורך'} · {hoursLabel(p.hours)}</p>}
            {p.id === 'org' && onPick && <a className="plan__contact" href="https://wa.me/972527926282" target="_blank" rel="noopener noreferrer">דברו איתנו</a>}
          </Tag>
        )
      })}
    </div>
  )
}

type Phase = 'pick' | 'paying' | 'ok' | 'failed'

/** Upgrade or buy another period for ONE campaign. Link and data never change. */
export function UpgradeModal({ open, onClose, c, reason, onDone }: { open: boolean; onClose: () => void; c: Campaign; reason?: 'limit' | 'expiring' | 'expired' | 'upgrade'; onDone: (c: Campaign) => void }) {
  const cur = c.entitlement.plan
  const renew = reason === 'expired' || reason === 'expiring'
  const [plan, setPlan] = useState<PlanId>(cur === 'free' ? 'regular' : cur)
  const [phase, setPhase] = useState<Phase>('pick')
  const [err, setErr] = useState('')
  const [simFail, setSimFail] = useState(false)
  const p = planById(plan)

  const close = () => { if (phase === 'paying') return; setPhase('pick'); onClose() }
  const pay = async () => {
    setPhase('paying')
    try {
      const r = await api.billing.checkout(c.id, plan, simFail ? 'failed' : 'success')
      if (r.status === 'success') { setPhase('ok'); const fresh = await api.campaigns.get(c.id); if (fresh) onDone(fresh) }
      else { setErr(r.reason); setPhase('failed') }
    } catch (x) { setErr(errorText(x)); setPhase('failed') }
  }

  const title = phase === 'ok' ? 'הקמפיין שודרג!' : phase === 'failed' ? 'התשלום לא עבר' : phase === 'paying' ? 'מעבירים לתשלום מאובטח…' : renew ? 'רכישת תקופה נוספת' : reason === 'limit' ? 'הגעתם למגבלת המשתתפים' : 'שדרוג הקמפיין'
  const sub = phase === 'pick'
    ? reason === 'limit' ? 'כל מי שכבר הצטרף ממשיך כרגיל. כדי לקבל משתתפים חדשים, בחרו חבילה גדולה יותר.'
      : reason === 'expired' ? 'הקמפיין בתצוגת תוצאות. רכישה מחזירה אותו לפעילות, עם אותו קישור ואותם נתונים.'
        : reason === 'expiring' ? 'הזכאות מסתיימת בקרוב. אפשר להאריך עכשיו, בלי לעצור את הקמפיין.'
          : 'הקישור, המשתתפים והנקודות נשמרים בדיוק כמו שהם.'
    : undefined

  return (
    <Modal open={open} onClose={close} title={title} sub={sub} width={phase === 'pick' ? 760 : 460}
      foot={phase === 'pick' ? (
        <>
          <Btn variant="ghost" onClick={close}>אחר כך</Btn>
          <Btn variant="dark" onClick={pay} disabled={plan === 'org' || plan === 'free'}><CreditCard /> לתשלום {priceLabel(p)}</Btn>
        </>
      ) : phase === 'ok' ? <Btn variant="dark" onClick={close}>מעולה, חזרה לקמפיין</Btn>
        : phase === 'failed' ? <><Btn variant="ghost" onClick={close}>ביטול</Btn><Btn variant="dark" onClick={() => setPhase('pick')}>לנסות שוב</Btn></> : undefined}>
      {phase === 'pick' && (
        <div className="ui-stack">
          <PlanCards compact current={renew ? undefined : cur} value={plan} onPick={(id) => id !== 'free' && setPlan(id)} />
          <ul className="bill__facts">
            <li><Check /> תשלום חד־פעמי לקמפיין הזה בלבד. בלי חידוש אוטומטי.</li>
            <li><Check /> {c.entitlement.activatedAt ? 'התקופה מתחילה עכשיו.' : 'התקופה מתחילה רק כשמפעילים את הקמפיין.'} אפשר להפעיל לחלק מהזמן.</li>
            <li><Check /> התשלום מתבצע בעמוד מאובטח של חברת הסליקה.</li>
          </ul>
          {c.demo && <label className="bill__sim"><input type="checkbox" checked={simFail} onChange={(e) => setSimFail(e.target.checked)} /> הדגמה: לדמות תשלום שנכשל</label>}
        </div>
      )}
      {phase === 'paying' && <div className="bill__state"><Loader2 className="bill__spin" aria-hidden="true" /><p>לא לסגור את החלון. זה לוקח כמה שניות.</p></div>}
      {phase === 'ok' && (
        <div className="bill__state">
          <Confetti fire={1} />
          <span className="bill__ok"><PartyPopper /></span>
          <p>חבילת <b>{p.name}</b> פעילה: עד <span className="num">{p.participants}</span> משתתפים, {hoursLabel(p.hours)}. הקישור לא השתנה.</p>
          {c.demo && <Badge tone="demo">רכישת הדגמה, לא בוצע חיוב</Badge>}
        </div>
      )}
      {phase === 'failed' && <div className="bill__state"><span className="bill__bad"><CircleAlert /></span><p>{err}</p></div>}
    </Modal>
  )
}
