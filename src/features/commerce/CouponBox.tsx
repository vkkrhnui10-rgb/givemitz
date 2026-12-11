/**
 * Coupon code and organisation agreement inside the purchase window (ws-commerce, R60).
 * Both only create a campaign discount on the server; the checkout then prices the order from it (one price path).
 * Shown only where the commerce API is available for this build (demo: always, flagged demo by the window).
 */
import { useEffect, useId, useState } from 'react'
import { Building2, Ticket } from 'lucide-react'
import { api, type OrgPlan } from '../../api'
import { Banner, Btn } from '../../components/ui/kit'
import { commerceErrorText } from './errors'
import { day } from './format'

export function CouponBox({ campaignId, onApplied }: { campaignId: string; onApplied: () => void }) {
  const c = api.commerce
  const id = useId()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'info' | 'danger'; text: string } | null>(null)
  const [org, setOrg] = useState<OrgPlan | null>(null)
  const ok = !!c?.available()
  useEffect(() => {
    if (!ok) return
    let gone = false
    c!.orgPlans().then((l) => { if (!gone) setOrg(l.find((o) => o.active && o.percent > 0 && !o.campaigns.includes(campaignId) && o.claimed < o.quota) ?? null) }, () => { /* no agreement shown */ })
    return () => { gone = true }
  }, [ok, c, campaignId])
  if (!ok) return null
  const apply = async (e: React.FormEvent) => {
    e.preventDefault(); if (!code.trim()) return
    setBusy(true); setMsg(null)
    try {
      const r = await c!.applyCoupon(campaignId, code)
      if (r.status === 'applied') { setMsg({ tone: 'ok', text: `הקוד הופעל: ${r.percent}% הנחה${r.expiresAt ? ` עד ${day(r.expiresAt)}` : ''}. המחירים למעלה כבר מעודכנים.` }); setCode(''); onApplied() }
      else if (r.status === 'already') setMsg({ tone: 'info', text: 'הקוד הזה כבר הופעל על הקמפיין.' })
      else if (r.status === 'used_up') setMsg({ tone: 'danger', text: 'הקוד הזה כבר נוצל עד הסוף.' })
      else setMsg({ tone: 'danger', text: 'הקוד לא נמצא או שפג תוקפו.' })
    } catch (x) { setMsg({ tone: 'danger', text: commerceErrorText(x) }) } finally { setBusy(false) }
  }
  const claim = async () => {
    setBusy(true); setMsg(null)
    try { const r = await c!.claimOrgPlan(campaignId); setMsg({ tone: 'ok', text: `הסכם הארגון הופעל: ${r.percent}% הנחה.` }); setOrg(null); onApplied() }
    catch (x) { setMsg({ tone: 'danger', text: commerceErrorText(x) }) } finally { setBusy(false) }
  }
  return (
    <div className="bill__coupon ui-stack">
      {org && <Btn size="sm" variant="soft" busy={busy} onClick={claim}><Building2 /> להחיל את הסכם {org.organizationName || 'הארגון'} ({org.percent}% הנחה)</Btn>}
      {!open ? <button type="button" className="ui-link bill__link" onClick={() => setOpen(true)}><Ticket aria-hidden="true" /> יש לכם קוד הטבה?</button> : (
        <form className="bill__couponrow" onSubmit={apply}>
          <label htmlFor={id} className="sr-only">קוד הטבה</label>
          <input id={id} className="ui-input ui-input--ltr" dir="ltr" autoComplete="off" autoCapitalize="characters" maxLength={40} placeholder="קוד הטבה" value={code} onChange={(e) => setCode(e.target.value)} />
          <Btn type="submit" size="sm" variant="dark" busy={busy} disabled={!code.trim()}>הפעלה</Btn>
        </form>
      )}
      {msg && <Banner tone={msg.tone === 'danger' ? 'danger' : msg.tone === 'ok' ? 'ok' : 'info'}>{msg.text}</Banner>}
    </div>
  )
}
