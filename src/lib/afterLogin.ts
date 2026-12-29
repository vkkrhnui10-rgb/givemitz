/**
 * One-shot return path that in-app flows (team invite, campaign transfer, purchases, payment return) set before they
 * send a person to sign in. Only internal hash routes are honoured, so a crafted value can never send anyone away.
 * Read by the sign-in page AND by the sign-up form: a guide who gets a team invite and has no account yet signs up
 * from "#/start" and must come back to the invite, not land in the new-campaign wizard.
 */
export const AFTER_LOGIN_KEY = 'gm:after-login'
const ROUTE = /^#\/[a-z]+(\/[-\w]*)*(\?new=1)?$/ // ?new=1: the city form, filled on the page for cities

export function afterLogin(ss: Pick<Storage, 'getItem'> = sessionStorage): string | null {
  try { const v = ss.getItem(AFTER_LOGIN_KEY); return v && ROUTE.test(v) ? v : null } catch { return null }
}
export function clearAfterLogin(ss: Pick<Storage, 'removeItem'> = sessionStorage) {
  try { ss.removeItem(AFTER_LOGIN_KEY) } catch { /* ignore */ }
}
