/** The daily wheel of the system (its own drawing and its own slices), here to spin, with the kind of prizes a raffle gives around it. */
import { useRef, useState } from 'react'
import { Bike, Gift, Ticket, UtensilsCrossed } from 'lucide-react'
import { WheelSvg } from '../../features/wheel/Wheel'
import { DEFAULT_SLICES, pickSlice } from '../../features/wheel/wheelStore'
import { still } from './shared'
import './prize-wheel.css'

export function PrizeWheel() {
  const [turn, setTurn] = useState(0)
  const [res, setRes] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef(0)
  const spin = () => {
    const i = pickSlice(DEFAULT_SLICES.length), a = 360 / DEFAULT_SLICES.length, fast = still()
    setBusy(true); setRes('')
    setTurn((t) => t - (t % 360) + 360 * (fast ? 1 : 6) + (360 - (i * a + a / 2)))
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { setRes(DEFAULT_SLICES[i]!.label); setBusy(false) }, fast ? 60 : 4200)
  }
  return (
    <div className="pwh">
      <ul className="pwh__prizes" aria-label="פרסים לדוגמה להגרלה"><li><Bike aria-hidden="true" />אופניים</li><li><Ticket aria-hidden="true" />כרטיסים להופעה</li><li><UtensilsCrossed aria-hidden="true" />ארוחה זוגית</li><li><Gift aria-hidden="true" />קופסת הפתעה</li></ul>
      <WheelSvg slices={DEFAULT_SLICES} turn={turn} />
      <button type="button" className="pwh__go" onClick={spin} disabled={busy}>{busy ? 'מסתובב…' : 'סובבו את הגלגל'}</button>
      <p className="pwh__res" role="status">{res ? <>🎉 יצא לכם: <b>{res}</b></> : 'גלגל יומי: סיבוב אחד ביום לכל משתתף'}</p>
    </div>
  )
}
