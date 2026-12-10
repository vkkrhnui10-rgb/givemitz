/**
 * Flyer renderer in GiveMitz's own design language (the campaign page's templates: flat colour fields,
 * soft translucent cells, pill marks, heavy numbers). It draws the S47 schema-1 document exactly as stored:
 * layer positions, sizes, colours, alignment and visibility are the document's; only ornament is ours.
 * The server stores `theme` as one of its 8 ids; here each id is one of the campaign page's looks.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import { contrast, textColor } from 'gm/studio/brand-model.mjs'
import type { FlyerDoc, LayerId, StudioTheme } from '../../../domain/studio'
import type { TemplateId } from '../../../domain/app'

export interface Look { label: string; bg: string; fg: string; accent: string; mark: 'none' | 'blob' | 'stars' | 'frame' | 'leaf' | 'dots' | 'rule' | 'double' }
/** Colours taken from the campaign page templates (components/app/app.css), so a flyer matches its campaign. */
export const LOOKS: Record<StudioTheme, Look> = {
  youth: { label: 'סניף', bg: '#2c3544', fg: '#ffffff', accent: '#16b89d', mark: 'none' },
  school: { label: 'שמח', bg: '#ffc933', fg: '#1f2530', accent: '#ff5a6e', mark: 'blob' },
  night: { label: 'לילה', bg: '#101a3d', fg: '#f3f5ff', accent: '#ffc933', mark: 'stars' },
  premium: { label: 'יוקרתי', bg: '#121418', fg: '#efe4c8', accent: '#d6b25e', mark: 'frame' },
  community: { label: 'טבע', bg: '#2f5d50', fg: '#f6f3e8', accent: '#f2a541', mark: 'leaf' },
  bright: { label: 'יום המעשים הטובים', bg: '#a8105a', fg: '#ffffff', accent: '#ffd23f', mark: 'dots' },
  minimal: { label: 'נקי', bg: '#ffffff', fg: '#343e4e', accent: '#16b89d', mark: 'rule' },
  torah: { label: 'קלאסי', bg: '#1d3557', fg: '#f4efe2', accent: '#e9c46a', mark: 'double' },
}
export const TEMPLATE_LOOK: Record<TemplateId, StudioTheme> = { branch: 'youth', happy: 'school', night: 'night', luxury: 'premium', garden: 'community', goodday: 'bright', blank: 'minimal' }

const VALUE_IDS: LayerId[] = ['value', 'unit']
const alpha = (hex: string, a: number) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')

/** Re-colour a document for a look, keeping its layout. Accent goes to the number and the tag, text gets the look's ink. */
export function applyLook(d: FlyerDoc, theme: StudioTheme): FlyerDoc {
  const l = LOOKS[theme]
  return { ...d, theme, palette: { bg: l.bg, accent: l.accent }, layers: d.layers.map((x) => ({ ...x, color: x.id === 'value' ? l.accent : x.id === 'badge' ? l.accent : l.fg })) }
}

export interface PaintOpts { font: string; background?: HTMLImageElement | null; logo?: HTMLImageElement | null; scale?: number }

