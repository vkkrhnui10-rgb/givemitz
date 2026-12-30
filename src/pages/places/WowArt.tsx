/**
 * Two add-ons as they feel on a participant's phone: the surprise box that waits for a tap and opens, and a flash task that is an event,
 * with the clock running down and people getting in. Sample numbers.
 */
import { useEffect, useRef, useState } from 'react'
import { Zap } from 'lucide-react'
import boxVideo from '../../assets/img/real/box-open.mp4'
import boxStart from '../../assets/img/real/box-open.webp'
import boxReward from '../../assets/img/real/box-reward.webp'
import { still } from './shared'
import './wow-art.css'

/** The opening recorded from the system, inside a phone. Nothing plays until it is touched. */
export function BoxPhone({ onTouch }: { onTouch: () => void }) {
  const v = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'shut' | 'open' | 'done'>('shut')
  const open = () => {
    onTouch()
    const el = v.current
    if (still() || !el?.play) return setState('done')
    setState('open'); el.currentTime = 0; el.muted = true
    void Promise.resolve(el.play()).catch(() => setState('done'))
  }
  return (
    <div className={`bxs is-${state}`}>
    <i className="bxs__rays" aria-hidden="true" />
    {state === 'done' && <span className="bxs__fall" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <u key={i} style={{ ['--i' as string]: i }} />)}</span>}
    <div className="wph bxp">
      <p className="bxp__bar" aria-hidden="true"><span className="num">9:41</span><i /></p>
      <p className="bxp__t">{state === 'shut' ? 'קיבלתם קופסה!' : 'בפנים מחכה לכם…'}</p>
      <div className="bxp__v">
        {state === 'done' ? <img src={boxReward} alt="" width={1080} height={770} />
          : <video ref={v} src={boxVideo} poster={boxStart} width={1080} height={770} muted playsInline preload="auto" onEnded={() => setState('done')} />}
      </div>
      <button type="button" onClick={open}>{state === 'shut' ? 'לחצו לפתוח 🎁' : state === 'done' ? 'לפתוח עוד פעם' : 'נפתחת…'}</button>
    </div>
    </div>
  )
}

/** A flash task: it opened now, it closes soon, and the room fills up. */
export function FlashPhone({ run }: { run: boolean }) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!run || still()) return
    const i = setInterval(() => setT((x) => (x + 1) % 60), 500)
    return () => clearInterval(i)
  }, [run])
  const left = 14 * 60 + 59 - Math.floor(t / 2), got = 37 + Math.floor(t * 0.7)
  return (
    <div className="wph fls" aria-hidden="true">
      <p className="fls__tag"><Zap />משימת בזק נפתחה!</p>
      <b className="fls__clk num" dir="ltr">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b>
      <p className="fls__task">להתקשר לסבא או לסבתא ולשמח אותם</p>
      <p className="fls__x"><b className="num" dir="ltr">×3</b>נקודות לקבוצה</p>
      <p className="fls__got"><b key={got} className="num">{got}</b> כבר בפנים</p>
      <span className="fls__go">אני בפנים!</span>
      <i className="fls__burst">{Array.from({ length: 10 }, (_, i) => <u key={i} style={{ ['--i' as string]: i }} />)}</i>
    </div>
  )
}
