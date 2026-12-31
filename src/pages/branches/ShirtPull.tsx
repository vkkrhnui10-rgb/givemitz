/**
 * Further down the branches page: a kid jumps onto the movement shirt while the reader scrolls, catches the end of the lace
 * and pulls. The scroll is the clock, so scrolling back puts him back. Our own drawing.
 */
import { useEffect, useRef } from 'react'
import { still } from '../places/shared'
import './shirt-pull.css'

const HOLES = [[244, 50], [356, 50], [268, 100], [332, 100], [252, 150], [348, 150]]
const LACE = 'M180 262C190 176 180 130 183 78C186 30 214 14 244 50L332 100L252 150H348L268 100L356 50C386 14 416 32 418 78C420 128 408 170 416 236'
const clamp = (x: number) => Math.min(1, Math.max(0, x))

export function ShirtPull() {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const kid = el.querySelector<SVGGElement>('.sp__kid')!, tail = el.querySelector<SVGPathElement>('.sp__tail')!, pull = el.querySelector<SVGGElement>('.sp__shirt')!
    const draw = () => {
      const r = el.getBoundingClientRect(), h = window.innerHeight
      // 0 as the drawing comes up from the bottom of the screen, 1 once it stands in the middle
      const p = still() ? 1 : clamp((h - r.top - h * 0.2) / (h * 0.7))
      const jump = clamp(p / 0.55), tug = clamp((p - 0.55) / 0.45)
      // the jump: from the side, in an arc, to the end of the lace
      const x = 640 - (640 - 416) * jump, y = 320 - (320 - 236) * jump - Math.sin(Math.PI * jump) * 190 + tug * 74
      kid.setAttribute('transform', `translate(${x} ${y}) rotate(${(1 - jump) * 24 + Math.sin(tug * Math.PI * 3) * 6 * (1 - tug * 0.5)})`)
      tail.setAttribute('d', jump < 1 ? '' : `M416 236L${x} ${y}`)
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
          <path className="sp__lace" d={LACE} />
          <rect className="sp__tip" x={174.5} y={256} width={11} height={27} rx={3} transform="rotate(5 180 262)" />
        </g>
        <path className="sp__lace sp__tail" />
        {/* the kid, drawn around his hands at (0,0) */}
        <g className="sp__kid">
          <path className="sp__arm" d="M-6 0L-26 46M8 0L24 46" />
          <circle className="sp__skin" cx={0} cy={38} r={24} />
          <path className="sp__hair" d="M-25 36C-28 4 30 4 25 36C14 22 -8 30 -25 36Z" />
          <circle className="sp__eyes" cx={-8} cy={40} r={2.8} /><circle className="sp__eyes" cx={9} cy={40} r={2.8} />
          <path className="sp__smile" d="M-9 49Q0 58 10 49" />
          <path className="sp__tee" d="M-30 52Q0 70 30 52L34 112H-34Z" />
          <path className="sp__tie" d="M-8 66L0 86L8 66" />
          <path className="sp__pants" d="M-34 112H34L30 140H4L0 122L-4 140H-30Z" />
          <path className="sp__leg" d="M-18 140L-32 178M18 140L36 172" />
          <path className="sp__shoe" d="M-32 178l-16 3M36 172l17 -3" />
          <circle className="sp__skin" cx={-5} cy={2} r={8} /><circle className="sp__skin" cx={7} cy={2} r={8} />
        </g>
      </svg>
      <h2 id="sp-t">לעשות פעילות בסניף<b>גם בלי חניכים שמושכים בשרוך :)</b></h2>
    </section>
  )
}
