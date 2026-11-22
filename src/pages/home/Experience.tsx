import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import './experience.css'

export function Experience() {
  return (
    <section className="xp" id="experience" aria-labelledby="xp-title">
      <div className="container xp__wrap">
        <h2 id="xp-title" className="h2 rv">
          לא עוד טופס משימות.
          <b>מבצע שכולם רוצים להשתתף בו.</b>
        </h2>
        <div className="xp__cols">
          <p className="xp__p rv" style={{ ['--i' as string]: 1 }}>
            תארו לעצמכם מבצע שבו כל משימה שהושלמה מקדמת את כולם לעבר מטרה גדולה. השעון מתקתק, הקבוצות מתקדמות, הדירוגים משתנים, משימות חדשות נפתחות והפתעות מחכות למשתתפים.
          </p>
          <p className="xp__p rv" style={{ ['--i' as string]: 2 }}>
            כל אחד רואה איך המעשה שלו הופך לחלק ממשהו גדול יותר. <strong>כי כשעשייה טובה הופכת לחוויה, הרבה יותר אנשים רוצים לקחת חלק.</strong>
          </p>
        </div>
        <div className="rv" style={{ ['--i' as string]: 3 }}>
          <Button href="#examples" size="lg" icon={<ArrowLeft />}>
            הציצו בקמפיין לדוגמה
          </Button>
        </div>
      </div>
    </section>
  )
}
