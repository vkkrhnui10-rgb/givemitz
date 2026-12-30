/** One card at the side: who did what, and what it was worth. */
import { X } from 'lucide-react'
import { NameAvatar } from '../../features/quiz/avatars'
import './pops.css'

export function PopCard({ name, av, task, points, tag, self, leaving, onHide }: { name: string; av?: string; task: string; points: number; tag?: string; self?: boolean; leaving?: boolean; onHide: () => void }) {
  return (
    // A card on its way out is off the screen: it must not be able to hold the keyboard.
    <div className={`pop${leaving ? ' is-out' : ''}${self ? ' is-self' : ''}`} inert={leaving}>
      <div className="pop__in">
        <span className="pop__av" aria-hidden="true"><NameAvatar name={av ?? name} size={32} /></span>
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
