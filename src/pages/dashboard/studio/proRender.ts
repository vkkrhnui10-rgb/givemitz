/**
 * Draws a pro (schema 2) flyer: the same drawing as the vendor's paintPro (layers in order, rotation, opacity,
 * gradients, shadows, palette tokens), with three differences for an editor that redraws on every change:
 * text that cannot fit is drawn at the smallest size and clipped instead of throwing, a missing picture is skipped,
 * and the honest marks GiveMitz adds to every flyer (group-only data, the platform's signature) are drawn on top.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import { resolveColor, textFor } from 'gm/studio/pro-model.mjs'
import { contrast, textColor } from 'gm/studio/brand-model.mjs'
import { FLYER_FONT } from './util'
import type { ProDoc, ProGradient, ProLayer, ProText } from '../../../domain/studio'

/**
 * Three marks a finished design puts in a line's spacing (the stored flyer allows no extra fields): a second metric drawn
 * as its number alone or its words alone, and a number drawn larger than the stored size limit allows,
 * "and more" before a second metric, a closing line whose second row takes the accent yellow, and a headline told as a
 * quiet opening line (lead) with a loud one under it (rest).
 */
export const MARK = { num: 1.91, words: 1.92, giant: 1.93, more: 1.94, duo: 1.95, lead: 1.96, rest: 1.97 } as const
/** A headline as a quiet opening and a loud line: at its own line break, else after its first sentence. One sentence is all loud. */
export function parted(t: string): [lead: string, rest: string] {
  const m = /^([^\n]+)\n+([\s\S]+)$/.exec(t.trim()) ?? /^(.{2,40}?[.?!:,])\s+(\S[\s\S]*)$/.exec(t.trim())
  return m ? [m[1], m[2]] : ['', t.trim()]
}
/** Letters set closer than normal: the stored spacing cannot be negative, so a sliver of a pixel stands for it (0.04 is 4px closer). */
export const tight = (px: number) => px / 100
const spacingOf = (n: number) => (n > 0 && n < 0.2 ? -n * 100 : n)
const GIANT = 1.46
/** The line as it is drawn: its text, spacing and size once a mark is read. */
function marked(l: ProText, t: string) {
  if (l.lineHeight === MARK.num) return { l: { ...l, lineHeight: 1 }, t: t.split(' ')[0] ?? '', k: 1 }
  if (l.lineHeight === MARK.words) return { l: { ...l, lineHeight: 1 }, t: t.split(' ').slice(1).join(' '), k: 1 }
  if (l.lineHeight === MARK.giant) return { l: { ...l, lineHeight: 0.85 }, t, k: GIANT }
  if (l.lineHeight === MARK.more) return { l: { ...l, lineHeight: 1 }, t: `ועוד ${t}`, k: 1 }
  if (l.lineHeight === MARK.duo) return { l: { ...l, lineHeight: 1.05 }, t, k: 1 }
  if (l.lineHeight === MARK.lead) return { l: { ...l, lineHeight: 1 }, t: parted(t)[0], k: 1 }
  if (l.lineHeight === MARK.rest) return { l: { ...l, lineHeight: 0.98 }, t: parted(t)[1], k: 1 }
  return { l, t, k: 1 }
}
export interface ProResources { font: string; numberFont: string; imgs: Record<string, HTMLImageElement | null | undefined> }
// The signature is drawn in the logo's face, so ask for it as soon as the editor loads.
if (typeof document !== 'undefined') void document.fonts?.load('400 34px Bingo', 'givemitz.').catch(() => {})
/** Fonts chosen for one line: id to the CSS family, once it has arrived. */
const lineFaces = new Map<string, string>()
export const setLineFace = (id: string, family: string) => { lineFaces.set(id, family) }
/** The CSS family a line is drawn in. A font that has not arrived yet, or is gone, is the flyer's own. */
export const familyOf = (l: Pick<ProText, 'font'>, res: Pick<ProResources, 'font' | 'numberFont'>) => (l.font === 'number' ? res.numberFont : l.font === 'default' ? FLYER_FONT : lineFaces.get(l.font) ?? res.font)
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
/** Fits text in its box: shrinks to 10px at the least, then clips rather than fail. */
export function layoutText(c: CanvasRenderingContext2D, l: ProText, t: string, w: number, h: number, font: string) {
  c.textAlign = l.align; c.textBaseline = 'middle'
  c.direction = l.direction === 'auto' ? (/[֐-ࣿ]/.test(t) ? 'rtl' : 'ltr') : l.direction
  ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacingOf(l.spacing)}px`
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

const HEART = 'M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z'
/** GiveMitz's wordmark, as the site shows it, in a top corner; white or navy by what is behind it. */
function signature(c: CanvasRenderingContext2D, W: number, rightSide: boolean, fallback: string, y = 64) {
  c.save()
  c.font = '400 34px Bingo, "Heebo Variable", system-ui, sans-serif'; c.direction = 'ltr'; c.textAlign = 'left'; c.textBaseline = 'middle'
  const width = c.measureText('givemitz.').width, word = c.measureText('givemitz').width, x = rightSide ? W - 56 - width : 56
  let ink = fallback, spot = '#17b89c'
  try {
    const m = c.getTransform(), px = c.getImageData(Math.round(x * m.a), Math.round((y - 17) * m.d), Math.max(1, Math.round(width * m.a)), Math.max(1, Math.round(34 * m.d))).data
    let sum = 0, off = 0
    for (let i = 0; i < px.length; i += 16) { sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; off += Math.abs(px[i] - 23) + Math.abs(px[i + 1] - 184) + Math.abs(px[i + 2] - 156) }
    const n = Math.ceil(px.length / 16)
    ink = sum / n > 150 ? '#1f2a44' : '#ffffff'
    // On our own teal the heart and the dot would disappear.
    if (off / n < 170) spot = ink === '#ffffff' ? '#ffc933' : '#0b6b5a'
  } catch { /* a canvas that cannot be read keeps the flyer's own ink */ }
  c.fillStyle = ink; c.fillText('givemitz', x, y); c.fillStyle = spot; c.fillText('.', x + word, y)
  // The heart in the middle of the g's bowl, where the site's own logo has it (ui.css .logo__g svg).
  const g = c.measureText('g').width, size = 6.8
  c.translate(x + g * 0.486 - size / 2, y - 17 + 0.53 * 34 - 0.5); c.scale(size / 24, size / 24); c.fill(new Path2D(HEART))
  c.restore()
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
        const m = marked(l, textFor(d, facts, raw))
        if (!m.t) continue
        if (m.k !== 1) c.scale(m.k, m.k)
        // A headline of one sentence has no opening line above it, so it stands in the middle of the place kept for both.
        if (raw.kind === 'text' && raw.lineHeight === MARK.rest && !parted(textFor(d, facts, raw))[0]) c.translate(0, -0.035 * H)
        const box = layoutText(c, m.l, m.t, w, h, familyOf(l, res))
        c.beginPath(); c.rect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8); c.clip()
        if (l.scrim) { c.save(); c.globalAlpha = l.opacity * 0.7; c.fillStyle = contrast(l.color, '#000000') >= contrast(l.color, '#ffffff') ? '#ffffff' : '#000000'; c.beginPath(); c.roundRect((l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 - box.width : -box.width / 2) - 14, -box.height / 2 - 8, box.width + 28, box.height + 16, 14); c.fill(); c.restore() }
        // A giant digit is shaded across the digit itself, not across its wide box. Canvas shadows ignore the scale, so they follow it here.
        c.fillStyle = l.gradient ? grad(c, l.gradient, m.k === 1 ? w : box.width, m.k === 1 ? h : box.height) : l.color
        if (l.shadow) { c.shadowColor = l.shadow.color; c.shadowBlur = l.shadow.blur * s; c.shadowOffsetX = l.shadow.x * s; c.shadowOffsetY = l.shadow.y * s }
        const x = l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 : 0
        box.lines.forEach((line, i) => {
          const duo = l.lineHeight === MARK.duo && box.lines.length > 1
          if (duo) { c.font = `${l.weight} ${box.size * (i === box.lines.length - 1 ? 1 : 0.69)}px "${familyOf(l, res)}", system-ui, sans-serif`; if (i === box.lines.length - 1) c.fillStyle = '#ffe27a' }
          c.fillText(line, x, (i - (box.lines.length - 1) / 2) * box.size * m.l.lineHeight)
        })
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
  signature(c, W, d.scene.some((l) => l.id === 'logo' && l.visible && l.x < 0.3 && l.y < 0.2), ink, d.scene.some((l) => l.id.startsWith('u-rd-n-')) ? (d.scene.find((l) => l.id === 'title')?.y ?? 0.06) * H : 64)
}

export async function exportPro(d: ProDoc, facts: Record<string, unknown>, res: ProResources): Promise<Blob> {
  const cv = document.createElement('canvas')
  paintPro(cv, d, facts, res, 1)
  return new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'))
}
