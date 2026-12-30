/** Editing a text where it stands: a bar with the things people change most, and typing straight on the flyer. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Minus, Plus, Sparkles } from 'lucide-react'
import { IconBtn } from '../../../components/ui/kit'
import type { ProText } from '../../../domain/studio'
import { nearestWeight, type Weight } from '../../../domain/studioFonts'
import { layoutText } from './proRender'

const NEXT = { right: 'center', center: 'left', left: 'right' } as const
const ICON = { right: AlignRight, center: AlignCenter, left: AlignLeft }

export function TextBar({ l, size: now, onSize, fontName, family, color, weights, set, onFont, onColor, onEffects }: {
  l: ProText; /** as drawn */ size: number; onSize: (v: number) => void; fontName: string; family: string; color: string; /** empty when the font has one thickness */ weights: { weight: Weight; label: string }[]
  set: (p: Partial<ProText>, key?: string) => void; onFont: () => void; onColor: () => void; onEffects: () => void
}) {
  const A = ICON[l.align]
  const size = (by: number) => onSize(now + by)
  const step = now >= 100 ? 8 : now >= 48 ? 4 : 2
  return (
    <div className="tb" role="toolbar" aria-label="עיצוב הטקסט">
      <button type="button" className="tb__font" onClick={onFont} title="החלפת גופן"><span style={{ fontFamily: `"${family}"` }}>{fontName}</span><ChevronDown aria-hidden="true" /></button>
      <span className="tb__size"><IconBtn label="הקטנת הטקסט" onClick={() => size(-step)}><Minus /></IconBtn><SizeBox value={now} onSize={onSize} /><IconBtn label="הגדלת הטקסט" onClick={() => size(step)}><Plus /></IconBtn></span>
      <button type="button" className="tb__color" aria-label="צבע הטקסט" title="צבע הטקסט" onClick={onColor}><i style={{ background: color }} /></button>
      {weights.length > 0 && <select className="tb__w" aria-label="משקל השורה" title="משקל השורה" value={nearestWeight(weights, l.weight)?.weight} onChange={(e) => set({ weight: Number(e.target.value) as Weight })}>
        {weights.map((x) => <option key={x.weight} value={x.weight}>{x.label}</option>)}
      </select>}
      <IconBtn label="יישור" onClick={() => set({ align: NEXT[l.align] })}><A /></IconBtn>
      <IconBtn label="אפקטים" onClick={onEffects}><Sparkles /></IconBtn>
    </div>
  )
}

/** The size can be typed too: Enter or leaving the field takes it. */
function SizeBox({ value, onSize }: { value: number; onSize: (v: number) => void }) {
  const [t, setT] = useState<string | null>(null)
  const take = () => { const v = Number(t); if (t !== null && Number.isFinite(v) && v >= 10) onSize(Math.min(600, v)); setT(null) }
  return <input className="tb__n num" inputMode="numeric" dir="ltr" aria-label="גודל האות" value={t ?? value} maxLength={3} onFocus={(e) => e.target.select()} onChange={(e) => setT(e.target.value.replace(/\D/g, ''))} onBlur={take} onKeyDown={(e) => { if (e.key === 'Enter') { take(); e.currentTarget.blur() } }} />
}

/** The text itself, typed on the flyer: the same face, size and colour as the drawing under it. */
export function TypeOver({ l, value, max, oneLine, family, color, W, H, scale, onChange, onEnd }: {
  l: ProText; value: string; max: number; oneLine: boolean; family: string; color: string; W: number; H: number; scale: number; onChange: (v: string) => void; onEnd: () => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = ref.current; el?.focus(); el?.select() }, [])
  const fit = useMemo(() => {
    const c = document.createElement('canvas').getContext('2d')
    return c ? layoutText(c, l, value || ' ', l.w * W, l.h * H, family) : { size: l.size, height: l.size * l.lineHeight }
  }, [l, value, family, W, H])
  return (
    <span className="ty" style={{ left: `${(l.x - l.w / 2) * 100}%`, top: `${(l.y - l.h / 2) * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%`, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <textarea ref={ref} dir={l.direction} aria-label="כתיבה על הפלייר" value={value} maxLength={max} rows={1} spellCheck={false}
        style={{ fontFamily: `"${family}"`, fontWeight: l.weight, fontSize: fit.size * scale, lineHeight: l.lineHeight, letterSpacing: l.spacing * scale, textAlign: l.align, color, caretColor: color, height: Math.max(fit.height, fit.size * l.lineHeight) * scale + 2 }}
        onChange={(e) => onChange(oneLine ? e.target.value.replace(/\n/g, ' ') : e.target.value)} onBlur={onEnd}
        onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (oneLine || e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); onEnd() } }} />
    </span>
  )
}
