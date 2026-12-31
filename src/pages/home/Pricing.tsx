import { SwipeDots } from '../../components/ui/Swipe'
import { Check } from 'lucide-react'
import { PLANS, hoursLabel } from '../../config/plans'
import { planPriceLabel, usePublicPrices } from '../../features/commerce/usePublicPrices'
import { brand } from '../../config/brand'
import './pricing.css'

export function Pricing() {
  // One price source: the server catalog when connected, its mirror otherwise (src/config/priceCatalog.ts).
  const prices = usePublicPrices()
  return (
    <section className="prc" id="pricing" aria-labelledby="prc-title">
      <div className="container">
        <div className="prc__head">
          <h2 id="prc-title" className="h2 rv">מתחילים בחינם. <b>משלמים רק כשגדלים.</b></h2>
          <p className="prc__sub rv" style={{ ['--i' as string]: 1 }}>תשלום חד־פעמי לכל קמפיין, בלי מנוי ובלי חידוש אוטומטי. התקופה מתחילה רק כשמפעילים.</p>
        </div>
        <ul className="prc__grid swp">
          {PLANS.map((p, i) => (
            <li key={p.id} className={`prc__card rv ${p.id === 'regular' ? 'is-hot' : ''}`} style={{ ['--i' as string]: i }}>
              {p.id === 'regular' && <span className="prc__tag">מומלצת לסניף</span>}
              <h3>{p.name}</h3>
              <p className="prc__blurb">{p.blurb}</p>
              <p className="prc__price"><b>{planPriceLabel(prices, p.id)}</b>{p.price ? <small>לקמפיין</small> : null}</p>
              <p className="prc__meta">{p.participants ? `עד ${p.participants} משתתפים` : 'מספר משתתפים לפי צורך'} · {hoursLabel(p.hours)}</p>
              <ul>{p.perks.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul>
              <a className={`prc__cta ${p.id === 'free' ? 'is-main' : ''}`} href={p.id === 'org' ? brand.waHref : brand.startHref} target={p.id === 'org' ? '_blank' : undefined} rel={p.id === 'org' ? 'noopener noreferrer' : undefined}>
                {p.id === 'free' ? 'פתחו קמפיין בחינם' : p.id === 'org' ? 'דברו איתנו' : 'מתחילים בחינם, משדרגים מתי שרוצים'}
              </a>
            </li>
          ))}
        </ul>
        <SwipeDots n={PLANS.length} />
        <p className="prc__fine">שדרוג לא משנה את הקישור ולא מוחק נתונים. כשהזכאות מסתיימת, הקמפיין עובר לתצוגת תוצאות עד לרכישת תקופה נוספת.</p>
      </div>
    </section>
  )
}