export function paintFlyer(canvas: HTMLCanvasElement, d: FlyerDoc, facts: Record<string, unknown>, o: PaintOpts) {
  const [W, H] = formats[d.format]
  const s = Math.max(0.1, Math.min(1, o.scale ?? 1))
  if (canvas.width !== Math.round(W * s)) canvas.width = Math.round(W * s)
  if (canvas.height !== Math.round(H * s)) canvas.height = Math.round(H * s)
  const c = canvas.getContext('2d')
  if (!c) return
  const look = LOOKS[d.theme] ?? LOOKS.youth
  const { bg, accent } = d.palette
  const ink = textColor(bg)
  c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
  c.clearRect(0, 0, W, H)
  c.fillStyle = bg; c.fillRect(0, 0, W, H)
  if (o.background) {
    const z = Math.max(W / o.background.width, H / o.background.height)
    c.drawImage(o.background, (W - o.background.width * z) / 2, (H - o.background.height * z) / 2, o.background.width * z, o.background.height * z)
    c.fillStyle = alpha(bg, 0.86); c.fillRect(0, 0, W, H)
  }
  const rr = (x: number, y: number, w: number, h: number, r: number) => { c.beginPath(); c.roundRect(x, y, w, h, r) }
  const circle = (x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2) }

  /* signature mark of the look: quiet, at the edges, never under the text block */
  c.save()
  switch (look.mark) {
    case 'blob': c.fillStyle = alpha(accent, 0.9); circle(W * 0.94, H * 0.04, W * 0.17); c.fill(); c.fillStyle = alpha('#ffffff', 0.55); circle(W * 0.06, H * 0.97, W * 0.11); c.fill(); break
    case 'stars': c.fillStyle = alpha(accent, 0.75); for (const [x, y, r] of [[0.08, 0.06, 5], [0.17, 0.11, 3], [0.88, 0.07, 4], [0.93, 0.15, 2.5], [0.79, 0.04, 2.5], [0.06, 0.9, 3], [0.94, 0.93, 4]]) { circle(W * x, H * y, r); c.fill() } break
    case 'frame': c.strokeStyle = alpha(accent, 0.8); c.lineWidth = 2; rr(40, 40, W - 80, H - 80, 6); c.stroke(); break
    case 'double': c.strokeStyle = alpha(accent, 0.85); c.lineWidth = 3; rr(36, 36, W - 72, H - 72, 10); c.stroke(); c.lineWidth = 1.2; rr(50, 50, W - 100, H - 100, 6); c.stroke(); break
    case 'leaf': c.fillStyle = alpha(accent, 0.2); c.beginPath(); c.ellipse(W * 0.04, H * 0.95, W * 0.3, W * 0.16, -0.6, 0, Math.PI * 2); c.fill(); c.beginPath(); c.ellipse(W * 0.98, H * 0.05, W * 0.24, W * 0.12, -0.6, 0, Math.PI * 2); c.fill(); break
    case 'dots': c.fillStyle = alpha('#ffffff', 0.09); for (let y = 36; y < H; y += 72) for (let x = 36; x < W; x += 72) { circle(x, y, 4); c.fill() } break
    case 'rule': c.fillStyle = accent; rr(0, 0, W, 14, 0); c.fill(); break
    default: break
  }
  c.restore()

  const L = (id: LayerId) => d.layers.find((l) => l.id === id)
  const box = (id: LayerId) => { const l = L(id)!; return { x: (l.x - l.w / 2) * W, y: (l.y - l.h / 2) * H, w: l.w * W, h: l.h * H } }
  const text = (id: LayerId) => (id === 'title' || id === 'headline' || id === 'footer' || id === 'badge' ? d.content[id] : String(facts[id] ?? ''))
  const shown = (id: LayerId) => { const l = L(id); return !!l?.visible && !!text(id) }

  /* the number block sits on one soft cell, like the stat cells on the campaign page */
  const vis = VALUE_IDS.filter(shown)
  if (vis.length) {
    const bs = vis.map(box)
    const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h))
    const pad = 28
    c.fillStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.08)
    rr(Math.max(24, x0 - pad), Math.max(24, y0 - pad), Math.min(W - 48, x1 - x0 + pad * 2), y1 - y0 + pad * 2, 44); c.fill()
  }
  for (const id of ['second', 'third'] as LayerId[]) {
    if (!shown(id)) continue
    const b = box(id)
    c.fillStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.08)
    rr(b.x, b.y, b.w, b.h, Math.min(28, b.h / 2)); c.fill()
  }
  /* accent pill under the campaign name */
  if (shown('title')) { const b = box('title'); c.fillStyle = accent; rr(b.x + b.w / 2 - 36, b.y + b.h + 10, 72, 8, 4); c.fill() }
  /* tag: filled pill */
  if (shown('badge')) { const b = box('badge'); c.fillStyle = L('badge')!.color; rr(b.x, b.y, b.w, b.h, b.h / 2); c.fill() }
  /* quiet rule above the footer */
  if (shown('footer')) { const b = box('footer'); c.fillStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.18); c.fillRect(b.x + b.w * 0.2, b.y - 14, b.w * 0.6, 2) }

  /* goal: progress ring in the accent, the way the campaign page shows its goal */
  const goal = d.type === 'goal' && shown('value') && /^\d+%$/.test(text('value'))
  if (goal) {
    const b = box('value'), r = Math.min(b.h * 0.48, b.w * 0.38), cx = b.x + b.w / 2, cy = b.y + b.h / 2
    const f = Math.min(100, Number(text('value').slice(0, -1))) / 100
    c.save(); c.lineCap = 'round'; c.lineWidth = Math.max(10, r * 0.14)
    c.strokeStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.14); circle(cx, cy, r); c.stroke()
    c.strokeStyle = L('value')!.color; c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); c.stroke(); c.restore()
  }

  /* text layers */
  for (const l of d.layers) {
    if (!l.visible) continue
    const x = l.x * W, y = l.y * H, w = l.w * W, h = l.h * H
    if (l.id === 'logo') {
      if (o.logo) { const z = Math.min(w / o.logo.width, h / o.logo.height); c.drawImage(o.logo, x - (o.logo.width * z) / 2, y - (o.logo.height * z) / 2, o.logo.width * z, o.logo.height * z) }
      continue
    }
    const t = text(l.id)
    if (!t) continue
    c.save()
    c.beginPath(); c.rect(x - w / 2, y - h / 2, w, h); c.clip()
    const isGoal = goal && l.id === 'value'
    const usable = isGoal ? Math.min(w * 0.96, Math.min(h * 0.48, w * 0.38) * 1.5) : l.id === 'badge' ? w * 0.84 : w * 0.94
    let size = Math.min(l.size, h * (isGoal ? 0.42 : 0.86))
    const weight = l.id === 'value' ? Math.max(800, l.weight) : l.weight
    const set = () => { c.font = `${weight} ${size}px "${o.font}", system-ui, sans-serif` }
    set()
    let lines = [t]
    if ((l.id === 'headline' || l.id === 'footer') && t.includes(' ') && c.measureText(t).width > usable * 1.15) {
      const words = t.trim().split(/\s+/)
      let best = 1, diff = Infinity
      for (let i = 1; i < words.length; i++) { const a = c.measureText(words.slice(0, i).join(' ')).width, b = c.measureText(words.slice(i).join(' ')).width; if (Math.abs(a - b) < diff) { diff = Math.abs(a - b); best = i } }
      lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]
      size = Math.min(size, h / (lines.length * 1.14)); set()
    }
    while (Math.max(...lines.map((x) => c.measureText(x).width)) > usable && size > 18) { size -= 2; set() }
    c.textBaseline = 'middle'
    c.direction = l.id === 'value' ? 'ltr' : 'rtl'
    c.textAlign = l.align
    c.fillStyle = l.id === 'badge' ? (contrast(l.color, '#ffffff') >= contrast(l.color, '#1f2530') ? '#ffffff' : '#1f2530') : l.color
    const tx = l.align === 'left' ? x - usable / 2 : l.align === 'right' ? x + usable / 2 : x
    lines.forEach((line, i) => c.fillText(line, tx, y + (i - (lines.length - 1) / 2) * size * 1.12, usable))
    c.restore()
  }

  /* honesty marks: group-only data, and the platform's quiet signature */
  if (facts.group_scoped) {
    c.save(); c.fillStyle = alpha(ink === '#ffffff' ? '#ffffff' : '#1f2530', 0.16); rr(W / 2 - 170, H - 72, 340, 46, 23); c.fill()
    c.fillStyle = ink; c.font = `700 24px "${o.font}", system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.fillText('נתוני הקבוצה בלבד', W / 2, H - 49); c.restore()
  }
  c.save(); c.globalAlpha = 0.5; c.fillStyle = ink; c.font = `600 22px "${o.font}", system-ui, sans-serif`; c.direction = 'ltr'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText('givemitz', 44, H - 34); c.restore()
}

export async function exportFlyer(d: FlyerDoc, facts: Record<string, unknown>, o: PaintOpts): Promise<Blob> {
  const cv = document.createElement('canvas')
  paintFlyer(cv, d, facts, { ...o, scale: 1 })
  return new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'))
}
