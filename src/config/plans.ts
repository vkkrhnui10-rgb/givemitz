/**
 * Plans. Prices are configuration, not code: override with VITE_PRICE_REGULAR /
 * VITE_PRICE_EXTENDED at build time, and in production read them from the API
 * (api.billing.quote) so they can change without a deploy. The server's price catalog is what is charged.
 * Every purchase is for ONE campaign, no auto-renew, the clock starts on first activation.
 */
import type { PlanId } from '../domain/app'

const env = import.meta.env as Record<string, string | undefined>
const price = (key: string, fallback: number) => {
  const v = Number(env[key])
  return Number.isFinite(v) && v > 0 ? v : fallback
}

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
  { id: 'free', name: 'חינם', participants: 10, hours: 72, price: 0, blurb: 'לנסות בלי התחייבות', perks: ['עד 10 משתתפים', '72 שעות פעילות', 'כל סוגי המשימות', 'דף קמפיין מעוצב'] },
  { id: 'regular', name: 'רגילה', participants: 80, hours: 30 * 24, price: price('VITE_PRICE_REGULAR', 249), blurb: 'לסניף, לכיתה או לשכבה', perks: ['עד 80 משתתפים', '30 ימי זכאות', 'קבוצות ותחרות', 'מסך גדול לאירוע'] },
  { id: 'extended', name: 'מורחבת', participants: 350, hours: 30 * 24, price: price('VITE_PRICE_EXTENDED', 349), blurb: 'לבית ספר או לקהילה גדולה', perks: ['עד 350 משתתפים', '30 ימי זכאות', 'כל מה שברגילה', 'מדריך לכל קבוצה'] },
  { id: 'org', name: 'ארגונית', participants: null, hours: null, price: null, blurb: 'לרשתות ותנועות ארציות', perks: ['מספר משתתפים לפי צורך', 'כמה קמפיינים במקביל', 'ליווי אישי', 'מיתוג מלא'] },
]

/** Regular → extended while a paid campaign is running (server catalog code "upgrade"). Display only; the server prices the order. */
export const UPGRADE_PRICE = price('VITE_PRICE_UPGRADE', 100)

export const planById = (id: PlanId) => PLANS.find((p) => p.id === id)!
export const priceLabel = (p: Plan) => (p.price === null ? 'בהתאמה' : p.price === 0 ? '₪0' : `₪${p.price}`)
export const hoursLabel = (h: number | null) => (h === null ? 'לפי הסכם' : h < 24 * 7 ? `${h} שעות` : `${Math.round(h / 24)} ימים`)
