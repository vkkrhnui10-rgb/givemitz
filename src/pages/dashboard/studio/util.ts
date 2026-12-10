import { RejectedError, UnavailableError, UncertainError } from '../../../api'
/* Studio codes have their Hebrew text in lib/errors.ts with every other code. */
import { errorText } from '../../../lib/errors'

export function studioError(e: unknown): string {
  if (e instanceof UncertainError && (e.message === 'SAVE_UNCONFIRMED' || e.message === 'DELETE_UNCONFIRMED')) return 'לא בטוח שהפעולה נקלטה. לחצו שוב: זה בטוח, לא ייווצר עותק כפול.'
  return errorText(e)
}
export const isCode = (e: unknown, code: string) => (e instanceof RejectedError || e instanceof UnavailableError) && e.code === code

export const timeHe = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '')
export const dateHe = (iso?: string) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

/** One default font for flyers until licensed Hebrew fonts are approved: Heebo (OFL), shipped with the app. */
export const FLYER_FONT = 'Heebo Variable'
export async function loadFlyerFont() {
  try { await Promise.all([400, 700, 900].map((w) => document.fonts.load(`${w} 64px "${FLYER_FONT}"`, 'אבג 0123'))) } catch { /* the canvas falls back to the system font */ }
}

export function downloadBlob(b: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
/** Phone share sheet with the image (WhatsApp is there). Returns false when the device can't share files. */
export async function shareBlob(b: Blob, name: string, title: string): Promise<'shared' | 'cancelled' | false> {
  const file = new File([b], name, { type: b.type })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (!nav.share || !nav.canShare?.({ files: [file] })) return false
  try { await nav.share({ files: [file], title }); return 'shared' } catch (e) { return (e as Error)?.name === 'AbortError' ? 'cancelled' : false }
}
