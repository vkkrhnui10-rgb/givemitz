/**
 * One day of good deeds (#/for/good-deeds-day), in the colours of the day. The visitor's own numbers move the real screens; the button opens a 24-hour campaign in the wizard.
 */
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { ONE_DAY } from '../../config/oneDay'
import { audienceBySlug } from '../../content/audiences'
import type { OrgKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import { Faq, Final, How, Ink, PlacesNav, fmt, waTo } from '../places/shared'
import { Stage } from '../places/Stage'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'

type Who = 'school' | 'youth' | 'city' | 'org'
const WHO: { id: Who; t: string; kind: OrgKind; name: string }[] = [
  { id: 'school', t: 'בית ספר', kind: 'school', name: 'יום המעשים הטובים בבית הספר' },
  { id: 'youth', t: 'תנועת נוער', kind: 'youth', name: 'יום המעשים הטובים בסניף' },
  { id: 'city', t: 'עירייה', kind: 'community', name: 'יום המעשים הטובים בעיר' },
  { id: 'org', t: 'ארגון או עמותה', kind: 'nonprofit', name: 'יום המעשים הטובים אצלנו' },
]
const prep: [string, string][] = [
  ['שבועיים לפני', 'פותחים את היום אצלנו ובוחרים משימות. יש סט מוכן, ואפשר להוסיף משלכם.'],
  ['שבוע לפני', 'מחלקים לכיתות, שבטים או צוותים, ומזמינים את מי שיאשר דיווחים.'],
  ['יום לפני', 'שולחים את המודעה המוכנה עם הקישור וה־QR.'],
  ['באותו בוקר', 'לוחצים על הפעלה. מכאן היום סופר את עצמו.'],
]

const TEAMS: Record<Who, string[]> = { school: ['כיתות ו׳', 'כיתות ה׳', 'כיתות ד׳', 'כיתות ג׳'], youth: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'], city: ['בתי ספר', 'תנועות נוער', 'קהילות', 'עמותות'], org: ['צפון', 'מרכז', 'דרום', 'ירושלים'] }

export function GoodDeedsDayPage() {
  const page = audienceBySlug('good-deeds-day')!
  const [who, setWho] = useState<Who>('school')
  const [ppl, setPpl] = useState(300)
  const [each, setEach] = useState(4)
  const w = WHO.find((x) => x.id === who)!
  const total = ppl * each, now = Math.round(total * 0.78)
  const open = () => seedWizard({ orgKind: w.kind, name: w.name, focus: 'goodday', hours: 24, competition: who === 'org' ? 'none' : 'group' })
  const ask = waTo(`היי, אנחנו ${w.t} ורוצים לעשות יום מעשים טובים. בערך ${fmt(ppl)} משתתפים. כמה זה עולה?`)
  const whoRow = <div className="pl-tabs" role="group" aria-label="מי אתם">{WHO.map((x) => <button key={x.id} type="button" aria-pressed={who === x.id} onClick={() => setWho(x.id)}>{x.t}</button>)}</div>

  return (
    <LaunchShell title={page.title} cta="יום כזה אצלנו" ctaHref={ask} skin="pl--day">
      <PlacesNav here="day" />
      <section className="pl-hero" aria-labelledby="gd-t">
        <div className="container">
          <h1 id="gd-t" className="pl-hero__t">יום אחד.<b>כמה <em>טוב</em> נכנס בו?</b></h1>
          <p className="pl-hero__p">קמפיין ליום המעשים הטובים, או לכל יום שתבחרו. כולם עושים, מדווחים ורואים את המספר עולה. הזיזו וראו מה זה עושה למסך.</p>
          {whoRow}
          <div className="day-calc">
            <label><span>כמה אתם?</span><b className="num">{fmt(ppl)}</b><input type="range" min={20} max={2000} step={10} value={ppl} onChange={(e) => setPpl(Number(e.target.value))} /></label>
            <label><span>כמה מעשים לכל אחד?</span><b className="num">{each}</b><input type="range" min={1} max={10} value={each} onChange={(e) => setEach(Number(e.target.value))} /></label>
            <Button href={brand.startHref} variant="primary" size="lg" onClick={open}>פתחו יום כזה</Button>
          </div>
        </div>
        <Stage page={{ name: 'יום המעשים הטובים', description: 'יום אחד. כל אחד מוסיף מעשה, וכולנו רואים את המספר עולה.', template: 'goodday', coverUrl: '', logoUrl: '', groupNames: TEAMS[who], goalValue: now, goal: { label: 'מעשים טובים', target: total }, plain: true }} />
      </section>

      <Ink id="gd-h"><How id="gd-h" what="לכל ארגון נפתח אתר ליום אחד. כל מי שעשה משהו טוב לוחץ ומדווח, המספר עולה מול כולם, ובסוף היום יש מספר אחד שכולם גאים בו." who="כולם" head="הרכזים" /></Ink>

      <section className="pl-sec wow--paper" aria-labelledby="gd-w"><div className="container"><Wow id="gd-w" group="כל קבוצה" /></div></section>

      <section className="pl-sec" aria-labelledby="gd-a">
        <div className="container pl-split">
          <h2 id="gd-a" className="h2 rv">ולמחרת בבוקר,<b>ההודעה שכולם מעבירים.</b></h2>
          <div className="pl-msg"><small>הודעה לדוגמה</small><b>אתמול עשינו יחד 3,412 מעשים טובים.</b><p>ביקורים, ארוחות, חיוכים, שיעורי בית עם אח קטן. תודה לכל מי שהוסיף אחד.</p></div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-p">
        <div className="container">
          <h2 id="gd-p" className="h2 rv">מה צריך להכין?<b>פחות ממה שנדמה.</b></h2>
          <ol className="pl-steps">{prep.map(([t, d], i) => <li key={t}><b className="num">{String(i + 1).padStart(2, '0')}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-c">
        <div className="container">
          <h2 id="gd-c" className="h2 rv">יום אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n">{ONE_DAY ? <><b className="num">₪{fmt(ONE_DAY.price)}</b><p>ליום שלם, עד <span className="num">{fmt(ONE_DAY.participants)}</span> משתתפים. בלי מנוי.</p></> : <><strong>מחיר ליום, לפי הגודל שלכם</strong><p>משלמים על היום עצמו. בלי מנוי ובלי חיוב שחוזר.</p></>}<Button href={ask} variant="primary" size="lg">{ONE_DAY ? 'להזמין את היום' : `מחיר ל־${fmt(ppl)} משתתפים`}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{['דף משלכם עם ספירה חיה', 'משימות מוכנות, קופסאות הפתעה וחידון חי', 'מסך גדול למסדרון, לאולם או לכיכר', 'קישור ו־QR לכל קבוצה', 'מודעות והודעות מוכנות', 'סיכום ותעודות למחרת'].map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul></div>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={page.faqs} />
      <Final t="יום אחד" b="שיזכרו אצלכם." p="אפשר להתחיל בחינם עם הצוות, עד 10 משתתפים ל־72 שעות, ולהרחיב לכולם כשמוכנים.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו יום כזה</Button>
        <a className="final__link" href={ask}>כמה זה עולה לנו?</a>
        <p className="final__fine">יום המעשים הטובים הוא יוזמה של עמותת רוח טובה. GiveMitz היא מערכת עצמאית שעוזרת לארגונים לנהל את היום אצלם.</p>
      </Final>
    </LaunchShell>
  )
}
