/** Owner-only simulation of the daily catch: exactly what participants see, with nothing sent to the server. */
import { useState } from 'react'
import { Btn } from '../../components/ui/kit'
import { FruitCut } from './FruitCut'
import './catch.css'

export function CatchSim({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'button' | 'fruit'>('button')
  const [res, setRes] = useState<'idle' | 'won'>('idle')
  const [round, setRound] = useState(0)
  const again = () => { setRes('idle'); setRound((n) => n + 1) }
  return (
    <div className="cg-modal" role="dialog" aria-modal="true" aria-label="הדמיית תפיסה יומית">
      <div className="cg-modal__box">
        <h3>הדמיה: כך זה נראה למשתתפים</h3>
        <p className="cg-modal__lead">זו רק הדמיה. אף אחד לא רואה אותה ואף אחד לא מקבל פרס.</p>
        <fieldset className="cg-modal__row"><legend>סגנון</legend>
          {(['button', 'fruit'] as const).map((k) => <label key={k}><input type="radio" name="cgs-kind" checked={kind === k} onChange={() => { setKind(k); again() }} /> {k === 'button' ? 'כפתור' : 'פרי עף שחותכים'}</label>)}
        </fieldset>
        <section className="cg cg--live" key={`${kind}-${round}`}>
          {res === 'won' ? <p className="cg__line">🏆 תפסתם! כך נראה הזוכה. בקופסה מחכה לו פרס.</p>
            : kind === 'fruit' ? (
              <FruitCut emoji="🍉" onCut={() => setTimeout(() => setRes('won'), 1100)} />
            ) : (
              <div className="cg__live"><button type="button" className="cg__btn" onClick={() => setRes('won')}>🎯 לחצו עכשיו!</button><p className="cg__hint">הראשון שלוחץ זוכה בקופסה</p></div>
            )}
        </section>
        <div className="cg-modal__actions"><Btn variant="ghost" onClick={again}>שוב</Btn><Btn onClick={onClose}>סגירה</Btn></div>
      </div>
    </div>
  )
}
