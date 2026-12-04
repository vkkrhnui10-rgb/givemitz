/**
 * QR code generated in the browser (qrcode-generator, MIT). No external service sees the link.
 * Renders crisp SVG; "download" draws the same modules onto a canvas and saves a PNG for print/WhatsApp.
 */
import { useMemo } from 'react'
import qrcode from 'qrcode-generator'
import { Download } from 'lucide-react'
import { Btn } from '../ui/kit'

function matrix(text: string) {
  const q = qrcode(0, 'M') // type 0 = smallest version that fits
  q.addData(text, 'Byte')
  q.make()
  const n = q.getModuleCount()
  return { n, dark: (r: number, c: number) => q.isDark(r, c) }
}

export function Qr({ value, label, fileName = 'givemitz-qr', download: canDownload = true }: { value: string; label: string; fileName?: string; download?: boolean }) {
  const m = useMemo(() => matrix(value), [value])
  const quiet = 4, size = m.n + quiet * 2
  const path = useMemo(() => {
    let d = ''
    for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.dark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
    return d
  }, [m])
  const download = () => {
    const scale = 16, cv = document.createElement('canvas')
    cv.width = cv.height = size * scale
    const ctx = cv.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height)
    ctx.fillStyle = '#1f2530'
    for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.dark(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale)
    cv.toBlob((b) => {
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b); a.download = `${fileName}.png`; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    }, 'image/png')
  }
  return (
    <figure className="qr">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
        <rect width={size} height={size} fill="#fff" />
        <path d={path} fill="#1f2530" />
      </svg>
      {canDownload && <Btn size="sm" variant="ghost" onClick={download}><Download /> הורדת QR</Btn>}
    </figure>
  )
}
