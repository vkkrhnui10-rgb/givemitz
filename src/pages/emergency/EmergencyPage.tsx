/**
 * #/emergency: the switch. Writing the war's name and pressing shows the whole site in emergency mode, first in this browser only;
 * publishing to everybody is the platform operator's, and the server checks it.
 */
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { api } from '../../api'
import { canPublish, published, setPreview, useEmergency } from '../../lib/emergency'
import './switch.css'

const PAGES: [string, string][] = [['#/', 'דף הבית'], ['#/branches', 'סניפים'], ['#/schools', 'בתי ספר'], ['#/schools/remote', 'למידה מרחוק'], ['#/for/municipalities', 'עיריות'], ['#/for/good-deeds-day', 'יום המעשים הטובים']]

export function EmergencyPage() {
  const war = useEmergency()
  const [name, setName] = useState(war)
  const [note, setNote] = useState('')
  const all = async (value: string) => {
    setNote('שולחים…')
    try {
      await api.control.setEmergency!(value)
      published(value)
      setNote(value ? 'מצב חירום פעיל לכל המבקרים.' : 'מצב חירום כבוי לכולם.')
    } catch { setNote('ההפעלה לא אושרה. צריך להתחבר בחשבון המפעיל ולעבור אימות דו-שלבי בדף הבקרה (#/control).') }
  }
  return (
    <main id="main" className="esw">
      <Logo />
      <h1>מצב חירום</h1>
      <p>כותבים את שם המלחמה, וכל הדפים עוברים לדבר על התגייסות, תהילים ומעשים טובים.</p>
      <label>שם המלחמה<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="לדוגמה: מלחמת התקומה" autoComplete="off" /></label>
      <div className="esw__row">
        <Button variant="dark" size="lg" onClick={() => { if (!name.trim()) return setNote('כתבו קודם את שם המלחמה.'); setPreview(name); setNote('מוצג עכשיו אצלכם בלבד.') }}>להראות אצלי</Button>
        {war && <Button variant="ghost" size="lg" onClick={() => { setPreview(''); setNote('התצוגה כובתה.') }}>לכבות את התצוגה</Button>}
      </div>
      {canPublish()
        ? <div className="esw__row"><Button variant="primary" size="lg" onClick={() => { if (name.trim()) void all(name); else setNote('כתבו קודם את שם המלחמה.') }}>להפעיל לכולם</Button><Button variant="ghost" size="lg" onClick={() => void all('')}>לכבות לכולם</Button></div>
        : <p className="esw__n">ההפעלה לכל המבקרים עוד לא מחוברת למסד. בינתיים אפשר לראות כאן איך זה נראה.</p>}
      <p role="status" className="esw__n">{note}</p>
      {war && <ul>{PAGES.map(([h, t]) => <li key={h}><a href={h}>{t}</a></li>)}</ul>}
    </main>
  )
}
