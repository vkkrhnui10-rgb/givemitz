import { Check } from 'lucide-react'
import dash from '../../assets/img/real/dash.webp'
import './dashboard.css'

const sides = [
  ['מצד המשתתפים', ['מקבלים קישור, נכנסים ומתחילים להשתתף, בלי הרשמה מסובכת ובלי להתקין אפליקציה.', 'בוחרים משימה, ממלאים דיווח קצר, בוחרים פרופיל ורואים את ההתקדמות האישית והמשותפת.', 'פותחים קופסאות, עונים בחידון ורואים איפה הקבוצה שלהם עומדת.']],
  ['מצד המנהלים', ['רואים מי השתתף, אילו משימות בוצעו, מה ממתין לאישור וכיצד הקמפיין מתקדם.', 'מוסיפים משימות, מנהלים קבוצות, משנים הגדרות ומפעילים הפתעות, הכול מממשק אחד, גם מהטלפון.', 'מקבלים מודעות והודעות לוואטסאפ מוכנות, עם המספרים של היום.']],
] as const

export function DashboardTeaser() {
  return (
    <section className="dash" id="dashboard" aria-labelledby="dash-title">
      <div className="seal" aria-hidden="true">
        <svg viewBox="0 0 120 120" className="seal__ring">
          <defs><path id="sealpath" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0" /></defs>
          <text textLength="270" lengthAdjust="spacing"><textPath href="#sealpath">קמפיינים של מצוות · לימוד · התנדבות · עשיית טוב ·</textPath></text>
        </svg>
        <span className="seal__g">g</span>
      </div>
      <div className="container">
        <div className="dash__head">
          <h2 id="dash-title" className="h2 rv">
            פשוט למשתתפים.
            <b>חכם למנהלים.</b>
          </h2>
          <p className="lead rv" style={{ ['--i' as string]: 1 }}>
            הם רואים את המבצע. אתם רואים את התמונה הגדולה.
          </p>
        </div>
        <figure className="dash__pic"><img src={dash} width={1280} height={800} loading="lazy" decoding="async" alt="הדשבורד של קמפיין לדוגמה: דיווחים שמחכים לאישור, משתתפים, נקודות ופעילות השבוע" /></figure>
        <div className="dash__sides">
          {sides.map(([h, ps], i) => (
            <div key={h} className="dash__side rv" style={{ ['--i' as string]: i }}>
              <h3>{h}</h3>
              {ps.map((p) => (
                <p key={p}>
                  <span className="dash__tick"><Check aria-hidden="true" /></span>
                  {p}
                </p>
              ))}
            </div>
          ))}
        </div>
        <p className="dash__foot rv">אתם מתמקדים באנשים. המערכת עוזרת לנהל את המבצע.</p>
      </div>
    </section>
  )
}
