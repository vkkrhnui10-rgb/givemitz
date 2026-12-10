import { useEffect, useRef } from 'react'
import { formats } from 'gm/studio/editor-model.mjs'
import type { FlyerDoc } from '../../../domain/studio'
import { paintFlyer } from './render'
import { FLYER_FONT } from './util'

/** A small live rendering of a flyer document (templates, suggestions, the home preview). */
export function Thumb({ doc, facts, bg, logo, width = 140, fontTick = 0, label }: { doc: FlyerDoc; facts: Record<string, unknown>; bg?: HTMLImageElement | null; logo?: HTMLImageElement | null; width?: number; fontTick?: number; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [W, H] = formats[doc.format]
  useEffect(() => {
    if (!ref.current) return
    const scale = Math.min(1, (width * Math.min(2, window.devicePixelRatio || 1)) / W)
    try { paintFlyer(ref.current, doc, facts, { font: FLYER_FONT, background: bg, logo, scale }) } catch { /* not paintable mid-edit */ }
  }, [doc, facts, bg, logo, width, W, fontTick])
  return <canvas ref={ref} className="sd-thumb" style={{ aspectRatio: `${W} / ${H}` }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}
