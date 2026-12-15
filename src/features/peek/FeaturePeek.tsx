/**
 * "איך זה נראה בדף": opens a window on the same page with an example of what participants will see for this add-on.
 * It does not depend on the campaign's data (no tasks, no announcement, no profile needed): example names, clearly labelled.
 */
import { useState, type ReactNode } from 'react'
import { Modal } from '../../components/ui/kit'
import { AvatarsOn, NameAvatar } from '../quiz/avatars'
import { WheelSvg } from '../wheel/Wheel'
import { DEFAULT_SLICES } from '../wheel/wheelStore'
import './peek.css'

export type PeekId =
  | 'avatars' | 'daily-challenge' | 'surprise-button' | 'flash' | 'quiz' | 'achievements' | 'milestones' | 'streak' | 'goals'
  | 'hall-of-fame' | 'announcements' | 'group-alerts' | 'prizes' | 'tehillim' | 'wheel' | 'raffle'

const TITLE: Record<PeekId, string> = {
  avatars: 'דמויות ליד השמות', 'daily-challenge': 'אתגר יומי', 'surprise-button': 'כפתור הפתעה יומי', flash: 'משימות בזק', quiz: 'חידונים במשימות',
  achievements: 'הישגים ותגים', milestones: 'אבני דרך', streak: 'רצף יומי', goals: 'יעדים אישיים', 'hall-of-fame': 'היכל תהילה', announcements: 'הודעות מנהל',
  'group-alerts': 'התראות על קבוצות', prizes: 'פרסים', tehillim: 'מבצע תהילים', wheel: 'גלגל מזל יומי', raffle: 'הגרלה יומית',
}
const NOTE: Record<PeekId, string> = {
  avatars: 'ליד כל שם בדירוג ובפעילות מופיעה דמות חמודה במקום אות.',
  'daily-challenge': 'כרטיס בולט בראש הדף, עם שעון עד סוף היום. מתחלף כל יום.',
  'surprise-button': 'כפתור קטן ליד המשימות. לחיצה אחת ביום מגלה הפתעה.',
  flash: 'משימה עם תגית בזק ושעון. כשהזמן נגמר היא נסגרת לבד.',
  quiz: 'משימה שהיא שאלה. עונים פעם אחת, ותשובה נכונה מקבלת נקודות.',
  achievements: 'באזור האישי של כל משתתף: תגים שנפתחים כשמגיעים להישג.',
  milestones: 'פס התקדמות של כל הקמפיין, עם חגיגה בכל אבן דרך.',
  streak: 'באזור האישי: כמה ימים ברצף המשתתף עשה משהו.',
  goals: 'כל משתתף בוחר לעצמו יעד ורואה כמה נשאר.',
  'hall-of-fame': 'פס כבוד למוביל/ה, בראש הדף.',
  announcements: 'הודעה שלכם מופיעה בראש הדף לכולם.',
  'group-alerts': 'הודעה קופצת כשקבוצה עוקפת קבוצה אחרת.',
  prizes: 'רשימת הפרסים, כדי שכולם יידעו על מה מתחרים.',
  tehillim: 'כל אחד מקבל פרק פנוי, קורא ומסמן. רואים כמה ספרים הושלמו.',
  wheel: 'סיבוב אחד ביום לכל משתתף. השרת בוחר את התוצאה.',
  raffle: 'כל משתתף רואה כמה כרטיסים יש לו היום ומה הסיכוי שלו.',
}

/** the small link in an add-on card */
export function PeekButton({ id }: { id: PeekId }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="ft__peek" onClick={() => setOpen(true)}>👁 איך זה נראה בדף</button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={TITLE[id]} sub={NOTE[id]} width={420}>
          <div className="pk__phone" aria-label="דוגמה לתצוגה בטלפון של משתתף">
            <span className="pk__tag">דוגמה · שמות להמחשה</span>
            <AvatarsOn.Provider value><div className="pk__screen">{EXAMPLE[id]()}</div></AvatarsOn.Provider>
          </div>
        </Modal>
      )}
    </>
  )
}

const Card = ({ title, children, tone }: { title: ReactNode; children: ReactNode; tone?: 'sun' | 'sky' | 'coral' | 'spark' }) => (
  <section className={`pk__card${tone ? ` pk__card--${tone}` : ''}`}><h4>{title}</h4>{children}</section>
)
const Row = ({ name, right, sub }: { name: string; right: ReactNode; sub?: string }) => (
  <li className="pk__row"><NameAvatar name={name} size={30} /><span><b>{name}</b>{sub && <small>{sub}</small>}</span><em className="num">{right}</em></li>
)
const Bar = ({ v, max }: { v: number; max: number }) => <div className="pk__bar" role="img" aria-label={`${v} מתוך ${max}`}><i style={{ width: `${Math.round((100 * v) / max)}%` }} /></div>

