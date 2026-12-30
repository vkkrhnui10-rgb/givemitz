/** One card at the side: who did what, and what it was worth. */
import { X } from 'lucide-react'
import './pops.css'

export function PopCard({ name, task, points, tag, self, leaving, phone, onHide }: { name: string; /** drawn over a picture of a phone: the phone's one-line card, whatever the width of the window */ phone?: boolean; task: string; points: number; tag?: string; self?: boolean; leaving?: boolean; onHide: () => void }) {
  return (
    // A card on its way out is off the screen: it must not be able to hold the keyboard.
    <div className={`pop${leaving ? ' is-out' : ''}${self ? ' is-self' : ''}${phone ? ' pop--phone' : ''}`} inert={leaving}>
      <div className="pop__in">
        <span className="pop__t">
          <b>{name}{tag && <i className="pop__tag pop__tag--new">{tag}</i>}</b>
          <span className="pop__task">{task}</span>
        </span>
        {points > 0 && <em className="num">+{points}</em>}
        <button className="pop__x" aria-label="הסתרת העדכונים" onClick={onHide}><X size={12} /></button>
      </div>
    </div>
  )
}
