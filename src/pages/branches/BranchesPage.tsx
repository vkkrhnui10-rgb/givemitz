/**
 * For youth movement branches. The visitor types the name of the branch and its tribes, sees them on the real screens, and the
 * button opens the wizard with all of it filled in.
 */
import { pageTitle } from '../../content/pages'
import { useEmergency } from '../../lib/emergency'
import { WAR_HERO, WAR_WHEN, warLook } from '../../content/emergency'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { seedWizard } from '../../lib/seedWizard'
import photo from '../../assets/img/ariel-photo.webp'
import { LaunchShell } from '../launch/LaunchShell'
import { Faq, Final, How, Ink, waTo } from '../places/shared'
import { HeroSide } from '../places/HeroSide'
import { Wow } from '../places/Wow'
import { Praise, When } from '../places/Extras'
import { MessagesPhone } from './MessagesPhone'
import { ShirtPull } from './ShirtPull'
import './branches-hero.css'

const faqs: [string, string][] = [
  ['החניכים צריכים להוריד אפליקציה?', 'לא. נכנסים מקישור, בוחרים שם ושבט ומתחילים. בלי מייל, בלי טלפון ובלי סיסמה.'],
  ['ומה עם חניך בלי טלפון?', 'כמה חניכים יכולים לדווח מאותו מכשיר, כל אחד בפרופיל שלו. גם הורים יכולים לדווח בשם הילדים.'],
  ['מי מוודא שהדיווחים אמיתיים?', 'אתם. בוחרים אילו משימות נספרות מיד ואילו מחכות לאישור של המדריך.'],
  ['אפשר בלי תחרות?', 'כן. אפשר להציב יעד אחד לכל הסניף, שכולם מתקדמים אליו יחד בלי דירוג.'],
  ['זה מתאים גם לסניף קטן?', 'כן. גם שני שבטים מספיקים כדי שיהיה מעניין, ואפשר גם יעד משותף בלי שבטים.'],
  ['אפשר עזרה בהקמה?', 'כן. כתבו לנו בוואטסאפ ונעבור על זה יחד.'],
]

