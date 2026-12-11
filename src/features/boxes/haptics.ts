/**
 * Haptics for the box opening (navigator.vibrate where the device has it). Off when motion is reduced, and the participant can
 * switch it off (remembered on this device). Short pulses only.
 */
const KEY = 'gm:boxes:haptics'
export const hapticsAvailable = (): boolean => typeof navigator !== 'undefined' && typeof (navigator as Navigator & { vibrate?: unknown }).vibrate === 'function'
export const isHapticsOn = (): boolean => { try { return localStorage.getItem(KEY) !== '0' } catch { return true } }
export const setHaptics = (v: boolean) => { try { localStorage.setItem(KEY, v ? '1' : '0') } catch { /* ignore */ } }
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
export function buzz(pattern: number | number[]): boolean {
  if (!hapticsAvailable() || !isHapticsOn() || calm()) return false
  try { return navigator.vibrate(pattern) } catch { return false }
}
