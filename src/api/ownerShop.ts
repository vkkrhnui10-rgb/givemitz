/**
 * Owner side of the reward shop (D5): types, the input rules both adapters share, and a guard. Kept apart from
 * src/api/live/** so the demo store can use the rules without pulling the live adapter into its bundle.
 * The reward shop (R30/R31, campaign-workspace `shop-*` routes, D5). Spending never lowers ranking:
 * the wallet is earned − spent and lives apart from the score ledger (server rule, WS_SERVER_CONTRACTS 3.4).
 * Not (yet) part of ModulesApi in src/api/modules.ts: requests/ws-fix-app.md asks the integrator to add it there and
 * to pass it through src/api/routedModules.ts. Until then `ownerShopOf()` finds it only where an adapter has it.
 */
export interface OwnerShopItem { id: string; name: string; description: string; points: number; stock: number; available: number; active: boolean; version: number; perProfileLimit: number | null; imageUrl?: string }
export interface OwnerShopCatalog { enabled: boolean; /** shop row version; 0 = the shop was never set up */ version: number; items: OwnerShopItem[] }
export type OwnerShopState = 'RESERVED' | 'FULFILLED' | 'CANCELLED'
export interface OwnerShopOrder { id: string; alias: string; itemName: string; points: number; state: OwnerShopState; at: string }
export interface OwnerShopItemInput { id: string; name: string; description: string; points: number; stock: number; active: boolean; perProfileLimit: number | null; /** 0 for a new item */ version: number }
export interface OwnerShopApi {
  shopCatalog(campaignId: string): Promise<OwnerShopCatalog>
  shopToggle(campaignId: string, enabled: boolean, version: number): Promise<OwnerShopCatalog>
  shopSaveItem(campaignId: string, item: OwnerShopItemInput): Promise<OwnerShopItem[]>
  shopOrders(campaignId: string, afterId?: string | null): Promise<{ orders: OwnerShopOrder[]; nextCursor: string | null }>
  shopResolve(campaignId: string, orderId: string, state: 'FULFILLED' | 'CANCELLED'): Promise<{ orderId: string; state: 'FULFILLED' | 'CANCELLED' }>
}
/** The owner shop calls of a modules adapter, or null when it has none (live build before the routed pass-through). */
export function ownerShopOf(m: unknown): OwnerShopApi | null {
  const x = m as Partial<OwnerShopApi> | null
  return x && typeof x.shopCatalog === 'function' && typeof x.shopToggle === 'function' && typeof x.shopSaveItem === 'function' && typeof x.shopOrders === 'function' && typeof x.shopResolve === 'function' ? (x as OwnerShopApi) : null
}

/** Item rules shared by the owner form and both adapters (server: name 1–100, description ≤300, no <> or control chars). */
export function shopItemInputError(i: Pick<OwnerShopItemInput, 'name' | 'description' | 'points' | 'stock' | 'perProfileLimit'>): string | null {
  const bad = /[<>\u0000-\u001f\u007f]/
  if (!i.name.trim() || i.name.trim().length > 100) return 'שם הפריט צריך להיות באורך 1 עד 100 תווים.'
  if (i.description.length > 300) return 'התיאור ארוך מדי (עד 300 תווים).'
  if (bad.test(i.name) || bad.test(i.description)) return 'אי אפשר להשתמש בתווים < או > ובשורות חדשות.'
  if (!Number.isSafeInteger(i.points) || i.points < 1 || i.points > 1e9) return 'המחיר בנקודות צריך להיות מספר שלם, 1 ומעלה.'
  if (!Number.isSafeInteger(i.stock) || i.stock < 0 || i.stock > 10000) return 'המלאי צריך להיות מספר שלם בין 0 ל-10,000.'
  if (i.perProfileLimit !== null && (!Number.isSafeInteger(i.perProfileLimit) || i.perProfileLimit < 1 || i.perProfileLimit > 100)) return 'מגבלה למשתתף: מספר בין 1 ל-100, או בלי מגבלה.'
  return null
}

