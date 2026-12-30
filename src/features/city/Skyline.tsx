/**
 * The city as a street at night: every institution is a building, taller when more people take part in it, and its windows light up
 * with what it has done (against the leader of the board). The leader stands in the middle. Drawn from the board's own numbers.
 */
import { useEffect, useRef } from 'react'
import type { UnitKind } from '../../api/city'
import './skyline.css'

export interface House { key: string; name: string; kind: UnitKind; people: number; /** 0..1 of the leader; null = not in the ranking yet */ light: number | null; rank: number | null; value: string }

const W = 150
/** Windows light from the ground up, each row in its own order, so a half-lit house looks lived in and not like a gauge. */
const litAt = (i: number, cols: number, rows: number, seed: number) => (rows - 1 - Math.floor(i / cols)) * cols + ((i % cols) * 2 + seed) % cols

function Building({ kind, rows, light, seed, first }: { kind: UnitKind; rows: number; light: number; seed: number; first: boolean }) {
  const cols = kind === 'movement' ? 3 : kind === 'school' ? 5 : 4, roof = kind === 'movement' ? 58 : kind === 'school' ? 44 : 30
  const body = rows * 25 + 46, H = roof + body, w = kind === 'other' ? 96 : kind === 'movement' ? 112 : 142, x0 = (W - w) / 2, gap = w / cols
  const total = cols * rows, on = Math.round(light * total)
  return (
    <svg className="sky__b" viewBox={`0 0 ${W} ${H}`} style={{ aspectRatio: `${W} / ${H}` }} aria-hidden="true">
      {kind === 'school' && <><path className="sky__wall" d={`M${x0} ${roof}V${roof - 10}H50V18L75 4L100 18V${roof - 10}H${W - x0}V${roof}Z`} /><circle className="sky__clock" cx={75} cy={25} r={8} /><path className="sky__hand" d="M75 20V25L79 27" /></>}
      {kind === 'movement' && <><path className="sky__roof" d={`M4 ${roof}L75 14L146 ${roof}Z`} /><path className="sky__pole" d="M75 18V0" /><path className="sky__flag" d="M75 0L98 6L75 12Z" /></>}
      {kind === 'other' && <path className="sky__wall" d={`M${x0 + 16} ${roof}V12H${W - x0 - 16}V${roof}ZM69 12V0H73V12Z`} />}
      <rect className="sky__wall" x={x0} y={roof} width={w} height={body} />
      {Array.from({ length: total }, (_, i) => (
        <rect key={i} className={`sky__w${litAt(i, cols, rows, seed) < on ? ' is-on' : ''}`} style={{ ['--i' as string]: litAt(i, cols, rows, seed) }} x={x0 + (i % cols) * gap + gap / 2 - 7} y={roof + 11 + Math.floor(i / cols) * 25} width={14} height={16} />
      ))}
      <path className={`sky__door${first ? ' is-on' : ''}`} d={`M64 ${H}V${H - 18}A11 11 0 0 1 86 ${H - 18}V${H}Z`} />
    </svg>
  )
}

export function Skyline({ houses, max = 11, label, goal }: { houses: House[]; max?: number; label: string; /** no ranks: everybody adds to one goal */ goal?: boolean }) {
  const box = useRef<HTMLOListElement>(null)
  const list = houses.slice(0, max), most = Math.max(1, ...list.map((h) => h.people))
  // the leader in the middle, the next ones on its two sides
  const street = list.reduce<House[]>((a, h, i) => (i % 2 ? [h, ...a] : [...a, h]), [])
  const mid = list[0]?.key
  // on a phone the street is longer than the screen: start in front of the leader
  useEffect(() => {
    const u = box.current, m = u?.querySelector<HTMLElement>('.is-mid')
    if (u && m) u.scrollLeft += m.getBoundingClientRect().left + m.offsetWidth / 2 - (u.getBoundingClientRect().left + u.clientWidth / 2)
  }, [mid, street.length])
  return (
    <div className="sky">
      <div className="sky__far" aria-hidden="true" />
      <ol className="sky__street" ref={box} aria-label={label} tabIndex={0}>
        {street.map((h) => (
          <li key={h.key} className={`${h.key === mid ? 'is-mid' : ''}${!goal && h.rank === 1 ? ' is-first' : ''}`}>
            <Building kind={h.kind} rows={2 + Math.round(3 * Math.sqrt(h.people / most)) + (h.kind === 'other' ? 2 : 0)} light={h.light ?? 0} seed={h.name.length % 4} first={h.rank === 1} />
            <p><b>{h.name}</b><span>{!goal && h.rank !== null && <i className="num" aria-label={`מקום ${h.rank}`}>{h.rank}</i>}<em className="num">{h.value}</em></span></p>
          </li>
        ))}
      </ol>
    </div>
  )
}
