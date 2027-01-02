/**
 * Where the payment page sends the buyer back (#/pay/<order id>). It only READS the server's order state:
 * returning here proves nothing. Paid = the provider webhook verified the order and the period was applied.
 */
import { useEffect, useRef, useState } from 'react'
import { CircleAlert, Clock, Compass, KeyRound, Loader2, PartyPopper } from 'lucide-react'
import { api, ForbiddenError, type OrderStatus } from '../../api'
import { clearPendingOrder, readPendingOrder } from '../../api/live/billing'
import { AppBar } from '../../components/app/common'
import { Btn, Confetti, StateScreen, BackLink } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { link } from '../../lib/router'
import '../../components/app/billing.css'
import './misc.css'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EVERY = 3000
const TRIES = 40 // about two minutes, then the buyer chooses to check again
const ASK = [1, 8, 18, TRIES - 1] // the tries that ask the payment provider itself: after 3 seconds, then about every half minute

type View = { k: 'wait' } | { k: 'order'; o: OrderStatus; done: boolean } | { k: 'login' } | { k: 'none' } | { k: 'error'; msg: string }

export function PayReturnPage({ orderId }: { orderId?: string }) {
  const pending = (() => { try { return readPendingOrder(localStorage) } catch { return null } })()
  const id = orderId && UUID.test(orderId) ? orderId.toLowerCase() : pending?.orderId
  const campaignId = pending && pending.orderId === id ? pending.campaignId : undefined
  const [v, setV] = useState<View>(id && api.mode === 'live' ? { k: 'wait' } : { k: 'none' })
  const [round, setRound] = useState(0)
  const tries = useRef(0)

  useEffect(() => { document.title = 'מצב התשלום · GiveMitz' }, [])
  useEffect(() => {
    if (!id || api.mode !== 'live') return
    let gone = false, t: ReturnType<typeof setTimeout> | undefined
    tries.current = 0
    const tick = async () => {
      try {
        // The provider's notification normally arrives within seconds. A lost one must not keep the buyer waiting, so the
        // page also asks the provider itself: almost at once, a few more times, and when the buyer presses "check again".
        const o = await api.billing.status(id, (round > 0 && tries.current === 0) || ASK.includes(tries.current))
        if (gone) return
        // Paid = verified AND either applied (renewal, upgrade) or waiting for the organiser to activate.
        const settled = (o.state === 'VERIFIED' && (o.activated || !!o.activateBy || !!o.refundDue)) || o.state === 'CANCELLED' || o.state === 'REFUNDED'
        tries.current++
        const done = settled || tries.current >= TRIES
        setV({ k: 'order', o, done })
        if (settled) { try { clearPendingOrder(localStorage) } catch { /* ignore */ } }
        if (!done) t = setTimeout(tick, EVERY)
      } catch (x) {
        if (gone) return
        if (x instanceof ForbiddenError) setV({ k: 'login' })
        else setV({ k: 'error', msg: errorText(x) })
      }
    }
    tick()
    return () => { gone = true; if (t) clearTimeout(t) }
  }, [id, round])

  const toCampaign = campaignId ? link.dashboard(campaignId) : '#/campaigns'
  const again = <Btn variant="dark" onClick={() => { setV({ k: 'wait' }); setRound((n) => n + 1) }}>לבדוק שוב</Btn>
  const talk = <Btn variant="ghost" href={brand.waHref}>כתבו לנו בוואטסאפ</Btn>
  // ws-commerce: purchases page (continue paying, abandon to change plan, service request), when this build has it.
  const mine = api.commerce?.available() ? <Btn variant="ghost" href="#/purchases">הרכישות שלי</Btn> : null

  let screen
  if (v.k === 'none') screen = <StateScreen icon={<Compass />} title="לא מצאנו תשלום לבדוק" actions={<Btn variant="dark" href="#/campaigns">לקמפיינים שלי</Btn>}>אם שילמתם ממכשיר אחר, היכנסו לקמפיין. המצב שלו מתעדכן לבד אחרי שהתשלום מאושר.</StateScreen>
  else if (v.k === 'login') screen = <StateScreen icon={<KeyRound />} color="sky" title="צריך להתחבר" actions={<Btn variant="dark" onClick={() => { try { sessionStorage.setItem('gm:after-login', `#/pay/${id}`) } catch { /* ignore */ } location.hash = '#/login' }}>התחברות</Btn>}>התחברו עם החשבון שממנו שילמתם, ונראה לכם את מצב התשלום.</StateScreen>
  else if (v.k === 'error') screen = <StateScreen alert icon={<CircleAlert />} color="coral" title="לא הצלחנו לבדוק את התשלום" actions={<>{again}{talk}</>}>{v.msg} אם שילמתם, התשלום לא הולך לאיבוד ולא תחויבו פעמיים.</StateScreen>
  else if (v.k === 'wait' || (v.k === 'order' && !v.done)) {
    const paid = v.k === 'order' && v.o.state === 'VERIFIED'
    screen = <StateScreen icon={<Loader2 className="bill__spin" />} color="spark" title={paid ? 'התשלום אושר. מעדכנים את הקמפיין…' : 'בודקים את התשלום…'}>{paid ? 'עוד כמה שניות והחבילה מוכנה.' : 'מחכים לאישור מחברת הסליקה. זה לוקח בדרך כלל כמה שניות. אפשר להשאיר את הדף פתוח.'}</StateScreen>
  } else {
    const o = v.o
    if (o.state === 'VERIFIED' && o.refundDue) {
      screen = <StateScreen icon={<CircleAlert />} color="coral" title="התשלום יוחזר" actions={<><Btn variant="dark" href={toCampaign}>חזרה לקמפיין</Btn>{talk}</>}>התשלום נקלט אחרי שהקמפיין כבר לא היה יכול להשתמש בחבילה, ולכן לא הפעלנו אותה. לשאלות על ההחזר כתבו לנו.</StateScreen>
    } else if (o.state === 'VERIFIED' && o.activateBy) {
      const p = planById(o.plan)
      screen = <>
        <Confetti fire={1} />
        <StateScreen icon={<PartyPopper />} color="spark" title="התשלום אושר!" actions={<Btn variant="dark" href={toCampaign}>{campaignId ? 'לקמפיין, להפעלה' : 'לקמפיינים שלי'}</Btn>}>חבילת {p.name} מחכה לכם. אפשר להפעיל את הקמפיין מתי שתרצו, בלי תאריך אחרון. 30 ימי הפעילות יתחילו מההפעלה. הקבלה נשלחת מחברת הסליקה.</StateScreen>
      </>
    } else if (o.state === 'VERIFIED' && o.activated) {
      const p = planById(o.plan)
      screen = <>
        <Confetti fire={1} />
        <StateScreen icon={<PartyPopper />} color="spark" title="התשלום אושר, הקמפיין פעיל!" actions={<Btn variant="dark" href={toCampaign}>{campaignId ? 'חזרה לקמפיין' : 'לקמפיינים שלי'}</Btn>}>חבילת {p.name} פעילה: עד {p.participants} משתתפים. הקישור, המשתתפים והנקודות נשארו כמו שהם. הקבלה נשלחת מחברת הסליקה.</StateScreen>
      </>
    } else if (o.state === 'VERIFIED') {
      screen = <StateScreen icon={<Clock />} color="sun" title="התשלום התקבל, ההפעלה מתעכבת" actions={<>{again}{mine ?? talk}</>}>החיוב נקלט אצלנו. אם החבילה לא פעילה בעוד כמה דקות, כתבו לנו ונסדר את זה ידנית. לא צריך לשלם שוב.</StateScreen>
    } else if (o.state === 'PENDING') {
      screen = <StateScreen icon={<Clock />} color="sun" title="עוד לא קיבלנו אישור" actions={<>{again}{mine}<Btn variant="ghost" href={toCampaign}>חזרה</Btn></>}>אם השלמתם את התשלום, האישור יכול להגיע תוך כמה דקות. אם יצאתם מעמוד התשלום לפני הסוף, לא חויבתם, ואפשר לנסות שוב מהקמפיין{api.commerce?.available() ? ', או לחזור לעמוד התשלום מ"הרכישות שלי"' : ''}.</StateScreen>
    } else {
      screen = <StateScreen icon={<CircleAlert />} color="coral" title={o.state === 'REFUNDED' ? 'התשלום הוחזר' : 'ההזמנה בוטלה'} actions={<><Btn variant="dark" href={toCampaign}>חזרה לקמפיין</Btn>{talk}</>}>{o.state === 'REFUNDED' ? 'הכסף הוחזר לאמצעי התשלום. החבילה לא הופעלה.' : 'ההזמנה הזאת לא חויבה. אפשר להתחיל תשלום חדש מהקמפיין.'}</StateScreen>
    }
  }
  return <div className="mx"><AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar> {screen}</div>
}
