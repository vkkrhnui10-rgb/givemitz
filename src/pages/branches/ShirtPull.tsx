/**
 * Further down the branches page: a kid jumps onto the movement shirt while the reader scrolls, catches the end of the lace
 * and pulls. The scroll is the clock, so scrolling back puts him back. Our own drawing.
 */
import { useEffect, useRef } from 'react'
import { still } from '../places/shared'
import './shirt-pull.css'

const HOLES = [[244, 50], [356, 50], [268, 100], [332, 100], [252, 150], [348, 150]]
const MID = 'M244 50L332 100L252 150H348L268 100L356 50'
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** The left end slides up as the right one is pulled through. */
const left = (t: number) => `M180 ${262 - 64 * t}C190 ${176 - 30 * t} 180 130 183 78C186 30 214 14 244 50`
/** The right end: hanging with slack, and once pulled, a stretched line from the eyelet to the hands. */
const right = (x: number, y: number, t: number) => `M356 50C${mix(386, 374, t)} ${mix(14, 22, t)} ${mix(416, mix(356, x, 0.3), t)} ${mix(32, mix(50, y, 0.3), t)} ${mix(418, mix(356, x, 0.55), t)} ${mix(78, mix(50, y, 0.55), t)}C${mix(420, mix(356, x, 0.75), t)} ${mix(128, mix(50, y, 0.75), t)} ${mix(408, x, t)} ${mix(170, mix(50, y, 0.9), t)} ${x} ${y}`
const clamp = (x: number) => Math.min(1, Math.max(0, x))

export function ShirtPull() {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const tip = el.querySelector<SVGRectElement>('.sp__tip')!, lead = el.querySelector<SVGPathElement>('.sp__left')!, kid = el.querySelector<SVGGElement>('.sp__kid')!, tail = el.querySelector<SVGPathElement>('.sp__tail')!, pull = el.querySelector<SVGGElement>('.sp__shirt')!
    const draw = () => {
      const r = el.getBoundingClientRect(), h = window.innerHeight
      // 0 as the drawing comes up from the bottom of the screen, 1 once it stands in the middle
      const p = still() ? 1 : clamp((h - r.top - h * 0.2) / (h * 0.7))
      const jump = clamp(p / 0.55), tug = clamp((p - 0.55) / 0.45)
      // the jump: from the side, in an arc, to the end of the lace
      const x = 640 - (640 - 416) * jump, y = 320 - (320 - 236) * jump - Math.sin(Math.PI * jump) * 190 + tug * 84
      kid.setAttribute('transform', `translate(${x} ${y}) rotate(${(1 - jump) * 24 + Math.sin(tug * Math.PI * 3) * 6 * (1 - tug * 0.5)})`)
      tail.setAttribute('d', jump < 1 ? right(416, 236, 0) : right(x, y, tug))
      lead.setAttribute('d', left(tug))
      tip.setAttribute('y', String(256 - 64 * tug))
      pull.setAttribute('transform', `translate(300 50) scale(${1 - tug * 0.035} ${1 + tug * 0.03}) translate(-300 -50)`)
      el.classList.toggle('is-pulled', tug > 0.6)
    }
    draw()
    window.addEventListener('scroll', draw, { passive: true })
    window.addEventListener('resize', draw)
    return () => { window.removeEventListener('scroll', draw); window.removeEventListener('resize', draw) }
  }, [])
  return (
    <section className="sp" ref={box} aria-labelledby="sp-t">
      <svg viewBox="0 0 600 470" aria-hidden="true">
        <g className="sp__shirt">
          <path className="sp__neck" d="M206 -12H394L300 214Z" />
          <path className="sp__col" d="M206 -12L276 62L176 104L88 40L104 -12Z" /><path className="sp__col" d="M394 -12L324 62L424 104L512 40L496 -12Z" />
          {HOLES.map(([x, y]) => <circle key={`${x}-${y}`} className="sp__eye" cx={x} cy={y} r={8.5} />)}
          <path className="sp__lace sp__left" d={left(0)} />
          <path className="sp__lace" d={MID} />
          <rect className="sp__tip" x={174.5} y={256} width={11} height={27} rx={3} transform="rotate(5 180 262)" />
        </g>
        <path className="sp__lace sp__tail" />
        {/* the kid, drawn around his hands at (0,0): solid rounded shapes, no stick limbs */}
        <g className="sp__kid">
          <path className="sp__leg" d="M-13 128L-20 162M13 128L24 158" />
          <path className="sp__shoe" d="M-20 166l-10 2M25 162l10 -3" />
          <path className="sp__pants" d="M-27 108H27L31 136Q18 142 6 136L0 124L-6 136Q-18 142 -31 136Z" />
          <path className="sp__tee" d="M-20 62Q0 56 20 62L29 112Q0 120 -29 112Z" />
          <path className="sp__sleeve" d="M-18 70L-27 44M18 70L27 44" />
          <path className="sp__arm" d="M-27 44L-8 6M27 44L9 6" />
          <path className="sp__tie" d="M-8 62L0 82L8 62" />
          <circle className="sp__skin" cx={0} cy={36} r={23} />
          <path className="sp__hair" d="M-24 34C-27 2 29 2 24 34C15 22 -10 29 -24 34Z" />
          <circle className="sp__eyes" cx={-8} cy={37} r={2.8} /><circle className="sp__eyes" cx={8} cy={37} r={2.8} />
          <path className="sp__smile" d="M-9 46Q0 54 9 46" />
          <circle className="sp__skin" cx={-6} cy={3} r={8.5} /><circle className="sp__skin" cx={7} cy={3} r={8.5} />
        </g>
      </svg>
      <h2 id="sp-t">לעשות פעילות בסניף<b>גם בלי חניכים שמושכים בשרוך :)</b></h2>
    </section>
  )
}
