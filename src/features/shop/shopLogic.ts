/**
 * ws-shop: pure rules of the participant shop screen. Everything here reads the server's view (or the labelled demo
 * store's); nothing decides a purchase: the server does, and the screen only explains its answer.
 */
import type { ShopItem, ShopOrder, ShopView } from '../../api/modules'
import type { ShopCategory } from '../../api/shopCategories'
import type { OwnerShopOrder } from '../../api/ownerShop'

export const CATEGORY_LABEL: Record<ShopCategory, string> = {
  treat: 'מתוקים ופינוקים', game: 'משחקים', book: 'ספרים', gear: 'ציוד', experience: 'חוויות', gift: 'מתנות',
}

export const ORDER_STATE: Record<ShopOrder['state'], { t: string; tone: 'sun' | 'spark' | 'neutral'; hint: string }> = {
  RESERVED: { t: 'ממתין למסירה', tone: 'sun', hint: 'הפרס שמור לך. המארגנים ימסרו אותו.' },
  FULFILLED: { t: 'נמסר', tone: 'spark', hint: 'הפרס נמסר לך.' },
  CANCELLED: { t: 'בוטל', tone: 'neutral', hint: 'ההזמנה בוטלה והנקודות חזרו ליתרה.' },
}

export type ItemStatus =
  | { kind: 'ok' }
  | { kind: 'soldOut' }
  | { kind: 'short'; missing: number }
  | { kind: 'limit'; limit: number }
  | { kind: 'closed' }

/** How many units of this prize the participant holds (reserved or delivered). */
export const mineOf = (v: Pick<ShopView, 'orders'>, itemId: string) => v.orders.filter((o) => o.itemId === itemId && o.state !== 'CANCELLED').length

/** What stops this prize from being bought right now, in the server's own order of checks. */
export function itemStatus(v: ShopView, i: ShopItem): ItemStatus {
  if (!v.canBuy) return { kind: 'closed' }
  if (i.available < 1) return { kind: 'soldOut' }
  if (i.perProfileLimit != null && mineOf(v, i.id) >= i.perProfileLimit) return { kind: 'limit', limit: i.perProfileLimit }
  if (v.wallet.available < i.points) return { kind: 'short', missing: i.points - v.wallet.available }
  return { kind: 'ok' }
}

export function statusText(st: ItemStatus): string | null {
  switch (st.kind) {
    case 'soldOut': return 'נגמר'
    case 'short': return st.missing === 1 ? 'חסרה לך נקודה אחת' : `חסרות לך ${st.missing.toLocaleString('he-IL')} נקודות`
    case 'limit': return st.limit === 1 ? 'כבר מימשת את הפרס הזה' : `הגעת למכסה: עד ${st.limit} למשתתף`
    case 'closed': return 'אפשר לממש רק בזמן שהקמפיין פעיל'
    default: return null
  }
}

/**
 * Why a buy was refused. campaign-api answers every refusal with the same INVALID_INPUT, so the screen re-reads the
 * view and compares. Returns null when the fresh view shows the prize as buyable (then the generic text is used).
 */
export function explainRefusal(fresh: ShopView, wanted: Pick<ShopItem, 'id' | 'version' | 'points'>): string | null {
  if (!fresh.canBuy) return 'החנות לא מקבלת הזמנות כרגע (אולי הקמפיין הסתיים או שהחנות נסגרה).'
  const now = fresh.items.find((i) => i.id === wanted.id)
  if (!now) return 'הפרס הזה כבר לא בחנות.'
  if (now.version !== wanted.version) return now.points !== wanted.points ? `המחיר השתנה ל-${now.points.toLocaleString('he-IL')} נקודות. בדקו ונסו שוב.` : 'הפרס עודכן בינתיים. בדקו את הפרטים ונסו שוב.'
  const st = itemStatus(fresh, now)
  if (st.kind === 'soldOut') return 'מישהו הקדים אותך: הפרס הזה נגמר.'
  if (st.kind === 'limit') return statusText(st)
  if (st.kind === 'short') return `אין מספיק נקודות: ${statusText(st)}.`
  return null
}

/** The progress toward a prize the participant cannot afford yet (0..1). */
export const affordRatio = (available: number, price: number) => (price > 0 ? Math.max(0, Math.min(1, available / price)) : 1)

/* ---------- owner CSV ---------- */

const CSV_STATE: Record<OwnerShopOrder['state'], string> = { RESERVED: 'ממתין למסירה', FULFILLED: 'נמסר', CANCELLED: 'בוטל' }
/** One CSV cell: quoted, and a leading = + - @ (or tab/CR) is neutralised so a spreadsheet never runs it as a formula. */
export function csvCell(v: string | number): string {
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}
/** Orders as CSV (UTF-8 with BOM so Excel shows Hebrew), newest first. */
export function ordersCsv(orders: OwnerShopOrder[]): string {
  const rows = [...orders].sort((a, b) => b.at.localeCompare(a.at)).map((o) => [new Date(o.at).toLocaleString('he-IL'), o.alias, o.itemName, o.points, CSV_STATE[o.state]])
  return '﻿' + [['תאריך', 'משתתף', 'פרס', 'נקודות', 'מצב'], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Reduced motion preference (no celebration movement when set). */
export const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