const EXAMPLE: Record<PeekId, () => ReactNode> = {
  avatars: () => (
    <Card title="🏆 המובילים">
      <ol className="pk__list"><Row name="נועה" right="340" sub="ארזים" /><Row name="איתי" right="295" sub="אלונים" /><Row name="שירה" right="260" sub="ארזים" /><Row name="דוד" right="210" sub="תמרים" /></ol>
    </Card>
  ),
  'daily-challenge': () => (
    <Card tone="sun" title="⚡ האתגר של היום">
      <p className="pk__big">להתקשר לסבא וסבתא ולשאול מה שלומם</p>
      <p className="pk__meta"><span className="pk__chip">+20 נקודות</span><span className="num">נשארו 6:12:40</span></p>
      <span className="pk__btn">עשיתי! ✓</span>
    </Card>
  ),
  'surprise-button': () => (
    <>
      <div className="pk__head"><b>מה עושים היום?</b><span className="pk__btn pk__btn--sm">🎁 הפתעה יומית</span></div>
      <Card tone="spark" title="🎉 ההפתעה של היום"><p className="pk__big">קיבלת 5 נקודות בונוס!</p><p className="pk__meta">מחר יש הפתעה חדשה.</p></Card>
    </>
  ),
  flash: () => (
    <Card title="מה עושים היום?">
      <ul className="pk__tasks">
        <li><span><b>לעזור בהכנת ארוחת ערב</b><small><span className="pk__chip pk__chip--coral">⚡ בזק · עוד 42 דק׳</span> נקודות כפולות</small></span><em className="num">+30</em></li>
        <li><span><b>לקרוא פרק תהילים</b><small>נספר מיד</small></span><em className="num">+10</em></li>
      </ul>
    </Card>
  ),
  quiz: () => (
    <Card tone="sky" title="💡 שאלת חידון">
      <p className="pk__big">כמה נרות מדליקים בסך הכול בשמונת ימי חנוכה (בלי השמש)?</p>
      <div className="pk__opts"><span>8</span><span className="is-on">36</span><span>44</span><span>28</span></div>
      <p className="pk__meta">תשובה אחת · נכונה = +15 נקודות</p>
    </Card>
  ),
  achievements: () => (
    <Card title="🏅 ההישגים שלי">
      <div className="pk__badges"><span>🌱<small>מעשה ראשון</small></span><span>🔥<small>3 ימים ברצף</small></span><span>⭐<small>100 נקודות</small></span><span className="is-off">🏆<small>250 נקודות</small></span></div>
    </Card>
  ),
  milestones: () => (
    <Card title="🎯 אבני דרך של כל הקמפיין">
      <p className="pk__big num">312 מעשים טובים</p><Bar v={312} max={500} />
      <div className="pk__steps"><span className="is-on">✓ 100</span><span className="is-on">✓ 250</span><span>500 🎁</span></div>
      <p className="pk__meta">עוד 188 עד ארוחת פיצה לכולם</p>
    </Card>
  ),
  streak: () => (
    <Card tone="coral" title="🔥 4 ימים ברצף">
      <div className="pk__days">{['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map((d, i) => <span key={d} className={i < 4 ? 'is-on' : ''}>{d}</span>)}</div>
      <p className="pk__meta">עוד מעשה אחד היום, והרצף ממשיך.</p>
    </Card>
  ),
  goals: () => (
    <Card title="🎯 היעד שלי">
      <p className="pk__big num">60 מתוך 100 נקודות</p><Bar v={60} max={100} />
      <p className="pk__meta">עוד 40 נקודות ליעד שבחרת</p>
    </Card>
  ),
  'hall-of-fame': () => (
    <div className="pk__fame"><span>🏆</span><div><small>היכל התהילה</small><b>נועה</b><p>מובילה עם <span className="num">340</span> נקודות</p></div></div>
  ),
  announcements: () => (
    <div className="pk__ann"><span>📣</span><div><small>הודעה מהמארגנים</small><p>מחר ב-18:00 חלוקת פרסים באולם. מביאים חבר!</p></div></div>
  ),
  'group-alerts': () => (
    <>
      <div className="pk__toast" role="status">🌲 קבוצת <b>ארזים</b> עקפה את <b>אלונים</b>!</div>
      <Card title="מצב הקבוצות"><ol className="pk__list"><Row name="ארזים" right="1,240" /><Row name="אלונים" right="1,215" /><Row name="תמרים" right="980" /></ol></Card>
    </>
  ),
  prizes: () => (
    <Card tone="sun" title="🎁 הפרסים">
      <ul className="pk__prizes"><li><b>🥇 מקום ראשון</b><small>טיול לכל הקבוצה</small></li><li><b>🥈 מקום שני</b><small>ארוחת פיצה</small></li><li><b>🥉 מקום שלישי</b><small>שובר לחנות ספרים</small></li></ul>
    </Card>
  ),
  tehillim: () => (
    <Card tone="sky" title="📖 מבצע תהילים">
      <p className="pk__big num">ספר 2 · נקראו 96 מתוך 150</p><Bar v={96} max={150} />
      <div className="pk__grid">{Array.from({ length: 30 }, (_, i) => <i key={i} className={i % 3 === 2 ? '' : i % 7 === 0 ? 'is-mid' : 'is-on'} />)}</div>
      <span className="pk__btn">קבלו פרק לקריאה</span>
      <p className="pk__meta">1 ספר שלם כבר הושלם</p>
    </Card>
  ),
  wheel: () => (
    <Card title="🎡 גלגל המזל היומי">
      <div className="pk__wheel"><WheelSvg slices={DEFAULT_SLICES} turn={0} /></div>
      <span className="pk__btn">סיבוב אחד להיום</span>
      <ul className="pk__last"><li><b>נועה</b> · 10 נקודות</li><li><b>איתי</b> · מילה טובה</li></ul>
    </Card>
  ),
  raffle: () => (
    <Card tone="spark" title="🎟️ הגרלה יומית">
      <p className="pk__big">יש לך היום 3 כרטיסים, סיכוי של 12%</p>
      <p className="pk__meta">ההגרלה היום ב-20:00</p>
      <ul className="pk__last"><li>🎉 אתמול זכתה <b>שירה</b></li><li>🎉 שלשום זכה <b>דוד</b></li></ul>
    </Card>
  ),
}