export function BranchesPage() {
  const [name, setName] = useState('')
  const [tribes] = useState(['נבטים', 'ניצנים', 'מעלות', 'מעפילים'])
  const plan = planById('regular')
  const branch = name.trim()
  const war = useEmergency()
  const open = () => seedWizard({ orgKind: 'youth', name: war ? `${branch || 'הסניף'} לניצחון` : branch ? `המבצע של סניף ${branch}` : '', groups: tribes, competition: 'group' })
  const go = branch ? `פתחו את המבצע של ${branch}` : 'פתחו קמפיין בחינם'

  return (
    <LaunchShell title={pageTitle('branches')} >
      <section className="bh spl" aria-labelledby="br-t">
        <div className="container">
        <div className="spl__t">
          <p className="bh__tag">{war || 'קמפיין גיוס מעשים טובים!!'}</p>
          <h1 id="br-t">{war ? WAR_HERO.branches.a : 'המבצע שהסניף שלכם'}<b>{war ? WAR_HERO.branches.b : 'לא ישכח'}</b></h1>
          <p>{war ? WAR_HERO.branches.p : 'במקום כסף מגייסים תהילים, לימוד ומעשים טובים. שבט מול שבט.'}</p>
          <div className="pl-try"><input value={name} maxLength={22} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לסניף שלכם?" aria-label="שם הסניף" autoComplete="off" /><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>פתחו מבצע בחינם</Button></div>
          <ul className="pl-sure"><li><Check aria-hidden="true" />בחינם עד 10 משתתפים</li><li><Check aria-hidden="true" />בלי אפליקציה</li><li><Check aria-hidden="true" />מוכן בדקות</li></ul>
        </div>
        <HeroSide look={war ? { ...warLook(branch ? `סניף ${branch} לניצחון` : 'הסניף פועל לניצחון', war), groupNames: tribes.map((t, i) => t.trim() || `שבט ${i + 1}`) } : { name: branch ? `סניף ${branch}` : 'המבצע של הסניף', description: 'כל פרק, כל לימוד וכל מעשה טוב מקדמים את השבט.', groupNames: tribes.map((t, i) => t.trim() || `שבט ${i + 1}`), goalValue: 1960, goal: { label: 'מעשים טובים', target: 3000, bonus: 4000 }, plain: true }} />
        </div>
      </section>

      <Ink id="br-h"><How id="br-h" what="הקומונרית פותחת אתר למבצע של הסניף. החניכים מדווחים מה עשו, כל דיווח מוסיף נקודות לשבט, וכל הסניף רואה מי מוביל וכמה עשינו ביחד." who="החניכים" head="המדריכים" /></Ink>

      <section className="br-story" aria-labelledby="br-s">
        <img src={photo} width={1000} height={444} alt="חניכי סניף אריאל קריית מלאכי בחולצות כחולות, מרימים ידיים במגרש הכדורסל" loading="lazy" decoding="async" />
        <div className="container">
          <p className="br-story__n"><b className="num">21,300</b><span>פרקי תהילים. שישה שבטים. כארבעה ימים.</span></p>
          <div>
            <h2 id="br-s" className="h2 rv">זה התחיל בסניף אחד<b>שלא יכול היה להיפגש.</b></h2>
            <p className="is-t">במבצע עם כלביא, כשאי אפשר היה לקיים פעילות רגילה, קם בסניף אריאל קריית מלאכי ״מבצע סיירת עם כלביא״: תהילים, מעשים טובים, חידות וכפתורי הפתעה, ותחרות בין ששת השבטים. מהמבצע הזה נולדה GiveMitz.</p>
          </div>
        </div>
      </section>

      <Praise />

      <When id="br-when" items={war ? WAR_WHEN : [
        ['בחודש ארגון', 'כל הסניף כבר בתחרות, ועכשיו גם המעשים הטובים נספרים.'],
        ['לפני חג', 'שבוע או שבועיים של אווירה, עם יעד שמגיעים אליו יחד.'],
        ['בחופש', 'כשאין בית ספר ואין שגרה, יש לחניכים סיבה להיכנס כל יום.'],
        ['בזמן מלחמה', 'תהילים ומעשים טובים לחיזוק העם ולהצלחה במלחמה. כל אחד מהבית, וזה מצטבר.'],
        ['לזכר או לרפואה', 'מעשים טובים, תהילים ולימוד לשם אדם יקר, עם מספר שגדל מול העיניים.'],
        ['בפתיחת שנה', 'דרך להכניס את השבטים החדשים לעניינים כבר בשבוע הראשון.'],
      ]} />

      <section className="pl-sec" aria-labelledby="br-w"><div className="container"><Wow id="br-w" group="השבט" first={['race', 'box']} /></div></section>

      <section className="pl-white" aria-labelledby="br-m">
        <div className="container">
          <h2 id="br-m" className="h2 rv">מה נוחת<b>בקבוצת הסניף.</b></h2>
          <MessagesPhone group={branch ? `סניף ${branch}` : 'קבוצת הסניף'} />
        </div>
      </section>

      <ShirtPull />

      <section className="pl-sec" aria-labelledby="br-p">
        <div className="container">
          <h2 id="br-p" className="h2 rv">מבצע אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n"><b className="num">₪{plan.price}</b><p>לכל המבצע, עד <span className="num">{plan.participants}</span> חניכים, 30 ימים. בלי מנוי.</p><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{go}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{['תחרות בין השבטים ומסך גדול', 'קופסאות הפתעה, חידות ומשימות בזק', 'חידון חי מכל טלפון', 'מדריך לכל שבט שמאשר דיווחים', 'מודעות והודעות מוכנות', 'תעודה לכל חניך'].map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul><a className="pl-a" href="#/pricing">סניף גדול יותר? כל המסלולים</a></div>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={faqs} />
      <Final t="הסניף שלכם" b="יכול להתחיל הערב." p="מנסים בחינם עם צוות המדריכים, עד 10 משתתפים ל־72 שעות. משלמים רק כשהמבצע יוצא לכל החניכים.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>{go}</Button>
        <a className="final__link" href={waTo(`היי, אני מסניף ${branch || '___'} ורוצה לשמוע על מבצע לסניף`)}>להתייעץ בוואטסאפ</a>
      </Final>
    </LaunchShell>
  )
}
