import { useEffect, useRef } from 'react'
import { formats } from 'gm/studio/editor-model.mjs'
import type { ProDoc } from '../../../domain/studio'
import { paintPro, type ProResources } from './proRender'

/** A small live rendering of a flyer (templates, suggestions, the ready flyer on the studio home). */
export function ProThumb({ doc, facts, res, width = 140, label }: { doc: ProDoc; facts: Record<string, unknown>; res: ProResources; width?: number; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [W, H] = formats[doc.base.format]
  useEffect(() => {
    if (!ref.current) return
    const scale = Math.min(1, (width * Math.min(2, window.devicePixelRatio || 1)) / W)
    try { paintPro(ref.current, doc, facts, res, scale) } catch { /* not paintable mid-edit */ }
  }, [doc, facts, res, width, W])
  return <canvas ref={ref} className="sd-thumb" style={{ aspectRatio: `${W} / ${H}` }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}
