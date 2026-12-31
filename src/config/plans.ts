/**
 * Plans. Prices come from ONE place: the server catalog (src/config/priceCatalog.ts mirrors its seed, a test keeps
 * them equal). Live screens show the server's own numbers (api.billing.quote for a campaign, usePublicPrices for the
 * public pages); there is no separate build-time price that could drift from what is charged.
 * Every purchase is for ONE campaign, no auto-renew, the clock starts on first activation.
 */
import type { PlanId } from '../domain/app'
import { catalogIls } from './priceCatalog'

export interface Plan {
  id: PlanId
  name: string
  participants: number | null
  /** hours of entitlement (null = custom) */
  hours: number | null
  price: number | null
  blurb: string
  perks: string[]
}

export const PLANS: Plan[] = [
  { id: 'free', name: 'חינם', participants: 10, hours: 72, price: 0, blurb: 'לנסות בלי התחייבות', perks: ['עד 10 משתתפים', '72 שעות פעילות', 'כל היכולות פתוחות', 'בלי כרטיס אשראי'] },
  { id: 'regular', name: 'רגילה', participants: 80, hours: 30 * 24, price: catalogIls('regular'), blurb: 'לסניף, לכיתה או לשכבה', perks: ['עד 80 משתתפים', '30 ימי זכאות', 'כל היכולות פתוחות', 'הארכה או שדרוג בכל רגע'] },
  { id: 'extended', name: 'מורחבת', participants: 350, hours: 30 * 24, price: catalogIls('extended'), blurb: 'לבית ספר או לקהילה גדולה', perks: ['עד 350 משתתפים', '30 ימי זכאות', 'כל היכולות פתוחות', 'מתאים לכמה שכבות או סניפים'] },
  { id: 'org', name: 'ארגונית', participants: null, hours: null, price: null, blurb: 'לרשתות ותנועות ארציות', perks: ['גם מעל 350 משתתפים', 'כמה קמפיינים במקביל', 'ליווי אישי', 'מיתוג מלא'] },
]

/** Regular → extended while a paid campaign is running (server catalog code "upgrade"). Display only; the server prices the order. */
export const UPGRADE_PRICE = catalogIls('upgrade')

export const planById = (id: PlanId) => PLANS.find((p) => p.id === id)!
export const priceLabel = (p: Plan) => (p.price === null ? 'בהתאמה' : p.price === 0 ? '₪0' : `₪${p.price}`)
export const hoursLabel = (h: number | null) => (h === null ? 'לפי הסכם' : h < 24 * 7 ? `${h} שעות` : `${Math.round(h / 24)} ימים`)
