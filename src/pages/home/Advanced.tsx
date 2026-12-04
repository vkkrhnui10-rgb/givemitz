import { Gift, Trophy, Zap, HelpCircle, Medal, Tv, Download, BellRing, Palette, Users, CheckCheck, CalendarDays } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './advanced.css'

const items = [
  { t: 'הגרלות', i: Gift, c: 'coral', tag: 'בקרוב' },
  { t: 'תחרות שבטים', i: Trophy, c: 'sun' },
  { t: 'משימות בזק', i: Zap, c: 'spark' },
  { t: 'חידות ושאלות', i: HelpCircle, c: 'sky' },
  { t: 'הישגים ותגים', i: Medal, c: 'sun' },
  { t: 'מסך גדול לאירוע', i: Tv, c: 'coral', tag: 'חדש' },
  { t: 'צוות ומדריכי קבוצות', i: Users, c: 'spark', tag: 'חדש' },
  { t: 'אישור דיווחים', i: CheckCheck, c: 'sky' },
  { t: 'הודעות ותזכורות', i: BellRing, c: 'coral', tag: 'בקרוב' },
  { t: 'עיצוב אישי', i: Palette, c: 'sun' },
  { t: 'לוח זמנים וספירה לאחור', i: CalendarDays, c: 'spark' },
  { t: 'ייצוא לאקסל', i: Download, c: 'sky' },
] as const

export function Advanced() {
  return (
    <section className="adv" aria-labelledby="adv-title">
      <div className="container">
        <h2 id="adv-title" className="h2 rv">
          ועוד הרבה <b>כלים שעושים כיף</b>
        </h2>
        <ul className="adv__grid">
          {items.map(({ t, i: Icon, c, ...rest }, k) => (
            <li key={t} className="adv__card rv" style={{ ['--i' as string]: k % 4, ['--c' as string]: `var(--${c})` }}>
              {'tag' in rest && <span className="adv__tag">{rest.tag}</span>}
              <span className="adv__ico" aria-hidden="true"><Icon /></span>
              <span className="adv__t">{t}</span>
            </li>
          ))}
        </ul>
        <div className="adv__cta rv">
          <Button href={brand.startHref} size="lg">פתחו את הקמפיין שלכם בחינם</Button>
        </div>
      </div>
    </section>
  )
}
