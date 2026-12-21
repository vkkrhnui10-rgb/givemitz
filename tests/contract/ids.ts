/** Fixed ids shared by the contract calls and the database fixtures. */
export const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const C = U(10), R = U(11), M = U(12), P = U(13), G = U(14), G2 = U(15), S = U(16), B = U(17), Q = U(18), X = U(19), ORG = U(20), CITY = U(21), ITEM = U(22), ORDER = U(23)
export const TOKEN = 'a'.repeat(64)
export const SLUG = 'tribes-war-2026'
