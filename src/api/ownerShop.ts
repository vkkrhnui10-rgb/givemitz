/**
 * Owner side of the reward shop (D5): types, the input rules both adapters share, and a guard. Kept apart from
 * src/api/live/** so the demo store can use the rules without pulling the live adapter into its bundle.
 * The reward shop (R30/R31, campaign-workspace `shop-*` routes, D5). Spending never lowers ranking:
 * the wallet is earned − spent and lives apart from the score ledger (server rule, WS_SERVER_CONTRACTS 3.4).
 * Not part of ModulesApi in src/api/modules.ts; src/api/routedModules.ts passes it through for the routed live
 * build, and `ownerShopOf()` finds it on any adapter that has it.
 */
import { isShopCategory, type ShopCategory } from './shopCategories'

export interface OwnerShopItem {
  id: string; name: string; description: string; points: number; stock: number; available: number; active: boolean; version: number; perProfileLimit: number | null; imageUrl?: string
  /** ws-shop: the stored image reference (R31) and category (R65; absent on an older server) */
  imageRequestId?: string | null; category?: ShopCategory | null
}
export interface OwnerShopCatalog {
  enabled: boolean; /** shop row version; 0 = the shop was never set up */ version: number; items: OwnerShopItem[]
  /** ws-shop: the server stores categories (R65). Without it the category control is not shown. */
  categories?: boolean
}
export type OwnerShopState = 'RESERVED' | 'FULFILLED' | 'CANCELLED'
export interface OwnerShopOrder { id: string; alias: string; itemName: string; points: number; state: OwnerShopState; at: string; itemId?: string }
export interface OwnerShopItemInput {
  id: string; name: string; description: string; points: number; stock: number; active: boolean; perProfileLimit: number | null; /** 0 for a new item */ version: number
  /** ws-shop: undefined = keep what is stored; null = clear. Category only on a server that stores it (catalog.categories). */
  category?: ShopCategory | null; imageRequestId?: string | null
}
/** ws-shop: an uploaded prize picture (public campaign media; the item keeps only the reference). */
export interface ShopImage { requestId: string; url: string }
export interface OwnerShopApi {
  shopCatalog(campaignId: string): Promise<OwnerShopCatalog>
  shopToggle(campaignId: string, enabled: boolean, version: number): Promise<OwnerShopCatalog>
  shopSaveItem(campaignId: string, item: OwnerShopItemInput): Promise<OwnerShopItem[]>
  shopOrders(campaignId: string, afterId?: string | null): Promise<{ orders: OwnerShopOrder[]; nextCursor: string | null }>
  shopResolve(campaignId: string, orderId: string, state: 'FULFILLED' | 'CANCELLED'): Promise<{ orderId: string; state: 'FULFILLED' | 'CANCELLED' }>
  /** ws-shop: upload a prize picture. Present only where public media uploads are accepted (live) or in the demo. */
  shopUploadImage?(campaignId: string, file: File): Promise<ShopImage>
}
/** The owner shop calls of a modules adapter, or null when it has none (live build before the routed pass-through). */
export function ownerShopOf(m: unknown): OwnerShopApi | null {
  const x = m as Partial<OwnerShopApi> | null
  return x && typeof x.shopCatalog === 'function' && typeof x.shopToggle === 'function' && typeof x.shopSaveItem === 'function' && typeof x.shopOrders === 'function' && typeof x.shopResolve === 'function' ? (x as OwnerShopApi) : null
}

/** Item rules shared by the owner form and both adapters (server: name 1–100, description ≤300, no <> or control chars). */
export function shopItemInputError(i: Pick<OwnerShopItemInput, 'name' | 'description' | 'points' | 'stock' | 'perProfileLimit'> & { category?: ShopCategory | null }): string | null {
  const bad = /[<>\u0000-\u001f\u007f]/
  if (!i.name.trim() || i.name.trim().length > 100) return 'שם הפריט צריך להיות באורך 1 עד 100 תווים.'
  if (i.description.length > 300) return 'התיאור ארוך מדי (עד 300 תווים).'
  if (bad.test(i.name) || bad.test(i.description)) return 'אי אפשר להשתמש בתווים < או > ובשורות חדשות.'
  if (!Number.isSafeInteger(i.points) || i.points < 1 || i.points > 1e9) return 'המחיר בנקודות צריך להיות מספר שלם, 1 ומעלה.'
  if (!Number.isSafeInteger(i.stock) || i.stock < 0 || i.stock > 10000) return 'המלאי צריך להיות מספר שלם בין 0 ל-10,000.'
  if (i.perProfileLimit !== null && (!Number.isSafeInteger(i.perProfileLimit) || i.perProfileLimit < 1 || i.perProfileLimit > 100)) return 'מגבלה למשתתף: מספר בין 1 ל-100, או בלי מגבלה.'
  if (i.category != null && !isShopCategory(i.category)) return 'קטגוריה לא מוכרת.'
  return null
}

