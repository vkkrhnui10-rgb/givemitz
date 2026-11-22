import { useState } from 'react'
import { BookOpen, HandHeart, ListChecks, Trophy } from 'lucide-react'
import './activities.css'

const items = [
  {
    id: 'good-deeds',
    title: 'מעשים טובים',
    en: 'Good deeds',
    color: 'sun',
    icon: HandHeart,
    text: 'יעד משותף של חסד שכל אחד מקדם. כל מעשה נספר, וכל משתתף רואה איך הוא מזיז את הקהילה.',
    tags: ['ביקור קשישים', 'איסוף מזון', 'עזרה לשכנים'],
  },
  {
    id: 'competition',
    title: 'תחרות קבוצות',
    en: 'Competition',
    color: 'sky',
    icon: Trophy,
    text: 'קבוצות עם שמות שאתם בוחרים, טבלת דירוג חיה וניקוד שמתעדכן מול העיניים.',
    tags: ['כיתות', 'שבטים', 'מחלקות'],
  },
  {
    id: 'tasks',
    title: 'משימות ואתגרים',
    en: 'Tasks',
    color: 'coral',
    icon: ListChecks,
    text: 'משימות יומיות, אישיות או קבוצתיות. המשתתפים מדווחים מהנייד, ואתם מאשרים בלחיצה.',
    tags: ['אתגר יומי', 'משימה אישית', 'בונוס הפתעה'],
  },
  {
    id: 'learning',
    title: 'לימוד והתמדה',
    en: 'Learning',
    color: 'spark',
    icon: BookOpen,
    text: 'אתגרי לימוד, קריאה או התמדה עם מונה רצף, יעדים אישיים והיכל תהילה בסוף.',
    tags: ['רצף ימים', 'יעד אישי', 'היכל תהילה'],
  },
] as const

export function Activities() {
  const [active, setActive] = useState(0)
  return (
    <section className="acts on-ink" id="activities" aria-labelledby="acts-title">
      <div className="container">
        <div className="acts__head">
          <h2 id="acts-title" className="h2 rv">
            כל סוג של פעילות,
            <b>
              קמפיין <span className="spark">אחד.</span>
            </b>
          </h2>
          <p className="acts__lead rv" style={{ ['--i' as string]: 1 }}>
            בוחרים מה מריצים, ומשלבים כמה שרוצים. הקמפיין מתאים את עצמו: מונים, דירוגים, משימות ופרסים נבנים לפי הבחירה שלכם.
          </p>
        </div>

        <div className="acts__row rv" style={{ ['--i' as string]: 2 }}>
          {items.map((it, i) => {
            const Icon = it.icon
            const on = active === i
            return (
              <article
                key={it.id}
                className={`act act--${it.color} ${on ? 'is-on' : ''}`}
                onMouseEnter={() => setActive(i)}
              >
                <button className="act__hit" aria-expanded={on} aria-controls={`act-${it.id}`} onClick={() => setActive(i)} onFocus={() => setActive(i)}>
                  <span className="sr-only">{it.title}</span>
                </button>
                <span className="act__icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="act__vert" aria-hidden="true">
                  {it.title}
                </span>
                <div className="act__open" id={`act-${it.id}`}>
                  <span className="act__num num">0{i + 1}</span>
                  <h3 className="act__title">{it.title}</h3>
                  <p className="act__text">{it.text}</p>
                  <ul className="act__tags">
                    {it.tags.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
