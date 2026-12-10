/**
 * Participation certificate drawn on a canvas in the browser (page fonts, RTL), downloadable as PNG.
 * Only approved points. It is a participation certificate — never a winner's certificate, no signature or verification.
 */
import { useEffect, useRef, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { Btn } from '../ui/kit'

export interface CertData { name: string; campaign: string; points: number; level: string; levelIcon: string; group?: string; example: boolean }

export const CERT_W = 1600, CERT_H = 1131
const W = CERT_W, H = CERT_H

function css(el: Element, v: string, fb: string) { return getComputedStyle(el).getPropertyValue(v).trim() || fb }

/** Draws one certificate (also used to print a certificate for every participant at once). */
export function drawCertificate(cv: HTMLCanvasElement, d: CertData, host: Element) { draw(cv, d, host) }
function draw(cv: HTMLCanvasElement, d: CertData, host: Element) {
  const ctx = cv.getContext('2d')!
  const font = getComputedStyle(document.body).fontFamily
  const bg = css(host, '--hero-bg', '#2c3544'), fg = css(host, '--hero-fg', '#ffffff'), accent = css(host, '--accent', '#16b89d')
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, W, H)
  // frame
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, 210)
  ctx.strokeStyle = accent; ctx.lineWidth = 10; ctx.strokeRect(40, 250, W - 80, H - 290)
  ctx.strokeStyle = bg; ctx.lineWidth = 2; ctx.strokeRect(62, 272, W - 124, H - 334)
  ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = fg; ctx.font = `800 92px ${font}`; ctx.fillText('תעודת השתתפות', W / 2, 140)
  ctx.fillStyle = '#4a5263'; ctx.font = `500 40px ${font}`; ctx.fillText('מוענקת בהוקרה ל', W / 2, 360)
  ctx.fillStyle = '#1f2530'; ctx.font = `800 120px ${font}`; fit(ctx, d.name, W - 300, 120, font, 800); ctx.fillText(d.name, W / 2, 500)
  ctx.fillStyle = accent; ctx.fillRect(W / 2 - 160, 535, 320, 8)
  ctx.fillStyle = '#4a5263'; ctx.font = `500 42px ${font}`
  ctx.fillText(`על השתתפות בקמפיין`, W / 2, 625)
  ctx.fillStyle = '#1f2530'; fit(ctx, d.campaign, W - 300, 64, font, 800); ctx.fillText(d.campaign, W / 2, 705)
  ctx.font = `700 48px ${font}`; ctx.fillStyle = '#1f2530'
  ctx.fillText(`${d.points.toLocaleString('he-IL')} נקודות מאושרות · דרגת ${d.level} ${d.levelIcon}`, W / 2, 815)
  if (d.group) { ctx.font = `500 36px ${font}`; ctx.fillStyle = '#4a5263'; ctx.fillText(`בקבוצת ${d.group}`, W / 2, 875) }
  ctx.font = `500 30px ${font}`; ctx.fillStyle = '#6b7385'
  ctx.fillText(new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }), W / 2, 975)
  ctx.textAlign = 'left'; ctx.direction = 'ltr'; ctx.font = `700 30px ${font}`; ctx.fillStyle = '#9aa1ad'; ctx.fillText('givemitz', 90, H - 80)
  if (d.example) {
    ctx.save(); ctx.translate(W / 2, H / 2 + 60); ctx.rotate(-0.25); ctx.direction = 'rtl'; ctx.textAlign = 'center'
    ctx.font = `800 200px ${font}`; ctx.fillStyle = 'rgba(196,43,64,.13)'; ctx.fillText('לדוגמה', 0, 0); ctx.restore()
  }
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, font: string, weight: number) {
  let s = size
  ctx.font = `${weight} ${s}px ${font}`
  while (ctx.measureText(text).width > max && s > 28) { s -= 4; ctx.font = `${weight} ${s}px ${font}` }
}

export function Certificate({ data, fileName }: { data: CertData; fileName: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    document.fonts.ready.then(() => { if (live && ref.current) { draw(ref.current, data, ref.current); setReady(true) } })
    return () => { live = false }
  }, [data])
  const blob = () => new Promise<Blob | null>((r) => (ref.current ? ref.current.toBlob(r, 'image/png') : r(null)))
  const save = async () => {
    const b = await blob()
    if (!b) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b); a.download = `${fileName}.png`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  // Phones: the share sheet (WhatsApp is there) with the picture itself. Where files can't be shared, only download shows.
  const [canShare] = useState(() => { try { const n = navigator as Navigator & { canShare?: (d: ShareData) => boolean }; return !!n.share && !!n.canShare?.({ files: [new File([new Blob()], 'x.png', { type: 'image/png' })] }) } catch { return false } })
  const share = async () => {
    const b = await blob()
    if (!b) return
    try { await navigator.share({ files: [new File([b], `${fileName}.png`, { type: 'image/png' })], title: fileName }) } catch { /* cancelled */ }
  }
  return (
    <figure className="cert">
      <canvas ref={ref} width={W} height={H} role="img" aria-label={`תעודת השתתפות של ${data.name} בקמפיין ${data.campaign}, ${data.points} נקודות מאושרות`} />
      <figcaption>תעודת השתתפות בלבד, לא תעודת זכייה. הנקודות הן רק נקודות שאושרו.</figcaption>
      <div className="cert__acts">
        {canShare && <Btn variant="wa" disabled={!ready} onClick={share}><Share2 /> שיתוף ל-WhatsApp</Btn>}
        <Btn variant={canShare ? 'ghost' : 'dark'} block={!canShare} disabled={!ready} onClick={save}><Download /> הורדה כתמונה</Btn>
      </div>
    </figure>
  )
}
