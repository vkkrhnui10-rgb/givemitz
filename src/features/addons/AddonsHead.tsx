/** Top of the add-ons center: big optional activities (today: GiveMitz Live) with what they give, and one switch. */
import { Gamepad2 } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { Badge, Btn, Toggle } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { quizFor } from '../../api/quiz'
import { setAddon, useAddons } from './addons'
import './addons.css'
import { useReportAddon } from './report'

export function AddonsHead({ c }: { c: Campaign }) {
  const on = useAddons(c.id).includes('live-quiz')
  const available = !!quizFor(c)
  useReportAddon(available ? { key: 'live-quiz', on, status: on ? 'מופיע בתפריט הניהול' : undefined } : null)
  return (
    <section className="ad" aria-labelledby="ad-h">
      <h2 id="ad-h" className="ft__h">פעילויות נוספות</h2>
      <article className={`ad__card${on ? ' is-on' : ''}`}>
        <span className="ad__ico" aria-hidden="true"><Gamepad2 /></span>
        <div className="ad__body">
          <div className="ad__top"><h3>חידונים חיים</h3>{available ? <Badge tone="spark">כלול בחבילה</Badge> : <Badge>עוד לא מחובר בשרת</Badge>}</div>
          <p>שעשועון חי מרחוק: המשתתפים עונים מהטלפון, שומעים אתכם במיקרופון, ורואים טבלת מובילים ופודיום. מתאים לכיתה, לסניף ולקהילה, גם כשאי אפשר להיפגש.</p>
          <ul className="ad__gain"><li>✓ בלי זום ובלי הרשמה נוספת: משתתפי הקמפיין נכנסים בקישור</li><li>✓ הנקודות נכנסות לקמפיין, פעם אחת, לפי מה שתקבעו</li><li>✓ מסך הקרנה לאולם, וכפתור השהיה לזמן אזעקה</li></ul>
          <div className="ad__acts">
            <Toggle checked={on} onChange={(v) => setAddon(c.id, 'live-quiz', v)} label={on ? 'מופיע בתפריט הניהול' : 'להוסיף לתפריט הניהול'} disabled={!available} />
            {available && <Btn size="sm" variant={on ? 'dark' : 'ghost'} href={link.dashboard(c.id, 'quiz')}>לחידונים</Btn>}
          </div>
          <small className="ad__note">כיבוי רק מסתיר את הכלי מהתפריט. חידונים, תוצאות ונקודות שכבר ניתנו נשמרים.</small>
        </div>
      </article>
    </section>
  )
}
