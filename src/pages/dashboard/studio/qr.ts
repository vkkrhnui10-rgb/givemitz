/** A QR code to the campaign page (or one group's page) as a picture for the flyer. Made in the browser, no outside service. */
import qrcode from 'qrcode-generator'

export function qrDataUrl(text: string, px = 12): string {
  const q = qrcode(0, 'M')
  q.addData(text, 'Byte')
  q.make()
  const n = q.getModuleCount(), quiet = 3, size = (n + quiet * 2) * px
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const c = cv.getContext('2d')
  if (!c) throw new Error('QR')
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, size, size)
  c.fillStyle = '#1f2530'
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect((k + quiet) * px, (r + quiet) * px, px, px)
  return cv.toDataURL('image/png')
}
