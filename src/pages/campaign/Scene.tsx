import './themes.css'

/**
 * The drawn place behind a campaign's title: each design has its own, and only the chosen one is in the page.
 * It stays at the edges (top or bottom of the hero), never behind the name. Colours come from the theme (themes.css).
 */
const tri = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}l${-w / 2} ${h}z`

/** a string of flags across the top; it hangs in arcs, 200 units each */
function Happy() {
  const flags = Array.from({ length: 30 }, (_, i) => { const x = i * 40, u = ((x + 20) % 200) / 200; return { x: x + 6, y: 6 + 26 * 4 * u * (1 - u), c: i % 4 } })
  return (
    <svg className="scn scn--top" viewBox="0 0 1200 80" preserveAspectRatio="xMidYMin slice">
      <path className="scn-line" d={`M0 6${Array.from({ length: 6 }, () => 'q100 52 200 0').join('')}`} />
      {flags.map((f, i) => <path key={i} className={`scn-flag scn-c${f.c}`} style={{ ['--i' as string]: i % 5 }} d={tri(f.x, f.y, 28, 30)} />)}
    </svg>
  )
}

/** a quiet town at night: hills, stone houses, a wall, and the windows where people are still doing good */
const HOUSES = [[20, 74, 66], [104, 58, 92], [170, 86, 58], [268, 64, 84], [340, 96, 62], [446, 60, 104], [514, 78, 72], [600, 92, 90], [700, 62, 64], [770, 80, 98], [858, 66, 70], [932, 92, 82], [1032, 60, 100], [1100, 84, 62]]
function Night() {
  return (
    <svg className="scn scn--land" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice">
      <path className="scn-far" d="M0 150q170-74 350-34t330-22 300 10 220-40v196H0z" />
      {HOUSES.map(([x, w, h], i) => (
        <g key={x}>
          <path className={i % 3 ? 'scn-house' : 'scn-house2'} d={i % 4 === 1 ? `M${x} 232v${-h}l${w / 2} ${-w * .4} ${w / 2} ${w * .4}v${h}z` : `M${x} 232v${-h}h${w}v${h}z`} />
          {[0, 1, 2, 3].map((k) => {
            const lit = (i * 7 + k * 5) % 3 !== 0, wx = x + 12 + (k % 2) * (w - 36), wy = 232 - h + 16 + (k > 1 ? 30 : 0)
            return wy > 214 ? null : <path key={k} className={lit ? 'scn-lit' : 'scn-dark'} style={{ ['--i' as string]: (i + k) % 7 }} d={`M${wx} ${wy + 14}v-9q6-9 12 0v9z`} />
          })}
        </g>
      ))}
      <path className="scn-near" d={`M0 260v-40${Array.from({ length: 40 }, () => 'h16v-10h14v10').join('')}V260z`} />
    </svg>
  )
}

/** morning over the hills */
function Garden() {
  const tree = (x: number, y: number, s: number, tall = false) => tall
    ? <path key={x} className="scn-tree2" d={`M${x} ${y}q${-13 * s} ${-26 * s} 0 ${-74 * s}q${13 * s} ${48 * s} 0 ${74 * s}z`} />
    : <g key={x}><path className="scn-trunk" d={`M${x - 2.5 * s} ${y}h${5 * s}v${-22 * s}h${-5 * s}z`} /><circle className="scn-tree" cx={x} cy={y - 34 * s} r={19 * s} /><circle className="scn-tree" cx={x + 13 * s} cy={y - 25 * s} r={13 * s} /></g>
  return (
    <svg className="scn scn--land" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice">
      <circle className="scn-glow" cx="470" cy="128" r="120" /><circle className="scn-sun" cx="470" cy="128" r="46" />
      <path className="scn-h1" d="M0 156q180-70 380-26t360-18 460-14v162H0z" />
      {[tree(690, 128, .7, true), tree(716, 126, .85, true), tree(742, 124, .65, true), tree(255, 128, .7), tree(980, 118, .8, true), tree(1010, 116, .6, true)]}
      <path className="scn-h2" d="M0 196q230-66 470-18t420-20 310 6v96H0z" />
      {[tree(560, 184, 1), tree(390, 170, .8), tree(860, 164, .95), tree(120, 176, 1), tree(1090, 160, 1, true), tree(1120, 160, 1.2, true)]}
      <path className="scn-h3" d="M0 226q300-40 620-6t580-14v54H0z" />
      <path className="scn-bird" d="M600 66q8-9 15 0q7-9 15 0M650 46q6-7 11 0q6-7 11 0M322 58q7-8 13 0q7-8 13 0" />
    </svg>
  )
}

/** fine gold rays from above and a scale edge below, like a printed invitation */
function Luxury() {
  return (
    <>
      <svg className="scn scn--rays" viewBox="0 0 800 420" preserveAspectRatio="xMidYMin slice">
        {Array.from({ length: 25 }, (_, i) => { const a = Math.PI * (i + .5) / 25; return <path key={i} d={`M400 -10L${(400 + Math.cos(a) * 620).toFixed(1)} ${(Math.sin(a) * 620).toFixed(1)}`} /> })}
      </svg>
      <svg className="scn scn--land scn--scales" preserveAspectRatio="none">
        <defs><pattern id="scn-scale" width="48" height="24" patternUnits="userSpaceOnUse"><path d="M0 24a24 24 0 0 1 48 0M8 24a16 16 0 0 1 32 0M16 24a8 8 0 0 1 16 0M-24 24a24 24 0 0 1 48 0M24 24a24 24 0 0 1 48 0" transform="translate(0 0)" /></pattern></defs>
        <rect width="100%" height="100%" fill="url(#scn-scale)" />
      </svg>
    </>
  )
}

/** one good deed, and the circles that go out from it */
function GoodDay() {
  const heart = 'M0 11C-15 0-10-10-4-10c2 0 3.4 2 4 3.4C.6-8 2-10 4-10 10-10 15 0 0 11Z'
  return (
    <svg className="scn scn--ripple" viewBox="0 0 1200 640" preserveAspectRatio="xMidYMin slice">
      {[110, 180, 260, 350, 450, 560].map((r, i) => <circle key={r} cx="600" cy="196" r={r} style={{ ['--i' as string]: i }} />)}
      {[[494, 168, .9, -14], [708, 146, 1.1, 12], [330, 108, 1.6, 10], [872, 92, 1.4, -12], [214, 200, 2.4, -8], [1010, 330, 2.6, 14]].map(([x, y, s, a], i) => <path key={i} className={i % 2 ? 'scn-heart' : 'scn-heart2'} transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`} d={heart} />)}
    </svg>
  )
}

const SCENES: Record<string, () => React.JSX.Element> = { happy: Happy, night: Night, garden: Garden, luxury: Luxury, goodday: GoodDay }

export const hasScene = (template: string) => template !== 'branch'
export function Scene({ template }: { template: string }) {
  const S = SCENES[template]
  return <div className={`scn-wrap scn-wrap--${template}`} aria-hidden="true">{S && <S />}</div>
}
