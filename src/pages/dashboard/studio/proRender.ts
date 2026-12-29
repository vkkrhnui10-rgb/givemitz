/**
 * Draws a pro (schema 2) flyer: the same drawing as the vendor's paintPro (layers in order, rotation, opacity,
 * gradients, shadows, palette tokens), with three differences for an editor that redraws on every change:
 * text that cannot fit is drawn at the smallest size and clipped instead of throwing, a missing picture is skipped,
 * and the honest marks GiveMitz adds to every flyer (group-only data, the platform's signature) are drawn on top.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import { resolveColor, textFor } from 'gm/studio/pro-model.mjs'
import { contrast, textColor } from 'gm/studio/brand-model.mjs'
import type { ProDoc, ProGradient, ProLayer, ProText } from '../../../domain/studio'

export interface ProResources { font: string; numberFont: string; imgs: Record<string, HTMLImageElement | null | undefined> }
const alpha = (hex: string, a: number) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')

function resolve<T extends ProLayer>(l: T, p: { bg: string; accent: string }): T {
  const n = structuredClone(l) as T & Record<string, any>
  for (const k of ['fill', 'stroke', 'color']) if (k in n) n[k] = resolveColor(n[k], p) ?? '#000000'
  if (n.gradient) { n.gradient.from = resolveColor(n.gradient.from, p); n.gradient.to = resolveColor(n.gradient.to, p) }
  if (n.shadow) n.shadow.color = resolveColor(n.shadow.color, p)
  return n
}
function grad(c: CanvasRenderingContext2D, g: ProGradient, w: number, h: number) {
  const a = (g.angle * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), r = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
  const gr = c.createLinearGradient(-dx * r, -dy * r, dx * r, dy * r)
  gr.addColorStop(0, alpha(g.from, g.fromOpacity)); gr.addColorStop(1, alpha(g.to, g.toOpacity))
  return gr
}
function path(c: CanvasRenderingContext2D, shape: string, w: number, h: number, r: number) {
  c.beginPath()
  if (shape === 'ellipse') c.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (shape === 'line') { c.moveTo(-w / 2, 0); c.lineTo(w / 2, 0) }
  else c.roundRect(-w / 2, -h / 2, w, h, r * Math.min(w, h))
}
function lines(c: CanvasRenderingContext2D, t: string, width: number) {
  const out: string[] = []
  for (const p of t.split('\n')) {
    let line = ''
    for (const word of p.split(/\s+/)) { if (line && c.measureText(line + ' ' + word).width > width) { out.push(line); line = word } else line += (line ? ' ' : '') + word }
    out.push(line)
  }
  return out
}
/** A line's words. A design may set the figure of a line apart from its words ("94 | מעשים טובים"): two layers, one fact. */
function wordsOf(d: ProDoc, facts: Record<string, unknown>, l: ProText): string {
  const t = textFor(d, facts, l) ?? '', m = /^([\d,.%]+)\s+(.*)$/s.exec(t)
  return l.id === 'second-num' ? m?.[1] ?? '' : l.id === 'second-cap' ? m?.[2] ?? t : t
}
/** Fits text in its box: shrinks to 10px at the least, then clips rather than fail. */
export function layoutText(c: CanvasRenderingContext2D, l: ProText, t: string, w: number, h: number, font: string) {
  c.textAlign = l.align; c.textBaseline = 'middle'
  c.direction = l.direction === 'auto' ? (/[֐-ࣿ]/.test(t) ? 'rtl' : 'ltr') : l.direction
  ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${l.spacing}px`
  let sz = l.size, ls: string[] = []
  for (; sz >= 10; sz -= sz > 40 ? 3 : 1) {
    c.font = `${l.weight} ${sz}px "${font}", system-ui, sans-serif`
    ls = lines(c, t, w)
    if (ls.length * sz * l.lineHeight <= h && ls.every((x) => c.measureText(x).width <= w)) break
  }
  sz = Math.max(10, sz)
  c.font = `${l.weight} ${sz}px "${font}", system-ui, sans-serif`
  const width = Math.min(w, Math.max(0, ...ls.map((x) => c.measureText(x).width))), height = ls.length * sz * l.lineHeight
  return { size: sz, lines: ls, width, height }
}

/* Big numbers with thickness. A design asks for it with a marker layer; taking the number's gradient off takes the finish off. */
const FINISH = {
  gold: { face: [[0, '#fff6c9'], [0.26, '#f8d468'], [0.5, '#d9952b'], [0.55, '#ffeaa0'], [0.78, '#eab043'], [1, '#a9671a']], side: ['#8a4f12', '#4e2a08'], edge: 'rgba(255,250,222,.85)', cast: 'rgba(2,8,24,.6)' },
  white: { face: [[0, '#ffffff'], [0.55, '#ffffff'], [1, '#d3e6ff']], side: ['#2f62cc', '#1c3c98'], edge: 'rgba(255,255,255,.9)', cast: 'rgba(16,24,90,.45)' },
} as const
const finishOf = (d: ProDoc, l: ProLayer) => l.kind === 'text' && l.gradient && ['value', 'second-num'].includes(l.id) ? (d.scene.some((x) => x.id === 'u-rd-fx-gold') ? FINISH.gold : d.scene.some((x) => x.id === 'u-rd-fx-white') ? FINISH.white : null) : null
function solid(c: CanvasRenderingContext2D, f: (typeof FINISH)[keyof typeof FINISH], line: string, x: number, y: number, size: number) {
  const deep = Math.max(3, Math.round(size * 0.042)), k = c.getTransform().a
  c.save(); c.shadowColor = f.cast; c.shadowBlur = size * 0.1 * k; c.shadowOffsetY = size * 0.05 * k; c.fillStyle = f.side[1]; c.fillText(line, x, y + deep); c.restore()
  for (let i = deep; i > 0; i--) { c.fillStyle = i > deep * 0.45 ? f.side[1] : f.side[0]; c.fillText(line, x, y + i) }
  const g = c.createLinearGradient(0, y - size * 0.4, 0, y + size * 0.36)
  for (const [q, color] of f.face) g.addColorStop(q, color)
  c.fillStyle = g; c.fillText(line, x, y)
  c.strokeStyle = f.edge; c.lineWidth = Math.max(1, size * 0.006); c.lineJoin = 'round'; c.strokeText(line, x, y)
}

export function paintPro(canvas: HTMLCanvasElement, d: ProDoc, facts: Record<string, unknown>, res: ProResources, scale = 1) {
  const [W, H] = formats[d.base.format]
  const s = Math.max(0.1, Math.min(1, scale))
  const cw = Math.round(W * s), ch = Math.round(H * s)
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const c = canvas.getContext('2d')
  if (!c) return
  const p = d.base.palette
  c.setTransform(cw / W, 0, 0, ch / H, 0, 0)
  c.clearRect(0, 0, W, H)
  c.fillStyle = p.bg; c.fillRect(0, 0, W, H)
  for (const raw of d.scene) {
    if (!raw.visible || !raw.opacity) continue
    const l = resolve(raw, p), w = l.w * W, h = l.h * H
    c.save()
    try {
      c.translate(l.x * W, l.y * H); c.rotate((l.rotation * Math.PI) / 180); c.globalAlpha = l.opacity
      if (l.kind === 'text') {
        const t = wordsOf(d, facts, raw as ProText)
        if (!t) continue
        const box = layoutText(c, l, t, w, h, l.font === 'number' ? res.numberFont : res.font)
        const fin = finishOf(d, raw), pad = fin ? box.size * 0.3 : l.shadow ? l.shadow.blur * 2 + 44 : 4 // a shadow is not cut at the box
        c.beginPath(); c.rect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2); c.clip()
        if (l.scrim) { c.save(); c.globalAlpha = l.opacity * 0.7; c.fillStyle = contrast(l.color, '#000000') >= contrast(l.color, '#ffffff') ? '#ffffff' : '#000000'; c.beginPath(); c.roundRect((l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 - box.width : -box.width / 2) - 14, -box.height / 2 - 8, box.width + 28, box.height + 16, 14); c.fill(); c.restore() }
        c.fillStyle = l.gradient ? grad(c, l.gradient, w, h) : l.color
        if (l.shadow) { c.shadowColor = l.shadow.color; c.shadowBlur = l.shadow.blur; c.shadowOffsetX = l.shadow.x; c.shadowOffsetY = l.shadow.y }
        const x = l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 : 0
        box.lines.forEach((line, i) => { const y = (i - (box.lines.length - 1) / 2) * box.size * l.lineHeight; if (fin) solid(c, fin, line, x, y, box.size); else c.fillText(line, x, y) })
      } else if (l.kind === 'image') {
        const im = res.imgs[l.source]
        if (!im) continue
        path(c, 'rect', w, h, l.radius); c.clip()
        const k = (l.fit === 'cover' ? Math.max(w / im.width, h / im.height) : Math.min(w / im.width, h / im.height)) * l.zoom
        const iw = im.width * k, ih = im.height * k
        c.drawImage(im, -w / 2 + (w - iw) * (iw > w ? l.cropX : 0.5), -h / 2 + (h - ih) * (ih > h ? l.cropY : 0.5), iw, ih)
      } else {
        path(c, l.shape, w, h, l.radius)
        if (l.shape !== 'line') { c.fillStyle = l.gradient ? grad(c, l.gradient, w, h) : l.fill; c.fill() }
        if (l.strokeWidth) { c.lineWidth = l.strokeWidth; c.strokeStyle = l.stroke; c.lineCap = 'round'; c.stroke() }
      }
    } finally { c.restore() }
  }
  const ink = textColor(p.bg)
  if (facts.group_scoped) {
    c.save(); c.fillStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.16); c.beginPath(); c.roundRect(W / 2 - 170, H - 72, 340, 46, 23); c.fill()
    c.fillStyle = ink; c.font = `700 24px "${res.font}", system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.fillText('נתוני הקבוצה בלבד', W / 2, H - 49); c.restore()
  }
  c.save(); c.globalAlpha = 0.5; c.fillStyle = ink; c.font = `600 22px "${res.font}", system-ui, sans-serif`; c.direction = 'ltr'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; const framed = d.scene.some((l) => (l.id === 'o-frame' || (l.id.startsWith('u-rd-') && l.id.endsWith('-frame'))) && l.visible) // inside the frame, not on its line
  c.fillText('givemitz', framed ? 70 : 44, H - (framed ? 68 : 34)); c.restore()
}

export async function exportPro(d: ProDoc, facts: Record<string, unknown>, res: ProResources): Promise<Blob> {
  const cv = document.createElement('canvas')
  paintPro(cv, d, facts, res, 1)
  return new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'))
}
