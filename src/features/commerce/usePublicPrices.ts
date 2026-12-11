/**
 * Prices for public pages. Live build with commerce accepted: the server catalog (commerce-api public-prices, cached
 * 5 minutes by the CDN). Otherwise the catalog mirror in src/config/priceCatalog.ts. One source, never a third number.
 */
import { useEffect, useState } from 'react'
import { api } from '../../api'
import { CATALOG_AGOROT, type CatalogCode } from '../../config/priceCatalog'

export type Prices = Record<CatalogCode, number> & { source: 'server' | 'catalog' }
const fallback: Prices = { ...CATALOG_AGOROT, source: 'catalog' }
let cached: Prices | null = null

export function usePublicPrices(): Prices {
  const [p, setP] = useState<Prices>(cached ?? fallback)
  useEffect(() => {
    if (cached || api.mode !== 'live' || !api.commerce?.available()) return
    let gone = false
    api.commerce.publicPrices().then((rows) => {
      const m = Object.fromEntries(rows.map((r) => [r.code, r.amountAgorot])) as Record<CatalogCode, number>
      cached = { regular: m.regular, extended: m.extended, upgrade: m.upgrade, source: 'server' }
      if (!gone) setP(cached)
    }, () => { /* keep the catalog mirror; the checkout always charges the server's price */ })
    return () => { gone = true }
  }, [])
  return p
}
/** ₪ label for a plan id from the hook's prices (free and org are not sold here). */
export const planPriceLabel = (p: Prices, id: string) => (id === 'free' ? '₪0' : id === 'org' ? 'בהתאמה' : `₪${((p as Record<string, number>)[id] / 100).toLocaleString('he-IL')}`)
