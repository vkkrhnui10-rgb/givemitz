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
    // the lace is elastic: the scroll says where the kid should hang, a spring takes him there and lets him bounce
    let y = 0, v = 0, frame = 0, last = 0, landed = false, x = 640, rest = 320, tug = 0, jump = 0
    const paint = () => {
      const s = Math.max(-0.1, Math.min(0.14, v / 2600))
      const swing = jump < 1 ? (1 - jump) * 24 : Math.max(-9, Math.min(9, v / 55))
      kid.setAttribute('transform', `translate(${x} ${y}) rotate(${swing}) scale(${1.38 * (1 - s * 0.6)} ${1.38 * (1 + s)})`)
      tail.setAttribute('d', jump < 1 ? right(416, 236, 0) : right(x, y, tug))
    }
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016)
      last = now
      v += (rest - y) * 110 * dt
      v *= Math.exp(-2.6 * dt)
      y += v * dt
      paint()
      frame = Math.abs(v) > 4 || Math.abs(rest - y) > 0.5 ? requestAnimationFrame(step) : 0
    }
    const wake = () => { if (!frame && !still()) { last = performance.now(); frame = requestAnimationFrame(step) } }
    const draw = () => {
      const r = el.getBoundingClientRect(), h = window.innerHeight
      // 0 as the drawing comes up from the bottom of the screen, 1 once it stands in the middle
      const p = still() ? 1 : clamp((h - r.top - h * 0.2) / (h * 0.7))
      jump = clamp(p / 0.55); tug = clamp((p - 0.55) / 0.45)
      // the jump: from the side, in an arc, to the end of the lace
      x = 640 - (640 - 416) * jump
      rest = 320 - (320 - 236) * jump - Math.sin(Math.PI * jump) * 190 + tug * 70
      if (still() || jump < 1) { y = rest; v = 0; landed = false; paint() }
      else { if (!landed) { landed = true; v = 620 } paint(); wake() }
      lead.setAttribute('d', left(tug))
      tip.setAttribute('y', String(256 - 64 * tug))
      pull.setAttribute('transform', `translate(300 50) scale(${1 - tug * 0.035} ${1 + tug * 0.03}) translate(-300 -50)`)
      el.classList.toggle('is-pulled', tug > 0.6)
    }
    // a touch on him sends him bouncing again
    const poke = () => { if (jump === 1) { v += 700; wake() } }
    kid.addEventListener('pointerdown', poke)
    draw()
    window.addEventListener('scroll', draw, { passive: true })
    window.addEventListener('resize', draw)
    return () => { cancelAnimationFrame(frame); kid.removeEventListener('pointerdown', poke); window.removeEventListener('scroll', draw); window.removeEventListener('resize', draw) }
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
          <path className="sp__leg" d="M-12 128Q-22 146 -17 160M12 128Q24 142 27 154" />
          <path className="sp__sock" d="M-17 156v6M26.5 150l1 6" />
          <path className="sp__shoe" d="M-34 168q0 -9 11 -9h9q4 0 4 5v4q0 3 -4 3h-17q-3 0 -3 -3Z" />
          <path className="sp__shoe" transform="rotate(-18 28 160)" d="M19 158q0 -4 4 -4h9q11 0 11 9v1q0 3 -3 3h-17q-4 0 -4 -3Z" />
          <path className="sp__pants" d="M-27 106H27L31 134Q19 141 5 136L0 122L-5 136Q-19 141 -31 134Z" />
          <path className="sp__tee" d="M-22 62Q0 54 22 62L29 111Q0 119 -29 111Z" />
          <path className="sp__sleeve" d="M-19 70L-31 47M19 70L31 47" />
          <path className="sp__arm" d="M-31 47Q-30 24 -8 5M31 47Q30 24 9 5" />
          <path className="sp__tie" d="M-10 63L0 82L10 63" />
          <circle className="sp__skin" cx={-26} cy={40} r={6} /><circle className="sp__skin" cx={26} cy={40} r={6} />
          <circle className="sp__skin" cx={0} cy={37} r={27} />
          <path className="sp__hair" d="M-28 36C-34 6 -8 2 2 8C20 2 34 16 28 36C24 30 22 24 20 20C8 30 -12 30 -22 24C-25 28 -27 31 -28 36Z" />
          <path className="sp__brow" d="M-15 30q5 -4 10 -1M5 29q5 -3 10 1" />
          <circle className="sp__eyes" cx={-10} cy={39} r={4.2} /><circle className="sp__eyes" cx={10} cy={39} r={4.2} />
          <circle className="sp__glint" cx={-8.6} cy={37.4} r={1.5} /><circle className="sp__glint" cx={11.4} cy={37.4} r={1.5} />
          <ellipse className="sp__cheek" cx={-17} cy={48} rx={5} ry={3.2} /><ellipse className="sp__cheek" cx={17} cy={48} rx={5} ry={3.2} />
          <path className="sp__mouth" d="M-9 49Q0 52 9 49Q7 60 0 60Q-7 60 -9 49Z" />
          <circle className="sp__skin sp__fist" cx={-6} cy={2} r={9.5} /><circle className="sp__skin sp__fist" cx={7} cy={2} r={9.5} />
        </g>
      </svg>
      <h2 id="sp-t">לעשות פעילות בסניף<b>גם בלי חניכים שמושכים בשרוך :)</b></h2>
    </section>
  )
}
