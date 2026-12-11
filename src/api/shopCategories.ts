/** ws-shop (R65): the closed list of prize categories. A key, never free text; it also picks the drawn illustration. */
export type ShopCategory = 'treat' | 'game' | 'book' | 'gear' | 'experience' | 'gift'
export const SHOP_CATEGORIES: readonly ShopCategory[] = ['treat', 'game', 'book', 'gear', 'experience', 'gift']
export const isShopCategory = (x: unknown): x is ShopCategory => typeof x === 'string' && (SHOP_CATEGORIES as readonly string[]).includes(x)
