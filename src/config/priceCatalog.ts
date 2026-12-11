/**
 * Single source of truth for prices on the client: the seeded server catalog (gm_price_catalog, S46 migration).
 * A test (src/features/commerce/commerce.test.ts) keeps these equal to the migration seed. What an order costs is
 * always decided by the server (catalog + campaign discount); live screens show the server's numbers
 * (owner-prices for a campaign, commerce-api public-prices for the public pages) and fall back to these only
 * when the server is not connected.
 */
export const CATALOG_AGOROT = { regular: 24900, extended: 34900, upgrade: 10000 } as const
export type CatalogCode = keyof typeof CATALOG_AGOROT
export const catalogIls = (code: CatalogCode) => CATALOG_AGOROT[code] / 100
