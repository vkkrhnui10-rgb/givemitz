/** The reports that pop at the side of a campaign page, shown here as they look there. Sample first names, marked as an example. */
import { useEffect, useState } from 'react'
import { PopCard } from '../../components/campaign/PopCard'
import { AvatarsOn } from '../../features/quiz/avatars'
import { still } from './shared'

const NAMES = ['נועה', 'איתי', 'תמר', 'יואב', 'הילה', 'אורי', 'שירה', 'דניאל', 'מיכל']

export function SidePops({ deeds, inline, after = 0 }: { deeds: string[]; /** inside a screen on the page, not at the side of the window */ inline?: boolean; /** wait until the visitor has scrolled this far */ after?: number }) {
  const [n, setN] = useState(-1)
  const [leaving, setLeaving] = useState(false)
  const [off, setOff] = useState(false)
  const [there, setThere] = useState(!after)
  useEffect(() => {
    if (!after) return
    const on = () => setThere(window.scrollY > after)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [after])
  useEffect(() => {
    if (off || still()) return
    const t = setTimeout(() => {
      if (n >= 0 && !leaving) return setLeaving(true)
      setLeaving(false); setN((x) => x + 1)
    }, n < 0 ? 3500 : leaving ? 2600 : 4600)
    return () => clearTimeout(t)
  }, [n, leaving, off])
  if (off || n < 0 || !there) return null
  return (
    <div className={inline ? 'pops pops--in' : 'pops'} role="group" aria-label="כך נראים דיווחים שקופצים, לדוגמה">
      <AvatarsOn.Provider value><PopCard key={n} name={NAMES[n % NAMES.length]} task={deeds[n % deeds.length]} points={(n % 3) + 1} tag="לדוגמה" leaving={leaving} onHide={() => setOff(true)} /></AvatarsOn.Provider>
    </div>
  )
}
