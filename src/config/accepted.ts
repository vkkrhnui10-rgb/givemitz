/**
 * Has THIS build accepted a server feature (VITE_GM_ACCEPTED)? A small seam so screens can check the client gate
 * without importing the whole live config, and tests can set it without switching the app to live mode.
 */
import { LIVE, type LiveConfig } from './live'

export type AcceptedKey = keyof NonNullable<LiveConfig['accepted']>
export const liveAccepted = (k: AcceptedKey): boolean => LIVE?.accepted?.[k] === true
