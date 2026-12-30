/**
 * A town in one quiet line of silhouettes, the way a city draws itself on its own letterhead. It is also the city's progress: the part
 * that has been reached is in full colour, from the right, and the rest waits in grey.
 */
import './town.css'

type Win = [x: number, y: number, cols: number, rows: number, dx: number, dy: number]
const G = 220
const box = (x: number, w: number, h: number) => `M${x} ${G}V${G - h}H${x + w}V${G}Z`
const gable = (x: number, w: number, h: number, r: number) => `M${x} ${G}V${G - h}H${x - 7}L${x + w / 2} ${G - h - r}L${x + w + 7} ${G - h}H${x + w}V${G}Z`
const cypress = (x: number, h: number) => `M${x} ${G}V${G - 10}C${x - 13} ${G - 14} ${x - 11} ${G - h * .55} ${x} ${G - h}C${x + 11} ${G - h * .55} ${x + 13} ${G - 14} ${x} ${G - 10}`
const crown = (x: number, h: number, r: number) => `M${x - 2.5} ${G}V${G - h}H${x + 2.5}V${G}ZM${x - r} ${G - h}a${r} ${r * .86} 0 1 1 ${r * 2} 0a${r} ${r * .86} 0 1 1 ${-r * 2} 0Z`
const SHAPES = [
  box(26, 74, 118), box(108, 52, 84), cypress(180, 66), gable(204, 74, 44, 28), crown(300, 34, 17),
  // the school, with its flag
  box(330, 206, 62), box(404, 58, 86), 'M431.5 134V92H434V134ZM434 92L460 99L434 106Z', cypress(556, 74), cypress(576, 54),
  // the water tower
  'M612 220L620 128H626L620 220ZM660 220L652 128H646L652 220ZM600 128V92C600 74 672 74 672 92V128C672 138 600 138 600 128Z', crown(694, 30, 15),
  // the town hall
  'M724 220V146H904V220ZM716 146L814 100L912 146ZM808 104V70H820V104ZM820 70L844 77L820 84Z', cypress(930, 70),
  box(952, 66, 142), box(1026, 88, 96), crown(1134, 32, 16),
  // the community hall
  'M1158 220V150C1186 122 1256 122 1284 150V220Z', cypress(1304, 62), gable(1326, 66, 42, 26), box(1404, 58, 104),
]
const WINDOWS: Win[] = [
  [38, 114, 3, 5, 19, 19], [119, 148, 2, 3, 19, 20], [222, 188, 2, 1, 26, 0], [344, 172, 3, 1, 20, 0], [476, 172, 3, 1, 20, 0], [416, 150, 2, 2, 24, 22],
  [963, 90, 3, 6, 17, 19], [1040, 138, 4, 3, 17, 22], [1342, 190, 2, 1, 24, 0], [1415, 128, 2, 4, 20, 19],
]
const Art = () => (
  <svg viewBox="0 0 1480 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    {SHAPES.map((d) => <path key={d} d={d} />)}
    <g className="town__cut">
      {WINDOWS.flatMap(([x, y, c, r, dx, dy]) => Array.from({ length: c * r }, (_, i) => <rect key={`${x}-${i}`} x={x + (i % c) * dx} y={y + Math.floor(i / c) * dy} width={9} height={11} rx={1} />))}
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={742 + i * 27} y={160} width={11} height={60} />)}
      {[1178, 1206, 1234, 1262].map((x) => <path key={x} d={`M${x - 7} 206V182A7 7 0 0 1 ${x + 7} 182V206Z`} />)}
    </g>
  </svg>
)
export function Town({ value = 1 }: { /** 0..1; without a goal the whole town is in colour */ value?: number }) {
  return <div className="town" style={{ ['--p' as string]: `${Math.max(0, Math.min(1, value)) * 100}%` }} aria-hidden="true"><Art /><div className="town__on"><Art /></div></div>
}
